// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import { setLanguage } from '../src/i18n';
import QuickAccess from '../src/components/QuickAccess';

function LocationControls() {
  const navigate = useNavigate();
  const location = useLocation();
  return <><button onClick={() => navigate('/wallet')}>Go wallet</button><span data-testid="location">{location.pathname}</span></>;
}
function mount(path, centered = false) {
  render(<MemoryRouter initialEntries={[path]}><QuickAccess centered={centered} /><LocationControls /></MemoryRouter>);
}
function openRail() { fireEvent.click(screen.getByRole('button', { name: 'باز کردن دسترسی سریع' })); }
function labels() { return [...document.querySelectorAll('.quick-access__item')].map((item) => item.textContent); }

beforeAll(async () => {
  HTMLCanvasElement.prototype.getContext = vi.fn(() => null);
  await setLanguage('fa');
});
afterEach(cleanup);

describe('quick access', () => {
  it('uses a 3D dotted RGB orb inside the centered market circle and keeps the animated ring', () => {
    mount('/perp', true);
    const trigger = screen.getByRole('button', { name: 'باز کردن دسترسی سریع' });
    const orb = trigger.querySelector('canvas.fluid-voice-orb');
    expect(orb).toBeTruthy();
    expect(trigger.querySelector('svg')).toBeNull();

    const source = readFileSync('src/components/QuickAccess.jsx', 'utf8');
    expect(source).toContain('<FluidVoiceOrb size={42} active={open} variant="rgb" />');
    const css = readFileSync('src/styles/quick-access.css', 'utf8');
    expect(css).toContain('.quick-access--centered:not(.quick-access--footer) .quick-access__toggle::before');
    expect(css).toContain('.quick-access--centered:not(.quick-access--footer) .fluid-voice-orb');
    expect(css).toContain('animation: quick-access-rgb-ring 4s linear infinite');
    expect(css).toContain('@keyframes quick-access-rgb-ring');
    expect(css).toContain('animation:none;');
  });

  it('shows market destinations and replaces the current page with the hub', () => {
    mount('/');
    openRail();
    expect(labels()).toEqual(['فیوچرز', 'سهام', 'آزمایشگاه', 'فروشگاه', 'خرید و فروش']);
    expect(document.querySelectorAll('.quick-access__item svg')).toHaveLength(5);
    fireEvent.click(screen.getByRole('link', { name: 'فیوچرز' }));
    expect(screen.getByTestId('location').textContent).toBe('/perp');
    expect(screen.getByRole('button', { name: 'باز کردن دسترسی سریع' }).getAttribute('aria-expanded')).toBe('false');
    openRail();
    expect(labels()).toEqual(['بازار', 'سهام', 'آزمایشگاه', 'فروشگاه', 'خرید و فروش']);
  });

  it('puts Swap first in the centered Futures panel and navigates to it', () => {
    mount('/perp/terminal', true);
    openRail();
    const nav = screen.getByRole('navigation', { name: 'دسترسی سریع' });
    const swap = within(nav).getAllByRole('link')[0];
    expect(swap.getAttribute('href')).toBe('/swap');
    expect(swap.querySelector('svg')).toBeTruthy();
    expect(document.activeElement).toBe(swap);
    fireEvent.click(swap);
    expect(screen.getByTestId('location').textContent).toBe('/swap');
  });

  it.each(['/shop', '/perp', '/stocks', '/lab', '/bridge', '/launch', '/p2p'])(
    'keeps the centered %s panel in the Market/Swap family', (path) => {
      mount(path, true);
      openRail();
      const links = within(screen.getByRole('navigation', { name: 'دسترسی سریع' })).getAllByRole('link');
      expect(links.map((link) => link.getAttribute('href'))).toEqual(
        ['/swap', '/', '/perp', '/stocks', '/lab', '/shop', '/buy', '/bridge', '/launch', '/p2p'].filter((route) => route !== path)
      );
    }
  );

  it.each([
    ['/swap', ['/bridge', '/launch', '/p2p']],
    ['/wallet', ['/farm', '/loan', '/insurance', '/orders', '/rewards']],
    ['/signals', ['/smart-money', '/news', '/global', '/learn', '/explore-hub', '/security']],
    ['/settings', ['/contact', '/about', '/ecosystem', '/developers', '/business']],
    ['/insurance/coverage', ['/wallet', '/farm', '/loan', '/orders', '/rewards']]
  ])('offers the right destinations for %s', (path, destinations) => {
    mount(path);
    openRail();
    const nav = screen.getByRole('navigation', { name: 'دسترسی سریع' });
    expect(within(nav).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(destinations);
  });

  it('folds on an outside pointer, escape, toggle, and route change without swallowing the action', () => {
    mount('/');
    const trigger = screen.getByRole('button', { name: 'باز کردن دسترسی سریع' });
    openRail();
    fireEvent.pointerDown(screen.getByText('Go wallet'));
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    openRail();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    openRail();
    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    openRail();
    fireEvent.click(screen.getByText('Go wallet'));
    expect(screen.getByTestId('location').textContent).toBe('/wallet');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('is mirrored with language and absent on unrelated screens', async () => {
    mount('/swap');
    expect(document.querySelector('.quick-access').getAttribute('dir')).toBe('rtl');
    await setLanguage('en');
    expect(document.querySelector('.quick-access').getAttribute('dir')).toBe('ltr');
    cleanup();
    mount('/coin/bitcoin');
    expect(document.querySelector('.quick-access')).toBeNull();
    await setLanguage('fa');
  });
});
