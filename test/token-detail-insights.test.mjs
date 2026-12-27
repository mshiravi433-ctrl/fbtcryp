import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY_MS, dailyObservations, contiguousDailyHistory, alignDailyPerformance, measuredBuyShare } from '../src/lib/tokenDetailInsights.js';
const start = Date.UTC(2026, 10, 1);
const row = (day, p, hour = 0) => ({ t: start + day * DAY_MS + hour * 3_600_000, p });

test('daily sampling sorts dates and keeps the last valid observation, not intraday bars', () => {
  assert.deepEqual(dailyObservations([row(1, 20), row(0, 10, 20), row(0, 9, 8), row(1, 0, 23), { t: Infinity, p: 10 }, row(2, NaN), { t: 9e15, p: 20 }]).map(r => r.p), [10, 20]);
  assert.deepEqual(dailyObservations(null), []);
});
test('a gap starts a new history segment rather than inventing daily continuity', () => {
  assert.deepEqual(contiguousDailyHistory([row(0, 10), row(1, 11), row(3, 13), row(4, 14)]).map(r => r.p), [13, 14]);
  assert.deepEqual(contiguousDailyHistory([]), []);
});
test('comparison matches UTC dates instead of matching unrelated array tails', () => {
  const perf = alignDailyPerformance([row(0, 100), row(1, 120), row(2, 150), row(3, 180)], [row(0, 10), row(2, 20), row(3, 30)]);
  assert.deepEqual(perf.map(r => r.t), [start, start + 2 * DAY_MS, start + 3 * DAY_MS]);
  assert.deepEqual(perf.map(r => r.a), [100, 150, 180]);
  assert.deepEqual(perf.map(r => r.b), [100, 200, 300]);
});
test('disjoint/single common dates and bad prices never produce a relative return', () => {
  assert.deepEqual(alignDailyPerformance([row(0, 100)], [row(1, 10)]), []);
  assert.deepEqual(alignDailyPerformance([row(0, 100), row(1, NaN)], [row(0, 10), row(1, 20)]), []);
});
test('intraday observations compare at most once per shared UTC date', () => {
  const perf = alignDailyPerformance([row(0, 100, 1), row(0, 110, 22), row(1, 121)], [row(0, 10, 20), row(1, 12)]);
  assert.equal(perf.length, 2);
  assert.ok(Math.abs(perf[1].a - 110) < 1e-9);
  assert.equal(perf[0].aPa, 110);
});
test('measured dollar share distinguishes zero buying from absent turnover', () => {
  assert.equal(measuredBuyShare({ buyUsd: 75, sellUsd: 25 }), 75);
  assert.equal(measuredBuyShare({ buyUsd: 0, sellUsd: 100 }), 0);
  for (const flow of [null, {}, { buyUsd: 0, sellUsd: 0 }, { buyUsd: null, sellUsd: 100 }, { buyUsd: -10, sellUsd: 20 }, { buyUsd: Infinity, sellUsd: 20 }]) assert.equal(measuredBuyShare(flow), null);
});

test('candle appearance keeps borders and wicks legible without transforming market data', async () => {
  const { candleAppearance } = await import('../src/lib/proChartAppearance.js');
  const colors = { up: '#2dd4bf', down: '#fb7185' };
  const hollow = candleAppearance(colors, true);
  assert.equal(hollow.upColor, 'transparent');
  assert.equal(hollow.downColor, colors.down);
  assert.equal(hollow.borderUpColor, colors.up);
  assert.equal(hollow.wickDownColor, colors.down);
  assert.equal(hollow.borderVisible, true);
  assert.equal(candleAppearance(colors).upColor, colors.up);
  assert.deepEqual(colors, { up: '#2dd4bf', down: '#fb7185' });
});
