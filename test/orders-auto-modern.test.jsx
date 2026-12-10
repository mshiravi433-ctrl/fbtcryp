// @vitest-environment jsdom
import React from 'react';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { loadOrders, saveOrders } from '../src/lib/orders.js';

/*
 * AUTO ORDERS — the modernised surface.
 *
 * The three things this file pins are the three things that were wrong:
 *
 *   1. Only the wallet's chain could be used and only its handful of curated
 *      tokens. Now every supported network is offered and the token list is the
 *      swap screen's universe — with the price feed resolved BY ADDRESS.
 *   2. A token with no feed looked like any other token until Create silently
 *      failed. It is now marked in the list, stated under the pickers, and
 *      Create is disabled before anything is typed.
 *   3. Opening a picker must not open the keyboard (the reported Android bug).
 *
 * NOTE ON QUERIES. The order form contains native `<select>` elements, and
 * jsdom loads no stylesheet — so their `<option>` children count as VISIBLE and
 * an unscoped `findAllByRole('option')` resolves immediately, before the picker
 * has painted. Every assertion below therefore waits for the picker's own rows
 * (`.modern-select-option`) and scopes to them.
 */

const GOOD = '0x1111111111111111111111111111111111111111';
const NOFEED = '0x2222222222222222222222222222222222222222';

const UNIVERSE = [
  { symbol: 'BNB', name: 'BNB', native: true, decimals: 18, coingeckoId: 'binancecoin' },
  { symbol: 'USDT', name: 'Tether', address: '0x5555555555555555555555555555555555555555', decimals: 18, coingeckoId: 'tether' },
  { symbol: 'ZZZ', name: 'Zeta Zed', address: GOOD, decimals: 18 },
  { symbol: 'ZZZ', name: 'Zeta Zed (clone)', address: NOFEED, decimals: 18, duplicateSymbol: true }
];

const resolved = vi.hoisted(() => ({ id: 'zeta-zed' }));
const language = vi.hoisted(() => ({ value: 'en' }));
const execution = vi.hoisted(() => ({ cow: vi.fn(), cancel: vi.fn(), state: vi.fn(async () => ({ ok: true, state: 'open' })), signer: vi.fn(() => ({})) }));
vi.mock('../src/lib/cowOrders', async original => ({ ...(await original()), placeCowKeeperOrder: execution.cow, cancelCowKeeperOrder: execution.cancel, fetchCowKeeperState: execution.state }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, opts) => (opts && opts.n != null ? `${key}:${opts.n}` : key),
    i18n: { language: language.value }
  })
}));
/*
 * ONE component type per tag, cached. `motion.div` must be the SAME type on
 * every render — returning a fresh function each time makes React treat the
 * subtree as a new component and remount it, which is a property of the mock
 * (and of the app's real re-render cadence) rather than of framer-motion.
 */
