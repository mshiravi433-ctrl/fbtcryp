// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
vi.mock('../src/lib/api.js', () => ({ getOhlc: vi.fn() }));
import { getOhlc } from '../src/lib/api.js';
import {
  __resetResearchUniverseRuntime, runResearchPulse, normalizeResearchOhlc,
  getResearchUniversesReport, exportResearchUniverses, UNIVERSES_STORAGE_KEY
} from '../src/lib/neuromorphic/useResearchUniverses.js';
import ConnectedResearchDecision, { ResearchDecisionPanel } from '../src/components/ai/ResearchDecisionPanel.jsx';

const NOW = 1_800_000_000_000;
const candles = (n = 40, end = NOW) => Array.from({ length: n }, (_, i) => ({ t: end - (n-1-i)*1000, o: 100+i, h: 102+i, l: 99+i, c: 101+i }));
beforeEach(() => { localStorage.clear(); __resetResearchUniverseRuntime(); getOhlc.mockReset(); vi.spyOn(Date, 'now').mockReturnValue(NOW); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('does not fetch, train or sign merely because the bridge is mounted', () => {
  render(<ConnectedResearchDecision locale="fa" />);
  expect(screen.getByTestId('research-decision').dataset.verdict).toBe('ABSTAIN');
  expect(screen.getByText(/نه سخت‌افزار کوانتومی/)).toBeTruthy();
  expect(getOhlc).not.toHaveBeenCalled();
  expect(getResearchUniversesReport().resolved).toBe(0);
});
it('keeps supplied short datasets offline instead of unexpectedly fetching a replacement', async () => {
  expect((await runResearchPulse({ candles: candles(3) })).ok).toBe(false);
  expect(getOhlc).not.toHaveBeenCalled();
});
it.each(['out-of-order', 'duplicate', 'bad-geometry', 'missing-open', 'offline'])('rejects malformed OHLC: %s', kind => {
  const rows = candles();
  if (kind === 'out-of-order') rows.reverse();
  if (kind === 'duplicate') rows[2].t = rows[1].t;
  if (kind === 'bad-geometry') rows[2].h = 1;
  if (kind === 'missing-open') delete rows[2].o;
  if (kind === 'offline') rows[2].offline = true;
  expect(normalizeResearchOhlc(rows)).toEqual([]);
});
it('rejects unknown symbols instead of fetching Bitcoin under another name', async () => {
  expect(await runResearchPulse({ symbol: 'UNKNOWN' })).toMatchObject({ ok: false, reason: 'UNSUPPORTED_SYMBOL' });
  expect(getOhlc).not.toHaveBeenCalled();
});
it('scores a genuinely later public bar separately from historical warm-up', async () => {
  getOhlc.mockResolvedValueOnce(candles());
  const initial = await runResearchPulse({ symbol: 'BTC' });
  expect(initial.report.resolved).toBeGreaterThan(20);
  expect(initial.report.prospectiveValidation.resolved).toBe(0);
  vi.mocked(Date.now).mockReturnValue(NOW + 1500);
  getOhlc.mockResolvedValueOnce(candles(41, NOW + 1000));
  const next = await runResearchPulse({ symbol: 'BTC' });
  expect(next.report.prospectiveValidation.resolved).toBe(1);
  expect(next.report.pendingAt.issuedAt).toBe(NOW + 1500);
});
it('source changes reset the validation context, preventing supplied-data contamination', async () => {
  await runResearchPulse({ symbol: 'BTC', candles: candles() });
  getOhlc.mockResolvedValueOnce(candles(41, NOW));
  const result = await runResearchPulse({ symbol: 'BTC' });
  expect(result.report.prospectiveValidation.resolved).toBe(0);
  expect(result.report.resolved).toBeLessThan(50);
});
it('asset changes reset the validation context rather than pooling unrelated markets', async () => {
  getOhlc.mockResolvedValue(candles());
  await runResearchPulse({ symbol: 'BTC' });
  const result = await runResearchPulse({ symbol: 'ETH' });
  expect(result.report.pendingAt.symbol).toBe('ETH');
  expect(result.report.resolved).toBeLessThan(50);
});
it('future-dated public candles cannot become fresh model evidence', async () => {
  getOhlc.mockResolvedValue(candles(40, NOW + 120000));
  expect(await runResearchPulse({ symbol: 'BTC' })).toMatchObject({ ok: false, reason: 'FUTURE_SOURCE_TIME' });
  expect(getResearchUniversesReport().resolved).toBe(0);
});
it('restored history requires a new source context and is never automatically promoted', async () => {
  await runResearchPulse({ candles: candles() });
  localStorage.setItem(UNIVERSES_STORAGE_KEY, JSON.stringify(exportResearchUniverses()));
  __resetResearchUniverseRuntime();
  render(<ConnectedResearchDecision locale="en" />);
  expect(screen.getByTestId('research-decision').dataset.verdict).toBe('ABSTAIN');
  expect(getOhlc).not.toHaveBeenCalled();
  getOhlc.mockResolvedValueOnce(candles());
  expect((await runResearchPulse({ symbol: 'BTC' })).report.prospectiveValidation.resolved).toBe(0);
});
it('a strong research view never hides an unavailable keeper configuration', () => {
  render(<ResearchDecisionPanel locale="en" runtime={{}} keeperReadiness={{ phase: 'unavailable' }} chainId={1} />);
  expect(screen.getByText(/model strength cannot remove this blocker/)).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});

it('does not pool validation across changed candle intervals', async () => {
  getOhlc.mockResolvedValueOnce(candles());
  await runResearchPulse({ symbol: 'BTC' });
  vi.mocked(Date.now).mockReturnValue(NOW + 3000);
  const slower = candles().map(r => ({ ...r, t: NOW + 2000 - (NOW - r.t)*2 }));
  getOhlc.mockResolvedValueOnce(slower);
  const result = await runResearchPulse({ symbol: 'BTC' });
  expect(result.report.prospectiveValidation.resolved).toBe(0);
});
it('does not count a missing next bar as a successful prospective outcome', async () => {
  getOhlc.mockResolvedValueOnce(candles());
  await runResearchPulse({ symbol: 'BTC' });
  vi.mocked(Date.now).mockReturnValue(NOW + 3000);
  const rows = [...candles(), { t: NOW+2000, o: 140, h: 142, l: 139, c: 141 }];
  getOhlc.mockResolvedValueOnce(rows);
  const result = await runResearchPulse({ symbol: 'BTC' });
  expect(result.report.prospectiveValidation.resolved).toBe(0);
});

it('preserves a tagged public validation history across reload, but requires a fresh public read', async () => {
  getOhlc.mockResolvedValueOnce(candles());
  await runResearchPulse({ symbol: 'BTC' });
  vi.mocked(Date.now).mockReturnValue(NOW + 1500);
  getOhlc.mockResolvedValueOnce(candles(41, NOW + 1000));
  expect((await runResearchPulse({ symbol: 'BTC' })).report.prospectiveValidation.resolved).toBe(1);
  __resetResearchUniverseRuntime();
  render(<ConnectedResearchDecision locale="en" />);
  expect(screen.getByTestId('research-decision').dataset.verdict).toBe('ABSTAIN');
  vi.mocked(Date.now).mockReturnValue(NOW + 2500);
  getOhlc.mockResolvedValueOnce(candles(42, NOW + 2000));
  expect((await runResearchPulse({ symbol: 'BTC' })).report.prospectiveValidation.resolved).toBe(2);
});
