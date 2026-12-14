import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getChart, clearApiCache } from '../src/lib/api.js';
import { analyze, volatility } from '../src/lib/ai.js';
import { verdict } from '../src/lib/verdict.js';
import { computeSignalCard, computeHorizonRisks } from '../src/lib/signalEngine.js';
import { DAY_MS, horizonBars, sparkSignalSeries, timedSignalSeries, signalReference } from '../src/lib/signalTime.js';
import { MAX_SETTLEMENT_LAG_MS, performance, recordSignal, settleHistory } from '../src/lib/signalStore.js';

const TS = 1_800_000_000_000;
const coin = { id: 'bitcoin', symbol: 'BTC', price: 100, change24h: 3, change7d: 8, volume: 1e9, mcap: 1e10, dataProvenance: 'live' };
const series = Array.from({ length: 400 }, (_, i) => 100 + i * 0.1 + Math.sin(i / 5));
const signal = (extra = {}) => ({ status: 'READY', coin, timeframe: 7, classification: 'SELL', tradeDirection: 'down', confidence: 60, ...extra });
const record = (extra = {}) => recordSignal(signal(extra), TS).at(-1);
const evaluate = (row, price, time = row.dueAt, now = row.dueAt + DAY_MS) => settleHistory({ history: [row], observations: { bitcoin: [{ t: time, p: price }] }, now });

beforeEach(() => {
  const values = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) });
});

afterEach(() => vi.unstubAllGlobals());

describe('signal time units', () => {
  it.each([1, 7, 30])('converts %s days to hourly and compacted 4-hour bars', (days) => {
    expect(horizonBars(days, 1 / 24)).toBe(days * 24);
    expect(horizonBars(days, 1 / 6)).toBe(days * 6);
  });
  it('uses timestamp cadence rather than chart length', () => {
    const input = timedSignalSeries(series.map((p, i) => ({ t: TS + i * 3_600_000, p })));
    expect(input.intervalDays).toBe(1 / 24);
    expect(input.series).toEqual(series);
  });
  it('does not make timestamps from untimed prices', () => {
    expect(timedSignalSeries(series).series).toEqual([]);
  });
  it('does not compress a missing observation into a regular bar', () => {
    const rows = series.slice(0, 10).map((p, i) => ({ t: TS + i * 3_600_000, p }));
    rows.splice(5, 1);
    expect(timedSignalSeries(rows).series).toEqual(series.slice(6, 10));
  });
  it('drops the extra near-now partial bar', () => {
    const rows = series.slice(0, 10).map((p, i) => ({ t: TS + i * 3_600_000, p }));
    rows.push({ t: rows.at(-1).t + 60_000, p: 999 });
    expect(timedSignalSeries(rows).series).toEqual(series.slice(0, 10));
  });
  it('tags the actual API chart fallback so it cannot settle history', async () => {
    clearApiCache();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('upstream unavailable')));
    const rows = await getChart('bitcoin', 30);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.offline === true)).toBe(true);
    expect(timedSignalSeries(rows).series).toEqual([]);
    clearApiCache();
  });
  it('rejects synthetic chart samples', () => {
    expect(timedSignalSeries(series.map((p, i) => ({ t: TS + i * 3_600_000, p, offline: true }))).series).toEqual([]);
  });
  it('honours the backend sparkline compaction step', () => {
    expect(sparkSignalSeries({ ...coin, sparkline: series, sparklineStepHours: 4 }).intervalDays).toBe(1 / 6);
    expect(sparkSignalSeries({ ...coin, sparkline: [1, null, 2] }).series).toEqual([]);
    expect(sparkSignalSeries({ ...coin, offline: true, sparkline: series }).series).toEqual([]);
  });
  it('aligns reference cadence without interpolating prices', () => {
    expect(signalReference({ series: [1, 2, 3, 4, 5, 6, 7], intervalDays: 1 / 24 }, 1 / 6)).toEqual([3, 7]);
    expect(signalReference({ series: [1, 2, 3], intervalDays: 1 }, 1 / 24)).toEqual([]);
  });
  it('the verdict replay also uses days, not raw hourly bars', () => {
    const v = series.slice(0, 168);
    const result = verdict({ analysis: analyze(v), series: v, coin, intervalDays: 1 / 24 });
    expect(result.short.days).toBe(7);
    expect(result.long.days).toBe(30);
    expect(result.short.layers.historical.weight).toBe(0);
    expect(result.baseRate).toBeNull();
  });
  it('annualises hourly volatility at the hourly rate and replays seven DAYS', () => {
    const analysis = analyze(series, coin, { intervalDays: 1 / 24, horizonDays: 7 });
    expect(analysis.indicators.volatility).toBeCloseTo(volatility(series, 365 * 24), 8);
    expect(analysis.backtest.horizon).toBe(168);
  });
  it('does not report a 7-day replay from seven days of hourly history', () => {
    expect(analyze(series.slice(0, 168), coin, { intervalDays: 1 / 24, horizonDays: 7 }).backtest).toBeNull();
  });
  it('computes horizon movement using the actual sample interval', () => {
    const rows = Array.from({ length: 200 }, (_, i) => 100 + i);
    const risk = computeHorizonRisks({ series: rows, analysis: analyze(rows), intervalDays: 1 / 24 });
    expect(risk[0].movePct).toBeCloseTo((299 / 275 - 1) * 100, 2);
    expect(risk[1].movePct).toBeCloseTo((299 / 131 - 1) * 100, 2);
    expect(risk[2].movePct).toBeNull();
  });
  it.each([1, 7, 30])('selects %s-day risk, timeframe and volatility-derived levels', (days) => {
    const analysis = analyze(series, coin);
    const horizons = [1, 7, 30].map((d, i) => ({ days: d, riskLabel: 'LOW', riskScore: 10 + i, volatilityPct: 2 + i * 4 }));
    const card = computeSignalCard({ coin, series, analysis, horizons, timeframe: days });
    expect(card.status).toBe('READY');
    expect(card.timeframe).toBe(days);
    expect(card.riskScore).toBe(horizons.find((h) => h.days === days).riskScore);
    if (card.target != null) {
      const dir = card.tradeDirection === 'up' ? 1 : -1;
      expect(Math.sign(card.target - coin.price)).toBe(dir);
      expect(Math.sign(card.stop - coin.price)).toBe(-dir);
    }
  });
});

