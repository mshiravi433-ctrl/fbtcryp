/** Evidence from actual data reads, never a key-presence or model-quality claim.
 * Fixed identifiers only; no URLs, queries, headers, bodies or raw errors stored.
 */
const DEFINITIONS = Object.freeze({
  'coingecko-prices': { name: 'CoinGecko prices', capability: 'asset-id-quotes', auth: false },
  'coinlore-prices': { name: 'CoinLore price backup', capability: 'allowlisted-major-usd-quotes', auth: false },
  'jina-search': { name: 'Jina search', capability: 'web-search-excerpts', auth: true },
  'ddg-instant': { name: 'DuckDuckGo Instant Answers', capability: 'background-reference-not-live-news', auth: false },
  'news-feeds': { name: 'News RSS feeds', capability: 'attributed-headlines', auth: false },
});
const observations = new Map();
const CODES = new Set(['OK', 'PARTIAL_DATA', 'NO_USABLE_DATA', 'HTTP_401', 'HTTP_403', 'HTTP_429', 'HTTP_5XX', 'HTTP_ERROR', 'TIMEOUT', 'ABORTED', 'NETWORK', 'INVALID_JSON', 'TOO_LARGE', 'INVALID_SHAPE']);
export function externalErrorCode(error) {
  const status = Number(error?.status);
  if ([401, 403, 429].includes(status)) return `HTTP_${status}`;
  if (status >= 500) return 'HTTP_5XX';
  if (status >= 400) return 'HTTP_ERROR';
  const code = String(error?.code || '');
  if (code.includes('TIMEOUT')) return 'TIMEOUT';
  if (code === 'ABORTED') return 'ABORTED';
  if (code === 'INVALID_PRICE_RESPONSE') return 'INVALID_SHAPE';
  if (code.includes('INVALID_JSON')) return 'INVALID_JSON';
  if (code.includes('TOO_LARGE')) return 'TOO_LARGE';
  return 'NETWORK';
}
export function recordExternalRead(id, { ok = false, code = ok ? 'OK' : 'NO_USABLE_DATA', partial = false, count = 0, at = Date.now() } = {}) {
  if (!Object.hasOwn(DEFINITIONS, id) || code === 'ABORTED') return;
  const previous = observations.get(id) || {};
  observations.set(id, { at, ok: ok === true, partial: partial === true,
    code: CODES.has(code) ? code : 'NETWORK', count: Math.max(0, Math.min(10000, Number.isFinite(count) ? Math.floor(count) : 0)),
    lastSuccessAt: ok ? at : previous.lastSuccessAt || null,
    lastFailureAt: ok ? previous.lastFailureAt || null : at });
}
export function aiExternalConnectionStatus({ now = Date.now(), env = process.env } = {}) {
  return { schema: 'fbt.ai-external-connections.v1', scope: 'same-instance-observed-data-reads',
    liveProbePerformed: false, modelQualityMeasured: false, expiresAfterMs: 300000,
    connections: Object.entries(DEFINITIONS).map(([id, definition]) => {
      const row = observations.get(id), fresh = row && now >= row.at && now - row.at <= 300000;
      const configured = !definition.auth || Boolean(String(env.JINA_API_KEY || env.JINA_KEY || '').trim());
      return { id, name: definition.name, capability: definition.capability, configured,
        status: !fresh ? (row ? 'expired' : 'unknown') : !configured ? 'not-configured' : row.ok ? (row.partial ? 'degraded' : 'observed-working') : 'unavailable',
        ...(row ? { ...row, observationFresh: Boolean(fresh) } : { observationFresh: false }),
        // No public claim of reachability after the evidence expires.
        reachable: Boolean(configured && fresh && row.ok), inferenceCalled: false };
    }) };
}
export function resetExternalConnectionsForTests() { observations.clear(); }
