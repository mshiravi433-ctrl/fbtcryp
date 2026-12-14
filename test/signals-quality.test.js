import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearApiCache, getChart, getCoin, normalizeCoin } from '../src/lib/api.js';
import { normalizeCoin as normalizeServerCoin } from '../server/providers.js';
import { computeSignalCard } from '../src/lib/signalEngine.js';
import { analyze } from '../src/lib/ai.js';
import { DAY_MS } from '../src/lib/signalTime.js';
import { CLOCK_SKEW_MS, QUOTE_MAX_AGE_MS, readSignalQuality, signalAlertEligible, signalLifecycle, sourceTimestamp } from '../src/lib/signalQuality.js';
import { evaluateSignalAlerts, recordSignal, settleHistory, updateHistoryValidity } from '../src/lib/signalStore.js';

const NOW = 1_800_000_000_000;
const coin = { id: 'bitcoin', symbol: 'BTC', price: 100, lastUpdated: NOW - 30_000, dataProvenance: 'live' };
const card = (extra = {}) => ({ status: 'READY', coin, at: NOW, timeframe: 7, tradeDirection: 'up', target: 110, stop: 95,
  confidence: 80, classification: 'BUY', dataQuality: { quoteAsOf: coin.lastUpdated, seriesAsOf: NOW - 3600_000, intervalDays: 1 / 24 }, ...extra });
const row = (extra = {}) => ({ schemaVersion: 2, quoteCurrency: 'usd', id: 'test', coinId: 'bitcoin', symbol: 'BTC', ts: NOW,
  horizon: 7, direction: 'up', stop: 95, entryPrice: 100, settled: false, ...extra });

beforeEach(() => {
  const values = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) });
  clearApiCache();
});
afterEach(() => { clearApiCache(); vi.unstubAllGlobals(); });

describe('source time is not fetch or analysis time', () => {
  it.each([null, undefined, '', 'now', '1800000000000', 1_800_000_000, Infinity, NaN, false])('refuses an ambiguous source time %s', (time) => {
    expect(sourceTimestamp(time)).toBeNull();
  });
  it('accepts an upstream ISO timestamp and millisecond timestamp', () => {
    expect(sourceTimestamp(new Date(NOW).toISOString())).toBe(NOW);
    expect(sourceTimestamp(NOW)).toBe(NOW);
  });
  it('preserves last_updated on client and server bulk market normalizers', () => {
    const raw = { id: 'bitcoin', symbol: 'btc', current_price: 100, last_updated: new Date(NOW).toISOString() };
    expect(normalizeCoin(raw).lastUpdated).toBe(raw.last_updated);
    expect(normalizeServerCoin(raw).lastUpdated).toBe(raw.last_updated);
    expect(normalizeCoin({}).lastUpdated).toBeNull();
  });
  it('a newly generated analysis cannot refresh an old quote', () => {
    const input = card({ at: NOW + 20 * 60_000 });
    const quality = readSignalQuality(input, input.at);
    expect(quality.quote.state).toBe('stale');
    expect(quality.quote.asOf).toBe(coin.lastUpdated);
    expect(quality.state).toBe('stale');
  });
  it('a recent analysis with no source clock has unknown freshness', () => {
    expect(readSignalQuality(card({ coin: { price: 100, dataProvenance: 'live' }, dataQuality: null }), NOW).state).toBe('unknown');
  });
  it('reports quote and chart ages independently', () => {
    const quality = readSignalQuality(card(), NOW);
    expect(quality).toMatchObject({ state: 'fresh', quote: { ageMs: 30_000 }, series: { ageMs: 3600_000 } });
  });
  it('respects the quote threshold without rounding old data into fresh', () => {
    const q = card({ dataQuality: { quoteAsOf: NOW - QUOTE_MAX_AGE_MS, seriesAsOf: NOW } });
    expect(readSignalQuality(q, NOW).quote.state).toBe('fresh');
    expect(readSignalQuality(q, NOW + 1).quote.state).toBe('stale');
  });
  it('caps chart tolerance at six hours even for daily candles', () => {
    expect(readSignalQuality(card({ dataQuality: { seriesAsOf: NOW - 7 * 3600_000, intervalDays: 1 } }), NOW).series.state).toBe('stale');
  });
  it('a future provider clock is unknown rather than a negative fresh age', () => {
    expect(readSignalQuality(card({ dataQuality: { quoteAsOf: NOW + CLOCK_SKEW_MS + 1 } }), NOW).quote.state).toBe('unknown');
  });
  it('small clock skew is bounded to age zero', () => {
    expect(readSignalQuality(card({ dataQuality: { quoteAsOf: NOW + CLOCK_SKEW_MS } }), NOW).quote.ageMs).toBe(0);
  });
  it.each(['stale', 'offline'])('explicit provider state %s wins over recent timestamps', (state) => {
    expect(readSignalQuality(card({ coin: { ...coin, dataProvenance: state } }), NOW).state).toBe(state);
    expect(readSignalQuality(card({ dataQuality: { ...card().dataQuality, seriesProvenance: state } }), NOW).state).toBe(state);
  });
  it('the coin API preserves stale headers instead of stamping the quote current', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(coin), { headers: { 'x-data-stale': '1' } })));
    const result = await getCoin('bitcoin');
    expect(result.lastUpdated).toBe(coin.lastUpdated);
    expect(result.dataProvenance).toBe('stale');
  });
  it('the chart API preserves stale metadata for objects and tuple rows', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify([{ t: NOW, p: 100 }, [NOW - 3600_000, 99]]), { headers: { 'x-data-stale': '1' } })));
    const result = await getChart('bitcoin', 30);
    expect(result.every((r) => r.dataProvenance === 'stale')).toBe(true);
    expect(result[1]).toMatchObject({ t: NOW - 3600_000, p: 99 });
  });
  it('engine includes original source clocks, not its calculation clock', () => {
    const series = Array.from({ length: 100 }, (_, i) => 100 + i + Math.sin(i));
    const result = computeSignalCard({ coin: { ...coin, change24h: 3, change7d: 8 }, series, analysis: analyze(series), now: NOW,
      seriesAsOf: NOW - 3600_000, intervalDays: 1 / 24 });
    expect(result.status).toBe('READY');
    expect(result.dataQuality.quoteAsOf).toBe(coin.lastUpdated);
    expect(result.dataQuality.seriesAsOf).toBe(NOW - 3600_000);
  });
});

