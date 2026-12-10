import { useEffect, useRef } from 'react';
import Sheet from '../Sheet.jsx';
import AssetIcon from '../AssetIcon.jsx';
import { EVM_CHAINS } from '../../lib/chains.js';
import { keeperUnresolved } from '../../lib/orderWorkspace.js';
import { orderManagementCopy } from '../../i18n/orderManagementCopy.js';

export default function OrderActionReview({ order, busy, error, onConfirm, onClose, locale }) {
  const c = orderManagementCopy(locale);
  const body = useRef(null);
  const back = useRef(null);
  const id = order?.id;
  useEffect(() => {
    if (!id || !body.current) return;
    const previous = document.activeElement;
    const dialog = body.current.closest('[role="dialog"]');
    if (dialog) dialog.setAttribute('aria-label', dialog.querySelector('h2')?.textContent || '');
    back.current?.focus(); // Safe default: keeping the order, never its destructive action.
    const trap = event => {
      if (event.key !== 'Tab' || !dialog) return;
      const controls = [...dialog.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), [tabindex="0"]')];
      if (!controls.length) { event.preventDefault(); return; }
      const first = controls[0], last = controls[controls.length - 1];
      if (!dialog.contains(document.activeElement) || event.shiftKey && document.activeElement === first) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', trap);
    return () => { document.removeEventListener('keydown', trap); if (previous?.isConnected) previous.focus(); };
  }, [id, locale]);
  const venue = keeperUnresolved(order);
  const remove = order && !venue && !['active', 'paused'].includes(order.status);
  const solana = order?.keeper?.provider === 'jupiter';
  const chain = solana ? 'Solana' : EVM_CHAINS[order?.chainId]?.name || `#${order?.chainId}`;
  return <Sheet open={Boolean(order)} onClose={onClose} title={remove ? c.removeTitle : c.cancelTitle} testId="order-action-review">
    {order && <div ref={body} className="stack ord-action-review" style={{ gap: 14 }}>
      <p className="ord-action-network"><AssetIcon chain={solana ? 'solana' : order.chainId} size={20} />{chain}</p>
      <p><bdi>{order.amountIn} {order.fromToken?.symbol} → {order.toToken?.symbol}</bdi></p>
      <p className="faint"><bdi>{order.keeper?.uid || order.keeper?.orderKey || order.id}</bdi></p>
      <p>{venue ? c.venueCancel : remove ? c.removeHint : c.localCancel}</p>
      {error && <p className="ord-warn" role="alert">{c.errors[error] || c.errors.CANCEL_FAILED}</p>}
      <button type="button" className="btn btn-primary" disabled={busy || order.keeper?.state === 'cancel_pending'} onClick={onConfirm}>
        {busy ? c.busy : remove ? c.confirmRemove : c.confirmCancel}
      </button>
      <button ref={back} type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>{c.back}</button>
    </div>}
  </Sheet>;
}
