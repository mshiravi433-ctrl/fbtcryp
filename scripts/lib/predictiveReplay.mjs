/** Synthetic prequential replay through the production SQLite ledger. Never
 * reads a network feed, existing deployment database, wallet or model key.
 */
import { createMissionStore } from '../../server/missionControl/store.js';
import { normalizeMission } from '../../server/missionControl/core.js';
import { toolReceipt, verifyReceipt, assertMissionCanComplete } from '../../server/missionControl/evidence.js';
import { forecastContract } from '../../server/missionControl/predictionLedger.js';

export function runPredictiveReplay(corpus) {
  if (corpus?.schema !== 'fbt.predictive-replay-corpus.v1' || corpus.synthetic !== true || !corpus.cases?.length) throw new Error('INVALID_REPLAY_CORPUS');
  const ids = new Set();
  for (const row of corpus.cases) {
    if (!/^[a-z][a-z0-9-]{0,70}$/.test(row.id) || ids.has(row.id) || !Number.isSafeInteger(row.issuedAt)
      || row.issuedAt + row.horizonMs >= Date.now() || row.outcome && row.outcome.availableAt >= Date.now()) throw new Error('INVALID_REPLAY_CASE');
    ids.add(row.id);
  }
  let clock = Math.min(...corpus.cases.map(c => c.issuedAt));
  const store = createMissionStore({ now: () => clock });
  const states = new Map(corpus.cases.map(c => [c.id, { id: c.id, registered: false, attempt: 'absent' }]));
  const predictions = new Map();
  // Outcomes available at the same timestamp are processed before issuance;
  // no forecast can see an outcome whose *availability* is in its future.
  const events = corpus.cases.flatMap(c => [{ at: c.issuedAt, type: 'issue', c }, ...(c.outcome ? [{ at: c.outcome.availableAt, type: 'outcome', c }] : [])])
    .sort((a, b) => a.at - b.at || (a.type === b.type ? a.c.id.localeCompare(b.c.id) : a.type === 'outcome' ? -1 : 1));
  try {
    for (const event of events) {
      clock = event.at; store.expireForecasts();
      const { c } = event, state = states.get(c.id);
      if (event.type === 'issue') {
        let currentMission, currentTask;
        try {
          const m = store.createMission({ ...normalizeMission({ goal: 'Analyze BTC', idempotencyKey: `replay-${c.id}` }, 'offline-replay'), dueAt: clock }).mission;
          currentMission = m;
          store.addTasks(m.id, [{ agentId: 'market_analyst', toolId: 'world.market' }, { agentId: 'final_judge', toolId: 'analysis.judge', dependsOn: ['market_analyst'] }]);
          store.setMission(m.id, { status: 'Running' });
          const t = store.claim('offline-replay'); currentTask = t;
          const receivedAt = c.featureAvailableAt ?? clock;
          const e = toolReceipt({ source: 'synthetic-baseline', producer: 'world.market', receivedAt, observedAt: receivedAt,
            raw: { dataStatus: 'observed', instrument: 'crypto:bitcoin', priceUsd: c.baseline } });
          store.completeTask({ id: t.id, workerId: 'offline-replay', token: t.lease_token, output: {}, evidence: e, verification: { ok: true },
            observations: [{ instrument: 'crypto:bitcoin', metric: 'priceUsd', value: c.baseline, receivedAt }] });
          const j = store.claim('offline-replay'); currentTask = j;
          store.completeTask({ id: j.id, workerId: 'offline-replay', token: j.lease_token, output: { decision: 'ANSWER', evidenceIds: [e.id] }, verification: { ok: true },
            evidence: toolReceipt({ source: 'synthetic-judge', producer: 'analysis.judge', receivedAt: clock, raw: { dataStatus: 'observed' } }),
            predictions: [{ instrument: 'crypto:bitcoin', direction: c.direction, probability: c.probability, baseline: c.baseline, horizonMs: c.horizonMs, featureEvidenceIds: [e.id] }] });
          store.finishMission(m.id, { source: 'synthetic-replay' }, assertMissionCanComplete);
          const p = store.db.prepare('SELECT * FROM predictions WHERE mission_id=?').get(m.id);
          predictions.set(c.id, p); state.registered = true;
          const contract = forecastContract(store.db, p.id);
          state.priorProbability = contract.priorProbability; state.priorSamples = contract.priorSamples;
        } catch (e) {
          state.registrationCode = String(e.code || 'REGISTRATION_REJECTED');
          if (currentTask) store.failTask({ id: currentTask.id, workerId: 'offline-replay', token: currentTask.lease_token, error: { code: 'REPLAY_REGISTRATION_REJECTED' } });
          if (currentMission) store.setMission(currentMission.id, { status: 'Failed' });
        }
      } else if (predictions.has(c.id)) {
        const p = predictions.get(c.id);
        if (store.db.prepare('SELECT status FROM predictions WHERE id=?').get(p.id).status === 'expired') { state.attempt = 'expired'; continue; }
        try {
          const e = toolReceipt({ source: 'synthetic-independent-outcome', producer: 'world.outcome', receivedAt: clock, observedAt: c.outcome.observedAt,
            raw: { dataStatus: 'observed', instrument: c.outcome.instrument || 'crypto:bitcoin', priceUsd: c.outcome.price } });
          const v = verifyReceipt(e, { now: clock, inspectRaw: raw => ({ ok: raw.instrument === 'crypto:bitcoin' && Number.isFinite(raw.priceUsd) && raw.priceUsd > 0 }) });
          state.attempt = v.ok && store.recordOutcome(p, e, v, c.outcome.price) ? 'accepted' : 'rejected';
        } catch { state.attempt = 'rejected'; }
      }
    }
    clock = Math.max(...corpus.cases.map(c => c.issuedAt + c.horizonMs + 1000000), clock);
    store.expireForecasts();
    const report = store.predictiveReport('offline-replay');
    const cases = corpus.cases.map(c => ({ ...states.get(c.id), passed: states.get(c.id).registered === c.expectedRegistration && states.get(c.id).attempt === c.expectedAttempt }));
    const expected = corpus.expected;
    const numericChecks = Object.entries(expected).map(([key, value]) => {
      const actual = Object.hasOwn(report, key) ? report[key] : report.metrics[key];
      return { key, expected: value, actual, passed: Number.isFinite(actual) && Math.abs(actual - value) < 1e-10 };
    });
    return { schema: 'fbt.predictive-replay-report.v1', corpusVersion: corpus.version, synthetic: true,
      gatePassed: cases.every(c => c.passed) && numericChecks.every(c => c.passed), cases, numericChecks, predictive: report,
      measuresMarketSkill: false, financialAuthority: false };
  } finally { store.close(); }
}
