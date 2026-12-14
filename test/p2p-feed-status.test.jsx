// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
const api = vi.hoisted(() => ({ offers: vi.fn() }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key, args) => key + (args?.n != null ? `:${args.n}` : '') }) }));
vi.mock('../src/context/TelegramContext', () => ({ useTelegram: () => ({ haptic: () => {} }) }));
vi.mock('../src/context/WalletContext', () => ({ useWallet: () => ({ isConnected: false }) }));
vi.mock('../src/components/Sheet', () => ({ default: () => null }));
vi.mock('../src/lib/p2pMarket', () => ({ fetchP2PMeta: async () => ({ currencies: [], countries: [], paymentMethods: [] }), fetchP2POffers: api.offers }));
import P2PMarket from '../src/components/P2PMarket';
beforeEach(() => { vi.useFakeTimers(); api.offers.mockReset(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const mount = () => render(<MemoryRouter><P2PMarket showFeedStatus /></MemoryRouter>);
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(400); });
it('starts as fetching, not falsely live or available', () => {
  api.offers.mockReturnValue(new Promise(() => {}));
  const { container } = mount();
  expect(screen.getByText('p2p.studio.loading')).toBeTruthy();
  expect(container.querySelector('.p2pm-feed-status.is-ok')).toBeNull();
});
it('reports only the number of returned offers, including a genuine zero', async () => {
  api.offers.mockResolvedValue({ ok: true, data: { offers: [], fetchedAt: Date.now(), stale: false } });
  const { container } = mount(); await settle();
  expect(screen.getByText('p2p.studio.offers:0')).toBeTruthy();
  expect(container.querySelector('.p2pm-feed-status.is-ok')).toBeTruthy();
});
it('labels cached data as cached, never as a healthy fresh feed', async () => {
  api.offers.mockResolvedValue({ ok: true, data: { offers: [], fetchedAt: Date.now() - 60000, stale: true } });
  const { container } = mount(); await settle();
  expect(screen.getByText('p2p.studio.cached')).toBeTruthy();
  expect(container.querySelector('.p2pm-feed-status.is-stale')).toBeTruthy();
  expect(container.querySelector('.p2pm-feed-status.is-ok')).toBeNull();
});
it('shows provider failure without inventing quotes or positive status', async () => {
  api.offers.mockResolvedValue({ ok: false, error: 'UPSTREAM_UNAVAILABLE' });
  const { container } = mount(); await settle();
  expect(screen.getByText('p2p.studio.unavailable')).toBeTruthy();
  expect(container.querySelectorAll('.p2pm-list [role="listitem"]')).toHaveLength(0);
});
