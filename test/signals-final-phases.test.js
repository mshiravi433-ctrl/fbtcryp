import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scenarioNumber, signalEconomics } from '../src/lib/signalEconomics.js';
import { calibrateSignals, SIGNAL_MODEL_VERSION, wilsonInterval } from '../src/lib/signalCalibration.js';
import { evaluateSignalPath, selectSignalSnapshot } from '../src/lib/signalPath.js';
import { mergeCalibrationOutcomes, readCalibrationHistory, recordSignal, settleHistory } from '../src/lib/signalStore.js';
import { DAY_MS } from '../src/lib/signalTime.js';

const START = 1_700_000_000_000;
const budget = { platformBps: 70, venueBps: 30, slippageBps: 10, spreadBps: 5, impactBps: 5, entryGasUsd: 1, exitGasUsd: 2 };
const scenario = (more = {}) => signalEconomics({ targetPct: 10, stopPct: 5, direction: 'up', mode: 'spot-long', notionalUsd: 1000, costs: budget, ...more });
function outcomes(n = 100, spacing = 2 * DAY_MS) {
  return Array.from({ length: n }, (_, i) => ({ id: `s-${i}`, schemaVersion: 2, quoteCurrency: 'usd', coinId: 'bitcoin', horizon: 1, direction: 'up',
    modelVersion: SIGNAL_MODEL_VERSION, qualityAtIssue: 'fresh', ts: START + i * spacing, confidence: 75, settled: true,
    evaluationStatus: 'evaluated', result: i % 4 ? 'success' : 'failed', evaluatedAt: START + i * spacing + DAY_MS, settledAt: START + i * spacing + DAY_MS + 60_000 }));
}
const options = { coinId: 'bitcoin', horizon: 1, direction: 'up', score: 75, now: START + 1000 * DAY_MS };
const snapshot = { ts: START, horizon: 1, direction: 'up', entryPrice: 100, target: 110, stop: 95 };
const candle = (i, extra = {}) => ({ t: START + i * 3600_000, open: 100, high: 104, low: 98, close: 102, ...extra });
const path = (rows, more = {}, settings = {}) => evaluateSignalPath({ ...snapshot, ...more }, rows, { intervalMs: 3600_000, now: START + DAY_MS, ...settings });

beforeEach(() => { const m = new Map(); vi.stubGlobal('localStorage', { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }); });
afterEach(() => vi.unstubAllGlobals());

describe('explicit net cost scenarios', () => {
  it.each(['', ' ', null, undefined, false, -1, NaN, Infinity, 'foo'])('does not turn unknown / invalid cost %s into zero', (v) => expect(scenarioNumber(v)).toBeNull());
  it('rejects overflowing modeled outputs rather than publishing infinite returns', () => {
    const r = scenario({ notionalUsd: Number.MAX_VALUE });
    expect(r.status).toBe('invalidCosts');
    expect(r.netRewardUsd).toBeNull();
    expect(r.netRiskUsd).toBeNull();
    expect(r.netRatio).toBeNull();
  });
  it('explicit zero is measured, blank is not', () => { expect(scenarioNumber('0')).toBe(0); expect(scenarioNumber('0.5')).toBe(0.5); });
  it('calculates cost on entry and changed exit notionals', () => {
    const r = scenario();
    expect(r.status).toBe('scenario');
    expect(r.targetCostUsd).toBeCloseTo(28.2);
    expect(r.stopCostUsd).toBeCloseTo(26.4);
    expect(r.netRewardUsd).toBeCloseTo(71.8);
    expect(r.netRiskUsd).toBeCloseTo(76.4);
    expect(r.netRatio).toBeCloseTo(71.8 / 76.4);
    expect(r.breakEvenWinRate).toBeCloseTo(76.4 / (76.4 + 71.8) * 100);
  });
  it.each(Object.keys(budget))('any missing %s leaves net economics unknown', (name) => {
    const r = scenario({ costs: { ...budget, [name]: '' } });
    expect(r.status).toBe('unknownCosts'); expect(r.netRatio).toBeNull(); expect(r.missing).toContain(name);
  });
  it('does not call a sell signal a short', () => {
    expect(scenario({ direction: 'down', mode: 'direction-only' }).status).toBe('directionOnly');
    expect(scenario({ direction: 'down', mode: 'spot-long' }).netRatio).toBeNull();
  });
  it('paper shorts need explicit financing and reverse exit price changes', () => {
    expect(scenario({ direction: 'down', mode: 'paper-short' }).status).toBe('unknownCosts');
    const r = scenario({ direction: 'down', mode: 'paper-short', costs: { ...budget, carryUsd: 5 } });
    expect(r.targetCostUsd).toBeCloseTo(30.8); expect(r.stopCostUsd).toBeCloseTo(32.6);
  });
  it('does not present negative net reward as viable', () => {
    const r = scenario({ targetPct: 1 }); expect(r.status).toBe('costExceedsReward'); expect(r.netRewardUsd).toBeLessThan(0); expect(r.breakEvenWinRate).toBeNull();
  });
  it('rejects impossible per-leg budgets and absent levels', () => {
    expect(scenario({ costs: { ...budget, slippageBps: 10000 } }).status).toBe('invalidCosts');
    expect(scenario({ stopPct: null }).status).toBe('noLevels');
    expect(scenario({ notionalUsd: 0 }).status).toBe('unknownCosts');
  });
  it('explicit zero costs preserve gross reward/risk without assuming them', () => {
    const r = scenario({ costs: Object.fromEntries(Object.keys(budget).map((k) => [k, 0])) });
    expect(r.netRatio).toBe(2); expect(r.netRewardUsd).toBe(100); expect(r.netRiskUsd).toBe(50);
  });
});

