import { DAY_MS } from './signalTime.js';

import { SIGNAL_MODEL_VERSION } from './signalVersion.js';
export { SIGNAL_MODEL_VERSION } from './signalVersion.js';
export const CALIBRATION_MIN_TRAIN = 20;
export const CALIBRATION_MIN_TEST = 20;
export const CALIBRATION_MIN_BIN = 10;
const bucket = (score) => score < 50 ? 0 : score < 65 ? 1 : score < 80 ? 2 : 3;
const validScore = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100;
const probability = (rows) => (rows.filter((r) => r.result === 'success').length + 1) / (rows.length + 2);
export function wilsonInterval(hits, n) {
  if (!Number.isInteger(n) || n < 1 || !Number.isInteger(hits) || hits < 0 || hits > n) return null;
  const z = 1.96, p = hits / n, d = 1 + z * z / n;
  const center = (p + z * z / (2 * n)) / d;
  const half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
  return { low: Math.max(0, center - half) * 100, high: Math.min(1, center + half) * 100 };
}

/**
 * Prospective ledger only, SAME asset/horizon/direction/model. No price-only
 * replay is passed off as historical smart-money/full-engine predictions.
 * Flat and missing outcomes stay reported but are excluded from binary fit.
 */
export function calibrateSignals(history = [], { coinId, horizon, direction, score, now = Date.now(), modelVersion = SIGNAL_MODEL_VERSION } = {}) {
  const candidates = (Array.isArray(history) ? history : []).filter((r) => r?.schemaVersion === 2 && r.quoteCurrency === 'usd'
    && r.modelVersion === modelVersion && r.coinId === coinId && r.horizon === horizon && r.direction === direction
    && r.qualityAtIssue === 'fresh' && r.settled && r.evaluationStatus === 'evaluated'
    && Number.isFinite(r.ts) && r.ts > 0 && Number.isFinite(r.evaluatedAt) && r.evaluatedAt <= now
    && Number.isFinite(r.settledAt) && r.settledAt >= r.evaluatedAt && r.settledAt <= now
    && r.evaluatedAt <= r.ts + horizon * DAY_MS && r.ts + horizon * DAY_MS - r.evaluatedAt <= 5 * 60_000
    && validScore(r.confidence) && ['up', 'down'].includes(direction) && [1, 7, 30].includes(horizon)
    && ['success', 'failed', 'flat'].includes(r.result)).sort((a, b) => a.ts - b.ts);
  const seen = new Set();
  const cohort = candidates.filter((r) => {
    if (typeof r.id !== 'string' || !r.id || seen.has(r.id)) return false;
    seen.add(r.id); return true;
  });
  const rows = [];
  let nextEntry = -Infinity;
  for (const r of cohort) {
    if (r.ts < nextEntry) continue;
    rows.push(r);
    nextEntry = r.ts + r.horizon * DAY_MS;
  }
  const binary = rows.filter((r) => r.result !== 'flat');
  const split = Math.floor(binary.length * 0.6);
  const test = binary.slice(split);
  const cutoff = test[0]?.ts ?? Infinity;
  // Purge labels whose horizon OR actual observation/settlement was not yet
  // known at the holdout boundary. A late-opened browser is not early evidence.
  const train = binary.slice(0, split).filter((r) => r.ts + horizon * DAY_MS < cutoff && r.settledAt < cutoff);
  const bins = [0, 1, 2, 3].map((b) => train.filter((r) => bucket(r.confidence) === b));
  const predictions = test.map((r) => {
    const bin = bins[bucket(r.confidence)];
    return { row: r, p: bin.length >= CALIBRATION_MIN_BIN ? probability(bin) : null };
  });
  const scored = predictions.filter((r) => r.p != null);
  const enough = train.length >= CALIBRATION_MIN_TRAIN && scored.length >= CALIBRATION_MIN_TEST;
  const baseline = train.length ? probability(train) : null;
  const brier = enough ? scored.reduce((s, { row, p }) => s + (p - (row.result === 'success' ? 1 : 0)) ** 2, 0) / scored.length : null;
  const baselineBrier = enough ? scored.reduce((s, { row }) => s + (baseline - (row.result === 'success' ? 1 : 0)) ** 2, 0) / scored.length : null;
  const currentBin = validScore(score) ? bins[bucket(score)] : [];
  const hits = scored.filter(({ row }) => row.result === 'success').length;
  // A second, expanding-window evaluation: each prediction may use ONLY
  // labels whose settlement was known strictly before that prediction issued.
  const walk = [];
  for (let i = CALIBRATION_MIN_TRAIN; i < binary.length; i++) {
    const r = binary[i];
    const past = binary.slice(0, i).filter((p) => p.ts + horizon * DAY_MS < r.ts && p.settledAt < r.ts);
    const bin = past.filter((p) => bucket(p.confidence) === bucket(r.confidence));
    if (past.length >= CALIBRATION_MIN_TRAIN && bin.length >= CALIBRATION_MIN_BIN) walk.push({ row: r, p: probability(bin), base: probability(past) });
  }
  return {
    status: enough ? 'evaluated' : 'insufficient', modelVersion, cohort: cohort.length,
    independent: rows.length, overlapping: cohort.length - rows.length, flat: rows.length - binary.length,
    train: train.length, test: test.length, scored: scored.length,
    purged: split - train.length, brier, baselineBrier,
    skill: enough ? baselineBrier - brier : null,
    holdoutHitRate: enough ? hits / scored.length * 100 : null,
    interval: enough ? wilsonInterval(hits, scored.length) : null,
    // No probability unless BOTH the independent holdout and matching bin have support.
    probability: enough && currentBin.length >= CALIBRATION_MIN_BIN ? probability(currentBin) * 100 : null,
    walkForward: { samples: walk.length, brier: walk.length >= CALIBRATION_MIN_TEST
      ? walk.reduce((s, p) => s + (p.p - (p.row.result === 'success' ? 1 : 0)) ** 2, 0) / walk.length : null,
      baselineBrier: walk.length >= CALIBRATION_MIN_TEST
        ? walk.reduce((s, p) => s + (p.base - (p.row.result === 'success' ? 1 : 0)) ** 2, 0) / walk.length : null },
    reliability: bins.map((bin, b) => {
      const held = scored.filter((p) => bucket(p.row.confidence) === b);
      const count = held.length, wins = held.filter((p) => p.row.result === 'success').length;
      return { bin: b, train: bin.length, test: count, predicted: bin.length >= CALIBRATION_MIN_BIN ? probability(bin) * 100 : null,
        observed: enough && count >= CALIBRATION_MIN_BIN ? wins / count * 100 : null,
        interval: enough && count >= CALIBRATION_MIN_BIN ? wilsonInterval(wins, count) : null };
    })
  };
}
