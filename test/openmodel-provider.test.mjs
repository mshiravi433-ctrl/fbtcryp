import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { callOpenModelResponses, OPENMODEL_RESPONSES_URL } from '../server/openmodelResponses.js';
import {
  PROVIDER_CONFIGS, getModelCandidates, isProviderConfigured, executeProviderChat,
  getPreferredProvidersForTask, resetProviderHealth, routedChat
} from '../server/aiGateway.js';
import { DEFAULT_PROVIDER_FLEET, resolveProviderFleet } from '../server/aiProviderFleet.js';
import { probeTargetFor } from '../server/aiFleetProbe.js';

const originalEnv = { ...process.env };
const originalFetch = globalThis.fetch;
afterEach(() => {
  for (const name of Object.keys(process.env)) if (!(name in originalEnv)) delete process.env[name];
  Object.assign(process.env, originalEnv);
  globalThis.fetch = originalFetch;
  resetProviderHealth();
});
const answer = (extra = {}) => ({
  status: 'completed', output: [
    { type: 'reasoning', summary: [{ text: 'not the answer' }] },
    { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'سلام' }] }
  ], usage: { input_tokens: 12, output_tokens: 3 }, ...extra
});
const args = { apiKey: 'om-test-only', model: 'operator-selected-model', system: 'Be brief', user: 'Hello', env: {} };
const mock = (body = answer(), status = 200) => async () => new Response(JSON.stringify(body), { status });
function enable() {
  process.env.FBT_AI_PROVIDERS = 'openmodel';
  process.env.OPENMODEL_API_KEY = 'om-test-only';
  process.env.OPENMODEL_MODEL = 'operator-selected-model';
}

