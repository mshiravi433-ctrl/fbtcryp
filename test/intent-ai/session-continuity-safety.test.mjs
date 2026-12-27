import test from 'node:test';
import assert from 'node:assert/strict';
import { createIntentSession, saveIntentSession, getIntentSession, getOrCreateIntentSession,
  getSessionOperationalSlots, updateIntentSession, clearIntentSession } from '../../src/lib/intent-ai/os/intentSession.js';
import { rememberOperationalSlots, getOperationalSlots, resetSharedState } from '../../src/lib/intent-ai/os/sharedState.js';
import { resolveReferences } from '../../src/lib/intent-ai/os/intentUnderstandingEngine.js';
import { buildContext, clearContextCache } from '../../src/lib/intent-ai/os/contextEngine.js';
const cachedInputs = {
  walletState: { address: '0x' + '2'.repeat(40), connected: true, connectionStatus: 'CONNECTED', chainId: 1 },
  portfolioState: { holdings: [], freshness: 'FRESH' },
};

test('all Intent OS session readers expire at the TTL boundary, including reference resolution', () => {
  const original = Date.now;
  let now = 1_800_000_000_000;
  Date.now = () => now;
  try {
    const cid = 'continuity-boundary';
    const session = createIntentSession({ conversationId: cid, ttlMs: 100, entities: { token: 'ETH', amount: '1' }, pendingConfirmation: true });
    saveIntentSession(session);
    assert.equal(session.expiresAt, now + 100);
    assert.equal(resolveReferences('sell it', { sessionId: cid }).resolvedAsset, 'ETH');
    now += 100;
    assert.deepEqual(getSessionOperationalSlots(cid), {});
    assert.equal(resolveReferences('sell it', { sessionId: cid }).resolvedAsset, null);
    assert.notEqual(getIntentSession(cid), session);
    assert.equal(getIntentSession(cid).pendingConfirmation, false);
    assert.deepEqual(getIntentSession(cid).activeEntities, {});
    clearIntentSession(cid);
    saveIntentSession(session);
    assert.notEqual(getOrCreateIntentSession(cid), session);
  } finally { Date.now = original; clearIntentSession('continuity-boundary'); }
});
test('custom short TTL is retained on either update API, not silently extended to 30 minutes', () => {
  const original = Date.now;
  let now = 1_800_000_000_000;
  Date.now = () => now;
  try {
    const s = createIntentSession({ conversationId: 'custom-ttl', ttlMs: 200 }); saveIntentSession(s);
    now += 10;
    s.updateTurn({ intent: { type: 'BUY', entities: { token: 'ETH' } } });
    assert.equal(s.expiresAt, now + 200);
    now += 10;
    assert.equal(updateIntentSession('custom-ttl', { entities: { amount: '1' } }).expiresAt, now + 200);
    assert.equal(getSessionOperationalSlots('custom-ttl').token, 'ETH');
  } finally { Date.now = original; clearIntentSession('custom-ttl'); }
});
test('invalid or excessively long TTLs cannot make operational context permanent', () => {
  for (const ttlMs of [NaN, Infinity, -1, 0, 36000000]) {
    const s = createIntentSession({ ttlMs });
    assert.ok(s.expiresAt - s.updatedAt > 0);
    assert.ok(s.expiresAt - s.updatedAt <= 1800000);
  }
});
test('shared operational references cannot cross chats or survive expiration', () => {
  const original = Date.now;
  let now = 1_800_000_000_000;
  Date.now = () => now;
  resetSharedState();
  try {
    rememberOperationalSlots({ token: 'ETH', amount: '2' }, { conversationId: 'chat-a' });
    assert.equal(getOperationalSlots({ conversationId: 'chat-a' }).asset, 'ETH');
    assert.deepEqual(getOperationalSlots({ conversationId: 'chat-b' }), {});
    rememberOperationalSlots({ token: 'BTC' }, { conversationId: 'chat-b' });
    assert.equal(getOperationalSlots({ conversationId: 'chat-b' }).amount, undefined);
    now += 1800000;
    assert.deepEqual(getOperationalSlots({ conversationId: 'chat-b' }), {});
    assert.deepEqual(getOperationalSlots(), {});
  } finally { Date.now = original; resetSharedState(); }
});
test('context cache does not return another conversation or its operational asset', async () => {
  resetSharedState(); clearContextCache();
  try {
    rememberOperationalSlots({ token: 'ETH', amount: '2' }, { conversationId: 'cache-a' });
    const a = await buildContext({ ...cachedInputs, conversationId: 'cache-a', conversation: [{ role: 'user', content: 'ETH' }] });
    const b = await buildContext({ ...cachedInputs, conversationId: 'cache-b', conversation: [{ role: 'user', content: 'BTC' }] });
    assert.equal(a.operational.asset, 'ETH');
    assert.equal(b.conversationId, 'cache-b');
    assert.deepEqual(b.operational, {});
    assert.equal(b.conversation[0].content, 'BTC');
  } finally { resetSharedState(); clearContextCache(); }
});
test('same-chat cached market reads never freeze dialogue, locale, tools or workflow', async () => {
  clearContextCache(); resetSharedState();
  try {
    const common = { ...cachedInputs, conversationId: 'fresh-turn' };
    await buildContext({ ...common, locale: 'fa', conversation: [{ role: 'user', content: 'ETH?' }], currentWorkflow: { id: 'old' } });
    const services = { testReader: () => 'current' };
    const next = await buildContext({ ...common, locale: 'en', services,
      conversation: [{ role: 'user', content: 'actually BTC' }], memory: [{ id: 'new' }],
      selectedNetwork: 8453, currentTab: 'risk', currentWorkflow: null });
    assert.equal(next.cached, true);
    assert.equal(next.conversation[0].content, 'actually BTC');
    assert.equal(next.memory[0].id, 'new');
    assert.equal(next.services, services);
    assert.equal(next.locale, 'en');
    assert.equal(next.selectedNetwork, 8453);
    assert.equal(next.activeTab, 'risk');
    assert.equal(next.currentWorkflow, null);
  } finally { clearContextCache(); resetSharedState(); }
});
