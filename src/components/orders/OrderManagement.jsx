import { useState } from 'react';
import ModernSelect from '../ModernSelect.jsx';
import AssetIcon from '../AssetIcon.jsx';
import OrderWorkspaceIcon from './OrderWorkspaceIcon.jsx';
import { EVM_CHAINS } from '../../lib/chains.js';
import { EMPTY_ORDER_FILTERS, matchesOrderFilters, orderNetworkId, orderWorkspaceInsights } from '../../lib/orderWorkspace.js';
import { orderDate, orderManagementCopy } from '../../i18n/orderManagementCopy.js';
import '../../styles/orders-control-center.css';

const STATUSES = ['all', 'active', 'paused', 'history'];
const TYPES = ['limit', 'trailing', 'bracket', 'ladder', 'dca', 'twap', 'rebalance'];

/** One surface for operations and local record insights. No signing or storage writes. */
export function OrderManagementToolbar({ orders = [], filters, onChange, count, total, hasKeeper, monitor, locale, t, now }) {
  const c = orderManagementCopy(locale);
  const [windowDays, setWindowDays] = useState(0);
  const base = orders.filter(o => matchesOrderFilters(o, { ...filters, status: 'all' }));
  const facets = orderWorkspaceInsights(base);
  const selected = orders.filter(o => matchesOrderFilters(o, filters));
  const insights = orderWorkspaceInsights(selected, { windowDays, now: now ?? Date.now() });
  const changed = Object.entries(EMPTY_ORDER_FILTERS).some(([key, value]) => (filters[key] ?? value) !== value);
  const icon = kind => <OrderWorkspaceIcon kind={kind} />;
  const networks = [...new Set(orders.map(orderNetworkId))].filter(Boolean);
  const pickers = [
    ['type', [{ value: 'all', label: c.all, iconNode: icon('filter') }, ...TYPES.map(type => ({ value: type, label: t(`orders.type.${type}`), iconNode: icon(type) }))]],
    ['mode', [{ value: 'all', label: c.all, iconNode: icon('all') }, ...['watch', 'keeper'].map(mode => ({ value: mode, label: c[mode], iconNode: icon(mode) }))]],
    ['network', [{ value: 'all', label: c.all, iconNode: icon('network') }, ...networks.map(id => ({ value: id, label: id === 'solana' ? 'Solana' : EVM_CHAINS[id]?.name || EVM_CHAINS[id]?.short || `#${id}`, iconNode: <AssetIcon chain={id} size={20} /> }))]]
  ];
  return <details className="ord-control" aria-label={c.title} data-testid="order-management">
    <summary className="ord-control-head">
      <div className="ord-control-heading"><span className="ord-control-mark">{icon('chart')}</span><h2>{c.title}</h2></div>
      <span className="ord-control-fold"><b>{total}</b><span aria-hidden="true">⌄</span></span>
    </summary>
    <div className="ord-control-body">
      {hasKeeper && <div className="ord-control-tools"><button type="button" className="ord-control-refresh" disabled={monitor.busy} onClick={monitor.refresh} aria-label={monitor.busy ? c.refreshing : c.refresh}>
        {icon('refresh')}<span>{monitor.busy ? c.refreshing : c.refresh}</span>
      </button></div>}
    <div className="ord-control-metrics" role="group" aria-label={c.status}>
      {STATUSES.map(status => <button type="button" key={status} data-status={status} aria-label={`${c[status]} ${status === 'all' ? facets.total : facets[status]}`} aria-pressed={filters.status === status}
        onClick={() => onChange({ ...filters, status })}>
        <span className="ord-control-metric-label">{icon(status)}{c[status]}</span>
        <strong>{status === 'all' ? facets.total : facets[status]}</strong>
      </button>)}
    </div>
    <div className="ord-control-filters">
      <label className="ord-control-search">{icon('search')}<input aria-label={c.search} placeholder={c.search} type="search" maxLength={200} value={filters.query}
        onChange={e => onChange({ ...filters, query: e.target.value })} /></label>
      <div className="ord-control-pickers">{pickers.map(([key, options]) => <div key={key} className="ord-control-picker">
        <span className="ord-control-picker-label">{c[key]}</span>
        <ModernSelect compact keyboardNavigation value={filters[key] ?? 'all'} options={options} onChange={value => onChange({ ...filters, [key]: value })}
          title={c[key]} ariaLabel={c[key]} testId={`order-filter-${key}`} sheetClassName="ord-filter-sheet" />
      </div>)}</div>
    </div>
    <div className="ord-control-meta">
      <span role="status">{c.count(count, total)}</span>
      <button type="button" className="ord-control-reset" disabled={!changed} onClick={() => onChange({ ...EMPTY_ORDER_FILTERS })}>{icon('reset')}{c.reset}</button>
    </div>
    <details className="ord-control-analysis" data-testid="order-control-insights">
      <summary>{icon('chart')}<span>{c.analysis}</span><span className="ord-control-chevron" aria-hidden="true">⌄</span></summary>
      <div className="ord-control-windows" role="group" aria-label={c.window}>{[30, 90, 0].map(days => <button type="button" key={days}
        aria-pressed={windowDays === days} onClick={() => setWindowDays(days)}>{c[`win${days || 'All'}`]}</button>)}</div>
      <dl className="ord-control-insights">{[['venueFilled', 'filled'], ['handoffs', 'handoff'], ['expired', 'expired'], ['cancelled', 'reset']].map(([key, kind]) =>
        <div key={key}><dt>{icon(kind)}{c[key]}</dt><dd data-testid={`order-insight-${key}`}>{insights[key]}</dd></div>)}</dl>
      <p className="ord-control-scope">{c.scope}</p>
    </details>
    <details className="ord-control-info"><summary>{c.info}</summary><p>{c.storageHint}</p><p>{c.listScope}</p></details>
    </div>
  </details>;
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
