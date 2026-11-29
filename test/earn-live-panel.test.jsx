// @vitest-environment jsdom
/**
 * EARN — THE LIVE BOARD HAS TO SURVIVE THE PAYLOAD, NOT JUST THE HAPPY PATH
 * ============================================================================
 * The unit suite (`earn-opportunities.test.js`) proves the view model refuses to
 * invent numbers. This one mounts the panel and proves the *screen* does not
 * undo that: an empty feed renders the honest sentence instead of an empty card,
 * a stale feed says so on every row, the split that the feed did not break down
 * reads as unknown rather than 100%, flipping the order actually reorders the
 * list, and the projector recomputes instead of freezing the first answer.
 *
 * These are the four ways this panel would fail in production while every unit
 * test stayed green — which is exactly the shape of bug that shipped as
 * «لایو نیست» earlier in this project.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import en from '../src/i18n/locales/en.json';

const get = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
const tFor = (key, opts = {}) => {
  const v = get(en, key);
  if (v == null) return opts.defaultValue ?? key;
  return String(v).replace(/\{\{(\w+)\}\}/g, (_, k) => String(opts[k] ?? ''));
};

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: tFor, i18n: { language: 'en', resolvedLanguage: 'en', dir: () => 'ltr', changeLanguage: () => {} } })
}));

const MOTION_STUBS = new Map();
vi.mock('framer-motion', () => ({
  motion: new Proxy({}, {
    get: (_, tag) => {
      const T = String(tag);
      if (!MOTION_STUBS.has(T)) {
        MOTION_STUBS.set(T, ({ children, ...p }) => {
          const clean = Object.fromEntries(Object.entries(p).filter(([k]) => !['initial', 'animate', 'exit', 'transition', 'whileTap', 'whileHover', 'layout', 'layoutId', 'variants'].includes(k)));
          return <T {...clean}>{children}</T>;
        });
      }
      return MOTION_STUBS.get(T);
    }
  }),
  AnimatePresence: ({ children }) => <>{children}</>,
  useReducedMotion: () => true
}));

vi.mock('../src/context/TelegramContext', () => ({ useTelegram: () => ({ haptic: () => {} }) }));

const feed = vi.hoisted(() => ({ value: { data: null, error: null, loading: false, refreshing: false, refresh: () => {} } }));
vi.mock('../src/hooks/useFarmYields', () => ({ useFarmYields: () => feed.value }));

const { default: EarnLivePanel } = await import('../src/components/earn/EarnLivePanel.jsx');

const pool = (over = {}) => ({
  id: over.id ?? 'pool-1',
  chain: 'Base',
  project: 'aave-v3',
  symbol: 'USDC',
  exposure: 'single',
  ilRisk: false,
  stablecoin: true,
  apy: 5.2,
  apyBase: 4.8,
  apyReward: 0.4,
  apyMean30d: 5,
  tvlUsd: 80_000_000,
  ...over
});

const live = (pools, over = {}) => ({
  data: { pools, venues: [], at: Date.now() - 60_000, freshness: 'LIVE', ...over },
  error: null,
  loading: false,
  refreshing: false,
  refresh: () => {}
});

const mount = () => render(<MemoryRouter><EarnLivePanel /></MemoryRouter>);

beforeEach(() => { feed.value = live([pool()]); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

/* The row's own texts, scoped to the list so the projector header (which also
   prints the symbol and the rate) cannot satisfy — or break — these queries. */
const list = () => screen.getByTestId('earn-live-list');
const rowText = () => within(list()).getAllByRole('listitem').map((li) => li.textContent);

