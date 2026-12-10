// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { cancellationWalletError, keeperIdentity, keeperUnresolved, matchesOrderFilters, orderWorkspaceInsights, orderNetworkId, readKeeperSnapshot } from '../src/lib/orderWorkspace.js';
import { orderManagementCopy, orderDate } from '../src/i18n/orderManagementCopy.js';
import { OrderManagementToolbar, OrderVerificationDetails } from '../src/components/orders/OrderManagement.jsx';
import { useKeeperOrderMonitor } from '../src/hooks/useKeeperOrderMonitor.js';

const clients = vi.hoisted(() => ({ cow: vi.fn(), jupiter: vi.fn() }));
vi.mock('../src/lib/cowOrders.js', () => ({ fetchCowKeeperState: clients.cow }));
vi.mock('../src/lib/solanaOrders.js', () => ({ fetchOpenSolanaKeeperOrders: clients.jupiter }));
const uid = `0x${'1'.repeat(64)}${'a'.repeat(40)}${'f'.repeat(8)}`;
const cow = (patch = {}) => ({ id: 'cow', type: 'limit', status: 'active', chainId: 56, fromToken: { symbol: 'BNB', address: '0xabc' }, toToken: { symbol: 'USDT' }, keeper: { provider: 'cow', chainId: 56, state: 'open', uid, ...patch } });
const jupiter = (id, maker, placedAt = 1) => ({ ...cow(), id, keeper: { provider: 'jupiter', state: 'open', maker, orderKey: id, placedAt } });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); clients.cow.mockReset(); clients.jupiter.mockReset(); });

describe('conservative lifecycle guards', () => {
  it.each(['open', 'not_open', 'unknown', 'cancel_pending'])('does not treat %s as safe-to-delete venue history', state => {
    expect(keeperUnresolved(cow({ state }))).toBe(true);
  });
  it.each(['fulfilled', 'cancelled', 'expired'])('recognizes confirmed terminal venue state %s', state => {
    expect(keeperUnresolved(cow({ state }))).toBe(false);
  });
  it('checks exact owner and network before allowing a CoW cancellation', () => {
    expect(cancellationWalletError(cow(), {})).toBe('WALLET_REQUIRED');
    expect(cancellationWalletError(cow(), { address: `0x${'a'.repeat(40)}`, chainId: 1 })).toBe('WRONG_NETWORK');
    expect(cancellationWalletError(cow(), { address: `0x${'b'.repeat(40)}`, chainId: 56 })).toBe('WRONG_OWNER');
    expect(cancellationWalletError(cow(), { address: `0x${'A'.repeat(40)}`, chainId: 56 })).toBeNull();
  });
  it('does not lowercase case-sensitive Solana maker identities', () => {
    expect(cancellationWalletError(jupiter('a', 'AbC'), { solanaAddress: 'abc' })).toBe('WRONG_OWNER');
    expect(cancellationWalletError(jupiter('a', 'AbC'), { solanaAddress: 'AbC' })).toBeNull();
  });
});

describe('bounded read-only reconciliation', () => {
  it('checks all makers separately, preserves absence as ambiguous and never marks a missing order filled', async () => {
    const evm = vi.fn(async () => ({ ok: true, state: 'fulfilled' }));
    const sol = vi.fn(async maker => ({ ok: true, orders: maker === 'makerA' ? [{ orderKey: 'solA' }] : [] }));
    const snapshot = await readKeeperSnapshot([cow(), jupiter('solA', 'makerA'), jupiter('solB', 'makerB'), jupiter('new', 'makerB', 199999)], { cow: evm, jupiter: sol, now: 200000 });
    expect(evm).toHaveBeenCalledOnce();
    expect(sol).toHaveBeenCalledTimes(2);
    expect(snapshot.cow.state).toBe('fulfilled');
    expect(snapshot.solA.state).toBe('open');
    expect(snapshot.solB.state).toBe('not_open');
    expect(snapshot.new.state).toBeNull();
    expect(snapshot.solB.identity).toBe(keeperIdentity(jupiter('solB', 'makerB')));
  });
  it('failed/unknown reads are errors, not evidence of execution or cancellation', async () => {
    const result = await readKeeperSnapshot([cow(), jupiter('s', 'maker')], {
      cow: async () => ({ ok: true, state: 'unknown' }), jupiter: async () => { throw new Error('offline'); }, now: 1000
    });
    expect(result.cow).toMatchObject({ error: true, checkedAt: null, state: null });
    expect(result.s).toMatchObject({ error: true, checkedAt: null, state: null });
  });
  it('never runs more than three requests concurrently and skips confirmed terminal records', async () => {
    let active = 0, peak = 0;
    const request = vi.fn(async () => { active++; peak = Math.max(peak, active); await Promise.resolve(); active--; return { ok: true, state: 'open' }; });
    await readKeeperSnapshot([...Array.from({ length: 10 }, (_, i) => ({ ...cow(), id: String(i) })), cow({ state: 'fulfilled' })], { cow: request, jupiter: vi.fn() });
    expect(peak).toBeLessThanOrEqual(3);
    expect(request).toHaveBeenCalledTimes(10);
  });
  it('does not start requests when aborted', async () => {
    const controller = new AbortController(); controller.abort();
    const request = vi.fn();
    await readKeeperSnapshot([cow()], { cow: request, signal: controller.signal });
    expect(request).not.toHaveBeenCalled();
  });
});

