// Separate, bounded local recovery ledgers per pinned market, never balance truth.
export function createAaveUsdcHistory(marketId, targetChainId) {
const AAVE_HISTORY_KEY = `fbt-${marketId}-history-v1`;
const MAX_ROWS = 120;

/** The only fields that may be persisted. Anything else is dropped. */
const FIELDS = Object.freeze([
  'id', 'action', 'chainId', 'owner', 'amountUsdcWei', 'amountUsdc',
  'txHash', 'blockNumber', 'status', 'at', 'confirmedAt', 'error', 'revertKey'
]);

const ACTIONS = Object.freeze(['supply', 'withdraw', 'approve', 'revoke']);
const STATUSES = Object.freeze(['pending', 'confirmed', 'cancelled', 'failed', 'replaced', 'timeout']);

function readJson(key, fallback) {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** All records, newest first. */
function loadAaveHistory() {
  const rows = readJson(AAVE_HISTORY_KEY, []);
  return Array.isArray(rows) ? rows : [];
}

/** Records for one wallet (case-insensitive), newest first. */
function loadAaveHistoryFor(owner) {
  const who = String(owner ?? '').toLowerCase();
  if (!who) return [];
  return loadAaveHistory().filter((r) => String(r?.owner ?? '').toLowerCase() === who);
}

function sanitize(row) {
  const out = {};
  for (const key of FIELDS) {
    if (row[key] !== undefined) out[key] = row[key];
  }
  // An amount is a public on-chain fact; a key or signature is not a field we
  // accept at all, and there is no key for one to land in.
  out.action = ACTIONS.includes(out.action) ? out.action : 'supply';
  out.status = STATUSES.includes(out.status) ? out.status : 'pending';
  out.chainId = out.chainId == null ? null : Number(out.chainId);
  return out;
}

/** Append a record and return it (with its generated id). */
function recordAaveAction({
  action = 'supply',
  owner = '',
  amountUsdcWei = null,
  amountUsdc = null,
  txHash = null,
  blockNumber = null,
  chainId = targetChainId,
  status = 'pending',
  at = Date.now(),
  error = null,
  revertKey = null
} = {}) {
  const row = sanitize({
    id: `a_${at}_${Math.random().toString(36).slice(2, 8)}`,
    action, owner, amountUsdcWei: amountUsdcWei == null ? null : String(amountUsdcWei),
    amountUsdc, txHash, blockNumber, chainId, status, at, error, revertKey
  });
  const rows = loadAaveHistory();
  rows.unshift(row);
  writeJson(AAVE_HISTORY_KEY, rows.slice(0, MAX_ROWS));
  return row;
}

/** Patch a record by id — the pending → confirmed / failed transition. */
function updateAaveAction(id, patch = {}) {
  const rows = loadAaveHistory();
  const target = rows.find((r) => r.id === id);
  if (!target) return null;
  Object.assign(target, sanitize({ ...target, ...patch, id: target.id }));
  writeJson(AAVE_HISTORY_KEY, rows);
  return target;
}

function confirmAaveAction(id, { txHash = null, blockNumber = null } = {}) {
  return updateAaveAction(id, {
    status: 'confirmed',
    txHash: txHash ?? null,
    blockNumber: blockNumber ?? null,
    confirmedAt: Date.now()
  });
}

const cancelAaveAction = (id, error = null) =>
  updateAaveAction(id, { status: 'cancelled', error });

const failAaveAction = (id, { error = null, revertKey = null } = {}) =>
  updateAaveAction(id, { status: 'failed', error, revertKey });

const replaceAaveAction = (id, { error = 'TRANSACTION_REPLACED', txHash = null } = {}) =>
  updateAaveAction(id, { status: 'replaced', error, txHash });

const timeoutAaveAction = (id, { error = 'TRANSACTION_TIMEOUT' } = {}) =>
  updateAaveAction(id, { status: 'timeout', error });

function removeAaveAction(id) {
  writeJson(AAVE_HISTORY_KEY, loadAaveHistory().filter((r) => r.id !== id));
}

/* -------------------------------------------------------------------------- */
/* Partial-state derivation                                                    */
/* -------------------------------------------------------------------------- */

/**
 * "You approved X USDC but nothing was supplied."
 *
 * Derived from BOTH halves, never from one:
 *   · the local record of an approve that confirmed, and
 *   · the on-chain allowance the Pool still holds.
 *
 * The on-chain allowance wins: if it is zero the state is clean regardless of
 * what the ledger says (the user may have revoked from another device), and if
 * it is non-zero while the ledger has nothing, we still surface it — a stale
 * allowance with no local record is exactly the case the ledger would hide.
 *
 * `positionUsdcWei` is the caller's aToken balance; a partial state only makes
 * sense when there is an allowance AND the position is not already ≥ it (i.e.
 * the supply genuinely did not land).
 *
 * @returns {{ needed: boolean, allowanceUsdcWei: bigint|null, source: 'chain'|'record'|null,
 *             lastApprove: object|null }}
 */
function derivePartialApprovalState({ owner, allowanceUsdcWei = 0n, positionUsdcWei = 0n } = {}) {
  const who = String(owner ?? '').toLowerCase();
  const rows = who
    ? loadAaveHistoryFor(who).filter(
        (r) => r.action === 'approve' && r.status === 'confirmed'
      )
    : [];
  const lastApprove = rows[0] ?? null;

  const allowance = typeof allowanceUsdcWei === 'bigint'
    ? allowanceUsdcWei
    : BigInt(String(allowanceUsdcWei ?? 0));
  const position = typeof positionUsdcWei === 'bigint'
    ? positionUsdcWei
    : BigInt(String(positionUsdcWei ?? 0));

  const onChain = allowance > 0n;
  const recorded = lastApprove ? BigInt(String(lastApprove.amountUsdcWei ?? 0)) > 0n : false;

  // The supply already landed if the position covers the allowance.
  const supplyLanded = onChain && position >= allowance;

  return {
    needed: (onChain || recorded) && !supplyLanded,
    allowanceUsdcWei: onChain ? allowance : (recorded ? BigInt(String(lastApprove.amountUsdcWei)) : null),
    source: onChain ? 'chain' : recorded ? 'record' : null,
    lastApprove
  };
}

return Object.freeze({ cancelAaveAction, confirmAaveAction, derivePartialApprovalState,
 failAaveAction, replaceAaveAction, timeoutAaveAction, loadAaveHistoryFor, recordAaveAction });
}
