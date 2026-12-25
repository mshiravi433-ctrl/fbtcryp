/** Forecast display/evaluation contracts, not a new predictive model.
 * Never fill missing candles, invent volume, or turn dispersion into confidence. */
const num = (v) =>
  (typeof v === 'number' || (typeof v === 'string' && v.trim())) &&
  Number.isFinite(Number(v))
    ? Number(v)
    : null;
export function forecastTimestamp(v) {
  const n = num(v);
  if (n != null) return n > 0 && n < 1e11 ? n * 1000 : n;
  const parsed = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}
const fail = (code) => {
  throw Object.assign(new Error(code), { code });
};
const median = (a) => {
  const s = [...a].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
};
export function normalizeForecastCandle(r) {
  const c = {
    t: forecastTimestamp(r?.t ?? (r?.time != null ? r.time : r?.startedAt)),
    o: num(r?.o ?? r?.open),
    h: num(r?.h ?? r?.high),
    l: num(r?.l ?? r?.low),
    c: num(r?.c ?? r?.close)
  };
  if (
    !(c.t > 0) ||
    ![c.o, c.h, c.l, c.c].every((v) => v != null && v > 0) ||
    c.h < Math.max(c.o, c.c) ||
    c.l > Math.min(c.o, c.c)
  )
    return null;
  const v = num(r?.v ?? r?.volume);
  if (v != null && v >= 0) c.v = v;
  return c;
}
export function prepareForecastInput(
  raw,
  { now = Date.now(), minCandles = 40, maxCandles = 520 } = {}
) {
  if (!Array.isArray(raw)) fail('INSUFFICIENT_CANDLES');
  const map = new Map();
  let duplicates = 0;
  for (const row of raw) {
    const c = normalizeForecastCandle(row);
    if (!c) fail('INVALID_HISTORY');
    if (map.has(c.t)) {
      if (JSON.stringify(map.get(c.t)) !== JSON.stringify(c))
        fail('CONFLICTING_CANDLES');
      duplicates++;
    }
    map.set(c.t, c);
  }
  if (map.size < 2) fail('INSUFFICIENT_CANDLES');
  const sorted = [...map.values()].sort((a, b) => a.t - b.t);
  const step = median(
    sorted
      .slice(1)
      .map((c, i) => c.t - sorted[i].t)
      .filter((x) => x > 0)
  );
  if (!step) fail('INVALID_TIME_AXIS');
  const closed = sorted.filter((c) => c.t + step <= now);
  let start = 0,
    gaps = 0;
  for (let i = 1; i < closed.length; i++)
    if (
      Math.abs(closed[i].t - closed[i - 1].t - step) >
      Math.max(1000, step * 0.02)
    ) {
      start = i;
      gaps++;
    }
  const candles = closed.slice(start).slice(-maxCandles);
  if (candles.length < minCandles)
    fail(gaps ? 'IRREGULAR_HISTORY' : 'INSUFFICIENT_CANDLES');
  return {
    candles,
    intervalMs: step,
    anchor: candles.at(-1),
    removedOpen: sorted.length - closed.length,
    duplicates,
    gaps,
    discardedBeforeGap: start,
    missingVolume: candles.filter((c) => c.v == null).length,
    stale: now - (candles.at(-1).t + step) > 3 * step
  };
}
export function forecastContentKey(candles) {
  return JSON.stringify(
    (Array.isArray(candles) ? candles : []).map((c) => [
      c?.t ?? c?.time,
      c?.o ?? c?.open,
      c?.h ?? c?.high,
      c?.l ?? c?.low,
      c?.c ?? c?.close,
      c?.v ?? c?.volume ?? null
    ])
  );
}
export function validateProjection(result, input, horizon) {
  if (!Number.isInteger(horizon) || horizon < 1 || horizon > 48)
    fail('INVALID_PROJECTION');
  const rows = result?.candles;
  if (!Array.isArray(rows) || rows.length !== horizon)
    fail('INVALID_PROJECTION');
  const bars = rows.map(normalizeForecastCandle);
  if (bars.some((c) => !c)) fail('INVALID_PROJECTION');
  if (
    bars.some(
      (c, i) => !c || c.t !== input.anchor.t + input.intervalMs * (i + 1)
    )
  )
    fail('INVALID_TIME_AXIS');
  return bars;
}
export function forecastResearch(input, result, horizon) {
  const candles = validateProjection(result, input, horizon);
  const moves = input.candles
    .slice(1)
    .map((c, i) => Math.abs(Math.log(c.c / input.candles[i].c)))
    .sort((a, b) => a - b);
  const scale =
    moves.length >= 20 ? moves[Math.floor((moves.length - 1) * 0.8)] : null;
  // A descriptive historical-move envelope, NOT a calibrated probability interval.
  const bands =
    scale == null
      ? []
      : candles.map((c, i) => {
          const w = Math.min(20, scale * Math.sqrt(i + 1));
          return {
            t: c.t,
            center: c.c,
            lower: c.c * Math.exp(-w),
            upper: c.c * Math.exp(w)
          };
        });
  return {
    input,
    candles,
    bands,
    changePct: (candles.at(-1).c / input.anchor.c - 1) * 100,
    calibrated: false,
    canExecute: false
  };
}
export async function evaluateForecastHoldout(
  raw,
  predict,
  { horizon = 8, signal, now = Date.now() } = {}
) {
  if (!Number.isFinite(horizon)) fail('INVALID_HORIZON');
  const all = prepareForecastInput(raw, { now }),
    n = Math.min(12, Math.max(1, Math.floor(horizon)));
  if (all.candles.length < 40 + n) fail('INSUFFICIENT_EVALUATION_HISTORY');
  const train = all.candles.slice(0, -n),
    actual = all.candles.slice(-n);
  const input = { ...all, candles: train, anchor: train.at(-1) };
  if (signal?.aborted) fail('WORKER_CANCELLED');
  const result = await predict(
    train.map((c) => ({ ...c, v: c.v ?? 0 })),
    { horizon: n, useCache: false, seed: 42, signal }
  );
  if (signal?.aborted) fail('WORKER_CANCELLED');
  const projected = validateProjection(result, input, n);
  const errors = projected.map((c, i) => Math.abs(c.c - actual[i].c)),
    baseline = actual.map((c) => Math.abs(input.anchor.c - c.c));
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length,
    mae = mean(errors),
    baselineMae = mean(baseline);
  return {
    samples: n,
    windows: 1,
    trainEnd: input.anchor.t,
    testStart: actual[0].t,
    testEnd: actual.at(-1).t,
    mae,
    baselineMae,
    mapePct: mean(errors.map((e, i) => (e / actual[i].c) * 100)),
    skill: baselineMae > 0 ? 1 - mae / baselineMae : null,
    points: projected.map((c, i) => ({
      t: c.t,
      p: c.c,
      actual: actual[i].c,
      baseline: input.anchor.c
    })),
    canExecute: false
  };
}

/** Safe render-time snapshot; validation failures never escape into React. */
export function inspectForecastInput(raw, options) {
  try {
    const input = prepareForecastInput(raw, options);
    return {
      input,
      error: null,
      key: `${forecastContentKey(input.candles)}:${input.stale ? 'stale' : 'fresh'}`
    };
  } catch (error) {
    return {
      input: null,
      error,
      key: `${error.code}:${forecastContentKey(raw)}`
    };
  }
}

export function forecastInputIssue(code, language = 'en') {
  const fa = language?.startsWith('fa');
  if (code === 'IRREGULAR_HISTORY')
    return fa
      ? 'تاریخچه شکاف زمانی دارد؛ حداقل ۴۰ کندل بسته‌شده و پیوسته پس از آخرین شکاف لازم است.'
      : 'History has time gaps. At least 40 contiguous closed candles after the last gap are required.';
  if (code === 'INVALID_HISTORY' || code === 'CONFLICTING_CANDLES')
    return fa
      ? 'دادهٔ کندل نامعتبر یا متناقض است؛ برای جلوگیری از پیش‌بینی گمراه‌کننده اجرا متوقف شد.'
      : 'Candle history is invalid or conflicting. Forecasting was stopped rather than inventing prices.';
  return null;
}
