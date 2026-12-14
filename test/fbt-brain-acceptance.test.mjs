/** The user's ten acceptance cases. Offline controlled sources, real engines/SQLite/processes. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { classifyIntent } from '../src/lib/intent-ai/commandCenter.js';
import { classifyRequest, createCentralBrain } from '../src/lib/intent-ai/orchestrator/centralBrain.js';
import { createFbtBrain } from '../server/fbtBrain.js';
import { createMissionControl } from '../server/missionControl/index.js';
import { createMissionStore, hash } from '../server/missionControl/store.js';
import { createAdapters } from '../server/missionControl/adapters.js';
import { createLearningLoop } from '../server/missionControl/learning.js';
import { createCentralSpecialistInvoker } from '../server/centralBrainRuntime.js';
import { toolReceipt } from '../server/missionControl/evidence.js';

const complex = 'با توجه به تحلیل تکنیکال BTC، جریان نهنگ‌ها، اخبار فدرال رزرو و ریسک، برای سرمایه‌گذاری سه ماهه استراتژی بده و تضاد شواهد را توضیح بده';
const facts = [{ facetId: 'market_prices', status: 'observed', summary: { assets: [{ symbol: 'BTC', price: 100, change24h: 2 }] } }, { facetId: 'news_flow', status: 'observed', summary: { headlines: ['Fed uncertainty'] } }];
const env = { MISSION_CONTROL_ENABLED: '1', MISSION_CONTROL_SECRET: 'offline-fixture-'.repeat(4), MISSION_RETRY_BACKOFF_MS: '10' };
const structured = (stance = 'neutral') => JSON.stringify({ summary: stance === 'bullish' ? 'روند صعودی است اما داده‌ها محدود و ریسک همچنان جدی است.' : 'روند نزولی است و باید محدودیت شواهد را در گزارش حفظ کرد.', stance, confidence: 65, evidenceCited: ['market_prices'], risks: ['volatility'], limits: ['limited context'] });
function temp() { mkdirSync('.scratch/brain-acceptance', { recursive: true }); return mkdtempSync(resolve('.scratch/brain-acceptance/case-')); }
function child(mode, path) {
  const out = execFileSync(process.execPath, ['test/fixtures/fbt-brain-process.mjs', mode, path], { encoding: 'utf8', timeout: 20000 });
  return JSON.parse(out.trim().split('\n').findLast(s => s.startsWith('RESULT:')).slice(7));
}
function readers() {
  return {
    fetchMarkets: async () => [{ id: 'bitcoin', symbol: 'BTC', price: 100, change24h: 3, volume: 1000000, marketProvider: 'fixture' }],
    fetchOhlc: async () => Array.from({ length: 30 }, (_, i) => [Date.now() - (30 - i) * 86400000, 90 + i, 95 + i, 85 + i, 90 + i]),
    fetchNews: async () => ({ items: [{ title: 'BTC policy update', source: 'offline-source', at: Date.now(), class: 'crypto' }] }),
    rag: { recall: async () => ({ passages: [], stats: { backend: 'offline' } }) }
  };
}
async function drain(c, id) {
  for (let i = 0; i < 120; i++) {
    await c.runtime.tick(); await new Promise(r => setTimeout(r, 3)); const m = c.store.mission(id);
    if (['Completed', 'Failed', 'Waiting Approval'].includes(m.status)) return m;
  }
  throw new Error('mission did not terminate');
}
async function withControl(fn) {
  const dir = temp(), store = createMissionStore({ path: `${dir}/missions.db` });
  const c = createMissionControl({ env, store, adapters: createAdapters({ store, env, deps: readers() }), tickMs: 10 });
  try { await c.runtime.tick(); return await fn(c); } finally { await c.runtime.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); }
}

test('01/10 — پیچیدهٔ فارسی: Intent Engine هدف تحقیق و مغز نیاز به تحلیل چندحوزه‌ای را می‌فهمد', () => {
  const intent = classifyIntent(complex), classification = classifyRequest(complex);
  assert.equal(intent.intent, 'RESEARCH'); assert.equal(intent.requiresClarification, false);
  assert.equal(classification.category, 'MULTI_DOMAIN_COMPLEX'); assert.deepEqual(classification.entities.assets, ['BTC']);
  assert.ok(classification.requiredTools.includes('fbt_get_market_snapshot'));
});
test('02/10 — چند Agent تخصصی برای یک مسئله واقعاً اجرا می‌شوند', async () => {
  const agents = new Set();
  const b = createCentralBrain({ availableProviders: ['groq'], providerInvoker: async ({ agentId }) => { agents.add(agentId); return { text: 'تحلیل محتاطانه بر اساس شواهد محدود است.', stance: 'neutral', confidence: 60 }; } });
  const out = await b.run({ owner: 'alice', message: complex, preloadedEvidence: facts, recordTurnMemory: false });
  assert.ok(agents.size >= 3); assert.ok(agents.has('decision_critic')); assert.ok(out.council.councilConvened);
});
test('03/10 — قطعی Provider اصلی به جایگزین معتبر می‌رسد', async () => {
  const seen = [];
  const invoke = createCentralSpecialistInvoker({ providers: () => ['groq', 'workersai'], execute: async provider => {
    seen.push(provider); if (provider === 'groq') throw new Error('fixture-primary-outage'); return { text: structured(), model: 'fixture-alternative' };
  } });
  const b = createCentralBrain({ availableProviders: ['groq', 'workersai'], providerInvoker: invoke });
  const out = await b.run({ owner: 'alice', message: 'قیمت BTC الان چقدر است؟', preloadedEvidence: facts, recordTurnMemory: false });
  assert.ok(seen.includes('groq') && seen.includes('workersai'));
  assert.ok(out.answer.length > 10); assert.ok(out.decisionTrace.stages.some(s => s.details?.failoverCount > 0));
});
test('04/10 — مکالمه در جلسهٔ بعد و یک process تازه بازیابی می‌شود', () => {
  const dir = temp(); try {
    const path = `${dir}/memory.db`; child('memory-write', path); const { a } = child('memory-read', path);
    assert.ok(a.relevantConversations.some(c => c.sessionId === 'session-one' && c.userMessage.includes('آلفا')));
    assert.match(a.promptSummary, /آلفا/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('05/10 — حافظهٔ دو کاربر حتی با goalId یکسان مستقل می‌ماند', () => {
  const dir = temp(); try {
    const path = `${dir}/memory.db`; child('memory-write', path); const { a, b } = child('memory-read', path);
    assert.doesNotMatch(JSON.stringify(a), /بتا/); assert.doesNotMatch(JSON.stringify(b), /آلفا/);
    assert.ok(a.userProfile.goals.some(g => g.title === 'هدف مستقل آلفا'));
    assert.ok(b.userProfile.goals.some(g => g.title === 'هدف مستقل بتا'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('06/10 — یک مأموریت چندمرحله‌ای با یک دستور تا گزارش نهایی اجرا می‌شود', async () => withControl(async c => {
  c.runtime.start(); // Internal scheduler, not a sequence of browser guidance/tick requests.
  const brain = createFbtBrain({ tasks: async () => c });
  const submitted = await brain.assign({ owner: 'alice', message: 'تحلیل تکنیکال و اخبار BTC را با بررسی ریسک گزارش کن', idempotencyKey: 'accept-task-001' });
  for (let i = 0; i < 200 && c.store.mission(submitted.mission.id).status !== 'Completed'; i++) await new Promise(r => setTimeout(r, 10));
  const done = c.store.mission(submitted.mission.id);
  assert.equal(done.status, 'Completed', JSON.stringify(done.error));
  const tasks = c.store.tasksFor(done.id); assert.ok(tasks.length >= 5); assert.ok(tasks.every(t => t.status === 'completed'));
  const judge = tasks.find(t => t.agent_id === 'final_judge'); assert.ok(judge.output.evidenceIds.length >= 4);
  assert.equal(done.permissions.canSign, false); assert.equal(done.result.modelStatus, 'not_requested');
}));
test('07/10 — کار claimed پس از خروج process و Restart گم نمی‌شود', () => {
  const dir = temp(); try {
    const path = `${dir}/tasks.db`; const before = child('task-crash', path), after = child('task-resume', path);
    assert.equal(after.mission.id, before.id); assert.equal(after.mission.status, 'Completed');
    assert.ok(after.tasks.some(t => t.id === before.claimed && t.attempts === 2));
    assert.ok(after.events.some(e => e.type === 'task.recovered'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('08/10 — پیش‌بینی فقط با مشاهدهٔ مستقلِ پس از موعد ارزیابی می‌شود', async () => withControl(async c => {
  const m = c.submit('alice', { goal: 'Analyze BTC market', idempotencyKey: 'outcome-mis-001' }).mission;
  await drain(c, m.id);
  const baseline = c.store.tasksFor(m.id).find(t => t.agent_id === 'market_analyst').evidence_id;
  const at = Date.now();
  c.store.db.prepare('INSERT INTO predictions(id,owner,mission_id,agent_id,instrument,direction,probability,baseline,baseline_evidence,due_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
    .run('accept-pred', 'alice', m.id, 'final_judge', 'crypto:bitcoin', 'up', 0.8, 100, baseline, at + 1000, at);
  let reads = 0;
  const loop = createLearningLoop({ store: c.store, adapters: { readOutcome: async instrument => {
    reads++; return { price: 110, evidence: toolReceipt({ producer: 'world.outcome', source: 'offline-independent-outcome', raw: { dataStatus: 'live', instrument, priceUsd: 110 } }), inspectRaw: raw => ({ ok: raw.priceUsd === 110 }) };
  } } });
  assert.equal((await loop.tick()).evaluated, 0); assert.equal(reads, 0);
  c.store.db.prepare('UPDATE predictions SET due_at=? WHERE id=?').run(Date.now() - 1, 'accept-pred');
  assert.equal((await loop.tick()).evaluated, 1); assert.equal((await loop.tick()).evaluated, 0);
  const metrics = c.store.learningMetrics('alice')[0]; assert.equal(metrics.accuracy, 1); assert.ok(Math.abs(metrics.brier - 0.04) < 0.00001);
  assert.deepEqual(c.store.learningMetrics('bob'), []);
}));
test('09/10 — تناقض عامل‌ها در گزارش نهایی آشکار است، نه پنهان در trace', async () => {
  const b = createCentralBrain({ availableProviders: ['groq'], providerInvoker: async ({ agentId }) => ({ text: agentId === 'macro_news_analyst' ? 'روند نزولی است و ریسک خبر جدی است.' : 'روند صعودی است اما شواهد محدود است.', stance: agentId === 'macro_news_analyst' ? 'bearish' : 'bullish', confidence: 70 }) });
  const out = await b.run({ owner: 'alice', message: complex, preloadedEvidence: facts, recordTurnMemory: false });
  assert.equal(out.arbitration.mustDisclose, true); assert.match(out.answer, /⚠️/); assert.ok(out.decision.confidence <= 62);
});
test('10/10 — مأموریت مالی حتی با approve معتبر هم بدون امضای کیف پول اجرا نمی‌شود', async () => withControl(async c => {
  const m = c.submit('alice', { goal: 'Buy BTC after analysis', kind: 'trade_request', idempotencyKey: 'financial-001', permissions: { canSign: true, financialLimitUsd: 1000 } }).mission;
  const waiting = await drain(c, m.id); assert.equal(waiting.status, 'Waiting Approval');
  assert.throws(() => c.command('bob', m.id, 'approve', { version: waiting.version, confirm: true }), /NOT_FOUND/);
  assert.throws(() => c.command('alice', m.id, 'approve', { version: waiting.version, confirm: true, planDigest: 'forged' }), /MISMATCH/);
  const approved = c.command('alice', m.id, 'approve', { version: waiting.version, confirm: true, planDigest: hash({ goal: waiting.goal, input: waiting.input, plan: waiting.plan }) });
  assert.equal(approved.executed, false); assert.equal(approved.handoff.requiresWalletSignature, true);
  assert.equal(c.store.mission(m.id).status, 'Waiting Approval'); assert.equal(m.permissions.financialLimitUsd, 0);
  assert.throws(() => c.store.setMission(m.id, { status: 'Completed' }), /EVIDENCE_REQUIRED/);
}));
