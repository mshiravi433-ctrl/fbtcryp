// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import useSignalCharts from '../src/hooks/useSignalCharts.js';
import { useChart } from '../src/hooks/useMarket.js';
import { getChart } from '../src/lib/api.js';

vi.mock('../src/lib/api.js', () => ({ getChart: vi.fn() }));

it('never presents the previous asset/window as the current chart while loading', async () => {
  let resolveNext;
  const first = [{ t: 1_800_000_000_000, p: 100 }];
  const second = [{ t: 1_800_000_000_000, p: 200 }];
  getChart.mockResolvedValueOnce(first).mockImplementationOnce(() => new Promise((resolve) => { resolveNext = resolve; }));
  const { result, rerender, unmount } = renderHook(({ id, days }) => useChart(id, days), { initialProps: { id: 'bitcoin', days: 30 } });
  try {
    await waitFor(() => expect(result.current.data).toEqual(first));
    rerender({ id: 'ethereum', days: 30 });
    expect(result.current.data).toBeNull();
    expect(result.current.loading).toBe(true);
    await act(async () => resolveNext(second));
    expect(result.current.data).toEqual(second);
    getChart.mockImplementationOnce(() => new Promise(() => {}));
    rerender({ id: 'ethereum', days: 7 });
    expect(result.current.data).toBeNull();
  } finally { unmount(); }
});

it('keeps a chart error from pretending that it is still loading', async () => {
  getChart.mockRejectedValueOnce(new Error('offline'));
  const { result, unmount } = renderHook(() => useChart('bitcoin', 30));
  try {
    await waitFor(() => expect(result.current.error?.message).toBe('offline'));
    expect(result.current.data).toBeNull();
    expect(result.current.loading).toBe(false);
  } finally { unmount(); }
});

it('BTC selection shares its benchmark poll, reducing initial chart requests from two to one', async () => {
  getChart.mockReset().mockImplementation(async (id) => [{ t: 1_800_000_000_000, p: id === 'bitcoin' ? 100 : 200 }]);
  const { result, rerender, unmount } = renderHook(({ id }) => useSignalCharts(id, 120_000, 180_000), { initialProps: { id: 'bitcoin' } });
  try {
    await waitFor(() => expect(result.current.chart?.[0]?.p).toBe(100));
    expect(result.current.btcChart).toBe(result.current.chart);
    expect(getChart).toHaveBeenCalledTimes(1);
    rerender({ id: 'ethereum' });
    await waitFor(() => expect(result.current.chart?.[0]?.p).toBe(200));
    await waitFor(() => expect(result.current.btcChart?.[0]?.p).toBe(100));
    expect(getChart).toHaveBeenCalledTimes(3);
  } finally { unmount(); }
});

it('ignores a late prior-asset response after the new chart has settled', async () => {
  let oldResponse, newResponse;
  getChart.mockReset().mockImplementationOnce(() => new Promise((resolve) => { oldResponse = resolve; }))
    .mockImplementationOnce(() => new Promise((resolve) => { newResponse = resolve; }));
  const { result, rerender, unmount } = renderHook(({ id }) => useChart(id, 30), { initialProps: { id: 'bitcoin' } });
  try {
    rerender({ id: 'ethereum' });
    const eth = [{ t: 1_800_000_000_000, p: 200 }];
    await act(async () => newResponse(eth));
    expect(result.current.data).toEqual(eth);
    await act(async () => oldResponse([{ t: 1_800_000_000_000, p: 100 }]));
    expect(result.current.data).toEqual(eth);
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
  } finally { unmount(); }
});