describe('issued snapshot lifecycle', () => {
  it('expires at the original horizon, not when the UI is revisited', () => {
    const r = row();
    expect(signalLifecycle(r, { now: NOW + DAY_MS })).toMatchObject({ state: 'active', expiresAt: NOW + 7 * DAY_MS });
    expect(signalLifecycle(r, { now: NOW + 7 * DAY_MS }).state).toBe('expired');
  });
  it.each([
    { direction: 'up', stop: 95, p: 94 },
    { direction: 'down', stop: 105, p: 106 }
  ])('invalidates the correct side of an observed stop %j', ({ direction, stop, p }) => {
    expect(signalLifecycle(row({ direction, stop }), { now: NOW + 60_000, observation: { t: NOW + 60_000, p } }).state).toBe('invalidated');
  });
  it.each([
    { t: NOW - 1, p: 90 },
    { t: NOW + 60_000, p: 90, offline: true },
    { t: NOW + 60_000, p: 90, dataProvenance: 'stale' },
    { t: NOW + 60_000, p: 90, dataProvenance: 'offline' },
    { p: 90 }, { t: NOW + 60_000, p: 0 },
    { t: NOW + 60_000, p: 98 }
  ])('does not invent a stop breach from unusable or unbreached evidence %j', (observation) => {
    expect(signalLifecycle(row(), { now: NOW + 60_000, observation }).state).toBe('active');
  });
  it('does not use an old historical quote as a live stop event', () => {
    expect(signalLifecycle(row(), { now: NOW + DAY_MS, observation: { t: NOW + 60_000, p: 90 } }).state).toBe('active');
  });
  it('a quote after the horizon cannot retroactively invalidate the snapshot', () => {
    expect(signalLifecycle(row(), { now: NOW + 8 * DAY_MS, observation: { t: NOW + 8 * DAY_MS, p: 90 } }).state).toBe('expired');
  });
  it('unknown issuance time is not labelled active', () => {
    expect(signalLifecycle({ stop: 95, horizon: 7 }, { now: NOW }).state).toBe('unknown');
  });
  it('records an observed breach once and does not erase it on recovery', () => {
    const history = [row()];
    const next = updateHistoryValidity({ history, quotes: { bitcoin: { t: NOW + 60_000, p: 94 } }, now: NOW + 60_000 });
    expect(next[0]).toMatchObject({ invalidatedAt: NOW + 60_000, invalidatedPrice: 94, validity: 'invalidated' });
    const recovered = updateHistoryValidity({ history: next, quotes: { bitcoin: { t: NOW + 120_000, p: 110 } }, now: NOW + 120_000 });
    expect(recovered).toBe(next);
    expect(signalLifecycle(recovered[0], { now: NOW + 120_000 }).state).toBe('invalidated');
  });
  it('stop invalidation is separate from the directional deadline result', () => {
    const invalid = { ...row(), invalidatedAt: NOW + 60_000, invalidatedPrice: 94, validity: 'invalidated' };
    const [result] = settleHistory({ history: [invalid], observations: { bitcoin: [{ t: NOW + 7 * DAY_MS, p: 110 }] }, now: NOW + 7 * DAY_MS });
    expect(result.result).toBe('success');
    expect(result.invalidatedAt).toBe(invalid.invalidatedAt);
    expect(result.drawdownPct).toBeNull();
  });
  it('does not revise settled or legacy records during live monitoring', () => {
    const history = [row({ settled: true }), row({ schemaVersion: undefined })];
    expect(updateHistoryValidity({ history, quotes: { bitcoin: { t: NOW + 60_000, p: 90 } }, now: NOW + 60_000 })).toBe(history);
  });
});