describe('prospective out-of-sample calibration', () => {
  it('does not synthesize a probability from empty or small samples', () => {
    expect(calibrateSignals([], options)).toMatchObject({ status: 'insufficient', probability: null, brier: null });
    expect(calibrateSignals(outcomes(20), options).probability).toBeNull();
  });
  it('evaluates holdout and expanding-window forecasts from resolved earlier labels only', () => {
    const r = calibrateSignals(outcomes(), options);
    expect(r.status).toBe('evaluated'); expect(r.train).toBe(60); expect(r.scored).toBe(40);
    expect(r.probability).toBeCloseTo(46 / 62 * 100);
    expect(r.brier).toBeGreaterThan(0); expect(r.interval.low).toBeLessThan(r.holdoutHitRate);
    expect(r.walkForward.samples).toBe(80); expect(r.walkForward.brier).not.toBeNull();
  });
  it('changing held-out labels cannot change the frozen training-band probability', () => {
    const rows = outcomes(), a = calibrateSignals(rows, options);
    const changed = rows.map((r, i) => i >= 60 ? { ...r, result: 'failed' } : r);
    const b = calibrateSignals(changed, options);
    expect(b.probability).toBe(a.probability); expect(b.brier).toBeGreaterThan(a.brier);
    expect(b.holdoutHitRate).toBe(0);
  });
  it.each([
    { modelVersion: 'old-engine' }, { coinId: 'ethereum' }, { direction: 'down' }, { horizon: 7 },
    { qualityAtIssue: 'unknown' }, { schemaVersion: 1 }, { settled: false }, { quoteCurrency: 'eur' },
    { confidence: NaN }, { evaluatedAt: START - DAY_MS }, { settledAt: START + 2000 * DAY_MS }
  ])('excludes a mismatched/unverifiable cohort %j', (extra) => {
    expect(calibrateSignals(outcomes().map((r) => ({ ...r, ...extra })), options).probability).toBeNull();
  });
  it('duplicate IDs cannot inflate the calibration sample', () => {
    const rows = outcomes();
    const doubled = [...rows, ...rows.map((r) => ({ ...r, ts: r.ts + 1000 * DAY_MS, evaluatedAt: r.evaluatedAt + 1000 * DAY_MS, settledAt: r.settledAt + 1000 * DAY_MS }))];
    expect(calibrateSignals(doubled, { ...options, now: START + 3000 * DAY_MS }).independent).toBe(100);
  });
  it('removes overlapping horizons instead of calling them independent samples', () => {
    const r = calibrateSignals(outcomes(100, DAY_MS / 4), options);
    expect(r.independent).toBe(25); expect(r.overlapping).toBe(75); expect(r.probability).toBeNull();
  });
  it('purges labels not yet known at the holdout boundary', () => {
    const r = calibrateSignals(outcomes().map((p) => ({ ...p, settledAt: p.settledAt + 50 * DAY_MS })), options);
    expect(r.purged).toBeGreaterThan(0); expect(r.walkForward.samples).toBeLessThan(80);
  });
  it('does not borrow unsupported score bands from the overall rate', () => {
    const r = calibrateSignals(outcomes(), { ...options, score: 95 });
    expect(r.status).toBe('evaluated'); expect(r.probability).toBeNull();
  });
  it('reports neutral outcomes but excludes them from binary probabilities', () => {
    const r = calibrateSignals(outcomes().map((p) => ({ ...p, result: 'flat' })), options);
    expect(r.flat).toBe(100); expect(r.probability).toBeNull(); expect(r.train).toBe(0);
  });
  it('Wilson interval is finite for all-failed/all-successful samples', () => {
    expect(wilsonInterval(0, 20).low).toBe(0); expect(wilsonInterval(20, 20).high).toBe(100); expect(wilsonInterval(0, 0)).toBeNull();
  });
  it('archive deduplicates, rejects unknown issue quality and bounds cohort history', () => {
    const rows = outcomes(140);
    const result = mergeCalibrationOutcomes(rows, rows);
    expect(result.length).toBe(100); expect(new Set(result.map((r) => r.id)).size).toBe(100);
    expect(mergeCalibrationOutcomes([], rows.map((r) => ({ ...r, qualityAtIssue: 'unknown' })))).toEqual([]);
  });
  it('the 500-row live ledger can retain compact independently sampled outcomes', () => {
    const c = { status: 'READY', at: START, coin: { id: 'bitcoin', symbol: 'BTC', price: 100, lastUpdated: START }, modelVersion: SIGNAL_MODEL_VERSION,
      timeframe: 1, confidence: 75, classification: 'BUY', tradeDirection: 'up', dataQuality: { quoteAsOf: START, seriesAsOf: START, intervalDays: 1 / 24 } };
    const ledger = recordSignal(c, START);
    settleHistory({ history: ledger, observations: { bitcoin: [{ t: START + DAY_MS, p: 110 }] }, now: START + DAY_MS });
    expect(readCalibrationHistory()).toHaveLength(1);
    expect(readCalibrationHistory()[0].modelVersion).toBe(SIGNAL_MODEL_VERSION);
  });
});

