/**
 * PHASE 2 — AI BRAIN 2.0 · PROBE
 * ===========================================================================
 * The Phase 0 audit said this phase is "proof, not building": all ten
 * capabilities exist as modules and unit tests. What did not exist is a single
 * place that proves them against a *running* server, and that refuses to let
 * the report overstate what the deployment can do.
 *
 * So this probe attacks two things:
 *
 *   A. THE MODULE — brainCapabilityReport() answers every one of the ten, and
 *      each verdict is derived from evidence, not asserted.
 *   B. THE HONESTY — which is the part that actually matters. A status endpoint
 *      is the easiest place in a codebase to lie, because nobody diffs it
 *      against reality. Every rule below is one of the ways this report could
 *      lie, and each has an assertion:
 *
 *        · no keys        → nothing is AVAILABLE that needs a key
 *        · one key        → consensus/failover/collaboration are DEGRADED,
 *                           never AVAILABLE (a debate needs two seats)
 *        · quota spent    → COST_CONTROL is BLOCKED and says so
 *        · no decisions   → LEARNING is EMPTY (a cold honest zero), not
 *                           AVAILABLE-with-a-fabricated-number
 *        · an IP owner    → MEMORY is not AVAILABLE
 *        · no provider    → the budget numbers are null, never 0 (0 used/0
 *                           limit reads as "spent", the opposite of the truth)
 *
 *   C. THE SURFACE — the route answers 200 with reasons when the deployment is
 *      cold, 404-that-names-the-ten for an unknown capability, and never
 *      mentions a secret.
 *
 * Runs with no network, no API key and no running server: the HTTP section
 * starts the real app in-process on a random port, so "it works on my machine"
 * is not an assumption in the test.
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  brainCapabilityReport,
  BRAIN_CAPABILITIES,
  BRAIN_SCHEMA
} from '../server/ai/brainCapabilities.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0;
let fail = 0;
const failures = [];

function check(name, fn) {
  try {
    const r = fn();
    if (r instanceof Promise) throw new Error('use awaitCheck for async assertions');
    pass += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    fail += 1;
    failures.push({ name, message: err.message });
    console.log(`  ✗ ${name}`);
    console.log(`      ${String(err.message).split('\n')[0].slice(0, 200)}`);
  }
}

async function awaitCheck(name, fn) {
  try {
    await fn();
    pass += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    fail += 1;
    failures.push({ name, message: err.message });
    console.log(`  ✗ ${name}`);
    console.log(`      ${String(err.message).split('\n')[0].slice(0, 200)}`);
  }
}

/* ─── Fake dependencies: a deployment is defined by its keys, so the probe
       builds deployments rather than hoping the sandbox has the right env. ── */

function fakeGateway({ configured = [], healthy = [], verdicts = {} } = {}) {
  const providers = [
    { id: 'internal', configured: true, verdict: 'HEALTHY', inFleet: false },
    ...configured.map((id) => ({
      id,
      configured: true,
      verdict: verdicts[id] || (healthy.includes(id) ? 'HEALTHY' : 'UNTESTED'),
      inFleet: true
    }))
  ];
  return {
    getFleetSummary: () => ({
      total: providers.length,
      configured: configured.length,
      healthy: healthy.length,
      failing: 0,
      untested: configured.length - healthy.length,
      servingFrom: healthy.length ? healthy : ['internal-rules'],
      fleet: { providers: configured }
    }),
    getProviderHealth: () => ({}),
    getAvailableProviders: () => providers,
    getActiveProviderIds: () => configured
  };
}

function fakeQuota({ left = 100, limit = 500, used = 400, providers = 2 } = {}) {
  return {
    readQuotaForFleet: async () => ({
      schema: 'fbt.ai-quota-budget.v1',
      day: '2026-12-02',
      durable: true,
      providers: Array.from({ length: providers }, (_, i) => ({
        providerId: `p${i}`, used: 0, limit: limit / Math.max(1, providers), left: left / Math.max(1, providers)
      })),
      used,
      limit,
      left,
      tightest: { providerId: 'p0' }
    }),
    /* Mirrors the real signature: provider IDs in, {exhausted} out. */
    quotaExhausted: async () => ({ exhausted: left <= 0 }),
    turnsRemaining: (fleet) => Math.floor(Number(fleet?.left || 0) / 5)
  };
}