vi.mock('framer-motion', () => {
  const FRAMER_ONLY = new Set([
    'whileTap', 'whileHover', 'whileInView', 'variants', 'initial', 'animate', 'exit',
    'transition', 'layout', 'layoutId', 'drag', 'dragConstraints', 'onAnimationComplete'
  ]);
  const cache = new Map();
  const motion = new Proxy({}, {
    get: (_target, tag) => {
      if (!cache.has(tag)) {
        cache.set(tag, ({ children, ...props }) => {
          const dom = {};
          for (const [k, v] of Object.entries(props)) if (!FRAMER_ONLY.has(k)) dom[k] = v;
          return React.createElement(tag, dom, children);
        });
      }
      return cache.get(tag);
    }
  });
  return { motion, AnimatePresence: ({ children }) => <>{children}</>, useReducedMotion: () => true };
});
vi.mock('../src/store/useSettingsStore', () => ({
  useSettingsStore: Object.assign((fn) => fn({ reduceMotion: true, defaultSlippage: 0.5 }), {
    getState: () => ({ reduceMotion: true })
  })
}));
vi.mock('../src/context/TelegramContext', () => ({ useTelegram: () => ({ haptic: () => {} }) }));
vi.mock('../src/context/WalletContext', () => ({
  useWallet: () => ({ isConnected: true, address: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', chainId: 56, getSigner: execution.signer })
}));
vi.mock('../src/store/useAppStore', () => ({
  useAppStore: Object.assign((fn) => fn({ notify: () => {} }), { getState: () => ({ notify: () => {} }) })
}));
vi.mock('../src/hooks/useHideBalances', () => ({ useHideBalances: () => {} }));
vi.mock('../src/hooks/useMarket', () => ({ usePriceMap: () => ({ map: {} }), useChart: () => ({ data: [] }) }));
vi.mock('../src/lib/stagePush', () => ({ dispatchStageAlert: async () => {} }));
vi.mock('../src/lib/learning', () => ({ loadLearningParams: async () => null, orderTune: () => null }));
vi.mock('../src/lib/dcaExecution', () => ({
  activateDca: () => ({}),
  confirmDcaCancel: () => ({}),
  createDcaRevision: () => ({ order: null }),
  dcaDisplayStatus: (o) => o.status,
  loadDcaReceipts: () => [],
  requestDcaCancel: () => ({})
}));
vi.mock('../src/lib/goalStore', () => ({ loadGoal: () => null }));
vi.mock('../src/components/HistoryPanel', () => ({ default: () => null }));
vi.mock('../src/components/AutopilotPanel', () => ({ default: () => null }));
vi.mock('../src/components/AutopilotGuideSheet', () => ({ default: () => null }));
vi.mock('../src/components/SolanaTokenPicker', () => ({ default: () => null }));
vi.mock('../src/lib/solanaUniverse', async (original) => ({
  ...(await original()),
  loadSolanaUniverse: async () => [],
  getSolanaUniverseSync: () => []
}));
vi.mock('../src/components/AssetIcon', () => ({
  default: ({ chain }) => <i data-chain={String(chain)} />
}));

/* The universe is injected rather than fetched, so the picker can be asserted
   on rows the curated list does not contain. */
vi.mock('../src/lib/tokenLists', () => ({
  getTokensSync: () => UNIVERSE,
  loadTokens: async () => UNIVERSE,
  searchTokens: (list) => list,
  tokenKey: (t) => (t?.native ? 'native' : String(t?.address || '').toLowerCase()),
  findToken: (list, key) =>
    (list || []).find((t) => (t?.native ? 'native' : String(t?.address || '').toLowerCase()) === key)
}));

/* Only the ADDRESS-keyed lookup is stubbed: by symbol it would be wrong, and
   the whole point is that a feed is resolved for a contract or not at all. */
vi.mock('../src/lib/coinId', async (original) => ({
  ...(await original()),
  resolveCoinIds: async (_chainId, tokens) =>
    new Map(
      (tokens || [])
        .filter((t) => String(t.address || '').toLowerCase() === GOOD)
        .map(() => [GOOD, resolved.id])
    )
}));

const Orders = (await import('../src/pages/Orders')).default;

beforeEach(() => {
  localStorage.clear();
  execution.state.mockReset().mockResolvedValue({ ok: true, state: 'open' });
  execution.cancel.mockReset();
});
afterEach(() => { cleanup(); language.value = 'en'; vi.unstubAllGlobals(); execution.cow.mockReset(); execution.signer.mockClear(); });

const mount = () =>
  render(
    <MemoryRouter initialEntries={['/orders']}>
      <Orders />
    </MemoryRouter>
  );

const openLimitSheet = async () => {
  mount();
  fireEvent.click(screen.getByText('orders.newLimit'));
  await screen.findByTestId('ord-chain-select');
};

/** Opens a ModernSelect and returns its rows once they exist. */
const openPicker = async (testId) => {
  const field = screen.getByTestId(testId);
  fireEvent.click(within(field).getByRole('button'));
  await waitFor(() => {
    expect(document.querySelectorAll('.modern-select-option').length).toBeGreaterThan(1);
  });
  return [...document.querySelectorAll('.modern-select-option')];
};

describe('auto orders — networks, tokens and price feeds', () => {
  it('offers every routable network, each with its own icon and token count', async () => {
    await openLimitSheet();
    const options = await openPicker('ord-chain-select');

    expect(options.length).toBeGreaterThanOrEqual(16);
    /* every row carries a mark drawn from the chain id */
    expect(options[0].querySelector('i[data-chain]')).toBeTruthy();
    const text = options.map((o) => o.textContent).join(' ');
    expect(text).toContain('BNB Smart Chain');
    expect(text).toContain('Arbitrum');
    /* and each row says how many tokens it offers, from the shared cache */
    expect(text).toContain('orders.networkCount');
  });

  it('resolves a price feed for a token the curated list never had', async () => {
    await openLimitSheet();
    const options = await openPicker('ord-from-select');

    const zzz = options.find((o) => o.textContent.startsWith('ZZZ'));
    fireEvent.click(zzz);

    await waitFor(() => {
      expect(screen.getByText('orders.pxOk')).toBeTruthy();
    });
    expect(screen.getByTestId('ord-from-select').textContent).toContain('ZZZ');
  });

  it('marks a token with no feed and refuses to create a price-watched order', async () => {
    await openLimitSheet();
    // Keeper limits use explicit amounts/rates, not a CoinGecko price feed.
    fireEvent.click(document.querySelector('[data-exec="watch"]'));
    const options = await openPicker('ord-from-select');

    /* both tickers are offered — hiding one would leave the user hunting for a
       token that is right there on the swap screen — and the pair is named by
       contract, so the clone is distinguishable */
    const clones = options.filter((o) => o.textContent.startsWith('ZZZ'));
    expect(clones).toHaveLength(2);
    fireEvent.click(clones[1]);

    /* the lookup answers "no feed", so the form says so and refuses */
    await waitFor(() => {
      expect(screen.getByText('orders.typeUnorderable')).toBeTruthy();
    });
    expect(screen.getByText('orders.create').closest('button').disabled).toBe(true);

    /*
     * And the answer STICKS to the row: reopening the list shows the one with
     * no feed marked off, so the next person does not have to pick it to find
     * out. Unknown tokens are not marked — the list never claims to know more
     * than it has been told.
     */
    const again = await openPicker('ord-from-select');
    const after = again.filter((o) => o.textContent.startsWith('ZZZ'));
    expect(after[1].getAttribute('aria-disabled')).toBe('true');
    expect(after[0].getAttribute('aria-disabled')).toBeNull();
  });

  it('never focuses a field when a picker opens', async () => {
    await openLimitSheet();
    await openPicker('ord-to-select');
    expect(document.activeElement?.tagName).not.toBe('INPUT');
  });

  it('shows the network on every saved order row', async () => {
    localStorage.setItem(
      'fbt-orders-v1',
      JSON.stringify([
        {
          id: 'o1',
          type: 'limit',
          chainId: 42161,
          fromToken: { symbol: 'ARB', coingeckoId: 'arbitrum' },
          toToken: { symbol: 'USDT', coingeckoId: 'tether' },
          amountIn: '10',
          targetRate: 2,
          direction: 'above',
          priceOf: 'from',
          status: 'active',
          createdAt: Date.now(),
          lastNotifiedAt: 0
        }
      ])
    );
    mount();
    await waitFor(() => {
      expect(document.querySelector('.ord-row')).toBeTruthy();
    });
    const row = document.querySelector('.ord-row');
    /* the row names its network (the chain's short tag) and draws its mark */
    expect(row.textContent).toContain('ARB');
    expect(row.querySelector('i[data-chain="42161"]')).toBeTruthy();
  });

  /*
   * THE SOLANA HANDOFF IS GONE FROM THIS PAGE.
   *
   * Requested: «سفارش سولانا را هم پاک کن — صفحه را شلوغ کرده». It used to sit
   * (open, then behind a fold) between the EVM rail and the user's own live
   * orders — a form for a different network family on a screen that exists to
   * watch price-triggered orders. Solana swaps live on their own screen.
   *
   * The standing disclaimer paragraph went with it («این جمله را پاک کن»):
   * neither the Solana fold/card nor the level-1 honest card may render here.
   */
  it('does not render the Solana handoff or the standing disclaimer', async () => {
    mount();
    /* the page itself rendered (the hero is the stable landmark) */
    await screen.findByTestId('orders-hero');
    expect(screen.queryByTestId('ord-sol-fold')).toBeNull();
    expect(screen.queryByTestId('ord-sol-card')).toBeNull();
    expect(document.body.textContent).not.toContain('orders.solana.title');
    expect(document.body.textContent).not.toContain('orders.level1.honestCard');
    expect(document.body.textContent).not.toContain('orders.manualNotice');
  });

  it('edits a DCA plan in real fields, including a picked network', async () => {
    localStorage.setItem(
      'fbt-orders-v1',
      JSON.stringify([
        {
          id: 'dca1',
          type: 'dca',
          chainId: 56,
          fromToken: { symbol: 'USDT', coingeckoId: 'tether' },
          toToken: { symbol: 'BNB', coingeckoId: 'binancecoin' },
          amountIn: '25',
          interval: 'weekly',
          totalRuns: 8,
          runsDone: 0,
          status: 'active',
          createdAt: Date.now(),
          lastNotifiedAt: 0
        }
      ])
    );
    mount();
    const row = await waitFor(() => {
      const el = document.querySelector('.ord-row');
      if (!el) throw new Error('row not rendered');
      return el;
    });

    /*
     * The old flow was four `window.prompt` dialogs. The spy answers `null`
     * rather than throwing: a throw inside a React event handler would abort
     * the update and the test would be measuring its own mock.
     */
    const prompt = vi.spyOn(window, 'prompt').mockImplementation(() => null);
    fireEvent.click(within(row).getByRole('button', { name: 'orders.edit' }));
    expect(prompt).not.toHaveBeenCalled();
    prompt.mockRestore();

    /* the panel offers the same fields the creation form does */
    const sheet = document.querySelector('.ord-edit');
    expect(sheet).toBeTruthy();
    expect(within(sheet).getByText('orders.editAmountPrompt')).toBeTruthy();

    /* and its network picker works — the row is not allowed to eat its state */
    const chain = screen.getByTestId('ord-edit-chain-select');
    fireEvent.click(within(chain).getByRole('button'));
    await waitFor(() => {
      expect(document.querySelectorAll('.modern-select-option').length).toBeGreaterThanOrEqual(16);
    });
    const arbitrum = [...document.querySelectorAll('.modern-select-option')]
      .find((o) => o.textContent.includes('Arbitrum'));
    fireEvent.click(arbitrum);
    await waitFor(() => {
      expect(screen.getByTestId('ord-edit-chain-select').textContent).toContain('Arbitrum');
    });
  });
});

describe('auto orders beacon motion', () => {
  it('rotates the sweep around the radar viewBox center, not its asymmetric wedge bounds', () => {
    const css = readFileSync('src/styles/orders-hero.css', 'utf8');
    const component = readFileSync('src/components/OrdersHero.jsx', 'utf8');
    const sweep = css.match(/\.ordx-sweep\s*\{[^}]*\}/)?.[0] || '';

    expect(component).toContain('viewBox="0 0 72 72"');
    expect(component).toContain('M36 36 L36 6');
    expect(sweep).toMatch(/transform-box:\s*view-box/);
    expect(sweep).toMatch(/transform-origin:\s*50%\s+50%/);
    expect(sweep).toMatch(/animation:\s*ordx-turn/);
  });

  it('keeps the illustration visible when either motion setting freezes it', () => {
    const css = readFileSync('src/styles/orders-hero.css', 'utf8');
    expect(css).toMatch(/\.ordx-hero\.is-still \.ordx-sweep,[\s\S]*?animation:\s*none;/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.ordx-sweep[\s\S]*?animation:\s*none/);
    expect(css).toMatch(/\.ordx-hero\.is-still \.ordx-sweep \{ transform: rotate\(38deg\); \}/);
  });
});


const configuredKeeper = () => ({
  schema: 'fbt.order-capabilities.v1', mode: 'wallet-signed-conditional-orders', at: Date.now(),
  executionVerified: false, unattendedTradingAuthorized: false, serverHoldsSigningKey: false,
  cow: { configured: true, executionVerified: false, upstreamReachability: 'not-checked', walletSignatureRequired: true, supportedChainIds: [56], platformFeeBps: 70 }
});
const capabilityResponse = () => new Response(JSON.stringify(configuredKeeper()));
async function fillKeeperForm() {
  await openLimitSheet();
  await waitFor(() => expect(screen.getByTestId('keeper-readiness').dataset.state).toBe('configured'));
  fireEvent.change(screen.getByLabelText('orders.amount'), { target: { value: '1' } });
  fireEvent.change(screen.getByLabelText('Minimum received (TO per 1 FROM)'), { target: { value: '2' } });
  const button = screen.getByRole('button', { name: /^(Wrap and place automatic order|Place automatic order)$/ });
  await waitFor(() => expect(button.disabled).toBe(false));
  return button;
}

it('does not request a signer if the fresh click-time check fails', async () => {
  let reads = 0;
  vi.stubGlobal('fetch', vi.fn(async path => String(path).endsWith('/orders/capabilities')
    ? (++reads === 1 ? capabilityResponse() : new Response('{}', { status: 503 }))
    : new Response('{}')));
  const button = await fillKeeperForm();
  expect(execution.signer).not.toHaveBeenCalled();
  fireEvent.click(button);
  await screen.findByText('Current server configuration could not be verified. Check again before signing.');
  expect(reads).toBe(2);
  expect(execution.signer).not.toHaveBeenCalled();
  expect(execution.cow).not.toHaveBeenCalled();
});

it('cancels a pending pre-signature check when the user changes the amount', async () => {
  let reads = 0; let finish;
  vi.stubGlobal('fetch', vi.fn(async path => !String(path).endsWith('/orders/capabilities') ? new Response('{}')
    : (++reads === 1 ? capabilityResponse() : new Promise(resolve => { finish = resolve; }))));
  const button = await fillKeeperForm();
  fireEvent.click(button);
  fireEvent.change(screen.getByLabelText('orders.amount'), { target: { value: '3' } });
  finish(capabilityResponse());
  await screen.findByText('Current server configuration could not be verified. Check again before signing.');
  expect(execution.signer).not.toHaveBeenCalled();
  expect(execution.cow).not.toHaveBeenCalled();
});

it('only calls the mocked order path after explicit action and a fresh successful check', async () => {
  let reads = 0;
  vi.stubGlobal('fetch', vi.fn(async path => {
    if (String(path).endsWith('/orders/capabilities')) { reads++; return capabilityResponse(); }
    return new Response('{}');
  }));
  execution.cow.mockResolvedValue({ ok: false, error: 'RELAY_FAILED' });
  const button = await fillKeeperForm();
  expect(execution.cow).not.toHaveBeenCalled();
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(execution.cow).toHaveBeenCalledTimes(1));
  expect(reads).toBe(2);
  expect(execution.signer).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem('fbt-orders-v1') || '[]').not.toContain('keeper');
});

