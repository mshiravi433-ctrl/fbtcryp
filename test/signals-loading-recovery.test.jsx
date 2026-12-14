// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import '../src/i18n/index.js';
import useSignalLoading from '../src/hooks/useSignalLoading.js';
import { selectSignalInput } from '../src/lib/signalTime.js';
import { SelectedSignalCard } from '../src/pages/Signals.jsx';
const NOW = 1_800_000_000_000;
const coin = { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', price: 100, dataProvenance: 'live', sparkline: Array.from({ length: 168 }, (_, i) => 100 + i / 10) };
const chart = (n) => Array.from({ length: n }, (_, i) => ({ t: NOW - (n - 1 - i) * 3600_000, p: 100 + i / 10 }));
afterEach(() => { cleanup(); vi.useRealTimers(); });
it('caps a never-resolving feed spinner at eight seconds and clears timers on unmount', () => {
 vi.useFakeTimers();
 const { result, unmount } = renderHook(() => useSignalLoading('bitcoin', true));
 expect(result.current).toBe(true);
 act(() => vi.advanceTimersByTime(8000));
 expect(result.current).toBe(false);
 unmount(); expect(vi.getTimerCount()).toBe(0);
});
it('stops immediately when data resolves and permits a fresh wait for a new asset', () => {
 vi.useFakeTimers();
 const { result, rerender } = renderHook(({ id, pending }) => useSignalLoading(id, pending), { initialProps: { id: 'bitcoin', pending: true } });
 rerender({ id: 'bitcoin', pending: false }); expect(result.current).toBe(false);
 rerender({ id: 'ethereum', pending: true }); expect(result.current).toBe(true);
 act(() => vi.advanceTimersByTime(8000)); expect(result.current).toBe(false);
 rerender({ id: 'solana', pending: true }); expect(result.current).toBe(true);
});
it('a resolved thin dataset shows an honest unavailable state and a working retry, not a spinner', () => {
 const retry = vi.fn();
 const { container } = render(<SelectedSignalCard coin={coin} analysis={null} scanning={false} onRetry={retry} tokenPicker={<button>Choose token</button>} />);
 expect(container.querySelector('.sic-focus-loading')).toBeNull();
 expect(screen.getByTestId('signal-analysis-unavailable')).toBeTruthy();
 fireEvent.click(container.querySelector('.sic-analysis-empty button'));
 expect(retry).toHaveBeenCalledTimes(1);
 expect(container.querySelector('[data-testid="signal-gauge"]')).toBeNull();
});
it('a short chart cannot mask a valid measured sparkline or borrow its timestamp', () => {
 const result = selectSignalInput(chart(5), coin);
 expect(result.source).toBe('sparkline');
 expect(result.series).toEqual(coin.sparkline);
 expect(result.intervalDays).toBe(1 / 24);
 expect(result.asOf).toBeNull();
});
it('prefers a sufficiently long contiguous chart over the fallback', () => {
 const result = selectSignalInput(chart(60), coin);
 expect(result.source).toBe('chart'); expect(result.series).toHaveLength(60); expect(result.asOf).toBe(NOW);
});
it('does not manufacture continuity for a gapped chart when no real fallback exists', () => {
 const rows = chart(60); rows.at(-1).t += 5 * 3600_000;
 const result = selectSignalInput(rows, { ...coin, sparkline: [] });
 expect(result.source).toBe('chart'); expect(result.series.length).toBeLessThan(30);
});
it.each(['offline', 'stale'])('does not label a %s sparkline as timestamp-verified chart data', (state) => {
 const result = selectSignalInput(chart(3), { ...coin, dataProvenance: state, offline: state === 'offline' });
 if (state === 'offline') expect(result.source).toBe('chart');
 else { expect(result.source).toBe('sparkline'); expect(result.asOf).toBeNull(); }
});
