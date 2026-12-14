/** Time units shared by signal risk, replay and ledger evaluation. */
export const DAY_MS = 86_400_000;
export const SIGNAL_HORIZONS = [1, 7, 30];
export const signalHorizon = (days) => SIGNAL_HORIZONS.includes(Number(days)) ? Number(days) : 7;

export function horizonBars(days, intervalDays = 1) {
  if (!Number.isFinite(intervalDays) || intervalDays <= 0) return null;
  return Math.max(1, Math.round(days / intervalDays));
}

/** Timestamped prices only. No timestamps are manufactured for a sparkline. */
export function signalObservations(rows = []) {
  const byTime = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || typeof row !== 'object' || row.offline || row.dataProvenance === 'offline') continue;
    const t = Array.isArray(row) ? row[0] : row.t;
    const p = Array.isArray(row) ? row[1] : row.p;
    if (Number.isFinite(t) && t > 0 && Number.isFinite(p) && p > 0) byTime.set(t, { t, p });
  }
  return [...byTime.values()].sort((a, b) => a.t - b.t);
}

/**
 * Keep the latest contiguous, regularly sampled run. Gaps must not be squeezed
 * into a shorter window. A provider's extra near-now point is dropped rather
 * than counted as a full bar. Offline visual samples never enter the engine.
 */
export function timedSignalSeries(rows = []) {
  const points = signalObservations(rows);
  if (points.length < 2) return { series: [], intervalDays: null, asOf: null };
  const gaps = points.slice(1).map((p, i) => p.t - points[i].t).sort((a, b) => a - b);
  const step = gaps[Math.floor(gaps.length / 2)];
  if (points.length > 2 && points.at(-1).t - points.at(-2).t < step * 0.5) points.pop();
  let start = points.length - 1;
  while (start > 0 && Math.abs((points[start].t - points[start - 1].t) / step - 1) <= 0.1) start--;
  const run = points.slice(start);
  return { series: run.map((p) => p.p), intervalDays: step / DAY_MS, asOf: run.at(-1)?.t ?? null };
}

/** CoinGecko 7d sparklines are hourly unless the backend explicitly thinned them. */
export function sparkSignalSeries(coin) {
  if (!coin || coin.offline || coin.dataProvenance === 'offline') return { series: [], intervalDays: null };
  const rows = Array.isArray(coin.sparkline) ? coin.sparkline : [];
  const valid = rows.every((p) => Number.isFinite(p) && p > 0);
  const hours = coin.sparklineStepHours ?? 1;
  if (!valid || !Number.isFinite(hours) || hours <= 0) return { series: [], intervalDays: null };
  return { series: rows, intervalDays: hours / 24 };
}

/** Align an existing reference to a coarser cadence, never interpolate it. */
export function signalReference(input, intervalDays) {
  if (!input?.series?.length || !Number.isFinite(intervalDays) || intervalDays <= 0 || !input.intervalDays) return [];
  const ratio = intervalDays / input.intervalDays;
  const step = Math.round(ratio);
  if (step < 1 || Math.abs(ratio - step) > 0.01) return [];
  const out = [];
  for (let i = input.series.length - 1; i >= 0; i -= step) out.push(input.series[i]);
  return out.reverse();
}

/** Prefer a usable timestamped run, otherwise a real hourly sparkline.
 * Never fill gaps or assign a chart timestamp to a sparkline fallback.
 */
export function selectSignalInput(chart, coin) {
  const timed = timedSignalSeries(chart);
  if (timed.series.length >= 30) return { ...timed, source: 'chart' };
  const spark = sparkSignalSeries(coin);
  if (spark.series.length >= 30) return { ...spark, asOf: null, source: 'sparkline' };
  return { ...timed, source: 'chart' };
}

/** Selected lookback, with a disclosed 30-sample indicator warm-up floor. */
export function signalWindow(series, days, intervalDays) {
  const bars = horizonBars(signalHorizon(days), intervalDays);
  return (series ?? []).slice(-Math.max(30, (bars ?? 29) + 1));
}

/** Preserve the complete time span when reducing SVG points. */
export function signalChartSamples(series, limit = 96) {
  if (series.length <= limit) return series;
  return Array.from({ length: limit }, (_, i) => series[Math.round(i * (series.length - 1) / (limit - 1))]);
}
