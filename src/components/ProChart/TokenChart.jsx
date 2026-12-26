import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import '../../i18n/tokenDetail';
import ProChart from './ProChart';
import CoinLogo from '../CoinLogo';
import { useVolumeSeries } from '../../hooks/useMarket';
import { getSimplePrices } from '../../lib/api';
import {
  abortForecast,
  deviceSupport,
  downloadEstimate,
  forecastChangePct,
  forgetModel,
  modelState,
  prepareModel,
  runForecast,
  rememberForecastRead
} from '../../lib/kronosLocal/client.js';
import KronosResearchPanel from '../KronosResearchPanel';
import { inspectForecastInput, forecastResearch, forecastInputIssue } from '../../lib/kronosLocal/forecastResearch.js';
import { MIN_CANDLES } from '../../lib/kronosLocal/infer.js';
import {
  alignVolumeToCandles,
  candleSignature,
  candleSpacingMs,
  fibLevels as makeFibLevels,
  intervalLabel,
  pricePrecision,
  rangePosition,
  toCandles,
  windowStats
} from '../../lib/proChartMath';
import { fmtCompact, fmtPrice } from '../../lib/format';
import '../../styles/pro-chart.css';

async function evaluateLocalForecast(candles, options) {
  // Cancellation terminates the worker, so a later explicit evaluation must
  // recreate its sessions before dispatching. The downloaded model is reused.
  await prepareModel({ signal: options.signal });
  return runForecast(candles, options);
}

/**
 * TOKENCHART — the professional candlestick terminal on the coin page.
 * ---------------------------------------------------------------------------
 * ─── THE ASK ────────────────────────────────────────────────────────────────
 * «در صفحه هر توکن نمودار شمعی خیلی حرفه‌ای کن و دکمه بذار کوچک که وقتی
 * می‌زنیم به صورت تمام‌صفحه افقی نمودار بیاد و همه ابزارهای تحلیلی را داشته
 * باشد».
 *
 * Two surfaces, one engine:
 *
 *   • INLINE — the card on the coin page. Candles, MA(7)/MA(25), a live
 *     crosshair legend, and a SMALL expand button. No volume pane, because a
 *     volume pane needs a second request and most visits never expand.
 *   • FULL SCREEN — the same chart at full height, in landscape where the
 *     browser allows it, with the analysis toolbox: MA 7/25/99, EMA 21/55,
 *     Bollinger bands, 24h volume, RSI, MACD, Fibonacci, saveable price
 *     levels, a two-tap measure tool, log scale, grid, zoom presets, a PNG
 *     snapshot and a reset.
 *
 * ─── WHY THE TOOLBOX IS NOT ONE BIG COMPONENT ───────────────────────────────
 * All of it is state this component owns and options the chart applies; the
 * engine (ProChart) knows nothing about which button toggled what. That split
 * means the inline and full-screen views cannot drift: same state, same
 * persisted preferences, same rendering.
 *
 * ─── WHAT THE READER'S CHOICES SURVIVE ──────────────────────────────────────
 * Overlay/pane choices persist in localStorage, so the terminal opens the way
 * it was left. Price levels persist PER COIN — a support line you drew on ETH
 * has no meaning on DOGE, and showing it there would be worse than showing
 * nothing. Everything else (range, zoom) resets on navigation, which is what
 * you want: a zoom from last week is not a view of today.
 *
 * ─── FULL SCREEN, AND THE PART BROWSERS REFUSE ──────────────────────────────
 * Tapping expand asks for real fullscreen + landscape orientation INSIDE the
 * click handler (both APIs require a user gesture and both refuse without
 * one). iOS Safari has no element fullscreen and no orientation lock, and an
 * embedded preview frame blocks both — so neither failure is allowed to be
 * fatal: the overlay is a fixed, full-viewport layer either way, and the
 * "rotate" control re-requests while explaining what happened if it cannot.
 */

const PREFS_KEY = 'fbt-prochart-prefs:v1';
const LEVELS_PREFIX = 'fbt-prochart-levels:v1:';

/**
 * The three main-series types the engine can build. Also the allow-list used
 * when a preference comes back out of localStorage.
 *
 * This constant is what the user report was about. `loadPrefs` validated the
 * STORED chart type against it, but the constant itself was never declared —
 * `useState(loadPrefs)` threw `ReferenceError: CHART_TYPES is not defined`
 * during the first render for every reader who had ever opened the terminal,
 * and `/coin/:id` fell straight through to RouteBoundary's
 * «این صفحه به مشکل خورد» card. A brand-new visitor had no stored prefs, so
 * the default branch never reached that line and the page looked fine — which
 * is why it read as "sometimes, on the token page".
 */
const CHART_TYPES = ['candles', 'line', 'area'];

const DEFAULT_PREFS = {
  chartType: 'candles',
  overlays: { ma: { 7: true, 25: true, 99: false }, ema: { 21: false, 55: false }, bb: false, fib: false },
  panes: { volume: true, rsi: false, macd: false },
  settings: { log: false, grid: true, hollowCandles: false }
};

const storage = {
  get(key, fallback) {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return fallback;
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* private mode, quota — a preference that cannot be saved is not fatal */
    }
  }
};

/** Human byte size for the download prompt ("33.4 MB", "۱٬۲۰۰ KB" is not a
 *  thing anyone reads on a phone plan). */
function fmtBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

/**
 * Error code → i18n key. The engine returns machine codes (EngineError /
 * KronosStorageError) and the UI is the only place that knows how to say them
 * in a reader's language. An unknown code falls back to a generic sentence —
 * never to the raw code.
 */
const FORECAST_ERROR_MESSAGES = {
  DEVICE_UNSUPPORTED: 'coin.pro.forecastUnsupported',
  SESSION_FAILED: 'coin.pro.forecastBackendFailed',
  CACHE_UNAVAILABLE: 'coin.pro.forecastNoStorage',
  MODEL_NOT_HOSTED: 'coin.pro.forecastHostMissing',
  MANIFEST_UNREACHABLE: 'coin.pro.forecastDownloadFailed',
  MANIFEST_INVALID: 'coin.pro.forecastDownloadFailed',
  MODEL_FILE_UNREACHABLE: 'coin.pro.forecastDownloadFailed',
  MODEL_FILE_CORRUPT: 'coin.pro.forecastCorrupt',
  MODEL_FILE_TRUNCATED: 'coin.pro.forecastCorrupt',
  MODEL_NOT_DOWNLOADED: 'coin.pro.forecastDownloadFailed',
  OUT_OF_MEMORY: 'coin.pro.forecastOOM',
  WORKER_CRASHED: 'coin.pro.forecastOOM',
  WORKER_TIMEOUT: 'coin.pro.forecastUnavailable',
  MODEL_NOT_READY: 'coin.pro.forecastUnavailable',
  BUSY: 'coin.pro.forecastBusy',
  CANCELLED: 'coin.pro.forecastCancelled',
  WORKER_CANCELLED: 'coin.pro.forecastCancelled',
  INSUFFICIENT_CANDLES: 'coin.pro.forecastShortHistory',
  CONTEXT_TOO_LARGE: 'coin.pro.forecastShortHistory',
  INVALID_HISTORY: 'coin.pro.forecastInvalidOutput',
  CONFLICTING_CANDLES: 'coin.pro.forecastInvalidOutput',
  IRREGULAR_HISTORY: 'coin.pro.forecastShortHistory',
  INVALID_PROJECTION: 'coin.pro.forecastInvalidOutput',
  INVALID_TIME_AXIS: 'coin.pro.forecastInvalidOutput',
  FORECAST_FAILED: 'coin.pro.forecastUnavailable'
};

/** HTTP failures from a dead host use the existing download sentence — no new key. */
function forecastErrorMessageKey(code) {
  if (FORECAST_ERROR_MESSAGES[code]) return FORECAST_ERROR_MESSAGES[code];
  if (typeof code === 'string' && (code.startsWith('MODEL_FILE_HTTP_') || code.startsWith('MANIFEST_HTTP_'))) {
    return FORECAST_ERROR_MESSAGES.MODEL_FILE_UNREACHABLE;
  }
  return 'coin.pro.forecastUnavailable';
}

/**
 * Read the persisted preferences, DEFENSIVELY.
 *
 * `localStorage` is user-writable and survives every deploy, so whatever is in
 * there has to be treated as untrusted input: a half-written blob, an old
 * shape from a previous build, a JSON string that parses to `null`, or panes
 * stored as strings. Each field is validated on its own and anything that does
 * not make sense falls back to the default — the terminal then just opens in
 * its default state, which is infinitely better than the whole coin page
 * turning into an error card because a preference was odd.
 */
