import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EVM_CHAINS } from '../../lib/chains';
import { readWalletTransfers, refreshWalletTransfer, TRANSFER_EVENT, TRANSFER_KEY } from '../../lib/transferJournal.js';
import './wallet-transfer-activity.css';

/** Local, account-scoped activity. Polling only reads receipts on each row's
 * original chain; changing the connected wallet never changes a transaction.
 */
export default function WalletTransferActivity({ owner, getReadProvider, hideBalances = false }) {
  const { t, i18n } = useTranslation();
  const [snapshot, setSnapshot] = useState({ owner: null, rows: [] });
  const [checking, setChecking] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const sync = useCallback(() => setSnapshot({ owner, rows: readWalletTransfers(owner) }), [owner]);
  useEffect(() => {
    sync();
    const storageChanged = event => { if (!event.key || event.key === TRANSFER_KEY) sync(); };
    window.addEventListener(TRANSFER_EVENT, sync);
    window.addEventListener('storage', storageChanged);
    return () => { window.removeEventListener(TRANSFER_EVENT, sync); window.removeEventListener('storage', storageChanged); };
  }, [sync]);
  useEffect(() => {
    let alive = true, running = false, offset = 0;
    setExpanded(false);
    const refresh = async () => {
      if (running || document.visibilityState === 'hidden') return;
      const candidates = readWalletTransfers(owner).filter(row => row.status === 'pending');
      if (!candidates.length) return;
      // Round-robin bounded batches: three stuck transactions must not starve
      // older pending transfers forever.
      offset %= candidates.length;
      const pending = [...candidates.slice(offset), ...candidates.slice(0, offset)].slice(0, 3);
      offset = (offset + pending.length) % candidates.length;
      running = true;
      if (alive) setChecking(true);
      const results = await Promise.all(pending.map(row => refreshWalletTransfer(row, getReadProvider)));
      if (alive) { setUnavailable(results.some(result => result.error)); sync(); setChecking(false); }
      running = false;
    };
    setUnavailable(false); setChecking(false);
    void refresh();
    const interval = setInterval(refresh, 20_000);
    const resume = () => { if (document.visibilityState !== 'hidden') void refresh(); };
    window.addEventListener('fbt:transfer-check', refresh);
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('fbt:app-resume', resume);
    return () => { alive = false; clearInterval(interval); window.removeEventListener('fbt:transfer-check', refresh); document.removeEventListener('visibilitychange', resume); window.removeEventListener('fbt:app-resume', resume); };
  }, [owner, getReadProvider, sync]);
  // Never flash the previous account's rows while its cleanup runs.
  const accountRows = snapshot.owner === owner ? snapshot.rows : [];
  const rows = accountRows.slice(0, expanded ? 100 : 8);
  if (!owner) return null;
  const hasPending = accountRows.some(row => row.status === 'pending');
  return <section className="wallet-pie-card wallet-transfer-activity" aria-label={t('send.activityTitle')}>
    <div className="wallet-transfer-heading">
      <h3>{t('send.activityTitle')}</h3>
      {hasPending && <button type="button" className="btn btn-ghost btn-sm" disabled={checking} onClick={() => window.dispatchEvent(new Event('fbt:transfer-check'))}>{t('send.checkStatus')}</button>}
    </div>
    <p className="muted">{t('send.activityNote')}</p>
    {unavailable && <p role="status" className="notice">{t('send.receiptUnavailable')}</p>}
    {!rows.length && <p className="faint">{t('send.activityEmpty')}</p>}
    <ul>{rows.map(row => <li key={`${row.chainId}:${row.hash}`} data-transfer-status={row.status}>
      <div className="wallet-transfer-line">
        <strong dir="ltr">{hideBalances ? '••••' : row.amount} {row.symbol}</strong>
        <span className={`wallet-transfer-status is-${row.status}`}>{t(`send.transferStatus.${row.status}`)}</span>
      </div>
      <div className="wallet-transfer-line faint">
        <span>{EVM_CHAINS[row.chainId]?.short ?? row.chainId}</span>
        <time dateTime={new Date(row.createdAt).toISOString()}>{new Date(row.createdAt).toLocaleString(i18n?.resolvedLanguage ?? i18n?.language)}</time>
      </div>
      <code dir="ltr" className="wallet-transfer-address">{hideBalances ? '••••' : row.to}</code>
      {EVM_CHAINS[row.chainId]?.explorer && <a href={`${EVM_CHAINS[row.chainId].explorer}/tx/${row.hash}`} target="_blank" rel="noopener noreferrer">{t('send.viewTx')}</a>}
    </li>)}</ul>
    {!expanded && snapshot.owner === owner && snapshot.rows.length > 8 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setExpanded(true)}>{t('send.activityMore')}</button>}
  </section>;
}
