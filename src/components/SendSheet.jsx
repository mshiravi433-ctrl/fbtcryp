import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import Sheet from './Sheet';
import QrScanner, { scannerSupported } from './QrScanner';
import '../styles/wallet-command.css';
import { useWallet } from '../context/WalletContext';
import { formatUnitsExact, getTokenBalance, NATIVE_GAS_FLOOR, sendToken } from '../lib/swap';
import { EVM_CHAINS, TOKENS } from '../lib/chains';
import { parseSendAmount, sendPortion, sendReviewKey } from '../lib/sendAmount.js';
import { withTimeout } from '../lib/wc/timing.js';
import { transactionHash, classifySendFailure } from '../lib/sendSubmission.js';
import {
  looksLikeDomain,
  structurallyValidAddress,
  checksumState,
  recipientRisk,
  estimateSendFeeNative,
  sendGasLimit,
  verifySendContext,
  labelRequestType,
  setWalletRiskFormatters
} from '../lib/walletRisk';
import { IconQr, IconCheck, IconExternal, IconWallet, IconShield } from './Icons';
import { IconSend } from './WalletArt';
import TokenIcon from '../lib/tokenIcon';
import { checkPolicy, recordSpend } from '../lib/smartWallet';
import { screenRecipient, assertRecipientCleared } from '../lib/intent-ai';
import { readSendHistory } from '../lib/sendHistory';
import { rememberConfirmedSend } from '../lib/confirmedSend.js';
import { recordPendingTransfer, readWalletTransfers, refreshWalletTransfer, TRANSFER_EVENT } from '../lib/transferJournal.js';

const loadEthers = () => import('ethers');

/**
 * DIRECT SEND (the real OTC leg)
 * ---------------------------------------------------------------------------
 * The P2P screen's "on-chain OTC" button used to navigate to
 * `/wallet?action=send`, but Wallet.jsx never read that parameter and no send
 * form existed anywhere. The button was a dead end: it changed the URL and
 * nothing else. This is the screen it should have opened.
 *
 * Why a direct transfer is the honest "P2P" here: there is no fiat leg, so
 * there is nothing to escrow and no dispute to arbitrate. Two people agree a
 * price off-platform, one sends crypto, the chain settles it. That is
 * genuinely trustless — and the risk is entirely in the address, which is why
 * this screen is built around getting the address right.
 *
 * THREE SAFETY RULES, EACH FROM A REAL WAY PEOPLE LOSE MONEY
 *
 * 1. Scanning is offered before typing. A 42-character address has no
 *    human-checkable checksum; one wrong character sends funds to an address
 *    nobody controls, permanently.
 *
 * 2. The confirm step shows the address broken into chunks, and the amount and
 *    network in words. "Send 50 USDT on BNB Smart Chain" is checkable;
 *    a wall of hex is not.
 *
 * 3. Native sends reserve gas. Sending your entire BNB balance leaves nothing
 *    to pay the fee, so the transaction cannot even be mined — the classic way
 *    to strand a wallet.
 */
