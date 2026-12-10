/** Read-only projections and conservative lifecycle guards for the order workspace. */
export const KEEPER_TERMINAL_STATES = new Set(['fulfilled', 'cancelled', 'expired']);
export function keeperUnresolved(order) {
  return Boolean(order?.keeper && !KEEPER_TERMINAL_STATES.has(order.keeper.state));
}
export function keeperIdentity(order) {
  const k = order?.keeper;
  return k ? JSON.stringify([k.provider, k.chainId, k.uid, k.orderKey, k.maker]) : '';
}
export function cancellationWalletError(order, { address, chainId, solanaAddress } = {}) {
  if (!keeperUnresolved(order)) return null;
  const k = order.keeper;
  if (k.provider === 'cow') {
    if (!address) return 'WALLET_REQUIRED';
    if (Number(chainId) !== Number(k.chainId)) return 'WRONG_NETWORK';
    // CoW UID = digest (32 bytes), owner (20 bytes), validTo (4 bytes).
    if (!/^0x[0-9a-f]{112}$/i.test(k.uid || '') || k.uid.slice(66, 106).toLowerCase() !== address.replace(/^0x/i, '').toLowerCase()) return 'WRONG_OWNER';
  } else if (k.provider === 'jupiter') {
    if (!solanaAddress) return 'WALLET_REQUIRED';
    if (solanaAddress !== k.maker) return 'WRONG_OWNER';
  } else return 'UNSUPPORTED_PROVIDER';
  return null;
}

export const EMPTY_ORDER_FILTERS = Object.freeze({ query: '', type: 'all', mode: 'all', status: 'all', network: 'all' });
export function orderNetworkId(order) { return order?.keeper?.provider === 'jupiter' ? 'solana' : String(order?.chainId ?? ''); }
export function matchesOrderFilters(order, { query = '', type = 'all', mode = 'all', status = 'all', network = 'all' } = {}) {
  if (network !== 'all' && orderNetworkId(order) !== String(network)) return false;
  if (type !== 'all' && order.type !== type) return false;
  if (mode !== 'all' && (order.keeper ? 'keeper' : 'watch') !== mode) return false;
  if (status !== 'all' && (status === 'history' ? ['active', 'paused'].includes(order.status) : order.status !== status)) return false;
  const haystack = [order.id, order.chainId, order.fromToken?.symbol, order.fromToken?.address,
    order.toToken?.symbol, order.toToken?.address, order.keeper?.uid, order.keeper?.orderKey].join(' ').toLowerCase();
  return String(query).trim().toLowerCase().split(/\s+/).every(word => haystack.includes(word));
}

/** Group by actual maker, never by the currently connected wallet. No signatures. */
export async function readKeeperSnapshot(orders, { cow, jupiter, signal, now = Date.now() }) {
  const pending = orders.filter(keeperUnresolved);
  const results = {};
  const jobs = pending.filter(o => o.keeper.provider === 'cow').map(o => async () => {
    const answer = await cow(o.keeper.chainId, o.keeper.uid, { signal });
    const valid = answer?.ok && ['open', 'fulfilled', 'cancelled', 'expired'].includes(answer.state);
    results[o.id] = { identity: keeperIdentity(o), attemptedAt: now, checkedAt: valid ? now : null, error: !valid, state: valid ? answer.state : null };
  });
  const makers = new Set(pending.filter(o => o.keeper.provider === 'jupiter').map(o => o.keeper.maker).filter(Boolean));
  for (const maker of makers) jobs.push(async () => {
    const answer = await jupiter(maker, { signal });
    const valid = answer?.ok && Array.isArray(answer.orders);
    const live = new Set(valid ? answer.orders.map(o => o.orderKey) : []);
    for (const o of pending.filter(o => o.keeper.provider === 'jupiter' && o.keeper.maker === maker)) {
      const indexed = live.has(o.keeper.orderKey);
      // Absence is neither a fill nor a cancellation receipt. Give indexing time.
      const state = indexed ? 'open' : now - (o.keeper.placedAt || now) >= 120000 ? 'not_open' : null;
      results[o.id] = { identity: keeperIdentity(o), attemptedAt: now, checkedAt: valid ? now : null, error: !valid, state: valid ? state : null };
    }
  });
  let index = 0;
  // At most three read requests in flight, regardless of order count.
  await Promise.all(Array.from({ length: Math.min(3, jobs.length) }, async () => {
    while (index < jobs.length && !signal?.aborted) {
      const job = jobs[index++];
      try { await job(); } catch { /* Network clients normally return ok:false. */ }
    }
  }));
  for (const o of pending) if (!results[o.id]) results[o.id] = { identity: keeperIdentity(o), attemptedAt: now, checkedAt: null, error: true, state: null };
  return results;
}

/** Local record insights, not a profitability score. Venue fills and swap handoffs stay separate. */
export function orderWorkspaceInsights(orders = [], { windowDays = 0, now = Date.now() } = {}) {
  const cutoff = windowDays > 0 ? now - windowDays * 86400000 : -Infinity;
  const list = orders.filter(o => o && (windowDays === 0 || Number(o.createdAt) >= cutoff && Number(o.createdAt) <= now));
  return {
    total: list.length,
    active: list.filter(o => o.status === 'active').length,
    paused: list.filter(o => o.status === 'paused').length,
    history: list.filter(o => !['active', 'paused'].includes(o.status)).length,
    venueFilled: list.filter(o => o.keeper?.state === 'fulfilled').length,
    handoffs: list.filter(o => !o.keeper && o.status === 'filled').length,
    expired: list.filter(o => o.status === 'expired').length,
    cancelled: list.filter(o => o.status === 'cancelled' || o.keeper?.state === 'cancelled').length
  };
}
