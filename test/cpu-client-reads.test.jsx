// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { getGlobal, getChart, getOhlc, clearApiCache, invalidate } from '../src/lib/api';
import { usePoll } from '../src/hooks/useMarket';
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const json = data => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
const flush = () => act(async () => { await Promise.resolve(); });
afterEach(() => { cleanup(); clearApiCache(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

it('twenty simultaneous public data consumers send one backend read', async () => {
  const gate = deferred(); const fetch = vi.fn(() => gate.promise); vi.stubGlobal('fetch', fetch);
  const reads = Array.from({ length: 20 }, () => getGlobal());
  await flush(); expect(fetch).toHaveBeenCalledTimes(1);
  gate.resolve(json({ mcap: 1000 }));
  const rows = await Promise.all(reads);
  expect(rows.every(row => row.mcap === 1000 && row.dataProvenance === 'live')).toBe(true);
  await getGlobal(); expect(fetch).toHaveBeenCalledTimes(1);
});
it('invalidating a pending read starts a fresh generation; the old result cannot refill its cache', async () => {
  const old = deferred(), next = deferred();
  const fetch = vi.fn().mockImplementationOnce(() => old.promise).mockImplementationOnce(() => next.promise);
  vi.stubGlobal('fetch', fetch);
  const first = getGlobal(); await flush();
  invalidate('global'); const second = getGlobal(); await flush(); expect(fetch).toHaveBeenCalledTimes(2);
  next.resolve(json({ mcap: 2000 })); await second;
  old.resolve(json({ mcap: 1 })); await first;
  expect((await getGlobal()).mcap).toBe(2000); expect(fetch).toHaveBeenCalledTimes(2);
});
it('clearing the cache before an old queued task starts still isolates the two generations', async () => {
  let n = 0; vi.stubGlobal('fetch', vi.fn(async () => json({ mcap: ++n })));
  const first = getGlobal(); clearApiCache(); const second = getGlobal();
  await Promise.all([first, second]);
  expect((await getGlobal()).mcap).toBe(2);
});
it('coalesces an outage fallback but retains its offline provenance', async () => {
  const fetch = vi.fn(async () => { throw Error('fixture outage'); }); vi.stubGlobal('fetch', fetch);
  const rows = await Promise.all(Array.from({ length: 20 }, () => getGlobal()));
  expect(fetch).toHaveBeenCalledTimes(3); // backend, CoinGecko, CoinLore, once each
  expect(rows.every(row => row.dataProvenance === 'offline')).toBe(true);
});
it('expired data refreshes rather than using coalescing to extend its TTL', async () => {
  vi.useFakeTimers(); let value = 0;
  const fetch = vi.fn(async () => json({ mcap: ++value })); vi.stubGlobal('fetch', fetch);
  await getGlobal(); vi.advanceTimersByTime(45001);
  const rows = await Promise.all(Array.from({ length: 10 }, () => getGlobal()));
  expect(fetch).toHaveBeenCalledTimes(2); expect(rows.every(row => row.mcap === 2)).toBe(true);
});
it.each([['chart', getChart], ['ohlc', getOhlc]])('%s read keys never combine different quote currencies', async (_name, read) => {
  const fetch = vi.fn(async url => json(String(url).includes('vs=eur') ? [[1, 90, 92, 88, 91]] : [[1, 100, 102, 98, 101]]));
  vi.stubGlobal('fetch', fetch);
  const [usd, eur] = await Promise.all([read('bitcoin', 7, 'usd'), read('bitcoin', 7, 'eur')]);
  expect(fetch).toHaveBeenCalledTimes(2); expect(usd).not.toEqual(eur);
});
it('slow polls, visibility events and explicit refresh join the same in-flight read', async () => {
  vi.useFakeTimers(); vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  const first = deferred(); const fn = vi.fn().mockImplementationOnce(() => first.promise).mockResolvedValue('next');
  const { result } = renderHook(() => usePoll(fn, [], 1000)); await flush();
  await act(async () => { vi.advanceTimersByTime(5000); document.dispatchEvent(new Event('visibilitychange')); result.current.refresh(); });
  expect(fn).toHaveBeenCalledTimes(1);
  await act(async () => { first.resolve('first'); }); expect(result.current.data).toBe('first');
  await act(async () => { vi.advanceTimersByTime(1000); }); expect(fn).toHaveBeenCalledTimes(2); expect(result.current.data).toBe('next');
});
it('switching assets starts a distinct poll immediately and ignores the previous late result', async () => {
  const old = deferred(), next = deferred(); const fn = vi.fn(asset => asset === 'a' ? old.promise : next.promise);
  const { result, rerender } = renderHook(({ asset }) => usePoll(() => fn(asset), [asset], 1000), { initialProps: { asset: 'a' } });
  await flush(); rerender({ asset: 'b' }); await flush(); expect(fn).toHaveBeenCalledTimes(2);
  await act(async () => { next.resolve('new asset'); });
  await act(async () => { old.resolve('old asset'); });
  expect(result.current.data).toBe('new asset'); expect(result.current.loading).toBe(false);
});
it('failed polls release their flight so an explicit retry can recover', async () => {
  const fn = vi.fn().mockRejectedValueOnce(Error('fixture outage')).mockResolvedValueOnce('recovered');
  const { result } = renderHook(() => usePoll(fn, [], 60000)); await flush();
  expect(result.current.error?.message).toBe('fixture outage');
  await act(async () => { await result.current.refresh(); });
  expect(result.current.data).toBe('recovered'); expect(result.current.error).toBeNull();
});
it('hidden intervals do not read; returning visible refreshes once and unmount removes the timer', async () => {
  vi.useFakeTimers(); const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  const fn = vi.fn().mockResolvedValue('fresh'); const { unmount } = renderHook(() => usePoll(fn, [], 1000)); await flush();
  visibility.mockReturnValue('hidden');
  await act(async () => { vi.advanceTimersByTime(10000); }); expect(fn).toHaveBeenCalledTimes(1);
  visibility.mockReturnValue('visible');
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); }); expect(fn).toHaveBeenCalledTimes(2);
  unmount(); expect(vi.getTimerCount()).toBe(0);
});
