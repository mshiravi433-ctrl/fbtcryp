import useSignalRevisionText from '../components/useSignalRevisionText.js';
import { processSignalAlerts } from '../lib/signalAlertDelivery';
import { OverlayDepthContext } from '../components/OverlayDepthContext';
import SignalNotificationAccess from '../components/SignalNotificationAccess.jsx';
import useSignalLoading from '../hooks/useSignalLoading.js';
import useSignalCharts from '../hooks/useSignalCharts.js';
import SignalDecisionSummary from '../components/SignalDecisionSummary.jsx';
import SignalQualityPanel from '../components/SignalQualityPanel.jsx';
import useSignalClock from '../hooks/useSignalClock.js';
import { signalLifecycle, sourceTimestamp } from '../lib/signalQuality.js';
import { horizonBars, timedSignalSeries, sparkSignalSeries, signalReference, selectSignalInput, signalWindow, signalChartSamples } from '../lib/signalTime.js';
import { useId, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import PageTransition, { riseIn, stagger } from '../components/PageTransition';
import { lockBodyScroll } from '../lib/scrollLock';
import { useStill } from '../components/AnimatedIcon';
import { SignalsHeroMark, SignalsHeroScene, SignalsHeroWords } from '../components/SignalsHeroCinema';
import InfoBox from '../components/InfoBox';
import CoinLogo from '../components/CoinLogo';
import AdBanner from '../components/AdBanner';
import AnimatedNumber from '../components/AnimatedNumber';
import Sparkline from '../components/Sparkline';
import { useCoin, useGlobalStats, useMarkets, usePoll } from '../hooks/useMarket';
import { lastForecastRead } from '../lib/kronosLocal/client.js';
import { createScoreTracker } from '../lib/signalMomentum.js';
import { scenarioFan } from '../lib/scenarioFan.js';
import { analyze, projectRange } from '../lib/ai';
import { fmtPct, fmtPrice, fmtCompact, timeAgo } from '../lib/format';
import { useTelegram } from '../context/TelegramContext';
import { getMarketBrief, getOutlook } from '../lib/aiClient';
import SegIndicator from '../components/SegIndicator';
import {
  IconActivity,
  IconBell,
  IconClock,
  IconGlobe,
  IconSmartMoney,
  IconSparkle,
  IconTrend,
  IconWallet,
  IconX
} from '../components/Icons';
import { verdict } from '../lib/verdict';
import { useAppStore } from '../store/useAppStore';
import { POINT_VALUES } from '../lib/ranks';
import { scenarioSplit } from '../lib/history';
import { SOLANA_SIGNAL_ASSETS, getSolanaIntel } from '../lib/solanaSignals';
import { getPerpMarkets } from '../lib/perp';
import { useLearningTelemetry } from '../hooks/telemetry';
import useLearningParams from '../hooks/useLearningParams';
import { useSettingsStore } from '../store/useSettingsStore';
import { fetchOverview, fetchToken } from '../lib/smartMoneyClient';
import { readSmartMoney, readForConsensus } from '../lib/smartMoneyRead';
import { readWhalesOnToken } from '../lib/whaleEngine';
import { planCopyTrade, planLabel } from '../lib/copyTrade';
import { READ_BASIS_LABEL } from '../lib/smartMoneyRead';
import { verifiedSignals } from '../lib/smartMoneyEvidence';
import { getSignalPulse, getSignalWhy } from '../lib/signalApi';
import { swapUrlFor, swapTargetFor } from '../lib/coinToSwap';
import {
  computeHorizonRisks, computeSignalCard, computeEarlySignals,
  computePulseLocal, portfolioImpact, rankSignals, classKey
} from '../lib/signalEngine';
import { readTokenBehavior } from '../lib/tokenBehavior';
import { validateAlertDraft, alertErrorKey, alertDistance, alertLifeless, ALERT_MAX_ACTIVE } from '../lib/signalAlertRules';
import {
  readWatchlist, toggleWatch, createAlert, readAlerts, deleteAlert,
  recordSignal, settleHistory, updateHistoryValidity, readHistory, ALERT_KINDS
} from '../lib/signalStore';
import { showLocalNotification } from '../lib/notify';
import { formatValue } from '../lib/notificationDesign';
import ModernSelect from '../components/ModernSelect';
import SectionGuard from '../components/SectionGuard';
import '../styles/docs-modern.css';
import '../styles/wallet-modern.css';
import '../styles/signals-intel.css';
import '../styles/signals-visual.css';
import '../styles/signals-early.css';
import '../styles/signals-hero-cinema.css';

const HORIZONS = [
  { days: 1, key: '1D' },
  { days: 7, key: '7D' },
  { days: 30, key: '30D' }
];

/*
 * POLL CLOCKS, named so the reasoning above the hooks reads as a contract
 * rather than a magic number. Each is at or above the server route's own
 * cache TTL — polling a cache faster than it rebuilds buys nothing and, on a
 * serverless host, costs a function invocation every time.
 */
/** `/api/signals/pulse` — server cache 60s. */
const PULSE_POLL_MS = 90_000;
/** `/api/v1/smart-money/overview` — server cache 60s, SWR 300s. */
const SM_POLL_MS = 180_000;
/** `/api/chart/:id` — server cache 60s, CDN SWR 240s. 30d closes move slowly. */
const CHART_POLL_MS = 120_000;
/** BTC series for the verdict layers and relative strength — same route. */
const MARKET_REF_POLL_MS = 180_000;

/* Chart rows are `{ t, p }` from every source today, but poll hooks store
   whatever resolves — a string body or `[ts, price]` tuples would both
   poison every consumer downstream. Coerce per row and keep only finite
   positive prices, so anything below only ever sees clean numbers. */
const toSeries = (rows) =>
  (Array.isArray(rows) ? rows : [])
    .map((p) => (typeof p === 'number' ? p : Array.isArray(p) ? Number(p[1]) : Number(p?.p)))
    .filter((n) => Number.isFinite(n) && n > 0);

/* `Number(null)` is 0 and 0 is finite — the coercion the whole page needs
   before any arithmetic on an upstream field. Mirrors the engine's own. */
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

/*
 * FAIL CLOSED INSIDE RENDER, NOT INTO THE ROUTE BOUNDARY.
 * ---------------------------------------------------------------------------
 * Reported: "Signals crashes when picking a token, both main-list and
 * Solana tokens, app and site alike — it says something went wrong."
 * Choosing a token from the picker took the WHOLE screen to the crash card.
 *
 * Everything below the page's own useMemo chain runs OUTSIDE any
 * SectionGuard: the guards only wrap the panels a computation feeds, while
 * the computation itself happens here, in the page's render. One shape an
 * engine did not expect — a field a new upstream spell delivers differently,
 * a row an older poll cached — and the throw travels straight past every
 * panel guard into RouteBoundary, blanking even the panels that had
 * perfectly good data.
 *
 * So each engine read is computed through this helper: an unexpected shape
 * degrades THAT read to its honest "nothing measured" value, and the rest of
 * the screen keeps working — the same fail-closed law the data layer already
 * follows, applied one layer up. A panel that hides is recoverable on the
 * next poll; a route-level crash card is what the report describes.
 */
const safeCalc = (fn, fallback = null) => {
  try {
    return fn();
  } catch {
    return fallback;
  }
};

/*
 * SMART MONEY FEED FALLBACK — the pulse snapshot.
 * ---------------------------------------------------------------------------
 * Reported: «فید جریان پول هوشمند فعلاً در دسترس نیست — انگار ارتباط
 * برقرار نمی‌کنه». The full overview feed (/api/v1/smart-money/overview) is
 * a heavy, cold-start-prone read; when it times out or 5xx's, this section
 * used to go completely dark even though the LIGHT pulse endpoint next to it
 * answered fine — carrying the same verified consensus (symbol, signal,
 * independent votes, net flow) inside `pulse.smartMoney`.
 *
 * So when the overview is unreachable, the section renders that snapshot
 * instead of the empty state: fewer metrics, same real numbers, clearly
 * labelled as a pulse snapshot (`fromPulse`). No number is invented — every
 * field below is copied straight from the pulse payload, and when the pulse
 * has no consensus either, the honest empty state stays exactly as before.
 */
function smartMoneyFromPulse(pulse) {
  const smm = pulse?.smartMoney;
  const consensus = Array.isArray(smm?.consensus) ? smm.consensus : [];
  if (!smm || !consensus.length) return null;
  return {
    fromPulse: true,
    at: pulse.lastUpdate || pulse.at || Date.now(),
    metrics: {
      whaleActivity: { value: smm.whaleTransferProxy?.whaleActivity ?? null },
      accumulation: { valueUsd: smm.accumulationUsd ?? null },
      distribution: { valueUsd: smm.distributionUsd ?? null },
      netFlow: { value: smm.netFlowUsd ?? null }
    },
    tokenActivity: consensus
      .filter((r) => r && r.symbol)
      .map((r) => ({
        chainId: r.chain ?? null,
        symbol: String(r.symbol).toUpperCase(),
        signal: r.signal === 'DISTRIBUTION' ? 'DISTRIBUTION' : 'ACCUMULATION',
        netUsd: Number.isFinite(Number(r.netFlowUsd)) ? Number(r.netFlowUsd) : null,
        events: Number.isFinite(Number(r.independentVotes)) ? Number(r.independentVotes) : null
      }))
  };
}

/* ────────────────────────────────────────────────────────────────────────────
 * COLLAPSIBLE SIGNAL SECTION (kept from the existing page — presentation only)
 * ──────────────────────────────────────────────────────────────────────────── */
function SignalSection({ id, title, summary, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  const still = useStill();

  return (
    <div className="sig-acc">
      <button
        type="button"
        className="sig-acc-head"
        aria-expanded={open}
        aria-controls={`sig-acc-${id}`}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="sig-acc-title">{title}</span>
        {summary != null ? <span className="sig-acc-summary">{summary}</span> : null}
        <svg
          className={`sig-acc-caret ${open ? 'is-open' : ''}`}
          width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={`sig-acc-${id}`}
            role="region"
            key="body"
            initial={still ? false : { height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={still ? { duration: 0 } : { duration: 0.24, ease: 'easeOut' }}
            style={{ overflow: 'hidden' }}
          >
            <motion.div className="sig-acc-body" variants={stagger} initial="hidden" animate="show">
              {children}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/*
 * One measured on-chain row.
 *
 * The direction glyph is SVG, not the ▲/▼ characters and not an emoji: an
 * emoji is drawn by the OS (three different pictures on three phones), cannot
 * take the page's accent colour, and is not announced consistently. This one
 * inherits currentColor, so the same row is green-up or red-down everywhere it
 * is rendered, and a row with no implied direction draws no arrow at all
 * rather than a misleading one.
 */
function DirGlyph({ dir, tone }) {
  if (!dir) return null;
  return (
    <svg
      className={`sic-dir-glyph ${tone || dir}`}
      width="10" height="10" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true"
    >
      {dir === 'up' ? <path d="M5 0 10 9H0z" /> : <path d="M5 10 0 1h10z" />}
    </svg>
  );
}

/* The shared renderer for the measured on-chain list. */
function OnchainRowList({ rows }) {
  const { t } = useTranslation();
  if (!rows?.length) return null;
  return (
    <div className="sic-key-value-list sic-onchain-list">
      {rows.map((row) => (
        <div key={row.key}>
          <span>{t(`signals.onchain.${row.key}`)}</span>
          <b className={`mono ${row.tone || ''}`}>
            <DirGlyph dir={row.dir} tone={row.tone} />
            {row.value}
          </b>
        </div>
      ))}
    </div>
  );
}

export function Gauge({ score, label, confidence, showConfidence = true }) {
  const { t } = useTranslation();
  const still = useStill();
  const id = useId().replace(/:/g, '');
  const safeScore = Number.isFinite(score) ? Math.max(-100, Math.min(100, score)) : 0;
  const angle = safeScore * .9;
  const color = safeScore > 12 ? '#4de4c1' : safeScore < -12 ? '#ff689d' : '#b5a5ff';
  return <div className="sic-gauge" data-testid="signal-gauge" style={{ '--gauge-tone': color }}>
    <svg viewBox="0 0 240 148" role="img" aria-label={`${t('signals.finish.technicalOnly')} ${safeScore}`}>
      <defs>
        <linearGradient id={`${id}-arc`} x1="0" y1="0" x2="1" y2="0"><stop stopColor="#fa568d"/><stop offset=".5" stopColor="#a590ff"/><stop offset="1" stopColor="#4de4c1"/></linearGradient>
        <linearGradient id={`${id}-needle`} x1="0" y1="1" x2="0" y2="0"><stop stopColor="#8c83a8"/><stop offset="1" stopColor="#f7f3ff"/></linearGradient>
      </defs>
      <path d="M18 116 A102 102 0 0 1 222 116" className="sic-gauge-orbit" />
      <path d="M30 116 A90 90 0 0 1 210 116" fill="none" stroke={`url(#${id}-arc)`} strokeWidth="7" strokeLinecap="round" />
      {Array.from({ length: 25 }, (_, i) => {
        const rad = Math.PI + i / 24 * Math.PI;
        const major = i % 4 === 0;
        return <line key={i} x1={120 + Math.cos(rad) * 76} y1={116 + Math.sin(rad) * 76}
          x2={120 + Math.cos(rad) * (major ? 66 : 71)} y2={116 + Math.sin(rad) * (major ? 66 : 71)} className={major ? 'sic-gauge-tick major' : 'sic-gauge-tick'} />;
      })}
      <motion.g initial={false} animate={{ rotate: angle }} transition={still ? { duration: 0 } : { type: 'spring', stiffness: 65, damping: 18 }} style={{ transformOrigin: '120px 116px' }}>
        <path d="M116 116 120 43 124 116Z" fill={`url(#${id}-needle)`}/>
      </motion.g>
      <circle cx="120" cy="116" r="13" className="sic-gauge-hub"/><circle cx="120" cy="116" r="5" fill={color}/>
      <text x="26" y="140" className="sic-gauge-scale">−100</text><text x="120" y="22" textAnchor="middle" className="sic-gauge-scale">0</text><text x="213" y="140" textAnchor="end" className="sic-gauge-scale">+100</text>
    </svg>
    <div className="sic-gauge-value"><AnimatedNumber value={safeScore} format={(v) => (v > 0 ? `+${Math.round(v)}` : String(Math.round(v)))} /></div>
    <div className="sic-gauge-label">{t(`signals.label.${label || 'neutral'}`)}</div>
    {showConfidence && <p className="faint">{t('signals.confidence')}: {confidence}%</p>}
  </div>;
}

function LayerBar({ label, score, weight }) {
  const pct = Math.min(100, Math.abs(score));
  const positive = score >= 0;
  const dim = weight < 0.4;
  return (
    <motion.div variants={riseIn} className="sig-ind" style={{ opacity: dim ? 0.78 : 1 }}>
      <div className="row-between" style={{ marginBottom: 6 }}>
        <span style={{ fontSize: 12.5, fontWeight: 700 }}>{label}</span>
        <span className={`mono ${positive ? 'up' : 'down'}`} style={{ fontSize: 12, fontWeight: 800 }}>{positive ? '+' : ''}{Math.round(score)}</span>
      </div>
      <div style={{ display: 'flex', height: 8, borderRadius: 999, overflow: 'hidden', background: 'rgba(127,127,127,.10)', padding: 1.5 }}>
        <div style={{ flex: 1, display: 'flex', justifyContent: 'flex-end' }}>
          {!positive && <motion.div initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.7 }} style={{ background: 'var(--down)', borderRadius: 999, boxShadow: '0 0 10px rgba(255,59,107,0.32)' }} />}
        </div>
        <div style={{ width: 2, background: 'rgba(255,255,255,.18)', borderRadius: 2, margin: '0 1px' }} />
        <div style={{ flex: 1 }}>
          {positive && <motion.div initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.7 }} style={{ background: 'var(--up)', borderRadius: 999, height: '100%', boxShadow: '0 0 10px rgba(0,255,157,0.32)' }} />}
        </div>
      </div>
    </motion.div>
  );
}

function IndicatorBar({ signal }) {
  const { t } = useTranslation();
  const pct = Math.abs(signal.score);
  const positive = signal.score >= 0;
  return (
    <motion.div variants={riseIn} className="sig-ind">
      <div className="row-between" style={{ marginBottom: 6 }}>
        <span style={{ fontSize: 12.5, fontWeight: 700 }}>{t(`signals.ind.${signal.key}`)}</span>
        <span className={`mono ${positive ? 'up' : 'down'}`} style={{ fontSize: 12, fontWeight: 800 }}>{positive ? '+' : ''}{signal.score}</span>
      </div>
      <div style={{ display: 'flex', height: 8, borderRadius: 999, overflow: 'hidden', background: 'rgba(127,127,127,.10)', padding: 1.5 }}>
        <div style={{ flex: 1, display: 'flex', justifyContent: 'flex-end' }}>
          {!positive && <motion.div initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.7 }} style={{ background: 'var(--down)', borderRadius: 999, boxShadow: '0 0 10px rgba(255,59,107,0.32)' }} />}
        </div>
        <div style={{ width: 2, background: 'rgba(255,255,255,.18)', borderRadius: 2, margin: '0 1px' }} />
        <div style={{ flex: 1 }}>
          {positive && <motion.div initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.7 }} style={{ background: 'var(--up)', borderRadius: 999, height: '100%', boxShadow: '0 0 10px rgba(0,255,157,0.32)' }} />}
        </div>
      </div>
    </motion.div>
  );
}


/* ────────────────────────────────────────────────────────────────────────────
 * INTELLIGENCE CENTER UI BUILDING BLOCKS
 * ──────────────────────────────────────────────────────────────────────────── */

function MetricTile({ k, v, tone }) {
  return (
    <div className="sic-metric">
      <div className="k">{k}</div>
      <div className={`v ${tone || ''}`}>{v}</div>
    </div>
  );
}

