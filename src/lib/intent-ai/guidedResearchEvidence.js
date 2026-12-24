import { guidedTimestamp, guidedSourceState } from './guidedReadQuality.js';

// Descriptive research metrics are deliberately separate from current-price
// evidence: they must NEVER make a trade gate eligible or increase its score.
export const RESEARCH_METRIC_UNITS = Object.freeze({
  periodChangePct: 'percent', sampledDrawdownPct: 'percent',
  change7dPct: 'percent', sampleCount: 'count', historySpanDays: 'days',
  indicativeOutput: 'asset-unit', reportedCostUsd: 'USD',
});
export const RESEARCH_SCOPES = ['reference-history', 'venue-history', 'undated-token-samples', 'indicative-route'];
export const RESEARCH_CHECKS = ['IDENTITY_MISMATCH', 'REFRESH_PRICES', 'LOAD_HISTORY', 'REFRESH_HISTORY', 'DATED_HISTORY_REQUIRED', 'REFRESH_ROUTE', 'MARKET_CLOSED', 'VERIFY_COSTS'];
export const RESEARCH_LIMITS = ['REFERENCE_NOT_CONTRACT', 'SAMPLED_NOT_FORECAST', 'NO_FAIR_VALUE_ATTESTATION', 'NO_EXECUTION_ATTESTATION', 'UNDATED_SAMPLES'];
const finite = value => typeof value === 'number' && Number.isFinite(value);
const fresh = (at, now, age = 300000) => finite(at) && at <= now + 60000 && now - at <= age;
const safeText = (value, n = 80) => String(value ?? '').slice(0, n)
  .replace(/0x[a-fA-F0-9]{40}\b/g, '[address omitted]')
  .replace(/\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/g, '[identifier omitted]');
const list = value => Array.isArray(value) ? value : [];

function measuredHistory(raw, now, undated) {
  if (guidedSourceState(raw) === 'unavailable') return [];
  const seen = new Map();
  for (const row of list(raw).slice(-721)) {
    if (guidedSourceState(row) === 'unavailable') continue;
    const t = undated ? row?.t : guidedTimestamp(row?.t);
    if (!finite(t) || !finite(row?.p) || row.p <= 0 || (!undated && (t > now + 60000 || now - t > 95 * 86400000))) continue;
    if (seen.has(t) && seen.get(t) !== row.p) return [];
    seen.set(t, row.p);
  }
  return [...seen].sort((a, b) => a[0] - b[0]).map(([t, p]) => ({ t, p }));
}

