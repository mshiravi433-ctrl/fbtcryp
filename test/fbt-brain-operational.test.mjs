import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assessBrainReadiness } from '../server/fbtBrainReadiness.js';
import { createMissionStore } from '../server/missionControl/store.js';
import { createRuntime } from '../server/missionControl/runtime.js';
import { normalizeMission, AGENTS } from '../server/missionControl/core.js';
import { createBrainPersistence } from '../server/brainPersistence.js';

const ready = () => ({ persistence: { durable: true }, autonomy: { enabled: true, durable: true, worker: { running: true, schedulerActive: true } } });
test('local readiness never claims a persistent host, live providers or financial authority', () => {
  const r = assessBrainReadiness(ready());
  assert.equal(r.localReady, true); assert.equal(r.productionVerified, false);
  assert.equal(r.liveProvidersVerified, false); assert.equal(r.financialAuthority.canMoveFunds, false);
  assert.ok(r.externalVerificationRequired.includes('persistent-volume-across-deploy'));
});
for (const [name, mutate, code] of [
  ['disk error', r => { r.persistence.error = 'DISK_FULL'; }, 'DURABLE_MEMORY_UNAVAILABLE'],
  ['non-durable tasks', r => { r.autonomy.durable = false; }, 'DURABLE_TASK_STORE_UNAVAILABLE'],
  ['worker error', r => { r.autonomy.worker.lastError = { code: 'FAILED' }; }, 'WORKER_NOT_HEALTHY'],
  ['manual ticks only', r => { r.autonomy.worker.schedulerActive = false; }, 'AUTONOMOUS_SCHEDULER_NOT_RUNNING'],
  ['owner stop', r => { r.autonomy.emergencyStop = true; }, 'OWNER_EMERGENCY_STOP'],
  ['global stop', r => { r.autonomy.globalStop = true; }, 'SYSTEM_EMERGENCY_STOP'],
]) test(`readiness fails closed for ${name}`, () => {
  const input = ready(); mutate(input); const out = assessBrainReadiness(input);
  assert.equal(out.localReady, false); assert.ok(out.blockers.includes(code));
});
function runtimeFixture({ learning = { tick: async () => {} } } = {}) {
  const store = createMissionStore();
  const runtime = createRuntime({ store, learning, adapters: {}, policy: {}, tickMs: 100000 });
  return { store, runtime };
}
test('another process or a future-dated heartbeat cannot impersonate this worker', async () => {
  const { store, runtime } = runtimeFixture();
  try {
    store.setState('worker-heartbeat', { workerId: 'previous-process', at: Date.now() });
    assert.equal(runtime.status().running, false);
    store.setState('worker-heartbeat', { workerId: runtime.workerId, at: Date.now() + 60000 });
    assert.equal(runtime.status().running, false);
    await runtime.tick(); assert.equal(runtime.status().running, true);
    assert.equal(runtime.status().schedulerActive, false);
  } finally { await runtime.stop(); store.close(); }
});
test('a learning-tick failure cannot leave a fresh heartbeat looking healthy', async () => {
  const { store, runtime } = runtimeFixture({ learning: { tick: async () => { throw new Error('OFFLINE_FAILURE'); } } });
  try { await runtime.tick(); assert.equal(runtime.status().running, false); assert.equal(runtime.status().lastError.code, 'OFFLINE_FAILURE'); }
  finally { await runtime.stop(); store.close(); }
});
test('worker queue and active-task status are owner-scoped', async () => {
  let release;
  const pending = new Promise(r => { release = r; });
  const store = createMissionStore();
  const adapters = Object.fromEntries(Object.entries(AGENTS).map(([id, a]) => [id, { scope: a.scope, run: () => pending }]));
  const runtime = createRuntime({ store, adapters, policy: { authorize: () => ({ ok: true }) }, learning: { tick: async () => {} } });
  try {
    const alice = store.createMission(normalizeMission({ goal: 'Analyze BTC', idempotencyKey: 'alice-operational' }, 'alice')).mission;
    const bob = store.createMission(normalizeMission({ goal: 'Analyze ETH', idempotencyKey: 'bob-operational' }, 'bob')).mission;
    await runtime.tick();
    const a = runtime.status('alice'), b = runtime.status('bob');
    assert.ok(a.active.length > 0); assert.ok(b.queue.length > 0);
    assert.ok(a.active.every(t => t.missionId === alice.id));
    assert.ok(!JSON.stringify(a).includes(bob.id));
    assert.equal(a.heartbeat.active, a.active.length);
    assert.equal(a.queue.reduce((n, q) => n + q.count, 0), store.tasksFor(alice.id).length);
    assert.equal(JSON.stringify(a).includes('controller'), false);
  } finally { release({}); await runtime.stop(); store.close(); }
});
test('closed persistence cannot continue to advertise durability', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fbt-operational-'));
  try {
    const p = createBrainPersistence({ path: join(dir, 'state.db') });
    assert.equal(p.durable, true); p.close(); assert.equal(p.durable, false); p.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('shutdown drains an in-flight learning tick before the database can be closed', async () => {
  let release;
  const pending = new Promise(r => { release = r; });
  const { store, runtime } = runtimeFixture({ learning: { tick: () => pending } });
  try {
    const tick = runtime.tick(); let drained = false;
    const stopping = runtime.stop().then(() => { drained = true; });
    await new Promise(r => setImmediate(r)); assert.equal(drained, false);
    release(); await Promise.all([tick, stopping]); assert.equal(drained, true);
  } finally { release(); await runtime.stop(); store.close(); }
});
