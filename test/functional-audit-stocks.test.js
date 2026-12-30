/** Shared Stocks -> Solana swap audit. Fake wallet returns a public marker;
 * the transaction is unsigned test data and never signed or broadcast.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import { signAndSendSolana } from '../src/lib/solanaWallet.js';
import { readFileSync } from 'node:fs';
afterEach(() => vi.unstubAllGlobals());
it('broadcast helper stays broadcast-only; caller now requires confirmation', async () => {
  const key = new PublicKey('11111111111111111111111111111111');
  const transaction = new Transaction({ feePayer: key, recentBlockhash: key.toBase58() })
    .add(SystemProgram.transfer({ fromPubkey: key, toPubkey: key, lamports: 1 }));
  const payload = Buffer.from(transaction.serialize({ requireAllSignatures: false, verifySignatures: false })).toString('base64');
  const fetch = vi.fn(() => { throw new Error('No RPC should be reached by this helper'); });
  vi.stubGlobal('fetch', fetch);
  const send = vi.fn(async () => ({ signature: 'mock-broadcast-only' }));
  vi.stubGlobal('window', { solana: { signAndSendTransaction: send } });
  expect(await signAndSendSolana(payload, false)).toBe('mock-broadcast-only');
  expect(send).toHaveBeenCalledOnce();
  expect(fetch).not.toHaveBeenCalled();
  // Caller-level source evidence, NOT a rendered SolanaSwap execution test:
  const page = readFileSync(new URL('../src/pages/SolanaSwap.jsx', import.meta.url), 'utf8');
  expect(page).toContain('if (solRecordId) confirmSwap(solRecordId, signature);');
  expect(page).toContain('await settleSolanaBroadcast({ signature, recordId: solRecordId })');
  expect(page).toContain("if (settlement.status !== 'confirmed') {");
});
it('equity Buy preserves the selected USD budget in its handoff', () => {
  const page = readFileSync(new URL('../src/pages/Stocks.jsx', import.meta.url), 'utf8');
  const body = page.slice(page.indexOf('const buy = (asset) => {'), page.indexOf('\n  };', page.indexOf('const buy = (asset) => {')));
  expect(body).toContain('equityBuyUrl(asset, amount)');
});
