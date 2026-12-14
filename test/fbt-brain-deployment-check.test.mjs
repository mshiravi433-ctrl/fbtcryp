import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkBrainDeployment } from '../scripts/check-fbt-brain.mjs';
import { createBrainPersistence } from '../server/brainPersistence.js';
import { createMissionStore } from '../server/missionControl/store.js';

test('deployment doctor is read-only by default, private and honest about host verification', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fbt-doctor-'));
  try {
    const env = { MISSION_CONTROL_ENABLED: '1', MISSION_CONTROL_SECRET: 'private-test-secret-'.repeat(3), FBT_BRAIN_DB: 'memory/state.db', MISSION_CONTROL_DB: 'missions/tasks.db' };
    const p = createBrainPersistence({ path: join(dir, env.FBT_BRAIN_DB) }); p.close();
    const m = createMissionStore({ path: join(dir, env.MISSION_CONTROL_DB) }); m.close();
    const before = readFileSync(join(dir, env.FBT_BRAIN_DB));
    const out = await checkBrainDeployment({ cwd: dir, env });
    assert.equal(out.ok, true); assert.equal(out.productionVerified, false); assert.equal(out.workerLivenessVerified, false);
    assert.equal(JSON.stringify(out).includes(env.MISSION_CONTROL_SECRET), false); assert.equal(JSON.stringify(out).includes(dir), false);
    assert.deepEqual(readFileSync(join(dir, env.FBT_BRAIN_DB)), before);
    const probe = await checkBrainDeployment({ cwd: dir, env, probeStorage: true });
    assert.equal(probe.ok, true); assert.ok(probe.checks.find(c => c.id === 'storageProcessReopen').ok);
    assert.deepEqual(readdirSync(join(dir, 'memory')), ['state.db', 'state.db-shm', 'state.db-wal'].filter(f => readdirSync(join(dir, 'memory')).includes(f)));
    assert.ok(!readdirSync(join(dir, 'memory')).some(f => f.startsWith('.fbt-storage-probe')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('missing, volatile and corrupt databases fail without creating a configured DB', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fbt-doctor-fail-'));
  try {
    const env = { MISSION_CONTROL_ENABLED: '1', MISSION_CONTROL_SECRET: 'test-'.repeat(8), FBT_BRAIN_DB: 'missing.db', MISSION_CONTROL_DB: ':memory:' };
    const out = await checkBrainDeployment({ cwd: dir, env });
    assert.equal(out.ok, false); assert.deepEqual(readdirSync(dir), []);
    writeFileSync(join(dir, 'missing.db'), 'not sqlite');
    const bad = await checkBrainDeployment({ cwd: dir, env });
    assert.ok(bad.checks.some(c => c.code === 'DATABASE_READ_FAILED'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('both databases may share a persistent directory; a probe never requires a particular directory layout', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fbt-shared-volume-'));
  try {
    const env = { MISSION_CONTROL_ENABLED: '1', MISSION_CONTROL_SECRET: 'test-'.repeat(8), FBT_BRAIN_DB: 'brain.db', MISSION_CONTROL_DB: 'tasks.db' };
    createBrainPersistence({ path: join(dir, 'brain.db') }).close(); createMissionStore({ path: join(dir, 'tasks.db') }).close();
    assert.equal((await checkBrainDeployment({ cwd: dir, env, probeStorage: true })).ok, true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
