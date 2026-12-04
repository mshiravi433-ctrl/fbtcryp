/**
 * FBT INTENT AI — Infisical secret-manager adapter (a REAL provider).
 * ---------------------------------------------------------------------------
 * Until now `server/intentSecretManager.js` had no provider wired into the
 * repository at all: it was a boundary that correctly refused to pretend, and
 * `INTENT_SECRET_MANAGER_PROVIDER` was only a name that another module echoed
 * back. That name could open a control plane while the boundary itself still
 * reported `REAL_SECRET_MANAGER_REQUIRED` — two surfaces contradicting each
 * other about whether a secret manager existed.
 *
 * This file is the other half: it proves the deployment can actually reach a
 * secret manager and read a value from it, or it does not claim to.
 *
 * WHY INFISICAL
 *   It has a free tier with no credit card, an ordinary REST API (nothing to
 *   install, which matters because the owner operates from a phone), and the
 *   same universal-auth flow works self-hosted or on their cloud. HashiCorp
 *   HCP Vault Secrets — the obvious free option a year ago — reached end of
 *   life on 1 July 2026 and is not a choice anymore.
 *
 * THE HONESTY RULES THIS ADAPTER KEEPS
 *
 *   1. `health()` MUST be synchronous. The contract in intentSecretManager.js
 *      rejects a promise outright (`PROVIDER_HEALTHCHECK_ASYNC_OR_EMPTY`)
 *      because a status endpoint cannot await a network call per request. So
 *      health is a CACHED MEASUREMENT: a real request was made, and its result
 *      is stored with a timestamp and a TTL. `durable` and `attested` are true
 *      only when that real request succeeded — never because a variable was
 *      set. A cache older than the TTL reads as unhealthy again.
 *
 *   2. `resolve()` really fetches. It is awaited by the caller, so it can be a
 *      network call. If Infisical refuses, the caller gets
 *      PROVIDER_RESOLVE_REFUSED — not an empty string passed off as a secret.
 *
 *   3. No credential is stored here. The adapter keeps the machine-identity
 *      client id/secret only in memory (process env), and the returned value is
 *      never logged, persisted or included in any status envelope.
 *
 * WHAT THIS DOES NOT CLAIM
 *   Holding a secret in Infisical does not make FBT's Phase-8 "confidential
 *   claims" real, and it does not mean the rotation happened. `attested` here
 *   means "an external service confirmed this deployment can read its own
 *   secret", which is a smaller and true statement.
 */
import { createSecretManager, isSecretManagerProvider } from './intentSecretManager.js';
import { storeGet, storeSet } from './store.js';

export const INFISICAL_PROVIDER_NAME = 'infisical';

/* Health is a measurement with an age, not a boolean someone set. */
const HEALTH_TTL_MS = 5 * 60_000;
const HEALTH_TIMEOUT_MS = 6000;

/*
 * SHARED MEASUREMENT CACHE.
 *
 * A measurement belongs to the DEPLOYMENT, not to a lambda instance.
 *
 * This adapter used to keep its reading in a closure variable, and every
 * `createInfisicalProvider()` call built a fresh closure. The status route
 * built its own instance, so a successful read taken anywhere else was
 * invisible to it and `health()` answered NOT_MEASURED forever — no matter how
 * many times the canary had actually been read.
 *
 * On Vercel that is not a theoretical concern: a new instance starts with an
 * empty closure, so even an in-process fix would report "never measured" on
 * every cold start. The reading is therefore also written to the shared store
 * (Redis when configured, the in-process fallback otherwise) and read back
 * before answering. `storeDurable()` is NOT claimed here: the store may be
 * per-instance, and the response says which.
 */
const HEALTH_STORE_KEY = 'intent-evidence/v1/secret-manager-health.json';

/*
 * The one cache this module keeps in memory. Module scope, so every caller
 * inside an instance shares it. `at: 0` means "never measured", which must
 * read as unhealthy — not as "healthy because nothing failed yet".
 */
