// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
const state = vi.hoisted(() => ({ lang: 'fa' }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: state.lang } }) }));
import MarketWorkspaceHeader from '../src/components/market/MarketWorkspaceHeader';
afterEach(cleanup);
it.each([['fa', 'بازار'], ['ar', 'السوق'], ['en', 'Market']])('has an editorial localized heading in %s, without fake live data', (lang, title) => {
  state.lang = lang;
  render(<MarketWorkspaceHeader />);
  expect(screen.getByRole('heading', { level: 1 }).textContent).toContain(title);
  expect(screen.getByTestId('market-workspace-heading').textContent).not.toMatch(/live|زنده|%|\$/i);
});
it('keeps both panels, routes and the new appearance scoped to Market', () => {
  const page = readFileSync('src/pages/Market.jsx', 'utf8');
  expect(page).toContain('page mx-market market-workspace');
  expect(page).toContain('<MarketWorkspaceHeader />');
  expect(page).toContain('hidden={tab !== \'overview\'}');
  expect(page).toContain('hidden={tab !== \'tokens\'}');
  const css = readFileSync('src/styles/market-workspace.css', 'utf8');
  expect(css).toContain("[data-theme='light']");
  expect(css).toContain('prefers-reduced-motion: reduce');
  expect(css).not.toMatch(/backdrop-filter:\s*blur|@keyframes|url\(/);
});
it('provides a 26px gutter for the 24px edge hit target and reserves the open rail width', () => {
  const css = readFileSync('src/styles/decision-orb.css', 'utf8');
  expect(css).toContain('padding-inline-start: 26px');
  expect(css).toContain('padding-inline-start: 106px');
  expect(css).toContain('width: 24px; min-width: 24px; height: 44px');
  expect(css).toContain('width: 14px');
  const component = readFileSync('src/components/DecisionOrb.jsx', 'utf8');
  expect(component).not.toContain("setPhase('gone')");
});
