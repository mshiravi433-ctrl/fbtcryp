import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { parse as parseEnv } from 'dotenv';
import { writeFileSync, statSync } from 'node:fs';
import express from 'express';
import { createMissionStore } from '../server/missionControl/store.js';
import { normalizeMission } from '../server/missionControl/core.js';
import { toolReceipt } from '../server/missionControl/evidence.js';
import { createFbtBrain } from '../server/fbtBrain.js';
import { createFbtBrainRouter } from '../server/fbtBrainRouter.js';
import { createBrainPersistence } from '../server/brainPersistence.js';
import { configureBrainPersistence, brainSnapshotPersistence } from '../server/brainSnapshotRuntime.js';
import { createSmartMemory } from '../src/lib/intent-ai/orchestrator/smartMemory.js';
import { createVectorStore } from '../src/lib/intent-ai/orchestrator/vectorStore.js';
import { createPerformanceLearning } from '../src/lib/intent-ai/orchestrator/performanceLearning.js';
import { createBrainRouter } from '../server/brain/index.js';
import { createOrchestratorRouter } from '../server/aiOrchestratorRoutes.js';

const env = { MISSION_CONTROL_SECRET: 'offline-secret-'.repeat(4) };
async function http(router, fn) {
  const app = express(); app.use(express.json()); app.use(router);
  const s = app.listen(0, '127.0.0.1'); await new Promise(r => s.once('listening', r));
  try { await fn(`http://127.0.0.1:${s.address().port}`); } finally { await new Promise(r => s.close(r)); }
}
const headers = token => ({ 'content-type': 'application/json', 'x-fbt-mission-device': token.repeat(43) });
test('independent API requires strong identity, derives owner and never accepts owner/authority from JSON', async () => {
  const calls = [];
  const brain = {
    answer: async args => { calls.push(args); return { ok: true, owner: args.owner }; },
    assign: async args => { calls.push(args); return { ok: true, owner: args.owner }; }
  };
  await http(createFbtBrainRouter({ brain, env }), async base => {
    assert.equal((await fetch(`${base}/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"message":"BTC?"}' })).status, 401);
    const a = await (await fetch(`${base}/chat`, { method: 'POST', headers: headers('a'), body: JSON.stringify({ message: 'BTC?', owner: 'victim', brainMemory: 'fake history', canSign: true }) })).json();
    const b = await (await fetch(`${base}/chat`, { method: 'POST', headers: headers('b'), body: '{"message":"BTC?"}' })).json();
    assert.notEqual(a.owner, b.owner); assert.match(a.owner, /^mc_[a-f0-9]{64}$/);
    assert.equal(calls[0].brainMemory, undefined); assert.equal(calls[0].canSign, undefined);
  });
});
test('Intent OS is a consumer; core imports no Intent OS or HTTP router', () => {
  const src = readFileSync('server/fbtBrain.js', 'utf8'), os = readFileSync('server/aiIntentOS.js', 'utf8');
  assert.doesNotMatch(src, /from ['"].*(?:aiIntentOS|Routes|Router|express)/);
  assert.match(os, /await getFbtBrain\(\)\.answer\(/);
  assert.match(readFileSync('server/app.js', 'utf8'), /app.use\('\/api\/fbt-brain'/);
});
test('an ephemeral/stopped task engine cannot be presented as durable autonomy', async () => {
  const b = createFbtBrain({ tasks: async () => ({ enabled: true, store: { durable: false } }) });
  await assert.rejects(b.assign({ owner: 'alice', message: 'تحلیل BTC با ریسک', idempotencyKey: 'task-no-disk' }), /DURABLE_TASK_ENGINE/);
});
test('unsupported and multi-instrument missions are explicit, never silently completed as a BTC scan', async () => {
  let submitted = false;
  const b = createFbtBrain({ tasks: async () => { submitted = true; } });
  await assert.rejects(b.assign({ owner: 'alice', message: 'برایم یک ایمیل بنویس' }), /SCOPE_UNSUPPORTED/);
  await assert.rejects(b.assign({ owner: 'alice', message: 'BTC و ETH را از نظر تکنیکال مقایسه کن' }), /MULTI_ASSET/);
  assert.equal(submitted, false);
});
test('facade recalls historical memory before answering and persists the final turn before returning', async () => {
  const memory = createSmartMemory({ vector: createVectorStore({ mode: 'local' }) });
  await memory.rememberConversation({ owner: 'alice', userMessage: 'هدف من پس‌انداز BTC با ریسک کم است.', assistantReply: 'متوجه شدم.', sessionId: 'old' });
  let prompt;
  const b = createFbtBrain({ memory: () => memory, graph: () => ({ run: async opts => { prompt = opts.brainMemory; return { ok: true, answer: 'سابقه باید با دادهٔ جدید تطبیق داده شود.' }; } }) });
  const out = await b.answer({ owner: 'alice', message: 'هدف پس‌انداز BTC چه بود؟', sessionId: 'new' });
  assert.ok(out.memory.recalled > 0); assert.match(prompt, /پس‌انداز/);
  const rows = await memory.recallConversations({ owner: 'alice', query: 'سابقه' }); assert.ok(rows.rows.some(r => r.sessionId === 'new'));
  await b.answer({ owner: 'bob', message: 'هدف پس‌انداز BTC چه بود؟', sessionId: 'new' });
  assert.doesNotMatch(prompt, /Q: هدف من/);
});
test('memory and learning snapshots use separate durable namespaces and survive reopening', () => {
  mkdirSync('.scratch/brain-acceptance', { recursive: true }); const dir = mkdtempSync(resolve('.scratch/brain-acceptance/persist-'));
  try {
    let p = createBrainPersistence({ path: `${dir}/state.db` });
    p.save('memory', { conversation: 'private history' }); p.save('learning', { evaluated: 3 });
    assert.throws(() => p.save('arbitrary', {}), /NAMESPACE/); p.close();
    p = createBrainPersistence({ path: `${dir}/state.db` });
    assert.deepEqual(p.load('memory'), { conversation: 'private history' }); assert.deepEqual(p.load('learning'), { evaluated: 3 }); p.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('parallel memory reads wait for one restore instead of seeing an empty profile during load', async () => {
  let release, loads = 0;
  const source = createSmartMemory({ vector: createVectorStore({ mode: 'local' }) });
  await source.setGoal({ owner: 'alice', title: 'هدف ذخیرهٔ پایدار BTC' });
  const snapshot = await source.exportSnapshot();
  const m = createSmartMemory({ vector: createVectorStore({ mode: 'local' }), persist: { strict: true, load: async () => { loads++; await new Promise(r => { release = r; }); return snapshot; } } });
  const a = m.getUserProfile('alice'), b = m.getUserProfile('alice');
  await new Promise(r => setTimeout(r, 0)); release();
  const rows = await Promise.all([a, b]); assert.equal(loads, 1); assert.ok(rows.every(p => p.goals.length === 1));
});
test('configured durable write failures do not silently succeed in memory or learning', async () => {
  const persist = { strict: true, load: async () => null, save: async () => { throw new Error('DISK_FULL'); } };
  const m = createSmartMemory({ vector: createVectorStore({ mode: 'local' }), persist });
  await assert.rejects(m.rememberConversation({ owner: 'alice', userMessage: 'هدف من BTC است.', assistantReply: 'ثبت شد.' }), /DISK_FULL/);
  const l = createPerformanceLearning({ persist });
  await assert.rejects(l.recordPrediction({ owner: 'alice', asset: 'BTC', entryPrice: 100 }), /DISK_FULL/);
});
test('public learning writes and global-policy mutations require an operator, not a user assertion', async () => {
  await http(createOrchestratorRouter(), async base => {
    const h = { 'content-type': 'application/json', 'x-fbt-device': 'a'.repeat(40) };
    for (const route of ['predictions', 'evaluate', 'resolve', 'rollback', 'freeze']) {
      const r = await fetch(`${base}/learning/${route}`, { method: 'POST', headers: h, body: '{}' });
      assert.equal(r.status, 403); assert.equal((await r.json()).code, 'VERIFIED_LEARNING_OPERATOR_REQUIRED');
    }
    assert.equal((await fetch(`${base}/smart-memory/profile`)).status, 401);
  });
});
test('legacy profile route cannot rewrite owner through nested JSON', async () => {
  const dir = mkdtempSync(resolve('.scratch/brain-acceptance/privacy-'));
  const persistence = createBrainPersistence({ path: `${dir}/brain.db` }); configureBrainPersistence(persistence);
  try {
  await http(createOrchestratorRouter(), async base => {
    const privacyHeaders = { 'content-type': 'application/json', 'x-fbt-device': 'c'.repeat(40) };
    const policy = await (await fetch(`${base}/smart-memory/privacy`, { headers: privacyHeaders })).json();
    const consent = await fetch(`${base}/smart-memory/privacy`, { method: 'POST', headers: privacyHeaders, body: JSON.stringify({ enabled: true, retentionDays: 30, revision: policy.revision, confirm: 'UPDATE_MEMORY_CONSENT' }) });
    assert.equal(consent.status, 200); await new Promise(r => setTimeout(r, 2));
    const r = await fetch(`${base}/smart-memory/profile`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-fbt-device': 'c'.repeat(40) }, body: JSON.stringify({ goal: { owner: 'victim', goalId: 'attacker-custom-id', title: 'هدف واقعی کاربر جاری' } }) });
    const out = await r.json(); assert.equal(r.status, 200); assert.ok(out.profile.owner.startsWith('dev:')); assert.notEqual(out.profile.owner, 'victim');
  });
  } finally { configureBrainPersistence(null); persistence.close(); rmSync(dir, { recursive: true, force: true }); }
});


test('deployment setup is explicit, idempotent and never prints or rotates an existing secret', () => {
  mkdirSync('.scratch/brain-acceptance', { recursive: true }); const dir = mkdtempSync(resolve('.scratch/brain-acceptance/setup-'));
  try {
    const fixtureSecret = 'offline-existing-secret-'.repeat(3);
    writeFileSync(`${dir}/.env`, `OTHER_SETTING=keep\nMISSION_CONTROL_SECRET=${fixtureSecret}\n`);
    const script = resolve('scripts/configure-fbt-brain.mjs');
    for (let i = 0; i < 2; i++) {
      const out = execFileSync(process.execPath, [script, '--apply'], { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH } });
      assert.equal(out.includes(fixtureSecret), false); assert.match(out, /"configured":true/);
      const config = parseEnv(readFileSync(`${dir}/.env`)); assert.equal(config.MISSION_CONTROL_SECRET, fixtureSecret);
      assert.equal(config.OTHER_SETTING, 'keep'); assert.equal(config.MISSION_CONTROL_ENABLED, '1');
      assert.equal(statSync(`${dir}/.env`).mode & 0o777, 0o600);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});


test('older brain private-memory API refuses wallet/IP impersonation and uses the same owner namespace', async () => {
  const dir = mkdtempSync(resolve('.scratch/brain-acceptance/privacy-'));
  const persistence = createBrainPersistence({ path: `${dir}/brain.db` }); configureBrainPersistence(persistence);
  try {
  await http(createOrchestratorRouter(), async base => {
    const privacyHeaders = { 'content-type': 'application/json', 'x-fbt-device': 'e'.repeat(40) };
    const policy = await (await fetch(`${base}/smart-memory/privacy`, { headers: privacyHeaders })).json();
    const consent = await fetch(`${base}/smart-memory/privacy`, { method: 'POST', headers: privacyHeaders, body: JSON.stringify({ enabled: true, retentionDays: 30, revision: policy.revision, confirm: 'UPDATE_MEMORY_CONSENT' }) });
    assert.equal(consent.status, 200); await new Promise(r => setTimeout(r, 2));
    const r = await fetch(`${base}/smart-memory/profile`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-fbt-device': 'e'.repeat(40) }, body: JSON.stringify({ goal: { title: 'یکپارچگی هویت آزمون' } }) });
    assert.equal(r.status, 200);
  });
  await http(createBrainRouter(), async base => {
    const denied = await fetch(`${base}/smart-memory/profile?address=0x${'a'.repeat(40)}`);
    assert.equal(denied.status, 401);
    const r = await fetch(`${base}/smart-memory/profile`, { headers: { 'x-fbt-device': 'e'.repeat(40) } });
    assert.equal(r.status, 200); const out = await r.json(); assert.ok(out.owner.startsWith('dev:')); assert.ok(out.goals.some(g => g.title === 'یکپارچگی هویت آزمون'));
  });
  } finally { configureBrainPersistence(null); persistence.close(); rmSync(dir, { recursive: true, force: true }); }
});


test('enabling durable Node storage imports existing legacy history once, not on every restart', async () => {
  mkdirSync('.scratch/brain-acceptance', { recursive: true }); const dir = mkdtempSync(resolve('.scratch/brain-acceptance/migrate-'));
  let p;
  try {
    p = createBrainPersistence({ path: `${dir}/state.db` }); configureBrainPersistence(p); let reads = 0;
    const persisted = brainSnapshotPersistence('memory', { load: async () => { reads++; return { previousHistory: true }; }, save: async () => { throw new Error('should use SQLite'); } });
    assert.deepEqual(await persisted.load(), { previousHistory: true });
    await persisted.save({ newHistory: true }); p.close();
    p = createBrainPersistence({ path: `${dir}/state.db` }); configureBrainPersistence(p);
    assert.deepEqual(await persisted.load(), { newHistory: true }); assert.equal(reads, 1);
  } finally { configureBrainPersistence(null); p?.close(); rmSync(dir, { recursive: true, force: true }); }
});


test('a caller-supplied decision ID cannot overwrite another owner decision', async () => {
  const m = createSmartMemory({ vector: createVectorStore({ mode: 'local' }) });
  await m.rememberDecision({ owner: 'alice', decisionId: 'same', question: 'BTC?', summary: 'پاسخ اختصاصی آلفا', assets: ['BTC'] });
  await m.rememberDecision({ owner: 'bob', decisionId: 'same', question: 'BTC?', summary: 'پاسخ اختصاصی بتا', assets: ['BTC'] });
  const a = await m.recallDecisions({ owner: 'alice', query: 'BTC' }), b = await m.recallDecisions({ owner: 'bob', query: 'BTC' });
  assert.equal(a.rows.length, 1); assert.match(a.rows[0].summary, /آلفا/);
  assert.equal(b.rows.length, 1); assert.match(b.rows[0].summary, /بتا/);
});


test('learning rejects a wrong instrument, mismatched price and a pre-horizon observation', () => {
  const s = createMissionStore();
  try {
    const m = s.createMission(normalizeMission({ goal: 'Analyze BTC', idempotencyKey: 'outcome-scope-001' }, 'alice')).mission;
    const due = Date.now() - 5000;
    s.db.prepare('INSERT INTO predictions(id,owner,mission_id,agent_id,instrument,direction,probability,baseline,baseline_evidence,due_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
      .run('scope-pred', 'alice', m.id, 'final_judge', 'crypto:bitcoin', 'up', 0.8, 100, 'baseline', due, due - 10000);
    const receipt = (instrument, priceUsd, receivedAt = Date.now()) => toolReceipt({ source: 'offline-outcome', producer: 'world.outcome', receivedAt, raw: { dataStatus: 'live', instrument, priceUsd } });
    for (const [evidence, actualPrice] of [[receipt('crypto:ethereum', 110), 110], [receipt('crypto:bitcoin', 110), 120], [receipt('crypto:bitcoin', 110, due - 1000), 110]]) {
      assert.throws(() => s.recordOutcome({ id: 'scope-pred' }, evidence, { ok: true }, actualPrice), /SCOPE_OR_TIME/);
    }
    assert.equal(s.duePredictions().length, 1); assert.deepEqual(s.learningMetrics('alice'), []);
  } finally { s.close(); }
});

test('empty migration is marked once and a failed legacy read is retried without marking success', async () => {
  mkdirSync('.scratch/brain-acceptance', { recursive: true });
  const dir = mkdtempSync(resolve('.scratch/brain-acceptance/empty-migrate-'));
  const p = createBrainPersistence({ path: `${dir}/state.db` });
  try {
    configureBrainPersistence(p); let reads = 0;
    const empty = brainSnapshotPersistence('memory', { load: async () => { reads++; return null; } });
    assert.equal(await empty.load(), null); assert.equal(await empty.load(), null);
    assert.equal(reads, 1); assert.equal(p.has('memory'), true);
    let attempts = 0;
    const retry = brainSnapshotPersistence('learning', { load: async () => { if (++attempts === 1) throw new Error('legacy unavailable'); return { recovered: true }; } });
    await assert.rejects(retry.load(), /legacy unavailable/); assert.equal(p.has('learning'), false);
    assert.deepEqual(await retry.load(), { recovered: true }); assert.equal(attempts, 2);
  } finally { configureBrainPersistence(null); p.close(); rmSync(dir, { recursive: true, force: true }); }
});
