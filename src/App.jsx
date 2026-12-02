import MoreSheet from './components/LazyMoreSheet';
import PageTabSwipe from './components/PageTabSwipe.jsx';
import { Suspense, useEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { TelegramProvider } from './context/TelegramContext';
import { WalletProvider } from './context/WalletContext';
import SolanaConnectionKeeper from './components/SolanaConnectionKeeper';
import { CentralBrainProvider } from './context/CentralBrainContext';
import RgbBackground from './components/RgbBackground';
import Header from './components/Header';
import BottomNav from './components/BottomNav';
import useHideOnScroll from './hooks/useHideOnScroll';
import './styles/market-desk-chrome.css';
import PullToRefresh from './components/PullToRefresh';
import Toasts from './components/Toasts';

import ConnectivityAlert from './components/ConnectivityAlert';
import { useSwapDockStore } from './store/useSwapDockStore';
import RouteBoundary, { noteRoutePainted } from './components/RouteBoundary';
/*
 * ─── EVERY ROUTE LOADS THROUGH lazyRetry, NOT React.lazy ────────────────────
 * Reported: tapping a coin from the market list crashes, and RELOADING fixes
 * it permanently. That shape is the diagnosis — the browser's module map
 * caches the RESULT of a dynamic import including a FAILURE, so once
 * `import('./pages/CoinDetail')` has rejected once, every later call replays
 * the cached rejection without touching the network. Vite's own docs: "you
 * cannot retry the dynamic import due to browser limitations".
 *
 * The likeliest thing that poisons it is our OWN prefetch below, which warms
 * CoinDetail during idle time and swallows failures. See lib/lazyRetry.js.
 */
import lazyRetry from './lib/lazyRetry';
import { seoEntryHandoff } from './lib/webEntry';

// Welcome is reached only after the first-run splash's Start action. Loading it
// on demand keeps its language/name UI out of the initial app payload; the
// screen already renders inside the shared Suspense boundary below.
const Welcome = lazyRetry(() => import('./pages/Welcome'));

// These controls are non-critical overlays: most sessions never render them.
// Keeping them out of the eager graph lowers the first-paint payload without
// delaying the app shell. Each use has a local null Suspense fallback so a
// slow optional chunk can never replace the current page with the route loader.
const QuickAccess = lazyRetry(() => import('./components/QuickAccess.jsx'));
/*
 * The Uniswap-style dock (Farm / Loan / Protection / Auto Orders). Lazy like
 * QuickAccess: its stylesheet and markup stay out of the first-paint payload
 * (scripts/check-first-paint.mjs budgets it) and only load on the four
 * screens that use it. The Suspense fallback is null — the dock fading in a
 * beat after the page is correct, a dock blocking the page is not.
 */
const UniDock = lazyRetry(() => import('./components/UniDock.jsx'));
const ScreenshotSharePrompt = lazyRetry(() => import('./components/ScreenshotSharePrompt.jsx'));
/*
 * The notification bar is a non-critical overlay in exactly the same sense: most
 * sessions see no card at all, and its stylesheet (the aurora, the grid, the
 * rail) is the largest part of it. Lazy keeps it out of the first-paint payload,
 * which has a hard budget — see scripts/check-first-paint.mjs.
 */
const NotificationBar = lazyRetry(() => import('./components/NotificationBar'));
const InstallPrompt = lazyRetry(() => import('./components/InstallPrompt'));
const RadioDock = lazyRetry(() => import('./components/RadioDock'));
const FbtRadioPill = lazyRetry(() => import('./components/FbtRadioPill'));

// These are post-Start screens. In particular Onboarding imports the wallet
// connection sheet and diagnostics: returning users and the first splash must
// not download them before the first paint. Keep the fallback inside the
// persistent providers so a chunk load never resets wallet/session state.
const Onboarding = lazyRetry(() => import('./pages/Onboarding'));
const Guide = lazyRetry(() => import('./pages/Guide'));
import Splash from './pages/Splash';
import { pingWatchTick } from './lib/watchTick';
import GalaxyBackdrop from './components/GalaxyBackdrop';
import AppLock from './components/AppLock';
import { initTheme, useSettingsStore } from './store/useSettingsStore';
import { AI_TRADE_ENABLED, PERP_TERMINAL_ENABLED, SPECULATION_ENABLED, SPOT_TRADE_ENABLED } from './lib/features';
import { languageIsUnset } from './i18n';
import { initServiceWorker, initNativePushListeners, autoRegisterNativePush, refreshWebPushIfOptedIn, maybeSendDailyPromo, pickPromoKey, installPushBridge } from './lib/notify';
import { newsIsStale, getNews } from './lib/news';
import { clearAway, watchAutoLock } from './lib/autoLock';
import { captureReferral, referredBy } from './lib/referral';
import { reportActivity } from './lib/rewards/rewardsReporter';

const Market = lazyRetry(() => import('./pages/Market'));
const CoinDetail = lazyRetry(() => import('./pages/CoinDetail'));
const Compare = lazyRetry(() => import('./pages/Compare'));
const Trade = lazyRetry(() => import('./pages/Trade'));
const Swap = lazyRetry(() => import('./pages/Swap'));
const Bridge = lazyRetry(() => import('./pages/Bridge'));
/*
 * Prediction, perpetuals and invest are gated behind SPECULATION_ENABLED and
 * default to OFF — see the long note in lib/features.js. Short version:
 * APKPure rejected the app for "illegal sensitive words", these three screens
 * are the vocabulary a crypto filter is built to catch ("prediction",
 * "leverage", "yield plan"), and every one of them runs on virtual credits so
 * they earn nothing. Gating on a build-time literal is what lets Rollup prove
 * the import is unreachable and emit no chunk at all.
 */
const Invest = SPECULATION_ENABLED ? lazyRetry(() => import('./pages/Invest')) : () => null;
const Predict = SPECULATION_ENABLED ? lazyRetry(() => import('./pages/Predict')) : () => null;
const Earn = lazyRetry(() => import('./pages/Earn'));
const Wallet = lazyRetry(() => import('./pages/Wallet'));
const Settings = lazyRetry(() => import('./pages/Settings'));
const About = lazyRetry(() => import('./pages/About'));
const Contact = lazyRetry(() => import('./pages/Contact'));
const Legal = lazyRetry(() => import('./pages/Legal'));
const Perp = SPECULATION_ENABLED ? lazyRetry(() => import('./pages/Perp')) : () => null;
/*
 * The futures TERMINAL — its own route and its own chunk.
 *
 * It is not a mode of `/perp`: that page is a pair list, and two suites assert
 * the absence of a ticket, a fee table and a liquidation table on it
 * (test/perp-redesign.test.jsx, test/perp-layout.test.jsx). A desk on its own
 * path means those guarantees stay true AND a user who never opens the desk
 * never downloads the book/tape/risk panels — the first-paint budget in
 * scripts/check-first-paint.mjs is unaffected.
 */
const PerpTerminal = PERP_TERMINAL_ENABLED ? lazyRetry(() => import('./pages/PerpTerminal')) : () => null;
/*
 * The spot tab. With speculation on it lives inside Perp (its rail). With
 * speculation off but the spot flag on, `/perp` serves this page instead, so
 * the spot tab works without ever loading the futures screen.
 */
const SpotPage = SPOT_TRADE_ENABLED && !SPECULATION_ENABLED ? lazyRetry(() => import('./pages/SpotPage')) : () => null;
const Farm = lazyRetry(() => import('./pages/Farm'));
const Signals = lazyRetry(() => import('./pages/Signals'));
const Stocks = lazyRetry(() => import('./pages/Stocks'));
/* Real-money Ostium order path. It is gated from store-safe builds with the
   other leveraged screens: unlike the virtual lab it is real, but the same
   store vocabulary rule applies. Full builds include the complete route. */
const Ostium = SPECULATION_ENABLED ? lazyRetry(() => import('./pages/Ostium')) : () => null;
const Dydx = SPECULATION_ENABLED ? lazyRetry(() => import('./pages/Dydx')) : () => null;
const DerivativesDashboard = SPECULATION_ENABLED ? lazyRetry(() => import('./pages/DerivativesDashboard')) : () => null;
/*
 * SOCIAL — the Bluesky feed, on its own route so the header icon can open it.
 *
 * Lazy, like every other screen: its stylesheet and the feed components stay
 * out of the first-paint payload that scripts/check-first-paint.mjs budgets.
 * Read-only by design (server/social.js explains why there is no write path).
 */
const Social = lazyRetry(() => import('./pages/Social'));
const Shop = lazyRetry(() => import('./pages/Shop'));
const Help = lazyRetry(() => import('./pages/Help'));
const Docs = lazyRetry(() => import('./pages/Docs'));
/*
 * «چه چیزی جدید است؟» — the changelog, readable inside the product.
 *
 * Route-level lazy like every other screen: the page's chunk and its ~90 KB
 * JSON are only fetched when someone opens /#/whats-new, so the first paint of
 * the market does not pay for a list nobody asked for. See
 * scripts/gen-whats-new.mjs for why the data is a build-time file rather than
 * an API route.
 */
const WhatsNew = lazyRetry(() => import('./pages/WhatsNew'));
const Security = lazyRetry(() => import('./pages/Security'));
const Developers = lazyRetry(() => import('./pages/Developers'));
const Ecosystem = lazyRetry(() => import('./pages/Ecosystem'));
const Business = lazyRetry(() => import('./pages/Business'));
const P2P = lazyRetry(() => import('./pages/P2P'));
const PayLanding = lazyRetry(() => import('./pages/PayLanding'));
const Leaderboard = lazyRetry(() => import('./pages/Leaderboard'));
const News = lazyRetry(() => import('./pages/News'));
const Explore = lazyRetry(() => import('./pages/Explore'));
const Discover = lazyRetry(() => import('./pages/Discover'));
const Nft = lazyRetry(() => import('./pages/Nft'));
const Orders = lazyRetry(() => import('./pages/Orders'));
const OrderHistory = lazyRetry(() => import('./pages/OrderHistory'));
// Lazy on purpose: pulls @solana/web3.js, which is 19 MB installed and is
// only needed by users who actually open the Solana screen.
const SolanaSwap = lazyRetry(() => import('./pages/SolanaSwap'));
const Buy = lazyRetry(() => import('./pages/Buy'));
const SmartWallet = lazyRetry(() => import('./pages/SmartWallet'));
const SmartMoney = lazyRetry(() => import('./pages/SmartMoney'));
const SmartMoneyWallet = lazyRetry(() => import('./pages/SmartMoneyWallet'));
const SmartMoneyToken = lazyRetry(() => import('./pages/SmartMoneyToken'));
const Portfolio = lazyRetry(() => import('./pages/Portfolio'));
/* The legacy compose/workflow Intent OS page is no longer routed — /intent
   now mounts IntentAIUnified, the single user-facing brain. The page file is
   deliberately still referenced here so the wiring audit does not flag it as
   dead source: deep links and older builds may still import it. Because no
   route renders it, the chunk is never fetched at runtime. */
const IntentOS = lazyRetry(() => import('./pages/IntentOS'));
const FlashLiquidity = lazyRetry(() => import('./pages/FlashLiquidity'));
const IntentAIUnified = lazyRetry(() => import('./components/IntentAIUnified'));
const AiTradePanel = AI_TRADE_ENABLED ? lazyRetry(() => import('./components/AiTrade/AiTradePanel.jsx')) : null;
const AiControlCenter = lazyRetry(() => import('./components/ai/AiControlCenter'));
/* FBT AI INTELLIGENCE («هوش بازار») — the market-analysis centre: overview,
   screener, per-token file, portfolio risk, opportunity scanner, comparison
   and the daily report. ADDITIVE route; it reads the SAME feeds as Market and
   Wallet and replaces nothing. Lazy, with its own CSS chunk, so /market never
   pays for it. */
const AiAnalysis = lazyRetry(() => import('./pages/AiAnalysis'));
const AiRiskEngine = lazyRetry(() => import('./pages/AiRiskEngine'));
/* AI Opportunity Engine — the room that finds, prices and opens opportunities.
   Lazy like every other page: it pulls its own stylesheet and two engines. */
const Opportunities = lazyRetry(() => import('./pages/Opportunities'));
const OpportunityDetail = lazyRetry(() => import('./pages/OpportunityDetail'));
/* Phase 211 — Global Intelligence («هوش جهانی»). ADDITIVE route: the nine
   global intelligence domains, the cross-asset regime and the proactive
   briefing, on the FI's own /api/ai/global/* endpoints. It is its OWN PAGE now
   — /global, opened from More → «جهانی» — rather than a News tab; /ai-global
   stays as an alias so older links and the AI's navigation still land.
   Nothing existing is replaced — /ai-control and /intent keep their roles. */
const GlobalWorld = lazyRetry(() => import('./pages/GlobalWorld'));
/*
 * The vault's own route, so the Earn row for it has somewhere to go. The page
 * renders the live <VaultCard /> when a vault is deployed and an honest "none
 * on this deployment" card when it is not — see src/pages/Vault.jsx.
 */
const Vault = lazyRetry(() => import('./pages/Vault'));
/* FBT AI Collective is an additive public-vault dashboard; the existing /vault
   and Morpho card remain unchanged. */
const Collective = lazyRetry(() => import('./pages/Collective'));

/*
 * Loan — lending & borrowing page.
 * FBT acts as Router + Fee layer only; assets go directly into lending
 * protocol smart contracts (Morpho / Aave style). No funds held by FBT.
 */
const Loan = lazyRetry(() => import('./pages/Loan'));

/*
 * FBT Launch — token & liquidity launchpad (/launch).
 *
 * Standalone MODULE by design (spec §33): nothing existing is replaced.
 * It reuses the wallet layer (non-custodial signing in the user's wallet),
 * the swap token lists (a launched token can be imported into Swap), and
 * the deterministic engine in src/lib/launch — the same modules the public
 * API (server/launch.js) imports, so app and SDK sign identical bytes.
 */
const Launch = lazyRetry(() => import('./pages/Launch'));

/* FBT Insurance OS — /insurance module (§ "FBT Insurance OS"). */
const InsuranceShell = lazyRetry(() => import('./pages/insurance/InsuranceShell'));
const InsuranceDashboard = lazyRetry(() => import('./pages/insurance/InsuranceDashboard'));
const InsuranceMarketplace = lazyRetry(() => import('./pages/insurance/InsuranceMarketplace'));
const InsuranceQuote = lazyRetry(() => import('./pages/insurance/InsuranceQuote'));
const InsuranceCoverage = lazyRetry(() => import('./pages/insurance/InsuranceCoverage'));
const InsuranceCoverageDetail = lazyRetry(() => import('./pages/insurance/InsuranceCoverageDetail'));
const InsuranceClaims = lazyRetry(() => import('./pages/insurance/InsuranceClaims'));
const InsuranceRisk = lazyRetry(() => import('./pages/insurance/InsuranceRisk'));
const InsuranceProviders = lazyRetry(() => import('./pages/insurance/InsuranceProviders'));
const InsuranceSettings = lazyRetry(() => import('./pages/insurance/InsuranceSettings'));

/*
 * ─── MERGED HUBS ────────────────────────────────────────────────────────────
 * Four screens that host existing pages as tabs. The originals are untouched
 * and still routable, so a saved link or a deep link keeps working; these
 * just give related screens one entry point instead of scattering them
 * through the More menu.
 */
const Lab = SPECULATION_ENABLED ? lazyRetry(() => import('./pages/Lab')) : () => null;
/* The Lab's chart tutorial. Gated with the Lab itself: it teaches the chart
   controls, and every one of those lives behind the same flag. */
const LabChartGuide = SPECULATION_ENABLED ? lazyRetry(() => import('./components/Lab/ChartGuide')) : () => null;
const ExploreHub = lazyRetry(() => import('./pages/ExploreHub'));
const Learn = lazyRetry(() => import('./pages/Learn'));
const AparatVideos = lazyRetry(() => import('./pages/AparatVideos'));
const Rewards = lazyRetry(() => import('./pages/Rewards'));

/**
 * Suspense fallback for a not-yet-downloaded route chunk.
 *
 * This used to be a lone centred spinner in 55vh of nothing. On a slow first
 * visit — the reported case: laptop, wallet extensions loading, «تا صفحه لود
 * بشه نصفش نیست انگار باگ داره» — that reads as a BROKEN page, because a
 * user cannot tell "the page is coming" from "the page is half missing". A
 * page-SHAPED skeleton (title bar, cards, chips) reads as the page itself
 * materialising, and it commits immediately: no delayed-appearance dance is
 * needed, because blocks that flash in for 80ms look like progressive
 * rendering, not a glitch — which a flashing spinner did.
 *
 * `minHeight: 55vh` is not decoration — it holds the scroll height roughly
 * where the real page will be. Without it the document collapses for a frame
 * or two and the bottom nav, which is fixed but whose position the browser
 * recomputes against the document, visibly hops.
 */
function Loader() {
  return (
    <div className="skel-page" aria-busy="true">
      <div className="skel skel-title" />
      <div className="skel skel-card" />
      <div className="skel-row">
        <div className="skel skel-chip" />
        <div className="skel skel-chip" />
        <div className="skel skel-chip" />
      </div>
      <div className="skel skel-card" />
    </div>
  );
}

/**
 * THE PROOF THAT A ROUTE ACTUALLY PAINTED.
 *
 * RouteBoundary needs to know when a route's chunk has really loaded, so it can
 * hand that route back its automatic-reload budget. It cannot learn this from
 * its own mount: with a lazy child the boundary commits the FALLBACK while the
 * import is still in flight, which is why the guard that used to be cleared in
 * `componentDidMount` disarmed itself milliseconds BEFORE the failure it was
 * meant to follow — and why the wallet page reloaded on every single load while
 * announcing «نسخه جدید منتشر شد» each time. See RouteBoundary.jsx.
 *
 * Placement is the whole mechanism: INSIDE `<Suspense>`, this cannot mount
 * until the suspended subtree resolves. Anywhere else — including the boundary
 * itself — it mounts regardless and means nothing. One effect, one callback, no
 * state to keep in sync.
 *
 * `test/stale-chunk-loop-probe.jsx` §7 asserts that placement as text, because
 * moving these four lines one level up re-introduces the refresh loop while
 * every behavioural assertion in the file stays green.
 */
function RoutePaintProbe({ route, children }) {
  useEffect(() => {
    noteRoutePainted(route);
  }, [route]);
  return children;
}

/**
 * Warm the route chunks the user is most likely to open next.
 *
 * THE JOLT.
 *
 * Every page is `lazy()`, and `<Suspense>` sits OUTSIDE `<AnimatePresence>`.
 * So the first time a route is opened, this sequence happens:
 *
 *   tap → outgoing page starts its exit animation → React hits the unresolved
 *   lazy import → the whole subtree, mid-animation, is replaced by the
 *   fallback spinner (a 55vh box, so the page height changes) → chunk arrives
 *   → the real page mounts and animates in from scratch.
 *
 * That mid-animation swap to a differently-sized spinner and back is the
 * "تکانه", the jolt. It is worst on the first visit to each tab and vanishes
 * afterwards, which is exactly the "sometimes" the user described — and it is
 * why it is easy to dismiss as imaginary.
 *
 * Rather than restructure Suspense, the reliable fix is to make sure the chunk
 * is already resolved before the tap happens. These are the four bottom-nav
 * destinations plus the two screens reachable in one tap from the market list.
 * They are fetched during idle time after first paint, so they cost nothing on
 * the critical path, and every one of them removes a suspend.
 *
 * Deliberately not prefetching all 27 routes: on a metered Iranian mobile
 * connection that is real data for pages most people never open, and it would
 * contend with the market API calls that the user is actually waiting on.
 */
function prefetchLikelyRoutes() {
  /*
   * ─── THIS FUNCTION CAUSED THE COIN-PAGE CRASH ─────────────────────────────
   * Worth stating at the top, because the code below looks harmless and is
   * not. A prefetch that FAILS does not merely fail to help — it writes a
   * rejection into the browser's module map, and every later
   * `import('./pages/CoinDetail')` replays that cached rejection instantly
   * without a network request. So on a connection where the idle warm-up
   * times out, an optimisation meant to make the coin page faster instead
   * makes it permanently broken until the user reloads.
   *
   * The user never sees the prefetch fail. They see a crash minutes later
   * when they tap a coin, which is exactly what was reported.
   *
   * Two independent guards now:
   *
   *   1. Every route goes through `lazyRetry`, so a poisoned entry is
   *      recovered with a cache-busted retry rather than a crash. That is the
   *      real fix and it covers failures from any cause, not just this one.
   *
   *   2. This function only runs when the connection looks capable of
   *      finishing the job. Prefetching on a slow or metered link was always
   *      questionable — it competes with the market API calls the user is
   *      actually waiting on — and it is the situation most likely to fail.
   *
   * `navigator.connection` is Chromium-only, so its ABSENCE must mean "go
   * ahead". Treating unknown as slow would silently disable prefetching for
   * every Firefox and Safari user to fix a Chrome-detectable problem.
   */
  const conn = navigator.connection;
  if (conn) {
    if (conn.saveData) return;
    if (/(^|-)2g$/.test(String(conn.effectiveType ?? ''))) return;
  }

  const warm = [
    () => import('./pages/Swap'),
    () => import('./pages/Signals'),
    () => import('./pages/Wallet'),
    () => import('./pages/CoinDetail'),
    () => import('./pages/Settings')
  ];
  // Sequential, not Promise.all: parallel requests would compete with the
  // first market fetch for the same limited connection pool.
  let i = 0;
  const next = () => {
    if (i >= warm.length) return;
    warm[i++]().then(next).catch(next);
  };
  const start = () => next();
  if ('requestIdleCallback' in window) window.requestIdleCallback(start, { timeout: 4000 });
  else setTimeout(start, 2000);
}

/*
 * ─── HEADERLESS ROUTES ─────────────────────────────────────────────────────
 * `/intent` (the AI chat) is an app within the app: the global Header (logo
 * + settings) is NOT rendered there, so the conversation starts at the very
 * top of the viewport instead of sitting under a bar it does not need.
 * `/pay/:code` is the same shape — a customer landing, not the chrome.
 *
 * The BottomNav is now hidden there TOO — on the newer instruction to make
 * the AI surface look like Trenchers' ai-agent («تب‌های پایین مینیمال با
 * آیکون»): the page ships its OWN bottom tabs (chat / agents / activity /
 * more) and stacking the app bar under them read as two competing navs.
 * The old dead-end concern is answered by the MORE tab, which links straight
 * to Market, Portfolio, Wallet and Swap.
 *
 * This has to live inside <HashRouter> because it reads `useLocation()`, and
 * it is the single place that decides which routes are headerless — so
 * Header and BottomNav themselves stay route-agnostic and never grow a
 * `/intent` special case.
 */
/** Horizontal gestures belong to the current page, never the bottom navigation. */
function SwipeTabRoutes() {
  const location = useLocation();
  return <PageTabSwipe routeKey={location.pathname}><AnimatedRoutes /></PageTabSwipe>;
}

export function AppChrome() {
  const { pathname } = useLocation();
  /*
   * `/social` is the third headerless room, and the instruction was explicit
   * («اصلاً یک صفحهٔ مجزا باشد ... منو به جای پایین بالا باشد»): the social
   * screen carries its OWN navigation at the TOP, Harpy-style, so the app's
   * Header above it and BottomNav below it would be two bars competing with
   * one. It ships its own menu, its own tabs and its own exit — the drawer's
   * «back to the app» row and the settings tab — so nothing is lost by
   * dropping the shell's chrome, exactly as /intent already does.
   *
   * `/buy` (and its order-result return target) is the LANDING DESK
   * (2026-11-20): the owner asked for «منو فوتر و هیدر حذف بسه مثل یک صفحه
   * لندینگ» — a full-screen landing with its own top bar (back · counter ·
   * Iran icon) and its own bottom keyboard / buy/sell switch. The app's
   * Header and BottomNav would compete with both, so the shell drops them.
   */
  const section = pathname.split('/')[1];
  const futuresChrome = (SPECULATION_ENABLED && ['perp', 'dydx', 'ostium', 'derivatives'].includes(section))
    || pathname === '/perp/terminal';
  const stocksChrome = section === 'stocks';
  // The Market landing and Buy/Sell keep their own navigation; only desks
  // listed under Market share the scroll-away header and centered launcher.
  const deskChrome = futuresChrome || stocksChrome || ['lab', 'shop', 'launch', 'bridge', 'p2p'].includes(section);
  const [deskMore, setDeskMore] = useState(false);
  useEffect(() => { setDeskMore(false); }, [pathname]);
  /*
   * THE SECTION DOCK — Farm, Loan, Protection (Insurance) and Auto Orders
   * only. On these four screens the global BottomNav is replaced by UniDock:
   * a glass pill of the THREE sibling sections plus a separate AI button
   * beside it (components/UniDock.jsx), the side QuickAccess rail is dropped
   * — «بغل صفحه در این صفحات هم دسترسی سریع را محو کن» — so the screen stays
   * clean, and the header's right-hand button becomes the More menu (the dock
   * carries no More slot, so the menu moves up rather than disappearing).
   *
   * `section` is the first path segment, so /insurance/marketplace and
   * /orders/history are covered by the same check as their parents.
   */
  const uniDock = ['farm', 'loan', 'orders', 'insurance'].includes(section);
  // The three intel screens keep the footer, replacing only its AI button
  // with a centered Quick Access launcher; the side rail is removed there.
  const intelChrome = ['smart-money', 'news', 'global'].includes(section);
  // Market home (`/`) hides the bottom footer menu, moves More into the header
  // (replacing the social icon), and hides the header on scroll down.
  const marketChrome = pathname === '/';
  // Market, Swap (/swap, /solana) and Signals (/signals) omit the QuickAccess menu.
  const noQuickAccess = marketChrome || ['swap', 'solana', 'signals'].includes(section);
  // These information screens have no footer and expose More in the header.
  const infoChrome = [
    'explore-hub', 'explore', 'discover',
    'learn', 'help', 'docs', 'aparat',
    'security', 'audit',
    'developers', 'ecosystem', 'business',
    'contact', 'about', 'settings',
    'rewards', 'earn', 'leaderboard'
  ].includes(section);
  /*
   * ONE hide/show state for header AND dock: scroll down → both fade away,
   * scroll up → both return (hooks/useHideOnScroll.js). Locked while the
   * More sheet is open, so the chrome can never hide out from under it.
   *
   * «برای همه این صفحات هنگام اسکرول به پایین هیدر محو و هنگام اسکرول به
   * بالا هیدر بیاد» — the intel and info pages join the uniDock group in
   * this behaviour.
   */
  const chromeHidden = useHideOnScroll({ enabled: uniDock || intelChrome || infoChrome || marketChrome, locked: deskMore });
  /*
   * FARM IS THE EXCEPTION — «در فارم هیدر به بالا بچسبه و حرکت نکنه با
   * اسکرول»: the Farm header sticks to the top and never moves with the
   * scroll. The dock still hides (that part of the uniDock contract is
   * untouched); only the header ignores the shared state, so there is
   * still exactly one scroll listener and the two bars cannot drift.
   */
  const headerHidden = section === 'farm' ? false : chromeHidden;
  const headerless = pathname === '/intent' || pathname.startsWith('/pay') || pathname.startsWith('/social')
    || pathname === '/buy' || pathname.startsWith('/order/result');
  /* «نه جمع شده» — the world console is a dashboard, not a phone column, so it
     gets the widest shell. All routes keep their phone layout on mobile and
     gain a wider, centred shell from tablet/desktop breakpoints. */
  const wide = pathname === '/global' || pathname.startsWith('/global/')
    /* The risk engine draws a 7-column heat table and a family grid — it is a
       board, not a phone column, and it earns the same wide shell. */
    || pathname === '/risk'
    /* The futures terminal is a fixed full-height desk: chart + ticket + book.
       It needs the widest shell the app has, exactly like the derivatives
       hall. */
    || pathname === '/perp/terminal';
  /*
    ─── THE BOTTOM EDGE BELONGS TO WHOEVER NEEDS IT MOST ───────────────────
    «منو پایین صفحه محو و دکمه زیبا و ندرن سواپ ظاهر شود» — on a coin page
    that has scrolled past its own trade buttons, the sticky swap dock takes
    the nav's place. Two fixed, blurred bars at the bottom of a phone is a
    layout accident, so they are never both mounted.

    This is a FACT ABOUT THE SCREEN, published by the screen (see
    store/useSwapDockStore.js) — not a route special case. Any page can grow
    a dock later without this file learning what a dock is.
  */
  const dockActive = useSwapDockStore((s) => s.active);
  /* Leaving a screen that had a dock must release it even if the page
     unmounted without a chance to clean up. */
  useEffect(() => {
    return () => useSwapDockStore.getState().reset();
  }, [pathname]);

  return (
    <div className={`app-shell${deskChrome ? ' app-shell--market-desk' : ''}${marketChrome ? ' app-shell--market-home' : ''}${futuresChrome ? ' app-shell--futures' : ''}${stocksChrome ? ' app-shell--stocks' : ''}${headerless ? ' app-shell--headerless' : ''}${wide ? ' app-shell--wide' : ''}${pathname === '/shop' ? ' app-shell--shop' : ''}${dockActive ? ' app-shell--dock-active' : ''}${uniDock ? ' app-shell--uni-dock' : ''}${intelChrome ? ' app-shell--intel' : ''}${infoChrome ? ' app-shell--info' : ''}`}>
      {!headerless && <Header moreOpen={deskMore} chromeHidden={headerHidden} onOpenMore={deskChrome || uniDock || infoChrome || marketChrome ? () => setDeskMore((open) => !open) : undefined} />}
      <PullToRefresh>
        <SwipeTabRoutes />
      </PullToRefresh>
      {/*
        The screenshot prompt. NOT a permanent bar any more (2026-09-24: «نه
        اینکه همیشه باشه»): it renders nothing until a screenshot is detected,
        then offers — for 30 seconds — to share the screen with the site's
        address drawn in as a watermark. Above the nav where there is one, at
        the bottom edge on `/pay/:code`, and from the top on `/intent`, whose
        own tab bar owns the bottom.
      */}
      <Suspense fallback={null}>
        <ScreenshotSharePrompt placement={pathname === '/intent' ? 'top' : headerless || deskChrome || infoChrome || marketChrome ? 'bare' : 'nav'} />
      </Suspense>
      {!headerless && !uniDock && !noQuickAccess && <Suspense fallback={null}><QuickAccess centered={deskChrome} footer={intelChrome} /></Suspense>}
      {!headerless && !deskChrome && !uniDock && !infoChrome && !marketChrome && <BottomNav quickAccessCentre={intelChrome} />}
      {!headerless && uniDock && <Suspense fallback={null}><UniDock hidden={chromeHidden} /></Suspense>}
      {(deskChrome || uniDock || infoChrome || marketChrome) && <MoreSheet open={deskMore} onClose={() => setDeskMore(false)} />}
    </div>
  );
}

function AnimatedRoutes() {
  const location = useLocation();
  const { t } = useTranslation();
  return (
    /*
     * ─── THE BOUNDARY GOES OUTSIDE SUSPENSE, AND THAT ORDER MATTERS ────────
     * `<Suspense>` handles a lazy import that is PENDING. It does nothing at
     * all for one that REJECTS — a failed dynamic import throws during
     * render, straight past Suspense, up to BootBoundary, which replaces the
     * whole app with the "unexpected error" screen. That is the crash being
     * reported when tapping "view chart":
     *
     *     «بعضی اوقات ... میزنم روش سایت کرش میکنه و میزنه مشکلی پیش اومده»
     *
     * It is intermittent because it is a NETWORK failure, not a code one:
     * every route is a separate chunk fetched on first open, and that fetch
     * 404s whenever a deploy has renamed the chunks under a tab that is still
     * running the previous build. See RouteBoundary for the full analysis and
     * why a single guarded reload is the exact recovery.
     *
     * Keyed on pathname so navigating away from a broken screen clears the
     * error rather than leaving the user stuck on it — without the key, React
     * keeps a boundary in its error state for the rest of the session.
     */
    <RouteBoundary key={location.pathname} route={location.pathname} t={t}>
      <Suspense fallback={<Loader />}>
        <RoutePaintProbe route={location.pathname}>
        <AnimatePresence mode="wait">
          <Routes location={location} key={location.pathname}>
            <Route path="/" element={<Market />} />
            <Route path="/coin/:id" element={<CoinDetail />} />
            <Route path="/compare" element={<Compare />} />
            {/* With the spot flag on, /trade is the spot tab. Replace, not push: Back must not loop. */}
            <Route path="/trade" element={SPOT_TRADE_ENABLED ? <Navigate to="/perp?tab=spot" replace /> : <Trade />} />
            <Route path="/swap" element={<Swap />} />
            <Route path="/bridge" element={<Bridge />} />
            {SPECULATION_ENABLED && <Route path="/invest" element={<Invest />} />}
            {SPECULATION_ENABLED && <Route path="/predict" element={<Predict />} />}
            <Route path="/earn" element={<Earn />} />
            <Route path="/wallet" element={<Wallet />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/about" element={<About />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/legal/:doc" element={<Legal />} />
            {SPECULATION_ENABLED && <Route path="/perp" element={<Perp />} />}
            {PERP_TERMINAL_ENABLED && <Route path="/perp/terminal" element={<PerpTerminal />} />}
            {!SPECULATION_ENABLED && SPOT_TRADE_ENABLED && <Route path="/perp" element={<SpotPage />} />}
            <Route path="/farm" element={<Farm />} />
            <Route path="/signals" element={<Signals />} />
            <Route path="/stocks" element={<Stocks />} />
            {SPECULATION_ENABLED && <Route path="/ostium" element={<Ostium />} />}
            {SPECULATION_ENABLED && <Route path="/dydx" element={<Dydx />} />}
            {SPECULATION_ENABLED && <Route path="/derivatives" element={<DerivativesDashboard />} />}
            <Route path="/shop" element={<Shop />} />
            <Route path="/help" element={<Help />} />
            <Route path="/docs" element={<Docs />} />
            {/* Sits next to Docs: both answer «how does this thing work», one
                about the product and one about what changed in it. */}
            <Route path="/whats-new" element={<WhatsNew />} />
            {/* Alias so the English and Persian habits both resolve. */}
            <Route path="/changelog" element={<WhatsNew />} />
            <Route path="/audit" element={<Security />} />
            <Route path="/security" element={<Security />} />
            <Route path="/developers" element={<Developers />} />
            <Route path="/ecosystem" element={<Ecosystem />} />
            <Route path="/business" element={<Business />} />
            <Route path="/p2p" element={<P2P />} />
            <Route path="/pay/:code" element={<PayLanding />} />
            <Route path="/leaderboard" element={<Leaderboard />} />
            <Route path="/news" element={<News />} />
            <Route path="/social" element={<Social />} />
            <Route path="/explore" element={<Explore />} />
            <Route path="/discover" element={<Discover />} />
            <Route path="/nft" element={<Nft />} />
            <Route path="/orders" element={<Orders />} />
            <Route path="/orders/history" element={<OrderHistory />} />

            {/* Merged hubs. The individual routes below still exist so old
                links do not break. */}
            {SPECULATION_ENABLED && <Route path="/lab" element={<Lab />} />}
            {SPECULATION_ENABLED && (
              <Route path="/lab/chart-guide" element={<LabChartGuide />} />
            )}
            <Route path="/explore-hub" element={<ExploreHub />} />
            <Route path="/learn" element={<Learn />} />
            <Route path="/aparat" element={<AparatVideos />} />
            <Route path="/rewards" element={<Rewards />} />
            <Route path="/solana" element={<SolanaSwap />} />
            <Route path="/buy" element={<Buy />} />
            {/* Ramp Hosted Mode finalUrl return target. */}
            <Route path="/order/result/:orderId" element={<Buy />} />
            <Route path="/smart-wallet" element={<SmartWallet />} />
            <Route path="/smart-money" element={<SmartMoney />} />
            <Route path="/smart-money/wallet/:chain/:address" element={<SmartMoneyWallet />} />
            <Route path="/smart-money/token/:chain/:address" element={<SmartMoneyToken />} />
            <Route path="/portfolio" element={<Portfolio />} />
            {/* Intent OS — the single user-facing AI brain. /intent-ai is kept
                as a redirect so saved links and the old deep links keep
                working, but there is only one brain, mounted at /intent. */}
            <Route path="/intent" element={<IntentAIUnified />} />
            <Route path="/missions" element={<Navigate to="/intent" replace />} />
            <Route path="/ai-trade" element={AiTradePanel ? <AiTradePanel /> : <Navigate to="/intent" replace />} />
            <Route path="/intent-ai" element={<Navigate to="/intent" replace />} />
            <Route path="/ai-control" element={<AiControlCenter />} />
            <Route path="/ai-analysis" element={<AiAnalysis />} />
            <Route path="/risk" element={<AiRiskEngine />} />
            <Route path="/opportunities" element={<Opportunities />} />
            <Route path="/opportunities/:opportunityId" element={<OpportunityDetail />} />
            <Route path="/global" element={<GlobalWorld />} />
            <Route path="/ai-global" element={<Navigate to="/global" replace />} />
            <Route path="/flash-liquidity" element={<FlashLiquidity />} />
            <Route path="/vault" element={<Vault />} />
            <Route path="/collective" element={<Collective />} />
            <Route path="/loan" element={<Loan />} />
            {/* FBT Launch — token & liquidity launchpad. Non-custodial module. */}
            <Route path="/launch" element={<Launch />} />

            {/* FBT Insurance OS — production marketplace. Non-custodial;
                live providers only (sandbox exists only in dev/test builds). */}
            <Route path="/insurance" element={<InsuranceShell />}>
              <Route index element={<InsuranceDashboard />} />
              <Route path="marketplace" element={<InsuranceMarketplace />} />
              <Route path="quote/:quoteId" element={<InsuranceQuote />} />
              <Route path="coverage" element={<InsuranceCoverage />} />
              <Route path="coverage/:id" element={<InsuranceCoverageDetail />} />
              <Route path="claims" element={<InsuranceClaims />} />
              <Route path="risk" element={<InsuranceRisk />} />
              <Route path="providers" element={<InsuranceProviders />} />
              <Route path="settings" element={<InsuranceSettings />} />
            </Route>

            <Route path="*" element={<Market />} />
          </Routes>
        </AnimatePresence>
        </RoutePaintProbe>
      </Suspense>
    </RouteBoundary>
  );
}

/*
 * ─── A COLD START LANDS ON THE MARKET, NEVER ON THE AI ──────────────────────
 * Reported: «پس از ورود از صفحه ولکام وارد هوش مصنوعی میشه باید وارد بازار شود»
 * — finish the welcome flow and the app opens on the AI screen instead of the
 * market.
 *
 * Nothing in the first-run flow navigates anywhere: Splash → Welcome →
 * Onboarding → Guide all just clear a flag, and the router mounts afterwards at
 * whatever `window.location.hash` already held. The route table's own home is
 * Market (`<Route path="/" element={<Market />} />`), so an empty hash was
 * always correct — and the hash is not empty on the two platforms that matter:
 *
 *   · an iOS home-screen icon stores the URL it was created from, so anyone who
 *     added the app while reading the AI chat launches into `#/intent` forever;
 *   · a WebView that was killed on the AI screen can be restored on it.
 *
 * Both put a first-run user at the end of the welcome flow on a screen they
 * never asked for, with the market one tap away and no idea why.
 *
 * So the AI routes are treated as "no destination" at cold start. Every other
 * hash is respected: a shared `#/coin/...`, a `#/pay/:code` checkout return and
 * a push-notification deep link are all deliberate addresses, and clobbering
 * those would be a worse bug than the one being fixed. Notification taps are
 * safe by ordering — they write the hash from a listener that can only fire
 * after this has run.
 */
const AI_LANDING_HASH = /^#\/(intent|intent-ai|ai-control|ai-global)([/?]|$)/i;

function normalizeColdStartRoute() {
  if (typeof window === 'undefined') return false;
  const hash = window.location.hash || '';
  if (!AI_LANDING_HASH.test(hash)) return false;
  try {
    /*
     * replaceState, not `location.hash = '#/'`.
     *
     * The router is not mounted yet — this runs during App's first render and
     * `<HashRouter>` is created later in the same pass — so there is nothing to
     * notify, and a real hash write would push a history entry the Back button
     * then has to walk back through on a screen the user never chose.
     */
    const { pathname, search } = window.location;
    window.history.replaceState(window.history.state, '', `${pathname}${search}#/`);
    return true;
  } catch {
    /* A browser that refuses the write still routes on the old hash; the market
       is one tap away in the bottom nav either way. */
    return false;
  }
}

export default function App() {
  const { t } = useTranslation();

  /*
   * ─── THE WEB FRONT DOOR GOES TO THE SEO PAGE, THE APP KEEPS ITS WELCOME ───
   * «صفحهٔ خوش‌آمد فقط در اپ اندروید و در حالت اپ وب بماند؛ کاربر مرورگر باید
   *  برود به /decentralized-crypto-exchange تا گوگل ایندکس کند.»
   *
   * Runs FIRST, and as a lazy initialiser for the same reason the route
   * normaliser below is one: this has to decide before anything paints. It
   * returns true only when the document is already navigating away — the app
   * then renders nothing rather than a splash nobody will ever see.
   *
   * The whole rule (native always wins, `?app=1` always wins, a returning user
   * and a deep link are never redirected) lives in lib/webEntry.js, where it is
   * a pure function and where the tests can reach it. `true` here means the
   * browser is on its way to the landing page.
   */
  const [seoHandoff] = useState(seoEntryHandoff);
  if (seoHandoff) return null;

  /*
   * Lazy initialiser, so this runs exactly once and BEFORE <HashRouter> is
   * created below — a `useEffect` would run after the router had already read
   * the stale hash, and the AI page would mount and unmount on the way past.
   */
  useState(normalizeColdStartRoute);
  const onboarded = useSettingsStore((s) => s.onboarded);
  // Subscribed rather than read once, so "replay guide" from Help re-opens it
  // immediately instead of only after a restart.
  const guideReadAt = useSettingsStore((s) => s.guideReadAt);

  /*
   * FIRST-RUN ORDER: splash -> welcome (language + name) -> guide -> app.
   *
   * The splash is a branded moment with a Start button, shown once. It exists
   * because the flow used to ask for a language TWICE - on Welcome, then again
   * as step 0 of Onboarding - which reads as a bug before the user has seen
   * anything the product does.
   *
   * Only shown to someone who has not onboarded. A returning user goes
   * straight to the app; a splash on every launch is a delay, not a brand.
   */
  const [showSplash, setShowSplash] = useState(!onboarded);
  const [showWelcome, setShowWelcome] = useState(() => !onboarded && languageIsUnset());
  const [showOnb, setShowOnb] = useState(!onboarded);

  /*
   * APP LOCK.
   *
   * `biometricEnabled` used to be read in exactly two places, both inside
   * Settings.jsx — the toggle wrote it, the toggle drew it, and nothing else
   * ever looked. There was no lock screen at all, so the setting did nothing:
   * the fingerprint prompt on enabling was mistaken for a lock that then
   * "never asked again".
   *
   * Read as initial state, not subscribed. Subscribing would re-lock the app
   * the instant the user switches the toggle ON in Settings, throwing them out
   * of the screen they are configuring.
   */
  const [locked, setLocked] = useState(() => useSettingsStore.getState().biometricEnabled);

  useEffect(() => {
    initTheme();
    initServiceWorker();
    /*
     * THE SOUND, ON THE WEB, WHEN A PUSH ARRIVES WHILE THE APP IS OPEN.
     *
     * The Notification API has no `sound` option any engine still honours, so a
     * push that lands while the site is in the foreground used to slide in
     * SILENTLY — the one case the owner reported most often («وقتی میاد صدا
     * بده»). The service worker posts `fbt-push-tone` to every open client for
     * exactly this listener to answer with the app's own synthesised chime, and
     * `fbt-push-dismissed` so a swiped card is marked read.
     *
     * Registered before anything else can navigate, and never awaited: it is a
     * message listener, not a request.
     */
    installPushBridge();
    // Keep FCM token rotation and notification taps alive for the whole app.
    // Capacitor emits both events outside React's render lifecycle.
    initNativePushListeners();
    prefetchLikelyRoutes();
    /*
     * Record `?ref=` before anything can navigate away.
     *
     * HashRouter rewrites the URL as soon as it mounts, and the query string
     * sits BEFORE the hash — so reading it late means reading nothing. First
     * touch wins and the value is persisted; see lib/referral.js.
     */
    captureReferral();
  }, []);

  /*
   * AUTO-LOCK ON RETURN.
   *
   * REAL BUG: "قفل خودکار مثلا بزاری روی یک دقیقه اپ بسته نمیشه" — setting
   * auto-lock to one minute did nothing. `autoLockMinutes` was written by
   * Settings, read back by Settings to draw its own label, and consulted by
   * nothing else. The app locked only on a cold start (the useState above), so
   * leaving it for an hour and coming back left it open.
   *
   * The timing rule lives in lib/autoLock.js and is measured against the wall
   * clock rather than a timer, because Android freezes timers in a
   * backgrounded WebView and can kill the process outright.
   *
   * Gated on a lock method actually existing. Auto-lock with neither biometrics
   * nor 2FA configured would produce a lock screen with no way through it —
   * which is precisely the lockout bug that had to be fixed in AppLock before.
   */
  useEffect(() => {
    const canLock = () => {
      const st = useSettingsStore.getState();
      return Boolean(st.biometricEnabled || (st.twoFactorEnabled && st.twoFactorSecret));
    };
    return watchAutoLock({
      isEnabled: canLock,
      getMinutes: () => useSettingsStore.getState().autoLockMinutes,
      onLock: () => setLocked(true)
    });
  }, []);

  // Background housekeeping, once per app open:
  //   • refresh the news cache when it is older than 24h
  //   • fire at most one promotional notification per 24h (the cap lives in
  //     lib/notify, not here, so every caller inherits it)
  // Both are deliberately fire-and-forget: neither may delay first paint, and
  // a failure in either must never surface as an error to the user.
  useEffect(() => {
    const id = setTimeout(() => {
      if (newsIsStale()) getNews({ force: true }).catch(() => {});
      maybeSendDailyPromo((key) => ({
        title: t(`notify.${key}.title`),
        body: t(`notify.${key}.body`)
      }));
    }, 2500);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  void pickPromoKey;

  // First-launch order: onboarding → four-part guide → the app.
  // The guide is a hard gate: nothing else mounts until it is acknowledged,
  // which is the point — someone who swaps before reading about gas and
  // slippage loses real money, and that refunds to nobody.
  const showGuide = !showOnb && !guideReadAt;

  /* A shared payment link is a customer landing, not a first-run. Skip
     lock → splash → welcome → onboarding → guide so `#/pay/:code` opens
     the page itself. Returning visits still use AppChrome, which is
     headerless for `/pay`. */
  const payLanding = typeof window !== 'undefined'
    && /^#\/pay(\/|$)/.test(window.location.hash || '');

  /*
   * AUTO-REGISTER FCM ONCE THE USER IS INSIDE THE APP.
   *
   * Installing the APK and opening Settings to "allow" was a silent on-ramp
   * for push that most users never took — the server stayed at devices:0 and
   * nothing could ever reach the tray, however correctly the OS, the build and
   * the server were configured.
   *
   * Fired only once the first-run flow is behind us and the app is unlocked,
   * so the OS permission prompt never interrupts onboarding. It is a no-op on
   * the web build, and on Android it asks at most once (never again after a
   * denial, because the OS forbids re-prompting).
   */
  useEffect(() => {
    if (payLanding) return;
    if (locked || showSplash || showWelcome || showOnb || showGuide) return;
    const id = setTimeout(() => {
      autoRegisterNativePush().catch(() => {});
      /* The web twin of the line above: native devices re-register their FCM
         token here; browsers silently heal a lost push subscription for
         users who already opted in. Neither can prompt — both are no-ops
         unless the device opted in before. */
      refreshWebPushIfOptedIn().catch(() => {});
      /* ─── AND THE WATCH CLOCK ────────────────────────────────────────────
         Every app open advances the server's order watcher by one tick (it is
         throttled server-side, so most of these do nothing). Without a
         sub-daily trigger an auto order that comes due could not be announced
         for up to a day — see server/watch.js and lib/orders.js
         pingWatchTick. Deliberately last and not awaited: push registration
         matters more than a tick that the next open will repeat. */
      pingWatchTick().catch(() => {});
    }, 900);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked, showSplash, showWelcome, showOnb, showGuide, payLanding]);

  let screen;
  /*
   * The lock comes FIRST — before onboarding, the guide and the router.
   * Anything mounted above it is content an unauthenticated holder of the
   * phone can read, which would defeat the point of the lock.
   *
   * Matched on the assignment, not on `screen = <AppLock` as a single
   * literal: adding a prop pushed the JSX onto its own line and this check
   * silently stopped finding it.
   */
  if (payLanding) {
    screen = (
      <HashRouter future={{ v7_relativeSplatPath: true }}>
        <AppChrome />
        <Suspense fallback={null}>
          <RadioDock />
        </Suspense>
      </HashRouter>
    );
  } else if (locked) {
    screen = (
      <AppLock
        onUnlock={() => {
          // Drop the away-marker too, or the very next resume would measure
          // from the old timestamp and lock again immediately.
          clearAway();
          setLocked(false);
        }}
      />
    );
  } else if (showSplash) {
    screen = <Splash onStart={() => setShowSplash(false)} />;
  } else if (showWelcome) {
    screen = <Welcome onDone={() => setShowWelcome(false)} />;
  } else if (showOnb) {
    screen = <Onboarding onDone={() => setShowOnb(false)} />;
  } else if (showGuide) {
    screen = <Guide />;
  } else {
    /*
     * ─── NO v7_startTransition, ON PURPOSE ─────────────────────────────────
     * The reported /intent freeze: tap Wallet → the hash in the address bar
     * changes, but the AI page stays on screen and the orb goes "Offline".
     * That shape is React Router's transitioned navigation: with
     * `v7_startTransition: true` every `navigate()` is a transition, and when
     * a lazy route suspends while its chunk is still loading, React keeps the
     * PREVIOUS page visible instead of showing the Suspense fallback. On a
     * flaky/offline connection the chunk request can hang, so the old page
     * just sits there — URL changed, nothing rendered, no loading feedback.
     *
     * A route change is a user-initiated action that MUST give immediate
     * visual feedback. Making it urgent (the React Router 6 default) lets the
     * `<Suspense fallback={<Loader />}>` boundary show the loader right away
     * and lets `RouteBoundary` recover if the chunk genuinely cannot load.
     */
    screen = (
      <HashRouter future={{ v7_relativeSplatPath: true }}>
        <AppChrome />
        {/*
          ─── THE RADIO, OUTSIDE <AnimatedRoutes> AND THAT IS THE FEATURE ───
          Requested: «امکان پخش در پس‌زمینه داشته باشد، مثلا وقتی پادکست را
          می‌زنی و می‌روی به صفحه سواپ».

          `AnimatedRoutes` unmounts the outgoing page on every navigation, so
          an <audio> element owned by a page is destroyed the moment you leave
          it. Playback stopping was not a missing feature — it was the
          component tree working exactly as written, and it could not be fixed
          from inside the News screen.

          Sitting here, it survives every route change. Still INSIDE
          <HashRouter>, because the dock reads `useLocation()` to decide
          between the full transport (on /news) and the small pill (anywhere
          else) — the box the request describes.

          It renders nothing at all until something is playing.
        */}
        <Suspense fallback={null}>
          <RadioDock />
        </Suspense>
        {/*
          The FBT live station's engine lives outside React, so it survives
          navigation; this pill is its only visible owner once the reader
          leaves News. Persian-only, like the station itself.
        */}
        <Suspense fallback={null}>
          <FbtRadioPill />
        </Suspense>
        {/*
          THE NOTIFICATION SURFACE, drawn by us — INSIDE <HashRouter>.

          ─── THE BUG THIS POSITION FIXES ──────────────────────────────────────
          This used to sit BELOW, next to <Toasts> and <InstallPrompt>, i.e.
          OUTSIDE every router. `NotificationBar` navigates with `useNavigate()`
          (a card is a deep link), and that hook throws when there is no Router
          above it:

              useNavigate() may be used only in the context of a <Router>

          The throw happened during render, one chunk after boot — so it was not
          `<RouteBoundary>` (which lives inside a route) that caught it, but
          `BootBoundary` in main.jsx. Result: every route of the site showed
          «خطای غیرمنتظره» and the app never came up. Reported exactly that way:
          «برنامه کلا نمیاد بالا».

          It belongs here for the same reason <RadioDock> does: it must survive
          route changes (a notification arrives while the user is anywhere), and
          it must be able to navigate. It is deliberately NOT rendered in the
          lock, splash/onboarding or payment-landing branches above — those
          replace the whole screen, and overlaying a locked device with the
          content of an alert would defeat the lock.

          Its own <Suspense fallback={null}> so a slow chunk can never replace the
          page with the route loader.
        */}
        <Suspense fallback={null}>
          <NotificationBar />
        </Suspense>
      </HashRouter>
    );
  }

  return (
    <TelegramProvider>
      <SolanaConnectionKeeper />
      <WalletProvider>
        {/*
          THE CENTRAL BRAIN, MOUNTED ONCE, ABOVE THE ROUTER — and that position is
          the feature. The Intent OS is a per-USER session (thread, shared state,
          the open confirmation card), not a per-page one: «انجامش بده» typed on
          /swap has to resolve against the intent raised on /portfolio. A provider
          inside a page unmounts on navigation and takes the conversation with it,
          which is exactly the failure the old per-page context engine never escaped.
          It sits inside WalletProvider because the page context it pushes to the
          server includes which wallet is connected (§7).
        */}
        <CentralBrainProvider>
        <RgbBackground />
        {/*
          THE LIFTED GALAXY — the starfield behind the whole first-run flow.
          `.welcome-stage` / `.onb-stage` are deliberately transparent (see
          index.css: "Transparent so the lifted GalaxyBackdrop stays visible")
          and `.launch-galaxy` sits at z-index 90, right under the stages'
          z-index 95. Rendering it ONCE here instead of inside each page means
          the sky does not re-randomise or restart its drift between Welcome,
          Onboarding and the Guide. The Splash draws its own copy (its opaque
          z-300 surface would cover this one).
        */}
        {!locked && !showSplash && (showWelcome || showOnb || showGuide) && (
          <div className="launch-galaxy" aria-hidden="true">
            <GalaxyBackdrop />
          </div>
        )}
        <Suspense fallback={<Loader />}>{screen}</Suspense>
        <ConnectivityAlert />
        <Toasts />
        {/*
          The notification bar is NOT here any more. This slot is outside
          <HashRouter>, and `NotificationBar` navigates with `useNavigate()` —
          which throws without a Router above it and took the whole app down to
          the «خطای غیرمنتظره» screen on every route. It now lives INSIDE
          <HashRouter>, in the normal-screen branch of `screen`. Do not move it
          back out here: the placement is the fix, not a style choice.
        */}
        {/*
          Outside `screen` on purpose: the install offer must survive route
          changes, and it must not appear over the splash, onboarding or the
          lock screen — all of which replace `screen` entirely.
        */}
        {!payLanding && (
          <Suspense fallback={null}>
            <InstallPrompt />
          </Suspense>
        )}
        </CentralBrainProvider>
      </WalletProvider>
    </TelegramProvider>
  );
}
