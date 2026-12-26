import { guidedSourceState, guidedTimestamp, guidedTemporalState } from './guidedReadQuality.js';
import { boundedRead } from './guidedFinanceData.js';
const rows = v => Array.isArray(v) ? v : [];
const finite = v => typeof v === 'number' && Number.isFinite(v);
const positive = v => { const value = typeof v === 'string' && /^\d+(?:\.\d+)?$/.test(v) ? Number(v) : v; return finite(value) && value > 0 ? value : null; };
export const futuresProviders = action => action === 'dydx' ? ['dydx'] : ['onchain', 'long', 'short'].includes(action) ? ['drift'] : ['drift', 'ostium'];
async function universe(provider) {
  return provider === 'dydx' ? (await import('../dydx.js')).getDydxMarkets() : (await import('../futuresClient.js')).getFuturesMarkets(provider);
}
export function normalizeFuturesInstrument(row, provider, action) {
  const id = String(row.marketId ?? row.ticker ?? ''), symbol = String(row.symbol || row.ticker || '');
  if (!id || !symbol || !/^[a-zA-Z0-9_./:-]{1,80}$/.test(id) || guidedSourceState(row) === 'unavailable') return null;
  return { key: `${action}:${provider}:${id}`, instrumentId: id, symbol, name: `${symbol} · ${provider}`, provider,
    chainId: provider === 'dydx' ? 'dydx' : provider === 'ostium' ? '42161' : 'solana',
    price: positive(row.mid ?? row.markPrice ?? row.oraclePrice), quoteAt: guidedTimestamp(row.priceAt ?? row.quoteAt ?? row.raw?.updatedAt),
    maxLeverage: positive(row.maxLeverage), openInterestUsd: finite(row.openInterestUsd) ? row.openInterestUsd : null,
    volume24hUsd: finite(row.volume24hUsd ?? row.volume24H) ? row.volume24hUsd ?? row.volume24H : null,
    fundingAprPct: finite(row.fundingAprPct) ? row.fundingAprPct : null,
    fundingRate: finite(row.nextFundingRate) ? row.nextFundingRate : null,
    fundingBasis: String(row.fundingBasis || (provider === 'dydx' ? 'next funding rate; interval not attested here' : 'not reported')).slice(0, 180),
    spreadBps: finite(row.spreadBps) ? row.spreadBps : null,
    open: row.isMarketOpen === true || row.status === 'ACTIVE', source: `${provider} public venue adapter` };
}
export async function loadFuturesResearchCatalog(state, { loaders = {} } = {}) {
  const reads = [];
  const buckets = await Promise.all(futuresProviders(state.action).map(async provider => {
    try {
      const body = await boundedRead(() => loaders.futuresCatalog ? loaders.futuresCatalog(provider) : universe(provider), 20000);
      if (guidedTemporalState(body) === 'unavailable') throw Error('VENUE_UNAVAILABLE');
      reads.push({ name: provider, status: 'observed' });
      return rows(body.data?.markets ?? body.markets).map(row => normalizeFuturesInstrument(row, provider, state.action)).filter(Boolean);
    } catch { reads.push({ name: provider, status: 'unavailable' }); return []; }
  }));
  const all = buckets.flat(), counts = new Map();
  for (const r of all) counts.set(r.key, (counts.get(r.key) || 0) + 1);
  const tokens = all.filter(r => counts.get(r.key) === 1);
  return { chains: [], tokens, destinationTokens: [], futuresResearch: true, reads: reads.map(r => r.status === 'observed' && !tokens.some(t => t.provider === r.name) ? { ...r, status: 'partial' } : r), catalogUnavailable: !tokens.length };
}
export function futuresHistory(body, instrument, now = Date.now()) {
  if (guidedTemporalState(body) === 'unavailable') return [];
  const data = body.data ?? body;
  // A conflicting provider/market envelope cannot be disguised as the selection.
  if ((data.provider && data.provider !== instrument.provider) || (body.provider && body.provider !== instrument.provider) || (data.marketId != null && String(data.marketId) !== instrument.instrumentId) || (data.ticker && data.ticker !== instrument.instrumentId)) return [];
  if (data.resolution != null && !['60', '1HOUR', '1h', '60m'].includes(String(data.resolution))) return [];
  const map = new Map();
  for (const c of rows(data.candles)) {
    const t = guidedTimestamp(c.startedAt ?? c.t ?? c.timestamp), p = positive(c.close ?? c.p);
    if (!t || !p || t + 3600000 > now || now - t > 31 * 86400000 || guidedSourceState(c) === 'unavailable') continue;
    if (map.has(t) && map.get(t) !== p) return [];
    map.set(t, p);
  }
  return [...map].sort((a, b) => a[0] - b[0]).slice(-500).map(([t, p]) => ({ t, p }));
}
export function futuresScenarios({ margin, leverage, price }) {
  if (![margin, leverage, price].every(v => finite(v) && v > 0) || leverage > 100 || margin > 1e12) return [];
  return [-5, -1, 0, 1, 5].map(move => ({ move, price: price * (1 + move / 100),
    longUsd: margin * leverage * move / 100, shortUsd: -margin * leverage * move / 100 }));
}
export async function readGuidedFuturesResearch(state, catalog, { locale = 'en', loaders = {} } = {}) {
  const now = Date.now(), fa = locale.startsWith('fa');
  const selected = catalog.tokens?.find(r => r.key === state.values?.from);
  if (!selected) throw Error('SELECT_EXACT_FUTURES_MARKET');
  const fresh = await loadFuturesResearchCatalog(state, { loaders });
  const instrument = fresh.tokens.find(r => r.key === selected.key) || { ...selected, price: null, quoteAt: null, open: false };
  const reads = fresh.reads.map(r => ({ ...r, name: `futures-${r.name}` }));
  let history = [];
  try {
    const body = await boundedRead(() => loaders.futuresHistory ? loaders.futuresHistory(instrument) : instrument.provider === 'dydx'
      ? import('../dydx.js').then(api => api.getDydxCandles(instrument.instrumentId, '1HOUR', 200))
      : import('../futuresClient.js').then(api => api.getFuturesCandles({ provider: instrument.provider, market: instrument.instrumentId, resolution: '60', limit: 200 })), 20000);
    history = futuresHistory(body, instrument, now);
    reads.push({ name: 'selected-venue-closed-candles', status: history.length >= 2 ? 'observed' : 'unavailable' });
  } catch { reads.push({ name: 'selected-venue-closed-candles', status: 'unavailable' }); }
  const priceFresh = !!instrument.price && !!instrument.quoteAt && now - instrument.quoteAt <= 300000 && instrument.quoteAt <= now + 60000;
  const leverage = Number(state.values.leverage), margin = Number(state.values.budget);
  const leverageValid = finite(leverage) && leverage >= 1 && leverage <= 100 && !!instrument.maxLeverage && leverage <= instrument.maxLeverage;
  let peak = history[0]?.p, drawdownPct = null;
  for (const p of history) { peak = Math.max(peak, p.p); drawdownPct = Math.max(drawdownPct || 0, (1 - p.p / peak) * 100); }
  const historyFresh = history.length >= 24 && now - history.at(-1).t <= 3 * 3600000;
  const verdict = priceFresh && historyFresh && instrument.open && leverageValid ? 'CONDITIONAL_REVIEW' : 'ABSTAIN';
  const missing = [!priceFresh && 'FRESH_VENUE_QUOTE', !historyFresh && 'RECENT_CLOSED_HISTORY', !instrument.open && 'OPEN_MARKET', !leverageValid && 'VALID_LEVERAGE', 'NET_COSTS_AND_ACCOUNT_MARGIN'].filter(Boolean);
  const futures = { instrument, history, priceFresh, historyFresh, leverageValid, leverage, margin, verdict, drawdownPct,
    periodChangePct: history.length >= 2 ? (history.at(-1).p / history[0].p - 1) * 100 : null,
    scenarios: priceFresh && leverageValid ? futuresScenarios({ margin, leverage, price: instrument.price }) : [],
    opportunity: verdict === 'ABSTAIN' ? 'WAIT_FOR_EVIDENCE' : 'COMPARE_BOTH_SIDES_NOT_A_SIGNAL', missing,
    canExecute: false, liquidationPrice: null, forecastProbability: null };
  const report = { metrics: [], lines: [], warnings: [], followups: [], charts: [], pools: [], sources: [instrument.source], reads, readAt: now, futuresAnalysis: futures };
  const { buildGuidedReportModel } = await import('./guidedReportModel.js');
  report.presentation = buildGuidedReportModel(state, report, { locale, catalog,
    spec: { en: `${instrument.symbol} · ${instrument.provider}`, fa: `${instrument.symbol} · ${instrument.provider}`, reader: 'selectedFutures' },
    data: { name: instrument.symbol, marketId: instrument.instrumentId, source: instrument.source, at: instrument.quoteAt,
      markPrice: priceFresh ? instrument.price : null, openInterestUsd: priceFresh ? instrument.openInterestUsd : null,
      volume24hUsd: priceFresh ? instrument.volume24hUsd : null, fundingAprPct: priceFresh ? instrument.fundingAprPct : null } });
  report.warnings.push(fa ? 'سناریوها فرضی و سود/زیان ناخالص قرارداد خطی‌اند؛ کارمزد، فاندینگ، لغزش و لیکوییدشدن لحاظ نشده‌اند. قیمت لیکویید بدون وضعیت حساب حدس زده نمی‌شود.' : 'Hypothetical linear-contract gross P&L only, before fees, funding, slippage and liquidation. Liquidation cannot be inferred without account state.');
  return report;
}
