import { afterEach, describe, expect, it, vi } from 'vitest';
import { submitInsurancePurchase, waitForInsuranceReceipt } from '../../src/lib/insuranceExecution.js';
const owner = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const other = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const buyHash = `0x${'1'.repeat(64)}`;
const approvalHash = `0x${'2'.repeat(64)}`;
function setup(approval = false) {
  const rows = new Map();
  const storage = { getItem: (k) => rows.get(k) ?? null, setItem: (k, v) => rows.set(k, v) };
  let chain = '0x1'; let account = owner;
  const provider = { request: vi.fn(async ({ method, params }) => {
    if (method === 'eth_chainId') return chain;
    if (method === 'eth_accounts') return [account];
    if (method === 'eth_sendTransaction') return params[0].to === other ? approvalHash : buyHash;
    if (method === 'eth_getTransactionReceipt') return { status: '0x1', transactionHash: params[0] };
    throw new Error(`unexpected ${method}`);
  }) };
  const prepared = { tx: { from: owner, to: owner, chainId: 1, value: '0', data: '0x12345678' },
    ...(approval ? { approvalTx: { chainId: 1, tokenAddress: other, spender: owner, amount: '100' } } : {}) };
  const options = { prepared, owner, chainId: 1, coverageId: 'checkout-cover', provider, storage };
  return { options, provider, rows, storage, setChain: (v) => { chain = v; }, setAccount: (v) => { account = v; } };
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe('insurance checkout public progress and repeat safety', () => {
  it('reuses the saved buy hash on retry/reload, with no second wallet prompt', async () => {
    const { options, provider } = setup();
    expect(await submitInsurancePurchase(options)).toBe(buyHash);
    expect(await submitInsurancePurchase(options)).toBe(buyHash);
    const sends = provider.request.mock.calls.filter(([r]) => r.method === 'eth_sendTransaction');
    expect(sends).toHaveLength(1);
    expect(sends[0][0].params[0].chainId).toBe('0x1');
  });
  it.each(['chain', 'owner'])('rejects changed wallet %s before any send', async (kind) => {
    const ctx = setup();
    if (kind === 'chain') ctx.setChain('0x38'); else ctx.setAccount(other);
    await expect(submitInsurancePurchase(ctx.options)).rejects.toMatchObject({ code: kind === 'chain' ? 'CHAIN_MISMATCH' : 'WALLET_ADDRESS_MISMATCH' });
    expect(ctx.provider.request.mock.calls.some(([r]) => r.method === 'eth_sendTransaction')).toBe(false);
  });
  it('waits for the actual approval receipt, not an arbitrary delay', async () => {
    const ctx = setup(true);
    const events = [];
    const original = ctx.provider.request;
    ctx.provider.request = vi.fn(async (r) => {
      events.push(r.method);
      return original(r);
    });
    await submitInsurancePurchase(ctx.options);
    const first = events.indexOf('eth_sendTransaction');
    const last = events.lastIndexOf('eth_sendTransaction');
    expect(events.slice(first + 1, last)).toContain('eth_getTransactionReceipt');
  });
  it('checks network again after the approval', async () => {
    const ctx = setup(true);
    const original = ctx.provider.request;
    ctx.provider.request = vi.fn(async (r) => {
      const result = await original(r);
      if (r.method === 'eth_getTransactionReceipt') ctx.setChain('0x38');
      return result;
    });
    await expect(submitInsurancePurchase(ctx.options)).rejects.toMatchObject({ code: 'CHAIN_MISMATCH' });
    expect(ctx.provider.request.mock.calls.filter(([r]) => r.method === 'eth_sendTransaction')).toHaveLength(1);
  });
  it('never buys after an approval reverted', async () => {
    const ctx = setup(true);
    const original = ctx.provider.request;
    ctx.provider.request = vi.fn(async (r) => r.method === 'eth_getTransactionReceipt'
      ? { status: '0x0', transactionHash: approvalHash } : original(r));
    await expect(submitInsurancePurchase(ctx.options)).rejects.toMatchObject({ code: 'TRANSACTION_REVERTED' });
    expect(ctx.provider.request.mock.calls.filter(([r]) => r.method === 'eth_sendTransaction')).toHaveLength(1);
  });
  it('a lost send response cannot be retried as another purchase', async () => {
    const ctx = setup();
    const original = ctx.provider.request;
    ctx.provider.request = vi.fn(async (r) => {
      if (r.method === 'eth_sendTransaction') throw new Error('lost response');
      return original(r);
    });
    await expect(submitInsurancePurchase(ctx.options)).rejects.toThrow();
    await expect(submitInsurancePurchase(ctx.options)).rejects.toMatchObject({ code: 'PURCHASE_SUBMISSION_UNKNOWN' });
    expect(ctx.provider.request.mock.calls.filter(([r]) => r.method === 'eth_sendTransaction')).toHaveLength(1);
  });
  it('an explicit wallet rejection is safe to retry', async () => {
    const ctx = setup();
    const original = ctx.provider.request;
    let attempts = 0;
    ctx.provider.request = vi.fn(async (r) => {
      if (r.method === 'eth_sendTransaction' && attempts++ === 0) throw Object.assign(new Error('rejected'), { code: 4001 });
      return original(r);
    });
    await expect(submitInsurancePurchase(ctx.options)).rejects.toMatchObject({ code: 4001 });
    expect(await submitInsurancePurchase(ctx.options)).toBe(buyHash);
  });
  it('blocks all sends if public progress cannot be persisted', async () => {
    const ctx = setup();
    ctx.options.storage = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
    await expect(submitInsurancePurchase(ctx.options)).rejects.toMatchObject({ code: 'PURCHASE_JOURNAL_UNAVAILABLE' });
    expect(ctx.provider.request.mock.calls.some(([r]) => r.method === 'eth_sendTransaction')).toBe(false);
  });
  it('honours a cross-tab Web Lock before touching the wallet', async () => {
    const ctx = setup();
    const request = vi.fn(async (_name, _options, cb) => cb(null));
    vi.stubGlobal('navigator', { locks: { request } });
    await expect(submitInsurancePurchase(ctx.options)).rejects.toMatchObject({ code: 'PURCHASE_IN_PROGRESS' });
    expect(request.mock.calls[0][1]).toEqual({ ifAvailable: true });
    expect(ctx.provider.request).not.toHaveBeenCalled();
  });
  it('takes the supported Web Lock around a normal purchase', async () => {
    const ctx = setup();
    const request = vi.fn(async (_name, _options, cb) => cb({ name: 'lock' }));
    vi.stubGlobal('navigator', { locks: { request } });
    expect(await submitInsurancePurchase(ctx.options)).toBe(buyHash);
    expect(request).toHaveBeenCalledOnce();
  });
  it('times out an unconfirmed approval without inventing confirmation', async () => {
    let now = 0;
    const provider = { request: vi.fn(async () => null) };
    await expect(waitForInsuranceReceipt(provider, approvalHash, { timeoutMs: 5, now: () => now,
      sleep: async () => { now += 2; } })).rejects.toMatchObject({ code: 'TIMEOUT' });
  });
});