describe('the board renders what the feed measured', () => {
  it('shows the symbol, the chain and the measured rate', () => {
    mount();
    const [row] = rowText();
    expect(row).toContain('USDC');
    expect(row).toContain('Base');
    /* 5.20% — the value from the fixture, not a constant in the component. */
    expect(row).toContain('5.20%');
  });

  it('says "unavailable" when there is no feed at all, not an empty box', () => {
    feed.value = { data: null, error: new Error('down'), loading: false, refreshing: false, refresh: () => {} };
    mount();
    expect(screen.getAllByText(en.earn.live.unavailable)).toHaveLength(1);
    expect(screen.queryByText('USDC')).toBeNull();
    /* The safety-filter sentence would be a lie here: nothing ran a filter. */
    expect(screen.queryByText(en.earn.live.empty)).toBeNull();
  });

  it('says "no opportunity passed" when the feed answered with nothing usable', () => {
    feed.value = live([]);
    mount();
    expect(screen.getByText(en.earn.live.empty)).toBeTruthy();
  });

  it('marks a stale snapshot as stale instead of as current', () => {
    feed.value = live([pool()], { freshness: 'STALE', at: Date.now() - 3 * 60 * 60_000 });
    mount();
    /* The banner and the row both carry it, because a row can outlive a scroll. */
    expect(screen.getByText(new RegExp(`^${en.earn.live.stale} · 3 h ago$`))).toBeTruthy();
    expect(within(list()).getByText(en.earn.live.stale)).toBeTruthy();
  });

  it('renders an unknown real/emission split as unknown', () => {
    feed.value = live([pool({ apyBase: null, apyReward: null })]);
    mount();
    expect(screen.getByText(en.earn.live.splitUnknown)).toBeTruthy();
  });

  it('renders the split when the feed provides one', () => {
    mount();
    expect(screen.getByText('92% real yield')).toBeTruthy();
  });
});

describe('the ranking control actually ranks', () => {
  /*
   * The "hot" row is shaped like the thing this screen exists to demote: a huge
   * headline that is almost entirely emissions (2% of 180% is real) and eight
   * times its own 30-day mean. The audited score already punishes both — base
   * yield is what it rewards — so trust order puts the boring 6% pool first and
   * only the explicit "rate first" control surfaces the 180%.
   */
  const deep = pool({ id: 'deep', symbol: 'USDC', apy: 6, apyBase: 5.8, apyMean30d: 6, tvlUsd: 120_000_000 });
  const hot = pool({ id: 'hot', symbol: 'USDT', project: 'uniswap-v3', apy: 180, apyBase: 2, apyMean30d: 4, tvlUsd: 60_000_000, imm: true });

  it('starts on trust, and flipping to rate reorders the list', () => {
    feed.value = live([hot, deep]);
    mount();
    const firstSymbol = () => rowText()[0];
    expect(firstSymbol()).toContain('USDC');
    expect(firstSymbol()).toContain('6.00%');
    fireEvent.click(screen.getByText(en.earn.live.sort.rate));
    expect(firstSymbol()).toContain('USDT');
    expect(firstSymbol()).toContain('180.00%');
    /* …and trust order puts the deep, fully-real pool back on top. */
    fireEvent.click(screen.getByText(en.earn.live.sort.trust));
    expect(firstSymbol()).toContain('USDC');
  });

  it('explains the rank with the four scored parts and a total', () => {
    mount();
    expect(screen.getByText(en.earn.live.why)).toBeTruthy();
    expect(screen.getByText(/\/100$/)).toBeTruthy();
    expect(screen.getByText(en.earn.live.trust.baseYield)).toBeTruthy();
    expect(screen.getByText(en.earn.live.trust.stability)).toBeTruthy();
  });
});

describe('the projector follows the input', () => {
  const profitCell = () => screen.getByText(en.earn.project.profit).parentElement.querySelector('strong').textContent;

  it('recomputes when the amount changes', () => {
    mount();
    const input = screen.getByLabelText(en.earn.project.amount);
    const first = profitCell();
    fireEvent.change(input, { target: { value: '2000' } });
    expect(profitCell()).not.toBe(first);
    expect(input.value).toBe('2000');
  });

  it('recomputes when the horizon changes, from one rate', () => {
    mount();
    const thirty = profitCell();
    fireEvent.click(screen.getByText('90 d'));
    expect(profitCell()).not.toBe(thirty);
    /* The rate printed next to the projector is still the feed's 5.20%. */
    expect(screen.getAllByText(/5\.20%/, { exact: false }).length).toBeGreaterThanOrEqual(2);
  });

  it('prints the caveat, because the number is an illustration', () => {
    mount();
    expect(screen.getByText(en.earn.project.caveat)).toBeTruthy();
  });
});
