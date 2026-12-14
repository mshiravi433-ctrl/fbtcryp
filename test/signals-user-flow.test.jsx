// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import Disclosure from '../src/components/SignalResearchDisclosure.jsx';
import Research from '../src/components/SignalResearchTools.jsx';
import en from '../src/i18n/locales/en.json';
import fa from '../src/i18n/locales/fa.json';
import copy from '../src/i18n/signalsResearch.en.json';
import { SIGNAL_MODEL_VERSION } from '../src/lib/signalVersion.js';
const NOW = 1_800_000_000_000;
const HOUR = 3600_000;
const signal = { status: 'READY', at: NOW, coin: { id: 'bitcoin', symbol: 'BTC' }, timeframe: 1, tradeDirection: 'up',
 modelVersion: SIGNAL_MODEL_VERSION, targetPct: 10, stopPct: 5, target: 110, stop: 95, confidence: 75 };
const snapshot = { schemaVersion: 2, quoteCurrency: 'usd', modelVersion: SIGNAL_MODEL_VERSION,
 coinId: 'bitcoin', symbol: 'BTC', ts: NOW - 2 * HOUR, horizon: 1, direction: 'up', entryPrice: 100, target: 110, stop: 95 };
const chart = [{ t: NOW - HOUR, open: 100, high: 112, low: 99, close: 111 }];
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });
async function provider() {
 const i18n = i18next.createInstance();
 await i18n.init({ lng: 'en', fallbackLng: 'en', resources: { en: { translation: en }, fa: { translation: fa } }, interpolation: { escapeValue: false } });
 return { i18n, wrap: (child) => <I18nextProvider i18n={i18n}>{child}</I18nextProvider> };
}
async function open(container, value = true) {
 const details = container.querySelector('details');
 await act(async () => { details.open = value; fireEvent(details, new Event('toggle')); });
 if (value) await screen.findByTestId('signal-research');
}
it('preserves budgets on live updates but resets them on asset, horizon, direction and reopening', async () => {
 const { wrap } = await provider();
 const props = { signal, history: [], chart: [], now: NOW };
 const { container, rerender } = render(wrap(<Disclosure {...props} />));
 expect(screen.queryByTestId('signal-research')).toBeNull();
 await open(container);
 const size = () => screen.getByLabelText(copy.costField.notionalUsd);
 const setSize = () => fireEvent.change(size(), { target: { value: '1000' } });
 setSize();
 rerender(wrap(<Disclosure {...props} now={NOW + 30_000} signal={{ ...signal, at: NOW + 30_000, confidence: 76 }} />));
 expect(size().value).toBe('1000');
 for (const updated of [{ ...signal, timeframe: 7 }, { ...signal, coin: { id: 'ethereum', symbol: 'ETH' } }, { ...signal, tradeDirection: 'down' }]) {
   setSize();
   rerender(wrap(<Disclosure {...props} signal={updated} />));
   await waitFor(() => expect(size().value).toBe(''));
 }
 const short = screen.getByLabelText(copy.paperShort);
 fireEvent.click(short);
 expect(short.checked).toBe(true);
 await open(container, false);
 expect(screen.queryByTestId('signal-research')).toBeNull();
 await open(container);
 expect(size().value).toBe('');
 expect(screen.getByLabelText(copy.paperShort).checked).toBe(false);
});
it('switches to Persian without losing explicit budgets or issuing network requests', async () => {
 const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
 const { i18n, wrap } = await provider();
 render(wrap(<Research signal={signal} now={NOW} />));
 fireEvent.change(screen.getByLabelText(copy.costField.notionalUsd), { target: { value: '1500' } });
 await act(async () => { await i18n.changeLanguage('fa'); });
 expect(screen.getByLabelText(fa.signals.finish.costField.notionalUsd).value).toBe('1500');
 expect(screen.getByTestId('cost-status').textContent).toBe(fa.signals.finish.costStatus.unknownCosts);
 expect(document.body.textContent).not.toMatch(/signals\.finish\.|NaN|Infinity/);
 expect(fetch).not.toHaveBeenCalled();
});
it('audits the matching direction, never a later opposing snapshot', async () => {
 const { wrap } = await provider();
 const opposing = { ...snapshot, id: 'opposing', direction: 'down', target: 90, stop: 105 };
 render(wrap(<Research signal={signal} now={NOW} history={[{ ...snapshot, id: 'matching' }, opposing]} chart={chart} intervalDays={1 / 24} />));
 expect(screen.getByTestId('path-status').textContent).toBe(copy.pathStatus.evaluated);
 expect(document.body.textContent).toContain(copy.exit.target);
 expect(document.body.textContent).not.toContain(copy.exit.stop);
});
it.each([
 { modelVersion: 'old-model' }, { quoteCurrency: 'eur' }, { ts: NOW + HOUR }, { coinId: 'ethereum' }, { horizon: 7 }
])('does not audit an incompatible snapshot: %j', async (change) => {
 const { wrap } = await provider();
 render(wrap(<Research signal={signal} now={NOW} history={[{ ...snapshot, ...change }]} chart={chart} intervalDays={1 / 24} />));
 expect(document.body.textContent).toContain(copy.noSnapshot);
 expect(screen.getByTestId('path-status').textContent).toBe(copy.pathStatus.unavailable);
});
