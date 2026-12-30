/** Offline desired-behaviour regression. RPC/wallet effects are fixtures. */
import { expect, it, vi } from 'vitest';
import { executeLifiSwap } from '../src/lib/lifi.js';
import { spenderFor } from '../src/lib/swap.js';
import { readFileSync } from 'node:fs';
const receiver = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
it('LI.FI refuses a wrong wallet network before any send', async () => {
  const signer = {
    provider: { getNetwork: vi.fn(async () => ({ chainId: 42161 })) },
    getAddress: vi.fn(async () => '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'),
    sendTransaction: vi.fn(async () => ({ hash: '0xmock', wait: async () => ({ status: 1 }) }))
  };
  const quote = { source: 'lifi', amountInWei: 10000n, lifi: {
    transactionRequest: { chainId: 8453, to: receiver, data: '0x1234', value: '0' },
    feeWallet: receiver,
    feeSplit: { recipients: [{ name: 'fbt-swap', fee: '70', walletAddress: receiver }] }
  } };
  await expect(executeLifiSwap({ signer, chainId: 8453, quote, expectFeeBps: 70, expectFeeReceiver: receiver })).rejects.toMatchObject({ code: 'EXECUTION_WRONG_CHAIN' });
  expect(signer.sendTransaction).not.toHaveBeenCalled();
});
it('same-source quotes with a changed spender trigger a fresh allowance read', () => {
  const old = { source: 'lifi', approvalAddress: '0x1111111111111111111111111111111111111111' };
  const fresh = { source: 'lifi', approvalAddress: '0x2222222222222222222222222222222222222222' };
  expect(old.source).toBe(fresh.source);
  expect(spenderFor(8453, old)).not.toBe(spenderFor(8453, fresh));
  // Source-level corroboration only, not a rendered Swap interaction test.
  const page = readFileSync(new URL('../src/pages/Swap.jsx', import.meta.url), 'utf8');
  expect(page).toContain('if (!fromToken.native) { // Fresh spender/amount');
});
