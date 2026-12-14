import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import {
  centralAiRequest, routedChat, executeProviderChat, resetProviderHealth,
  getProviderHealth, getFleetSummary
} from '../server/aiGateway.js';
import { centralAiRuntime } from '../server/aiCentralRuntime.js';
import { explainSignal } from '../server/signalEngine.js';

const original = { ...process.env }, originalFetch = globalThis.fetch;
afterEach(() => {
  for (const key of Object.keys(process.env)) if (!(key in original)) delete process.env[key];
  Object.assign(process.env, original); globalThis.fetch = originalFetch; resetProviderHealth();
});
function enable() {
  Object.assign(process.env, { FBT_AI_PROVIDERS: 'groq', GROQ_API_KEY: 'gsk-fixture', GROQ_MODEL: 'unit-model' });
}
const reply = text => new Response(JSON.stringify({ choices: [{ message: { content: text } }], usage: { prompt_tokens: 5, completion_tokens: 4 } }));
const request = (user, extra = {}) => ({ user, system: 'Use supplied evidence only.', intelligence: 'balanced', ...extra });
const signalInput = (symbol, extra = {}) => ({ symbol, name: symbol, lang: 'fa', evidence: { price: 100, rsi: 42, macd: 1 }, confidence: 75, ...extra });
const explanation = { technical: 'مشاهدات فنی', market: 'بازار', onchain: 'اطلاعات کافی نیست', sentiment: '', conclusion: 'ریسک را لحاظ کنید', agree: true, disagree: false };

test('legacy routedChat and the central entry are the same execution coordinator', () => {
  assert.equal(routedChat, centralAiRequest);
  assert.equal(getFleetSummary().centralRuntime.schema, 'fbt.ai-central-runtime.v1');
});
test('a burst of 25 identical scoped requests uses one external inference and isolates returned objects', async () => {
  enable(); let calls = 0;
  globalThis.fetch = async () => { calls++; await delay(10); return reply('grounded answer'); };
  const opts = request('burst-test', { cacheScope: 'test:burst-owner', cacheTtlMs: 1000 });
  const results = await Promise.all(Array.from({ length: 25 }, () => routedChat(opts)));
  assert.equal(calls, 1); assert.equal(results[0].engine, 'external-model');
  assert.equal(results[1].centralExecution.source, 'inflight');
  results[0].failoverTrail.push('mutated'); assert.deepEqual(results[1].failoverTrail, []);
  assert.equal((await routedChat(opts)).centralExecution.source, 'cache'); assert.equal(calls, 1);
});
test('trusted owner, evidence and live key rotation invalidate private response reuse', async () => {
  enable(); let calls = 0; globalThis.fetch = async () => reply(String(++calls));
  const opts = request('privacy-test evidence=1', { cacheScope: 'test:owner-a', cacheTtlMs: 1000 });
  await routedChat(opts); await routedChat({ ...opts, cacheScope: 'test:owner-b' });
  await routedChat({ ...opts, user: 'privacy-test evidence=2' });
  process.env.GROQ_API_KEY = 'gsk-fixture-rotated'; await routedChat(opts);
  assert.equal(calls, 4);
});
test('all direct provider calls obey shared concurrency bounds, not only routed chat', async () => {
  enable(); Object.assign(process.env, { AI_CENTRAL_CONCURRENCY: '2', AI_CENTRAL_PROVIDER_CONCURRENCY: '1', AI_CENTRAL_QUEUE_WAIT_MS: '1000' });
  let current = 0, peak = 0;
  globalThis.fetch = async () => { current++; peak = Math.max(peak, current); await delay(8); current--; return reply('answer'); };
  await Promise.all(Array.from({ length: 8 }, (_, i) => executeProviderChat('groq', request(`direct-${i}`))));
  assert.equal(peak, 1); assert.equal(centralAiRuntime.status().active, 0);
});
test('overload falls back without damaging provider health or walking every seat', async () => {
  enable(); Object.assign(process.env, { AI_CENTRAL_CONCURRENCY: '1', AI_CENTRAL_QUEUE_LIMIT: '1', AI_CENTRAL_QUEUE_WAIT_MS: '10' });
  let release, calls = 0;
  globalThis.fetch = async () => { calls++; await new Promise(resolve => { release = resolve; }); return reply('answer'); };
  const busy = executeProviderChat('groq', request('occupy'));
  await delay(0);
  const fallback = await routedChat(request('overload'));
  assert.equal(fallback.degraded, true); assert.equal(fallback.degradedReason, 'AI_BUSY');
  assert.equal(calls, 1); assert.equal(getProviderHealth().groq?.lastError ?? null, null);
  release(); await busy;
});
test('routing shares the per-turn call cap across provider/model failover', async () => {
  enable(); process.env.AI_MAX_PROVIDER_CALLS = '1'; let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('{}', { status: 404 }); };
  const result = await routedChat(request('turn-cap'));
  assert.equal(result.degraded, true); assert.equal(calls, 1);
});
test('aborted and oversized requests cause no new provider work', async () => {
  enable(); let calls = 0; globalThis.fetch = async () => { calls++; return reply('no'); };
  const ctrl = new AbortController(); ctrl.abort();
  await assert.rejects(routedChat(request('cancel', { signal: ctrl.signal })), /ABORTED/);
  await assert.rejects(executeProviderChat('groq', request('x'.repeat(64001))), /AI_INPUT_TOO_LARGE/);
  assert.equal(calls, 0);
});
test('invalid JSON is never reused as a successful cached structured answer', async () => {
  enable(); let calls = 0; globalThis.fetch = async () => { calls++; return reply('not-json'); };
  const opts = request('invalid-json', { json: true, cacheScope: 'test:json-owner', cacheTtlMs: 1000 });
  await routedChat(opts); await routedChat(opts); assert.equal(calls, 2);
});
test('signal bursts share one task-routed explanation, with no fabricated consensus or provider identity', async () => {
  enable(); let calls = 0;
  globalThis.fetch = async () => { calls++; await delay(5); return reply(JSON.stringify({ ...explanation, provider: 'forged', model: 'forged' })); };
  const values = await Promise.all(Array.from({ length: 20 }, () => explainSignal(signalInput('BURST-SIGNAL'))));
  assert.equal(calls, 1); assert.equal(values[0].source, 'ai');
  assert.equal(values[0].agreement, null); assert.equal(values[0].confidence, 75);
  assert.equal(values[0].aiMeta.independentConsensus, false);
  assert.deepEqual(values[0].aiMeta.providers, ['groq']); assert.deepEqual(values[0].aiMeta.models, ['unit-model']);
  assert.equal((await explainSignal(signalInput('BURST-SIGNAL'))).cached, true); assert.equal(calls, 1);
});
test('changed signal evidence or classification cannot reuse the same-symbol explanation', async () => {
  enable(); let calls = 0; globalThis.fetch = async () => { calls++; return reply(JSON.stringify(explanation)); };
  await explainSignal(signalInput('EVIDENCE-SIGNAL'));
  await explainSignal(signalInput('EVIDENCE-SIGNAL', { evidence: { price: 101, rsi: 42, macd: 1 } }));
  await explainSignal(signalInput('EVIDENCE-SIGNAL', { classification: 'SELL' }));
  assert.equal(calls, 3);
});
test('portfolio aggregate signal context is never put in a shared public cache', async () => {
  enable(); let calls = 0; globalThis.fetch = async () => { calls++; return reply(JSON.stringify(explanation)); };
  const input = signalInput('PRIVATE-SIGNAL', { evidence: { price: 100, rsi: 42, macd: 1, portfolioExposure: 20 } });
  await explainSignal(input); await explainSignal(input); assert.equal(calls, 2);
});
test('failed/local signal explanations do not poison a subsequent successful request', async () => {
  enable(); let calls = 0;
  globalThis.fetch = async () => { calls++; return calls === 1 ? new Response('{}', { status: 402 }) : reply(JSON.stringify(explanation)); };
  const input = signalInput('RETRY-SIGNAL');
  assert.equal((await explainSignal(input)).source, 'local');
  assert.equal((await explainSignal(input)).source, 'ai'); assert.equal(calls, 2);
});