it('has no create action in the hero and opens setup only from the strategy rail', async () => {
  mount();
  expect(within(screen.getByTestId('orders-hero')).queryByRole('button')).toBeNull();
  expect(screen.queryByTestId('orders-hero-create')).toBeNull();
  fireEvent.click(screen.getByText('orders.newLimit'));
  await screen.findByTestId('ord-chain-select');
  expect(screen.getByTestId('order-setup-progress')).toBeTruthy();
  expect(execution.signer).not.toHaveBeenCalled();
  expect(execution.cow).not.toHaveBeenCalled();
});

it('keeps the draft action disabled until the actual order validator accepts the fields', async () => {
  await openLimitSheet();
  fireEvent.click(document.querySelector('[data-exec="watch"]'));
  await waitFor(() => expect(screen.getByText('orders.pxOk')).toBeTruthy());
  const create = screen.getByRole('button', { name: 'orders.create' });
  expect(create.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('orders.amount'), { target: { value: '1' } });
  const target = screen.getByLabelText(/orders.targetRate/);
  fireEvent.change(target, { target: { value: '2' } });
  await waitFor(() => expect(create.disabled).toBe(false));
  expect(screen.getByTestId('order-setup-progress').querySelector('[aria-current="step"]').dataset.step).toBe('3');
  fireEvent.change(target, { target: { value: '0' } });
  expect(create.disabled).toBe(true);
  expect(screen.getByTestId('order-setup-progress').querySelector('[aria-current="step"]').dataset.step).toBe('2');
  expect(execution.signer).not.toHaveBeenCalled();
});