function loadPrefs() {
  const stored = storage.get(PREFS_KEY, null);
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return DEFAULT_PREFS;

  const bool = (value, fallback) => (typeof value === 'boolean' ? value : fallback);
  const ma = stored.overlays?.ma;
  const ema = stored.overlays?.ema;
  const panes = stored.panes;
  const settings = stored.settings;
  const obj = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});

  const maPrefs = obj(ma);
  const emaPrefs = obj(ema);
  const panePrefs = obj(panes);
  const settingPrefs = obj(settings);

  return {
    chartType: CHART_TYPES.includes(stored.chartType) ? stored.chartType : DEFAULT_PREFS.chartType,
    overlays: {
      ma: {
        7: bool(maPrefs[7], DEFAULT_PREFS.overlays.ma[7]),
        25: bool(maPrefs[25], DEFAULT_PREFS.overlays.ma[25]),
        99: bool(maPrefs[99], DEFAULT_PREFS.overlays.ma[99])
      },
      ema: {
        21: bool(emaPrefs[21], DEFAULT_PREFS.overlays.ema[21]),
        55: bool(emaPrefs[55], DEFAULT_PREFS.overlays.ema[55])
      },
      bb: bool(stored.overlays?.bb, DEFAULT_PREFS.overlays.bb),
      fib: bool(stored.overlays?.fib, DEFAULT_PREFS.overlays.fib)
    },
    panes: {
      volume: bool(panePrefs.volume, DEFAULT_PREFS.panes.volume),
      rsi: bool(panePrefs.rsi, DEFAULT_PREFS.panes.rsi),
      macd: bool(panePrefs.macd, DEFAULT_PREFS.panes.macd)
    },
    settings: {
      log: bool(settingPrefs.log, DEFAULT_PREFS.settings.log),
      grid: bool(settingPrefs.grid, DEFAULT_PREFS.settings.grid),
      hollowCandles: bool(settingPrefs.hollowCandles, false)
    }
  };
}

/** Height for the SVG fallback inside the terminal: most of the viewport,
 *  because that is the room the real engine would have filled. Browser-only,
 *  and only used when the engine could not mount. */
function expandedFallbackHeight() {
  const viewport = typeof window !== 'undefined' && Number.isFinite(window.innerHeight) ? window.innerHeight : 640;
  return Math.max(240, Math.round(viewport * 0.55));
}

function ExpandIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

function RotateIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 9.5A9 9 0 0 1 20 12M20.5 14.5A9 9 0 0 1 4 12" />
      <path d="M3.5 4.5v5h5M20.5 19.5v-5h-5" />
    </svg>
  );
}

/*
 * Small, current-colour glyphs for the forecast HUD. Icons rather than emoji:
 * emoji change width and baseline between iOS, Android and desktop, which is
 * the last thing a compact toolbar needs.
 */
function AiSparkIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3.2l1.5 4.3 4.3 1.5-4.3 1.5L12 14.8l-1.5-4.3-4.3-1.5 4.3-1.5L12 3.2Z" />
      <path d="M18.5 15.5l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2Z" />
      <path d="M5.5 16.5l.5 1.4 1.4.5-1.4.5-.5 1.4-.5-1.4-1.4-.5 1.4-.5.5-1.4Z" />
    </svg>
  );
}

function RetryIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 11a8 8 0 1 0-2.3 6" />
      <path d="M20 5v6h-6" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 7h16M9 7V4.5h6V7M6 7l1 13h10l1-13M10 11v6M14 11v6" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="7" y="7" width="10" height="10" rx="1.5" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v11m0 0 4-4m-4 4-4-4M4 18v2h16v-2" />
    </svg>
  );
}

/**
 * One compact, icon-first action for EVERY forecast state. `aria-label` and
 * `title` keep the button named for screen readers and mouse users alike.
 */
function FcAction({ label, icon = 'retry', tone = 'ghost', testId, onClick, ...rest }) {
  const glyph = icon === 'trash' ? <TrashIcon />
    : icon === 'stop' ? <StopIcon />
      : icon === 'download' ? <DownloadIcon />
        : <RetryIcon />;
  return (
    <button
      type="button"
      className={`pc-fc-btn pc-fc-btn--${tone}`}
      onClick={onClick}
      aria-label={label}
      title={label}
      data-testid={testId}
      {...rest}
    >
      <span className="pc-fc-btn-ico" aria-hidden="true">{glyph}</span>
      <span className="pc-fc-btn-label">{label}</span>
    </button>
  );
}

/**
 * The card's identity row: a violet spark mark, the provenance tag, the model
 * id, and (optionally) a spinner or the compact action buttons. Sharing this
 * row is what keeps the download prompt, the progress state, the error state
 * and the result badge looking like ONE component rather than four boxes.
 */
