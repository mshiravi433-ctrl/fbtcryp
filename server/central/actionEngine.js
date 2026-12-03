/**
 * FBT CENTRAL INTELLIGENCE OS — Universal Action Engine (§12, §34).
 * ---------------------------------------------------------------------------
 * Every operation — SWAP, BRIDGE, LEND, BORROW, REPAY, OPEN_FUTURES,
 * DYDX_ORDER, REBALANCE, CREATE_GOAL, SET_ALERT… — is materialised as one
 * Action object with a state machine:
 *
 *   PENDING → CONFIRMED → EXECUTING → VERIFYING → COMPLETED | FAILED
 *                     └→ CANCELLED / REJECTED
 *
 * §34 Anti-Duplicate: an action is keyed by requestId|intentId|executionId.
 * A replayed request returns the SAME action instead of executing twice —
 * double-click can never create a second trade.
 */
import { randomUUID } from 'node:crypto';
import { ACTION_STATES } from './constants.js';
import { storeGet, storeSet } from '../store.js';

const actions = new Map(); // actionId -> record
const dedupe = new Map();  // dedupeKey -> actionId

const dedupeKeyOf = ({ requestId, intentId, executionId }) =>
  [requestId, intentId, executionId].map((v) => String(v ?? '')).join('|');

/**
 * ─── ANTI-DUPLICATE ACROSS INSTANCES ────────────────────────────────────────
 * `dedupe` is a Map, so it only stops a duplicate that arrives at the SAME
 * process. On Vercel two identical requests routinely land on two lambdas at
 * once, and both would create an action — i.e. the user taps «تأیید» twice on a
 * flaky connection and two orders are proposed.
 *
 * `claimRequest()` closes that with an atomic lease when a Redis backend is
 * configured (Upstash `SET NX`, which is a real compare-and-set). Without one
 * there is NO correct answer available — a blob write is last-writer-wins and
 * must never be used as a payment lock — so the code does not pretend: it
 * returns `durable: false` and the caller reports it.
 *
 * The lease is deliberately short. It guards the creation window, not the life
 * of the action; a stale lease expiring lets a genuinely new request through,
 * which is the failure direction we want (a duplicate order is annoying, a
 * permanently blocked user is not).
 */
const REQUEST_LEASE_MS = 90_000;
const requestLeaseKey = (requestId) => `central:reqlease:v1:${String(requestId)}`;

async function claimRequest(requestId, owner) {
  if (!requestId) return { claimed: true, durable: false, reason: 'NO_REQUEST_ID' };
  try {
    const { upstashTrySetIfAbsent, upstashConfigured } = await import('../blobCache.js');
    if (!upstashConfigured()) return { claimed: true, durable: false, reason: 'NO_ATOMIC_BACKEND' };
    const outcome = await upstashTrySetIfAbsent(
      requestLeaseKey(requestId),
      { owner: owner || null, at: Date.now() },
      REQUEST_LEASE_MS
    );
    if (outcome === 'acquired') return { claimed: true, durable: true, reason: null };
    if (outcome === 'held') return { claimed: false, durable: true, reason: 'DUPLICATE_IN_FLIGHT' };
    /* Configured but unreachable. A Redis outage must not become a product
       outage — ordering continues — but the durability claim is withdrawn. */
    return { claimed: true, durable: false, reason: 'LEASE_BACKEND_UNREACHABLE' };
  } catch {
    return { claimed: true, durable: false, reason: 'LEASE_BACKEND_UNREACHABLE' };
  }
}

export async function createAction({ intentId, module, operation, params = {}, requiresConfirmation = true, verificationRequired = true, requestId = null, executionId = null, owner = null }) {
  const key = dedupeKeyOf({ requestId, intentId, executionId });
  const existingId = dedupe.get(key);
  if (existingId && actions.has(existingId)) {
    /* The duplicate WAS blocked — by this process's own table. `durable` means
       "the decision is shared with every instance", which a local hit is not;
       `lease: 'LOCAL_HIT'` says exactly which protection applied. */
    return { action: actions.get(existingId), deduplicated: true, durable: false, lease: 'LOCAL_HIT' };
  }

  /* A request id that this process has never seen may still have been claimed
     by another instance a moment ago. */
  const lease = await claimRequest(requestId, owner);
  if (!lease.claimed) {
    return { action: null, deduplicated: true, durable: true, lease: lease.reason };
  }
  const action = {
    actionId: `act_${randomUUID()}`,
    intentId: intentId || null,
    requestId: requestId || null,
    executionId: executionId || `exec_${randomUUID()}`,
    module,
    operation,
    params,
    owner,
    status: 'PENDING',
    requiresConfirmation,
    verificationRequired,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    history: [{ status: 'PENDING', at: Date.now() }]
  };
  actions.set(action.actionId, action);
  dedupe.set(key, action.actionId);
  if (requestId) dedupe.set(`req|${requestId}`, action.actionId);
  if (executionId) dedupe.set(`exec|${executionId}`, action.actionId);
  return { action, deduplicated: false, durable: lease.durable, lease: lease.reason };
}

export const getAction = (actionId) => actions.get(String(actionId || '')) || null;

export function findActionByRequestId(requestId) {
  const id = dedupe.get(`req|${String(requestId || '')}`);
  return id ? actions.get(id) || null : null;
}

export function transitionAction(actionId, status, extra = {}) {
  const action = actions.get(actionId);
  if (!action) return null;
  if (!ACTION_STATES.includes(status)) throw new Error(`BAD_ACTION_STATE:${status}`);
  const legal = {
    PENDING: ['CONFIRMED', 'CANCELLED', 'REJECTED', 'EXECUTING'],
    CONFIRMED: ['EXECUTING', 'CANCELLED'],
    EXECUTING: ['VERIFYING', 'COMPLETED', 'FAILED', 'CANCELLED'],
    VERIFYING: ['COMPLETED', 'FAILED'],
    COMPLETED: [], FAILED: [], CANCELLED: [], REJECTED: []
  };
  if (!legal[action.status].includes(status)) {
    const err = new Error(`ILLEGAL_ACTION_TRANSITION:${action.status}→${status}`);
    err.code = 'ILLEGAL_ACTION_TRANSITION';
    throw err;
  }
  Object.assign(action, extra, { status, updatedAt: Date.now() });
  action.history.push({ status, at: Date.now(), ...(extra?.note ? { note: extra.note } : {}) });
  return action;
}

export function listActions({ owner = null, limit = 20 } = {}) {
  const rows = [...actions.values()]
    .filter((a) => (owner ? a.owner === owner : true))
    .sort((a, b) => b.createdAt - a.createdAt);
  return rows.slice(0, limit);
}

/** §16 hook: completed actions publish their verification for state refresh. */
export function actionSummary(action) {
  return {
    actionId: action.actionId,
    intentId: action.intentId,
    module: action.module,
    operation: action.operation,
    /* params are part of the §43 execution report (Action/Amount/Network);
       they carry no secrets — secrets never enter action params (§35). */
    params: action.params || {},
    status: action.status,
    requiresConfirmation: action.requiresConfirmation,
    verificationRequired: action.verificationRequired,
    createdAt: action.createdAt,
    updatedAt: action.updatedAt,
    result: action.result || null,
    verification: action.verification || null
  };
}

/** Test hook. */
export function resetActionEngine() { actions.clear(); dedupe.clear(); }

export const _internal = { actions, dedupe };
