import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyzeGuided } from '../src/lib/intent-ai/guidedFinanceData.js';
import { runGuidedAnalysis } from '../src/lib/intent-ai/guidedAnalysisRuntime.js';
import { guidedCatalog } from '../src/lib/intent-ai/guidedFinanceCatalog.js';
import { createGuidedState, handoffRoute } from '../src/lib/intent-ai/guidedFinance.js';
import { pairAsset, pairHistory, readPairAnalysis } from '../src/lib/intent-ai/guidedPairAnalysis.js';
import { resolveSwapAddressHandoff } from '../src/lib/swapHandoff.js';
const now = Date.now(), DAY = 86400000;
const from = { key: 'a', symbol: 'AAA', coingeckoId: 'asset-a', address: `0x${'1'.repeat(40)}`, decimals: 6 };
const to = { key: 'b', symbol: 'BBB', coingeckoId: 'asset-b', address: `0x${'2'.repeat(40)}`, decimals: 6 };
const catalog = { chains: [{ id: '1', name: 'Ethereum' }, { id: '8453', name: 'Base' }], chainName: 'Ethereum', tokens: [from, to], destinationTokens: [{ ...to, key: 'dest' }] };
const state = { ...createGuidedState('swap', 'swap'), phase: 'review', values: { chain: '1', from: 'a', to: 'b', amount: '100' } };
const market = (id, extra = {}) => ({ id, price: id === 'asset-a' ? 2 : 10, dataProvenance: 'live', lastUpdated: now, change24h: -2, change7d: 4, ...extra });
const history = (id) => Array.from({ length: 241 }, (_, i) => ({ t: now - (240 - i) * 3600000, p: (id === 'asset-a' ? 2 : 10) * (1 + (i < 120 ? i : 240 - i) / 1000), dataProvenance: 'live' }));
export const loadersForPair = () => ({
  quote: vi.fn(async () => ({ amountOut: '19', source: 'test-route', quotedAt: Date.now() })),
  pairMarket: vi.fn(async ({ assetId }) => market(assetId)),
  pairChart: vi.fn(async ({ assetId }) => history(assetId)),
});
afterEach(() => vi.restoreAllMocks());

