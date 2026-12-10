import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import PageTransition, { riseIn, stagger } from '../components/PageTransition';
import lazyRetry from '../lib/lazyRetry';

/*
 * ─── THE PERP VENUE SECTION LOADS AS ITS OWN CHUNK ───────────────────────────
 * It pulls in two venue modules (dYdX and Ostium) that the rest of this page
 * has no use for, and the first-paint budget is a measured ratchet rather than
 * a guideline. Loaded through lazyRetry like every other non-essential surface,
 * so a failed fetch retries instead of poisoning the module map for the
 * lifetime of the document.
 */
const PerpAutoOrders = lazyRetry(() =>
  /*
   * THE FLAG IS INSIDE THE IMPORT, NOT AROUND THE COMPONENT.
   *
   * `lazy(() => import('…'))` is a static dependency: Rollup emits the chunk
   * whether or not a caller ever renders it. Wrapping <PerpAutoOrders/> in
   * `{PERP_TERMINAL_ENABLED && …}` therefore hid the CARD but kept shipping
   * the perp-venue bundle — the store-safe build check caught exactly that,
   * still finding PerpAutoOrders-*.js in a build with speculation disabled.
   *
   * With the flag guarding the dynamic import itself, the constant folds to
   * false in a store build and Rollup drops the module (and the dYdX/Ostium
   * SDK surface behind it) entirely. In a full build nothing changes.
   */
  PERP_TERMINAL_ENABLED
    ? import('../components/orders/PerpAutoOrders.jsx')
    : Promise.resolve({ default: () => null })
);
import Sheet from '../components/Sheet';
import { useWallet } from '../context/WalletContext';
import { useTelegram } from '../context/TelegramContext';
import { useAppStore } from '../store/useAppStore';
import { usePriceMap } from '../hooks/useMarket';
import { EVM_CHAINS, EVM_CHAIN_ORDER, FEE_BPS, TOKENS } from '../lib/chains';
import { COW_WRAPPED_NATIVE, cancelCowKeeperOrder, cowSupports, placeCowKeeperOrder } from '../lib/cowOrders';
import { cancelSolanaKeeperOrder, createSolanaKeeperOrder } from '../lib/solanaOrders';
import { keeperCopyFor } from '../lib/keeperCopy';
import { useKeeperReadiness } from '../hooks/useKeeperReadiness';
import { readKeeperReadiness, canUseKeeperReadiness } from '../lib/keeperReadiness';
import KeeperReadiness from '../components/orders/KeeperReadiness';
import { SOLANA_BASE_TOKENS, getSolanaUniverseSync, loadSolanaUniverse } from '../lib/solanaUniverse';
import { findAsset } from '../lib/solanaAssets';
import { findToken, getTokensSync, loadTokens, tokenKey } from '../lib/tokenLists';
import { isOrderable, resolveCoinIds, withCoinId } from '../lib/coinId';
import ModernSelect from '../components/ModernSelect';
import AssetIcon from '../components/AssetIcon';
import TokenIcon from '../lib/tokenIcon';
import '../styles/wallet-modern.css';
import '../styles/orders-modern.css';
import { fmtQty } from '../lib/format';
import {
  DCA_INTERVALS,
  LADDER_MAX_STEPS,
  LADDER_MIN_STEPS,
  LIMIT_EXPIRY_OPTIONS,
  REBALANCE_MAX_DRIFT,
  REBALANCE_MIN_DRIFT,
  TRAIL_MAX_PCT,
  TRAIL_MIN_PCT,
  TWAP_MAX_SLICES,
  TWAP_MAX_WINDOW_MIN,
  TWAP_MIN_SLICES,
  TWAP_MIN_WINDOW_MIN,
  WATCHED_TYPES,
  addOrder,
  applyKeeperState,
  advanceOrder,
  computeMinAmountOut,
  createOrder,
  validateOrder,
  createQuoteGate,
  evaluateForNotification,
  evaluateLimitWithQuote,
  evaluateOrder,
  expireStale,
  fillFromReadyQuote,
  loadOrders,
  orderNotionalUsd,
  pauseOrder,
  pingWatchTick,
  readyQuoteFields,
  removeOrder,
  resumeOrder,
  ladderPortion,
  ladderRungs,
  saveOrders,
  shouldNotify,
  syncWatches,
  updateOrder
} from '../lib/orders';
import { dispatchStageAlert } from '../lib/stagePush';
import { buildOrderSwapParams, findActiveOrderById } from '../lib/orderHandoff';
import { getQuote } from '../lib/swap';
import OrderStats from '../components/OrderStats';
import { activateDca, confirmDcaCancel, createDcaRevision, dcaDisplayStatus, loadDcaReceipts, requestDcaCancel } from '../lib/dcaExecution';
import { loadGoal } from '../lib/goalStore';
import { IconChevronLeft, IconClock, IconPools, IconShield, IconTrend } from '../components/Icons';
import SegIndicator from '../components/SegIndicator';
import { useHideBalances } from '../hooks/useHideBalances';
import { useChart } from '../hooks/useMarket';
import HistoryPanel from '../components/HistoryPanel';
import { adviseOrder } from '../lib/orderAdvisor';
import { loadLearningParams, orderTune } from '../lib/learning';
import AutopilotPanel from '../components/AutopilotPanel';
import AutopilotGuideSheet from '../components/AutopilotGuideSheet';
import OrdersHero from '../components/OrdersHero';
import OrderSetupProgress from '../components/orders/OrderSetupProgress';
import StrategyRail from '../components/orders/StrategyRail';
import OrderReviewSummary from '../components/orders/OrderReviewSummary';
import { orderExperienceCopy } from '../i18n/orderExperienceCopy.js';
import { keeperInputReview } from '../lib/orderInputReview.js';
import { useKeeperOrderMonitor } from '../hooks/useKeeperOrderMonitor.js';
import { cancellationWalletError, keeperIdentity, keeperUnresolved, matchesOrderFilters } from '../lib/orderWorkspace.js';
import { orderManagementCopy } from '../i18n/orderManagementCopy.js';
import { OrderManagementToolbar, OrderVerificationDetails } from '../components/orders/OrderManagement.jsx';
import OrderActionReview from '../components/orders/OrderActionReview.jsx';
import '../styles/orders-hero.css';
import { PERP_TERMINAL_ENABLED } from '../lib/features.js';

/**
 * ORDERS — limit orders and DCA plans.
 *
 * See lib/orders.js for why these are *alerts that pre-fill a swap* rather
 * than automatic fills: the server holds no key and never will, so nothing
 * can sign on the user's behalf. The screen says this in plain language
 * instead of letting someone believe they have a position they do not have.
 *
 * Every filled order is a swap that would not otherwise have happened, which
 * is the point: it earns the platform fee on trades the user had already
 * decided to make but would have forgotten.
 */
/**
 * The network rows for EVERY picker on this screen, built in one place.
 *
 * Two pickers need the same list — the order form and the DCA revision panel —
 * and a second copy of the row shape is a second place for the marks, the
 * counts and the short tags to drift apart.
 */
/*
 * Solana has no EVM chain id. A keeper order still needs an integer id to pass
 * order validation, and 101 is the id the Solana mainnet is registered under in
 * the cross-chain registries. It never collides with an EVM network.
 */
const SOLANA_CHAIN_ID = 101;
const isNativeTok = (tk) => Boolean(tk?.native) || !tk?.address;

/** The on-chain state of a keeper order, in the sheet's language. */
function keeperStateText(state, kc) {
  return ({ open: kc.stateOpen, fulfilled: kc.stateFilled, cancelled: kc.stateCancelled, expired: kc.stateExpired, not_open: kc.stateNotOpen })[state] ?? null;
}

/** The Solana token list in the shape the sheet already uses for EVM tokens. */
function solanaTokenList() {
  const rows = getSolanaUniverseSync();
  const list = Array.isArray(rows) && rows.length ? rows : SOLANA_BASE_TOKENS;
  return list
    .map((tk) => {
      const mint = tk.mint ?? tk.address;
      return {
        ...tk,
        address: mint,
        chainId: 'solana',
        native: false,
        decimalsVerified: true,
        decimals: Number(tk.decimals),
        coingeckoId: findAsset(mint)?.coingeckoId ?? null
      };
    })
    .filter((tk) => tk.address && Number.isInteger(tk.decimals) && tk.decimals >= 0);
}

const chainOptionsFrom = (counts, t) =>
  EVM_CHAIN_ORDER
    .map((id) => {
      const c = EVM_CHAINS[id];
      if (!c) return null;
      const n = counts?.[id];
      return {
        value: String(id),
        label: c.name,
        sublabel: Number.isFinite(n) && n > 0 ? `${c.short} · ${t('orders.networkCount', { n })}` : c.short,
        chain: id
      };
    })
    .filter(Boolean);

/**
 * One live quotation for a watched order, in the shape evaluateForNotification
 * expects. Failures come back as { error } and are never treated as ready.
 * The Swap screen remains the only place a transaction is built.
 */
async function fetchOrderQuote(order) {
  const q = await getQuote({
    provider: null,
    chainId: order.chainId,
    fromToken: order.fromToken,
    toToken: order.toToken,
    amountIn: order.amountIn
  });
  if (!q || q.error || !Number.isFinite(Number(q.amountOut))) {
    return { error: q?.error || 'NO_QUOTE' };
  }
  return {
    amountOut: Number(q.amountOut),
    selectedSolver: q.selectedSolver ?? null
  };
}

