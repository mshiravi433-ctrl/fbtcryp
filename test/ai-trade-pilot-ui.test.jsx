// @vitest-environment jsdom
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import AiTradePanel from '../src/components/AiTrade/AiTradePanel.jsx';
import { PILOT_STORAGE_KEY } from '../src/lib/hyperliquid/pilot.js';
const mocks = vi.hoisted(() => ({ execute: vi.fn(), request: vi.fn(), read: vi.fn(), info: vi.fn(), markets: vi.fn() }));
vi.mock('../src/lib/hyperliquid/readonly.js', async load => ({ ...await load(), readAccountSummary: mocks.read, fetchHyperliquidInfo: mocks.info }));
vi.mock('../src/lib/hyperliquid/market.js', async load => ({
  ...await load(), fetchMarkets: mocks.markets,
  fetchRealisedSince: vi.fn(async () => ({ ok: true, realisedPnlUsd: 0, feesUsd: 0, fillCount: 0 })),
  fetchCandles: vi.fn(async () => ({ ok: true, candles: [] })),
  summarizeCandles: vi.fn(() => ({ dataStatus: 'live' })),
}));
vi.mock('../src/lib/hyperliquid/signing.js', async load => ({ ...await load(), agentAddressAsync: vi.fn(async () => '0x' + '2'.repeat(40)) }));
vi.mock('../src/lib/hyperliquid/aiClient.js', async load => ({ ...await load(), requestProposals: mocks.request }));
vi.mock('../src/lib/hyperliquid/exchangeOps.js', async load => ({ ...await load(), executeIntent: mocks.execute }));
vi.mock('../src/lib/intent-ai/agentHub/client.js', () => ({ listProviderKeys: vi.fn(async () => ({ ok: true, providers: [] })) }));
const address = '0x' + '1'.repeat(40);
const market = { ETH: { coin: 'ETH', asset: 1, szDecimals: 4, midPx: 3000, maxLeverage: 25, dayNtlVlm: 800000000 } };
beforeEach(() => {
  localStorage.clear(); vi.clearAllMocks();
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: vi.fn(async (_name, _options, fn) => fn({ name: 'test-lock' })) } });
  mocks.read.mockResolvedValue({ ok: true, positionsComplete: true, positions: [], accountValueUsd: 1000, withdrawableUsd: 1000, notionalPositionUsd: 0 });
  mocks.markets.mockResolvedValue({ ok: true, markets: market });
  mocks.info.mockImplementation(async type => ({ ok: true, data: type === 'extraAgents' ? [{ address: '0x' + '2'.repeat(40), validUntil: Date.now() + 3600000 }] : [] }));
  mocks.request.mockResolvedValue({ ok: true, dropped: [], proposals: [{ coin: 'ETH', side: 'long', notionalUsd: 100, leverage: 2, stopLossPct: 0.02, rationale: 'Offline fixture only' }] });
  mocks.execute.mockImplementation(async () => {
    const journal = JSON.parse(localStorage.getItem(PILOT_STORAGE_KEY));
    expect(journal.entries[0].status).toBe('reserved');
    return { ok: true, entryAttempted: true, entry: { kind: 'filled', oid: 12, totalSz: 0.03, avgPx: 3000 }, stop: { oid: 13, triggerPx: 2940 } };
  });
});
afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); });
const change = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
async function connected(network = 'testnet') {
  render(<AiTradePanel />);
  if (network !== 'testnet') change('شبکهٔ پایلوت', network);
  change('آدرس عمومی حساب (0x…)', address);
  change('کلید agent (0x…)', '0x' + 'ab12'.repeat(16)); // public synthetic fixture
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'اتصال و خواندن حساب' })); });
}
async function limits({ arm = true } = {}) {
  await act(async () => { fireEvent.click(screen.getByRole('tab', { name: /سقف‌ها/ })); });
  change('سقف هر سفارش (دلار)', '100');
  change('سقف کل باز بودن (دلار)', '100');
  change('سقف زیان روزانه (دلار)', '10');
  if (arm) {
    change('سقف مجموع مبلغ سفارش‌های ارسالی روزانه (دلارِ ارزش اسمی)', '100');
    fireEvent.click(screen.getByRole('checkbox', { name: /زیان و لیکوییدشدن/ }));
    fireEvent.click(screen.getByRole('button', { name: 'ثبت حدود پایلوت' }));
  }
}
async function analyze() {
  await act(async () => { fireEvent.click(screen.getByRole('tab', { name: /تحلیل و قوانین/ })); });
  fireEvent.change(screen.getByTestId('ai-trade-ai-key'), { target: { value: 'fixture-key' } });
  fireEvent.change(screen.getByTestId('ai-trade-model'), { target: { value: 'fixture-model' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'تحلیل بازار' })); });
  expect(screen.getByRole('tab', { name: /تأیید/ }).getAttribute('aria-selected')).toBe('true');
}
async function hold() {
  vi.useFakeTimers();
  fireEvent.pointerDown(screen.getByRole('button', { name: 'نگه دار برای تأیید: ETH' }));
  await act(async () => { await vi.advanceTimersByTimeAsync(510); });
  vi.useRealTimers();
}
it('defaults to real testnet, never silently arms a mainnet pilot', () => {
  render(<AiTradePanel />);
  expect(screen.getByLabelText('شبکهٔ پایلوت').value).toBe('testnet');
  expect(screen.getByTestId('ai-trade-network-status').textContent).toContain('بدون پول واقعی');
  expect(mocks.execute).not.toHaveBeenCalled();
});
it('real UI path requires scope and hold, verifies agent and writes journal before executing on testnet', async () => {
  await connected(); await limits(); await analyze();
  expect(mocks.execute).not.toHaveBeenCalled();
  await hold();
  expect(mocks.execute).toHaveBeenCalledTimes(1);
  expect(mocks.execute.mock.calls[0][0].isMainnet).toBe(false);
  expect(mocks.execute.mock.calls[0][0].entryCloid).toMatch(/^0x[0-9a-f]{32}$/);
  expect(mocks.info.mock.calls.every(call => call[2].isMainnet === false)).toBe(true);
  expect(JSON.parse(localStorage.getItem(PILOT_STORAGE_KEY)).entries[0].status).toBe('protected');
  expect(localStorage.getItem(PILOT_STORAGE_KEY)).not.toContain('fixture-key');
});
it('a held proposal without registered pilot bounds sends no order', async () => {
  await connected(); await limits({ arm: false }); await analyze(); await hold();
  expect(mocks.execute).not.toHaveBeenCalled();
  expect(localStorage.getItem(PILOT_STORAGE_KEY)).toBeNull();
});
it('unverified agent grant cannot submit even after a valid hold', async () => {
  mocks.info.mockResolvedValue({ ok: true, data: [] });
  await connected(); await limits(); await analyze(); await hold();
  expect(mocks.execute).not.toHaveBeenCalled();
  expect(screen.getAllByText(/مجوز معتبر این agent/).length).toBeGreaterThan(0);
});
it('changing network locks and erases keys rather than reusing mainnet/testnet authorization', async () => {
  await connected(); await limits();
  fireEvent.click(screen.getByRole('tab', { name: /اتصال/ }));
  change('شبکهٔ پایلوت', 'mainnet');
  expect(screen.getByLabelText('کلید agent (0x…)').value).toBe('');
  expect(screen.getByLabelText('آدرس عمومی حساب (0x…)').value).toBe('');
  expect(screen.getByTestId('ai-trade-network-status').textContent).toContain('پول واقعی');
  expect(mocks.execute).not.toHaveBeenCalled();
});
it('price movement invalidates the reviewed proposal; no silently repriced entry', async () => {
  await connected(); await limits(); await analyze();
  mocks.markets.mockResolvedValue({ ok: true, markets: { ETH: { ...market.ETH, midPx: 3300 } } });
  await hold();
  expect(mocks.execute).not.toHaveBeenCalled();
  expect(localStorage.getItem(PILOT_STORAGE_KEY)).toBeNull();
});
it('ambiguous entry response keeps a durable block and never retries', async () => {
  mocks.execute.mockResolvedValue({ ok: false, code: 'HL_EXEC_NETWORK', needsReconciliation: true, entryAttempted: true });
  await connected(); await limits(); await analyze(); await hold();
  expect(mocks.execute).toHaveBeenCalledTimes(1);
  expect(JSON.parse(localStorage.getItem(PILOT_STORAGE_KEY)).entries[0].status).toBe('review-required');
  await limits();
  expect(screen.getByRole('alert').textContent).toContain('نتیجهٔ تلاش قبلی نامشخص');
  expect(mocks.execute).toHaveBeenCalledTimes(1);
});

