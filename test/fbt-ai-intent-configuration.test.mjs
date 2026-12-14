import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, statSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'dotenv';
import express from 'express';
import { configureAiIntent } from '../scripts/configure-ai-intent.mjs';
import { checkAiIntent } from '../scripts/check-ai-intent.mjs';
import { AI_INTENT_SETTINGS, inspectAiIntentConfiguration } from '../server/aiIntentConfiguration.js';
import { createAiIntentReadinessHandler } from '../server/aiIntentReadiness.js';
import { broadcastEnabled, assertBroadcastAllowed } from '../src/lib/intent-ai/draftTransactionBridge.js';
const fixture = fn => {
  const cwd = mkdtempSync(join(tmpdir(), 'fbt-ai-intent-'));
  try { return fn(cwd); } finally { rmSync(cwd, { recursive: true, force: true }); }
};
const readyEnv = () => ({ ...AI_INTENT_SETTINGS, MISSION_CONTROL_SECRET: 'm'.repeat(64), AI_APPROVAL_SECRET: 'a'.repeat(64), CRON_SECRET: 'c'.repeat(64), FBT_BRAIN_DB: '/private/brain.db', MISSION_CONTROL_DB: '/private/tasks.db', INTENT_AI_DB: '/private/intent.db' });

test('profile is explicit, private, idempotent and preserves port, credentials and unrelated settings', () => fixture(cwd => {
  writeFileSync(join(cwd, '.env'), 'PORT=8787\nOPENMODEL_API_KEY=PRIVATE_EXISTING_KEY\nOTHER_SETTING=preserve\n');
  const first = configureAiIntent({ cwd, env: {}, apply: true });
  const raw = readFileSync(join(cwd, '.env'), 'utf8'), config = parse(raw);
  assert.equal(first.ok, true); assert.equal(statSync(join(cwd, '.env')).mode & 0o777, 0o600);
  assert.equal(config.PORT, '8787'); assert.equal(config.OPENMODEL_API_KEY, 'PRIVATE_EXISTING_KEY');
  assert.equal(config.OTHER_SETTING, 'preserve'); assert.equal(config.FBT_AI_PROVIDERS, 'internal');
  for (const key of ['AI_APPROVAL_SECRET', 'CRON_SECRET', 'MISSION_CONTROL_SECRET']) assert.match(config[key], /^[a-f0-9]{64}$/);
  const second = configureAiIntent({ cwd, env: {}, apply: true });
  assert.equal(second.ok, true); assert.deepEqual(parse(readFileSync(join(cwd, '.env'), 'utf8')), config);
  assert.doesNotMatch(JSON.stringify(first), /PRIVATE_EXISTING_KEY/);
  for (const key of ['AI_APPROVAL_SECRET', 'CRON_SECRET', 'MISSION_CONTROL_SECRET']) assert.ok(!JSON.stringify(first).includes(config[key]));
}));

test('check-only never creates a file and cannot manufacture readiness', () => fixture(cwd => {
  const result = configureAiIntent({ cwd, env: {} }); assert.equal(result.ok, false);
  assert.throws(() => readFileSync(join(cwd, '.env')), /ENOENT/);
}));

test('host override wins and unsafe host settings fail the check without exposing their value', () => fixture(cwd => {
  const result = configureAiIntent({ cwd, env: { VITE_INTENT_BROADCAST_ENABLED: 'PRIVATE_BAD_OVERRIDE' }, apply: true });
  assert.equal(result.ok, false);
  assert.equal(result.checks.find(c => c.id === 'VITE_INTENT_BROADCAST_ENABLED').ok, false);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_BAD_OVERRIDE/);
}));

