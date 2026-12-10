import { DAY_MS } from './signalTime.js';

/** The audit follows the current cohort, not merely the last array element.
 * Never reinterpret another model, direction or quote currency as this card.
 */
export function selectSignalSnapshot(history, { coinId, horizon, direction, modelVersion, now = Date.now() } = {}) {
  if (!coinId || !modelVersion || !['up', 'down'].includes(direction) || ![1, 7, 30].includes(horizon) || !Number.isFinite(now)) return null;
  let latest = null;
  for (const row of Array.isArray(history) ? history : []) {
    if (row?.schemaVersion !== 2 || row.quoteCurrency !== 'usd' || row.coinId !== coinId
      || row.horizon !== horizon || row.direction !== direction || row.modelVersion !== modelVersion
      || !Number.isFinite(row.ts) || row.ts <= 0 || row.ts > now) continue;
    if (!latest || row.ts > latest.ts) latest = row;
  }
  return latest;
}

/**
 * Paper path evaluation for an ISSUED snapshot. OHLC timestamps must be bar
 * CLOSE times. Only complete contiguous bars wholly AFTER issuance may prove
 * first-touch order; sampled closes are explicitly partial observations.
 */
export function evaluateSignalPath(snapshot, candles = [], { intervalMs, now = Date.now() } = {}) {
  const entry = snapshot?.entryPrice, start = snapshot?.ts;
  const days = snapshot?.horizon, target = snapshot?.target, stop = snapshot?.stop;
  const direction = snapshot?.direction;
  const empty = { status: 'unavailable', exit: null, exitAt: null, exitPrice: null, grossDirectionalPct: null,
    observedMaxDrawdownPct: null, maxAdverseExcursionPct: null, complete: false, samples: 0, mode: 'none' };
  if (![entry, start, target, stop, intervalMs, now].every(Number.isFinite) || entry <= 0 || intervalMs <= 0
    || ![1, 7, 30].includes(days) || !['up', 'down'].includes(direction)
    || (direction === 'up' ? !(target > entry && stop > 0 && stop < entry) : !(target > 0 && target < entry && stop > entry))) return empty;
  const due = start + days * DAY_MS;
  const limit = Math.min(now, due);
  const rows = (Array.isArray(candles) ? candles : []).filter((r) => r && !r.offline && r.dataProvenance !== 'offline'
    && Number.isFinite(r.t) && r.t > start && r.t <= limit).sort((a, b) => a.t - b.t);
  if (!rows.length) return empty;
  let previous = start, peak = entry, dd = 0, adverse = 0, complete = true, ohlcOnly = true;
  let exit = null, exitPrice = null, exitAt = null, samples = 0, lastClose = null;
  const sign = direction === 'up' ? 1 : -1;
  for (const r of rows) {
    if (r.t <= previous) { complete = false; continue; }
    const ohlc = [r.open, r.high, r.low, r.close].every((p) => Number.isFinite(p) && p > 0)
      && r.high >= Math.max(r.open, r.close) && r.low <= Math.min(r.open, r.close) && r.high >= r.low;
    const close = ohlc ? r.close : r.p;
    if (!Number.isFinite(close) || close <= 0) { complete = false; continue; }
    if (r.t - previous !== intervalMs || r.dataProvenance === 'stale') complete = false;
    if (!ohlc) { ohlcOnly = false; complete = false; }
    previous = r.t; lastClose = close; samples++;
    peak = Math.max(peak, close);
    dd = Math.max(dd, (peak - close) / peak * 100);
    adverse = Math.max(adverse, direction === 'up' ? (entry - (ohlc ? r.low : close)) / entry * 100
      : ((ohlc ? r.high : close) - entry) / entry * 100);
    const openedBeyondStop = ohlc && (direction === 'up' ? r.open <= stop : r.open >= stop);
    const openedBeyondTarget = ohlc && (direction === 'up' ? r.open >= target : r.open <= target);
    const hitStop = direction === 'up' ? (ohlc ? r.low : close) <= stop : (ohlc ? r.high : close) >= stop;
    const hitTarget = direction === 'up' ? (ohlc ? r.high : close) >= target : (ohlc ? r.low : close) <= target;
    if (openedBeyondStop || openedBeyondTarget) {
      exit = openedBeyondStop ? 'stop' : 'target'; exitPrice = r.open; exitAt = r.t - intervalMs;
    } else if (hitStop && hitTarget) { exit = 'ambiguous'; exitAt = r.t; }
    else if (hitStop || hitTarget) { exit = hitStop ? 'stop' : 'target'; exitPrice = ohlc ? (hitStop ? stop : target) : close; exitAt = r.t; }
    if (exit) break;
  }
  if (!samples) return empty;
  if (!exit && previous >= due && now >= due) { exit = 'horizon'; exitPrice = lastClose; exitAt = previous; }
  const proven = complete && ohlcOnly && exit != null && exit !== 'ambiguous';
  return { status: exit === 'ambiguous' && complete ? 'ambiguous' : proven ? 'evaluated' : 'partial',
    exit, exitAt, exitPrice: proven ? exitPrice : null,
    grossDirectionalPct: proven ? sign * (exitPrice - entry) / entry * 100 : null,
    // Close-to-close drawdown is an observation, not intrabar drawdown or account equity.
    observedMaxDrawdownPct: dd, maxAdverseExcursionPct: exit ? null : Math.max(0, adverse),
    complete: proven, samples, mode: ohlcOnly ? 'ohlc' : 'sampled-closes' };
}
