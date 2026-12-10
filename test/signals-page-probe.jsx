/**
 * SIGNALS PAGE — mounted with the market data it is actually built for.
 * ---------------------------------------------------------------------------
 * ─── THE BUG THIS EXISTS TO FIND ────────────────────────────────────────────
 * Reported: «صفحه سیگنال میزنه به مشکل خورد» — the Signals screen lands on the
 * "a problem occurred" card (RouteBoundary) instead of showing signals.
 *
 * The screen suite already mounts `<Signals />` and passes. It passes because
 * it mounts the page and asserts on the FIRST paint, before any poll has
 * resolved: with no coins there are no signal cards, and the card component is
 * never constructed. The whole intelligence centre — the part the screen
 * exists for — is skipped, exactly like `<CoinDetail />` with no id skipping
 * analyze()/VerdictPanel/CandleChart. See test/coindetail-probe.jsx for the
 * same gap one screen over.
 *
 * So this probe does the opposite: it serves real response shapes, waits for
 * the polls to land, and asserts that a CARD actually rendered. "Rendered
 * without an error" is worthless here unless something proves the code path
 * ran — a page that paints nothing also paints nothing wrong.
 *
 * ─── WHAT IT FOUND ──────────────────────────────────────────────────────────
 * `SignalCard` read `t` from its PROPS while every other component in the file
 * calls `useTranslation()` itself, and neither call site (the global list and
 * `SolanaSignalCard`) passed one. The first card therefore threw
 * `TypeError: t is not a function` during render — past <Suspense>, into
 * RouteBoundary, which is the reported screen. Both tabs, every language,
 * every asset: not intermittent at all once data arrives.
 *
 * ─── WHY THESE DATA SHAPES ──────────────────────────────────────────────────
 * The card path is reached from several directions and each one has its own
 * way of being thin or malformed, so each is a case:
 *
 *   • live markets + live pulse — the ordinary path, cards must render READY
 *   • pulse endpoint down — the page must fall back to computePulseLocal and
 *     still render cards (the pulse is an enhancement, never a dependency)
 *   • markets 429 / an error object / an HTML string — `usePoll` stores
 *     whatever resolves, so `coins` can be a non-array; the offline snapshot
 *     then supplies the rows and cards STILL render
 *   • empty markets — no cards, and the honest empty state instead
 *   • the Solana tab — a separate component (`SolanaSignalCard`) that computes
 *     its own signal and renders the SAME card, so it needs its own case
 *   • a flat / null-filled sparkline — analyze() and the evidence builder must
 *     not divide by zero on the way to the card
 *
 * Interactions are driven the way a user drives them (click the Why button,
 * click the alert bell, switch horizon) because a crash in a sheet or a modal
 * is invisible to a mount-only test.
 *
 * The network is stubbed at `fetch`, so every layer below (api.js → hooks →
 * page) runs its real code. Stubbing the hooks would skip exactly the parsing
 * and guarding that a data-shaped crash lives in.
 */
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { HashRouter, Route, Routes } from 'react-router-dom';
import i18n from '../src/i18n/index.js';
import { TelegramProvider } from '../src/context/TelegramContext.jsx';
import { WalletProvider } from '../src/context/WalletContext.jsx';
import Signals from '../src/pages/Signals.jsx';
import RouteBoundary from '../src/components/RouteBoundary.jsx';
import { clearApiCache } from '../src/lib/api.js';
import { CLASS, classKey } from '../src/lib/signalEngine.js';
/* Imported as modules, not read from disk: this file runs from Vite's bundle
   directory, where a relative `import.meta.url` path points nowhere. */
import LOCALE_EN from '../src/i18n/locales/en.json';
import LOCALE_FA from '../src/i18n/locales/fa.json';
import LOCALE_AR from '../src/i18n/locales/ar.json';

/* ── believable upstream rows. Overridden per case. ─────────────────────── */

/** A price series of n points shaped by f — the {t,p} shape getChart returns. */
const series = (n, f) =>
  Array.from({ length: n }, (_, i) => ({ t: Date.now() - (n - i) * 3600_000, p: f(i) }));

/** A 7-day sparkline, which is what the market row carries. */
const spark = (n, f) => Array.from({ length: n }, (_, i) => f(i));

const btc = {
  id: 'bitcoin',
  symbol: 'BTC',
  name: 'Bitcoin',
  image: null,
  rank: 1,
  price: 65_000,
  change1h: 0.4,
  change24h: 3.2,
  change7d: 8.6,
  mcap: 1.28e12,
  volume: 3.1e10,
  supply: 19_700_000,
  high24h: 66_100,
  low24h: 63_200,
  ath: 73_000,
  athChange: -11,
  sparkline: spark(60, (i) => 62_000 + Math.sin(i / 5) * 900 + i * 55),
  dataProvenance: 'live'
};

const eth = {
  ...btc,
  id: 'ethereum',
  symbol: 'ETH',
  name: 'Ethereum',
  rank: 2,
  price: 3_200,
  change24h: -2.4,
  change7d: -5.1,
  mcap: 3.8e11,
  volume: 1.4e10,
  sparkline: spark(60, (i) => 3_400 - Math.sin(i / 4) * 60 - i * 3)
};

/** A market-wide pulse in the server's own shape (fbt.signal-pulse.v1). */
const livePulse = {
  schema: 'fbt.signal-pulse.v1',
  at: Date.now(),
  source: 'live',
  dataProvenance: { global: 'coingecko', markets: 'coingecko', smartMoney: 'live' },
  sentiment: { score: 63, label: 'bullish' },
  risk: { score: 44, label: 'MEDIUM' },
  aiConfidence: 78,
  momentum: { score: 21, label: 'moderate', direction: 'up' },
  volatility: { score: 38, label: 'moderate' },
  liquidity: { score: 71, label: 'strong', turnoverPct: 8.9 },
  breadth: { up: 13, total: 20, avgChange: 1.8 },
  smartMoney: {
    dataStatus: 'live',
    whaleActivity: 4,
    netFlowUsd: 1.2e8,
    accumulationUsd: 3.4e8,
    distributionUsd: 2.2e8
  },
  lastUpdate: Date.now()
};

const smartMoney = {
  dataStatus: 'live',
  metrics: {
    whaleActivity: { value: 4 },
    netFlow: { value: 1.2e8 },
    accumulation: { valueUsd: 3.4e8 },
    distribution: { valueUsd: 2.2e8 }
  },
  tokenActivity: [
    { symbol: 'BTC', netUsd: 8.1e7, signal: 'ACCUMULATION' },
    { symbol: 'ETH', netUsd: -2.2e7, signal: 'DISTRIBUTION' }
  ]
};

const radar = {
  schema: 'fbt.solana-radar.v1',
  at: Date.now(),
  dataStatus: 'live',
  limit: 10,
  tokens: [
    {
      address: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
      symbol: 'BONK',
      name: 'Bonk',
      dex: 'raydium',
      ageHours: 900,
      liquidityUsd: 4.2e6,
      volumeH24: 1.1e7,
      buysH24: 900,
      sellsH24: 610,
      buyRatio: 0.6,
      fdv: 2.1e9,
      smartWallets: 4,
      opportunityScore: 68,
      riskScore: 41,
      riskLabel: 'MEDIUM',
      topHolderPct: 18,
      holderTrend: 'rising',
      whaleFlow: 'inflow',
      dexPressure: 'buy',
      flags: [],
      mintAuthority: null,
      freezeAuthority: null,
      lpLocked: null,
      honeypot: null,
      liquidityRemoval: null
    }
  ],
  coverage: { sources: ['dexscreener-pairs'], note: 'observed fields only' }
};

