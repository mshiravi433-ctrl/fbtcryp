/**
 * An explicitly scoped SQLite tier for legacy AI summaries/workflows is bound
 * at Node boot (INTENT_AI_DB); it never changes GLOBAL storeDurable().
 * Other keys retain the remote/volatile semantics documented below.
 * Small persistent key-value store for things the API owns rather than
 * proxies: leaderboard scores and push subscriptions.
 *
 * WHY NOT A DATABASE
 * The rest of this API is a stateless cache in front of public market data, so
 * bolting on Postgres would mean a connection pool, migrations and a second
 * deploy target for two collections that hold kilobytes. Instead we use the
 * same Vercel Blob store the AI cache already uses when it is configured, and
 * fall back to an in-process Map when it is not.
 *
 * BE HONEST ABOUT THE TRADE-OFF
 * Without BLOB_READ_WRITE_TOKEN this store is per-instance and disappears on a
 * cold start. That is fine for a preview deploy and NOT fine for production —
 * `storeDurable()` reports which mode we are in, and `/api/leaderboard` passes
 * it through so the client can label the board accurately instead of implying
 * a global ranking that does not exist.
 *
 * Concurrency: read-modify-write on Blob is last-writer-wins. For a
 * leaderboard that is acceptable (a lost point update self-heals on the next
 * write). Do not reuse this for anything where a lost write costs money.
 */

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { blobGet, blobSet, blobConfigured } from './blobCache.js';
import { intentAiPersistenceActive, intentAiPersistenceBackend, intentAiPersistenceStatus, isIntentAiDurableKey } from './intentAiPersistenceRuntime.js';

const mem = new Map();

// Global durability stays remote-only: local AI storage must not unlock payments.
export const storeDurable = () => blobConfigured();
export const storeDurableFor = key => intentAiPersistenceActive() && isIntentAiDurableKey(key)
  ? intentAiPersistenceStatus().durable : storeDurable();

const YEAR = 365 * 24 * 3600_000;

/* -------------------------------------------------------------------------- */
/* the /tmp tier                                                              */
/* -------------------------------------------------------------------------- */
/*
 * WHY THIS EXISTS
 * On Vercel the only writable path is /tmp, and it is NOT shared between
 * lambdas — but it DOES survive across invocations of the SAME instance, which
 * the process memory does not guarantee (the container can be reused for a
 * different request with the module state intact, and it can also be frozen
 * and thawed). More importantly it survives a re-require of the module, which
 * happens during a "soft" cold start.
 *
 * WHAT IT IS NOT
 * /tmp is NOT durable storage. It is per-container, it disappears when the
 * container is recycled, and two concurrent lambdas never see each other's
 * files. So this tier makes a confirmation survive a soft restart on the same
 * container — a real improvement — and it does NOT make orders durable across
 * instances. `storeDurable()` still answers `false` without a token, and
 * /api/system/health keeps saying so. If you need cross-instance orders,
 * configure BLOB_READ_WRITE_TOKEN or Upstash; nothing here substitutes for it.
 *
 * Writing is best-effort and synchronous-ish: a failed write must never break
 * the request that is being served.
 */
const TMP_DIR = (() => {
  /* Only inside a known serverless runtime: a shared /tmp between two local
     dev processes would silently couple tests that must stay isolated. */
  const serverless = Boolean(process.env.VERCEL) || Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME);
  return serverless ? '/tmp/fbt-kv' : null;
})();

const tmpPath = (key) => `${TMP_DIR}/${createHash('sha1').update(String(key)).digest('hex')}.json`;

function tmpGet(key) {
  if (!TMP_DIR) return undefined;
  try {
    const raw = readFileSync(tmpPath(key), 'utf8');
    const row = JSON.parse(raw);
    if (!row || typeof row !== 'object') return undefined;
    if (Number(row.expires || 0) && Date.now() > Number(row.expires)) return undefined;
    return row.value;
  } catch {
    return undefined;
  }
}

function tmpSet(key, value, ttlMs) {
  if (!TMP_DIR) return false;
  try {
    mkdirSync(TMP_DIR, { recursive: true });
    const body = JSON.stringify({ value, expires: Date.now() + ttlMs });
    /* Write-then-rename so a concurrent read never sees a half-written file. */
    const tmp = `${tmpPath(key)}.${process.pid}.tmp`;
    writeFileSync(tmp, body);
    renameSync(tmp, tmpPath(key));
    return true;
  } catch {
    return false;
  }
}

