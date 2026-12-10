// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import en from '../src/i18n/locales/en.json';
import fa from '../src/i18n/locales/fa.json';
const state = vi.hoisted(() => ({ language: 'en', signed: vi.fn() }));
const t = (key, values = {}) => {
  const text = key?.split('.').reduce((node, part) => node?.[part], state.language === 'fa' ? fa : en) ?? values.defaultValue ?? key;
  return String(text).replace(/\{\{(\w+)\}\}/g, (_, name) => values[name] ?? '');
};
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t, i18n: { language: state.language } }) }));
vi.mock('../src/components/AnimatedIcon', () => ({ useStill: () => true }));
vi.mock('../src/components/AssetIcon', () => ({ default: ({ chain }) => <i data-chain={chain} /> }));
vi.mock('framer-motion', async () => {
  const React = await import('react');
  const cache = new Map();
  const ignored = new Set(['initial', 'animate', 'exit', 'transition', 'variants', 'whileTap', 'whileHover', 'layout', 'layoutId']);
  return { AnimatePresence: ({ children }) => children, motion: new Proxy({}, { get: (_, tag) => {
    if (!cache.has(tag)) cache.set(tag, React.forwardRef(({ children, ...props }, ref) =>
      React.createElement(tag, { ref, ...Object.fromEntries(Object.entries(props).filter(([key]) => !ignored.has(key))) }, children)));
    return cache.get(tag);
  } }) };
});
vi.mock('../src/components/Farm/AaveBaseUsdcPanel', async () => {
  const { useState } = await import('react');
  const Sheet = (await import('../src/components/Sheet')).default;
  return { default: ({ pool, initialAmount }) => {
    const [open, setOpen] = useState(false);
    return <div data-testid="test-panel-aave-base" data-initial={initialAmount ?? ''}>{pool.symbol}
      <button onClick={() => setOpen(true)}>Supply in this venue</button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Review transaction">
        <input aria-label="Mock amount" /><button onClick={state.signed}>Confirm test transaction</button>
      </Sheet>
    </div>;
  } };
});
vi.mock('../src/components/Farm/AaveArbUsdcPanel', () => ({ default: ({ initialAmount }) => <div data-testid="test-panel-aave-arbitrum" data-initial={initialAmount ?? ''} /> }));
vi.mock('../src/components/Farm/CompoundBaseUsdcPanel', () => ({ default: ({ initialAmount }) => <div data-testid="test-panel-compound-base" data-initial={initialAmount ?? ''} /> }));
vi.mock('../src/components/Farm/MorphoBaseUsdcPanel', () => ({ default: ({ initialAmount }) => <div data-testid="test-panel-morpho-base" data-initial={initialAmount ?? ''} /> }));
vi.mock('../src/components/Farm/LidoPanel', () => ({ default: ({ initialAmount }) => <div data-testid="test-panel-lido" data-initial={initialAmount ?? ''} /> }));
import FarmExecutionDialog from '../src/components/Farm/FarmExecutionDialog';
import FarmSafetyDisclosure from '../src/components/Farm/FarmSafetyDisclosure';
import { farmWorkspaceCopy } from '../src/i18n/farmWorkspaceCopy';
function Location() { return <output data-testid="location">{useLocation().search}</output>; }
const mount = (query = '') => render(<MemoryRouter initialEntries={[`/farm?${query}`]}><FarmExecutionDialog /><Location /></MemoryRouter>);
afterEach(() => { cleanup(); state.language = 'en'; state.signed.mockReset(); vi.restoreAllMocks(); });

it.each(['aave-base', 'aave-arbitrum', 'compound-base', 'morpho-base', 'lido'])('opens only the requested %s panel, without a signature or analysis-USD prefill', async venue => {
  mount(`tab=pools&network=Base&venue=${venue}&amount=1000`);
  const dialog = await screen.findByTestId('farm-execution-dialog');
  const panel = within(dialog).getByTestId(`test-panel-${venue}`);
  expect(dialog.querySelectorAll('[data-testid^="test-panel-"]')).toHaveLength(1);
  expect(panel.dataset.initial).toBe('');
  expect(state.signed).not.toHaveBeenCalled();
  expect(screen.getByTestId('location').textContent).toContain('tab=pools');
});

