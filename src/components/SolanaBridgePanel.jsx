import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useTelegram } from '../context/TelegramContext';
import { useWallet } from '../context/WalletContext';
import { useHideBalances } from '../hooks/useHideBalances';
import { fmtUsd } from '../lib/format';
import { toBaseUnits, tokensFor, BRIDGE_CHAINS } from '../lib/bridge';
import {
  DLN_SOLANA, dlnHexToBase64, dlnSupportsChain, fixFeeNative,
  getDlnQuote, getDlnTx
} from '../lib/dln';
import { solanaAddress, signAndSendSolana, getSolanaBalance } from '../lib/solanaWallet';
import { useAppStore } from '../store/useAppStore';
import { POINT_VALUES } from '../lib/ranks';
import InfoBox from './InfoBox';
import ModernSelect from './ModernSelect';
import AssetIcon from './AssetIcon';

/**
 * SOLANA ORIGIN — deBridge DLN, signed in the user's Solana wallet.
 * ---------------------------------------------------------------------------
 * A genuinely different operation from the EVM token tab and deliberately its
 * own panel, the same way THORChain and Tron are:
 *
 *   · the source token is a base58 mint (SOL / USDC / USDT on Solana);
 *   · the fee goes to a Solana address (server/dln.js decides it and the UI
 *     never sees it);
 *   · the order is a serialized VersionedTransaction — `data` only, no ERC-20
 *     approval, no `to`, no `value`;
 *   · execution is `signAndSendSolana`, the same shared wallet path the
 *     Solana swap uses (Phantom/Solflare/Backpack injected, Wallet Standard,
 *     MWA, and RPC broadcast for providers that only sign).
 *
 * Everything is quoted and built by the server (same /api/dln endpoints the
 * EVM path uses); this panel computes no rate and never falls back to one.
 * A destination EVM address is required: a Solana origin always lands on an
 * EVM chain, so there is no "same address" shortcut.
 */

/*
 * Destinations are the chains that pass BOTH tests this panel depends on:
 * `tokensFor()` knows a canonical destination token for them, AND deBridge
 * actually serves them (`dlnSupportsChain`) — this panel quotes through DLN
 * alone, so a destination deBridge does not serve could be selected and
 * never completed. Since the bridge chain list outgrew deBridge's coverage
 * (2026-10-25) the two sets are no longer the same list; Linea passes both
 * now and joins the destinations, while Sonic/Mantle/Berachain/Unichain/
 * Monad/Scroll/zkSync Era stay EVM-tab-only until deBridge serves them.
 * `symbol` rides along for the picker's network mark.
 */
const DLN_DST_CHAINS = BRIDGE_CHAINS
  .filter((c) => dlnSupportsChain(c.id))
  .map((c) => ({ id: c.id, name: c.name, symbol: c.symbol }));

/*
 * ─── ONE ERROR NAME, AND IT MUST BE ONE THE SCREEN CAN TRANSLATE ─────────
 * The reported failure mode was: «انگار ارتباط برقرار نیست و می‌زند تراکنش
 * ارسال نشد». Every failure of execute() used to collapse into the single
 * sentence «تراکنش ارسال نشد…» — a user rejecting the prompt, a wallet short
 * of the SOL rent, and our API being unreachable all looked identical, and
 * "identical" read as "broken". This mapping keeps the real reason.
 *
 * Inputs have three shapes: an Error whose message IS the code (our own
 * throws and the wallet layer's: REJECTED, CANNOT_SIGN, INSUFFICIENT_BALANCE,
 * …), a fetch rejection carrying the server's `{ error }` payload on `.code`,
 * and a browser TypeError whose message is prose («Failed to fetch») that
 * must never be rendered as a raw key.
 */
function panelErrorCode(err, fallback = 'SEND_FAILED') {
  const code = String(err?.code || err?.shortMessage || err?.message || '');
  if (/failed to fetch|networkerror|load failed|abort/i.test(code)) return 'QUOTE_NETWORK';
  if (/^[A-Z][A-Z0-9_]{2,}$/.test(code)) return code;
  return fallback;
}