function fakeLearning({ decisions = 0, resolved = 0 } = {}) {
  return {
    decisionStats: async () => (decisions
      ? { total: decisions, resolved, pending: decisions - resolved, accuracy: 0.71 }
      : { total: 0, resolved: 0, pending: 0, accuracy: null }),
    getLearningInsights: async () => ({ accuracy: decisions ? 0.71 : null })
  };
}

const baseDeps = (over = {}) => ({
  gateway: fakeGateway({ configured: ['openrouterfree'], healthy: ['openrouterfree'] }),
  quotaMod: fakeQuota(),
  learningMod: fakeLearning(),
  ...over
});

console.log('\n§P2-A · the report answers all ten capabilities');
{
  await awaitCheck('a report is returned for the ten Phase-2 capabilities', async () => {
    const r = await brainCapabilityReport({ owner: 'dev:probe', deps: baseDeps() });
    assert.equal(r.schema, BRAIN_SCHEMA);
    assert.equal(r.phase, 'PHASE_2_AI_BRAIN_2');
    assert.equal(Object.keys(r.capabilities).length, BRAIN_CAPABILITIES.length);
    for (const id of BRAIN_CAPABILITIES) assert.ok(r.capabilities[id], `missing ${id}`);
  });

  await awaitCheck('every capability carries a status, a detail and an evidence object', async () => {
    const r = await brainCapabilityReport({ owner: 'dev:probe', deps: baseDeps() });
    for (const [id, c] of Object.entries(r.capabilities)) {
      assert.ok(['AVAILABLE', 'DEGRADED', 'EMPTY', 'BLOCKED'].includes(c.status), `${id} bad status ${c.status}`);
      assert.equal(typeof c.detail, 'string', `${id} has no detail`);
      assert.ok(c.evidence && typeof c.evidence === 'object', `${id} has no evidence`);
    }
  });

  await awaitCheck('the report states its authority: never execute, sign, or move funds', async () => {
    const r = await brainCapabilityReport({ owner: 'dev:probe', deps: baseDeps() });
    assert.equal(r.authority.canExecute, false);
    assert.equal(r.authority.canSign, false);
    assert.equal(r.authority.canMoveFunds, false);
    assert.equal(r.authority.neverReceivesSecrets, true);
  });

  await awaitCheck('TOOLS proves the catalogue is read-only by construction', async () => {
    const r = await brainCapabilityReport({ owner: 'dev:probe', deps: baseDeps() });
    const t = r.capabilities.TOOLS;
    assert.equal(t.status, 'AVAILABLE');
    assert.equal(t.evidence.canExecute, false);
    assert.equal(t.evidence.canSign, false);
    assert.equal(t.evidence.canMoveFunds, false);
    assert.ok(t.evidence.tools > 0, 'no tools in the live catalogue');
  });

  await awaitCheck('CONFIDENCE runs the real engine and reports its score', async () => {
    const r = await brainCapabilityReport({ owner: 'dev:probe', deps: baseDeps() });
    const c = r.capabilities.CONFIDENCE;
    assert.equal(c.status, 'AVAILABLE');
    assert.ok(Number.isFinite(c.evidence.score), 'no numeric score');
    assert.ok(c.evidence.score >= 0 && c.evidence.score <= 100, 'score out of range');
    assert.ok(['PROCEED_PLAN', 'CONFIRM_INTERPRETATION', 'ASK_CLARIFICATION'].includes(c.evidence.decision));
  });

  await awaitCheck('MULTILINGUAL counts output locales, not input languages', async () => {
    const r = await brainCapabilityReport({ owner: 'dev:probe', deps: baseDeps() });
    const m = r.capabilities.MULTILINGUAL;
    assert.equal(m.status, 'AVAILABLE');
    assert.ok(m.evidence.locales >= 2);
    assert.ok(m.evidence.list.includes('fa') && m.evidence.list.includes('en'));
    assert.ok(m.evidence.rtl.includes('fa'), 'Persian must be declared RTL');
  });
}

