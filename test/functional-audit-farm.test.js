/** Offline desired-behaviour regression. RPC/wallet effects are fixtures. */
import { afterEach, expect, it, vi } from 'vitest';
import { executeGuardedStep, isTransactionTimeout } from '../src/lib/defi/guardedExecution.js';
import { recordAaveAction, updateAaveAction, timeoutAaveAction, loadAaveHistory } from '../src/lib/defi/aaveV3History.js';
import { readFileSync } from 'node:fs';
afterEach(() => vi.unstubAllGlobals());
it('Farm timeout keeps the broadcast hash through the wired onBroadcast callback', async () => {
  const values = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) });
  const owner = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const provider = { getNetwork: async () => ({ chainId: 8453 }) };
  const signer = { provider, getAddress: async () => owner, sendTransaction: vi.fn(async () => ({ hash: '0xbroadcast-known', wait: () => new Promise(() => {}) })) };
  const row = recordAaveAction({ action: 'supply', owner, amountUsdcWei: 100n });
  try {
    await executeGuardedStep({ signer, provider, owner, chainId: 8453,
      step: { to: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', data: '0x', value: 0n }, timeoutMs: 5,
      onBroadcast: (tx) => updateAaveAction(row.id, { txHash: tx.hash }) });
    throw new Error('expected timeout');
  } catch (err) {
    expect(isTransactionTimeout(err)).toBe(true);
    expect(err.detail?.hash).toBeUndefined();
    timeoutAaveAction(row.id);
  }
  expect(signer.sendTransaction).toHaveBeenCalledOnce();
  expect(loadAaveHistory()[0]).toMatchObject({ status: 'timeout', txHash: '0xbroadcast-known' });
  const panel = readFileSync(new URL('../src/components/Farm/AaveBaseUsdcPanel.jsx', import.meta.url), 'utf8');
  expect(panel).toContain('executeGuardedStep({');
  expect(panel).toContain('onBroadcast:');
});
