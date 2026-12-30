/** Offline desired-behaviour regressions. Real lending executor, fake ethers contract transport only.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ chainId: 8453, calls: [], receipt: 'success' }));
vi.mock('ethers', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, Contract: class {
    constructor(address, abi, runner) { this.runner = runner; }
    async approve(...args) {
      m.calls.push({ action: 'approve', chainId: m.chainId, args });
      return { hash: '0xapproved', wait: async () => { m.chainId = 42161; return { status: 1 }; } };
    }
    async supply(...args) {
      m.calls.push({ action: 'supply', chainId: m.chainId, args });
      return { hash: '0xsubmitted', wait: async () => {
        if (m.receipt === 'timeout') throw Object.assign(new Error('receipt request timed out'), { code: 'TIMEOUT' });
        if (m.receipt === 'missing') return null;
        if (typeof m.receipt === 'object') throw m.receipt;
        return { status: 1 };
      } };
    }
  } };
});
import { executeLendingPlan, createTransactionHistory } from '../src/lib/lending-service.js';
const owner = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const asset = { address: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', symbol: 'USDC', decimals: 6 };
function context() {
  const provider = { getNetwork: vi.fn(async () => ({ chainId: BigInt(m.chainId) })) };
  const signer = { provider, getAddress: vi.fn(async () => owner) };
  return { signer, provider, chainId: 8453, asset, wallet: owner };
}
beforeEach(() => { m.chainId = 8453; m.calls = []; m.receipt = 'success'; });
describe('lending safety regressions', () => {
  it('revalidates chain between approval receipt and supply', async () => {
    const ctx = context();
    const result = await executeLendingPlan({ ...ctx, plan: { steps: [{ id: 'approve', amountWei: 100n }, { id: 'supply', amountWei: 100n }] } });
    expect(result.ok).toBe(false);
    expect(m.calls.map(({ action, chainId }) => [action, chainId])).toEqual([['approve', 8453]]);
    expect(m.calls[0].args.at(-1)).toEqual({ chainId: 8453 });
  });
  it('preserves an already broadcast hash when waiting times out', async () => {
    m.receipt = 'timeout';
    const result = await executeLendingPlan({ ...context(), plan: { steps: [{ id: 'supply', amountWei: 100n }] } });
    expect(m.calls).toHaveLength(1);
    expect(result.ok).toBe(false);
    expect(result.hash).toBe('0xsubmitted');
    expect(result.status).toBe('pending');
  });
  it('keeps a missing receipt pending, never confirmed', async () => {
    m.receipt = 'missing';
    const result = await executeLendingPlan({ ...context(), plan: { steps: [{ id: 'supply', amountWei: 100n }] } });
    expect(result.ok).toBe(false);
    expect(result.hash).toBe('0xsubmitted');
    expect(result.status).toBe('pending');
  });
});

it.each([
  ['repriced', false, 1, true, 'confirmed'],
  ['repriced', false, 0, false, 'reverted'],
  ['cancelled', true, 1, false, 'replaced'],
  ['replaced', true, 1, false, 'replaced']
])('classifies mined %s replacement without claiming the original call succeeded', async (reason, cancelled, status, ok, outcome) => {
  m.receipt = { code: 'TRANSACTION_REPLACED', reason, cancelled, replacement: { hash: '0xnew' }, receipt: { status, hash: '0xnew' } };
  const result = await executeLendingPlan({ ...context(), plan: { steps: [{ id: 'supply', amountWei: 100n }, ...(ok ? [] : [{ id: 'borrow', amountWei: 1n }])] } });
  if (ok) expect(result.completed[0]).toMatchObject({ id: 'supply', hash: '0xnew', originalHash: '0xsubmitted' });
  else { expect(result).toMatchObject({ ok: false, status: outcome }); expect(m.calls).toHaveLength(1); }
});

it('retains original and replacement hashes through partial ledger updates and settlement', () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key,value) => values.set(key,value) };
  const history = createTransactionHistory({ storage });
  const entry = history.record({ id: 'reprice', wallet: owner, chainId: 8453, hash: 'original', status: 'PENDING' });
  history.record({ id: entry.id, hash: 'repriced', originalHash: 'original' });
  expect(history.settle(entry.id, { status: 'CONFIRMED' })).toMatchObject({ hash: 'repriced', originalHash: 'original', wallet: owner });
  expect(history.settle(entry.id, { status: 'REPLACED', replacementHash: 'unrelated' })).toMatchObject({ originalHash: 'original', replacementHash: 'unrelated' });
});
