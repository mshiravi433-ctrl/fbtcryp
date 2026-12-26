import test from 'node:test';
import assert from 'node:assert/strict';
import {
  prepareForecastInput, inspectForecastInput, forecastContentKey,
  validateProjection, forecastResearch, evaluateForecastHoldout
} from '../src/lib/kronosLocal/forecastResearch.js';

const STEP = 3_600_000, START = 1_700_000_000_000;
const bars = (n = 80) => Array.from({ length: n }, (_, i) => ({ t: START + i * STEP, o: 100 + i, h: 102 + i, l: 99 + i, c: 101 + i, v: 10 }));
const now = START + 80 * STEP;
const projection = (input, n = 12) => ({ candles: Array.from({ length: n }, (_, i) => ({ t: input.anchor.t + (i + 1) * input.intervalMs, o: 150, h: 152, l: 149, c: 151 })) });

test('only closed candles enter inference, measured cadence is not a button label', () => {
  const input = prepareForecastInput(bars(), { now: now - STEP / 2 });
  assert.equal(input.candles.length, 79);
  assert.equal(input.removedOpen, 1);
  assert.equal(input.intervalMs, STEP);
  assert.equal(input.anchor.t, START + 78 * STEP);
  assert.equal(input.stale, false);
});

test('seconds, ISO timestamps and chart OHLC names normalize to the same input', () => {
  const expected = prepareForecastInput(bars(), { now });
  const seconds = bars().map(c => ({ time: c.t / 1000, open: c.o, high: c.h, low: c.l, close: c.c, volume: c.v }));
  const iso = bars().map(c => ({ ...c, t: new Date(c.t).toISOString() }));
  assert.deepEqual(prepareForecastInput(seconds, { now }).candles, expected.candles);
  assert.deepEqual(prepareForecastInput(iso, { now }).candles, expected.candles);
});

test('sorts and deduplicates identical bars, rejects conflicting snapshots', () => {
  const src = bars();
  const result = prepareForecastInput([...src].reverse().concat(src[3]), { now });
  assert.equal(result.duplicates, 1);
  assert.deepEqual(result.candles, src);
  assert.throws(() => prepareForecastInput([...src, { ...src[3], v: 7 }], { now }), { code: 'CONFLICTING_CANDLES' });
});

test('never interpolates a gap; uses a sufficiently long contiguous tail or refuses', () => {
  const src = bars();
  const result = prepareForecastInput(src.filter((_, i) => i !== 20), { now });
  assert.equal(result.gaps, 1);
  assert.equal(result.candles.length, 59);
  assert.equal(result.candles[0].t, src[21].t);
  assert.throws(() => prepareForecastInput(src.filter((_, i) => i !== 60), { now }), { code: 'IRREGULAR_HISTORY' });
});

test('missing volume stays unknown in research; old history is explicitly stale', () => {
  const src = bars().map(({ v, ...c }) => c);
  const result = prepareForecastInput(src, { now: now + 4 * STEP });
  assert.equal(result.missingVolume, 80);
  assert.equal(result.candles[0].v, undefined);
  assert.equal(result.stale, true);
});

test('malformed OHLC/null/short/future history fail closed, including render-time inspection', () => {
  const src = bars();
  for (const row of [null, { ...src[0], h: 50 }, { ...src[0], c: 0 }, { ...src[0], l: NaN }]) {
    assert.throws(() => prepareForecastInput([row, ...src.slice(1)], { now }), { code: 'INVALID_HISTORY' });
    const checked = inspectForecastInput([row, ...src.slice(1)], { now });
    assert.equal(checked.input, null);
    assert.equal(checked.error.code, 'INVALID_HISTORY');
  }
  assert.throws(() => prepareForecastInput(src.slice(0, 39), { now }), { code: 'INSUFFICIENT_CANDLES' });
  assert.equal(inspectForecastInput(src, { now: START - STEP }).input, null);
});

