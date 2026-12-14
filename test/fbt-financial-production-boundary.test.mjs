import test from 'node:test';
import assert from 'node:assert/strict';
import { executeWithAdapter, verifyTransactionRequest } from '../src/lib/intent-ai/executionAdapters.js';
const tx = { chainId: 1, to: `0x${'a'.repeat(40)}`, data: '0x1234', value: '1000000000000000001' };
test('base-unit validation cannot round an over-limit uint256 down to an allowed Number', () => {
  assert.equal(verifyTransactionRequest({ transaction: tx, expected: { maxValue: '1000000000000000000' } }).code, 'VALUE_LIMIT_EXCEEDED');
  assert.equal(verifyTransactionRequest({ transaction: tx, expected: { maxValue: tx.value } }).ok, true);
  for (const value of [1e18, -1, '1e18', '1.2', (2n ** 256n).toString()]) assert.equal(verifyTransactionRequest({ transaction: { ...tx, value } }).ok, false);
  assert.equal(verifyTransactionRequest({ transaction: { ...tx, data: '0x123' } }).ok, false);
});
test('production cannot use the non-durable generic adapter to bypass the bounded wallet mandate', async () => {
  let sign = 0, submit = 0;
  const result = await executeWithAdapter({ environment: 'production', transaction: tx,
    authorization: { executionAuthorized: true }, idempotencyKey: 'production-attempt',
    signer: async () => { sign++; }, adapter: { submit: async () => { submit++; } } });
  assert.equal(result.code, 'BOUNDED_WALLET_EXECUTOR_REQUIRED'); assert.equal(result.signCalled, false);
  assert.equal(sign, 0); assert.equal(submit, 0);
});
