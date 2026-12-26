// Presentation-only measurements. No predictions, interpolation or extra reads.
export const DAY_MS = 86_400_000;

/** Last valid observation per UTC date; today's observation may be partial. */
export function dailyObservations(series) {
  const days = new Map();
  for (const row of series || []) {
    if (!Number.isFinite(row?.t) || row.t <= 0 || row.t >= 8.64e15 || !Number.isFinite(row?.p) || row.p <= 0) continue;
    const day = Math.floor(row.t / DAY_MS) * DAY_MS;
    const prior = days.get(day);
    if (!prior || row.t >= prior.t) days.set(day, { t: row.t, p: row.p, day });
  }
  return [...days.values()].sort((a, b) => a.day - b.day);
}

/** Day-based history rules must not silently treat missing dates as days. */
export function contiguousDailyHistory(series) {
  const daily = dailyObservations(series);
  let start = daily.length - 1;
  while (start > 0 && daily[start].day - daily[start - 1].day === DAY_MS) start -= 1;
  return daily.slice(Math.max(0, start));
}

/** Match UTC dates, not array tails. Never compare two different calendar days. */
export function alignDailyPerformance(seriesA, seriesB) {
  const b = new Map(dailyObservations(seriesB).map((row) => [row.day, row]));
  const shared = dailyObservations(seriesA).filter((row) => b.has(row.day));
  if (shared.length < 2) return [];
  const baseA = shared[0].p;
  const baseB = b.get(shared[0].day).p;
  const result = shared.map((row, i) => ({
    i, t: row.day, a: row.p / baseA * 100, b: b.get(row.day).p / baseB * 100,
    aPa: row.p, bPa: b.get(row.day).p
  }));
  return result.every((row) => Number.isFinite(row.a) && Number.isFinite(row.b)) ? result : [];
}

/** USD shares require two nonnegative measured amounts and nonzero turnover. */
export function measuredBuyShare(flow) {
  const buy = flow?.buyUsd;
  const sell = flow?.sellUsd;
  if (!Number.isFinite(buy) || !Number.isFinite(sell) || buy < 0 || sell < 0 || buy + sell <= 0) return null;
  if (!Number.isFinite(buy + sell)) return null;
  return buy / (buy + sell) * 100;
}
