// Observed closed-candle statistics, not a price forecast or a causal model.
const finite = (value) => typeof value === "number" && Number.isFinite(value);
const mean = (values) =>
  values.reduce((sum, value) => sum + value / values.length, 0);
export function analyzeClosedCandles(
  envelope,
  { assetId, now = Date.now(), minBars = 30 } = {},
) {
  const fail = (code) => ({
    schema: "fbt.closed-candle-analysis.v1",
    status: "unavailable",
    code,
    direction: null,
    canExecute: false,
  });
  if (
    !Number.isFinite(now) ||
    !Number.isInteger(minBars) ||
    minBars < 30 ||
    minBars > 2000
  )
    return fail("CANDLE_OPTIONS_INVALID");
  if (!assetId || envelope?.assetId !== assetId)
    return fail("CANDLE_ASSET_MISMATCH");
  if (
    typeof envelope.source !== "string" ||
    !envelope.source.trim() ||
    envelope.source.length > 100
  )
    return fail("CANDLE_SOURCE_REQUIRED");
  const cadence = envelope.intervalMs;
  if (!Number.isInteger(cadence) || cadence < 60000 || cadence > 7 * 86400000)
    return fail("CANDLE_CADENCE_REQUIRED");
  if (!Array.isArray(envelope.candles) || envelope.candles.length > 2000)
    return fail("CANDLE_SAMPLE_INVALID");
  const all = envelope.candles;
  for (let i = 0; i < all.length; i++) {
    const row = all[i];
    if (
      ![row?.t, row?.o, row?.h, row?.l, row?.c].every(finite) ||
      row.t <= 0 ||
      row.t > now ||
      Math.min(row.o, row.h, row.l, row.c) <= 0 ||
      row.l > Math.min(row.o, row.c) ||
      row.h < Math.max(row.o, row.c)
    )
      return fail("CANDLE_OHLC_INVALID");
    if (i && row.t - all[i - 1].t !== cadence)
      return fail("CANDLE_ORDER_OR_GAP");
    if (
      row.offline ||
      row.stale ||
      ["offline", "stale", "synthetic"].includes(row.dataProvenance)
    )
      return fail("CANDLE_NON_LIVE_SOURCE");
  }
  const rows = all.filter((row) => row.t + cadence <= now);
  if (rows.length < Math.max(30, minBars))
    return fail("CANDLE_HISTORY_INSUFFICIENT");
  const last = rows.at(-1),
    previous = rows.at(-2);
  if (now - (last.t + cadence) > 2 * cadence)
    return fail("CANDLE_HISTORY_STALE");
  const closes = rows.map((row) => row.c);
  const returns = closes
    .slice(1)
    .map((close, i) => 100 * (close / closes[i] - 1));
  const recent = returns.slice(-10),
    before = returns.slice(-20, -10);
  const acceleration = mean(recent) - mean(before);
  const volatility = Math.sqrt(
    mean(recent.map((value) => (value - mean(recent)) ** 2)),
  );
  const ema = (span) =>
    closes.reduce(
      (value, close) => value + (2 / (span + 1)) * (close - value),
      closes[0],
    );
  const ema9 = ema(9),
    ema21 = ema(21);
  const trueRanges = rows
    .slice(1)
    .map((row, i) =>
      Math.max(
        row.h - row.l,
        Math.abs(row.h - rows[i].c),
        Math.abs(row.l - rows[i].c),
      ),
    );
  const volumeKnown = rows
    .slice(-21)
    .every((row) => finite(row.v) && row.v >= 0);
  const volumeBaseline = volumeKnown
    ? mean(rows.slice(-21, -1).map((row) => row.v))
    : null;
  const volumeRatio = volumeBaseline > 0 ? last.v / volumeBaseline : null;
  const direction =
    last.c > ema9 && ema9 > ema21
      ? "RISING_OBSERVED"
      : last.c < ema9 && ema9 < ema21
        ? "FALLING_OBSERVED"
        : "MIXED";
  const engulfing =
    last.c > last.o &&
    previous.c < previous.o &&
    last.o <= previous.c &&
    last.c >= previous.o
      ? "BULLISH_ENGULFING_OBSERVED"
      : last.c < last.o &&
          previous.c > previous.o &&
          last.o >= previous.c &&
          last.c <= previous.o
        ? "BEARISH_ENGULFING_OBSERVED"
        : "NO_ENGULFING_PATTERN";
  const metrics = {
    close: last.c,
    ema9,
    ema21,
    atr14: mean(trueRanges.slice(-14)),
    volatility10PctPerBar: volatility,
    accelerationPpPerBar: acceleration,
    volumeRatio,
  };
  if (
    Object.entries(metrics).some(
      ([key, value]) =>
        !(key === "volumeRatio" && value == null) && !Number.isFinite(value),
    )
  )
    return fail("CANDLE_METRICS_UNBOUNDED");
  const previousWindow = rows.slice(-21, -1);
  return {
    schema: "fbt.closed-candle-analysis.v1",
    status: "observed",
    assetId,
    source: envelope.source,
    from: rows[0].t,
    through: last.t + cadence,
    intervalMs: cadence,
    bars: rows.length,
    direction,
    pattern: engulfing,
    metrics,
    scenarios: [
      {
        condition: "CLOSE_ABOVE_PRIOR_20_BAR_HIGH_WITH_VOLUME",
        level: Math.max(...previousWindow.map((row) => row.h)),
      },
      {
        condition: "CLOSE_BELOW_PRIOR_20_BAR_LOW",
        level: Math.min(...previousWindow.map((row) => row.l)),
      },
    ],
    causalClaimVerified: false,
    forecastProbability: null,
    canExecute: false,
    canSign: false,
    limitations: [
      "closed-bars-only",
      "descriptive-not-forecast",
      "momentum-not-causation",
      ...(volumeRatio == null ? ["volume-confirmation-missing"] : []),
    ],
  };
}
