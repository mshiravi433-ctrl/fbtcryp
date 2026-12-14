import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createMissionControl } from '../server/missionControl/index.js';
import { normalizeMission, ownerIdentity } from '../server/missionControl/core.js';
import { paperQuoteDigest } from '../server/missionControl/financialSandbox.js';
const env = { MISSION_CONTROL_ENABLED: '1', MISSION_CONTROL_SECRET: 's'.repeat(40), MISSION_OPS_TOKEN: 'o'.repeat(40) };
const device = 'd'.repeat(43), owner = ownerIdentity({ device, secret: env.MISSION_CONTROL_SECRET });
const addr = n => `0x${String(n).repeat(40)}`;
function syntheticAdapters() {
  return {
    quote: async i => ({ ...i, synthetic: true, source: 'synthetic-fixture', amountOut: '2000', minOut: '1990', notionalUsdCents: 1000, gasUsdCents: 2, observedAt: Date.now(), expiresAt: Date.now() + 30000, blockNumber: 123, blockHash: `0x${'a'.repeat(64)}` }),
    simulate: async q => ({ synthetic: true, quoteDigest: paperQuoteDigest(q), blockHash: q.blockHash, observedAt: Date.now(), expiresAt: Date.now() + 30000, ok: true, balanceSufficient: true, allowanceSufficient: true })
  };
}
async function setup(fn, options = {}) {
  const c = createMissionControl({ env, path: ':memory:', ...options });
  // Dispatch is deliberately not started: tests only exercise the paper API.
  c.runtime.status = () => ({ running: true });
  const app = express(); app.use(express.json()); app.use('/api/v1/missions', c.router);
  const server = app.listen(0, '0.0.0.0'); await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/api/v1/missions`;
  const headers = { 'content-type': 'application/json', 'x-fbt-mission-request': '1', 'x-fbt-mission-device': device };
  const call = async (path, body, override = {}) => {
    const r = await fetch(`${base}${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { ...headers, ...override }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: await r.json(), cache: r.headers.get('cache-control') };
  };
  const request = () => {
    const m = c.store.createMission(normalizeMission({ goal: 'Review paper swap only', kind: 'trade_request', idempotencyKey: 'api-mission-01' }, owner)).mission;
    c.store.setMission(m.id, { status: 'Waiting Approval' });
    return { missionId: m.id, idempotencyKey: 'api-proposal-01', intent: { chainId: 8453, wallet: addr(1), recipient: addr(1), router: addr(2), tokenIn: addr(3), tokenOut: addr(4), amountIn: '1000' }, limits: { maxNotionalUsdCents: 1000, maxGasUsdCents: 10, maxSlippageBps: 50, expiresAt: Date.now() + 60000 } };
  };
  try { await fn({ c, call, request }); } finally { server.closeAllConnections(); await new Promise(r => server.close(r)); c.store.close(); }
}
test('default API reports unavailable synthetic adapter and refuses browser-provided quote/simulation', () => setup(async ({ call, request }) => {
  const status = await call('/financial-sandbox/status'); assert.equal(status.status, 200); assert.equal(status.cache, 'no-store');
  assert.equal(status.body.configured, false); assert.equal(status.body.financialAuthority, false);
  const b = request();
  assert.equal((await call('/financial-sandbox/proposals', b)).body.code, 'PAPER_ADAPTER_UNAVAILABLE');
  assert.equal((await call('/financial-sandbox/proposals', { ...b, quote: { ok: true } })).body.code, 'PAPER_INVALID_FIELDS');
  assert.equal((await call('/financial-sandbox/status', undefined, { 'x-fbt-mission-request': '' })).status, 400);
}));
test('HTTP paper lifecycle requires exact consent, isolates owner and never claims execution', () => setup(async ({ call, request, c }) => {
  const { body: p } = await call('/financial-sandbox/proposals', request());
  const path = `/financial-sandbox/proposals/${p.proposal.id}`;
  assert.equal((await call(path, undefined, { 'x-fbt-mission-device': 'b'.repeat(43) })).status, 404);
  assert.equal((await call(`${path}/consent`, { confirm: true, termsDigest: p.termsDigest })).status, 403);
  const { body: g } = await call(`${path}/consent`, { confirm: 'PAPER_ONLY_NO_TRANSACTION', termsDigest: p.termsDigest });
  const run = { grantId: g.grantId, idempotencyKey: 'api-dry-run-01' };
  const { body: r } = await call(`${path}/dry-run`, run);
  assert.equal(r.receipt.transactionSubmitted, false); assert.equal(r.receipt.liveExecutionAvailable, false);
  assert.equal((await call(`${path}/dry-run`, run)).body.replayed, true);
  assert.equal(c.store.db.prepare('SELECT count(*) n FROM paper_runs').get().n, 1);
}, { sandboxAdapters: syntheticAdapters() }));
test('owner emergency stop revokes existing paper consent; releasing and resuming cannot revive it', () => setup(async ({ call, request, c }) => {
  const { body: p } = await call('/financial-sandbox/proposals', request());
  const path = `/financial-sandbox/proposals/${p.proposal.id}`;
  const { body: g } = await call(`${path}/consent`, { confirm: 'PAPER_ONLY_NO_TRANSACTION', termsDigest: p.termsDigest });
  await call('/emergency-stop', {}); await call('/emergency-stop/release', { confirm: true });
  c.store.setMission(p.proposal.missionId, { status: 'Waiting Approval' });
  assert.equal((await call(`${path}/dry-run`, { grantId: g.grantId, idempotencyKey: 'api-stop-run-01' })).body.code, 'PAPER_GRANT_INACTIVE');
}, { sandboxAdapters: syntheticAdapters() }));
test('operator stop revokes globally and revocation still works with stopped scheduler', () => setup(async ({ call, request, c }) => {
  const { body: p } = await call('/financial-sandbox/proposals', request());
  const path = `/financial-sandbox/proposals/${p.proposal.id}`;
  const { body: g } = await call(`${path}/consent`, { confirm: 'PAPER_ONLY_NO_TRANSACTION', termsDigest: p.termsDigest });
  c.runtime.status = () => ({ running: false });
  const stop = await call('/admin/emergency-stop', {}, { 'x-mission-ops-token': env.MISSION_OPS_TOKEN }); assert.equal(stop.status, 200);
  assert.notEqual(c.store.db.prepare('SELECT revoked_at FROM paper_grants').get().revoked_at, null);
  const revoked = await call(`/financial-sandbox/grants/${g.grantId}/revoke`, {}); assert.equal(revoked.status, 200);
  assert.equal((await call(`${path}/dry-run`, { grantId: g.grantId, idempotencyKey: 'stopped-run-01' })).status, 503);
}, { sandboxAdapters: syntheticAdapters() }));
