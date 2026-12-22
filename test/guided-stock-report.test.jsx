// @vitest-environment jsdom
import React, { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, act } from '@testing-library/react';
import Card from '../src/components/GuidedFinanceCard.jsx';
import Report from '../src/components/GuidedStockReport.jsx';
import { createGuidedState } from '../src/lib/intent-ai/guidedFinance.js';
import { loadStockResearchCatalog, readGuidedStockResearch, STOCK_RESEARCH_ACTIONS } from '../src/lib/intent-ai/guidedStockResearch.js';
const now = Date.now(), address = `0x${'1'.repeat(40)}`;
const history = Array.from({ length: 241 }, (_, i) => ({ t: now - (240 - i) * 3600000, p: 100 + Math.sin(i / 10) }));
function fixtures(action) {
  return {
    stockCatalog: async () => [{ id: action === 'derivatives' ? 'AAPL-USD' : 'selected-asset', symbol: 'AAPLx', name: 'Apple selected token', chainId: action === 'robinhood' ? 4663 : 'solana',
      ...(action === 'robinhood' ? { address } : {}), referenceId: ['ostium', 'derivatives', 'robinhood'].includes(action) ? null : 'selected-asset',
      price: 100, quoteAt: now, source: 'fixture-source', instrumentType: ['ostium', 'derivatives'].includes(action) ? 'derivative' : 'equity-token' }],
    stockQuote: async () => action === 'robinhood' ? { [address]: { price: 100, change24h: 1, at: now, source: 'selected-contract' } } : { id: 'selected-asset', price: 100, lastUpdated: now, change24h: 1, change7d: 2 },
    stockHistory: async () => action === 'ostium' ? { ok: true, data: { provider: 'ostium', marketId: 'selected-asset', resolution: '1D', candles: Array.from({ length: 20 }, (_, i) => ({ startedAt: now - (21 - i) * 86400000, close: 100 + i })) } } : action === 'robinhood' ? { [address]: [99, 100, 101] } : action === 'derivatives' ? { ticker: 'AAPL-USD', resolution: '1DAY', candles: Array.from({ length: 20 }, (_, i) => ({ startedAt: new Date(now - (21 - i) * 86400000).toISOString(), close: String(100 + i) })) } : history,
  };
}
function Harness({ action, locale, open = vi.fn() }) {
  const [state, setState] = useState(createGuidedState('stocks', action));
  const loaders = fixtures(action);
  return <Card state={state} locale={locale} onChange={setState} onOpenRoute={open} services={{
    catalog: s => loadStockResearchCatalog(s, { loaders }),
    analyze: async (s, catalog) => ({ ...await readGuidedStockResearch(s, catalog, { loaders, locale }), lines: ['LEGACY_STATIC_PROSE'], followups: ['OLD_GENERIC_FOLLOWUP'] }),
  }} />;
}
afterEach(() => { cleanup(); vi.useRealTimers(); });
it.each(STOCK_RESEARCH_ACTIONS.flatMap(action => ['fa', 'en'].map(locale => [action, locale])))('%s in %s asks for the desired token and replaces old prose with focused history, risk and conclusion', async (action, locale) => {
  const open = vi.fn();
  render(<Harness action={action} locale={locale} open={open} />);
  expect(screen.queryByTestId('guided-stock-report')).toBeNull();
  const picker = screen.getByRole('combobox');
  await waitFor(() => expect(picker.disabled).toBe(false));
  fireEvent.click(picker);
  fireEvent.click(screen.getAllByRole('option')[0]);
  fireEvent.click(screen.getByRole('button', { name: locale === 'fa' ? 'بعدی' : 'Next' }));
  const report = await screen.findByTestId('guided-stock-report');
  expect(report.textContent).toContain('AAPLx');
  expect(report.textContent).toContain(locale === 'fa' ? 'نتیجه‌گیری برای خرید' : 'purchase conclusion');
  expect(screen.queryByText('LEGACY_STATIC_PROSE')).toBeNull();
  expect(screen.queryByText('OLD_GENERIC_FOLLOWUP')).toBeNull();
  expect(screen.queryByTestId('guided-readable-report')).toBeNull();
  expect(report.querySelectorAll('svg[role="img"]')).toHaveLength(1);
  expect(open).not.toHaveBeenCalled();
  if (!['ostium', 'derivatives'].includes(action)) {
    fireEvent.click(screen.getByRole('button', { name: locale === 'fa' ? /مشاهدهٔ همین بخش سهام/ : /Open this stocks section/ }));
    expect(open).toHaveBeenCalledOnce();
  }
});
it('labels undated token samples without pretending they are dated reference candles', async () => {
  const loaders = fixtures('robinhood'), state = createGuidedState('stocks', 'robinhood');
  const catalog = await loadStockResearchCatalog(state, { loaders });
  const report = await readGuidedStockResearch({ ...state, values: { from: catalog.tokens[0].key } }, catalog, { loaders });
  render(<Report stock={report.stockAnalysis} report={report} locale="en" />);
  expect(screen.getAllByText(/observation dates not supplied/)[0]).toBeTruthy();
  expect(screen.getByText(/No observation dates were invented/)).toBeTruthy();
  expect(screen.getByText(/Wait for evidence/)).toBeTruthy();
});
it('rechecks quote age for saved cards and expires the conditional verdict and scenarios', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  const loaders = fixtures('gold'), state = createGuidedState('stocks', 'gold');
  const catalog = await loadStockResearchCatalog(state, { loaders });
  const report = await readGuidedStockResearch({ ...state, values: { from: catalog.tokens[0].key } }, catalog, { loaders });
  render(<Report stock={report.stockAnalysis} report={report} locale="en" />);
  expect(screen.getByText(/Conditional review, not a buy signal/)).toBeTruthy();
  act(() => vi.advanceTimersByTime(360000));
  expect(screen.getByText(/Wait for evidence/)).toBeTruthy();
  expect(screen.queryByRole('table')).toBeNull();
});
it('keeps provider fallback text out of the purchase conclusion', async () => {
  const loaders = fixtures('gold'), state = createGuidedState('stocks', 'gold');
  const catalog = await loadStockResearchCatalog(state, { loaders });
  const report = await readGuidedStockResearch({ ...state, values: { from: catalog.tokens[0].key } }, catalog, { loaders });
  report.advisory = { text: 'FAKE_PROVIDER_CONSENSUS', degraded: true, external: false };
  render(<Report stock={report.stockAnalysis} report={report} locale="fa" />);
  expect(screen.queryByText('FAKE_PROVIDER_CONSENSUS')).toBeNull();
  expect(screen.getByText(/نه اجماع پروایدرها/)).toBeTruthy();
});
