/** Append-only, point-in-time forecast contracts. Trusted Node internals only;
 * no HTTP writer, signer, external key or provider call lives here.
 */
import { createHash } from 'node:crypto';
import { scoreForecast, summarizeForecastScores } from './predictiveMetrics.js';
const digest = text => createHash('sha256').update(text).digest('hex');
const refuse = code => { throw Object.assign(new Error(code), { code }); };

export function migratePredictionLedger(db) {
  db.exec(`BEGIN IMMEDIATE;
    CREATE TABLE prediction_contracts (
      prediction_id TEXT PRIMARY KEY REFERENCES predictions(id), owner TEXT NOT NULL,
      instrument TEXT NOT NULL, agent_id TEXT NOT NULL, issued_at INTEGER NOT NULL, due_at INTEGER NOT NULL,
      horizon_ms INTEGER NOT NULL, contract_json TEXT NOT NULL, sha256 TEXT NOT NULL
    );
    CREATE INDEX forecast_owner ON prediction_contracts(owner,issued_at);
    CREATE TABLE prediction_outcomes (
      prediction_id TEXT PRIMARY KEY REFERENCES prediction_contracts(prediction_id),
      outcome_evidence TEXT NOT NULL REFERENCES evidence(id), evaluated_at INTEGER NOT NULL,
      outcome_json TEXT NOT NULL, sha256 TEXT NOT NULL
    );
    CREATE TRIGGER forecast_contract_no_update BEFORE UPDATE ON prediction_contracts BEGIN SELECT RAISE(ABORT,'PREDICTION_CONTRACT_IMMUTABLE'); END;
    CREATE TRIGGER forecast_contract_no_delete BEFORE DELETE ON prediction_contracts BEGIN SELECT RAISE(ABORT,'PREDICTION_CONTRACT_IMMUTABLE'); END;
    CREATE TRIGGER forecast_outcome_no_update BEFORE UPDATE ON prediction_outcomes BEGIN SELECT RAISE(ABORT,'PREDICTION_OUTCOME_IMMUTABLE'); END;
    CREATE TRIGGER forecast_outcome_no_delete BEFORE DELETE ON prediction_outcomes BEGIN SELECT RAISE(ABORT,'PREDICTION_OUTCOME_IMMUTABLE'); END;
    CREATE TRIGGER forecast_terms_no_update BEFORE UPDATE OF owner,mission_id,agent_id,instrument,direction,probability,baseline,baseline_evidence,due_at,created_at ON predictions
      WHEN EXISTS(SELECT 1 FROM prediction_contracts c WHERE c.prediction_id=OLD.id)
      BEGIN SELECT RAISE(ABORT,'PREDICTION_CONTRACT_IMMUTABLE'); END;
    CREATE TRIGGER forecast_terms_no_delete BEFORE DELETE ON predictions
      WHEN EXISTS(SELECT 1 FROM prediction_contracts c WHERE c.prediction_id=OLD.id)
      BEGIN SELECT RAISE(ABORT,'PREDICTION_CONTRACT_IMMUTABLE'); END;
    PRAGMA user_version=2; COMMIT;`);
}
function decode(row, field) {
  if (!row || digest(row[field]) !== row.sha256) refuse('PREDICTION_LEDGER_DIGEST_MISMATCH');
  return JSON.parse(row[field]);
}
export function forecastContract(db, id) {
  const row = db.prepare('SELECT * FROM prediction_contracts WHERE prediction_id=?').get(id);
  return row ? decode(row, 'contract_json') : null;
}

