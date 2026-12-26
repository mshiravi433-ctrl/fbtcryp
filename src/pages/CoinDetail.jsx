import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import '../i18n/tokenDetail';
import { useNavigate, useParams } from 'react-router-dom';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import PageTransition, { riseIn, stagger } from '../components/PageTransition';
import TokenTradeNotice from '../components/TokenTradeNotice';
import AnimatedNumber from '../components/AnimatedNumber';
import { useChart, useCoin, useMarkets } from '../hooks/useMarket';
import { EVM_CHAINS } from '../lib/chains';
import { swapTargetFor, swapUrlFor } from '../lib/coinToSwap';
import { getCoinVenue, venueRoute } from '../lib/coinVenue';
import { cachedCoinVenue, rememberCoinVenues } from '../lib/coinVenues';
import SwapDock from '../components/SwapDock';
import TokenChart from '../components/ProChart/TokenChart';
import CoinLogo from '../components/CoinLogo';
import { useOhlc } from '../hooks/useMarket';
import { fmtCompact, fmtNum, fmtPct, fmtPrice, fmtUsd, fmtTime } from '../lib/format';
import { useAppStore } from '../store/useAppStore';
import { useTelegram } from '../context/TelegramContext';
import HistoryPanel from '../components/HistoryPanel';
import { contiguousDailyHistory } from '../lib/tokenDetailInsights';
import { dayPosition } from '../lib/tokenIdentity';
import { goplusChainId } from '../lib/tokenRisk';
import { coinKey, invalidate, lastFetchFailed } from '../lib/api';
import TokenRiskCard from '../components/TokenRiskCard';
import ForecastReadingCard from '../components/ForecastReadingCard';
import '../styles/smart-money.css';
import '../styles/coin-detail-tabs.css';
import lazyRetry from '../lib/lazyRetry';

const LazyCompare = lazyRetry(() => import('./Compare'));
/*
 * The smart-money card joins Compare behind lazyRetry (2026-10-26): it used
 * to be a STATIC import of this page, so every coin view fetched the card —
 * plus the smart-money API client and the evidence gate — even though the
 * card only renders inside one of four tabs most visitors never open. The
 * card module itself also no longer imports a page (../pages/SmartMoney);
 * a component must not depend on a route. Same retry semantics as every
 * other route chunk: one cache-busting retry, then the honest boundary.
 */
const LazyTokenSmartMoney = lazyRetry(() => import('../components/TokenSmartMoney'));
/*
 * «دربارهٔ این توکن» — the identity panel. Lazy for the same reason as the two
 * above, and for one more: its arithmetic is pure and cheap, so the ONLY cost
 * this tab can ever add to a reader who does not open it is the bytes of a
 * chunk that must never be downloaded. Behind `lazyRetry` it is not even a
 * request until the tab is tapped.
 */
const LazyTokenIdentity = lazyRetry(() => import('../components/TokenIdentity'));
/*
 * ─── THE FIFTH TAB, AND WHY IT IS FIRST ────────────────────────────────────
 * «چیست» comes before «چقدر»: a reader who has just found a token wants to know
 * what it is before they want to trade it. So «شناسنامه» leads and the four
 * existing tabs keep their order and their ids — every deep link, every stored
 * selection and every test that names a tab still resolves to the same tab.
 *
 * ORDER IS NOT DEFAULT, and the difference is deliberate. The screen still
 * LANDS on «خرید/فروش» (`useState('trade')` below), because landing on the
 * identity tab would mount it on every visit and pull its chunk and its global
 * poll for a reader who came to buy. First place in the strip is discoverable;
 * first place in the landing state would cost every visitor the one thing this
 * tab is designed not to cost. The tab is one tap away and free until tapped.
 */
const DETAIL_TABS = ['identity', 'trade', 'history', 'compare', 'smartMoney'];

/**
 * Chain names for the resolved-venue line.
 *
 * Read from `EVM_CHAINS` rather than typed out — a second copy of the chain
 * names is a second thing to forget when a chain is added, and this file has
 * no other reason to import the chain table.
 */
const CHAIN_LABEL = Object.fromEntries(
  Object.entries(EVM_CHAINS).map(([id, c]) => [Number(id), c.name])
);

const RANGES = [
  { key: '1D', days: 1 },
  { key: '7D', days: 7 },
  { key: '30D', days: 30 },
  { key: '90D', days: 90 },
  { key: '1Y', days: 365 }
];

function ChartTip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const { t, p } = payload[0].payload;
  return (
    <div className="chart-tip">
      <div style={{ color: 'var(--rgb-1)' }}>${fmtPrice(p)}</div>
      <div style={{ color: 'var(--text-3)', fontSize: 10 }}>{fmtTime(t)}</div>
    </div>
  );
}

