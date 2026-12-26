// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import KronosResearchPanel from '../src/components/KronosResearchPanel';
import { prepareForecastInput, forecastResearch } from '../src/lib/kronosLocal/forecastResearch.js';

const locale = vi.hoisted(() => ({ language: 'en' }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: locale }) }));
const STEP = 3_600_000;
const raw = Array.from({ length: 80 }, (_, i) => ({ t: 1_700_000_000_000 + i * STEP, o: 100 + i, h: 103 + i, l: 99 + i, c: 101 + i }));
const input = prepareForecastInput(raw);
const research = forecastResearch(input, { candles: Array.from({ length: 12 }, (_, i) => ({ t: input.anchor.t + (i + 1) * STEP, o: 180, h: 182, l: 179, c: 181 })) }, 12);
const baseline = async (train, opts) => ({ candles: Array.from({ length: opts.horizon }, (_, i) => ({ ...train.at(-1), t: train.at(-1).t + (i + 1) * STEP })) });
beforeEach(() => { locale.language = 'en'; });
afterEach(cleanup);

it('labels scenario, actual cadence, stale history, missing volume, and uncalibrated bands', () => {
  const predict = vi.fn();
  render(<KronosResearchPanel research={research} predict={predict} />);
  expect(predict).not.toHaveBeenCalled();
  expect(screen.getByTestId('kronos-research').textContent).toContain('1h');
  expect(screen.getByText(/History is stale/)).toBeTruthy();
  expect(screen.getByText(/Volume is unavailable/)).toBeTruthy();
  expect(screen.getByRole('img').getAttribute('aria-label')).toContain('not a confidence interval');
});

it('evaluates only on explicit tap, shows errors against baseline without a win-rate claim', async () => {
  const predict = vi.fn(baseline);
  render(<KronosResearchPanel research={research} predict={predict} />);
  expect(predict).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('kronos-evaluate'));
  const result = await screen.findByTestId('kronos-evaluation');
  expect(predict).toHaveBeenCalledTimes(1);
  expect(predict.mock.calls[0][0]).toHaveLength(72);
  expect(result.textContent).toContain('No improvement over baseline');
  expect(result.textContent).toContain('one window');
  expect(result.textContent).toContain('MAPE');
});

it('cancels a pending check and suppresses late results', async () => {
  let release;
  const predict = vi.fn((train, opts) => new Promise(resolve => { release = async () => resolve(await baseline(train, opts)); }));
  render(<KronosResearchPanel research={research} predict={predict} />);
  fireEvent.click(screen.getByTestId('kronos-evaluate'));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(predict.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => release());
  expect(screen.queryByTestId('kronos-evaluation')).toBeNull();
});

it('unmount aborts the local inference and failures never fabricate an accuracy score', async () => {
  const fail = vi.fn(async () => { throw new Error('BUSY'); });
  const first = render(<KronosResearchPanel research={research} predict={fail} />);
  fireEvent.click(screen.getByTestId('kronos-evaluate'));
  await screen.findByText(/No accuracy score was produced/);
  first.unmount();
  let signal;
  const pending = vi.fn((_, opts) => { signal = opts.signal; return new Promise(() => {}); });
  const second = render(<KronosResearchPanel research={research} predict={pending} />);
  fireEvent.click(screen.getByTestId('kronos-evaluate'));
  second.unmount();
  expect(signal.aborted).toBe(true);
});

it('renders Persian copy and RTL without claiming a calibrated interval', () => {
  locale.language = 'fa';
  render(<KronosResearchPanel research={research} predict={vi.fn()} />);
  expect(screen.getByTestId('kronos-research').dir).toBe('rtl');
  expect(screen.getByText(/تاریخچه قدیمی است/)).toBeTruthy();
  expect(screen.getByRole('img').getAttribute('aria-label')).toContain('نه فاصله');
});