it('keeps the strategy cards in a rail and opens a selected card only on activation', async () => {
  mount();
  const rail = await screen.findByTestId('order-strategy-rail');
  const cards = rail.querySelectorAll('.ord-new-card');
  expect(cards.length).toBeGreaterThanOrEqual(7);
  cards[0].focus();
  fireEvent.keyDown(cards[0], { key: 'End' });
  expect(document.activeElement).toBe(cards[cards.length - 1]);
  expect(screen.queryByTestId('ord-chain-select')).toBeNull();
  fireEvent.click(cards[0]);
  await screen.findByTestId('ord-chain-select');
  expect(execution.signer).not.toHaveBeenCalled();
});

it('reviews exact keeper minimums and blocks amounts beyond token precision before a signer is requested', async () => {
  vi.stubGlobal('fetch', vi.fn(async path => String(path).endsWith('/orders/capabilities') ? capabilityResponse() : new Response('{}')));
  const place = await fillKeeperForm();
  const review = screen.getByTestId('order-review-summary');
  expect(within(review).getByTestId('order-review-amount').textContent).toContain('1');
  expect(within(review).getByTestId('order-review-rules').open).toBe(false);
  fireEvent.change(screen.getByLabelText('orders.amount'), { target: { value: '0.0000000000000000001' } });
  expect(place.disabled).toBe(true);
  expect(screen.getByTestId('order-input-issue').textContent).toContain('positive amount');
  expect(execution.signer).not.toHaveBeenCalled();
  expect(execution.cow).not.toHaveBeenCalled();
});


