// @vitest-environment jsdom
import { it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import AiTradePanel from '../src/components/AiTrade/AiTradePanel.jsx';
const mocks = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('../src/lib/hyperliquid/readonly.js', async importOriginal => ({
  ...await importOriginal(), readAccountSummary: mocks.read
}));
vi.mock('../src/lib/hyperliquid/market.js', async importOriginal => ({
  ...await importOriginal(),
  fetchRealisedSince: vi.fn(async () => ({ ok: true, realisedPnlUsd: 0, fills: [] })),
  fetchMarkets: vi.fn(async () => ({ ok: true, markets: {} }))
}));
vi.mock('../src/lib/hyperliquid/signing.js', async importOriginal => ({
  ...await importOriginal(), agentAddressAsync: vi.fn(async () => '0x' + '2'.repeat(40))
}));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const ADDRESS = '0x' + '1'.repeat(40);
function enterConnection() {
  fireEvent.change(screen.getByLabelText('آدرس عمومی حساب (0x…)'), { target: { value: ADDRESS } });
  // Public synthetic fixture, never a user's secret.
  fireEvent.change(screen.getByLabelText('کلید agent (0x…)'), { target: { value: '0x' + 'ab12'.repeat(16) } });
  fireEvent.click(screen.getByRole('button', { name: 'اتصال و خواندن حساب' }));
}
const summary = { ok: true, positions: [], accountValueUsd: 100, notionalPositionUsd: 0, marginUsedUsd: 0 };

it('connection scope explicitly refuses unattended authority and discloses venues', () => {
  render(<AiTradePanel />);
  const scope = screen.getByTestId('ai-trade-execution-scope');
  expect(scope.textContent).toContain('اتصال، مجوز معاملهٔ خودکار نیست');
  expect(scope.textContent).toContain('Hyperliquid');
  expect(scope.textContent).toContain('Solana');
  expect(scope.textContent).toContain('Velocity');
  expect(scope.textContent).toContain('بستن مرورگر');
});

it('an account response after locking cannot reconnect or unlock the panel', async () => {
  let resolve;
  mocks.read.mockReturnValueOnce(new Promise(r => { resolve = r; }));
  const { container } = render(<AiTradePanel />);
  enterConnection();
  fireEvent.click(screen.getByRole('button', { name: 'قفل کردن و پاک کردن کلیدها' }));
  await act(async () => { resolve(summary); });
  expect(container.querySelector('.ai-trade').getAttribute('data-status')).toBe('locked');
  expect(screen.getByRole('tab', { name: /اتصال/ }).getAttribute('aria-selected')).toBe('true');
});

it('a response for the old address cannot connect the replacement address', async () => {
  let resolve;
  mocks.read.mockReturnValueOnce(new Promise(r => { resolve = r; }));
  const { container } = render(<AiTradePanel />);
  enterConnection();
  fireEvent.change(screen.getByLabelText('آدرس عمومی حساب (0x…)'), { target: { value: '0x' + '3'.repeat(40) } });
  await act(async () => { resolve(summary); });
  expect(container.querySelector('.ai-trade').getAttribute('data-status')).not.toBe('ready');
  expect(screen.getByRole('tab', { name: /اتصال/ }).getAttribute('aria-selected')).toBe('true');
});