it('explicit mainnet selection routes every preflight and execution consistently, without automatic authority', async () => {
  await connected('mainnet'); await limits(); await analyze();
  expect(mocks.execute).not.toHaveBeenCalled(); await hold();
  expect(mocks.execute).toHaveBeenCalledTimes(1);
  expect(mocks.execute.mock.calls[0][0].isMainnet).toBe(true);
  expect(mocks.info.mock.calls.every(call => call[2].isMainnet === true)).toBe(true);
  expect(JSON.parse(localStorage.getItem(PILOT_STORAGE_KEY)).entries[0].network).toBe('mainnet');
});
it('limits changed after analysis invalidate the actual UI approval before any reservation', async () => {
  await connected(); await limits(); await analyze();
  await limits({ arm: false }); change('سقف زیان روزانه (دلار)', '11');
  fireEvent.click(screen.getByRole('tab', { name: /تأیید/ })); await hold();
  expect(mocks.execute).not.toHaveBeenCalled(); expect(localStorage.getItem(PILOT_STORAGE_KEY)).toBeNull();
});
it('late execution reports stay bound to the old network/account and cannot refresh a locked replacement session', async () => {
  let finish;
  mocks.execute.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const before = mocks.read.mock.calls.length;
  await connected(); await limits(); await analyze(); await hold();
  expect(mocks.execute).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('tab', { name: /اتصال/ })); change('شبکهٔ پایلوت', 'mainnet');
  const reads = mocks.read.mock.calls.length;
  expect(reads).toBeGreaterThan(before);
  await act(async () => { finish({ ok: true, entryAttempted: true, entry: { kind: 'filled', oid: 12, totalSz: 0.03, avgPx: 3000 }, stop: { oid: 13, triggerPx: 2940 } }); });
  expect(mocks.read).toHaveBeenCalledTimes(reads); // no old-address refresh after lock
  const journal = JSON.parse(localStorage.getItem(PILOT_STORAGE_KEY));
  expect(journal.entries[0].network).toBe('testnet'); expect(journal.entries[0].status).toBe('protected');
  fireEvent.click(screen.getByRole('tab', { name: /گزارش/ }));
  expect(document.querySelector('.ai-trade-tl')).toBeNull();
  expect(screen.getByTestId('ai-trade-network-status').textContent).toContain('Mainnet');
});