describe('pair-specific swap and bridge research', () => {
  it('reads only the exact two references and keeps both token histories and changes', async () => {
    const loaders = loadersForPair();
    const report = await analyzeGuided(state, catalog, { loaders });
    expect(loaders.pairMarket.mock.calls.map(([q]) => q.assetId).sort()).toEqual(['asset-a', 'asset-b']);
    expect(loaders.pairChart.mock.calls.map(([q]) => q.assetId).sort()).toEqual(['asset-a', 'asset-b']);
    expect(report.pairAnalysis.assets.map(a => a.change24h)).toEqual([-2, -2]);
    expect(report.pairAnalysis.assets[1].points).toHaveLength(241);
    expect(report.pairAnalysis.quote.output).toBe(19);
    expect(report.pairAnalysis.inputUsd).toBe(200);
    expect(report.pairAnalysis.scenarios.map(s => s.differenceUsd)).toEqual([-19.5, -10, -0.5]);
    expect(report.pairAnalysis.allInCostsKnown).toBe(false);
    expect(report.pairAnalysis.futureLossProbability).toBeNull();
  });
  it('does not turn a stale/missing timestamp or offline price into dollar profit', async () => {
    for (const extra of [{ lastUpdated: null }, { lastUpdated: now - DAY }, { lastUpdated: now + DAY }, { offline: true }, { dataProvenance: 'stale' }]) {
      const asset = pairAsset(to, market('asset-b', extra), history('asset-b'), { now });
      expect(asset.price).toBeNull();
    }
    const report = await analyzeGuided(state, catalog, { loaders: { ...loadersForPair(), pairMarket: async ({ assetId }) => market(assetId, { lastUpdated: null }) } });
    expect(report.pairAnalysis.scenarios).toEqual([]);
    expect(report.pairAnalysis.inputUsd).toBeNull();
  });
  it('rejects wrong-ID and boolean/string prices and preserves a legitimate zero daily change', () => {
    expect(pairAsset(to, market('wrong-id'), [], { now }).price).toBeNull();
    expect(pairAsset(to, market('asset-b', { price: '10' }), [], { now }).price).toBeNull();
    expect(pairAsset(to, market('asset-b', { price: true }), [], { now }).price).toBeNull();
    const asset = pairAsset(to, market('asset-b', { change24h: 0, change7d: null }), history('asset-b'), { now });
    expect(asset.change24h).toBe(0);
    expect(asset.change7d).not.toBeNull();
  });
  it('accepts the documented direct CoinGecko adapter only with an exact identity and a fresh timestamp', () => {
    const direct = market('asset-b', { dataProvenance: undefined, marketProvider: 'coingecko' });
    expect(pairAsset(to, direct, [], { now }).price).toBe(10);
    expect(pairAsset(to, { ...direct, lastUpdated: null }, [], { now }).price).toBeNull();
    expect(pairAsset(to, { ...direct, offline: true }, [], { now }).price).toBeNull();
  });
  it('does not rank historical risk across unmatched sample windows', async () => {
    const read = async (name, fn, context) => name === 'pairMarket' ? market(context.assetId) : history(context.assetId).filter(point => context.assetId === 'asset-a' || point.t >= now - 8 * DAY);
    const report = await readPairAnalysis(state, catalog, { read, now });
    expect(report.assets.every(asset => asset.maxDrawdown != null)).toBe(true);
    expect(report.comparableRisk).toBe(false);
  });
  it('never substitutes a ticker match or BTC for an unknown reference', async () => {
    const read = vi.fn();
    const out = await readPairAnalysis(state, { ...catalog, tokens: [{ ...from, coingeckoId: null }, { ...to, coingeckoId: null }] }, { read, now });
    expect(read).not.toHaveBeenCalled();
    expect(out.assets.every(a => a.price === null && a.points.length === 0)).toBe(true);
  });
  it('does not fabricate history from stale, offline, future, negative or duplicate rows', () => {
    expect(pairHistory(history('asset-b').map(row => ({ ...row, offline: true })), now)).toEqual([]);
    expect(pairHistory(history('asset-b').map(row => ({ ...row, t: row.t - 30 * DAY })), now)).toEqual([]);
    expect(pairHistory([{ t: now + DAY, p: 1 }, { t: now, p: -10 }], now)).toEqual([]);
    expect(pairHistory([{ t: now - 1000, p: 1 }, { t: now, p: 2 }, { t: now, p: 2 }], now)).toHaveLength(2);
  });
  it('requires a week of sampled history for drawdown and never infers a probability from it', () => {
    const short = pairAsset(to, null, [{ t: now - 1000, p: 20 }, { t: now, p: 10 }], { now });
    expect(short.maxDrawdown).toBeNull();
    const full = pairAsset(to, null, [{ t: now - 8 * DAY, p: 20 }, { t: now, p: 10 }], { now });
    expect(full.maxDrawdown).toBe(50);
  });
  it('still delivers pair risk research without a wallet or a valid quote', async () => {
    const report = await analyzeGuided(state, catalog, { loaders: { ...loadersForPair(), quote: async () => { throw new Error('NO_ROUTE'); } } });
    expect(report.pairAnalysis.assets).toHaveLength(2);
    expect(report.pairAnalysis.scenarios).toEqual([]);
    expect(report.pairAnalysis.quote).toBeNull();
  });
  it('shares identical reference reads across bridge networks without treating a transfer as yield', async () => {
    const bridge = { ...state, category: 'bridge', action: 'bridge', values: { ...state.values, toChain: '8453', to: 'dest' } };
    const loaders = { ...loadersForPair(), quote: async () => ({ toAmount: '19000000', toolName: 'bridge-test', quotedAt: now, totalCostUsd: 1 }) };
    const report = await analyzeGuided(bridge, catalog, { loaders });
    expect(report.pairAnalysis.quote.output).toBe(19);
    expect(report.pairAnalysis.toChain).toBe('8453');
    expect(report.pairAnalysis.quote.reportedCostUsd).toBe(1);
    const query = new URL(handoffRoute(bridge, catalog), 'https://example.org').searchParams;
    expect(Object.fromEntries(query)).toEqual({ fromChain: '1', toChain: '8453', token: 'AAA', toToken: 'BBB', amount: '100' });
    const read = vi.fn(async (name, fn) => name === 'pairMarket' ? market('asset-a') : history('asset-a'));
    const same = await readPairAnalysis(bridge, { ...catalog, destinationTokens: [{ ...from, key: 'dest' }] }, { read, now });
    expect(read).toHaveBeenCalledTimes(2);
    expect(same.assets.map(a => a.chain)).toEqual(['1', '8453']);
  });
  it('uses explicit, pinned bridge reference mappings, not a runtime symbol guess', async () => {
    const result = await guidedCatalog({ category: 'bridge', values: { chain: '1', toChain: '8453' } });
    expect(result.tokens.find(t => t.symbol === 'USDC').coingeckoId).toBe('usd-coin');
    expect(result.destinationTokens.find(t => t.symbol === 'USDC').coingeckoId).toBe('usd-coin');
  });
  it('skips unrelated market/Cortex/OHLC reads while preserving the grounded provider path', async () => {
    const cortexTick = vi.fn(), closedCandles = vi.fn(), gateway = vi.fn(async () => ({ ok: false }));
    const report = await runGuidedAnalysis(state, catalog, { cortexTick, gateway, loaders: { ...loadersForPair(), closedCandles } });
    expect(cortexTick).not.toHaveBeenCalled();
    expect(closedCandles).not.toHaveBeenCalled();
    expect(gateway).toHaveBeenCalledOnce();
    expect(gateway.mock.calls[0][0].user).toContain('AAA');
    expect(gateway.mock.calls[0][0].user).toContain('BBB');
    expect(report.pairAnalysis).toBeTruthy();
    expect(report.advisory?.external).not.toBe(true);
  });
});

