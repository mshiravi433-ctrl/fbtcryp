// @vitest-environment jsdom
import React from 'react';
import { it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import AiExternalConnections from '../src/components/ai/AiExternalConnections.jsx';
afterEach(() => { cleanup(); vi.useRealTimers(); });
const now = 1800000000000;
const row = overrides => ({ id: 'coingecko-prices', name: 'CoinGecko prices', configured: true, at: now - 1000,
  status: 'observed-working', observationFresh: true, reachable: true, ...overrides });
const report = rows => ({ expiresAfterMs: 300000, connections: rows });
it('absent evidence renders unknown, not a green connection', () => {
  const { container } = render(<AiExternalConnections now={now} />);
  expect(screen.getByText('Not observed')).toBeTruthy();
  expect(container.querySelector('[data-ok="true"]')).toBeNull();
});
it('only a fresh observed read gets a positive status', () => {
  const { container } = render(<AiExternalConnections now={now} report={report([row()])} />);
  expect(screen.getByText('Recent successful read')).toBeTruthy();
  expect(container.querySelectorAll('[data-ok="true"]').length).toBe(1);
});
it.each([
  [{ at: now - 300001 }, 'Evidence expired'], [{ status: 'degraded' }, 'Partial data'],
  [{ status: 'unavailable', reachable: false }, 'Unavailable'], [{ configured: false }, 'Key not configured'],
  [{ at: now + 1000 }, 'Evidence expired'],
])('does not turn expired, partial, future or unconfigured data green (%j)', (override, label) => {
  const { container } = render(<AiExternalConnections now={now} report={report([row(override)])} />);
  expect(screen.getByText(label)).toBeTruthy(); expect(container.querySelector('[data-ok="true"]')).toBeNull();
});
it.each([['fa', 'دریافت موفق اخیر'], ['ar', 'استلام ناجح مؤخراً']])('localizes status without extra network or paid-test controls (%s)', (locale, label) => {
  const { container } = render(<AiExternalConnections locale={locale} now={now} report={report([row()])} />);
  expect(screen.getByText(label)).toBeTruthy(); expect(container.querySelector('button,input,form')).toBeNull();
});

it('an open panel expires old green evidence without another network request', () => {
  vi.useFakeTimers(); vi.setSystemTime(now);
  const { container } = render(<AiExternalConnections report={report([row({ at: now - 290000 })])} />);
  expect(container.querySelector('[data-ok="true"]')).toBeTruthy();
  act(() => vi.advanceTimersByTime(30000));
  expect(screen.getByText('Evidence expired')).toBeTruthy();
  expect(container.querySelector('[data-ok="true"]')).toBeNull();
});