const whyAnswer = {
  schema: 'fbt.signal-why.v1',
  source: 'local',
  providers: [],
  technical: 'RSI is mid-range while MACD histogram is positive.',
  market: 'Turnover is healthy against the market cap.',
  onchain: 'On-chain data was unavailable for this asset.',
  sentiment: 'Market sentiment is mildly bullish.',
  conclusion: 'Measured evidence leans positive with moderate confidence.',
  agreement: 100,
  disagree: false,
  evidenceCount: 7
};

/* ── the cases ───────────────────────────────────────────────────────────── */

const CASES = [
  {
    name: 'short chart without a sparkline stops loading honestly',
    markets: [{ ...btc, sparkline: [] }], chart: series(5, (i) => 62000 + i), pulse: livePulse,
    expectCards: 1, expectUnavailable: true
  },
  {
    name: 'a thin chart falls back to real market sparkline samples',
    markets: [btc, eth], chart: series(5, (i) => 62000 + i), pulse: livePulse,
    expectCards: 1, expectDecision: true
  },
  {
    name: 'live markets + live pulse (the ordinary path)',
    markets: [btc, eth],
    chart: series(60, (i) => 62_000 + Math.sin(i / 5) * 900 + i * 55),
    pulse: livePulse,
    expectCards: 1
  },
  {
    /*
     * The pulse endpoint is an ENHANCEMENT. When it 502s the page must fall
     * back to computePulseLocal and still render every card — a dead pulse
     * must never take the signal list with it.
     */
    name: 'pulse endpoint down → local pulse, cards still render',
    markets: [btc, eth],
    chart: series(60, (i) => 62_000 + i * 40),
    pulse: { status: 502, body: { error: 'SIGNAL_PULSE_UNAVAILABLE', detail: 'upstream' } },
    expectCards: 1
  },
  {
    /*
     * CoinGecko's public tier answers 429 with a JSON OBJECT, and usePoll
     * stores whatever resolves. getMarkets then falls back to the offline
     * snapshot — which carries sparklines — so cards render anyway. This is
     * the «بعضی اوقات» shape: the same screen works, then does not, then works.
     */
    name: 'a 429 object instead of the markets array',
    markets: { status: 429, body: { status: { error_code: 429, error_message: 'rate limited' } } },
    chart: series(60, (i) => 62_000 + i * 40),
    pulse: livePulse,
    expectCards: 'any'
  },
  {
    name: 'an HTML string from a captive portal instead of markets',
    markets: { status: 200, body: '<html><body>blocked by proxy</body></html>', html: true },
    chart: series(60, (i) => 62_000 + i * 40),
    pulse: livePulse,
    expectCards: 'any'
  },
  {
    /*
     * Our OWN API saying the upstream is down — the shape this page sees in a
     * sandbox or during a CoinGecko outage: /api/markets answers 502
     * {"error":"UPSTREAM_FAILED"}, getMarkets falls back to the bundled
     * snapshot and tags it `dataProvenance:'offline'`, and computePulseLocal
     * then reports `source:'offline'`. That is the path whose locale key was
     * missing, so the case asserts the copy as well as the survival.
     */
    name: 'our API 502s (upstream down) → offline snapshot, cards still render',
    markets: { status: 502, body: { error: 'UPSTREAM_FAILED', detail: 'fetch failed' } },
    chart: { status: 502, body: { error: 'UPSTREAM_FAILED', detail: 'fetch failed' } },
    global: { status: 502, body: { error: 'UPSTREAM_FAILED', detail: 'fetch failed' } },
    pulse: { status: 502, body: { error: 'SIGNAL_PULSE_UNAVAILABLE', detail: 'fetch failed' } },
    expectCards: 'any'
  },
  {
    /* Genuinely nothing to show: the honest empty state, not a crash. */
    name: 'empty markets → no cards, honest empty state',
    markets: [],
    chart: [],
    pulse: livePulse,
    expectCards: 0
  },
  {
    /*
     * A dead stablecoin: every point identical. Any (hi - lo) denominator is
     * zero and any percentile over a zero-width range is NaN, on the way into
     * the very same card component.
     */
    name: 'a perfectly flat sparkline (pegged or halted asset)',
    markets: [{ ...btc, sparkline: spark(60, () => 1), price: 1 }],
    chart: series(60, () => 1),
    pulse: livePulse,
    expectCards: 'any'
  },
  {
    /* CoinGecko emits nulls for gaps; Number(null) is 0 and 0 is finite. */
    name: 'a sparkline containing nulls',
    markets: [{ ...btc, sparkline: spark(60, (i) => (i % 6 === 0 ? null : 60_000 + i * 30)) }],
    chart: series(60, (i) => (i % 6 === 0 ? null : 60_000 + i * 30)),
    pulse: livePulse,
    expectCards: 'any'
  },
  {
    /* Market rows whose numbers arrived as strings from a proxy. */
    name: 'coin fields that are strings instead of numbers',
    markets: [{ ...btc, price: '65000', volume: 'N/A', change24h: '3.2', mcap: null }],
    chart: series(60, (i) => 62_000 + i * 40),
    pulse: livePulse,
    expectCards: 'any'
  },
  {
    /*
     * The chart endpoint resolving to a JSON STRING (a proxy helpfully
     * serialising its error page). usePoll stores whatever resolves, so
     * `chart` used to be a string and the page's `.map` died on it. The
     * series coercion must treat it as "no chart" and use the sparkline.
     */
    name: 'a JSON string where the chart array should be',
    markets: [btc, eth],
    chart: { status: 200, body: 'upstream temporarily unavailable' },
    pulse: livePulse,
    expectCards: 'any'
  },
  {
    /* `[ts, price]` tuples (raw CoinGecko market_chart) instead of {t,p}. */
    name: 'chart rows as [ts, price] tuples',
    markets: [btc, eth],
    chart: { status: 200, body: Array.from({ length: 60 }, (_, i) => [Date.now() - (60 - i) * 3600_000, 62_000 + i * 40]) },
    pulse: livePulse,
    expectCards: 'any'
  }
];

/** The Solana tab: a different component, the same card at the bottom. */
const SOLANA_CASE = {
  name: 'the Solana tab (its own card component)',
  markets: [{ ...btc, id: 'solana', symbol: 'SOL', name: 'Solana', price: 148, change24h: 4.1, change7d: 9.2, sparkline: spark(60, (i) => 140 + Math.sin(i / 6) * 4 + i * 0.2) }],
  chart: series(60, (i) => 140 + Math.sin(i / 6) * 4 + i * 0.2),
  coin: { id: 'solana', symbol: 'SOL', name: 'Solana', price: 148, change24h: 4.1, change7d: 9.2, mcap: 6.8e10, volume: 3.1e9 },
  pulse: livePulse,
  radar,
  intel: { configured: false }
};

function Wrap({ children }) {
  return (
    <TelegramProvider>
      <WalletProvider>
        <HashRouter>{children}</HashRouter>
      </WalletProvider>
    </TelegramProvider>
  );
}

