import { expect, it } from "vitest";
import {
  runBacktest,
  compareStrategies,
} from "../src/lib/brain/simulationBacktestEngine.js";
const candles = Array.from({ length: 90 }, (_, i) => ({
  time: 1700000000000 + i * 86400000,
  close: 100 + i + Math.sin(i / 3) * 20,
}));
const opts = { candles, initialCapitalUsd: 1000, feeBps: 10, slippageBps: 20 };
it("never manufactures historical prices or a benchmark when data is absent", () => {
  expect(runBacktest()).toMatchObject({ ok: false, totalReturnPct: null });
  expect(compareStrategies()).toMatchObject({
    ok: false,
    strategies: [],
    recommendedStrategy: null,
  });
  expect(runBacktest({ ...opts, candles: [] })).toMatchObject({
    ok: false,
    reason: "HISTORICAL_CANDLES_REQUIRED",
  });
});
it("requires explicit costs and positive capital and rejects unsupported or invalid data", () => {
  for (const change of [
    { feeBps: undefined },
    { slippageBps: null },
    { initialCapitalUsd: 0 },
    { strategyId: "fiction" },
    { candles: [...candles].reverse() },
    { candles: candles.map((c, i) => (i === 40 ? { ...c, close: NaN } : c)) },
  ])
    expect(runBacktest({ ...opts, ...change }).ok).toBe(false);
});
it("runs distinct deterministic strategies and derives the costed benchmark from supplied closes", () => {
  const r = compareStrategies(opts);
  expect(r.ok).toBe(true);
  expect(r).toEqual(compareStrategies(opts));
  expect(r.strategies).toHaveLength(3);
  const last = r.strategies[2];
  const expected =
    (((1 - 0.001) / (candles[20].close * 1.002)) *
      candles.at(-1).close *
      0.998 *
      0.999 -
      1) *
    100;
  expect(last.returnPct).toBeCloseTo(expected);
  expect(last.winRatePct).toBeNull();
  expect(last.sharpeRatio).toBeNull();
  expect(r.recommendedStrategy).toBeNull();
  expect(r.strategies[0]).not.toEqual({
    ...r.strategies[1],
    name: r.strategies[0].name,
    nameFa: r.strategies[0].nameFa,
  });
});
it("rejects missing periods rather than annualizing an invented regular history", () => {
  expect(
    runBacktest({ ...opts, candles: candles.filter((_, i) => i !== 40) }),
  ).toMatchObject({ ok: false, reason: "NONCONTIGUOUS_CANDLES" });
});
