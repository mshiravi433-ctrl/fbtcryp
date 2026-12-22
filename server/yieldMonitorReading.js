/** A monitor compares observed annual APY, never realised wallet profit.
 * Only the canonical, safety-filtered pools feed is a supported input.
 */
export function yieldMonitorReading(feed, { now = Date.now() } = {}) {
  if (!feed || !Array.isArray(feed.pools)) return { error: 'YIELDS_INVALID_RESPONSE' };
  const at = typeof feed.at === 'number' ? feed.at : NaN;
  if (feed.freshness === 'STALE' || !Number.isFinite(at) || now - at > 60 * 60_000 || at - now > 5 * 60_000) return { error: 'YIELDS_STALE' };
  if (feed.dataStatus === 'unavailable') return { error: 'YIELDS_UNAVAILABLE' };
  const pools = feed.pools.filter(pool => pool && pool.freshness !== 'STALE'
    && (typeof pool.apy === 'number' || typeof pool.apy === 'string') && String(pool.apy).trim()
    && Number.isFinite(Number(pool.apy)) && Number(pool.apy) > 0)
    .sort((a, b) => Number(b.apy) - Number(a.apy));
  if (!pools.length) return { error: 'YIELDS_NO_ELIGIBLE_POOLS' };
  const snapshot = pool => ({ id: String(pool.id || '').slice(0, 100), project: String(pool.project || '').slice(0, 80),
    symbol: String(pool.symbol || '').slice(0, 120), chain: String(pool.chain || '').slice(0, 40), apy: Number(pool.apy),
    source: String(pool.source || feed.source || 'yield-feed').slice(0, 40), risk: ['low', 'medium', 'high'].includes(pool.risk) ? pool.risk : null });
  return { value: Number(pools[0].apy), evidence: { unit: 'APY_PERCENT_PER_YEAR', observedAt: at,
    partial: feed.partial === true || feed.dataStatus === 'partial', truncated: feed.truncated === true,
    pool: snapshot(pools[0]), topPools: pools.slice(0, 3).map(snapshot) } };
}
