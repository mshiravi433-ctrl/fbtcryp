import { EVM_CHAINS } from './chains.js';
import { withTimeout } from './wc/timing.js';
import { recordSend } from './sendHistory.js';
import { parseSendAmount } from './sendAmount.js';
import { receiptStatus } from './sendSubmission.js';

export const TRANSFER_KEY = 'fbt.wallet.transfers.v1';
export const TRANSFER_EVENT = 'fbt:wallet-transfers';
const ADDRESS = /^0x[0-9a-f]{40}$/i;
const HASH = /^0x[0-9a-f]{64}$/i;
const statuses = new Set(['pending', 'confirmed', 'failed', 'cancelled', 'replaced']);
const flights = new Map();
const norm = value => String(value ?? '').toLowerCase();
const keyOf = row => `${row.owner}:${row.chainId}:${row.hash}`;
function storage() { try { return globalThis.localStorage ?? null; } catch { return null; } }
function announce() { try { window.dispatchEvent(new Event(TRANSFER_EVENT)); } catch { /* SSR */ } }
function clean(row) {
  if (!row || !ADDRESS.test(row.owner) || !ADDRESS.test(row.to) || !HASH.test(row.hash)) return null;
  const chainId = Number(row.chainId), decimals = Number(row.decimals);
  if (!Number.isSafeInteger(chainId) || chainId <= 0 || !Number.isInteger(decimals) || decimals < 0 || decimals > 255) return null;
  const amount = String(row.amount ?? '');
  if (amount.length > 100 || (parseSendAmount(amount, decimals) ?? 0n) <= 0n) return null;
  const createdAt = Number(row.createdAt);
  if (!Number.isSafeInteger(createdAt) || createdAt <= 0 || createdAt > 8_640_000_000_000_000 || !statuses.has(row.status)) return null;
  return {
    owner: norm(row.owner), to: norm(row.to), hash: norm(row.hash), chainId, decimals, amount,
    symbol: String(row.symbol ?? '').slice(0, 24), status: row.status, createdAt,
    checkedAt: Number.isFinite(Number(row.checkedAt)) ? Number(row.checkedAt) : null,
    blockNumber: row.blockNumber != null && Number.isSafeInteger(Number(row.blockNumber)) && Number(row.blockNumber) >= 0 ? Number(row.blockNumber) : null
  };
}
function all() {
  try {
    const rows = JSON.parse(storage()?.getItem(TRANSFER_KEY) ?? '[]');
    return Array.isArray(rows) ? rows.slice(0, 100).map(clean).filter(Boolean) : [];
  } catch { return []; }
}
function write(rows) {
  try {
    const ls = storage(); if (!ls) return false;
    ls.setItem(TRANSFER_KEY, JSON.stringify(rows.slice(0, 100)));
    announce(); return true;
  } catch { return false; }
}
export function readWalletTransfers(owner) {
  if (!ADDRESS.test(String(owner ?? ''))) return [];
  return all().filter(row => row.owner === norm(owner)).sort((a, b) => b.createdAt - a.createdAt);
}
export function recordPendingTransfer(details) {
  const row = clean({ ...details, status: 'pending', createdAt: details.createdAt ?? Date.now() });
  if (!row) return null;
  const rows = all(), existing = rows.find(item => keyOf(item) === keyOf(row));
  if (existing) return existing; // Never downgrade a mined record on a duplicate broadcast callback.
  return write([row, ...rows]) ? row : null;
}

/** Receipt data is evidence only for the exact recorded hash and network.
 * No missing receipt, RPC error or timeout can turn pending into failed.
 */
export function applyTransferReceipt(identity, receipt) {
  const id = { owner: norm(identity.owner), chainId: Number(identity.chainId), hash: norm(identity.hash) };
  if (!receipt || norm(receipt.hash ?? receipt.transactionHash) !== id.hash || receipt.status == null) return null;
  const status = receiptStatus(receipt.status);
  if (status == null) return null;
  const rows = all(), index = rows.findIndex(row => keyOf(row) === keyOf(id));
  if (index < 0) return null;
  const previous = rows[index];
  if (previous.status !== 'pending') return previous;
  const row = clean({ ...previous, status: status === 1 ? 'confirmed' : 'failed', checkedAt: Date.now(), blockNumber: receipt.blockNumber });
  if (!row) return null;
  if (status === 1) recordSend({ owner: row.owner, address: row.to, chainId: row.chainId, hash: row.hash });
  rows[index] = row;
  write(rows);
  return row;
}

/** A replacement/cancellation is not proof that the original recipient was paid. */
export function markTransferReplaced(identity, cancelled = false) {
  const rows = all(), index = rows.findIndex(row => keyOf(row) === keyOf({ owner: norm(identity.owner), chainId: Number(identity.chainId), hash: norm(identity.hash) }));
  if (index < 0 || rows[index].status !== 'pending') return null;
  rows[index] = { ...rows[index], status: cancelled ? 'cancelled' : 'replaced', checkedAt: Date.now() };
  write(rows); return rows[index];
}

/** Read only; never obtains a signer, sends a transaction, or retries a send. */
export async function refreshWalletTransfer(row, getReadProvider, { timeoutMs = 8000 } = {}) {
  const safe = clean(row);
  if (!safe || !EVM_CHAINS[safe.chainId]) return { row: safe, error: 'unavailable' };
  if (safe.status !== 'pending') return { row: safe, error: null };
  const key = keyOf(safe);
  if (flights.has(key)) return flights.get(key);
  const run = (async () => {
    try {
      const receipt = await withTimeout((async () => {
        const provider = await getReadProvider(safe.chainId);
        const network = await provider.getNetwork();
        if (Number(network?.chainId) !== safe.chainId) throw new Error('WRONG_NETWORK');
        return provider.getTransactionReceipt(safe.hash);
      })(), timeoutMs, 'RECEIPT_TIMEOUT');
      if (!receipt) return { row: safe, error: null };
      const updated = applyTransferReceipt(safe, receipt);
      return { row: updated ?? safe, error: updated ? null : 'unavailable' };
    } catch { return { row: safe, error: 'unavailable' }; }
  })();
  flights.set(key, run);
  try { return await run; } finally { flights.delete(key); }
}
