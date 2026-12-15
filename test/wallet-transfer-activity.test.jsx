// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../src/i18n/locales/en.json';
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key.split('.').reduce((value, part) => value?.[part], en) ?? key }) }));
import WalletTransferActivity from '../src/components/wallet/WalletTransferActivity.jsx';
import { recordPendingTransfer, applyTransferReceipt, readWalletTransfers, TRANSFER_KEY } from '../src/lib/transferJournal.js';
const A = '0x' + '1'.repeat(40), B = '0x' + '2'.repeat(40), C = '0x' + '3'.repeat(40), H = '0x' + 'a'.repeat(64);
const details = (extra = {}) => ({ owner: A, to: B, hash: H, chainId: 1, symbol: 'ETH', decimals: 18, amount: '1', ...extra });
beforeEach(() => { localStorage.clear(); Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' }); });
afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); });
describe('wallet transfer activity', () => {
  it('shows an honest local-only empty state with no RPC work', () => {
    const read = vi.fn(); render(<WalletTransferActivity owner={A} getReadProvider={read} />);
    expect(screen.getByText(en.send.activityEmpty)).toBeTruthy(); expect(read).not.toHaveBeenCalled();
  });
  it('recovers an original-chain receipt and shows the right explorer/status', async () => {
    recordPendingTransfer(details({ chainId: 56 }));
    const read = vi.fn(async () => ({ getNetwork: async () => ({ chainId: 56n }), getTransactionReceipt: async () => ({ hash: H, status: 1, blockNumber: 8 }) }));
    render(<WalletTransferActivity owner={A} getReadProvider={read} />);
    await waitFor(() => expect(screen.getByText('Mined successfully')).toBeTruthy());
    expect(read).toHaveBeenCalledExactlyOnceWith(56);
    expect(screen.getByRole('link').href).toBe(`https://bscscan.com/tx/${H}`);
  });
  it('retains pending and labels a receipt RPC failure as unverified, never reverted', async () => {
    recordPendingTransfer(details());
    render(<WalletTransferActivity owner={A} getReadProvider={async () => { throw new Error('offline'); }} />);
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('unavailable'));
    expect(screen.getByText('Pending / unverified')).toBeTruthy(); expect(screen.queryByText('Reverted')).toBe(null);
    expect(readWalletTransfers(A)[0].status).toBe('pending');
  });
  it('does not show another account after switching, even if its RPC is still in flight', async () => {
    recordPendingTransfer(details());
    recordPendingTransfer(details({ owner: C, hash: '0x' + 'b'.repeat(64), amount: '2' }));
    applyTransferReceipt({ owner: C, chainId: 1, hash: '0x' + 'b'.repeat(64) }, { hash: '0x' + 'b'.repeat(64), status: 1 });
    let finish;
    const read = async () => new Promise(resolve => { finish = resolve; });
    const view = render(<WalletTransferActivity owner={A} getReadProvider={read} />);
    view.rerender(<WalletTransferActivity owner={C} getReadProvider={read} />);
    expect(screen.queryByText('1 ETH')).toBe(null); expect(screen.getByText('2 ETH')).toBeTruthy();
    await act(async () => { finish({ getNetwork: async () => ({ chainId: 1n }), getTransactionReceipt: async () => null }); });
  });
  it('shows bounded rows and lets the user expand all local transfers', () => {
    for (let i = 1; i <= 10; i++) {
      const row = recordPendingTransfer(details({ hash: '0x' + i.toString(16).padStart(64, '0'), amount: String(i) }));
      applyTransferReceipt(row, { hash: row.hash, status: 1 });
    }
    const view = render(<WalletTransferActivity owner={A} getReadProvider={vi.fn()} />);
    expect(view.container.querySelectorAll('li')).toHaveLength(8);
    fireEvent.click(screen.getByRole('button', { name: en.send.activityMore }));
    expect(view.container.querySelectorAll('li')).toHaveLength(10);
  });
  it('keeps manual checking available when only an older collapsed transfer is pending', () => {
    recordPendingTransfer(details({ createdAt: 1 }));
    for (let i = 1; i <= 8; i++) {
      const row = recordPendingTransfer(details({ hash: '0x' + i.toString(16).padStart(64, '0'), createdAt: i + 1 }));
      applyTransferReceipt(row, { hash: row.hash, status: 1 });
    }
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    const view = render(<WalletTransferActivity owner={A} getReadProvider={vi.fn()} />);
    expect(view.container.querySelectorAll('li')).toHaveLength(8);
    expect(screen.queryByText(en.send.transferStatus.pending)).toBe(null);
    expect(screen.getByRole('button', { name: en.send.checkStatus })).toBeTruthy();
  });
  it('reads cross-tab storage events and does not render malformed history', () => {
    render(<WalletTransferActivity owner={A} getReadProvider={vi.fn()} />);
    act(() => { localStorage.setItem(TRANSFER_KEY, JSON.stringify([details({ status: 'pending', createdAt: 1e100 })])); window.dispatchEvent(new StorageEvent('storage', { key: TRANSFER_KEY })); });
    expect(screen.getByText(en.send.activityEmpty)).toBeTruthy();
  });
  it('rotates small pending batches rather than starving older transfers', async () => {
    vi.useFakeTimers();
    for (let i = 1; i <= 5; i++) recordPendingTransfer(details({ hash: '0x' + i.toString(16).padStart(64, '0'), createdAt: i }));
    const hashes = new Set();
    const read = async () => ({ getNetwork: async () => ({ chainId: 1n }), getTransactionReceipt: async hash => { hashes.add(hash); return null; } });
    render(<WalletTransferActivity owner={A} getReadProvider={read} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(hashes.size).toBe(3);
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(hashes.size).toBe(5);
  });
  it('masks amounts and recipient text when the wallet privacy switch is on', () => {
    const row = recordPendingTransfer(details({ amount: '123.123456789' }));
    applyTransferReceipt(row, { hash: H, status: 1 });
    const view = render(<WalletTransferActivity owner={A} getReadProvider={vi.fn()} hideBalances />);
    expect(view.container.textContent).not.toContain('123.123456789');
    expect(view.container.textContent).not.toContain(B);
    view.rerender(<WalletTransferActivity owner={A} getReadProvider={vi.fn()} hideBalances={false} />);
    expect(view.container.textContent).toContain('123.123456789');
  });
  it('does not poll in a hidden document, and checks on visibility return', async () => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    recordPendingTransfer(details());
    const read = vi.fn(async () => ({ getNetwork: async () => ({ chainId: 1n }), getTransactionReceipt: async () => null }));
    render(<WalletTransferActivity owner={A} getReadProvider={read} />);
    expect(read).not.toHaveBeenCalled();
    await act(async () => { Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' }); document.dispatchEvent(new Event('visibilitychange')); });
    expect(read).toHaveBeenCalledTimes(1);
  });
});
