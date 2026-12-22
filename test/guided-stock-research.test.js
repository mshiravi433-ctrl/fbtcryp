import { afterEach, describe, expect, it, vi } from 'vitest';
import { STOCK_RESEARCH_ACTIONS, loadStockResearchCatalog, normalizeStockInstrument, readGuidedStockResearch, stockHistory } from '../src/lib/intent-ai/guidedStockResearch.js';
import { createGuidedState, answerGuided, handoffRoute, validateGuidedField } from '../src/lib/intent-ai/guidedFinance.js';
import { surfaceSteps, surfaceFor } from '../src/lib/intent-ai/guidedSurfaces.js';
import { runGuidedAnalysis } from '../src/lib/intent-ai/guidedAnalysisRuntime.js';
const NOW = Date.now(), DAY = 86400000;
const address = `0x${'1'.repeat(40)}`, otherAddress = `0x${'2'.repeat(40)}`;
const raw = (action, extra = {}) => ({ id: action === 'derivatives' ? 'TSLA-USD' : 'selected', symbol: 'SELECTED', name: 'Selected instrument',
  referenceId: ['ostium', 'robinhood', 'derivatives'].includes(action) ? null : 'selected', chainId: action === 'robinhood' ? 4663 : 'reference',
  ...(action === 'robinhood' ? { address } : {}), instrumentType: ['ostium', 'derivatives'].includes(action) ? 'derivative' : 'equity-token',
  price: 100, quoteAt: NOW, source: 'test-selected-source', change24h: 2, change7d: -1, ...extra });
const history = () => Array.from({ length: 241 }, (_, i) => ({ t: NOW - (240 - i) * 3600000, p: 90 + i / 10, dataProvenance: 'live' }));
const mockHistory = (action) => action === 'ostium' ? { ok: true, data: { provider: 'ostium', marketId: 'selected', resolution: '1D', candles: Array.from({ length: 30 }, (_, i) => ({ startedAt: NOW - (31 - i) * DAY, close: 90 + i })) } } : action === 'robinhood' ? { [address]: [110, 100, 90, 95] } : action === 'derivatives' ? {
  ticker: 'TSLA-USD', resolution: '1DAY', live: true, candles: Array.from({ length: 30 }, (_, i) => ({ startedAt: new Date(NOW - (31 - i) * DAY).toISOString(), close: String(90 + i) })),
} : history();
async function fixture(action, { catalogRows, quote, chart, ...options } = {}) {
  const loaders = { stockCatalog: vi.fn(async () => catalogRows || [raw(action)]),
    stockQuote: vi.fn(async () => quote === undefined ? action === 'robinhood' ? { [address]: { price: 100, at: NOW, source: 'contract-price', change24h: 3 } } : { id: 'selected', price: 100, lastUpdated: NOW, marketProvider: 'test-market', change24h: 2, change7d: -1 } : quote),
    stockHistory: vi.fn(async () => chart === undefined ? mockHistory(action) : chart) };
  const state = createGuidedState('stocks', action);
  const catalog = await loadStockResearchCatalog(state, { loaders });
  const selected = catalog.tokens[0];
  const review = selected ? answerGuided(state, selected.key, catalog) : state;
  return { state: review, catalog, loaders, report: selected ? await readGuidedStockResearch(review, catalog, { loaders, ...options }) : null };
}
afterEach(() => vi.restoreAllMocks());