describe('exact pair handoff into the swap page', () => {
  const stable = { key: 'stable', symbol: 'USDT', address: `0x${'3'.repeat(40)}` };
  const native = { key: 'native', symbol: 'ETH', native: true, address: null };
  const resolve = (query, overrides = {}) => resolveSwapAddressHandoff({ params: new URLSearchParams(query), chainId: 1, knownTokens: [from, to, stable, native], curated: [from, to, stable, native], importToken: vi.fn(async () => { throw new Error('Unexpected import'); }), ...overrides });
  it('never replaces an explicitly addressed input with the default stablecoin', async () => {
    const result = await resolve({ fromAddress: from.address, toAddress: to.address, from: 'AAA', to: 'BBB', amount: '12.345678' });
    expect(result.fromToken).toBe(from);
    expect(result.toToken).toBe(to);
    expect(result.amount).toBe('12.345678');
  });
  it('preserves an explicit native input alongside an addressed output', async () => {
    const result = await resolve({ from: 'ETH', toAddress: to.address, amount: '0.1' });
    expect(result.fromToken).toBe(native);
    expect(result.toToken).toBe(to);
  });
  it('preserves addressed input and native output, and supports the old output-only stable default', async () => {
    expect((await resolve({ fromAddress: from.address, to: 'ETH' })).toToken).toBe(native);
    expect((await resolve({ toAddress: to.address })).fromToken).toBe(stable);
  });
  it('fails closed on failed imports or identity mismatches, never yielding half a pair', async () => {
    const address = `0x${'4'.repeat(40)}`;
    await expect(resolve({ fromAddress: address, toAddress: to.address })).rejects.toThrow();
    await expect(resolve({ fromAddress: address, toAddress: to.address }, { importToken: async () => from })).rejects.toThrow('HANDOFF_IDENTITY_MISMATCH');
  });
  it.each(['NaN', 'Infinity', '-10', '1e3', '0', '12 ETH'])('rejects invalid handoff amounts: %s', async amount => {
    expect((await resolve({ fromAddress: from.address, toAddress: to.address, amount })).amount).toBeNull();
  });
});
