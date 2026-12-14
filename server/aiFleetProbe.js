/**
 * THE FLEET PROBE — is the KEY alive, as opposed to "has a model answered?"
 * =========================================================================
 *
 * ─── THE LIE THIS FIXES ─────────────────────────────────────────────────────
 * `/api/ai/status` published this on production:
 *
 *     fleet: { configured: 3, healthy: 0, failing: 0, untested: 3,
 *              servingFrom: ["internal-rules"] }
 *
 * Every number in it is true and the paragraph it forms is false. `healthy` is
 * only ever set by a REAL INFERENCE, and on a fresh instance no inference has
 * happened — so "0 healthy" is reported for a fleet whose three keys may all be
 * perfectly good. Three different worlds print the same line:
 *
 *     the keys are dead            → 0 healthy, 0 untested
 *     the keys work, nobody asked  → 0 healthy, 3 untested   ← the live case
 *     a model answered             → 1 healthy
 *
 * The middle one is not a failure and must not be rendered as one. And the
 * cheapest way to tell it apart from the first is not an inference: it is an
 * AUTHENTICATED READ that costs no tokens.
 *
 * ─── WHAT THIS PROVES, AND WHAT IT DOES NOT ────────────────────────────────
 * AUTHORIZED means: the provider accepted this key on an endpoint that requires
 * it, just now, from this deployment. That is a real fact about the key and the
 * network path — and it is NOT a claim that a model will answer. A key can be
 * authorized and still hit a per-model 404, a daily allowance wall or a 503
 * under load; only an inference proves inference. So the probe never writes to
 * the gateway's health memory (which must stay inference-truth), and the
 * reading says "the key is accepted, no answer has been proven yet".
 *
 * Endpoints are chosen to be free and idempotent:
 *   · OpenRouter (`/api/v1/key`) — returns the key's own limits; auth required.
 *   · Groq (`/openai/v1/models`) — the model list; auth required.
 *   · Kilo (`/api/v1/models`) — the free catalogue; auth required.
 *   · Gemini (`/v1beta/models?key=…`) — auth in the query string.
 *   · Workers AI — NO cheap check that does not spend an inference
 *     (account-scoped tokens reject `/user/tokens/verify` even when they can
 *     call the model), so it reports NO_PROBE instead of a guess.
 *
 * ─── COST ──────────────────────────────────────────────────────────────────
 * At most one probe snapshot per instance per `maxAgeMs` (10 min), single
 * flight, every request under 2.5 s, and the whole thing behind a route and the
 * daily cron — never on `/api/ai/status`, which is polled and cached.
 *
 * Nothing here stores, logs or returns a key. Results carry an id, a state, an
 * HTTP status code and a duration — never a URL, a header or a body.
 */

/*
 * ─── WHY THE SNAPSHOT IS NOW WRITTEN DOWN ─────────────────────────────────
 * A probe that lives only in this process answers "is the key alive?" for the
 * instance that asked — and then the instance goes away. On production the
 * daily cron probes a lambda, the operator opens `/api/ai/status` on a
 * different one a minute later and reads `state: "unprobed", probe: null`:
 * the work was done and none of it was visible, which is the same as not
 * doing it. So each snapshot is written to the deployment's durable store (the
 * same blob/Redis backend the answer cache uses), read back on a cold start,
 * and labelled with where it came from. `durable:false` is printed instead of
 * pretending a memory-only snapshot survived.
 */
import { blobConfigured, blobGet, blobSet } from './blobCache.js';

export const FLEET_PROBE_SCHEMA = 'fbt.ai-fleet-probe.v1';
export const FLEET_PROBE_KEY = 'fbt:ai:fleet-probe:v1';
/* The snapshot is a fact about a moment; a day is long enough to survive the
   overnight gap between daily probes and short enough that nobody reads
   yesterday's key state as today's. */
const PROBE_TTL_MS = 24 * 60 * 60 * 1000;

/** States a single provider can be in after a probe. */
export const PROBE_STATES = Object.freeze([
  'AUTHORIZED',        // the key was accepted on an auth-required endpoint
  'UNAUTHORIZED',      // 401/403 — the key is refused
  'UNREACHABLE',       // network error or timeout
  'RATE_LIMITED',      // 429
  'PROVIDER_DOWN',     // 5xx
  'NO_PROBE_ENDPOINT', // 404: the convention does not hold for this seat
  'NO_KEY',            // nothing to probe
  'NO_PROBE',          // no cheap authenticated check exists
  'UNCLASSIFIED'       // anything else — reported, never rounded to "fine"
]);

const DEFAULT_MAX_AGE_MS = 10 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 2500;

/**
 * Where to ask "is this key accepted?" — per provider id, path only.
 * A seat with no entry is reported NO_PROBE rather than guessed at.
 */