function Chevron({ open, className = '' }) {
  return (
    <svg
      className={`sic-chevron ${open ? 'is-open' : ''} ${className}`}
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function PulseCard({ pulse, brief }) {
  const { t } = useTranslation();
  // Starts COLLAPSED like every other intelligence surface on this page
  // (the signal hub, the detail tabs): the header row is the summary, and
  // the user expands the full AI pulse in place. test/signals-page-probe.jsx
  // pins this contract ("AI market pulse starts collapsed / expands in place").
  const [open, setOpen] = useState(false);
  if (!pulse) return null;
  const s = pulse.sentiment ?? {};
  /* Server payloads travel through proxies; coerce before calling string
     methods or building i18n keys — one numeric `risk.label` used to be a
     whole-page TypeError. */
  const tone = s.label === 'bullish' ? 'bullish' : s.label === 'bearish' ? 'bearish' : 'neutral';
  const breadth = pulse.breadth;
  const avg = breadth?.avgChange;
  const turn = pulse.liquidity?.turnoverPct;
  const riskKey = String(pulse.risk?.label || 'medium').toLowerCase();
  const momKey = ['flat', 'moderate', 'strong'].includes(pulse.momentum?.label) ? pulse.momentum.label : 'flat';
  const volKey = ['low', 'moderate', 'high'].includes(pulse.volatility?.label) ? pulse.volatility.label : 'moderate';
  const liqKey = ['strong', 'adequate', 'thin'].includes(pulse.liquidity?.label) ? pulse.liquidity.label : 'adequate';
  const momDir = pulse.momentum?.direction === 'up' ? 'up' : pulse.momentum?.direction === 'down' ? 'down' : null;
  const briefBias = typeof brief?.bias === 'string' ? brief.bias : 'neutral';
  return (
    <motion.section className={`sic-pulse ${open ? 'is-open' : ''}`} variants={riseIn} initial="hidden" animate="show">
      <button
        type="button"
        className="sic-pulse-toggle"
        aria-expanded={open}
        aria-controls="sic-pulse-content"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="sic-head-icon"><IconActivity /></span>
        <span className="sic-pulse-copy">
          <span className="sic-pulse-title">{t('signals.intel.title')}</span>
          <span className="sic-pulse-subtitle">{t('signals.intel.subtitle')}</span>
        </span>
        <span className={`sic-badge ${tone}`}>
          <i className="sic-status-dot" aria-hidden="true" />
          {t(`signals.intel.sentimentLabel.${s.label || 'neutral'}`)}
        </span>
        <Chevron open={open} />
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id="sic-pulse-content"
            key="pulse-content"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            className="sic-collapsible-body"
          >
            <div className="sic-pulse-content">
              <div className="sic-pulse-grid">
                <MetricTile k={t('signals.intel.sentiment')} v={`${s.score ?? '—'}/100`} />
                <MetricTile k={t('signals.intel.riskLevel')} v={t(`signals.intel.riskLabel.${riskKey}`)} tone={riskKey === 'high' ? 'down' : riskKey === 'low' ? 'up' : 'warn'} />
                <MetricTile k={t('signals.intel.aiConfidence')} v={`${pulse.aiConfidence ?? '—'}%`} tone={pulse.aiConfidence >= 70 ? 'up' : ''} />
                <MetricTile k={t('signals.intel.pulseMomentum')} v={`${t(`signals.intel.momentumLabel.${momKey}`)}${momDir === 'up' ? ' ↑' : momDir === 'down' ? ' ↓' : ''}`} tone={momDir === 'up' ? 'up' : momDir === 'down' ? 'down' : ''} />
                <MetricTile k={t('signals.intel.volatility')} v={t(`signals.intel.volLabel.${volKey}`)} tone={volKey === 'high' ? 'down' : volKey === 'low' ? 'up' : 'warn'} />
                <MetricTile k={t('signals.intel.liquidity')} v={t(`signals.intel.liquidityLabel.${liqKey}`)} tone={liqKey === 'strong' ? 'up' : liqKey === 'thin' ? 'down' : ''} />
                <MetricTile
                  k={t('signals.intel.breadth')}
                  v={breadth?.total ? `${breadth.up ?? 0}/${breadth.total}` : '—'}
                  tone={(breadth?.up ?? 0) > (breadth?.total ?? 0) / 2 ? 'up' : (breadth?.total ? 'down' : '')}
                />
                <MetricTile
                  k={t('signals.intel.avgChange')}
                  v={avg != null ? `${avg > 0 ? '+' : ''}${avg}%` : '—'}
                  tone={avg > 0 ? 'up' : avg < 0 ? 'down' : ''}
                />
                <MetricTile
                  k={t('signals.intel.turnover')}
                  v={turn != null ? `${turn}%` : '—'}
                />
              </div>

              {brief && (
                <div className="sic-daily-brief">
                  <div className="sic-daily-brief-head">
                    <span>{t('signals.dailyBrief')}</span>
                    <span className={`sic-bias ${briefBias}`}>{t(`signals.bias.${briefBias}`)}</span>
                  </div>
                  {/* A model response with a non-string headline would render
                      as a raw object child — a React crash; coerce to text. */}
                  <strong>{typeof brief.headline === 'string' ? brief.headline : ''}</strong>
                  <p>{typeof brief.summary === 'string' ? brief.summary : ''}</p>
                </div>
              )}

              <div className="sic-pulse-meta">
                <span>
                  {t(`signals.intel.source.${['live', 'market-only', 'local', 'offline'].includes(pulse.source) ? pulse.source : 'unavailable'}`)}
                  {/* The feed's real statuses are 'live'/'observed' (verified
                      consensus rows exist) vs 'insufficient-evidence'. The old
                      check only accepted 'live' — a status the server never
                      sends — so the pulse ALWAYS printed «feed unavailable»,
                      even while its own consensus numbers rendered above. */}
                  {pulse.smartMoney ? ` · ${t(['live', 'observed', 'market-only'].includes(pulse.smartMoney.dataStatus)
                    ? 'signals.intel.smartMoney.live'
                    : 'signals.intel.smartMoney.unavailable')}` : ''}
                  {['live', 'observed', 'market-only'].includes(pulse.smartMoney?.dataStatus) && Number.isFinite(Number(pulse.smartMoney?.netFlowUsd)) && (
                    <b className={`mono ${Number(pulse.smartMoney.netFlowUsd) >= 0 ? 'up' : 'down'}`} style={{ marginInlineStart: 6 }}>
                      {Number(pulse.smartMoney.netFlowUsd) >= 0 ? '+' : '−'}${fmtCompact(Math.abs(Number(pulse.smartMoney.netFlowUsd)))}
                    </b>
                  )}
                </span>
                <span className="faint">{t('signals.quality.generated')}: {timeAgo(pulse.lastUpdate || pulse.at)}</span>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
}

function HorizonStrip({ horizons }) {
  const { t } = useTranslation();
  if (!horizons?.length) return null;
  return (
    <motion.div variants={riseIn} initial="hidden" animate="show" style={{ marginTop: 12 }}>
      <div className="faint" style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: 0.7, marginBottom: 8 }}>{t('signals.intel.horizonTitle')}</div>
      <div className="sic-horizons">
        {horizons.map((h) => {
          const rl = ['low', 'medium', 'high'].includes(String(h.riskLabel || '').toLowerCase())
            ? String(h.riskLabel).toLowerCase()
            : 'medium';
          return (
            <div key={h.key} className="sic-horizon">
              <div className="h">
                <span>{h.key}</span>
                <span className={`risk-dot ${rl}`} aria-hidden="true" />
              </div>
              <div className={`risk ${rl}`}>{t(`signals.intel.horizonRisk.${rl}`)}</div>
              <div className="sub">
                {t('signals.intel.trend')}: {t(`signals.intel.direction.${h.trend || 'flat'}`)}
                {h.volatilityPct != null ? ` · ${t('signals.intel.volatilityShort')}: ${h.volatilityPct}%` : ''}
              </div>
              <div className="sub">
                {t('signals.intel.confidenceShort')}: {h.confidence != null ? `${h.confidence}%` : '—'}
                {h.movePct != null ? ` · ${h.movePct > 0 ? '+' : ''}${h.movePct}%` : ''}
              </div>
            </div>
          );
        })}
      </div>
    </motion.div>
  );
}

function EvidenceChips({ evidence, max = 5 }) {
  const { t } = useTranslation();
  const rows = (evidence ?? []).filter((e) => e.direction !== 0).slice(0, max);
  if (!rows.length) return null;
  return (
    <div className="sic-evidence">
      {rows.map((e) => {
        const dir = e.direction > 0 ? 'up' : e.direction < 0 ? 'down' : '';
        const arrow = e.direction > 0 ? '↑' : e.direction < 0 ? '↓' : '·';
        const label = t(`signals.intel.early.${e.reason || e.key}`);
        /* A shortened label can already carry its own direction glyph (the
           fa bundle uses ↑/↓ where it used to spell «صعودی»), and two arrows
           on one chip is noise, not information. */
        const glyph = /[↑↓]/.test(label) ? '' : `${arrow} `;
        return (
          <span key={`${e.key}-${e.source}`} className={`sic-ev ${dir}`}>
            {glyph}{label}
            {e.pct != null ? ` ${e.pct}%` : ''}
          </span>
        );
      })}
    </div>
  );
}

function WhyModal({ why, onClose }) {
  const { t } = useTranslation();

  useEffect(() => {
    if (!why) return undefined;
    const unlock = lockBodyScroll();
    document.body.classList.add('sic-why-open');
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => {
      unlock();
      document.body.classList.remove('sic-why-open');
      window.removeEventListener('keydown', onKey);
    };
  }, [why, onClose]);

  if (!why || typeof document === 'undefined') return null;
  const { signal, loading, data, onchainRows = [] } = why;
  return createPortal(
    <div className="sic-modal-backdrop" role="presentation" onClick={onClose}>
      <motion.div
        className="sic-modal"
        role="dialog"
        aria-modal="true"
        initial={{ opacity: 0, scale: 0.95, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 16 }}
        transition={{ duration: 0.2 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sic-why-head">
          <div className="sic-why-head-copy">
            <span className="sic-why-head-glow" aria-hidden="true"><IconSparkle /></span>
            <div>
              <h3 className="sic-modal-title">{t('signals.intel.why.title')}</h3>
              <div className="sic-why-asset-chips">
                {signal?.coin?.symbol && <b className="sic-why-chip symbol">{signal.coin.symbol}</b>}
                {signal?.classification && <span className="sic-why-chip class">{t(classKey(signal.classification))}</span>}
                {signal?.confidence != null && <span className="sic-why-chip conf">{signal.confidence}%</span>}
              </div>
            </div>
          </div>
          <button type="button" className="sic-icon-btn" onClick={onClose} aria-label={t('signals.intel.actions.close')}><IconX /></button>
        </div>

        {loading && (
          <div className="sic-why-loading">
            {[0, 1, 2].map((i) => (
              <motion.div
                key={i}
                className="sic-why-loading-card"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.08, duration: 0.25 }}
              >
                <motion.i className="skel" style={{ height: 12, width: `${34 - i * 6}%`, borderRadius: 7, display: 'block' }} animate={{ opacity: [0.35, 0.85, 0.35] }} transition={{ duration: 1.4, repeat: Infinity, delay: i * 0.2 }} />
                <motion.i className="skel" style={{ height: 9, width: `${88 - i * 10}%`, borderRadius: 6, display: 'block', marginTop: 8 }} animate={{ opacity: [0.35, 0.85, 0.35] }} transition={{ duration: 1.4, repeat: Infinity, delay: 0.15 + i * 0.2 }} />
              </motion.div>
            ))}
            <span className="sic-why-loading-label">
              <motion.i className="sic-why-loading-dot" animate={{ scale: [1, 1.5, 1], opacity: [0.5, 1, 0.5] }} transition={{ duration: 1.1, repeat: Infinity }} aria-hidden="true" />
              {t('signals.intel.why.loading')}
            </span>
          </div>
        )}

        {!loading && !data && (
          <div className="sic-why-empty">
            <span className="sic-why-empty-icon" aria-hidden="true"><IconX /></span>
            <p>{t('signals.intel.why.unavailable')}</p>
          </div>
        )}

        {!loading && data && (
          <motion.div className="sic-why-body" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            {data.aiDisagreement && (
              <div className="sic-why-block">
                <span className="pill pill-down sic-warning-pill"><b aria-hidden="true">!</b> {t('signals.intel.why.disagreement')}</span>
              </div>
            )}
            {data.agreement != null && (
              <div className="sic-why-card sic-why-consensus">
                <div className="sic-why-card-head">
                  <span className="sic-why-card-icon" aria-hidden="true">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><path d="M8 12l3 3 5-6" /><circle cx="12" cy="12" r="9" /></svg>
                  </span>
                  <span className="k">{t('signals.intel.why.consensus')}</span>
                  <b className={`sic-why-agree-pct ${data.agreement >= 60 ? 'up' : ''}`}>{data.agreement}%</b>
                </div>
                <div className="sic-bar sic-why-agree-bar">
                  <motion.i
                    initial={{ width: 0 }}
                    animate={{ width: `${data.agreement}%` }}
                    transition={{ duration: 0.7, ease: 'easeOut' }}
                    style={{ background: data.agreement >= 60 ? 'var(--up)' : 'var(--rgb-5)' }}
                  />
                </div>
                <span className="sic-why-agree-cap">{t('signals.intel.why.agreement')}</span>
              </div>
            )}

            {/*
              ── THE MEASURED ON-CHAIN BLOCK ────────────────────────────────
              Reported: "the on-chain section is not connected to the data".
              The prose paragraph below is a model's *reading* of the
              evidence, and until the evidence carried real on-chain numbers
              it could only ever say "unavailable". The numbers themselves
              are shown first — in their own highlighted card — so the
              section is anchored to a measurement the user can check, and
              the prose that follows explains THAT rather than a null.
            */}
            <div className={`sic-why-card sic-why-onchain ${onchainRows.length ? 'has-data' : ''}`}>
              <div className="sic-why-card-head">
                <span className="sic-why-card-icon" aria-hidden="true">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                  </svg>
                </span>
                <span className="k">{t('signals.onchain.measuredTitle')}</span>
                {onchainRows.length > 0 && <b className="sic-why-onchain-count">{onchainRows.length}</b>}
              </div>
              {onchainRows.length
                ? <OnchainRowList rows={onchainRows} />
                : <p className="sic-why-none">{t('signals.onchain.measuredNone')}</p>}
            </div>

            <div className="sic-why-grid">
              {[
                ['technical', data.sections?.technical, 'M3 3v18h18', 'M7 14l4-4 3 3 5-6'],
                ['market', data.sections?.market, 'M3 12h4l3-8 4 16 3-8h4', null],
                ['onchain', data.sections?.onchain, 'M12 2l8 4.5v9L12 20l-8-4.5v-9L12 2z', 'M12 22V12'],
                ['sentiment', data.sections?.sentiment, 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M8 14s1.5 2 4 2 4-2 4-2']
              ].map(([k, v, d1, d2]) => (v ? (
                <motion.div key={k} className="sic-why-card sic-why-section-card" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.24 }}>
                  <div className="sic-why-card-head">
                    <span className="sic-why-card-icon" aria-hidden="true">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                        <path d={d1} />
                        {d2 ? <path d={d2} /> : null}
                      </svg>
                    </span>
                    <span className="k">{t(`signals.intel.why.${k}`)}</span>
                  </div>
                  <p>{v}</p>
                </motion.div>
              ) : null))}
            </div>

            {data.conclusion && (
              <div className="sic-why-concl">
                <div className="k">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 2v4M12 18v4M4.9 4.9l2.9 2.9M16.2 16.2l2.9 2.9M2 12h4M18 12h4M4.9 19.1l2.9-2.9M16.2 7.8l2.9-2.9" />
                  </svg>
                  {t('signals.intel.why.conclusion')}
                </div>
                <p>{data.conclusion}</p>
              </div>
            )}
            <div className="sic-why-meta">
              <span className={`sic-why-src ${data.source === 'ai' ? 'ai' : 'local'}`}>
                <i aria-hidden="true" />
                {data.source === 'ai' ? t('signals.intel.why.meta', { providers: (data.aiMeta?.providers || []).join(' · ') }) : t('signals.intel.why.localMeta')}
              </span>
            </div>
          </motion.div>
        )}
      </motion.div>
    </div>,
    document.body
  );
}

