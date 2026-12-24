import { guidedSourceState, guidedTimestamp } from './guidedReadQuality.js';
import { pairAsset } from './guidedPairAnalysis.js';

export const STOCK_RESEARCH_ACTIONS = ['tokenized', 'robinhood', 'gold', 'assets', 'tokens', 'ostium', 'derivatives'];
const rows = value => Array.isArray(value) ? value : [];
const finite = value => typeof value === 'number' && Number.isFinite(value);
const price = value => finite(value) && value > 0 ? value : null;
const safeId = value => typeof value === 'string' && /^[a-z0-9-]{1,90}$/.test(value) ? value : null;
const evm = value => /^0x[a-fA-F0-9]{40}$/.test(value || '');
const mint = value => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value || '');
const clip = (value, n = 100) => String(value ?? '').slice(0, n);
async function bounded(fn, ms = 18000) {
  let timer;
  try { return await Promise.race([Promise.resolve().then(fn), new Promise((_, reject) => { timer = setTimeout(() => reject(Error('STOCK_READ_TIMEOUT')), ms); })]); }
  finally { clearTimeout(timer); }
}

/** The seven stock sections use their existing page adapters, never a ticker search. */
async function stockUniverse(action) {
  if (['tokenized', 'gold'].includes(action)) {
    const body = await (await import('../solanaAssetsClient.js')).getSolanaAssets();
    if (guidedSourceState(body) === 'unavailable') return [];
    return rows(body[action === 'gold' ? 'commodities' : 'equities'])
      .filter(row => mint(row.mint) && finite(row.liquidity) && row.liquidity >= 25000)
      .map(row => ({ ...row, chainId: 'solana', source: 'Jupiter Tokens v2 via FBT', price: row.usdPrice, referenceId: row.coingeckoId,
        instrumentType: action === 'gold' ? 'commodity-token' : 'equity-token', quoteAt: row.quoteAt ?? row.updatedAt ?? null }));
  }
  if (action === 'robinhood') return (await (await import('../stockTokens.js')).loadStockTokenUniverse({ chainId: 4663 }))
    .filter(row => row.equity && evm(row.address)).map(row => ({ ...row, chainId: 4663, instrumentType: 'equity-token' }));
  if (action === 'assets') return rows(await (await import('../rwaTokens.js')).fetchRwaMarketplace()).map(row => ({
    ...row, instrumentType: row.category === 'credit' ? 'protocol-token' : 'rwa-token', referenceId: row.coingeckoId,
    // Marketplace defaultPrice and symbol-joined prices are NOT live evidence.
    price: null, usdPrice: null, change24h: null, change7d: null, quoteAt: null,
  }));
  if (action === 'tokens') return rows(await (await import('../api.js')).getCategory('rwa', { perPage: 100, strict: true }))
    .filter(row => !row.offline && row.dataProvenance !== 'offline').map(row => ({ ...row, referenceId: row.id, chainId: 'reference',
      quoteAt: row.lastUpdated, source: row.marketProvider || 'FBT RWA market adapter', instrumentType: 'protocol-token' }));
  if (action === 'ostium') {
    const body = await (await import('../ostium.js')).getOstiumMarkets();
    if (guidedSourceState(body) === 'unavailable') return [];
    return rows(body.pairs).map(row => ({ ...row, id: row.pairId, symbol: row.name, chainId: 42161, price: row.mid,
      quoteAt: row.timestampSeconds, source: 'Ostium public market feed', instrumentType: 'derivative' }));
  }
  if (action === 'derivatives') {
    const body = await (await import('../dydx.js')).getDydxMarkets();
    if (guidedSourceState(body) === 'unavailable') return [];
    return rows(body.markets).map(row => ({ ...row, id: row.ticker, symbol: row.ticker, chainId: 'dydx',
      price: row.oraclePrice, quoteAt: row.raw?.updatedAt ?? null, source: 'dYdX indexer', instrumentType: 'derivative' }));
  }
  return [];
}
export function normalizeStockInstrument(row, action) {
  if (!row || !STOCK_RESEARCH_ACTIONS.includes(action) || !clip(row.symbol).trim()) return null;
  const address = evm(row.address) ? row.address : null;
  const solanaMint = mint(row.mint) ? row.mint : null;
  const identity = address?.toLowerCase() || solanaMint || safeId(row.referenceId || row.coingeckoId) || clip(row.id ?? row.pairId ?? row.ticker);
  const chainId = String(row.chainId || 'reference');
  if (!identity || /[\s<>]/.test(identity)) return null;
  return { key: `${action}:${chainId}:${identity}`, symbol: clip(row.symbol, 30), name: clip(row.name || row.symbol, 100), chainId,
    address, mint: solanaMint, referenceId: safeId(row.referenceId || row.coingeckoId),
    instrumentId: clip(row.id ?? row.pairId ?? row.ticker, 90), instrumentType: ['equity-token', 'commodity-token', 'rwa-token', 'protocol-token', 'derivative'].includes(row.instrumentType) ? row.instrumentType : (['ostium', 'derivatives'].includes(action) ? 'derivative' : 'rwa-token'),
    quoteCurrency: action === 'derivatives' ? 'USD' : row.to ? clip(row.to, 12) : 'USD',
    unit: clip(row.unit || (['ostium', 'derivatives'].includes(action) ? 'venue-quote' : 'token'), 30),
    observedPrice: guidedSourceState(row) !== 'unavailable' ? price(row.price ?? row.usdPrice) : null,
    quoteAt: guidedTimestamp(row.quoteAt ?? row.lastUpdated), source: clip(row.source || row.marketProvider),
    change24h: finite(row.change24h) ? row.change24h : null, change7d: finite(row.change7d) ? row.change7d : null,
    liquidityUsd: finite(row.liquidity ?? row.liquidityUsd) ? (row.liquidity ?? row.liquidityUsd) : null,
    marketOpen: typeof row.isMarketOpen === 'boolean' ? row.isMarketOpen : null,
    freezeAuthority: row.freezeAuthority === null ? false : row.freezeAuthority ? true : null };
}
export async function loadStockResearchCatalog(state, { loaders = {} } = {}) {
  if (!STOCK_RESEARCH_ACTIONS.includes(state.action)) return { chains: [], tokens: [], destinationTokens: [], stockResearch: true };
  try {
    const data = await bounded(() => loaders.stockCatalog ? loaders.stockCatalog({ action: state.action }) : stockUniverse(state.action));
    const normalized = rows(data).map(row => normalizeStockInstrument(row, state.action)).filter(Boolean);
    const counts = new Map();
    for (const row of normalized) counts.set(row.key, (counts.get(row.key) || 0) + 1);
    const tokens = normalized.filter(row => counts.get(row.key) === 1);
    return { chains: [...new Set(tokens.map(row => row.chainId))].map(id => ({ id, name: id === 'solana' ? 'Solana' : id === '4663' ? 'Robinhood Chain' : id === 'dydx' ? 'dYdX' : id })), tokens, destinationTokens: [], stockResearch: true, catalogUnavailable: !tokens.length };
  } catch {
    return { chains: [], tokens: [], destinationTokens: [], stockResearch: true, catalogUnavailable: true };
  }
}