/* -------------------------------------------------------------------------- */
/* probe scope                                                                 */
/* -------------------------------------------------------------------------- */
/*
 * ─── WHY THIS EXISTS ─────────────────────────────────────────────────────
 *
 * The phase-execution probe runs 165 probe files once a day, in production,
 * against the SAME key-value store the product uses. Most of those files only
 * read and compute. A few — the five `fios-*` probes and
 * `upgrade5-collaborative-intelligence` — WRITE rows and then assert on the
 * resulting counts:
 *
 *     await collections.put('decisions', OWNER, {id:'d1'});   // write ...
 *     ... rows.length === 2                                  // ... count
 *
 * against a fixed key (`fi:decisions:v1:dev:probe-owner`) that never expires.
 * On a clean store that is 159/159. On the SECOND day it is 153/159, forever
 * after, because the previous run's rows are still there. Measured: clean run
 * passes, every rerun fails, on exactly those five files.
 *
 * That is not a probe bug to patch five times. A verification step that
 * poisons its own next run is not a verification step, and a daily cron that
 * reports five red phases from day two onward is a report nobody can believe —
 * which is the same failure as a report that says everything is green.
 *
 * So a probe run enters a SCOPE: every key written inside it is prefixed with
 * a per-run nonce and given a short TTL (so the bytes are returned to the
 * metered store on their own). Reads inside the scope see those writes, so the
 * probes' own read-after-write assertions still hold. Reads of keys the scope
 * did not write fall through to the real store, so a probe that inspects real
 * product state still inspects it.
 *
 * This is deliberately NOT a global switch and NOT an env var: it is a
 * function that must be called, in-process, by the runner. Nothing else in
 * the product can enter it by accident, and a request thread cannot set it
 * for another request, because a Vercel instance serves one request at a time
 * and the runner restores the previous scope in a `finally`.
 */
/* One hour: long enough for any single probe run, short enough that the
   bytes expire on their own instead of being remembered. */
const PROBE_SCOPE_TTL_MS = 3600_000;

let probeScope = null;

/** Enter a scoped, throwaway view of the store. Returns an exit function. */
export function enterProbeScope(label = 'probe') {
  const previous = probeScope;
  const nonce = createHash('sha1')
    .update(`${label}:${process.pid}:${Date.now()}:${Math.random()}`)
    .digest('hex')
    .slice(0, 16);
  probeScope = { nonce, writes: new Map() };
  return function exit() {
    probeScope = previous;
  };
}

/** Which scope is active, if any — published so a report can say so. */
export const currentProbeScope = () => (probeScope ? probeScope.nonce : null);

/* The probe runner's children are separate processes, so they cannot inherit
   the parent's scope through a variable. It passes a nonce in the environment
   instead, and each child enters its own throwaway scope at load.
 *
 * This is an env var, and the reason it is allowed to be one is that it can
 * only ever make the process FORGET writes, never remember ones it did not
 * make: a scoped write lands in a namespace that expires in an hour. So an
 * attacker or a mistake that sets it cannot turn a red probe green — it can
 * only make a probe's writes disappear, which makes a probe FAIL. The
 * dangerous env var would be one that changes a VERDICT; that is exactly what
 * `providerNeedOf` refuses to read. */
const scopeFromEnv = String(process.env.PRODUCT_ARC_PROBE_SCOPE || '').trim();
if (scopeFromEnv) probeScope = { nonce: scopeFromEnv, writes: new Map() };

export async function storeGet(key, fallback = null) {
  /* Inside a probe scope, a key the scope itself wrote reads back from the
     scope. Everything else falls through, so a probe inspecting real product
     state still sees the real product state. */
  if (probeScope && probeScope.writes.has(key)) return probeScope.writes.get(key);
  if (intentAiPersistenceActive() && isIntentAiDurableKey(key)) return intentAiPersistenceBackend().get(key, fallback);
  const local = mem.get(key);
  if (local !== undefined) return local;
  if (blobConfigured()) {
    const v = await blobGet(`kv:${key}`);
    if (v !== null && v !== undefined) {
      mem.set(key, v);
      return v;
    }
  }
  const fromTmp = tmpGet(key);
  if (fromTmp !== undefined) {
    mem.set(key, fromTmp);
    return fromTmp;
  }
  return fallback;
}

/**
 * Read through the durable backend even when this warm process has a cached
 * value. Ordinary app preferences can tolerate a warm cache; payment/order
 * state cannot, because a webhook may have advanced the record on another
 * serverless instance. This helper remains a read only — callers that need a
 * compare-and-set transition must also take an Upstash atomic lease.
 */
export async function storeGetFresh(key, fallback = null) {
  if (probeScope && probeScope.writes.has(key)) return probeScope.writes.get(key);
  if (intentAiPersistenceActive() && isIntentAiDurableKey(key)) return intentAiPersistenceBackend().get(key, fallback);
  if (blobConfigured()) {
    const v = await blobGet(`kv:${key}`);
    if (v !== null && v !== undefined) {
      mem.set(key, v);
      return v;
    }
    return fallback;
  }
  return mem.has(key) ? mem.get(key) : fallback;
}

/**
 * Persist one key.
 *
 * `ttlMs` defaults to a year, which is right for records that ARE the product
 * (a points ledger, an order). Callers holding derived or perishable state —
 * an assistant's memory, a rolling alert list — pass a shorter TTL so a finite
 * store budget is not spent remembering things nobody will read again.
 *
 * The budget matters: Upstash is metered on storage, and the cheapest byte is
 * the one that expires on its own.
 */