describe('versioned signal ledger', () => {
  it('stores explicit high-risk direction and deduplicates coin/horizon/day', () => {
    const row = record({ classification: 'HIGH_RISK' });
    expect(row.direction).toBe('down');
    expect(row.schemaVersion).toBe(2);
    expect(row.quoteCurrency).toBe('usd');
    expect(recordSignal(signal(), TS).length).toBe(1);
    expect(recordSignal(signal({ timeframe: 30 }), TS).length).toBe(2);
  });
  it('does not treat AVOID as a short recommendation', () => {
    expect(record({ classification: 'AVOID', tradeDirection: null }).direction).toBe('flat');
  });
  it.each([
    { offline: true }, { coin: { ...coin, offline: true } },
    { coin: { ...coin, dataProvenance: 'stale' } }, { coin: { ...coin, price: 0 } },
    { coin: null }, { timeframe: 9 }, { quoteCurrency: 'eur' }
  ])('rejects invalid/offline/stale ledger input %j', (extra) => {
    expect(recordSignal(signal(extra), TS)).toEqual([]);
  });
  it('does not settle before the deadline', () => {
    const row = record(); const history = [row];
    expect(settleHistory({ history, observations: { bitcoin: [{ t: row.dueAt, p: 90 }] }, now: row.dueAt - 1 })).toBe(history);
  });
  it('uses the deadline price, not the revisit price', () => {
    const row = record();
    const [out] = settleHistory({ history: [row], prices: { bitcoin: 200 }, observations: { bitcoin: [{ t: row.dueAt, p: 90 }, { t: row.dueAt + DAY_MS, p: 200 }] }, now: row.dueAt + DAY_MS });
    expect(out.result).toBe('success');
    expect(out.outcomePct).toBe(-10);
    expect(out.directionalMovePct).toBe(10);
    expect(out.evaluatedAt).toBe(row.dueAt);
    expect(out.drawdownPct).toBeNull();
  });
  it('does not substitute a current quote without a timestamp', () => {
    const row = record();
    const [out] = settleHistory({ history: [row], prices: { bitcoin: 90 }, now: row.dueAt + DAY_MS });
    expect(out.settled).toBe(false);
    expect(out.evaluationStatus).toBe('unavailable');
  });
  it.each([-MAX_SETTLEMENT_LAG_MS - 1, 1, DAY_MS])('rejects an out-of-window deadline sample offset %s', (offset) => {
    const row = record();
    expect(evaluate(row, 90, row.dueAt + offset)[0].evaluationStatus).toBe('unavailable');
  });
  it('accepts a bounded earlier observation and exposes its timestamp', () => {
    const row = record(); const t = row.dueAt - MAX_SETTLEMENT_LAG_MS;
    expect(evaluate(row, 90, t)[0].evaluatedAt).toBe(t);
  });
  it('can recover an unavailable result when historical evidence arrives', () => {
    const row = record();
    const [missing] = settleHistory({ history: [row], now: row.dueAt });
    expect(evaluate(missing, 90)[0].settled).toBe(true);
  });
  it('rejects an offline observation even at the exact deadline', () => {
    const row = record();
    expect(settleHistory({ history: [row], observations: { bitcoin: [{ t: row.dueAt, p: 90, offline: true }] }, now: row.dueAt })[0].settled).toBe(false);
  });
  it('preserves old rows without presenting them as verified', () => {
    const legacy = { ...record(), schemaVersion: undefined, settled: true, result: 'success', outcomePct: 10 };
    const history = [legacy];
    expect(settleHistory({ history, now: legacy.dueAt })).toBe(history);
    expect(performance(history)).toMatchObject({ excludedLegacy: 1, settledSignals: 0, accuracy: null });
  });
  it('all-flat results and an empty ledger give null accuracy, never NaN', () => {
    expect(performance(evaluate(record(), 100.1)).accuracy).toBeNull();
    expect(performance([]).accuracy).toBeNull();
  });
  it('ranks signed directional movement but does not call it trading profit', () => {
    const row = record();
    const good = evaluate(row, 90)[0];
    const bad = { ...evaluate(row, 105)[0], symbol: 'BAD' };
    expect(performance([good, bad])).toMatchObject({ avgDirectionalMove: 2.5, avgPriceMove: -2.5, avgReturn: null, avgDrawdown: null, accuracy: 50, best: { pct: 10, symbol: 'BTC' }, worst: { pct: -5, symbol: 'BAD' } });
  });
  it('bounds the ledger at 500 without freezing same-length updates', () => {
    for (let i = 0; i < 505; i++) recordSignal(signal({ coin: { ...coin, id: `coin-${i}` } }), TS);
    const rows = recordSignal(signal({ coin: { ...coin, id: 'latest' } }), TS);
    expect(rows.length).toBe(500);
    expect(rows.at(-1).coinId).toBe('latest');
  });
});
