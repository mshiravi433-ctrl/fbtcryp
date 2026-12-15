// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TRANSFER_KEY, recordPendingTransfer, readWalletTransfers, applyTransferReceipt, markTransferReplaced, refreshWalletTransfer } from '../src/lib/transferJournal.js';
import { rememberConfirmedSend } from '../src/lib/confirmedSend.js';
import { readSendHistory } from '../src/lib/sendHistory.js';
const A = '0x' + '1'.repeat(40), B = '0x' + '2'.repeat(40), C = '0x' + '3'.repeat(40), H = '0x' + 'a'.repeat(64);
const details = (extra = {}) => ({ owner: A, to: B, hash: H, chainId: 1, symbol: 'ETH', decimals: 18, amount: '0.000000000000000001', ...extra });
const receipt = (extra = {}) => ({ hash: H, status: 1, blockNumber: 42, ...extra });
beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });
describe('account-scoped persistent transfer journal', () => {
  it('survives rereading without rounded amounts and excludes all other accounts', () => {
    recordPendingTransfer(details());
    expect(readWalletTransfers(A)[0].amount).toBe('0.000000000000000001');
    expect(readWalletTransfers(C)).toEqual([]); expect(readWalletTransfers()).toEqual([]);
    expect(readWalletTransfers('invalid')).toEqual([]);
  });
  it('stores only public whitelisted data, not supplied secrets or provider objects', () => {
    recordPendingTransfer(details({ mnemonic: 'SECRET_FIXTURE', privateKey: 'SECRET_FIXTURE', provider: { key: 'SECRET_FIXTURE' } }));
    expect(localStorage.getItem(TRANSFER_KEY)).not.toContain('SECRET_FIXTURE');
  });
  it.each([{ hash: 'javascript:alert(1)' }, { owner: 'bad' }, { chainId: -1 }, { amount: '-1' }, { amount: '1e9' }, { decimals: 256 }, { createdAt: 1e100 }])('refuses malformed record %j', extra => {
    expect(recordPendingTransfer(details(extra))).toBe(null); expect(readWalletTransfers(A)).toHaveLength(0);
  });
  it('caps all stored records and never downgrades confirmed on duplicate callbacks', () => {
    recordPendingTransfer(details()); applyTransferReceipt(details(), receipt()); recordPendingTransfer(details());
    expect(readWalletTransfers(A)[0].status).toBe('confirmed');
    for (let i = 1; i < 110; i++) recordPendingTransfer(details({ hash: '0x' + i.toString(16).padStart(64, '0') }));
    expect(JSON.parse(localStorage.getItem(TRANSFER_KEY))).toHaveLength(100);
  });
  it('recovers safely from corrupt and inaccessible storage', () => {
    localStorage.setItem(TRANSFER_KEY, '{bad'); expect(readWalletTransfers(A)).toEqual([]);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(recordPendingTransfer(details())).toBe(null);
  });
  it('accepts a receipt only for the exact chain/account/hash and does not trust missing status', () => {
    recordPendingTransfer(details());
    expect(applyTransferReceipt(details({ chainId: 56 }), receipt())).toBe(null);
    expect(applyTransferReceipt(details({ owner: C }), receipt())).toBe(null);
    expect(applyTransferReceipt(details(), receipt({ hash: '0x' + 'b'.repeat(64) }))).toBe(null);
    expect(applyTransferReceipt(details(), receipt({ status: null }))).toBe(null);
    expect(readWalletTransfers(A)[0].status).toBe('pending'); expect(readSendHistory(A)).toHaveLength(0);
  });
  it.each(['', true, false, {}, 'success'])('never settles a coercible/malformed receipt status %s', status => {
    recordPendingTransfer(details());
    expect(applyTransferReceipt(details(), receipt({ status }))).toBe(null);
    expect(readWalletTransfers(A)[0].status).toBe('pending');
    expect(readSendHistory(A)).toHaveLength(0);
  });
  it('records an exact matching mined revert attached to a rejected wait()', async () => {
    recordPendingTransfer(details());
    await rememberConfirmedSend({ hash: H, wait: async () => { throw Object.assign(new Error('reverted'), { receipt: receipt({ status: 0 }) }); } }, { owner: A, address: B, chainId: 1 });
    expect(readWalletTransfers(A)[0].status).toBe('failed');
    expect(readSendHistory(A)).toHaveLength(0);
  });
  it('does not apply another transaction revert from a rejected wait()', async () => {
    recordPendingTransfer(details());
    await rememberConfirmedSend({ hash: H, wait: async () => { throw Object.assign(new Error('reverted'), { receipt: receipt({ hash: '0x' + 'b'.repeat(64), status: 0 }) }); } }, { owner: A, address: B, chainId: 1 });
    expect(readWalletTransfers(A)[0].status).toBe('pending');
  });
  it('confirmation is idempotent across the waiter and independent receipt recovery', async () => {
    recordPendingTransfer(details());
    applyTransferReceipt(details(), receipt());
    await rememberConfirmedSend({ hash: H, wait: async () => receipt() }, { owner: A, address: B, chainId: 1 });
    applyTransferReceipt(details(), receipt());
    expect(readSendHistory(A)).toHaveLength(1); expect(readWalletTransfers(A)[0].status).toBe('confirmed');
  });
  it('revert, cancellation and replacement do not establish a trusted recipient', async () => {
    recordPendingTransfer(details()); applyTransferReceipt(details(), receipt({ status: 0 }));
    expect(readWalletTransfers(A)[0].status).toBe('failed'); expect(readSendHistory(A)).toHaveLength(0);
    for (const cancelled of [true, false]) {
      localStorage.clear(); recordPendingTransfer(details());
      await rememberConfirmedSend({ hash: H, wait: async () => { throw Object.assign(new Error('replaced'), { code: 'TRANSACTION_REPLACED', cancelled }); } }, { owner: A, address: B, chainId: 1 });
      expect(readWalletTransfers(A)[0].status).toBe(cancelled ? 'cancelled' : 'replaced');
      expect(readSendHistory(A)).toHaveLength(0);
    }
  });
  it('cannot overwrite terminal states with a late cancellation', () => {
    recordPendingTransfer(details()); applyTransferReceipt(details(), receipt());
    expect(markTransferReplaced(details(), true)).toBe(null); expect(readWalletTransfers(A)[0].status).toBe('confirmed');
  });
});
describe('read-only receipt recovery after reload', () => {
  it('uses the original transaction chain and recovers a mined receipt', async () => {
    const row = recordPendingTransfer(details({ chainId: 56 }));
    const provider = { getNetwork: vi.fn(async () => ({ chainId: 56n })), getTransactionReceipt: vi.fn(async () => receipt()) };
    const getReadProvider = vi.fn(async () => provider);
    const result = await refreshWalletTransfer(row, getReadProvider);
    expect(getReadProvider).toHaveBeenCalledExactlyOnceWith(56);
    expect(provider.getTransactionReceipt).toHaveBeenCalledExactlyOnceWith(H);
    expect(result.row.status).toBe('confirmed');
    expect(readSendHistory(A)[0].chainId).toBe(56);
  });
  it.each(['missing', 'offline', 'wrong-network', 'bad-receipt'])('does not invent failed/confirmed from %s', async mode => {
    const row = recordPendingTransfer(details());
    const provider = { getNetwork: async () => ({ chainId: mode === 'wrong-network' ? 56n : 1n }), getTransactionReceipt: async () => {
      if (mode === 'offline') throw new Error('offline');
      if (mode === 'bad-receipt') return receipt({ hash: '0x' + 'b'.repeat(64) });
      return null;
    } };
    await refreshWalletTransfer(row, async () => provider);
    expect(readWalletTransfers(A)[0].status).toBe('pending'); expect(readSendHistory(A)).toHaveLength(0);
  });
  it('bounds a hung RPC, with no signature, send or retry', async () => {
    const row = recordPendingTransfer(details()), getReadProvider = vi.fn(() => new Promise(() => {}));
    expect((await refreshWalletTransfer(row, getReadProvider, { timeoutMs: 5 })).error).toBe('unavailable');
    expect(getReadProvider).toHaveBeenCalledTimes(1); expect(readWalletTransfers(A)[0].status).toBe('pending');
  });
  it('shares concurrent reads and avoids rechecking terminal records', async () => {
    const row = recordPendingTransfer(details());
    const getReadProvider = vi.fn(async () => ({ getNetwork: async () => ({ chainId: 1n }), getTransactionReceipt: async () => receipt() }));
    await Promise.all([refreshWalletTransfer(row, getReadProvider), refreshWalletTransfer(row, getReadProvider)]);
    expect(getReadProvider).toHaveBeenCalledTimes(1);
    await refreshWalletTransfer(readWalletTransfers(A)[0], getReadProvider);
    expect(getReadProvider).toHaveBeenCalledTimes(1);
  });
  it('refuses an unsupported chain without opening any provider', async () => {
    const row = recordPendingTransfer(details({ chainId: 999999 })), getReadProvider = vi.fn();
    expect((await refreshWalletTransfer(row, getReadProvider)).error).toBe('unavailable');
    expect(getReadProvider).not.toHaveBeenCalled();
  });
});
