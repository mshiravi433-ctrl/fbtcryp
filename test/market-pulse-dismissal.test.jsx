// @vitest-environment jsdom
/** Latest contract: dismissal closes readings but always preserves the edge handle. */
import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

import { setLanguage } from '../src/i18n/index.js';
import DecisionOrb from '../src/components/DecisionOrb.jsx';

beforeAll(async () => {
  await setLanguage('fa');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const coins = [{ change24h: 2, high24h: 110, low24h: 100 }];

describe('market pulse — dismissal', () => {
  it('folds the rail after twenty seconds without removing the edge handle', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<DecisionOrb coins={coins} updatedAt={Date.now()} />);

    fireEvent.click(screen.getByRole('button'));
    expect(document.querySelector('.dor')).toBeTruthy();

    act(() => { vi.advanceTimersByTime(20_100); });
    expect(screen.getByRole('button').getAttribute('aria-expanded')).toBe('false');

    act(() => { vi.advanceTimersByTime(500); });
    expect(document.querySelector('.dor')).toBeTruthy();
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByRole('button').getAttribute('aria-expanded')).toBe('true');
  });

  it('folds the rail on an outside press and leaves the handle reusable', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<DecisionOrb coins={coins} updatedAt={Date.now()} />);
    fireEvent.click(screen.getByRole('button'));

    fireEvent.pointerDown(document.body);
    expect(screen.getByRole('button').getAttribute('aria-expanded')).toBe('false');

    act(() => { vi.advanceTimersByTime(500); });
    expect(document.querySelector('.dor')).toBeTruthy();
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByRole('button').getAttribute('aria-expanded')).toBe('true');
  });

  it('treats a press INSIDE the rail as use, not dismissal', () => {
    render(<DecisionOrb coins={coins} updatedAt={Date.now()} />);
    fireEvent.click(screen.getByRole('button'));
    const rail = document.getElementById('market-decision-rail');
    fireEvent.pointerDown(rail);
    expect(document.querySelector('.dor').classList.contains('is-leaving')).toBe(false);
  });

  it('folds the rail — but keeps the circle — when the circle itself is tapped', () => {
    render(<DecisionOrb coins={coins} updatedAt={Date.now()} />);
    const toggle = screen.getByRole('button');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('.dor')).toBeTruthy();
    expect(document.querySelector('.dor').classList.contains('is-leaving')).toBe(false);
  });
});

describe('market pulse — language', () => {
  it('hangs off the start edge: right in Farsi, left in English', async () => {
    await setLanguage('fa');
    render(<DecisionOrb coins={coins} updatedAt={Date.now()} />);
    let orb = document.querySelector('.dor');
    expect(orb.dataset.side).toBe('end');
    expect(orb.getAttribute('dir')).toBe('rtl');
    cleanup();

    await setLanguage('en');
    render(<DecisionOrb coins={coins} updatedAt={Date.now()} />);
    orb = document.querySelector('.dor');
    expect(orb.dataset.side).toBe('start');
    expect(orb.getAttribute('dir')).toBe('ltr');

    /* Leave the suite in the language the rest of the app's tests expect. */
    await setLanguage('fa');
  });
});