export function stockHistory(raw, { now = Date.now() } = {}) {
  const unique = new Map();
  for (const row of rows(raw)) {
    const at = guidedTimestamp(row?.t);
    if (!at || at > now + 60000 || now - at > 95 * 86400000 || guidedSourceState(row) === 'unavailable' || !price(row.p)) continue;
    if (unique.has(at) && unique.get(at) !== row.p) return [];
    unique.set(at, row.p);
  }
  // Old/closed-market observations can be charted as HISTORY, never as a fresh quote.
  return [...unique].sort((a, b) => a[0] - b[0]).slice(-721).map(([t, p]) => ({ t, p }));
}
function sampleStats(points) {
  if (points.length < 2) return { periodChangePct: null, drawdownPct: null };
  let peak = points[0].p, drawdownPct = 0;
  for (const point of points) { peak = Math.max(peak, point.p); drawdownPct = Math.max(drawdownPct, (1 - point.p / peak) * 100); }
  return { periodChangePct: (points.at(-1).p / points[0].p - 1) * 100, drawdownPct };
}

export async function readGuidedStockResearch(state, catalog, options = {}) {
  const { locale = 'en', loaders = {} } = options, now = Date.now();
  const report = { metrics: [], lines: [], warnings: [], followups: [], charts: [], pools: [], sources: [], reads: [], readAt: now };
  const read = async (name, fn) => {
    try {
      const result = await bounded(fn);
      const usable = guidedSourceState(result) !== 'unavailable';
      report.reads.push({ name, status: usable ? 'observed' : 'unavailable' });
      return usable ? result : null;
    } catch {
      report.reads.push({ name, status: 'unavailable', code: 'STOCK_SOURCE_UNAVAILABLE' });
      return null;
    }
  };
  const selected = catalog.tokens?.find(token => token.key === state.values?.from);
  if (!selected) throw Error('SELECT_STOCK_INSTRUMENT');
  // Refresh the selected identity; an old catalog record is not a new quote.
  const refreshed = await loadStockResearchCatalog(state, { loaders });
  const current = refreshed.tokens.find(token => token.key === selected.key);
  const instrument = { ...selected, observedPrice: current?.observedPrice ?? null, quoteAt: current?.quoteAt ?? null,
    change24h: current?.change24h ?? null, change7d: current?.change7d ?? null, liquidityUsd: current?.liquidityUsd ?? null,
    source: current?.source || null, marketOpen: current?.marketOpen ?? null, freezeAuthority: current?.freezeAuthority ?? null };
  report.reads.push({ name: 'selected-stock-identity', status: current ? 'observed' : 'unavailable' });
  let history = [], historyScope = 'unavailable', sampleOnly = false;
  if (current && state.action === 'robinhood') {
    const quoted = await read('selected-contract-price', () => loaders.stockQuote ? loaders.stockQuote(instrument) : import('../stockPrices.js').then(api => api.loadStockTokenPrices([instrument], { chainId: 4663 })));
    const row = quoted?.[instrument.address?.toLowerCase()];
    instrument.observedPrice = price(row?.price); instrument.quoteAt = guidedTimestamp(row?.at);
    instrument.change24h = finite(row?.change24h) ? row.change24h : null; instrument.change7d = null; instrument.source = clip(row?.source);
    const chart = await read('selected-contract-history', () => loaders.stockHistory ? loaders.stockHistory(instrument) : import('../stockCharts.js').then(api => api.loadStockTokenCharts([instrument], { chainId: 4663 })));
    const samples = chart?.[instrument.address?.toLowerCase()];
    // Adapter exposes real samples but no sample timestamps: never invent dates.
    if (Array.isArray(samples) && samples.length >= 3 && samples.every(p => price(p))) {
      history = samples.slice(-168).map((p, t) => ({ t, p })); historyScope = 'token-samples'; sampleOnly = true;
    }
  } else if (current && state.action === 'ostium') {
    const envelope = await read('selected-venue-candles', () => loaders.stockHistory ? loaders.stockHistory(instrument) : import('../futuresClient.js').then(api => api.getFuturesCandles({ provider: 'ostium', market: instrument.instrumentId, resolution: '1D', limit: 90 })));
    const data = envelope?.ok === true ? envelope.data : null;
    const candles = data?.provider === 'ostium' && String(data.marketId) === instrument.instrumentId && data.resolution === '1D' ? rows(data.candles) : [];
    history = stockHistory(candles.map(row => ({ t: (guidedTimestamp(row.startedAt) || NaN) + 86400000, p: Number(row.close) })).filter(row => row.t <= now), { now });
    if (history.length) historyScope = 'venue';
  } else if (current && state.action === 'derivatives') {
    const envelope = await read('selected-venue-candles', () => loaders.stockHistory ? loaders.stockHistory(instrument) : import('../dydx.js').then(api => api.getDydxCandles(instrument.instrumentId, '1DAY', 90)));
    const candles = envelope?.ticker === instrument.instrumentId && envelope?.resolution === '1DAY' ? rows(envelope.candles) : [];
    history = stockHistory(candles.map(row => ({ t: (guidedTimestamp(row.startedAt) || NaN) + 86400000, p: Number(row.close) })).filter(row => row.t <= now), { now });
    if (history.length) historyScope = 'venue';
  } else if (current && instrument.referenceId) {
    const id = instrument.referenceId;
    const data = await read('selected-reference-history', () => loaders.stockHistory ? loaders.stockHistory(instrument) : import('../api.js').then(api => api.getChart(id, 30)));
    history = stockHistory(data, { now });
    if (history.length) historyScope = 'reference';
    // Only protocol-token/reference catalogs are repriced from this reference.
    // Never substitute a reference share price for a Solana mint's token price.
    if (['tokens', 'assets'].includes(state.action)) {
      const coin = await read('selected-reference-price', () => loaders.stockQuote ? loaders.stockQuote(instrument) : import('../api.js').then(api => api.getCoin(id)));
      if (coin?.id === id && guidedSourceState(coin) !== 'unavailable') {
        instrument.observedPrice = price(coin.price); instrument.quoteAt = guidedTimestamp(coin.lastUpdated);
        instrument.change24h = finite(coin.change24h) ? coin.change24h : null;
        instrument.change7d = finite(coin.change7d) ? coin.change7d : null;
        instrument.source = clip(coin.marketProvider || 'FBT selected reference adapter');
      }
    }
  }
  if (!history.length && !report.reads.some(row => /history|candles/.test(row.name))) report.reads.push({ name: 'selected-instrument-history', status: 'not-consulted', code: 'NO_VERIFIED_HISTORY_ADAPTER' });
  const age = instrument.quoteAt == null ? null : now - instrument.quoteAt;
  const fresh = price(instrument.observedPrice) != null && age != null && age >= -60000 && age <= 300000;
  const stats = sampleStats(history);
  const recentHistory = !sampleOnly && history.length >= 10 && now - history.at(-1).t <= 36 * 3600000;
  const reference = instrument.referenceId && !sampleOnly ? pairAsset({ coingeckoId: instrument.referenceId }, null, history, { now }) : null;
  const closedChange = days => {
    if (historyScope !== 'venue' || history.length < 2) return null;
    const end = history.at(-1), target = end.t - days * 86400000;
    const start = history.reduce((a, b) => Math.abs(b.t - target) < Math.abs(a.t - target) ? b : a);
    return Math.abs(start.t - target) <= 3600000 && end.t > start.t ? (end.p / start.p - 1) * 100 : null;
  };
  const stock = { instrument, history, historyScope, sampleOnly, ...stats,
    priceFresh: fresh, change24h: fresh ? instrument.change24h : null, change7d: fresh ? instrument.change7d : null,
    closedChange24h: closedChange(1), closedChange7d: closedChange(7),
    referenceChange24h: reference?.change24h ?? null, referenceChange7d: reference?.change7d ?? null,
    verdict: fresh && recentHistory && instrument.marketOpen !== false ? 'CONDITIONAL_REVIEW' : 'ABSTAIN',
    forecastProbability: null, canExecute: false,
    scenarios: fresh ? [-5, 0, 5].map(move => ({ move, price: instrument.observedPrice * (1 + move / 100) })) : [] };
  const { assessSelectedMarketOpportunity } = await import('./guidedOpportunityResearch.js');
  stock.opportunity = assessSelectedMarketOpportunity({ history, priceFresh: fresh, scope: historyScope, marketOpen: instrument.marketOpen, liquidityUsd: instrument.liquidityUsd });
  report.reads.push({ name: 'selected-stock-opportunity-risk-engine', status: 'local' });
  report.stockAnalysis = stock;
  report.sources = [...new Set(report.reads.filter(row => row.status === 'observed').map(row => row.name))];
  const { buildGuidedReportModel } = await import('./guidedReportModel.js');
  report.presentation = buildGuidedReportModel(state, report, { locale, catalog,
    spec: { en: `Selected instrument: ${instrument.symbol}`, fa: `دارایی انتخاب‌شده: ${instrument.symbol}`, reader: 'selectedStock' },
    data: { name: instrument.name, symbol: instrument.symbol, id: instrument.referenceId || instrument.instrumentId,
      chainId: instrument.chainId, address: instrument.address, mint: instrument.mint, unit: instrument.unit,
      source: instrument.source, at: instrument.quoteAt,
      priceUsd: fresh && instrument.quoteCurrency === 'USD' ? instrument.observedPrice : null, markPrice: fresh && instrument.quoteCurrency !== 'USD' ? instrument.observedPrice : null, change24h: stock.change24h,
      change7dPct: stock.change7d, liquidityUsd: instrument.liquidityUsd } });
  return report;
}
