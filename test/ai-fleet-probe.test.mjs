/**
 * THE FLEET PROBE — "the key is accepted" is not "the model answered".
 * =====================================================================
 *
 * Production published this and every reader took it as an outage:
 *
 *     fleet: { configured: 3, healthy: 0, failing: 0, untested: 3 }
 *
 * `healthy` is only ever written by a real inference, so a fresh instance says
 * 0 about a fleet whose keys may all be fine. The probe settles the cheaper
 * question with FREE authenticated reads, and this file pins the three things
 * that can go wrong with a check like that:
 *
 *   1. IT LIES UPWARD — "AUTHORIZED" must never be reported as "the AI works".
 *      The probe never touches the gateway's health memory, and the reading
 *      says "no inference proven yet" in as many words.
 *   2. IT LIES DOWNWARD — a 404 from a seat whose auth endpoint does not exist
 *      must read NO_PROBE_ENDPOINT, not UNAUTHORIZED; an account-scoped
 *      Workers AI token has no cheap check at all, so it reports NO_PROBE
 *      instead of guessing.
 *   3. IT COSTS TOO MUCH — one snapshot per instance per 10 minutes,
 *      single-flight, short per-provider budget, and `force` behind the cron
 *      secret. A public force flag is a free way to hammer four providers from
 *      our origin.
 *
 * Plus the state machine (`fleet.state`) and the reading in fa/ar/en, because
 * the whole point is that a person reads the right sentence.
 *
 * Run: node --test --test-force-exit test/ai-fleet-probe.test.mjs
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  probeFleet, fleetProbeSnapshot, __resetFleetProbeForTests,
  probeTargetFor, PROBE_STATES, FLEET_PROBE_SCHEMA
} from '../server/aiFleetProbe.js';
import { readProviderFleet } from '../server/ai/dataRead.js';

/* ── fixtures ─────────────────────────────────────────────────────────────── */

const SEATS = [
  { id: 'groq', configured: true },
  { id: 'openrouterfree', configured: true },
  { id: 'workersai', configured: true },
  { id: 'openai', configured: false },
  { id: 'internal', configured: true }
];

const KEYS = { groq: 'gsk_test', openrouterfree: 'sk-or-test', openai: '' };
const resolveKey = (id) => KEYS[id] || '';

/** A fetch double that answers by host, and records every URL it was given. */
function fetchDouble(byHost, seen = []) {
  return async (url) => {
    seen.push(String(url));
    const host = new URL(String(url)).host;
    const answer = byHost[host];
    if (!answer) throw new Error('ECONNREFUSED');
    if (answer === 'network') throw new Error('ENETUNREACH');
    return new Response('{}', { status: answer });
  };
}

const seatIds = (probe, state) => probe.results.filter((r) => r.state === state).map((r) => r.id).sort();

beforeEach(() => __resetFleetProbeForTests());

/* ── 1. classification ────────────────────────────────────────────────────── */

test('an accepted key reads AUTHORIZED; a refused one reads UNAUTHORIZED', async () => {
  const seen = [];
  const probe = await probeFleet({
    providers: SEATS,
    resolveKey,
    force: true,
    fetchImpl: fetchDouble({ 'api.groq.com': 200, 'openrouter.ai': 401 }, seen)
  });
  assert.equal(probe.schema, FLEET_PROBE_SCHEMA);
  assert.deepEqual(seatIds(probe, 'AUTHORIZED'), ['groq']);
  assert.deepEqual(seatIds(probe, 'UNAUTHORIZED'), ['openrouterfree']);
  assert.equal(probe.counts.authorized, 1);
  assert.equal(probe.anyAuthorized, true);
  /* The URL carried the key in a header, never in the string. */
  assert.ok(seen.every((url) => !url.includes('gsk_test') && !url.includes('sk-or-test')));
});

test('a seat with no cheap check is NO_PROBE, not a guess', async () => {
  const probe = await probeFleet({
    providers: SEATS, resolveKey, force: true,
    fetchImpl: fetchDouble({ 'api.groq.com': 200 })
  });
  assert.deepEqual(seatIds(probe, 'NO_PROBE'), ['workersai']);
  const workers = probe.results.find((r) => r.id === 'workersai');
  assert.match(workers.reason, /inference/i, 'the reason names why there is no cheap check');
});

test('a seat with no key is NO_KEY and is never called', async () => {
  const seen = [];
  const probe = await probeFleet({
    providers: SEATS, resolveKey, force: true,
    fetchImpl: fetchDouble({ 'api.openai.com': 200 }, seen)
  });
  assert.deepEqual(seatIds(probe, 'NO_KEY'), ['openai']);
  assert.ok(seen.every((url) => !url.includes('api.openai.com')), 'no request for a keyless seat');
  assert.ok(probe.results.every((r) => r.id !== 'internal'), 'the internal engine is not probed');
});

