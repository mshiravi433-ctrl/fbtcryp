import { sameWallet } from '../../lib/walletIdentity.js';
import { loadDlnTransfers, syncDlnTransfers } from '../../lib/dlnHistory.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fmtUsd } from '../../lib/format';
import { crossChainService, recordTransaction, fromBaseUnits } from '../../services/cross-chain';
import { chainName, explorerLink } from './CrossChainStatus';
import '../../styles/cross-chain.css';

const STATUS_TONE = {
  COMPLETED: 'ok',
  FAILED: 'bad',
  BRIDGING: 'wait',
  PENDING: 'wait'
};

function amountOf(raw, decimals, symbol) {
  if (raw == null) return null;
  const human = decimals != null ? fromBaseUnits(raw, decimals) : raw;
  if (human == null) return null;
  const n = Number(human);
  const text = Number.isFinite(n) ? n.toLocaleString(undefined, { maximumFractionDigits: 6 }) : human;
  return symbol ? `${text} ${symbol}` : text;
}

/**
 * CROSS-CHAIN HISTORY — real rows, one source, both screens.
 * ---------------------------------------------------------------------------
 * Every row here was written by an actual broadcast: the ledger row is created
 * in `crossChainService.execute()` only after the wallet returned a hash, and
 * its status is moved forward by the SERVER re-reading the bridge. Nothing in
 * this component can promote a row to Completed.
 *
 * Rendered by the Intent OS cross-chain desk and the bridge page from the same
 * endpoint, so "where did my transfer go" has one answer.
 */
