/** Descriptive opportunity readiness, not a trading signal or a probability.
 * Uses exact selected identity's sample; reference history stays reference.
 */
export function assessSelectedMarketOpportunity({ history = [], priceFresh = false, scope = 'unavailable', marketOpen = null, liquidityUsd = null } = {}) {
  const points = history.filter(p => typeof p.p === 'number' && Number.isFinite(p.p) && p.p > 0);
  const returns = points.slice(1).map((p, i) => p.p / points[i].p - 1);
  const mean = returns.length ? returns.reduce((a, b) => a + b, 0) / returns.length : null;
  const sampleVolatilityPct = returns.length >= 2 ? Math.sqrt(returns.reduce((sum, r) => sum + (r - mean) ** 2, 0) / (returns.length - 1)) * 100 : null;
  let peak = points[0]?.p, drawdownPct = null;
  for (const point of points) { peak = Math.max(peak, point.p); drawdownPct = Math.max(drawdownPct || 0, (1 - point.p / peak) * 100); }
  const blockers = [!priceFresh && 'FRESH_PRICE_REQUIRED', points.length < 10 && 'MORE_HISTORY_REQUIRED', marketOpen === false && 'MARKET_CLOSED', scope === 'reference' && 'REFERENCE_NOT_CONTRACT', liquidityUsd == null && 'EXIT_LIQUIDITY_UNKNOWN', 'ALL_IN_COSTS_UNVERIFIED'].filter(Boolean);
  return { schema: 'fbt.selected-opportunity.v1', sampleCount: points.length,
    sampleMovePct: points.length >= 2 ? (points.at(-1).p / points[0].p - 1) * 100 : null,
    sampleVolatilityPct, drawdownPct, scope, blockers, verdict: 'RESEARCH_ONLY',
    forecastProbability: null, expectedProfitUsd: null, canExecute: false };
}
