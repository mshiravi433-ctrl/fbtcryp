/**
 * FBT CENTRAL INTELLIGENCE OS — Central Capability Manager (§8).
 * ---------------------------------------------------------------------------
 * The brain must ALWAYS know what is actually available:
 *   AVAILABLE / DEGRADED / READ_ONLY / UNAVAILABLE
 * and it must never claim a capability that does not exist. Statuses come
 * from live health checks of the real adapters (with a short cache so a
 * chatty client cannot DDoS upstream providers through us), plus the error
 * ledger: repeated recent failures downgrade a module until it recovers.
 */
import { getModule, listModules, registeredModuleIds } from './registry.js';
import { withTimeout } from './errorEngine.js';
import { upstashConfigured, upstashGetAtomic, upstashSetAtomic } from '../blobCache.js';

const HEALTH_CACHE_MS = 30_000;
const healthCache = new Map(); // module -> { result, at }
const errorLedger = new Map(); // module -> [{at, category}]

/**
 * ─── WHY THIS CACHE IS SHARED, NOT JUST LOCAL (item 2) ──────────────────────
 * The cache exists so a chatty client cannot DDoS an upstream provider through
 * us. A per-process Map only keeps that promise for the instance that happened
 * to make the call: five lambdas cold-starting means five independent 9-second
 * upstream probes for the same module, and — worse — five different answers to
 * "is this module available?" for the same second.
 *
 * With a Redis backend both become one answer shared by every instance. Without
 * one, the local Map still works and `healthCacheBackend()` below says plainly
 * that the cache is per-instance, so status endpoints can report it instead of
 * implying a global truth they cannot see.
 */
const HEALTH_REDIS_PREFIX = 'central:health:v1:';
const HEALTH_REDIS_TTL_MS = HEALTH_CACHE_MS * 2;

/** Honest description of what the health cache is actually backed by. */
export function healthCacheBackend() {
  const shared = upstashConfigured();
  return {
    shared,
    backend: shared ? 'upstash-redis' : 'memory',
    scope: shared ? 'all-instances' : 'per-instance',
    caveat: shared ? null : 'health is cached per lambda; a cold start re-probes upstream'
  };
}

async function readSharedHealth(moduleId) {
  try {
    if (!upstashConfigured()) return null;
    const row = await upstashGetAtomic(`${HEALTH_REDIS_PREFIX}${moduleId}`);
    if (!row || typeof row.at !== 'number') return null;
    if (Date.now() - row.at >= HEALTH_CACHE_MS) return null;
    return row.result || null;
  } catch {
    return null;
  }
}

async function writeSharedHealth(moduleId, result) {
  try {
    if (!upstashConfigured()) return false;
    await upstashSetAtomic(`${HEALTH_REDIS_PREFIX}${moduleId}`, { result, at: Date.now() }, HEALTH_REDIS_TTL_MS);
    return true;
  } catch {
    return false;
  }
}

export function noteModuleError(moduleId, category = 'UNKNOWN') {
  const now = Date.now();
  const rows = (errorLedger.get(moduleId) || []).filter((r) => now - r.at < 10 * 60_000);
  rows.push({ at: now, category });
  errorLedger.set(moduleId, rows);
}

export function noteModuleSuccess(moduleId) {
  errorLedger.delete(moduleId);
  healthCache.delete(moduleId);
}

async function probeModule(adapter, ctx) {
  const cached = healthCache.get(adapter.id);
  if (cached && Date.now() - cached.at < HEALTH_CACHE_MS) return cached.result;

  /* Another instance may have probed this module seconds ago. Trusting its
     answer is the whole point of a shared cache: it turns N cold-start probes
     into one, and guarantees two clients in the same 30s see one status. */
  const shared = await readSharedHealth(adapter.id);
  if (shared) {
    healthCache.set(adapter.id, { result: shared, at: Date.now() });
    return shared;
  }

  let result;
  try {
    const h = await withTimeout(adapter.healthCheck({}, ctx || {}), 9000, `health:${adapter.id}`);
    result = { status: h?.status || (h?.ok ? 'AVAILABLE' : 'DEGRADED'), ok: h?.ok !== false, reason: h?.reason || null, at: Date.now() };
  } catch (err) {
    result = { status: 'DEGRADED', ok: false, reason: String(err?.message || 'HEALTH_TIMEOUT').slice(0, 120), at: Date.now() };
  }
  healthCache.set(adapter.id, { result, at: Date.now() });
  await writeSharedHealth(adapter.id, result);
  return result;
}

function downgradeByErrors(status, moduleId) {
  const recent = (errorLedger.get(moduleId) || []).length;
  if (recent >= 5) return { status: 'UNAVAILABLE', reason: `${recent} errors in 10m`, downgraded: true };
  if (recent >= 2 && status === 'AVAILABLE') return { status: 'DEGRADED', reason: `${recent} recent errors`, downgraded: true };
  return null;
}

/** Full capability map for every registered module. */
export async function capabilityReport(ctx = null) {
  const ids = registeredModuleIds();
  const entries = await Promise.all(ids.map(async (id) => {
    const adapter = getModule(id);
    const probe = await probeModule(adapter, ctx);
    const downgrade = downgradeByErrors(probe.status, id);
    const status = downgrade ? downgrade.status : probe.status;
    return [id, {
      status,
      reason: downgrade ? downgrade.reason : probe.reason,
      permissionLevel: adapter.permissionLevel,
      operations: adapter.capabilities?.()?.operations || [],
      dependsOn: adapter.dependsOn
    }];
  }));
  return Object.fromEntries(entries);
}

/** Single-module status, synchronous-ish path for the hot router loop. */
export async function capabilityOf(moduleId, ctx = null) {
  const adapter = getModule(moduleId);
  if (!adapter) return { status: 'UNAVAILABLE', reason: 'MODULE_NOT_REGISTERED' };
  const probe = await probeModule(adapter, ctx);
  const downgrade = downgradeByErrors(probe.status, adapter.id);
  return downgrade ? { ...probe, ...downgrade } : probe;
}

export function testResetCapabilities() { healthCache.clear(); errorLedger.clear(); }