test('a 404 means the endpoint convention failed, not that the key is bad', async () => {
  const probe = await probeFleet({
    providers: SEATS, resolveKey, force: true,
    fetchImpl: fetchDouble({ 'api.groq.com': 404, 'openrouter.ai': 404 })
  });
  assert.deepEqual(seatIds(probe, 'NO_PROBE_ENDPOINT').sort(), ['groq', 'openrouterfree']);
  assert.equal(probe.counts.unauthorized, 0, 'a missing endpoint never becomes an auth verdict');
  assert.equal(probe.anyAuthorized, false);
});

test('429, 5xx and network failures are told apart', async () => {
  const probe = await probeFleet({
    providers: SEATS, resolveKey, force: true,
    fetchImpl: fetchDouble({ 'api.groq.com': 429, 'openrouter.ai': 503 })
  });
  assert.deepEqual(seatIds(probe, 'RATE_LIMITED'), ['groq']);
  assert.deepEqual(seatIds(probe, 'PROVIDER_DOWN'), ['openrouterfree']);

  __resetFleetProbeForTests();
  const offline = await probeFleet({
    providers: SEATS, resolveKey, force: true,
    fetchImpl: fetchDouble({ 'api.groq.com': 'network', 'openrouter.ai': 'network' })
  });
  assert.deepEqual(seatIds(offline, 'UNREACHABLE').sort(), ['groq', 'openrouterfree']);
});

test('an unclassifiable status is reported, never rounded to fine', async () => {
  const probe = await probeFleet({
    providers: [SEATS[0]], resolveKey, force: true,
    fetchImpl: fetchDouble({ 'api.groq.com': 418 })
  });
  assert.equal(probe.results[0].state, 'UNCLASSIFIED');
  assert.equal(probe.anyAuthorized, false);
  assert.ok(PROBE_STATES.includes(probe.results[0].state));
});

test('no result ever carries a key, a header or a body', async () => {
  const probe = await probeFleet({
    providers: SEATS, resolveKey, force: true,
    fetchImpl: fetchDouble({ 'api.groq.com': 200, 'openrouter.ai': 401 })
  });
  const wire = JSON.stringify(probe);
  for (const secret of ['gsk_test', 'sk-or-test', 'authorization', 'Bearer']) {
    assert.ok(!wire.includes(secret), `the probe output must not contain ${secret}`);
  }
});

/* ── 2. cost: one snapshot, short budget, no force without the secret ─────── */

test('a second call inside the window reuses the snapshot', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return new Response('{}', { status: 200 }); };
  const first = await probeFleet({ providers: SEATS, resolveKey, fetchImpl });
  assert.equal(first.cached, false);
  const second = await probeFleet({ providers: SEATS, resolveKey, fetchImpl });
  assert.equal(second.cached, true);
  assert.equal(calls, 2, 'two probeable seats (groq, openrouterfree): workersai has no cheap check, openai has no key');
  assert.equal(second.at, first.at);
});

test('force bypasses the snapshot', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return new Response('{}', { status: 200 }); };
  await probeFleet({ providers: [SEATS[0]], resolveKey, fetchImpl });
  const before = calls;
  await probeFleet({ providers: [SEATS[0]], resolveKey, fetchImpl, force: true });
  assert.ok(calls > before, 'force re-probes');
});

test('an ancient snapshot is re-probed automatically', async () => {
  const stale = 20 * 60 * 1000;
  await probeFleet({ providers: [SEATS[0]], resolveKey, fetchImpl: async () => new Response('{}', { status: 200 }), now: 1_000 });
  const next = await probeFleet({
    providers: [SEATS[0]], resolveKey,
    fetchImpl: async () => new Response('{}', { status: 500 }),
    now: 1_000 + stale + 1
  });
  assert.equal(next.cached, false);
  assert.equal(next.results[0].state, 'PROVIDER_DOWN');
});

test('the probe snapshot is what /api/ai/status reads', async () => {
  assert.equal(fleetProbeSnapshot(), null);
  await probeFleet({ providers: [SEATS[0]], resolveKey, fetchImpl: async () => new Response('{}', { status: 200 }) });
  assert.equal(fleetProbeSnapshot().counts.authorized, 1);
});

