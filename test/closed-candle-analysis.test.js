import { it, expect } from "vitest";
import { analyzeClosedCandles } from "../src/lib/intent-ai/closedCandleAnalysis.js";
const now = 1796400000000,
  intervalMs = 3600000;
function fixture(direction = 1) {
  return {
    assetId: "ethereum",
    source: "test-observed-ohcl",
    intervalMs,
    candles: Array.from({ length: 40 }, (_, i) => {
      const open = 200 + direction * i;
      return {
        t: now - (40 - i) * intervalMs,
        o: open,
        h: open + 2,
        l: open - 2,
        c: open + direction * 0.5,
      };
    }),
  };
}
const analyze = (envelope) =>
  analyzeClosedCandles(envelope, { assetId: "ethereum", now });
it("measures rising closed OHLC without making a probability, volume or causality claim", () => {
  const result = analyze(fixture());
  expect(result.status).toBe("observed");
  expect(result.direction).toBe("RISING_OBSERVED");
  expect(result.bars).toBe(40);
  expect(result.metrics.volumeRatio).toBeNull();
  expect(result.metrics.atr14).toBeGreaterThan(0);
  expect(result.forecastProbability).toBeNull();
  expect(result.causalClaimVerified).toBe(false);
  expect(result.canExecute).toBe(false);
  expect(result.scenarios).toHaveLength(2);
});
it("measures a falling alignment rather than always bullish", () =>
  expect(analyze(fixture(-1)).direction).toBe("FALLING_OBSERVED"));
it("does not call a price sparkline a candle series", () => {
  const envelope = fixture();
  envelope.candles = envelope.candles.map(({ t, c }) => ({ t, p: c }));
  expect(analyze(envelope).code).toBe("CANDLE_OHLC_INVALID");
});
it("excludes the still-forming final bar even when its price is extreme", () => {
  const envelope = fixture();
  envelope.candles.push({ t: now, o: 20000, h: 50000, l: 1, c: 40000 });
  expect(analyze(envelope).bars).toBe(40);
  expect(analyze(envelope).metrics.close).toBeLessThan(500);
});
it("requires exact asset identity and named source", () => {
  expect(analyze({ ...fixture(), assetId: "bitcoin" }).code).toBe(
    "CANDLE_ASSET_MISMATCH",
  );
  expect(analyze({ ...fixture(), source: "" }).code).toBe(
    "CANDLE_SOURCE_REQUIRED",
  );
});
it.each([
  "gap",
  "reverse",
  "duplicate",
  "bounds",
  "negative",
  "synthetic",
  "future",
])("rejects %s OHLC instead of repairing it into a signal", (change) => {
  const envelope = fixture();
  if (change === "gap") envelope.candles.splice(5, 1);
  if (change === "reverse") envelope.candles.reverse();
  if (change === "duplicate") envelope.candles[3].t = envelope.candles[2].t;
  if (change === "bounds") envelope.candles[3].h = 1;
  if (change === "negative") envelope.candles[3].l = -1;
  if (change === "synthetic") envelope.candles[3].dataProvenance = "synthetic";
  if (change === "future") envelope.candles.at(-1).t = now + intervalMs;
  expect(analyze(envelope).status).toBe("unavailable");
});
it("requires sufficient history and refuses stale/cadence-free observations", () => {
  const envelope = fixture();
  expect(
    analyze({ ...envelope, candles: envelope.candles.slice(-10) }).code,
  ).toBe("CANDLE_HISTORY_INSUFFICIENT");
  expect(analyze({ ...envelope, intervalMs: null }).code).toBe(
    "CANDLE_CADENCE_REQUIRED",
  );
  expect(
    analyze({
      ...envelope,
      candles: envelope.candles.map((row) => ({
        ...row,
        t: row.t - intervalMs * 4,
      })),
    }).code,
  ).toBe("CANDLE_HISTORY_STALE");
});
it("uses supplied per-bar volume only, and compares the final bar with preceding 20", () => {
  const envelope = fixture();
  envelope.candles = envelope.candles.map((row, i) => ({
    ...row,
    v: i === 39 ? 200 : 100,
  }));
  expect(analyze(envelope).metrics.volumeRatio).toBe(2);
});
it("never emits an infinite volume ratio from extreme but finite inputs", () => {
  const envelope = fixture();
  envelope.candles = envelope.candles.map((row, i) => ({
    ...row,
    v: i === 39 ? 1e308 : 1e-300,
  }));
  expect(analyze(envelope).code).toBe("CANDLE_METRICS_UNBOUNDED");
});
it.each([
  { dataStatus: "partial" },
  { stale: true },
  { offline: true },
  { live: false },
  { dataProvenance: "synthetic" },
  { freshness: { status: "stale" } },
  { expiresAt: now - 1000 },
  { expiresAt: "invalid" },
])("rejects bad envelope quality even with valid fresh OHLC: %j", (flags) => {
  expect(analyze({ ...fixture(), ...flags }).code).toBe(
    "CANDLE_NON_LIVE_SOURCE",
  );
});
it("a row with partial provenance cannot become a valid candle through a healthy envelope", () => {
  const envelope = fixture();
  envelope.candles[10].dataStatus = "partial";
  expect(analyze(envelope).code).toBe("CANDLE_NON_LIVE_SOURCE");
});
it("only reports a price currency when supplied explicitly", () => {
  expect(analyze(fixture()).quoteCurrency).toBeNull();
  expect(analyze({ ...fixture(), quoteCurrency: "usd" }).quoteCurrency).toBe(
    "USD",
  );
});
it("saved candle display rechecks the exact request, metrics and temporal window", async () => {
  const { checkClosedCandleReport } = await import(
    "../src/lib/intent-ai/closedCandleAnalysis.js"
  );
  const r = analyze(fixture()),
    request = { assetId: "ethereum", scope: "selected-reference" };
  expect(checkClosedCandleReport(r, request, { now }).valid).toBe(true);
  expect(
    checkClosedCandleReport(r, { ...request, assetId: "bitcoin" }, { now })
      .code,
  ).toBe("CANDLE_REQUEST_MISMATCH");
  expect(checkClosedCandleReport(r, null, { now }).valid).toBe(false);
  expect(
    checkClosedCandleReport(r, request, { now: now + 3 * intervalMs }).code,
  ).toBe("CANDLE_HISTORY_STALE");
  for (const altered of [
    { ...r, through: now + intervalMs, from: r.from + intervalMs },
    { ...r, metrics: { ...r.metrics, ema9: NaN } },
    { ...r, scenarios: [{ condition: "invented", level: 10 }] },
    { ...r, bars: 4 },
    { ...r, source: "" },
    { ...r, direction: "BUY" },
  ])
    expect(checkClosedCandleReport(altered, request, { now }).valid).toBe(
      false,
    );
});
it("retains earlier source expiry and does not display contradictory saved direction", async () => {
  const { checkClosedCandleReport } = await import(
    "../src/lib/intent-ai/closedCandleAnalysis.js"
  );
  const request = { assetId: "ethereum", scope: "selected-reference" };
  const r = analyze({ ...fixture(), expiresAt: now + 1000 });
  expect(r.validUntil).toBe(now + 1000);
  expect(checkClosedCandleReport(r, request, { now: now + 1001 }).code).toBe(
    "CANDLE_HISTORY_STALE",
  );
  expect(
    checkClosedCandleReport({ ...r, direction: "FALLING_OBSERVED" }, request, {
      now,
    }).code,
  ).toBe("CANDLE_REPORT_INVALID");
});