describe('no-lookahead issued snapshot OHLC paths', () => {
  it('evaluates first target and stop in their proper order', () => {
    expect(path([candle(1, { high: 111 })])).toMatchObject({ status: 'evaluated', exit: 'target', exitPrice: 110 });
    expect(path([candle(1, { low: 94 })])).toMatchObject({ status: 'evaluated', exit: 'stop', exitPrice: 95 });
  });
  it('does not choose a winner when the same bar touches both levels', () => {
    expect(path([candle(1, { high: 111, low: 94 })])).toMatchObject({ status: 'ambiguous', exitPrice: null, grossDirectionalPct: null });
  });
  it('prices adverse opening gaps at the open, not the better stop', () => {
    expect(path([candle(1, { open: 90, low: 88, close: 92, high: 94 })])).toMatchObject({ exitPrice: 90, grossDirectionalPct: -10, exitAt: START });
  });
  it('handles the inverse levels of a down-direction paper path', () => {
    const r = path([candle(1, { low: 89, high: 102 })], { direction: 'down', target: 90, stop: 105 });
    expect(r).toMatchObject({ exit: 'target', grossDirectionalPct: 10 });
  });
  it('sampled closes are never complete intrabar backtests', () => {
    expect(path([{ t: START + 3600_000, p: 111 }])).toMatchObject({ status: 'partial', mode: 'sampled-closes', grossDirectionalPct: null, exitPrice: null });
  });
  it('missing bars prevent a first-hit claim', () => {
    expect(path([candle(2, { high: 111 })])).toMatchObject({ status: 'partial', complete: false });
  });
  it('excludes future bars and bars before issuance', () => {
    expect(path([candle(1, { high: 111 })], {}, { now: START })).toMatchObject({ status: 'unavailable' });
    expect(path([candle(0, { high: 111 })])).toMatchObject({ status: 'unavailable' });
  });
  it('a partial entry candle cannot reveal what happened after the actual entry', () => {
    expect(path([candle(1, { high: 111 })], { ts: START + 30 * 60_000 })).toMatchObject({ status: 'partial' });
  });
  it('complete OHLC without a hit settles at the horizon only', () => {
    const result = path(Array.from({ length: 24 }, (_, i) => candle(i + 1)));
    expect(result).toMatchObject({ status: 'evaluated', exit: 'horizon', exitPrice: 102, samples: 24 });
  });
  it('offline or stale bars cannot establish a complete result', () => {
    expect(path([candle(1, { high: 111, offline: true })]).status).toBe('unavailable');
    expect(path([candle(1, { high: 111, dataProvenance: 'stale' })]).status).toBe('partial');
  });
  it('invalid stop/target direction, invalid interval and malformed OHLC fail closed', () => {
    expect(path([candle(1)], { stop: 105 }).status).toBe('unavailable');
    expect(path([candle(1)], {}, { intervalMs: 0 }).status).toBe('unavailable');
    expect(path([candle(1, { low: 105 })]).status).toBe('unavailable');
  });
  it('observed close drawdown does not become an invented trade-equity drawdown', () => {
    const result = path([{ t: START + 3600_000, p: 104 }, { t: START + 7200_000, p: 99 }]);
    expect(result.observedMaxDrawdownPct).toBeCloseTo(5 / 104 * 100);
    expect(result.complete).toBe(false); expect(result.grossDirectionalPct).toBeNull();
  });
});

describe('path snapshot cohort selection', () => {
  const query = { coinId: 'bitcoin', horizon: 1, direction: 'up', modelVersion: SIGNAL_MODEL_VERSION, now: START + DAY_MS };
  const issued = { ...snapshot, schemaVersion: 2, quoteCurrency: 'usd', coinId: 'bitcoin', modelVersion: SIGNAL_MODEL_VERSION };
  it('chooses the newest timestamp without reordering the input ledger', () => {
    const older = { ...issued, ts: START - DAY_MS };
    const latest = { ...issued, ts: START + 1000 };
    const rows = [latest, null, older, issued];
    expect(selectSignalSnapshot(rows, query)).toBe(latest);
    expect(rows).toEqual([latest, null, older, issued]);
  });
  it.each([null, {}, 'bad', []])('fails closed for missing or malformed history %j', (history) => {
    expect(selectSignalSnapshot(history, query)).toBeNull();
  });
  it.each([{ modelVersion: undefined }, { direction: 'flat' }, { horizon: 2 }, { now: NaN }])('fails closed for an unsupported query %j', (change) => {
    expect(selectSignalSnapshot([issued], { ...query, ...change })).toBeNull();
  });
});