describe('workspace projections and details', () => {
  it('searches exact contracts/IDs and intersects filters without changing the source', () => {
    const order = cow();
    const before = JSON.stringify(order);
    expect(matchesOrderFilters(order, { query: ' BNB  0xabc ', type: 'limit', mode: 'keeper', status: 'active' })).toBe(true);
    expect(matchesOrderFilters(order, { mode: 'watch' })).toBe(false);
    expect(matchesOrderFilters(order, { status: 'history' })).toBe(false);
    expect(matchesOrderFilters({ ...order, status: 'expired' }, { status: 'history' })).toBe(true);
    expect(JSON.stringify(order)).toBe(before);
  });
  it.each(['fa', 'en'])('keeps verification closed by default with correct failure and identity wording in %s', locale => {
    render(<OrderVerificationDetails order={cow()} locale={locale} />);
    expect(screen.getByTestId('order-verification-cow').open).toBe(false);
    expect(screen.getByText(uid)).toBeTruthy();
    expect(screen.getByText(orderManagementCopy(locale).keeperHint)).toBeTruthy();
    expect(screen.getByText(orderManagementCopy(locale).notChecked)).toBeTruthy();
  });
  it('falls back safely for an unsupported date locale and rejects invalid dates', () => {
    expect(orderDate(null)).toBe('—');
    expect(orderDate('not-a-date')).toBe('—');
    expect(orderDate(1000, 'not_valid')).toBe('1970-01-01T00:00:01.000Z');
  });
  it('labels controls and emits explicit reset values', () => {
    const change = vi.fn();
    render(<OrderManagementToolbar filters={{ query: 'bnb', type: 'limit', mode: 'keeper', status: 'active' }} onChange={change} count={1} total={5} hasKeeper monitor={{ busy: true }} locale="en" t={k => k} />);
    expect(screen.getByText('1 of 5 orders')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Checking venues…' }).disabled).toBe(true);
    fireEvent.click(screen.getByText('Clear filters'));
    expect(change).toHaveBeenCalledWith({ query: '', type: 'all', mode: 'all', status: 'all', network: 'all' });
  });
});

function Monitor({ orders, accept }) {
  const state = useKeeperOrderMonitor(orders, accept);
  return <><button onClick={state.refresh}>refresh</button><output data-testid="checks">{JSON.stringify(state.checks)}</output></>;
}
describe('monitor cadence and request lifecycle', () => {
  it('coalesces repeated refreshes, retains last successful time on an error, and ignores results after unmount', async () => {
    clients.cow.mockResolvedValueOnce({ ok: true, state: 'open' });
    const accept = vi.fn();
    const view = render(<Monitor orders={[cow()]} accept={accept} />);
    await waitFor(() => expect(accept).toHaveBeenCalledTimes(1));
    const checkedAt = JSON.parse(screen.getByTestId('checks').textContent).cow.checkedAt;
    let resolve;
    clients.cow.mockImplementation(() => new Promise(r => { resolve = r; }));
    fireEvent.click(screen.getByText('refresh')); fireEvent.click(screen.getByText('refresh'));
    expect(clients.cow).toHaveBeenCalledTimes(2);
    await act(async () => { resolve({ ok: false }); });
    expect(JSON.parse(screen.getByTestId('checks').textContent).cow).toMatchObject({ error: true, checkedAt });
    fireEvent.click(screen.getByText('refresh'));
    view.unmount();
    await act(async () => { resolve({ ok: true, state: 'fulfilled' }); });
    expect(accept).toHaveBeenCalledTimes(2);
  });
  it('skips hidden-tab polling and resumes on visibility without requesting a wallet', async () => {
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    clients.cow.mockResolvedValue({ ok: true, state: 'open' });
    const accept = vi.fn();
    render(<Monitor orders={[cow()]} accept={accept} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(120000); });
    expect(clients.cow).not.toHaveBeenCalled();
    visibility.mockReturnValue('visible');
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(clients.cow).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
    expect(clients.cow).toHaveBeenCalledTimes(2);
  });
});

