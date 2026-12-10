import { orderDate, orderManagementCopy } from '../../i18n/orderManagementCopy.js';

export function OrderManagementToolbar({ filters, onChange, count, total, hasKeeper, monitor, locale, t }) {
  const c = orderManagementCopy(locale);
  const select = (key, options) => <label><span>{c[key]}</span><select value={filters[key]} onChange={e => onChange({ ...filters, [key]: e.target.value })}>
    {options.map(([value, title]) => <option key={value} value={value}>{title}</option>)}
  </select></label>;
  return <section className="ord-management" aria-label={c.title} data-testid="order-management">
    <h2>{c.title}</h2>
    <p className="ord-management-hint">{c.storageHint}</p>
    <label className="ord-search"><span>{c.search}</span><input type="search" maxLength={200} value={filters.query} onChange={e => onChange({ ...filters, query: e.target.value })} /></label>
    <div className="ord-filter-grid">
      {select('type', [['all', c.all], ...['limit', 'trailing', 'bracket', 'ladder', 'dca', 'twap', 'rebalance'].map(type => [type, t(`orders.type.${type}`)])])}
      {select('mode', [['all', c.all], ['watch', c.watch], ['keeper', c.keeper]])}
      {select('status', [['all', c.all], ['active', c.active], ['paused', c.paused], ['history', c.history]])}
    </div>
    <div className="ord-management-actions">
      <span role="status">{c.count(count, total)}</span>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange({ query: '', type: 'all', mode: 'all', status: 'all' })}>{c.reset}</button>
      {hasKeeper && <button type="button" className="btn btn-ghost btn-sm" disabled={monitor.busy} onClick={monitor.refresh}>{monitor.busy ? c.refreshing : c.refresh}</button>}
    </div>
  </section>;
}

export function OrderVerificationDetails({ order, check, locale }) {
  const c = orderManagementCopy(locale);
  return <details className="ord-verification" data-testid={`order-verification-${order.id}`}>
    <summary>{c.details}</summary>
    <dl>
      <div><dt>{c.localId}</dt><dd><bdi>{order.id}</bdi></dd></div>
      <div><dt>{c.created}</dt><dd>{orderDate(order.createdAt, locale)}</dd></div>
      {order.expiresAt && <div><dt>{c.expires}</dt><dd>{orderDate(order.expiresAt, locale)}</dd></div>}
      {order.keeper && <>
        <div><dt>{c.venueId}</dt><dd><bdi>{order.keeper.uid || order.keeper.orderKey || c.unknown}</bdi></dd></div>
        <div><dt>{c.lastCheck}</dt><dd>{check?.checkedAt ? orderDate(check.checkedAt, locale) : c.notChecked}</dd></div>
      </>}
    </dl>
    <p>{order.keeper ? c.keeperHint : c.watchHint}</p>
  </details>;
}
