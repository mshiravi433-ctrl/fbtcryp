import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import express from 'express';
import { planWork, workspaceAvailable, workspaceHealth } from '../server/brainWorkPlan.js';
import { createFbtBrain } from '../server/fbtBrain.js';
import { createFbtBrainRouter } from '../server/fbtBrainRouter.js';
import { createMissionControl } from '../server/missionControl/index.js';
import { createMissionStore } from '../server/missionControl/store.js';
import { createAdapters } from '../server/missionControl/adapters.js';
const goal = 'Analyze BTC technicals, news and risk';
const env = { MISSION_CONTROL_ENABLED: '1', MISSION_CONTROL_SECRET: 'offline-fixture-'.repeat(4), MISSION_RETRY_BACKOFF_MS: '10' };
const fake = () => ({ enabled: true, store: { durable: true, policy: () => ({ policy: {} }) }, status: () => ({ worker: { running: true, schedulerActive: true } }) });
test('owner-bound plan matches real normalized steps, with zero financial/model budget', () => {
  const engine = fake(), input = { owner: 'alice', goal, engine };
  const a = planWork(input).plan;
  assert.deepEqual(a.steps.map(s => s.id), ['market_analyst', 'technical_analyst', 'risk_manager', 'news_analyst', 'final_judge']);
  assert.equal(a.canSign, false); assert.equal(a.canMoveFunds, false); assert.equal(a.maxModelUsd, 0);
  assert.equal(a.planDigest, planWork(input).plan.planDigest);
  assert.notEqual(a.planDigest, planWork({ ...input, owner: 'bob' }).plan.planDigest);
  assert.notEqual(a.planDigest, planWork({ ...input, locale: 'en' }).plan.planDigest);
});
test('Persian smart-money request selects actual specialist rather than generic market work', () => {
  const { plan } = planWork({ owner: 'alice', goal: 'جریان پول هوشمند BTC را بررسی کن', engine: fake() });
  assert.ok(plan.steps.some(step => step.id === 'smart_money'));
});
test('financial, multiple/missing assets and unrelated goals fail closed', () => {
  for (const goal of ['Buy BTC now', 'Swap BTC to ETH', 'انتقال BTC انجام بده', 'Research BTC and ETH', 'What is the weather?', 'Check the price']) {
    assert.throws(() => planWork({ owner: 'alice', goal, engine: fake() }));
  }
});
test('scheduler, durable store, healthy worker and emergency stops gate starting', () => {
  const e = fake(); assert.equal(workspaceAvailable(e, 'alice'), true);
  for (const state of [{ worker: { running: true, schedulerActive: false } }, { worker: { running: false, schedulerActive: true } }, { worker: { running: true, schedulerActive: true }, emergencyStop: true }, { worker: { running: true, schedulerActive: true }, globalStop: true }]) {
    e.status = () => state; assert.equal(workspaceAvailable(e, 'alice'), false);
  }
  e.store.durable = false; assert.equal(workspaceAvailable(e, 'alice'), false);
});
test('start recomputes approval, does not forward caller authority, and preview never submits', async () => {
  const engine = fake(); let submissions = 0;
  engine.submit = (owner, body) => { submissions++; assert.equal(body.permissions.maxModelUsd, 0); assert.equal(body.input.symbol, 'BTC'); assert.equal(body.permissions.canSign, undefined); return { mission: { id: 'job' } }; };
  const brain = createFbtBrain({ tasks: async () => engine });
  const { plan } = await brain.previewWork({ owner: 'alice', goal }); assert.equal(submissions, 0);
  await assert.rejects(brain.startWork({ owner: 'bob', goal, planDigest: plan.planDigest }), /WORK_PLAN_CHANGED/);
  await assert.rejects(brain.startWork({ owner: 'alice', goal: goal.replace('BTC', 'ETH'), planDigest: plan.planDigest }), /WORK_PLAN_CHANGED/);
  await brain.startWork({ owner: 'alice', goal, planDigest: plan.planDigest, idempotencyKey: 'start-00001', permissions: { maxModelUsd: 10, canSign: true } }); assert.equal(submissions, 1);
});
test('real SQLite worker completes the approved plan with offline data, no paid model, and retry deduplication', async () => {
  mkdirSync('.scratch/workspace-tests', { recursive: true }); const dir = mkdtempSync(resolve('.scratch/workspace-tests/job-'));
  const store = createMissionStore({ path: `${dir}/jobs.db` });
  const deps = { fetchMarkets: async () => [{ id: 'bitcoin', symbol: 'BTC', price: 100, change24h: 3, volume: 1000000, marketProvider: 'fixture' }],
    fetchOhlc: async () => Array.from({ length: 30 }, (_, i) => [Date.now() - (30 - i) * 86400000, 90 + i, 95 + i, 85 + i, 90 + i]),
    fetchNews: async () => ({ items: [{ title: 'BTC policy update', source: 'offline-source', at: Date.now(), class: 'crypto' }] }),
    rag: { recall: async () => ({ passages: [], stats: { backend: 'offline' } }) } };
  const c = createMissionControl({ env, store, adapters: createAdapters({ store, env, deps }), tickMs: 100 });
  try {
    c.runtime.start(); await c.runtime.tick(); const b = createFbtBrain({ tasks: async () => c });
    const { plan } = await b.previewWork({ owner: 'alice', goal });
    const request = { owner: 'alice', goal, planDigest: plan.planDigest, idempotencyKey: 'durable-work-0001' };
    const started = await b.startWork(request), retry = await b.startWork(request);
    assert.equal(started.mission.id, retry.mission.id); assert.equal(retry.duplicate, true);
    assert.deepEqual(started.mission.plan, plan.steps); assert.equal(started.mission.permissions.maxModelUsd, 0);
    for (let i = 0; i < 150 && !['Completed', 'Failed'].includes(c.get('alice', started.mission.id).mission.status); i++) { await c.runtime.tick(); await new Promise(r => setTimeout(r, 10)); }
    const detail = await b.task({ owner: 'alice', id: started.mission.id });
    assert.equal(detail.mission.status, 'Completed'); assert.equal(detail.tasks.length, plan.steps.length);
    assert.ok(detail.tasks.every(t => t.status === 'completed')); assert.ok(detail.evidence.length >= plan.steps.length);
    assert.equal(detail.mission.result.costUsd, 0);
    assert.equal(detail.insights.coverage.completed, plan.steps.length);
    assert.equal(detail.insights.liveMarketVerified, false);
    assert.equal(detail.insights.counts.unknownScope, 0);
    assert.equal(detail.insights.counts.scopeMismatches, 0);
    assert.equal(detail.insights.counts.ambiguousReceipts, 0);
    assert.equal(detail.insights.coverage.basis, 'plan');
    await assert.rejects(b.task({ owner: 'bob', id: started.mission.id }));
    const multi = await b.workTurn({ owner: 'alice', message: 'What are the risk, sources and gaps in this research?', locale: 'en', context: { missionId: started.mission.id } });
    assert.equal(multi.agentWork.kind, 'reference');
    assert.match(multi.content, /Risk/); assert.match(multi.content, /Sources and receipts/); assert.match(multi.content, /Coverage and gaps/);
    assert.equal(multi.snapshot.insights.coverage.completed, plan.steps.length);
    assert.equal(multi.snapshot.insights.liveMarketVerified, false);
    const context = { missionId: started.mission.id }, count = store.listMissions('alice').length;
    const revised = await b.workTurn({ owner: 'alice', message: 'Do the same research for ETH', locale: 'en', context });
    assert.equal(revised.agentWork.kind, 'plan'); assert.equal(revised.agentWork.plan.symbol, 'ETH');
    assert.deepEqual(new Set(revised.agentWork.plan.steps.map(s => s.id)), new Set(plan.steps.map(s => s.id)));
    const fresh = await b.workTurn({ owner: 'alice', message: 'Refresh this report', locale: 'en', context });
    assert.equal(fresh.agentWork.kind, 'plan'); assert.equal(fresh.agentWork.change, 'refresh');
    assert.equal(store.listMissions('alice').length, count, 'conversational previews must not create missions');
    assert.deepEqual(c.get('alice', started.mission.id).mission.result, detail.mission.result);
    const separate = await b.startWork({ owner: 'alice', goal: fresh.agentWork.goal, locale: 'en', planDigest: fresh.agentWork.plan.planDigest, idempotencyKey: 'fresh-work-0001' });
    assert.notEqual(separate.mission.id, started.mission.id);
    const paused = c.command('alice', separate.mission.id, 'pause', { version: separate.mission.version });
    const proposal = await b.workTurn({ owner: 'alice', message: 'Resume this research', locale: 'en', context: { missionId: separate.mission.id } });
    assert.equal(proposal.agentWork.kind, 'control'); assert.equal(proposal.agentWork.version, paused.mission.version);
    assert.equal(c.get('alice', separate.mission.id).mission.status, 'Paused', 'a resume proposal cannot resume the worker');
    const resumed = c.command('alice', separate.mission.id, proposal.agentWork.action, { version: proposal.agentWork.version });
    assert.equal(resumed.mission.status, 'Pending');
    assert.throws(() => c.command('alice', separate.mission.id, 'resume', { version: proposal.agentWork.version }), /INVALID_TRANSITION|STALE_VERSION/);
  } finally { await c.runtime.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); }
});
test('HTTP strips caller permissions and uses server-derived device owner', async () => {
  let seen;
  const app = express(); app.use(express.json());
  app.use('/api/fbt-brain', createFbtBrainRouter({ env, brain: { startWork: args => { seen = args; return { ok: true }; } } }));
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/fbt-brain/work`;
    const denied = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); assert.equal(denied.status, 401);
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-fbt-mission-device': 'd'.repeat(64) }, body: JSON.stringify({ goal, owner: 'evil', permissions: { canSign: true }, planDigest: 'a'.repeat(64) }) });
    assert.equal(res.status, 200); assert.match(seen.owner, /^mc_[a-f0-9]{64}$/); assert.equal(seen.permissions, undefined);
  } finally { await new Promise(r => server.close(r)); }
});

test('workspace diagnostics distinguish queue checks from providers, model and device Cortex', () => {
  const engine = fake();
  const health = workspaceHealth(engine, 'alice');
  assert.equal(health.available, true);
  assert.equal(health.model, 'not_requested');
  assert.equal(health.liveProvidersVerified, false);
  assert.equal(health.cortex, 'device-local-separate');
  engine.status = () => ({ worker: { running: true, schedulerActive: true, lastError: 'private-credential' } });
  const failed = workspaceHealth(engine, 'alice');
  assert.equal(failed.available, false);
  assert.equal(failed.checks.healthy, false);
  assert.ok(!JSON.stringify(failed).includes('private-credential'));
  assert.equal(workspaceHealth(null, 'alice').available, false);
});