it('returns to the same tab and filters when the dialog is closed', async () => {
  mount('tab=recommended&network=Base&venue=aave-base&flow=manage&depositAmount=5');
  const dialog = await screen.findByTestId('farm-execution-dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: t('common.close') }));
  await waitFor(() => expect(screen.queryByTestId('farm-execution-dialog')).toBeNull());
  const query = new URLSearchParams(screen.getByTestId('location').textContent);
  expect(query.get('tab')).toBe('recommended');
  expect(query.get('network')).toBe('Base');
  expect(query.has('venue')).toBe(false);
  expect(query.has('flow')).toBe(false);
  expect(query.has('depositAmount')).toBe(false);
});

it('keeps exact explicit USDC input separate from ETH or the analysis calculator', () => {
  mount('venue=aave-base&depositAmount=5.123456&amount=1000');
  expect(screen.getByTestId('test-panel-aave-base').dataset.initial).toBe('5.123456');
});
it('never pre-fills a Lido ETH stake from a USDC deep link', () => {
  mount('venue=lido&depositAmount=1000');
  expect(screen.getByTestId('test-panel-lido').dataset.initial).toBe('');
});
it('ignores an unknown venue without mounting any transaction panel', () => {
  mount('venue=untrusted-protocol');
  expect(screen.queryByTestId('farm-execution-dialog')).toBeNull();
  expect(document.querySelector('[data-testid^="test-panel-"]')).toBeNull();
  expect(state.signed).not.toHaveBeenCalled();
});

it('does not let the outer dialog capture Tab or dismiss a nested transaction review on Escape', async () => {
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{ width: 100, height: 30 }]);
  mount('tab=recommended&venue=aave-base');
  const dialog = screen.getByTestId('farm-execution-dialog');
  fireEvent.click(within(dialog).getByText('Supply in this venue'));
  const amount = await screen.findByLabelText('Mock amount');
  expect(amount.closest('.sheet-layer').style.zIndex).toBe('251');
  amount.focus();
  const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  amount.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(false);
  expect(document.activeElement).toBe(amount);
  fireEvent.keyDown(amount, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByLabelText('Mock amount')).toBeNull());
  expect(screen.getByTestId('farm-execution-dialog')).toBeTruthy();
  expect(screen.getByTestId('location').textContent).toContain('venue=aave-base');
  expect(state.signed).not.toHaveBeenCalled();
});

it.each(['en', 'fa'])('merges both general warnings in one closed disclosure in %s', lang => {
  state.language = lang;
  render(<FarmSafetyDisclosure t={t} />);
  const disclosure = screen.getByTestId('farm-safety-disclosure');
  expect(disclosure.tagName).toBe('DETAILS');
  expect(disclosure.open).toBe(false);
  expect(within(disclosure).getByText(farmWorkspaceCopy(lang).safety)).toBeTruthy();
  expect(disclosure.querySelectorAll('section')).toHaveLength(2);
  expect(disclosure.textContent).toContain(t('farm.riskDisclosure'));
  expect(disclosure.textContent).toContain(t('farm.nativeCustodyNotice'));
  fireEvent.click(disclosure.querySelector('summary'));
  expect(disclosure.open).toBe(true);
});

it('keeps Farm tabs in normal flow in both stylesheet layers', () => {
  for (const path of ['src/styles/farm-modern.css', 'src/styles/farm-greenhouse.css']) {
    const css = readFileSync(path, 'utf8');
    expect(css).not.toMatch(/\.farm-page \.farm-tabs\s*\{[^}]*position:\s*sticky/);
  }
});
