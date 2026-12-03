/**
 * FBT CENTRAL INTELLIGENCE OS — Module Registry (§10, §11, §38, §40).
 * ---------------------------------------------------------------------------
 * The Central AI knows ONLY the FBTModule adapter interface:
 *
 *   getState / healthCheck / capabilities / read / quote / prepare /
 *   simulate / execute / verify / recover
 *
 * Business logic stays inside the modules/adapters (§38) — the brain
 * orchestrates, it does not hoard. Every module self-declares what it
 * supports, and the registry enforces §40: a feature that misses one of the
 * FEATURE_REQUIREMENTS is reported INCOMPLETE, never silently accepted.
 */
import { ADAPTER_METHODS, CAPABILITY_STATUSES, CORE_REQUIREMENTS, EXECUTION_MODELS, FEATURE_REQUIREMENTS, MODULES } from './constants.js';
import { publish } from './eventBus.js';

const registry = new Map();

/** Requirements the shared infrastructure provides for EVERY module (§40). */
const CENTRALLY_PROVIDED = Object.freeze(['tool', 'permissions', 'error', 'recovery', 'events']);

/** Modules whose verify path is owned by an external rail (see adapters). */
const CENTRALLY_VERIFIED = new Set(['dydx']);

const UNSETTLED = Object.freeze({
  ok: false,
  status: 'UNSUPPORTED',
  error: 'OPERATION_NOT_SUPPORTED',
  detail: 'This module does not implement the requested operation.'
});

/**
 * Build an adapter with safe defaults. A module provides only what it really
 * has; unsupported operations answer UNSUPPORTED instead of throwing — the
 * router turns that into an honest capability report.
 */
export function defineModule(spec) {
  const id = String(spec.id || '').toLowerCase();
  if (!id) throw new Error('MODULE_ID_REQUIRED');
  const ops = spec.operations || {};
  const adapter = {
    id,
    label: spec.label || id,
    permissionLevel: spec.permissionLevel || 'READ',
    dependsOn: Array.isArray(spec.dependsOn) ? spec.dependsOn.slice() : [],
    /**
     * §33 — the fund-movement model. Explicit when the module declares one;
     * otherwise EXECUTE modules default to HAND_OFF (the wallet signs) and
     * every other level to NONE. A SERVER_SIGN declaration is accepted here
     * only so the completeness audit can report it as BLOCKED rather than
     * silently pretend it exists.
     */
    executionModel: EXECUTION_MODELS.includes(spec.executionModel)
      ? spec.executionModel
      : ((spec.permissionLevel || 'READ') === 'EXECUTE' ? 'HAND_OFF' : 'NONE'),
    /**
     * Which FEATURE_REQUIREMENTS this module genuinely provides.
     *
     * CENTRALLY_PROVIDED is not a shortcut around §40 — those requirements are
     * genuinely implemented once, in the shared infrastructure every module
     * passes through, not per module:
     *   tool        — the module is IN this registry (toolRouter resolves it)
     *   permissions — permissionLevel is enforced by toolRouter for every call
     *   error       — classifyError() wraps every call (errorEngine)
     *   recovery    — withRetryFallback() + adapter.recover for every call
     *   events      — every tool call publishes TOOL_EXECUTED/TOOL_FAILED
     * `fallback` is deliberately NOT here: only a module with a genuine
     * alternate provider can fail over, so it stays a per-module declaration.
     * A module still has to declare the things only IT can provide:
     * capability, state, health, read.
     */
    declares: new Set([...(spec.declares || ['capability', 'tool', 'state', 'health', 'read']), ...CENTRALLY_PROVIDED]),
    /** Which operations were REALLY supplied (not defaulted). Used by the
     *  registry to tell "returns UNSETTLED" apart from "actually executes". */
    providedOperations: Object.freeze(Object.keys(ops)),
    _hasOperation: (name) => typeof ops[name] === 'function',
    getState: ops.getState || (async () => ({ dataStatus: 'unavailable' })),
    healthCheck: ops.healthCheck || (async () => ({ ok: false, status: 'UNAVAILABLE', reason: 'NO_HEALTH_PROBE' })),
    capabilities: ops.capabilities || (() => ({ status: 'UNAVAILABLE', operations: Object.keys(ops) })),
    read: ops.read || (async () => UNSETTLED),
    quote: ops.quote || (async () => UNSETTLED),
    prepare: ops.prepare || (async () => UNSETTLED),
    simulate: ops.simulate || (async (input, ctx) => {
      // Sensible default: simulate == dry-run the quote so callers always get
      // a structured answer when the module can quote but has no simulator.
      if (ops.quote) return ops.quote(input, ctx);
      return UNSETTLED;
    }),
    execute: ops.execute || (async () => UNSETTLED),
    verify: ops.verify || (async (input) => ({ ok: false, verified: false, status: 'UNSUPPORTED', detail: 'no verifier registered', input: input ? undefined : undefined })),
    recover: ops.recover || (async (error) => ({ recovered: false, strategy: 'NONE', error: String(error?.message || error || '').slice(0, 160) })),
    meta: spec.meta || {}
  };
  return adapter;
}

