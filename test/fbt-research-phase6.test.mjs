import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { researchProtocol, runResearchProtocol } from '../server/missionControl/researchProtocols.js';
import { createMissionControl } from '../server/missionControl/index.js';
import { normalizeMission } from '../server/missionControl/core.js';
const env = { MISSION_CONTROL_ENABLED: '1', MISSION_CONTROL_SECRET: 'r'.repeat(40) };
const request = (protocolId = 'cognitive-regression-v1') => ({ goal: 'Run a fixed offline research protocol', kind: 'research_experiment', idempotencyKey: `experiment-${protocolId}`, input: { protocolId }, permissions: { maxModelUsd: 0 } });
async function drain(control, id) {
  for (let i = 0; i < 50; i++) {
    await control.runtime.tick(); await new Promise(r => setTimeout(r, 5));
    if (['Completed', 'Failed'].includes(control.store.mission(id).status)) return control.store.mission(id);
  }
  throw new Error('EXPERIMENT_DID_NOT_FINISH');
}
test('fixed protocol rejects arbitrary code, paths, remote URLs, paid budgets and recurrence', () => {
  for (const id of ['../../secret', 'https://external.example', 'shell', '__proto__']) assert.throws(() => researchProtocol(id), /NOT_ALLOWED/);
  assert.throws(() => normalizeMission({ ...request(), input: { protocolId: 'cognitive-regression-v1', code: 'process.exit()' } }, 'alice'), /SCOPE_FIXED/);
  assert.throws(() => normalizeMission({ ...request(), permissions: { maxModelUsd: 1 } }, 'alice'), /PAID_MODEL_FORBIDDEN/);
  assert.throws(() => normalizeMission({ ...request(), schedule: { intervalMs: 60000 } }, 'alice'), /RECURRING_FORBIDDEN/);
});
test('preregistered corpus/code drift fails before evaluation; reruns have the same summary hash', async () => {
  const protocol = researchProtocol('cognitive-regression-v1');
  await assert.rejects(runResearchProtocol({ ...protocol, corpusSha256: 'changed' }), /PROTOCOL_DRIFT/);
  const a = await runResearchProtocol(protocol), b = await runResearchProtocol(protocol);
  assert.equal(a.summarySha256, b.summarySha256); assert.equal(a.summary.passed, 55);
  assert.equal(a.generalIntelligenceEstablished, false); assert.equal(a.protocol.independentHoldout, false);
});
test('production durable task engine executes and judges the offline protocol without a model or live provider', async () => {
  const control = createMissionControl({ env, path: ':memory:' });
  try {
    await control.runtime.tick(); const m = control.submit('alice', request()).mission;
    const result = await drain(control, m.id);
    assert.equal(result.status, 'Completed');
    assert.equal(result.result.report.summary.passed, 55);
    assert.equal(result.result.costUsd, 0); assert.equal(result.result.policyApplied, false);
    assert.deepEqual(control.store.tasksFor(m.id).map(t => t.agent_id).sort(), ['final_judge', 'research_runner']);
    assert.equal(control.store.tasksFor(m.id).every(t => control.store.evidenceFor(t.evidence_id).status === 'verified'), true);
    assert.throws(() => control.get('bob', m.id), /MISSION_NOT_FOUND/);
    assert.equal(control.store.db.prepare('SELECT count(*) n FROM predictions').get().n, 0);
  } finally { await control.runtime.stop(); control.store.close(); }
});
test('a pending experiment survives close/reopen and does not become a completed result until evaluated', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fbt-research-')), path = join(dir, 'missions.db');
  let c = createMissionControl({ env, path });
  try {
    await c.runtime.tick(); const m = c.submit('alice', request('predictive-ledger-v1')).mission;
    assert.equal(m.status, 'Pending'); await c.runtime.stop(); c.store.close();
    c = createMissionControl({ env, path }); const result = await drain(c, m.id);
    assert.equal(result.status, 'Completed'); assert.equal(result.result.report.summary.total, 11);
    assert.ok(result.result.report.summary.metrics.brierSkillVsNeutral < 0);
    assert.equal(result.result.report.financialAuthority, false);
  } finally { await c.runtime.stop(); c.store.close(); rmSync(dir, { recursive: true, force: true }); }
});
test('the independent Brain submits the same registered protocol to durable Mission Control, not Intent OS', async () => {
  const { createFbtBrain } = await import('../server/fbtBrain.js');
  const dir = mkdtempSync(join(tmpdir(), 'fbt-independent-research-'));
  const c = createMissionControl({ env, path: join(dir, 'missions.db') });
  try {
    await c.runtime.tick(); const brain = createFbtBrain({ tasks: async () => c });
    const out = await brain.experiment({ owner: 'alice', protocolId: 'cognitive-regression-v1', idempotencyKey: 'independent-experiment' });
    assert.equal(out.financialAuthority, false); assert.equal((await drain(c, out.mission.id)).status, 'Completed');
  } finally { await c.runtime.stop(); c.store.close(); rmSync(dir, { recursive: true, force: true }); }
});
