// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../src/i18n';
import BottomNav from '../src/components/BottomNav';
let height, bottom, radius, observe, disconnect, changed;
beforeEach(() => {
  height = 76; bottom = 14; radius = 31;
  observe = vi.fn(); disconnect = vi.fn();
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function () { return this.classList.contains('bottom-nav') ? height : 0; });
  const original = window.getComputedStyle.bind(window);
  vi.stubGlobal('getComputedStyle', el => el.classList?.contains('bottom-nav') ? { bottom: `${bottom}px`, getPropertyValue: key => key === '--notch-r' ? `${radius}px` : '' } : original(el));
  vi.stubGlobal('ResizeObserver', class { constructor(fn) { changed = fn; } observe = observe; disconnect = disconnect; });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe('shared AI and portalled orb notch geometry', () => {
  it('measures the real bar, follows locale wrapping/resize/safe areas and clears on unmount', () => {
    const view = render(<MemoryRouter initialEntries={['/swap']}><BottomNav /></MemoryRouter>);
    const css = document.documentElement.style;
    expect(css.getPropertyValue('--nav-edge')).toBe('90px');
    expect(css.getPropertyValue('--nav-circle')).toBe('60px');
    expect(observe).toHaveBeenCalledWith(view.container.querySelector('.bottom-nav'));
    height = 79; radius = 27;
    act(() => changed());
    expect(css.getPropertyValue('--nav-edge')).toBe('93px');
    expect(css.getPropertyValue('--nav-circle')).toBe('52px');
    bottom = 34;
    act(() => window.dispatchEvent(new Event('resize')));
    expect(css.getPropertyValue('--nav-edge')).toBe('113px');
    expect(view.container.querySelectorAll('.nav-centre-glyph circle')).toHaveLength(4);
    view.unmount(); expect(disconnect).toHaveBeenCalledOnce();
    expect(css.getPropertyValue('--nav-edge')).toBe('');
    expect(css.getPropertyValue('--nav-circle')).toBe('');
    window.dispatchEvent(new Event('resize'));
    expect(css.getPropertyValue('--nav-edge')).toBe('');
  });
  it('does not publish invalid measurements for a hidden or not-yet-laid-out bar', () => {
    height = 0;
    render(<MemoryRouter><BottomNav /></MemoryRouter>);
    expect(document.documentElement.style.getPropertyValue('--nav-edge')).toBe('');
    height = 76; act(() => changed());
    expect(document.documentElement.style.getPropertyValue('--nav-circle')).toBe('60px');
  });
});
