// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import fa from '../src/i18n/locales/fa.json';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, options = {}) => key.split('.').reduce((value, part) => value?.[part], fa) ?? options.defaultValue ?? key,
    i18n: { resolvedLanguage: 'fa', language: 'fa' }
  })
}));

import MarketStackedHero from '../src/components/market/MarketStackedHero.jsx';
import SmartMoneyBanner from '../src/components/market/SmartMoneyBanner.jsx';

afterEach(cleanup);

describe('market feature carousel and futures promotion', () => {
  it('shows swap first, then lets the user navigate to whale, lending and farm slides', () => {
    render(<MemoryRouter><MarketStackedHero /></MemoryRouter>);
    const carousel = screen.getByTestId('market-feature-carousel');
    const link = carousel.querySelector('.mx-global-hero-link');
    expect(link.getAttribute('href')).toBe('/swap');
    expect(link.dataset.slide).toBe('swap');
    expect(link.querySelector('.mx-global-hero-title').textContent).toContain('سواپ');
    expect(carousel.querySelectorAll('.mx-feature-dot')).toHaveLength(4);

    fireEvent.click(screen.getByRole('button', { name: 'رفتن به اسلاید 2' }));
    expect(link.getAttribute('href')).toBe('/smart-money');
    expect(link.dataset.slide).toBe('whales');
    fireEvent.click(screen.getByRole('button', { name: 'اسلاید بعدی' }));
    expect(link.getAttribute('href')).toBe('/loan');
    expect(link.dataset.slide).toBe('lending');
    fireEvent.click(screen.getByRole('button', { name: 'اسلاید بعدی' }));
    expect(link.getAttribute('href')).toBe('/farm');
    expect(link.dataset.slide).toBe('farm');
  });

  it('promotes futures from a compact banner with an abstract candle chart', () => {
    render(<MemoryRouter><SmartMoneyBanner /></MemoryRouter>);
    const banner = screen.getByTestId('market-smart-money-banner');
    expect(banner.dataset.promoType).toBe('futures');
    expect(banner.textContent).toContain(fa.marketFuturesAd.title);
    expect(banner.textContent).toContain(fa.marketFuturesAd.desc);
    expect(banner.querySelector('.mx-futures-preview svg')).toBeTruthy();
    expect(banner.querySelector('a').getAttribute('href')).toBe('/perp');
    expect(banner.textContent).not.toMatch(/\d+([.,]\d+)?\s?%/);
  });
});