const PROBE_TARGETS = Object.freeze({
  openrouter: { url: 'https://openrouter.ai/api/v1/key', auth: 'bearer' },
  openrouterfree: { url: 'https://openrouter.ai/api/v1/key', auth: 'bearer' },
  groq: { url: 'https://api.groq.com/openai/v1/models', auth: 'bearer' },
  kilo: { url: 'https://ai-gateway.kilo.ai/api/v1/models', auth: 'bearer' },
  kilofree: { url: 'https://ai-gateway.kilo.ai/api/v1/models', auth: 'bearer' },
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/models', auth: 'query', queryName: 'key' },
  deepseek: { url: 'https://api.deepseek.com/models', auth: 'bearer' },
  mistral: { url: 'https://api.mistral.ai/v1/models', auth: 'bearer' },
  openmodel: { url: 'https://api.openmodel.ai/v1/models', auth: 'bearer' },
  openai: { url: 'https://api.openai.com/v1/models', auth: 'bearer' },
  xai: { url: 'https://api.x.ai/v1/models', auth: 'bearer' },
  anthropic: { url: 'https://api.anthropic.com/v1/models', auth: 'x-api-key' }
});

/** Seats whose only cheap check would itself be a paid, stateful call. */
const NO_CHEAP_CHECK = Object.freeze({
  workersai: 'account-scoped token: every check that proves Workers AI access is an inference'
});

export function probeTargetFor(providerId) {
  return PROBE_TARGETS[providerId] || null;
}

export function noCheapCheckReason(providerId) {
  return NO_CHEAP_CHECK[providerId] || null;
}

/* ── the snapshot: one per instance, shared with /api/ai/status ───────────── */

let snapshot = null;
let inflight = null;

/* The durable backend, behind a seam so the tests can prove the round trip
   without a network or a token. Same three methods as blobCache. */
let store = {
  configured: () => blobConfigured(),
  get: (key) => blobGet(key),
  set: (key, value, ttlMs) => blobSet(key, value, ttlMs)
};

export function __setFleetProbeStoreForTests(next) {
  store = next || {
    configured: () => blobConfigured(),
    get: (key) => blobGet(key),
    set: (key, value, ttlMs) => blobSet(key, value, ttlMs)
  };
}

export function fleetProbeSnapshot() {
  return snapshot;
}

/** Where the snapshot in hand came from: this instance, the durable store, or nowhere. */
export function fleetProbeSnapshotSource() {
  if (!snapshot) return 'none';
  return snapshot.source === 'durable' ? 'durable' : 'memory';
}

export function __resetFleetProbeForTests() {
  snapshot = null;
  inflight = null;
}

/**
 * Write the snapshot where a cold start can find it. Never throws: a probe that
 * succeeded must not be reported as failed because storage was unreachable.
 */
async function persistSnapshot(next) {
  if (!store.configured()) return false;
  try {
    await store.set(FLEET_PROBE_KEY, { ...next, source: 'durable' }, PROBE_TTL_MS);
    return true;
  } catch {
    return false;
  }
}

/**
 * Pull the last snapshot out of the durable store into this instance.
 *
 * Called by the two read paths (`/api/ai/status`, `/api/ai/fleet/probe`) before
 * they answer, so a fresh lambda reports the probe the cron did instead of
 * `unprobed`. It never invents a snapshot: no store, no entry, a different
 * schema or a rejected value leaves `snapshot` null and the answer says
 * `unprobed`.
 */
export async function hydrateFleetProbe({ now = Date.now() } = {}) {
  if (snapshot) return snapshot;
  if (!store.configured()) return null;
  try {
    const stored = await store.get(FLEET_PROBE_KEY);
    if (!stored || stored.schema !== FLEET_PROBE_SCHEMA || !Array.isArray(stored.results)) return null;
    if (!Number.isFinite(Number(stored.at))) return null;
    snapshot = {
      ...stored,
      source: 'durable',
      hydratedAt: now,
      /* The AGE is what matters, not the timestamp: a snapshot older than the
         cache window is still shown (it is the last thing we know) but it is
         labelled stale so the caller does not read it as "just checked". */
      ageMs: Math.max(0, now - Number(stored.at))
    };
    return snapshot;
  } catch {
    return null;
  }
}

function classify(status, ok) {
  if (ok) return 'AUTHORIZED';
  if (status === 401 || status === 403) return 'UNAUTHORIZED';
  if (status === 404) return 'NO_PROBE_ENDPOINT';
  if (status === 429) return 'RATE_LIMITED';
  if (status >= 500) return 'PROVIDER_DOWN';
  return 'UNCLASSIFIED';
}

