// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import fa from '../src/i18n/locales/fa.json';
import en from '../src/i18n/locales/en.json';
import ar from '../src/i18n/locales/ar.json';
const state = vi.hoisted(() => ({ lang: 'fa', still: false }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: state.lang }, t: key => key.split('.').reduce((o, k) => o?.[k], { fa, en, ar }[state.lang]) ?? key }) }));
vi.mock('../src/components/AnimatedIcon', () => ({ useStill: () => state.still }));
import MarketStackedHero from '../src/components/market/MarketStackedHero';
import MarketTrenches from '../src/components/market/MarketTrenches';
import SmartMoneyBanner from '../src/components/market/SmartMoneyBanner';
function Location() { const l = useLocation(); return <output data-testid="location">{l.pathname}{l.search}</output>; }
const mount = element => render(<MemoryRouter>{element}<Location /></MemoryRouter>);
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); for (const name of ['native', 'motion', 'perf']) delete document.documentElement.dataset[name]; });
beforeEach(() => { state.lang = 'fa'; state.still = false; });

describe('Market banner studio', () => {
  it.each(['fa', 'en', 'ar'])('renders all three redesigned destinations in %s without undefined copy', lang => {
    state.lang = lang;
    mount(<><MarketStackedHero /><MarketTrenches /><SmartMoneyBanner /></>);
    expect(screen.getByTestId('market-banner-hero').querySelectorAll('.mb-suite')).toHaveLength(5);
    for (const kind of ['ai', 'launch', 'global']) expect(screen.getByTestId(`banner-art-${kind}`)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/undefined|marketGlobalAd\./);
    expect(document.querySelectorAll('.mb-banner')).toHaveLength(3);
  });

  it.each([
    [0, 'ai', '/intent'], [1, 'whales', '/smart-money'], [2, 'farm', '/farm'], [3, 'loan', '/loan'], [4, 'global', '/global']
  ])('selects gallery %s and keeps its action routed to %s', (index, kind, route) => {
    mount(<MarketStackedHero />);
    const hero = screen.getByTestId('market-banner-hero');
    fireEvent.click(hero.querySelectorAll('.mb-suite')[index]);
    expect(screen.getByTestId(`banner-art-${kind}`)).toBeTruthy();
    expect(hero.querySelectorAll('.mb-suite[aria-pressed="true"]')).toHaveLength(1);
    fireEvent.click(hero.querySelector('.mb-primary'));
    expect(screen.getByTestId('location').textContent).toBe(route);
  });

  it('preserves create, discover and world-console actions', () => {
    mount(<><MarketTrenches /><SmartMoneyBanner /></>);
    fireEvent.click(screen.getByTestId('market-trenches-launch-link'));
    expect(screen.getByTestId('location').textContent).toBe('/launch');
    fireEvent.click(screen.getByTestId('market-trenches-toggle'));
    expect(screen.getByTestId('location').textContent).toBe('/launch?tab=discover');
    fireEvent.click(screen.getByTestId('market-smart-money-banner').querySelector('a'));
    expect(screen.getByTestId('location').textContent).toBe('/global');
  });

  it('has no playback or swap button and only changes slides by explicit selection', () => {
    vi.useFakeTimers();
    mount(<MarketStackedHero />);
    const hero = screen.getByTestId('market-banner-hero');
    expect(hero.querySelector('.mb-rotation')).toBeNull();
    expect(hero.querySelector('[aria-label*="Swap"], a[href="/swap"]')).toBeNull();
    act(() => vi.advanceTimersByTime(30000));
    expect(screen.getByTestId('banner-art-ai')).toBeTruthy();
    fireEvent.click(hero.querySelectorAll('.mb-suite')[1]);
    expect(screen.getByTestId('banner-art-whales')).toBeTruthy();
    act(() => vi.advanceTimersByTime(30000));
    expect(screen.getByTestId('banner-art-whales')).toBeTruthy();
    expect(hero.dataset.rotating).toBe('false');
  });

  it('never auto-rotates under reduced motion', () => {
    vi.useFakeTimers(); state.still = true;
    mount(<MarketStackedHero />);
    act(() => vi.advanceTimersByTime(20000));
    expect(screen.getByTestId('banner-art-ai')).toBeTruthy();
    expect(screen.getByTestId('market-banner-hero').dataset.motion).toBe('still');
  });

  it('stops decorative motion outside the viewport and never rotates on re-entry', () => {
    vi.useFakeTimers();
    let observer;
    vi.stubGlobal('IntersectionObserver', class { constructor(cb) { observer = cb; } observe() {} disconnect() {} });
    mount(<MarketStackedHero />);
    act(() => observer([{ isIntersecting: false }]));
    act(() => vi.advanceTimersByTime(20000));
    expect(screen.getByTestId('banner-art-ai')).toBeTruthy();
    expect(screen.getByTestId('market-banner-hero').dataset.motion).toBe('still');
    act(() => observer([{ isIntersecting: true }]));
    act(() => vi.advanceTimersByTime(5600));
    expect(screen.getByTestId('banner-art-ai')).toBeTruthy();
  });

  it('stops motion in background browser tabs', () => {
    vi.useFakeTimers();
    mount(<MarketStackedHero />);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    act(() => vi.advanceTimersByTime(20000));
    expect(screen.getByTestId('banner-art-ai')).toBeTruthy();
  });

  it.each(['native', 'motion', 'perf'])('obeys %s stop policy', key => {
    document.documentElement.dataset[key] = key === 'native' ? 'true' : 'lite';
    mount(<MarketStackedHero />);
    expect(screen.getByTestId('market-banner-hero').dataset.motion).toBe('still');
  });

  it('does not invent market readings while data is unavailable', () => {
    mount(<MarketStackedHero />);
    const hero = screen.getByTestId('market-banner-hero');
    for (const button of hero.querySelectorAll('.mb-suite')) {
      fireEvent.click(button);
      expect(hero.querySelector('.mb-telemetry strong').textContent).toBe('—');
    }
    expect(hero.textContent).not.toMatch(/3\.28T|142B|56\.4%|1,180/);
  });

  it('distinguishes a true zero and missing changes in the list average', () => {
    mount(<MarketStackedHero coins={[{ change24h: 0 }, { change24h: null }]} global={{ volume: 0, markets: 0, btcDominance: 0, mcap: 0 }} />);
    const hero = screen.getByTestId('market-banner-hero');
    expect(hero.querySelector('.mb-telemetry strong').textContent).toContain('0.00%');
    fireEvent.click(hero.querySelectorAll('.mb-suite')[1]);
    expect(hero.querySelector('.mb-telemetry strong').textContent).toBe('$0.00');
  });

  it('keeps tab ownership and ships theme, native and motion guards without heavy effects', () => {
    const page = readFileSync('src/pages/Market.jsx', 'utf8');
    const css = readFileSync('src/styles/market-banners-studio.css', 'utf8');
    expect(page.indexOf('<MarketStackedHero')).toBeLessThan(page.indexOf('<MarketTabStrip'));
    expect(page).toContain('<MarketTrenches />');
    expect(css).toContain("[data-theme='light']");
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(css).toContain("[data-motion='still']");
    expect(css).not.toMatch(/(?:backdrop-filter|filter):\s*blur|url\(/);
  });
});
