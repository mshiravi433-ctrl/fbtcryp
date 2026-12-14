import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  isVerifiedFreeResponsesModel, prepareOpenModelModels, openModelCandidates,
  coolDownOpenModel, resetOpenModelModelsForTests, OPENMODEL_CATALOG_URL
} from '../server/openmodelModels.js';
import { callOpenModelResponses } from '../server/openmodelResponses.js';
import { executeProviderChat, routedChat, resetProviderHealth, getModelCandidates, beginAiTurnBudget } from '../server/aiGateway.js';

const initialEnv = { ...process.env }, initialFetch = globalThis.fetch;
afterEach(() => {
  for (const key of Object.keys(process.env)) if (!(key in initialEnv)) delete process.env[key];
  Object.assign(process.env, initialEnv); globalThis.fetch = initialFetch;
  resetOpenModelModelsForTests(); resetProviderHealth();
});
const auto = { OPENMODEL_MODEL: 'auto' };
const free = key => ({ key, public_api_available: true, supported_protocols: ['responses'],
  prices: { input_cost_per_token: 0, output_cost_per_token: 0 } });
const catalog = (rows, page = 1, totalPages = 1) => new Response(JSON.stringify({ success: true,
  meta: { pagination: { page, totalPages } }, data: rows }));
const completion = () => new Response(JSON.stringify({ status: 'completed', output: [
  { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'ok' }] }
] }));
const enable = () => Object.assign(process.env, { FBT_AI_PROVIDERS: 'openmodel', OPENMODEL_API_KEY: 'om-fixture', OPENMODEL_MODEL: 'auto' });
const options = { env: auto, now: 1000 };