/*
 * Codes `solana.err.*` has no bridge-accurate copy for — both are produced by
 * the pre-flight funding check below, so their notice lives next to the
 * bridge's own strings instead of borrowing the swap's wording («سواپ» on a
 * bridge screen reads as the wrong app answering).
 */
const PANEL_ERR_KEY = {
  SOL_UNDERFUNDED: 'bridge.solana.insufficientBalance',
  SOL_GAS: 'bridge.solana.insufficientGas',
  /* The user left the wait themselves (see `cancelWaiting`). */
  CANCELLED: 'bridge.err.CANCELLED'
};

export default function SolanaBridgePanel() {
  useHideBalances();
  const { t } = useTranslation();
  const { haptic } = useTelegram();
  const navigate = useNavigate();
  const evmWallet = useWallet();

  /* Connected or not, read from the shared module state + the same event the
     Solana tab emits; the panel never owns a connection flow. */
  const [address, setAddress] = useState(() => solanaAddress());
  useEffect(() => {
    const onWalletChange = (event) => setAddress(event?.detail?.address || solanaAddress() || null);
    window.addEventListener('solana:wallet-change', onWalletChange);
    return () => window.removeEventListener('solana:wallet-change', onWalletChange);
  }, []);

  const [direction, setDirection] = useState('solToEvm'); // solToEvm | evmToSol
  const [srcToken, setSrcToken] = useState(DLN_SOLANA.tokens[0]);
  const [dstChain, setDstChain] = useState(8453);
  const [dstTokenSymbol, setDstTokenSymbol] = useState('USDC');
  const [amount, setAmount] = useState('');
  const [toAddress, setToAddress] = useState('');
  const [quote, setQuote] = useState(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteErr, setQuoteErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [txHash, setTxHash] = useState(null);
  const [txErr, setTxErr] = useState(null);
  const [ready, setReady] = useState(false);
  const seq = useRef(0);

  const isEvmToSol = direction === 'evmToSol';
  const activeSenderReady = isEvmToSol ? Boolean(evmWallet?.address) : Boolean(address);

  /*
   * The same escape hatch the EVM tab has: a wallet dismissed with Back (a
   * deeplink to Phantom, an MWA sheet swiped away) may never answer, so the
   * user needs a way out ON THIS SCREEN. Bumping `runToken` makes whatever
   * the abandoned promise later resolves to a no-op.
   */
  const runToken = useRef(0);
  const cancelWaiting = () => {
    runToken.current += 1;
    setBusy(false);
    setTxErr('CANCELLED');
    haptic?.('light');
  };

  const dstTokens = useMemo(() => tokensFor(dstChain), [dstChain]);
  const dstToken = useMemo(
    () => dstTokens.find((x) => x.symbol === dstTokenSymbol) ?? dstTokens[0],
    [dstTokens, dstTokenSymbol]
  );

  const toAddressValid = isEvmToSol
    ? /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(toAddress.trim())
    : /^0x[a-fA-F0-9]{40}$/.test(toAddress.trim());
  const hasRecipient = toAddressValid || (isEvmToSol ? !!address : !!evmWallet?.address);

  /* Default the destination to the user's opposite-family wallet when connected. */
  useEffect(() => {
    if (!isEvmToSol && !toAddress && evmWallet?.address) setToAddress(evmWallet.address);
    if (isEvmToSol && !toAddress && address) setToAddress(address);
  }, [isEvmToSol, evmWallet?.address, address, toAddress]);

  const fetchQuote = useCallback(async () => {
    const mine = ++seq.current;
    setQuoteErr(null);
    if (!activeSenderReady) return;
    if (!srcToken || !dstToken) return;

    const inDec = isEvmToSol ? dstToken.decimals : srcToken.decimals;
    const raw = toBaseUnits(amount, inDec);
    if (!raw) {
      setQuote(null);
      return;
    }

    setQuoting(true);
    try {
      const q = await getDlnQuote(isEvmToSol ? {
        srcChainId: dstChain,
        srcChainTokenIn: dstToken.address,
        srcChainTokenInAmount: raw,
        dstChainId: DLN_SOLANA.chainId,
        dstChainTokenOut: srcToken.address
      } : {
        srcChainId: DLN_SOLANA.chainId,
        srcChainTokenIn: srcToken.address,
        srcChainTokenInAmount: raw,
        dstChainId: dstChain,
        dstChainTokenOut: dstToken.address
      });
      if (seq.current !== mine) return;
      setQuote(q);
    } catch (e) {
      if (seq.current !== mine) return;
      setQuote(null);
      setQuoteErr(panelErrorCode(e, 'QUOTE_FAILED'));
    } finally {
      if (seq.current === mine) setQuoting(false);
    }
  }, [activeSenderReady, isEvmToSol, srcToken, dstToken, dstChain, amount]);

  useEffect(() => {
    const timer = setTimeout(fetchQuote, 500);
    return () => clearTimeout(timer);
  }, [fetchQuote]);

  /* Fixed fee in SOL (lamports, 9 decimals) + its weight against the transfer.
     The USD conversion needs a SOL price; when the source IS SOL the quote's
     own USD value of the source amount and the typed amount give it without a
     third call. For USDC/USDT sources there is no honest price in the quote
     (the fee is paid in SOL, the input is not), so the SOL amount is shown and
     neither the USD figure nor the warning is invented. */
  const activeEvmChain = useMemo(
    () => DLN_DST_CHAINS.find((c) => c.id === dstChain) ?? DLN_DST_CHAINS[0],
    [dstChain]
  );

  const fixedFeeNative = useMemo(
    () => fixFeeNative(quote?.fixFee, isEvmToSol ? 18 : DLN_SOLANA.nativeDecimals),
    [quote, isEvmToSol]
  );
  const burdenPct = useMemo(() => {
    if (isEvmToSol || !srcToken?.native) return null;
    const fee = Number(fixedFeeNative);
    const fromUsd = Number(quote?.fromAmountUsd);
    /*
     * ─── THE «1500000000.0٪» BUG ─────────────────────────────────────────
     * `amount` is what the user TYPED — already whole SOL. The conversion to
     * base units happens in `toBaseUnits` on the REQUEST side; this field was
     * dividing by 10**decimals a SECOND time, so a 0.1 SOL transfer came out
     * as 1e-10 "SOL", the implied SOL price returned 1,000,000,000× too high,
     * and the warning read «کارمزد ثابت SOL حدود 1500000000.0٪». There is no
     * unit conversion on the typed amount at all.
     */
    const srcUnits = Number(amount);
    if (!Number.isFinite(fee) || fee <= 0) return null;
    if (!Number.isFinite(fromUsd) || fromUsd <= 0) return null;
    if (!Number.isFinite(srcUnits) || srcUnits <= 0) return null;
    const solUsd = fromUsd / srcUnits;
    const feeUsd = fee * solUsd;
    const percent = (feeUsd / fromUsd) * 100;
    return { feeUsd, percent, severe: percent > 3 };
  }, [isEvmToSol, fixedFeeNative, quote, srcToken, amount]);

  const execute = async () => {
    if (!activeSenderReady) return;
    const token = ++runToken.current;
    const alive = () => runToken.current === token;
    setBusy(true);
    setTxErr(null);
    haptic?.('medium');
    try {
      const inDec = isEvmToSol ? dstToken.decimals : srcToken.decimals;
      const raw = toBaseUnits(amount, inDec);
      if (!raw) throw new Error('BAD_AMOUNT');
      if (!toAddressValid) throw new Error('NO_RECIPIENT');

      if (isEvmToSol) {
        if (evmWallet.chainId !== dstChain) {
          await evmWallet.switchChain?.(dstChain);
        }
        const signer = (await evmWallet.ensureSigner?.()) || evmWallet.getSigner?.();
        if (!signer) throw new Error('NO_SIGNER');
        const order = await getDlnTx({
          srcChainId: dstChain,
          srcChainTokenIn: dstToken.address,
          srcChainTokenInAmount: raw,
          dstChainId: DLN_SOLANA.chainId,
          dstChainTokenOut: srcToken.address,
          senderAddress: evmWallet.address,
          dstChainTokenOutRecipient: toAddress.trim()
        });
        if (!order?.tx?.data || !order?.tx?.to) throw new Error('NO_ROUTE');
        const { Contract } = await import('ethers');
        const { ERC20_ABI } = await import('../lib/chains');
        const spender = order.tx.allowanceTarget || order.tx.to;
        const erc20 = new Contract(dstToken.address, ERC20_ABI, signer);
        const need = BigInt(raw);
        const cur = await erc20.allowance(evmWallet.address, spender);
        if (cur < need) {
          if (cur > 0n) {
            const reset = await erc20.approve(spender, 0n, { chainId: Number(dstChain) });
            await reset.wait();
          }
          const app = await erc20.approve(spender, need, { chainId: Number(dstChain) });
          await app.wait();
        }
        const sent = await signer.sendTransaction({
          to: order.tx.to,
          chainId: Number(dstChain),
          data: order.tx.data,
          value: order.tx.value ?? undefined
        });
        if (!alive()) return;
        setTxHash(sent.hash);
        haptic?.('success');
        useAppStore.getState().awardPoints('bridge', POINT_VALUES.bridge, {
          network: 'evm', chainId: dstChain, txHash: sent.hash
        });
        return;
      }

      try {
        const feeLamports = /^\d+$/.test(String(quote?.fixFee ?? '')) ? BigInt(String(quote.fixFee)) : 0n;
        const owned = BigInt(Math.round(Number(await getSolanaBalance(address)) * 1e9));
        if (owned < (srcToken.native ? BigInt(raw) : 0n) + feeLamports) {
          throw new Error(srcToken.native ? 'SOL_UNDERFUNDED' : 'SOL_GAS');
        }
      } catch (preflight) {
        if (preflight?.message === 'SOL_UNDERFUNDED' || preflight?.message === 'SOL_GAS') throw preflight;
      }

      const order = await getDlnTx({
        srcChainId: DLN_SOLANA.chainId,
        srcChainTokenIn: srcToken.address,
        srcChainTokenInAmount: raw,
        dstChainId: dstChain,
        dstChainTokenOut: dstToken.address,
        senderAddress: address,
        dstChainTokenOutRecipient: toAddress.trim()
      });

      /*
       * Solana tx shape: `data` only (0x-hex of the serialized versioned
       * transaction). No `to`, no `value`, no approval — that is the branch
       * the EVM path never takes. The dead host is refused up front, never
       * sent to the wallet half-converted.
       */
      const base64 = dlnHexToBase64(order?.tx?.data);
      if (!base64) throw new Error('NO_ROUTE');

      const sig = await signAndSendSolana(base64, true);
      if (!alive()) return;
      if (!sig) throw new Error('TX_FAILED');
      setTxHash(sig);
      haptic?.('success');
      const rewards = useAppStore.getState();
      rewards.awardPoints('bridge', POINT_VALUES.bridge, {
        network: 'solana', chainId: 'solana', txHash: sig
      });
    } catch (e) {
      /* The ACTUAL reason (rejected, short on SOL, service down) — not the
         generic sentence that made every failure look like a lost connection. */
      if (!alive()) return;
      setTxErr(panelErrorCode(e));
      haptic?.('error');
    } finally {
      if (alive()) setBusy(false);
    }
  };

  /* Give the explorer a moment to index before offering the link. */
  useEffect(() => {
    if (!txHash) { setReady(false); return undefined; }
    setReady(false);
    const timer = setTimeout(() => setReady(true), 3500);
    return () => clearTimeout(timer);
  }, [txHash]);

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <InfoBox title={t('bridge.solana.whatTitle')} tone="info" id="bridge-solana-what">
        <p>{t('bridge.solana.whatBody')}</p>
      </InfoBox>

      {/*
        * marginTop matches the gap the bottom InfoBox owns (`.infobox` keeps
        * its own 12px top margin): the explainer box above used to sit flush
        * against this card — 0px on top, 12px below — and the two surfaces
        * read as welded together («فاصله باکس را با فاصله پایینی درست کن»).
        */}
      <motion.section className="card" style={{ marginTop: 12 }}>
        {/* Bidirectional Solana ↔ EVM Switch */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }} role="group" aria-label="Solana bridge direction">
          <button
            type="button"
            className={`btn btn-sm ${!isEvmToSol ? 'btn-primary' : 'btn-ghost'}`}
            style={{ flex: 1 }}
            data-testid="solana-dir-sol-to-evm"
            onClick={() => { setDirection('solToEvm'); setToAddress(evmWallet?.address || ''); setQuote(null); }}
          >
            Solana → EVM
          </button>
          <button
            type="button"
            className={`btn btn-sm ${isEvmToSol ? 'btn-primary' : 'btn-ghost'}`}
            style={{ flex: 1 }}
            data-testid="solana-dir-evm-to-sol"
            onClick={() => { setDirection('evmToSol'); setToAddress(address || ''); setQuote(null); }}
          >
            EVM → Solana
          </button>
        </div>
        {/*
          ─── SAME TICKET GRAMMAR AS THE EVM TAB ─────────────────────────────
          Two legs, ModernSelect pickers with real artwork, the amount on its
          own line with air above it. The origin chain cannot change (this tab
          IS Solana), so instead of a dead dropdown it gets a static network
          chip — honest about being read-only, visually even with the picker
          beside it.
        */}
        <div className="brg-leg">
          <span className="field-label">{t('bridge.solana.origin')}</span>
          <div className="brg-pick-row">
            {isEvmToSol ? (
              <>
                <ModernSelect
                  value={dstChain}
                  onChange={(v) => { setDstChain(Number(v)); setQuote(null); }}
                  options={DLN_DST_CHAINS.map((c) => ({
                    value: c.id,
                    label: c.name,
                    sublabel: c.symbol,
                    chain: c.id,
                  }))}
                  title={t('bridge.solana.origin')}
                  placeholder={t('bridge.solana.origin')}
                  compact
                  testId="solana-evm-from-chain"
                />
                <ModernSelect
                  value={dstToken?.symbol ?? ''}
                  onChange={(v) => { setDstTokenSymbol(v); setQuote(null); }}
                  options={dstTokens.map((tk) => ({
                    value: tk.symbol,
                    label: tk.symbol,
                    sublabel: activeEvmChain?.name || '',
                    symbol: tk.symbol,
                    chain: dstChain,
                  }))}
                  title={t('bridge.solana.origin')}
                  placeholder={dstToken?.symbol || 'USDC'}
                  compact
                  testId="solana-evm-from-token"
                />
              </>
            ) : (
              <>
                <ModernSelect
                  value={srcToken.symbol}
                  onChange={(v) => { setSrcToken(DLN_SOLANA.tokens.find((x) => x.symbol === v) ?? DLN_SOLANA.tokens[0]); setQuote(null); }}
                  options={DLN_SOLANA.tokens.map((tk) => ({
                    value: tk.symbol,
                    label: tk.symbol,
                    sublabel: tk.name,
                    symbol: tk.symbol,
                    chain: 'solana',
                  }))}
                  title={t('bridge.solana.origin')}
                  placeholder={srcToken.symbol}
                  compact
                  testId="solana-from-token"
                />
                <div className="modern-select modern-select--compact">
                  <div className="modern-select-trigger" style={{ pointerEvents: 'none', opacity: 0.92 }}>
                    <span className="modern-select-icon" aria-hidden="true">
                      <AssetIcon chain="solana" size={34} />
                    </span>
                    <span className="modern-select-text">
                      <span className="modern-select-label">Solana</span>
                      <span className="modern-select-sublabel">{t('bridge.solana.network')}</span>
                    </span>
                  </div>
                </div>
              </>
            )}
          </div>

          <input
            className="brg-amount"
            type="number"
            inputMode="decimal"
            min="0"
            placeholder="0.0"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-label={t('bridge.solana.amount')}
          />
        </div>

        <div className="brg-leg" style={{ marginTop: 12 }}>
          <span className="field-label">{t('bridge.solana.destination')}</span>
          <div className="brg-pick-row">
            {isEvmToSol ? (
              <>
                <div className="modern-select modern-select--compact">
                  <div className="modern-select-trigger" style={{ pointerEvents: 'none', opacity: 0.92 }}>
                    <span className="modern-select-icon" aria-hidden="true">
                      <AssetIcon chain="solana" size={34} />
                    </span>
                    <span className="modern-select-text">
                      <span className="modern-select-label">Solana</span>
                      <span className="modern-select-sublabel">{t('bridge.solana.network')}</span>
                    </span>
                  </div>
                </div>
                <ModernSelect
                  value={srcToken.symbol}
                  onChange={(v) => { setSrcToken(DLN_SOLANA.tokens.find((x) => x.symbol === v) ?? DLN_SOLANA.tokens[0]); setQuote(null); }}
                  options={DLN_SOLANA.tokens.map((tk) => ({
                    value: tk.symbol,
                    label: tk.symbol,
                    sublabel: tk.name,
                    symbol: tk.symbol,
                    chain: 'solana',
                  }))}
                  title={t('bridge.solana.destination')}
                  placeholder={srcToken.symbol}
                  compact
                  testId="solana-evm-to-token"
                />
              </>
            ) : (
              <>
                <ModernSelect
                  value={dstChain}
                  onChange={(v) => { setDstChain(Number(v)); setQuote(null); }}
                  options={DLN_DST_CHAINS.map((c) => ({
                    value: c.id,
                    label: c.name,
                    sublabel: c.symbol,
                    chain: c.id,
                  }))}
                  title={t('bridge.solana.destination')}
                  placeholder={t('bridge.solana.destination')}
                  compact
                  testId="solana-to-chain"
                />
                <ModernSelect
                  value={dstToken?.symbol ?? ''}
                  onChange={(v) => { setDstTokenSymbol(v); setQuote(null); }}
                  options={dstTokens.map((tk) => ({
                    value: tk.symbol,
                    label: tk.symbol,
                    sublabel: activeEvmChain?.name || '',
                    symbol: tk.symbol,
                    chain: dstChain,
                  }))}
                  title={t('bridge.solana.destination')}
                  placeholder={dstToken?.symbol || 'USDC'}
                  compact
                  testId="solana-to-token"
                />
              </>
            )}
          </div>
        </div>

        <div style={{ marginTop: 12 }}>
          <label className="field-label" htmlFor="sol-recipient">{t('bridge.solana.recipient')}</label>
          <input
            id="sol-recipient"
            className="brg-recipient"
            type="text"
            spellCheck={false}
            autoCapitalize="none"
            autoCorrect="off"
            placeholder={isEvmToSol ? 'Solana base58 address…' : '0x…'}
            value={toAddress}
            onChange={(e) => setToAddress(e.target.value.trim())}
            style={{ direction: 'ltr', textAlign: 'left', fontFamily: 'var(--font-mono)', fontSize: 12 }}
          />
          {toAddress !== '' && !toAddressValid && (
            <p className="notice notice-danger" style={{ marginTop: 8 }}>{t('bridge.solana.badDestination')}</p>
          )}
          {!!activeSenderReady && (
            <div className="row" style={{ gap: 7, marginTop: 7 }}>
              <span className="dot" style={{ background: 'var(--up)' }} />
              <span className="faint" style={{ fontSize: 11.5 }}>
                {t('bridge.solana.sender', {
                  address: isEvmToSol
                    ? `${evmWallet.address.slice(0, 6)}…${evmWallet.address.slice(-4)}`
                    : `${address.slice(0, 4)}…${address.slice(-4)}`
                })}
              </span>
            </div>
          )}
        </div>

        {!activeSenderReady ? (
          <button className="btn btn-primary" style={{ marginTop: 12, width: '100%' }} onClick={() => navigate(isEvmToSol ? '/wallet' : '/wallet?tab=solana')}>
            {isEvmToSol ? t('perpTerminal.ticket.connect', { defaultValue: 'Connect EVM Wallet' }) : t('bridge.solana.connectSolana')}
          </button>
        ) : (
          <button
            className="btn btn-primary"
            style={{ marginTop: 12, width: '100%' }}
            disabled={busy || quoting || !quote?.toAmount || !toAddressValid}
            onClick={execute}
          >
            {busy ? t('bridge.sending') : t('bridge.send')}
          </button>
        )}

        {busy && (
          <div style={{ marginTop: 8 }}>
            <p className="faint" style={{ margin: '0 0 6px', fontSize: 11.5, lineHeight: 1.7, textAlign: 'center' }}>
              {t('bridge.waitingHint')}
            </p>
            <button type="button" className="btn btn-ghost btn-sm" style={{ width: '100%' }} onClick={cancelWaiting}>
              {t('bridge.cancelWaiting')}
            </button>
          </div>
        )}

        {activeSenderReady && !toAddressValid && (
          <p className="notice" style={{ margin: '8px 0 0' }}>{t('bridge.solana.recipientRequired')}</p>
        )}

        {quoting && <p className="faint" style={{ marginTop: 10 }}>{t('bridge.quoting')}</p>}

        {quote?.toAmount && (
          <div className="brg-quote" style={{ marginTop: 10 }}>
            <div className="row-between">
              <span className="faint">{t('bridge.youReceive')}</span>
              <span className="mono" style={{ fontWeight: 800 }}>
                {Number(quote.toAmount) / 10 ** ((isEvmToSol ? srcToken?.decimals : dstToken?.decimals) ?? 6)} {isEvmToSol ? srcToken?.symbol : dstToken?.symbol}
              </span>
            </div>
            {quote.toAmountUsd != null && (
              <div className="row-between">
                <span className="faint">{t('bridge.solana.value')}</span>
                <span className="mono">{fmtUsd(quote.toAmountUsd)}</span>
              </div>
            )}
            {fixedFeeNative != null && (
              <div className="row-between">
                <span className="faint">{t('bridge.solana.fixedFee')}</span>
                <span className="mono">
                  {fixedFeeNative} {isEvmToSol ? (activeEvmChain?.symbol || 'ETH') : 'SOL'}
                  {burdenPct?.feeUsd != null ? ` · ${fmtUsd(burdenPct.feeUsd)}` : ''}
                </span>
              </div>
            )}
            {quote.affiliateFee?.bps != null && (
              <div className="row-between">
                <span className="faint">{t('bridge.solana.affiliateFee')}</span>
                <span className="mono">{quote.affiliateFee.bps / 100}%</span>
              </div>
            )}
            {quote.delaySec != null && (
              <div className="row-between">
                <span className="faint">{t('bridge.eta')}</span>
                <span className="mono">{Math.max(1, Math.round(quote.delaySec / 60))} min</span>
              </div>
            )}
            {burdenPct?.severe && (
              <p className="notice notice-danger" style={{ margin: '8px 0 0' }}>
                {t('bridge.solana.fixedFeeWarn', { pct: burdenPct.percent.toFixed(1) })}
              </p>
            )}
          </div>
        )}

        {!quoting && !quote?.toAmount && !quoteErr && activeSenderReady && amount && (
          <p className="faint" style={{ marginTop: 10, fontSize: 11.5 }}>{t('bridge.solana.noRoute')}</p>
        )}
        {quoteErr && (
          <p className="notice notice-danger" style={{ marginTop: 10 }}>
            {t(`solana.err.${quoteErr}`, t('bridge.solana.quoteFailed'))}
          </p>
        )}
        {txErr && (
          <p className="notice notice-danger" style={{ marginTop: 10 }}>
            {PANEL_ERR_KEY[txErr]
              ? t(PANEL_ERR_KEY[txErr])
              : t(`solana.err.${txErr}`, t('bridge.solana.sendFailed'))}
          </p>
        )}
        {ready && txHash && (
          <a
            className="faint"
            style={{ display: 'block', marginTop: 10, fontSize: 11.5, overflowWrap: 'anywhere' }}
            href={isEvmToSol ? `https://app.debridge.finance/orders?s=${txHash}` : `https://solscan.io/tx/${txHash}`}
            target="_blank"
            rel="noopener noreferrer"
            dir="ltr"
          >
            {txHash}
          </a>
        )}

        <div className="row" style={{ gap: 7, marginTop: 10 }}>
          <span className="dot" style={{ background: 'var(--up)' }} />
          <span className="faint" style={{ fontSize: 11.5 }}>{t('bridge.solana.affiliateNote')}</span>
        </div>
      </motion.section>

      <InfoBox title={t('bridge.solana.tokensTitle')} tone="warn">
        <p>{t('bridge.solana.tokensBody')}</p>
      </InfoBox>
    </motion.div>
  );
}