describe('freshness gates', () => {
  it('fresh quote and chart permit a derived signal alert', () => {
    expect(signalAlertEligible(card(), 'confidence', NOW)).toBe(true);
  });
  it('quote-based alerts do not require an invented sparkline timestamp', () => {
    const c = card({ dataQuality: { quoteAsOf: coin.lastUpdated } });
    expect(signalAlertEligible(c, 'price', NOW)).toBe(true);
    expect(signalAlertEligible(c, 'confidence', NOW)).toBe(false);
  });
  it.each(['price', 'confidence', 'riskChange', 'volume', 'whale', 'smartMoney'])('stale inputs cannot fire %s alerts', (kind) => {
    expect(signalAlertEligible(card(), kind, NOW + 30 * 60_000)).toBe(false);
  });
  it('an expired or previously invalidated card cannot fire alerts', () => {
    expect(signalAlertEligible(card(), 'price', NOW + 8 * DAY_MS)).toBe(false);
    expect(signalAlertEligible(card({ invalidatedAt: NOW }), 'price', NOW)).toBe(false);
  });
  it('the alert evaluator applies freshness before changing cooldown state', () => {
    const alerts = [{ id: 'a', symbol: 'BTC', active: true, kind: 'confidence', condition: 'above', value: 50 }];
    const no = evaluateSignalAlerts({ alerts, signals: [card()], now: NOW + 30 * 60_000 });
    expect(no.fired).toEqual([]);
    expect(no.next[0].firedAt).toBeUndefined();
    expect(evaluateSignalAlerts({ alerts, signals: [card()], now: NOW }).fired.length).toBe(1);
  });
  it('explicit stale series cannot enter a new ledger snapshot', () => {
    expect(recordSignal(card({ dataQuality: { ...card().dataQuality, seriesProvenance: 'stale' } }), NOW)).toEqual([]);
  });
  it('registration does not restart the horizon of an already issued snapshot', () => {
    const c = card({ coin: { ...coin, lastUpdated: null }, dataQuality: { intervalDays: 1 / 24 } });
    const [entry] = recordSignal(c, NOW + DAY_MS);
    expect(entry.ts).toBe(NOW);
    expect(entry.dueAt).toBe(NOW + 7 * DAY_MS);
  });
  it('an invalid evaluation clock cannot label inputs fresh or permit an alert', () => {
    expect(readSignalQuality(card(), NaN).state).toBe('unknown');
    expect(signalLifecycle(card(), { now: NaN }).state).toBe('unknown');
    expect(signalAlertEligible(card(), 'price', NaN)).toBe(false);
  });
  it('unknown provenance is stored honestly and never treated as a fresh alert source', () => {
    const c = card({ coin: { ...coin, lastUpdated: null }, dataQuality: { intervalDays: 1 / 24 } });
    const [entry] = recordSignal(c, NOW);
    expect(entry.dataQuality).toEqual(c.dataQuality);
    expect(readSignalQuality(c, NOW).state).toBe('unknown');
    expect(signalAlertEligible(c, 'confidence', NOW)).toBe(false);
  });
});
