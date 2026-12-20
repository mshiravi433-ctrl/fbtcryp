import { guidedSourceState, guidedTimestamp } from './guidedReadQuality.js';

const DAY = 86400000;
const finite = value => typeof value === 'number' && Number.isFinite(value);
const positive = value => finite(value) && value > 0;

/** Public reference history, not an executable DEX pair or contract attestation. */
export function pairHistory(rows, now = Date.now()) {
  if (!Array.isArray(rows) || guidedSourceState(rows) === 'unavailable') return [];
  const points = new Map();
  for (const row of rows) {
    if (guidedSourceState(row) === 'unavailable' || !positive(row.p)) continue;
    const t = guidedTimestamp(row.t);
    if (t && t <= now + 60000 && t >= now - 31 * DAY) points.set(t, { t, p: row.p });
  }
  const result = [...points.values()].sort((a, b) => a.t - b.t).slice(-721);
  return result.length >= 2 && now - result.at(-1).t <= 6 * 3600000 ? result : [];
}
function historyChange(points, days) {
  if (!points.length) return null;
  const end = points.at(-1), target = end.t - days * DAY;
  const tolerance = days === 1 ? 3 * 3600000 : 12 * 3600000;
  const start = points.reduce((a, b) => Math.abs(b.t - target) < Math.abs(a.t - target) ? b : a);
  return Math.abs(start.t - target) <= tolerance && end.t > start.t ? (end.p / start.p - 1) * 100 : null;
}
function drawdown(points) {
  if (points.length < 2 || points.at(-1).t - points[0].t < 7 * DAY) return null;
  let peak = points[0].p, worst = 0;
  for (const point of points) { peak = Math.max(peak, point.p); worst = Math.max(worst, (1 - point.p / peak) * 100); }
  return worst;
}
export function pairAsset(token, market, rows, { chain, now = Date.now() } = {}) {
  const points = pairHistory(rows, now);
  const at = guidedTimestamp(market?.lastUpdated ?? market?.priceAt ?? market?.quoteAt);
  const live = token?.coingeckoId && market?.id === token.coingeckoId && guidedSourceState(market) !== 'unavailable'
    && (['live', 'live-bff'].includes(market?.dataProvenance) || (market?.dataProvenance == null && market?.marketProvider === 'coingecko')) && positive(market?.price)
    && at != null && now - at <= 300000 && at <= now + 60000;
  return { symbol: token?.symbol || '—', address: token?.address || token?.mint || null,
    referenceId: token?.coingeckoId || null, chain, price: live ? market.price : null, priceAt: live ? at : null,
    points, chartAt: points.at(-1)?.t || null, source: live ? String(market.marketProvider || 'FBT public market adapter').slice(0, 80) : null,
    change24h: live && finite(market.change24h) ? market.change24h : historyChange(points, 1),
    change7d: live && finite(market.change7d) ? market.change7d : historyChange(points, 7),
    maxDrawdown: drawdown(points), historyDays: points.length ? (points.at(-1).t - points[0].t) / DAY : 0 };
}

export async function readPairAnalysis(state, catalog, { read, loaders = {}, quote = null, now = Date.now() }) {
  const from = catalog.tokens?.find(t => t.key === state.values.from);
  const to = (state.category === 'bridge' ? catalog.destinationTokens : catalog.tokens)?.find(t => t.key === state.values.to);
  const cache = new Map();
  const fetchAsset = (token, chain) => {
    const id = token?.coingeckoId;
    if (!id) return Promise.resolve(pairAsset(token, null, [], { chain, now }));
    if (!cache.has(id)) cache.set(id, (async () => {
      const [market, chart] = await Promise.all([
        read('pairMarket', async () => {
          if (loaders.markets) {
            const rows = await loaders.markets();
            const matches = (rows || []).filter(row => row.id === id);
            return matches.length === 1 ? matches[0] : null;
          }
          return (await import('../api.js')).getCoin(id);
        }, { assetId: id }),
        read('pairChart', async () => loaders.chart ? loaders.chart({ assetId: id }) : (await import('../api.js')).getChart(id, 30), { assetId: id, days: 30 })
      ]);
      return { market, chart };
    })());
    return cache.get(id).then(({ market, chart }) => pairAsset(token, market, chart, { chain, now }));
  };
  const assets = await Promise.all([fetchAsset(from, state.values.chain), fetchAsset(to, state.values.toChain || state.values.chain)]);
  const comparableRisk = assets.every(asset => asset.maxDrawdown != null)
    && Math.abs(assets[0].points[0].t - assets[1].points[0].t) <= 6 * 3600000
    && Math.abs(assets[0].chartAt - assets[1].chartAt) <= 6 * 3600000;
  const amount = Number(state.values.amount);
  const inputUsd = positive(assets[0].price) && positive(amount) ? amount * assets[0].price : null;
  const quotedOutput = positive(quote?.output) ? quote.output : null;
  const outputUsd = quotedOutput && positive(assets[1].price) ? quotedOutput * assets[1].price : null;
  // Sensitivity only: destination shocks with unchanged source reference price.
  // No calibrated future probability, confidence score, or invented all-in fee.
  const scenarios = positive(inputUsd) && positive(outputUsd) ? [-5, 0, 5].map(move => ({
    move, valueUsd: outputUsd * (1 + move / 100), differenceUsd: outputUsd * (1 + move / 100) - inputUsd,
  })) : [];
  return { schema: 'fbt.pair-analysis.v1', category: state.category, amount: state.values.amount,
    fromChain: state.values.chain, toChain: state.values.toChain || state.values.chain, assets,
    quote, inputUsd: positive(inputUsd) ? inputUsd : null, scenarios, futureLossProbability: null,
    complete: assets.every(asset => asset.price != null && asset.points.length >= 2) && quotedOutput != null,
    referenceOnly: true, comparableRisk, allInCostsKnown: false };
}