console.log('\n§P2-B · honesty: the report may never overstate the deployment');
{
  await awaitCheck('zero keys: nothing that needs a key claims AVAILABLE', async () => {
    const r = await brainCapabilityReport({
      owner: 'dev:probe',
      deps: baseDeps({ gateway: fakeGateway({ configured: [] }), quotaMod: fakeQuota({ left: 0, limit: 0, used: 0 }) })
    });
    for (const id of ['CONSENSUS', 'COST_CONTROL', 'FAILOVER', 'COLLABORATION']) {
      assert.notEqual(r.capabilities[id].status, 'AVAILABLE', `${id} must not be AVAILABLE with no key`);
    }
    assert.equal(r.summary.complete, false, 'a keyless deployment is not complete');
    assert.equal(r.summary.ready, true, 'keyless must still be READY (internal rules answer) — BLOCKED would mean broken');
  });

  await awaitCheck('zero keys: the budget numbers are null, never 0', async () => {
    const r = await brainCapabilityReport({
      owner: 'dev:probe',
      deps: baseDeps({ gateway: fakeGateway({ configured: [] }) })
    });
    const e = r.capabilities.COST_CONTROL.evidence;
    assert.equal(e.used, null, '0 used would read as a real measurement');
    assert.equal(e.limit, null);
    assert.equal(e.left, null);
    assert.notEqual(r.capabilities.COST_CONTROL.status, 'AVAILABLE');
  });

  await awaitCheck('one key: consensus, failover and collaboration are DEGRADED, not AVAILABLE', async () => {
    const r = await brainCapabilityReport({
      owner: 'dev:probe',
      deps: baseDeps({ gateway: fakeGateway({ configured: ['openrouterfree'], healthy: ['openrouterfree'] }) })
    });
    for (const id of ['CONSENSUS', 'FAILOVER', 'COLLABORATION']) {
      assert.equal(r.capabilities[id].status, 'DEGRADED', `${id} with one seat`);
    }
    assert.match(r.capabilities.CONSENSUS.reason, /ONE_PROVIDER_CONFIGURED/);
    assert.equal(r.capabilities.CONSENSUS.evidence.seatsAvailable, 1);
    assert.ok(r.capabilities.CONSENSUS.fix, 'a degraded capability must say what would fix it');
  });

  await awaitCheck('two keys: consensus and failover become AVAILABLE', async () => {
    const r = await brainCapabilityReport({
      owner: 'dev:probe',
      deps: baseDeps({ gateway: fakeGateway({ configured: ['openrouterfree', 'groq'], healthy: ['openrouterfree', 'groq'] }) })
    });
    assert.equal(r.capabilities.CONSENSUS.status, 'AVAILABLE');
    assert.equal(r.capabilities.FAILOVER.status, 'AVAILABLE');
    assert.equal(r.capabilities.COLLABORATION.status, 'AVAILABLE');
    assert.equal(r.capabilities.CONSENSUS.reason, null);
  });

  await awaitCheck('quota spent: COST_CONTROL is BLOCKED and names the reset', async () => {
    const r = await brainCapabilityReport({
      owner: 'dev:probe',
      deps: baseDeps({ quotaMod: fakeQuota({ left: 0, limit: 500, used: 500 }) })
    });
    assert.equal(r.capabilities.COST_CONTROL.status, 'BLOCKED');
    assert.match(r.capabilities.COST_CONTROL.reason, /QUOTA_EXHAUSTED/);
    assert.ok(r.capabilities.COST_CONTROL.fix, 'an exhausted budget must say how it resets');
    assert.ok(r.summary.blocked.includes('COST_CONTROL'));
  });

  await awaitCheck('quota healthy: COST_CONTROL is AVAILABLE with a real headroom', async () => {
    const r = await brainCapabilityReport({ owner: 'dev:probe', deps: baseDeps({ quotaMod: fakeQuota({ left: 400, limit: 500, used: 100 }) }) });
    assert.equal(r.capabilities.COST_CONTROL.status, 'AVAILABLE');
    assert.equal(r.capabilities.COST_CONTROL.evidence.left, 400);
    assert.equal(r.capabilities.COST_CONTROL.evidence.turnsLeft, 80);
  });

  await awaitCheck('no decisions: LEARNING is EMPTY — a cold honest zero, not AVAILABLE', async () => {
    const r = await brainCapabilityReport({ owner: 'dev:probe', deps: baseDeps({ learningMod: fakeLearning({ decisions: 0 }) }) });
    assert.equal(r.capabilities.LEARNING.status, 'EMPTY');
    assert.equal(r.capabilities.LEARNING.evidence.decisions, 0);
    assert.match(r.capabilities.LEARNING.reason, /NO_CONFIRMED_DECISIONS_YET/);
  });

  await awaitCheck('decisions exist: LEARNING is AVAILABLE and publishes its accuracy', async () => {
    const r = await brainCapabilityReport({
      owner: 'dev:probe',
      deps: baseDeps({ learningMod: fakeLearning({ decisions: 12, resolved: 9 }) })
    });
    assert.equal(r.capabilities.LEARNING.status, 'AVAILABLE');
    assert.equal(r.capabilities.LEARNING.evidence.decisions, 12);
    assert.equal(r.capabilities.LEARNING.evidence.resolved, 9);
  });

  await awaitCheck('learning store unreadable: DEGRADED, never a fabricated zero', async () => {
    const broken = { decisionStats: async () => { throw new Error('store down'); }, getLearningInsights: async () => null };
    const r = await brainCapabilityReport({ owner: 'dev:probe', deps: baseDeps({ learningMod: broken }) });
    assert.equal(r.capabilities.LEARNING.status, 'DEGRADED');
    assert.match(r.capabilities.LEARNING.reason, /UNREADABLE/);
    assert.equal(r.capabilities.LEARNING.evidence.decisions, null, 'an unreadable store has no count, not zero');
  });

  await awaitCheck('an IP is not an identity: MEMORY is not AVAILABLE for an ip: owner', async () => {
    const r = await brainCapabilityReport({ owner: 'ip:203.0.113.9', deps: baseDeps() });
    assert.equal(r.capabilities.MEMORY.status, 'DEGRADED');
    assert.match(r.capabilities.MEMORY.reason, /NO_USER_IDENTITY/);
    assert.equal(r.capabilities.MEMORY.evidence.scoped, false);
  });

  await awaitCheck('a device id is an identity: MEMORY is AVAILABLE, and the id is redacted', async () => {
    const r = await brainCapabilityReport({ owner: 'dev:abc123def456', deps: baseDeps() });
    assert.equal(r.capabilities.MEMORY.status, 'AVAILABLE');
    assert.equal(r.capabilities.MEMORY.evidence.scoped, true);
    const serialized = JSON.stringify(r.capabilities.MEMORY);
    assert.ok(!serialized.includes('abc123def456'), 'a device id must never appear in a cacheable status payload');
  });

  await awaitCheck('a telegram user is scoped memory', async () => {
    const r = await brainCapabilityReport({ owner: 'tg:123456', deps: baseDeps() });
    assert.equal(r.capabilities.MEMORY.status, 'AVAILABLE');
  });

  await awaitCheck('the summary counts every capability exactly once', async () => {
    const r = await brainCapabilityReport({ owner: 'dev:probe', deps: baseDeps() });
    const total = Object.values(r.summary.byStatus).reduce((a, b) => a + b, 0);
    assert.equal(total, BRAIN_CAPABILITIES.length);
    assert.equal(r.summary.total, BRAIN_CAPABILITIES.length);
  });

  await awaitCheck('complete is true only when all ten are AVAILABLE (and is false here)', async () => {
    const r = await brainCapabilityReport({ owner: 'dev:probe', deps: baseDeps() });
    assert.equal(r.summary.complete, r.summary.byStatus.AVAILABLE === BRAIN_CAPABILITIES.length);
    assert.equal(r.summary.complete, false, 'this sandbox is not a fully-keyed deployment');
  });

  await awaitCheck('nextActions is ordered weakest-first and only names capabilities with a fix', async () => {
    const r = await brainCapabilityReport({ owner: 'dev:probe', deps: baseDeps() });
    const acts = r.summary.nextActions;
    assert.ok(Array.isArray(acts));
    for (const a of acts) {
      assert.notEqual(a.status, 'AVAILABLE');
      assert.ok(a.fix && a.fix.length > 3, `${a.capability} has no actionable fix`);
      assert.ok(BRAIN_CAPABILITIES.includes(a.capability));
    }
    const rank = { BLOCKED: 0, DEGRADED: 1, EMPTY: 2, AVAILABLE: 3 };
    const ranks = acts.map((a) => rank[a.status]);
    assert.deepEqual(ranks, [...ranks].sort((x, y) => x - y), 'not sorted weakest-first');
  });

  await awaitCheck('the weakest capability is named, and it is the lowest status present', async () => {
    const r = await brainCapabilityReport({ owner: 'dev:probe', deps: baseDeps() });
    const rank = { BLOCKED: 0, DEGRADED: 1, EMPTY: 2, AVAILABLE: 3 };
    const worst = Math.min(...Object.values(r.capabilities).map((c) => rank[c.status]));
    assert.equal(rank[r.capabilities[r.summary.weakest].status], worst);
  });

  await awaitCheck('ok is true only when nothing is BLOCKED', async () => {
    const ok = await brainCapabilityReport({ owner: 'dev:probe', deps: baseDeps() });
    assert.equal(ok.ok, true);
    const bad = await brainCapabilityReport({
      owner: 'dev:probe',
      deps: baseDeps({ quotaMod: fakeQuota({ left: 0, limit: 500, used: 500 }) })
    });
    assert.equal(bad.ok, false);
  });
}

