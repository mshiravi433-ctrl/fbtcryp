// @vitest-environment jsdom
import React, { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import Card from '../src/components/GuidedFinanceCard.jsx';
import { analyzeGuided } from '../src/lib/intent-ai/guidedFinanceData.js';
import { createGuidedState } from '../src/lib/intent-ai/guidedFinance.js';
const now = Date.now();
const from = { key: 'a', symbol: 'USDC', coingeckoId: 'usd-coin', address: `0x${'1'.repeat(40)}`, decimals: 6 };
const to = { key: 'b', symbol: 'ETH', coingeckoId: 'ethereum', native: true, decimals: 18 };
const catalog = { chains: [{ id: '1', name: 'Ethereum' }, { id: '8453', name: 'Base' }], tokens: [from, to], destinationTokens: [{ ...from, key: 'dest', address: `0x${'2'.repeat(40)}` }] };
const stateFor = category => ({ ...createGuidedState(category, category), phase: 'review', values: { chain: '1', ...(category === 'bridge' ? { toChain: '8453' } : {}), from: 'a', to: category === 'bridge' ? 'dest' : 'b', amount: '12.345678' } });
const loaders = {
  quote: async () => ({ amountOut: '.005', toAmount: '12000000', source: 'test-solver', toolName: 'test-bridge', quotedAt: now }),
  pairMarket: async ({ assetId }) => ({ id: assetId, price: assetId === 'ethereum' ? 2300 : 1, lastUpdated: now, dataProvenance: 'live', change24h: -1, change7d: 4 }),
  pairChart: async ({ assetId }) => Array.from({ length: 241 }, (_, i) => ({ t: now - (240 - i) * 3600000, p: (assetId === 'ethereum' ? 2300 : 1) * (1 + i / 10000), dataProvenance: 'live' })),
};
function Harness({ category = 'swap', locale = 'en', open = vi.fn(), analyze, initial, disabled = false }) {
  const [state, setState] = useState(initial || stateFor(category));
  return <Card state={state} onChange={setState} locale={locale} disabled={disabled} onOpenRoute={open} services={{ catalog: async () => catalog, analyze: analyze || (async s => {
    const result = await analyzeGuided(s, catalog, { locale, loaders });
    return { ...result, lines: ['UNRELATED_PRODUCT_MANUAL'], engineFindings: [{ title: 'UNRELATED_OPPORTUNITY_ENGINE' }], presentation: { title: 'GENERIC_FULL_REPORT' } };
  }) }} />;
}
afterEach(cleanup);
it.each([['swap', 'en', 'Continue to swap'], ['bridge', 'en', 'Continue to bridge'], ['swap', 'fa', 'ادامه در صفحهٔ سواپ'], ['bridge', 'fa', 'ادامه در صفحهٔ پل']])('renders compact %s pair research in %s and hands off only on the final tap', async (category, locale, button) => {
  const open = vi.fn();
  render(<Harness category={category} locale={locale} open={open} />);
  const analyzeButton = screen.getByRole('button', { name: locale === 'fa' ? 'تحلیل همین‌جا' : 'Analyze here' });
  await waitFor(() => expect(analyzeButton.disabled).toBe(false));
  fireEvent.click(analyzeButton);
  const pair = await screen.findByTestId('guided-pair-report');
  expect(pair.querySelectorAll('svg[role="img"]')).toHaveLength(2);
  expect(screen.queryByText('UNRELATED_PRODUCT_MANUAL')).toBeNull();
  expect(screen.queryByText('UNRELATED_OPPORTUNITY_ENGINE')).toBeNull();
  expect(screen.queryByText('GENERIC_FULL_REPORT')).toBeNull();
  expect(pair.textContent).toContain(category === 'bridge' ? 'test-bridge' : 'test-solver');
  expect(pair.textContent).toContain(locale === 'fa' ? 'احتمال ضرر آینده: نامشخص' : 'Future loss probability: unknown');
  expect(pair.querySelector('table tbody').rows).toHaveLength(3);
  expect(pair.querySelectorAll('meter')).toHaveLength(2);
  expect(open).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: new RegExp(button) }));
  expect(open).toHaveBeenCalledOnce();
  const url = new URL(open.mock.calls[0][0], 'https://example.org');
  expect(url.pathname).toBe(category === 'bridge' ? '/bridge' : '/swap');
  expect(url.searchParams.get('amount')).toBe('12.345678');
  if (category === 'bridge') {
    expect(url.searchParams.get('fromChain')).toBe('1');
    expect(url.searchParams.get('toChain')).toBe('8453');
    expect(url.searchParams.get('token')).toBe('USDC');
    expect(url.searchParams.get('toToken')).toBe('USDC');
  } else {
    expect(url.searchParams.get('chain')).toBe('1');
    expect(url.searchParams.get('fromAddress')).toBe(from.address);
    expect(url.searchParams.get('from')).toBe('USDC');
    expect(url.searchParams.get('to')).toBe('ETH');
  }
});
it('shows missing history/quote honestly instead of drawing a fake chart or probability', async () => {
  const initial = stateFor('swap');
  const report = await analyzeGuided(initial, catalog, { loaders: { quote: async () => null, pairMarket: async () => null, pairChart: async () => [] } });
  render(<Harness initial={{ ...initial, phase: 'analysis', report }} />);
  const pair = await screen.findByTestId('guided-pair-report');
  expect(pair.querySelectorAll('svg,meter,table')).toHaveLength(0);
  expect(screen.getAllByText(/Verified chart unavailable/)).toHaveLength(2);
  expect(screen.getByText(/No valid route quote was received/)).toBeTruthy();
  expect(screen.getByText(/No profit amount is invented/)).toBeTruthy();
});
it('keeps external commentary separate and does not show fallback prose as provider consensus', async () => {
  const initial = stateFor('swap'), report = await analyzeGuided(initial, catalog, { loaders });
  report.advisory = { text: 'FABRICATED_FALLBACK_TEXT', external: false, degraded: true };
  render(<Harness initial={{ ...initial, phase: 'analysis', report }} />);
  await screen.findByTestId('guided-pair-report');
  expect(screen.queryByText('FABRICATED_FALLBACK_TEXT')).toBeNull();
  expect(screen.getByText(/No verified external provider commentary/)).toBeTruthy();
});
it('disables the handoff for older chat cards', async () => {
  const initial = stateFor('swap'), report = await analyzeGuided(initial, catalog, { loaders }), open = vi.fn();
  render(<Harness disabled open={open} initial={{ ...initial, phase: 'analysis', report }} />);
  const button = await screen.findByRole('button', { name: /Continue to swap/ });
  expect(button.disabled).toBe(true);
  fireEvent.click(button);
  expect(open).not.toHaveBeenCalled();
});
