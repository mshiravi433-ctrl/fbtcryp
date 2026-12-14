/** Controlled process-crash/restart fixture; no network or live provider calls. */
import { createBrainPersistence } from '../../server/brainPersistence.js';
import { configureBrainPersistence } from '../../server/brainSnapshotRuntime.js';
import { getSmartMemory } from '../../server/centralBrainRuntime.js';
import { createMissionStore } from '../../server/missionControl/store.js';
import { normalizeMission, AGENTS } from '../../server/missionControl/core.js';
import { createMissionControl } from '../../server/missionControl/index.js';
import { toolReceipt } from '../../server/missionControl/evidence.js';
const [mode, path] = process.argv.slice(2);
const emit = data => console.log('RESULT:' + JSON.stringify(data));
if (mode.startsWith('memory')) {
  process.env.AI_ORCH_VECTOR = 'local';
  const p = createBrainPersistence({ path }); configureBrainPersistence(p);
  const memory = getSmartMemory();
  if (mode === 'memory-write') {
    for (const owner of ['alice', 'bob']) await memory.setPrivacy(owner, { enabled: true, retentionDays: 30, revision: (await memory.getPrivacy(owner)).revision, confirm: 'UPDATE_MEMORY_CONSENT' });
    await new Promise(r => setTimeout(r, 2));
    await memory.rememberConversation({ owner: 'alice', userMessage: 'ترجیح من نگهداری BTC با ریسک کم و هدف آلفاست.', assistantReply: 'هدف آلفا ثبت شد.', sessionId: 'session-one' });
    await memory.rememberConversation({ owner: 'bob', userMessage: 'ترجیح من نگهداری ETH با ریسک بالا و هدف بتاست.', assistantReply: 'هدف بتا ثبت شد.', sessionId: 'session-one' });
    await memory.setGoal({ owner: 'alice', goalId: 'same-id', title: 'هدف مستقل آلفا' });
    await memory.setGoal({ owner: 'bob', goalId: 'same-id', title: 'هدف مستقل بتا' });
    emit({ saved: true });
  } else {
    const a = await memory.contextualRecall({ owner: 'alice', query: 'هدف نگهداری BTC', sessionId: 'session-two' });
    const b = await memory.contextualRecall({ owner: 'bob', query: 'هدف نگهداری ETH', sessionId: 'session-two' });
    emit({ a, b });
  }
  p.close();
} else if (mode === 'task-crash') {
  const store = createMissionStore({ path });
  const { mission: m } = store.createMission(normalizeMission({ goal: 'تحلیل تکنیکال BTC را گزارش کن', idempotencyKey: 'restart-task-001' }, 'alice'));
  store.addTasks(m.id, m.plan.map(p => ({ agentId: p.id, toolId: p.toolId, dependsOn: p.dependsOn, input: { scope: AGENTS[p.id].scope } })));
  store.setMission(m.id, { status: 'Running' });
  const claimed = store.claim('crashed-worker', { leaseMs: 1 });
  emit({ id: m.id, claimed: claimed.id });
  // Deliberately skip close/stop/completion, like loss of a worker after dispatch.
  process.exit(0);
} else if (mode === 'task-resume') {
  const adapters = Object.fromEntries(Object.entries(AGENTS).map(([id, spec]) => [id, {
    id, scope: spec.scope, inspectRaw: raw => ({ ok: raw.dataStatus === 'live' }),
    async run({ evidenceRows }) { return { output: { summary: `verified ${id}`, stance: 'neutral', ...(id === 'final_judge' ? { decision: 'ANSWER', evidenceIds: evidenceRows.map(e => e.id), opportunities: [] } : {}) }, evidence: toolReceipt({ source: 'offline-restart-fixture', producer: spec.tools[0], raw: { dataStatus: 'live' } }) }; }
  }]));
  const c = createMissionControl({ env: { MISSION_CONTROL_ENABLED: '1', MISSION_CONTROL_SECRET: 'fixture-secret-'.repeat(4) }, path, adapters });
  const m = c.store.listMissions('alice')[0];
  for (let i = 0; i < 100; i++) { await c.runtime.tick(); await new Promise(r => setTimeout(r, 3)); if (c.store.mission(m.id).status === 'Completed') break; }
  emit({ mission: c.store.mission(m.id), tasks: c.store.tasksFor(m.id), events: c.store.events('alice') });
  await c.runtime.stop(); c.store.close();
}