console.log('\n§P2-C · no secret may reach the payload');
{
  await awaitCheck('a secret-looking owner id is not echoed', async () => {
    const secret = '0x' + 'ab'.repeat(32);
    const r = await brainCapabilityReport({ owner: secret, deps: baseDeps() });
    assert.ok(!JSON.stringify(r).includes(secret), 'owner echoed verbatim');
  });

  await awaitCheck('the payload never contains a key, seed or mnemonic field', async () => {
    const r = await brainCapabilityReport({ owner: 'tg:1', deps: baseDeps() });
    const s = JSON.stringify(r).toLowerCase();
    for (const banned of ['privatekey', 'private_key', 'mnemonic', 'seedphrase', 'seed_phrase', 'bearer ']) {
      assert.ok(!s.includes(banned), `payload contains "${banned}"`);
    }
  });

  await awaitCheck('a provider error text is not copied into evidence', async () => {
    const gw = fakeGateway({ configured: ['groq'] });
    gw.getFleetSummary = () => ({
      total: 2, configured: 1, healthy: 0, failing: 1, untested: 0,
      servingFrom: ['degraded:internal-rules'],
      fleet: { providers: ['groq'] }
    });
    const r = await brainCapabilityReport({ owner: 'tg:1', deps: baseDeps({ gateway: gw }) });
    assert.ok(!JSON.stringify(r).includes('degraded:internal-rules'), 'the servingFrom string is not echoed into evidence');
  });
}

