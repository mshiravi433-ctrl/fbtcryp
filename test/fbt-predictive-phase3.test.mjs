import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMissionStore } from '../server/missionControl/store.js';
import { normalizeMission } from '../server/missionControl/core.js';
import { toolReceipt, verifyReceipt } from '../server/missionControl/evidence.js';
import { forecastContract } from '../server/missionControl/predictionLedger.js';
import { scoreForecast, summarizeForecastScores } from '../server/missionControl/predictiveMetrics.js';
import { createLearningLoop } from '../server/missionControl/learning.js';

function fixture(path = ':memory:') {
  let time = Date.now() - 60000, seq = 0;
  const store = createMissionStore({ path, now: () => time });
  function issue({ owner = 'alice', probability = 0.8, direction = 'up', baseline = 100, horizonMs = 1000, feature = {}, raw = {}, featureIds, prediction = {} } = {}) {
    const m = store.createMission({ ...normalizeMission({ goal: 'Analyze BTC market', idempotencyKey: `forecast-fixture-${++seq}` }, owner), dueAt: time }).mission;
    store.addTasks(m.id, [{ agentId: 'market_analyst', toolId: 'world.market' }, { agentId: 'final_judge', toolId: 'analysis.judge', dependsOn: ['market_analyst'] }]);
    store.setMission(m.id, { status: 'Running' });
    const t = store.claim('fixture-worker');
    const e = toolReceipt({ source: 'offline-baseline', producer: 'world.market', receivedAt: time, observedAt: time,
      raw: { dataStatus: 'live', instrument: 'crypto:bitcoin', priceUsd: baseline, ...raw }, ...feature });
    store.completeTask({ id: t.id, workerId: 'fixture-worker', token: t.lease_token, output: { priceUsd: baseline }, evidence: e,
      verification: { ok: true }, observations: [{ instrument: 'crypto:bitcoin', metric: 'priceUsd', value: baseline, receivedAt: time }] });
    const j = store.claim('fixture-worker');
    store.completeTask({ id: j.id, workerId: 'fixture-worker', token: j.lease_token,
      output: { decision: 'ANSWER', evidenceIds: [e.id] }, verification: { ok: true },
      evidence: toolReceipt({ source: 'offline-judge', producer: 'analysis.judge', receivedAt: time, raw: { dataStatus: 'observed', evidenceIds: [e.id] } }),
      predictions: [{ instrument: 'crypto:bitcoin', direction, probability, baseline, horizonMs, featureEvidenceIds: featureIds || [e.id], ...prediction }] });
    return store.db.prepare('SELECT * FROM predictions WHERE mission_id=?').get(m.id);
  }
  function receipt(price = 110, overrides = {}) {
    return toolReceipt({ source: 'offline-independent-outcome', producer: 'world.outcome', receivedAt: time, observedAt: time,
      raw: { dataStatus: 'live', instrument: 'crypto:bitcoin', priceUsd: price }, ...overrides });
  }
  function evaluate(p, price = 110, overrides = {}) {
    const e = receipt(price, overrides);
    const v = verifyReceipt(e, { now: time, inspectRaw: r => ({ ok: r.instrument === 'crypto:bitcoin' && r.priceUsd > 0 }) });
    assert.equal(v.ok, true); return store.recordOutcome(p, e, v, price);
  }
  return { store, issue, receipt, evaluate, now: () => time, set: t => { time = t; }, advance: ms => { time += ms; } };
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);