export default function CrossChainHistory({ wallet, limit = 10, refreshKey = 0, chains = [], onSelect = null }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState([]);
  const [state, setState] = useState('idle');
  const [verificationNotes, setVerificationNotes] = useState({});
  const request = useRef(0);
  const currentWallet = useRef(wallet); currentWallet.current = wallet;

  const load = useCallback(async () => {
    const seq = ++request.current;
    const alive = () => seq === request.current && currentWallet.current === wallet;
    if (!wallet) {
      setRows([]);
      setState('idle');
      return;
    }
    setState('loading');
    try {
      await syncDlnTransfers(wallet, recordTransaction);
      const history = await crossChainService.getHistory(wallet, { limit });
      if (!alive()) return;
      const local = loadDlnTransfers(wallet).filter((r) => !history.some((h) => h.sourceTxHash === r.sourceTxHash));
      setRows([...local, ...history].sort((a, b) => b.createdAt - a.createdAt));
      setState('ready');
    } catch {
      if (!alive()) return;
      /* An unreachable history endpoint shows as unavailable rather than as an
         empty list: "you have no transfers" is a different claim from "we
         could not read your transfers". */
      setRows(loadDlnTransfers(wallet));
      setState('unavailable');
    }
  }, [wallet, limit]);

  // A verification read happens only on the user's row-level click, never a
  // new background polling loop (and never signing/broadcasting a retry).
  const verifyDln = async (row) => {
    const seq = ++request.current;
    const alive = () => seq === request.current && currentWallet.current === wallet;
    setState('loading');
    try {
      const payload = await crossChainService.getStatus(row.remoteRecordId || row.id);
      if (!alive()) return;
      const updated = payload.transaction;
      const matches = updated && sameWallet(updated.walletAddress, wallet) && updated.sourceTxHash === row.sourceTxHash;
      if (matches) setRows((previous) => previous.map((item) => item.id === row.id ? updated : item));
      const note = payload.providerError === 'EXTERNAL_TRACKER_REQUIRED' ? 'external'
        : payload.providerError || !matches ? 'unverified' : updated.executionStatus === 'COMPLETED' ? null : 'pending';
      setVerificationNotes((notes) => ({ ...notes, [matches ? updated.id : row.id]: note }));
      setState('ready');
    } catch { if (alive()) { setState('unavailable'); setVerificationNotes((notes)=>({...notes,[row.id]:'unverified'})); } }
  };

  useEffect(() => { setRows([]); setVerificationNotes({}); load(); return () => { request.current += 1; }; }, [load, refreshKey]);

  if (!wallet) return null;

  return (
    <section className="ios-panel xcc-history">
      <div className="xcc-history-head">
        <h3>{t('crossChain.historyTitle', { defaultValue: 'Cross-chain history' })}</h3>
        <button type="button" className="btn btn-ghost btn-sm" onClick={load} disabled={state === 'loading'}>
          {state === 'loading' ? t('crossChain.checking', { defaultValue: 'Checking…' }) : t('crossChain.refresh', { defaultValue: 'Refresh' })}
        </button>
      </div>

      {state === 'unavailable' && (
        <p className="xcc-error">{t('crossChain.historyUnavailable', { defaultValue: 'History is unavailable right now.' })}</p>
      )}

      {state === 'ready' && rows.length === 0 && (
        <p className="xcc-note">{t('crossChain.historyEmpty', { defaultValue: 'No cross-chain transfers from this wallet yet.' })}</p>
      )}

      <div className="xcc-history-list">
        {rows.map((row) => {
          const tone = STATUS_TONE[row.status] || 'wait';
          const sent = amountOf(row.fromAmount, row.fromTokenDecimals, row.fromTokenSymbol);
          const received = amountOf(row.actualAmount ?? row.expectedAmount, row.toTokenDecimals, row.toTokenSymbol);
          const took = row.completedAt && row.createdAt
            ? Math.max(1, Math.round((row.completedAt - row.createdAt) / 1000))
            : null;
          return (
            <article
              key={row.id}
              className={`xcc-history-row ${tone}`}
              onClick={onSelect ? () => onSelect(row) : undefined}
              role={onSelect ? 'button' : undefined}
              tabIndex={onSelect ? 0 : undefined}
              onKeyDown={onSelect ? (e) => { if (e.key === 'Enter') onSelect(row); } : undefined}
            >
              <header>
                <span className={`xcc-badge ${tone}`}>
                  {row.status === 'COMPLETED' && '✓ '}
                  {row.status === 'FAILED' && '✕ '}
                  {(row.status === 'PENDING' || row.status === 'BRIDGING') && '⏳ '}
                  {t(`crossChain.rowStatus.${row.executionStatus}`, { defaultValue: row.executionStatus })}
                </span>
                <strong dir="ltr">{sent || '—'}</strong>
              </header>

              <div className="xcc-history-meta" dir="ltr">
                {chainName(row.fromChain, chains)} → {chainName(row.toChain, chains)}
                {row.toolName ? ` · ${row.toolName}` : row.tool ? ` · ${row.tool}` : ''}
                {row.provider ? ` · ${row.provider}` : ''}
              </div>

              <div className="xcc-history-meta">
                {received && (
                  <span dir="ltr">
                    {row.actualAmount
                      ? t('crossChain.received', { defaultValue: 'received' })
                      : t('crossChain.expected', { defaultValue: 'expected' })}: {received}
                  </span>
                )}
                {row.feesUsd?.total != null && <span> · {fmtUsd(row.feesUsd.total)} {t('crossChain.fee', { defaultValue: 'fee' })}</span>}
                {took != null && <span> · {took}s</span>}
              </div>

              {verificationNotes[row.id] && (
                <p className="xcc-note" role="status">
                  {verificationNotes[row.id] === 'external'
                    ? t('crossChain.verificationExternal', { defaultValue: 'This route needs verification in the deBridge tracker. Completion has not been confirmed here.' })
                    : verificationNotes[row.id] === 'pending'
                      ? t('crossChain.verificationPending', { defaultValue: 'Destination delivery is not yet confirmed. No transaction was retried.' })
                      : t('crossChain.verificationUnavailable', { defaultValue: 'Independent verification is unavailable or incomplete. The transfer status has not been changed.' })}
                </p>
              )}

              <div className="xcc-status-links">
                {row.provider === 'dln' && row.sourceTxHash && !['COMPLETED', 'FAILED'].includes(row.executionStatus) && (
                  <button type="button" className="btn btn-ghost btn-sm" disabled={state === 'loading'}
                    onClick={(event) => { event.stopPropagation(); verifyDln(row); }}>
                    {t('crossChain.checkStatus', { defaultValue: 'Check status' })}
                  </button>
                )}
                {row.provider === 'dln' && row.sourceTxHash && <a href={`https://app.debridge.finance/orders?s=${encodeURIComponent(row.sourceTxHash)}`} target="_blank" rel="noopener noreferrer">deBridge ↗</a>}
                {explorerLink(row.fromChain, row.sourceTxHash) && (
                  <a
                    href={explorerLink(row.fromChain, row.sourceTxHash)}
                    target="_blank"
                    rel="noopener noreferrer"
                    dir="ltr"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {t('crossChain.sourceTx', { defaultValue: 'Source tx' })} ↗
                  </a>
                )}
                {explorerLink(row.toChain, row.destinationTxHash) && (
                  <a
                    href={explorerLink(row.toChain, row.destinationTxHash)}
                    target="_blank"
                    rel="noopener noreferrer"
                    dir="ltr"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {t('crossChain.destinationTx', { defaultValue: 'Destination tx' })} ↗
                  </a>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
