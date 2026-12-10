/**
 * SIGNAL INTELLIGENCE — local persistence (watchlist, alerts, history, consent)
 * ---------------------------------------------------------------------------
 * Everything here is local-only and fail-closed:
 *
 *   · Watchlist  — the user's starred assets; survives reloads.
 *   · Alerts     — { price, confidence, volume, whale, smartMoney, riskChange,
 *                   newSignal, signalUpgrade, signalDowngrade } conditions.
 *                  Evaluated against REAL signal data each refresh; an alert
 *                  fires at most once per cooldown. Local notifications use
 *                  the existing lib/notify.js permission path.
 *   · History    — the LEARNING LOOP: every READY signal is recorded with its
 *                  entry price; once its horizon has elapsed the actual move
 *                  is compared with the call and the result is stored. Nothing
 *                  is ever fabricated, so performance starts honest (0 sample)
 *                  and grows only from real observations.
 *   · Consent    — portfolio-aware AI analysis is OFF by default. The user
 *                  must opt in, and even then only aggregate exposure is ever
 *                  sent — never an address, amount or key.
 */

import { localReasonFromEvidence } from './signalEngine.js';
import { readSignalQuality, signalLifecycle, signalAlertEligible, sourceTimestamp } from './signalQuality.js';
import { DAY_MS, SIGNAL_HORIZONS, signalObservations } from './signalTime.js';
import { validateAlertDraft, ALERT_ERRORS } from './signalAlertRules.js';

const KEYS = {
  watch: 'fbt-signal-watch-v1',
  alerts: 'fbt-signal-alerts-v1',
  history: 'fbt-signal-history-v1',
  calibration: 'fbt-signal-calibration-v1',
  consent: 'fbt-signal-consent-v1'
};

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return value;
  } catch {
    return value; // private mode / quota — in-memory state still works
  }
}

/* ═══════════════════════════ WATCHLIST ══════════════════════════════ */

export function readWatchlist() {
  const d = read(KEYS.watch, { ids: [] });
  return Array.isArray(d.ids) ? d.ids : [];
}

export function toggleWatch(id) {
  const ids = readWatchlist();
  const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
  write(KEYS.watch, { ids: next, at: Date.now() });
  return next;
}

export const isWatched = (id) => readWatchlist().includes(id);

/* ═══════════════════════════ ALERTS ═════════════════════════════════ */

export const ALERT_KINDS = ['price', 'confidence', 'volume', 'whale', 'smartMoney', 'riskChange'];

/**
 * Create an alert. `condition` is one of 'above' | 'below' and `value` the
 * threshold (price in USD, confidence in %, volume turnover %).
 */
