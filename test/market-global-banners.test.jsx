// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import fa from '../src/i18n/locales/fa.json';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, options = {}) => key.split('.').reduce((value, part) => value?.[part], fa) ?? options.defaultValue ?? key,
    i18n: { resolvedLanguage: 'fa', language: 'fa' }
  })
}));

import MarketStackedHero from '../src/components/market/MarketStackedHero.jsx';
import FuturesPromoBanner from '../src/components/market/SmartMoneyBanner.jsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('market feature carousel and futures promotion', () => {
  it('rotates swap, whale, lending and farm automatically without slide controls', () => {
    vi.useFakeTimers();
    render(<MemoryRouter><MarketStackedHero /></MemoryRouter>);
    const carousel = screen.getByTestId('market-feature-carousel');
    const link = carousel.querySelector('.mx-market-service-slide');
    expect(link.getAttribute('href')).toBe('/swap');
    expect(link.dataset.slide).toBe('swap');
    expect(link.querySelector('.mx-market-service-title').textContent).toContain('سواپ');
    expect(carousel.querySelectorAll('button')).toHaveLength(0);

    act(() => vi.advanceTimersByTime(6500));
    expect(link.getAttribute('href')).toBe('/smart-money');
    expect(link.dataset.slide).toBe('whales');
    act(() => vi.advanceTimersByTime(6500));
    expect(link.getAttribute('href')).toBe('/loan');
    expect(link.dataset.slide).toBe('lending');
    act(() => vi.advanceTimersByTime(6500));
    expect(link.getAttribute('href')).toBe('/farm');
    expect(link.dataset.slide).toBe('farm');

    fireEvent.mouseEnter(carousel);
    act(() => vi.advanceTimersByTime(13000));
    expect(link.dataset.slide).toBe('farm');
  });

  it('promotes futures in a compact purple banner that links to perpetual markets', () => {
    render(<MemoryRouter><FuturesPromoBanner /></MemoryRouter>);
    const banner = screen.getByTestId('market-futures-banner');
    expect(banner.dataset.promoType).toBe('futures');
    expect(banner.textContent).toContain(fa.marketFuturesAd.title);
    expect(banner.textContent).toContain(fa.marketFuturesAd.desc);
    expect(banner.querySelector('.mx-futures-promo-chart')).toBeTruthy();
    expect(banner.querySelector('a').getAttribute('href')).toBe('/perp');
    expect(banner.textContent).not.toMatch(/\d+([.,]\d+)?\s?%/);
  });
});