test('a saturated provider is bypassed for another eligible provider with free capacity', async () => {
  enable(); Object.assign(process.env, { FBT_AI_PROVIDERS: 'groq,openai', OPENAI_API_KEY: 'sk-fixture',
    OPENAI_MODEL: 'unit-model', AI_CENTRAL_CONCURRENCY: '2', AI_CENTRAL_PROVIDER_CONCURRENCY: '1' });
  let release; const seen = [];
  globalThis.fetch = async url => {
    seen.push(url);
    if (url.includes('groq')) await new Promise(resolve => { release = resolve; });
    return reply('answer');
  };
  const active = executeProviderChat('groq', request('saturate-groq')); await delay(0);
  const result = await routedChat(request('spare-seat', { preferredProvider: 'groq' }));
  assert.equal(result.provider, 'openai'); assert.equal(result.failoverTrail[0].reasonCode, 'AI_PROVIDER_BUSY');
  assert.equal(seen.length, 2); release(); await active;
});
test('signal evidence rejects nested raw/private data under an allowed field', async () => {
  const { sanitizeEvidence } = await import('../server/signalEngine.js');
  const safe = sanitizeEvidence({ price: { wallet: 'private' }, rsi: [1, 2], bollinger: { upper: 120, middle: 100, lower: 80, secret: 'hidden' } });
  assert.deepEqual(safe, { bollinger: { upper: 120, middle: 100, lower: 80 } });
});

test('the central turn deadline cancels inference and returns an honest non-cacheable fallback', async () => {
  enable(); process.env.AI_CENTRAL_DEADLINE_MS = '10'; let calls = 0;
  globalThis.fetch = async (_url, { signal }) => {
    calls++;
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('deadline')), { once: true }));
  };
  const opts = request('short-deadline', { cacheScope: 'test:deadline-owner', cacheTtlMs: 1000 });
  const result = await routedChat(opts);
  assert.equal(result.provider, 'internal'); assert.equal(result.degradedReason, 'AI_DEADLINE');
  await routedChat(opts); assert.equal(calls, 2); assert.equal(centralAiRuntime.status().active, 0);
});

test('direct callers cannot request an unbounded output allocation', async () => {
  enable(); let requested;
  globalThis.fetch = async (_url, opts) => { requested = JSON.parse(opts.body).max_tokens; return reply('bounded'); };
  await executeProviderChat('groq', request('output-bound', { maxTokens: 1e9 }));
  assert.equal(requested, 8192);
});
