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

it('keeps base58 wallet identities case-sensitive in local recovery and remote sync', async () => {
  const alice = 'AcmeBase58Wallet', bob = 'acmeBase58Wallet';
  rememberDlnTransfer({ ...row, id: 'alice', walletAddress: alice });
  rememberDlnTransfer({ ...row, id: 'bob', walletAddress: bob });
  expect(loadDlnTransfers(alice).map((r)=>r.id)).toEqual(['alice']);
  expect(loadDlnTransfers(bob).map((r)=>r.id)).toEqual(['bob']);
  const wrong = vi.fn(async () => ({ id:'remote', walletAddress:bob, sourceTxHash:row.sourceTxHash, historyPersistence:'durable' }));
  expect(await syncDlnTransfers(alice,wrong)).toEqual([{id:'alice',synced:false}]);
  expect(loadDlnTransfers(alice)[0].remoteRecordId).toBeUndefined();
});
it('does not coalesce recovery promises belonging to case-distinct base58 wallets', async () => {
  const alice='AcmeBase58Wallet', bob='acmeBase58Wallet';
  rememberDlnTransfer({...row,id:'alice',walletAddress:alice});rememberDlnTransfer({...row,id:'bob',walletAddress:bob});
  let release;const wait=new Promise((r)=>{release=r;});
  const record=vi.fn(async(r)=>{await wait;return {id:`remote-${r.id}`,walletAddress:r.walletAddress,sourceTxHash:r.sourceTxHash,historyPersistence:'durable'};});
  const first=syncDlnTransfers(alice,record), second=syncDlnTransfers(bob,record);
  expect(first).not.toBe(second);release();await Promise.all([first,second]);
  expect(record).toHaveBeenCalledTimes(2);
});
it('uses separate server IDs, wallet keys and intent ownership for case-distinct base58 wallets', async () => {
  const { listTransactions, getTransaction, recordIntent }=await import('../server/crossChainStore.js');
  const alice={...row,walletAddress:'AcmeBase58Wallet',fromChain:'7565164'}, bob={...alice,walletAddress:'acmeBase58Wallet'};
  const a=await createTransaction(alice), b=await createTransaction(bob);
  expect(a.transaction.id).not.toBe(b.transaction.id);
  expect((await listTransactions(alice.walletAddress)).map((r)=>r.walletAddress)).toEqual([alice.walletAddress]);
  expect((await listTransactions(bob.walletAddress)).map((r)=>r.walletAddress)).toEqual([bob.walletAddress]);
  expect((await getTransaction(a.transaction.id)).walletAddress).toBe(alice.walletAddress);
  expect((await recordIntent({walletAddress:alice.walletAddress})).walletAddress).toBe(alice.walletAddress);
});
it('reads and adopts only the exact owner from a legacy lowercased base58 history without deleting old keys', async () => {
  const { createHash }=await import('node:crypto');
  const { listTransactions, getTransaction }=await import('../server/crossChainStore.js');
  const walletAddress='AcmeBase58Wallet';
  const id=`dln-${createHash('sha256').update(JSON.stringify([walletAddress.toLowerCase(),'7565164',row.sourceTxHash])).digest('hex')}`;
  const legacy={...row,id,walletAddress,fromChain:'7565164',executionStatus:'BRIDGING',providerStatus:'known',createdAt:1};
  const key=`xchain:tx:${walletAddress.toLowerCase()}`;
  m.rows.set(key,[legacy]);m.rows.set(`xchain:txid:${id}`,walletAddress.toLowerCase());
  expect((await getTransaction(id)).id).toBe(id);
  expect(await listTransactions('acmeBase58Wallet')).toEqual([]);
  expect(await createTransaction({...row,walletAddress,fromChain:'7565164'})).toMatchObject({replay:true,transaction:{id,providerStatus:'known'}});
  expect(m.rows.get(key)).toEqual([legacy]);
  expect((await listTransactions(walletAddress))).toHaveLength(1);
  expect((await getTransaction(id)).walletAddress).toBe(walletAddress);
  const other=await createTransaction({...row,walletAddress:walletAddress.toLowerCase(),fromChain:'7565164'});
  expect(other.replay).not.toBe(true);expect(other.transaction.id).not.toBe(id);
});