describe('selected-instrument stock research in all seven sections', () => {
  it.each(STOCK_RESEARCH_ACTIONS)('%s requires an instrument, refreshes that identity and produces focused history/decision data', async action => {
    expect(surfaceSteps({ category: 'stocks', action })).toEqual(['from']);
    expect(createGuidedState('stocks', action).phase).toBe('form');
    const { state, catalog, loaders, report } = await fixture(action);
    expect(state.phase).toBe('review');
    expect(loaders.stockCatalog).toHaveBeenCalledTimes(2);
    expect(report.stockAnalysis.instrument.key).toBe(state.values.from);
    expect(report.stockAnalysis.instrument.symbol).toBe('SELECTED');
    expect(report.stockAnalysis.canExecute).toBe(false);
    expect(report.stockAnalysis.forecastProbability).toBeNull();
    expect(report.stockAnalysis.scenarios).toHaveLength(3);
    expect(handoffRoute(state, catalog)).toBe(surfaceFor(state).route);
    expect(report.stockAnalysis.history.length).toBeGreaterThan(2);
    if (['ostium', 'derivatives'].includes(action)) expect(report.stockAnalysis.closedChange7d).not.toBeNull();
  });
  it('does not price a Solana/commodity token using its reference-share price', async () => {
    const { report, loaders } = await fixture('gold', { catalogRows: [raw('gold', { price: 348, unit: 'etf' })] });
    expect(loaders.stockQuote).not.toHaveBeenCalled();
    expect(report.stockAnalysis.instrument.observedPrice).toBe(348);
    expect(report.stockAnalysis.instrument.unit).toBe('etf');
    expect(report.stockAnalysis.historyScope).toBe('reference');
    expect(report.stockAnalysis.change24h).toBe(2);
    expect(report.stockAnalysis.referenceChange24h).not.toBeNull();
  });
  it('never fabricates dated candles from undated Robinhood contract samples', async () => {
    const { report } = await fixture('robinhood');
    const stock = report.stockAnalysis;
    expect(stock.sampleOnly).toBe(true);
    expect(stock.history.map(p => p.t)).toEqual([0, 1, 2, 3]);
    expect(stock.periodChangePct).toBeCloseTo((95 / 110 - 1) * 100);
    expect(stock.change7d).toBeNull();
    expect(stock.verdict).toBe('ABSTAIN');
  });
  it('fails closed on a wrong contract’s price or history', async () => {
    const { report } = await fixture('robinhood', { quote: { [otherAddress]: { price: 999, at: NOW } }, chart: { [otherAddress]: [100, 200, 300] } });
    expect(report.stockAnalysis.instrument.observedPrice).toBeNull();
    expect(report.stockAnalysis.history).toEqual([]);
    expect(report.stockAnalysis.scenarios).toEqual([]);
  });
  it('does not replace missing reference identity with a symbol-matched or BTC chart', async () => {
    const { report, loaders } = await fixture('tokenized', { catalogRows: [raw('tokenized', { referenceId: null })] });
    expect(loaders.stockHistory).not.toHaveBeenCalled();
    expect(report.stockAnalysis.history).toEqual([]);
    expect(report.stockAnalysis.verdict).toBe('ABSTAIN');
  });
  it('leaves stale/missing-time prices stale even with a current reference chart', async () => {
    for (const quoteAt of [null, NOW - DAY, NOW + DAY]) {
      const { report } = await fixture('gold', { catalogRows: [raw('gold', { quoteAt })] });
      expect(report.stockAnalysis.priceFresh).toBe(false);
      expect(report.stockAnalysis.verdict).toBe('ABSTAIN');
      expect(report.stockAnalysis.scenarios).toEqual([]);
      expect(report.stockAnalysis.history.length).toBeGreaterThan(2);
    }
  });
  it('does not use a static default price or missing boolean/string prices as evidence', () => {
    for (const value of [null, true, '', '100', NaN, Infinity, 0]) {
      expect(normalizeStockInstrument(raw('assets', { price: value, defaultPrice: 100 }), 'assets').observedPrice).toBeNull();
    }
  });
  it('refreshes missing selected records to unknown instead of reusing the old catalog quote', async () => {
    const { catalog, state } = await fixture('gold');
    const report = await readGuidedStockResearch(state, catalog, { loaders: { stockCatalog: async () => [] } });
    expect(report.stockAnalysis.instrument.observedPrice).toBeNull();
    expect(report.stockAnalysis.instrument.quoteAt).toBeNull();
    expect(report.stockAnalysis.verdict).toBe('ABSTAIN');
  });
  it('rejects same-symbol market substitution and excludes still-forming/wrong-market derivative candles', async () => {
    const wrong = await fixture('tokens', { quote: { id: 'wrong', price: 999, lastUpdated: NOW } });
    expect(wrong.report.stockAnalysis.instrument.observedPrice).not.toBe(999);
    const mismatch = await fixture('derivatives', { chart: { ...mockHistory('derivatives'), ticker: 'OTHER-USD' } });
    expect(mismatch.report.stockAnalysis.history).toEqual([]);
    const partial = await fixture('derivatives', { chart: { ...mockHistory('derivatives'), candles: [...mockHistory('derivatives').candles, { startedAt: new Date(NOW - 1000).toISOString(), close: '999' }] } });
    expect(partial.report.stockAnalysis.history.some(p => p.p === 999)).toBe(false);
  });
  it('accepts the real dYdX adapter’s numeric candle timestamps as well as ISO timestamps', async () => {
    const chart = mockHistory('derivatives');
    chart.candles = chart.candles.map(row => ({ ...row, startedAt: Date.parse(row.startedAt) }));
    const { report } = await fixture('derivatives', { chart });
    expect(report.stockAnalysis.history).toHaveLength(30);
    expect(report.stockAnalysis.closedChange7d).not.toBeNull();
  });
  it('refuses duplicate identities rather than picking one conflicting descriptor', async () => {
    const cat = await loadStockResearchCatalog({ action: 'gold' }, { loaders: { stockCatalog: async () => [raw('gold'), raw('gold', { price: 900 })] } });
    expect(cat.tokens).toEqual([]);
  });
  it('keeps historical closed-market charts without claiming their old quote is fresh', async () => {
    const past = history().map(p => ({ ...p, t: p.t - 3 * DAY }));
    const { report } = await fixture('gold', { chart: past, catalogRows: [raw('gold', { quoteAt: NOW - 3 * DAY })] });
    expect(report.stockAnalysis.history).toHaveLength(241);
    expect(report.stockAnalysis.priceFresh).toBe(false);
    expect(report.stockAnalysis.verdict).toBe('ABSTAIN');
  });
  it('never reports a tradeable review when the venue explicitly says market closed', async () => {
    const { report } = await fixture('ostium', { catalogRows: [raw('ostium', { isMarketOpen: false, to: 'EUR' })] });
    expect(report.stockAnalysis.instrument.quoteCurrency).toBe('EUR');
    expect(report.stockAnalysis.verdict).toBe('ABSTAIN');
  });
  it('rejects conflicting, offline and future history, preserving genuine ordered observations', () => {
    expect(stockHistory([{ t: NOW, p: 1 }, { t: NOW, p: 2 }])).toEqual([]);
    expect(stockHistory([{ t: NOW + DAY, p: 1 }, { t: NOW, p: 1, offline: true }])).toEqual([]);
    expect(stockHistory(history().reverse())).toHaveLength(241);
  });
  it('prevents a different section’s saved selection from passing validation', async () => {
    const { catalog, state } = await fixture('gold');
    expect(validateGuidedField('from', state.values.from, { state: { ...state, action: 'tokens' }, catalog })).toBe(false);
  });
  it.each([
    { ok: true, data: { ...mockHistory('ostium').data, marketId: 'other' } },
    { ok: true, data: { ...mockHistory('ostium').data, provider: 'other' } },
    { ok: true, data: { ...mockHistory('ostium').data, live: false } },
    { ok: true, data: { ...mockHistory('ostium').data, resolution: '60' } },
  ])('rejects mismatched or unavailable Ostium candle evidence %#', async chart => {
    const { report } = await fixture('ostium', { chart });
    expect(report.stockAnalysis.history).toEqual([]);
    expect(report.stockAnalysis.verdict).toBe('ABSTAIN');
  });
  it('preserves a zero-valued numeric venue market identity', () => {
    expect(normalizeStockInstrument(raw('ostium', { id: 0 }), 'ostium').instrumentId).toBe('0');
  });
  it('does not silently replace an unavailable instrument universe with general crypto tokens', async () => {
    const cat = await loadStockResearchCatalog({ category: 'stocks', action: 'tokenized' }, { loaders: { stockCatalog: async () => { throw Error('offline'); } } });
    expect(cat.tokens).toEqual([]);
    expect(cat.catalogUnavailable).toBe(true);
  });
  it('keeps the optional provider grounded in the selected asset and skips unrelated Cortex/OHLC reads', async () => {
    const { state, catalog, loaders } = await fixture('gold');
    const gateway = vi.fn(async () => ({ ok: false })), cortexTick = vi.fn(), closedCandles = vi.fn();
    const report = await runGuidedAnalysis(state, catalog, { loaders: { ...loaders, closedCandles }, gateway, cortexTick });
    expect(report.stockAnalysis.instrument.symbol).toBe('SELECTED');
    expect(cortexTick).not.toHaveBeenCalled();
    expect(closedCandles).not.toHaveBeenCalled();
    expect(gateway).toHaveBeenCalledOnce();
    expect(gateway.mock.calls[0][0].user).toContain('SELECTED');
    expect(report.advisory?.external).not.toBe(true);
  });
});
