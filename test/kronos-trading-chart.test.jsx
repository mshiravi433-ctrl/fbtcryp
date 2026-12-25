// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import TradingChart from '../src/components/TradingChart';

const charts = vi.hoisted(() => []);
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: k => k, i18n: { language: 'en' } }) }));
vi.mock('lightweight-charts', () => ({
  ColorType: { Solid: 'solid' }, CandlestickSeries: 'candle', LineSeries: 'line', CrosshairMode: { Normal: 0 },
  createChart: () => {
    const series = [], scale = { fitContent: vi.fn(), applyOptions: vi.fn() };
    const chart = { series, addSeries: (_, opts) => {
      const item = { opts, setData: vi.fn(), applyOptions: vi.fn(), priceScale: () => ({ applyOptions: vi.fn() }) }; series.push(item); return item;
    }, timeScale: () => scale, subscribeCrosshairMove: vi.fn(), remove: vi.fn(), applyOptions: vi.fn() };
    charts.push(chart); return chart;
  }
}));
const START = 1_700_000_000_000, STEP = 3_600_000;
const data = Array.from({ length: 50 }, (_, i) => ({ t: START + i * STEP, o: 100, h: 102, l: 99, c: 101 }));
const projected = Array.from({ length: 4 }, (_, i) => ({ t: data.at(-1).t + (i + 1) * STEP, o: 101, h: 104, l: 100, c: 103 }));
beforeEach(() => {
  charts.length = 0;
  window.matchMedia = () => ({ matches: false });
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
});
afterEach(cleanup);

it('repaints revised OHLC at the same future timestamps and revises the real anchor', async () => {
  const ui = render(<TradingChart data={data} forecastBars={projected} />);
  await waitFor(() => expect(charts[0]?.series.find(s => s.opts.title === 'AI')?.setData).toHaveBeenCalled());
  const forecast = charts[0].series.find(s => s.opts.title === 'AI');
  expect(forecast.setData.mock.lastCall[0][0].close).toBe(103);
  const revised = projected.map(c => ({ ...c, c: 102 }));
  ui.rerender(<TradingChart data={data} forecastBars={revised} />);
  await waitFor(() => expect(forecast.setData.mock.lastCall[0][0].close).toBe(102));
  const revisedReal = data.map(c => ({ ...c, c: 100 }));
  ui.rerender(<TradingChart data={revisedReal} forecastBars={revised} />);
  expect(charts[0].series[0].setData.mock.lastCall[0].at(-1).close).toBe(100);
  expect(charts.length).toBe(1);
});

it('never draws duplicate, historical, negative, or malformed projected candles', async () => {
  const bad = [...projected, projected[0], { ...projected[0], t: START }, { ...projected[0], t: projected.at(-1).t + STEP, h: 1 }, { ...projected[0], t: projected.at(-1).t + 2 * STEP, l: -1 }].reverse();
  render(<TradingChart data={data} forecastBars={bad} />);
  await waitFor(() => expect(charts[0]?.series.find(s => s.opts.title === 'AI')?.setData).toHaveBeenCalled());
  const bars = charts[0].series.find(s => s.opts.title === 'AI').setData.mock.lastCall[0];
  expect(bars).toHaveLength(4);
  expect(bars.every((b, i) => b.time === projected[i].t / 1000)).toBe(true);
});
