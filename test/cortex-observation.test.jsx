// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render, cleanup, waitFor, act } from '@testing-library/react';
import { observationIdentity } from '../src/lib/neuromorphic/observationIdentity.js';
const state = vi.hoisted(() => ({ paused: false, ready: true, readout: null, lastSymbol: null, lastError: null, tickWithCandles: vi.fn(), tickWithMarketPulse: vi.fn() }));
vi.mock('../src/lib/neuromorphic/useNeuromorphicCortex.js', () => ({ useNeuromorphicCortex: () => state }));
import Strip from '../src/components/ai/NeuromorphicRoomStrip.jsx';
const candles = [1, 2, 3].map(i => ({ time: i, open: i, high: i + 1, low: i - 0.5, close: i, volume: 100 }));
beforeEach(() => { Object.assign(state, { paused: false, ready: true, readout: null, lastSymbol: null, lastError: null }); state.tickWithCandles.mockReset().mockResolvedValue({ ok: true }); state.tickWithMarketPulse.mockReset().mockResolvedValue({ ok: true }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
it('detects changed bar time, wick and volume even if close and row count are unchanged', () => {
  const original = observationIdentity({ candles, symbol: 'BTC' });
  for (const change of [{ time: 4 }, { high: 99 }, { volume: 200 }]) {
    const next = candles.map((c, i) => i === 2 ? { ...c, ...change } : c);
    expect(observationIdentity({ candles: next, symbol: 'BTC' })).not.toBe(original);
  }
  expect(observationIdentity({ candles: candles.map(c => ({ ...c })), symbol: 'BTC' })).toBe(original);
});
it('does not miss price changes when market row count and breadth are unchanged', () => {
  const markets = ['BTC', 'ETH', 'SOL'].map(symbol => ({ symbol, price: 100, change24h: 1 }));
  const a = observationIdentity({ markets });
  expect(observationIdentity({ markets: markets.map((m, i) => i ? m : { ...m, price: 101 }) })).not.toBe(a);
});
it('feeds changed observations only, never another room’s cached readout', async () => {
  state.readout = { dominantRegime: 'trendUp' }; state.lastSymbol = 'BTC';
  const { container, rerender } = render(<Strip candles={candles} symbol="ETH" />);
  await waitFor(() => expect(state.tickWithCandles).toHaveBeenCalledTimes(1));
  expect(container.textContent).toBe('');
  rerender(<Strip candles={candles.map(c => ({ ...c }))} symbol="ETH" />);
  expect(state.tickWithCandles).toHaveBeenCalledTimes(1);
  rerender(<Strip candles={candles.map((c, i) => i === 2 ? { ...c, volume: 999 } : c)} symbol="ETH" />);
  await waitFor(() => expect(state.tickWithCandles).toHaveBeenCalledTimes(2));
});
it('failed observations retry on a bounded delay, not a render loop', async () => {
  vi.useFakeTimers(); state.tickWithCandles.mockResolvedValueOnce({ ok: false });
  render(<Strip candles={candles} symbol="BTC" />);
  await act(async () => { await Promise.resolve(); });
  expect(state.tickWithCandles).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
  expect(state.tickWithCandles).toHaveBeenCalledTimes(2);
});
it('does not process observations while paused', () => {
  state.paused = true; render(<Strip candles={candles} symbol="BTC" />);
  expect(state.tickWithCandles).not.toHaveBeenCalled();
});
