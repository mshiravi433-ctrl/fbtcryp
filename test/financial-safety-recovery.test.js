import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { dlnQuoteChanged } from '../src/lib/dln.js';
import { equityBuyUrl } from '../src/lib/equityBuy.js';
import { settleSolanaBroadcast, pendingSolanaSwap } from '../src/lib/solanaSettlement.js';
import { recordSwap, loadSwapHistory } from '../src/lib/swapHistory.js';
import { rememberDlnTransfer, loadDlnTransfers } from '../src/lib/dlnHistory.js';
import { createTransactionHistory, TX_STATUS } from '../src/lib/lending-service.js';
beforeEach(() => { const rows = new Map(); vi.stubGlobal('localStorage', { getItem: (k) => rows.get(k) ?? null, setItem: (k,v) => rows.set(k,v) }); });
afterEach(() => vi.unstubAllGlobals());
describe('financial public recovery data', () => {
  it('preserves selected equity USD budget without treating dollars as token units', () => {
    const url = new URL(equityBuyUrl({ mint: 'So11111111111111111111111111111111111111112' }, '250.50'), 'https://example.test');
    expect(url.searchParams.get('budgetUsd')).toBe('250.50');
    expect(url.searchParams.has('amount')).toBe(false);
    expect(equityBuyUrl({ mint: 'bad' }, '10')).toBeNull();
  });
  it.each([null, { ok: false, code: 'TIMEOUT' }])('keeps broadcast-only Solana evidence pending (%j)', async (answer) => {
    const record = recordSwap({ network: 'solana', fromSymbol: 'USDC', toSymbol: 'SOL' });
    const result = await settleSolanaBroadcast({ signature: 'public-hash', recordId: record.id, confirm: async () => answer });
    expect(result.status).toBe('pending');
    expect(loadSwapHistory()[0]).toMatchObject({ txHash: 'public-hash', status: 'pending' });
  });
  it('recovers only the connected Solana owner with a broadcast hash after reload', () => {
    recordSwap({ network: 'solana', owner: 'Alice', fromMint: 'mint-one', toMint: 'mint-two' });
    expect(pendingSolanaSwap('Alice')).toBeNull();
    const row = recordSwap({ network: 'solana', owner: 'Alice', fromMint: 'mint-one', toMint: 'mint-two', txHash: 'public-hash' });
    expect(pendingSolanaSwap('Bob')).toBeNull();
    expect(pendingSolanaSwap('alice')).toBeNull();
    expect(pendingSolanaSwap('Alice')).toMatchObject({ id: row.id, txHash: 'public-hash', fromMint: 'mint-one', toMint: 'mint-two' });
  });
  it('only accepts explicit confirmation and reports on-chain failure separately', async () => {
    expect((await settleSolanaBroadcast({ signature: 'hash', confirm: async () => ({ ok: true }) })).status).toBe('confirmed');
    expect((await settleSolanaBroadcast({ signature: 'hash', confirm: async () => ({ ok: false, code: 'TRANSACTION_ERROR' }) })).status).toBe('failed');
  });
  it('keeps a thrown RPC read pending rather than manufacturing failure or success', async () => {
    expect((await settleSolanaBroadcast({ signature: 'hash', confirm: async () => { throw new Error('RPC down'); } })).status).toBe('pending');
  });
  it('DLN price or fixed-cost changes require renewed consent', () => {
    const shown = { toAmount: '900', fixFee: '30' };
    expect(dlnQuoteChanged(shown, { ...shown })).toBe(false);
    expect(dlnQuoteChanged(shown, { ...shown, toAmount: '899' })).toBe(true);
    expect(dlnQuoteChanged(shown, { ...shown, fixFee: '31' })).toBe(true);
    expect(dlnQuoteChanged(null, shown)).toBe(true);
  });
  it('DLN local recovery is source-submitted only and scoped to its wallet', () => {
    rememberDlnTransfer({ id: 'dln-one', walletAddress: '0xABC', sourceTxHash: '0xpublic',
      executionStatus: 'COMPLETED', privateKey: 'must-not-persist', destinationTxHash: 'unproven' });
    expect(loadDlnTransfers('0xabc')[0]).toMatchObject({ executionStatus: 'SUBMITTED', status: 'BRIDGING' });
    expect(loadDlnTransfers('other')).toEqual([]);
    expect(JSON.stringify(loadDlnTransfers('0xabc'))).not.toContain('unproven');
    expect(JSON.stringify(loadDlnTransfers('0xabc'))).not.toContain('must-not-persist');
  });
  it('lending partial hash updates retain wallet, amount, chain and pending status', () => {
    const history = createTransactionHistory();
    history.record({ id: 'attempt', wallet: '0xABC', action: 'supply', asset: 'USDC', chainId: 8453, amount: '1', status: TX_STATUS.PENDING });
    history.record({ id: 'attempt', hash: '0xbroadcast' });
    expect(history.list({ wallet: '0xabc', chainId: 8453 })[0]).toMatchObject({ amount: '1', hash: '0xbroadcast', status: TX_STATUS.PENDING, action: 'supply' });
  });
});