test('nothing to probe is not an error', async () => {
  const probe = await probeFleet({ providers: [], resolveKey, force: true });
  assert.equal(probe.probed, 0);
  assert.equal(probe.anyAuthorized, false);
  assert.equal(probe.results.length, 0);
});

/* ── 3. the state machine ─────────────────────────────────────────────────── */

test('every fleet state has a target or a documented reason', () => {
  for (const id of ['groq', 'openrouterfree', 'openrouter', 'kilofree', 'gemini']) {
    assert.ok(probeTargetFor(id), `${id} needs a cheap auth check`);
  }
  assert.equal(probeTargetFor('workersai'), null, 'workersai has no cheap check');
  assert.equal(probeTargetFor('internal'), null);
});

/* ── 4. the reading — the part a person actually reads ────────────────────── */

const readingFor = (fleet, locale = 'en') => readProviderFleet({ fleet, locale });

test('keys accepted but no answer is its own state, not "degraded"', () => {
  const read = readingFor({
    state: 'keys-accepted', configured: 3, healthy: 0, unproven: 3,
    servingFrom: ['internal-rules'],
    probe: { at: new Date().toISOString(), counts: { authorized: 2 }, probed: 3, refusedIds: [] }
  });
  assert.equal(read.state, 'keys-accepted');
  assert.match(read.summary, /accepted/i);
  assert.match(read.summary, /do not know yet/i);
  assert.match(read.falsifiers[0], /real inference/i);
  /* The crucial guarantee: it does not claim the model is serving. */
  assert.ok(!/answered with proven inference/i.test(read.summary));
});

test('the compact probe on /api/ai/status still reports how many seats were reached', () => {
  /* `/api/ai/status` carries the COMPACT probe (counts only, no `probed`), and
     the reading printed `probed: 0` while two keys had just been audited. */
  const read = readingFor({
    state: 'keys-accepted', configured: 3, healthy: 0,
    probe: { at: new Date().toISOString(), counts: { authorized: 2, noProbe: 1, noKey: 10 }, refusedIds: [] }
  });
  assert.equal(read.counts.probed, 2);
  assert.equal(read.counts.authorized, 2);
  assert.equal(read.falsifiers.length, 1);
});

test('a fleet nobody tested says unknown, not broken', () => {
  const read = readingFor({ state: 'unprobed', configured: 3, healthy: 0, probe: null });
  assert.equal(read.state, 'unprobed');
  assert.match(read.summary, /unknown, not broken/i);
  assert.equal(read.probedAt, null);
});

test('refused keys are a real failure and are named', () => {
  const read = readingFor({
    state: 'keys-refused', configured: 3, healthy: 0,
    probe: { at: new Date().toISOString(), counts: { authorized: 0, unauthorized: 2, unreachable: 1 }, probed: 3, refusedIds: ['groq', 'workersai', 'openrouterfree'] }
  });
  assert.match(read.summary, /real failure/i);
  assert.match(read.summary, /groq/);
});

test('a serving fleet says which seat answered', () => {
  const read = readingFor({ state: 'serving', configured: 3, healthy: 1, servingFrom: ['groq'] });
  assert.equal(read.state, 'serving');
  assert.match(read.summary, /groq/);
  assert.deepEqual(read.falsifiers, [], 'a serving fleet has nothing left to falsify');
});

test('no configured seat is its own sentence', () => {
  assert.equal(readingFor({ state: 'unconfigured', configured: 0, healthy: 0 }).state, 'unconfigured');
});

test('the reading is three languages and never repeats a sentence', () => {
  const fleet = {
    state: 'keys-accepted', configured: 3, healthy: 0,
    probe: { at: new Date().toISOString(), counts: { authorized: 2 }, probed: 3, refusedIds: [] }
  };
  const [fa, ar, en] = ['fa', 'ar', 'en'].map((locale) => readingFor(fleet, locale));
  assert.equal(new Set([fa.summary, ar.summary, en.summary]).size, 3);
  assert.match(fa.summary, /[\u0600-\u06FF]/);
  assert.match(ar.summary, /[\u0600-\u06FF]/);
  assert.match(fa.summary, /[۰-۹]/m, 'Persian counts use Persian digits');
  assert.ok(fa.caveat && en.caveat, 'every reading says it is about keys, not answer quality');
});

test('an unknown state degrades to the honest default instead of throwing', () => {
  const read = readingFor({ state: 'ready-ish', configured: 2, healthy: 0 });
  assert.equal(read.state, 'unprobed', 'an unrecognised state is not assumed healthy');
  const empty = readProviderFleet({});
  assert.equal(empty.state, 'unconfigured');
  assert.equal(empty.schema, 'fbt.ai.data-read.v1');
});
