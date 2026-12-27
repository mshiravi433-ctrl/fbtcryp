/** Structural provenance checks, NOT source authentication or factual proof.
 * Keep model prose, memory and arbitrary context fields out of evidence.
 */
export const OBSERVATION_MAX_AGE_MS = 15 * 60_000;
export function evidenceTimestamp(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null;
  if (typeof value !== 'string' || !value.trim()) return null;
  if (/^\d{12,14}$/.test(value)) return Number(value);
  if (!/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}
export function evidenceNumber(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(value))) return null;
  const number = Number(value);
  return Number.isFinite(number) && Math.abs(number) <= Number.MAX_SAFE_INTEGER ? number : null;
}
export function observationProvenance(row, { now = Date.now(), maxAgeMs = OBSERVATION_MAX_AGE_MS, client = false } = {}) {
  const status = String(row?.dataStatus || '').toLowerCase();
  const source = typeof row?.source === 'string' ? row.source.trim().slice(0, 160) : '';
  const at = evidenceTimestamp(row?.at ?? row?.asOf ?? row?.timestamp);
  const fresh = at !== null && now - at >= -60_000 && now - at <= maxAgeMs;
  return { usable: Boolean(source && fresh && (status === 'live' || status === 'observed' || (client && status === 'client'))),
    source: source || null, at, dataStatus: status || 'unknown' };
}
export function eligibleWebSource(row) {
  if (!row || typeof row !== 'object' || ![1, 2, 3].includes(evidenceNumber(row.tier))) return false;
  if (['stale', 'failed', 'error', 'unverified', 'deprecated'].includes(String(row.status || row.dataStatus || '').toLowerCase())) return false;
  try {
    const url = new URL(row.url);
    return url.protocol === 'https:' && !url.username && !url.password
      && typeof row.title === 'string' && row.title.trim().length > 2
      && typeof row.snippet === 'string' && row.snippet.trim().length > 8;
  } catch { return false; }
}
export function observedMarketPrices(context = {}, options = {}) {
  const market = context?.market;
  if (!observationProvenance(market, options).usable) return {};
  const prices = Object.create(null);
  for (const [symbol, raw] of Object.entries(market?.priceMap || {}).slice(0, 80)) {
    const value = evidenceNumber(raw);
    if (/^[A-Z][A-Z0-9.-]{0,14}$/.test(symbol) && value !== null && value > 0) prices[symbol] = value;
  }
  return prices;
}
/** Only allowlisted observation values; JSON timestamps/IDs and dialogue are
 * not numbers an answer is permitted to present as financial observations. */
export function collectNumericEvidence({ context = {}, knowledge = [], sources = [] } = {}, options = {}) {
  const parts = [], origins = [];
  const prices = observedMarketPrices(context, options);
  for (const [symbol, value] of Object.entries(prices)) parts.push(`${symbol} price ${value}`);
  if (Object.keys(prices).length) {
    origins.push('market-observation');
    const change = evidenceNumber(context?.market?.change24hPct);
    if (change !== null) parts.push(`market change ${change}%`);
  }
  const portfolio = context?.portfolio;
  if (observationProvenance(portfolio, { ...options, client: true }).usable) {
    const value = evidenceNumber(portfolio?.totalValueUsd);
    if (value !== null && value >= 0) { parts.push(`portfolio total ${value}`); origins.push('portfolio-observation'); }
    for (const row of (Array.isArray(portfolio?.holdings) ? portfolio.holdings : []).slice(0, 20)) {
      for (const key of ['amount', 'valueUsd']) {
        const number = evidenceNumber(row?.[key]);
        if (number !== null && number >= 0) parts.push(`${key} ${number}`);
      }
    }
  }
  for (const row of (Array.isArray(context?.yields) ? context.yields : []).slice(0, 40)) {
    if (!observationProvenance(row, options).usable) continue;
    const apy = evidenceNumber(row.apy), tvl = evidenceNumber(row.tvlUsd);
    if (apy !== null) { parts.push(`yield ${apy}%`); origins.push('yield-observation'); }
    if (tvl !== null && tvl >= 0) parts.push(`tvl ${tvl}`);
  }
  for (const row of (Array.isArray(knowledge) ? knowledge : []).slice(0, 24)) {
    if (row?.status !== 'verified' || !row.id) continue;
    parts.push(String(row.title || '').slice(0, 200), String(row.body || '').slice(0, 6000), String(row.bodyEn || '').slice(0, 6000));
    origins.push('verified-knowledge');
  }
  for (const row of (Array.isArray(sources) ? sources : []).slice(0, 16)) {
    if (!eligibleWebSource(row)) continue;
    // Publication time is not inferred from retrieval time. Search snippets
    // are attributed material, not proof that a current event really occurred.
    parts.push(String(row.title).slice(0, 200), String(row.snippet).slice(0, 2000));
    origins.push('attributed-web-excerpt');
  }
  return { corpus: parts.join('\n'), origins: [...new Set(origins)], factualAccuracyVerified: false };
}