describe('watch expiry is not venue confirmation', () => {
  it('expires a paused watch plan but leaves an unresolved venue order for reconciliation', async () => {
    const { expireStale, pauseOrder, resumeOrder } = await import('../src/lib/orders.js');
    const pausedWatch = { ...cow(), keeper: undefined, status: 'paused', expiresAt: 1000 };
    const liveVenue = { ...cow(), expiresAt: 1000 };
    const expired = expireStale([pausedWatch, liveVenue], 2000);
    expect(expired[0].status).toBe('expired');
    expect(expired[1].status).toBe('active');
    expect(resumeOrder(pausedWatch, 2000).status).toBe('expired');
    expect(pauseOrder(liveVenue)).toBe(liveVenue);
  });
  it('rejects unbounded keeper input before constructing large base-unit values', async () => {
    // The arithmetic helpers are covered with their real implementations in order-review-next.test.jsx.
    const { keeperInputReview } = await vi.importActual('../src/lib/orderInputReview.js');
    const tokens = { fromToken: { decimals: 18 }, toToken: { decimals: 6 } };
    expect(keeperInputReview({ ...tokens, amountIn: '1'.repeat(257), targetRate: '1' }).error).toBe('BAD_AMOUNT');
    expect(keeperInputReview({ ...tokens, amountIn: '1', targetRate: '1'.repeat(257) }).error).toBe('BAD_TARGET');
    expect(orderDate(1e100)).toBe('—');
  });
});

it('aborts a venue read at the monitor timeout and reports an error, never a fill', async () => {
  vi.useFakeTimers();
  clients.cow.mockImplementation((_chain, _uid, { signal }) => new Promise(resolve => {
    signal.addEventListener('abort', () => resolve({ ok: false, state: 'unknown' }));
  }));
  const accept = vi.fn();
  render(<Monitor orders={[cow()]} accept={accept} />);
  await act(async () => { await vi.advanceTimersByTimeAsync(15001); });
  expect(accept).toHaveBeenCalledOnce();
  expect(accept.mock.calls[0][0].cow).toMatchObject({ error: true, checkedAt: null, state: null });
});


describe('merged control center projections', () => {
  it('normalizes Jupiter networks without conflating them with an EVM chain ID', () => {
    expect(orderNetworkId(jupiter('a', 'maker'))).toBe('solana');
    expect(matchesOrderFilters({ ...jupiter('a', 'maker'), chainId: 101 }, { network: 'solana' })).toBe(true);
    expect(matchesOrderFilters(cow(), { network: 'solana' })).toBe(false);
    expect(matchesOrderFilters(cow(), { network: 56 })).toBe(true);
  });
  it('counts every strategy while keeping venue fills separate from local handoffs and ambiguous states', () => {
    const records = [
      cow({ state: 'fulfilled' }),
      { ...cow(), keeper: undefined, status: 'filled' },
      jupiter('ambiguous', 'maker'),
      { id: 'draft', type: 'dca', status: 'paused' },
      { id: 'twap', type: 'twap', status: 'cancelled' },
      { id: 'expiry', type: 'limit', status: 'expired' }
    ];
    records[2].keeper.state = 'not_open';
    const before = JSON.stringify(records);
    expect(orderWorkspaceInsights(records)).toEqual({ total: 6, active: 2, paused: 1, history: 3, venueFilled: 1, handoffs: 1, cancelled: 1, expired: 1 });
    expect(JSON.stringify(records)).toBe(before);
  });
  it('applies insight time windows to creation time, excludes missing/future dates, and keeps all-time legacy records', () => {
    const now = 200 * 86400000;
    const records = [
      { status: 'cancelled', createdAt: now - 86400000 },
      { status: 'cancelled', createdAt: now - 60 * 86400000 },
      { status: 'cancelled' }, { status: 'cancelled', createdAt: now + 86400000 }
    ];
    expect(orderWorkspaceInsights(records, { windowDays: 30, now }).cancelled).toBe(1);
    expect(orderWorkspaceInsights(records, { windowDays: 90, now }).cancelled).toBe(2);
    expect(orderWorkspaceInsights(records, { now }).cancelled).toBe(4);
  });
});