test('short existing secrets fail before writing; a symlink is never followed', () => fixture(cwd => {
  const path = join(cwd, '.env'); writeFileSync(path, 'AI_APPROVAL_SECRET=short\n');
  assert.throws(() => configureAiIntent({ cwd, env: {}, apply: true }), /EXISTING_SECRET_TOO_SHORT:AI_APPROVAL_SECRET/);
  assert.equal(readFileSync(path, 'utf8'), 'AI_APPROVAL_SECRET=short\n');
  rmSync(path); writeFileSync(join(cwd, 'target'), 'unchanged'); symlinkSync(join(cwd, 'target'), path);
  assert.throws(() => configureAiIntent({ cwd, env: {}, apply: true }), /ENV_MUST_BE_REGULAR_FILE/);
  assert.equal(readFileSync(join(cwd, 'target'), 'utf8'), 'unchanged');
}));

test('host-provided strong secrets are neither copied to disk nor rotated', () => fixture(cwd => {
  const env = { MISSION_CONTROL_SECRET: 'HOST_MISSION_SECRET'.repeat(4), AI_APPROVAL_SECRET: 'HOST_APPROVAL_SECRET'.repeat(4), CRON_SECRET: 'HOST_CRON_SECRET'.repeat(4) };
  assert.equal(configureAiIntent({ cwd, env, apply: true }).ok, true);
  const raw = readFileSync(join(cwd, '.env'), 'utf8');
  assert.doesNotMatch(raw, /HOST_|SECRET=/);
}));

test('canonical Brain memory remains opt-in; model, legacy KV, host and evaluation limitations remain visible', () => {
  const r = inspectAiIntentConfiguration(readyEnv()); assert.equal(r.ok, true);
  assert.equal(r.dimensions.personalMemory.defaultOptIn, false);
  assert.equal(r.dimensions.legacyIntentMemory.state, 'sqlite-configured-runtime-check-required');
  assert.equal(r.dimensions.languageModels.neuralModelAvailable, false);
  assert.equal(r.dimensions.learning.livePredictiveSkillVerified, false);
  assert.equal(r.dimensions.research.independentHoldoutVerified, false);
  assert.equal(r.dimensions.financialExecution.walletAuthorizationGranted, false);
  assert.equal(r.productionVerified, false);
});

for (const conflict of [{ MISSION_CONTROL_UPSTREAM_URL: 'https://private.example' }, { PRODUCT_ARC_PROBE_SCOPE: 'private-scope' }, { VITE_OPENMODEL_API_KEY: 'private-secret' }]) {
  test(`local profile fails closed on conflicting config ${Object.keys(conflict)[0]}`, () => {
    const result = inspectAiIntentConfiguration({ ...readyEnv(), ...conflict });
    assert.equal(result.ok, false); assert.ok(!JSON.stringify(result).includes(Object.values(conflict)[0]));
  });
}

test('exact false, not a blank, disables actual broadcast code', () => {
  assert.equal(broadcastEnabled({ VITE_INTENT_BROADCAST_ENABLED: '' }), true);
  assert.equal(broadcastEnabled(AI_INTENT_SETTINGS), false);
  assert.equal(assertBroadcastAllowed({ env: AI_INTENT_SETTINGS, userOptIn: true }).ok, false);
});

test('doctor does not mistake configured paths for initialized databases', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'fbt-ai-doctor-'));
  try {
    configureAiIntent({ cwd, env: {}, apply: true });
    const result = await checkAiIntent({ cwd, env: {} });
    assert.equal(result.ok, false); assert.equal(result.brainStorageVerified, false);
    assert.equal(result.frontendBuildVerified, false); assert.equal(result.workerLivenessVerified, false);
    assert.ok(result.checks.some(c => c.code === 'DATABASE_NOT_INITIALIZED'));
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});

