import { beforeEach, it, expect, vi } from 'vitest';
const m = vi.hoisted(() => ({ rows: new Map(), verify: vi.fn(), onFresh: null, emit: vi.fn() }));
vi.mock('../../server/store.js', () => ({
  storeGet: async (k, fallback) => structuredClone(m.rows.get(k) ?? fallback),
  storeGetFresh: async (k, fallback) => { m.onFresh?.(k); return structuredClone(m.rows.get(k) ?? fallback); },
  storeSet: async (k,v) => { m.rows.set(k, structuredClone(v)); }
}));
vi.mock('../../server/blobCache.js', () => ({ blobConfigured: () => false, upstashConfigured: () => false }));
vi.mock('../../server/insurance/events.js', () => ({ emit: (...args) => m.emit(...args) }));
vi.mock('../../server/insurance/indexer.js', () => ({ verifyReceipt: m.verify, receiptAlreadyProcessed: async () => false }));
import * as store from '../../server/insurance/store.js';
import { decideClaim, recordPayout, createClaim } from '../../server/insurance/claims.js';
const owner = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
let claimId, coverageId, n = 0;
beforeEach(async () => {
  m.rows.clear(); m.onFresh = null; vi.clearAllMocks(); m.emit.mockResolvedValue(undefined); claimId = `claim-${++n}`; coverageId = `cov-${n}`;
  await store.set('claims', claimId, { claimId, coverageId, owner, chainId: 1, providerId: 'sandbox', status: 'APPROVED', requestedPayoutMicro: '2000000', approvedPayoutMicro: '2000000', timeline: [] });
  await store.set('coverage', coverageId, { coverageId, owner, chainId: 1, providerId: 'sandbox', status: 'ACTIVE', coverageAmountMicro: '10000000', claimedMicro: '0' });
  m.verify.mockResolvedValue({ verified: true, method: 'sandbox-simulated' });
});
const input = () => ({ claimId, txHash: 'mock-public-payout-hash', chainId: 1, recipient: owner, amountMicro: '2000000' });
it('keeps micro-unit strings in micro-units and replays across different client keys', async () => {
  const first = await recordPayout({ ...input(), idempotencyKey: 'client-key-one' });
  expect(String(first.claim.payoutMicro)).toBe('2000000');
  expect(first.payout).toBe('2');
  const again = await recordPayout({ ...input(), idempotencyKey: 'client-key-two' });
  expect(again).toEqual(first); expect(m.verify).toHaveBeenCalledOnce();
  expect((await store.get('coverage', coverageId)).claimedMicro).toBe('2000000');
});
it.each(['0', '-1', '1.5', '2000001', Number.MAX_SAFE_INTEGER + 1])('refuses invalid or excessive payout %s without verifying', async (amountMicro) => {
  await expect(recordPayout({ ...input(), amountMicro })).rejects.toMatchObject({ code: 'PAYOUT_AMOUNT_INVALID' });
  expect(m.verify).not.toHaveBeenCalled();
  expect((await store.get('claims', claimId)).status).toBe('APPROVED');
});
it('binds recipient and chain to the recorded claim, not admin request fields', async () => {
  await expect(recordPayout({ ...input(), chainId: 8453 })).rejects.toMatchObject({ code: 'CHAIN_MISMATCH' });
  await expect(recordPayout({ ...input(), recipient: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' })).rejects.toMatchObject({ code: 'PAYOUT_RECIPIENT_MISMATCH' });
  expect(m.verify).not.toHaveBeenCalled();
});
it('does not change a paid claim with another decision', async () => {
  await recordPayout(input());
  await expect(decideClaim({ claimId, decision: 'REJECTED' })).rejects.toMatchObject({ code: 'CLAIM_FINALIZED' });
  expect((await store.get('claims', claimId)).status).toBe('PAID');
});
it('enforces the partial-approval cap and preserves integer micro-units for incident amounts', async () => {
  await expect(decideClaim({ claimId, decision: 'PARTIALLY_APPROVED', payoutAmountMicro: '2000001' })).rejects.toMatchObject({ code: 'PAYOUT_AMOUNT_INVALID' });
  const approved = await decideClaim({ claimId, decision: 'PARTIALLY_APPROVED', payoutAmountMicro: '1000000' });
  expect(String(approved.approvedPayoutMicro)).toBe('1000000');
  const created = await createClaim({ coverageId, owner, affectedAmountMicro: '1000000' });
  expect(String(created.requestedPayoutMicro)).toBe('1000000');
});

it('enforces remaining coverage across distinct approved claims', async () => {
  const cov = await store.get('coverage', coverageId);
  await store.set('coverage', coverageId, { ...cov, coverageAmountMicro: '3000000' });
  const second = { ...(await store.get('claims', claimId)), claimId: `${claimId}-second` };
  await store.set('claims', second.claimId, second);
  await recordPayout(input());
  await expect(recordPayout({ ...input(), claimId: second.claimId, txHash: 'second-payout-hash' })).rejects.toMatchObject({ code: 'COVERAGE_EXHAUSTED' });
  expect(m.verify).toHaveBeenCalledOnce();
  // A smaller, valid payout is safe to retry after that pre-mutation failure.
  await recordPayout({ ...input(), claimId: second.claimId, txHash: 'second-payout-hash', amountMicro: '1000000' });
  expect((await store.get('coverage', coverageId)).claimedMicro).toBe('3000000');
});
it('blocks another claim on the same coverage while a payout is in progress', async () => {
  const second = { ...(await store.get('claims', claimId)), claimId: `${claimId}-second` };
  await store.set('claims', second.claimId, second);
  let release; const wait = new Promise((r) => { release = r; });
  m.verify.mockImplementationOnce(async () => { await wait; return { verified: true }; });
  const pending = recordPayout(input());
  await new Promise((r) => setTimeout(r, 0));
  await expect(recordPayout({ ...input(), claimId: second.claimId, txHash: 'second-payout-hash' })).rejects.toMatchObject({ code: 'OPERATION_IN_PROGRESS' });
  release(); await pending;
  await recordPayout({ ...input(), claimId: second.claimId, txHash: 'second-payout-hash' });
  expect((await store.get('coverage', coverageId)).claimedMicro).toBe('4000000');
});

it('does not silently increase an omitted payout amount when a later decision raises approval', async () => {
  m.onFresh = (key) => {
    if (key === `insurance:claims:${claimId}`) {
      const claim = m.rows.get(key);
      m.rows.set(key, { ...claim, approvedPayoutMicro: '3000000' });
    }
  };
  const { amountMicro: _, ...request } = input();
  const result = await recordPayout(request);
  expect(String(result.claim.payoutMicro)).toBe('2000000');
  expect(String(m.verify.mock.calls[0][0].amountMicro)).toBe('2000000');
});

it('recovers a fully persisted payout after a lost final acknowledgement without adding to the coverage twice', async () => {
  m.emit.mockRejectedValueOnce(new Error('lost event acknowledgement'));
  await expect(recordPayout(input())).rejects.toThrow('lost event acknowledgement');
  expect((await store.get('coverage', coverageId)).claimedMicro).toBe('2000000');
  const recovered = await recordPayout(input());
  expect(recovered.claim.status).toBe('PAID');
  expect((await store.get('coverage', coverageId)).claimedMicro).toBe('2000000');
  const second = { ...(await store.get('claims', claimId)), claimId: `${claimId}-second`, status: 'APPROVED' };
  await store.set('claims', second.claimId, second);
  await recordPayout({ ...input(), claimId: second.claimId, txHash: 'next-claim-hash' });
  expect((await store.get('coverage', coverageId)).claimedMicro).toBe('4000000');
});
it('does not reopen or repair a partial payout with a missing final checkpoint', async () => {
  m.emit.mockRejectedValueOnce(new Error('unknown acknowledgement'));
  await expect(recordPayout(input())).rejects.toThrow();
  m.rows.delete(`insurance:payouts:${claimId}`);
  await expect(recordPayout(input())).rejects.toMatchObject({ code: 'OPERATION_IN_PROGRESS' });
  expect((await store.get('coverage', coverageId)).claimedMicro).toBe('2000000');
});
it('keeps completed-looking bookkeeping blocked if independent verification no longer succeeds', async () => {
  m.emit.mockRejectedValueOnce(new Error('unknown acknowledgement'));
  await expect(recordPayout(input())).rejects.toThrow();
  m.verify.mockResolvedValue({ verified: false });
  await expect(recordPayout(input())).rejects.toMatchObject({ code: 'OPERATION_IN_PROGRESS' });
});

it('serializes provider decisions with payouts, so a stale decision cannot overwrite PAID', async () => {
  let release;const wait=new Promise((r)=>{release=r;});let started;const entered=new Promise((r)=>{started=r;});
  m.verify.mockImplementationOnce(async()=>{started();await wait;return{verified:true};});
  const pending=recordPayout(input());await entered;
  await expect(decideClaim({claimId,decision:'REJECTED'})).rejects.toMatchObject({code:'OPERATION_IN_PROGRESS'});
  release();await pending;
  await expect(decideClaim({claimId,decision:'REJECTED'})).rejects.toMatchObject({code:'CLAIM_FINALIZED'});
  expect((await store.get('claims',claimId)).status).toBe('PAID');
});
