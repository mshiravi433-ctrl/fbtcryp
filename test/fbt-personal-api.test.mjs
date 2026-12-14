import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBrainPersistence } from '../server/brainPersistence.js';
import { brainMemoryGovernance, configureBrainPersistence } from '../server/brainSnapshotRuntime.js';
import { governPersonalMemory } from '../server/personalMemory.js';
import { createSmartMemory } from '../src/lib/intent-ai/orchestrator/smartMemory.js';
import { createVectorStore } from '../src/lib/intent-ai/orchestrator/vectorStore.js';
import { createFbtBrain } from '../server/fbtBrain.js';
import { createFbtBrainRouter } from '../server/fbtBrainRouter.js';
async function withApi(durable, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'fbt-personal-api-'));
  const p = durable ? createBrainPersistence({ path: join(dir, 'brain.db') }) : { durable: false, loadMemoryPolicy: () => null };
  configureBrainPersistence(p);
  const raw = createSmartMemory({ vector: createVectorStore({ mode: 'local' }) });
  const m = governPersonalMemory(raw, { governance: brainMemoryGovernance() });
  const router = createFbtBrainRouter({ brain: createFbtBrain({ memory: () => m }), env: { MISSION_CONTROL_SECRET: 'p'.repeat(40) } });
  const app = express(); app.use(express.json()); app.use(router);
  const server = app.listen(0, '0.0.0.0'); await new Promise(r => server.once('listening', r));
  const call = async (path, body, device = 'a'.repeat(43)) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', 'x-fbt-mission-device': device }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, data: await r.json(), cache: r.headers.get('cache-control') };
  };
  try { await fn(call); } finally { server.closeAllConnections(); await new Promise(r => server.close(r)); configureBrainPersistence(null); p.close?.(); rmSync(dir, { recursive: true, force: true }); }
}
test('real independent HTTP memory controls enforce consent, revision, deletion scope and owner isolation', () => withApi(true, async call => {
  assert.equal((await call('/memory/status', undefined, '')).status, 401);
  const initial = await call('/memory/status'); assert.equal(initial.data.enabled, false); assert.equal(initial.cache, 'no-store');
  const consent = { enabled: true, retentionDays: 30, revision: 0, confirm: 'UPDATE_MEMORY_CONSENT' };
  assert.equal((await call('/memory/consent', { ...consent, owner: 'victim' })).status, 400);
  assert.equal((await call('/memory/consent', consent)).status, 200); await new Promise(r => setTimeout(r, 2));
  assert.equal((await call('/memory/preference', { key: 'language', value: 'en', revision: 1 })).status, 200);
  assert.equal((await call('/memory/profile')).data.preferencesMap.language, 'en');
  assert.equal((await call('/memory/profile', undefined, 'b'.repeat(43))).data.preferencesMap.language, undefined);
  assert.equal((await call('/memory/preference', { key: 'language', value: 'fa', revision: 1 })).status, 409);
  const erased = await call('/memory/forget', { revision: 2, confirm: 'DELETE_SMART_MEMORY' });
  assert.equal(erased.status, 200); assert.equal(erased.data.otherStoresDeleted, false);
  assert.equal((await call('/memory/status')).data.enabled, false);
  assert.equal((await call('/memory/profile')).data.preferencesMap.language, undefined);
}));
test('HTTP opt-in without durable policy storage returns a specific 503, never successful ephemeral consent', () => withApi(false, async call => {
  const out = await call('/memory/consent', { enabled: true, retentionDays: 30, revision: 0, confirm: 'UPDATE_MEMORY_CONSENT' });
  assert.equal(out.status, 503); assert.equal(out.data.code, 'DURABLE_MEMORY_GOVERNANCE_REQUIRED');
}));