/** Build the stubbed fetch for one case. */
function stubFetch(c) {
  const res = (body, status = 200, html = false) => ({
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => (html ? 'text/html' : 'application/json') },
    json: async () => {
      if (html) throw new SyntaxError('Unexpected token < in JSON');
      return body;
    },
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body))
  });

  /** A case entry may be a value, or {status, body, html} for a bad response. */
  const out = (v, fallbackBody) => {
    if (v && typeof v === 'object' && !Array.isArray(v) && 'status' in v) {
      return res(v.body ?? fallbackBody, v.status, v.html);
    }
    return res(v === undefined ? fallbackBody : v);
  };

  return async (url, opts = {}) => {
    const u = String(url);
    const method = String(opts?.method || 'GET').toUpperCase();

    if (u.includes('/signals/why')) return res(whyAnswer);
    if (u.includes('/signals/solana/radar')) return out(c.radar, { dataStatus: 'unavailable', tokens: [] });
    if (u.includes('/signals/pulse')) return out(c.pulse, livePulse);
    if (u.includes('/v1/smart-money/')) return out(c.smartMoney, smartMoney);
    if (u.includes('/perp/markets')) return res({ assets: [] });
    if (u.includes('/solana/intel/')) return out(c.intel, { configured: false });
    if (u.includes('/ai/status')) return out(c.aiStatus, { enabled: false, providers: [] });
    if (u.includes('/ai/brief')) return out(c.brief, {});
    if (u.includes('/ai/outlook')) return out(c.outlook, {});
    if (method === 'POST') return res({ ok: true });

    if (u.includes('/chart/')) return out(c.chart, series(60, (i) => 100 + i));
    if (u.includes('/ohlc/')) return res([]);
    if (u.includes('/coin/')) return out(c.coin, c.markets?.[0] ?? btc);
    if (u.includes('/global')) {
      return out(c.global, { mcap: 2.3e12, volume: 9.1e10, mcapChange: 1.4, btcDominance: 55.8, ethDominance: 16.2, coins: 13_000, markets: 900 });
    }
    if (u.includes('/markets')) return out(c.markets, [btc, eth]);
    return res({});
  };
}

/**
 * Text that proves a translation function ran, not that a key was printed.
 * Returns the offending fragment so a failure names the missing key instead of
 * just saying "something is wrong" — an untranslated screen is a locale gap,
 * and which key is missing is the whole report.
 *
 * The pattern needs TWO dots. A single-dot pattern matches ordinary prose:
 * the page's own subtitle ends with "Signals. Only measured evidence…", and a
 * test that fails on its own product's copy teaches the next person to delete
 * the assertion. `namespace.group.key` is what i18next echoes back for a key
 * it could not resolve, and no sentence in any of the twelve locales looks
 * like that.
 */
const rawKeyIn = (s) => {
  const m = /\b[a-z][\w-]*\.[a-z][\w-]*\.[a-zA-Z][\w-]*\b/.exec(s || '');
  if (m) return m[0];
  const e = /\bis not a function\b|\bCannot read properties of\b/i.exec(s || '');
  return e ? e[0] : null;
};

async function settle(ms = 40) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