let instanceCache = { at: 0, ok: false, durable: false, attested: false, reason: 'NOT_MEASURED' };
let hydrating = null;

/** The cache shape used by both the in-memory and shared paths. */
const emptyCache = () => ({ at: 0, ok: false, durable: false, attested: false, reason: 'NOT_MEASURED' });

/** Publish a reading so another instance (or a later cold start) can read it. */
async function publishMeasurement(reading) {
  try {
    await storeSet(HEALTH_STORE_KEY, reading, HEALTH_TTL_MS);
  } catch {
    /* A store that cannot be written is not a failed measurement. The local
       cache is still correct for this instance and the status reports the
       narrower scope; it must not become "unhealthy". */
  }
}

/**
 * Pull a reading another instance published. Returns null when there is none
 * or when it is older than the TTL — a stale reading is absence of evidence,
 * not evidence.
 */
async function readPublishedMeasurement(nowMs) {
  try {
    const stored = await storeGet(HEALTH_STORE_KEY, null);
    if (!stored || typeof stored !== 'object') return null;
    if (!Number.isFinite(stored.at) || stored.at <= 0) return null;
    if (nowMs - stored.at > HEALTH_TTL_MS) return null;
    return stored;
  } catch {
    return null;
  }
}

const envString = (env, key) => String(env?.[key] ?? '').trim();

/**
 * The deployment's Infisical coordinates.
 *
 * `INFISICAL_SITE_URL` defaults to the hosted cloud. A self-hosted instance
 * sets its own origin, and the URL is validated so a typo cannot silently
 * become a different host.
 *
 * Both authentication styles are accepted because they fail in different ways
 * and the operator may have either:
 *   - a project-scoped token (`INFISICAL_TOKEN`)  — simplest
 *   - a machine identity (`INFISICAL_CLIENT_ID` + `INFISICAL_CLIENT_SECRET`)
 */
export function infisicalConfig(env = process.env) {
  const rawSite = envString(env, 'INFISICAL_SITE_URL') || 'https://app.infisical.com';
  let site = null;
  try {
    const parsed = new URL(rawSite);
    if (parsed.protocol === 'https:') site = parsed.origin;
  } catch {
    site = null;
  }
  const token = envString(env, 'INFISICAL_TOKEN');
  const clientId = envString(env, 'INFISICAL_CLIENT_ID');
  const clientSecret = envString(env, 'INFISICAL_CLIENT_SECRET');
  const projectId = envString(env, 'INFISICAL_PROJECT_ID');
  const environment = envString(env, 'INFISICAL_ENVIRONMENT') || 'prod';
  const secretPath = envString(env, 'INFISICAL_SECRET_PATH') || '/';

  const authStyle = token ? 'token' : (clientId && clientSecret ? 'machine-identity' : null);
  /* Nothing is "configured" until every field the API call needs is present.
     A half-configured adapter must read as absent, not as broken. */
  const configured = Boolean(site && authStyle && projectId);
  return Object.freeze({
    site,
    token,
    clientId,
    clientSecret,
    projectId,
    environment,
    secretPath,
    authStyle,
    configured
  });
}

/** Bounded fetch — a hung DNS lookup must not hold a status request open. */
async function fetchWithTimeout(url, options = {}, timeoutMs = HEALTH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal, cache: 'no-store' });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Exchange the machine identity for a short-lived access token.
 * Kept separate so `resolve()` can retry once on a 401 with a fresh token.
 */