/** Called inside the same transaction that completes the judge task. */
export function registerForecast(db, { mission, task, prediction: p, at }) {
  if (task.agent_id !== 'final_judge' || !['up', 'down', 'flat'].includes(p.direction)
    || !Number.isFinite(p.probability) || p.probability < 0 || p.probability > 1
    || !Number.isFinite(p.baseline) || p.baseline <= 0 || !Number.isSafeInteger(p.horizonMs)
    || p.horizonMs < 1000 || p.horizonMs > 365 * 86400000 || !Number.isSafeInteger(at) || typeof p.instrument !== 'string' || p.instrument.length > 180 || !p.instrument.startsWith('crypto:')) refuse('INVALID_PREDICTION_CONTRACT');
  const ids = [...new Set(p.featureEvidenceIds || [])];
  if (!ids.length || ids.length > 30) refuse('PREDICTION_FEATURE_EVIDENCE_REQUIRED');
  const features = ids.map(id => {
    const e = db.prepare("SELECT * FROM evidence WHERE id=? AND owner=? AND mission_id=? AND status='verified'").get(id, mission.owner, mission.id);
    if (!e || digest(e.raw_json) !== e.raw_sha256) refuse('PREDICTION_FEATURE_NOT_VERIFIED');
    const raw = JSON.parse(e.raw_json);
    if (!Number.isFinite(e.received_at) || e.received_at > at || !Number.isFinite(e.observed_at) || e.observed_at > e.received_at
      || e.expires_at <= at || raw.observedAt != null && (!Number.isFinite(raw.observedAt) || raw.observedAt > e.received_at)
      || Array.isArray(raw.candles) && raw.candles.some(c => !Number.isFinite(c[0]) || c[0] > at)) refuse('PREDICTION_FUTURE_OR_STALE_FEATURE');
    return { id: e.id, sha256: e.raw_sha256, receivedAt: e.received_at, observedAt: e.observed_at };
  });
  const baseline = db.prepare(`SELECT o.*,e.raw_sha256,e.raw_json FROM observations o JOIN evidence e ON e.id=o.evidence_id
    WHERE o.instrument=? AND o.metric='priceUsd' AND o.value_num=? AND e.owner=? AND e.mission_id=? AND e.status='verified'
    AND o.received_at<=? ORDER BY o.received_at DESC,o.rowid DESC LIMIT 1`).get(p.instrument, p.baseline, mission.owner, mission.id, at);
  if (!baseline || !ids.includes(baseline.evidence_id)) refuse('PREDICTION_BASELINE_EVIDENCE_REQUIRED');
  const baselineRaw = JSON.parse(baseline.raw_json);
  const directPrice = baselineRaw.instrument === p.instrument && Number(baselineRaw.priceUsd ?? baselineRaw.row?.price) === p.baseline;
  const dexPrice = (baselineRaw.dex?.pairs || []).some(pair => `crypto:${pair.chain}:${pair.baseToken?.address}` === p.instrument && Number(pair.priceUsd) === p.baseline);
  if (!directPrice && !dexPrice) refuse('PREDICTION_BASELINE_PRICE_MISMATCH');
  // Freeze a Laplace-smoothed directional frequency from *already evaluated*,
  // same instrument/horizon outcomes only. Never learn from labels that arrive later.
  const past = db.prepare(`SELECT c.contract_json,c.sha256,o.outcome_json,o.sha256 outcome_sha256 FROM prediction_contracts c
    JOIN prediction_outcomes o ON o.prediction_id=c.prediction_id
    WHERE c.owner=? AND c.instrument=? AND c.horizon_ms=? AND o.evaluated_at<=? AND c.issued_at<? ORDER BY o.evaluated_at DESC,c.prediction_id DESC LIMIT 1000`).all(mission.owner, p.instrument, p.horizonMs, at, at);
  let successes = 0;
  for (const row of past) {
    decode(row, 'contract_json');
    const outcome = decode({ ...row, sha256: row.outcome_sha256 }, 'outcome_json');
    if (outcome.actualDirection === p.direction) successes++;
  }
  const id = `pred_${mission.id}_${p.instrument}`;
  const contract = { schema: 'fbt.forecast.v1', id, owner: mission.owner, missionId: mission.id, agentId: task.agent_id,
    instrument: p.instrument, priceCurrency: 'USD', direction: p.direction, probability: p.probability, baseline: p.baseline,
    baselineEvidence: baseline.evidence_id, issuedAt: at, featureCutoffAt: at, dueAt: at + p.horizonMs, horizonMs: p.horizonMs,
    maxLatenessMs: Math.min(900000, Math.max(1000, Math.floor(p.horizonMs * 0.05))),
    featureEvidence: features, methodVersion: 'fbt-observed-momentum.v1', neutralProbability: 0.5,
    priorProbability: (successes + 1) / (past.length + 2), priorSamples: past.length };
  const existing = forecastContract(db, id);
  if (existing) refuse('PREDICTION_ALREADY_REGISTERED');
  const text = JSON.stringify(contract);
  db.prepare('INSERT INTO predictions(id,owner,mission_id,agent_id,instrument,direction,probability,baseline,baseline_evidence,due_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, mission.owner, mission.id, task.agent_id, p.instrument, p.direction, p.probability, p.baseline, baseline.evidence_id, contract.dueAt, at);
  db.prepare('INSERT INTO prediction_contracts VALUES(?,?,?,?,?,?,?,?,?)').run(id, mission.owner, p.instrument, task.agent_id, at, contract.dueAt, p.horizonMs, text, digest(text));
  return contract;
}

/** Called after receipt verification, inside recordOutcome's transaction. */
export function recordForecastOutcome(db, contract, evidence, actualPrice, at) {
  if (db.prepare('SELECT 1 FROM prediction_outcomes WHERE prediction_id=?').get(contract.id)) return false;
  const raw = JSON.parse(evidence.rawJson || '{}');
  if (at < contract.dueAt || !Number.isFinite(evidence.receivedAt) || evidence.receivedAt > at || evidence.observedAt > evidence.receivedAt
    || !Number.isFinite(evidence.observedAt) || evidence.observedAt < contract.dueAt
    || evidence.observedAt > contract.dueAt + contract.maxLatenessMs || evidence.receivedAt > contract.dueAt + contract.maxLatenessMs
    || raw.instrument !== contract.instrument || raw.priceUsd !== actualPrice || evidence.producer !== 'world.outcome'
    || evidence.origin !== 'tool' || digest(evidence.rawJson) !== evidence.rawSha256 || !['live', 'observed'].includes(raw.dataStatus)
    || !Number.isFinite(evidence.expiresAt) || evidence.expiresAt <= at
    || raw.observedAt != null && raw.observedAt !== evidence.observedAt
    || contract.featureEvidence.some(f => f.id === evidence.id)) refuse('PREDICTION_OUTCOME_SCOPE_OR_TIME_MISMATCH');
  const score = scoreForecast(contract.direction, contract.probability, contract.baseline, actualPrice, contract.priorProbability);
  const outcome = { schema: 'fbt.forecast-outcome.v1', predictionId: contract.id, ...score,
    actualPrice, observedAt: evidence.observedAt, receivedAt: evidence.receivedAt, evaluatedAt: at,
    outcomeEvidence: evidence.id, probability: contract.probability, priorProbability: contract.priorProbability };
  const text = JSON.stringify(outcome);
  db.prepare('INSERT INTO prediction_outcomes VALUES(?,?,?,?,?)').run(contract.id, evidence.id, at, text, digest(text));
  return outcome;
}

export function predictiveReport(db, owner, at) {
  const rows = db.prepare(`SELECT c.*,o.outcome_json,o.sha256 outcome_sha256 FROM prediction_contracts c
    LEFT JOIN prediction_outcomes o ON o.prediction_id=c.prediction_id WHERE c.owner=? ORDER BY c.issued_at DESC,c.prediction_id DESC LIMIT 1000`).all(owner);
  const totalRegistered = db.prepare('SELECT count(*) n FROM prediction_contracts WHERE owner=?').get(owner).n;
  const recent = [];
  const scores = [], byCohort = Object.create(null);
  let pending = 0, expired = 0;
  for (const row of rows) {
    const c = decode(row, 'contract_json');
    const out = row.outcome_json ? decode({ ...row, sha256: row.outcome_sha256 }, 'outcome_json') : null;
    const status = out ? 'evaluated' : c.dueAt + c.maxLatenessMs < at ? 'expired' : 'pending';
    if (recent.length < 20) recent.push({ id: c.id, instrument: c.instrument, priceCurrency: c.priceCurrency,
      direction: c.direction, probability: c.probability, baseline: c.baseline, issuedAt: c.issuedAt, dueAt: c.dueAt,
      featureCutoffAt: c.featureCutoffAt, horizonMs: c.horizonMs, maxLatenessMs: c.maxLatenessMs,
      baselineEvidence: c.baselineEvidence, contractSha256: row.sha256, priorProbability: c.priorProbability, priorSamples: c.priorSamples,
      status, outcomeEvidence: out?.outcomeEvidence || null, brier: out?.brier ?? null });
    if (!out) { if (status === 'expired') expired++; else pending++; continue; }
    scores.push(out);
    const key = JSON.stringify([c.instrument, c.horizonMs, c.methodVersion]);
    const g = byCohort[key] ||= { instrument: c.instrument, horizonMs: c.horizonMs, methodVersion: c.methodVersion, rows: [] };
    g.rows.push(out);
  }
  const legacy = db.prepare('SELECT count(*) n FROM predictions p WHERE p.owner=? AND NOT EXISTS(SELECT 1 FROM prediction_contracts c WHERE c.prediction_id=p.id)').get(owner).n;
  return { schema: 'fbt.predictive-report.v1', scope: 'sealed-point-in-time-forecasts', registered: rows.length,
    evaluated: scores.length, pending, expired, legacyExcluded: legacy,
    window: { maxContracts: 1000, selection: 'latest-issued', totalRegistered, truncated: totalRegistered > rows.length },
    coverage: rows.length ? scores.length / rows.length : null,
    recent, probabilityMeaning: 'P(declared price direction relative to issuance USD price)',
    metrics: summarizeForecastScores(scores), cohorts: Object.values(byCohort).map(({ rows: samples, ...g }) => ({ ...g, metrics: summarizeForecastScores(samples) })),
    adaptationMode: 'shadow-only', financialAuthority: false, liveProfitabilityEstablished: false,
    limitations: ['Binary event score, not trading returns', 'Observation within a frozen tolerance window, not exact historical horizon price',
      'Local receipt availability is checked; vendor timestamp truth is not independently established', 'Small and overlapping samples are not independent evidence of skill',
      'Local SQLite guards and hashes do not protect against a privileged database administrator'] };
}
