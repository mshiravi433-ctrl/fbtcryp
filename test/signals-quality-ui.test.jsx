// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import SignalQualityPanel from '../src/components/SignalQualityPanel.jsx';
import useSignalClock from '../src/hooks/useSignalClock.js';
import en from '../src/i18n/locales/en.json';
import fa from '../src/i18n/locales/fa.json';
import ar from '../src/i18n/locales/ar.json';

const NOW = 1_800_000_000_000;
const signal = { status: 'READY', at: NOW, timeframe: 7, coin: { lastUpdated: NOW - 60_000 }, consensus: { measured: 3 },
  dataQuality: { quoteAsOf: NOW - 60_000, seriesAsOf: NOW - 3600_000, intervalDays: 1 / 24 } };
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

async function translator(lang = 'en') {
  const i18n = i18next.createInstance();
  await i18n.init({ lng: lang, fallbackLng: 'en', resources: { en: { translation: en }, fa: { translation: fa }, ar: { translation: ar } }, interpolation: { escapeValue: false } });
  return i18n;
}

it.each(['en', 'fa', 'ar', 'fr'])('renders quality without raw locale keys in %s', async (lang) => {
  const i18n = await translator(lang);
  render(<I18nextProvider i18n={i18n}><SignalQualityPanel signal={signal} now={NOW} /></I18nextProvider>);
  const panel = screen.getByTestId('signal-quality');
  expect(panel.dataset.qualityState).toBe('fresh');
  expect(panel.textContent).toContain(i18n.t('signals.quality.generated'));
  expect(panel.textContent).toContain(i18n.t('signals.quality.hint'));
  expect(panel.textContent).not.toContain('signals.quality.');
});

it('updates source age without rebuilding or re-dating the signal', async () => {
  const i18n = await translator();
  const view = (now) => <I18nextProvider i18n={i18n}><SignalQualityPanel signal={signal} now={now} /></I18nextProvider>;
  const { rerender } = render(view(NOW));
  expect(screen.getByTestId('signal-quality').dataset.qualityState).toBe('fresh');
  rerender(view(NOW + 10 * 60_000));
  expect(screen.getByTestId('signal-quality').dataset.qualityState).toBe('stale');
  expect(screen.getByTestId('signal-quality').textContent).toContain('11 min old');
  expect(signal.at).toBe(NOW);
});

it('shows unknown rather than live when the upstream clock is missing', async () => {
  const i18n = await translator();
  render(<I18nextProvider i18n={i18n}><SignalQualityPanel signal={{ ...signal, coin: {}, dataQuality: {} }} now={NOW} /></I18nextProvider>);
  expect(screen.getByTestId('signal-quality').dataset.qualityState).toBe('unknown');
  expect(screen.getByTestId('signal-quality').textContent).toContain('Source time unknown');
  expect(screen.getByTestId('signal-quality').textContent).toContain(en.signals.quality.alertsHeld);
});

it('names only known quote providers and renders an unknown provider safely', async () => {
  const i18n = await translator();
  const view = (marketProvider) => <I18nextProvider i18n={i18n}><SignalQualityPanel signal={{ ...signal, coin: { ...signal.coin, marketProvider } }} now={NOW} /></I18nextProvider>;
  const { rerender } = render(view('coingecko'));
  expect(screen.getByText('CoinGecko')).toBeTruthy();
  rerender(view('__proto__'));
  expect(screen.getByText(en.signals.quality.unknownProvider)).toBeTruthy();
});

it('does not claim to have analysed an insufficient-data card', async () => {
  const i18n = await translator();
  render(<I18nextProvider i18n={i18n}><SignalQualityPanel signal={{ status: 'INSUFFICIENT_DATA' }} now={NOW} /></I18nextProvider>);
  expect(screen.queryByTestId('signal-quality')).toBeNull();
});

it('age clock pauses render ticks when hidden, refreshes on visibility and never fetches', () => {
  vi.useFakeTimers(); vi.setSystemTime(NOW);
  const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
  const { result, unmount } = renderHook(() => useSignalClock());
  act(() => vi.advanceTimersByTime(30_000));
  expect(result.current).toBe(NOW + 30_000);
  visible.mockReturnValue('hidden');
  act(() => vi.advanceTimersByTime(60_000));
  expect(result.current).toBe(NOW + 30_000);
  visible.mockReturnValue('visible');
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  expect(result.current).toBe(NOW + 90_000);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
  expect(fetch).not.toHaveBeenCalled();
});