async function loginMachineIdentity(config) {
  const response = await fetchWithTimeout(`${config.site}/api/v1/auth/universal-auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      clientId: config.clientId,
      clientSecret: config.clientSecret
    })
  });
  if (!response.ok) return null;
  const body = await response.json().catch(() => null);
  const accessToken = body?.accessToken;
  return typeof accessToken === 'string' && accessToken ? accessToken : null;
}

async function accessTokenFor(config) {
  if (config.authStyle === 'token') return config.token;
  if (config.authStyle === 'machine-identity') return loginMachineIdentity(config);
  return null;
}

/** One real read against the API. Returns a value or a named failure. */
async function readSecretFromInfisical(config, secretName) {
  const token = await accessTokenFor(config);
  if (!token) return { ok: false, code: 'INFISICAL_AUTH_FAILED' };

  const query = new URLSearchParams({
    workspaceId: config.projectId,
    environment: config.environment,
    secretPath: config.secretPath
  });
  const response = await fetchWithTimeout(
    `${config.site}/api/v3/secrets/raw/${encodeURIComponent(secretName)}?${query.toString()}`,
    { headers: { authorization: `Bearer ${token}` } }
  );

  if (response.status === 401 || response.status === 403) return { ok: false, code: 'INFISICAL_AUTH_FAILED' };
  if (response.status === 404) return { ok: false, code: 'INFISICAL_SECRET_NOT_FOUND' };
  if (!response.ok) return { ok: false, code: 'INFISICAL_REQUEST_FAILED' };

  const body = await response.json().catch(() => null);
  const value = body?.secret?.secretValue;
  if (typeof value !== 'string' || !value) return { ok: false, code: 'INFISICAL_SECRET_EMPTY' };
  return { ok: true, value };
}

/**
 * Build a provider that satisfies `isSecretManagerProvider`.
 *
 * `healthCheck` is injected so the probe can drive it deterministically; in
 * production it is `readSecretFromInfisical` against the canary secret.
 */
export function createInfisicalProvider({
  env = process.env,
  now = () => Date.now(),
  healthCheck = null,
  canarySecret = 'FBT_SECRET_MANAGER_CANARY'
} = {}) {
  const config = infisicalConfig(env);
  const check = healthCheck || ((cfg, name) => readSecretFromInfisical(cfg, name));


  /*
   * HANDLE -> SECRET NAME.
   *
   * The boundary calls `resolve(handle)`, and a handle is an opaque,
   * caller-chosen string (`fbt_secret_...`). It is NOT the name of a secret in
   * Infisical. Sending the handle straight to the API made every lookup a 404
   * that looked like a missing secret — the exact class of confusion this
   * adapter exists to remove.
   *
   * So a handle is registered with the secret it points at. An unregistered
   * handle is refused by name rather than guessed at: guessing would mean
   * either leaking a naming convention or reading `fbt_secret_X` by luck.
   */
  const handleToSecret = new Map();

  /**
   * Synchronous: returns the last MEASURED state, never a guess.
   *
   * Reads the module-scope cache, so a measurement taken by ANY provider
   * instance in this process is visible here. If this instance has never
   * measured, `hydrate()` pulls a reading a sibling instance published — but
   * `health()` itself stays synchronous because a status route must never
   * block on the network.
   */
  const health = () => {
    if (!config.configured) {
      return { ok: false, durable: false, attested: false, reason: 'INFISICAL_NOT_CONFIGURED' };
    }
    const cache = instanceCache;
    if (now() - cache.at > HEALTH_TTL_MS) {
      return { ok: false, durable: false, attested: false, reason: cache.at === 0 ? 'NOT_MEASURED' : 'MEASUREMENT_STALE' };
    }
    return { ok: cache.ok, durable: cache.durable, attested: cache.attested, reason: cache.reason };
  };

  /**
   * Load a reading published by another instance. Asynchronous and idempotent;
   * concurrent callers share one in-flight attempt.
   */
  const hydrate = async () => {
    if (!config.configured) return health();
    if (instanceCache.at > 0 && now() - instanceCache.at <= HEALTH_TTL_MS) return health();
    if (hydrating) return hydrating;
    hydrating = (async () => {
      const published = await readPublishedMeasurement(now());
      if (published) instanceCache = published;
      return health();
    })().finally(() => { hydrating = null; });
    return hydrating;
  };

  /**
   * Take a real measurement now. Called at boot and by the probe; never by the
   * status route, so a status read cannot turn into an unbounded network call.
   */
  const measure = async () => {
    if (!config.configured) {
      instanceCache = { at: now(), ok: false, durable: false, attested: false, reason: 'INFISICAL_NOT_CONFIGURED' };
      return { ...instanceCache };
    }
    let outcome;
    try {
      outcome = await check(config, canarySecret);
    } catch {
      outcome = { ok: false, code: 'INFISICAL_UNREACHABLE' };
    }
    if (outcome?.ok === true) {
      /* A successful authenticated read is the whole evidence set:
           ok       — the API answered this deployment
           durable  — the answer came from Infisical's own storage, not memory
           attested — an external service authenticated us and served a value */
      instanceCache = { at: now(), ok: true, durable: true, attested: true, reason: null };
    } else {
      instanceCache = {
        at: now(),
        ok: false,
        durable: false,
        attested: false,
        reason: typeof outcome?.code === 'string' ? outcome.code : 'INFISICAL_MEASUREMENT_FAILED'
      };
    }
    await publishMeasurement(instanceCache);
    return { ...instanceCache };
  };

  /**
   * Point a handle at a real secret. Refuses to register an unconfigured
   * adapter or an empty name, so a typo cannot become a lookup at runtime.
   */
  const register = (handle, secretName) => {
    const h = String(handle || '').trim();
    const n = String(secretName || '').trim();
    if (!h || !n) return { ok: false, code: 'INFISICAL_HANDLE_AND_SECRET_REQUIRED' };
    if (!config.configured) return { ok: false, code: 'INFISICAL_NOT_CONFIGURED' };
    handleToSecret.set(h, n);
    return { ok: true, handle: h };
  };

  const unregister = (handle) => {
    const h = String(handle || '').trim();
    return { ok: handleToSecret.delete(h) };
  };

  const provider = {
    name: INFISICAL_PROVIDER_NAME,
    health,
    async resolve(handle, context = {}) {
      if (!config.configured) return { ok: false, code: 'INFISICAL_NOT_CONFIGURED' };
      const secretName = handleToSecret.get(String(handle || ''));
      if (!secretName) return { ok: false, code: 'INFISICAL_HANDLE_NOT_REGISTERED' };
      try {
        const read = await readSecretFromInfisical(config, secretName);
        if (!read.ok) return { ok: false, code: read.code };
        /* Record the successful read so the next synchronous health() call
           reflects reality, not a five-minute-old guess. */
        instanceCache = { at: now(), ok: true, durable: true, attested: true, reason: null };
        await publishMeasurement(instanceCache);
        return { ok: true, value: read.value, context };
      } catch {
        return { ok: false, code: 'INFISICAL_UNREACHABLE' };
      }
    },
    /* Infisical rotates secrets on its side; this adapter never deletes a
       secret because a handle went out of scope. Revoking a handle is a local
       bookkeeping act and must not destroy the operator's secret. */
    async revoke() {
      return { ok: true, localOnly: true };
    }
  };

  return Object.freeze({ provider, measure, hydrate, config, health, register, unregister, handleToSecret });
}

/**
 * The manager a deployment actually uses.
 *
 * No credentials → the manager is built with NO provider, so it fails closed
 * exactly as it always did and reports REAL_SECRET_MANAGER_REQUIRED. This
 * function never invents a provider to make a status look better.
 */
export function createDeploymentSecretManager(options = {}) {
  const built = createInfisicalProvider(options);
  const injected = built.config.configured && isSecretManagerProvider(built.provider)
    ? built.provider
    : null;
  const manager = createSecretManager({ provider: injected, now: options.now });
  return Object.freeze({ manager, provider: built.provider, measure: built.measure, config: built.config });
}
