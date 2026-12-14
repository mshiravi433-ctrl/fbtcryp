import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createBrainPersistence } from '../server/brainPersistence.js';
import { governPersonalMemory } from '../server/personalMemory.js';
import { createSmartMemory } from '../src/lib/intent-ai/orchestrator/smartMemory.js';
import { createVectorStore } from '../src/lib/intent-ai/orchestrator/vectorStore.js';
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'fbt-personal-')), path = join(dir, 'brain.db');
  let p = createBrainPersistence({ path }), at = Date.UTC(2026, 10, 1);
  const build = () => {
    const raw = createSmartMemory({ vector: createVectorStore({ mode: 'local', dim: 64 }), now: () => at,
      persist: { strict: true, load: async () => p.load('memory'), save: async s => p.save('memory', s) } });
    return { raw, m: governPersonalMemory(raw, { now: () => at, governance: {
      load: async owner => p.loadMemoryPolicy(owner), save: async (owner, value, rev) => p.saveMemoryPolicy(owner, value, rev)
    } }) };
  };
  const f = { ...build(), advance(ms) { at += ms; }, reopen() { p.close(); p = createBrainPersistence({ path }); Object.assign(f, build()); }, close() { p.close(); rmSync(dir, { recursive: true, force: true }); } };
  f.enable = async (owner = 'alice', retentionDays = 30) => { const out = await f.m.setPrivacy(owner, { enabled: true, retentionDays, revision: (await f.m.getPrivacy(owner)).revision, confirm: 'UPDATE_MEMORY_CONSENT' }); at++; return out; };
  f.remember = (owner = 'alice') => f.m.rememberConversation({ owner, userMessage: 'Explain bitcoin volatility and risks', assistantReply: 'Prices can change.', autoExtractTraits: false });
  return f;
}
test('governed SmartMemory is opt-in and never grants financial authority', async () => {
  const f = fixture(); try {
    assert.equal((await f.m.getPrivacy('alice')).enabled, false);
    assert.equal((await f.remember()).error, 'MEMORY_CONSENT_REQUIRED');
    assert.equal((await f.m.contextualRecall({ owner: 'alice', query: 'bitcoin' })).promptSummary, '');
    await f.enable(); assert.equal((await f.remember()).ok, true);
    assert.equal((await f.m.recallConversations({ owner: 'alice' })).rows.length, 1);
    assert.equal((await f.m.getPrivacy('alice')).financialAuthority, false);
  } finally { f.close(); }
});
test('preferences are explicit, editable, owner isolated and not permission keys', async () => {
  const f = fixture(); try {
    await f.enable(); await f.enable('bob');
    const rev = (await f.m.getPrivacy('alice')).revision;
    await f.m.editPreference('alice', { key: 'language', value: 'en', revision: rev });
    assert.equal((await f.m.getUserProfile('alice')).preferencesMap.language, 'en');
    assert.equal((await f.m.getUserProfile('bob')).preferencesMap.language, undefined);
    await assert.rejects(f.m.editPreference('alice', { key: 'canSign', value: true, revision: rev + 1 }), /NOT_ALLOWED/);
    await assert.rejects(f.m.editPreference('alice', { key: 'language', value: 'fa', revision: rev }), /CONFLICT/);
  } finally { f.close(); }
});
test('opt-out purges vectors and profiles, refuses future writes and survives process-handle reopen', async () => {
  const f = fixture(); try {
    await f.enable(); await f.remember();
    const p = await f.m.getPrivacy('alice');
    await f.m.setPrivacy('alice', { enabled: false, retentionDays: 30, revision: p.revision, confirm: 'UPDATE_MEMORY_CONSENT' });
    assert.equal((await f.raw.recallConversations({ owner: 'alice' })).rows.length, 0);
    f.reopen(); assert.equal((await f.m.getPrivacy('alice')).enabled, false);
    assert.equal((await f.remember()).error, 'MEMORY_CONSENT_REQUIRED');
  } finally { f.close(); }
});
test('restoring an old memory snapshot cannot revive deletion or overwrite current consent', async () => {
  const f = fixture(); try {
    await f.enable(); await f.remember(); const old = f.m.exportSnapshot();
    await f.m.forgetOwner('alice', { revision: (await f.m.getPrivacy('alice')).revision, confirm: 'DELETE_SMART_MEMORY' });
    f.reopen(); await f.m.importSnapshot(old); await f.enable();
    assert.equal((await f.m.recallConversations({ owner: 'alice' })).rows.length, 0);
    f.advance(1); await f.remember(); assert.equal((await f.m.recallConversations({ owner: 'alice' })).rows.length, 1);
  } finally { f.close(); }
});
test('preference tombstones survive old snapshot restore while permitting a new explicit correction', async () => {
  const f = fixture(); try {
    await f.enable(); await f.m.editPreference('alice', { key: 'responseStyle', value: 'concise', revision: 1 });
    const old = f.m.exportSnapshot();
    await f.m.deletePreference('alice', { key: 'responseStyle', revision: 2, confirm: 'DELETE_PREFERENCE' });
    await f.m.importSnapshot(old); assert.equal((await f.m.getUserProfile('alice')).preferencesMap.responseStyle, undefined);
    f.advance(1); await f.m.editPreference('alice', { key: 'responseStyle', value: 'detailed', revision: 3 });
    assert.equal((await f.m.getUserProfile('alice')).preferencesMap.responseStyle, 'detailed');
  } finally { f.close(); }
});
test('retention purges expired content before recall without deleting another owner', async () => {
  const f = fixture(); try {
    await f.enable('alice', 1); await f.enable('bob', 30); await f.remember(); await f.remember('bob');
    f.advance(86400001);
    assert.equal((await f.m.recallConversations({ owner: 'alice' })).rows.length, 0);
    assert.equal((await f.m.recallConversations({ owner: 'bob' })).rows.length, 1);
  } finally { f.close(); }
});
test('concurrent write and deletion are serialized and cannot reintroduce erased data', async () => {
  const f = fixture(); try {
    await f.enable();
    await Promise.all([f.remember(), f.m.forgetOwner('alice', { revision: 1, confirm: 'DELETE_SMART_MEMORY' })]);
    assert.equal((await f.raw.recallConversations({ owner: 'alice' })).rows.length, 0);
  } finally { f.close(); }
});
test('failed durable policy save fails closed, without pretending successful opt-in', async () => {
  const f = fixture(); try {
    const m = governPersonalMemory(f.raw, { governance: { load: async () => null, save: async () => { throw new Error('DURABLE_UNAVAILABLE'); } } });
    await assert.rejects(m.setPrivacy('alice', { enabled: true, retentionDays: 30, revision: 0, confirm: 'UPDATE_MEMORY_CONSENT' }), /DURABLE_UNAVAILABLE/);
    assert.equal((await m.rememberConversation({ owner: 'alice', userMessage: 'hello' })).error, 'MEMORY_CONSENT_REQUIRED');
  } finally { f.close(); }
});
test('the independent Brain propagates opt-out to graph recall and recording instead of merely skipping one store', async () => {
  const { createFbtBrain } = await import('../server/fbtBrain.js');
  let seen, writes = 0;
  const brain = createFbtBrain({ memory: () => ({ getPrivacy: async () => ({ enabled: false }), rememberConversation: async () => { writes++; } }),
    graph: () => ({ run: async input => { seen = input; return { ok: true, answer: 'stateless reply' }; } }) });
  await brain.answer({ owner: 'alice', message: 'Explain risk', recordMemory: true, recallMemory: true });
  assert.equal(seen.recallMemory, false); assert.equal(seen.recordMemory, false); assert.equal(seen.recordTurnMemory, false);
  assert.equal(seen.brainMemory, ''); assert.equal(writes, 0);
});
test('explicit stateless anonymous answers do not touch governance or private memory', async () => {
  const { createFbtBrain } = await import('../server/fbtBrain.js');
  const brain = createFbtBrain({ memory: () => ({ getPrivacy: async () => { throw new Error('MUST_NOT_READ_PRIVATE_POLICY'); } }),
    graph: () => ({ run: async input => ({ ok: input.recordMemory === false && input.recallMemory === false, answer: 'public explanation' }) }) });
  const out = await brain.answer({ owner: 'ip:anonymous', message: 'What is volatility?', recallMemory: false, recordMemory: false });
  assert.equal(out.ok, true); assert.equal(out.memory.recalled, 0);
});
