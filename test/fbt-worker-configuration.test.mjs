import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createWorkerHttpApp } from '../server/missionControl/workerHttp.js';
async function check({ running = true, schedulerActive = true, memory = true, lastError = null } = {}, fn) {
  const control = { enabled: true, store: { durable: true }, router: express.Router(), runtime: { status: () => ({ running, schedulerActive, lastError, active: [{ missionId: 'PRIVATE_MISSION' }], queue: ['PRIVATE_QUEUE'] }) } };
  const app = createWorkerHttpApp({ control, memoryStatus: () => ({ durable: memory }), env: { MISSION_CONTROL_SECRET: 's'.repeat(40) } });
  const server = app.listen(0, '0.0.0.0'); await new Promise(r => server.once('listening', r));
  try { await fn(`http://127.0.0.1:${server.address().port}`); } finally { server.closeAllConnections(); await new Promise(r => server.close(r)); }
}
test('standalone health confirms scheduler and both stores without exposing private workload or production claims', () => check({}, async base => {
  const r = await fetch(`${base}/healthz`), text = await r.text(), body = JSON.parse(text);
  assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal(body.worker.schedulerActive, true); assert.equal(body.durableMemory, true);
  assert.equal(body.productionVerified, false); assert.equal(body.financialSigningEnabled, false);
  assert.doesNotMatch(text, /PRIVATE|missionId|queue/);
  assert.equal((await fetch(`${base}/`)).status, 200);
  assert.equal((await fetch(`${base}/api/fbt-brain/status`)).status, 401);
}));
for (const options of [{ running: false }, { schedulerActive: false }, { memory: false }, { lastError: { code: 'PRIVATE_INTERNAL_DETAILS' } }]) {
  test(`standalone health is not successful for ${JSON.stringify(options)}`, () => check(options, async base => {
    const r = await fetch(`${base}/healthz`); assert.equal(r.status, 503);
    const text = await r.text(); assert.equal(JSON.parse(text).ok, false); assert.doesNotMatch(text, /PRIVATE/);
  }));
}