test('a real judge completion atomically seals time, terms, baseline and feature provenance', () => {
  const f = fixture(); try {
    const p = f.issue(), c = forecastContract(f.store.db, p.id);
    assert.equal(c.issuedAt, f.now()); assert.equal(c.dueAt, f.now() + 1000);
    assert.equal(c.featureCutoffAt, c.issuedAt); assert.equal(c.priorProbability, 0.5); assert.equal(c.priorSamples, 0);
    assert.notEqual(c.baselineEvidence, f.store.tasksFor(p.mission_id).find(t => t.agent_id === 'final_judge').evidence_id);
    assert.equal(c.featureEvidence.length, 1); assert.ok(c.featureEvidence[0].sha256);
    for (const field of ['probability', 'baseline', 'due_at', 'created_at']) {
      assert.throws(() => f.store.db.prepare(`UPDATE predictions SET ${field}=? WHERE id=?`).run(999, p.id), /IMMUTABLE/);
    }
    assert.throws(() => f.store.db.prepare('DELETE FROM prediction_contracts').run(), /IMMUTABLE/);
    assert.throws(() => f.store.db.prepare('UPDATE prediction_contracts SET contract_json=?').run('{}'), /IMMUTABLE/);
  } finally { f.store.close(); }
});
for (const [label, opts, code] of [
  ['probability over one', { probability: 1.1 }, 'INVALID_PREDICTION'],
  ['negative horizon', { horizonMs: -1 }, 'INVALID_PREDICTION'],
  ['unknown direction', { direction: 'bullish' }, 'INVALID_PREDICTION'],
  ['future receipt', { feature: { receivedAt: Date.now() - 10000 } }, 'FUTURE_OR_STALE'],
  ['future raw feature time', { raw: { observedAt: Date.now() } }, 'FUTURE_OR_STALE'],
  ['future candle', { raw: { candles: [[Date.now(), 100, 100, 100, 100]] } }, 'FUTURE_OR_STALE'],
  ['unverified feature', { featureIds: ['not-an-evidence-id'] }, 'FEATURE_NOT_VERIFIED'],
  ['fabricated baseline price', { raw: { priceUsd: 999 } }, 'BASELINE_PRICE_MISMATCH'],
]) test(`registration rejects ${label} without leaving a partial forecast`, () => {
  const f = fixture(); try {
    assert.throws(() => f.issue(opts), new RegExp(code));
    assert.equal(f.store.db.prepare('SELECT count(*) n FROM predictions').get().n, 0);
    assert.equal(f.store.db.prepare('SELECT count(*) n FROM prediction_contracts').get().n, 0);
  } finally { f.store.close(); }
});
test('outcome is unavailable before the declared horizon, then scored once with both baselines', () => {
  const f = fixture(); try {
    const p = f.issue(); assert.equal(f.store.duePredictions().length, 0);
    assert.throws(() => f.evaluate(p), /SCOPE_OR_TIME/);
    f.advance(1000); assert.equal(f.store.duePredictions().length, 1);
    assert.equal(f.evaluate(p), true); assert.equal(f.evaluate(p), false);
    const r = f.store.predictiveReport('alice'); assert.equal(r.evaluated, 1); assert.equal(r.coverage, 1);
    near(r.metrics.brier, 0.04); near(r.metrics.neutralBrier, 0.25); near(r.metrics.brierSkillVsNeutral, 0.84);
    near(r.metrics.calibrationError, 0.2); assert.equal(r.metrics.calibration[0].samples, 1);
    assert.equal(r.financialAuthority, false); assert.equal(r.liveProfitabilityEstablished, false);
    assert.throws(() => f.store.db.prepare('UPDATE prediction_outcomes SET outcome_json=?').run('{}'), /IMMUTABLE/);
  } finally { f.store.close(); }
});
for (const label of ['old-observation', 'late-observation', 'wrong-instrument', 'wrong-price', 'partial', 'wrong-producer', 'digest-mismatch']) {
  test(`independent outcome rejects ${label} and rolls back receipt insertion`, () => {
    const f = fixture(); try {
      const p = f.issue(); f.advance(1000);
      let e = f.receipt();
      if (label === 'old-observation') e.observedAt = p.due_at - 1;
      if (label === 'late-observation') { f.advance(1001); e = f.receipt(); }
      if (label === 'wrong-instrument') e = f.receipt(110, { raw: { dataStatus: 'live', instrument: 'crypto:ethereum', priceUsd: 110 } });
      if (label === 'wrong-price') e = f.receipt(120);
      if (label === 'partial') e = f.receipt(110, { raw: { dataStatus: 'partial', instrument: 'crypto:bitcoin', priceUsd: 110 } });
      if (label === 'wrong-producer') e.producer = 'analysis.judge';
      if (label === 'digest-mismatch') e.rawSha256 = 'invalid';
      assert.throws(() => f.store.recordOutcome(p, e, { ok: true }, 110), /SCOPE_OR_TIME/);
      assert.equal(f.store.evidenceFor(e.id), null); assert.equal(f.store.predictiveReport('alice').evaluated, 0);
    } finally { f.store.close(); }
  });
}
test('an unchanged price is a valid independent observation, not automatically a replay', () => {
  const f = fixture(); try {
    const p = f.issue({ direction: 'flat' }); f.advance(1000); assert.equal(f.evaluate(p, 100), true);
    assert.equal(f.store.predictiveReport('alice').metrics.accuracy, 1);
  } finally { f.store.close(); }
});
test('frozen empirical prior uses only labels actually available before issuance, scoped by owner and horizon', () => {
  const f = fixture(); try {
    const a = f.issue(); f.advance(1);
    const b = f.issue(); assert.equal(forecastContract(f.store.db, b.id).priorSamples, 0);
    f.set(b.due_at); f.evaluate(a); // label arrives after b was issued
    assert.equal(forecastContract(f.store.db, b.id).priorProbability, 0.5);
    f.advance(1); const c = f.issue(); near(forecastContract(f.store.db, c.id).priorProbability, 2 / 3);
    assert.equal(forecastContract(f.store.db, c.id).priorSamples, 1);
    const other = f.issue({ owner: 'bob' }); assert.equal(forecastContract(f.store.db, other.id).priorSamples, 0);
    const differentHorizon = f.issue({ horizonMs: 2000 }); assert.equal(forecastContract(f.store.db, differentHorizon.id).priorSamples, 0);
  } finally { f.store.close(); }
});
test('missing outcomes expire as coverage gaps, never as wrong predictions', async () => {
  const f = fixture(); try {
    const p = f.issue(); f.set(p.due_at + 1001); let reads = 0;
    const loop = createLearningLoop({ store: f.store, adapters: { readOutcome: async () => { reads++; throw new Error('should not read a late live quote'); } } });
    assert.equal((await loop.tick()).evaluated, 0); assert.equal(reads, 0);
    const r = f.store.predictiveReport('alice'); assert.equal(r.expired, 1); assert.equal(r.metrics.samples, 0); assert.equal(r.metrics.brier, null);
    assert.equal(r.coverage, 0); assert.equal(f.store.duePredictions().length, 0);
  } finally { f.store.close(); }
});
test('legacy predictions remain visible in compatible metrics but are excluded from point-in-time skill claims', () => {
  const f = fixture(); try {
    const p = f.issue();
    f.store.db.prepare('INSERT INTO predictions(id,owner,mission_id,agent_id,instrument,direction,probability,baseline,baseline_evidence,due_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
      .run('legacy-row', 'alice', p.mission_id, 'final_judge', 'crypto:bitcoin', 'up', 0.8, 100, p.baseline_evidence, f.now(), f.now() - 1000);
    const r = f.store.predictiveReport('alice'); assert.equal(r.legacyExcluded, 1); assert.equal(r.registered, 1);
    assert.equal(f.store.predictiveReport('bob').registered, 0);
  } finally { f.store.close(); }
});
test('learning generates only a shadow recommendation even after the sample threshold', async () => {
  const f = fixture(); try {
    const p = f.issue(); f.set(p.due_at);
    const loop = createLearningLoop({ store: f.store, minSamples: 1, adapters: { readOutcome: async () => ({ price: 110, evidence: f.receipt(), inspectRaw: () => ({ ok: true }) }) } });
    assert.equal((await loop.tick()).evaluated, 1); assert.equal(f.store.policy('alice').version, 0);
    const summary = loop.summary('alice'); assert.equal(summary.adaptation.mode, 'shadow-only');
    assert.equal(summary.adaptation.recommendation.policyApplied, false);
    assert.equal(summary.adaptation.recommendation.financialAuthority, false);
  } finally { f.store.close(); }
});
test('SQLite reopen retains the exact contract and score', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fbt-forecast-'));
  try {
    const path = join(dir, 'missions.db'), f = fixture(path), p = f.issue(); f.set(p.due_at); f.evaluate(p);
    const contract = forecastContract(f.store.db, p.id), report = f.store.predictiveReport('alice'); f.store.close();
    const reopened = createMissionStore({ path });
    assert.deepEqual(forecastContract(reopened.db, p.id), contract); assert.deepEqual(reopened.predictiveReport('alice').metrics, report.metrics);
    reopened.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('empty evidence sets produce null scores and numeric scoring rejects invalid inputs', () => {
  assert.equal(summarizeForecastScores().accuracy, null);
  assert.throws(() => scoreForecast('up', NaN, 100, 110), /INVALID/);
  assert.throws(() => scoreForecast('up', 0.8, 0, 110), /INVALID/);
  near(scoreForecast('down', 0.8, 100, 110).brier, 0.64);
});

test('v1-schema migration keeps old prediction rows but never backfills a pre-outcome contract', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fbt-v1-migration-'));
  try {
    const path = join(dir, 'missions.db'), f = fixture(path), p = f.issue();
    // Produce the exact v1 projection: original tables and rows, no v2 ledger.
    for (const name of ['forecast_contract_no_update', 'forecast_contract_no_delete', 'forecast_outcome_no_update', 'forecast_outcome_no_delete', 'forecast_terms_no_update', 'forecast_terms_no_delete']) f.store.db.exec(`DROP TRIGGER ${name}`);
    f.store.db.exec('DROP TABLE prediction_outcomes; DROP TABLE prediction_contracts; PRAGMA user_version=1;'); f.store.close();
    const s = createMissionStore({ path });
    try {
      assert.equal(s.db.prepare('PRAGMA user_version').get().user_version, 2);
      assert.equal(s.db.prepare('SELECT probability FROM predictions WHERE id=?').get(p.id).probability, 0.8);
      assert.equal(s.predictiveReport('alice').registered, 0); assert.equal(s.predictiveReport('alice').legacyExcluded, 1);
    } finally { s.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('feature IDs from another mission cannot cross the registration scope', () => {
  const f = fixture(); try {
    const p = f.issue();
    assert.throws(() => f.issue({ owner: 'bob', featureIds: [p.baseline_evidence] }), /FEATURE_NOT_VERIFIED/);
    assert.equal(f.store.predictiveReport('bob').registered, 0);
    assert.equal(f.store.predictiveReport('alice').registered, 1);
  } finally { f.store.close(); }
});

test('outcome adapter preserves vendor observation time and refuses known stale or future source metadata', async () => {
  const { createAdapters } = await import('../server/missionControl/adapters.js');
  const s = createMissionStore();
  try {
    const stamp = new Date(Date.now() - 10000).toISOString();
    const adapters = createAdapters({ store: s, deps: { fetchMarkets: async () => [{ id: 'bitcoin', price: 100, lastUpdated: stamp }] } });
    const out = await adapters.readOutcome('crypto:bitcoin');
    assert.equal(out.evidence.observedAt, Date.parse(stamp));
    assert.equal(JSON.parse(out.evidence.rawJson).observationTimeBasis, 'vendor-last-updated');
    for (const row of [{ id: 'bitcoin', price: 100, dataStatus: 'stale' }, { id: 'bitcoin', price: 100, lastUpdated: 'not-a-date' }, { id: 'bitcoin', price: 100, lastUpdated: Date.now() + 60000 }]) {
      const a = createAdapters({ store: s, deps: { fetchMarkets: async () => [row] } });
      await assert.rejects(a.readOutcome('crypto:bitcoin'), /OUTCOME_SOURCE/);
    }
  } finally { s.close(); }
});

test('outcome lookup does not conflate case-sensitive Solana mints', async () => {
  const { createAdapters } = await import('../server/missionControl/adapters.js');
  const s = createMissionStore();
  try {
    const address = 'AbCdEfGhJkMnPqRsTuVwXyZ123456789';
    const a = createAdapters({ store: s, deps: { dexPairsForTokens: async () => ({ dataStatus: 'live', pairs: [{ chain: 'solana', baseToken: { address: address.toLowerCase() }, priceUsd: 100, liquidityUsd: 100000 }] }) } });
    await assert.rejects(a.readOutcome(`crypto:solana:${address}`), /OUTCOME_PRICE_UNAVAILABLE/);
  } finally { s.close(); }
});