test('content identity includes every price, volume, timestamp and history bar', () => {
  const src = bars(), key = forecastContentKey(src);
  assert.equal(key, forecastContentKey(structuredClone(src)));
  for (const field of ['t', 'o', 'h', 'l', 'c', 'v']) {
    const changed = structuredClone(src); changed[7][field] += .001;
    assert.notEqual(forecastContentKey(changed), key, field);
  }
});

test('projections must match requested count and exact future time axis, with real OHLC', () => {
  const input = prepareForecastInput(bars(), { now });
  const good = projection(input);
  assert.equal(validateProjection(good, input, 12).length, 12);
  assert.throws(() => validateProjection(good, input, 24), { code: 'INVALID_PROJECTION' });
  for (const t of [input.anchor.t, good.candles[1].t, good.candles[0].t + STEP / 2]) {
    const bad = structuredClone(good); bad.candles[0].t = t;
    assert.throws(() => validateProjection(bad, input, 12), { code: 'INVALID_TIME_AXIS' });
  }
  const bad = structuredClone(good); bad.candles[0].h = 100;
  assert.throws(() => validateProjection(bad, input, 12), { code: 'INVALID_PROJECTION' });
});

test('historical move bands widen descriptively, never claim calibrated confidence', () => {
  const input = prepareForecastInput(bars(), { now });
  const research = forecastResearch(input, projection(input), 12);
  assert.equal(research.calibrated, false);
  assert.equal(research.canExecute, false);
  assert.equal(research.bands.length, 12);
  assert.ok(research.bands[11].upper - research.bands[11].lower > research.bands[0].upper - research.bands[0].lower);
  assert.ok(research.bands.every(b => Number.isFinite(b.upper) && b.lower > 0));
});

test('holdout never passes answers to the predictor; compares against last-close baseline', async () => {
  const src = bars(); let calls = 0;
  const result = await evaluateForecastHoldout(src, async (train, opts) => {
    calls++;
    assert.equal(train.length, 72);
    assert.equal(train.at(-1).t, src[71].t);
    assert.ok(train.every(c => c.t < src[72].t));
    assert.equal(opts.useCache, false); assert.equal(opts.seed, 42); assert.equal(opts.horizon, 8);
    return { candles: src.slice(-8).map(c => ({ ...c, o: c.o + 1, h: c.h + 1, l: c.l + 1, c: c.c + 1 })) };
  }, { now });
  assert.equal(calls, 1);
  assert.equal(result.mae, 1);
  assert.equal(result.baselineMae, 4.5);
  assert.equal(result.samples, 8); assert.equal(result.windows, 1);
  assert.equal(result.canExecute, false);
  assert.ok(result.trainEnd < result.testStart);
  assert.ok(result.skill > 0);
});

test('evaluation admits no improvement and handles a zero-error baseline honestly', async () => {
  const flat = bars().map(c => ({ ...c, o: 100, h: 101, l: 99, c: 100 }));
  const result = await evaluateForecastHoldout(flat, async train => projection({ anchor: train.at(-1), intervalMs: STEP }, 8), { now });
  assert.equal(result.baselineMae, 0);
  assert.equal(result.skill, null);
  assert.equal(result.mae, 51);
  const bad = await evaluateForecastHoldout(bars(), async train => projection({ anchor: train.at(-1), intervalMs: STEP }, 8), { now });
  assert.ok(bad.skill < 0);
});

test('evaluation requires enough held-out history, propagates failures, and cancels', async () => {
  let calls = 0;
  const predict = async () => { calls++; throw new Error('MODEL_UNAVAILABLE'); };
  await assert.rejects(evaluateForecastHoldout(bars(45), predict, { now }), { code: 'INSUFFICIENT_EVALUATION_HISTORY' });
  const controller = new AbortController(); controller.abort();
  await assert.rejects(evaluateForecastHoldout(bars(), predict, { now, signal: controller.signal }), { code: 'WORKER_CANCELLED' });
  assert.equal(calls, 0);
  await assert.rejects(evaluateForecastHoldout(bars(), predict, { now }), /MODEL_UNAVAILABLE/);
  assert.equal(calls, 1);
});