test('only explicit numeric zero prices + public Responses support qualify', () => {
  assert.equal(isVerifiedFreeResponsesModel(free('a')), true);
  for (const row of [
    { ...free('a'), public_api_available: false }, { ...free('a'), supported_protocols: ['messages'] },
    { ...free('a'), prices: {} }, { ...free('a'), key: '' },
    ...[null, '0', -1, 0.000001].map(input_cost_per_token => ({ ...free('a'), prices: { input_cost_per_token, output_cost_per_token: 0 } })),
    { ...free('a'), prices: { input_cost_per_token: 1, output_cost_per_token: 1, offers: [{ multiplier: 0 }] } },
    { ...free('a'), prices: { ...free('a').prices, tiered_pricing: [{ input_cost_per_token: 0.1 }] } },
    { ...free('a'), prices: { ...free('a').prices, output_cost_per_reasoning_token: 0.1 } },
    { ...free('a'), prices: { ...free('a').prices, cache_read_input_token_cost: 'unknown' } }
  ]) assert.equal(isVerifiedFreeResponsesModel(row), false);
});
test('discovery reads all pages, de-duplicates, filters paid/unsupported and sends no key', async () => {
  const seen = [];
  await prepareOpenModelModels({ now: () => 1000, fetchImpl: async (url, opts) => {
    seen.push(url); assert.equal(opts.headers, undefined);
    return url.endsWith('page=1') ? catalog([free('a'), { ...free('paid'), prices: { input_cost_per_token: 1, output_cost_per_token: 2 } }], 1, 2)
      : catalog([free('b'), free('a'), { ...free('no'), supported_protocols: ['messages'] }], 2, 2);
  } });
  assert.deepEqual(seen, [`${OPENMODEL_CATALOG_URL}?page=1`, `${OPENMODEL_CATALOG_URL}?page=2`]);
  assert.deepEqual(openModelCandidates(null, options), ['a', 'b']);
});
test('round robin advances per inference selection, not diagnostics', async () => {
  await prepareOpenModelModels({ now: () => 1000, fetchImpl: async () => catalog(['a', 'b', 'c'].map(free)) });
  assert.deepEqual(openModelCandidates(null, options), ['a', 'b', 'c']);
  assert.deepEqual(openModelCandidates(null, options), ['a', 'b', 'c']);
  assert.deepEqual(openModelCandidates(null, { ...options, advance: true }), ['a', 'b', 'c']);
  assert.deepEqual(openModelCandidates(null, { ...options, advance: true }), ['b', 'c', 'a']);
  assert.deepEqual(openModelCandidates(null, { ...options, advance: true }), ['c', 'a', 'b']);
});
test('cooldown skips exhausted model until expiry; auto never allows unverified explicit id', async () => {
  await prepareOpenModelModels({ now: () => 1000, fetchImpl: async () => catalog([free('a'), free('b')]) });
  coolDownOpenModel('a', 10, 1000);
  assert.deepEqual(openModelCandidates(null, options), ['b']);
  assert.deepEqual(openModelCandidates('paid', options), []);
  assert.deepEqual(openModelCandidates('a', options), []);
  assert.deepEqual(openModelCandidates(null, { ...options, now: 11001 }), ['a', 'b']);
});
test('optional allowlist narrows verified pool; attempts are capped at three', async () => {
  await prepareOpenModelModels({ now: () => 1000, fetchImpl: async () => catalog(['a', 'b', 'c', 'd'].map(free)) });
  assert.equal(openModelCandidates(null, options).length, 3);
  assert.deepEqual(openModelCandidates(null, { ...options, env: { ...auto, OPENMODEL_MODELS: 'b,paid' } }), ['b']);
  assert.equal(openModelCandidates(null, { ...options, env: { ...auto, OPENMODEL_MODEL_ATTEMPTS: '999' } }).length, 3);
  assert.equal(openModelCandidates(null, { ...options, env: { ...auto, OPENMODEL_MODEL_ATTEMPTS: '1' } }).length, 1);
});
test('catalog is cached, single-flight and never serves stale free-price evidence', async () => {
  let calls = 0, clock = 1000;
  const fetchImpl = async () => { calls++; return catalog([free('a')]); };
  await Promise.all([prepareOpenModelModels({ now: () => clock, fetchImpl }), prepareOpenModelModels({ now: () => clock, fetchImpl })]);
  await prepareOpenModelModels({ now: () => clock, fetchImpl });
  assert.equal(calls, 1);
  clock += 60001;
  assert.deepEqual(openModelCandidates(null, { ...options, now: clock }), []);
  await assert.rejects(prepareOpenModelModels({ now: () => clock, fetchImpl: async () => { throw new Error('private upstream'); } }), /CATALOG_UNAVAILABLE/);
  assert.deepEqual(openModelCandidates(null, { ...options, now: clock }), []);
  await assert.rejects(prepareOpenModelModels({ now: () => clock, fetchImpl }), /CATALOG_UNAVAILABLE/);
  assert.equal(calls, 1);
});
test('bad/partial pagination fails closed instead of using a partial pool', async () => {
  await assert.rejects(prepareOpenModelModels({ fetchImpl: async url => url.endsWith('page=1')
    ? catalog([free('a')], 1, 2) : new Response('secret body', { status: 500 }) }), /CATALOG_UNAVAILABLE/);
  assert.deepEqual(openModelCandidates(null, { env: auto }), []);
});
test('generic, account and billing quota never masquerade as model quota', async () => {
  for (const [status, error, expected] of [
    [429, { code: 'model_quota_exceeded' }, true],
    [429, { code: 'rate_limit_exceeded', scope: 'model' }, true],
    [429, { code: 'rate_limit_exceeded' }, false],
    [429, { code: 'model_quota_exceeded', scope: 'account' }, false],
    [429, { code: 'insufficient_quota' }, false],
    [402, { code: 'model_quota_exceeded' }, false]
  ]) {
    await assert.rejects(callOpenModelResponses({ apiKey: 'fixture', model: 'a', fetchImpl: async () =>
      new Response(JSON.stringify({ error }), { status, headers: { 'retry-after': '10' } })
    }), err => Boolean(err.modelQuota) === expected && err.status === status && !err.message.includes(error.code));
  }
});
test('gateway rotates across successful requests; diagnostic reads cannot move cursor', async () => {
  enable(); const seen = [];
  globalThis.fetch = async (url, opts) => {
    if (url.startsWith(OPENMODEL_CATALOG_URL)) return catalog([free('a'), free('b')]);
    seen.push(JSON.parse(opts.body).model); return completion();
  };
  await executeProviderChat('openmodel', { user: 'hi' });
  getModelCandidates('openmodel'); getModelCandidates('openmodel');
  await executeProviderChat('openmodel', { user: 'hi' });
  await executeProviderChat('openmodel', { user: 'hi' });
  assert.deepEqual(seen, ['a', 'b', 'a']);
});
test('model quota immediately switches to next model and cools down only that id', async () => {
  enable(); const seen = [];
  globalThis.fetch = async (url, opts) => {
    if (url.startsWith(OPENMODEL_CATALOG_URL)) return catalog([free('a'), free('b')]);
    const model = JSON.parse(opts.body).model; seen.push(model);
    return model === 'a' ? new Response(JSON.stringify({ error: { code: 'model_quota_exceeded' } }), { status: 429 }) : completion();
  };
  const result = await executeProviderChat('openmodel', { user: 'hi', budget: beginAiTurnBudget() });
  assert.equal(result.model, 'b'); assert.deepEqual(seen, ['a', 'b']);
  assert.equal(result.attempts[0].reasonCode, 'MODEL_QUOTA');
  assert.deepEqual(getModelCandidates('openmodel'), ['b']);
});
test('no free model means zero inference, not a silently paid fallback', async () => {
  enable(); let inference = 0;
  globalThis.fetch = async url => {
    if (url.startsWith(OPENMODEL_CATALOG_URL)) return catalog([{ ...free('paid'), prices: { input_cost_per_token: 1, output_cost_per_token: 1 } }]);
    inference++; return completion();
  };
  const result = await routedChat({ user: 'hi', intelligence: 'balanced' });
  assert.equal(result.provider, 'internal'); assert.equal(inference, 0);
});
test('unknown/global 429 stops immediately and uses another provider/rules', async () => {
  enable(); let inference = 0;
  globalThis.fetch = async url => {
    if (url.startsWith(OPENMODEL_CATALOG_URL)) return catalog([free('a'), free('b')]);
    inference++; return new Response('{}', { status: 429 });
  };
  assert.equal((await routedChat({ user: 'hi', intelligence: 'balanced' })).provider, 'internal');
  assert.equal(inference, 1);
});
test('bounded attempts and the existing per-turn ledger still apply in auto mode', async () => {
  enable(); let inference = 0;
  globalThis.fetch = async url => {
    if (url.startsWith(OPENMODEL_CATALOG_URL)) return catalog(['a', 'b', 'c', 'd'].map(free));
    inference++; return new Response(JSON.stringify({ error: { code: 'model_quota_exceeded' } }), { status: 429 });
  };
  await assert.rejects(executeProviderChat('openmodel', { user: 'hi', budget: beginAiTurnBudget() }));
  assert.ok(inference <= 3); assert.ok(inference > 0);
});

test('a one-call turn budget prevents a second model request after quota', async () => {
  enable(); process.env.AI_MAX_PROVIDER_CALLS = '1'; let inference = 0;
  globalThis.fetch = async url => {
    if (url.startsWith(OPENMODEL_CATALOG_URL)) return catalog([free('a'), free('b')]);
    inference++; return new Response(JSON.stringify({ error: { code: 'model_quota_exceeded' } }), { status: 429 });
  };
  await assert.rejects(executeProviderChat('openmodel', { user: 'hi', budget: beginAiTurnBudget() }));
  assert.equal(inference, 1);
});