function DetailTabIcon({ name }) {
  const common = {
    width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none',
    stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
    'aria-hidden': true
  };
  if (name === 'identity') return <svg {...common}><path d="M12 3.5c4.7 0 8.5 3.8 8.5 8.5s-3.8 8.5-8.5 8.5S3.5 16.7 3.5 12 7.3 3.5 12 3.5Z" /><path d="M12 11v6M12 7.6h.01" /></svg>;
  if (name === 'trade') return <svg {...common}><path d="M5 8h14l-3-3M19 8l-3 3" /><path d="M19 16H5l3 3m-3-3 3-3" /></svg>;
  if (name === 'history') return <svg {...common}><path d="M3.5 18.5 9 13l3.5 3.5L20.5 7" /><path d="M16 7h4.5v4.5M3.5 21h17" /></svg>;
  if (name === 'compare') return <svg {...common}><rect x="3.5" y="4.5" width="7" height="15" rx="2" /><rect x="13.5" y="4.5" width="7" height="15" rx="2" /><path d="M7 9h.01M17 15h.01" /></svg>;
  return <svg {...common}><path d="M12 3.5 4.5 7v5.2c0 4.2 3 6.9 7.5 8.3 4.5-1.4 7.5-4.1 7.5-8.3V7L12 3.5Z" /><path d="M8.5 12h7m-3.5-3.5v7" /></svg>;
}

function TradeActionIcon({ side }) {
  return side === 'buy' ? (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v12m-5-5 5 5 5-5" /><path d="M5 20h14" />
    </svg>
  ) : (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 21V9m5 5-5-5-5 5" /><path d="M5 4h14" />
    </svg>
  );
}

function Metric({ label, value, tone }) {
  return (
    <motion.div className="card card-tight coin-market-metric" variants={riseIn}>
      <div className="faint">{label}</div>
      <div className={`mono ${tone ?? ''}`} style={{ fontSize: 13, fontWeight: 600, marginTop: 3 }}>
        {value}
      </div>
    </motion.div>
  );
}