export async function run(container) {
  const out = [];
  const errors = [];
  const check = (name, ok) => out.push([name, Boolean(ok)]);

  const realError = console.error;
  console.error = (...a) => {
    const s = String(a[0] ?? '');
    if (s.includes('useLayoutEffect') || s.includes('act(') || s.includes('not wrapped')) return;
    if (s.includes('Not implemented')) return;
    if (s.includes('ReactDOMTestUtils.act') || s.includes('is deprecated')) return;
    if (s.includes('React Router Future Flag')) return;
    errors.push(s);
  };

  const realFetch = globalThis.fetch;
  let reloads = 0;

  try {
    /* ── a server-side AI outlook in a DRIFTED shape ─────────────────────
       getOutlook SPREADS the server JSON (`if (res?.summary) return { ...res }`).
       The server normalises its own answer, but a proxy, or a model that
       changed shape between versions, can still deliver `drivers:"text"`,
       an object headline, or a string confidence. The AI panel used to feed
       those straight into React (an object child is an instant crash) and
       call `.map` on a string — production-only crashes, invisible here
       until now because every case stubbed AI as disabled.

       This pass runs FIRST ON PURPOSE: `aiStatus()` is memoised for the
       session, and only this case may observe `{enabled:true}` (server
       mode). Everything mounted afterwards falls through `{}` to the local
       narrator exactly as before. */
    {
      const c = {
        name: 'server AI with drifted shapes (object headline, string drivers)',
        markets: [btc, eth],
        chart: series(60, (i) => 62_000 + Math.sin(i / 5) * 900 + i * 55),
        pulse: livePulse,
        aiStatus: { enabled: true, providers: ['gemini'] },
        outlook: {
          bias: 'definitely-not-a-bias',
          confidence: 'very',
          headline: { fa: 'تیتر' },
          summary: ['array', 'instead', 'of', 'string'],
          range: { low: 'a lot', high: 'the moon', horizonDays: 'soon' },
          drivers: 'momentum, whales and a dovish Fed',
          risks: 42,
          invalidation: { level: 62000 },
          model: 'gemini-2.5'
        }
      };
      globalThis.fetch = stubFetch(c);
      clearApiCache();
      const before = errors.length;
      const root = createRoot(container);
      let threw = null;
      try {
        await act(async () => {
          root.render(
            <Wrap>
              <RouteBoundary t={(k) => k} reload={() => { reloads += 1; }}>
                <Routes>
                  <Route path="*" element={<Signals />} />
                </Routes>
              </RouteBoundary>
            </Wrap>
          );
        });
        await settle(920);
        const aiTab = [...container.querySelectorAll('.sic-detail-tabs button')][1];
        check('the AI analysis tab exists for the drifted-outlook pass', Boolean(aiTab));
        if (aiTab) {
          await act(async () => { aiTab.click(); });
          /* AnimatePresence mode="wait" mounts the new tab only after the old
             one exits, and exit animations run far past 300ms in jsdom; a
             shorter wait reads the OLD panel and proves nothing. */
          await settle(1500);
        }
      } catch (e) {
        threw = e;
      }
      const text = (container.textContent || '').replace(/\s+/g, ' ');
      check(`${c.name}: renders without throwing`, !threw);
      check(`${c.name}: no React error was logged`, errors.length === before);
      check(`${c.name}: the route boundary did not catch a crash`, !/crash\.(title|body|stillBrokenTitle|stillBrokenBody)/.test(text) && reloads === 0);
      check(`${c.name}: the focus card survived the drifted AI payload`, container.querySelectorAll('.sic-card').length === 1);
      /* The AI panel itself must still be PAINTED — a guard that quietly
         swallowed the whole tab would pass every line above. */
      check(`${c.name}: the AI panel still rendered (not a silent blank)`, Boolean(container.querySelector('.sic-ai-panel')));
      const rawToxic = rawKeyIn(text);
      check(`${c.name}: no raw i18n key leaked from the drifted fields${rawToxic ? ` (found "${rawToxic}")` : ''}`, !rawToxic);
      if (c.expectUnavailable) {
        check('a completed but thin feed is not an endless analysis spinner', !container.querySelector('.sic-focus-loading') && Boolean(container.querySelector('[data-testid="signal-analysis-unavailable"]')));
        check('thin data offers an explicit retry', Boolean(container.querySelector('[data-testid="signal-analysis-unavailable"] button')));
      }
      if (c.expectDecision) check('real sparkline fallback reaches the decision card', Boolean(container.querySelector('[data-testid="signal-decision"]')));
      if (threw) errors.push(`${c.name}: ${threw.message}`);
      try {
        await act(async () => root.unmount());
      } catch {
        /* an unmount failure is not the thing under test */
      }
      container.innerHTML = '';
    }

    /* ── the data cases, one mount each ─────────────────────────────────── */
    for (const c of CASES) {
      globalThis.fetch = stubFetch(c);
      /* api.js memoizes per key for 30s; without this the previous case's
         response would be served and the case would prove nothing. */
      clearApiCache();
      const before = errors.length;
      const root = createRoot(container);
      let threw = null;

      try {
        await act(async () => {
          root.render(
            <Wrap>
              <RouteBoundary t={(k) => k} reload={() => { reloads += 1; }}>
                <Routes>
                  <Route path="*" element={<Signals />} />
                </Routes>
              </RouteBoundary>
            </Wrap>
          );
        });
        /* Let every poll land and the cards render. This wait is the whole
           point of the file: the screen suite asserts before it. */
        await settle(60);
      } catch (e) {
        threw = e;
      }

      const cards = container.querySelectorAll('.sic-card');
      const text = (container.textContent || '').replace(/\s+/g, ' ');
      /*
       * `stillBroken*` is what the boundary renders for a chunk it has already
       * refreshed once — the old set listed `updateTitle`, which no longer
       * exists, so the one state that means "the deploy raced us" would have
       * read as "no crash happened".
       */
      const boundaryFired = /crash\.(title|body|stillBrokenTitle|stillBrokenBody)/.test(text);

      check(`${c.name}: page renders without throwing`, !threw);
      check(`${c.name}: no React error was logged`, errors.length === before);
      check(`${c.name}: the route boundary did not catch a crash`, !boundaryFired && reloads === 0);

      if (c.expectCards === 0) {
        check(`${c.name}: no card is invented when there is no data`, cards.length === 0);
      } else {
        /* The assertion that makes every other line above meaningful. */
        const wanted = typeof c.expectCards === 'number' ? c.expectCards : 1;
        check(
          `${c.name}: selected signal card rendered without duplicate token cards (${cards.length})`,
          typeof c.expectCards === 'number' ? cards.length === wanted : cards.length >= wanted
        );
        const raw = rawKeyIn(text);
        check(`${c.name}: card copy is translated, not a raw key${raw ? ` (found "${raw}")` : ''}`, !raw);
      }

      if (threw) errors.push(`${c.name}: ${threw.message}`);
      try {
        await act(async () => root.unmount());
      } catch {
        /* an unmount failure is not the thing under test */
      }
      container.innerHTML = '';
    }

    /* ── alert rows written by an older build, still in localStorage ──────
       AlertSheet read `a.symbol.toUpperCase()` on every stored row; a row
       from an older build (or one truncated by a full storage quota) can
       have no symbol at all, and a kind this build no longer knows. Opening
       the sheet then took the WHOLE page to the crash card — the exact
       «خیلی اوقات… مشکلی پیش اومده» shape: only some users, only sometimes. */
    {
      window.localStorage.setItem('fbt-signal-alerts-v1', JSON.stringify([
        { id: 'legacy-1', active: true }, /* ← no symbol at all */
        { id: 'legacy-2', symbol: 'BTC', kind: 'mysteryKind', condition: 'above', value: 70000, active: true, firedCount: 2 },
        { id: 'legacy-3', symbol: 'BTC', kind: 'price', condition: 'below', value: 60000, active: true }
      ]));
      const c = CASES.find((row) => row.name === 'live markets + live pulse (the ordinary path)');
      globalThis.fetch = stubFetch(c);
      clearApiCache();
      const before = errors.length;
      const root = createRoot(container);
      let threw = null;
      try {
        await act(async () => {
          root.render(
            <Wrap>
              <RouteBoundary t={(k) => k} reload={() => { reloads += 1; }}>
                <Routes>
                  <Route path="*" element={<Signals />} />
                </Routes>
              </RouteBoundary>
            </Wrap>
          );
        });
        await settle(920);
        const card = container.querySelector('.sic-card');
        const alertBtn = card
          ? [...card.querySelectorAll('button')].find((b) => /alert|هشدار|تنبيه/i.test(`${b.textContent} ${b.getAttribute('aria-label') || ''}`))
          : null;
        check('legacy alert rows: the alert bell is still wired', Boolean(alertBtn));
        if (alertBtn) {
          await act(async () => { alertBtn.click(); });
          await settle(40);
        }
      } catch (e) {
        threw = e;
      }
      check('legacy alert rows: renders without throwing', !threw);
      check('legacy alert rows: no React error was logged', errors.length === before);
      check('legacy alert rows: the route boundary did not catch a crash', !/crash\.(title|body|stillBrokenTitle|stillBrokenBody)/.test((document.body.textContent || '').replace(/\s+/g, ' ')) && reloads === 0);
      check('legacy alert rows: the sheet opened and skipped the shapeless row', Boolean(document.querySelector('.sic-modal')));
      if (threw) errors.push(`legacy alerts: ${threw.message}`);
      try {
        await act(async () => root.unmount());
      } catch {
        /* an unmount failure is not the thing under test */
      }
      container.innerHTML = '';
      window.localStorage.removeItem('fbt-signal-alerts-v1');
    }

    /* ── an alert that cannot do its job is refused, OUT LOUD ─────────────
       The sheet used to say nothing at all. `Number(value) || 0` turned an
       empty field into «price above 0» — true for every asset, so the rule
       fired the moment it was arms and taught the user that alerts are noise;
       a 250% confidence rule was stored although it can never fire; and an
       already-true rule was accepted without a word. Each refusal now has a
       sentence, and the sentence is the locale's — asserted against the
       bundle's own `t()` so a missing key fails here rather than shipping a
       raw `signals.intel.alert.err.*` to a phone. */
    {
      window.localStorage.removeItem('fbt-signal-alerts-v1');
      const c = CASES.find((row) => row.name === 'live markets + live pulse (the ordinary path)');
      globalThis.fetch = stubFetch(c);
      clearApiCache();
      const before = errors.length;
      const root = createRoot(container);
      let threw = null;
      try {
        await act(async () => {
          root.render(
            <Wrap>
              <RouteBoundary t={(k) => k} reload={() => { reloads += 1; }}>
                <Routes>
                  <Route path="*" element={<Signals />} />
                </Routes>
              </RouteBoundary>
            </Wrap>
          );
        });
        await settle(920);
        const card = container.querySelector('.sic-card');
        const bell = card
          ? [...card.querySelectorAll('button')].find((b) => /alert|هشدار|تنبيه/i.test(`${b.textContent} ${b.getAttribute('aria-label') || ''}`))
          : null;
        check('alert rules: the bell is wired on a READY card', Boolean(bell));
        if (bell) {
          await act(async () => { bell.click(); });
          await settle(60);
          const modal = document.querySelector('.sic-modal');
          check('alert rules: the sheet opened', Boolean(modal));

          const input = modal?.querySelector('input[type="number"]') || null;
          const selects = modal ? [...modal.querySelectorAll('[data-testid^="signal-alert-"] .modern-select-trigger')] : [];
          const submit = modal
            ? [...modal.querySelectorAll('button')].find((b) => b.textContent.trim() === i18n.t('signals.intel.alert.create'))
            : null;
          check('alert rules: the value field and Create button exist', Boolean(input && submit && selects.length === 2));

          /* React ignores a plain `.value =` assignment; the native setter plus
             a real `input`/`change` event is what the browser does. */
          const setValue = async (v) => {
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
            await act(async () => {
              setter.call(input, v);
              input.dispatchEvent(new window.Event('input', { bubbles: true }));
            });
            await settle(10);
          };
          const setSelect = async (el, v) => {
            await act(async () => { el.click(); });
            await settle(20);
            const label = i18n.t(`signals.intel.alert.${v}`);
            const option = [...document.body.querySelectorAll('.sic-glass-options [role="option"]')].find((row) => row.querySelector('.modern-select-opt-label')?.textContent === label);
            check(`the glass alert popup offers ${v}`, Boolean(option));
            if (!option) throw new Error(`Missing alert option: ${v}`);
            await act(async () => { option.click(); });
            await settle(20);
          };
          const clickCreate = async () => {
            await act(async () => { submit.click(); });
            await settle(20);
          };
          const said = () => (modal?.querySelector('[role="alert"]')?.textContent || '').trim();
          const hint = () => (modal?.querySelector('.sic-alert-hint')?.textContent || '').trim();
          const stored = () => JSON.parse(window.localStorage.getItem('fbt-signal-alerts-v1') || '[]');

          if (input && submit && selects.length === 2) {
            const [kindSelect, condSelect] = selects;

            /* 1. empty field — asks for a number instead of arming «above 0» */
            check('an empty threshold shows no reading to compare against', hint() === '');
            await clickCreate();
            check('an empty threshold asks for a number', said() === i18n.t('signals.intel.alert.err.value'));
            check('an empty threshold arms nothing', stored().length === 0);
            check('the refusal is announced to a screen reader',
              modal?.querySelector('.sic-alert-err')?.getAttribute('role') === 'alert');

            /* 2. price 0 — nothing is "above zero and worth a notification" */
            await setValue('0');
            await clickCreate();
            check('a price of zero is refused as a price', said() === i18n.t('signals.intel.alert.err.price'));
            check('a refused price is not stored', stored().length === 0);

            /* 3. a 250% confidence rule can never fire — say so, don't store it */
            await setSelect(kindSelect, 'confidence');
            await setValue('250');
            await clickCreate();
            check('a 250% confidence rule is refused as out of range', said() === i18n.t('signals.intel.alert.err.range'));
            check('a refused percentage is not stored', stored().length === 0);

            /* 4. already true: BTC is 65 000, so «price above 1 000» is now */
            await setSelect(kindSelect, 'price');
            await setSelect(condSelect, 'above');
            await setValue('1000');
            /*
             * The sheet used to ask «above what?» while the live price sat one
             * screen behind it. The hint is the reading plus the distance, in
             * the unit of the kind — and on a threshold the reading already
             * satisfies it says so BEFORE the user presses Create.
             */
            check('a threshold on the wrong side warns before Create is pressed',
              hint().includes(i18n.t('signals.intel.alert.err.already')));
            await clickCreate();
            check('a rule that is already true is refused, with the reason', said() === i18n.t('signals.intel.alert.err.already'));
            check('an already-true rule is not stored', stored().length === 0);

            /* 4b. the reading itself, with the distance to the typed number */
            await setValue('71500');
            check('the sheet shows the live reading and how far the rule is from it',
              hint() === [
                i18n.t('signals.intel.alert.now', { v: '65,000' }),
                i18n.t('signals.intel.alert.away', { v: '10' })
              ].join(' · '));

            /* 5. a rule that can actually wait IS armed, and the message goes */
            await setValue('120000');
            await clickCreate();
            check('a rule that can fire is armed and stored', stored().length === 1);
            check('the refusal message is gone once the rule is armed', said() === '' && !modal?.querySelector('[role="alert"]'));

            /* 6. the same threshold again is a no-op, not a second row */
            await setValue('120000');
            await clickCreate();
            check('the same threshold twice does not arm a duplicate', stored().length === 1);

            /* 7. every sentence is real copy, never a key */
            const sentences = ['value', 'price', 'range', 'negative', 'duplicate', 'many', 'already']
              .map((k) => i18n.t(`signals.intel.alert.err.${k}`));
            check('all seven refusals resolve to sentences, not raw keys',
              sentences.every((s) => s && !/^signals\./.test(s) && s.length > 12));
          }
        }
      } catch (e) {
        threw = e;
      }
      check('alert rules: the pass renders without throwing', !threw);
      check('alert rules: no React error was logged', errors.length === before);
      if (threw) errors.push(`alert rules: ${threw.message}`);
      try {
        await act(async () => root.unmount());
      } catch {
        /* an unmount failure is not the thing under test */
      }
      container.innerHTML = '';
      window.localStorage.removeItem('fbt-signal-alerts-v1');
    }

    /* ── the list of armed rules explains each one ────────────────────────
       A rule that can never fire sat in this list looking exactly like a
       working one — no user can tell «confidence above 250» from a rule that
       will actually notify them. The list now says, per row, either why the
       rule is dead or how far it is from the reading held right now (and
       when the reading already satisfies it). A rule that is neither gets no
       caption at all, because an empty line beats an invented one. */
    {
      window.localStorage.setItem('fbt-signal-alerts-v1', JSON.stringify([
        { id: 'near-1', symbol: 'BTC', kind: 'price', condition: 'above', value: 71_500, active: true, firedCount: 0, createdAt: 1 },
        { id: 'dead-1', symbol: 'BTC', kind: 'confidence', condition: 'above', value: 250, active: true, firedCount: 0, createdAt: 2 },
        { id: 'dup-1', symbol: 'BTC', kind: 'price', condition: 'below', value: 65_000, active: true, firedCount: 1, createdAt: 3 }
      ]));
      const c = CASES.find((row) => row.name === 'live markets + live pulse (the ordinary path)');
      globalThis.fetch = stubFetch(c);
      clearApiCache();
      const before = errors.length;
      const root = createRoot(container);
      let threw = null;
      try {
        await act(async () => {
          root.render(
            <Wrap>
              <RouteBoundary t={(k) => k} reload={() => { reloads += 1; }}>
                <Routes>
                  <Route path="*" element={<Signals />} />
                </Routes>
              </RouteBoundary>
            </Wrap>
          );
        });
        await settle(920);
        const card = container.querySelector('.sic-card');
        const bell = card
          ? [...card.querySelectorAll('button')].find((b) => /alert|هشدار|تنبيه/i.test(`${b.textContent} ${b.getAttribute('aria-label') || ''}`))
          : null;
        if (bell) {
          await act(async () => { bell.click(); });
          await settle(60);
        }
        const modal = document.querySelector('.sic-modal');
        const gapText = (modal?.querySelector('.sic-alert-gap')?.textContent || '').trim();
        const deadText = (modal?.querySelector('.sic-alert-dead')?.textContent || '').trim();
        check('the armed-rule list renders every stored rule', Boolean(modal) && (modal.querySelectorAll('.sic-btn').length >= 3));
        check('a live rule shows how far it is from the reading we hold',
          gapText === i18n.t('signals.intel.alert.away', { v: '10' }));
        check('a rule that can never fire says so, instead of waiting silently',
          deadText === i18n.t('signals.intel.alert.never.range'));
        check('a rule the reading already satisfies is marked as firing now',
          (modal?.textContent || '').includes(i18n.t('signals.intel.alert.err.already')));
      } catch (e) {
        threw = e;
      }
      check('armed-rule captions: the pass renders without throwing', !threw);
      check('armed-rule captions: no React error was logged', errors.length === before);
      if (threw) errors.push(`armed-rule captions: ${threw.message}`);
      try {
        await act(async () => root.unmount());
      } catch {
        /* an unmount failure is not the thing under test */
      }
      container.innerHTML = '';
      window.localStorage.removeItem('fbt-signal-alerts-v1');
    }

    /* ── the Solana tab, reached by clicking the way a user does ────────── */
    {
      const c = SOLANA_CASE;
      globalThis.fetch = stubFetch(c);
      clearApiCache();
      const before = errors.length;
      const root = createRoot(container);
      let threw = null;
      try {
        await act(async () => {
          root.render(
            <Wrap>
              <RouteBoundary t={(k) => k} reload={() => { reloads += 1; }}>
                <Routes>
                  <Route path="*" element={<Signals />} />
                </Routes>
              </RouteBoundary>
            </Wrap>
          );
        });
        await settle(60);
        const solTab = [...container.querySelectorAll('.sic-market-tabs button')][1];
        check('the Solana tab button exists', Boolean(solTab));
        if (solTab) {
          await act(async () => { solTab.click(); });
          await settle(60);
        }
      } catch (e) {
        threw = e;
      }
      const text = (container.textContent || '').replace(/\s+/g, ' ');
      check(`${c.name}: renders without throwing`, !threw);
      check(`${c.name}: no React error was logged`, errors.length === before);
      check(`${c.name}: the route boundary did not catch a crash`, !/crash\.(title|body)/.test(text));
      const rawSol = rawKeyIn(text);
      check(`${c.name}: its cards render translated copy${rawSol ? ` (found "${rawSol}")` : ''}`, !rawSol);
      if (threw) errors.push(`${c.name}: ${threw.message}`);
      try {
        await act(async () => root.unmount());
      } catch {
        /* an unmount failure is not the thing under test */
      }
      container.innerHTML = '';
    }

    /* ── every dynamic key the page can build resolves to real copy ─────────
       Two of these were broken and both were invisible to a source grep,
       because the key is assembled at render time from a value the ENGINE
       produces:

         · the card badge lowercased the CLASS constant, so STRONG_BUY asked
           for `signals.intel.class.strong_buy` and HIGH_RISK for `.high_risk`
           — keys in no locale. i18next echoes an unresolved key back, so the
           two loudest signals on the screen read as their own dictionary path.
         · `computeEarlySignals` can flag `momentumDecel` and `buildEvidence`
           can reason `holderSpread`, and neither had a translation, so the
           early-signal row and the evidence chip printed the raw key.
         · `computePulseLocal` reports `source:'offline'` when the market rows
           came from the bundled snapshot — exactly the state a rate-limited
           or dead upstream produces — and `signals.intel.source.offline` did
           not exist either.

       Each list below is the set a real code path emits (the source is named
       per group), not a guess: a guessed list produces a test that fails on
       keys nothing ever asks for and passes on the ones that are missing. */
    {
      const LOCALES = [['en', LOCALE_EN], ['fa', LOCALE_FA], ['ar', LOCALE_AR]];
      const at = (dict, key) => key.split('.').reduce((o, k) => (o == null ? o : o[k]), dict);

      /* CLASS_META is the mapping the page now uses; assert it too, so a new
         class added to the engine cannot ship without a label. */
      const groups = [
        ['signals.intel.class', Object.values(CLASS).map((c) => classKey(c).split('.').pop())],
        /* src/lib/signalEngine.js computeEarlySignals → EarlySection */
        ['signals.intel.early', ['momentumAccel', 'momentumDecel', 'holderGrowth', 'whaleInflow', 'whaleOutflow', 'dexBuy', 'dexSell', 'smartMoneyAccum', 'smartMoneyDistrib', 'volumeTurnover']],
        ['signals.intel.early.direction', ['earlyBullish', 'earlyBearish', 'earlyWatch']],
        /* src/lib/tokenBehavior.js → the behaviour plane in buildEvidence and
           computeEarlySignals, plus the rows the detail lab renders. Added with
           the behaviour change: these keys are built at RENDER time from values
           the engine produces, so a grep of the source cannot find them. */
        ['signals.intel.early', ['oneSidedBuy', 'oneSidedSell', 'moveBroadUp', 'moveBroadDown',
          'moveHollowUp', 'moveHollowDown', 'relativeStrengthUp', 'relativeStrengthDown',
          'volumeWithTrend', 'volumeWithDowntrend', 'volumeHollow', 'moveAnomaly']],
        ['signals.intel.behavior', ['title', 'participation', 'spikeShare', 'pressure', 'relative',
          'volume', 'anomaly', 'pattern', 'patternSeen', 'biasUp', 'biasDown', 'biasFlat', 'note']],
        ['signals.intel.behavior.vol', ['accumulating', 'distributing', 'hollow-rally', 'drifting-down', 'balanced', 'unclear']],
        /* The four-plane reconciliation row (src/lib/signalConsensus.js). */
        ['signals.consensus', ['title', 'split']],
        ['signals.consensus.plane', ['technical', 'behavior', 'smartMoney', 'market']],
        ['signals.intel.early', ['sourcesAgree', 'sourcesConflict']],
        /* «موتور شتاب سیگنال‌ها» + the conditioned scenario block. Both build
           their keys at render time from values the engines produce. */
        ['signals.accel', ['title']],
        ['signals.accel.state', ['accelerating', 'fading', 'steady', 'reversing']],
        ['signals.scenarios', ['vsBase', 'costIfWrong', 'gainIfRight', 'conditioned']],
        /* src/lib/signalEngine.js buildEvidence → EvidenceChips */
        ['signals.intel.early', ['momentum24Up', 'momentum24Down', 'trend7dUp', 'trend7dDown', 'rsiOversold', 'rsiOverbought', 'rsiNeutral', 'macdUp', 'macdDown', 'maBullish', 'maBearish', 'aboveMa20', 'belowMa20', 'bollingerLow', 'bollingerHigh', 'bollingerMid', 'liquidityActive', 'liquidityThin', 'holderSpread', 'marketSentimentUp', 'marketSentimentDown']],
        /* server/signalEngine.js scoreSolanaToken → RadarSection */
        ['signals.intel.radar.flags', ['unknownOnchain', 'washTradingProxy', 'concentratedHolders', 'brandNew']],
        /* server computePulse (live / market-only / unavailable) and
           src/lib/signalEngine.js computePulseLocal (local / offline) */
        ['signals.intel.source', ['live', 'market-only', 'unavailable', 'local', 'offline']],
        ['signals.intel.status', ['live', 'offline', 'unavailable']],
        /* server/smartMoney getOverview */
        ['signals.intel.smartMoney', ['live', 'unavailable']],
        ['signals.intel.smartMoney.signal', ['ACCUMULATION', 'DISTRIBUTION']],
        /* src/lib/signalStore.js settleHistory → HistorySection */
        ['signals.intel.history.result', ['success', 'failed', 'flat', 'pending']],
        /* src/lib/signalEngine.js portfolioImpact → PortfolioCard */
        ['signals.intel.portfolio', ['high', 'medium', 'low', 'yes', 'no']],
        ['signals.intel.portfolio.notes', ['highExposure', 'highConcentration', 'existingPositionUp', 'noExistingPosition', 'balanced']],
        /* measured labels the card and the pulse render */
        ['signals.intel.riskLabel', ['low', 'medium', 'high']],
        ['signals.intel.momentumLabel', ['flat', 'moderate', 'strong']],
        ['signals.intel.volLabel', ['low', 'moderate', 'high']],
        ['signals.intel.liquidityLabel', ['strong', 'adequate', 'thin']],
        ['signals.intel.sentimentLabel', ['bullish', 'bearish', 'neutral']],
        ['signals.intel.horizonRisk', ['low', 'medium', 'high']],
        ['signals.intel.direction', ['up', 'down', 'flat']],
        ['signals.intel.why', ['technical', 'market', 'onchain', 'sentiment', 'conclusion']],
        /* src/lib/ai.js analyze() → IndicatorBar / Gauge */
        ['signals.ind', ['rsi', 'macd', 'bollinger', 'ma20', 'cross', 'momentum']],
        ['signals.label', ['strongBuy', 'buy', 'neutral', 'sell', 'strongSell']],
        /* src/lib/macro.js marketRegime() */
        ['signals.regime', ['riskOn', 'btcLed', 'rotationOut', 'riskOff']],
        /* server/solanaIntel.js → the on-chain row */
        ['signals.onchain.flow', ['inflow', 'outflow', 'mixed']],
        ['signals.onchain.trend', ['rising', 'falling']],
        ['signals.onchain.pressure', ['buy', 'sell', 'balanced']],
        /* the measured on-chain rows (smart-money token intel + Solana intel)
           that the detail lab and the Why-modal render through the SAME
           `t(\`signals.onchain.${row.key}\`)` lookup — a key missing here would
           print as its own dictionary path in both places at once. */
        ['signals.onchain', ['whaleFlow', 'holderTrend', 'topHolder', 'dexActivity', 'holdersTotal', 'exchangeSupply', 'liquidityObserved', 'smartMoneyNet', 'measuredTitle', 'measuredNone', 'measuredNote']],
        /* the trend-chart header, which builds its label from the symbol */
        ['signals.intel', ['trendTitle']],
        ['signals.acc', ['layersSummary', 'indicatorsSummary', 'onchainSummary']],
        /* src/lib/verdict.js layers, rendered in the detail lab */
        ['verdict.layerName', ['technical', 'historical', 'structural', 'macro', 'derivatives']]
      ];

      const missing = [];
      for (const [lang, dict] of LOCALES) {
        for (const [prefix, values] of groups) {
          for (const v of values) {
            const value = at(dict, `${prefix}.${v}`);
            if (typeof value !== 'string' || !value.trim()) missing.push(`${lang}:${prefix}.${v}`);
          }
        }
      }
      check(
        `every dynamic key the page builds resolves in ${LOCALES.map(([l]) => l).join('/')}`
          + ` (${groups.reduce((n, g) => n + g[1].length, 0) * LOCALES.length} lookups, ${missing.length} missing${missing.length ? ': ' + missing.slice(0, 6).join(', ') : ''})`,
        missing.length === 0
      );
      check(
        'Global and Solana signal tabs are genuinely localized in Persian',
        /[\u0600-\u06ff]/.test(LOCALE_FA.signals.allTab)
          && /[\u0600-\u06ff]/.test(LOCALE_FA.signals.solanaTab)
          && !/Global\s+Signals|Solana\s+Signals/i.test(`${LOCALE_FA.signals.allTab} ${LOCALE_FA.signals.solanaTab}`)
      );
      check(
        'removed performance and portfolio-AI copy is deleted from every locale',
        LOCALES.every(([, locale]) => !locale.signals.intel.performance && !locale.signals.intel.portfolio.consentTitle)
      );

      /* And the fallback: an unknown or null class must not throw. */
      check('an unknown classification falls back instead of throwing', classKey(null) === classKey('WATCH') && classKey('NOPE') === classKey('WATCH'));
    }

    /* ── the interactions behind the card: Why · alert · horizon ────────── */
    {
      const c = CASES.find((row) => row.name === 'live markets + live pulse (the ordinary path)');
      globalThis.fetch = stubFetch(c);
      clearApiCache();
      const before = errors.length;
      const root = createRoot(container);
      let threw = null;
      try {
        await act(async () => {
          root.render(
            <Wrap>
              <RouteBoundary t={(k) => k} reload={() => { reloads += 1; }}>
                <Routes>
                  <Route path="*" element={<Signals />} />
                </Routes>
              </RouteBoundary>
            </Wrap>
          );
        });
        await settle(920);

        const card = container.querySelector('.sic-card');
        check('exactly one selected-token card is present', Boolean(card) && container.querySelectorAll('.sic-card').length === 1);
        /* The picker became a ModernSelect (testId "signals-token-picker"); its
           trigger label shows the selected option's symbol. Same intent as the
           old native-select check: the global view must land on Bitcoin. */
        const pickerLabel = container.querySelector('[data-testid="signals-token-picker"] .modern-select-label');
        check('global signals default to Bitcoin', pickerLabel?.textContent?.trim() === 'BTC');
        check('the token selector is embedded in the logo, without a duplicate dropdown box',
          !container.querySelector('.sic-token-picker') && Boolean(card?.querySelector('.sic-token-avatar .modern-select-trigger'))
          && container.querySelectorAll('[data-testid="signals-token-picker"]').length === 1);
        check('the live price does not carry a conflicting 24h percentage',
          Boolean(container.querySelector('.sic-focus-price')) && !container.querySelector('.sic-focus-price').textContent.includes('%'));
        check('the why action uses the magenta visual treatment', Boolean(card?.querySelector('.sic-why-cta')));
        check('the decision summary is collapsed by default', container.querySelector('[data-testid="signal-decision"]')?.open === false);
        check('the removed research disclosure is absent from the Signals page', !container.querySelector('.sic-research-toggle'));

        check('the technical gauge has a unique gradient and a labelled numeric scale',
          Boolean(container.querySelector('[data-testid="signal-gauge"] svg[role="img"]'))
          && container.querySelectorAll('.sic-gauge-tick').length === 25);
        const guide = container.querySelector('.sic-indicator-guide .infobox-head');
        check('the indicators explanation is a modern expandable box', Boolean(guide) && guide.getAttribute('aria-expanded') === 'false');
        if (guide) { await act(async () => { guide.click(); }); await settle(20); }
        check('the indicator guide expands without hiding its safety explanation',
          guide?.getAttribute('aria-expanded') === 'true' && Boolean(container.querySelector('.sic-guide-tags')));


        const pulseToggle = container.querySelector('.sic-pulse-toggle');
        check('AI market pulse starts collapsed', pulseToggle?.getAttribute('aria-expanded') === 'false' && !container.querySelector('#sic-pulse-content'));
        if (pulseToggle) {
          await act(async () => { pulseToggle.click(); });
          await settle(30);
        }
        check('AI market pulse expands in place', pulseToggle?.getAttribute('aria-expanded') === 'true' && Boolean(container.querySelector('#sic-pulse-content')));

        const hubToggle = container.querySelector('.sic-hub-toggle');
        check('supporting signal center starts collapsed', hubToggle?.getAttribute('aria-expanded') === 'false');
        if (hubToggle) {
          await act(async () => { hubToggle.click(); });
          await settle(30);
        }
        const verticalRail = container.querySelector('.sic-tab-rail[role="tablist"]');
        check('expanded signal center has five responsive tabs', verticalRail?.querySelectorAll('[role="tab"]').length === 5);
        check('signal center tab orientation matches its responsive breakpoint', verticalRail?.getAttribute('aria-orientation') === (window.matchMedia('(max-width: 600px)').matches ? 'horizontal' : 'vertical'));
        check('only one intelligence panel is shown at a time', container.querySelectorAll('.sic-hub-panel[role="tabpanel"]').length === 1);
        check('removed performance and portfolio-AI panels stay absent', !/AI SIGNAL PERFORMANCE|Portfolio-aware AI|عملکرد سیگنال هوش مصنوعی|هوش مصنوعی آگاه از پرتفوی/.test(container.textContent || ''));

        /*
         * TOKEN BEHAVIOUR — «رفتارشناسی توکن».
         * The read is rendered as collapsing rows INSIDE the existing breakdown
         * lab: no new tab, button, card or page. It must be present (the case
         * supplies 60 real points, so every field is measurable), must carry
         * real numbers rather than placeholders, and must never appear as a
         * raw i18n key. A page that quietly dropped the section would fail
         * here while still painting everything else.
         */
        const behaviorToggle = container.querySelector('button[aria-controls="sig-acc-behavior"]');
        check('the behaviour read renders as a row group in the existing breakdown lab', Boolean(behaviorToggle));
        if (behaviorToggle) {
          await act(async () => { behaviorToggle.click(); });
          await settle(40);
        }
        const behaviorBody = container.querySelector('#sig-acc-behavior');
        const behaviorRows = behaviorBody ? [...behaviorBody.querySelectorAll('.sic-key-value-list > div')] : [];
        /* Most rows are numbers (participation %, spike share, pressure,
           relative pp, σ); the volume row is a LABEL by design, so the rule is
           «at least four numeric rows, nothing empty» rather than «a digit in
           every row» — an assertion strictly stronger than the product's own
           contract would fail on correct output. */
        check('the behaviour rows carry measured numbers, not placeholders',
          behaviorRows.length >= 4
          && behaviorRows.every((row) => (row.textContent || '').trim().length > 3)
          && behaviorRows.filter((row) => /[\d]/.test(row.textContent || '')).length >= 4);
        check('the behaviour section leaks no raw i18n key',
          !/\bsignals\.intel\.behavior\b/.test(container.textContent || ''));

        /*
         * «یکسان‌ساز نتایج»: the four-plane row must appear in the SAME list as
         * the behaviour rows — inside the existing breakdown lab, never as a
         * new section — and must name the planes that agree. A card computed
         * without the consensus (the pre-change shape) renders none of this,
         * so the assertion fails exactly when the wiring is dropped.
         */
        const consensusRow = behaviorBody
          ? [...behaviorBody.querySelectorAll('.sic-key-value-list > div')].find((row) => /consensus|هم‌صدایی|توافق/i.test(row.textContent || ''))
          : null;
        check('the four-plane consensus renders inside the existing breakdown list', Boolean(consensusRow));
        check('the consensus row names the planes that agree',
          Boolean(consensusRow) && /technical|تکنیکال|فني|behaviour|رفتار|سلوك/i.test(consensusRow.textContent || ''));
        check('the consensus row leaks no raw i18n key',
          !/\bsignals\.consensus\b/.test(container.textContent || ''));

        /*
         * «شتاب سیگنال» and «سناریوهای احتمالی» must land in the surfaces that
         * already exist. The acceleration row is deliberately absent on a
         * first paint (one sample is not an acceleration) — what is asserted
         * is that its absence is a MISSING ROW, not a raw key or a crash, and
         * that the scenario block still renders its three-way split.
         */
        check('no raw acceleration or scenario key leaks',
          !/\bsignals\.accel\b/.test(container.textContent || '')
          && !/\bsignals\.scenarios\.(vsBase|costIfWrong|gainIfRight|conditioned)\b/.test(container.textContent || ''));

        /* AI analysis is a sibling tab inside the one selected-token box. */
        const detailTabs = [...container.querySelectorAll('.sic-detail-tabs button')];
        check('signal breakdown and AI analysis are two compact detail tabs', detailTabs.length === 2);
        if (detailTabs[1]) {
          await act(async () => { detailTabs[1].click(); });
          await settle(280);
        }
        check('the AI refresh action is icon-only with a localized accessible label',
          !container.querySelector('.sic-ai-refresh')?.textContent.trim() && container.querySelector('.sic-ai-refresh')?.getAttribute('aria-label') === i18n.t('common.refresh'));
        const horizonBtns = [...container.querySelectorAll('.sic-horizon-tabs button')];
        check('the shared horizon picker exposes all three supported horizons', horizonBtns.length === 3);
        for (const [index, days] of [[0, 1], [2, 30], [1, 7]]) {
          const button = horizonBtns[index];
          if (button) {
            await act(async () => { button.click(); });
            await settle(50);
          }
          const pressed = [...container.querySelectorAll('.sic-horizon-tabs button[aria-pressed="true"]')];
          const decision = container.querySelector('[data-testid="signal-decision"]');
          check(`horizon ${days}d is the only selected control`, pressed.length === 1 && pressed[0] === button);
          check(`horizon ${days}d reaches the composite decision`, Boolean(decision) && decision.textContent.includes(i18n.t('signals.intel.card.timeframeLabel', { d: days })));
        }
        check('switching the shared horizon preserves the selected asset',
          container.querySelector('[data-testid="signals-token-picker"] .modern-select-label')?.textContent?.trim() === 'BTC');

        // Picker + chart + composite card must follow the same asset.
        for (const symbol of ['ETH', 'BTC']) {
          const trigger = container.querySelector('[data-testid="signals-token-picker"] .modern-select-trigger');
          if (trigger) {
            await act(async () => { trigger.click(); });
            await settle(20);
          }
          const option = [...document.body.querySelectorAll('[role="option"]')]
            .find((item) => item.querySelector('.modern-select-opt-label')?.textContent?.trim() === symbol);
          check(`the asset picker offers ${symbol}`, Boolean(option));
          if (option) {
            await act(async () => { option.click(); });
            await settle(920); // Existing 850ms scan presentation must finish.
          }
          check(`selecting ${symbol} updates the picker and selected card`,
            container.querySelector('[data-testid="signals-token-picker"] .modern-select-label')?.textContent?.trim() === symbol
            && container.querySelectorAll('.sic-card').length === 1
            && (container.querySelector('.sic-card')?.textContent || '').includes(symbol));
          check(`selecting ${symbol} preserves the shared 7d horizon`,
            container.querySelector('.sic-horizon-tabs button[aria-pressed="true"]') === horizonBtns[1]
            && Boolean(container.querySelector('[data-testid="signal-decision"]')));
        }

        /* The alert bell opens AlertSheet; the star toggles the watchlist. */
        const cardBtns = card ? [...card.querySelectorAll('button')] : [];
        const alertBtn = cardBtns.find((b) => /alert|هشدار|تنبيه/i.test(`${b.textContent} ${b.getAttribute('aria-label') || ''}`));
        if (alertBtn) {
          await act(async () => { alertBtn.click(); });
          await settle(30);
          check('the alert sheet opens', Boolean(document.body.textContent.match(/alert|هشدار|تنبيه/i)));
          /* Close it again so the next step starts from a clean tree. */
          const back = [...document.body.querySelectorAll('button')].find((b) => /close|بستن|إغلاق|✕|×/i.test(`${b.textContent} ${b.getAttribute('aria-label') || ''}`));
          if (back) {
            await act(async () => { back.click(); });
            await settle(20);
          }
        }

        /* "Why this signal?" — the multi-AI explanation path end to end. */
        const whyBtn = cardBtns.find((b) => /why|چرا|لماذا/i.test(b.textContent));
        check('the Why button is wired on a READY card', Boolean(whyBtn));
        if (whyBtn) {
          await act(async () => { whyBtn.click(); });
          await settle(60);
          const body = (document.body.textContent || '').replace(/\s+/g, ' ');
          check('the Why panel opens and shows an explanation', /conclusion|technical|Measured|RSI|نتیجه/i.test(body));
        }
      } catch (e) {
        threw = e;
      }
      check('the interaction pass renders without throwing', !threw);
      check('the interaction pass logs no React error', errors.length === before);
      if (threw) errors.push(`interactions: ${threw.message}`);
      try {
        await act(async () => root.unmount());
      } catch {
        /* an unmount failure is not the thing under test */
      }
      container.innerHTML = '';
    }
  } finally {
    globalThis.fetch = realFetch;
    console.error = realError;
  }

  if (errors.length) {
    out.push([`no console errors (first: ${errors[0].slice(0, 160)})`, false]);
  } else {
    out.push(['no console errors', true]);
  }

  return out;
}

export default run;
