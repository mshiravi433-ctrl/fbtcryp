import AssetIcon from '../AssetIcon.jsx';
import { orderReviewCopy } from '../../i18n/orderReviewCopy.js';

const shown = (value) => value != null && String(value).trim() !== '' && Number.isFinite(Number(value)) ? String(value) : '—';

/** A read-only view of the exact current draft; no quote, storage or signing. */
export default function OrderReviewSummary({ draft, keeper = false, minimumOut = null, inputError = null, networkName, locale = 'en', t }) {
  const c = orderReviewCopy(locale);
  const from = draft.fromToken?.symbol || '—';
  const to = draft.toToken?.symbol || '—';
  const base = draft.priceOf === 'to' ? to : from;
  const quote = draft.priceOf === 'to' ? from : to;
  const rate = (value) => `1 ${base} = ${shown(value)} ${quote}`;
  const rows = [];
  if (keeper) {
    rows.push([c.rate, `1 ${from} = ${shown(draft.targetRate)} ${to}`]);
    rows.push([c.minimum, minimumOut == null ? '—' : `${minimumOut} ${to}`]);
  } else if (['limit', 'rebalance'].includes(draft.type)) {
    rows.push([t('orders.targetRate', { base, quote }), rate(draft.targetRate)]);
    if (draft.type === 'limit') rows.push([c.direction, t(`orders.dir.${draft.direction}`)]);
    if (draft.type === 'rebalance') rows.push([t('orders.rebalanceDrift'), `${shown(draft.driftPct)}%`]);
  } else if (draft.type === 'bracket') {
    rows.push([t('orders.takeProfit', { base, quote }), rate(draft.takeProfitRate)], [t('orders.stopLoss', { base, quote }), rate(draft.stopLossRate)]);
  } else if (draft.type === 'ladder') {
    rows.push([t('orders.ladderStart'), rate(draft.startRate)], [t('orders.ladderEnd'), rate(draft.endRate)],
      [t('orders.ladderSteps'), shown(draft.steps)], [c.direction, t(`orders.dir.${draft.direction}`)]);
  } else if (draft.type === 'trailing') {
    rows.push([t('orders.trailPct'), `${shown(draft.trailPct)}%`]);
  } else if (draft.type === 'dca') {
    rows.push([t('orders.interval'), t(`orders.every.${draft.interval}`)], [t('orders.runs'), shown(draft.totalRuns)]);
  } else if (draft.type === 'twap') {
    rows.push([t('orders.twapSlices'), shown(draft.slices)], [t('orders.twapWindow'), shown(draft.windowMin)]);
  }
  if (draft.type === 'limit') rows.push([t('orders.level1.expiryLabel'), t(`orders.level1.expiry_${draft.expiryKey}`)]);
  return (
    <section className="ord-review" data-testid="order-review-summary" aria-label={c.title}>
      <h3>{c.title}</h3>
      <dl className="ord-review-basics">
        <div><dt>{c.network}</dt><dd><AssetIcon chain={draft.chainId} size={18} radius={6} />{networkName}</dd></div>
        <div><dt>{c.pair}</dt><dd><bdi dir="ltr">{from} → {to}</bdi></dd></div>
        <div><dt>{c.amount}</dt><dd data-testid="order-review-amount"><bdi dir="ltr">{shown(draft.amountIn)} {from}</bdi></dd></div>
        <div><dt>{c.mode}</dt><dd data-testid="order-review-mode">{keeper ? c.keeper : draft.type === 'dca' ? c.dca : c.watch}</dd></div>
      </dl>
      <details className="ord-review-rules" data-testid="order-review-rules">
        <summary>{c.rules}</summary>
        <dl>
          <div><dt>{c.fromAsset}</dt><dd><bdi>{draft.fromToken?.address || (draft.fromToken?.native ? c.native : '—')}</bdi></dd></div>
          <div><dt>{c.toAsset}</dt><dd><bdi>{draft.toToken?.address || (draft.toToken?.native ? c.native : '—')}</bdi></dd></div>
          {rows.map(([label, value], index) => <div key={index}><dt>{label}</dt><dd><bdi>{value}</bdi></dd></div>)}</dl>
        {keeper && <p>{c.floorHint}</p>}
      </details>
      {inputError && <p className="ord-review-error" role="status" data-testid="order-input-issue">{c.fix}: {c.errors[inputError] || c.pending}</p>}
      <p className="ord-review-note">{c.pending}</p>
    </section>
  );
}