const storedOrder = (patch = {}) => ({
  id: 'local-review-1', type: 'limit', status: 'active', chainId: 56, createdAt: Date.now(),
  fromToken: { symbol: 'BNB', native: true, decimals: 18 }, toToken: { symbol: 'USDT', decimals: 18 },
  amountIn: '1', targetRate: 1000, direction: 'above', priceOf: 'from', ...patch
});
const keeperRecord = (patch = {}) => ({ provider: 'cow', chainId: 56, state: 'open',
  uid: `0x${'1'.repeat(64)}${'a'.repeat(40)}${'f'.repeat(8)}`, ...patch });

it('reviews a local cancellation without deleting its history and uses the loaded order rather than a stale closure', async () => {
  saveOrders([storedOrder()]);
  mount();
  fireEvent.click(await screen.findByText('orders.cancel'));
  const sheet = await screen.findByTestId('order-action-review');
  expect(loadOrders()[0].status).toBe('active');
  fireEvent.click(within(sheet).getByText('Confirm cancellation request'));
  await waitFor(() => expect(loadOrders()[0].status).toBe('cancelled'));
  expect(loadOrders()).toHaveLength(1);
  expect(execution.signer).not.toHaveBeenCalled();
});

it('does not offer a local pause for a venue order; cancellation signs once and preserves a pending record', async () => {
  let complete;
  execution.cancel.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
  saveOrders([storedOrder({ execMode: 'keeper', keeper: keeperRecord() })]);
  mount();
  const action = await screen.findByText('Review cancellation');
  expect(screen.queryByText('orders.pause')).toBeNull();
  fireEvent.click(action);
  const confirm = within(screen.getByTestId('order-action-review')).getByText('Confirm cancellation request');
  expect(execution.signer).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  await waitFor(() => expect(execution.cancel).toHaveBeenCalledTimes(1));
  complete({ ok: true });
  await waitFor(() => expect(loadOrders()[0].keeper.state).toBe('cancel_pending'));
  expect(loadOrders()).toHaveLength(1);
  expect(loadOrders()[0].status).toBe('active');
});