async function probeOne({ id, target, key, fetchImpl, timeoutMs }) {
  const startedAt = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const url = target.auth === 'query'
      ? `${target.url}?${target.queryName || 'key'}=${encodeURIComponent(key)}`
      : target.url;
    const headers = target.auth === 'bearer'
      ? { authorization: `Bearer ${key}` }
      : (target.auth === 'x-api-key' ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' } : {});
    const res = await fetchImpl(url, { method: 'GET', headers, signal: ctrl.signal });
    /* The body is never read: a model list or a key report is not needed to
       answer "was this accepted", and not reading it keeps the response live
       short and unbuffered. */
    return {
      id,
      state: classify(res.status, res.ok),
      httpStatus: res.status,
      ms: Date.now() - startedAt
    };
  } catch (error) {
    const aborted = String(error?.name || '') === 'AbortError';
    return {
      id,
      state: 'UNREACHABLE',
      httpStatus: null,
      ms: Date.now() - startedAt,
      reason: aborted ? 'TIMEOUT' : 'NETWORK'
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Probe every configured external seat.
 *
 * @param {object} args
 * @param {Array} args.providers     rows from getAvailableProviders()
 * @param {(id: string) => string} args.resolveKey  the key for a seat (never logged)
 * @param {boolean} [args.force]     ignore the cached snapshot
 * @param {number} [args.maxAgeMs]   how old a snapshot may be and still answer
 * @param {number} [args.timeoutMs]  per-provider budget
 * @param {Function} [args.fetchImpl] injected fetch (tests)
 * @param {number} [args.now]
 */
export async function probeFleet({
  providers = [], resolveKey = () => '', force = false, maxAgeMs = DEFAULT_MAX_AGE_MS,
  timeoutMs = DEFAULT_TIMEOUT_MS, fetchImpl, now = Date.now()
} = {}) {
  const cached = snapshot;
  if (!force && cached && now - cached.at < maxAgeMs) return { ...cached, cached: true };
  if (inflight) return { ...(await inflight), cached: true };

  const run = (async () => {
    /* `now` is injectable so the snapshot window can be tested without sleeping.
       The snapshot's `at` comes from it; the DURATION is the real elapsed time,
       which is what an operator reads when a probe feels slow. */
    const t0 = Date.now();
    const doFetch = fetchImpl || globalThis.fetch;
    const external = (Array.isArray(providers) ? providers : [])
      .filter((p) => p && p.id && p.id !== 'internal');

    const results = [];
    const targets = [];
    for (const p of external) {
      if (!p.configured) {
        results.push({ id: p.id, state: 'NO_KEY', httpStatus: null, ms: 0 });
        continue;
      }
      const reason = noCheapCheckReason(p.id);
      if (reason) {
        results.push({ id: p.id, state: 'NO_PROBE', httpStatus: null, ms: 0, reason });
        continue;
      }
      const target = probeTargetFor(p.id);
      const key = target ? resolveKey(p.id) : '';
      if (!target || !key || typeof doFetch !== 'function') {
        results.push({ id: p.id, state: 'NO_PROBE', httpStatus: null, ms: 0 });
        continue;
      }
      targets.push({ id: p.id, target, key });
    }

    /* Parallel, but small: the fleet is three or four seats, and a serial walk
       would make the worst case additive. */
    const probed = await Promise.all(targets.map((t) => probeOne({
      id: t.id, target: t.target, key: t.key, fetchImpl: doFetch, timeoutMs
    })));
    results.push(...probed);

    const count = (state) => results.filter((r) => r.state === state).length;
    const next = {
      schema: FLEET_PROBE_SCHEMA,
      at: now,
      durationMs: Date.now() - t0,
      results,
      counts: {
        authorized: count('AUTHORIZED'),
        unauthorized: count('UNAUTHORIZED'),
        unreachable: count('UNREACHABLE'),
        rateLimited: count('RATE_LIMITED'),
        providerDown: count('PROVIDER_DOWN'),
        noProbeEndpoint: count('NO_PROBE_ENDPOINT'),
        noProbe: count('NO_PROBE'),
        noKey: count('NO_KEY'),
        unclassified: count('UNCLASSIFIED')
      },
      /* The one boolean a caller may act on: at least one key is accepted by
         its provider right now. It is NOT "the AI works" — that needs an
         inference, and only inference traffic can prove it. */
      anyAuthorized: count('AUTHORIZED') > 0,
      probed: results.filter((r) => r.httpStatus != null || r.state === 'UNREACHABLE').length
    };
    /* Written down before it is returned, so the answer and the stored fact
       never disagree. A failed write is reported as `durable: false` — the
       probe still happened. */
    next.durable = await persistSnapshot(next);
    next.source = next.durable ? 'durable' : 'memory';
    snapshot = next;
    return next;
  })();

  inflight = run;
  try {
    const out = await run;
    return { ...out, cached: false };
  } finally {
    inflight = null;
  }
}