test('OpenModel is excluded from the default fleet; key alone cannot activate it', async () => {
  delete process.env.FBT_AI_PROVIDERS;
  process.env.OPENMODEL_API_KEY = 'om-test-only';
  process.env.OPENMODEL_MODEL = 'operator-selected-model';
  assert.ok(!DEFAULT_PROVIDER_FLEET.includes('openmodel'));
  assert.equal(isProviderConfigured('openmodel'), false);
  await assert.rejects(executeProviderChat('openmodel', { user: 'Hi' }), /NOT_IN_FLEET/);
});
test('requires key, model and fleet opt-in; aliases resolve without widening defaults', () => {
  enable();
  assert.equal(isProviderConfigured('openmodel'), true);
  assert.deepEqual(resolveProviderFleet('open-model').providers, ['openmodel']);
  delete process.env.OPENMODEL_MODEL;
  assert.equal(isProviderConfigured('openmodel'), false);
  process.env.OPENMODEL_MODEL = 'operator-selected-model';
  delete process.env.OPENMODEL_API_KEY;
  assert.equal(isProviderConfigured('openmodel'), false);
});
test('there is no guessed model, flagship injection or cross-model retry ladder', () => {
  delete process.env.OPENMODEL_MODEL;
  assert.deepEqual(getModelCandidates('openmodel'), []);
  enable();
  assert.deepEqual(getModelCandidates('openmodel', null, { mode: 'max' }), ['operator-selected-model']);
  assert.deepEqual(getModelCandidates('openmodel', 'explicit'), ['explicit']);
  assert.equal(PROVIDER_CONFIGS.openmodel.type, 'openai-responses');
});
test('all task/mode routes include optional backup before internal, only when configured', () => {
  enable();
  for (const task of ['general', 'market', 'research', 'reasoning', 'risk', 'fast', 'classification']) {
    for (const intelligence of ['max', 'balanced', 'swift']) {
      const route = getPreferredProvidersForTask(task, { configuredOnly: true, intelligence });
      assert.deepEqual(route, ['openmodel', 'internal']);
    }
  }
});
test('Responses request shape, storage disabled, JSON mapping, output-only parsing', async () => {
  let seen;
  const result = await callOpenModelResponses({ ...args, json: true, maxTokens: 5000,
    fetchImpl: async (url, options) => { seen = { url, ...options }; return new Response(JSON.stringify(answer())); }
  });
  assert.equal(seen.url, OPENMODEL_RESPONSES_URL);
  assert.equal(seen.headers.Authorization, 'Bearer om-test-only');
  const body = JSON.parse(seen.body);
  assert.deepEqual(body, {
    model: args.model, instructions: 'Be brief', input: 'Hello', stream: false, store: false,
    max_output_tokens: 800, text: { format: { type: 'json_object' } }
  });
  assert.equal(result.text, 'سلام');
  assert.deepEqual(result.usage, { input_tokens: 12, output_tokens: 3 });
});
test('token cap accepts a lower operator limit and rejects unsafe config values', async () => {
  for (const [cap, wanted] of [['50', 50], ['99999', 4096], ['bad', 800], ['-1', 800]]) {
    await callOpenModelResponses({ ...args, maxTokens: 99999, env: { OPENMODEL_MAX_OUTPUT_TOKENS: cap },
      fetchImpl: async (_url, opts) => { assert.equal(JSON.parse(opts.body).max_output_tokens, wanted); return new Response(JSON.stringify(answer())); }
    });
  }
});
test('401/402/429/500 failures preserve HTTP status, never echo sensitive upstream content or retry', async () => {
  for (const status of [400, 401, 402, 429, 500]) {
    let calls = 0;
    await assert.rejects(callOpenModelResponses({ ...args, fetchImpl: async () => {
      calls++; return new Response('secret echoed here', { status });
    } }), err => err.status === status && !err.message.includes('secret'));
    assert.equal(calls, 1);
  }
});
test('incomplete, failed, empty and refused results are not reported as success', async () => {
  for (const body of [answer({ status: 'incomplete' }), answer({ error: { message: 'bad' } }),
    answer({ output: [] }), answer({ output: [{ type: 'message', role: 'assistant', content: [{ type: 'refusal', refusal: 'No' }] }] })]) {
    await assert.rejects(callOpenModelResponses({ ...args, fetchImpl: mock(body) }));
  }
});
test('timeout aborts the fetch with one attempt', async () => {
  let calls = 0;
  const fetchImpl = async (_url, { signal }) => {
    calls++;
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
  };
  await assert.rejects(callOpenModelResponses({ ...args, timeout: 10, fetchImpl }), err => err.code === 'AI_PROVIDER_TIMEOUT');
  assert.equal(calls, 1);
});
test('already aborted caller signals prevent new provider work', async () => {
  const ctrl = new AbortController(); ctrl.abort();
  await assert.rejects(callOpenModelResponses({ ...args, signal: ctrl.signal, fetchImpl: async (_url, { signal }) => {
    assert.fail('already aborted input must not start a fetch');
  } }), err => err.code === 'ABORTED');
});
test('gateway transport produces normalized usage and only one HTTP request', async () => {
  enable(); let calls = 0;
  globalThis.fetch = async (url, opts) => {
    assert.equal(url, OPENMODEL_RESPONSES_URL);
    assert.equal(JSON.parse(opts.body).model, 'operator-selected-model');
    calls++; return new Response(JSON.stringify(answer()));
  };
  const result = await executeProviderChat('openmodel', { user: 'Hi', withUsage: true });
  assert.equal(result.ok, true);
  assert.equal(result.text, 'سلام');
  assert.deepEqual(result.usage, { inputTokens: 12, outputTokens: 3, totalTokens: 15 });
  assert.equal(calls, 1);
});
test('missing model fails before network; prompt secrets are blocked before network', async () => {
  enable(); globalThis.fetch = async () => { throw new Error('unexpected network'); };
  delete process.env.OPENMODEL_MODEL;
  await assert.rejects(executeProviderChat('openmodel', { user: 'Hi' }), /OPENMODEL_MODEL_REQUIRED/);
  process.env.OPENMODEL_MODEL = 'operator-selected-model';
  await assert.rejects(executeProviderChat('openmodel', { user: 'private key: 0x' + 'a'.repeat(64) }));
});
test('provider failure falls back to internal without walking other paid models', async () => {
  enable(); let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('{}', { status: 402 }); };
  const result = await routedChat({ user: 'Hello', intelligence: 'balanced' });
  assert.equal(result.provider, 'internal');
  assert.equal(calls, 1);
});
test('cheap auth probe uses authenticated models endpoint, not inference', () => {
  const target = probeTargetFor('openmodel');
  assert.equal(target.url, 'https://api.openmodel.ai/v1/models');
  assert.equal(target.auth, 'bearer');
});

test('malformed upstream JSON cannot leak its body through error messages', async () => {
  await assert.rejects(callOpenModelResponses({ ...args,
    fetchImpl: async () => new Response('om-sensitive-body-do-not-log')
  }), err => err.message === 'OPENMODEL_INVALID_JSON_RESPONSE');
});
test('caller can abort an in-flight request', async () => {
  const ctrl = new AbortController();
  const pending = callOpenModelResponses({ ...args, signal: ctrl.signal,
    fetchImpl: async (_url, { signal }) => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(new Error('caller-aborted')), { once: true });
    })
  });
  ctrl.abort();
  await assert.rejects(pending, err => err.code === 'ABORTED');
});