console.log('\n§P2-C2 · the client surface answers the same question');
{
  const client = await import('../src/lib/central/client.js');

  await awaitCheck('the client exports the brain-capability reads', () => {
    assert.equal(typeof client.brainCapabilities, 'function');
    assert.equal(typeof client.brainCapability, 'function');
    assert.equal(typeof client.describeBrainCapability, 'function');
  });

  await awaitCheck('describeBrainCapability never upgrades a verdict', () => {
    const rank = { AVAILABLE: 3, EMPTY: 2, DEGRADED: 1, BLOCKED: 0 };
    for (const status of Object.keys(rank)) {
      const out = client.describeBrainCapability({ status, reason: 'X' }, { locale: 'fa' });
      assert.equal(out.status, status, 'status was rewritten');
      assert.equal(out.ok, status === 'AVAILABLE', `${status} reported ok=${out.ok}`);
      assert.ok(out.label && out.label.length > 1, `${status} has no label`);
    }
  });

  await awaitCheck('describeBrainCapability speaks Persian and English, from the same status', () => {
    const fa = client.describeBrainCapability({ status: 'DEGRADED' }, { locale: 'fa' });
    const en = client.describeBrainCapability({ status: 'DEGRADED' }, { locale: 'en' });
    assert.notEqual(fa.label, en.label);
    assert.match(fa.label, /[\u0600-\u06FF]/, 'fa label is not Persian');
  });

  await awaitCheck('EMPTY reads as "no data yet", not as a failure', () => {
    const out = client.describeBrainCapability({ status: 'EMPTY', reason: 'NO_CONFIRMED_DECISIONS_YET' }, { locale: 'en' });
    assert.match(out.label, /no data/i);
    assert.equal(out.reason, 'NO_CONFIRMED_DECISIONS_YET', 'reason must be the server code verbatim');
  });

  await awaitCheck('an unknown status is reported as unknown, never as available', () => {
    const out = client.describeBrainCapability({ status: 'WAT' }, { locale: 'en' });
    assert.equal(out.ok, false);
    assert.match(out.label, /unknown/i);
  });

  await awaitCheck('a capability with a fix carries it through untranslated', () => {
    const out = client.describeBrainCapability({ status: 'DEGRADED', fix: 'add a key for a second provider' }, { locale: 'fa' });
    assert.equal(out.fix, 'add a key for a second provider');
  });
}

