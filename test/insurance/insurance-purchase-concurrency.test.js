import { describe, it, expect, vi } from 'vitest';
vi.mock('../../server/blobCache.js', () => ({ upstashConfigured: () => false }));
vi.mock('../../server/insurance/env.js', () => ({ isProduction: false }));
import { reservePurchase } from '../../server/insurance/purchase-idempotency.js';
const owner = 'purchase-concurrency-test';
describe('purchase reservation', () => {
  it('allows only one concurrent preparation, then returns the complete recovery result', async () => {
    let release; const wait = new Promise((r) => { release = r; });
    const commit = vi.fn(async () => { await wait; return { coverageId: 'one', prepared: { unsigned: true } }; });
    const opts = { owner, quoteId: 'concurrent', fingerprint: 'same', commit };
    const first = reservePurchase(opts);
    await Promise.resolve();
    expect(await reservePurchase(opts)).toMatchObject({ ok: false, code: 'PURCHASE_IN_PROGRESS' });
    release(); await first;
    expect(await reservePurchase(opts)).toMatchObject({ replay: true, result: { coverageId: 'one', prepared: { unsigned: true } } });
    expect(commit).toHaveBeenCalledOnce();
  });
  it('does not expire partial work into permission to create a second purchase', async () => {
    const commit = vi.fn(async () => { throw new Error('failed after a write'); });
    const opts = { owner, quoteId: 'interrupted', fingerprint: 'same', commit };
    await expect(reservePurchase(opts)).rejects.toThrow('failed after a write');
    expect(await reservePurchase(opts)).toMatchObject({ ok: false, code: 'PURCHASE_IN_PROGRESS' });
    expect(commit).toHaveBeenCalledOnce();
  });
  it('keeps a known legacy completed purchase instead of re-preparing it', async () => {
    const commit = vi.fn();
    expect(await reservePurchase({ owner, quoteId: 'legacy', fingerprint: 'same', commit,
      legacy: async () => ({ result: { coverageId: 'old' } }) })).toMatchObject({ replay: true, result: { coverageId: 'old' } });
    expect(commit).not.toHaveBeenCalled();
  });
});