export function createAlert({ symbol, coinId = null, kind, condition, value, lang = 'en', current = null }) {
  if (!symbol || !ALERT_KINDS.includes(kind) || !['above', 'below'].includes(condition)) return null;
  const alerts = readAlerts();
  /*
   * ONE VALIDATOR, NOT THREE HALF-CHECKS (2026-12-02).
   *
   * This used to test `Number.isFinite` and nothing else, so «price above 0»
   * (true the moment it is saved), a 250% confidence rule (which can never
   * fire) and a list with no ceiling (until localStorage refuses the write)
   * all got through. The sheet validates first and shows the reason; this is
   * the backstop for every other caller, so it must refuse the same drafts.
   */
  const verdict = validateAlertDraft({ kind, condition, value, existing: alerts, symbol, current });
  if (!verdict.ok) {
    /* The duplicate rule keeps its old shape: a no-op that returns the list,
       because re-arming the same rule is not an error the user must dismiss. */
    if (verdict.code === ALERT_ERRORS.DUPLICATE) return alerts;
    return null;
  }
  const v = verdict.value;
  const row = {
    id: `sig-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    symbol: String(symbol).toUpperCase().slice(0, 12),
    coinId,
    kind,
    condition,
    value: v,
    lang,
    active: true,
    createdAt: Date.now(),
    firedAt: 0,
    firedCount: 0
  };
  const next = [...alerts, row];
  write(KEYS.alerts, next);
  return next;
}

export function readAlerts() {
  const d = read(KEYS.alerts, []);
  return Array.isArray(d) ? d : [];
}

export function deleteAlert(id) {
  const next = readAlerts().filter((a) => a.id !== id);
  write(KEYS.alerts, next);
  return next;
}

export function setAlertActive(id, active) {
  const next = readAlerts().map((a) => (a.id === id ? { ...a, active: Boolean(active) } : a));
  write(KEYS.alerts, next);
  return next;
}

const ALERT_COOLDOWN_MS = 6 * 60 * 60 * 1000;

/**
 * Pure evaluator: which alerts fire against the current real signal data.
 * Returns `{ fired:[alerts], next:[alerts] }`. An alert fires at most once
 * per cooldown window even while the condition keeps holding.
 */
export function evaluateSignalAlerts({ alerts = readAlerts(), signals = [], now = Date.now() } = {}) {
  const next = alerts.map((a) => ({ ...a }));
  const fired = [];
  const store = new Map();

  for (const alert of next) {
    if (!alert.active) continue;
    const matches = signals.filter((s) => {
      const sym = String(s?.coin?.symbol || '').toUpperCase();
      return sym === String(alert.symbol).toUpperCase();
    });
    if (!matches.length) continue;
    const s = matches[0];
    if (!s || s.status !== 'READY' || !signalAlertEligible(s, alert.kind, now)) continue;

    let hit = false;
    let value = null;
    switch (alert.kind) {
      case 'price':
        value = s.coin.price ?? null;
        hit = value != null && (alert.condition === 'above' ? value >= alert.value : value <= alert.value);
        break;
      case 'confidence':
        value = s.confidence ?? null;
        hit = value != null && (alert.condition === 'above' ? value >= alert.value : value <= alert.value);
        break;
      case 'volume':
        value = s.volumeChange ?? null;
        hit = value != null && (alert.condition === 'above' ? value >= alert.value : value <= alert.value);
        break;
      case 'whale':
        value = s.whale === 'inflow' ? 1 : s.whale === 'outflow' ? -1 : 0;
        hit = alert.condition === 'above' ? value === 1 : value === -1;
        break;
      case 'smartMoney':
        value = s.smartMoney === 'bullish' ? 1 : s.smartMoney === 'bearish' ? -1 : 0;
        hit = alert.condition === 'above' ? value === 1 : value === -1;
        break;
      case 'riskChange':
        value = s.riskScore ?? null;
        hit = value != null && (alert.condition === 'above' ? value >= alert.value : value <= alert.value);
        break;
      default:
        break;
    }
    if (!hit) continue;

    const key = `${alert.id}`;
    const firedAt = store.get(key) ?? alert.firedAt;
    if (firedAt && now - firedAt < ALERT_COOLDOWN_MS) continue; // cooldown
    store.set(key, now);
    alert.firedAt = now;
    alert.firedCount = (alert.firedCount || 0) + 1;
    fired.push({ ...alert, value });
  }

  return { fired, next };
}

/* ═══════════════════════════ HISTORY + LEARNING LOOP ════════════════ */

const HORIZON_MS = { 1: 24 * 3600_000, 7: 7 * 24 * 3600_000, 30: 30 * 24 * 3600_000 };

/**
 * Record a READY signal into the history ledger. Deduplicated per coin,
 * horizon and calendar day — a 30s poll must never spam the ledger with the
 * same signal re-recorded at a slightly different price.
 */
export function recordSignal(signal, now = Date.now()) {
  if (!signal || signal.status !== 'READY' || signal.offline || signal.coin?.offline
    || signal.coin?.dataProvenance === 'offline' || signal.coin?.dataProvenance === 'stale'
    || (signal.quoteCurrency != null && signal.quoteCurrency !== 'usd')
    || !signal.coin?.id || !Number.isFinite(signal.coin.price) || signal.coin.price <= 0
    || !SIGNAL_HORIZONS.includes(signal.timeframe) || !Number.isFinite(now)) return readHistory();
  if (['stale', 'offline'].includes(readSignalQuality(signal, now).state)
    || ['expired', 'invalidated'].includes(signalLifecycle(signal, { now }).state)) return readHistory();
  const history = readHistory();
  const issuedAt = sourceTimestamp(signal.at) ?? now;
  const day = new Date(issuedAt).toISOString().slice(0, 10);
  const entry = {
    id: `v2:${signal.modelVersion || 'unversioned'}:${signal.coin.id}:${signal.timeframe}:${day}`,
    schemaVersion: 2,
    quoteCurrency: 'usd',
    dueAt: issuedAt + HORIZON_MS[signal.timeframe],
    evaluationStatus: 'pending',
    dataQuality: signal.dataQuality ?? null,
    modelVersion: signal.modelVersion ?? null,
    qualityAtIssue: readSignalQuality(signal, now).state,
    validity: 'active',
    invalidatedAt: null,
    symbol: signal.coin.symbol,
    coinId: signal.coin.id,
    ts: issuedAt,
    entryPrice: signal.coin.price,
    horizon: signal.timeframe,
    target: signal.target ?? null,
    stop: signal.stop ?? null,
    confidence: signal.confidence,
    classification: signal.classification,
    risk: signal.risk,
    direction: ['up', 'down'].includes(signal.tradeDirection) ? signal.tradeDirection
      : ['STRONG_BUY', 'BUY'].includes(signal.classification) ? 'up'
        : signal.classification === 'SELL' ? 'down' : 'flat',
    settled: false,
    result: null,
    outcomePct: null,
    drawdownPct: null,
    settledAt: null,
    reasons: signal.reasons || []
  };
  if (history.some((h) => h.id === entry.id)) return history;
  history.push(entry);
  // keep the ledger bounded
  if (history.length > 500) history.splice(0, history.length - 500);
  write(KEYS.history, history);
  return history;
}

/** Persist an updated alert list (used by the evaluator after evaluation). */
export function saveAlerts(alerts) {
  write(KEYS.alerts, Array.isArray(alerts) ? alerts : []);
  return alerts;
}

export function readHistory() {
  const d = read(KEYS.history, []);
  return Array.isArray(d) ? d.filter((h) => h && typeof h === 'object' && !Array.isArray(h)) : [];
}

/**
 * Evaluate a directional forecast at its deadline, NOT a trade simulation.
 * Only timestamped USD observations at/before the deadline and at most five
 * minutes old qualify. Never substitute the price when the user returns.
 * Legacy rows stay readable but cannot be retroactively verified or scored.
 */
export const MAX_SETTLEMENT_LAG_MS = 5 * 60_000;
const roundPct = (n) => Math.round(n * 100) / 100;
const finite = (n) => typeof n === 'number' && Number.isFinite(n);

export function settleHistory({ history = readHistory(), observations = {}, now = Date.now() } = {}) {
  let changed = false;
  const samples = new Map(Object.entries(observations).map(([id, rows]) => [id, signalObservations(rows)]));
  const next = history.map((h) => {
    if (h?.schemaVersion !== 2 || h.quoteCurrency !== 'usd' || h.settled) return h;
    if (!finite(h.ts) || !finite(h.entryPrice) || h.entryPrice <= 0 || !SIGNAL_HORIZONS.includes(h.horizon)) return h;
    const dueAt = h.ts + h.horizon * DAY_MS;
    if (now < dueAt) return h;
    // Sorted ascending: the last eligible actual observation wins.
    const point = (samples.get(h.coinId) || []).filter((p) => p.t <= dueAt && dueAt - p.t <= MAX_SETTLEMENT_LAG_MS).at(-1);
    if (!point) {
      if (h.evaluationStatus === 'unavailable') return h;
      changed = true;
      return { ...h, evaluationStatus: 'unavailable' };
    }
    const move = ((point.p - h.entryPrice) / h.entryPrice) * 100;
    const directionalMove = h.direction === 'up' ? move : h.direction === 'down' ? -move : null;
    const result = directionalMove == null || Math.abs(move) <= 0.5 ? 'flat'
      : directionalMove > 0 ? 'success' : 'failed';
    changed = true;
    return { ...h, dueAt, settled: true, evaluationStatus: 'evaluated', result,
      outcomePct: roundPct(move),
      directionalMovePct: directionalMove == null ? null : roundPct(directionalMove),
      // Endpoint adverse move is NOT maximum drawdown; no path is claimed.
      endpointAdversePct: directionalMove == null ? null : roundPct(Math.max(0, -directionalMove)),
      drawdownPct: null,
      evaluatedPrice: point.p, evaluatedAt: point.t, settledAt: now };
  });
  if (!changed) return history;
  write(KEYS.history, next);
  saveCalibrationOutcomes(next);
  return next;
}

/** Latch only observed stop invalidations; this does not simulate an exit. */
export function updateHistoryValidity({ history = readHistory(), quotes = {}, now = Date.now() } = {}) {
  let changed = false;
  const next = history.map((row) => {
    if (row?.schemaVersion !== 2 || row.quoteCurrency !== 'usd' || row.settled || row.invalidatedAt) return row;
    const state = signalLifecycle(row, { now, observation: quotes[row.coinId] });
    if (state.state !== 'invalidated') return row;
    changed = true;
    return { ...row, validity: 'invalidated', invalidatedAt: state.invalidatedAt, invalidatedPrice: state.invalidatedPrice };
  });
  if (!changed) return history;
  write(KEYS.history, next);
  return next;
}

/** Compact, bounded prospective archive: 20 cohorts × 100 independent rows. */
export function readCalibrationHistory() {
  const rows = read(KEYS.calibration, []);
  return Array.isArray(rows) ? rows.filter((r) => r && typeof r === 'object') : [];
}
export function mergeCalibrationOutcomes(archive = [], history = []) {
  const cohorts = new Map();
  const seen = new Set();
  for (const r of [...archive, ...history].filter(Boolean).sort((a, b) => a.ts - b.ts)) {
    if (typeof r.id !== 'string' || !r.id || typeof r.modelVersion !== 'string' || !r.modelVersion || r.schemaVersion !== 2 || r.quoteCurrency !== 'usd' || r.qualityAtIssue !== 'fresh'
      || !r.settled || r.evaluationStatus !== 'evaluated' || !['success', 'failed', 'flat'].includes(r.result)
      || !['up', 'down'].includes(r.direction) || !SIGNAL_HORIZONS.includes(r.horizon)
      || !Number.isFinite(r.confidence) || r.confidence < 0 || r.confidence > 100
      || !Number.isFinite(r.ts) || !Number.isFinite(r.settledAt) || !Number.isFinite(r.evaluatedAt)
      || seen.has(r.id)) continue;
    seen.add(r.id);
    const key = `${r.modelVersion}:${r.coinId}:${r.horizon}:${r.direction}`;
    const rows = cohorts.get(key) || [];
    if (rows.length && r.ts < rows.at(-1).ts + r.horizon * DAY_MS) continue;
    const { id, modelVersion, coinId, horizon, direction, ts, confidence, result, evaluatedAt, settledAt } = r;
    rows.push({ id, schemaVersion: 2, quoteCurrency: 'usd', modelVersion, coinId, horizon, direction, ts,
      confidence, result, evaluatedAt, settledAt, settled: true, evaluationStatus: 'evaluated', qualityAtIssue: 'fresh' });
    cohorts.set(key, rows.slice(-100));
  }
  return [...cohorts.values()].sort((a, b) => b.at(-1).ts - a.at(-1).ts).slice(0, 20).flat();
}
function saveCalibrationOutcomes(history) {
  const prior = readCalibrationHistory();
  const next = mergeCalibrationOutcomes(prior, history);
  if (JSON.stringify(next) !== JSON.stringify(prior)) write(KEYS.calibration, next);
}

/** Verified directional outcomes only; neither a short PnL nor net returns. */
export function performance(history = readHistory()) {
  const settled = history.filter((h) => h?.schemaVersion === 2 && h.quoteCurrency === 'usd'
    && h.settled && h.evaluationStatus === 'evaluated' && ['success', 'failed', 'flat'].includes(h.result)
    && finite(h.outcomePct));
  const directional = settled.filter((h) => ['up', 'down'].includes(h.direction) && finite(h.directionalMovePct));
  const success = directional.filter((h) => h.result === 'success').length;
  const failed = directional.filter((h) => h.result === 'failed').length;
  const ranked = [...directional].sort((a, b) => b.directionalMovePct - a.directionalMovePct);
  const describe = (h) => h ? { pct: h.directionalMovePct, symbol: h.symbol } : null;
  return {
    totalSignals: history.length,
    settledSignals: settled.length,
    excludedLegacy: history.filter((h) => h?.schemaVersion !== 2).length,
    successful: settled.length ? success : null,
    failed: settled.length ? failed : null,
    accuracy: success + failed ? roundPct(success / (success + failed) * 100) : null,
    avgDirectionalMove: directional.length
      ? roundPct(directional.reduce((sum, h) => sum + h.directionalMovePct, 0) / directional.length) : null,
    avgPriceMove: settled.length
      ? roundPct(settled.reduce((sum, h) => sum + h.outcomePct, 0) / settled.length) : null,
    // Retained as null for older consumers: there is no execution/path data.
    avgReturn: null,
    avgDrawdown: null,
    best: describe(ranked[0]),
    worst: describe(ranked.at(-1)),
    note: success + failed ? null : 'insufficientHistory'
  };
}

/* ═══════════════════════════ CONSENT ═════════════════════════════════ */

const DEFAULT_CONSENT = { portfolioAi: false };

export function readConsent() {
  const d = read(KEYS.consent, DEFAULT_CONSENT);
  return { portfolioAi: Boolean(d?.portfolioAi) };
}

export function setConsent(patch = {}) {
  const next = { ...readConsent(), ...patch };
  write(KEYS.consent, next);
  return next;
}

/**
 * Build the aggregate portfolio line that MAY be sent to the AI when the user
 * opted in. Never an address: only symbol → exposure % and total categories.
 */
export function portfolioSummaryForAi({ positions = [], priceMap = {} } = {}) {
  const rows = (positions ?? [])
    .map((p) => ({
      symbol: p.symbol,
      coinId: p.coinId,
      value: Number.isFinite(Number(p.qty)) && priceMap?.[p.coinId] != null ? Number(p.qty) * Number(priceMap[p.coinId]) : null
    }))
    .filter((r) => r.value != null);
  const total = rows.reduce((s, r) => s + r.value, 0);
  if (!rows.length || total <= 0) return null;
  return {
    totalUsd: Math.round(total),
    exposure: rows
      .map((r) => ({ symbol: r.symbol, exposurePct: Math.round((r.value / total) * 1000) / 10 }))
      .sort((a, b) => b.exposurePct - a.exposurePct)
      .slice(0, 10)
  };
}

/** Deterministic per-signal reasons from evidence (client mirror). */
export function reasonsFromEvidence(evidence = []) {
  const safe = {};
  for (const e of evidence) {
    if (e?.key === 'momentum' || e?.key?.startsWith('momentum')) safe.momentum = safe.momentum ?? (e.direction * 20);
    if (e?.key === 'whaleInflow') safe.whaleFlow = 'inflow';
    if (e?.key === 'whaleOutflow') safe.whaleFlow = 'outflow';
    if (e?.key === 'holderGrowth') safe.holderTrend = 'rising';
    if (e?.key === 'holderSpread') safe.holderTrend = 'falling';
    if (e?.key === 'dexBuy') safe.dexPressure = 'buy';
    if (e?.key === 'dexSell') safe.dexPressure = 'sell';
    if (e?.key === 'smartMoneyAccum') safe.smartMoneySignal = 'ACCUMULATION';
    if (e?.key === 'smartMoneyDistrib') safe.smartMoneySignal = 'DISTRIBUTION';
    if (e?.key === 'rsi' && e?.pct != null) safe.rsi = 50 + (e.direction > 0 ? -20 : e.direction < 0 ? 20 : 0);
  }
  return localReasonFromEvidence(safe);
}