/** Exact selected public instruments only. No balances, wallet or user profile. */
export function buildGuidedResearchEvidence(state, catalog, report, { now = Date.now() } = {}) {
  if (!['swap', 'bridge', 'stocks'].includes(state.category)) return null;
  const stock = state.category === 'stocks';
  const model = stock ? report.stockAnalysis : report.pairAnalysis;
  if (!model) return null;
  const checks = new Set(), limits = new Set(['SAMPLED_NOT_FORECAST', 'NO_EXECUTION_ATTESTATION']);
  const facts = [], subjects = [], expiries = [];
  let block = 801;
  const add = (key, value, { title, source, at, scope }) => {
    if (!finite(value)) return;
    facts.push({ id: `E${block++}-${key}`, title: safeText(title), source: safeText(source),
      at: finite(at) ? at : null, key, value, unit: RESEARCH_METRIC_UNITS[key], scope,
      eligible: false, reasons: ['DESCRIPTIVE_NOT_TRADE_EVIDENCE'] });
  };
  const selections = stock ? [model.instrument] : list(model.assets).slice(0, 2);
  for (const [index, asset] of selections.entries()) {
    const role = index === 0 ? 'from' : 'to';
    const expected = (role === 'to' && state.category === 'bridge' ? catalog.destinationTokens : catalog.tokens)?.find(row => row.key === state.values?.[role]);
    const sameAddress = (a, b) => /^0x/i.test(a || '') ? String(a).toLowerCase() === String(b || '').toLowerCase() : (a || null) === (b || null);
    const matches = !!asset && !!expected && (stock
      ? asset.key === expected.key && asset.chainId === expected.chainId && sameAddress(asset.address, expected.address) && asset.mint === expected.mint && asset.referenceId === expected.referenceId
      : String(asset.chain) === String(role === 'to' ? state.values.toChain || state.values.chain : state.values.chain)
        && sameAddress(asset.address, expected.address || expected.mint) && asset.referenceId === (expected.coingeckoId || null));
    if (!matches) { checks.add('IDENTITY_MISMATCH'); continue; }
    const scope = stock ? ({ reference: 'reference-history', venue: 'venue-history', 'token-samples': 'undated-token-samples' }[model.historyScope] || 'reference-history') : 'reference-history';
    const undated = scope === 'undated-token-samples';
    const points = measuredHistory(stock ? model.history : asset.points, now, undated);
    const at = undated ? null : points.at(-1)?.t ?? null;
    const quoteAt = guidedTimestamp(stock ? asset.quoteAt : asset.priceAt);
    const quotePrice = stock ? asset.observedPrice : asset.price;
    if (!finite(quotePrice) || quotePrice <= 0 || !fresh(quoteAt, now)) checks.add('REFRESH_PRICES');
    else expiries.push(quoteAt + 300000);
    if (points.length < (stock ? 10 : 2)) checks.add('LOAD_HISTORY');
    if (undated) checks.add('DATED_HISTORY_REQUIRED');
    else if (points.length >= 2 && !fresh(at, now, (stock ? 36 : 6) * 3600000)) checks.add('REFRESH_HISTORY');
    else if (points.length >= 2) expiries.push(at + (stock ? 36 : 6) * 3600000);
    if (scope === 'reference-history') limits.add('REFERENCE_NOT_CONTRACT');
    if (undated) limits.add('UNDATED_SAMPLES');
    subjects.push({ role, symbol: safeText(expected.symbol, 30), chain: safeText(stock ? asset.chainId : asset.chain, 30),
      referenceId: safeText(asset.referenceId, 90), instrumentType: safeText(stock ? asset.instrumentType : 'token', 30),
      quoteCurrency: safeText(stock ? asset.quoteCurrency : 'USD', 12), historyScope: scope });
    if (points.length < 2) continue;
    const title = `${expected.symbol} · ${scope}`;
    const source = scope === 'venue-history' ? `FBT ${state.action} selected-venue candle adapter` : undated ? 'FBT selected-contract sample adapter' : `FBT selected-reference chart adapter: ${asset.referenceId || 'unknown'}`;
    const meta = { title, source, at, scope };
    let peak = points[0].p, worst = 0;
    for (const point of points) { peak = Math.max(peak, point.p); worst = Math.max(worst, (1 - point.p / peak) * 100); }
    add('periodChangePct', (points.at(-1).p / points[0].p - 1) * 100, meta);
    const span = undated ? null : (at - points[0].t) / 86400000;
    if (stock || (!undated && span >= 7)) add('sampledDrawdownPct', worst, meta);
    add('sampleCount', points.length, meta);
    if (!undated) {
      add('historySpanDays', span, meta);
      const target = at - 7 * 86400000;
      const start = points.reduce((a, b) => Math.abs(b.t - target) < Math.abs(a.t - target) ? b : a);
      if (at > start.t && Math.abs(start.t - target) <= 3600000) add('change7dPct', (points.at(-1).p / start.p - 1) * 100, meta);
    }
  }
  if (subjects.length !== (stock ? 1 : 2)) checks.add('IDENTITY_MISMATCH');
  if (stock) {
    limits.add('NO_FAIR_VALUE_ATTESTATION');
    if (model.instrument?.marketOpen === false) checks.add('MARKET_CLOSED');
  } else {
    const quoteAt = guidedTimestamp(model.quote?.quoteAt);
    const valid = finite(model.quote?.output) && model.quote.output > 0 && typeof model.quote.provider === 'string' && !!model.quote.provider.trim() && fresh(quoteAt, now, 120000);
    if (!valid) checks.add('REFRESH_ROUTE');
    else {
      expiries.push(quoteAt + 120000);
      const meta = { title: `${subjects[1]?.symbol || 'Output'} · indicative route, not execution`, source: model.quote.provider, at: quoteAt, scope: 'indicative-route' };
      add('indicativeOutput', model.quote.output, meta);
      if (finite(model.quote.reportedCostUsd) && model.quote.reportedCostUsd >= 0) add('reportedCostUsd', model.quote.reportedCostUsd, meta);
    }
    checks.add('VERIFY_COSTS');
  }
  const blockers = [...checks].filter(code => code !== 'VERIFY_COSTS');
  return { schema: 'fbt.guided-research-evidence.v1', kind: stock ? 'selected-stock' : 'selected-pair', subjects,
    checks: [...checks], limits: [...limits], facts: checks.has('IDENTITY_MISMATCH') ? [] : facts,
    verdict: blockers.length || (stock && model.verdict !== 'CONDITIONAL_REVIEW') ? 'ABSTAIN' : 'CONDITIONAL_REVIEW',
    validUntil: expiries.length ? Math.min(...expiries) : null, canExecute: false };
}

export function applyGuidedResearchGate(gate, brief) {
  if (!brief || brief.verdict !== 'ABSTAIN') return gate;
  return { ...gate, verdict: 'ABSTAIN', canExecute: false,
    reasons: [...new Set([...(gate.reasons || []), ...brief.checks.filter(code => code !== 'VERIFY_COSTS').map(code => `RESEARCH_${code}`)])] };
}

/** Keep the existing gate or tighten it; descriptive data can never promote it. */
export function attachGuidedResearchEvidence(packet, brief) {
  if (!brief || packet.privateTopic) return packet;
  const result = { ...packet,
    request: { ...packet.request, assets: brief.subjects.map(({ role, symbol }) => ({ role, symbol })) },
    evidenceGate: { ...packet.evidenceGate,
      verdict: brief.verdict === 'ABSTAIN' ? 'ABSTAIN' : packet.evidenceGate.verdict },
    research: { kind: brief.kind, subjects: brief.subjects, checks: brief.checks, limits: brief.limits, verdict: brief.verdict, validUntil: brief.validUntil },
    facts: [...packet.facts.slice(0, 20), ...brief.facts].slice(0, 32),
    truncated: packet.truncated || packet.facts.length > 20 || packet.facts.length + brief.facts.length > 32 };
  while (JSON.stringify(result).length > 6000 && result.facts.length) { result.facts.pop(); result.truncated = true; }
  return result;
}
