// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import MarketStackedHero from '../src/components/market/MarketStackedHero.jsx';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ i18n: { language: 'en', resolvedLanguage: 'en' } })
}));
vi.mock('../src/components/AnimatedIcon', () => ({ useStill: () => true }));

function CurrentPath() {
  const { pathname } = useLocation();
  return <output data-testid="current-path">{pathname}</output>;
}

function renderHero() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <CurrentPath />
      <Routes>
        <Route path="*" element={<MarketStackedHero />} />
      </Routes>
    </MemoryRouter>
  );
}

afterEach(cleanup);

describe('market featured carousel', () => {
  it('renders an image-led hero with accessible manual slide controls', () => {
    renderHero();
    const region = screen.getByRole('region', { name: 'Featured market products' });
    expect(region.querySelector('.mx-stack-card.is-front .mx-stack-img')?.getAttribute('src')).toBe('/images/market-stack/loan.jpg');
    expect(screen.getByRole('button', { name: 'Next slide' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Previous slide' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Choose a slide' }).querySelectorAll('button')).toHaveLength(5);
  });

  it('switches featured artwork and destination with the carousel controls', () => {
    renderHero();
    fireEvent.click(screen.getByRole('button', { name: 'Next slide' }));
    expect(document.querySelector('.mx-stack-card.is-front .mx-stack-img')?.getAttribute('src')).toBe('/images/market-stack/farm.jpg');
    fireEvent.click(screen.getByRole('button', { name: 'Slide 04: Global intelligence' }));
    expect(document.querySelector('.mx-stack-card.is-front .mx-stack-img')?.getAttribute('src')).toBe('/images/market-stack/global.jpg');
    fireEvent.click(screen.getByRole('button', { name: 'Global intelligence. World markets pulse in one console' }));
    expect(screen.getByTestId('current-path').textContent).toBe('/global');
  });
});