function AlertSheet({ symbol, current = null, onClose }) {
  const { t } = useTranslation();
  const [kind, setKind] = useState('price');
  const [condition, setCondition] = useState('above');
  const [value, setValue] = useState('');
  const [alerts, setAlerts] = useState([]);
  /* The refusal reason, kept as a CODE so the sentence comes from the locale
     bundle and the same code can be measured without a DOM. */
  const [errorCode, setErrorCode] = useState(null);

  useEffect(() => {
    if (!symbol) return undefined;
    const unlock = lockBodyScroll();
    document.body.classList.add('sic-why-open');
    const onKey = (e) => {
      if (e.key === 'Escape' && !document.querySelector('.sic-glass-options[role="dialog"]')) onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unlock();
      document.body.classList.remove('sic-why-open');
      window.removeEventListener('keydown', onKey);
    };
  }, [symbol, onClose]);

  useEffect(() => {
    if (!symbol) return;
    /* Rows come from localStorage, so their shape is whatever an older build
       (or a quota-truncated write) left behind — `a.symbol` can be missing
       entirely, and `.toUpperCase()` on it used to take the page down. */
    const wanted = String(symbol).toUpperCase();
    setAlerts(readAlerts().filter((a) => String(a?.symbol || '').toUpperCase() === wanted && a?.active));
  }, [symbol]);
  if (!symbol || typeof document === 'undefined') return null;
  const kinds = [
    ['price', t('signals.intel.alert.price')],
    ['confidence', t('signals.intel.alert.confidence')],
    ['volume', t('signals.intel.alert.volume')],
    ['whale', t('signals.intel.alert.whale')],
    ['smartMoney', t('signals.intel.alert.smartMoney')],
    ['riskChange', t('signals.intel.alert.riskChange')]
  ];
  /*
   * The threshold is typed against a number the user cannot see: the sheet
   * used to ask «above what?» while the live price sat one screen behind it.
   * `alertDistance` answers with the reading itself and how far the typed
   * number is from it — and with the same `reached` flag the refusal uses, so
   * the hint can never disagree with the sentence that appears on submit.
   * Null when there is no reading, which prints nothing rather than «0% away»
   * about a price we do not have.
   */
  const distance = alertDistance(kind, condition, value, current);
  /*
   * The reading wears the unit of the kind it belongs to. `formatValue({rate})`
   * is a PRICE formatter (it returns '' for zero or a negative), so reusing it
   * for «confidence 91» would print «Now: 91» with no unit and «Now:» for a
   * zero — a reading with no unit is a number the user cannot check.
   */
  const readNow = (n) => {
    const num = Math.abs(n) >= 1000 ? Math.round(n).toLocaleString('en-US') : String(Number(n.toFixed(2)));
    if (kind === 'price') return num;
    if (kind === 'whale' || kind === 'smartMoney') return `$${num}`;
    return `${num}%`;
  };
  const create = () => {
    /*
     * VALIDATE, THEN SAY WHY (2026-12-02).
     *
     * Three things were wrong here and none of them said anything:
     * «100||0» turned an empty field into `price above 0` (true immediately),
     * a 250% confidence rule was stored although it can never fire, and the
     * filter below called `.toUpperCase()` on `a.symbol` — a row written by an
     * older build without that field took the sheet down at the moment the
     * user armed a rule.
     */
    /* `readAlerts()`, not the sheet's list: the list is already filtered to
       this asset, and the ceiling counts every active rule the user has. */
    const verdict = validateAlertDraft({ kind, condition, value, existing: readAlerts(), symbol, current });
    if (!verdict.ok) {
      if (verdict.code === 'DUPLICATE') {
        setValue('');
        setErrorCode(null);
        return;
      }
      setErrorCode(verdict.code);
      return;
    }
    const next = createAlert({ symbol, kind, condition, value: verdict.value, current });
    if (!next) {
      setErrorCode('VALUE_REQUIRED');
      return;
    }
    setErrorCode(null);
    setAlerts(next.filter((a) => String(a?.symbol || '').toUpperCase() === String(symbol).toUpperCase() && a.active));
    /*
     * «وای، ثبت شد» is good news, so it is the `ready` tone (cyan, brand) and
     * not a grey info card: it has to feel like the same product as the alert
     * it will later fire. The threshold is the hero line, and the tag is fixed
     * so arming three alerts in a row replaces one card instead of stacking
     * three confirmations in the shade.
     */
    showLocalNotification(`FBT · ${symbol}`, {
      body: t('signals.intel.alert.created'),
      tone: 'ready',
      tag: 'fbt-sig-armed',
      value: `${condition === 'above' ? '≥' : '≤'} ${formatValue({ value: verdict.value })}`,
      data: { url: '/signals' }
    });
    setValue('');
  };
  // Alert backdrop sits at 9999; nested option sheets must be above it.
  return createPortal(
    <OverlayDepthContext.Provider value={1000}>
    <div className="sic-modal-backdrop" role="presentation" onClick={onClose}>
      <motion.div
        className="sic-modal sic-alert-glass"
        aria-label={t('signals.intel.alert.title')}
        role="dialog"
        aria-modal="true"
        initial={{ opacity: 0, scale: 0.95, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 16 }}
        transition={{ duration: 0.2 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row-between">
          <h3 className="sic-modal-title"><IconBell /> {t('signals.intel.alert.title')} · {symbol}</h3>
          <button type="button" className="sic-icon-btn" onClick={onClose} aria-label={t('signals.intel.actions.close')}><IconX /></button>
        </div>
        <p className="faint" style={{ fontSize: 11.5, marginTop: 4 }}>{t('signals.intel.alert.subtitle')}</p>
        <div className="stack" style={{ gap: 10, marginTop: 14 }}>
          <div>
            <div className="field-label">{t('signals.intel.alert.kind')}</div>
            <ModernSelect value={kind} onChange={(next) => { setKind(next); setErrorCode(null); }}
              options={kinds.map(([value, label]) => ({ value, label, iconNode: value === 'price' ? <span className="sic-currency-glyph">$</span> : value === 'smartMoney' ? <IconSmartMoney /> : value === 'volume' ? <IconActivity /> : value === 'whale' ? <IconWallet /> : <IconTrend /> }))}
              title={t('signals.intel.alert.kind')} ariaLabel={t('signals.intel.alert.kind')}
              testId="signal-alert-kind" sheetClassName="sic-glass-options" />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <div className="field-label">{t('signals.intel.alert.threshold')}</div>
              <ModernSelect value={condition} onChange={(next) => { setCondition(next); setErrorCode(null); }}
                options={['above', 'below'].map((value) => ({ value, label: t(`signals.intel.alert.${value}`), iconNode: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: value === 'below' ? 'rotate(180deg)' : undefined }}><path d="M12 19V5m-6 6 6-6 6 6"/></svg> }))}
                title={t('signals.intel.alert.threshold')} ariaLabel={t('signals.intel.alert.threshold')}
                testId="signal-alert-condition" sheetClassName="sic-glass-options" />
            </div>
            <div>
              <div className="field-label">{t('signals.intel.alert.value')}</div>
              <input aria-label={t('signals.intel.alert.value')} value={value} onChange={(e) => { setValue(e.target.value); setErrorCode(null); }} type="number" inputMode="decimal" className="input" placeholder={kind === 'price' ? '100' : '70'} style={{ width: '100%', minHeight: 44, background: 'var(--bg-panel-solid)', color: 'var(--text-1)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12, padding: '0 12px' }} />
            </div>
          </div>
          {distance && (
            <p className="sic-alert-hint" style={{ margin: 0, fontSize: 11, color: 'var(--text-2, rgba(255,255,255,0.62))' }}>
              {t('signals.intel.alert.now', { v: readNow(distance.metric) })}
              {' · '}
              {distance.reached
                ? t('signals.intel.alert.err.already')
                : t('signals.intel.alert.away', { v: distance.gapPct.toFixed(distance.gapPct < 10 ? 1 : 0) })}
            </p>
          )}
          {errorCode && (
            <p className="sic-alert-err" role="alert" style={{ margin: 0, fontSize: 11.5, color: 'var(--warn, #f5a623)' }}>
              {t(alertErrorKey(errorCode), { n: ALERT_MAX_ACTIVE })}
            </p>
          )}
          <SignalNotificationAccess symbol={symbol} />
          <button type="button" className="btn btn-primary sic-alert-create" style={{ minHeight: 46, borderRadius: 14 }} onClick={create}><IconBell />{t('signals.intel.alert.create')}</button>
          {alerts.length > 0 && (
            <div style={{ marginTop: 4 }}>
              <div className="field-label">{t('signals.intel.alert.active')}</div>
              <div className="stack" style={{ gap: 6, marginTop: 6 }}>
                {alerts.map((a) => {
                  /* A kind an older build no longer knows must not become a
                     raw i18n key on screen; fall back to the price row. */
                  const kind = ALERT_KINDS.includes(a.kind) ? a.kind : 'price';
                  /*
                   * TWO THINGS A RULE CAN SAY WITHOUT MOVING (2026-12-02):
                   *  · it can never fire — its threshold sits outside the range
                   *    the metric uses, which is exactly what a row saved
                   *    before the sheet validated anything can hold;
                   *  · it is N% away from the reading held right now, or the
                   *    reading already satisfies it.
                   * A rule that is neither gets no caption: an empty line is
                   * the honest one when there is nothing measured to say.
                   */
                  const lifeless = alertLifeless({ ...a, kind });
                  const gap = lifeless ? null : alertDistance(kind, a.condition, a.value, current);
                  const caption = lifeless
                    ? t(`signals.intel.alert.never.${lifeless === 'BELOW_ZERO' ? 'belowZero' : 'range'}`)
                    : gap
                      ? (gap.reached
                        ? t('signals.intel.alert.err.already')
                        : t('signals.intel.alert.away', { v: gap.gapPct.toFixed(gap.gapPct < 10 ? 1 : 0) }))
                      : '';
                  return (
                    <div key={a.id} className="row-between" style={{ padding: '7px 10px', borderRadius: 10, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                        <span style={{ fontSize: 11.5, fontWeight: 700 }}>
                          {t(`signals.intel.alert.cond.${kind}`, { v: a.value, op: t(a.condition === 'above' ? 'signals.intel.alert.above' : 'signals.intel.alert.below') })}
                          {' '}· {a.firedCount > 0 ? `${t('signals.intel.alert.fired')} ${a.firedCount}×` : ''}
                        </span>
                        {caption && (
                          <span
                            className={lifeless ? 'sic-alert-dead' : 'sic-alert-gap'}
                            style={{ fontSize: 10.5, color: lifeless ? 'var(--warn, #f5a623)' : 'var(--text-2, rgba(255,255,255,0.62))' }}
                          >
                            {caption}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="sic-btn"
                        style={{ minWidth: 34, padding: '2px 8px', fontSize: 11 }}
                        onClick={() => setAlerts(deleteAlert(a.id).filter((x) => String(x?.symbol || '').toUpperCase() === String(symbol).toUpperCase() && x?.active))}
                        aria-label={`remove ${kind} alert`}
                      >✕</button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          <p className="faint" style={{ fontSize: 10.5 }}>{t('signals.intel.alert.evaluate')}</p>
        </div>
      </motion.div>
    </div>
    </OverlayDepthContext.Provider>,
    document.body
  );
}

/*
 * ─── SHORT TAGS, BECAUSE A TAG IS NOT A SENTENCE ──────────────────────────
 * The reported overlap («کند شدن حرکت، RSI در ناحیه اشباع فروش، MACD نزولی،
 * نوار پایینی بولینگر … در هم فرو رفته‌اند») was a chip strip asked to hold
 * four full Persian sentences in the leftover width of a row.
 *
 * Two things had to change. The layout fix lives in styles/signals-early.css
 * (a real grid, two lines allowed). The LABELS had to get shorter — and they
 * are shortened where a label belongs: in the locale bundle, so every surface
 * that renders `signals.intel.early.*` (this card, the legacy evidence chips,
 * the alerts sheet) shows the short form instead of only this one. The fa
 * values now read «شتاب ۲۴س ↑», «RSI اشباع فروش», «کف بولینگر» — and the
 * words «صعودی/نزولی» that made a chip a sentence became the arrow the report
 * asked for, because in this component an arrow is what renders.
 *
 * Nothing is hardcoded here: hardcoded Persian in a localized page is exactly
 * what test/signals-probe.mjs and test/wiring.mjs fail the build over.
 */

const ARROW_UP = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 19V5" />
    <path d="m5.5 11.5 6.5-6.5 6.5 6.5" />
  </svg>
);
const ARROW_DOWN = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 5v14" />
    <path d="m5.5 12.5 6.5 6.5 6.5-6.5" />
  </svg>
);
const ARROW_WATCH = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 12h16" />
  </svg>
);

/** The confidence, as a ring — a bar under a row reads as a loading state. */
function ConfidenceRing({ value, tone }) {
  const pct = Math.max(0, Math.min(100, Number(value) || 0));
  const r = 19;
  const circumference = 2 * Math.PI * r;
  return (
    <span className="sie-conf-ring">
      <svg viewBox="0 0 46 46" aria-hidden="true">
        <circle className="sie-conf-track" cx="23" cy="23" r={r} />
        <circle
          className="sie-conf-arc"
          cx="23"
          cy="23"
          r={r}
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - pct / 100)}
          style={{ stroke: tone === 'up' ? 'var(--up)' : tone === 'down' ? 'var(--down)' : '#ffb300' }}
        />
      </svg>
      <span className="sie-conf-value mono">{pct}<small>%</small></span>
    </span>
  );
}

/*
 * ─── EARLY AI SIGNALS, REBUILT ────────────────────────────────────────────
 * One card per asset, two rows inside it: identity + direction arrow +
 * confidence ring, then a GRID of tags that is allowed to be two lines tall.
 * The direction arrow replaces the words «زودهنگام صعودی/نزولی» exactly as
 * asked, while the words stay on the element as its accessible name — so the
 * glyph is legible and the sentence is still spoken.
 *
 * The header (outside the hub, when this section is used standalone) carries a
 * live count, because «how many is it watching» was a question the old head had
 * no answer to.
 */
function EarlySection({ early, embedded = false }) {
  const { t } = useTranslation();
  /* A key the bundle has not been taught falls back to the key's own name,
     never to a raw dotted path in the middle of a chip. */
  const tag = (key) => {
    const full = t(`signals.intel.early.${key}`);
    return full === `signals.intel.early.${key}` ? key : full;
  };
  const toneOf = (direction) => (direction === 'earlyBullish' ? 'up' : direction === 'earlyBearish' ? 'down' : 'watch');
  const rows = early.slice(0, 8);

  return (
    <section className={`sie ${embedded ? 'sic-embedded-section' : ''}`}>
      {!embedded && (
        <div className="sie-head">
          <span className="sie-head-cap" aria-hidden="true"><IconSparkle /></span>
          <div className="sie-head-copy">
            <h3 className="sie-head-title">{t('signals.intel.early.title')}</h3>
            <p className="sie-head-sub">{t('signals.intel.early.subtitle')}</p>
          </div>
          {rows.length > 0 && (
            <span className="sie-head-count">{rows.length}</span>
          )}
        </div>
      )}

      {rows.length === 0 ? (
        <div className="sie-empty">{t('signals.intel.early.empty')}</div>
      ) : (
        <div className="sie-rows">
          {rows.map((e) => {
            const tone = toneOf(e.direction);
            const dirText = t(`signals.intel.early.direction.${e.direction}`);
            const flags = (e.flags ?? []).slice(0, 6);
            return (
              <article key={e.symbol} className={`sie-card sie-${tone}`}>
                <div className="sie-top">
                  <span className="sie-logo"><CoinLogo coin={e.coin} /></span>
                  <span className="sie-id">
                    <span className="sie-sym">{e.symbol}</span>
                    {e.coin?.name ? <span className="sie-name">{e.coin.name}</span> : null}
                  </span>
                  {/* The arrow IS the direction. The words live in the
                      accessible name and the tooltip — never only in colour. */}
                  <span
                    className={`sie-dir sie-${tone}`}
                    role="img"
                    aria-label={dirText}
                    title={dirText}
                  >
                    {tone === 'up' ? ARROW_UP : tone === 'down' ? ARROW_DOWN : ARROW_WATCH}
                  </span>
                  <span
                    className="sie-conf"
                    role="img"
                    aria-label={`${t('signals.intel.early.confidence')} ${e.confidence}%`}
                    title={`${t('signals.intel.early.confidence')} ${e.confidence}%`}
                  >
                    <ConfidenceRing value={e.confidence} tone={tone} />
                  </span>
                </div>
                {flags.length > 0 && (
                  <ul className="sie-flags">
                    {flags.map((f) => {
                      const warn = /rsi|bollinger|liquidityThin|maBearish|macdDown|marketSentimentDown|whaleOutflow|holderSpread|dexSell|momentumDecel/i
                        .test(String(f));
                      return (
                        <li key={f} className={`sie-flag${warn ? ' is-warn' : ''}`}>{tag(f)}</li>
                      );
                    })}
                  </ul>
                )}
              </article>
            );
          })}
        </div>
      )}

      <p className="sie-note">
        <span className="sie-note-glyph" aria-hidden="true"><IconSparkle /></span>
        <span>{t('signals.intel.early.note')}</span>
      </p>
    </section>
  );
}

function SmartMoneySection({ sm, embedded = false }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  if (!sm) {
    return (
      <section className={embedded ? 'sic-embedded-section' : ''}>
        {!embedded && <div className="sic-section-head"><span className="cap"><IconSmartMoney /></span><div className="title">{t('signals.intel.smartMoney.title')}</div></div>}
        <div className="sic-insufficient">{t('signals.intel.smartMoney.unavailable')}</div>
      </section>
    );
  }
  const m = sm.metrics || {};
  const verified = verifiedSignals(sm);
  const proxyRows = Array.isArray(sm.tokenActivity) ? sm.tokenActivity : [];
  return (
    <section className={embedded ? 'sic-embedded-section' : ''}>
      {!embedded && (
        <div className="sic-section-head">
          <span className="cap"><IconSmartMoney /></span>
          <div>
            <div className="title">{t('signals.intel.smartMoney.title')}</div>
            <div className="faint" style={{ fontSize: 10.5 }}>{t('signals.intel.smartMoney.subtitle')}</div>
          </div>
        </div>
      )}
      {sm.fromPulse && <div className="sic-sm-snapshot-note">{t('signals.intel.smartMoney.pulseSnapshot')}</div>}
      {!sm.fromPulse && (
        <div className="sic-sm-verified">
          <div className="sic-sm-verified-head"><strong>{t('sm.engine.consensus')}</strong>
            <button type="button" onClick={() => navigate('/smart-money?tab=intelligence')}>{t('sm.engine.open')} ↗</button></div>
          {!verified.rows.length && <p>{t('sm.engine.emptyTitle')}</p>}
          {verified.rows.slice(0, 4).map((r) => <button className="sic-sm-verified-token" type="button" key={`${r.chain}:${r.token}`}
            onClick={() => navigate(`/smart-money/token/${r.chain}/${r.token}`)}>
            <span>{r.symbol} · {r.chain}</span><b className={r.signal === 'ACCUMULATION' ? 'up' : 'down'}>
              {r.netFlowUsd >= 0 ? '+' : '−'}${fmtCompact(Math.abs(r.netFlowUsd))}</b>
            <small>{r.independentVotes} {t('sm.engine.groups')} · {r.confidence}/100</small>
          </button>)}
        </div>
      )}
      {!sm.fromPulse && <div className="sic-sm-proxy-title">{t('sm.engine.proxyLabel')}</div>}
      <div className="sic-history-grid">
        <div className="sic-stat"><div className="k">{t('signals.intel.smartMoney.whaleActivity')}</div><div className="v">{m.whaleActivity?.value ?? '—'}</div></div>
        <div className="sic-stat"><div className="k">{t('signals.intel.smartMoney.accumulation')}</div><div className="v up">{m.accumulation?.valueUsd != null ? `$${fmtCompact(m.accumulation.valueUsd)}` : '—'}</div></div>
        <div className="sic-stat"><div className="k">{t('signals.intel.smartMoney.distribution')}</div><div className="v down">{m.distribution?.valueUsd != null ? `$${fmtCompact(m.distribution.valueUsd)}` : '—'}</div></div>
        <div className="sic-stat"><div className="k">{t('signals.intel.smartMoney.netFlow')}</div><div className={`v ${(m.netFlow?.value ?? 0) >= 0 ? 'up' : 'down'}`}>{m.netFlow?.value != null ? `$${fmtCompact(m.netFlow.value)}` : '—'}</div></div>
      </div>
      <div className="faint" style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: 0.6, margin: '14px 0 8px' }}>{t('signals.intel.smartMoney.tokenTitle')}</div>
      <div className="sic-rows">
        {proxyRows.slice(0, 6).map((r, i) => (
          <div key={`${r.chainId ?? 'c'}:${r.symbol}:${i}`} className="sic-row">
            <div className="main">
              <div className="s">{r.symbol}</div>
              <div className="d">{t(`signals.intel.smartMoney.signal.${r.signal}`)}{r.netUsd != null ? ` · $${fmtCompact(Math.abs(r.netUsd))}` : ''}</div>
            </div>
            <div className="num">
              <div style={{ color: (r.netUsd ?? 0) >= 0 ? 'var(--up)' : 'var(--down)', fontWeight: 900 }}>{r.netUsd != null ? `${r.netUsd >= 0 ? '+' : '−'}${fmtCompact(Math.abs(r.netUsd))}` : '—'}</div>
              {r.events != null && <div className="lbl">{r.events} {sm.fromPulse ? t('signals.intel.smartMoney.votes') : 'tx'}</div>}
            </div>
          </div>
        ))}
      </div>
      <div className="sic-note">{sm.fromPulse ? t('signals.intel.smartMoney.note') : `${t('sm.engine.proxyNote')} ${t('signals.intel.smartMoney.note')}`}</div>
    </section>
  );
}

function MomentumSection({ cards, embedded = false }) {
  const { t } = useTranslation();
  const rows = (cards ?? []).filter((s) => s.status === 'READY').slice(0, 6);
  return (
    <section className={embedded ? 'sic-embedded-section' : ''}>
      {!embedded && (
        <div className="sic-section-head">
          <span className="cap"><IconTrend /></span>
          <div>
            <div className="title">{t('signals.intel.momentum.title')}</div>
            <div className="faint" style={{ fontSize: 10.5 }}>{t('signals.intel.momentum.subtitle')}</div>
          </div>
        </div>
      )}
      {rows.length === 0 ? (
        <div className="sic-insufficient">{t('signals.intel.momentum.empty')}</div>
      ) : (
        <div className="sic-rows">
          {rows.map((s) => (
            <div key={s.coin.id} className="sic-row">
              <CoinLogo coin={s.coin} />
              <div className="main">
                <div className="s">{s.coin.symbol}</div>
                <div className="d">{t(classKey(s.classification))} · {s.confidence}%</div>
              </div>
              <Sparkline data={(s.coin.sparkline ?? []).slice(-40)} up={(s.score ?? 0) >= 0} width={64} height={28} />
              <div className="num">
                <div style={{ color: s.score >= 0 ? 'var(--up)' : 'var(--down)', fontWeight: 900 }}>{s.score > 0 ? '+' : ''}{s.score}</div>
                <div className="lbl">{t('signals.intel.momentum.score')}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/* Live move of one ledger row against the CURRENT market price. The final
   `outcomePct` only exists after the horizon settles (up to 30 days later),
   so the «actual move» column used to print «—» for every living signal —
   reported as «no data at all». Pending rows now show the measured move
   since entry, live from the same price map the rest of the page reads. */
function liveMovePct(h, prices) {
  if (!h || h.settled) return null;
  const entry = Number(h.entryPrice);
  const now = Number(prices?.[h.coinId]);
  if (!Number.isFinite(entry) || entry <= 0 || !Number.isFinite(now) || now <= 0) return null;
  return Math.round(((now - entry) / entry) * 10000) / 100;
}

function HistorySection({ history, prices = {}, embedded = false }) {
  const { t } = useTranslation();
  /* The ledger lives in localStorage — only render rows that still look like
     rows; anything an older build wrote differently is skipped, not fatal. */
  const rows = [...(Array.isArray(history) ? history : [])]
    .filter((h) => h && typeof h === 'object' && h.symbol && Number.isFinite(Number(h.ts)))
    .reverse()
    .slice(0, 8);
  return (
    <section className={embedded ? 'sic-embedded-section' : ''}>
      {!embedded && (
        <div className="sic-section-head">
          <span className="cap"><IconClock /></span>
          <div>
            <div className="title">{t('signals.intel.history.title')}</div>
            <div className="faint" style={{ fontSize: 10.5 }}>{t('signals.intel.history.subtitle')}</div>
          </div>
        </div>
      )}
      {rows.length === 0 ? (
        <div className="sic-insufficient">{t('signals.intel.history.empty')}</div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="sic-table">
            <thead>
              <tr>
                {['symbol', 'time', 'entry', 'signal', 'confidence', 'result', 'move'].map((c) => <th key={c}>{t(`signals.intel.history.columns.${c}`)}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((h) => {
                /* Settled rows carry their final measured move; pending rows
                   show the LIVE move since entry (marked «so far»), so the
                   column is never blank while the market is moving. */
                const legacy = h.schemaVersion !== 2;
                const unavailable = h.evaluationStatus === 'unavailable';
                const lifecycle = legacy ? null : signalLifecycle(h);
                const verified = !legacy && h.settled && h.evaluationStatus === 'evaluated';
                const live = !legacy && !unavailable ? liveMovePct(h, prices) : null;
                const move = verified ? h.outcomePct : live;
                return (
                  <tr key={h.id}>
                    <td style={{ fontWeight: 800, color: 'var(--text-1)' }}>{h.symbol}</td>
                    <td>{new Date(h.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
                    <td>${fmtPrice(h.entryPrice)}</td>
                    <td>{t(classKey(h.classification))}{lifecycle && <small className="sic-ledger-validity" data-validity={lifecycle.state}>{t(`signals.quality.lifecycle.${lifecycle.state}`)}</small>}</td>
                    <td>{h.confidence}%</td>
                    <td className={`r ${verified && h.result === 'success' ? 'up' : verified && h.result === 'failed' ? 'down' : ''}`}>
                      {legacy ? t('signals.intel.history.result.legacy') : unavailable ? t('signals.intel.history.result.unavailable') : verified ? t(`signals.intel.history.result.${h.result}`) : `${t('signals.intel.history.result.pending')} ${t('signals.intel.history.pendingTime', { d: h.horizon })}`}
                    </td>
                    <td className={`r ${(move ?? 0) >= 0 ? 'up' : 'down'}`}>
                      {move != null ? (
                        <>
                          {move > 0 ? '+' : ''}{move}%
                          {!h.settled && <span className="sic-move-sofar">{t('signals.intel.history.soFar')}</span>}
                        </>
                      ) : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="faint sic-panel-note">{t('signals.intel.history.liveNote')} {t('signals.quality.validityHint')}</div>
        </div>
      )}
    </section>
  );
}

export function PortfolioCard({ impact: localImpact, embedded = false, context = {} }) {
  const text = useSignalRevisionText();
  const formId = useId();
  const [assetValue, setAssetValue] = useState('');
  const [otherValue, setOtherValue] = useState('');
  const [allocation, setAllocation] = useState(null);
  const [invalid, setInvalid] = useState(false);
  const simulated = allocation ? portfolioImpact({ ...context,
    positions: [{ coinId: context.coin?.id, qty: allocation.asset }, { coinId: '__scenario_cash__', qty: allocation.other }],
    priceMap: { [context.coin?.id]: 1, __scenario_cash__: 1 }
  }) : null;
  const impact = allocation ? simulated && { ...simulated, concentrationPct: null,
    notes: simulated.notes.filter((note) => note !== 'highConcentration') } : localImpact;
  const calculate = (event) => {
    event.preventDefault();
    const asset = Number(assetValue), other = Number(otherValue);
    const valid = context.coin?.id && assetValue.trim() !== '' && otherValue.trim() !== '' && Number.isFinite(asset) && Number.isFinite(other) && asset >= 0 && other >= 0 && Number.isFinite(asset + other) && asset + other > 0;
    setInvalid(!valid);
    if (valid) setAllocation({ asset, other });
  };
  const { t } = useTranslation();
  const tone = impact?.impact === 'HIGH' ? 'down' : impact?.impact === 'MEDIUM' ? 'warn' : 'up';
  return (
    <section className={embedded ? 'sic-embedded-section' : ''}>
      {!embedded && (
        <div className="sic-section-head">
          <span className="cap"><IconWallet /></span>
          <div className="title">{t('signals.intel.portfolio.title')}</div>
        </div>
      )}
      <p className="sic-note">{text('portfolioHint')}</p>
      <form className="sic-portfolio-form" onSubmit={calculate} noValidate>
        <label htmlFor={`${formId}-asset`}>{text('allocation')}<input id={`${formId}-asset`} type="number" min="0" step="any" inputMode="decimal" value={assetValue} onChange={(e) => setAssetValue(e.target.value)} required /></label>
        <label htmlFor={`${formId}-other`}>{text('other')}<input id={`${formId}-other`} type="number" min="0" step="any" inputMode="decimal" value={otherValue} onChange={(e) => setOtherValue(e.target.value)} required /></label>
        <div className="sic-focus-actions"><button type="submit" className="sic-btn primary" disabled={!context.coin?.id}>{text('simulate')}</button><button type="button" className="sic-btn" onClick={() => { setAllocation(null); setInvalid(false); setAssetValue(''); setOtherValue(''); }}>{text('reset')}</button></div>
      </form>
      {invalid && <p role="alert" className="sic-quality-warning">{text('invalid')}</p>}
      <p className="sic-note" role="status">{text(allocation ? 'simulation' : 'local')}</p>
      {impact?.unpricedCount > 0 && <p className="sic-quality-warning">{text('unpriced', { n: impact.unpricedCount })}</p>}
      {impact ? (
        <div data-testid="signal-portfolio-result">
          <p className="sic-note">{text('book')}: <b>${fmtCompact(impact.bookUsd)}</b></p>
          <div className="sic-history-grid">
            <div className="sic-stat"><div className="k">{t('signals.intel.portfolio.impact')}</div><div className={`v ${tone}`}>{impact.impact === 'UNKNOWN' ? t('signals.intel.card.insufficient') : t(`signals.intel.portfolio.${impact.impact.toLowerCase()}`)}</div></div>
            <div className="sic-stat"><div className="k">{t('signals.intel.portfolio.exposure')}</div><div className="v">{impact.exposurePct == null ? t('signals.intel.card.insufficient') : `${impact.exposurePct}%`}</div></div>
            <div className="sic-stat"><div className="k">{t('signals.intel.portfolio.concentration')}</div><div className="v">{impact.concentrationPct == null ? text('groupedHoldings') : `${impact.concentrationPct}%`}</div></div>
            <div className="sic-stat"><div className="k">{t('signals.intel.portfolio.position')}</div><div className="v">{t(`signals.intel.portfolio.${impact.hasPosition ? 'yes' : 'no'}`)}</div></div>
          </div>
          {/*
            * THE PRECISE PART: what this signal can actually cost, in the
            * reader's own book. Every figure is null when the input it needs
            * was not measured, and the block simply does not render then — an
            * em-dash row is worse than an absent one.
            */}
          {(impact.valueUsd != null || impact.riskUsd != null || impact.scenarioLossPct != null) && (
            <div className="sic-key-value-list sic-onchain-list">
              {impact.valueUsd != null && (
                <div><span>{t('signals.intel.portfolio.valueUsd')}</span><b className="mono">${fmtCompact(impact.valueUsd)}</b></div>
              )}
              {impact.riskUsd != null && (
                <div>
                  <span>{text(impact.scenarioLossUsd == null && impact.stopLossUsd == null ? 'volatilityRisk' : 'modeledLoss')}</span>
                  <b className="mono down">${fmtCompact(impact.riskUsd)}</b>
                </div>
              )}
              {impact.riskPctOfBook != null && (
                <div>
                  <span>{t('signals.intel.portfolio.riskOfBook')}</span>
                  <b className={`mono ${impact.riskPctOfBook >= 3 ? 'down' : ''}`}>{impact.riskPctOfBook}%</b>
                </div>
              )}
              {impact.scenarioLossPct != null && (
                <div>
                  <span>{t('signals.intel.portfolio.scenarioLoss')}</span>
                  <b className="mono down">−{impact.scenarioLossPct}%</b>
                </div>
              )}
              {impact.stopLossUsd != null && (
                <div>
                  <span>{t('signals.intel.portfolio.stopCost')}</span>
                  <b className="mono down">${fmtCompact(impact.stopLossUsd)}</b>
                </div>
              )}
              {impact.bookAfterRiskUsd != null && (
                <div>
                  <span>{t('signals.intel.portfolio.bookAfterRisk')}</span>
                  <b className="mono">${fmtCompact(impact.bookAfterRiskUsd)}</b>
                </div>
              )}
            </div>
          )}
          <div className="sic-note">
            {impact.notes.map((n) => t(`signals.intel.portfolio.notes.${n}`)).join(' ')}
          </div>
          {impact.riskUsd == null && <p className="sic-note">{text('missingRisk')}</p>}
          <p className="sic-note">{text('longRisk')}</p>
        </div>
      ) : (
        <div className="sic-insufficient">{text('emptyPortfolio')}</div>
      )}
      <a className="sic-btn" href="#/portfolio">{text('openPortfolio')}</a>
    </section>
  );
}

function StarIcon(props) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="m12 3 2.75 5.57 6.15.9-4.45 4.33 1.05 6.12L12 17.03l-5.5 2.89 1.05-6.12L3.1 9.47l6.15-.9L12 3Z" />
    </svg>
  );
}

function SolanaIcon(props) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="M6.2 5.5h12.3l-2.7 3H3.5l2.7-3Z" />
      <path d="M5.5 10.5h12.3l2.7 3H8.2l-2.7-3Z" />
      <path d="M6.2 15.5h12.3l-2.7 3H3.5l2.7-3Z" />
    </svg>
  );
}

function TokenPicker({ coin, options, value, onChange, coins }) {
  const { t } = useTranslation();
  const available = options.length ? options : (coin ? [{ id: coin.id, symbol: coin.symbol, name: coin.name, coin }] : []);
  const modernOptions = useMemo(() => {
    return available.map((option) => {
      const matched = (coins ?? []).find((c) => c.id === option.id) || option.coin || null;
      const iconCoin = matched || (coin && coin.id === option.id ? coin : null) || (option.symbol ? { symbol: option.symbol, name: option.name, image: matched?.image } : null);
      const price = matched?.price ?? option.price;
      const change = matched?.change24h ?? option.change24h;
      return {
        value: option.id,
        label: option.symbol,
        sublabel: option.name || matched?.name || '',
        coin: iconCoin,
        meta: price != null && Number.isFinite(price) ? `$${fmtPrice(price)}` : undefined,
        change: Number.isFinite(change) ? change : undefined,
      };
    });
  }, [available, coins, coin]);

  return (
    <div className="sic-token-avatar">
      <ModernSelect
        value={value}
        onChange={onChange}
        options={modernOptions}
        title={t('signals.intel.assetPicker.label')}
        placeholder={t('signals.intel.assetPicker.label')}
        searchable
        testId="signals-token-picker"
        ariaLabel={`${t('signals.intel.assetPicker.label')} · ${coin?.symbol || '—'}`}
        sheetClassName="sic-glass-options sic-token-options"
      />
      <span className="sic-token-switch" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4"/></svg></span>
    </div>
  );
}

export function SignalTrendChart({ series, coin, timeframe, intervalDays }) {
  const text = useSignalRevisionText();
  const { t } = useTranslation();
  const id = useId().replace(/:/g, '');
  const samples = toSeries(series);
  const values = signalChartSamples(samples);
  if (values.length < 2) return null;
  const min = Math.min(...samples), max = Math.max(...samples);
  const range = Math.max(max - min, Math.abs(max) * .002, 1e-9);
  const coords = values.map((value, i) => [12 + i / (values.length - 1) * 336, 16 + (1 - (value - min) / range) * 94]);
  const points = coords.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
  const first = values[0], last = values.at(-1), rising = last >= first;
  const change = (last - first) / first * 100;
  const color = rising ? '#4de4c1' : '#ff689d';
  const endpoint = coords.at(-1);
  return <div className="sic-trend-chart sic-trend-modern" aria-label={t('signals.intel.trendTitle', { symbol: coin?.symbol || '—' })}>
    <div className="sic-trend-head">
      <div><span className="sic-trend-title">{t('signals.intel.trendTitle', { symbol: coin?.symbol || '—' })}</span><small>{timeframe && intervalDays ? text('period', { days: timeframe, observed: ((samples.length - 1) * intervalDays).toFixed(1), samples: samples.length }) : t('signals.visual.chartSamples', { n: values.length })}</small></div>
      <b className={`sic-trend-change ${rising ? 'up' : 'down'}`}><svg className={`sic-trend-arrow ${rising ? 'up' : 'down'}`} width="8" height="8" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true">{rising ? <path d="M5 0 10 9H0z"/> : <path d="M5 10 0 1h10z"/>}</svg>{rising ? '+' : ''}{change.toFixed(2)}%</b>
    </div>
    <svg className="sic-trend-plot" viewBox="0 0 360 132" aria-hidden="true" preserveAspectRatio="none">
      <defs><linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1"><stop stopColor={color} stopOpacity=".23"/><stop offset="1" stopColor={color} stopOpacity="0"/></linearGradient></defs>
      {[38, 96].map((y) => <line key={y} x1="0" y1={y} x2="360" y2={y} className="sic-trend-grid"/>)}
      <polyline points={`12,132 ${points} 348,132`} fill={`url(#${id}-fill)`} stroke="none"/>
      <polyline points={points} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
      <circle cx={endpoint[0]} cy={endpoint[1]} r="3" fill={color}/>
    </svg>
    <div className="sic-trend-range"><span>${fmtPrice(min)}</span><span>${fmtPrice(max)}</span></div>
  </div>;
}

export function SelectedSignalCard({ coin, signal, analysis, series, now, scanning, watched, whyLoading, onWhy, onWatch, onAlert, tokenPicker, onRetry, timeframe = 7, intervalDays = 1 }) {
  const text = useSignalRevisionText();
  const range = analysis ? projectRange(analysis, timeframe) : null;
  const hasLevels = Number.isFinite(signal?.target) && Number.isFinite(signal?.stop);
  const { t } = useTranslation();
  const ready = signal?.status === 'READY';
  const risk = String(signal?.risk || 'medium').toLowerCase();

  if (!coin) return <div className="sic-insufficient sic-token-empty">{tokenPicker}{t('signals.intel.card.insufficientBody')}</div>;

  return (
    <section className="sic-card sic-focus-card" data-testid="selected-signal-card" aria-live="polite">
            <div className="sic-focus-head">
              <div className="sic-focus-asset">
                {tokenPicker}
                <div>
                  <div className="sic-focus-symbol"><b>{coin.symbol}</b></div>
                  <span className="sic-focus-name">{coin.name}</span>
                </div>
              </div>
              <div className="sic-focus-price">
                <b>${fmtPrice(coin.price)}</b>
              </div>
            </div>

      {scanning && !analysis ? (
        <div className="sic-focus-loading">
          <motion.span className="sic-spinner" animate={{ rotate: 360 }} transition={{ duration: 1.05, repeat: Infinity, ease: 'linear' }} />
          <span>{t('signals.analyzing')}</span>
        </div>
      ) : !analysis ? (
        <div className="sic-analysis-empty" role="status" data-testid="signal-analysis-unavailable">
          <IconActivity />
          <strong>{t('signals.intel.card.insufficient')}</strong>
          <p>{t('signals.intel.card.insufficientBody')}</p>
          <button type="button" className="sic-btn" onClick={onRetry}>{t('common.refresh')}</button>
        </div>
      ) : (
        <AnimatePresence mode="wait">
          <motion.div key={coin.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }}>
            <SignalTrendChart series={signalWindow(series, timeframe, intervalDays)} coin={coin} timeframe={timeframe} intervalDays={intervalDays} />
            <p className="sic-note">{text('window')}</p>

            {ready && <SignalDecisionSummary signal={signal} now={now} />}
            <div className="sic-focus-overview">
              <div className="sic-gauge-panel"><p className="faint">{t('signals.finish.technicalOnly')}</p><Gauge score={analysis.score} label={analysis.label} confidence={analysis.confidence} showConfidence={false} /></div>
              {ready ? (
                <div className="sic-focus-metrics">
                  <MetricTile
                    k={t('signals.intel.card.risk')}
                    v={t(`signals.intel.riskLabel.${risk}`)}
                    tone={risk === 'high' ? 'down' : risk === 'low' ? 'up' : 'warn'}
                  />
                  <MetricTile k={t('signals.intel.card.timeframe')} v={t('signals.intel.card.timeframeLabel', { d: signal.timeframe })} />
                  {/*
                    * THE SIGN COMES FROM THE CALL, NOT FROM THE TEMPLATE.
                    * Both tiles used to hardcode one direction (`+target`,
                    * `-stop`), so a SELL or a HIGH_RISK call read «+1.2%» for
                    * a target it measured downward — a level that pointed the
                    * opposite way from its own sign. `tradeDirection` is the
                    * direction the engine actually used.
                    */}
                  <MetricTile
                    k={hasLevels ? t('signals.intel.card.target') : text('rangeHigh')}
                    v={!hasLevels ? (range ? `$${fmtPrice(range.high)}` : t('signals.intel.card.insufficient')) : signal.targetPct != null ? `${signal.tradeDirection === 'down' ? '−' : '+'}${signal.targetPct}%` : '—'}
                    tone={signal.tradeDirection === 'down' ? 'down' : 'up'}
                  />
                  <MetricTile
                    k={hasLevels ? t('signals.intel.card.stop') : text('rangeLow')}
                    v={!hasLevels ? (range ? `$${fmtPrice(range.low)}` : t('signals.intel.card.insufficient')) : signal.stopPct != null ? `${signal.tradeDirection === 'down' ? '+' : '−'}${signal.stopPct}%` : '—'}
                    tone={signal.tradeDirection === 'down' ? 'up' : 'down'}
                  />
                </div>
              ) : (
                <div className="sic-insufficient">
                  <strong>{t('signals.intel.card.insufficient')}</strong>
                  <span>{t('signals.intel.card.insufficientBody')}</span>
                </div>
              )}
            </div>

            {ready && !hasLevels && <p className="sic-note" role="note">{text('noLevels')}</p>}
            {ready && <details className="sic-data-details"><summary>{t('signals.quality.title')}</summary><SignalQualityPanel signal={signal} now={now} /></details>}

            <div className="sic-focus-actions">
              <button type="button" className="sic-btn primary sic-why-cta" aria-busy={Boolean(whyLoading)} disabled={!ready || whyLoading} onClick={() => onWhy(signal)}>
                <IconSparkle />
                <span>{whyLoading ? t('signals.intel.why.loading') : t('signals.intel.card.why')}</span>
              </button>
              <button type="button" className={`sic-icon-btn ${watched ? 'active' : ''}`} disabled={!ready} onClick={() => onWatch(signal)} title={t(watched ? 'signals.intel.actions.watched' : 'signals.intel.actions.watch')} aria-label={t(watched ? 'signals.intel.actions.watched' : 'signals.intel.actions.watch')}>
                <StarIcon />
              </button>
              <button type="button" className="sic-icon-btn" disabled={!ready} onClick={() => onAlert(signal)} title={t('signals.intel.actions.alert')} aria-label={t('signals.intel.actions.alert')}>
                <IconBell />
              </button>
            </div>
          </motion.div>
        </AnimatePresence>
      )}
    </section>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
 * TOKEN BEHAVIOUR ROWS — «رفتارشناسی توکن»
 * The measured structure of the move, rendered as rows inside the existing
 * breakdown lab. Deliberately NOT a new section, tab, button or card: it is a
 * handful of <div className="sic-row"> lines in the place the reader already
 * opens to ask «why». Every row is behind a truthy guard, so a token whose
 * series was too short simply shows fewer rows — never a zero, never a dash
 * pretending to be a measurement.
 * ──────────────────────────────────────────────────────────────────────────── */
function behaviorRows(behavior, t, tapeEdge = null, consensus = null, acceleration = null) {
  if (!behavior) return [];
  const rows = [];
  const push = (key, label, value, tone = '') => {
    if (value == null || value === '') return;
    rows.push({ key, label, value, tone });
  };
  const b = behavior.breadth;
  if (b && b.breadth != null) {
    const pct = Math.round(b.breadth * 100);
    push('participation', t('signals.intel.behavior.participation'),
      `${pct}% · ${b.steps}`, pct >= 62 ? 'up' : pct <= 40 ? 'down' : '');
  }
  if (b && b.spikeShare != null) {
    const spike = Math.round(b.spikeShare * 100);
    push('spike', t('signals.intel.behavior.spikeShare'), `${spike}%`, spike >= 45 ? 'down' : '');
  }
  if (behavior.pressure && behavior.pressure.score != null) {
    const p = behavior.pressure.score;
    push('pressure', t('signals.intel.behavior.pressure'),
      `${p > 0 ? '+' : ''}${Math.round(p)}`, p >= 20 ? 'up' : p <= -20 ? 'down' : '');
  }
  if (behavior.relative && behavior.relative.diffPct != null) {
    const d = behavior.relative.diffPct;
    push('relative', t('signals.intel.behavior.relative'),
      `${d > 0 ? '+' : ''}${d.toFixed(1)}pp`, d >= 3 ? 'up' : d <= -3 ? 'down' : '');
  }
  if (behavior.volume && behavior.volume.label && behavior.volume.label !== 'unclear') {
    push('volume', t('signals.intel.behavior.volume'),
      t(`signals.intel.behavior.vol.${behavior.volume.label}`),
      behavior.volume.label === 'accumulating' ? 'up' : behavior.volume.label === 'distributing' ? 'down' : '');
  }
  if (behavior.anomaly && behavior.anomaly.sigma != null) {
    push('sigma', t('signals.intel.behavior.anomaly'),
      `${behavior.anomaly.sigma > 0 ? '+' : ''}${behavior.anomaly.sigma.toFixed(1)}σ`,
      Math.abs(behavior.anomaly.sigma) >= 2 ? 'warn' : '');
  }
  if (behavior.pattern && behavior.pattern.repeat) {
    push('repeat', t('signals.intel.behavior.pattern'), t('signals.intel.behavior.patternSeen', { n: behavior.pattern.seenStepsAgo }), 'warn');
  }
  /*
   * HAS THE TAPE ACTUALLY MATTERED? The rows above describe what the tape is
   * doing; a row here says whether the same rule historically did better when
   * the tape looked that way (`behaviorEdge` in src/lib/backtest.js). It is
   * EVIDENCE for the argument the panel already makes, not a new claim: it is
   * printed only when one of the two buckets has enough occurrences to be
   * measurable, and it is stated against that bucket's own base rate so a
   * drifting market cannot flatter it.
   *
   * Cost: zero. `analyze()` already computed it from the series in hand, so
   * this reads one field of an object the page already had — no request, no
   * timer, no second pass over the prices.
   */
  if (tapeEdge && tapeEdge.broad) {
    push('edge-broad', t('signals.intel.behavior.edgeWhen', { kind: t('signals.intel.behavior.edgeBroad') }),
      `${tapeEdge.broad.edge >= 0 ? '+' : ''}${tapeEdge.broad.edge}pp · n=${tapeEdge.broad.n}`,
      tapeEdge.broad.edge >= 0 ? 'up' : 'down');
  } else if (tapeEdge && tapeEdge.spiky) {
    push('edge-spiky', t('signals.intel.behavior.edgeWhen', { kind: t('signals.intel.behavior.edgeSpiky') }),
      `${tapeEdge.spiky.edge >= 0 ? '+' : ''}${tapeEdge.spiky.edge}pp · n=${tapeEdge.spiky.n}`,
      tapeEdge.spiky.edge >= 0 ? 'up' : 'down');
  }
  /*
   * «چند منبع مستقل همین را می‌گویند؟» — the four-plane reconciliation, shown
   * as one more row in the SAME list. It is the answer to «آیا سیگنال دقیق
   * است؟»: a number plus WHICH planes agree, and, when they do not, which two
   * are fighting. Nothing is rendered for a plane that was not measured.
   */
  if (consensus && consensus.measured >= 2) {
    const agreeing = (consensus.bias === 'up'
      ? consensus.signals.filter((x) => x.dir > 0)
      : consensus.signals.filter((x) => x.dir < 0)).map((x) => t(`signals.consensus.plane.${x.plane}`));
    const fighting = consensus.conflict
      ? consensus.conflict[consensus.bias === 'down' ? 'up' : 'down'].map((p) => t(`signals.consensus.plane.${p}`))
      : [];
    if (consensus.bias !== 'flat' && agreeing.length >= 2) {
      push('consensus', t('signals.consensus.title'), `${agreeing.join(' · ')}${fighting.length ? ` ⚔ ${fighting.join(' · ')}` : ''}`,
        fighting.length ? 'warn' : consensus.bias === 'up' ? 'up' : 'down');
    } else if (consensus.conflict) {
      push('consensus', t('signals.consensus.title'),
        t('signals.consensus.split', { a: consensus.conflict.up.map((p) => t(`signals.consensus.plane.${p}`)).join(' · '), b: consensus.conflict.down.map((p) => t(`signals.consensus.plane.${p}`)).join(' · ') }),
        'warn');
    }
  }
  /*
   * «شتاب سیگنال» — same list, one more row, and only when there is a real
   * delta to report (a single sample is not an acceleration). The arrow is the
   * direction of the MOVE of the score, not of the score itself: «the case is
   * being built» and «the case is bullish» are different statements and the
   * wording says which one this is.
   */
  if (acceleration && acceleration.state !== 'new' && acceleration.delta != null) {
    const stateKey = acceleration.state;
    const tone = stateKey === 'reversing' ? 'warn' : stateKey === 'fading' ? 'down' : stateKey === 'accelerating' ? 'up' : '';
    push('accel', t('signals.accel.title'),
      `${t(`signals.accel.state.${stateKey}`)} ${acceleration.delta > 0 ? '+' : ''}${acceleration.delta}`, tone);
  }
  return rows;
}

/*
 * ─── «کپی تراکنش» INSIDE THE PANEL THAT ALREADY EXISTS ──────────────────────
 * The plan this renders comes from `planCopyTrade`, built from the SAME read
 * the card was scored with. What is shown is the read and its gates — never an
 * instruction:
 *
 *   · the side and the conviction the evidence earned (or the gate that blocks
 *     it, named);
 *   · the size, the stop and the dollar risk, but ONLY from a measured
 *     volatility and a real position size — otherwise the row is not rendered
 *     at all rather than printed as «—» three times;
 *   · the provenance note, because a plan built on the unqualified tape must
 *     read differently from one built on verified wallets.
 *
 * No button: the copy-trade action already lives on the smart-money surfaces,
 * and the user asked for no new controls. This is the explanation the engine
 * owes for that action.
 */
function CopyTradeRead({ plan }) {
  const { t } = useTranslation();
  if (!plan) return null;
  const label = planLabel(plan);
  const tone = label.tone === 'warn' ? 'down' : label.tone === 'up' ? 'up' : '';
  const side = plan.action === 'BUY' ? t('sm.buying') : plan.action === 'SELL' ? t('sm.selling') : null;
  const s = plan.sizing || {};
  return (
    <div className="sic-copyread" data-testid="sic-copy-read">
      <div className="sic-copyread-head">
        <span className="sic-copyread-title">{t('signals.copyTrade.title')}</span>
        <b className={`sic-copyread-state ${tone}`}>{t(label.key)}</b>
      </div>
      {side && (
        <div className="sic-key-value-list sic-onchain-list">
          <div>
            <span>{t('signals.copyTrade.side')}</span>
            <b className={`mono ${plan.action === 'BUY' ? 'up' : 'down'}`}>{side}</b>
          </div>
          <div>
            <span>{t('signals.copyTrade.conviction')}</span>
            <b className="mono">{plan.conviction}/100</b>
          </div>
          <div>
            <span>{t('signals.copyTrade.gates')}</span>
            <b className="mono">
              {plan.gates.filter((g) => g.pass === true).length}/{plan.gates.length}
            </b>
          </div>
        </div>
      )}
      {!side && plan.failed.length > 0 && (
        <p className="sic-copyread-note">
          {t('signals.copyTrade.blockedBy', { gates: plan.failed.map((g) => t(`signals.copyTrade.gate.${g}`)).join(' · ') })}
        </p>
      )}
      {!side && plan.read?.conflict && (
        <p className="sic-copyread-note">{t('signals.copyTrade.conflictNote')}</p>
      )}
      {s.plannedUsd != null && s.stopPct != null && (
        <div className="sic-key-value-list sic-onchain-list">
          <div>
            <span>{t('signals.copyTrade.size')}</span>
            <b className="mono">${Math.round(s.plannedUsd).toLocaleString()}</b>
          </div>
          <div>
            <span>{t('signals.copyTrade.stopTarget')}</span>
            <b className="mono">-{s.stopPct}% / +{s.targetPct}%</b>
          </div>
          <div>
            <span>{t('signals.copyTrade.riskUsd')}</span>
            <b className="mono down">${Math.round(s.riskUsd).toLocaleString()}</b>
          </div>
          {s.riskPctOfBook != null && (
            <div>
              <span>{t('signals.copyTrade.riskOfBook')}</span>
              <b className="mono">{s.riskPctOfBook}%</b>
            </div>
          )}
        </div>
      )}
      <div className="faint sic-panel-note">
        {t(`copyTrade.provenance.${READ_BASIS_LABEL[plan.read?.basis] || 'unqualifiedTape'}`)}
        {' · '}
        {t('copyTrade.note')}
      </div>
    </div>
  );
}

function SignalBreakdown({
  analysis,
  activeHorizons,
  layerRows,
  perpForCoin,
  scenarios,
  horizon,
  invalidation,
  backtestInfo,
  tapeEdge,
  consensus,
  acceleration,
  hasOnchain,
  onchainRows,
  behavior,
  copyTradePlan
}) {
  const { t } = useTranslation();
  if (!analysis) return <div className="sic-insufficient">{t('signals.intel.card.insufficient')}</div>;

  const behaviorRead = behaviorRows(behavior, t, tapeEdge, consensus, acceleration);

  return (
    <div className="sic-breakdown">
      <HorizonStrip horizons={activeHorizons} />

      {behaviorRead.length > 0 && (
        <SignalSection
          id="behavior"
          title={t('signals.intel.behavior.title')}
          summary={behavior?.direction === 'up'
            ? t('signals.intel.behavior.biasUp')
            : behavior?.direction === 'down'
              ? t('signals.intel.behavior.biasDown')
              : t('signals.intel.behavior.biasFlat')}
        >
          <div className="sic-key-value-list sic-onchain-list">
            {behaviorRead.map((row) => (
              <div key={row.key}>
                <span>{row.label}</span>
                <b className={`mono ${row.tone || ''}`}>{row.value}</b>
              </div>
            ))}
          </div>
          <div className="faint sic-panel-note">{t('signals.intel.behavior.note')}</div>
        </SignalSection>
      )}

      {layerRows.length > 0 && (
        <SignalSection
          id="layers"
          title={t('signals.layerTitle')}
          summary={t('signals.acc.layersSummary', { n: layerRows.length })}
        >
          {layerRows.map((layer) => (
            <LayerBar key={layer.key} label={t(`verdict.layerName.${layer.key}`)} score={layer.score} weight={layer.weight} />
          ))}
        </SignalSection>
      )}

      {perpForCoin && perpForCoin.avgFundingApr != null && (
        <SignalSection
          id="derivatives"
          title={t('signals.derivatives.title')}
          summary={`${perpForCoin.avgFundingApr > 0 ? '+' : ''}${Math.round(perpForCoin.avgFundingApr)}%`}
        >
          <div className="sic-pair-grid">
            <div>
              <div className="faint sic-mini-label">{t('signals.derivatives.funding')}</div>
              <div className={`mono sic-mini-value ${perpForCoin.avgFundingApr >= 0 ? 'up' : 'down'}`}>
                {perpForCoin.avgFundingApr > 0 ? '+' : ''}{Math.round(perpForCoin.avgFundingApr)}%
              </div>
            </div>
            {perpForCoin.openInterestUsd != null && (
              <div className="sic-align-end">
                <div className="faint sic-mini-label">{t('signals.derivatives.openInterest')}</div>
                <div className="mono sic-mini-value">${fmtCompact(perpForCoin.openInterestUsd)}</div>
              </div>
            )}
          </div>
        </SignalSection>
      )}

      {scenarios && scenarios.samples >= 20 && (
        <SignalSection
          id="scenarios"
          title={t('signals.scenarios.title')}
          summary={`↑ ${scenarios.pctUp ?? scenarios.up}% · ↓ ${scenarios.pctDown ?? scenarios.down}%`}
        >
          <div className="sic-scenario-track">
            <motion.i initial={{ width: 0 }} animate={{ width: `${scenarios.pctUp ?? scenarios.up}%` }} transition={{ duration: 0.7 }} className="up" />
            <motion.i initial={{ width: 0 }} animate={{ width: `${scenarios.pctNeutral ?? scenarios.neutral}%` }} transition={{ duration: 0.7 }} className="neutral" />
            <motion.i initial={{ width: 0 }} animate={{ width: `${scenarios.pctDown ?? scenarios.down}%` }} transition={{ duration: 0.7 }} className="down" />
          </div>
          <div className="sic-scenario-legend">
            <span className="up">↑ {scenarios.pctUp ?? scenarios.up}% {t('signals.scenarios.bullish')}</span>
            <span className="faint">{scenarios.pctNeutral ?? scenarios.neutral}% {t('signals.scenarios.neutral')}</span>
            <span className="down">↓ {scenarios.pctDown ?? scenarios.down}% {t('signals.scenarios.bearish')}</span>
          </div>
          {/*
            * WHAT CONDITIONING BOUGHT — or didn't. The conditional frequency and
            * the unconditional one are printed side by side, plus the LOSS if
            * the adverse half happens. A probability without its cost is a
            * number that invites a bad decision; this pair is the whole point
            * of the block.
            */}
          {scenarios.edgeUp != null && (
            <div className="sic-key-value-list sic-onchain-list">
              <div>
                <span>{t('signals.scenarios.vsBase')}</span>
                <b className="mono">
                  <span className={scenarios.edgeUp >= 0 ? 'up' : 'down'}>{scenarios.edgeUp >= 0 ? '+' : ''}{scenarios.edgeUp}pp</span>
                  {' / '}
                  <span className={scenarios.edgeDown >= 0 ? 'up' : 'down'}>{scenarios.edgeDown >= 0 ? '+' : ''}{scenarios.edgeDown}pp</span>
                </b>
              </div>
              {scenarios.lossPct != null && (
                <div>
                  <span>{t('signals.scenarios.costIfWrong', { d: horizon.days })}</span>
                  <b className="mono down">{scenarios.lossPct}%</b>
                </div>
              )}
              {scenarios.gainPct != null && (
                <div>
                  <span>{t('signals.scenarios.gainIfRight')}</span>
                  <b className="mono up">+{scenarios.gainPct}%</b>
                </div>
              )}
            </div>
          )}
          <div className="faint sic-panel-note">
            {t(scenarios.note === 'conditionalFrequency' ? 'signals.scenarios.conditioned' : 'signals.scenarios.hint', {
              n: scenarios.samples,
              d: horizon.days,
              e: scenarios.effectiveN ?? scenarios.samples
            })}
          </div>
        </SignalSection>
      )}

      {invalidation && (
        <SignalSection id="invalidation" title={t('signals.invalidation')} summary={`$${fmtPrice(invalidation.price)}`}>
          <div className="row-between">
            <div>
              <div className="faint sic-mini-label">{t('signals.invalidation')}</div>
              <div className="mono down sic-mini-value">${fmtPrice(invalidation.price)}</div>
            </div>
            <div className="sic-align-end">
              <div className="faint sic-mini-label">{t(invalidation.direction === 'down' ? 'signals.invalidationAbove' : 'signals.invalidationBelow')}</div>
              <div className="mono sic-mini-value">{invalidation.direction === 'down' ? '+' : '-'}{fmtPct(invalidation.pctBelow)}</div>
            </div>
          </div>
        </SignalSection>
      )}

      {backtestInfo && (
        <SignalSection
          id="backtest"
          title={t('signals.backtestHistory')}
          summary={`${Math.round(backtestInfo.rate)}% · n=${backtestInfo.samples}`}
        >
          <div className="sic-triple-grid">
            <div><b className="mono up">{Math.round(backtestInfo.rate)}%</b><span>{t('signals.backtestHitRate')}</span></div>
            <div><b className={`mono ${backtestInfo.edge >= 0 ? 'up' : 'down'}`}>{backtestInfo.edge >= 0 ? '+' : ''}{Math.round(backtestInfo.edge)}pp</b><span>{t('signals.backtestEdge')}</span></div>
            <div><b className="mono">{backtestInfo.samples}</b><span>{t('signals.backtestSamples')}</span></div>
          </div>
          <div className="faint sic-panel-note">{t('signals.backtestHint', { base: Math.round(backtestInfo.base) })}</div>
          {/*
            * The same replay, split by the SHAPE OF THE TAPE at the moment the
            * rule fired. This is the historical answer to the question the
            * behaviour read raises («a broad move is worth more than a spike»),
            * inside the panel that already exists — no new section, no new
            * control. Buckets with too few occurrences are not rendered at
            * all: `behaviorEdge` refuses to report them, and an unmeasurable
            * claim is worse than an empty space.
            */}
          {tapeEdge && (tapeEdge.broad || tapeEdge.spiky) && (
            <div className="sic-tape-edge">
              <div className="faint sic-mini-label">{t('signals.behaviorEdge.title')}</div>
              <div className="sic-key-value-list sic-onchain-list">
                {tapeEdge.broad && (
                  <div>
                    <span>{t('signals.behaviorEdge.broad')}</span>
                    <b className={`mono ${tapeEdge.broad.edge >= 0 ? 'up' : 'down'}`}>
                      {tapeEdge.broad.edge >= 0 ? '+' : ''}{tapeEdge.broad.edge}pp
                      <small> · {t('signals.behaviorEdge.hits', { n: tapeEdge.broad.n, rate: Math.round(tapeEdge.broad.rate) })}</small>
                    </b>
                  </div>
                )}
                {tapeEdge.spiky && (
                  <div>
                    <span>{t('signals.behaviorEdge.spiky')}</span>
                    <b className={`mono ${tapeEdge.spiky.edge >= 0 ? 'up' : 'down'}`}>
                      {tapeEdge.spiky.edge >= 0 ? '+' : ''}{tapeEdge.spiky.edge}pp
                      <small> · {t('signals.behaviorEdge.hits', { n: tapeEdge.spiky.n, rate: Math.round(tapeEdge.spiky.rate) })}</small>
                    </b>
                  </div>
                )}
              </div>
              <div className="faint sic-panel-note">{t('signals.behaviorEdge.note')}</div>
            </div>
          )}
        </SignalSection>
      )}

      {hasOnchain && (
        <SignalSection
          id="onchain"
          title={t('signals.onchain.title')}
          summary={t('signals.acc.onchainSummary', { n: onchainRows.length })}
        >
          <OnchainRowList rows={onchainRows} />
          <div className="faint sic-panel-note">{t('signals.onchain.measuredNote')}</div>
          {copyTradePlan && <CopyTradeRead plan={copyTradePlan} />}
        </SignalSection>
      )}

      <SignalSection id="indicators" title={t('signals.acc.indicators')} summary={t('signals.acc.indicatorsSummary', { n: analysis.signals.length })}>
        {analysis.signals.map((signal) => <IndicatorBar key={signal.key} signal={signal} />)}
        <div className="sic-indicator-grid">
          {analysis.indicators.rsi != null && <div className="sic-data-cell"><span>RSI (14)</span><b className="mono">{analysis.indicators.rsi.toFixed(1)}</b></div>}
          {analysis.indicators.volatility != null && <div className="sic-data-cell"><span>{t('signals.volatility')}</span><b className="mono">{analysis.indicators.volatility.toFixed(0)}%</b></div>}
          {analysis.indicators.support != null && <div className="sic-data-cell"><span>{t('signals.support')}</span><b className="mono up">${fmtPrice(analysis.indicators.support)}</b></div>}
          {analysis.indicators.resistance != null && <div className="sic-data-cell"><span>{t('signals.resistance')}</span><b className="mono down">${fmtPrice(analysis.indicators.resistance)}</b></div>}
        </div>
      </SignalSection>
    </div>
  );
}

function AiAnalysisPanel({ outlook, aiLoading, aiError, horizon, setHorizon, onRefreshAi }) {
  const { t } = useTranslation();
  /*
   * The outlook arrives from a MODEL through a proxy — `getOutlook` spreads
   * the server JSON straight into state. Headline/summary rendered as React
   * children must be strings (an object child is an instant crash), and
   * drivers/risks must be arrays before `.map` exists.
   */
  const headline = typeof outlook?.headline === 'string' ? outlook.headline : '';
  const summary = typeof outlook?.summary === 'string' ? outlook.summary : '';
  const drivers = Array.isArray(outlook?.drivers) ? outlook.drivers.filter((d) => typeof d === 'string' && d.trim()) : [];
  const risks = Array.isArray(outlook?.risks) ? outlook.risks.filter((r) => typeof r === 'string' && r.trim()) : [];
  const bias = ['bullish', 'bearish', 'neutral'].includes(outlook?.bias) ? outlook.bias : 'neutral';
  const range = outlook?.range && Number.isFinite(Number(outlook.range.low)) && Number.isFinite(Number(outlook.range.high))
    ? outlook.range
    : null;
  const providerLabel = outlook?.providerName || outlook?.provider || null;
  return (
    <div className="sic-ai-panel">
      <div className="sic-ai-panel-head">
        <span>
          {outlook?.source === 'local'
            ? t('signals.outlookLocal')
            : outlook?.source === 'rules'
              ? t('signals.outlookRules')
              : t('signals.aiOutlook')}
        </span>
        <div className="sic-ai-head-right">
          {outlook && <span className={`sic-bias ${bias}`}>{t(`signals.bias.${bias}`)} · {Number(outlook.confidence) || 0}%</span>}
          {onRefreshAi && (
            <button
              type="button"
              className={`sic-ai-refresh${aiLoading ? ' is-loading' : ''}`}
              onClick={onRefreshAi}
              disabled={aiLoading}
              aria-busy={aiLoading}
              aria-label={t('common.refresh')}
              title={t('common.refresh')}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                <polyline points="21 3 21 9 15 9" />
              </svg>
            </button>
          )}
        </div>
      </div>
      {aiLoading && (
        <div className="stack sic-ai-loading">
          {[92, 78, 60].map((width) => <motion.div key={width} className="skel" style={{ height: 11, width: `${width}%`, borderRadius: 8 }} animate={{ opacity: [0.4, 0.9, 0.4] }} transition={{ duration: 1.4, repeat: Infinity }} />)}
          <span className="faint">{t('signals.aiThinking')}</span>
        </div>
      )}
      {aiError && <p className="notice">{t('signals.aiUnavailable')}</p>}
      {!aiLoading && !aiError && !outlook && <div className="sic-insufficient">{t('signals.aiUnavailable')}</div>}

      {outlook && !aiLoading && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
          <h3 className="sic-ai-headline">{headline}</h3>
          <p className="sic-ai-summary">{summary}</p>
          {range && (
            <InfoBox title={t('signals.projectionTitle')} tone="info" id="sig-proj-box">
              <div className="sic-projection-row">
                <span>{t('signals.aiRange', { d: range.horizonDays })}</span>
                <b className="mono">${fmtPrice(range.low)} – ${fmtPrice(range.high)}</b>
              </div>
            </InfoBox>
          )}
          {drivers.length > 0 && (
            <div className="sic-ai-list">
              <div className="field-label">{t('signals.drivers')}</div>
              {drivers.map((driver, index) => <p key={index} className="support"><i aria-hidden="true">↑</i><span>{driver}</span></p>)}
            </div>
          )}
          {risks.length > 0 && (
            <div className="sic-ai-list">
              <div className="field-label">{t('signals.risks')}</div>
              {risks.map((riskItem, index) => <p key={index} className="risk"><i aria-hidden="true">↓</i><span>{riskItem}</span></p>)}
            </div>
          )}
          {typeof outlook.invalidation === 'string' && outlook.invalidation && <p className="notice sic-ai-invalidation"><strong>{t('signals.invalidation')}:</strong> {outlook.invalidation}</p>}
          <div className="faint sic-ai-meta">
            {outlook.source === 'local'
              ? t('signals.aiMetaLocal')
              : outlook.source === 'rules'
                ? t('signals.aiMetaRules')
                : t('signals.aiMeta', { model: providerLabel ? `${providerLabel} · ${outlook.model}` : outlook.model })}
          </div>
        </motion.div>
      )}
    </div>
  );
}

function IntelligenceHub({ early, sm, momentumCards, portfolioImpactData, portfolioContext, history, prices }) {
  const { t } = useTranslation();
  const still = useStill();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState('early');
  const [compact, setCompact] = useState(() => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(max-width: 600px)').matches));
  useEffect(() => {
    const media = window.matchMedia?.('(max-width: 600px)');
    if (!media) return undefined;
    const update = () => setCompact(media.matches);
    update(); media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);
  const tabs = [
    { id: 'early', label: t('signals.intel.early.title'), subtitle: t('signals.intel.early.subtitle'), Icon: IconSparkle },
    { id: 'smartMoney', label: t('signals.intel.smartMoney.title'), subtitle: t('signals.intel.smartMoney.subtitle'), Icon: IconSmartMoney },
    { id: 'momentum', label: t('signals.intel.momentum.title'), subtitle: t('signals.intel.momentum.subtitle'), Icon: IconTrend },
    { id: 'portfolio', label: t('signals.intel.portfolio.title'), subtitle: t('signals.intel.portfolio.subtitle'), Icon: IconWallet },
    { id: 'history', label: t('signals.intel.history.title'), subtitle: t('signals.intel.history.subtitle'), Icon: IconClock }
  ];
  const selected = tabs.find((item) => item.id === active) || tabs[0];
  const moveTab = (event, index) => {
    const keys = ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const nextIndex = event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? tabs.length - 1
        : (index + ((event.key === 'ArrowDown' || event.key === (document.documentElement.dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight')) ? 1 : -1) + tabs.length) % tabs.length;
    const next = tabs[nextIndex];
    setActive(next.id);
    requestAnimationFrame(() => document.getElementById(`sic-tab-${next.id}`)?.focus());
  };
  const panels = {
    early: <EarlySection early={early} embedded />,
    smartMoney: <SmartMoneySection sm={sm} embedded />,
    momentum: <MomentumSection cards={momentumCards} embedded />,
    portfolio: <PortfolioCard key={portfolioContext?.coin?.id} impact={portfolioImpactData} context={portfolioContext} embedded />,
    history: <HistorySection history={history} prices={prices} embedded />
  };

  return (
    <motion.section className={`sic-hub ${open ? 'is-open' : ''}`} variants={riseIn} initial="hidden" animate="show">
      <button type="button" className="sic-hub-toggle" aria-expanded={open} aria-controls="sic-hub-content" onClick={() => setOpen((value) => !value)}>
        <span className="sic-head-icon"><IconSparkle /></span>
        <span className="sic-hub-copy">
          <strong>{t('signals.intel.hub.title')}</strong>
          <small>{t('signals.intel.hub.subtitle')}</small>
        </span>
        <span className="sic-hub-summary">{t('signals.intel.hub.summary', { n: tabs.length })}</span>
        <Chevron open={open} />
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id="sic-hub-content"
            key="hub-content"
            initial={still ? false : { height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={still ? { duration: 0 } : { duration: 0.24, ease: 'easeOut' }}
            className="sic-collapsible-body"
          >
            <div className="sic-hub-layout">
              <div className="sic-tab-rail" role="tablist" aria-orientation={compact ? 'horizontal' : 'vertical'} aria-label={t('signals.intel.hub.title')}>
                {tabs.map(({ id, label, Icon }, index) => (
                  <button
                    type="button"
                    key={id}
                    id={`sic-tab-${id}`}
                    role="tab"
                    aria-selected={active === id}
                    aria-controls={`sic-panel-${id}`}
                    tabIndex={active === id ? 0 : -1}
                    className={active === id ? 'active' : ''}
                    onClick={() => setActive(id)}
                    onKeyDown={(event) => moveTab(event, index)}
                  >
                    <Icon />
                    <span>{label}</span>
                  </button>
                ))}
              </div>

              <div className="sic-hub-panel" id={`sic-panel-${active}`} role="tabpanel" aria-labelledby={`sic-tab-${active}`} tabIndex={0}>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div key={active} initial={still ? false : { opacity: 0, x: 6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -4 }} transition={{ duration: still ? 0 : 0.16 }}>
                    <div className="sic-hub-panel-head">
                      <span className="sic-panel-icon"><selected.Icon /></span>
                      <div><h3>{selected.label}</h3><p>{selected.subtitle}</p></div>
                    </div>
                    {panels[active]}
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
 * THE PAGE
 * ──────────────────────────────────────────────────────────────────────────── */
export default function Signals() {
  const { t, i18n } = useTranslation();
  /* The hero cinema (film + rotating sentence) obeys the same guard the nav
     icons and the promo banners already use: system `prefers-reduced-motion`
     OR the app's own «reduce motion» setting freezes it, and the page's own
     sentence simply stays on screen instead of rotating. */
  const still = useStill();
  const navigate = useNavigate();
  const { haptic } = useTelegram();
  /* 40 rows, on a 45s clock: the markets route caches for 30s and the screen
     only needs the top of the table (cards, early list, price map). */
  const { data: coins } = useMarkets(40, 45_000);
  const { data: global } = useGlobalStats();

  const [tab, setTab] = useState('all');
  const [coinId, setCoinId] = useState('bitcoin');
  const [solanaId, setSolanaId] = useState('solana');
  const activeId = tab === 'solana' ? solanaId : coinId;

  const [horizon, setHorizon] = useState(HORIZONS[1]);
  const [detailTab, setDetailTab] = useState('breakdown');
  const [outlook, setOutlook] = useState(null);
  const [brief, setBrief] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState(null);

  const [why, setWhy] = useState(null);
  const [alertFor, setAlertFor] = useState(null);
  const [watchVersion, setWatchVersion] = useState(0);
  const [history, setHistory] = useState(readHistory());
  const qualityNow = useSignalClock();

  const { chart, btcChart, chartLoading, refreshChart } = useSignalCharts(activeId, CHART_POLL_MS, MARKET_REF_POLL_MS);
  const { data: solanaCoin } = useCoin(tab === 'solana' ? activeId : null);

  const positions = useAppStore((s) => s.positions);
  const priceMap = useMemo(() => {
    const m = {};
    (coins ?? []).forEach((c) => { m[c.id] = c.price; });
    if (solanaCoin?.id) m[solanaCoin.id] = solanaCoin.price;
    return m;
  }, [coins, solanaCoin]);

  /*
   * ── server-driven feeds (all fail closed) ───────────────────────────────
   *
   * ─── WHY THESE INTERVALS ARE TIED TO THE SERVER'S OWN CACHE ──────────────
   * Every one of these routes is already cached server-side, and the CDN
   * headers are set from the same TTL. Polling FASTER than the producer
   * rebuilds earns nothing — the same cached body comes back, and on a
   * serverless host the request still pays for a function invocation and, on a
   * cold instance, for the whole import graph.
   *
   *   /api/signals/pulse   cache 60s  → was polled every 60s
   *   /api/v1/smart-money/overview  cache 60s (SWR 300) → was 120s
   *
   * Those two numbers are deliberately set AT or ABOVE the server TTL, and
   * every poll is additionally skipped while the tab is hidden (see usePoll).
   * The trade is explicit and safe for the reader: the numbers on this screen
   * move on a scale of minutes, the page says how old they are («آخرین
   * بهروزرسانی»), and a fresh number is one pull-to-refresh away — that path
   * bypasses the interval entirely and invalidates the memo.
   *
   * Measured effect for one tab left open for an hour: pulse 60 → 40 calls,
   * smart money 30 → 12 (they are fetched on mount, then on the slower clock),
   * and zero of them while the phone is in a pocket with the tab hidden.
   */
  const pulsePoll = usePoll(() => getSignalPulse(), [], PULSE_POLL_MS);
  const smPoll = usePoll(() => fetchOverview('24h'), [], SM_POLL_MS);
  /* Full overview first; when it is unreachable the pulse's own verified
     snapshot keeps the section alive (see smartMoneyFromPulse). */
  const sm = useMemo(
    () => smPoll.data || safeCalc(() => smartMoneyFromPulse(pulsePoll.data), null),
    [smPoll.data, pulsePoll.data]
  );
  const pulse = useMemo(() => {
    const srv = pulsePoll.data?.sentiment ? pulsePoll.data : null;
    if (srv && (srv.source === 'live' || srv.source === 'market-only')) return srv;
    const local = safeCalc(() => computePulseLocal({ global, markets: coins ?? [], smartMoney: sm, now: Date.now() }));
    return local || srv || null;
  }, [pulsePoll.data, global, coins, sm]);

  const coin = useMemo(() => {
    if (tab === 'solana') return solanaCoin ?? (coins ?? []).find((c) => c.id === activeId) ?? null;
    return (coins ?? []).find((c) => c.id === coinId) ?? null;
  }, [tab, solanaCoin, coins, coinId, activeId]);

  const signalInput = useMemo(() => selectSignalInput(chart, coin), [chart, coin]);
  const { series: priceSeries, intervalDays } = signalInput;
  const btcInput = useMemo(() => timedSignalSeries(btcChart), [btcChart]);
  const btcSeries = useMemo(() => signalReference(btcInput, intervalDays), [btcInput, intervalDays]);
  const analysisSeries = useMemo(() => signalWindow(priceSeries, horizon.days, intervalDays), [priceSeries, horizon.days, intervalDays]);
  const analysis = useMemo(
    () => (analysisSeries.length ? safeCalc(() => analyze(analysisSeries, coin ?? {}, { intervalDays, horizonDays: horizon.days })) : null),
    [analysisSeries, coin, intervalDays, horizon.days]
  );
  const scanning = useSignalLoading(activeId, !analysis && chartLoading);
  const projection = useMemo(() => (analysis ? safeCalc(() => projectRange(analysis, horizon.days)) : null), [analysis, horizon]);

  /*
   * ─── THE SELECTED TOKEN'S BEHAVIOUR READ, COMPUTED ONCE ──────────────────
   * `«رفتارشناسی توکن»` — participation breadth, tape pressure, volume/trend
   * agreement, relative strength vs BTC, anomaly sigma and pattern repeat.
   * It is pure arithmetic over the series the page is already drawing, so it
   * costs no request and no server CPU; computing it HERE (instead of inside
   * each consumer) means the card, the detail panel and the early detector
   * read one measurement rather than three that could disagree.
   */
  const tokenBehavior = useMemo(() => safeCalc(() => readTokenBehavior({
    series: priceSeries,
    marketSeries: btcSeries,
    coin: coin ?? {},
    turnoverPct: num(coin?.mcap) > 0 && num(coin?.volume) != null
      ? (num(coin.volume) / num(coin.mcap)) * 100
      : null
  }), null), [priceSeries, btcSeries, coin]);

  const [perpMarkets, setPerpMarkets] = useState(null);
  useEffect(() => {
    let alive = true;
    getPerpMarkets().then((d) => alive && setPerpMarkets(Array.isArray(d?.assets) ? d.assets : [])).catch(() => {});
    return () => { alive = false; };
  }, []);

  const verdictData = useMemo(
    () => (analysis ? safeCalc(() => verdict({ analysis, series: priceSeries, intervalDays, btcSeries, coin, global, perpMarkets })) : null),
    [analysis, priceSeries, intervalDays, btcSeries, coin, global, perpMarkets]
  );
  const perpForCoin = useMemo(() => {
    if (!perpMarkets || !coin?.symbol) return null;
    return perpMarkets.find((m) => m?.symbol === String(coin.symbol).toUpperCase()) || null;
  }, [perpMarkets, coin]);

  const horizonKey = horizon.days >= 30 ? 'long' : 'short';
  const read = horizon.days === 1 ? null : verdictData?.[horizonKey];

  /* ── reward + learning telemetry (kept) ───────────────────────────────── */
  const analysedCoinId = coin?.id ?? null;
  const analysisReady = Boolean(analysis && verdictData && analysedCoinId);
  useEffect(() => {
    if (!analysisReady || !analysedCoinId) return;
    useAppStore.getState().awardProduct('tokenAnalysis', POINT_VALUES.tokenAnalysis, {
      refId: `coin:${analysedCoinId}`,
      perDay: true
    });
  }, [analysisReady, analysedCoinId]);

  const optedIn = useSettingsStore((s) => s.contributeTelemetry);
  const learn = useLearningParams();
  const verdictForTelemetry = optedIn && analysis && !scanning ? verdictData : null;
  useLearningTelemetry({
    coin: optedIn ? coin : null,
    v: verdictForTelemetry,
    learn,
    visible: Boolean(optedIn && analysis && !scanning)
  });

  /*
   * ══════════════════════════════════════════════════════════════════════════
   * THE TWO AI CALLS, ON THE PROVIDERS' CLOCK — NOT ON THE POLL'S
   * ══════════════════════════════════════════════════════════════════════════
   * Both effects below used to depend on values that change on EVERY poll:
   *
   *   · the daily brief depended on `global` and `coins`, whose identities are
   *     new objects every 30–45 seconds → one `/api/ai/brief` request per poll,
   *     per open tab, forever;
   *   · the per-asset outlook depended on `analysis.score`, which moves almost
   *     every tick → one `/api/ai/outlook` request per tick, per tab.
   *
   * Both answers are cached SERVER-side on a much slower clock (the brief is
   * keyed per language per 6-hour block, the outlook per coin per language per
   * DAY — see /api/ai/brief and /api/ai/outlook in server/app.js). So every one
   * of those extra requests returned the byte-identical cached body: the screen
   * showed the same sentence it already had, and the bill for waking a
   * serverless function was paid again. On a tab left open on this screen that
   * is dozens of invocations an hour of pure, repeated cost — the exact profile
   * that pushed Fluid Active CPU to its ceiling.
   *
   * Now each request is made when its ANSWER could change, which is also when
   * the server would rebuild it:
   *   · the brief: per language per 6-hour UTC block (the server's own key);
   *   · the outlook: per asset per language per horizon per UTC day, and only
   *     while the tab is actually visible.
   * Nothing about what the reader sees changes — the panel still shows a brief
   * and an outlook — but a tab that sits open no longer re-asks for text that
   * cannot have changed. A manual pull-to-refresh still re-runs the poll, and
   * the LOCAL narrator keeps the panel populated instantly in the meantime.
   */
  const briefBlock = Math.floor(Date.now() / (6 * 3600_000));
  const briefKey = `${i18n.language}:${briefBlock}`;
  const briefKeyRef = useRef('');
  useEffect(() => {
    if (!global || !coins?.length) return undefined;
    if (briefKeyRef.current === briefKey) return undefined;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return undefined;
    briefKeyRef.current = briefKey;
    let alive = true;
    getMarketBrief({ global, top: coins.slice(0, 8), lang: i18n.language })
      .then((row) => { if (alive) setBrief(row); })
      .catch(() => {});
    return () => { alive = false; };
  }, [briefKey, global, coins, i18n.language]);

  /* The outlook's own key: asset + language + horizon + UTC day. `score` is
     deliberately NOT in here — it is the number that changes every poll, and
     the server's answer for this asset cannot change until tomorrow. */
  const outlookDay = new Date().toISOString().slice(0, 10);
  const outlookKey = `${coin?.id ?? 'none'}:${i18n.language}:${horizon.days}:${outlookDay}`;
  const outlookReqRef = useRef('');
  const outlookReady = Boolean(analysis && coin);
  const outlookIdentityRef = useRef(outlookKey);
  outlookIdentityRef.current = outlookKey;
  useEffect(() => {
    if (!analysis || !coin) return undefined;
    if (outlookReqRef.current === outlookKey) return undefined;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return undefined;
    outlookReqRef.current = outlookKey;
    let alive = true;
    setAiLoading(true); setAiError(null); setOutlook(null);
    getOutlook({ id: coin.id, symbol: coin.symbol, name: coin.name, price: coin.price, indicators: analysis.indicators, change24h: coin.change24h, change7d: coin.change7d, lang: i18n.language, analysis, coin, days: horizon.days })
      .then((r) => alive && (r ? setOutlook(r) : setAiError('AI_FAILED')))
      .catch((e) => {
        /* A failed key must not be remembered as "already fetched" — the next
           visible tick is allowed to try again. */
        if (outlookReqRef.current === outlookKey) outlookReqRef.current = '';
        if (alive) setAiError(e?.code || 'AI_FAILED');
      })
      .finally(() => alive && setAiLoading(false));
    return () => { alive = false; };
  }, [outlookKey, outlookReady]); // eslint-disable-line react-hooks/exhaustive-deps
  const refreshAiOutlook = useCallback(() => {
    if (!analysis || !coin) return;
    outlookReqRef.current = outlookKey;
    setAiLoading(true); setAiError(null);
    getOutlook({ id: coin.id, symbol: coin.symbol, name: coin.name, price: coin.price, indicators: analysis.indicators, change24h: coin.change24h, change7d: coin.change7d, lang: i18n.language, analysis, coin, days: horizon.days }, { force: true })
      .then((r) => { if (outlookIdentityRef.current === outlookKey) r ? setOutlook(r) : setAiError('AI_FAILED'); })
      .catch((e) => { if (outlookIdentityRef.current === outlookKey) setAiError(e?.code || 'AI_FAILED'); })
      .finally(() => { if (outlookIdentityRef.current === outlookKey) setAiLoading(false); });
  }, [analysis, coin, horizon.days, i18n.language, outlookKey]);


  /* A ticker is NOT an identity: several chains can mint the same symbol.
   * Only join verified consensus to a CoinGecko asset via our curated swap
   * contract (chain AND address); the old whale symbol index remains in the
   * descriptive SmartMoneySection below, never in card scoring. */
  const smByContract = useMemo(() => safeCalc(() => new Map(
    verifiedSignals(sm).rows.map((r) => [`${r.chain}:${r.token.toLowerCase()}`,
      { ...r, classification: 'verified-paired-swaps' }])
  ), new Map()), [sm]);
  const smForCoin = useCallback((c) => {
    if (!c?.id) return null;
    const target = swapTargetFor(c.id);
    if (target?.kind !== 'evm' || !target.token?.address) return null;
    return smByContract.get(`${target.chainId}:${target.token.address.toLowerCase()}`) || null;
  }, [smByContract]);

  /* ── Global signal cards (deterministic engine over real market data) ── */
  /*
   * ─── ONE ANALYSIS PASS PER POLL, NOT TWO ──────────────────────────────────
   * `analyze()` is the most expensive thing this screen does: RSI, MACD (two
   * EMA passes), Bollinger, levels, volatility AND a full 7-bar backtest per
   * token. Until now the page ran it TWICE over the same 24 market rows — once
   * for the signal cards below and once again, identically, for the early
   * detector — on every 30-second poll, on the user's phone.
   *
   * That is exactly the kind of duplicated work that put the deployment at
   * 103% of its Fluid Active CPU budget: it costs nothing on the server, but
   * it doubles the client work on a screen that is meant to stay open. So the
   * row list is analysed ONCE here and both consumers read the same result.
   * The cards and the early list therefore cannot disagree about a token's
   * indicators either — they share one measurement.
   */
  /*
   * ─── THE ACCELERATION TRACKER: ONE BOUNDED MAP, NO STORAGE ───────────────
   * «موتور شتاب سیگنال‌ها» needs the last few scores per token, and nothing
   * else. This is an in-memory factory capped at 40 coins × 6 samples, so a
   * tab left open overnight holds at most 240 numbers — no localStorage, no
   * serialisation, no request, and nothing to migrate. It resets on reload,
   * which is the honest behaviour: a score from before a page reload was
   * measured on data the page no longer holds.
   */
  const scoreTracker = useRef(null);
  if (!scoreTracker.current) scoreTracker.current = createScoreTracker();

  const analysedRows = useMemo(() => {
    if (!coins?.length) return [];
    return coins.slice(0, 24).map((c) => safeCalc(() => {
      const { series, intervalDays } = sparkSignalSeries(c);
      const a = series.length >= 30 ? analyze(series, c, { intervalDays, horizonDays: horizon.days }) : null;
      return a ? { coin: c, series, intervalDays, analysis: a } : null;
    })).filter(Boolean);
  }, [coins, horizon.days]);

  /*
   * ─── THE FOURTH PLANE, ASSEMBLED FROM DATA ALREADY ON SCREEN ─────────────
   * «نتایج FBT جهانی + پیش‌بینی AI نمودار شمعی» must sharpen the signal, not
   * cost a request. Both halves are already here:
   *
   *  · FBT Global — `useGlobalStats` (45s, shared with the market page) plus
   *    the breadth of the very market rows this page is scoring;
   *  · the candle forecast — whatever KHRONOS last produced for this asset on
   *    this device, read from the shared module store (see
   *    `rememberForecastRead` in src/lib/kronosLocal/client.js). No model is
   *    downloaded or run here, nothing is posted anywhere, and a forecast made
   *    for a different asset is ignored rather than borrowed.
   *
   * When neither half exists the object is `null` and the consensus runs on
   * three planes — an unmeasured plane is never counted as a neutral vote.
   */
  const forecastRead = useMemo(
    () => safeCalc(() => lastForecastRead(coin?.id || null), null),
    // `watchVersion`/`briefKey` are not dependencies of the reading itself;
    // re-reading per poll is one sessionStorage hit at most.
    [coin?.id, smPoll.data, pulse]
  );
  const marketBreadth = useMemo(() => {
    const rows = (coins ?? []).slice(0, 40).filter((c) => Number.isFinite(Number(c?.change24h)));
    if (rows.length < 5) return null;
    return rows.filter((c) => Number(c.change24h) > 0).length / rows.length;
  }, [coins]);
  const marketRead = useMemo(() => {
    const read = {
      mcapChange: Number(global?.mcapChange ?? NaN),
      avgChange: Number(global?.avgChange ?? NaN),
      breadth: marketBreadth,
      btcDominance: Number(global?.btcDominance ?? NaN),
      forecast: forecastRead ? Number(forecastRead.pct) : null
    };
    const any = Object.values(read).some((v) => Number.isFinite(v));
    return any ? read : null;
  }, [global?.mcapChange, global?.avgChange, global?.btcDominance, marketBreadth, forecastRead]);

  const globalSignals = useMemo(() => {
    if (!analysedRows.length) return [];
    /* One poisoned market row must cost ONE card, never the whole list —
       and the list itself must never throw the page. */
    const list = analysedRows.map((row) => safeCalc(() => {
      /* `marketSeries` is BTC — already fetched for the verdict layers — so
         every card gets a measured relative-strength read instead of only the
         selected asset having one. Same poll, no extra request. */
      return computeSignalCard({
        coin: row.coin,
        timeframe: horizon.days,
        intervalDays: row.intervalDays,
        series: row.series,
        analysis: row.analysis,
        solanaIntel: null,
        smToken: smForCoin(row.coin),
        pulse,
        marketSeries: signalReference(btcInput, row.intervalDays),
        /* FBT Global + the candle forecast: the market plane of the consensus
           engine. Same poll, no extra request. The smart-money plane for a
           global row is the verified per-contract row only — the market-wide
           figure is not a statement about this token. */
        marketRead,
        smRead: smForCoin(row.coin)
          ? { signal: smForCoin(row.coin).signal, netUsd: smForCoin(row.coin).netFlowUsd, confidence: smForCoin(row.coin).confidence }
          : null,
        /* Read BEFORE this poll's score is pushed — see the tracker note above
           `analysedRows`. Passing it here keeps «acceleration» a statement
           about history, not about the number being computed right now. */
        scoreHistory: safeCalc(() => scoreTracker.current.samples(row.coin.id), []),
        now: Date.now()
      });
    })).filter(Boolean);
    /*
     * Record each measured score so the NEXT poll can read its acceleration.
     * Done here, where the score is produced, so the history and the card can
     * never disagree about what this token scored.
     */
    const at = Date.now();
    for (const card of list) {
      if (card?.status === 'READY' && card.coin?.id && Number.isFinite(Number(card.score))) {
        safeCalc(() => scoreTracker.current.push(card.coin.id, card.score, at));
      }
    }
    return safeCalc(() => rankSignals(list), list);
  }, [analysedRows, pulse, smForCoin, btcInput, marketRead, horizon.days]);

  /* One picker, one active token. Bitcoin stays first and selected by default
     in the global view; Solana stays first in the Solana view. */
  const globalOptions = useMemo(() => safeCalc(() => {
    return [...globalSignals]
      .filter((signal) => signal?.coin?.id)
      .sort((a, b) => (a.coin?.id === 'bitcoin' ? -1 : b.coin?.id === 'bitcoin' ? 1 : 0))
      .map((signal) => ({ id: signal.coin.id, symbol: signal.coin.symbol, name: signal.coin.name }));
  }, []), [globalSignals]);
  const solanaOptions = useMemo(() => SOLANA_SIGNAL_ASSETS.map((asset) => {
    const marketCoin = (coins ?? []).find((item) => item.id === asset.id);
    return { id: asset.id, symbol: asset.symbol, name: marketCoin?.name || '' };
  }), [coins]);
  const tokenOptions = tab === 'solana' ? solanaOptions : globalOptions;

  useEffect(() => {
    if (tab !== 'all' || !globalOptions.length || globalOptions.some((option) => option.id === coinId)) return;
    setCoinId(globalOptions.find((option) => option.id === 'bitcoin')?.id || globalOptions[0].id);
  }, [tab, globalOptions, coinId]);

  /* The selected Solana asset's on-chain data is fetched only when needed. */
  const activeMint = useMemo(
    () => (tab === 'solana' ? (SOLANA_SIGNAL_ASSETS.find((a) => a.id === activeId)?.mint ?? null) : null),
    [tab, activeId]
  );
  const [solanaIntel, setSolanaIntel] = useState(null);
  const intelReqId = useRef(0);
  useEffect(() => {
    if (!activeMint) { setSolanaIntel(null); return undefined; }
    const req = ++intelReqId.current;
    setSolanaIntel(null);
    getSolanaIntel(activeMint)
      .then((d) => { if (req === intelReqId.current) setSolanaIntel(d); })
      .catch(() => { if (req === intelReqId.current) setSolanaIntel(null); });
    return () => { intelReqId.current += 1; };
  }, [activeMint]);

  const intel = solanaIntel && solanaIntel.configured ? solanaIntel : null;

  /* ── THE ON-CHAIN READ, CONNECTED FOR EVERY ASSET ──────────────────────────
     Reported on the Why-this-signal screen: "the on-chain section is not
     connected to the data" — and it really was not. The on-chain row existed
     for the Solana tab only, because a Solana mint was the one contract
     address this page happened to hold. On
     every other asset the row was hidden, and the Why-modal's on-chain
     paragraph then had nothing measured to explain — the model was asked about
     fields that were all null, so it answered "unavailable" every time.

     The address was always resolvable: lib/coinToSwap.js maps a CoinGecko id to
     the curated contract this app actually swaps, and the smart-money token
     route (/api/v1/smart-money/token/:chain/:address) already serves holders,
     concentration, exchange supply, liquidity and window-scoped flow for it.
     So the row is now read for any asset with a resolvable contract.

     It still fails CLOSED, exactly like before: no contract, no answer, or no
     measured field means the row stays hidden — never a zero, never a guess. */
  const onchainTarget = useMemo(() => {
    if (tab === 'solana') return activeMint ? { chain: 'solana', address: activeMint } : null;
    if (!coin) return null;
    if (coin.id === 'solana') {
      const sol = SOLANA_SIGNAL_ASSETS.find((a) => a.id === 'solana');
      return sol ? { chain: 'solana', address: sol.mint } : null;
    }
    const target = swapTargetFor(coin.id);
    if (target?.kind === 'evm' && target.token?.address) {
      return { chain: target.chainId, address: target.token.address, chainName: target.chainName };
    }
    return null;
  }, [tab, activeMint, coin]);

  /*
   * ─── THE ON-CHAIN READ, CACHED BY TARGET ─────────────────────────────────
   * `onchainTarget` is a `useMemo`, so its identity is stable while the asset is
   * — but the ASSET changes on every poll in one important case: the default
   * selection re-derives from `globalSignals`, which is rebuilt every 30
   * seconds, and `swapTargetFor()` is called again each time. Each rebuild used
   * to re-run this effect, so the reader looking at one asset could spend a
   * chain walk (DexScreener pairs + holder scan, 8s of server-side work) every
   * time the price ticked.
   *
   * The read is now memoized by `chain:address` for five minutes — the same
   * window the route itself is cached for at the CDN (`s-maxage=300`) — so a
   * poll re-uses it instead of re-asking, and a genuinely different asset still
   * fetches immediately. A failure is NOT cached: the next tick is allowed to
   * try again, exactly like everywhere else in this page.
   */
  const [tokenOnchain, setTokenOnchain] = useState(null);
  const onchainReqId = useRef(0);
  const onchainCache = useRef(new Map());
  useEffect(() => {
    if (!onchainTarget) { setTokenOnchain(null); return undefined; }
    const cacheKey = `${onchainTarget.chain}:${onchainTarget.address}`;
    const cached = onchainCache.current.get(cacheKey);
    if (cached && Date.now() - cached.at < 5 * 60_000) {
      setTokenOnchain(cached.data);
      return undefined;
    }
    const req = ++onchainReqId.current;
    /* A new asset starts from «not measured» rather than showing the previous
       asset's on-chain numbers under the new symbol for one frame. */
    setTokenOnchain(null);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12_000);
    fetchToken(onchainTarget.chain, onchainTarget.address, '24h', ctrl.signal)
      .then((d) => {
        if (req !== onchainReqId.current) return;
        onchainCache.current.set(cacheKey, { at: Date.now(), data: d });
        /* Bound the memo: this page can be left open for hours and every
           visited asset would otherwise stay in the heap. */
        if (onchainCache.current.size > 24) {
          const oldest = [...onchainCache.current.entries()].sort((a, b) => a[1].at - b[1].at)[0];
          if (oldest) onchainCache.current.delete(oldest[0]);
        }
        setTokenOnchain(d);
      })
      .catch(() => { if (req === onchainReqId.current) setTokenOnchain(null); })
      .finally(() => clearTimeout(timer));
    return () => { onchainReqId.current += 1; clearTimeout(timer); ctrl.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onchainTarget?.chain, onchainTarget?.address]);

  const verifiedForTarget = useMemo(() => safeCalc(() => {
    const row = tokenOnchain?.verified?.consensus;
    if (!row || !onchainTarget || onchainTarget.chain === 'solana') return null;
    const matches = verifiedSignals({ verified: { ...tokenOnchain.verified, consensus: [row] }, window: '24h' }).rows;
    return matches.find((r) => r.chain === onchainTarget.chain
      && r.token === onchainTarget.address.toLowerCase()) || null;
  }, null), [tokenOnchain, onchainTarget]);

  /*
   * ─── THE SMART-MONEY PLANE, PER ASSET, FROM DATA ALREADY FETCHED ─────────
   * «در اسمارت‌مانی فروش بیت‌کوین زیاد بوده» has to reach the card as THIS
   * asset's flow — never as the market-wide net figure, which would tilt every
   * card in the same direction. Three sources are tried in order of how
   * specific they are, and the first measured one wins:
   *
   *   1. the on-chain read for the selected target (`tokenOnchain.smartMoneyFlow`,
   *      already cached for 5 minutes and already on screen);
   *   2. a verified per-contract row (`verifiedForTarget`, the ≥3-independent-
   *      vote gate);
   *   3. a symbol-matched row from the smart-money overview the page polled,
   *      used only when it carries a signed USD figure.
   *
   * Nothing here is fetched: all three are already in state. A miss leaves the
   * plane unmeasured, which the consensus treats as silence rather than as a
   * neutral vote.
   */
  const smReadFor = useCallback((c) => {
    if (!c?.id) return null;
    const rows = Array.isArray(sm?.tokenActivity) ? sm.tokenActivity : [];
    const hit = rows.find((r) => String(r?.symbol || '').toUpperCase() === String(c.symbol || '').toUpperCase()) || null;
    /* ALL THREE sources are handed to one reader instead of the first one that
       happens to have a number. That matters for correctness, not just tidiness:
       the old order let a $400 unqualified tape print outrank a verified row
       the moment the verified read had a null net, and it never noticed when
       the two sources disagreed. `readSmartMoney` weights evidence by source,
       builds confidence from breadth as well as size, and abstains on a real
       conflict instead of averaging it into mush. Pure arithmetic over state
       the page already holds — no new request. */
    const read = readSmartMoney({
      verified: verifiedForTarget,
      tape: tokenOnchain?.smartMoneyFlow,
      activity: hit,
      /* The whale board the page already polled: it is the weakest source, so
         the reader only uses it when nothing more specific was measured — and
         only when several wallets agree (`confident`). */
      whales: c.symbol ? readWhalesOnToken({ wallets: sm?.whales, symbol: c.symbol, window: '24h' }) : null,
      window: '24h'
    });
    return readForConsensus(read);
  }, [verifiedForTarget, tokenOnchain, sm]);

  /*
   * The measured on-chain rows, built ONCE and shared by the detail lab and
   * the Why-modal. Two surfaces reading the same asset used to be able to
   * disagree; now they cannot, because they render the same array.
   *
   * Each row carries the direction it implies (`dir`) so the UI draws the same
   * up/down glyph and colour for it everywhere.
   */
  const onchainRows = useMemo(() => safeCalc(() => {
    const rows = [];
    const push = (key, value, tone = '', dir = null) => {
      if (value == null || value === '' || value === '—') return;
      rows.push({ key, value, tone, dir });
    };
    const flow = tokenOnchain?.smartMoneyFlow;
    const holders = tokenOnchain?.holders;

    if (holders?.dataStatus === 'live') {
      if (holders.total != null && Number.isFinite(Number(holders.total))) {
        push('holdersTotal', Number(holders.total).toLocaleString(), '', null);
      }
      if (holders.top10Share != null && Number.isFinite(Number(holders.top10Share))) {
        const share = Number(holders.top10Share);
        push('topHolder', `${share}%`, share > 50 ? 'down' : share > 30 ? 'warn' : 'up', share > 50 ? 'down' : 'up');
      }
      if (holders.exchangeSupplyPct != null && Number.isFinite(Number(holders.exchangeSupplyPct))) {
        const sup = Number(holders.exchangeSupplyPct);
        push('exchangeSupply', `${sup}%`, sup > 15 ? 'down' : '', sup > 15 ? 'down' : 'up');
      }
    }
    if (Number.isFinite(Number(tokenOnchain?.liquidityUsd)) && Number(tokenOnchain.liquidityUsd) > 0) {
      push('liquidityObserved', `$${fmtCompact(tokenOnchain.liquidityUsd)}`, '', null);
    }
    /* DEX pair activity — measured by the token route from real pairs.
       These two rows keep the on-chain block alive even on chains where the
       holder/whale feeds are not configured, so the section stops reading
       «everything is unavailable» while pair data is sitting in the very
       same response. */
    const dexVol = Number(tokenOnchain?.volume?.h24);
    if (Number.isFinite(dexVol) && dexVol > 0) {
      push('dexVolume', `$${fmtCompact(dexVol)}`, '', null);
    }
    const dexBuys = Number(tokenOnchain?.txns?.buys24);
    const dexSells = Number(tokenOnchain?.txns?.sells24);
    if (Number.isFinite(dexBuys) && Number.isFinite(dexSells) && dexBuys + dexSells > 0) {
      const pressure = dexBuys > dexSells * 1.15 ? 'buy' : dexSells > dexBuys * 1.15 ? 'sell' : 'balanced';
      push(
        'dexTxns',
        `${dexBuys} ↑ / ${dexSells} ↓`,
        pressure === 'buy' ? 'up' : pressure === 'sell' ? 'down' : '',
        pressure === 'balanced' ? null : pressure === 'buy' ? 'up' : 'down'
      );
    }
    if (verifiedForTarget) {
      const net = verifiedForTarget.netFlowUsd;
      push('smartMoneyNet', `${net >= 0 ? '+' : '−'}$${fmtCompact(Math.abs(net))}`,
        net > 0 ? 'up' : 'down', net > 0 ? 'up' : 'down');
      push('dexActivity', t(`signals.onchain.pressure.${net > 0 ? 'buy' : 'sell'}`),
        net > 0 ? 'up' : 'down', net > 0 ? 'up' : 'down');
    }
    if (flow?.netUsd != null && Number.isFinite(Number(flow.netUsd))) {
      const net = Number(flow.netUsd);
      push('smartMoneyFlowProxy', `${net >= 0 ? '+' : '−'}$${fmtCompact(Math.abs(net))}`, '', null);
    }

    /* The Solana intel keeps its own measured fields; they join the same list
       rather than rendering as a second, differently-labelled block. */
    if (intel?.whaleFlow?.direction) {
      const inflow = intel.whaleFlow.direction === 'inflow';
      push('whaleFlow', t(`signals.onchain.flow.${intel.whaleFlow.direction}`), inflow ? 'up' : 'down', inflow ? 'up' : 'down');
    }
    if (intel?.holderTrend?.change) {
      const rising = intel.holderTrend.change === 'rising';
      push('holderTrend', t(`signals.onchain.trend.${intel.holderTrend.change}`), rising ? 'down' : 'up', rising ? 'down' : 'up');
    }
    /* Number(null) is 0 and finite — a null field must hide its row, exactly
       like the fail-closed rule above, never print a fabricated 0%. */
    if (intel?.topHolderPct != null && Number.isFinite(Number(intel.topHolderPct))) {
      const pct = Number(intel.topHolderPct);
      push('topHolder', `${pct}%`, pct > 50 ? 'down' : '', pct > 50 ? 'down' : 'up');
    }
    if (intel?.dexActivity?.pressure) {
      const buy = intel.dexActivity.pressure === 'buy';
      push('dexActivity', t(`signals.onchain.pressure.${intel.dexActivity.pressure}`), buy ? 'up' : 'down', buy ? 'up' : 'down');
    }
    return rows;
  }, []), [tokenOnchain, verifiedForTarget, intel, t]);

  /* On-chain row for the detail lab: shown only when at least one metric was
     actually measured — failing closed exactly like the existing page did. */
  const hasOnchain = onchainRows.length > 0;

  const selectedSignal = useMemo(() => safeCalc(() => {
    if (!coin || coin.id !== activeId) return null;
    if (!analysis || priceSeries.length < 30 || !Number.isFinite(coin.price) || coin.price <= 0) {
      return { status: 'INSUFFICIENT_DATA', at: Date.now(), coin };
    }
    return computeSignalCard({
      coin,
      series: priceSeries,
      timeframe: horizon.days,
      intervalDays,
      seriesAsOf: signalInput.asOf ?? null,
      seriesProvenance: signalInput.source === 'sparkline' ? coin.dataProvenance ?? null
        : Array.isArray(chart) && chart.some((row) => row?.offline) ? 'offline'
        : Array.isArray(chart) && chart.some((row) => row?.dataProvenance === 'stale') ? 'stale' : null,
      analysis,
      solanaIntel: intel,
      smToken: smForCoin(coin),
      pulse,
      behavior: tokenBehavior,
      marketSeries: btcSeries,
      marketRead,
      smRead: smReadFor(coin),
      scoreHistory: scoreTracker.current ? safeCalc(() => scoreTracker.current.samples(coin?.id), []) : [],
      now: Date.now()
    });
  }), [activeId, coin, analysis, priceSeries, intel, smForCoin, pulse, tokenBehavior, btcSeries, marketRead, smReadFor, horizon.days, intervalDays, signalInput.asOf, signalInput.source, chart]);

  /* ── Early signals: momentum acceleration + flow/on-chain agreement ─────
        Market-wide (both tabs): every number comes from real market data. */
  const earlyEntries = useMemo(() => {
    return analysedRows.map((row) => safeCalc(() => ({
      coin: row.coin,
      series: row.series,
      /* The same two planes the cards use, so the early list and the card
         cannot disagree about the same token — and so a bounce against
         distributing smart money is vetoed instead of celebrated. */
      smRead: smForCoin(row.coin)
        ? { signal: smForCoin(row.coin).signal, netUsd: smForCoin(row.coin).netFlowUsd, confidence: smForCoin(row.coin).confidence }
        : null,
      marketRead,
      analysis: row.analysis,
      smToken: smForCoin(row.coin),
      /* `marketSeries` lets the early detector read relative strength against
         BTC — the plane that separates «this token is moving» from «the whole
         market bounced» — from a series the page already holds. */
      marketSeries: signalReference(btcInput, row.intervalDays)
    }))).filter(Boolean);
  }, [analysedRows, smForCoin, btcInput, marketRead]);
  const early = useMemo(() => safeCalc(() => computeEarlySignals({ entries: earlyEntries }), []), [earlyEntries]);

  /* ── history: timestamped outcomes, never the revisit price ─────────── */
  useEffect(() => {
    const cards = [selectedSignal, ...globalSignals.slice(0, 8)].filter(Boolean);
    if (!cards.length) return;
    let next = readHistory();
    for (const card of cards) next = recordSignal(card);
    setHistory((previous) => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
  }, [globalSignals, selectedSignal]);
  useEffect(() => {
    const observations = { [activeId]: chart };
    if (activeId !== 'bitcoin') observations.bitcoin = btcChart;
    // Functional update avoids racing the recording effect in the same commit.
    const quotes = {};
    for (const c of [...(coins || []), ...(solanaCoin?.id === activeId ? [solanaCoin] : [])]) {
      quotes[c.id] = { t: sourceTimestamp(c.lastUpdated ?? c.last_updated), p: c.price,
        offline: c.offline, dataProvenance: c.dataProvenance };
    }
    setHistory((previous) => {
      const monitored = updateHistoryValidity({ history: previous, quotes, now: qualityNow });
      return settleHistory({ history: monitored, observations, now: qualityNow });
    });
  }, [chart, btcChart, activeId, coins, solanaCoin, qualityNow]);

  /* ── alerts: evaluate against real signal data, one fire per cooldown ──── */
  useEffect(() => {
    const candidates = [selectedSignal, ...(tab === 'solana' ? [] : globalSignals)].filter((s) => s?.status === 'READY');
    const ready = candidates.filter((s, i) => candidates.findIndex((r) => r.coin?.id === s.coin?.id) === i);
    if (!ready.length) return;
    const fired = processSignalAlerts({ signals: ready, now: qualityNow, t });
    if (fired.length) setWatchVersion((v) => v + 1);
  }, [selectedSignal, globalSignals, tab, t, qualityNow]);

  /* ── why: multi-AI explanation, evidence only ──────────────────────────── */
  const openWhy = async (signal) => {
    if (!signal || signal.status !== 'READY') return;
    haptic?.('select');
    setWhy({ signal, loading: true, data: null, onchainRows });
    const ev = {};
    (signal.evidence ?? []).forEach((e) => {
      if (e.key === 'rsi') ev.rsi = e.pct != null ? 50 + (e.direction > 0 ? -15 : e.direction < 0 ? 15 : 0) : null;
      if (e.key === 'macd') ev.macd = e.direction;
      if (e.key === 'maCross' || e.key === 'ma20') { ev.ma20 = e.direction; ev.ma50 = 0; }
      if (e.key === 'bollinger') ev.bollinger = e.direction;
      if (e.key.startsWith('momentum')) ev.momentum = e.direction * 25;
      if (e.key.startsWith('trend')) ev.change7d = e.direction * 5;
      if (e.key.startsWith('whale')) ev.whaleFlow = e.direction > 0 ? 'inflow' : 'outflow';
      if (e.key === 'holderGrowth') ev.holderTrend = 'rising';
      if (e.key === 'holderSpread') ev.holderTrend = 'falling';
      if (e.key === 'dexBuy') ev.dexPressure = 'buy';
      if (e.key === 'dexSell') ev.dexPressure = 'sell';
      if (e.key === 'smartMoneyAccum') ev.smartMoneySignal = 'ACCUMULATION';
      if (e.key === 'smartMoneyDistrib') ev.smartMoneySignal = 'DISTRIBUTION';
      if (e.key === 'liquidityActive') ev.volumeTurnover = e.pct;
      if (e.key === 'marketSentimentUp') ev.marketSentiment = 60;
      if (e.key === 'marketSentimentDown') ev.marketSentiment = 40;
    });
    if (signal.coin?.price) ev.price = signal.coin.price;
    ev.change24h = signal.momentum?.pct ?? null;
    ev.riskScore = signal.riskScore;
    ev.confidence = signal.confidence;

    /*
     * ── THE MEASURED ON-CHAIN HALF OF THE EVIDENCE ────────────────────────
     * These five fields used to reach the model only when the deterministic
     * engine happened to emit a whale/holder/DEX evidence key. On most assets
     * it did not, so the model was handed an on-chain picture that was entirely
     * null and answered "unavailable" — which is exactly what made the section
     * read as disconnected. The numbers are read now (see onchainRows), so the
     * explanation is built on the same measurement the card is showing.
     *
     * Every key below is on the server's evidence allowlist
     * (server/signalEngine.js ALLOWED_EVIDENCE); nothing wallet-related is
     * ever part of this payload.
     */
    const holders = tokenOnchain?.holders;
    if (holders?.top10Share != null && Number.isFinite(Number(holders.top10Share))) ev.topHolderPct = Number(holders.top10Share);
    else if (intel?.topHolderPct != null && Number.isFinite(Number(intel.topHolderPct))) ev.topHolderPct = Number(intel.topHolderPct);
    if (holders?.dataStatus === 'live' && Number(holders?.total) > 0) ev.holdersTotal = Math.round(Number(holders.total));
    if (tokenOnchain?.liquidityUsd != null && Number.isFinite(Number(tokenOnchain.liquidityUsd))) ev.liquidityUsd = Math.round(Number(tokenOnchain.liquidityUsd));
    /* DEX pair measurements — the on-chain paragraph used to say
       «unavailable» purely because these never reached the evidence, even
       when the token route had measured them. All on the server allowlist. */
    if (Number(tokenOnchain?.volume?.h24) > 0) ev.dexVolumeH24 = Math.round(Number(tokenOnchain.volume.h24));
    if (Number(tokenOnchain?.txns?.buys24) > 0 || Number(tokenOnchain?.txns?.sells24) > 0) {
      ev.dexBuys24 = Math.max(0, Math.round(Number(tokenOnchain?.txns?.buys24) || 0));
      ev.dexSells24 = Math.max(0, Math.round(Number(tokenOnchain?.txns?.sells24) || 0));
    }
    if (verifiedForTarget) {
      ev.smartMoneyNetUsd = Math.round(verifiedForTarget.netFlowUsd);
      ev.dexPressure = verifiedForTarget.signal === 'ACCUMULATION' ? 'buy' : 'sell';
    }
    if (intel?.whaleFlow?.direction && !ev.whaleFlow) ev.whaleFlow = intel.whaleFlow.direction;
    if (intel?.holderTrend?.change && !ev.holderTrend) ev.holderTrend = intel.holderTrend.change;

    const res = await getSignalWhy({
      symbol: signal.coin.symbol,
      name: signal.coin.name,
      lang: i18n.language,
      evidence: ev,
      classification: signal.classification,
      confidence: signal.confidence,
      riskLabel: signal.risk,
      timeframe: signal.timeframe
    });
    setWhy({ signal, loading: false, data: res, onchainRows });
  };

  const onCardAction = (kind, signal) => {
    if (kind === 'watch') {
      toggleWatch(signal.coin.id);
      setWatchVersion((v) => v + 1);
      haptic?.('select');
      return;
    }
    if (kind === 'alert') setAlertFor(signal.coin.symbol);
  };

  const selectToken = (id) => {
    haptic?.('select');
    if (tab === 'all') setCoinId(id);
    else setSolanaId(id);
  };

  /* ── detail lab data (kept from the existing page, fail-closed) ────────── */
  const bandPct = useMemo(() => safeCalc(() => {
    if (!projection || !projection.mid) return 2;
    const half = (projection.high - projection.low) / 2;
    return Math.max(0.5, Math.min(10, (half / projection.mid) * 100));
  }, 2), [projection]);
  /*
   * ─── SCENARIOS, CONDITIONED ON WHAT IS ACTUALLY HAPPENING ─────────────────
   * `scenarioSplit` answers «how often did a horizon-sized move leave this
   * band?» across ALL of the token's history — an unconditional base rate.
   * `scenarioFan` asks the same question of the windows that LOOK LIKE NOW
   * (technical state, tilted by the other three planes), so the three numbers
   * reflect the present instead of the average of the past. The unconditional
   * split is kept alongside as the benchmark: `edge` is the conditional minus
   * the unconditional, which is the only honest way to show whether
   * conditioning bought anything at all.
   *
   * Both are one pass over the series the page already holds, and the fan
   * refuses to answer (`null`) when fewer than 24 windows or effective N < 12
   * remain — a probability from six observations is not printed.
   */
  const scenarios = useMemo(() => {
    if (!priceSeries.length) return null;
    return safeCalc(() => {
      const bars = horizonBars(horizon.days, intervalDays);
      if (bars == null) return null;
      const unconditional = scenarioSplit(priceSeries, bars, bandPct);
      const conditional = scenarioFan({
        series: priceSeries,
        horizon: bars,
        bandPct,
        technical: analysis?.score ?? null,
        behavior: tokenBehavior,
        smartMoney: smReadFor(coin),
        market: marketRead
      });
      if (!conditional) return unconditional;
      return {
        ...conditional,
        /* The unconditional split, kept as the benchmark the conditional one
           is measured against. */
        base: unconditional
          ? { pctUp: unconditional.pctUp, pctDown: unconditional.pctDown, pctNeutral: unconditional.pctNeutral }
          : null,
        edgeUp: unconditional ? Math.round((conditional.up - unconditional.pctUp) * 10) / 10 : null,
        edgeDown: unconditional ? Math.round((conditional.down - unconditional.pctDown) * 10) / 10 : null
      };
    });
  }, [priceSeries, intervalDays, horizon.days, bandPct, analysis?.score, tokenBehavior, smReadFor, coin, marketRead]);
  const portfolioImpactData = useMemo(
    () => (coin
      ? safeCalc(() => portfolioImpact({
        positions,
        priceMap,
        coin,
        classification: selectedSignal?.classification,
        /* The measured inputs that turn the impact from a size label into a
           risk figure: the card's selected-horizon volatility, the scenario fan's
           adverse outcome, which way the call points, and its stop distance.
           All four already exist by this point in the render — nothing here
           triggers work. */
        volatilityPct: analysis?.indicators?.volatility != null ? analysis.indicators.volatility * Math.sqrt(horizon.days / 365) : null,
        scenario: scenarios,
        tradeDirection: selectedSignal?.tradeDirection,
        stopPct: selectedSignal?.stopPct
      }))
      : null),
    [selectedSignal, coin, analysis, horizon.days, positions, priceMap, scenarios]
  );

  /*
   * ─── «کپی تراکنش» ON THE SIGNAL CARD ───────────────────────────────────────
   * The card already holds everything a copy-trade plan needs: the read that
   * produced its call, the on-chain liquidity and concentration, its own
   * volatility, and the reader's position size. So the plan below is pure
   * arithmetic over state — no request, no timer, and the plan's read is the
   * SAME object (`smReadFor`) the card was scored with, which is what makes the
   * button and the card incapable of disagreeing.
   */
  const copyTradePlan = useMemo(() => safeCalc(() => {
    if (!onchainTarget) return null;
    return planCopyTrade({
      chain: onchainTarget.chain,
      token: onchainTarget.address,
      symbol: coin?.symbol || null,
      activity: (sm?.tokenActivity || []).find((r) => String(r?.symbol || '').toUpperCase()
        === String(coin?.symbol || '').toUpperCase()) || null,
      verified: verifiedForTarget,
      tape: tokenOnchain?.smartMoneyFlow,
      whales: coin?.symbol ? readWhalesOnToken({ wallets: sm?.whales, symbol: coin.symbol, window: '24h' }) : null,
      window: '24h',
      tokenIntel: tokenOnchain,
      volatilityPct: (selectedSignal?.horizons ?? []).find((h) => h.days === selectedSignal?.timeframe)?.volatilityPct ?? null,
      plannedUsd: Number(portfolioImpactData?.valueUsd) > 0 ? Number(portfolioImpactData.valueUsd) : null,
      bookUsd: Number(portfolioImpactData?.bookUsd) > 0 ? Number(portfolioImpactData.bookUsd) : null
    });
  }, null), [onchainTarget, coin?.symbol, sm, verifiedForTarget, tokenOnchain, selectedSignal, portfolioImpactData]);
  /* Never pay for this on every poll: it depends only on state, and an
     unchanged asset produces a byte-identical plan. */

  const invalidation = useMemo(() => {
    if (!selectedSignal?.stop || !selectedSignal?.tradeDirection) return null;
    return { price: selectedSignal.stop, pctBelow: selectedSignal.stopPct,
      direction: selectedSignal.tradeDirection };
  }, [selectedSignal]);
  const backtestInfo = useMemo(() => safeCalc(() => {
    const bt = analysis?.backtest;
    if (!bt || !bt.samples || bt.samples < 8) return null;
    if (!selectedSignal?.tradeDirection) return null;
    const side = selectedSignal.tradeDirection === 'down' ? bt.sell : bt.buy;
    if (!side || side.total < 8 || side.edge === null || side.edge === undefined) return null;
    return { rate: side.rate, edge: side.edge, samples: side.total, base: selectedSignal.tradeDirection === 'down' ? 100 - bt.baseRate : bt.baseRate };
  }), [analysis, selectedSignal]);
  /*
   * The behaviour-conditioned replay rides on `analysis` — `analyze()` already
   * computed it from the SAME series during the poll, so this line adds no
   * request, no interval and no extra pass over the prices. Null (too little
   * history, or no bucket large enough to report) hides the block entirely.
   */
  const tapeEdge = useMemo(() => safeCalc(() => analysis?.behaviorEdge ?? null), [analysis]);
  const activeHorizons = useMemo(() => safeCalc(() => computeHorizonRisks({ series: priceSeries, analysis, intervalDays }), []), [priceSeries, analysis, intervalDays]);
  const layerRows = useMemo(() => {
    if (!read?.layers) return [];
    const order = ['technical', 'historical', 'structural', 'macro', 'derivatives'];
    return order
      .map((k) => ({ key: k, ...read.layers[k] }))
      .filter((l) => l && l.weight > 0);
  }, [read]);

  const watchedIds = useMemo(() => new Set(readWatchlist()), [watchVersion]);
  const pulseLive = Boolean(pulse && (pulse.source === 'live' || pulse.source === 'market-only'));
  const momentumCards = useMemo(
    () => [...globalSignals].sort((a, b) => Math.abs(b.score ?? 0) - Math.abs(a.score ?? 0)),
    [globalSignals]
  );

  return (
    <PageTransition className="page sic-page">
      {/* The band: a two-row cinema strip. Row 1 is identity — the animated
          SVG medallion, the title with its tagline tight beneath it, and the
          AI/live status. Row 2 is the rotating phrase as a full-width glass
          ticker (SignalsHeroWords spans every column), which is what keeps
          the box wide and short with no dead air between its sentences on
          any phone. The same-origin film fills the panel behind all of it;
          the drawn scene remains as the fallback. */}
      <motion.section className="sic-page-hero has-cinema" variants={riseIn} initial="hidden" animate="show">
        <SignalsHeroScene active={!still} />
        <span className="sic-hero-icon"><SignalsHeroMark /></span>
        <div className="sic-hero-copy">
          <h1>{t('signals.title')}</h1>
          <p className="sic-hero-tagline">{t('signals.hero.tagline')}</p>
        </div>
        <div className="sic-hero-status">
          <span className="sigh-ai">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="6" y="6" width="12" height="12" rx="2.5" />
              <rect x="10" y="10" width="4" height="4" rx="1" />
              <path d="M9 3.5V6M15 3.5V6M9 18v2.5M15 18v2.5M3.5 9H6M3.5 15H6M18 9h2.5M18 15h2.5" />
            </svg>
            {t('signals.aiPowered')}
          </span>
          <i className={pulseLive ? 'live' : 'offline'}>
            <b aria-hidden="true" />
            {t(`signals.intel.status.${pulseLive ? 'live' : pulse?.source === 'local' || pulse?.source === 'offline' ? 'offline' : 'unavailable'}`)}
          </i>
        </div>
        <SignalsHeroWords />
      </motion.section>

      {/* Each panel below is fed by its own poll; SectionGuard confines a
          bad payload to that panel and re-tries it on the next tick, instead
          of dropping the whole page into the crash screen. */}
      <SectionGuard resetKey={pulse?.at ?? pulse?.lastUpdate}>
        <PulseCard pulse={pulse} brief={brief} />
      </SectionGuard>

      <motion.section className="sic-workspace" variants={riseIn} initial="hidden" animate="show">
        <div className="sic-market-tabs" role="tablist" aria-label={t('signals.intel.assetPicker.marketLabel')}>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'all'}
            className={tab === 'all' ? 'active' : ''}
            onClick={() => { haptic?.('select'); setTab('all'); }}
          >
            <IconGlobe />
            <span>{t('signals.allTab')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'solana'}
            className={tab === 'solana' ? 'active' : ''}
            onClick={() => { haptic?.('select'); setTab('solana'); }}
          >
            <SolanaIcon />
            <span>{t('signals.solanaTab')}</span>
          </button>
        </div>

        <div className="segmented sic-horizon-tabs" role="group" aria-label={t('signals.intel.card.timeframe')}>
          {HORIZONS.map((item) => <button key={item.days} data-horizon={item.days} type="button" aria-pressed={horizon.days === item.days} className={horizon.days === item.days ? 'active' : ''} onClick={() => setHorizon(item)}>{item.days === 1 ? t('signals.intel.card.timeframeLabel', { d: 1 }) : t(item.days === 7 ? 'signals.horizon.weekly' : 'signals.horizon.monthly')}</button>)}
        </div>

        <SectionGuard resetKey={`${activeId}:${selectedSignal?.at ?? 'pending'}`}>
          <SelectedSignalCard
            coin={coin}
            tokenPicker={<TokenPicker coin={coin} options={tokenOptions} value={activeId} onChange={selectToken} coins={coins} />}
            signal={selectedSignal}
            now={qualityNow}
            analysis={analysis}
            series={priceSeries}
            timeframe={horizon.days}
            intervalDays={intervalDays}
            scanning={scanning}
            onRetry={refreshChart}
            watched={watchedIds.has(activeId)}
            whyLoading={why?.signal?.coin?.id === activeId && why?.loading}
            onWhy={openWhy}
            onWatch={(signal) => onCardAction('watch', signal)}
            onAlert={(signal) => onCardAction('alert', signal)}
          />
        </SectionGuard>

        <div className="sic-detail-box">
          <div className="sic-detail-tabs" role="tablist" aria-label={t('signals.intel.detailTabs.label')}>
            <button
              type="button"
              id="sic-detail-tab-breakdown"
              role="tab"
              aria-controls="sic-detail-panel"
              aria-selected={detailTab === 'breakdown'}
              className={detailTab === 'breakdown' ? 'active' : ''}
              onClick={() => setDetailTab('breakdown')}
            >
              <IconActivity />
              <span>{t('signals.breakdown')}</span>
            </button>
            <button
              type="button"
              id="sic-detail-tab-ai"
              role="tab"
              aria-controls="sic-detail-panel"
              aria-selected={detailTab === 'ai'}
              className={detailTab === 'ai' ? 'active' : ''}
              onClick={() => setDetailTab('ai')}
            >
              <IconSparkle />
              <span>{t('signals.aiOutlook')}</span>
            </button>
          </div>

          <div
            id="sic-detail-panel"
            className="sic-detail-panel"
            role="tabpanel"
            aria-labelledby={detailTab === 'breakdown' ? 'sic-detail-tab-breakdown' : 'sic-detail-tab-ai'}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={detailTab} initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -3 }} transition={{ duration: 0.16 }}>
                {detailTab === 'breakdown' ? (
                  <SectionGuard resetKey={`${activeId}:${analysis?.score ?? 'na'}`}>
                    <SignalBreakdown
                      analysis={analysis}
                      behavior={tokenBehavior}
                      activeHorizons={activeHorizons}
                      layerRows={layerRows}
                      perpForCoin={perpForCoin}
                      scenarios={scenarios}
                      horizon={horizon}
                      invalidation={invalidation}
                      backtestInfo={backtestInfo}
                      tapeEdge={tapeEdge}
                      consensus={selectedSignal?.consensus ?? null}
                      acceleration={selectedSignal?.acceleration ?? null}
                      hasOnchain={hasOnchain}
                      copyTradePlan={copyTradePlan}
                      onchainRows={onchainRows}
                    />
                  </SectionGuard>
                ) : (
                  <SectionGuard resetKey={`${activeId}:${outlook?.generatedAt ?? outlook?.model ?? 'na'}`}>
                    <AiAnalysisPanel outlook={outlook} aiLoading={aiLoading} aiError={aiError} horizon={horizon} setHorizon={setHorizon} onRefreshAi={refreshAiOutlook} />
                  </SectionGuard>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        <div className="sic-workspace-actions">
          <button type="button" className="sic-btn primary sic-create-intent" onClick={() => navigate(`/intent?to=${encodeURIComponent(coin?.symbol || '')}`)}><IconSparkle /><span>{t('signals.createIntent')}</span><span aria-hidden="true">↗</span></button>
          <button type="button" className="btn btn-ghost" onClick={() => navigate(`/coin/${activeId}`)}>{t('signals.viewChart')}</button>
        </div>
      </motion.section>

      <AdBanner slot="swap" />

      {/* Markets tick every 30s, so a price/row change is the earliest
          self-heal for whatever panel input went bad. */}
      <SectionGuard resetKey={`${coins?.length ?? 0}:${Math.round(coins?.[0]?.price ?? 0)}:${history.length}`}>
        <IntelligenceHub
          early={early}
          sm={sm}
          momentumCards={momentumCards}
          portfolioImpactData={portfolioImpactData}
          portfolioContext={{ coin, classification: selectedSignal?.classification,
            volatilityPct: analysis?.indicators?.volatility != null ? analysis.indicators.volatility * Math.sqrt(horizon.days / 365) : null,
            scenario: scenarios, tradeDirection: selectedSignal?.tradeDirection, stopPct: selectedSignal?.stopPct }}
          history={history}
          prices={priceMap}
        />
      </SectionGuard>

      <div className="sic-indicator-guide">
        <InfoBox title={t('signals.disclaimerTitle')} tone="info" id="signals-disclaimer" icon={<IconActivity />}>
          <div className="sic-guide-tags" aria-hidden="true">{['RSI', 'MACD', 'BOLLINGER', 'MA'].map((name) => <span key={name}>{name}</span>)}</div>
          <p>{t('signals.intel.disclaimer')} — {t('signals.disclaimer')}</p>
        </InfoBox>
      </div>

      {/* A dead modal closes instead of taking the page with it. resetKey so
          the NEXT open retries: without it the guard would sit in its error
          state for the rest of the session and every later tap on Why or the
          bell would do nothing at all — a crash once, then a silent dead
          button. A fresh open is a fresh render of the modal with new data. */}
      <SectionGuard resetKey={why ? String(why?.signal?.coin?.id ?? 'open') : 'closed'} onError={() => setWhy(null)}>
        <WhyModal why={why} onClose={() => setWhy(null)} />
      </SectionGuard>
      <SectionGuard resetKey={alertFor ? String(alertFor) : 'closed'} onError={() => setAlertFor(null)}>
        <AlertSheet
          symbol={alertFor}
          current={alertFor && String(alertFor).toUpperCase() === String(coin?.symbol || '').toUpperCase()
            ? {
              price: Number(coin?.current_price ?? coin?.price ?? analysis?.price) || null,
              confidence: Number(selectedSignal?.confidence) || null,
              riskScore: Number(selectedSignal?.riskScore ?? analysis?.riskScore) || null
            }
            : null}
          onClose={() => setAlertFor(null)}
        />
      </SectionGuard>
    </PageTransition>
  );
}
