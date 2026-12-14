import { describe, expect, it, vi } from 'vitest';
import { getTokenBalance, sendToken } from '../src/lib/swap.js';
const token = { native: true, symbol: 'ETH', decimals: 18 };
const to = '0x' + '2'.repeat(40);
describe('shared transfer amount validation (no RPC/signing)', () => {
  it.each(['0', '-1', '0.0000000000000000000'])('refuses nonpositive amount %s before calling the signer', async amount => {
    const signer = { sendTransaction: vi.fn() };
    await expect(sendToken({ signer, token, to, amount })).rejects.toThrow('BAD_AMOUNT');
    expect(signer.sendTransaction).not.toHaveBeenCalled();
  });
  it('does not round excess precision into a different send amount', async () => {
    const signer = { sendTransaction: vi.fn() };
    await expect(sendToken({ signer, token, to, amount: '0.0000000000000000001' })).rejects.toThrow();
    expect(signer.sendTransaction).not.toHaveBeenCalled();
  });
  it('native balance reader supplies a raw/formatted record, not a bare bigint', async () => {
    const result = await getTokenBalance({ getBalance: async () => 1000000000000000001n }, token, to);
    expect(result.raw).toBe(1000000000000000001n);
    expect(typeof result.formatted).toBe('number');
  });
  it('forwards exactly one wei without a numeric conversion', async () => {
    const signer = { sendTransaction: vi.fn(async () => ({ hash: 'FAKE_HASH', wait: async () => ({ status: 1 }) })) };
    await sendToken({ signer, token, to, amount: '0.000000000000000001' });
    expect(signer.sendTransaction).toHaveBeenCalledExactlyOnceWith({ to, value: 1n });
  });
});
