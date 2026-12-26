// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import FuturesMarketChart from '../src/components/FuturesMarketChart';
import { getFuturesCandles } from '../src/lib/futuresClient';
import { runForecast } from '../src/lib/kronosLocal/client.js';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k, opts) => opts?.defaultValue || k, i18n: { language: 'en' } }) }));
vi.mock('../src/lib/futuresClient', () => ({ getFuturesCandles: vi.fn() }));
vi.mock('../src/lib/dydx', () => ({ getDydxCandles: vi.fn() }));
vi.mock('../src/lib/api', () => ({ getOhlc: vi.fn() }));
vi.mock('../src/components/TradingChart', () => ({ default: ({ forecastBars }) => <div data-testid="forecast-count">{forecastBars?.length || 0}</div> }));
vi.mock('../src/lib/kronosLocal/client.js', () => ({
  deviceSupport: () => ({ ok: true }), modelState: async () => ({ state: 'ready' }),
  prepareModel: vi.fn(async () => ({})), runForecast: vi.fn()
}));
const STEP = 4 * 3_600_000, START = 1_700_000_000_000;
const rows = Array.from({ length: 80 }, (_, i) => ({ startedAt: START + i * STEP, open: 100 + i, high: 103 + i, low: 99 + i, close: 101 + i, volume: 10 }));
const result = (train, opts) => ({ candles: Array.from({ length: opts.horizon }, (_, i) => ({ t: train.at(-1).t + (i + 1) * STEP, o: 180, h: 183, l: 179, c: 181 })) });
beforeEach(() => {
  vi.clearAllMocks();
  getFuturesCandles.mockResolvedValue({ ok: true, data: { candles: rows } });
  runForecast.mockImplementation(async (...args) => result(...args));
});
afterEach(cleanup);

it('uses actual 4h cadence, shows research, and a refresh bypasses cache', async () => {
  render(<FuturesMarketChart provider="ostium" market="BTC" />);
  await waitFor(() => expect(screen.getByTestId('forecast-count')).toBeTruthy());
  fireEvent.click(screen.getByTestId('futures-chart-ai'));
  await screen.findByTestId('futures-chart-ai-summary');
  expect(screen.getByTestId('forecast-count').textContent).toBe('12');
  await screen.findByTestId('kronos-research');
  expect(screen.getByTestId('kronos-research').textContent).toContain('4h');
  expect(runForecast.mock.calls[0][1]).toMatchObject({ seed: 42, horizon: 12, useCache: true });
  fireEvent.click(screen.getByTestId('futures-chart-ai-refresh'));
  await waitFor(() => expect(runForecast).toHaveBeenCalledTimes(2));
  expect(runForecast.mock.calls[1][1].useCache).toBe(false);
});

it('does not infer or display the previous markets history while a new market is loading', async () => {
  const ui = render(<FuturesMarketChart provider="ostium" market="BTC" />);
  await screen.findByTestId('forecast-count');
  fireEvent.click(screen.getByTestId('futures-chart-ai'));
  await screen.findByTestId('futures-chart-ai-summary');
  getFuturesCandles.mockImplementation(() => new Promise(() => {}));
  ui.rerender(<FuturesMarketChart provider="ostium" market="ETH" />);
  await waitFor(() => expect(screen.queryByTestId('futures-chart-ai-summary')).toBeNull());
  expect(screen.queryByTestId('forecast-count')).toBeNull();
  expect(runForecast).toHaveBeenCalledTimes(1);
});

it('rejects valid-shaped output on the wrong future time axis', async () => {
  runForecast.mockImplementation(async (train, opts) => {
    const out = result(train, opts); out.candles[0].t = train.at(-1).t; return out;
  });
  render(<FuturesMarketChart provider="ostium" market="BTC" />);
  await screen.findByTestId('forecast-count');
  fireEvent.click(screen.getByTestId('futures-chart-ai'));
  await screen.findByTestId('futures-chart-ai-retry');
  expect(screen.queryByTestId('futures-chart-ai-summary')).toBeNull();
  expect(screen.getByTestId('forecast-count').textContent).toBe('0');
});
