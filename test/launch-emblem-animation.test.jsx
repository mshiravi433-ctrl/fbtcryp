// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../src/i18n/index.js';
import LaunchEmblem from '../src/components/LaunchEmblem.jsx';
import Splash from '../src/pages/Splash.jsx';
vi.mock('../src/lib/fluidSupported', () => ({ fluidSupported: () => false }));
afterEach(cleanup);
describe('finite entry brand animation', () => {
  it('is opt-in: welcome and small emblems remain still', () => {
    const { container } = render(<><LaunchEmblem /><LaunchEmblem small /></>);
    expect(container.querySelectorAll('.launch-emblem')).toHaveLength(2);
    expect(container.querySelector('.launch-emblem--animated')).toBeNull();
    expect(container.querySelector('.launch-emblem--small')).toBeTruthy();
  });
  it('keeps the local brand geometry and is purely decorative', () => {
    const { container } = render(<LaunchEmblem animated />);
    const emblem = container.querySelector('.launch-emblem--animated');
    expect(emblem.getAttribute('aria-hidden')).toBe('true');
    expect(emblem.querySelector('.launch-emblem-glyph')).toBeTruthy();
    expect(emblem.querySelector('path[d="M24 44V21h20M24 32h15"]')).toBeTruthy();
    expect(emblem.querySelector('video, canvas, img, button')).toBeNull();
  });
  it('isolates SVG paint IDs between instances', () => {
    const { container } = render(<><LaunchEmblem animated /><LaunchEmblem animated /></>);
    const ids = [...container.querySelectorAll('linearGradient')].map(el => el.id);
    expect(new Set(ids).size).toBe(2);
    [...container.querySelectorAll('.launch-emblem')].forEach((el, i) => {
      expect(el.querySelector('path').getAttribute('stroke')).toBe(`url(#${ids[i]})`);
    });
  });
  it('Start stays actionable without awaiting any animation or timeout', () => {
    const start = vi.fn();
    const { container } = render(<Splash hideGalaxy onStart={start} />);
    expect(container.querySelector('.launch-emblem--animated')).toBeTruthy();
    const button = container.querySelector('.splash-btn');
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    expect(start).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });
});
