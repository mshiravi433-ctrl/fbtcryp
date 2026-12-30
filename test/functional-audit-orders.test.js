/** Safe desired behaviour; all wallet, storage and HTTP are test doubles. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../src/lib/solanaWallet.js', () => ({ signSolanaTransaction: vi.fn(async () => 'mock-signed-bytes') }));
import { createSolanaKeeperOrder, cancelSolanaKeeperOrder } from '../src/lib/solanaOrders.js';
const json = (body) => ({ ok: true, status: 200, json: async () => body });
const input = { wallet: 'mock-wallet', inputMint: 'mock-in', outputMint: 'mock-out', inputDecimals: 6, outputDecimals: 6, amountIn: '1', minOut: '2' };
const built = { transaction: 'mock-unsigned', order: 'known-order-key', requestId: 'known-request-id' };
beforeEach(() => { const values = new Map(); vi.stubGlobal('localStorage', { getItem: (k) => values.get(k) ?? null, setItem: (k,v) => values.set(k,v) }); });
afterEach(() => vi.unstubAllGlobals());
describe('Solana keeper submission recovery', () => {
  it('retains identifiers and blocks rebroadcast after a lost submit response', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(json(built)).mockRejectedValueOnce(new Error('response timed out after remote acceptance'));
    vi.stubGlobal('fetch', fetch);
    expect(await createSolanaKeeperOrder(input)).toMatchObject({ ok: false, error: 'SUBMISSION_UNKNOWN', submittedUnknown: true, orderKey: built.order, requestId: built.requestId });
    expect(await createSolanaKeeperOrder(input)).toMatchObject({ ok: false, submittedUnknown: true, orderKey: built.order });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('rejects HTTP 200 execute failure instead of claiming success', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json(built)).mockResolvedValueOnce(json({ status: 'Failed', error: 'expired' })));
    expect(await createSolanaKeeperOrder(input)).toMatchObject({ ok: false, error: 'SUBMIT_FAILED', orderKey: built.order });
  });
  it('rejects a failed cancellation response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json(built)).mockResolvedValueOnce(json({ status: 'Failed' })));
    expect(await cancelSolanaKeeperOrder({ wallet: input.wallet, orderKey: built.order })).toMatchObject({ ok: false, error: 'SUBMIT_FAILED' });
  });
  it('accepts only explicit successful execution with a valid signature', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json(built)).mockResolvedValueOnce(json({ status: 'Success', signature: '1'.repeat(88) })));
    expect(await createSolanaKeeperOrder(input)).toMatchObject({ ok: true, orderKey: built.order, signature: '1'.repeat(88) });
    expect(localStorage.getItem('fbt.solanaKeeper.submissions.v1')).not.toContain('mock-signed-bytes');
  });
  it('does not equate a missing signature with acceptance', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json(built)).mockResolvedValueOnce(json({ status: 'Success' })));
    expect(await createSolanaKeeperOrder(input)).toMatchObject({ ok: false, error: 'SUBMISSION_UNKNOWN' });
  });
  it('stores a public reference before submission', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(json(built)).mockImplementationOnce(async () => {
      expect(localStorage.getItem('fbt.solanaKeeper.submissions.v1')).toContain('submitting');
      return json({ status: 'Success', signature: '1'.repeat(88) });
    });
    vi.stubGlobal('fetch', fetch); await createSolanaKeeperOrder(input);
  });
});

it.each(['create', 'cancel'])('never signs or posts a %s when another tab holds its Web Lock', async (kind) => {
  const request = vi.fn(async (_name, options, callback) => { expect(options.ifAvailable).toBe(true); return callback(null); });
  vi.stubGlobal('navigator', { locks: { request } });
  const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
  const result = await (kind === 'create' ? createSolanaKeeperOrder(input) : cancelSolanaKeeperOrder({ wallet: input.wallet, orderKey: built.order }));
  expect(result).toMatchObject({ ok: false, error: 'SUBMISSION_UNKNOWN' });
  expect(request).toHaveBeenCalledOnce(); expect(fetch).not.toHaveBeenCalled();
});
