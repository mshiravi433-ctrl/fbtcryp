// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import Research from '../src/components/SignalResearchTools.jsx';
import Summary from '../src/components/SignalDecisionSummary.jsx';
import en from '../src/i18n/locales/en.json';
import fa from '../src/i18n/locales/fa.json';
import ar from '../src/i18n/locales/ar.json';
const NOW = 1_800_000_000_000;
const signal = { status: 'READY', at: NOW, coin: { id: 'bitcoin', symbol: 'BTC', lastUpdated: NOW }, timeframe: 7, tradeDirection: 'up', classification: 'BUY',
 targetPct: 10, stopPct: 5, target: 110, stop: 95, confidence: 75, score: 25, reasons: ['rsiOversold', 'macdUp', 'maBullish', 'aboveMa20'], dataQuality: { quoteAsOf: NOW, seriesAsOf: NOW, intervalDays: 1 / 24 } };
import text from '../src/i18n/signalsResearch.en.json';
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
async function app(child, lang = 'en') {
 const i18n = i18next.createInstance(); await i18n.init({ lng: lang, fallbackLng: 'en', resources: { en: { translation: en }, fa: { translation: fa }, ar: { translation: ar } }, interpolation: { escapeValue: false } });
 return <I18nextProvider i18n={i18n}>{child}</I18nextProvider>;
}
function fillBudgets({ carry = false } = {}) {
 for (const key of ['venueBps','slippageBps','spreadBps','impactBps','entryGasUsd','exitGasUsd', ...(carry ? ['carryUsd'] : [])]) fireEvent.change(screen.getByLabelText(text.costField[key]), { target: { value: '0' } });
 fireEvent.change(screen.getByLabelText(text.costField.notionalUsd), { target: { value: '1000' } });
}
it('keeps incomplete costs unknown, then uses explicit user budgets', async () => {
 const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
 render(await app(<Research signal={signal} now={NOW} />));
 expect(screen.getByTestId('net-ratio').textContent).toBe('—');
 fillBudgets();
 expect(screen.getByTestId('cost-status').textContent).toBe(text.costStatus.scenario);
 expect(screen.getByTestId('net-ratio').textContent).not.toBe('—');
 fireEvent.change(screen.getByLabelText(text.costField.impactBps), { target: { value: '' } });
 expect(screen.getByTestId('net-ratio').textContent).toBe('—');
 expect(fetch).not.toHaveBeenCalled();
});
it('never turns a sell into a paper short without the explicit mode and financing budget', async () => {
 render(await app(<Research signal={{ ...signal, tradeDirection: 'down' }} now={NOW} />));
 fillBudgets();
 expect(screen.getByTestId('cost-status').textContent).toBe(text.costStatus.directionOnly);
 fireEvent.click(screen.getByLabelText(text.paperShort));
 expect(screen.getByTestId('cost-status').textContent).toBe(text.costStatus.unknownCosts);
 fireEvent.change(screen.getByLabelText(text.costField.carryUsd), { target: { value: '0' } });
 expect(screen.getByTestId('cost-status').textContent).toBe(text.costStatus.scenario);
});
it('does not show calibrated odds or a complete path without real samples', async () => {
 render(await app(<Research signal={signal} now={NOW} />));
 expect(screen.getByTestId('calibration-status').textContent).toBe(text.calibrationStatus.insufficient);
 expect(screen.getByTestId('path-status').textContent).toBe(text.pathStatus.unavailable);
 expect(document.body.textContent).not.toMatch(/NaN|Infinity/);
});
it.each(['en','fa','ar','fr'])('research copy resolves safely in %s', async (lang) => {
 render(await app(<Research signal={signal} now={NOW} />, lang));
 expect(document.body.textContent).not.toContain('signals.finish.');
});
it('summary shows at most three reasons, one evidence score and no calibrated win claim', async () => {
 render(await app(<Summary signal={signal} now={NOW} />));
 expect(screen.getByTestId('signal-decision').dataset.decision).toBe('review');
 expect(screen.getAllByRole('listitem')).toHaveLength(3);
 expect(screen.getByTestId('signal-decision').textContent).toContain('75/100');
 expect(screen.getByTestId('signal-decision').textContent).not.toContain('75%');
});
it('summary prefers wait on stale inputs and conflict on fresh opposing evidence', async () => {
 const { rerender } = render(await app(<Summary signal={signal} now={NOW + 600_000} />));
 expect(screen.getByTestId('signal-decision').dataset.decision).toBe('wait');
 rerender(await app(<Summary signal={{ ...signal, consensus: { conflict: { up: ['technical'], down: ['smartMoney'] } } }} now={NOW} />));
 expect(screen.getByTestId('signal-decision').dataset.decision).toBe('conflict');
});
it('checks every lazy English fallback against Persian/Arabic and resolves all copy', async () => {
 const leaves = (obj, prefix = '') => Object.entries(obj).flatMap(([key, value]) => typeof value === 'object' ? leaves(value, `${prefix}${key}.`) : [[`${prefix}${key}`, value]]);
 for (const [key, value] of leaves(text)) {
   expect(typeof value).toBe('string');
   for (const locale of [fa, ar]) {
     const translated = key.split('.').reduce((v, k) => v?.[k], locale.signals.finish);
     expect(typeof translated, key).toBe('string');
     expect([...translated.matchAll(/{{(\w+)}}/g)].map((m) => m[1]).sort()).toEqual([...value.matchAll(/{{(\w+)}}/g)].map((m) => m[1]).sort());
   }
 }
});
