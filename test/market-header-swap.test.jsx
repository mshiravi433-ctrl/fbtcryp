// @vitest-environment jsdom
import React from 'react';
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key === 'nav.swap' ? 'Swap' : key }) }));
vi.mock('../src/components/AnimatedIcon', () => ({ AnimatedSocial: () => <svg />, useStill: () => true }));
vi.mock('../src/components/BrandMark.jsx', () => ({ default: () => <svg /> }));
vi.mock('../src/hooks/usePoints', () => ({ usePoints: () => ({ tier: { id: 'silver', icon: 'medal', color: '#aaa', glow: '#aaa' } }) }));
vi.mock('../src/hooks/useMarket', () => ({ usePoll: () => ({ data: [] }) }));
vi.mock('../src/lib/api', () => ({ getMarkets: vi.fn() }));
vi.mock('../src/context/TelegramContext', () => ({ useTelegram: () => ({ haptic: vi.fn() }) }));
vi.mock('../src/lib/news', () => ({ cachedHeadlines: () => [] }));
vi.mock('../src/lib/insightSession', () => ({ useInsightEquities: () => [] }));
vi.mock('../src/store/useSettingsStore', () => ({ useSettingsStore: select => select({ currency: 'USD' }) }));
import Header from '../src/components/Header';
function Location() { return <output data-testid="location">{useLocation().pathname}</output>; }
afterEach(cleanup);
it.each(['/', '/market', '/market/'])('opens Swap with a line icon only on Market (%s)', path => {
  const { container } = render(<MemoryRouter initialEntries={[path]}><Header /><Location /></MemoryRouter>);
  const shortcut = screen.getByRole('button', { name: 'Swap' });
  expect(shortcut.querySelector('svg')).toBeTruthy();
  expect(container.querySelector('.header-swap-link')).toBe(shortcut);
  expect(screen.queryByText('medal')).toBeNull();
  fireEvent.click(shortcut); expect(screen.getByTestId('location').textContent).toBe('/swap');
  expect(screen.queryByRole('button', { name: 'Swap' })).toBeNull();
});
it.each(['/coin/ethereum', '/swap', '/stocks', '/rewards'])('retains the Rewards shortcut on other screens (%s)', path => {
  const { container } = render(<MemoryRouter initialEntries={[path]}><Header /><Location /></MemoryRouter>);
  expect(container.querySelector('.header-swap-link')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'rank.tier.silver' }));
  expect(screen.getByTestId('location').textContent).toBe('/rewards');
});

it('loads shortcut styling with Market rather than inflating global first paint', () => {
  const css = readFileSync('src/styles/market-workspace.css', 'utf8');
  expect(css).toContain('.top-bar .header-actions > .header-swap-link');
  expect(css).toContain(":root[data-theme='light']");
  expect(readFileSync('src/index.css', 'utf8')).not.toContain('.header-swap-link');
});
