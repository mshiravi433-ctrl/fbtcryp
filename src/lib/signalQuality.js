import { DAY_MS } from './signalTime.js';

export const QUOTE_MAX_AGE_MS = 5 * 60_000;
export const CLOCK_SKEW_MS = 30_000;

/** Upstream timestamps only. A fetch time or analysis creation time is not one. */
export function sourceTimestamp(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 1e12 ? value : null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && time >= 1e12 ? time : null;
}

function sourceAge(asOf, maxAgeMs, now, provenance) {
  const stamp = sourceTimestamp(asOf);
  const valid = Number.isFinite(now) && stamp != null && stamp <= now + CLOCK_SKEW_MS;
  const ageMs = valid ? Math.max(0, now - stamp) : null;
  const state = provenance === 'offline' ? 'offline' : provenance === 'stale' ? 'stale'
    : ageMs == null ? 'unknown' : ageMs > maxAgeMs ? 'stale' : 'fresh';
  return { asOf: valid ? stamp : null, ageMs, maxAgeMs, state };
}

/** These two inputs are the quote and series, NOT an audit of every evidence feed. */
export function readSignalQuality(signal, now = Date.now()) {
  const input = signal?.dataQuality || {};
  const coin = signal?.coin || {};
  const quoteProvenance = signal?.offline || coin.offline ? 'offline' : coin.dataProvenance;
  const quote = sourceAge(input.quoteAsOf ?? coin.lastUpdated ?? coin.last_updated,
    QUOTE_MAX_AGE_MS, now, quoteProvenance);
  const interval = input.intervalDays;
  // A 30d chart normally has hourly closes. Allow two bars, never a full day.
  const chartMaxAge = Number.isFinite(interval) && interval > 0
    ? Math.max(QUOTE_MAX_AGE_MS, Math.min(6 * 3600_000, interval * DAY_MS * 2))
    : QUOTE_MAX_AGE_MS;
  const series = sourceAge(input.seriesAsOf, chartMaxAge, now, input.seriesProvenance);
  const states = [quote.state, series.state];
  const state = states.includes('offline') ? 'offline' : states.includes('stale') ? 'stale'
    : states.includes('unknown') ? 'unknown' : 'fresh';
  return { state, quote, series };
}

/**
 * Validity of an ISSUED snapshot, independent of its directional horizon result.
 * Only a fresh, timestamped observation within its lifetime can invalidate it.
 * A gap between observations is never interpreted as a target/stop hit.
 */
export function signalLifecycle(signal, { now = Date.now(), observation = null } = {}) {
  if (!Number.isFinite(now)) return { state: 'unknown', expiresAt: null };
  const issuedAt = sourceTimestamp(signal?.ts ?? signal?.at);
  const days = signal?.horizon ?? signal?.timeframe;
  const expiresAt = issuedAt != null && [1, 7, 30].includes(days) ? issuedAt + days * DAY_MS : null;
  if (sourceTimestamp(signal?.invalidatedAt) != null) {
    return { state: 'invalidated', expiresAt, invalidatedAt: signal.invalidatedAt, invalidatedPrice: signal.invalidatedPrice ?? null };
  }
  const observedAt = sourceTimestamp(observation?.t);
  const price = observation?.p;
  const stop = signal?.stop;
  const direction = signal?.direction ?? signal?.tradeDirection;
  const usable = issuedAt != null && expiresAt != null && observedAt != null
    && observedAt > issuedAt && observedAt <= expiresAt && observedAt <= now + CLOCK_SKEW_MS
    && now - observedAt <= QUOTE_MAX_AGE_MS && !observation?.offline && observation?.dataProvenance !== 'stale'
    && observation?.dataProvenance !== 'offline' && Number.isFinite(price) && price > 0 && Number.isFinite(stop) && stop > 0;
  const crossed = usable && (direction === 'up' ? price <= stop : direction === 'down' ? price >= stop : false);
  if (crossed) return { state: 'invalidated', expiresAt, invalidatedAt: observedAt, invalidatedPrice: price };
  return { state: expiresAt == null ? 'unknown' : now >= expiresAt ? 'expired' : 'active', expiresAt };
}

/** Legacy callers without quality metadata retain their contract, never an offline override. */
export function signalAlertEligible(signal, kind, now = Date.now()) {
  if (!Number.isFinite(now)) return false;
  if (signal?.offline || signal?.coin?.offline || ['offline', 'stale'].includes(signal?.coin?.dataProvenance)) return false;
  if (['expired', 'invalidated'].includes(signalLifecycle(signal, { now }).state)) return false;
  if (!signal?.dataQuality) return true;
  const quality = readSignalQuality(signal, now);
  // Price/turnover alerts use the quote; derived signal alerts require both inputs.
  return ['price', 'volume'].includes(kind) ? quality.quote.state === 'fresh' : quality.state === 'fresh';
}