export default function SendSheet({ open, onClose, token: initialToken = null, swapForGasTarget = null }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const wallet = useWallet();

  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [scanOpen, setScanOpen] = useState(false);
  const [balance, setBalance] = useState(null);
  const [balanceStatus, setBalanceStatus] = useState('idle');
  const [balanceAttempt, setBalanceAttempt] = useState(0);
  const [stage, setStage] = useState('form'); // form → confirm → sending → done/uncertain
  const [error, setError] = useState(null);
  const [hash, setHash] = useState(null);
  const [submittedChain, setSubmittedChain] = useState(null);
  const [submittedOwner, setSubmittedOwner] = useState(null);
  const [receiptStatus, setReceiptStatus] = useState('pending');
  const [checkingReceipt, setCheckingReceipt] = useState(false);
  const [journalSaved, setJournalSaved] = useState(false);
  const [receiptUnavailable, setReceiptUnavailable] = useState(false);
  const sendingRef = useRef(false);
  const reviewRef = useRef(null);
  const currentRef = useRef(null);
  const gasSeq = useRef(0);
  const initialTokenChain = useRef(wallet.chainId);
  useEffect(() => { if (open) initialTokenChain.current = wallet.chainId; }, [open, initialToken]);

  /* Smart-send verification state (ENS + on-chain recipient risk + gas). */
  const [ens, setEns] = useState(null); // resolving | resolved | failed
  const [risk, setRisk] = useState(null); // { loading, flags, checksummed }
  const [gas, setGas] = useState(null); // { nativeBalance, feeNative, enough }
  const ensSeq = useRef(0);
  const riskSeq = useRef(0);

  /*
   * PHASE 82 — the address-poisoning shield. A separate decision from the
   * transaction confirmation: `addressOk` is the user saying "yes, this is
   * really the address I mean", and it is reset the moment the address
   * changes so it can never carry over to a different recipient.
   */
  const [addressOk, setAddressOk] = useState(false);

  const chain = EVM_CHAINS[wallet.chainId];

  /*
   * THE CRASH: this read `chain.tokens[0]`, but EVM_CHAINS entries have no
   * `tokens` key — the token lists live in a separate TOKENS map keyed by
   * chain id. So `chain.tokens` was undefined and indexing it threw
   * "Cannot read properties of undefined (reading '0')", which the error
   * boundary caught as an unexpected failure the moment P2P mounted.
   *
   * Also note this must not assume the chain is known. A wallet can be
   * connected to a network we do not support (the user switched it in
   * MetaMask), in which case both lookups legitimately come back empty and
   * the sheet has to say so rather than crash.
   */
  const chainTokens = TOKENS[wallet.chainId] ?? [];
  /*
   * WHICH token, chosen by the user.
   *
   * This used to be fixed to `initialToken ?? chainTokens[0]`, so a transfer
   * opened from the tap-to-pay flow could only ever send the chain's first
   * token. Reported: «چه نوعی این مهمه» — which asset is being moved matters,
   * and the screen never asked.
   *
   * `initialToken` is still honoured as the STARTING selection so an explicit
   * hand-off (from a coin page, say) is respected, but it no longer locks the
   * choice.
   */
  const [tokenSym, setTokenSym] = useState(null);
  const token =
    chainTokens.find((tk) => tk.symbol === tokenSym)
    ?? (initialToken && Number(initialToken.chainId ?? initialTokenChain.current) === Number(wallet.chainId) ? initialToken : null)
    ?? chainTokens[0] ?? null;

  // Reset every time the sheet opens: a stale address from a previous send is
  // the kind of thing that quietly sends money to the wrong person.
  useEffect(() => {
    if (!open || sendingRef.current) return;
    reviewRef.current = null;
    setSubmittedChain(null);
    setSubmittedOwner(null);
    setReceiptStatus('pending');
    setReceiptUnavailable(false);
    setTo('');
    setAmount('');
    setTokenSym(null);
    setStage('form');
    setError(null);
    setHash(null);
    setEns(null);
    setRisk(null);
    setGas(null);
    setAddressOk(false);
  }, [open]);

  /*
   * ENS RESOLUTION — only when the input is actually a domain, and only with
   * a REAL resolveName against the connected provider. A failed lookup shows
   * an honest failure; nothing is ever guessed.
   */
  useEffect(() => {
    const raw = to.trim();
    if (!open || !chain || !looksLikeDomain(raw)) {
      setEns(null);
      return undefined;
    }
    let alive = true;
    const seq = ++ensSeq.current;
    setEns({ type: 'resolving' });
    const timer = setTimeout(async () => {
      try {
        const provider = await wallet.getReadProvider(wallet.chainId);
        const { isAddress } = await loadEthers();
        const resolved = await provider.resolveName(raw);
        if (!alive || seq !== ensSeq.current) return;
        if (resolved && isAddress(resolved)) {
          setTo(resolved);
          setEns({ type: 'resolved' });
        } else {
          setEns({ type: 'failed' });
        }
      } catch {
        if (alive && seq === ensSeq.current) setEns({ type: 'failed' });
      }
    }, 450);
    return () => { alive = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [to, open, wallet.chainId, wallet.getReadProvider]);

  /*
   * ON-CHAIN RECIPIENT RISK — nonce and code are real facts from the RPC:
   * a zero nonce means "no previous activity" and a non-empty code means the
   * destination is a contract. Both are warnings, never verdicts.
   */
  useEffect(() => {
    const raw = to.trim();
    if (!open || !chain || !structurallyValidAddress(raw)) {
      setRisk(null);
      return undefined;
    }
    let alive = true;
    const seq = ++riskSeq.current;
    setRisk({ loading: true, flags: [], checksummed: null });
    const timer = setTimeout(async () => {
      try {
        const provider = await wallet.getReadProvider(wallet.chainId);
        const { getAddress } = await loadEthers();
        const [txCount, code] = await Promise.all([
          provider.getTransactionCount(raw).catch(() => null),
          provider.getCode(raw).catch(() => null)
        ]);
        if (!alive || seq !== riskSeq.current) return;
        const flags = recipientRisk({
          txCount: txCount == null ? undefined : txCount,
          code: code == null ? undefined : code,
          checksummed: checksumState(raw, getAddress) === 'checksummed'
        });
        setRisk({ loading: false, flags, checksummed: checksumState(raw, getAddress), unknown: txCount == null || code == null });
      } catch {
        if (alive && seq === riskSeq.current) {
          setRisk({ loading: false, flags: [], checksummed: null, unknown: true });
        }
      }
    }, 400);
    return () => { alive = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [to, open, wallet.chainId, wallet.getReadProvider]);

  /*
   * GAS INTELLIGENCE — estimate the transfer fee in native coin from the
   * provider's real fee data, and compare it to the wallet's native balance.
   * "Get Gas" is only offered when a swap route to native exists.
   */
  const checkGas = useCallback(async () => {
    if (!open || !chain || !token || !wallet.address) return;
    const seq = ++gasSeq.current;
    try {
      const provider = await wallet.getReadProvider(wallet.chainId);
      const { formatEther } = await loadEthers();
      setWalletRiskFormatters({ formatEther });
      const [balWei, feeData] = await Promise.all([
        provider.getBalance(wallet.address).catch(() => null),
        provider.getFeeData().catch(() => null)
      ]);
      const nativeBalance = balWei == null ? null : Number(formatEther(balWei));
      const feeNative = estimateSendFeeNative({ fee: feeData, token });
      if (seq !== gasSeq.current) return;
      const priceWei = feeData?.maxFeePerGas ?? feeData?.gasPrice;
      const feeWei = priceWei == null ? null : BigInt(priceWei) * sendGasLimit(token);
      const transferWei = token.native ? parseSendAmount(amount, token.decimals) : 0n;
      setGas({
        nativeBalance,
        feeNative,
        enough: balWei == null || feeWei == null || transferWei == null ? null
          : BigInt(balWei) >= transferWei + (feeWei * 125n + 99n) / 100n
      });
    } catch {
      if (seq === gasSeq.current) setGas(null);
    }
  }, [open, token, amount, wallet.address, wallet.chainId, wallet.getReadProvider]);

  useEffect(() => {
    if (stage === 'confirm') void checkGas();
    return () => { gasSeq.current += 1; };
  }, [stage, checkGas]);

  useEffect(() => {
    setBalance(null);
    setBalanceStatus('idle');
    if (!open || !chain || !token || !wallet.address) return;
    setBalanceStatus('loading');
    let alive = true;
    (async () => {
      try {
        const provider = await wallet.getReadProvider(wallet.chainId);
        const { raw } = await getTokenBalance(provider, token, wallet.address);
        if (typeof raw !== 'bigint') throw new Error('BALANCE_UNAVAILABLE');
        if (alive) { setBalance(raw); setBalanceStatus('ready'); }
      } catch {
        if (alive) { setBalance(null); setBalanceStatus('error'); }
      }
    })();
    return () => {
      alive = false;
    };
  }, [open, token, wallet.address, wallet.chainId, wallet.getReadProvider, balanceAttempt]);

  const balanceText = useMemo(
    () => (balance == null || !token ? null : formatUnitsExact(balance, token.decimals)),
    [balance, token]
  );

  /**
   * MAX. For a native coin this must leave gas behind, or the send is
   * unmineable. The floor is per-chain because $1 of BNB and $1 of ETH buy
   * very different amounts of gas.
   */
  const setPercent = (percent) => {
    if (balance == null || !token) return;
    const reserve = token.native
      ? parseSendAmount(String(NATIVE_GAS_FLOOR[wallet.chainId] ?? 0.002), token.decimals) ?? 0n
      : 0n;
    const next = sendPortion({ balance, decimals: token.decimals, percent, reserve });
    if (next != null) setAmount(next);
  };

  const addressLooksValid = /^0x[a-fA-F0-9]{40}$/.test(to.trim());
  const amountWei = parseSendAmount(amount, token?.decimals);
  const amountValid = amountWei != null && amountWei > 0n;
  const overBalance = amountWei != null && balance != null && amountWei > balance;
  /*
   * The shield reads the wallet's own history: an address that has been paid
   * before is a counterparty, anything else is a stranger. A lookalike of a
   * known address, or an address that only ever arrived as dust, is a hard
   * stop — not a warning next to a live button.
   */
  const shield = useMemo(() => {
    if (!addressLooksValid) return null;
    return screenRecipient({
      recipient: to.trim(),
      history: readSendHistory(wallet.address),
      self: wallet.address,
      confirmedNewAddress: addressOk
    });
  }, [to, addressLooksValid, wallet.address, addressOk]);

  // A new address must be confirmed on its own before the amount even matters.
  const recipientCleared = shield ? assertRecipientCleared(shield).ok : false;
  const canReview = Boolean(chain && wallet.chainOk && wallet.address) && addressLooksValid && amountValid && balance != null && !overBalance && recipientCleared;

  /*
   * TRANSACTION FIREWALL — the verification shown before signing.
   * For WalletConnect this is a READ-ONLY gate: the request chain must match
   * the app's selected chain (otherwise the confirm button locks), the
   * recipient must be structurally valid, and the amount is displayed in the
   * token's own decimals — never raw or converted to dollars. Calldata is
   * never rewritten; the wallet app shows the same request.
   */
  const firewall = useMemo(() => {
    const ctx = verifySendContext({
      tokenChainId: initialToken && token === initialToken ? initialToken.chainId ?? initialTokenChain.current : wallet.chainId,
      walletChainId: wallet.chainId,
      supported: wallet.chainOk
    });
    return {
      chainOk: ctx.chainOk && Boolean(wallet.chainOk),
      requestType: labelRequestType(token),
      amountLabel: `${amount || '0'} ${token?.symbol || ''}`,
      networkName: chain?.name ?? null
    };
  }, [amount, token, chain, wallet.chainId, wallet.chainOk]);

  const contextKey = sendReviewKey({ address: wallet.address, chainId: wallet.chainId, token, to, amount });
  currentRef.current = { key: contextKey, wallet, open };

  // A review is not transferable to another account, network or asset.
  useEffect(() => {
    setAddressOk(false);
    setAmount('');
    setGas(null);
    gasSeq.current += 1;
    reviewRef.current = null;
    setStage(value => value === 'confirm' ? 'form' : value);
  }, [wallet.address, wallet.chainId, token?.address, token?.native, token?.decimals]);

  const spendUsdGuess = () => {
    if (token && ['USDT', 'USDC', 'DAI', 'FDUSD'].includes(token.symbol)) {
      const n = Number(amount);
      return Number.isFinite(n) && n > 0 ? n : null;
    }
    return null;
  };

  const doSend = async () => {
    if (sendingRef.current) return;
    if (!canReview || !firewall.chainOk || gas?.enough === false || reviewRef.current !== contextKey) {
      setError('CONTEXT_CHANGED');
      setStage('form');
      return;
    }
    sendingRef.current = true;
    const attemptKey = contextKey;
    const owner = wallet.address;
    const network = chain;
    setStage('sending');
    setError(null);
    let submissionStarted = false;
    try {
      const usd = spendUsdGuess();
      if (usd != null) {
        const gate = checkPolicy({ usd, to: to.trim() });
        if (!gate.ok) {
          setError(gate.code);
          setStage('confirm');
          return;
        }
      }
      // The shield is re-asserted here, not just in the button's disabled
      // state: a UI flag is a hint, this is the gate.
      const cleared = assertRecipientCleared(shield);
      if (!cleared.ok) {
        setError('RECIPIENT_BLOCKED');
        setStage('confirm');
        return;
      }
      const signer = await wallet.ensureSigner?.() ?? wallet.getSigner?.();
      if (!signer) throw new Error('NO_SIGNER');
      if (!currentRef.current.open || currentRef.current.key !== attemptKey) throw new Error('CONTEXT_CHANGED');
      const signerAddress = await withTimeout(signer.getAddress(), 12_000, 'WALLET_READ_TIMEOUT');
      if (signerAddress.toLowerCase() !== String(owner).toLowerCase()) throw new Error('CONTEXT_CHANGED');
      if (signer.provider?.getNetwork) {
        const actualNetwork = await withTimeout(signer.provider.getNetwork(), 12_000, 'WALLET_READ_TIMEOUT');
        if (Number(actualNetwork?.chainId) !== Number(network.id)) throw new Error('CONTEXT_CHANGED');
      }
      // Check once more after the asynchronous signer reads, before any send.
      if (!currentRef.current.open || currentRef.current.key !== attemptKey) throw new Error('CONTEXT_CHANGED');
      submissionStarted = true;
      const tx = await sendToken({ signer, token, to: to.trim(), amount });
      const submittedHash = transactionHash(tx?.hash);
      if (!submittedHash) throw new Error('SUBMISSION_UNVERIFIED');
      const saved = recordPendingTransfer({ owner, chainId: network.id, hash: submittedHash, to: to.trim(), amount, symbol: token.symbol, decimals: token.decimals });
      setJournalSaved(Boolean(saved));
      setSubmittedOwner(owner);
      setReceiptStatus('pending');
      setSubmittedChain(network);
      setHash(submittedHash);
      setStage('done');
      // A hash means submitted, not settled. Only a successful receipt may
      // teach the recipient shield that this is an established counterparty.
      void rememberConfirmedSend({ hash: submittedHash, wait: typeof tx.wait === 'function' ? () => tx.wait() : undefined }, { owner, address: to.trim(), valueUsd: usd, chainId: network.id });
      try { if (usd != null) recordSpend(usd); } catch { /* submitted already */ }
      try { void Promise.resolve(wallet.refreshBalance?.()).catch(() => {}); } catch { /* submitted already */ }
    } catch (e) {
      const outcome = classifySendFailure(e, submissionStarted);
      setError(outcome.reason);
      if (outcome.uncertain) {
        // The wallet may already have broadcast. Do not offer a one-click
        // Send retry, invent failure, or lose an available transaction hash.
        setSubmittedOwner(owner);
        setSubmittedChain(network);
        setReceiptStatus('pending');
        setHash(outcome.hash);
        setReceiptUnavailable(false);
        const saved = outcome.hash && recordPendingTransfer({ owner, chainId: network.id, hash: outcome.hash, to: to.trim(), amount, symbol: token.symbol, decimals: token.decimals });
        setJournalSaved(Boolean(saved));
        setStage('uncertain');
      } else {
        setStage(outcome.reason === 'CONTEXT_CHANGED' ? 'form' : 'confirm');
      }
    } finally {
      sendingRef.current = false;
    }
  };

  useEffect(() => {
    const syncReceipt = () => {
      const row = readWalletTransfers(submittedOwner).find(item => item.hash === String(hash).toLowerCase() && item.chainId === submittedChain?.id);
      if (row) setReceiptStatus(row.status);
    };
    syncReceipt();
    window.addEventListener(TRANSFER_EVENT, syncReceipt);
    return () => window.removeEventListener(TRANSFER_EVENT, syncReceipt);
  }, [hash, submittedOwner, submittedChain]);

  const checkReceipt = async () => {
    const row = readWalletTransfers(submittedOwner).find(item => item.hash === String(hash).toLowerCase() && item.chainId === submittedChain?.id);
    if (!row || checkingReceipt) return;
    setCheckingReceipt(true);
    try {
      const result = await refreshWalletTransfer(row, wallet.getReadProvider);
      setReceiptUnavailable(Boolean(result.error));
    } finally { setCheckingReceipt(false); }
  };

  /** Break the address into 4-character groups so it can be read aloud. */
  const chunked = (addr) => (addr.match(/.{1,4}/g) ?? []).join(' ');

  /*
   * An unsupported network is a real state, not an impossible one — so say
   * what is wrong and how to fix it. Returning null here just made the button
   * appear broken.
   */
  if ((!token || !chain) && stage !== 'done' && stage !== 'uncertain') {
    return (
      <Sheet open={open} onClose={() => { if (!sendingRef.current) onClose?.(); }} title={t('send.title')}>
        <p className="notice">{t('send.err.WRONG_NETWORK')}</p>
      </Sheet>
    );
  }

  return (
    <>
      <Sheet open={open} onClose={() => { if (!sendingRef.current) onClose?.(); }} title={t('send.title')}>
        {stage === 'done' || stage === 'uncertain' ? (
          <div className="xfer-done">
            <div className="xfer-done-ico" aria-hidden="true">{receiptStatus === 'confirmed' ? <IconCheck width={30} height={30} /> : <IconWallet width={30} height={30} />}</div>
            <div className="xfer-done-title" role="status">{receiptStatus === 'pending' ? t(stage === 'uncertain' ? 'send.unverifiedTitle' : 'send.sent') : t(`send.transferStatus.${receiptStatus}`)}</div>
            <p className="muted" style={{ fontSize: 12.5, lineHeight: 1.8, marginTop: 6 }}>{receiptStatus === 'pending' ? t(stage === 'uncertain' ? 'send.unverifiedBody' : 'send.sentBody') : t('send.receiptDetails')}</p>
            {hash && <code dir="ltr" style={{ display: 'block', overflowWrap: 'anywhere', fontSize: 11, marginBlock: 12 }}>{hash}</code>}
            {receiptUnavailable && <p role="status" className="notice">{t('send.receiptUnavailable')}</p>}
            {hash && !journalSaved && <p role="status" className="notice">{t('send.journalUnavailable')}</p>}
            {receiptStatus === 'pending' && journalSaved && <button type="button" className="btn btn-ghost btn-sm" disabled={checkingReceipt} onClick={checkReceipt}>{t('send.checkStatus')}</button>}
            {hash && submittedChain?.explorer && (
              <button
                className="recv-btn recv-btn-share"
                style={{ marginTop: 14 }}
                onClick={() => window.open(`${submittedChain.explorer}/tx/${hash}`, '_blank', 'noopener,noreferrer')}
              >
                <IconExternal width={15} height={15} /> {t('send.viewTx')}
              </button>
            )}
            <button className="xfer-submit" style={{ marginTop: 10 }} onClick={onClose}>
              {t('common.close')}
            </button>
          </div>
        ) : stage === 'confirm' || stage === 'sending' ? (
          <div className="xfer-form">
            <p className="section-label" style={{ marginBottom: 10 }}>{t('send.confirmTitle')}</p>

            <div className="xfer-summary">
              <div className="xfer-summary-ico" aria-hidden="true"><IconSend width={20} height={20} /></div>
              <div className="xfer-summary-amount">
                {amount} <span>{token.symbol}</span>
              </div>
              <div className="xfer-summary-net-row">
                <span className="xfer-summary-net">🔗 {t('send.onNetwork', { network: chain?.name })}</span>
              </div>
              <div className="xfer-summary-divider" />
              <div className="faint" style={{ fontSize: 11, fontWeight: 700 }}>{t('send.toAddress')}</div>
              {/* Chunked + LTR so an RTL layout cannot visually reorder hex. */}
              <div className="xfer-summary-addr">{chunked(to.trim())}</div>
            </div>

            <p className="notice" style={{ marginTop: 12 }}>{t('send.irreversible')}</p>

            {/* Transaction firewall — verification before sign */}
            <div className="card card-tight" style={{ marginTop: 10, borderColor: 'var(--line-strong)' }}>
              <div className="row-between" style={{ marginBottom: 7 }}>
                <span className="row" style={{ gap: 6, fontSize: 12, fontWeight: 800 }}>
                  <IconShield width={14} height={14} /> {t('send.firewall.title')}
                </span>
                {firewall.chainOk
                  ? <span className="pill pill-up" style={{ fontSize: 9 }}>{t('send.firewall.ok')}</span>
                  : <span className="pill pill-down" style={{ fontSize: 9 }}>{t('send.firewall.locked')}</span>}
              </div>
              <div className="row-between" style={{ padding: '4px 0', fontSize: 11.5 }}>
                <span className="faint">{t('send.firewall.request')}</span>
                <span className="mono" style={{ fontWeight: 700 }}>eth_sendTransaction · {t(`send.firewall.type.${firewall.requestType}`)}</span>
              </div>
              <div className="row-between" style={{ padding: '4px 0', fontSize: 11.5, borderTop: '1px solid var(--line)' }}>
                <span className="faint">{t('send.firewall.amount')}</span>
                <span className="mono" style={{ fontWeight: 700 }}>{firewall.amountLabel}</span>
              </div>
              <div className="row-between" style={{ padding: '4px 0', fontSize: 11.5, borderTop: '1px solid var(--line)' }}>
                <span className="faint">{t('send.firewall.network')}</span>
                <span className="mono" style={{ fontWeight: 700 }}>
                  {firewall.networkName || '—'}
                  {firewall.chainOk ? '' : ` · ${t('send.firewall.wrongNetwork')}`}
                </span>
              </div>
              {!firewall.chainOk && (
                <p className="notice notice-danger" style={{ margin: '8px 0 0', fontSize: 11.5 }}>{t('send.firewall.lockBody')}</p>
              )}
              {wallet.mode === 'wc' && firewall.chainOk && (
                <p className="muted" style={{ margin: '8px 0 0', fontSize: 10.5, lineHeight: 1.6 }}>
                  {t('send.firewall.wcNote')}
                </p>
              )}
            </div>

            {/* Gas intelligence — real fee estimate vs native balance */}
            {gas && gas.feeNative != null && (
              <div className="row-between" style={{ marginTop: 9, fontSize: 11.5 }}>
                <span className="faint">{t('send.gasEstimate')}</span>
                <span className="mono" style={{ fontWeight: 800 }}>
                  ≈ {gas.feeNative.toFixed(6)} {chain?.native?.symbol}
                </span>
              </div>
            )}
            {gas && gas.enough === false && (
              <div className="stack" style={{ gap: 7, marginTop: 8 }}>
                <p className="notice notice-danger" style={{ margin: 0, fontSize: 11.5 }}>
                  {t('send.gasLow', { symbol: chain?.native?.symbol || '' })}
                </p>
                {swapForGasTarget && (
                  <button
                    className="btn btn-ghost btn-sm"
                    style={{ minHeight: 38, borderRadius: 11 }}
                    onClick={() => navigate(`/swap?from=${encodeURIComponent(swapForGasTarget)}&to=${encodeURIComponent(chain?.native?.symbol || '')}&chain=${wallet.chainId}`)}
                  >
                    {t('send.getGas', { from: swapForGasTarget, to: chain?.native?.symbol || '' })}
                  </button>
                )}
              </div>
            )}

            {error && (
              <p className="notice notice-danger" style={{ marginTop: 9 }}>
                {t(
                  error === 'OVER_DAILY_LIMIT' || error === 'OVER_TX_LIMIT' || error === 'NOT_ALLOWLISTED'
                    ? `smart.err.${error}`
                    : `send.err.${error}`
                )}
              </p>
            )}

            <div className="row" style={{ gap: 8, marginTop: 12 }}>
              <button className="btn btn-ghost" style={{ flex: 1, minHeight: 48, borderRadius: 14 }} disabled={stage === 'sending'} onClick={() => setStage('form')}>
                {t('common.back')}
              </button>
              <button
                className="xfer-submit xfer-submit-danger"
                style={{ flex: 1, marginTop: 0, minHeight: 48 }}
                disabled={stage === 'sending' || !firewall.chainOk || !canReview || gas?.enough === false}
                onClick={doSend}
              >
                {stage === 'sending' ? t('send.sending') : t('send.confirm')}
              </button>
            </div>
          </div>
        ) : (
          <div className="xfer-form">
            <div className="xfer-label-row">
              <span className="xfer-label">{t('send.toAddress')}</span>
              {scannerSupported() && (
                <button className="xfer-scan" onClick={() => setScanOpen(true)}>
                  <IconQr width={13} height={13} /> {t('send.scan')}
                </button>
              )}
            </div>

            <div className={`xfer-input xfer-input-ltr ${to ? (addressLooksValid ? 'is-valid' : 'is-invalid') : ''}`}>
              <span className="xfer-input-icon" aria-hidden="true"><IconWallet width={16} height={16} /></span>
              <input
                type="text"
                aria-label={t('send.toAddress')}
                value={to}
                onChange={(e) => { setTo(e.target.value); setAddressOk(false); }}
                placeholder="0x…"
                spellCheck={false}
                autoComplete="off"
              />
              {addressLooksValid && <span className="xfer-ok" aria-hidden="true"><IconCheck width={14} height={14} /></span>}
            </div>
            {to && !addressLooksValid && (
              <p className="notice notice-danger" style={{ marginTop: 7 }}>{t('send.err.INVALID_ADDRESS')}</p>
            )}

            {/* ENS resolution status — real resolveName result, honest failure */}
            {ens?.type === 'resolving' && (
              <p className="notice" style={{ marginTop: 7 }}>{t('send.ensResolving')}</p>
            )}
            {ens?.type === 'failed' && (
              <p className="notice" style={{ marginTop: 7 }}>{t('send.ensFailed')}</p>
            )}

            {/* On-chain recipient risk — facts from the RPC, warnings not verdicts */}
            {risk?.loading && <p className="notice" style={{ marginTop: 7 }}>…</p>}
            {risk && !risk.loading && risk.flags.length > 0 && (
              <div className="stack" style={{ gap: 5, marginTop: 7 }}>
                {risk.flags.includes('fresh') && (
                  <p className="notice" style={{ marginTop: 0 }}>{t('send.risk.fresh')}</p>
                )}
                {risk.flags.includes('contract') && (
                  <p className="notice notice-danger" style={{ marginTop: 0 }}>{t('send.risk.contract')}</p>
                )}
                {risk.flags.includes('unchecksummed') && (
                  <p className="notice" style={{ marginTop: 0 }}>{t('send.risk.unchecksummed')}</p>
                )}
              </div>
            )}
            {risk && !risk.loading && !risk.unknown && risk.flags.length === 0 && addressLooksValid && (
              <p className="faint" style={{ fontSize: 11, marginTop: 6 }}>✓ {t('send.risk.clean')}</p>
            )}

            {risk?.unknown && <p role="status" className="notice">{t('send.risk.unavailable')}</p>}

            {/*
              PHASE 82 — poisoning shield. Hard stops render as blocking
              notices with BOTH addresses in full, because the abbreviation is
              exactly what the attack exploits. A first-time address gets its
              own checkbox, separate from the transaction confirmation.
            */}
            {shield && shield.flags.length > 0 && (
              <div className="xfer-shield xfer-unknown-card" data-testid="address-shield">
                <span className="xfer-unknown-ico" aria-hidden="true"><IconShield width={17} height={17} /></span>
                <span className="xfer-unknown-copy">
                  <strong>{t('wnew.sendUnknownTitle')}</strong>
                  <p>{t('wnew.sendUnknownBody')}</p>
                  <code dir="ltr">{to.trim()}</code>
                </span>
                {shield.flags.filter((f) => f.severity === 'reject').map((f) => (
                  <p key={f.code} className="notice notice-danger" style={{ marginTop: 0 }} data-testid="address-shield-block">
                    {t(f.i18nKey, f.params)}
                  </p>
                ))}
                {shield.verdict !== 'reject' && shield.requiresSeparateAddressConfirmation && (
                  <label className="xfer-shield-confirm" data-testid="address-shield-confirm">
                    <input
                      type="checkbox"
                      checked={addressOk}
                      onChange={(e) => setAddressOk(e.target.checked)}
                    />
                    <span>
                      {t('wnew.sendUnknownConfirm')} {t('intentAI.addressShield.flag.firstTime', { fingerprint: shield.fingerprint })}
                    </span>
                  </label>
                )}
              </div>
            )}

            {/*
              WHICH ASSET. Previously fixed to the chain's first token, so a
              transfer could only ever move one thing and the screen never
              said which. Only rendered when there is a real choice.
            */}
            <div className="xfer-label" style={{ marginTop: 15 }}>{t('send.asset')}</div>
            {chainTokens.length > 1 ? (
              /* Every token stays on ONE horizontal row with its own logo,
                 exactly like the original send sheet. No second popup: a
                 pickup list inside another popup hid the amount field and
                 made a long wallet feel like it had no assets. */
              <div className="xfer-chips xfer-chips-assets">
                {chainTokens.map((tk) => (
                  <button
                    key={tk.symbol}
                    className={`xfer-chip ${token.symbol === tk.symbol ? 'active' : ''}`}
                    data-testid="send-asset-chip"
                    onClick={() => {
                      setTokenSym(tk.symbol);
                      /* A figure typed for one asset is meaningless for another
                         and would silently become an over-send. */
                      setAmount('');
                    }}
                  >
                    <TokenIcon token={{ symbol: tk.symbol, address: tk.address, native: tk.native }} chainId={wallet.chainId} size={20} />
                    <span>{tk.symbol}</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="xfer-chip-single">
                <TokenIcon token={{ symbol: token.symbol, address: token.address, native: token.native }} chainId={wallet.chainId} size={20} />
                <span>
                  <b>{token.symbol}</b> <span className="faint">{token.name}</span>
                </span>
              </div>
            )}

            <div className="xfer-label-row" style={{ marginTop: 15 }}>
              <span className="xfer-label">{t('send.amount')}</span>
              {balanceText && (
                <span className="xfer-balance">
                  {t('send.balance')}: <b>{balanceText} {token.symbol}</b>
                </span>
              )}
            </div>

            {balanceStatus === 'loading' && <p role="status" className="faint">{t('send.balanceLoading')}</p>}
            {balanceStatus === 'error' && <div role="alert" className="notice notice-danger">
              {t('send.balanceUnavailable')}
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setBalanceAttempt(value => value + 1)}>{t('send.retryBalance')}</button>
            </div>}

            <div className="xfer-input xfer-amount-input">
              <input
                type="text"
                aria-label={t('send.amount')}
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.0"
              />
              <span className="xfer-token-sym">{token.symbol}</span>
            </div>

            {/*
              QUARTER STEPS PLUS MAX.

              Typing an amount by hand is the slow, error-prone part of a
              transfer standing in front of someone. 100% deliberately calls
              setMax(), which reserves gas on a native coin — a literal
              whole-balance transfer cannot be mined, so a plain ×1 here would
              produce a button that always fails.
            */}
            {balanceText && Number(balanceText) > 0 && (
              <div className="xfer-pcts">
                {[25, 50, 75, 100].map((pct) => (
                  <button
                    key={pct}
                    className="xfer-pct"
                    onClick={() => setPercent(pct)}
                  >
                    {pct === 100 ? t('send.max') : `${pct}%`}
                  </button>
                ))}
              </div>
            )}
            {error === 'CONTEXT_CHANGED' && <p role="alert" className="notice notice-danger">{t('send.err.CONTEXT_CHANGED')}</p>}
            {amount && !amountValid && <p role="alert" className="notice notice-danger">{t('send.err.BAD_AMOUNT')}</p>}
            {overBalance && (
              <p className="notice notice-danger" style={{ marginTop: 8 }}>{t('send.err.INSUFFICIENT')}</p>
            )}

            {token.native && (
              <p className="xfer-hint">{t('send.gasReserve')}</p>
            )}

            <button
              className="xfer-submit"
              disabled={!canReview}
              onClick={() => { if (canReview) { reviewRef.current = contextKey; setError(null); setStage('confirm'); } }}
            >
              <IconSend width={17} height={17} /> {t('send.review')}
            </button>
          </div>
        )}
      </Sheet>

      <QrScanner
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onResult={(parsed) => {
          if (parsed?.address) setTo(parsed.address);
          if (parsed?.amount) setAmount(String(parsed.amount));
        }}
      />
    </>
  );
}