it('preserves a venue record and gives a retryable error when cancellation fails', async () => {
  execution.cancel.mockRejectedValue(new Error('offline'));
  saveOrders([storedOrder({ keeper: keeperRecord() })]);
  mount();
  fireEvent.click(await screen.findByText('Review cancellation'));
  fireEvent.click(within(screen.getByTestId('order-action-review')).getByText('Confirm cancellation request'));
  await screen.findByText(/Cancellation could not be confirmed/);
  expect(loadOrders()[0].keeper.state).toBe('open');
  expect(loadOrders()).toHaveLength(1);
});

it('blocks a different owner before requesting a signer', async () => {
  saveOrders([storedOrder({ keeper: keeperRecord({ uid: `0x${'1'.repeat(64)}${'b'.repeat(40)}${'f'.repeat(8)}` }) })]);
  mount();
  fireEvent.click(await screen.findByText('Review cancellation'));
  fireEvent.click(within(screen.getByTestId('order-action-review')).getByText('Confirm cancellation request'));
  await screen.findByText('The connected wallet does not own this order.');
  expect(execution.signer).not.toHaveBeenCalled();
  expect(execution.cancel).not.toHaveBeenCalled();
});

it('does not cancel an order changed in storage during review', async () => {
  const original = storedOrder({ keeper: keeperRecord() });
  saveOrders([original]);
  mount();
  fireEvent.click(await screen.findByText('Review cancellation'));
  saveOrders([{ ...original, status: 'filled', keeper: keeperRecord({ state: 'fulfilled' }) }]);
  fireEvent.click(within(screen.getByTestId('order-action-review')).getByText('Confirm cancellation request'));
  await screen.findByText(/The order changed while this review was open/);
  expect(execution.cancel).not.toHaveBeenCalled();
  expect(loadOrders()[0].status).toBe('filled');
});

it('filters the loaded orders without changing storage or the horizontal catalog', async () => {
  saveOrders([storedOrder(), storedOrder({ id: 'second', status: 'paused', fromToken: { symbol: 'ETH' } })]);
  mount();
  const toolbar = await screen.findByTestId('order-management');
  fireEvent.change(within(toolbar).getByLabelText('Search pair, contract or order ID'), { target: { value: 'no-match' } });
  await screen.findByText(/No orders match these filters/);
  expect(document.querySelectorAll('.ord-row')).toHaveLength(0);
  expect(screen.getByTestId('order-strategy-rail')).toBeTruthy();
  expect(loadOrders()).toHaveLength(2);
  fireEvent.click(within(toolbar).getByText('Clear filters'));
  expect(document.querySelectorAll('.ord-row')).toHaveLength(2);
  expect(screen.getByTestId('order-verification-second').open).toBe(false);
});

it('refreshes failed venue reads on demand without requesting a signer', async () => {
  execution.state.mockResolvedValue({ ok: false, state: 'unknown' });
  saveOrders([storedOrder({ keeper: keeperRecord() })]);
  mount();
  await screen.findByText(/The latest venue check failed/);
  expect(loadOrders()[0].status).toBe('active');
  execution.state.mockResolvedValue({ ok: true, state: 'fulfilled' });
  fireEvent.click(await screen.findByText('Check venue status'));
  await waitFor(() => expect(loadOrders()[0].status).toBe('filled'));
  expect(execution.signer).not.toHaveBeenCalled();
});

it('puts safe focus in the cancellation review, traps Tab, and restores focus on dismissal', async () => {
  saveOrders([storedOrder()]);
  mount();
  const launch = await screen.findByText('orders.cancel');
  launch.focus();
  fireEvent.click(launch);
  const sheet = screen.getByTestId('order-action-review');
  const keep = within(sheet).getByText('Keep order');
  expect(document.activeElement).toBe(keep);
  fireEvent.keyDown(document, { key: 'Tab' });
  expect(document.activeElement).toBe(within(sheet).getByTestId('order-action-review-close'));
  fireEvent.click(keep);
  await waitFor(() => expect(screen.queryByTestId('order-action-review')).toBeNull());
  expect(document.activeElement).toBe(launch);
  expect(loadOrders()[0].status).toBe('active');
});

it('lets a paused DCA draft be cancelled without activating it or asking for a signer', async () => {
  saveOrders([storedOrder({ type: 'dca', status: 'paused', interval: 'weekly', totalRuns: 4 })]);
  mount();
  fireEvent.click(await screen.findByText('Review cancellation'));
  fireEvent.click(within(screen.getByTestId('order-action-review')).getByText('Confirm cancellation request'));
  await waitFor(() => expect(loadOrders()[0].status).toBe('cancelled'));
  expect(execution.signer).not.toHaveBeenCalled();
});

