import { describe, expect, it } from 'vitest';
import { parseSendAmount, formatSendAmount, sendPortion, sendReviewKey } from '../src/lib/sendAmount.js';

describe('exact send amounts', () => {
  it('preserves wei beyond JavaScript Number precision', () => {
    expect(parseSendAmount('9007199254740993.123456789123456789', 18)).toBe(9007199254740993123456789123456789n);
    expect(formatSendAmount(9007199254740993123456789123456789n, 18)).toBe('9007199254740993.123456789123456789');
  });
  it.each(['-1', '1e-7', 'Infinity', 'NaN', '1.0000001', '', '1,25', '1.2.3'])('rejects invalid/overprecision amount %s', value => expect(parseSendAmount(value, 6)).toBe(null));
  it('supports zero-decimal and fractional input, without rounding up', () => {
    expect(parseSendAmount('.01', 2)).toBe(1n);
    expect(parseSendAmount('1.1', 0)).toBe(null);
    expect(sendPortion({ balance: 3n, decimals: 0, percent: 50 })).toBe('1');
  });
  it('keeps exact ERC20 Max and percentages', () => {
    expect(sendPortion({ balance: 123456789012345678901n, decimals: 18 })).toBe('123.456789012345678901');
    expect(sendPortion({ balance: 1000001n, decimals: 6, percent: 25 })).toBe('0.25');
  });
  it('reserves native gas even for percentages on tiny balances', () => {
    expect(sendPortion({ balance: 100n, decimals: 2, percent: 75, reserve: 90n })).toBe('0.1');
    expect(sendPortion({ balance: 50n, decimals: 2, percent: 100, reserve: 90n })).toBe('0');
    expect(sendPortion({ balance: 1000000000000000001n, decimals: 18, reserve: 1500000000000000n })).toBe('0.998500000000000001');
  });
  it('changes review identity for every money-relevant field', () => {
    const base = { address: '0xAAA', chainId: 56, token: { address: '0x111', decimals: 6 }, to: '0xBBB', amount: '1' };
    for (const change of [{ address: '0xCCC' }, { chainId: 1 }, { token: { address: '0x222', decimals: 6 } }, { token: { address: '0x111', decimals: 18 } }, { to: '0xDDD' }, { amount: '2' }]) {
      expect(sendReviewKey({ ...base, ...change })).not.toBe(sendReviewKey(base));
    }
  });
});
