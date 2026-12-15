import { describe, it, expect } from 'vitest';
import { classifySendFailure, receiptStatus, transactionHash } from '../src/lib/sendSubmission.js';
const hash = '0x' + 'a'.repeat(64);
describe('conservative submission classification', () => {
  it('normalizes only valid public hashes', () => {
    expect(transactionHash('  ' + hash.toUpperCase().replace('0X', '0x') + '  ')).toBe(hash);
    expect(transactionHash('javascript:alert(1)')).toBe(null);
  });
  it.each(['network timeout', 'request denied', 'disconnected'])('does not convert %s into proof of rejection/no broadcast', message => {
    expect(classifySendFailure(new Error(message), true).uncertain).toBe(true);
    expect(classifySendFailure(new Error(message), false).uncertain).toBe(false);
  });
  it('recognizes explicit nested wallet rejection', () => {
    expect(classifySendFailure({ code: -32603, error: { code: 4001 } }, true)).toMatchObject({ reason: 'REJECTED', uncertain: false });
  });
  it('an available hash prevents offering retry even with a contradictory rejection code', () => {
    expect(classifySendFailure({ code: 4001, transactionHash: hash }, true).uncertain).toBe(true);
  });
  it('recovers a valid receipt hash when another error hash field is malformed', () => {
    expect(classifySendFailure({ transactionHash: 'bad', receipt: { hash } }, true).hash).toBe(hash);
  });
  it('accepts explicit numeric/hex statuses, not coercible booleans or empty strings', () => {
    for (const value of [0, 0n, '0', '0x0']) expect(receiptStatus(value)).toBe(0);
    for (const value of [1, 1n, '1', '0x1']) expect(receiptStatus(value)).toBe(1);
    for (const value of [null, undefined, '', true, false, {}, 2]) expect(receiptStatus(value)).toBe(null);
  });
});