export async function storeSet(key, value, ttlMs = YEAR, options = {}) {
  if (probeScope) {
    /* Keep it in memory for the duration of the run, and mirror it into the
       durable tier under a nonce so a probe on a later instance can still
       read it mid-run. The TTL is short on purpose: it exists to be garbage
       and must not occupy the metered store. */
    probeScope.writes.set(key, value);
    const scopedKey = `probe:${probeScope.nonce}:${key}`;
    tmpSet(scopedKey, value, PROBE_SCOPE_TTL_MS);
    if (blobConfigured()) await blobSet(`kv:${scopedKey}`, value, PROBE_SCOPE_TTL_MS);
    return value;
  }
  // Persist BEFORE acknowledging, with no RAM/remote fallback on disk errors.
  if (intentAiPersistenceActive() && isIntentAiDurableKey(key)) return intentAiPersistenceBackend().set(key, value, ttlMs, options);
  if (!options.durableFirst) { mem.set(key, value); tmpSet(key, value, ttlMs); }
  if (blobConfigured()) {
    const persisted = await blobSet(`kv:${key}`, value, ttlMs);
    // A configured provider is a durability contract, not a best-effort cache.
    // Propagate a failed REST/Blob write so probes cannot report stored:true
    // merely because credentials were present while the provider was paused,
    // unreachable or rejected them.
    if (!persisted) throw new Error('DURABLE_STORE_WRITE_FAILED');
  }
  // Financial callers must not publish unacknowledged writes locally.
  if (options.durableFirst) { mem.set(key, value); tmpSet(key, value, ttlMs); }
  return value;
}

/** A sane TTL for derived, re-computable, per-account state. Env-tunable. */
export const EPHEMERAL_TTL_MS = Number(process.env.STORE_EPHEMERAL_TTL_MS || 30 * 24 * 3600_000);

/* -------------------------------------------------------------------------- */
/* points were never stored here                                               */
/* -------------------------------------------------------------------------- */
/*
 * `readLeaderboard` and `submitScore` used to live here, backing a public
 * ranking board. The board was replaced by a private per-device points screen
 * (see src/pages/Leaderboard.jsx) and the two routes that called these were
 * deleted from server/app.js.
 *
 * These are removed rather than left exported and unused. An exported writer
 * that accepts a display name plus a score, still wired to durable storage, is
 * one import away from silently resurrecting the collection the product just
 * promised it does not do. Unused code gets re-imported; that is the whole
 * reason the fifty invented leaderboard names were deleted rather than
 * commented out.
 */

/* -------------------------------------------------------------------------- */
/* push subscriptions                                                          */
/* -------------------------------------------------------------------------- */

const PUSH_KEY = 'push:subs:v1';
const MAX_SUBS = 20000;

export async function readSubscriptions() {
  const subs = await storeGet(PUSH_KEY, []);
  return Array.isArray(subs) ? subs : [];
}

export async function addSubscription(subscription, lang = 'fa') {
  if (!subscription?.endpoint) throw new Error('BAD_SUBSCRIPTION');
  const subs = await readSubscriptions();
  if (subs.some((s) => s.endpoint === subscription.endpoint)) return { added: false, total: subs.length };
  if (subs.length >= MAX_SUBS) return { added: false, total: subs.length, full: true };

  subs.push({ ...subscription, lang: String(lang).slice(0, 5), at: Date.now() });
  await storeSet(PUSH_KEY, subs);
  return { added: true, total: subs.length };
}

export async function removeSubscription(endpoint) {
  const subs = await readSubscriptions();
  const next = subs.filter((s) => s.endpoint !== endpoint);
  await storeSet(PUSH_KEY, next);
  return { removed: subs.length - next.length, total: next.length };
}

/* -------------------------------------------------------------------------- */
/* FCM device tokens                                                           */
/*                                                                             */
/* Stored separately from web-push subscriptions because they are a different  */
/* shape and a different transport. A device can legitimately appear in both   */
/* lists (PWA installed AND the APK installed); the shared notification `tag`  */
/* collapses the duplicate in the OS shade rather than showing it twice.       */
/* -------------------------------------------------------------------------- */

const FCM_KEY = 'push:fcm:v1';

export async function readFcmTokens() {
  const rows = await storeGet(FCM_KEY, []);
  return Array.isArray(rows) ? rows : [];
}

export async function addFcmToken(token, lang = 'fa') {
  // FCM registration tokens are long opaque strings; a short value is a bug or
  // an attempt to poison the list, and storing it would waste a send forever.
  if (typeof token !== 'string' || token.length < 40) throw new Error('BAD_TOKEN');
  const rows = await readFcmTokens();
  if (rows.some((r) => r.token === token)) return { added: false, total: rows.length };
  if (rows.length >= MAX_SUBS) return { added: false, total: rows.length, full: true };

  rows.push({ token, lang: String(lang).slice(0, 5), at: Date.now() });
  await storeSet(FCM_KEY, rows);
  return { added: true, total: rows.length };
}

export async function removeFcmToken(token) {
  const rows = await readFcmTokens();
  const next = rows.filter((r) => r.token !== token);
  await storeSet(FCM_KEY, next);
  return { removed: rows.length - next.length, total: next.length };
}