it('does not let an older in-flight venue read overwrite a newly submitted cancellation', async () => {
  let finishRead;
  execution.state.mockImplementation(() => new Promise(resolve => { finishRead = resolve; }));
  execution.cancel.mockResolvedValue({ ok: true });
  saveOrders([storedOrder({ keeper: keeperRecord() })]);
  mount();
  fireEvent.click(await screen.findByText('Review cancellation'));
  await waitFor(() => expect(execution.state).toHaveBeenCalledOnce());
  fireEvent.click(within(screen.getByTestId('order-action-review')).getByText('Confirm cancellation request'));
  await waitFor(() => expect(loadOrders()[0].keeper.state).toBe('cancel_pending'));
  finishRead({ ok: true, state: 'open' });
  await waitFor(() => expect(screen.queryByText('Checking venues…')).toBeNull());
  expect(loadOrders()[0].keeper.state).toBe('cancel_pending');
});

it('merges record counts and management into one panel, with analysis closed and no duplicate stats box', async () => {
  saveOrders([storedOrder(), storedOrder({ id: 'draft-2', type: 'dca', status: 'paused' })]);
  mount();
  const panel = await screen.findByTestId('order-management');
  expect(screen.getAllByTestId('order-management')).toHaveLength(1);
  expect(screen.queryByTestId('order-stats')).toBeNull();
  expect(within(panel).getByText('Order overview')).toBeTruthy();
  expect(within(panel).getByRole('group', { name: 'Local status' }).querySelectorAll('button')).toHaveLength(4);
  expect(screen.getByTestId('order-control-insights').open).toBe(false);
  expect(panel.querySelector('.ord-control-info').open).toBe(false);
});

it('uses the count tiles as status filters while preserving counts for the other statuses', async () => {
  saveOrders([storedOrder(), storedOrder({ id: 'draft-2', type: 'dca', status: 'paused' }), storedOrder({ id: 'old-3', status: 'cancelled' })]);
  mount();
  const panel = await screen.findByTestId('order-management');
  const statuses = within(panel).getByRole('group', { name: 'Local status' });
  const active = within(statuses).getByRole('button', { name: 'Active 1' });
  fireEvent.click(active);
  expect(document.querySelectorAll('.ord-row')).toHaveLength(1);
  expect(active.getAttribute('aria-pressed')).toBe('true');
  expect(within(statuses).getByRole('button', { name: 'Paused 1' })).toBeTruthy();
  fireEvent.click(within(statuses).getByRole('button', { name: 'Paused 1' }));
  expect(screen.getByTestId('order-verification-draft-2')).toBeTruthy();
  expect(screen.queryByTestId('order-verification-local-review-1')).toBeNull();
  expect(loadOrders()).toHaveLength(3);
});

it('offers icon-based filter options with keyboard navigation, no search keyboard, and focus restoration', async () => {
  saveOrders([storedOrder(), storedOrder({ id: 'draft-2', type: 'dca', status: 'paused' })]);
  mount();
  const picker = await screen.findByTestId('order-filter-type');
  const trigger = within(picker).getByRole('button', { name: 'Strategy' });
  fireEvent.click(trigger);
  const list = await screen.findByRole('listbox', { name: 'Strategy' });
  const options = within(list).getAllByRole('option');
  expect(options).toHaveLength(8);
  expect(options.every(option => option.querySelector('[data-order-icon]'))).toBe(true);
  expect(document.activeElement).toBe(options[0]);
  expect(list.closest('[role="dialog"]').querySelector('input')).toBeNull();
  fireEvent.keyDown(options[0], { key: 'End' });
  expect(document.activeElement).toBe(options[7]);
  fireEvent.keyDown(options[7], { key: 'Home' });
  expect(document.activeElement).toBe(options[0]);
  fireEvent.click(options.find(option => option.textContent === 'orders.type.dca'));
  await waitFor(() => expect(screen.queryByRole('listbox', { name: 'Strategy' })).toBeNull());
  expect(document.activeElement).toBe(trigger);
  expect(document.querySelectorAll('.ord-row')).toHaveLength(1);
  expect(screen.getByTestId('order-verification-draft-2')).toBeTruthy();
  expect(execution.signer).not.toHaveBeenCalled();
});

