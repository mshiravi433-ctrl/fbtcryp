import { beforeEach, afterEach, it, expect, vi } from 'vitest';
const m = vi.hoisted(() => ({ rows: new Map() }));
vi.mock('../server/store.js', () => ({
  storeGet: async (key, fallback) => structuredClone(m.rows.get(key) ?? fallback),
  storeSet: async (key, value) => { m.rows.set(key, structuredClone(value)); }, storeDurable: () => false
}));
import { createTransaction, updateTransaction } from '../server/crossChainStore.js';
import { rememberDlnTransfer, loadDlnTransfers, syncDlnTransfers } from '../src/lib/dlnHistory.js';
const row = { id: 'local-one', provider: 'dln', walletAddress: '0xAlice', fromChain: '1', toChain: '8453', sourceTxHash: `0x${'a'.repeat(64)}` };
beforeEach(() => { m.rows.clear(); const values = new Map(); vi.stubGlobal('localStorage', { getItem: (k) => values.get(k) ?? null, setItem: (k,v) => values.set(k,v) }); });
afterEach(() => vi.unstubAllGlobals());
it('retries only history bookkeeping after an outage, never a transaction', async () => {
  rememberDlnTransfer(row);
  const record = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ id: 'remote', sourceTxHash: row.sourceTxHash, historyPersistence: 'durable' });
  expect(await syncDlnTransfers(row.walletAddress, record)).toEqual([{ id: row.id, synced: false }]);
  expect(loadDlnTransfers(row.walletAddress)[0]).toMatchObject({ sourceTxHash: row.sourceTxHash, executionStatus: 'SUBMITTED' });
  expect(await syncDlnTransfers(row.walletAddress, record)).toEqual([{ id: row.id, synced: true }]);
  expect(await syncDlnTransfers(row.walletAddress, record)).toEqual([]);
  expect(record).toHaveBeenCalledTimes(2);
});
it('bounds recovery work, isolates owners, and joins concurrent refreshes', async () => {
  for (let n = 0; n < 4; n++) rememberDlnTransfer({ ...row, id: `row-${n}`, sourceTxHash: `hash-${n}` });
  rememberDlnTransfer({ ...row, id: 'other', walletAddress: 'Bob' });
  let release; const wait = new Promise((r) => { release = r; });
  const record = vi.fn(async (r) => { await wait; return { id: `remote-${r.id}`, sourceTxHash: r.sourceTxHash, historyPersistence: 'durable' }; });
  const first = syncDlnTransfers(row.walletAddress, record); const next = syncDlnTransfers(row.walletAddress, record);
  expect(next).toBe(first); release(); await first;
  expect(record).toHaveBeenCalledTimes(2);
  expect(record.mock.calls.every(([r]) => r.walletAddress === row.walletAddress)).toBe(true);
  expect(loadDlnTransfers('Bob')[0].remoteRecordId).toBeUndefined();
});
it('uses one DLN history identity after a lost POST response and preserves known state', async () => {
  const first = await createTransaction(row);
  const updated = await updateTransaction(first.transaction.id, { executionStatus: 'BRIDGING', providerStatus: 'live-read' });
  expect(updated.ok).toBe(true);
  const replay = await createTransaction({ ...row, id: 'a-different-client-id', expectedAmount: 'tampered' });
  expect(replay).toMatchObject({ ok: true, replay: true, transaction: { id: first.transaction.id, executionStatus: 'BRIDGING', providerStatus: 'live-read' } });
  expect(replay.transaction.expectedAmount).toBeNull();
});

it('never treats a server memory-only acknowledgement as durable cross-device history', async () => {
  rememberDlnTransfer(row);
  const record = vi.fn(async () => ({ id: 'volatile', sourceTxHash: row.sourceTxHash, historyPersistence: 'local-only' }));
  expect(await syncDlnTransfers(row.walletAddress, record)).toEqual([{ id: row.id, synced: false }]);
  expect(loadDlnTransfers(row.walletAddress)[0].remoteRecordId).toBeUndefined();
});
