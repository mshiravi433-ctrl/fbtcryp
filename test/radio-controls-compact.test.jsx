// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { setLanguage } from '../src/i18n';
import { useFbtRadioStore } from '../src/store/useFbtRadioStore';
import FbtRadioBox, { faClock } from '../src/components/FbtRadioBox';
import SwapDirectionButton from '../src/components/SwapDirectionButton';
import BottomNav from '../src/components/BottomNav';
import * as engine from '../src/lib/fbtRadioEngine';
vi.mock('../src/lib/fbtRadioEngine', () => ({ play: vi.fn(), pause: vi.fn(), seek: vi.fn(), autoplayOnce: vi.fn(() => vi.fn()) }));
beforeEach(async () => {
  await setLanguage('fa');
  vi.clearAllMocks();
  useFbtRadioStore.setState({ playing: false, started: false, blocked: false, error: false, time: 0, duration: 7200 });
});
afterEach(cleanup);
describe('compact radio controls', () => {
  it('uses the shared engine and exposes only play/pause plus seeking', () => {
    const { container } = render(<FbtRadioBox />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(container.querySelector('audio')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'پخش رادیو' }));
    expect(engine.play).toHaveBeenCalledOnce();
    fireEvent.change(screen.getByRole('slider'), { target: { value: '640' } });
    expect(engine.seek).toHaveBeenCalledWith(640);
  });
  it('reports actual playback, blocked autoplay, failure and elapsed chapter', () => {
    useFbtRadioStore.setState({ playing: true, time: 650 });
    const { rerender } = render(<FbtRadioBox />);
    expect(screen.getByRole('status').textContent).toContain('کریپتو چیست');
    fireEvent.click(screen.getByRole('button', { name: 'توقف پخش' }));
    expect(engine.pause).toHaveBeenCalledOnce();
    useFbtRadioStore.setState({ playing: false, blocked: true });
    rerender(<FbtRadioBox />);
    expect(screen.getByRole('status').textContent).toContain('لمس');
    useFbtRadioStore.setState({ error: true });
    rerender(<FbtRadioBox />);
    expect(screen.getByRole('status').textContent).toContain('تلاش');
    expect(faClock(3725)).toBe('۱:۰۲:۰۵');
  });
  it('remains Persian-only', async () => {
    await setLanguage('en');
    const { container } = render(<FbtRadioBox />);
    expect(container.innerHTML).toBe('');
  });
});
it('reverses exactly once per activation and respects disabled state', () => {
  const flip = vi.fn();
  const { rerender } = render(<SwapDirectionButton label="Flip assets" onClick={flip} />);
  fireEvent.click(screen.getByRole('button'));
  expect(flip).toHaveBeenCalledOnce();
  rerender(<SwapDirectionButton label="Flip assets" onClick={flip} disabled />);
  fireEvent.click(screen.getByRole('button'));
  expect(flip).toHaveBeenCalledOnce();
});
it.each(['/swap', '/signals', '/intent', '/ai-analysis', '/ai-control'])('keeps a single labelled AI launcher on %s', path => {
  const { container } = render(<MemoryRouter initialEntries={[path]}><BottomNav /></MemoryRouter>);
  const button = container.querySelector('.nav-centre');
  expect(button.tagName).toBe('BUTTON');
  expect(button.getAttribute('aria-label')).toBeTruthy();
  expect(button.querySelectorAll('.nav-centre-glyph circle')).toHaveLength(4);
  expect(button.querySelector('.nav-centre-glyph svg').getAttribute('width')).toBe('21');
  expect(container.querySelectorAll('.nav-centre')).toHaveLength(1);
  expect(button.classList.contains('active')).toBe(path === '/intent');
});
