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
it('uses no closed gutter and reserves width only for the expanded pulse rail', () => {
  const css = readFileSync('src/styles/decision-orb.css', 'utf8');
  const closed = css.match(/\.market-decision-content\s*\{([^}]+)\}/)?.[1];
  const expanded = css.match(/\.market-decision-content\.is-open\s*\{([^}]+)\}/)?.[1];
  expect(closed).toContain('padding-inline-start: 0;');
  expect(closed).not.toContain('26px');
  expect(expanded).toContain('padding-inline-start: 106px;');
  expect(css).toContain('padding-inline-start: 106px');
  expect(css).toContain('width: 24px; min-width: 24px; height: 44px');
  expect(css).toContain('width: 14px');
  const component = readFileSync('src/components/DecisionOrb.jsx', 'utf8');
  expect(component).not.toContain("setPhase('gone')");
});
it('lets the Market shell fill the viewport and shares one background with its header', () => {
  const css = readFileSync('src/styles/market-workspace.css', 'utf8');
  expect(css).not.toContain('max-width: 1240px');
  expect(css).toContain('.app-shell.app-shell--market-home::before');
  expect(css).toContain('position: fixed; inset: 0; z-index: -1');
  expect(css).toContain('.app-shell.app-shell--market-home > .top-bar:not(.is-scrolled)');
  expect(css).toContain('max-width: none !important');
});
it('anchors the rail independently so the collapse handle stays at the viewport midpoint', () => {
  const css = readFileSync('src/styles/decision-orb.css', 'utf8');
  expect(css).toContain('height: 0;');
  expect(css).toContain('position: absolute; inset-inline-start: 0; top: 0; transform: translateY(-50%)');
});
it('shrinks both destination banners without discarding animation and reduced-motion guards', () => {
  const css = readFileSync('src/styles/market-banners-studio.css', 'utf8');
  const launch = readFileSync('src/components/market/MarketTrenches.jsx', 'utf8');
  const world = readFileSync('src/components/market/SmartMoneyBanner.jsx', 'utf8');
  for (const src of [launch, world]) expect(src).toContain('mb-compact-portal');
  expect(launch).not.toContain('className="forge-marquee"');
  expect(launch).not.toContain('className="mb-portal-bottom"');
  expect(css).toContain('height: 80px; width: 70px');
  expect(css).toContain('prefers-reduced-motion: reduce');
  expect(world).toContain('useBannerMotion');
});