export default function Orders() {
  // Subscribe so the figures re-render the moment the switch moves;
  // the masking itself lives in the formatters.
  useHideBalances();
  /* `i18n` as well as `t`: the perp venue section keeps its copy in a module
     (src/lib/perpAutoCopy.js) rather than in the twelve locale files, so it
     needs the active language rather than a translated string. */
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const wallet = useWallet();
  const { haptic } = useTelegram();
  const notify = useAppStore((s) => s.notify);
  const { map: prices } = usePriceMap(100);

  const [orders, setOrders] = useState([]);
  const [ordersLoaded, setOrdersLoaded] = useState(false);
  const autoExecuteHandled = useRef(false);
  const [sheet, setSheet] = useState(null); // 'limit' | 'dca' | null
  /*
   * THE GUIDE SHEET, CLOSED BY DEFAULT.
   *
   * Requested as «یک پاپ‌آپ پایین صفحه که پیش‌فرض بسته باشد». `false` here is
   * the whole feature: nothing about the autopilot is on screen until somebody
   * asks for it, and the component is not even mounted until then.
   */
  const [guideOpen, setGuideOpen] = useState(false);
  const [cancelReview, setCancelReview] = useState(null);
  const [actionReview, setActionReview] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);
  const actionLock = useRef(false);
  const [filters, setFilters] = useState({ query: '', type: 'all', mode: 'all', status: 'all' });
  const management = orderManagementCopy(i18n?.language);
  const acceptKeeperSnapshot = useCallback((snapshot) => {
    let changed = false;
    const latest = loadOrders().map(order => {
      const check = snapshot[order.id];
      if (!check?.state || check.error || check.identity !== keeperIdentity(order) || !keeperUnresolved(order)
        || check.attemptedAt <= (order.keeper.cancelRequestedAt || 0)) return order;
      const next = applyKeeperState(order, check.state, check.checkedAt);
      const keeper = { ...next.keeper, state: check.state };
      if (keeper.state === order.keeper.state && next.status === order.status) return order;
      changed = true;
      return { ...next, keeper };
    });
    if (changed) { saveOrders(latest); setOrders(latest); }
  }, []);
  const monitor = useKeeperOrderMonitor(orders, acceptKeeperSnapshot);
  /* The DCA revision draft being edited, if any. `null` means no row is open. */
  const [editDraft, setEditDraft] = useState(null);

  useEffect(() => {
    // Mark stale limit orders on open so the list explains why one stopped,
    // rather than silently dropping it.
    const fresh = expireStale(loadOrders());
    saveOrders(fresh);
    setOrders(fresh);
    setOrdersLoaded(true);
  }, []);

  // Expire local watch plans while this page is open too. Venue status comes only from venue reads.
  useEffect(() => {
    const checkExpiry = () => {
      if (document.visibilityState === 'hidden') return;
      const latest = loadOrders();
      const next = expireStale(latest);
      if (next.some((order, index) => order !== latest[index])) { saveOrders(next); setOrders(next); }
    };
    const timer = setInterval(checkExpiry, 30000);
    document.addEventListener('visibilitychange', checkExpiry);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', checkExpiry); };
  }, []);

  const chain = EVM_CHAINS[wallet.chainId] ?? EVM_CHAINS[56];
  const chainTokens = TOKENS[chain.id] ?? [];

  /*
   * Network rows, with their token counts. The counts are read after paint:
   * `getTokensSync` parses cached lists out of localStorage, and doing that for
   * sixteen chains while the screen is first rendering would put the parse on
   * the frame the user is waiting for.
   */
  const [chainCounts, setChainCounts] = useState({});
  useEffect(() => {
    const id = setTimeout(() => {
      const counts = {};
      for (const cid of EVM_CHAIN_ORDER) counts[cid] = (getTokensSync(cid) ?? []).length;
      setChainCounts(counts);
    }, 0);
    return () => clearTimeout(id);
  }, []);
  const chainOptions = useMemo(() => chainOptionsFrom(chainCounts, t), [chainCounts, t]);

  /*
   * History for the guide sheet — and ONLY while it is open.
   *
   * The sheet prints real measurements (how often a level held, the typical
   * daily move, the worst fall), so it needs the same 90-day series the order
   * form measures. Passing `null` when the sheet is closed makes `useChart`
   * resolve to an empty array without a request, which is why the default
   * closed state costs nothing at all.
   *
   * The pair is the same default the form picks: the first two tokens of the
   * connected chain. The sheet names the pair next to the numbers, so nobody
   * reads a BTC measurement as if it described the coin they meant.
   */
  const guideFrom = chainTokens[0] ?? null;
  const guideTo = chainTokens[1] ?? chainTokens[0] ?? null;
  const { data: guideSeries } = useChart(guideOpen ? guideFrom?.coingeckoId ?? null : null, 90);
  const guidePrices = useMemo(
    () => (guideSeries ?? []).map((d) => d.p).filter((p) => Number.isFinite(p) && p > 0),
    [guideSeries]
  );

  /**
   * Current rate of fromToken priced in toToken.
   *
   * Both legs come from the same price map, so a missing price on either side
   * yields null — and `evaluateOrder` treats null as "unknown", never as
   * "condition met". Firing an order on a guessed price is the worst thing
   * this screen could do.
   */
  const rateFor = useCallback(
    (order) => {
      const a = prices?.[order.fromToken.coingeckoId]?.price;
      const b = prices?.[order.toToken.coingeckoId]?.price;
      if (!Number.isFinite(a) || !Number.isFinite(b) || b <= 0) return null;
      return a / b;
    },
    [prices]
  );

  /*
   * LEVEL 2 — notify only on a REAL quotation.
   *
   * The price tick still decides readiness for the screen and still persists
   * the trailing high-water mark, synchronously, exactly as before. What changed
   * is the notification: for limit, trailing and bracket orders the user is told
   * only when a live quotation meets their floor (see evaluateForNotification).
   *
   * The quotation request is async and throttled. The gate allows one request
   * per order at a time, and waits QUOTE_RECHECK_MS between checks, so a price
   * that stays on target does not turn into a request on every tick.
   */
  const quoteGate = useRef(null);
  if (quoteGate.current === null) quoteGate.current = createQuoteGate();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const checkOrderAndNotify = useCallback(
    async (order, rate) => {
      const outcome = await evaluateForNotification(order, rate, fetchOrderQuote, Date.now());
      if (!outcome.notify) return;
      const now = Date.now();
      dispatchStageAlert({
        stage: 'ready',
        kind: 'order',
        base: order.fromToken.symbol,
        quote: order.toToken.symbol,
        rate: outcome.rate ?? order.targetRate,
        id: order.id,
        haptic,
        minAmountOut: outcome.minAmountOut,
        quoteOut: outcome.quoteOut
      }).catch(() => {});
      /*
       * Remember the quotation this ready state was judged on. The hand-off to
       * Swap records it as the fill details; it is never presented as a receipt.
       */
      updateOrder(order.id, { lastNotifiedAt: now, ...readyQuoteFields(outcome, now) });
      if (mounted.current) setOrders(loadOrders());
    },
    [haptic]
  );

  useEffect(() => {
    if (!orders.length) return;
    const now = Date.now();
    let changed = false;
    const next = orders.map((o) => {
      if (o.status !== 'active') return o;
      const res = evaluateOrder(o, rateFor(o), now);

      /*
       * PERSIST THE TRAILING HIGH-WATER MARK.
       *
       * evaluateOrder is pure and returns the new peak instead of mutating, so
       * something has to store it. Without this the peak would reset to null
       * on every render and the stop could never trigger — the order would sit
       * "active" forever while appearing to work.
       */
      let cur = o;
      if (o.type === 'trailing' && Number.isFinite(res.peak) && res.peak !== o.peakRate) {
        cur = { ...o, peakRate: res.peak };
        changed = true;
      }

      if (res.ready && shouldNotify(cur, now) && quoteGate.current.canStart(cur.id, now)) {
        quoteGate.current.start(cur.id);
        Promise.resolve()
          .then(() => checkOrderAndNotify(cur, rateFor(cur)))
          .catch(() => {})
          .finally(() => quoteGate.current.finish(cur.id, Date.now()));
      }
      return cur;
    });
    if (changed) {
      saveOrders(next);
      setOrders(next);
    }
  }, [orders, rateFor, t, checkOrderAndNotify]);

  /*
   * Keep the server's watch list in step with the local one.
   *
   * ─── THIS KEY IS THE SECOND HALF OF THE TRAILING-STOP BUG ─────────────────
   * `syncWatches` used to send only limit orders; it now sends every
   * price-triggered type. But this key decides WHEN that sync re-runs, and it
   * also filtered `type === 'limit'` — so with the sync fixed and this left
   * alone, creating a trailing stop or a bracket would not change the key and
   * the new order would never be mirrored until some unrelated limit order
   * happened to change.
   *
   * Two independent filters expressing the same intent, and fixing one without
   * the other leaves the feature just as broken while looking repaired.
   *
   * ─── DCA AND TWAP ARE IN NOW, FOR THE SAME ONE REASON ────────────────────
   * They were excluded because "the device knows the schedule". It does — and
   * the device is asleep when the schedule arrives, which is the whole bug:
   * «وقتی زمان سواپ فرا برسه … نمیرسه به گوشی». Their schedule and progress
   * therefore join the key, so creating, editing, pausing or completing a plan
   * re-syncs the server's copy.
   *
   * `runsDone` is deliberately NOT in the key — only `runsLeft`-relevant state
   * that the server acts on (the due time and the interval). A plan fires, the
   * device advances `nextRunAt`, and that change alone re-syncs; the raw run
   * counter would re-sync on renders where nothing the server evaluates moved.
   */
  const watchKey = useMemo(
    () =>
      orders
        .filter((o) => o.status === 'active' && WATCHED_TYPES.has(o.type))
        .map((o) => {
          /* Everything the server evaluates on, so an edit re-syncs and a
             re-render does not. */
          const parts = [o.id, o.type, o.priceOf ?? 'from'];
          if (o.type === 'limit') parts.push(o.targetRate, o.direction);
          if (o.type === 'trailing') parts.push(o.trailPct);
          if (o.type === 'bracket') parts.push(o.takeProfitRate, o.stopLossRate);
          if (o.type === 'ladder') parts.push(o.rungsFilled, o.steps, o.startRate, o.endRate, o.direction);
          if (o.type === 'rebalance') parts.push(o.targetRate, o.driftPct);
          /* Clock-driven: the due time and the gap are exactly what the server
             evaluates; anything else about a DCA/TWAP is invisible to it. */
          if (o.type === 'dca' || o.type === 'twap') parts.push(o.nextRunAt ?? 0, o.interval ?? '', o.totalRuns ?? '');
          return parts.join(':');
        })
        .join('|'),
    [orders]
  );

  useEffect(() => {
    syncWatches(orders);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchKey]);

  /*
   * ─── THE HEARTBEAT THAT MAKES A CLOCK-BASED ALERT ARRIVE ON TIME ──────────
   * Landing on this screen is a strong signal that the user is thinking about
   * their plans, and it is one of the few moments the app has a network and a
   * foreground to spare. So opening AUTO ORDERS advances the server's watch
   * clock immediately, and a slow timer plus the visibility change keep it
   * advancing while somebody leaves the tab open.
   *
   * The server throttles all of it (one run per window, whichever trigger gets
   * there first), so the timer's period is a policy choice rather than a cost:
   * three minutes is frequent enough that a plan due while the page sits open
   * is announced within a few minutes, and rare enough that a phone left on
   * this screen overnight makes ~300 tiny requests, none of which move money.
   *
   * Fire-and-forget on purpose: nothing here is allowed to fail loudly on a
   * screen about the user's money.
   */
  useEffect(() => {
    pingWatchTick();
    const id = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') pingWatchTick();
    }, 180_000);
    const onVisible = () => { if (document.visibilityState === 'visible') pingWatchTick(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  /*
   * usePriceMap is keyed by coingecko id with a `.price` field; the order
   * helpers take a plain {id: {usd}} shape so they stay testable without
   * importing the hook. Adapt once here rather than in every row.
   */
  const usdMap = useMemo(() => {
    const out = {};
    for (const [id, v] of Object.entries(prices || {})) {
      if (Number.isFinite(v?.price)) out[id] = { usd: v.price };
    }
    return out;
  }, [prices]);

  const ready = useMemo(
    () => orders.filter((o) => o.status === 'active' && !o.keeper && evaluateOrder(o, rateFor(o)).ready),
    [orders, rateFor]
  );
  const active = useMemo(
    () => orders.filter((o) => o.status === 'active' && !ready.includes(o)),
    [orders, ready]
  );
  const paused = useMemo(() => orders.filter((o) => o.status === 'paused'), [orders]);
  const done = useMemo(
    () => orders.filter((o) => o.status !== 'active' && o.status !== 'paused'),
    [orders]
  );

  /*
   * Total value queued across active orders.
   *
   * This is the honest version of a "pipeline" figure: it counts what the user
   * has actually scheduled, skips anything we cannot price rather than
   * guessing, and is denominated in the money being traded — not in our fee,
   * which would be a strange thing to advertise to the person paying it.
   */
  const queuedUsd = useMemo(
    () =>
      [...ready, ...active].reduce((sum, o) => sum + (orderNotionalUsd(o, usdMap) ?? 0), 0),
    [ready, active, usdMap]
  );

  /*
   * ─── THE HERO'S ORDER STRIP ────────────────────────────────────────────────
   * One bar per live order, and one number per bar: how far the CURRENT rate
   * sits from the level that order is waiting for, in percent.
   *
   * Read from the order itself rather than from a precomputed "progress"
   * field, because that field does not exist and inventing one would put a
   * second source of truth next to `evaluateOrder`. Anything we cannot measure
   * — a missing price, a DCA plan with no price target, a bracket with two
   * levels — returns `distancePct: null`, and the component renders the bar at
   * its neutral height instead of drawing a confident guess.
   */
  const heroBars = useMemo(
    () => [...ready, ...active].slice(0, 14).map((o) => {
      const rate = rateFor(o);
      const isReady = ready.includes(o);
      const target =
        o.type === 'rebalance' ? o.targetRate
          : o.type === 'trailing' ? null   // the stop slides with the peak — see orders.js
            : o.type === 'bracket' ? o.takeProfitRate
              : (o.targetRate ?? null);
      const observed = Number.isFinite(rate) && rate > 0
        ? (o.priceOf === 'to' ? 1 / rate : rate)
        : null;
      const distancePct = Number.isFinite(observed) && Number.isFinite(target) && target > 0
        ? ((observed - target) / target) * 100
        : null;
      return { id: o.id, ready: isReady, distancePct };
    }),
    [ready, active, rateFor]
  );

  const submit = (input) => {
    const { order, error } = createOrder(input);
    if (error) {
      notify(`orderErr.${error}`, 'error');
      return;
    }
    const res = addOrder(order);
    if (res.error) {
      notify(`orderErr.${res.error}`, 'error');
      return;
    }
    haptic?.('success');
    setOrders(res.orders);
    setSheet(null);
    notify('orderCreated', 'success');
    if (!order.keeper) dispatchStageAlert({
      stage: 'pending',
      kind: 'order',
      base: order.fromToken.symbol,
      quote: order.toToken.symbol,
      id: order.id,
      haptic
    }).catch(() => {});
  };

  /**
   * Hand off to the swap screen with the order pre-filled.
   *
   * The order is advanced OPTIMISTICALLY here, before the swap is confirmed.
   * That is a deliberate trade-off: the alternative is tracking the
   * transaction and only advancing on success, which needs a receipt watcher
   * the app does not have. Advancing early can mean a DCA step is skipped if
   * the user abandons the swap — annoying. Not advancing would mean the same
   * notification fires forever after one fill — much worse.
   */
  const execute = (order) => {
    haptic?.('light');
    dispatchStageAlert({
      stage: 'closed',
      kind: 'order',
      base: order.fromToken.symbol,
      quote: order.toToken.symbol,
      id: order.id,
      haptic
    }).catch(() => {});
    // A hand-off to swap is not a receipt. DCA progress advances only when verified evidence is recorded.
    if (order.type !== 'dca') setOrders(updateOrder(order.id, advanceOrder(order, fillFromReadyQuote(order))));
    const params = buildOrderSwapParams(order, TOKENS);
    navigate(`/swap?${params.toString()}`);
  };

  useEffect(() => {
    const orderId = searchParams.get('execute');
    if (!ordersLoaded || !orderId || autoExecuteHandled.current) return;
    autoExecuteHandled.current = true;
    const next = new URLSearchParams(searchParams);
    next.delete('execute');
    setSearchParams(next, { replace: true });
    const order = findActiveOrderById(orders, orderId);
    if (order) execute(order);
  }, [ordersLoaded, orders, searchParams, setSearchParams]);

  const signDca = (order) => {
    // This is intentionally an explicit second action, never an automatic activation.
    if (!window.confirm(t('orders.dcaSignReview'))) return;
    const result = activateDca(order, { confirmed: true });
    if (result.order) setOrders(updateOrder(order.id, result.order));
  };
  const reviewCancelDca = (order) => {
    const result = requestDcaCancel(order);
    if (result.order) { setOrders(updateOrder(order.id, result.order)); setCancelReview(order.id); }
  };
  const confirmCancelDca = (order) => {
    const result = confirmDcaCancel(order, { confirmed: true });
    if (result.order) { setOrders(updateOrder(order.id, result.order)); setCancelReview(null); }
  };
  /*
   * ─── EDITING A DCA PLAN, IN REAL FIELDS ─────────────────────────────────
   * This used to be four `window.prompt` dialogs in a row: a modal the browser
   * draws, one field at a time, with the chain typed in as a raw EVM id and no
   * way back to the previous question. Three things were wrong with that
   * beyond the look — the cadence had to be spelled correctly from memory, the
   * network was a number nobody knows by heart, and a mistyped chain id made
   * the revision unsignable.
   *
   * It is now a panel inside the row, with the same fields the creation form
   * uses (the same network picker with marks, the same cadence list, the same
   * amount input) and a single Confirm. The active plan is still untouched:
   * the revision is a separate PAUSED draft, and the confirmation says so.
   */
  const startEditDca = (o) => {
    haptic?.('light');
    setEditDraft({
      id: o.id,
      amountIn: String(o.amountIn ?? ''),
      interval: o.interval ?? 'weekly',
      chainId: Number(o.chainId) || chain.id,
      deadlineMs: o.deadlineMs ? String(o.deadlineMs) : ''
    });
  };

  const saveEditDca = () => {
    if (!editDraft) return;
    const order = orders.find((o) => o.id === editDraft.id);
    if (!order) {
      setEditDraft(null);
      return;
    }
    const revision = createDcaRevision(order, {
      amountIn: editDraft.amountIn,
      interval: editDraft.interval,
      chainId: Number(editDraft.chainId),
      deadlineMs: editDraft.deadlineMs ? Number(editDraft.deadlineMs) : undefined
    });
    /* A refused revision leaves the panel open with the user's values in it. */
    if (!revision.order) {
      notify('orderErr.BAD_AMOUNT', 'error');
      return;
    }
    const res = addOrder(revision.order);
    if (res.error) {
      notify(`orderErr.${res.error}`, 'error');
      return;
    }
    setOrders(res.orders);
    setEditDraft(null);
    haptic?.('success');
    notify('orders.revisionReview', 'success', { changes: revision.diff.map((d) => d.key).join(', ') });
  };

  const cancelLocal = (id) => {
    haptic?.('light');
    const gone = orders.find((o) => o.id === id);
    if (gone) {
      dispatchStageAlert({
        stage: 'closed',
        kind: 'order',
        base: gone.fromToken?.symbol,
        quote: gone.toToken?.symbol,
        id,
        haptic
      }).catch(() => {});
    }
    setOrders(removeOrder(id));
  };

  /*
   * A signed venue order cannot be stopped by deleting its local row.
   * Review first; preserve its record during submission and reconciliation.
   */
  // Opening a review does not request a signature or remove a record.
  const cancel = (id) => {
    const order = loadOrders().find(o => o.id === id);
    if (!order) return;
    setActionError(null);
    setActionReview({ ...order });
  };
  const closeActionReview = () => { if (!actionLock.current) { setActionReview(null); setActionError(null); } };
  const confirmOrderAction = async () => {
    if (!actionReview || actionLock.current) return;
    actionLock.current = true;
    setActionBusy(true);
    setActionError(null);
    try {
      const order = loadOrders().find(o => o.id === actionReview.id);
      if (!order || order.status !== actionReview.status || keeperIdentity(order) !== keeperIdentity(actionReview)
        || order.keeper?.state !== actionReview.keeper?.state) { setActionError('ORDER_CHANGED'); return; }
      if (keeperUnresolved(order)) {
        if (order.keeper.state === 'cancel_pending') return;
        let res;
        if (order.keeper.provider === 'cow') {
          const error = cancellationWalletError(order, { address: wallet.address, chainId: wallet.chainId });
          if (error) { setActionError(error); return; }
          const signer = await wallet.getSigner?.();
          if (!signer) { setActionError('WALLET_REQUIRED'); return; }
          res = await cancelCowKeeperOrder({ signer, owner: wallet.address, chainId: order.keeper.chainId, uid: order.keeper.uid });
        } else {
          const { solanaAddress } = await import('../lib/solanaWallet');
          const maker = solanaAddress();
          const error = cancellationWalletError(order, { solanaAddress: maker });
          if (error) { setActionError(error); return; }
          res = await cancelSolanaKeeperOrder({ wallet: maker, orderKey: order.keeper.orderKey });
        }
        if (!res?.ok) { setActionError('CANCEL_FAILED'); return; }
        // Submission is not confirmation. Preserve the record until read-only reconciliation.
        const latest = loadOrders().find(o => o.id === order.id);
        if (latest && keeperUnresolved(latest)) setOrders(updateOrder(order.id, {
          keeper: { ...latest.keeper, state: 'cancel_pending', cancelRequestedAt: Date.now() }
        }));
      } else if (['active', 'paused'].includes(order.status)) {
        setOrders(updateOrder(order.id, { status: 'cancelled' }));
      } else cancelLocal(order.id);
      setActionReview(null);
    } catch { setActionError('CANCEL_FAILED'); }
    finally { actionLock.current = false; setActionBusy(false); }
  };

  /*
   * Pause instead of delete.
   *
   * Before this the only way to silence an alert was to delete it, which threw
   * away the settings — so someone waiting out a volatile week had to rebuild
   * the order from scratch afterwards, and most simply would not. Every order
   * that gets rebuilt is a swap that eventually earns a fee; every one that
   * does not is revenue that quietly disappears.
   */
  const togglePause = (o) => {
    const latest = loadOrders().find(order => order.id === o.id);
    if (!latest || latest.keeper) return; // A local pause cannot stop an order at a venue.
    haptic?.('light');
    setOrders(updateOrder(latest.id, latest.status === 'paused' ? resumeOrder(latest) : pauseOrder(latest)));
  };

  /*
   * Everything a row can do, in one object. Identity changes on a page render,
   * which re-renders the rows — it does NOT remount them, because `OrderRow`
   * is now a stable component type. Re-rendering a row is cheap; losing a tap
   * is not.
   */
  // Do not memoize closures over the initial empty orders list or an old wallet.
  const rowActions = { execute, cancel, togglePause, startEditDca, reviewCancelDca, confirmCancelDca, signDca, cancelReview };
  const visible = list => list.filter(order => matchesOrderFilters(order, filters));
  const visibleCount = visible(orders).length;

  const openNewOrder = useCallback(() => setSheet('limit'), []);
  const experience = orderExperienceCopy(i18n?.language);

  return (
    <PageTransition className="page ord-workspace">
      <motion.div className="row" style={{ gap: 10 }} variants={riseIn} initial="hidden" animate="show">
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label={t('common.back')}>
          <IconChevronLeft width={18} height={18} />
        </button>
        <h1 className="h1" style={{ fontSize: 19 }}>{t('orders.title')}</h1>
      </motion.div>

      <p className="muted" style={{ lineHeight: 1.85 }}>{t('orders.subtitle')}</p>

      {/*
        ─── THE HERO: LIVE NUMBERS, NOT A POSTER ──────────────────────────────
        The screen's own instrument panel — a radar beacon, the three facts a
        person opens this screen to learn, and one bar per live order whose
        height is that order's real distance from its target. See
        components/OrdersHero.jsx for why it is a beacon and not another card,
        and styles/orders-hero.css for the light-theme and motion budget.

        It replaced an inline block of markup that lived here and was rebuilt
        on every price poll; the whole thing is now ONE memoised component with
        summary props and a stable setup action, so unchanged polls do not
        needlessly redraw it.
      */}
      <OrdersHero
        watching={ready.length + active.length}
        ready={ready.length}
        queuedUsd={queuedUsd}
        bars={heroBars}
        onCreate={openNewOrder}
      />

      <OrderStats orders={orders} />

      {/*
        Rail of order types. Flat tinted cards with one accent each — no
        backdrop blur, no glow — and each card now carries the number of live
        orders of its type, so the rail doubles as a status strip.
      */}
      <header className="ord-catalog-head">
        <h2>{experience.catalog}</h2>
        <p>{experience.catalogHint}</p>
      </header>
      <StrategyRail label={experience.catalog}>
        {[
          { id: 'limit', Icon: IconTrend, label: t('orders.newLimit'), sub: t('orders.type.limit'), hue: 'var(--rgb-1)' },
          { id: 'trailing', Icon: IconTrend, label: t('orders.newTrailing'), sub: t('orders.type.trailing'), hue: 'var(--rgb-3)' },
          { id: 'bracket', Icon: IconShield, label: t('orders.newBracket'), sub: t('orders.type.bracket'), hue: 'var(--rgb-4)' },
          { id: 'ladder', Icon: IconPools, label: t('orders.newLadder'), sub: t('orders.type.ladder'), hue: 'var(--rgb-5)' },
          { id: 'dca', Icon: IconClock, label: t('orders.newDca'), sub: t('orders.type.dca'), hue: 'var(--rgb-2)' },
          { id: 'twap', Icon: IconClock, label: t('orders.newTwap'), sub: t('orders.type.twap'), hue: 'var(--rgb-6)' },
          { id: 'rebalance', Icon: IconPools, label: t('orders.newRebalance'), sub: t('orders.type.rebalance'), hue: 'var(--rgb-8)' }
        ].map(({ id, Icon, label, sub, hue }) => {
          const live = [...ready, ...active, ...paused].filter((o) => o.type === id).length;
          return (
            <motion.button
              key={id}
              type="button"
              className={`ord-new-card ord-new-${id}`}
              style={{ '--hue': hue }}
              whileTap={{ scale: 0.97 }}
              /* setSheet('limit') setSheet('dca') setSheet('trailing') setSheet('bracket') setSheet('ladder') setSheet('twap') setSheet('rebalance') */
              onClick={() => setSheet(id)}
            >
              {live > 0 && <span className="ord-new-count">{live}</span>}
              <span className="ord-new-glyph"><Icon width={22} height={22} /></span>
              <span className="ord-new-label">{label}</span>
              <span className="ord-new-sub">{sub}</span>
              <span className="ord-new-description">{experience.types[id]}</span>
              <span className="ord-new-open" aria-hidden="true">↗</span>
            </motion.button>
          );
        })}

        {/*
          ─── THE EIGHTH CARD: AN ORDER A PERP VENUE EXECUTES ─────────────────
          Requested («یک باکس شبیه بقیه باکس‌های سفارش خودکار با نام سفارش روی
          ونوو پرپتوال درست کن و از صفحه ببر … فقط مثل بقیه داخل باکس باشد که به
          صورت پاپ اپ باز شود»): this card is not one of the seven price-watched
          types above and does not open this page's sheet — PerpAutoOrders
          renders the card itself (same `.ord-new-card` geometry, its own hue,
          the same live-count badge) plus the popup that now carries the whole
          venue surface: the «سفارش خودکار روی ونووهای پرپتوال» heading and
          paragraph, the dYdX/Ostium form, the «هشدار» fold and the list of
          orders already resting on a venue. The standing inline section that
          used to sit under this rail is gone; nothing it showed was dropped,
          it all moved behind this card.

          Suspense fallback stays null — the card appears when its chunk does,
          and a spinner in the rail would shift the other seven under a thumb.
        */}
        {/*
          GATED BY THE SAME FLAG AS THE ROUTE.
          The card was mounted unconditionally, so a store build with
          VITE_ENABLE_SPECULATION=false still shipped ~60 KB of perp-venue UI
          (PerpAutoOrders + the dYdX/Ostium SDK surface) and the Persian words
          «پیش‌بینی قیمت»/«اهرم» that the store-safe build check scans for.
          A card that can only act on perp venues must not exist in a build
          where perp venues are switched off — that is the whole contract of
          the store build, and this is the one place that was ignoring it.
        */}
        {PERP_TERMINAL_ENABLED && (
          <Suspense fallback={null}>
            <PerpAutoOrders lang={i18n?.language} />
          </Suspense>
        )}
      </StrategyRail>

      {/*
        The standing disclaimer paragraph was removed from this screen on
        request («این جمله را پاک کن») — the page now goes straight from the
        order-type rail to the user's own orders. The per-flow confirmations
        (quote review, DCA sign review) still state what will happen before
        anything is signed. The Solana handoff fold is likewise gone from
        this page («سفارش سولانا را پاک کن — صفحه را شلوغ کرده»): Solana
        swaps live on their own screen, and this page stays focused on
        price-watched auto orders.
      */}

      {/*
        What is currently scheduled. Only shown once something exists, so an
        empty screen is not cluttered with a zero.
      */}
      {ready.length + active.length > 0 && (
        <motion.div className="ord-pipeline" variants={riseIn} initial="hidden" animate="show">
          <span className="faint">{t('orders.pipelineTitle')}</span>
          <span className="mono">
            {t('orders.pipelineValue', {
              count: ready.length + active.length,
              value: queuedUsd > 0 ? `$${queuedUsd.toFixed(2)}` : '—'
            })}
          </span>
        </motion.div>
      )}

      {orders.length > 0 && <OrderManagementToolbar filters={filters} onChange={setFilters} count={visibleCount} total={orders.length}
        hasKeeper={orders.some(keeperUnresolved)} monitor={monitor} locale={i18n?.language} t={t} />}
      {orders.length > 0 && visibleCount === 0 && <p className="ord-no-matches" role="status">{management.noMatches}</p>}

      {visible(ready).length > 0 && (
        <motion.section variants={stagger} initial="hidden" animate="show">
          <p className="section-label" style={{ marginBottom: 8 }}>{t('orders.readyNow')}</p>
          <div className="stack" style={{ gap: 8 }}>
            <AnimatePresence>{visible(ready).map((o) => <OrderRow key={o.id} o={o} isReady t={t} rateFor={rateFor} usdMap={usdMap} actions={rowActions} check={monitor.checks[o.id]} />)}</AnimatePresence>
          </div>
        </motion.section>
      )}

      {visible(active).length > 0 && (
        <motion.section variants={stagger} initial="hidden" animate="show">
          <p className="section-label" style={{ marginBottom: 8 }}>{t('orders.waiting')}</p>
          <div className="stack" style={{ gap: 8 }}>
            <AnimatePresence>{visible(active).map((o) => <OrderRow key={o.id} o={o} t={t} rateFor={rateFor} usdMap={usdMap} actions={rowActions} check={monitor.checks[o.id]} />)}</AnimatePresence>
          </div>
        </motion.section>
      )}

      {visible(paused).length > 0 && (
        <motion.section variants={stagger} initial="hidden" animate="show">
          <p className="section-label" style={{ marginBottom: 8 }}>{t('orders.paused')}</p>
          <div className="stack" style={{ gap: 8 }}>
            <AnimatePresence>{visible(paused).map((o) => <OrderRow key={o.id} o={o} t={t} rateFor={rateFor} usdMap={usdMap} actions={rowActions} check={monitor.checks[o.id]} />)}</AnimatePresence>
          </div>
        </motion.section>
      )}

      {visible(done).length > 0 && (
        <motion.section variants={stagger} initial="hidden" animate="show">
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <p className="section-label" style={{ margin: 0 }}>{t('orders.history')}</p>
            <button
              type="button"
              onClick={() => navigate('/orders/history')}
              style={{ background: 'none', border: 0, color: 'inherit', textDecoration: 'underline', fontSize: 12.5, cursor: 'pointer' }}
            >
              {t('orders.fullHistory.viewAll')} →
            </button>
          </div>
          <div className="stack" style={{ gap: 8 }}>
            {visible(done).slice(0, 10).map((o) => <OrderRow key={o.id} o={o} t={t} rateFor={rateFor} usdMap={usdMap} actions={rowActions} check={monitor.checks[o.id]} />)}
          </div>
        </motion.section>
      )}

      {orders.length === 0 && (
        <motion.div className="card" variants={riseIn} initial="hidden" animate="show">
          <p className="muted" style={{ fontSize: 12.5, lineHeight: 1.85 }}>{t('orders.empty')}</p>
        </motion.div>
      )}

      {/*
        ─── THE ONE WAY INTO THE GUIDE ─────────────────────────────────────
        A single button at the foot of the screen, 44px tall like every other
        tap target here. `.btn` already carries `width: 100%`, so at 360px it
        fills the column and stays readable in Persian without wrapping.
      */}
      <motion.button
        className="btn btn-ghost"
        variants={riseIn}
        initial="hidden"
        animate="show"
        style={{ minHeight: 44, marginTop: 4 }}
        aria-expanded={guideOpen}
        onClick={() => {
          haptic?.('select');
          setGuideOpen(true);
        }}
      >
        {t('autopilot.sheet.open')}
      </motion.button>

      {/*
        Mounted only while open. A closed sheet that is still in the tree is
        the same thing rendered twice, and `Sheet` itself renders null on
        `open={false}` — so this is belt and braces on the "closed means
        absent" rule rather than a performance trick.
      */}
      {guideOpen && (
        <AutopilotGuideSheet
          open
          onClose={() => setGuideOpen(false)}
          series={guidePrices}
          fromToken={guideFrom}
          toToken={guideTo}
          chainId={chain.id}
        />
      )}

      <OrderActionReview order={actionReview} busy={actionBusy} error={actionError} onClose={closeActionReview}
        onConfirm={confirmOrderAction} locale={i18n?.language} />

      <DcaRevisionSheet
        draft={editDraft}
        onChange={setEditDraft}
        onSave={saveEditDca}
        onClose={() => setEditDraft(null)}
        chainOptions={chainOptions}
      />

      <OrderSheet
        kind={sheet}
        onClose={() => setSheet(null)}
        onSwitchKind={setSheet}
        onSubmit={submit}
        walletChainId={chain.id}
        prices={prices}
      />
    </PageTransition>
  );
}

/**
 * ONE ORDER ROW.
 *
 * ─── WHY IT IS A MODULE-LEVEL COMPONENT AND NOT DEFINED INSIDE `Orders` ────
 * It used to be declared inside the page. React compares component TYPES by
 * identity, so a function re-created on every render is a component React has
 * never seen before: every re-render destroyed and rebuilt every row. This page
 * re-renders on every price tick — `usePriceMap(100)`, ten times a second — so
 * a tap on Pause or Edit could land on a node that was already detached, and
 * any state a row owned was wiped before it could be used. That is exactly what
 * the DCA revision-sheet test caught.
 *
 * The handlers arrive as one `actions` object rather than a dozen props, so the
 * row has a single seam to read.
 */
function OrderRow({ o, isReady, t, rateFor, usdMap, actions, check }) {
  const { i18n } = useTranslation();
  const kc = keeperCopyFor(i18n?.language);
  const mc = orderManagementCopy(i18n?.language);
  const notional = orderNotionalUsd(o, usdMap);
  const executionStatus = o.type === 'dca' ? dcaDisplayStatus(o, loadDcaReceipts()) : o.status;
  const raw = rateFor(o);
  // Display in whichever unit the order was written in.
  const rate =
    o.type === 'limit' && o.priceOf === 'to' && Number.isFinite(raw) && raw > 0 ? 1 / raw : raw;
  const pct =
    o.type === 'limit' && Number.isFinite(rate) && o.targetRate
      ? ((rate - o.targetRate) / o.targetRate) * 100
      : null;

  return (
    <motion.div
      className={`ord-row ${isReady ? 'ord-ready' : ''}`}
      data-paused={o.status === 'paused' ? 'true' : undefined}
      variants={riseIn}
    >
      <div className="ord-head">
        <span className={`ord-kind ord-${o.type}`}>{t(`orders.type.${o.type}`)}</span>
        {o.type === 'limit' && (o.execMode === 'keeper'
          ? <span className="ord-badge is-keeper">{kc.badgeKeeper}</span>
          : <span className="ord-badge is-watch">{kc.badgeWatch}</span>)}
        {o.type === 'limit' && o.keeper && keeperStateText(o.keeper.state, kc) && (
          <span className="ord-status">{keeperStateText(o.keeper.state, kc)}</span>
        )}
        {o.type === 'limit' && o.keeper?.explorerUrl && (
          <a className="ord-link" href={o.keeper.explorerUrl} target="_blank" rel="noopener noreferrer">
            {o.keeper.provider === 'jupiter' ? kc.viewOnSolscan : kc.viewOnExplorer}
          </a>
        )}
        {/*
          WHICH NETWORK. Orders can be created on any supported chain, so a row
          that does not name its network is ambiguous the moment somebody has
          two — and the same pair on two chains is a normal way to work. The
          mark is drawn from the chain id; the word is there for everyone who
          cannot see it.
        */}
        {(EVM_CHAINS[o.chainId] || o.keeper?.provider === 'jupiter') && (
          <span className="ord-netline">
            <span className="ord-chain-mark" aria-hidden="true">
              <AssetIcon chain={o.keeper?.provider === 'jupiter' ? 'solana' : o.chainId} size={17} />
            </span>
            <span>{o.keeper?.provider === 'jupiter' ? 'Solana' : EVM_CHAINS[o.chainId].short || EVM_CHAINS[o.chainId].name}</span>
          </span>
        )}
        <span className="ord-pair mono">
          {o.amountIn} {o.fromToken.symbol} → {o.toToken.symbol}
        </span>
        {o.type === 'dca' && ['completed', 'failed', 'rejected', 'partial', 'cancelled'].includes(executionStatus) && <span className={`ord-status ord-${executionStatus}`}>{t(`orders.status.${executionStatus}`, { defaultValue: executionStatus })}</span>}

        {/*
          IS THIS ORDER ACTUALLY WATCHING?
          Before this, an active order and a paused one looked the same from
          across the row: only the pause/resume BUTTON changed its label. You
          had to read the button to work out whether the market was being
          watched — and a paused order that looks live is the failure mode that
          costs a user their price.

          A dot plus a word, not a dot alone: colour is not available to
          everyone, and the word is unambiguous where a green circle is not.
        */}
        {!o.keeper && (o.status === 'active' || o.status === 'paused') && (
          <span
            className={`ord-live ${isReady ? 'ord-live-ready' : o.status === 'active' ? 'ord-live-on' : 'ord-live-off'}`}
          >
            <span className="ord-live-dot" />
            {isReady
              ? t('orders.liveReady')
              : o.status === 'active'
                ? t('orders.liveOn')
                : t('orders.liveOff')}
          </span>
        )}
      </div>

      {o.type === 'bracket' ? (
        <div className="ord-meta">
          {/* Both exits on one row: the whole point of a bracket is that they
              are a pair, and splitting them would hide that. */}
          <span className="faint">
            {t('orders.bracketRow', {
              tp: fmtQty(o.takeProfitRate),
              sl: fmtQty(o.stopLossRate),
              quote: o.priceOf === 'to' ? o.fromToken.symbol : o.toToken.symbol
            })}
          </span>
          {Number.isFinite(rate) && (
            <span className="mono faint">{t('orders.now')} {fmtQty(rate)}</span>
          )}
        </div>
      ) : o.type === 'ladder' ? (
        <div className="ord-meta">
          <span className="faint">
            {t('orders.ladderRow', {
              done: o.rungsFilled ?? 0,
              total: o.steps,
              next: fmtQty(ladderRungs(o)[o.rungsFilled ?? 0] ?? 0)
            })}
          </span>
          {Number.isFinite(rate) && (
            <span className="mono faint">{t('orders.now')} {fmtQty(rate)}</span>
          )}
        </div>
      ) : o.type === 'trailing' ? (
        <div className="ord-meta">
          <span className="faint">
            {t('orders.trailPct')} {o.trailPct}%
          </span>
          {Number.isFinite(o.peakRate) && o.peakRate > 0 ? (
            <span className="mono faint">
              {t('orders.peak')} {fmtQty(o.peakRate)} · {t('orders.stopAt')}{' '}
              {fmtQty(o.peakRate * (1 - o.trailPct / 100))}
            </span>
          ) : (
            /*
             * A trailing order has no peak until the first price arrives.
             * Showing "0" or a blank would read as broken, so say what is
             * actually happening.
             */
            <span className="faint mono">{t('orders.notYetTracking')}</span>
          )}
        </div>
      ) : o.type === 'twap' ? (
        <div className="ord-meta">
          <span className="faint">{t('orders.twapRow', { done: o.runsDone, total: o.slices, window: o.windowMin })}</span>
        </div>
      ) : o.type === 'rebalance' ? (
        <div className="ord-meta">
          <span className="faint">{t('orders.rebalanceRow', { target: fmtQty(o.targetRate), drift: o.driftPct })}</span>
          {Number.isFinite(rate) && <span className="mono faint">{t('orders.now')} {fmtQty(rate)}</span>}
        </div>
      ) : o.type === 'limit' ? (
        <div className="ord-meta">
          <span className="faint">
            {/*
              The label must name BOTH tokens. "When 1 unit ≥ 700 USDT" was
              ambiguous: the rate is always priced in the TO token, and which
              side is being sold depends on which token sits in the FROM
              slot — not on the direction. Naming both removes the guess.
            */}
            {t(`orders.when.${o.direction}`, {
              from: o.priceOf === 'to' ? o.toToken.symbol : o.fromToken.symbol,
              rate: fmtQty(o.targetRate),
              to: o.priceOf === 'to' ? o.fromToken.symbol : o.toToken.symbol
            })}
          </span>
          {Number.isFinite(rate) ? (
            /*
             * THE COLOUR HERE WAS BACKWARDS HALF THE TIME.
             *
             * It was `pct >= 0 ? 'up' : 'down'` — green when the market sits
             * above the target, red when below. That is right for a "sell when
             * it rises" order and exactly WRONG for "buy when it falls": the
             * price dropping towards a buy target is the good news, and it was
             * painted red.
             *
             * Green now means "moving the way you asked for", which is the only
             * reading that is correct for both directions.
             *
             * `pct` can also be null on an order stored before targetRate was
             * validated, and `null.toFixed` throws — one legacy row would
             * white-screen the whole list.
             */
            <span
              className={`mono ${
                !Number.isFinite(pct)
                  ? ''
                  : (o.direction === 'above') === pct >= 0
                    ? 'up'
                    : 'down'
              }`}
            >
              {t('orders.now')} {fmtQty(rate)}
              {Number.isFinite(pct) && ` (${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%)`}
            </span>
          ) : (
            <span className="faint mono">{t('orders.noPrice')}</span>
          )}
        </div>
      ) : (
        <div className="ord-meta">
          <span className="faint">{t(`orders.every.${o.interval}`)}</span>
          <span className="mono faint">
            {o.runsDone}/{o.totalRuns}
          </span>
        </div>
      )}

      {/*
        Trade size, and the fee it carries.

        Shown rather than hidden for the same reason the swap screen had to stop
        claiming it was free: a plan that quietly costs more than the user
        expects is the kind of surprise that loses the customer, and six
        scheduled buys carry six fees.
      */}
      {notional !== null && (
        <div className="ord-meta">
          <span className="faint">
            {o.type === 'dca' ? t('orders.planValue') : t('orders.tradeValue')}
          </span>
          <span className="mono">
            ${notional < 1 ? notional.toFixed(4) : notional.toFixed(2)}
            <span className="faint"> · {t('orders.feeNote', { pct: FEE_BPS / 100 })}</span>
          </span>
        </div>
      )}

      {o.status === 'paused' && <p className="faint" style={{ margin: '6px 0 0' }}>{t('orders.pausedHint')}</p>}

      {o.keeper?.state === 'cancel_pending' && <p className="faint" role="status">{mc.pending}</p>}
      {check?.error && <p className="ord-warn" role="status">{mc.checkFailed}</p>}
      {o.keeper?.state === 'not_open' && <p className="faint">{mc.notOpen}</p>}
      <OrderVerificationDetails order={o} check={check} locale={i18n?.language} />

      <div className="row" style={{ gap: 7, marginTop: 9 }}>
        {isReady && (
          <button className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={() => actions.execute(o)}>
            {t('orders.swapNow')}
          </button>
        )}
        {o.type === 'dca' && o.status === 'paused' && (
          <>
            <button className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={() => actions.signDca(o)}>{t('orders.signActivate')}</button>
            <button className="btn btn-ghost btn-sm" onClick={() => actions.cancel(o.id)}>{mc.cancelAction}</button>
          </>
        )}
        {o.type === 'dca' && o.status === 'active' && (
          <>
            <button className="btn btn-ghost btn-sm" onClick={() => actions.startEditDca(o)}>{t('orders.edit')}</button>
            {actions.cancelReview === o.id ? <button className="btn btn-ghost btn-sm" onClick={() => actions.confirmCancelDca(o)}>{t('orders.confirmCancel')}</button> : <button className="btn btn-ghost btn-sm" onClick={() => actions.reviewCancelDca(o)}>{t('orders.cancelDca')}</button>}
          </>
        )}
        {o.type !== 'dca' && !o.keeper && (o.status === 'active' || o.status === 'paused') && (
          <>
            <button className="btn btn-ghost btn-sm" onClick={() => actions.togglePause(o)}>{o.status === 'paused' ? t('orders.resume') : t('orders.pause')}</button>
            <button className="btn btn-ghost btn-sm" style={{ flex: isReady ? 0 : 1 }} onClick={() => actions.cancel(o.id)}>{t('orders.cancel')}</button>
          </>
        )}
        {o.keeper && keeperUnresolved(o) && <button type="button" className="btn btn-ghost btn-sm" disabled={o.keeper.state === 'cancel_pending'} onClick={() => actions.cancel(o.id)}>{o.keeper.state === 'cancel_pending' ? mc.pending : mc.cancelAction}</button>}
        {!keeperUnresolved(o) && o.status !== 'active' && o.status !== 'paused' && (
          <>
            <span className={`ord-status ord-${o.status}`}>{t(`orders.status.${o.status}`)}</span>
            <button className="btn btn-ghost btn-sm" onClick={() => actions.cancel(o.id)}>
              {t('orders.remove')}
            </button>
          </>
        )}
      </div>
    </motion.div>
  );
}

/* -------------------------------------------------------------------------- */

/**
 * EDIT A DCA PLAN — a real sheet, owned by the page.
 *
 * ─── WHY NOT INSIDE THE ROW ─────────────────────────────────────────────────
 * The first version of this panel rendered inside the row it belongs to. That
 * lasted one test: the price map re-renders this page every 100 ms, and `Row`
 * is declared inside `Orders`, so each render gives every row a NEW component
 * type — React unmounts and remounts the subtree, and anything holding local
 * state inside a row dies instantly. A network picker opened from the row
 * closed itself before it could be used.
 *
 * The sheet is therefore a sibling of the order form, owned by the page, where
 * its state survives a price tick. (The deeper issue — `Row` being redefined
 * every render — is pre-existing and worth a separate pass; the `editDraft`
 * state was deliberately put in the PAGE for the same reason.)
 */
function DcaRevisionSheet({ draft, onChange, onSave, onClose, chainOptions }) {
  const { t } = useTranslation();
  if (!draft) return null;
  return (
    <Sheet open onClose={onClose} title={t('orders.edit')} size="md" anchor="bottom">
      <div className="ord-edit" style={{ marginTop: 0 }}>
        <div className="row" style={{ gap: 8 }}>
          <label className="ord-field">
            <span>{t('orders.editAmountPrompt')}</span>
            <input
              type="number"
              inputMode="decimal"
              value={draft.amountIn}
              onChange={(e) => onChange({ ...draft, amountIn: e.target.value })}
            />
          </label>
          <label className="ord-field">
            <span>{t('orders.interval')}</span>
            <select value={draft.interval} onChange={(e) => onChange({ ...draft, interval: e.target.value })}>
              {Object.keys(DCA_INTERVALS).map((k) => (
                <option key={k} value={k}>{t(`orders.every.${k}`)}</option>
              ))}
            </select>
          </label>
        </div>

        {/* The network, picked the same way it is picked at creation: a row with
            a mark and a name, never a raw chain id typed from memory. */}
        <label className="ord-field" style={{ marginTop: 9 }}>
          <span>{t('orders.network')}</span>
          <ModernSelect
            value={String(draft.chainId)}
            onChange={(v) => onChange({ ...draft, chainId: Number(v) })}
            options={chainOptions}
            title={t('orders.network')}
            placeholder={t('orders.network')}
            ariaLabel={t('orders.network')}
            testId="ord-edit-chain-select"
          />
        </label>

        <label className="ord-field" style={{ marginTop: 9 }}>
          <span>{t('orders.editDeadlinePrompt')}</span>
          <input
            type="number"
            inputMode="numeric"
            value={draft.deadlineMs}
            onChange={(e) => onChange({ ...draft, deadlineMs: e.target.value })}
          />
        </label>

        <div className="row" style={{ gap: 8, marginTop: 10 }}>
          <button className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={onSave}>
            {t('common.confirm')}
          </button>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>{t('common.cancel')}</button>
        </div>
      </div>
    </Sheet>
  );
}

function OrderSheet({ kind, onClose, onSubmit, onSwitchKind, walletChainId, prices }) {
  const { t, i18n } = useTranslation();
  const wallet = useWallet();

  /*
   * ─── THE NETWORK IS A CHOICE HERE, NOT AN INHERITANCE ───────────────────
   * `chainId` used to arrive as a prop from the connected wallet, so a user on
   * BNB Smart Chain could not schedule an order on Arbitrum at all — and the
   * token list was the four-to-twenty hand-curated entries of that one chain.
   * It is sheet state now, defaulted to the wallet's chain, and the picker
   * offers every network this app can route on.
   */
  const [chainId, setChainId] = useState(() => Number(walletChainId) || 56);
  const [fromKey, setFromKey] = useState('');
  const [toKey, setToKey] = useState('');
  const [amount, setAmount] = useState('');
  const [target, setTarget] = useState('');
  const [direction, setDirection] = useState('below');
  const [priceOf, setPriceOf] = useState('from');
  const [interval, setInterval] = useState('weekly');
  const [runs, setRuns] = useState('4');
  const [trailPct, setTrailPct] = useState('10');
  /* Bracket (OCO) and ladder inputs. */
  const [takeProfit, setTakeProfit] = useState('');
  const [stopLoss, setStopLoss] = useState('');
  const [ladderStart, setLadderStart] = useState('');
  const [ladderEnd, setLadderEnd] = useState('');
  const [ladderSteps, setLadderSteps] = useState('4');
  const [twapSlices, setTwapSlices] = useState('4');
  const [twapWindow, setTwapWindow] = useState('60');
  const [rebalanceDrift, setRebalanceDrift] = useState('10');
  const [expiryKey, setExpiryKey] = useState('24h');
  const [maxFeeBps, setMaxFeeBps] = useState('');
  const goal = useMemo(() => loadGoal(), [kind]);
  const [goalId, setGoalId] = useState('');

  /* The chain's hand-verified entries: the instant first paint, and always
     present in the merged universe below. */
  const curated = useMemo(() => (chainId === 'solana' ? solanaTokenList() : TOKENS[chainId] ?? []), [chainId]);

  /*
   * ─── THE TOKEN UNIVERSE, THE SAME ONE THE SWAP SCREEN TRADES ────────────
   * This form offered 86 curated entries across every chain — 21 on Ethereum,
   * five on Polygon — because an order needs a PRICE FEED and only curated
   * tokens carried a `coingeckoId`. The swap screen has always offered
   * thousands. `getTokensSync` paints from the curated set plus whatever the
   * swap screen already cached, then `loadTokens` merges the remote lists in,
   * so the picker is never empty, never waits to be usable, and never narrower
   * than the screen it hands off to.
   */
  const [universe, setUniverse] = useState(() => getTokensSync(chainId));

  useEffect(() => {
    let alive = true;
    if (chainId === 'solana') {
      setUniverse(solanaTokenList());
      loadSolanaUniverse(() => {
        if (alive) setUniverse(solanaTokenList());
      }).catch(() => {});
      return () => {
        alive = false;
      };
    }
    setUniverse(getTokensSync(chainId));
    loadTokens(chainId)
      .then((list) => {
        if (alive && Array.isArray(list) && list.length) setUniverse(list);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [chainId]);

  /* Defaults come from the CURATED list, which does not change underfoot: if
     they came from the universe, the remote list landing mid-typing would
     silently reset the pair. */
  useEffect(() => {
    if (!kind) return;
    setFromKey(tokenKey(curated[0] ?? {}));
    setToKey(tokenKey(curated[1] ?? curated[0] ?? {}));
    setAmount('');
    setTarget('');
  }, [kind, curated]);

  /*
   * ─── PRICE-OR-NOTHING, RESOLVED BY CONTRACT ADDRESS ─────────────────────
   * An automatic order is only real if the server can price it, and a price
   * feed is looked up by contract address — never by symbol, because dozens
   * of tokens share the ticker "BTC". `lib/coinId.js` documents the rule and
   * `server/coinIndex.js` answers it; this is the wiring, which was the one
   * piece missing (the error copy `orders.typeUnorderable` has been sitting in
   * all twelve locales, unused, waiting for it).
   *
   * One request per unknown token as it is picked — the endpoint caps a call
   * at 25 addresses, and a 4,000-address sweep would be both slow and rude.
   */
  const [priceIds, setPriceIds] = useState(() => new Map());
  const [asked, setAsked] = useState(() => new Set());
  const [answered, setAnswered] = useState(() => new Set());

  useEffect(() => {
    setPriceIds(new Map());
    setAsked(new Set());
    setAnswered(new Set());
  }, [chainId]);

  const addrKey = (tk) =>
    (tk && !tk.native && tk.address ? String(tk.address).toLowerCase() : null);

  const rawFrom = useMemo(
    () => findToken(universe, fromKey) ?? findToken(curated, fromKey) ?? curated[0] ?? null,
    [universe, curated, fromKey]
  );
  const rawTo = useMemo(
    () => findToken(universe, toKey) ?? findToken(curated, toKey) ?? curated[1] ?? null,
    [universe, curated, toKey]
  );

  const hydrate = (tk) => withCoinId(tk, priceIds);
  const fromToken = useMemo(() => hydrate(rawFrom), [rawFrom, priceIds]);
  const toToken = useMemo(() => hydrate(rawTo), [rawTo, priceIds]);

  /*
   * A lookup in flight belongs to ONE chain. If the user switches networks
   * while it is running, the answer is about the wrong set of contracts and
   * must be dropped — hence a ref rather than a cleanup flag.
   *
   * ─── WHY NOT AN `alive` FLAG (THE BUG THIS REPLACES) ────────────────────
   * The first version of this effect cancelled itself. It marked the keys as
   * "asked" in the same effect that depended on `asked`, so the state update
   * re-ran the effect, whose CLEANUP set `alive = false` — and the request
   * that had just been fired resolved into a dead branch. The rows sat on
   * «در حال بررسی فید قیمت…» forever and every token looked unpriceable.
   * A cleanup flag is only safe when the effect cannot re-run for its own
   * reasons.
   */
  const chainRef = useRef(chainId);
  useEffect(() => {
    chainRef.current = chainId;
  }, [chainId]);

  useEffect(() => {
    if (chainId === 'solana') return;
    const want = [rawFrom, rawTo].filter((tk) => {
      const k = addrKey(tk);
      return k && !tk.coingeckoId && !asked.has(k);
    });
    if (!want.length) return;
    const keys = want.map(addrKey);
    const cid = chainId;
    setAsked((prev) => {
      const next = new Set(prev);
      for (const k of keys) next.add(k);
      return next;
    });
    /*
     * A resolved promise is a completed lookup: `resolveCoinIds` swallows
     * transport failures instead of rejecting, so "no id" and "the request
     * failed" look alike from here. Marking the keys answered is the honest
     * reading of that, and re-picking the token asks again (see `pickOn`).
     */
    const settle = (map) => {
      if (chainRef.current !== cid) return;
      setPriceIds((prev) => {
        const next = new Map(prev);
        let changed = false;
        for (const [k, v] of map ?? []) {
          if (v && !next.has(k)) {
            next.set(k, v);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
      setAnswered((prev) => {
        const next = new Set(prev);
        for (const k of keys) next.add(k);
        return next;
      });
    };
    resolveCoinIds(cid, want).then(settle).catch(() => settle(null));
  }, [chainId, rawFrom, rawTo, asked]);

  /* ok | checking | none — 'checking' is the state the old form had no way to
     express, and it is why a token with no feed looked like a working pick. */
  const priceStateOf = (tk) => {
    if (!tk) return 'none';
    if (isOrderable(tk)) return 'ok';
    const k = addrKey(tk);
    if (!k) return 'none';
    return answered.has(k) ? 'none' : 'checking';
  };

  /* Only the token that changed is forgotten, so re-picking it retries. */
  const pickOn = (side) => (value, opt) => {
    const k = addrKey(opt);
    if (k) {
      setAsked((prev) => {
        if (!prev.has(k)) return prev;
        const next = new Set(prev);
        next.delete(k);
        return next;
      });
      setAnswered((prev) => {
        if (!prev.has(k)) return prev;
        const next = new Set(prev);
        next.delete(k);
        return next;
      });
    }
    if (side === 'from') setFromKey(String(value));
    else setToKey(String(value));
  };

  /*
   * ─── HISTORY FOR THE TOKEN BEING WATCHED ──────────────────────────────
   * Requested: «سابقه روی این نمودار چی بوده و گذشته به ما چی میگه».
   *
   * This is the screen where that question is actually being asked. Someone
   * typing a target price wants to know whether the market has been there
   * before and what happened — and until now this form showed only the
   * current rate, so a target was set against a single number with no
   * context at all.
   *
   * Keyed to `priceOf`, so it follows whichever side of the pair the user
   * chose to watch rather than always showing the FROM token. Ninety days
   * because that is long enough for a level to have been tested more than
   * once and short enough to still describe the current regime.
   *
   * `useChart` polls the shared cache the Market screen already fills, so on
   * a device that has browsed coins this is usually free. It only runs while
   * the sheet is open — `id` is null otherwise, and the hook resolves to an
   * empty array without a request.
   */
  const watchedId = (priceOf === 'to' ? toToken : fromToken)?.coingeckoId ?? null;
  const { data: watchedSeries } = useChart(kind ? watchedId : null, 90);

  /*
   * ─── THE SUGGESTION LAYER ───────────────────────────────────────────────
   * The app already measured this chart properly — which levels repeat, how
   * often each HELD versus BROKE, the typical daily move — and none of it
   * reached this form. A user faced an empty price box and had to invent a
   * number, which in practice means a round figure near the current price
   * chosen for no reason at all.
   *
   * `adviseOrder` reads the SAME series the panel below renders, so the
   * suggestion and the evidence on screen can never describe different data.
   *
   * Nothing is auto-applied. It fills a button the user presses, and every
   * suggestion carries the counts behind it. An app that silently sets
   * somebody's stop-loss has placed a trade on their behalf.
   */
  /**
   * Load an Autopilot draft into the form fields.
   *
   * ─── IT FILLS, IT DOES NOT SUBMIT ─────────────────────────────────────────
   * The draft lands in the same inputs the user would have typed, so the last
   * action before an order exists is always theirs. It also means every value
   * stays editable — someone who likes the levels but wants a different step
   * count can change one field instead of starting over.
   *
   * `onSwitchKind` moves the sheet to the type the goal implies (protect is a
   * trailing stop, the other two are ladders). Without that, applying a
   * ladder draft while the limit form is open would fill fields nobody can
   * see and look like the button did nothing.
   */
  const applyDraft = useCallback((draft) => {
    if (!draft) return;
    if (draft.priceOf) setPriceOf(draft.priceOf);
    if (draft.direction) setDirection(draft.direction);
    if (Number.isFinite(draft.trailPct)) setTrailPct(String(draft.trailPct));
    if (Number.isFinite(draft.startRate)) setLadderStart(String(draft.startRate));
    if (Number.isFinite(draft.endRate)) setLadderEnd(String(draft.endRate));
    if (Number.isFinite(draft.steps)) setLadderSteps(String(draft.steps));
    onSwitchKind?.(draft.type);
  }, [onSwitchKind]);

  /*
   * Learning-core order tune (trailing distance / stop buffer / ladder step
   * divisor), loaded once per session; null ⇒ today's exact defaults.
   */
  const [learnTune, setLearnTune] = useState(null);
  useEffect(() => {
    let alive = true;
    loadLearningParams()
      .then((d) => alive && setLearnTune(orderTune(d)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const advice = useMemo(
    () => adviseOrder((watchedSeries ?? []).map((d) => d.p), learnTune),
    [watchedSeries, learnTune]
  );

  /*
   * The rate shown next to the input must be in the SAME unit the user is
   * typing, or the live number and the target number are not comparable and
   * the hint actively misleads.
   */
  const liveRate = useMemo(() => {
    const a = prices?.[fromToken?.coingeckoId]?.price;
    const b = prices?.[toToken?.coingeckoId]?.price;
    if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return null;
    return priceOf === 'to' ? b / a : a / b;
  }, [prices, fromToken, toToken, priceOf]);

  /*
   * Token options for the picker, keyed by CONTRACT (or 'native'), never by
   * symbol: a 4,000-row list has duplicate tickers by construction, and two
   * rows both valued "USDT" would make a selection ambiguous. Native coins
   * draw from the bundled SVG marks; everything else is address-keyed, so a
   * scam symbol can never borrow the real token's face.
   *
   * A token with no price feed stays IN the list and is marked off, with the
   * reason in the row: hiding it would leave the user hunting for a token that
   * is right there on the swap screen, with nothing to explain its absence.
   */
  const tokenOptions = useMemo(
    () => universe.map((tk) => {
      const state = priceStateOf(tk);
      const off = chainId !== 'solana' && state === 'none';
      const isNative = tk.native || !tk.address;
      return {
        value: tokenKey(tk),
        label: tk.symbol,
        sublabel:
          !isNative && tk.duplicateSymbol && tk.address
            ? `${tk.name} · ${String(tk.address).slice(0, 6)}…${String(tk.address).slice(-4)}`
            : tk.name,
        ...(isNative ? { symbol: tk.symbol, chain: chainId } : { token: tk, chainId }),
        disabled: off,
        disabledReason: off ? t('orders.pxNone') : undefined
      };
    }),
    [universe, chainId, answered, t]
  );

  /*
   * Every network this app can route on, with the wallet's chain first in the
   * list order only in the sense that it is already selected. Counts arrive
   * from a post-paint effect: `getTokensSync` parses cached lists out of
   * localStorage, and doing that for sixteen chains while opening a sheet
   * would put the parse on the frame the user is waiting for.
   */
  const [tokenCounts, setTokenCounts] = useState({});
  useEffect(() => {
    const id = setTimeout(() => {
      const counts = {};
      for (const cid of EVM_CHAIN_ORDER) counts[cid] = (getTokensSync(cid) ?? []).length;
      setTokenCounts(counts);
    }, 0);
    return () => clearTimeout(id);
  }, []);

  const chainOptions = useMemo(() => chainOptionsFrom(tokenCounts, t), [tokenCounts, t]);

  /* The two legs, by symbol. Kept as plain strings because the price-target
     inputs, the segmented control and the ladder preview all name them. */
  const fromSym = fromToken?.symbol ?? '';
  const toSym = toToken?.symbol ?? '';

  // Which symbol is being priced, and in what.
  const baseSym = priceOf === 'to' ? toSym : fromSym;
  const quoteSym = priceOf === 'to' ? fromSym : toSym;
  const fromState = priceStateOf(fromToken);
  const toState = priceStateOf(toToken);
  const canCreate = fromState === 'ok' && toState === 'ok';
  const priceState = fromState === 'ok' ? toState : fromState;

  /*
   * ─── TWO EXECUTION MODES FOR A LIMIT ORDER ─────────────────────────────
   * keeper — the order is signed on-chain and the network fills it (CoW
   *          solvers on EVM, Jupiter Trigger on Solana). The app does not
   *          need to be open, and no price feed is needed.
   * watch  — the server watches the price, notifies, and the user confirms
   *          each swap with one tap. Nothing is sent before that confirmation.
   * Solana is keeper-only: the watch path is priced by CoinGecko ids, which
   * Solana tokens do not reliably have.
   */
  const kc = keeperCopyFor(i18n?.language);
  const isSolanaNet = chainId === 'solana';
  const [execMode, setExecMode] = useState('keeper');
  const [keeperBusy, setKeeperBusy] = useState('');
  const [keeperErr, setKeeperErr] = useState(null);
  const mode = isSolanaNet ? 'keeper' : execMode;
  const keeperAvailable = kind === 'limit'
    && (isSolanaNet
      ? Boolean(fromToken?.address && toToken?.address)
      : cowSupports(chainId) && Boolean(fromToken && toToken));
  const fromNative = isNativeTok(fromToken);
  const keeperTokensOk = Boolean(fromToken && toToken) && fromSym !== toSym;
  const effectiveKeeper = kind === 'limit' && mode === 'keeper';
  const readiness = useKeeperReadiness(chainId, effectiveKeeper);
  const keeperSubmission = useRef(false);
  const keeperCheck = useRef(null);
  useEffect(() => () => keeperCheck.current?.abort(), [chainId, kind, mode, fromKey, toKey, amount, target, expiryKey]);
  const keeperInputs = keeperInputReview({ fromToken, toToken, amountIn: amount, targetRate: target });
  const canCreateKeeper = keeperAvailable && keeperTokensOk && !keeperInputs.error && !keeperBusy && readiness.canRequestSignature;
  const chainOptionsWithSolana = useMemo(
    () => [...chainOptions, { value: 'solana', label: 'Solana', sublabel: 'SPL · Jupiter Trigger', symbol: 'SOL' }],
    [chainOptions]
  );

  /*
   * PLACING A KEEPER ORDER. Every step that touches money is in the lib, and
   * each one fails closed: a wrong network, a refused signature or a relay
   * error stops the flow with a code, and nothing is recorded as placed.
   * Only a relayed, signed order becomes a local order row.
   */
  const placeKeeper = async () => {
    if (keeperSubmission.current) return;
    if (keeperInputs.error) { setKeeperErr(keeperInputs.error); return; }
    keeperSubmission.current = true;
    setKeeperErr(null);
    setKeeperBusy(kc.stageCheck);
    try {
      // Read again on explicit action, before wrapping, approval or signing.
      const check = new AbortController();
      keeperCheck.current = check;
      const latest = await readKeeperReadiness(chainId, { signal: check.signal });
      if (check.signal.aborted || document.hidden || !canUseKeeperReadiness(latest, chainId)) throw new Error('READINESS_NOT_VERIFIED');
      setKeeperBusy(fromNative && !isSolanaNet ? kc.stageWrap : kc.stageApprove);
      let keeper;
      if (isSolanaNet) {
        const { solanaAddress } = await import('../lib/solanaWallet');
        const maker = solanaAddress();
        if (!maker) throw new Error('WALLET_REQUIRED');
        setKeeperBusy(kc.stageSign);
        const res = await createSolanaKeeperOrder({
          wallet: maker,
          inputMint: fromToken.address,
          outputMint: toToken.address,
          inputDecimals: fromToken.decimals,
          outputDecimals: toToken.decimals,
          amountIn: amount,
          minOut: target,
          expiredAt: Math.floor((Date.now() + LIMIT_EXPIRY_OPTIONS[expiryKey]) / 1000)
        });
        if (!res.ok) throw new Error(res.error);
        keeper = { provider: 'jupiter', orderKey: res.orderKey, maker, chainId: SOLANA_CHAIN_ID, explorerUrl: res.explorerUrl };
      } else {
        if (!wallet.address) throw new Error('WALLET_REQUIRED');
        if (wallet.chainId && Number(wallet.chainId) !== Number(chainId)) {
          try {
            await wallet.switchChain?.(chainId);
          } catch {
            throw new Error('WRONG_NETWORK');
          }
        }
        const signer = wallet.getSigner?.();
        if (!signer) throw new Error('WALLET_REQUIRED');
        setKeeperBusy(kc.stageSign);
        const res = await placeCowKeeperOrder({
          signer,
          owner: wallet.address,
          chainId,
          fromToken,
          toToken,
          amountIn: amount,
          minOut: target,
          expiryMs: LIMIT_EXPIRY_OPTIONS[expiryKey],
          wrapNative: fromNative
        });
        if (!res.ok) throw new Error(res.error);
        keeper = { provider: 'cow', chainId, uid: res.uid, explorerUrl: res.explorerUrl };
      }
      onSubmit({
        type: 'limit',
        chainId: isSolanaNet ? SOLANA_CHAIN_ID : chainId,
        fromToken,
        toToken,
        amountIn: amount,
        targetRate: target,
        direction: 'above',
        priceOf: 'from',
        expiryKey,
        maxFeeBps: maxFeeBps ? Number(maxFeeBps) : undefined,
        keeper
      });
    } catch (err) {
      const code = String(err?.message || '');
      setKeeperErr(kc.err[code] ? code : 'GENERIC');
    } finally {
      keeperSubmission.current = false;
      setKeeperBusy('');
    }
  };

  if (!kind) return null;

  const watchDraft = {
    type: kind,
    chainId,
    fromToken,
    toToken,
    amountIn: amount,
    targetRate: target,
    direction,
    priceOf,
    interval,
    totalRuns: Number(runs),
    trailPct: Number(trailPct),
    takeProfitRate: Number(takeProfit),
    stopLossRate: Number(stopLoss),
    startRate: Number(ladderStart),
    endRate: Number(ladderEnd),
    steps: Number(ladderSteps),
    slices: Number(twapSlices),
    windowMin: Number(twapWindow),
    driftPct: Number(rebalanceDrift),
    goalId: kind === 'dca' && goalId ? goalId : undefined,
    /*
     * LEVEL 1 — expiry and fee cap for limit orders.
     * These are only meaningful for `type: 'limit'`; the
     * createOrder function ignores them for other types.
     */
    expiryKey: kind === 'limit' ? expiryKey : undefined,
    maxFeeBps: kind === 'limit' && maxFeeBps ? Number(maxFeeBps) : undefined
  };
  // Keep unfilled fields empty in the review instead of displaying Number('') as zero.
  const reviewDraft = { ...watchDraft, totalRuns: runs, trailPct, takeProfitRate: takeProfit,
    stopLossRate: stopLoss, startRate: ladderStart, endRate: ladderEnd, steps: ladderSteps,
    slices: twapSlices, windowMin: twapWindow, driftPct: rebalanceDrift };
  const watchDraftError = validateOrder(watchDraft);
  const setupInputsReady = effectiveKeeper ? canCreateKeeper : canCreate && !watchDraftError;
  const inputIssue = String(amount).trim() === '' ? null : effectiveKeeper
    ? (!fromToken || !toToken ? 'BAD_TOKENS' : !keeperTokensOk ? 'SAME_TOKEN' : keeperInputs.error || (!keeperAvailable ? 'UNSUPPORTED_CHAIN' : !readiness.canRequestSignature ? 'READINESS_NOT_VERIFIED' : null))
    : watchDraftError || (!canCreate ? 'PRICE_UNAVAILABLE' : null);

  return (
    <Sheet open onClose={onClose} title={t(`orders.new.${kind}`)} className="ord-creation-sheet">
      <div className="stack" style={{ gap: 14 }}>
        <OrderSetupProgress pairReady={keeperTokensOk} inputsReady={setupInputsReady} keeper={effectiveKeeper} locale={i18n?.language} />
        {/*
          ─── THE NETWORK PICKER ────────────────────────────────────────────
          With per-network marks, and each row saying how many tokens that
          chain offers. Eleven of the sixteen networks used to be unreachable
          from this screen entirely, because the chain was inherited from the
          wallet.
        */}
        <label className="ord-field">
          <span className="faint">{t('orders.network')}</span>
          <ModernSelect
            value={String(chainId)}
            onChange={(v) => setChainId(v === 'solana' ? 'solana' : Number(v))}
            options={kind === 'limit' ? chainOptionsWithSolana : chainOptions}
            title={t('orders.network')}
            placeholder={t('orders.network')}
            ariaLabel={t('orders.network')}
            testId="ord-chain-select"
          />
        </label>

        <div className="row" style={{ gap: 8 }}>
          <label className="ord-field" style={{ flex: 1, minWidth: 0 }}>
            <span className="faint">{t('orders.from')}</span>
            <ModernSelect
              value={fromKey}
              onChange={pickOn('from')}
              options={tokenOptions}
              title={t('orders.from')}
              placeholder={t('orders.from')}
              ariaLabel={t('orders.from')}
              testId="ord-from-select"
              searchable
            />
          </label>
          <label className="ord-field" style={{ flex: 1, minWidth: 0 }}>
            <span className="faint">{t('orders.to')}</span>
            <ModernSelect
              value={toKey}
              onChange={pickOn('to')}
              options={tokenOptions}
              title={t('orders.to')}
              placeholder={t('orders.to')}
              ariaLabel={t('orders.to')}
              testId="ord-to-select"
              searchable
            />
          </label>
        </div>

        {/*
          WHETHER THIS PAIR CAN ACTUALLY BE WATCHED.

          The rule is not "the price exists somewhere" — it is "the server can
          price this contract", which is a different and specific question.
          Saying so next to the pickers, before anything is typed into the rest
          of the form, is the difference between a token that is unavailable
          and a token that looks perfectly normal until the Create button
          refuses.
        */}
        <div className={`ord-price-state is-${priceState}`}>
          <span className="ord-price-dot" aria-hidden="true" />
          {priceState === 'ok'
            ? t('orders.pxOk')
            : priceState === 'checking'
              ? t('orders.pxChecking')
              : t('orders.pxNone')}
        </div>
        {priceState === 'none' && <p className="ord-warn">{t('orders.typeUnorderable')}</p>}

        <label className="ord-field">
          <span className="faint">{t('orders.amount')}</span>
          <input type="number" inputMode="decimal" value={amount}
                 onChange={(e) => setAmount(e.target.value)} placeholder="0.0" />
        </label>

        {kind === 'limit' && (
          /*
           * ─── TWO WAYS TO RUN A LIMIT ORDER, ONE CONTROL ────────────────────
           * «سفارش محدود دو تب اجرای خودکار و رصد قیمت — هر دو تب را مدرن با
           * اندازه و فاصله درست انجام بده.»
           *
           * A real tablist, not two loose buttons: the switch decides WHICH
           * FORM follows it, so it is the same pattern as the market strip —
           * `role="tab"`, `aria-selected`, a roving tabindex and the arrow keys
           * mirrored for Farsi. What changed is the drawing: equal-height
           * plates that stack the glyph over a two-line label, one shared
           * moving plate, and a spacing scale that stays readable at 320px.
           *
           * The marks are DRAWN, not typed: «⚡» and «◎» arrived as platform
           * artwork with their own weight and baseline and could not inherit
           * the accent of the chosen plate (the same rule the market screen
           * follows — see MarketGlyphs.jsx).
           */
          <div className="ord-mode" role="group" aria-label={kc.mode1Title} data-mode={mode}>
            <div
              className="ord-execution-tabs"
              role="tablist"
              aria-label={kc.mode1Title}
              data-page-tabs
              onKeyDown={(event) => {
                if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
                event.preventDefault();
                const options = [
                  { id: 'keeper', disabled: !keeperAvailable },
                  { id: 'watch', disabled: isSolanaNet }
                ].filter((option) => !option.disabled);
                if (!options.length) return;
                const here = options.findIndex((option) => option.id === mode);
                const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
                const step = event.key === 'ArrowRight' ? (rtl ? -1 : 1) : event.key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0;
                const pick = event.key === 'Home'
                  ? options[0]
                  : event.key === 'End'
                    ? options[options.length - 1]
                    : options[Math.max(0, Math.min(options.length - 1, (here < 0 ? 0 : here) + step))];
                if (!pick) return;
                (pick.id === 'keeper' ? setExecMode('keeper') : setExecMode('watch'));
                requestAnimationFrame(() => {
                  event.currentTarget.querySelector(`[data-exec="${pick.id}"]`)?.focus();
                });
              }}
            >
              <span className="ord-exec-thumb" aria-hidden="true" />
              <button
                type="button"
                role="tab"
                data-exec="keeper"
                className={'ord-exec-option' + (mode === 'keeper' ? ' active' : '')}
                disabled={!keeperAvailable}
                tabIndex={mode === 'keeper' ? 0 : -1}
                aria-label={kc.mode1Title}
                aria-selected={mode === 'keeper'}
                onClick={() => setExecMode('keeper')}
              >
                <span className="ord-exec-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M13 2 4.5 13.2H11l-1 8.8 8.5-11.2H12z" />
                  </svg>
                </span>
                <span className="ord-exec-copy">
                  <b>{t('ordersExecution.automatic')}</b>
                  <small>{t('ordersExecution.automaticHint')}</small>
                </span>
              </button>
              <button
                type="button"
                role="tab"
                data-exec="watch"
                className={'ord-exec-option' + (mode === 'watch' ? ' active' : '')}
                disabled={isSolanaNet}
                tabIndex={mode === 'watch' ? 0 : -1}
                aria-label={kc.mode2Title}
                aria-selected={mode === 'watch'}
                onClick={() => setExecMode('watch')}
              >
                <span className="ord-exec-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="3" />
                    <circle cx="12" cy="12" r="7.2" strokeDasharray="2.4 3" />
                    <path d="M12 2.2v2.1M12 19.7v2.1M2.2 12h2.1M19.7 12h2.1" />
                  </svg>
                </span>
                <span className="ord-exec-copy">
                  <b>{t('ordersExecution.watch')}</b>
                  <small>{t('ordersExecution.watchHint')}</small>
                </span>
              </button>
            </div>
            <p className="ord-mode-note">
              {mode === 'keeper' ? (isSolanaNet ? kc.solanaNote : kc.mode1Body) : kc.mode2Body}
            </p>
            {mode === 'keeper' && !isSolanaNet && <p className="ord-mode-note is-quiet">{kc.mode1Note}</p>}
            {mode === 'keeper' && !keeperAvailable && <p className="ord-warn">{kc.modeUnavailable}</p>}
            {effectiveKeeper && <KeeperReadiness state={readiness.state} refresh={readiness.refresh} chainId={chainId} targetSymbol={fromSym} locale={i18n?.language} />}
          </div>
        )}

        {/*
          ─── AUTOPILOT, ABOVE THE MANUAL FIELDS ────────────────────────────
          Placed here on purpose: after the tokens and the amount (which it
          needs) and BEFORE the type-specific inputs (which it fills in). A
          suggestion offered after the user has already typed the numbers is
          a correction, not a shortcut.

          Only on the price-triggered forms. A DCA plan is a schedule, not a
          price decision, so there is nothing here for Autopilot to measure.
        */}
        {kind !== 'dca' && kind !== 'twap' && !effectiveKeeper && (
          <AutopilotPanel
            series={(watchedSeries ?? []).map((d) => d.p)}
            fromToken={fromToken}
            toToken={toToken}
            amountIn={amount}
            chainId={chainId}
            onApply={applyDraft}
          />
        )}

        {effectiveKeeper ? (
          <>
            <label className="ord-field">
              <span className="faint">{kc.minRateLabel}</span>
              <input type="number" inputMode="decimal" value={target}
                     onChange={(e) => setTarget(e.target.value)} placeholder="0.0" />
            </label>

            {liveRate != null && (
              <p className="faint">
                {t('orders.currentRate')} 1 {fromSym} = <span className="mono">{fmtQty(liveRate)}</span> {toSym}
              </p>
            )}

            <label className="ord-field">
              <span className="faint">{t('orders.level1.expiryLabel')}</span>
              <div className="segmented" style={{ marginTop: 4 }}>
                {Object.keys(LIMIT_EXPIRY_OPTIONS).map((key) => (
                  <button
                    key={key}
                    className={expiryKey === key ? 'active' : ''}
                    onClick={() => setExpiryKey(key)}
                    aria-pressed={expiryKey === key}
                    style={{ isolation: 'isolate', minHeight: 44 }}
                  >
                    {expiryKey === key && <SegIndicator id={`ord-kexpiry-${key}`} />}
                    {t(`orders.level1.expiry_${key}`)}
                  </button>
                ))}
              </div>
            </label>

            {Number(target) > 0 && Number(amount) > 0 && (
              <div className="card" style={{ padding: '10px 12px', marginTop: 4 }}>
                <span className="faint" style={{ fontSize: 12 }}>{t('orders.level1.estimatedOutput')}</span>
                <p className="mono" style={{ margin: '4px 0 0', fontSize: 14 }}>
                  {keeperInputs.minimumOut == null ? '—' : `≥ ${keeperInputs.minimumOut} ${toSym}`}
                </p>
              </div>
            )}

            {fromNative && !isSolanaNet && (
              <div className="card" style={{ padding: '10px 12px', marginTop: 4, borderColor: '#FFB300' }}>
                <p className="ord-warn" style={{ margin: 0 }}>{kc.nativeWarn}</p>
              </div>
            )}

            <p className="faint" style={{ lineHeight: 1.7 }}>
              {t('orders.willSwap', { from: fromSym, to: toSym })}
            </p>
          </>
        ) : kind === 'limit' ? (
          <>
            {/*
              WHICH TOKEN AM I WATCHING?
              This is the fix for "buy when it rises doesn't work". The rate is
              always "1 FROM = ? TO", so a user buying BNB with USDT had to
              enter the reciprocal (0.00142857) and pick the OPPOSITE direction
              to express "when BNB goes above 700". Unusable, and easy to set
              backwards by accident.
              Letting them choose which side is priced means they always type
              the number they actually have in mind.
            */}
            <label className="ord-field">
              <span className="faint">{t('orders.watch')}</span>
              <select value={priceOf} onChange={(e) => setPriceOf(e.target.value)}>
                <option value="from">{t('orders.priceOfFrom', { sym: fromSym })}</option>
                <option value="to">{t('orders.priceOfTo', { sym: toSym })}</option>
              </select>
            </label>

            {/*
              ─── REAL BUG, REPORTED ────────────────────────────────────────
              «بعضی از دکمه‌هاش وقتی فعالند رنگش تغییر نمی‌کند، مثلاً قیمت افت
              می‌کند یا بالا می‌رود».

              `.segmented button.active` sets ONE thing: `color: #000`. The
              coloured pill behind it is a separate element, SegIndicator, and
              this control never rendered it. So selecting "price falls to"
              turned the label black — on a near-black panel. The selection was
              not merely hard to see, it was LESS visible than the unselected
              state, which is why it read as "the button does nothing".

              This is the same defect that was found on the Buy tabs. It is
              dangerous here in a way it was not there: getting the direction
              backwards means the alert fires at the opposite of the intended
              price. Wiring check #26 now asserts every `.segmented` control in
              the app renders an indicator, so this class of bug cannot come
              back one screen at a time.

              The tick is belt and braces, and it is added once in CSS
              (`.segmented button.active::before`) rather than per screen, so
              every segmented control in the app gains it together. A gradient
              alone reads as decoration to some people — and to anyone with a
              colour-vision deficiency; an explicit ✓ plus `aria-pressed` says
              "chosen" with no colour required at all.
            */}
            <div className="segmented">
              {['below', 'above'].map((d) => (
                <button
                  key={d}
                  className={direction === d ? 'active' : ''}
                  onClick={() => setDirection(d)}
                  aria-pressed={direction === d}
                  style={{ isolation: 'isolate' }}
                >
                  {direction === d && <SegIndicator id="ord-dir" />}
                  {t(`orders.dir.${d}`)}
                </button>
              ))}
            </div>

            <label className="ord-field">
              <span className="faint">{t('orders.targetRate', { base: baseSym, quote: quoteSym })}</span>
              <input type="number" inputMode="decimal" value={target}
                     onChange={(e) => setTarget(e.target.value)} placeholder="0.0" />
            </label>

            {/* Live rate in the same unit, so the target can be sanity-checked
                against it at a glance. */}
            {liveRate != null && (
              <p className="faint">
                {t('orders.currentRate')} 1 {baseSym} = <span className="mono">{fmtQty(liveRate)}</span> {quoteSym}
              </p>
            )}

            {/* What this price has done before. Renders nothing when the
                token has too little history to say anything honest. */}
            <HistoryPanel series={(watchedSeries ?? []).map((d) => d.p)} days={90} compact />

            {/*
              EXPIRY SELECTOR — how long the order stays active.
              Three fixed options (1h, 24h, 7d) rather than a free-form
              field: a limit set months ago is litter that fires at the
              worst moment. The user can always create a new one.
            */}
            <label className="ord-field">
              <span className="faint">{t('orders.level1.expiryLabel')}</span>
              <div className="segmented" style={{ marginTop: 4 }}>
                {Object.keys(LIMIT_EXPIRY_OPTIONS).map((key) => (
                  <button
                    key={key}
                    className={expiryKey === key ? 'active' : ''}
                    onClick={() => setExpiryKey(key)}
                    aria-pressed={expiryKey === key}
                    style={{ isolation: 'isolate', minHeight: 44 }}
                  >
                    {expiryKey === key && <SegIndicator id={`ord-expiry-${key}`} />}
                    {t(`orders.level1.expiry_${key}`)}
                  </button>
                ))}
              </div>
            </label>

            {/*
              ESTIMATED OUTPUT — shown at the limit price, not the market
              price. The user typed a target; the estimate must match that
              target, or they will see a number that disagrees with the
              order they are creating.
            */}
            {Number(target) > 0 && Number(amount) > 0 && (
              <div className="card" style={{ padding: '10px 12px', marginTop: 4 }}>
                <span className="faint" style={{ fontSize: 12 }}>
                  {t('orders.level1.estimatedOutput')}
                </span>
                <p className="mono" style={{ margin: '4px 0 0', fontSize: 14 }}>
                  {(() => {
                    const minOut = computeMinAmountOut(
                      { type: 'limit', targetRate: Number(target), priceOf, amountIn: amount },
                      Number(amount),
                      Number(toToken?.decimals ?? 18)
                    );
                    return minOut != null ? `${fmtQty(minOut)} ${toSym}` : '—';
                  })()}
                </p>
              </div>
            )}

            <p className="faint" style={{ lineHeight: 1.7 }}>
              {t('orders.willSwap', { from: fromSym, to: toSym })}
            </p>
          </>
        ) : kind === 'bracket' ? (
          <>
            {/*
              BRACKET / OCO — take-profit and stop-loss as ONE order.
              The trap this replaces is setting them as two separate limit
              orders: both stay live, so a volatile day can fill BOTH and the
              user sells the same position twice. `advanceOrder` closes the
              whole bracket when either side fires.
            */}
            <label className="ord-field">
              <span className="faint">{t('orders.watch')}</span>
              <select value={priceOf} onChange={(e) => setPriceOf(e.target.value)}>
                <option value="from">{t('orders.priceOfFrom', { sym: fromSym })}</option>
                <option value="to">{t('orders.priceOfTo', { sym: toSym })}</option>
              </select>
            </label>

            <label className="ord-field">
              <span className="faint">{t('orders.takeProfit', { base: baseSym, quote: quoteSym })}</span>
              <input type="number" inputMode="decimal" value={takeProfit}
                     onChange={(e) => setTakeProfit(e.target.value)} placeholder="0.0" />
            </label>
            <label className="ord-field">
              <span className="faint">{t('orders.stopLoss', { base: baseSym, quote: quoteSym })}</span>
              <input type="number" inputMode="decimal" value={stopLoss}
                     onChange={(e) => setStopLoss(e.target.value)} placeholder="0.0" />
            </label>

            {liveRate != null && (
              <p className="faint">
                {t('orders.currentRate')} 1 {baseSym} = <span className="mono">{fmtQty(liveRate)}</span> {quoteSym}
              </p>
            )}

            {/* The suggestion, with the counts that produced it. */}
            {advice.bracket && (
              <div className="card" style={{ padding: 11 }}>
                <p className="section-label" style={{ marginBottom: 6 }}>{t('orders.suggestTitle')}</p>
                <p className="muted" style={{ fontSize: 12.2, margin: '0 0 8px', lineHeight: 1.8 }}>
                  {t('orders.suggestBracket', {
                    tp: fmtQty(advice.bracket.takeProfit),
                    sl: fmtQty(advice.bracket.stopLoss),
                    rTouches: advice.bracket.evidence.resistanceTouches,
                    rHeld: advice.bracket.evidence.resistanceHeld,
                    rTested: advice.bracket.evidence.resistanceTested,
                    sHeld: advice.bracket.evidence.supportHeld,
                    sTested: advice.bracket.evidence.supportTested,
                    ratio: advice.bracket.ratio.toFixed(1)
                  })}
                </p>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setTakeProfit(String(advice.bracket.takeProfit));
                    setStopLoss(String(advice.bracket.stopLoss));
                  }}
                >
                  {t('orders.useSuggestion')}
                </button>
              </div>
            )}
            {!advice.ready && (
              <p className="faint">{t('orders.notEnoughHistory', { n: advice.samples, need: advice.minSamples })}</p>
            )}

            <HistoryPanel series={(watchedSeries ?? []).map((d) => d.p)} days={90} compact />
            <p className="faint" style={{ lineHeight: 1.7 }}>{t('orders.bracketNote')}</p>
          </>
        ) : kind === 'ladder' ? (
          <>
            {/*
              LADDER — scale out (or in) across a price range instead of
              guessing one exit. Only the NEXT unfilled rung is ever evaluated,
              so one big jump cannot fire a burst of notifications for a
              position that can only be sold once per signature.
            */}
            <label className="ord-field">
              <span className="faint">{t('orders.watch')}</span>
              <select value={priceOf} onChange={(e) => setPriceOf(e.target.value)}>
                <option value="from">{t('orders.priceOfFrom', { sym: fromSym })}</option>
                <option value="to">{t('orders.priceOfTo', { sym: toSym })}</option>
              </select>
            </label>

            <div className="segmented">
              {['below', 'above'].map((d) => (
                <button
                  key={d}
                  className={direction === d ? 'active' : ''}
                  onClick={() => setDirection(d)}
                  aria-pressed={direction === d}
                  style={{ isolation: 'isolate' }}
                >
                  {direction === d && <SegIndicator id="ord-ladder-dir" />}
                  {t(`orders.dir.${d}`)}
                </button>
              ))}
            </div>

            <div className="row" style={{ gap: 8 }}>
              <label className="ord-field">
                <span className="faint">{t('orders.ladderStart')}</span>
                <input type="number" inputMode="decimal" value={ladderStart}
                       onChange={(e) => setLadderStart(e.target.value)} placeholder="0.0" />
              </label>
              <label className="ord-field">
                <span className="faint">{t('orders.ladderEnd')}</span>
                <input type="number" inputMode="decimal" value={ladderEnd}
                       onChange={(e) => setLadderEnd(e.target.value)} placeholder="0.0" />
              </label>
            </div>

            <label className="ord-field">
              <span className="faint">{t('orders.ladderSteps')}</span>
              <input type="number" inputMode="numeric" value={ladderSteps}
                     onChange={(e) => setLadderSteps(e.target.value)}
                     min={LADDER_MIN_STEPS} max={LADDER_MAX_STEPS} />
            </label>

            {/*
              The actual rungs, priced out. A range plus a step count is
              abstract; four concrete prices with the amount beside each is the
              thing the user is agreeing to, and it makes an inverted range
              obvious before the order is created rather than after.
            */}
            {(() => {
              const preview = {
                steps: Number(ladderSteps),
                startRate: Number(ladderStart),
                endRate: Number(ladderEnd),
                direction,
                amountIn: amount
              };
              const rungs = ladderRungs(preview);
              if (!rungs.length || !(Number(amount) > 0)) return null;
              return (
                <div className="card" style={{ padding: 11 }}>
                  <p className="section-label" style={{ marginBottom: 6 }}>{t('orders.ladderPreview')}</p>
                  {rungs.map((r, i) => (
                    <div className="row-between" key={r}>
                      <span className="faint">{t('orders.rungN', { n: i + 1 })}</span>
                      <span className="mono" style={{ fontSize: 12 }}>
                        {fmtQty(ladderPortion(preview, i))} {fromSym} @ {fmtQty(r)}
                      </span>
                    </div>
                  ))}
                </div>
              );
            })()}

            {advice.ladder && (
              <div className="card" style={{ padding: 11 }}>
                <p className="section-label" style={{ marginBottom: 6 }}>{t('orders.suggestTitle')}</p>
                <p className="muted" style={{ fontSize: 12.2, margin: '0 0 8px', lineHeight: 1.8 }}>
                  {t('orders.suggestLadder', {
                    start: fmtQty(advice.ladder.startRate),
                    end: fmtQty(advice.ladder.endRate),
                    steps: advice.ladder.steps,
                    held: advice.ladder.evidence.resistanceHeld,
                    tested: advice.ladder.evidence.resistanceTested
                  })}
                </p>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setLadderStart(String(advice.ladder.startRate));
                    setLadderEnd(String(advice.ladder.endRate));
                    setLadderSteps(String(advice.ladder.steps));
                    setDirection(advice.ladder.direction);
                  }}
                >
                  {t('orders.useSuggestion')}
                </button>
              </div>
            )}

            <HistoryPanel series={(watchedSeries ?? []).map((d) => d.p)} days={90} compact />
            <p className="faint" style={{ lineHeight: 1.7 }}>{t('orders.ladderNote')}</p>
          </>
        ) : kind === 'twap' ? (
          <>
            <label className="ord-field">
              <span className="faint">{t('orders.twapSlices')}</span>
              <input type="number" inputMode="numeric" value={twapSlices}
                     onChange={(e) => setTwapSlices(e.target.value)}
                     min={TWAP_MIN_SLICES} max={TWAP_MAX_SLICES} />
            </label>
            <label className="ord-field">
              <span className="faint">{t('orders.twapWindow')}</span>
              <input type="number" inputMode="numeric" value={twapWindow}
                     onChange={(e) => setTwapWindow(e.target.value)}
                     min={TWAP_MIN_WINDOW_MIN} max={TWAP_MAX_WINDOW_MIN} />
            </label>
            <p className="faint" style={{ lineHeight: 1.7 }}>{t('orders.twapNote')}</p>
          </>
        ) : kind === 'rebalance' ? (
          <>
            <label className="ord-field">
              <span className="faint">{t('orders.watch')}</span>
              <select value={priceOf} onChange={(e) => setPriceOf(e.target.value)}>
                <option value="from">{t('orders.priceOfFrom', { sym: fromSym })}</option>
                <option value="to">{t('orders.priceOfTo', { sym: toSym })}</option>
              </select>
            </label>
            <label className="ord-field">
              <span className="faint">{t('orders.targetRate', { base: baseSym, quote: quoteSym })}</span>
              <input type="number" inputMode="decimal" value={target}
                     onChange={(e) => setTarget(e.target.value)} placeholder="0.0" />
            </label>
            <label className="ord-field">
              <span className="faint">{t('orders.rebalanceDrift')}</span>
              <input type="number" inputMode="decimal" value={rebalanceDrift}
                     onChange={(e) => setRebalanceDrift(e.target.value)}
                     min={REBALANCE_MIN_DRIFT} max={REBALANCE_MAX_DRIFT} />
            </label>
            {liveRate != null && (
              <p className="faint">
                {t('orders.currentRate')} 1 {baseSym} = <span className="mono">{fmtQty(liveRate)}</span> {quoteSym}
              </p>
            )}
            <p className="faint" style={{ lineHeight: 1.7 }}>{t('orders.rebalanceNote')}</p>
          </>
        ) : kind === 'trailing' ? (
          <>
            {/*
              WHICH SIDE IS BEING WATCHED.
              Same reasoning as the limit form: the raw rate is always
              "1 FROM = ? TO", so without this choice a user watching the token
              they are buying would be reasoning about a reciprocal.
            */}
            <label className="ord-field">
              <span className="faint">{t('orders.watch')}</span>
              <select value={priceOf} onChange={(e) => setPriceOf(e.target.value)}>
                <option value="from">{t('orders.priceOfFrom', { sym: fromSym })}</option>
                <option value="to">{t('orders.priceOfTo', { sym: toSym })}</option>
              </select>
            </label>

            {/*
              Presets cover what people actually pick, while the number input
              stays available. Typing a percentage on a phone keypad is the
              step where a slip of one digit turns a 10% stop into 1%.
            */}
            <div className="segmented">
              {['5', '10', '15', '20'].map((v) => (
                <button
                  key={v}
                  className={trailPct === v ? 'active' : ''}
                  onClick={() => setTrailPct(v)}
                  aria-pressed={trailPct === v}
                  style={{ isolation: 'isolate' }}
                >
                  {trailPct === v && <SegIndicator id="ord-trail" />}
                  {v}%
                </button>
              ))}
            </div>

            <label className="ord-field">
              <span className="faint">{t('orders.trailPct')}</span>
              <input type="number" inputMode="decimal" value={trailPct}
                     onChange={(e) => setTrailPct(e.target.value)}
                     min={TRAIL_MIN_PCT} max={TRAIL_MAX_PCT} step="0.5" />
            </label>

            <p className="faint" style={{ lineHeight: 1.7 }}>{t('orders.trailHint')}</p>

            {/*
              Say where this is tracked, before it is created.
              
              A trailing stop needs a peak that only moves one way, which means
              per-order state the server would have to keep. Our cron runs once
              a day on the free plan, and a trailing stop checked daily is not
              a trailing stop - it would miss the whole move. Rather than ship
              something that looks live and is not, this one is app-open only
              and says so.
            */}
            <p className="notice">{t('orders.trailScope')}</p>

            {/* Show where the stop would sit if the price never moved again,
                so the abstraction becomes a concrete number before saving. */}
            {liveRate != null && Number(trailPct) > 0 && (
              <p className="faint">
                {t('orders.currentRate')} 1 {baseSym} = <span className="mono">{fmtQty(liveRate)}</span> {quoteSym}
                {' · '}
                {t('orders.stopAt')}{' '}
                <span className="mono">{fmtQty(liveRate * (1 - Number(trailPct) / 100))}</span>
              </p>
            )}
          </>
        ) : (
          <>
            {goal && <label className="ord-field"><span className="faint">{t('orders.goalLink')}</span><select value={goalId} onChange={(e) => setGoalId(e.target.value)}><option value="">{t('orders.noGoalLink')}</option><option value={goal.id}>{t('orders.currentGoal')}</option></select></label>}
            <label className="ord-field">
              <span className="faint">{t('orders.interval')}</span>
              <select value={interval} onChange={(e) => setInterval(e.target.value)}>
                {Object.keys(DCA_INTERVALS).map((k) => (
                  <option key={k} value={k}>{t(`orders.every.${k}`)}</option>
                ))}
              </select>
            </label>
            <label className="ord-field">
              <span className="faint">{t('orders.runs')}</span>
              <input type="number" inputMode="numeric" value={runs}
                     onChange={(e) => setRuns(e.target.value)} min="1" max="365" />
            </label>
            {Number(amount) > 0 && Number(runs) > 0 && (
              <p className="faint">
                {t('orders.dcaTotal', {
                  total: fmtQty(Number(amount) * Number(runs)),
                  symbol: fromSym
                })}
              </p>
            )}
          </>
        )}

        <OrderReviewSummary draft={reviewDraft} keeper={effectiveKeeper} minimumOut={keeperInputs.minimumOut}
          inputError={inputIssue} networkName={isSolanaNet ? 'Solana' : EVM_CHAINS[chainId]?.name || `#${chainId}`}
          locale={i18n?.language} t={t} />

        <button
          className="btn btn-primary"
          disabled={effectiveKeeper ? !canCreateKeeper : !canCreate || Boolean(watchDraftError)}
          onClick={() =>
            effectiveKeeper ? placeKeeper() : onSubmit(watchDraft)
          }
        >
          {effectiveKeeper ? (fromNative && !isSolanaNet ? kc.wrapAndPlace : kc.placeKeeper) : t('orders.create')}
        </button>
        {keeperBusy && <p className="faint" role="status">{keeperBusy}</p>}
        {keeperErr && <p className="ord-warn" role="alert">{kc.err[keeperErr] || kc.errGeneric}</p>}
      </div>
    </Sheet>
  );
}
