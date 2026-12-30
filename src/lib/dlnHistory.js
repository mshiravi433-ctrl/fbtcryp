import { walletIdentity, sameWallet } from './walletIdentity.js';
/** Public, per-device recovery for DLN while the server history is unreachable.
 * Only source submission is known. A destination completion is never inferred. */
const KEY = 'fbt.dln.submissions.v1';
export function loadDlnTransfers(wallet, storage = globalThis.localStorage) {
  try {
    const rows = JSON.parse(storage.getItem(KEY) || '[]');
    return Array.isArray(rows) ? rows.filter((r) => r?.sourceTxHash && sameWallet(r.walletAddress, wallet)) : [];
  } catch { return []; }
}
export function rememberDlnTransfer(input, storage = globalThis.localStorage) {
  const rows = JSON.parse(storage.getItem(KEY) || '[]');
  if (!Array.isArray(rows)) throw new Error('HISTORY_WRITE_FAILED');
  const fields = ['id','walletAddress','fromChain','toChain','fromToken','toToken','fromTokenSymbol','toTokenSymbol',
    'fromTokenDecimals','toTokenDecimals','fromAmount','expectedAmount','destinationAddress','sourceTxHash'];
  const row = Object.fromEntries(fields.map((k) => [k, input[k] ?? null]));
  Object.assign(row, { provider: 'dln', tool: 'dln', toolName: 'deBridge', status: 'BRIDGING',
    executionStatus: input.sourceTxHash ? 'SUBMITTED' : 'AWAITING_SIGNATURE', createdAt: Date.now() });
  storage.setItem(KEY, JSON.stringify([row, ...rows.filter((r) => r.id !== row.id && r.sourceTxHash)].slice(0, 50)));
  return row;
}


const syncing = new Map();
/** Retry bookkeeping only, never wallet signing or broadcast. Bounded to two
 * local unsynced submissions per explicit history load, not a polling timer. */
export function syncDlnTransfers(wallet, record, { storage = globalThis.localStorage, limit = 2 } = {}) {
  const scope = walletIdentity(wallet);
  if (!scope || typeof record !== 'function') return Promise.resolve([]);
  if (syncing.has(scope)) return syncing.get(scope);
  const run = async () => {
    const results = [];
    const candidates = loadDlnTransfers(wallet, storage).filter((r) => !r.remoteRecordId).slice(0, Math.min(2, Math.max(0, limit)));
    for (const row of candidates) {
      try {
        const remote = await record({ ...row, provider: 'dln' });
        if ((remote?.walletAddress && !sameWallet(remote.walletAddress, wallet)) || !remote?.id || remote.sourceTxHash !== row.sourceTxHash || remote.historyPersistence !== 'durable') throw new Error('HISTORY_WRITE_FAILED');
        // Re-read after the await: do not erase a concurrent wallet's new row.
        const rows = JSON.parse(storage.getItem(KEY) || '[]');
        const target = rows.find((r) => r.id === row.id && sameWallet(r.walletAddress, wallet) && r.sourceTxHash === row.sourceTxHash);
        if (target) { target.remoteRecordId = remote.id; storage.setItem(KEY, JSON.stringify(rows)); }
        results.push({ id: row.id, synced: true });
      } catch { results.push({ id: row.id, synced: false }); }
    }
    return results;
  };
  const promise = run().finally(() => { syncing.delete(scope); });
  syncing.set(scope, promise);
  return promise;
}