export default function CoinDetail() {
  const { id } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { haptic } = useTelegram();
  const [range, setRange] = useState(RANGES[1]);
  const [historyRange, setHistoryRange] = useState(RANGES[2]);
  const [detailTab, setDetailTab] = useState('trade');
  useEffect(() => { setDetailTab('trade'); }, [id]);
  const chartNeeded = detailTab === 'trade' || detailTab === 'history';

  // Fetch the coin by id rather than hunting for it inside the paged markets
  // list — that lookup is what produced "coin not found" for anything outside
  // the top 60 by market cap, which looked like a broken API but never was.
  /*
    ─── WHY THE LIST IS NO LONGER REQUESTED ON EVERY OPEN ───────────────────
      «سرعت لود ... صفحه اختصاصی هر توکن را بیشتر کن»

    This screen used to fire FOUR requests on every open: the coin, its chart,
    its OHLC, AND a 60-row markets list whose only job was to have a spare copy
    of the row the first request was already fetching. On a phone that is a
    quarter of the page's data spent duplicating its own header — and it
    competes with the two requests that actually decide what the user sees.

    The list is now a FALLBACK, requested only if the direct fetch came back
    empty. Same guarantee (the header still paints from somewhere), a quarter
    of the traffic on the happy path, and none at all for the coins a user
    reaches by tapping the market list — because that list's own answer is in
    the api layer's cache, and `getCoin` reads through it.
  */
  const { data: fetched, loading: coinLoading, refresh: refreshCoin } = useCoin(id);
  const [needsListFallback, setNeedsListFallback] = useState(false);
  useEffect(() => {
    if (!coinLoading && !fetched) setNeedsListFallback(true);
    if (fetched) setNeedsListFallback(false);
  }, [coinLoading, fetched]);
  const { data: coins } = useMarkets(needsListFallback ? 60 : null);
  const { data: series, loading } = useChart(chartNeeded ? id : null, detailTab === 'history' ? historyRange.days : range.days);

  /*
   * Is there a REAL, curated contract behind this coin?
   *
   * The route param IS the CoinGecko id (`/coin/:id`), which is exactly the
   * key `swapTargetFor` matches on — no translation needed, and deliberately
   * no symbol fallback: dozens of tokens share a ticker and a symbol match
   * here would put someone one tap from buying an impostor.
   */
  /*
   * ─── CANDLES ARE THE DEFAULT NOW (2026-11-01) ────────────────────────────
   * The line used to be the default because it is easier to read at a glance.
   * The request («نمودار شمعی خیلی حرفه‌ای کن») is about making this page a
   * chart page, and a line cannot show the high and the low at all — a day
   * that opened at 100, spiked to 130 and closed at 101 is a flat line. So
   * the candle terminal opens first and the line is one tap away, not the
   * other way round.
   *
   * If the candle feed has nothing for a coin, the page still shows the line
   * (plus the reason) instead of an empty box — see the chart block below.
   */
  const [chartMode, setChartMode] = useState('candle');
  useEffect(() => { setChartMode('candle'); }, [id]);
  const { data: ohlc, loading: ohlcLoading } = useOhlc(detailTab === 'trade' && chartMode === 'candle' ? id : null, range.days);
  const coinGeckoId = id;
  const realSwap = useMemo(() => swapTargetFor(coinGeckoId), [coinGeckoId]);

  /*
   * ─── THE SECOND OPINION, FOR EVERY COIN THE TABLE NEVER HEARD OF ────────
   *   «بعضی از کویین ها مثل پنگوئن میگه نمیشه سواپ کرد»
   *
   * `swapTargetFor` above is the curated answer: 46 hand-verified EVM tokens.
   * It is the BEST answer when it hits, because it carries a checked contract
   * and a counter-token. It is a terrible answer when it misses, because it
   * misses for the majority of the market list — including every Solana
   * token, and this app has a working Solana swap screen.
   *
   * So the miss is no longer the end of the conversation. We ask the server
   * for the coin's real contract addresses (CoinGecko's own platform map) and
   * offer whichever venue we can genuinely reach. Only asked when the curated
   * lookup failed — a request nobody needs is a request nobody should pay
   * for on a mobile connection.
   */
  const [venue, setVenue] = useState(null);
  const [venueChecked, setVenueChecked] = useState(false);
  useEffect(() => {
    if (realSwap) {
      setVenue(null);
      setVenueChecked(true);
      return undefined;
    }

    /*
      ─── THE LIST ALREADY ASKED ───────────────────────────────────────────
      The market screen resolves the contracts of every row it shows, in one
      batch, and hands the answers to a shared cache (lib/coinVenues.js).
      Someone who taps a row has that answer in memory before this effect
      runs, so the round trip below is skipped entirely.

      This is the second half of «سرعت لود صفحه اختصاصی هر توکن را بیشتر کن»:
      a coin opened from the list used to pay for its own venue lookup on
      every single visit, and the answer had been sitting in memory the whole
      time.
    */
    const known = cachedCoinVenue(coinGeckoId);
    if (known) {
      setVenue(known);
      setVenueChecked(true);
      return undefined;
    }

    let alive = true;
    setVenue(null);
    setVenueChecked(false);
    getCoinVenue(coinGeckoId)
      .then((v) => {
        if (!alive) return;
        /* Publish it for the NEXT visit of this coin, and for the dock. */
        if (v) rememberCoinVenues(coinGeckoId, v);
        setVenue(v);
        setVenueChecked(true);
      })
      .catch(() => alive && setVenueChecked(true));
    return () => {
      alive = false;
    };
  }, [coinGeckoId, realSwap]);

  /*
   * ─── RECOVER WITHOUT MAKING THE USER TAP ANYTHING ─────────────────────────
   * The reported bug: open a coin without visiting Market first, get an error,
   * tap again, it works. The second tap succeeds because the cold-open request
   * burst has passed and CoinGecko's rate limit has reset.
   *
   * If a plain retry a moment later is all it takes, the app should do it
   * rather than showing an error screen and waiting to be asked. One attempt,
   * only when the failure was the NETWORK — a coin that truly does not exist
   * must not be re-requested in a loop.
   *
   * `invalidate` is required before retrying: without it the retry reads the
   * cached empty entry and returns instantly, doing nothing at all.
   */
  const retriedRef = useRef(false);
  useEffect(() => {
    retriedRef.current = false;
  }, [id]);

  useEffect(() => {
    if (coinLoading || fetched || retriedRef.current) return undefined;
    if (!lastFetchFailed(coinKey(id))) return undefined;
    retriedRef.current = true;
    const timer = setTimeout(() => {
      invalidate(coinKey(id));
      refreshCoin();
    }, 900);
    return () => clearTimeout(timer);
  }, [id, fetched, coinLoading, refreshCoin]);

  const resolvedRoute = useMemo(() => venueRoute(venue), [venue]);

  /*
   * ─── THE WEEKLY / MONTHLY VERDICT LIVES ON /signals NOW ────────────────────
   * Asked for: «نمای کلی هفتگی و ماهانه در صفحه نمودار هر توکن را حذف کن باید
   * در صفحه سیگنال فقط باشد».
   *
   * The same VerdictPanel was rendered on BOTH this page and Signals, so the
   * app gave two homes to one answer. On a chart page that is the wrong
   * emphasis: someone opening a coin wants the price and its history, and a
   * stance card at the top turns a reference screen into an opinion screen.
   * Signals is the screen whose whole job is the opinion.
   *
   * Removed with it: the Bitcoin series and the global stats. They were
   * fetched ONLY to feed this panel's macro layer, so leaving them would be
   * two network polls per coin view — repeated every 60s by usePoll — with
   * nothing reading the result.
   *
   * The dedicated history subtab stays: it reports measured facts about this
   * coin's own chart, separate from the trade actions.
   */

  const favorites = useAppStore((s) => s.favorites);
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const isFav = favorites.includes(id);

  // Prefer the direct fetch; fall back to the list row so the header paints
  // instantly when the user tapped through from the market table.
  const coin = useMemo(
    () => fetched ?? (coins ?? []).find((c) => c.id === id) ?? null,
    [fetched, coins, id]
  );

  const chartData = series ?? [];
  const dayRangePosition = dayPosition(coin);
  const historyDays = useMemo(() => contiguousDailyHistory(series), [series]);
  const riskAddress = realSwap?.kind !== 'thor' ? (realSwap?.token?.address || resolvedRoute?.address) : null;
  const riskChain = realSwap?.token?.address ? realSwap.chainId : resolvedRoute?.chainId;
  const canShowRisk = Boolean(goplusChainId(riskChain) && /^0x[a-fA-F0-9]{40}$/.test(riskAddress || ''));

  const first = chartData[0]?.p ?? 0;
  const last = chartData[chartData.length - 1]?.p ?? 0;
  const rangeChange = first ? ((last - first) / first) * 100 : 0;
  const up = rangeChange >= 0;
  const color = up ? '#00ff9d' : '#ff3b6b';

  /*
   * The close-only line, kept as a component-local node so the candle branch
   * can reuse it as the fallback when OHLC is unavailable. Two copies of this
   * markup is how a fallback silently drifts from the chart it replaces.
   */
  const lineChart = (
    <div className="chart-wrap" style={{ height: 190 }}>
      {loading ? (
        <div className="skel" style={{ height: '100%' }} />
      ) : (
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={chartData} margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity={0.45} />
                <stop offset="100%" stopColor={color} stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis dataKey="t" hide />
            <YAxis domain={['dataMin', 'dataMax']} hide />
            <Tooltip content={<ChartTip />} cursor={{ stroke: 'rgba(255,255,255,.2)' }} />
            <Area
              type="monotone"
              dataKey="p"
              stroke={color}
              strokeWidth={2}
              fill="url(#areaFill)"
              isAnimationActive
              animationDuration={900}
              dot={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      )}
    </div>
  );

  if (!coin && !loading && !coinLoading) {
    /*
     * ─── TWO DIFFERENT FAILURES THAT LOOKED IDENTICAL ─────────────────────
     * `coin === null` used to always print "this coin does not exist". But
     * the far more common cause is that both data sources were rate-limited
     * during the cold-open burst and the offline snapshot (50 coins) simply
     * had nothing for this id — see the EMPTY_TTL_MS note in lib/api.js.
     *
     * Telling someone a coin does not exist when the real answer is "our
     * data provider was busy for two seconds" is not a wording nitpick: it
     * sends them away from a page that would work if they waited.
     */
    const networkFailed = lastFetchFailed(coinKey(id));
    return (
      <PageTransition>
        <div className="empty">
          <span className="empty-icon">{networkFailed ? '📡' : '🪙'}</span>
          {networkFailed ? t('coin.tempUnavailable') : t('coin.notFound')}
          <p className="muted" style={{ fontSize: 12, marginTop: 8, lineHeight: 1.8 }}>
            {networkFailed ? t('coin.tempUnavailableHelp') : t('coin.notFoundHelp')}
          </p>
          <div className="row" style={{ gap: 10, marginTop: 14 }}>
            <button className="btn btn-ghost" onClick={() => navigate('/')}>
              {t('common.back')}
            </button>
            {/*
              Retry in place, not window.location.reload().

              A full reload throws away the whole app — every other cached
              request, the scroll position, the market list — to re-fetch one
              coin. `invalidate` drops just this key so the poll's own refresh
              is guaranteed to hit the network, and the user stays where
              they are.
            */}
            <button
              className="btn btn-primary"
              onClick={() => {
                invalidate(coinKey(id));
                refreshCoin();
              }}
            >
              {t('common.refresh')}
            </button>
          </div>
        </div>
      </PageTransition>
    );
  }

  return (
    <PageTransition>
      <motion.div className="row-between" variants={riseIn} initial="hidden" animate="show">
        <button className="icon-btn" onClick={() => navigate(-1)}>
          ‹
        </button>
        <div className="row" style={{ gap: 9 }}>
          <CoinLogo coin={coin} px={28} />
          <div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>{coin?.name}</div>
            <div className="faint">
              #{coin?.rank} · {coin?.symbol}
            </div>
          </div>
        </div>
        <button
          className="icon-btn"
          onClick={() => {
            haptic?.('select');
            toggleFavorite(id);
          }}
          style={{ color: isFav ? 'var(--rgb-5)' : undefined }}
        >
          {isFav ? '★' : '☆'}
        </button>
      </motion.div>

      <div className="coin-detail-tabs" role="tablist" aria-label={t('coin.detailTabs.aria')} data-testid="coin-detail-tabs">
        {DETAIL_TABS.map((tab) => (
          <button
            key={tab}
            id={`coin-detail-tab-${tab}`}
            type="button"
            role="tab"
            aria-selected={detailTab === tab}
            aria-controls="coin-detail-panel"
            tabIndex={detailTab === tab ? 0 : -1}
            className={`coin-detail-tab${detailTab === tab ? ' is-active' : ''}`}
            onClick={() => { haptic?.('select'); setDetailTab(tab); }}
            onKeyDown={(event) => {
              if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
              event.preventDefault();
              const current = DETAIL_TABS.indexOf(tab);
              const rtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
              const direction = (event.key === 'ArrowRight' ? 1 : -1) * (rtl ? -1 : 1);
              const next = event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? DETAIL_TABS.length - 1
                  : (current + direction + DETAIL_TABS.length) % DETAIL_TABS.length;
              setDetailTab(DETAIL_TABS[next]);
              document.getElementById(`coin-detail-tab-${DETAIL_TABS[next]}`)?.focus();
            }}
          >
            <DetailTabIcon name={tab} />
            <span>{t(`coin.detailTabs.${tab}`)}</span>
          </button>
        ))}
      </div>

      <div
        id="coin-detail-panel"
        className="coin-detail-panel coin-studio"
        role="tabpanel"
        aria-labelledby={`coin-detail-tab-${detailTab}`}
        data-testid="coin-detail-panel"
      >
        <header className="coin-pane-intro" data-testid="coin-pane-intro">
          <span className="coin-pane-intro-mark" aria-hidden="true"><DetailTabIcon name={detailTab} /></span>
          <div className="coin-pane-intro-copy"><span className="coin-studio-eyebrow">{t('tokenDetail:studio.eyebrow')} · <bdi>{coin?.symbol}</bdi></span><h2>{t(`coin.detailTabs.${detailTab}`)}</h2><p>{t(`tokenDetail:studio.${detailTab}`)}</p></div>
          <span className="coin-pane-index mono" aria-hidden="true">0{DETAIL_TABS.indexOf(detailTab) + 1}<small>/05</small></span>
        </header>
        {detailTab === 'trade' && (
          <>
      {/* ---------- price + chart ---------- */}
      <motion.section className="card card-rgb coin-chart-surface" variants={riseIn} initial="hidden" animate="show">
        <div className="sheen" />
        <div className="row-between coin-price-overview">
          <div>
            <div className="stat-value">
              <AnimatedNumber value={coin?.price ?? last} format={(v) => `$${fmtPrice(v)}`} />
            </div>
            <div className="row" style={{ gap: 6, marginTop: 4 }}>
              <span className={`pill ${up ? 'pill-up' : 'pill-down'}`}>{fmtPct(rangeChange)}</span>
              <span className="faint">{range.key}</span>
            </div>
          </div>
          <div className="coin-price-extremes" style={{ textAlign: 'end' }}>
            <div className="faint">{t('coin.high24h')}</div>
            <div className="mono" style={{ fontSize: 12 }}>{coin?.high24h > 0 ? fmtUsd(coin.high24h) : '—'}</div>
            <div className="faint" style={{ marginTop: 4 }}>{t('coin.low24h')}</div>
            <div className="mono" style={{ fontSize: 12 }}>{coin?.low24h > 0 ? fmtUsd(coin.low24h) : '—'}</div>
          </div>
        </div>

        {dayRangePosition != null && <div className="coin-session-range" role="meter" aria-label={t('coin.identity.dayPosition')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(dayRangePosition * 100)} aria-valuetext={t('coin.identity.dayPositionValue', { pct: Math.round(dayRangePosition * 100) })}>
          <div><span>{t('coin.identity.dayPosition')}</span><b className="mono">{Math.round(dayRangePosition * 100)}%</b></div>
          <div className="coin-session-track" aria-hidden="true"><span style={{ left: `${dayRangePosition * 100}%` }} /></div>
        </div>}

        {/*
          ─── LINE OR CANDLES ────────────────────────────────────────────────
          The page only ever had a line, which is a closing price per point.
          A line literally cannot show the high and the low: a day that opened
          at 100, spiked to 130 and closed at 101 draws as flat. That intraday
          range is most of what a trader reads a chart for, so candles are not
          decoration here — they carry information the line discards.

          Candles are the default as of the professional-terminal pass; the
          line stays one tap away for anyone who prefers it, and it is also
          the automatic fallback when the candle feed has nothing.
        */}
        <div className="coin-workspace-rail" role="group" aria-label={t('tokenDetail:workspace.label')}>
          {['line', 'candle', 'forecast', 'risk'].map((mode) => (
            <button
              key={mode}
              type="button"
              className={chartMode === mode ? 'is-active' : ''}
              onClick={() => { haptic?.('select'); setChartMode(mode); }}
              aria-pressed={chartMode === mode}
              aria-controls="coin-workspace-content"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {mode === 'line' ? <path d="m3 17 6-7 4 3 8-9M3 21h18" /> :
                 mode === 'candle' ? <><path d="M7 3v4m0 10v4M17 3v7m0 7v4" /><rect x="4" y="7" width="6" height="10" rx="1" /><rect x="14" y="10" width="6" height="7" rx="1" /></> :
                 mode === 'forecast' ? <><path d="m3 17 5-5 4 3M12 15l4-6 5 2" strokeDasharray="3 3" /><path d="m17 2 1 3 3 1-3 1-1 3-1-3-3-1 3-1z" /></> :
                 <><path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6z" /><path d="M12 8v5m0 3h.01" /></>}
              </svg>
              <span>{t(mode === 'line' ? 'coin.chartLine' : mode === 'candle' ? 'coin.chartCandle' : `tokenDetail:workspace.${mode}`)}</span>
            </button>
          ))}
        </div>
        <div id="coin-workspace-content" className={`coin-workspace-content is-${chartMode}`}>
        {chartMode === 'forecast' ? (
          <ForecastReadingCard key={`forecast-${id}`} coinId={id} symbol={coin?.symbol} workspace />
        ) : chartMode === 'risk' ? (
          canShowRisk ? <>
            <p className="coin-evidence-note coin-risk-scope">{t('tokenDetail:workspace.riskScope', { symbol: realSwap?.token?.symbol || coin?.symbol, chain: EVM_CHAINS[riskChain]?.name || String(riskChain) })}<bdi className="mono">{riskAddress}</bdi></p>
            <TokenRiskCard key={`${riskChain}-${riskAddress}`} chainId={riskChain} address={riskAddress} symbol={realSwap?.token?.symbol || coin?.symbol} collapsible={false} />
          </> :
          <p className="notice coin-workspace-empty" role="status">{t('tokenDetail:workspace.riskUnavailable')}</p>
        ) : chartMode === 'candle' ? (
          ohlc?.length >= 2 ? (
            <>
              {/*
                The professional candle terminal (src/components/ProChart).
                Inline it is candles + MA(7)/MA(25) + a live crosshair legend
                with the small expand button; expanded it is the full analysis
                desk. `key` is deliberately NOT tied to the range here — the
                chart restores its own zoom across a rebuild, and remounting
                per range would fight the range buttons inside the terminal.
              */}
              <TokenChart
                data={ohlc}
                symbol={coin?.symbol ?? ''}
                coin={coin}
                coinId={id}
                range={range}
                ranges={RANGES}
                onRangeChange={(r) => {
                  haptic?.('select');
                  setRange(r);
                }}
                height={300}
                loading={ohlcLoading}
              />
              <p className="faint" style={{ fontSize: 11, marginTop: 6, lineHeight: 1.7 }}>
                {t('coin.candleNote')}
              </p>
            </>
          ) : ohlcLoading ? (
            <div className="skel" style={{ height: 300 }} />
          ) : (
            /*
              No OHLC for this coin. Say so AND draw the close line — an honest
              notice above a readable chart beats a notice instead of one.
            */
            <>
              <p className="notice">{t('coin.noCandles')}</p>
              {lineChart}
            </>
          )
        ) : (
          lineChart
        )}

        </div>
        {(chartMode === 'line' || chartMode === 'candle') && <div className="segmented" style={{ marginTop: 10 }}>
          {RANGES.map((r) => (
            <button
              key={r.key}
              className={range.key === r.key ? 'active' : ''}
              aria-pressed={range.key === r.key}
              onClick={() => {
                haptic?.('select');
                setRange(r);
              }}
              style={{ isolation: 'isolate' }}
            >
              {range.key === r.key && (
                <span className="seg-indicator" aria-hidden="true" />
              )}
              {/*
                The rail used to print the raw 1D/7D/30D keys, so a Persian
                page showed an English abbreviation — `۱روز` now comes from
                `coin.pro.range1D`. Unknown keys still print themselves rather
                than an empty button.
              */}
              {t(`coin.pro.range${r.key}`) === `coin.pro.range${r.key}` ? r.key : t(`coin.pro.range${r.key}`)}
            </button>
          ))}
        </div>}
      </motion.section>

      {/* ---------- metrics ---------- */}
      <motion.div className="grid-2" variants={stagger} initial="hidden" animate="show">
        <Metric label={t('coin.mcap')} value={fmtCompact(coin?.mcap)} />
        <Metric label={t('coin.volume')} value={fmtCompact(coin?.volume)} />
        <Metric label={t('coin.change1h')} value={fmtPct(coin?.change1h)} tone={(coin?.change1h ?? 0) >= 0 ? 'up' : 'down'} />
        <Metric label={t('coin.change7d')} value={fmtPct(coin?.change7d)} tone={(coin?.change7d ?? 0) >= 0 ? 'up' : 'down'} />
        <Metric label={t('coin.supply')} value={fmtNum(coin?.supply)} />
        <Metric label={t('coin.fromAth')} value={fmtPct(coin?.athChange)} tone="down" />
      </motion.div>
      </>
        )}

        {detailTab === 'history' && (
          <div className="coin-history-tab">
            <div className="segmented coin-history-ranges" role="group" aria-label={t('coin.pro.timeframe')}>
              {RANGES.filter((r) => r.days >= 7).map((r) => <button key={r.key} type="button" aria-pressed={historyRange.key === r.key} className={historyRange.key === r.key ? 'active' : ''} onClick={() => setHistoryRange(r)}>{t(`coin.pro.range${r.key}`)}</button>)}
            </div>
            <p className="coin-evidence-note">{t('tokenDetail:workspace.historyMethod')}</p>
            {loading ? <div className="skel" style={{ height: 240 }} aria-label={t('common.loading')} /> : <>
              {historyDays.length > 1 && <div className="coin-history-dates mono" data-testid="history-dates" dir="ltr">
                <time dateTime={new Date(historyDays[0].t).toISOString()}>{new Date(historyDays[0].t).toISOString().slice(0, 10)}</time>
                <span aria-hidden="true"> → </span>
                <time dateTime={new Date(historyDays.at(-1).t).toISOString()}>{new Date(historyDays.at(-1).t).toISOString().slice(0, 10)}</time>
              </div>}
              <HistoryPanel
                enhanced
                series={historyDays.map((d) => d.p)}
                days={Math.max(1, historyDays.length - 1)}
                volume={coin?.volume}
                collapsible={false}
                emptyMessage={t('history.empty')}
              />
            </>}
          </div>
        )}

      {detailTab === 'trade' && (
        <>
          <TokenTradeNotice />

      {/*
        ─── THESE BUTTONS USED TO OPEN THE SIMULATOR ─────────────────────────
        Both went to `/trade`, which trades virtual credits. Someone tapping
        "Buy" on the Bitcoin page, in a wallet-connected app, reasonably
        believes they are buying Bitcoin. They were not — they were opening a
        practice screen, and would walk away thinking they held a position
        they did not hold. That is the worst class of bug this app can have.

        Now they go to the REAL swap with the pair pre-filled, but only when a
        curated contract actually exists for the coin. Most CoinGecko coins
        are not swappable here (wrong chain, or no verified contract), and for
        those the honest answer is to say so — see `swapTargetFor`. Falling
        back to the simulator is exactly what created this bug.

        The practice screen is still one tap away, clearly labelled, for
        anyone who wants to rehearse first.
      */}
      <motion.div className="stack" style={{ gap: 9 }} variants={riseIn} initial="hidden" animate="show">
        {realSwap ? (
          <>
            <div className="row coin-trade-actions" style={{ gap: 10 }}>
              <button className="btn btn-primary coin-trade-btn" onClick={() => navigate(swapUrlFor(coinGeckoId, 'buy'))}>
                <TradeActionIcon side="buy" />
                <span>{t('trade.buy')}</span>
              </button>
              <button className="btn btn-ghost coin-trade-btn" onClick={() => navigate(swapUrlFor(coinGeckoId, 'sell'))}>
                <TradeActionIcon side="sell" />
                <span>{t('trade.sell')}</span>
              </button>
            </div>
            <p className="faint" style={{ fontSize: 11.4, lineHeight: 1.7 }}>
              {t(
                realSwap.kind === 'thor' ? 'coin.thorSwapNote' : 'coin.realSwapNote',
                { chain: realSwap.chainName, symbol: realSwap.token.symbol }
              )}
            </p>
          </>
        ) : resolvedRoute ? (
          /*
            ─── RESOLVED, NOT CURATED ────────────────────────────────────────
            No hand-verified entry, but the coin's own contract address came
            back from CoinGecko's platform map and it is on a chain we trade.
            This is the PENGU case: a real Solana token with deep liquidity
            that the old 46-entry table called untradeable.

            The copy is deliberately different from the curated case. A
            curated token says "your wallet signs, this is not a simulation";
            this one has to add that the token is not on our verified list and
            that the amounts must be checked on the swap screen — which is
            where the existing unverified-token warning fires. Same honesty
            budget, spent on the thing that is actually uncertain here.
          */
          <>
            <div className="row coin-trade-actions" style={{ gap: 10 }}>
              <button className="btn btn-primary coin-trade-btn" onClick={() => navigate(resolvedRoute.href)}>
                <TradeActionIcon side="buy" />
                <span>{t('trade.buy')}</span>
              </button>
              <button
                className="btn btn-ghost coin-trade-btn"
                onClick={() => navigate(resolvedRoute.href.replace('side=buy', 'side=sell'))}
              >
                <TradeActionIcon side="sell" />
                <span>{t('trade.sell')}</span>
              </button>
            </div>
            <p className="faint" style={{ fontSize: 11.4, lineHeight: 1.7 }}>
              {t(
                resolvedRoute.kind === 'solana'
                  ? 'coin.resolvedSolanaNote'
                  : 'coin.resolvedEvmNote',
                {
                  chain: resolvedRoute.chainId ? CHAIN_LABEL[resolvedRoute.chainId] ?? resolvedRoute.chainId : 'Solana',
                  address: `${resolvedRoute.address.slice(0, 6)}…${resolvedRoute.address.slice(-4)}`
                }
              )}
            </p>
          </>
        ) : !venueChecked ? (
          /*
            Still asking. Showing "not tradeable" during the request would be
            a false refusal that flickers into a Buy button a second later —
            worse than a brief placeholder, because the user has already
            read it and moved on.
          */
          <div className="skel" style={{ height: 44 }} />
        ) : (
          /*
            Genuinely nowhere we can reach: no curated entry, and no contract
            on any chain this app trades. Saying so is the honest outcome —
            opening the swap screen on an arbitrary token that merely shares a
            ticker would put someone one tap from buying a fake.
          */
          <p className="notice">{t('coin.notSwappable')}</p>
        )}

      </motion.div>
        </>
        )}

        {detailTab === 'compare' && (
          <div className="coin-compare-tab">
            <Suspense fallback={<div className="card" style={{ minHeight: 220, display: 'grid', placeItems: 'center' }}><div className="spinner" /></div>}>
              <LazyCompare embedded initialA={id} initialB={id === 'ethereum' ? 'bitcoin' : 'ethereum'} />
            </Suspense>
          </div>
        )}

        {detailTab === 'identity' && (
          <div className="coin-identity-tab">
            {/*
              A card-height reserve so the tab does not jump when the chunk
              lands — the same shape the Compare and Smart Money tabs use.
            */}
            <Suspense
              fallback={(
                <div className="card" data-testid="identity-lazy-fallback" style={{ minHeight: 240, display: 'grid', placeItems: 'center' }}>
                  <div className="spinner" />
                </div>
              )}
            >
              <LazyTokenIdentity coin={coin} />
            </Suspense>
          </div>
        )}

        {detailTab === 'smartMoney' && (
          <div className="coin-smart-money-tab">
            {realSwap?.kind !== 'thor' && (realSwap?.token?.address || resolvedRoute?.address) ? (
              /* Fallback is card-height (head + identity + window rail ≈ the
                 card's own first paint) so the tab does not jump when the
                 chunk lands — the same reserve the Compare tab makes. */
              <Suspense fallback={<div className="card" data-testid="sm-token-lazy-fallback" style={{ minHeight: 220, display: 'grid', placeItems: 'center' }}><div className="spinner" /></div>}>
                <LazyTokenSmartMoney
                  chainId={
                    realSwap?.token?.address
                      ? realSwap.chainId === 'solana' ? 'solana' : Number(realSwap.chainId) || 1
                      : resolvedRoute?.kind === 'solana' ? 'solana' : Number(resolvedRoute?.chainId) || 1
                  }
                  address={realSwap?.token?.address || resolvedRoute?.address}
                  collapsible={false}
                />
              </Suspense>
            ) : !venueChecked ? (
              <div className="card" style={{ minHeight: 160, display: 'grid', placeItems: 'center' }}><div className="spinner" /></div>
            ) : (
              <p className="notice">{t('coin.smartMoneyUnavailable')}</p>
            )}
          </div>
        )}
      </div>

      <SwapDock coin={coin} alwaysVisible />
    </PageTransition>
  );
}