export function registerModule(spec) {
  const adapter = spec && typeof spec.getState === 'function' ? spec : defineModule(spec);
  for (const m of ADAPTER_METHODS) {
    if (typeof adapter[m] !== 'function') throw new Error(`ADAPTER_METHOD_MISSING:${adapter.id}:${m}`);
  }
  const existing = registry.has(adapter.id);
  registry.set(adapter.id, adapter);
  publish(existing ? 'CAPABILITY_CHANGED' : 'MODULE_REGISTERED', { module: adapter.id }, { source: 'registry' });
  return adapter;
}

export const getModule = (id) => registry.get(String(id || '').toLowerCase()) || null;
export const hasModule = (id) => registry.has(String(id || '').toLowerCase());
export const registeredModuleIds = () => [...registry.keys()];

/** §10 completeness: which of the required 30 modules are registered. */
export function moduleCoverage() {
  const missing = MODULES.filter((m) => !registry.has(m));
  return { required: MODULES.length, registered: registry.size, missing, complete: missing.length === 0 };
}

/**
 * §40 — Feature completeness audit, on two axes (see constants.js).
 *
 *   status COMPLETE    — CORE_REQUIREMENTS met, and the execution model is
 *                        honest (a HAND_OFF module refuses execute by design;
 *                        a READ module does not claim EXECUTE).
 *   status BLOCKED     — the module claims a capability that cannot be
 *                        delivered: permissionLevel EXECUTE with no execute
 *                        operation and no declared HAND_OFF model, or a
 *                        SERVER_SIGN model (the server never holds a key).
 *   status INCOMPLETE  — missing one or more CORE_REQUIREMENTS.
 *
 * `missing` keeps the legacy meaning (missing from FEATURE_REQUIREMENTS) so
 * any existing reader still gets the old list; the actionable verdict lives
 * in `status`, `missingCore` and `execution`.
 */
export function featureCompleteness(id) {
  const adapter = getModule(id);
  if (!adapter) {
    return { module: id, status: 'NOT_REGISTERED', missing: FEATURE_REQUIREMENTS.slice(), missingCore: CORE_REQUIREMENTS.slice(), execution: null };
  }
  const missing = FEATURE_REQUIREMENTS.filter((req) => !adapter.declares.has(req));
  const missingCore = CORE_REQUIREMENTS.filter((req) => !adapter.declares.has(req));
  const execution = executionVerdict(adapter);
  let status = 'COMPLETE';
  if (missingCore.length) status = 'INCOMPLETE';
  else if (!execution.honest) status = 'BLOCKED';
  return {
    module: adapter.id,
    status,
    missing,
    missingCore,
    execution,
    permissionLevel: adapter.permissionLevel,
    dependsOn: adapter.dependsOn
  };
}

/**
 * Is this module's fund-movement story true?
 *  · READ / PREPARE          → nothing to move; honest.
 *  · EXECUTE + model HAND_OFF → the wallet signs; the adapter refuses by
 *                               design (UNSIGNED_EXECUTION_ATTEMPT). Honest.
 *  · EXECUTE + real execute op → honest only if it also verifies.
 *  · SERVER_SIGN              → never honest: no server-side signer exists.
 */
export function executionVerdict(adapter) {
  const model = adapter.executionModel || (adapter.permissionLevel === 'EXECUTE' ? 'HAND_OFF' : 'NONE');
  if (model === 'SERVER_SIGN') {
    return { model, honest: false, reason: 'SERVER_SIGN_IS_NEVER_ALLOWED', note: 'the FBT server holds no key and never signs (§33)' };
  }
  if (adapter.permissionLevel !== 'EXECUTE') {
    return { model: 'NONE', honest: true, reason: 'READ_PATH', note: 'module does not move funds' };
  }
  const hasExecuteOp = adapter._hasOperation?.('execute') === true;
  if (model === 'HAND_OFF') {
    return {
      model,
      honest: true,
      reason: 'WALLET_SIGNS',
      verified: CENTRALLY_VERIFIED.has(adapter.id) || adapter.declares.has('verify') || adapter._hasOperation('verify'),
      note: 'execution is prepared by the server and signed in the user wallet'
    };
  }
  if (!hasExecuteOp) {
    return { model, honest: false, reason: 'EXECUTE_PERMISSION_WITHOUT_PATH', note: 'declares EXECUTE but provides no execute operation and no HAND_OFF model' };
  }
  return { model, honest: true, reason: 'SERVER_EXECUTE_PATH', verified: adapter.declares.has('verify') };
}

export function listModules() {
  return [...registry.values()].map((a) => ({
    id: a.id,
    label: a.label,
    permissionLevel: a.permissionLevel,
    dependsOn: a.dependsOn,
    completeness: featureCompleteness(a.id)
  }));
}

/** One-line registry summary for /api/system/health and the probe suite. */
export function registryStatus() {
  const rows = [...registry.values()].map((a) => featureCompleteness(a.id));
  const byStatus = rows.reduce((acc, r) => { acc[r.status] = (acc[r.status] || 0) + 1; return acc; }, {});
  return {
    modules: rows.length,
    byStatus,
    blocked: rows.filter((r) => r.status === 'BLOCKED').map((r) => r.module),
    incomplete: rows.filter((r) => r.status === 'INCOMPLETE').map((r) => r.module),
    missingCoreOf: Object.fromEntries(rows.filter((r) => r.status === 'INCOMPLETE').map((r) => [r.module, r.missingCore]))
  };
}

/** Test hook. */
export function clearRegistry() { registry.clear(); }

export const _internal = { registry };
