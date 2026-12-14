// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useKeeperReadiness } from '../src/hooks/useKeeperReadiness.js';
import KeeperReadiness from '../src/components/orders/KeeperReadiness.jsx';
import { orderCapabilities } from '../server/orderCapabilities.js';

beforeEach(() => { vi.spyOn(document, 'hidden', 'get').mockReturnValue(false); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });
const fixture = () => { vi.stubEnv('JUPITER_API_KEY', 'server-only'); return orderCapabilities(); };
const res = body => new Response(JSON.stringify(body));

it('shows configuration rather than verified execution and exposes a read-only retry', () => {
  const refresh = vi.fn();
  render(<KeeperReadiness chainId={56} refresh={refresh} state={{ phase: 'configured', platformFeeBps: 70, checkedAt: Date.now() }} />);
  expect(screen.getAllByRole('status')[0].textContent).toContain('execution are not verified');
  expect(screen.getByText(/0.70%/)).toBeTruthy();
  fireEvent.click(screen.getByText('Check again'));
  expect(refresh).toHaveBeenCalledTimes(1);
});
it('renders readable Persian blockers without exposing configuration values', () => {
  render(<KeeperReadiness chainId="solana" locale="fa" refresh={() => {}} state={{ phase: 'blocked', reason: 'JUPITER_NOT_CONFIGURED' }} />);
  expect(screen.getByTestId('keeper-readiness').getAttribute('dir')).toBe('rtl');
  expect(screen.getByText(/مدیر سرور باید/)).toBeTruthy();
  expect(screen.getByText(/حساب سفارش قفل/)).toBeTruthy();
  expect(screen.queryByText('JUPITER_NOT_CONFIGURED')).toBeNull();
});
it('does not read anything when the keeper form is not active', () => {
  const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
  const { result } = renderHook(() => useKeeperReadiness(56, false));
  expect(fetcher).not.toHaveBeenCalled();
  expect(result.current.canRequestSignature).toBe(false);
});
it('ignores a late response for the previous network', async () => {
  let resolveFirst;
  const first = new Promise(resolve => { resolveFirst = resolve; });
  vi.stubGlobal('fetch', vi.fn().mockImplementationOnce(() => first).mockImplementation(async () => res(fixture())));
  const { result, rerender } = renderHook(({ chain }) => useKeeperReadiness(chain, true), { initialProps: { chain: 56 } });
  expect(result.current.canRequestSignature).toBe(false);
  rerender({ chain: 'solana' });
  await waitFor(() => expect(result.current.state?.provider).toBe('jupiter'));
  await act(async () => { resolveFirst(res(fixture())); });
  expect(result.current.state.provider).toBe('jupiter');
  expect(result.current.state.chainKey).toBe('solana');
});
it('supports manual retry after an unavailable endpoint', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 404 })).mockImplementation(async () => res(fixture()));
  vi.stubGlobal('fetch', fetcher);
  const { result } = renderHook(() => useKeeperReadiness(56, true));
  await waitFor(() => expect(result.current.state?.phase).toBe('unavailable'));
  act(() => result.current.refresh());
  await waitFor(() => expect(result.current.canRequestSignature).toBe(true));
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it('refreshes a visible form after 30 seconds without sending an order', async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn(async () => res(fixture())); vi.stubGlobal('fetch', fetcher);
  const { result, unmount } = renderHook(() => useKeeperReadiness(56, true));
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(result.current.canRequestSignature).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(30000); });
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls.every(([path, init]) => path.endsWith('/orders/capabilities') && init.method === 'GET')).toBe(true);
  unmount();
  await vi.advanceTimersByTimeAsync(60000);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it('pauses and disables while hidden, then checks afresh when visible', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const fetcher = vi.fn(async () => res(fixture())); vi.stubGlobal('fetch', fetcher);
  const { result } = renderHook(() => useKeeperReadiness(56, true));
  await waitFor(() => expect(result.current.canRequestSignature).toBe(true));
  hidden.mockReturnValue(true);
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  expect(result.current.canRequestSignature).toBe(false);
  expect(fetcher).toHaveBeenCalledTimes(1);
  hidden.mockReturnValue(false);
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  await waitFor(() => expect(result.current.canRequestSignature).toBe(true));
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it('aborts the active read when the form unmounts', () => {
  let signal;
  vi.stubGlobal('fetch', vi.fn((_path, init) => { signal = init.signal; return new Promise(() => {}); }));
  const { unmount } = renderHook(() => useKeeperReadiness(56, true));
  expect(signal.aborted).toBe(false);
  unmount();
  expect(signal.aborted).toBe(true);
});