function FcHead({ tag, tagTone = 'is-local', model = '', busy = false, onCollapse, collapseLabel, children }) {
  return (
    <div className="pc-fc-head">
      <span className={`pc-fc-mark${busy ? ' is-busy' : ''}`} aria-hidden="true"><AiSparkIcon /></span>
      <div className="pc-fc-title">
        <span className={`pc-fc-tag ${tagTone}`}>{tag}</span>
        {model ? <span className="pc-fc-model mono" dir="ltr">{model}</span> : null}
      </div>
      <div className="pc-fc-tools">
        {busy ? <span className="pc-spinner" aria-hidden="true" /> : null}
        {children}
        {/*
         * The way back out of the peek. Without it the ONLY control that
         * removes the card is the toolbar chip — which the card may be
         * sitting on top of, on the very screens where the peek exists.
         * A panel that covers its own off-switch is a trap, not a HUD.
         */}
        {onCollapse ? (
          <button
            type="button"
            className="pc-fc-btn pc-fc-btn--icon"
            onClick={onCollapse}
            aria-label={collapseLabel}
            title={collapseLabel}
            data-testid="forecast-collapse"
          >
            <span className="pc-fc-btn-ico" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 9l6 6 6-6" />
              </svg>
            </span>
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** One toggle chip. Buttons, not checkboxes: this is a toolbar. */
function Chip({ active, onClick, children, title, tone, disabled = false, busy = false, ...rest }) {
  return (
    <button
      type="button"
      className={`pc-chip${active ? ' is-on' : ''}${tone ? ` pc-chip--${tone}` : ''}`}
      onClick={onClick}
      disabled={disabled}
      aria-busy={busy || undefined}
      {...rest}
      aria-pressed={Boolean(active)}
      title={title || undefined}
    >
      {children}
    </button>
  );
}

function OHLC({ bar, t, volumeLabel, projected = false }) {
  if (!bar) return <span className="pc-legend-empty">—</span>;
  const up = bar.close >= bar.open;
  const chg = bar.open > 0 ? ((bar.close - bar.open) / bar.open) * 100 : 0;
  const digits = pricePrecision(bar.close);
  const show = (v) => (Number.isFinite(v) ? v.toFixed(digits) : '—');
  return (
    <span className="pc-ohlc mono">
      {projected ? <span className="pc-ohlc-projected">{t('coin.pro.forecast')}</span> : null}
      <span><em>{t('coin.pro.o')}</em>{show(bar.open)}</span>
      <span><em>{t('coin.pro.h')}</em>{show(bar.high)}</span>
      <span><em>{t('coin.pro.l')}</em>{show(bar.low)}</span>
      <span><em>{t('coin.pro.c')}</em>{fmtPrice(bar.close)}</span>
      <span className={up ? 'up' : 'down'}>{chg >= 0 ? '+' : ''}{chg.toFixed(2)}%</span>
      {Number.isFinite(bar.volume) ? (
        <span className="pc-vol"><em>{volumeLabel}</em>{fmtCompact(bar.volume)}</span>
      ) : null}
    </span>
  );
}

export default function TokenChart({
  data,
  symbol = '',
  coin = null,
  coinId = '',
  height = 300,
  range,
  ranges = [],
  onRangeChange,
  loading = false
}) {
  const { t, i18n } = useTranslation();
  const uid = useId();
  /*
   * Two refs, not one. The inline chart and the full-screen chart both use
   * the engine, and a single ref would be overwritten by whichever mounted
   * last — so closing the terminal would leave the inline chart unreachable
   * for zoom/fit and the "reset" chip would act on nothing.
   */
  const inlineChartRef = useRef(null);
  const fsChartRef = useRef(null);
  const expandBtnRef = useRef(null);
  const closeBtnRef = useRef(null);
  const dialogRef = useRef(null);
  const [expanded, setExpanded] = useState(false);
  /*
   * ─── THE AI BUTTON EXISTS IN TWO ROOMS. NOT IN ONE, NOT IN THREE ────────
   * «دکمه AI باید باشد حتما، اما وقتی دکمه بک می‌زنی و صفحه شمعی در حالت
   *  عمودی هست نباید باشد».
   *
   *   1. the INLINE card on the token page — while the terminal is CLOSED;
   *   2. the full-screen terminal — always, whether the browser agreed to
   *      rotate it (landscape) or refused (portrait, `orientation.lock`
   *      rejected, Esc out of native fullscreen).
   *
   * …and nowhere else. Exactly one live toggle on screen at a time, and the
   * terminal never has zero. The previous rule treated a short landscape
   * terminal as a place where the forecast could not exist at all: opening
   * the chart on a phone made the AI chip — and any projection already on
   * the candles — vanish, and rotating back brought it up switched OFF. The
   * reader read that as «دکمه‌اش را محو کردی، برگردون», correctly. The chip is
   * one row tall and never needed the room the rule was reserving; the height
   * problem was the RESULT CARD, and that is now solved by the card alone
   * (`forecastCollapsed` + the `pc-fs-hud` block in pro-chart.css).
   */
  /*
   * A collapsed card is a PEEK: two lines and the number it exists for. Only
   * a SHORT viewport starts that way — there the terminal genuinely cannot
   * spare six rows — and the reader's own chevron then wins until the screen
   * actually changes shape (see the `viewKey` effect below). On a tall screen
   * the full card is shown, because hiding detail it can afford is not a fix.
   * The CARD changes size; the FEATURE never changes availability.
   */
  const [peekChoice, setPeekChoice] = useState(null);
  const [shortViewport, setShortViewport] = useState(() => (
    typeof window !== 'undefined' && Number.isFinite(window.innerHeight) ? window.innerHeight <= 640 : false
  ));
  const [viewKey, setViewKey] = useState(() => (
    typeof window !== 'undefined'
      ? `${window.innerWidth}x${window.innerHeight}${window.innerHeight > window.innerWidth ? 'p' : 'l'}`
      : ''
  ));
  const forecastCollapsed = typeof peekChoice === 'boolean' ? peekChoice : shortViewport;
  /* Room 1 is a page that scrolls: the full card costs a scroll there, not a
     candle. It is whole unless the reader collapses it themselves, on the
     device they are holding. */
  const inlinePeekClass = peekChoice === true ? ' pc-fc--peek' : '';
  /* Whichever chart is on screen owns the imperative handle. */
  const chartRef = expanded ? fsChartRef : inlineChartRef;
  const [prefs, setPrefs] = useState(loadPrefs);
  const [levels, setLevels] = useState(() => storage.get(`${LEVELS_PREFIX}${coinId}`, []));
  const [tool, setTool] = useState('none');
  const [measure, setMeasure] = useState({ a: null, b: null });
  const [hover, setHover] = useState(null);
  const [stats, setStats] = useState(null);
  const [snapshotNote, setSnapshotNote] = useState('');
  /* Live spot tick for the forming candle (polled below). `liveAt` drives
     the LIVE badge: a tick older than ~45s is history, not "live". */
  const [livePrice, setLivePrice] = useState(null);
  const [liveAt, setLiveAt] = useState(0);
  /*
   * ─── FORECAST: ON THIS DEVICE, NOT ON A SERVER ─────────────────────────
   * The projection is computed by the Kronos model running INSIDE the
   * browser (Web Worker + ONNX Runtime Web). Nothing is posted anywhere; the
   * only network work this feature ever does is downloading the model files,
   * once, after the reader presses a button that names the size.
   *
   * Every state below is keyed by `forecastKey` (coin + range + last bar +
   * horizon) so a late answer for another coin can never paint this chart.
   */
  const [forecastOn, setForecastOn] = useState(false);
  const [forecastPhase, setForecastPhase] = useState('idle');
  const [forecastResult, setForecastResult] = useState(null);
  const [forecastHorizon, setForecastHorizon] = useState('auto');
  const [forecastRefresh, setForecastRefresh] = useState({ key: '', nonce: 0 });
  const [forecastEngineFailed, setForecastEngineFailed] = useState(false);
  const [forecastEstimate, setForecastEstimate] = useState(null);
  const [forecastProgress, setForecastProgress] = useState(null);
  const [forecastError, setForecastError] = useState('');
  const [forecastMeta, setForecastMeta] = useState(null);
  const [forecastSupport, setForecastSupport] = useState(null);
  const forecastAbortRef = useRef(null);

  const { chartType, overlays, panes, settings } = prefs;

  /*
   * Candles are memoised by SIGNATURE, not by array identity: the OHLC poll
   * hands back a fresh array every minute with the same bars, and rebuilding
   * the chart on that would throw away the reader's zoom once a minute.
   */
  const signature = candleSignature(data);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const candles = useMemo(() => toCandles(data), [signature]);
  const spacing = useMemo(() => candleSpacingMs(candles), [candles]);
  // lightweight-charts uses seconds; intervalLabel expects milliseconds.
  const interval = intervalLabel(spacing * 1000);
  const forecastInput = inspectForecastInput(data);
  const forecastInputRef = useRef(forecastInput);
  forecastInputRef.current = forecastInput;
  const predLen = forecastHorizon === 'auto'
    ? 12
    : Number(forecastHorizon);
  const forecastKey = `${coinId}:${range?.days ?? range?.key ?? ''}:${forecastInput.key}:${predLen}`;
  /*
   * The shape is PROVEN here, before render can touch it. The badge below
   * reads `forecast.candles.length`; when the worker client once handed back
   * its `{type:'result', result}` envelope instead of the forecast inside it,
   * `forecast` was truthy with `candles === undefined` and the whole token
   * page died on that read — «این صفحه به مشکل خورد» the moment the model
   * download finished. A value without a non-empty candles array is simply
   * "no forecast yet", whatever produced it.
   */
  const forecastData = forecastResult?.key === forecastKey ? forecastResult.data : null;
  const forecast = forecastOn && Array.isArray(forecastData?.candles) && forecastData.candles.length
    ? forecastData
    : null;
  const forecastBusy = forecastOn && ['checking', 'downloading', 'preparing', 'running'].includes(forecastPhase);
  // eslint-disable-next-line no-unused-vars
  const forecastState = !forecastOn
    ? 'idle'
    : forecast ? 'ready' : forecastBusy ? 'loading' : forecastPhase;


  const needVolume = expanded && panes.volume;
  const { data: volumeRaw, loading: volumeLoading } = useVolumeSeries(needVolume && coinId ? coinId : null, range?.days ?? 30);
  const volume = useMemo(
    () => (needVolume ? alignVolumeToCandles(volumeRaw, candles) : []),
    [needVolume, volumeRaw, candles]
  );
  const volumeReady = volume.length > 0;

  /* Levels are per coin: reload when the page navigates to another token. */
  useEffect(() => {
    setLevels(storage.get(`${LEVELS_PREFIX}${coinId}`, []));
  }, [coinId]);

  useEffect(() => {
    storage.set(PREFS_KEY, prefs);
  }, [prefs]);

  useEffect(() => {
    storage.set(`${LEVELS_PREFIX}${coinId}`, levels);
  }, [levels, coinId]);

  const lastBar = candles.length ? candles[candles.length - 1] : null;
  const shownBar = hover ?? lastBar;
  const activeStats = stats ?? windowStats(candles);

  /* Keyed on the two NUMBERS, not the stats object: a fresh stats object
     lands on every pan frame, and a fib array with a new identity on every
     frame made the overlay effect tear down and recreate every price line
     while the reader was dragging. */
  const statsHigh = activeStats?.high;
  const statsLow = activeStats?.low;
  const fib = useMemo(() => {
    if (!overlays.fib || !Number.isFinite(statsHigh) || !Number.isFinite(statsLow)) return [];
    return makeFibLevels(statsHigh, statsLow);
  }, [overlays.fib, statsHigh, statsLow]);

  /*
   * ─── LIVE TICK ────────────────────────────────────────────────────────────
   * OHLC polls once a minute (server cache is 60s), which reads as a frozen
   * chart. The spot endpoint (/api/prices) is cached for 20s on both sides,
   * so polling it every 15s moves the forming candle with real feed prices
   * between candle polls — that is the «نمودار به صورت لایو حرکت کند» ask,
   * without inventing a single tick. A tick implausibly far from the last
   * close (>30%: wrong id, wrong currency, stale fixture data) is dropped:
   * drawing it would spike the candle with a price this market never saw.
   */
  const lastCloseRef = useRef(0);
  lastCloseRef.current = lastBar?.close ?? lastCloseRef.current;
  useEffect(() => {
    if (!coinId) return undefined;
    let stop = false;
    const tick = async () => {
      try {
        const rows = await getSimplePrices([coinId]);
        const spot = Number(rows?.[coinId]?.usd);
        if (stop || !Number.isFinite(spot) || spot <= 0) return;
        const lastClose = lastCloseRef.current;
        if (lastClose > 0 && Math.abs(spot / lastClose - 1) > 0.3) return;
        setLivePrice(spot);
        setLiveAt(Date.now());
      } catch { /* a missed tick is not an error state; the next one lands in 15s */ }
    };
    tick();
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') tick();
    }, 15000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stop = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [coinId]);

  /*
   * ─── THE LOCAL FORECAST PIPELINE ───────────────────────────────────────
   * Checking is free and silent; DOWNLOADING never happens on its own. The
   * reader is shown the size, presses a button, and can stop at any point.
   * A coin/range/horizon change aborts the previous run (the worker is
   * terminated, so no compute is left running behind a stale key).
   */
  const stopForecastWork = useCallback(() => {
    try { abortForecast(); } catch { /* worker already gone */ }
    const controller = forecastAbortRef.current;
    forecastAbortRef.current = null;
    if (controller) controller.abort();
  }, []);

  const failForecast = useCallback((error) => {
    if (error?.name === 'AbortError' || error?.code === 'WORKER_CANCELLED') {
      setForecastPhase('cancelled');
      return;
    }
    const code = error?.code || String(error?.message || 'FORECAST_FAILED');
    setForecastError(code);
    setForecastPhase(['INSUFFICIENT_CANDLES', 'IRREGULAR_HISTORY'].includes(code) ? 'needs-history' : 'error');
  }, []);

  const computeForecast = useCallback(async (controller, key, { prepared = false } = {}) => {
    const snapshot = forecastInputRef.current;
    setForecastPhase('preparing');
    try {
      if (snapshot.error) throw snapshot.error;
      const input = snapshot.input;
      if (!prepared) await prepareModel({
        signal: controller.signal,
        onPhase: (phase) => { if (!controller.signal.aborted && phase !== 'engine') setForecastPhase(phase === 'download' ? 'downloading' : 'preparing'); },
        onProgress: (progress) => { if (!controller.signal.aborted) setForecastProgress(progress); }
      });
      if (controller.signal.aborted) return;
      setForecastProgress(null);
      setForecastPhase('running');
      const payload = input.candles.map(c => ({ ...c, v: c.v ?? 0 }));
      const result = await runForecast(payload, {
        horizon: predLen, seed: 42,
        useCache: forecastRefresh.key !== key,
        signal: controller.signal
      });
      if (controller.signal.aborted) return;
      /*
       * Nothing unrenderable enters state. The client already guarantees the
       * flat shape (`normalizeForecastResult` in kronosLocal/client.js); this
       * is the second lock on the same door, because the first time this seam
       * drifted — the worker envelope leaking through as the "result" — the
       * failure mode was a full-page crash, not a wrong number. An enveloped
       * or candle-less reply becomes the named INVALID_PROJECTION panel with
       * a Retry button, and the chart underneath stays alive.
       */
      const data = Array.isArray(result?.candles) ? result : result?.result;
      if (!Array.isArray(data?.candles) || !data.candles.length) {
        failForecast({ code: 'INVALID_PROJECTION' });
        return;
      }
      const research = forecastResearch(input, data, predLen);
      setForecastMeta({
        backend: data.backend,
        ms: data.timing?.totalMs ?? 0,
        repaired: data.repaired ?? 0,
        cached: Boolean(data.cached),
        window: data.options?.window ?? payload.length
      });
      setForecastResult({ key, data: { ...data, candles: research.candles, research } });
      setForecastPhase('ready');
      setForecastError('');
      /*
       * Publish the direction so the Signals page can use this forecast as one
       * of its four planes — no request, no storage of candles, no model run
       * on that screen. The record is cleared it is for another asset (see
       * lastForecastRead), so a stale BTC reading can never colour an ETH
       * signal. `lastBar?.close` is the last REAL close, which is what the
       * forecast is judged against.
       */
      try {
        rememberForecastRead({
          assetId: input.stale ? null : (coinId || null),
          pct: forecastChangePct(data, input.anchor.c),
          horizon: predLen,
          backend: data?.backend ?? null
        });
      } catch { /* a forecast record must never take the chart down */ }
    } catch (error) {
      if (!controller.signal.aborted) failForecast(error);
    }
  }, [failForecast, predLen, forecastRefresh.key]);

  useEffect(() => {
    if (!forecastOn) {
      stopForecastWork();
      setForecastPhase('idle');
      setForecastError('');
      return undefined;
    }
    let alive = true;
    const controller = new AbortController();
    forecastAbortRef.current = controller;
    (async () => {
      if (forecastInputRef.current.error) throw forecastInputRef.current.error;
      const support = deviceSupport();
      setForecastSupport(support);
      if (!support.ok) {
        setForecastPhase('unsupported');
        return;
      }
      setForecastPhase('checking');
      const state = await modelState();
      if (!alive) return;
      if (state.state !== 'ready') {
        const estimate = await downloadEstimate();
        if (!alive) return;
        setForecastEstimate(estimate);
        setForecastPhase('needs-download');
        return;
      }
      await computeForecast(controller, forecastKey);
    })().catch((error) => { if (alive) failForecast(error); });
    return () => {
      alive = false;
      controller.abort();
      stopForecastWork();
    };
    // `forecastKey` covers coin + range + closed OHLCV content + horizon: changing any of
    // them re-checks (and re-runs) rather than showing another series' bars.
  }, [forecastOn, forecastKey, forecastRefresh, computeForecast, failForecast, stopForecastWork]);

  const downloadForecastModel = useCallback(async () => {
    stopForecastWork();
    const controller = new AbortController();
    forecastAbortRef.current = controller;
    const total = forecastEstimate?.modelBytes || 0;
    setForecastProgress({ loaded: 0, total, percent: 0, file: '' });
    setForecastPhase('downloading');
    try {
      await prepareModel({
        signal: controller.signal,
        onPhase: (phase) => { if (!controller.signal.aborted) setForecastPhase(phase === 'engine' ? 'preparing' : 'downloading'); },
        onProgress: (progress) => { if (!controller.signal.aborted) setForecastProgress(progress); }
      });
      if (controller.signal.aborted) return;
      setForecastProgress(null);
      await computeForecast(controller, forecastKey, { prepared: true });
    } catch (error) {
      if (!controller.signal.aborted) {
        setForecastProgress(null);
        failForecast(error);
      }
    }
  }, [computeForecast, failForecast, forecastEstimate, forecastKey, stopForecastWork]);

  const cancelForecast = useCallback(() => {
    stopForecastWork();
    setForecastProgress(null);
    setForecastPhase((phase) => (phase === 'downloading' || phase === 'preparing' || phase === 'running' ? 'cancelled' : phase));
  }, [stopForecastWork]);

  const deleteForecastModel = useCallback(async () => {
    stopForecastWork();
    setForecastResult(null);
    setForecastPhase('checking');
    try {
      await forgetModel();
      const estimate = await downloadEstimate();
      setForecastEstimate(estimate);
      setForecastPhase('needs-download');
    } catch (error) {
      failForecast(error);
    }
  }, [failForecast, stopForecastWork]);

  const toggleForecast = useCallback(() => {
    if (forecastOn) {
      stopForecastWork();
      setForecastResult(null);
      setForecastPhase('idle');
    }
    setForecastOn(!forecastOn);
  }, [forecastOn, stopForecastWork]);
  const retryForecast = useCallback(() => setForecastRefresh((value) => ({ key: forecastKey, nonce: value.nonce + 1 })), [forecastKey]);

  const toggleOverlay = useCallback((group, key) => {
    setPrefs((prev) => ({
      ...prev,
      overlays: {
        ...prev.overlays,
        [group]: typeof key === 'boolean'
          ? !prev.overlays[group]
          : { ...prev.overlays[group], [key]: !prev.overlays[group][key] }
      }
    }));
  }, []);

  const togglePane = useCallback((pane) => {
    setPrefs((prev) => ({ ...prev, panes: { ...prev.panes, [pane]: !prev.panes[pane] } }));
  }, []);

  const toggleSetting = useCallback((key) => {
    setPrefs((prev) => ({ ...prev, settings: { ...prev.settings, [key]: !prev.settings[key] } }));
  }, []);

  const setChartType = useCallback((type) => {
    setPrefs((prev) => (prev.chartType === type ? prev : { ...prev, chartType: type }));
  }, []);

  /*
   * Plain function, not a useCallback: `chartRef` is resolved from
   * `expanded` on every render, and a memoised closure would keep pointing at
   * the INLINE chart after the terminal opened — reset would then fit a chart
   * that is not on screen and leave the visible one zoomed in.
   */
  function resetAll() {
    setPrefs(DEFAULT_PREFS);
    setTool('none');
    setForecastOn(false);
    setMeasure({ a: null, b: null });
    chartRef.current?.fit();
  }

  /* ---------------- full screen lifecycle ---------------- */

  const unlockScreen = useCallback(() => {
    try {
      if (typeof document !== 'undefined' && document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen()?.catch?.(() => {});
      }
    } catch { /* noop */ }
    try {
      if (typeof screen !== 'undefined' && screen.orientation?.unlock) screen.orientation.unlock();
    } catch { /* noop */ }
  }, []);

  const closeExpanded = useCallback(() => {
    setExpanded(false);
    setTool('none');
    setMeasure({ a: null, b: null });
    unlockScreen();
    /* Focus goes back to the button that opened the dialog, not to <body>. */
    setTimeout(() => expandBtnRef.current?.focus?.({ preventScroll: true }), 0);
  }, [unlockScreen]);

  /* If the component unmounts while expanded (e.g. CoinDetail swaps this
     terminal out when the candle feed for a new range comes back empty),
     do not leave the browser locked in native fullscreen + landscape with
     no chart left to close it. */
  const expandedRef = useRef(false);
  expandedRef.current = expanded;
  useEffect(() => () => {
    if (expandedRef.current) unlockScreen();
  }, [unlockScreen]);

  /*
   * Orientation, as a piece of live state rather than a one-off guess.
   *
   * The "hold the phone sideways" note used to be decided ONCE, inside the tap
   * handler, from window.innerWidth/innerHeight — so it was already stale in
   * the two cases that matter: the reader turns the phone after the note
   * appears (it stays), and the reader who opens the terminal in landscape on
   * a device that then refuses a rotation gets no note at all. Tracking the
   * media query also means the note clears itself the moment the phone is
   * actually turned, instead of needing a second tap.
   */
  const [portrait, setPortrait] = useState(
    () => typeof window !== 'undefined' && Boolean(window.innerHeight > window.innerWidth)
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const query = window.matchMedia('(orientation: portrait)');
    const read = () => setPortrait(Boolean(query.matches));
    read();
    /* Safari <14 has no addEventListener on a MediaQueryList. */
    if (query.addEventListener) {
      query.addEventListener('change', read);
      return () => query.removeEventListener('change', read);
    }
    query.addListener?.(read);
    return () => query.removeListener?.(read);
  }, []);

  /*
   * One listener for the two facts the layout needs: is the viewport SHORT
   * (no room for a six-row card) and did it actually change (a rotation, a
   * resize, leaving native fullscreen, a split-screen drag). Both are read
   * from the real viewport rather than guessed inside the tap handler, so a
   * browser that refuses `orientation.lock` — iOS, every embedded frame —
   * still gets the same layout decision as one that accepts it.
   *
   * `viewKey` also re-arms the card's open/collapsed choice: a choice made
   * on a portrait phone must not force a collapsed card onto a wide desktop,
   * and a preference saved on one coin must not leak onto another.
   */
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const read = () => {
      const height = Number.isFinite(window.innerHeight) ? window.innerHeight : 0;
      const width = Number.isFinite(window.innerWidth) ? window.innerWidth : 0;
      setShortViewport(height > 0 && height <= 640);
      setViewKey(`${width}x${height}${height > width ? 'p' : 'l'}`);
    };
    read();
    window.addEventListener('resize', read);
    window.addEventListener('orientationchange', read);
    window.addEventListener('fullscreenchange', read);
    return () => {
      window.removeEventListener('resize', read);
      window.removeEventListener('orientationchange', read);
      window.removeEventListener('fullscreenchange', read);
    };
  }, []);

  /* A new screen may contradict a choice made for the previous one — the
     explicit choice loses, the layout rule wins, and the next press is
     remembered again. So an OPEN card never leaves a reader stuck with a
     two-line sliver after a rotation, and a collapsed one never stays
     collapsed on a desktop that can show the whole thing. */
  useEffect(() => {
    setPeekChoice(null);
  }, [viewKey]);

  /*
   * A press pins the card until the viewport changes. Deliberately NOT
   * persisted: a preference saved while testing on a laptop must not decide
   * the height of the card on a phone, and «همیشه بسته باشد» is not a state
   * this card can be allowed to reach — it would hide the projection the
   * reader just paid a 33 MB download for.
   */
  const setForecastPeek = useCallback((collapsed) => {
    setPeekChoice(collapsed);
  }, []);

  /*
   * The note is DERIVED: it exists exactly while the terminal is open, on a
   * phone that is being held upright. Storing it in state meant every path
   * that opened the terminal in portrait had to remember to set it, and the
   * one that closed it had to remember to clear it — the fullscreenchange
   * listener wrote `tapRotate` and closing never removed it, so the next open
   * could show last session's sentence.
   */
  const rotationHint = expanded && portrait ? t('coin.pro.rotateHint') : '';

  /*
   * NOTHING HERE TURNS THE FORECAST OFF ANY MORE.
   *
   * There used to be an effect that, on rotation into short landscape,
   * aborted the run, dropped the projection and set the toggle to OFF —
   * "rotation is a real feature boundary". It was the other half of the
   * report: a projection the reader asked for disappeared the moment the
   * screen changed shape, and came back switched off. The feature is
   * available in every orientation now; what changes is only how much of the
   * RESULT CARD is drawn (`forecastCollapsed`), never whether the model runs.
   * Work already in flight is aborted for a real reason — coin, range or
   * horizon changed — in the pipeline effect above.
   */

  async function openExpanded() {
    setExpanded(true);
    setHover(null);
    /*
     * Both calls are inside the gesture on purpose — requestFullscreen and
     * orientation.lock reject when they are not, and the rejection is
     * expected on iOS and in embedded frames. The overlay is the real
     * experience; these two only make it feel native where they exist.
     */
    try {
      const root = document.documentElement;
      if (root?.requestFullscreen && !document.fullscreenElement) {
        await root.requestFullscreen({ navigationUI: 'hide' });
      }
    } catch { /* unsupported / not allowed */ }
    try {
      if (typeof screen !== 'undefined' && screen.orientation?.lock) {
        await screen.orientation.lock('landscape');
      }
    } catch { /* unsupported / not allowed — `rotationHint` already says so */ }
  }

  async function requestLandscape() {
    try {
      const root = document.documentElement;
      if (root?.requestFullscreen && !document.fullscreenElement) {
        await root.requestFullscreen({ navigationUI: 'hide' });
      }
    } catch { /* noop */ }
    try {
      if (typeof screen !== 'undefined' && screen.orientation?.lock) {
        await screen.orientation.lock('landscape');
      }
    } catch { /* noop */ }
  }

  useEffect(() => {
    if (!expanded) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.classList.add('pc-no-scroll');
    const focusTimer = setTimeout(() => closeBtnRef.current?.focus?.({ preventScroll: true }), 30);

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeExpanded();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = dialogRef.current.querySelectorAll(
        'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      clearTimeout(focusTimer);
      document.body.style.overflow = previousOverflow;
      document.documentElement.classList.remove('pc-no-scroll');
      window.removeEventListener('keydown', onKeyDown, true);
    };
    /*
     * `t` is a dependency on purpose: a reader who switches language while the
     * terminal is open must get the new strings. `rotationHint` is derived
     * from `t`, and this effect is where the accessibility labels, the focus
     * trap and the scroll lock live, so re-running it on a language change is
     * harmless and keeps everything in the current language.
     */
  }, [expanded, closeExpanded, t]);

  /* ---------------- tools ---------------- */

  const addLevel = useCallback((price) => {
    if (!Number.isFinite(price) || price <= 0) return;
    setLevels((prev) => [...prev, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, price }]);
  }, []);

  const onChartClick = useCallback((point) => {
    if (!point || !Number.isFinite(point.price)) return;
    if (tool === 'level') {
      addLevel(point.price);
      setTool('none');
      return;
    }
    if (tool === 'measure') {
      setMeasure((prev) => {
        if (!prev.a) return { a: point, b: null };
        return { a: prev.a, b: point };
      });
    }
  }, [tool, addLevel]);

  const measureInfo = useMemo(() => {
    if (!measure.a || !measure.b) return null;
    const p0 = measure.a.price;
    const p1 = measure.b.price;
    const deltaPct = p0 > 0 ? ((p1 - p0) / p0) * 100 : 0;
    const bars = spacing > 0 && measure.a.time && measure.b.time
      ? Math.round(Math.abs(measure.b.time - measure.a.time) / (spacing / 1000))
      : null;
    return { p0, p1, deltaPct, bars, up: p1 >= p0 };
  }, [measure, spacing]);

  function downloadSnapshot() {
    const canvas = chartRef.current?.screenshot?.();
    if (!canvas) {
      setSnapshotNote(t('coin.pro.snapshotFailed'));
      setTimeout(() => setSnapshotNote(''), 2600);
      return;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `${(symbol || 'chart').toUpperCase()}-${range?.key ?? ''}-${stamp}.png`;
    const save = (url, revoke) => {
      try {
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setSnapshotNote(t('coin.pro.snapshotSaved'));
      } catch {
        setSnapshotNote(t('coin.pro.snapshotFailed'));
      }
      if (revoke) setTimeout(() => URL.revokeObjectURL(url), 4000);
      setTimeout(() => setSnapshotNote(''), 2600);
    };
    try {
      /* toBlob + object URL: a multi-megapixel data: URL is exactly what
         mobile browsers choke on (or silently drop) as an <a download>. */
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob((blob) => {
          if (blob) save(URL.createObjectURL(blob), true);
          else save(canvas.toDataURL('image/png'), false);
        }, 'image/png');
      } else {
        save(canvas.toDataURL('image/png'), false);
      }
    } catch {
      setSnapshotNote(t('coin.pro.snapshotFailed'));
      setTimeout(() => setSnapshotNote(''), 2600);
    }
  }

  /* ---------------- rendering ---------------- */

  const hasCandles = candles.length >= 2;
  /* Header price: the bar under the crosshair when there is one, otherwise
     the freshest number we honestly have — live spot first, last close next. */
  const price = hover?.close ?? livePrice ?? lastBar?.close ?? 0;
  const isLive = livePrice != null && Date.now() - liveAt < 45000;
  const liveBadge = isLive ? (
    <span className="pc-live" title={t('coin.pro.live')}>
      <i aria-hidden="true" />{t('coin.pro.live')}
    </span>
  ) : null;
  const sessionChange = activeStats?.changePct ?? 0;
  const up = sessionChange >= 0;
  const legendId = `pc-legend-${uid}`;

  /**
   * Timeframe labels, translated.
   *
   * The rail used to print the raw `1D / 7D / 30D / 90D / 1Y` keys, which are
   * an English abbreviation shown to a Persian reader on a Persian page — the
   * "language is not right" half of the report. Each known key now has a
   * `coin.pro.range*` string (``۱روز`` in Persian, `1T` in Turkish, `1天` in
   * Chinese); anything unrecognised still falls back to the key itself, so a
   * future range cannot render an empty button.
   */
  const rangeLabel = (key) => {
    const translated = t(`coin.pro.range${key}`);
    /* i18next returns the key path itself when it has no string for it. */
    return translated && translated !== `coin.pro.range${key}` ? translated : key;
  };

  const legend = (
    <div className="pc-legend" dir="ltr" id={legendId} aria-live="polite">
      <span className="pc-sym">{symbol}</span>
      <span className="pc-interval" title={t('coin.pro.intervalHint')}>{interval}</span>
      <OHLC bar={shownBar} projected={Boolean(shownBar?.projected)} t={t} volumeLabel={t('coin.pro.vol24')} />
      <span className={`pc-range-pos${up ? ' up' : ' down'}`}>
        {Number.isFinite(sessionChange) ? `${sessionChange >= 0 ? '+' : ''}${sessionChange.toFixed(2)}%` : '—'}
      </span>
    </div>
  );

  const statsStrip = activeStats ? (
    <div className="pc-stats mono" dir="ltr">
      <span><em>{t('coin.pro.high')}</em>{fmtPrice(activeStats.high)}</span>
      <span><em>{t('coin.pro.low')}</em>{fmtPrice(activeStats.low)}</span>
      <span><em>{t('coin.pro.change')}</em><b className={up ? 'up' : 'down'}>{sessionChange >= 0 ? '+' : ''}{sessionChange.toFixed(2)}%</b></span>
      <span><em>{t('coin.pro.range')}</em>{activeStats.rangePct.toFixed(1)}%</span>
      <span><em>{t('coin.pro.atr')}</em>{activeStats.atrPct.toFixed(2)}%</span>
      <span><em>{t('coin.pro.pos')}</em>{rangePosition(price, activeStats.high, activeStats.low).toFixed(0)}%</span>
      <span className="pc-stats-bars"><em>{t('coin.pro.bars')}</em>{activeStats.bars}</span>
    </div>
  ) : null;

  /*
   * The forecast card. Every state the local engine can be in is spelled out
   * — nothing here is a spinner that never resolves, and nothing is drawn
   * until a real inference has produced validated bars.
   */
  const forecastErrorKey = forecastErrorMessageKey(forecastError);
  /* Render-local proof, independent of the derivation above: `forecast` is
     already shape-checked, but these reads stay un-throwable even if a future
     producer finds a new way to be wrong. A forecast bug must cost a panel,
     never the page. */
  const forecastCandles = Array.isArray(forecast?.candles) ? forecast.candles : [];
  const forecastLast = forecastCandles[forecastCandles.length - 1];
  const forecastChange = forecast?.research?.changePct ?? null;
  const estimateTotal = forecastEstimate?.totalBytes ?? 0;
  const progressPercent = forecastProgress?.percent ?? 0;
  const telegramHint = forecastSupport?.telegram ? (
    <div className="pc-fc-warning" data-testid="forecast-telegram">{t('coin.pro.forecastTelegram')}</div>
  ) : null;
  const lowMemoryHint = forecastSupport && forecastSupport.memory > 0 && forecastSupport.memory <= 2 ? (
    <div className="pc-fc-warning">{t('coin.pro.forecastLowMemory')}</div>
  ) : null;
  const cancelButton = (
    <FcAction
      icon="stop"
      label={t('coin.pro.forecastCancel')}
      onClick={cancelForecast}
      testId="forecast-cancel"
    />
  );

  /*
   * The peek contract, in one place: a collapsed card keeps its identity row
   * and its PRIMARY number (and its primary action — the download button is
   * a decision, not detail), drops the prose, and grows a chevron that puts
   * the rest back. `pc-fc--peek` is the CSS half of that contract.
   */
  const peekToggle = (collapsed) => ({
    onCollapse: () => setForecastPeek(!collapsed),
    collapseLabel: t(collapsed ? 'coin.pro.forecastExpand' : 'coin.pro.forecastPeek')
  });

  /* `buildForecastPanel(peekClass)` — one card, two placements. The terminal
     passes its own peek class (which follows the viewport) and the token page
     passes the reader's own choice; nothing else differs between the two. */
  const buildForecastPanel = (peekClass) => {
    const isPeek = Boolean(peekClass && peekClass.includes('pc-fc--peek'));
    let forecastPanel = null;
    if (forecastOn && forecastPhase === 'needs-download') {
      forecastPanel = (
        <div className={`pc-fc pc-fc--setup${peekClass}`} dir="auto" data-testid="forecast-download">
          <FcHead
            tag={t('coin.pro.forecastLocalTag')}
            model={forecastEstimate?.webgpu ? 'Kronos-mini · WebGPU' : 'Kronos-mini · WASM'}
            {...peekToggle(isPeek)}
          />
          <div className="pc-fc-summary">
            <span data-testid="forecast-download-size">
              {estimateTotal
                ? t('coin.pro.forecastDownloadSize', { size: fmtBytes(estimateTotal) })
                : t('coin.pro.forecastHostMissing')}
            </span>
            {forecastEstimate?.modelBytes ? (
              <span className="pc-fc-bytes mono" dir="ltr">
                {fmtBytes(forecastEstimate.modelBytes)} + {fmtBytes(forecastEstimate.runtimeBytes)}
              </span>
            ) : null}
          </div>
          {estimateTotal ? <div className="pc-fc-warning">{t('coin.pro.forecastDownloadWhy')}</div> : null}
          <div className="pc-fc-actions">
            <FcAction
              icon="download"
              tone="primary"
              label={t('coin.pro.forecastDownloadStart')}
              onClick={downloadForecastModel}
              disabled={!estimateTotal}
              testId="forecast-download-start"
            />
            <FcAction icon="stop" label={t('coin.pro.forecastCancel')} onClick={toggleForecast} />
          </div>
          {telegramHint}
          {lowMemoryHint}
          <div className="pc-fc-disc">{t('coin.pro.forecastDisclaimer')}</div>
        </div>
      );
    } else if (forecastOn && forecastPhase === 'downloading') {
      forecastPanel = (
        <div className={`pc-fc pc-fc--setup${peekClass}`} dir="auto" data-testid="forecast-progress">
          <FcHead
            tag={t('coin.pro.forecastLocalTag')}
            model={forecastProgress?.file || 'model'}
            busy
            {...peekToggle(isPeek)}
          />
          <div className="pc-fc-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPercent}>
            <span style={{ width: `${Math.max(2, progressPercent)}%` }} />
          </div>
          <div className="pc-fc-summary">
            <span>
              {t('coin.pro.forecastDownloadProgress', {
                percent: progressPercent,
                loaded: fmtBytes(forecastProgress?.loaded || 0),
                total: fmtBytes(forecastProgress?.total || estimateTotal)
              })}
            </span>
          </div>
          <div className="pc-fc-actions">{cancelButton}</div>
        </div>
      );
    } else if (forecastOn && (forecastPhase === 'preparing' || forecastPhase === 'checking')) {
      forecastPanel = (
        <div className={`pc-fc pc-fc--setup${peekClass}`} dir="auto" role="status" aria-live="polite" data-testid="forecast-preparing">
          <FcHead tag={t('coin.pro.forecastLocalTag')} busy {...peekToggle(isPeek)} />
          <div className="pc-fc-summary"><span>{t('coin.pro.forecastPreparing')}</span></div>
          <div className="pc-fc-disc">{t('coin.pro.forecastLocalNote')}</div>
        </div>
      );
    } else if (forecastOn && forecastPhase === 'running') {
      forecastPanel = (
        <div className={`pc-fc pc-fc--setup${peekClass}`} dir="auto" role="status" aria-live="polite" data-testid="forecast-running">
          <FcHead tag={t('coin.pro.forecastLocalTag')} busy {...peekToggle(isPeek)} />
          <div className="pc-fc-summary"><span>{t('coin.pro.forecastRunning')}</span></div>
          <div className="pc-fc-actions">{cancelButton}</div>
        </div>
      );
    } else if (forecastOn && (forecastPhase === 'unsupported' || forecastPhase === 'needs-history'
      || forecastPhase === 'error' || forecastPhase === 'cancelled')) {
      forecastPanel = (
        <div className={`pc-fc pc-fc--setup${peekClass}`} dir="auto" role="status" data-testid="forecast-error">
          <FcHead tag={t('coin.pro.forecastLocalTag')} {...peekToggle(isPeek)} />
          <div className={`pc-fc-note${forecastPhase === 'cancelled' ? '' : ' is-error'}`}>
            {forecastInputIssue(forecastError, i18n.language) || (forecastPhase === 'cancelled'
              ? t('coin.pro.forecastCancelled')
              : forecastPhase === 'unsupported'
                ? t('coin.pro.forecastUnsupported')
                : forecastPhase === 'needs-history'
                  ? t('coin.pro.forecastShortHistory', { count: MIN_CANDLES })
                  : t(forecastErrorKey))}
          </div>
          {telegramHint}
          {forecastPhase === 'unsupported' ? <div className="pc-fc-warning">{t('coin.pro.forecastLocalNote')}</div> : null}
          <div className="pc-fc-actions">
            {forecastPhase !== 'unsupported' && forecastPhase !== 'needs-history' ? (
              <FcAction
                label={t('coin.pro.forecastRetry')}
                onClick={retryForecast}
                testId="forecast-retry"
              />
            ) : null}
          </div>
        </div>
      );
    } else if (forecast) {
      /* The READY state shares the same compact anatomy as setup/error states —
         and it is reachable in EVERY terminal now, portrait included. When the
         viewport cannot spare six rows it collapses to its identity row plus
         the one number it exists for, with a chevron for the rest. */
      forecastPanel = (
        <div className={`pc-fc pc-fc--ambient${peekClass}`} dir="auto" data-testid="forecast-badge">
          <FcHead
            tag={`${t('coin.pro.forecastLocalTag')} · ${t('coin.pro.forecastKronos')}`}
            tagTone="is-model is-local"
            model={String(forecast.model || '').replace(/^.*\//, '')}
            {...peekToggle(isPeek)}
          >
            <FcAction
              label={t('coin.pro.forecastRetry')}
              onClick={retryForecast}
              testId="forecast-refresh"
            />
          </FcHead>
          <div className="pc-fc-summary">
            <span>{t('coin.pro.forecastTarget')} <b className="mono" dir="ltr">{fmtPrice(forecastLast?.c)}</b></span>
            {forecastChange != null ? <span className={forecastChange >= 0 ? 'up' : 'down'} dir="ltr">{forecastChange >= 0 ? '+' : ''}{forecastChange.toFixed(2)}%</span> : null}
            <span>{t('coin.pro.forecastHorizonCount', { count: forecastCandles.length })}</span>
          </div>
          {forecastMeta ? (
            <div className="pc-fc-meta mono" dir="ltr" data-testid="forecast-meta">
              {String(forecastMeta.backend || '').toUpperCase()} · {forecastMeta.ms} ms · {t('coin.pro.forecastWindowBars', { count: forecastMeta.window })}
              {forecastMeta.cached ? ' · cache' : ''}
            </div>
          ) : null}
          {forecastMeta?.repaired ? (
            <div className="pc-fc-warning">{t('coin.pro.forecastRepaired', { count: forecastMeta.repaired })}</div>
          ) : null}
          {!forecastBusy && <KronosResearchPanel key={forecastKey} research={forecast.research} predict={evaluateLocalForecast} />}
          <div className="pc-fc-warning">{t('coin.pro.forecastOnDeviceNote')}</div>
          <div className="pc-fc-foot">
            <div className="pc-fc-actions">
              <FcAction
                icon="trash"
                tone="danger"
                label={t('coin.pro.forecastDelete')}
                onClick={deleteForecastModel}
                testId="forecast-delete"
              />
            </div>
            <div className="pc-fc-disc">{t('coin.pro.forecastDisclaimer')}</div>
          </div>
        </div>
      );
    }

    return forecastPanel;
  };
  const forecastPanel = buildForecastPanel(forecastCollapsed ? ' pc-fc--peek' : '');
  const forecastNotice = forecastOn && forecastEngineFailed ? t('coin.pro.forecastCanvasUnavailable') : '';

  const toolbar = (
    <div className="pc-toolbar" role="toolbar" aria-label={t('coin.pro.tools')}>
      <div className="pc-toolgroup" role="group" aria-label={t('coin.pro.chartType')}>
        <Chip active={chartType === 'candles'} onClick={() => setChartType('candles')}>{t('coin.chartCandle')}</Chip>
        <Chip active={chartType === 'line'} onClick={() => setChartType('line')}>{t('coin.chartLine')}</Chip>
        <Chip active={chartType === 'area'} onClick={() => setChartType('area')}>{t('coin.pro.area')}</Chip>
      </div>
      <div className="pc-toolgroup">
        {[7, 25, 99].map((period) => (
          <Chip key={`ma${period}`} active={overlays.ma[period]} onClick={() => toggleOverlay('ma', period)} title={`MA ${period}`}>
            MA{period}
          </Chip>
        ))}
      </div>
      <div className="pc-toolgroup">
        {[21, 55].map((period) => (
          <Chip key={`ema${period}`} active={overlays.ema[period]} onClick={() => toggleOverlay('ema', period)} title={`EMA ${period}`}>
            EMA{period}
          </Chip>
        ))}
        <Chip active={overlays.bb} onClick={() => toggleOverlay('bb', true)}>{t('coin.pro.bb')}</Chip>
      </div>
      <div className="pc-toolgroup">
        <Chip active={panes.volume} onClick={() => togglePane('volume')}>{t('coin.pro.volume')}</Chip>
        <Chip active={panes.rsi} onClick={() => togglePane('rsi')}>{t('coin.pro.rsi')}</Chip>
        <Chip active={panes.macd} onClick={() => togglePane('macd')}>{t('coin.pro.macd')}</Chip>
      </div>
      <div className="pc-toolgroup">
        <Chip active={overlays.fib} onClick={() => toggleOverlay('fib', true)}>{t('coin.pro.fib')}</Chip>
        <Chip active={tool === 'level'} onClick={() => setTool((v) => (v === 'level' ? 'none' : 'level'))} title={t('coin.pro.levelHint')}>
          {t('coin.pro.level')}
        </Chip>
        <Chip active={tool === 'measure'} onClick={() => { setMeasure({ a: null, b: null }); setTool((v) => (v === 'measure' ? 'none' : 'measure')); }} title={t('coin.pro.measureHint')}>
          {t('coin.pro.measure')}
        </Chip>
      </div>
      <div className="pc-toolgroup">
        <Chip active={settings.log} onClick={() => toggleSetting('log')} title={t('coin.pro.logHint')}>{settings.log ? t('coin.pro.log') : t('coin.pro.linear')}</Chip>
        {chartType === 'candles' && <button type="button" className="pc-candle-style" aria-pressed={settings.hollowCandles} aria-label={t('tokenDetail:studio.hollow')} title={t('tokenDetail:studio.hollowHint')} onClick={() => toggleSetting('hollowCandles')} data-testid="candle-style-toggle"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M7 2v5m0 10v5M17 2v8m0 7v5" /><rect x="4" y="7" width="6" height="10" rx="1" /><rect x="14" y="10" width="6" height="7" rx="1" fill="currentColor" /></svg><span>{t(settings.hollowCandles ? 'tokenDetail:studio.hollow' : 'tokenDetail:studio.filled')}</span></button>}
        <Chip active={settings.grid} onClick={() => toggleSetting('grid')}>{t('coin.pro.grid')}</Chip>
      </div>
      <div className="pc-toolgroup pc-toolgroup--forecast">
        <Chip
          active={forecastOn}
          onClick={toggleForecast}
          title={t('coin.pro.forecastHint')}
          disabled={!hasCandles}
          busy={forecastBusy}
          data-testid="forecast-toggle"
          tone="fc"
        >
          {forecastBusy ? <span className="pc-spinner" aria-hidden="true" /> : null}
          {t('coin.pro.forecast')}
        </Chip>
        {forecastOn ? <label className="pc-fc-horizon">
          <span>{t('coin.pro.forecastHorizon')}</span>
          <select value={forecastHorizon} onChange={(event) => setForecastHorizon(event.target.value)} aria-label={t('coin.pro.forecastHorizon')}>
            <option value="auto">{t('coin.pro.forecastAuto')}</option>
            <option value="12">12</option><option value="24">24</option><option value="48">48</option>
          </select>
        </label> : null}
      </div>
      <div className="pc-toolgroup pc-toolgroup--actions">
        <Chip onClick={() => chartRef.current?.zoom(0.62)} title={t('coin.pro.zoomIn')}><span aria-hidden="true">＋</span></Chip>
        <Chip onClick={() => chartRef.current?.zoom(1.6)} title={t('coin.pro.zoomOut')}><span aria-hidden="true">－</span></Chip>
        <Chip onClick={() => chartRef.current?.fit()} title={t('coin.pro.fit')}>{t('coin.pro.fit')}</Chip>
        <Chip onClick={downloadSnapshot} title={t('coin.pro.snapshot')}>{t('coin.pro.png')}</Chip>
        <Chip onClick={resetAll} title={t('coin.pro.reset')}>{t('coin.pro.reset')}</Chip>
      </div>
    </div>
  );

  const hint = tool === 'level'
    ? t('coin.pro.levelHint')
    : tool === 'measure'
      ? t('coin.pro.measureHint')
      : '';

  const overlay = expanded && typeof document !== 'undefined' ? createPortal(
    <div
      className="pc-fs"
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={t('coin.pro.dialog', { symbol: symbol || coin?.name || '' })}
      data-testid="pro-chart-fullscreen"
    >
      <div className="pc-fs-aurora" aria-hidden="true" />

      <header className="pc-fs-head">
        <div className="pc-fs-ident">
          <CoinLogo coin={coin} px={26} />
          <div className="pc-fs-names">
            <span className="pc-fs-sym">{symbol || coin?.symbol}</span>
            <span className="pc-fs-name">{coin?.name || ''}</span>
          </div>
          <span className="pc-fs-price mono" dir="ltr">{fmtPrice(price)}</span>
          <span className={`pill ${up ? 'pill-up' : 'pill-down'}`} dir="ltr">
            {sessionChange >= 0 ? '+' : ''}{sessionChange.toFixed(2)}%
          </span>
        </div>
        <div className="pc-fs-head-actions">
          <button type="button" className="pc-fs-icon" onClick={requestLandscape} title={t('coin.pro.rotate')} aria-label={t('coin.pro.rotate')}>
            <RotateIcon />
          </button>
          <button
            type="button"
            ref={closeBtnRef}
            className="pc-fs-icon pc-fs-close"
            onClick={closeExpanded}
            title={t('coin.pro.close')}
            aria-label={t('coin.pro.close')}
          >
            <CloseIcon />
          </button>
        </div>
      </header>

      <div className="pc-fs-ranges" role="group" aria-label={t('coin.pro.timeframe')}>
        {ranges.map((r) => (
          <button
            key={r.key}
            type="button"
            className={`pc-range${range?.key === r.key ? ' is-on' : ''}`}
            aria-pressed={range?.key === r.key}
            onClick={() => onRangeChange?.(r)}
          >
            {rangeLabel(r.key)}
          </button>
        ))}
        <span className="pc-fs-interval">{interval} · {t('coin.pro.interval')}</span>
      </div>

      <div className="pc-fs-main">
        {!loading && !hasCandles ? (
          <div className="pc-fs-empty">{t('coin.noCandles')}</div>
        ) : (
          <>
            <div className={`pc-stage${tool !== 'none' ? ' is-tool' : ''}`}>
              <div className="pc-watermark" aria-hidden="true">{symbol}</div>
              <ProChart
                ref={fsChartRef}
                dataKey={`${coinId}:${range?.key ?? ''}`}
                candles={candles}
                volume={volume}
                chartType={chartType}
                livePrice={livePrice}
                doubleTapZoom={tool === 'none'}
                rsiOn={panes.rsi}
                macdOn={panes.macd}
                overlays={overlays}
                settings={settings}
                levels={levels}
                fib={fib}
                forecast={forecast}
                onReady={() => setForecastEngineFailed(false)}
                onUnavailable={() => setForecastEngineFailed(true)}
                locale={i18n.language === 'fa' ? 'fa-IR' : 'en-US'}
                fallbackHeight={expandedFallbackHeight()}
                onCrosshair={setHover}
                onChartClick={onChartClick}
                onWindowStats={setStats}
              />
              <div className="pc-fs-legend">{legend}</div>
              {measureInfo && measure.a && measure.b ? (
                <div
                  className={`pc-measure${measureInfo.up ? ' up' : ' down'}`}
                  dir="ltr"
                  style={{
                    left: `${Math.min(Math.max(measure.b.x ?? 20, 8), 9999)}px`,
                    top: `${Math.max((measure.b.y ?? 20) - 10, 8)}px`
                  }}
                >
                  <b>{measureInfo.deltaPct >= 0 ? '+' : ''}{measureInfo.deltaPct.toFixed(2)}%</b>
                  <span>{fmtPrice(Math.abs(measureInfo.p1 - measureInfo.p0))}</span>
                  {measureInfo.bars != null ? <span>{measureInfo.bars} {t('coin.pro.barsShort')}</span> : null}
                </div>
              ) : null}
            </div>
            {statsStrip}
          </>
        )}
      </div>

      {/*
       * THE AI CARD, IN THE FLOW — NEVER OVER THE CHART OR THE TOOLBAR.
       *
       * The two reports it has to satisfy at once: «وقتی صفحه با نمودارها
       * تداخل می‌کند و روی هم می‌افتد» and «دکمه AI باید باشد، برش گردون».
       * A floating HUD cannot satisfy the first one — that is exactly how it
       * ended up over the toolbar before — so the card stays a normal flow
       * row and the ROOM is found by making it small:
       * a two-line peek while the viewport is short (and capped + internally
       * scrollable when the reader expands it), the whole card when there is
       * height to spare. It keeps its own `pc-fs-hud` wrapper so the cap can
       * be expressed in CSS without touching the card's own anatomy.
       */}
      {forecastPanel ? <div className="pc-fs-hud">{forecastPanel}</div> : null}

      {hint ? <div className="pc-fs-hint">{hint}</div> : null}
      {rotationHint ? <div className="pc-fs-hint pc-fs-hint--soft">{rotationHint}</div> : null}
      {snapshotNote ? <div className="pc-fs-toast" role="status">{snapshotNote}</div> : null}

      {toolbar}

      {needVolume && !volumeReady && !volumeLoading ? (
        <div className="pc-fs-note">{t('coin.pro.volumeUnavailable')}</div>
      ) : null}
      {forecastNotice ? <div className="pc-fs-note" role="status" aria-live="polite">
        {forecastNotice}
      </div> : null}
    </div>,
    document.body
  ) : null;

  return (
    <div className="pc" data-testid="token-chart">
      <div className="pc-inline-head">
        {legend}
        <div className="pc-inline-actions">
          {/*
            * ROOM 1 of 2 — the token page. One chip, never two: while the
            * terminal is open this card is behind its overlay, so the chip
            * you can press is the one in the toolbar (room 2). Rendering both
            * would mean two elements owning the same `forecast-toggle` and a
            * duplicate result card in the DOM.
            */}
          {!expanded ? <Chip active={forecastOn} onClick={toggleForecast} tone="fc" disabled={!hasCandles}
            busy={forecastBusy} title={t('coin.pro.forecastHint')} data-testid="forecast-toggle">
            {forecastBusy ? <span className="pc-spinner" aria-hidden="true" /> : null}
            {t('coin.pro.forecast')}
          </Chip> : null}
          {!expanded && chartType === 'candles' && <button type="button" className="pc-candle-style" aria-pressed={settings.hollowCandles} aria-label={t('tokenDetail:studio.hollow')} title={t('tokenDetail:studio.hollowHint')} onClick={() => toggleSetting('hollowCandles')} data-testid="candle-style-toggle"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M7 2v5m0 10v5M17 2v8m0 7v5" /><rect x="4" y="7" width="6" height="10" rx="1" /><rect x="14" y="10" width="6" height="7" rx="1" fill="currentColor" /></svg><span>{t(settings.hollowCandles ? 'tokenDetail:studio.hollow' : 'tokenDetail:studio.filled')}</span></button>}
          {liveBadge}
          <span className="pc-inline-updated" aria-hidden="true">{interval}</span>
          <button
            type="button"
            ref={expandBtnRef}
            className="pc-expand"
            onClick={openExpanded}
            aria-label={t('coin.pro.open')}
            title={t('coin.pro.open')}
            aria-haspopup="dialog"
            aria-expanded={expanded}
          >
            <ExpandIcon />
          </button>
        </div>
      </div>

      <div className="pc-stage pc-stage--inline" style={{ height }}>
        {loading && !hasCandles ? (
          <div className="skel pc-skel" style={{ height: '100%' }} />
        ) : hasCandles && !expanded ? (
          <>
            <div className="pc-watermark" aria-hidden="true">{symbol}</div>
            <ProChart
              ref={inlineChartRef}
              dataKey={`${coinId}:${range?.key ?? ''}`}
              candles={candles}
              volume={[]}
              chartType={chartType}
              livePrice={livePrice}
              rsiOn={false}
              macdOn={false}
              overlays={overlays}
              settings={settings}
              levels={levels}
              fib={fib}
              forecast={forecast}
              onReady={() => setForecastEngineFailed(false)}
              onUnavailable={() => setForecastEngineFailed(true)}
              locale={i18n.language === 'fa' ? 'fa-IR' : 'en-US'}
              fallbackHeight={height}
              onCrosshair={setHover}
              onWindowStats={setStats}
            />
          </>
        ) : expanded ? (
          /* The terminal covers the card; keeping a second live chart behind
             it would double the canvas work for pixels nobody can see. */
          <div className="skel pc-skel" style={{ height: '100%' }} />
        ) : (
          <div className="pc-empty">{t('coin.noCandles')}</div>
        )}
      </div>

      {/* Room 1's result card. While the terminal is open the same card is
          drawn as its HUD instead — one card on screen, never two. It is built
          from the same state, but with the INLINE peek rule (`inlinePeekClass`)
          rather than the terminal's, because a page that scrolls can afford a
          six-row card and a 390px-tall terminal cannot. */}
      {!expanded ? buildForecastPanel(inlinePeekClass) : null}
      {!expanded && forecastNotice ? <div className="pc-inline-note" role="status" aria-live="polite">
        {forecastNotice}
      </div> : null}
      {overlay}
    </div>
  );
}