for (const healthy of [true, false]) {
  test(`passive readiness reports actual scheduler and never leaks workload (healthy=${healthy})`, async () => {
    const app = express();
    app.get('/api/ai/readiness', createAiIntentReadinessHandler({ env: readyEnv(),
      getControl: async () => ({ enabled: true, store: { durable: true }, runtime: { status: () => ({ running: true, schedulerActive: healthy, queue: ['PRIVATE_TASK'], lastError: healthy ? null : 'PRIVATE_ERROR' }) } }),
      legacyStatus: () => ({ durable: true }), memoryStatus: () => ({ durable: true }), surface: 'test' }));
    const server = app.listen(0, '0.0.0.0'); await new Promise(r => server.once('listening', r));
    try {
      const r = await fetch(`http://127.0.0.1:${server.address().port}/api/ai/readiness`), raw = await r.text(), body = JSON.parse(raw);
      assert.equal(r.status, healthy ? 200 : 503); assert.equal(body.localReady, healthy);
      assert.equal(r.headers.get('cache-control'), 'no-store');
      assert.equal(body.productionVerified, false); assert.equal(body.liveProvidersVerified, false);
      assert.doesNotMatch(raw, /PRIVATE_|\/private\/|mmmmmmmm|aaaaaaaa|cccccccc/);
    } finally { server.closeAllConnections(); await new Promise(r => server.close(r)); }
  });
}

test('direct provider execution cannot bypass the declared local-only fleet, even with a key', async () => {
  const savedFleet = process.env.FBT_AI_PROVIDERS, savedKey = process.env.OPENAI_API_KEY;
  const savedFetch = globalThis.fetch;
  try {
    process.env.FBT_AI_PROVIDERS = 'internal'; process.env.OPENAI_API_KEY = 'test-key-not-real';
    let calls = 0; globalThis.fetch = async () => { calls++; throw new Error('NO_NETWORK_ALLOWED'); };
    const { executeProviderChat, PROVIDER_CONFIGS } = await import('../server/aiGateway.js');
    for (const provider of Object.keys(PROVIDER_CONFIGS).filter(id => id !== 'internal')) {
      await assert.rejects(executeProviderChat(provider, { user: 'test' }), { reasonCode: 'NOT_IN_FLEET' });
    }
    assert.equal(calls, 0);
  } finally {
    if (savedFleet === undefined) delete process.env.FBT_AI_PROVIDERS; else process.env.FBT_AI_PROVIDERS = savedFleet;
    if (savedKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = savedKey;
    globalThis.fetch = savedFetch;
  }
});

test('a widened fleet is not described as local-only or neural-ready', () => {
  const result = inspectAiIntentConfiguration({ ...readyEnv(), FBT_AI_PROVIDERS: 'all' });
  assert.equal(result.ok, false);
  assert.equal(result.dimensions.languageModels.state, 'review-required');
  assert.equal(result.dimensions.languageModels.neuralModelAvailable, null);
  assert.equal(result.dimensions.languageModels.reason, 'LOCAL_PROFILE_NOT_ENFORCED');
});

test('passive readiness fails closed for missing controllers, disk errors and unsafe effective config', async () => {
  for (const scenario of ['missing-controller', 'disk-error', 'unsafe-config']) {
    const app = express(), env = readyEnv();
    if (scenario === 'unsafe-config') env.VITE_INTENT_BROADCAST_ENABLED = 'true';
    app.get('/ready', createAiIntentReadinessHandler({ env,
      getControl: async () => { if (scenario === 'missing-controller') throw new Error('PRIVATE_CONTROLLER_PATH');
        return { enabled: true, store: { durable: true }, runtime: { status: () => ({ running: true, schedulerActive: true }) } }; },
      memoryStatus: () => ({ durable: true, error: scenario === 'disk-error' ? 'PRIVATE_DISK_PATH' : null }) }));
    const server = app.listen(0, '0.0.0.0'); await new Promise(r => server.once('listening', r));
    try {
      const r = await fetch(`http://127.0.0.1:${server.address().port}/ready`), raw = await r.text();
      assert.equal(r.status, 503); assert.equal(JSON.parse(raw).localReady, false); assert.doesNotMatch(raw, /PRIVATE_/);
    } finally { server.closeAllConnections(); await new Promise(r => server.close(r)); }
  }
});