console.log('\n§P2-D · the live HTTP surface');
{
  const PORT = 8900 + Math.floor(Math.random() * 60);
  const server = spawn(process.execPath, ['server/index.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let log = '';
  server.stdout.on('data', (d) => { log += d.toString(); });
  server.stderr.on('data', (d) => { log += d.toString(); });

  const base = `http://127.0.0.1:${PORT}`;
  const waitForBoot = async () => {
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(2500) });
        if (res.ok) return true;
      } catch { /* not up yet */ }
      await new Promise((r) => setTimeout(r, 500));
    }
    return false;
  };

  const booted = await waitForBoot();

  await awaitCheck('the server boots clean (no unhandled error in the log)', () => {
    assert.equal(booted, true, `server did not boot on ${PORT}`);
    assert.ok(!/UnhandledPromiseRejection|TypeError:|ReferenceError:/.test(log), `boot log has an error:\n${log.slice(-600)}`);
  });

  await awaitCheck('GET /api/brain/system/brain-capabilities answers 200 with all ten', async () => {
    const res = await fetch(`${base}/api/brain/system/brain-capabilities`, { signal: AbortSignal.timeout(20000) });
    assert.equal(res.status, 200);
    const j = await res.json();
    assert.equal(j.schema, BRAIN_SCHEMA);
    assert.equal(Object.keys(j.capabilities).length, BRAIN_CAPABILITIES.length);
    assert.ok(j.summary && typeof j.summary.ready === 'boolean');
    assert.ok(res.headers.get('cache-control')?.includes('max-age=60'), 'the route must be cacheable');
  });

  await awaitCheck('a cold deployment is still 200 with reasons (not 500, not a lie)', async () => {
    const res = await fetch(`${base}/api/brain/system/brain-capabilities`, { signal: AbortSignal.timeout(20000) });
    const j = await res.json();
    assert.equal(res.status, 200);
    for (const [id, c] of Object.entries(j.capabilities)) {
      if (c.status !== 'AVAILABLE') assert.ok(c.reason, `${id} is not AVAILABLE but gives no reason`);
    }
  });

  await awaitCheck('?capability= narrows to one, keeping the summary', async () => {
    const res = await fetch(`${base}/api/brain/system/brain-capabilities?capability=confidence`, { signal: AbortSignal.timeout(20000) });
    assert.equal(res.status, 200);
    const j = await res.json();
    assert.equal(j.capability, 'CONFIDENCE');
    assert.ok(j.result && j.result.status);
    assert.ok(j.summary && j.summary.total === BRAIN_CAPABILITIES.length);
  });

  await awaitCheck('an unknown capability is 404 and NAMES the ten', async () => {
    const res = await fetch(`${base}/api/brain/system/brain-capabilities?capability=telepathy`, { signal: AbortSignal.timeout(20000) });
    assert.equal(res.status, 404);
    const j = await res.json();
    assert.equal(j.code, 'UNKNOWN_CAPABILITY');
    assert.deepEqual(j.available, [...BRAIN_CAPABILITIES]);
  });

  await awaitCheck('the existing health route still works (no regression)', async () => {
    const res = await fetch(`${base}/api/brain/system/health`, { signal: AbortSignal.timeout(20000) });
    assert.equal(res.status, 200);
    const j = await res.json();
    assert.equal(j.ok !== undefined, true);
    assert.ok(j.registry, 'health lost its registry section');
  });

  await awaitCheck('the new route does not spend provider quota', async () => {
    const before = await (await fetch(`${base}/api/brain/system/brain-capabilities`, { signal: AbortSignal.timeout(20000) })).json();
    const after = await (await fetch(`${base}/api/brain/system/brain-capabilities`, { signal: AbortSignal.timeout(20000) })).json();
    assert.equal(before.capabilities.COST_CONTROL.evidence.used, after.capabilities.COST_CONTROL.evidence.used);
    assert.equal(after.providers.configured, before.providers.configured, 'a status read changed the provider count');
  });

  await awaitCheck('the log stayed clean while all of the above ran', async () => {
    assert.ok(!/UnhandledPromiseRejection|TypeError:|ReferenceError:/.test(log), `log has an error:\n${log.slice(-800)}`);
  });

  try { server.kill('SIGKILL'); } catch { /* already gone */ }
}

console.log(`\n${pass}/${pass + fail} passed`);
if (fail) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  · ${f.name}: ${f.message.split('\n')[0]}`);
  process.exit(1);
}