it('filters by network with network icons and resets all filters together', async () => {
  saveOrders([storedOrder(), storedOrder({ id: 'on-base', chainId: 8453 })]);
  mount();
  const trigger = within(await screen.findByTestId('order-filter-network')).getByRole('button', { name: 'Network' });
  fireEvent.click(trigger);
  const list = await screen.findByRole('listbox', { name: 'Network' });
  const base = within(list).getByRole('option', { name: 'Base' });
  expect(base.querySelector('[data-chain="8453"]')).toBeTruthy();
  fireEvent.click(base);
  await waitFor(() => expect(document.querySelectorAll('.ord-row')).toHaveLength(1));
  expect(screen.getByTestId('order-verification-on-base')).toBeTruthy();
  fireEvent.click(screen.getByText('Clear filters'));
  expect(document.querySelectorAll('.ord-row')).toHaveLength(2);
  expect(loadOrders()).toHaveLength(2);
});

it('separates venue fills from Swap handoffs and scopes insights to creation date and current filters', async () => {
  saveOrders([
    storedOrder({ id: 'handoff', status: 'filled', createdAt: Date.now() - 60 * 86400000 }),
    storedOrder({ id: 'venue', status: 'filled', keeper: keeperRecord({ state: 'fulfilled' }) }),
    storedOrder({ id: 'draft', type: 'dca', status: 'paused' })
  ]);
  mount();
  const insight = await screen.findByTestId('order-control-insights');
  fireEvent.click(within(insight).getByText('Record insights'));
  expect(screen.getByTestId('order-insight-venueFilled').textContent).toBe('1');
  expect(screen.getByTestId('order-insight-handoffs').textContent).toBe('1');
  fireEvent.click(within(insight).getByRole('button', { name: '30 days' }));
  expect(screen.getByTestId('order-insight-handoffs').textContent).toBe('0');
  expect(screen.getByTestId('order-insight-venueFilled').textContent).toBe('1');
  expect(document.querySelectorAll('.ord-row')).toHaveLength(3); // Time window is only for insights.
  fireEvent.change(screen.getByLabelText('Search pair, contract or order ID'), { target: { value: 'draft' } });
  expect(screen.getByTestId('order-insight-venueFilled').textContent).toBe('0');
  expect(execution.signer).not.toHaveBeenCalled();
});


it('renders the merged center and closed disclosures in Persian without a hero create action', async () => {
  language.value = 'fa-IR';
  saveOrders([storedOrder()]);
  mount();
  const panel = await screen.findByTestId('order-management');
  expect(within(panel).getByText('مدیریت و آمار سفارش‌ها')).toBeTruthy();
  expect(within(panel).getByRole('group', { name: 'وضعیت محلی' })).toBeTruthy();
  expect(within(panel).getByRole('button', { name: 'راهبرد' })).toBeTruthy();
  expect(within(panel).getByRole('button', { name: 'شبکه' })).toBeTruthy();
  expect(screen.getByTestId('order-control-insights').open).toBe(false);
  expect(within(screen.getByTestId('orders-hero')).queryByRole('button')).toBeNull();
  expect(screen.getByText('تأیید کیف پول · بدون تضمین اجرا')).toBeTruthy();
});

it('keeps an icon filter keyboard-contained and restores the trigger on Escape without changing orders', async () => {
  saveOrders([storedOrder()]);
  mount();
  const trigger = within(await screen.findByTestId('order-filter-mode')).getByRole('button', { name: 'Execution' });
  trigger.focus();
  fireEvent.click(trigger);
  const list = await screen.findByRole('listbox', { name: 'Execution' });
  const options = within(list).getAllByRole('option');
  fireEvent.keyDown(options[0], { key: 'End' });
  expect(document.activeElement).toBe(options[options.length - 1]);
  fireEvent.keyDown(document.activeElement, { key: 'Tab' });
  expect(document.activeElement).toBe(list.closest('[role="dialog"]').querySelector('.sheet-close'));
  fireEvent.keyDown(document.activeElement, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('listbox', { name: 'Execution' })).toBeNull());
  expect(document.activeElement).toBe(trigger);
  expect(loadOrders()[0].status).toBe('active');
  expect(execution.signer).not.toHaveBeenCalled();
});


it('keeps the entire management box closed initially and preserves filters across collapse/reopen', async () => {
  saveOrders([storedOrder()]);
  mount();
  const box = await screen.findByTestId('order-management');
  expect(box.tagName).toBe('DETAILS');
  expect(box.open).toBe(false);
  const toggle = box.querySelector(':scope > summary');
  fireEvent.click(toggle);
  expect(box.open).toBe(true);
  fireEvent.change(within(box).getByLabelText('Search pair, contract or order ID'), { target: { value: 'no-match' } });
  expect(document.querySelectorAll('.ord-row')).toHaveLength(0);
  fireEvent.click(toggle);
  expect(box.open).toBe(false);
  fireEvent.click(toggle);
  expect(within(box).getByLabelText('Search pair, contract or order ID').value).toBe('no-match');
  expect(screen.getByTestId('order-control-insights').open).toBe(false);
  expect(loadOrders()).toHaveLength(1);
  expect(execution.signer).not.toHaveBeenCalled();
});
