import { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import PageTransition, { riseIn } from '../components/PageTransition';
import SegIndicator from '../components/SegIndicator';
import {
  IconChevronLeft, IconSearch, IconRefresh, IconX, IconArrowUpRight, IconClock
} from '../components/Icons';
import {
  SmSignalGlyph, SmOverviewGlyph, SmVerifiedGlyph, SmWhaleGlyph, SmWalletGlyph,
  SmCoinGlyph, SmFlowGlyph, SmBellGlyph, SmWavesGlyph, SmAccumulateGlyph,
  SmDistributeGlyph, SmBankGlyph, SmDropletGlyph, SmFreshGlyph, SmSparkGlyph,
  SmPulseGlyph, SmRiskGlyph
} from '../components/smart-money/SmGlyphs';
import {
  fetchOverview, fetchWhales, fetchFlows, fetchLiquidity,
  fetchEarlyTokens, fetchFreshWallets, fetchExchanges, fetchWallet,
  fmtUsd, fmtPct, classifyQuery, chainIdForSlug, shortAddr
} from '../lib/smartMoneyClient';
import { openUrl } from '../lib/browser';
import { useTelegram } from '../context/TelegramContext';
import SmartMoneyIntelligence, { IntelligenceTeaser, VerifiedWallets } from '../components/SmartMoneyIntelligence';
import { readWhalesOnToken, readSolanaWhales, readSolanaWallets } from '../lib/whaleEngine';
import { readFreshWallets } from '../lib/freshWallets';
import { readWatchlist, nextToRead } from '../lib/walletTracking';
import { getSolanaWhales, invalidateSolTrack, isSolanaAddress, saveWatchedAddress } from '../lib/solTrack';
import CopyTradeButton from '../components/smart-money/CopyTradeButton';
import SmWhen from '../components/smart-money/SmWhen';
import SolanaSmartMoneyCard from '../components/smart-money/SolanaSmartMoneyCard';
import TokenIcon from '../lib/tokenIcon';

/* import styles via side-effect */
import '../styles/smart-money.css';
import '../styles/smart-money-intelligence.css';

const TABS = ['overview', 'intelligence', 'whales', 'wallets', 'tokens', 'flows', 'alerts'];

/* One glyph per tab, so the dock is readable before it is read. */
const TAB_GLYPHS = {
  overview: SmOverviewGlyph,
  intelligence: SmVerifiedGlyph,
  whales: SmWhaleGlyph,
  wallets: SmWalletGlyph,
  tokens: SmCoinGlyph,
  flows: SmFlowGlyph,
  alerts: SmBellGlyph
};

/*
 * THE TIME-WINDOW RAIL — «تب روز، هفته و ماه کار نمیده».
 *
 * Three separate faults made this control look decorative:
 *
 *  1. The buttons printed the raw API keys (`24h`, `7d`, `30d`) instead of the
 *     translated label, so on a Persian screen they read as machine output, and
 *     nothing about them said "these are the tabs I just tapped".
 *  2. The choice was thrown away on every navigation and on every 45-second
 *     re-render path — it lived in component state only — so the rail snapped
 *     back to «24h» and the tap looked like it had never happened.
 *  3. The overview tiles are built from what OUR scanner has actually observed
 *     (see server/smartMoney/eventStore.js). Until the buffer reaches back a
 *     full week, «7d» and «30d» aggregate the same events, so the numbers did
 *     not move — with no explanation anywhere on screen.
 *
 * So the window is now: translated, mirrored into the URL (shareable, survives
 * refresh, and a deep link can open /smart-money?window=7d), remembered in
 * localStorage, announced through `aria-selected`, and — when the selected
 * window is wider than what has been observed — labelled with its real
 * coverage instead of pretending to be a month of data.
 */
const WINDOWS = ['24h', '7d', '30d'];
const WINDOW_STORE_KEY = 'fbt.sm.window.v1';

function readStoredWindow() {
  try {
    const v = localStorage.getItem(WINDOW_STORE_KEY);
    return WINDOWS.includes(v) ? v : null;
  } catch { return null; }
}

function writeStoredWindow(win) {
  try { localStorage.setItem(WINDOW_STORE_KEY, win); } catch { /* best effort */ }
}

/*
 * LAST-GOOD OVERVIEW CACHE.
 * «وقتی هم میزنی اتصال مجدد هیچ داده‌ای نشان نمی‌دهد» — when a refresh
 * failed there was literally nothing on screen, even though the SAME device
 * had rendered live data a minute earlier. Real data we already showed the
 * user is strictly better than an empty error state, so the last successful
 * overview is kept in localStorage and hydrated on mount; the offline banner
 * still appears on top of it whenever the live refresh is failing.
 */
const LAST_GOOD_KEY = 'fbt.sm.overview.v1';

function readLastGood() {
  try {
    const raw = localStorage.getItem(LAST_GOOD_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    // Stale beyond 24h is more misleading than helpful.
    if (!parsed?.at || Date.now() - parsed.at > 24 * 3600_000) return null;
    return parsed;
  } catch { return null; }
}

function writeLastGood(d) {
  try {
    if (d && d.dataStatus === 'live') localStorage.setItem(LAST_GOOD_KEY, JSON.stringify(d));
  } catch { /* storage full/blocked — cache is best-effort */ }
}

/* ═══════════════════════════════════════════════════════════════════════════
   THE NEW SURFACE LANGUAGE
   ───────────────────────────────────────────────────────────────────────────
   A "signal desk": deep navy glass, one hairline, a single mint→cyan accent,
   tabular numbers and glyph tiles. Everything below is presentational and
   takes its content from the same fetches as before — this rebuild changes
   how the page reads, never what it claims.
   ═══════════════════════════════════════════════════════════════════════════ */

function SectionHead({ icon, title, meta, children }) {
  return (
    <div className="smx-head">
      {icon ? <span className="smx-head-ico" aria-hidden="true">{icon}</span> : null}
      <h3>{title}</h3>
      <span className="smx-head-spacer" />
      {meta ? <span className="smx-head-meta">{meta}</span> : null}
      {children}
    </div>
  );
}

/*
 * The two window rails are deliberately separate components rather than one
 * parameterised rail. They are mounted on different screens (the overview
 * toolbar and the flows tab), they carry different test ids, and a Framer
 * `layoutId` may only exist once among mounted elements — sharing one rail
 * made that uniqueness a thing a future caller had to remember.
 *
 * `winKey` — never `window` — is the state name; see the note on load().
 */
function WindowRail({ t, winKey, onChange }) {
  return (
    <div className="sm-seg-window smx-windowrail" role="tablist" aria-label={t('sm.windowAria')} data-testid="sm-window-tabs">
      {WINDOWS.map((w) => (
        <button
          key={w}
          type="button"
          role="tab"
          aria-selected={winKey === w}
          className={`sm-seg-window-item ${winKey === w ? 'active' : ''}`}
          data-testid={`sm-window-${w}`}
          onClick={() => onChange(w)}
        >
          {winKey === w && <SegIndicator id="sm-window-pill" />}
          {t(`sm.windows.${w}`)}
        </button>
      ))}
    </div>
  );
}

function FlowsWindowRail({ t, win, onWindow }) {
  return (
    <div className="sm-seg-window smx-windowrail" role="tablist" aria-label={t('sm.windowAria')} data-testid="sm-flows-window-tabs">
      {WINDOWS.map((w) => (
        <button
          key={w}
          type="button"
          role="tab"
          aria-selected={win === w}
          className={`sm-seg-window-item ${win === w ? 'active' : ''}`}
          data-testid={`sm-flows-window-${w}`}
          onClick={() => (onWindow ? onWindow(w) : null)}
        >
          {win === w && <SegIndicator id="sm-flows-window-pill" />}
          {t(`sm.windows.${w}`)}
        </button>
      ))}
    </div>
  );
}

function Spinner() {
  return (
    <div className="smx-skeleton" aria-hidden="true">
      <span className="smx-skel smx-skel--lg" />
      <span className="smx-skel" style={{ width: '88%' }} />
      <span className="smx-skel" style={{ width: '72%' }} />
      <span className="smx-skel" style={{ width: '80%' }} />
    </div>
  );
}

function EmptyArt({ icon, title, body }) {
  return (
    <div className="smx-empty">
      <span className="smx-empty-ico" aria-hidden="true">{icon || <SmSparkGlyph width={22} height={22} />}</span>
      {title ? <strong>{title}</strong> : null}
      {body ? <span className="smx-empty-body">{body}</span> : null}
    </div>
  );
}

function DeltaPill({ value, up }) {
  if (value == null) return null;
  return (
    <span className={`smx-delta ${up ? 'is-up' : 'is-down'}`}>
      <svg viewBox="0 0 10 10" width="8" height="8" aria-hidden="true">
        <path d={up ? 'M5 1.4 9 8.3H1Z' : 'M5 8.6 1 1.7h8Z'} fill="currentColor" />
      </svg>
      {fmtPct(value)}
    </span>
  );
}

function SignalPill({ signal, t }) {
  const neutral = signal === 'NEUTRAL' || !signal;
  const up = signal === 'ACCUMULATION';
  return (
    <span className={`smx-pill ${neutral ? 'is-neutral' : up ? 'is-up' : 'is-down'}`}>
      {neutral ? null : up
        ? <SmAccumulateGlyph width={11} height={11} />
        : <SmDistributeGlyph width={11} height={11} />}
      {t(`sm.signal.${neutral ? 'NEUTRAL' : signal}`)}
    </span>
  );
}

function RiskPill({ band, t }) {
  const safe = ['LOW', 'MEDIUM', 'HIGH'].includes(band) ? band : 'MEDIUM';
  return (
    <span className={`smx-pill smx-risk is-${safe.toLowerCase()}`}>
      <SmRiskGlyph width={11} height={11} />
      {t(`sm.riskBand.${safe}`)}
    </span>
  );
}

function ChainPill({ color, children }) {
  return (
    <span
      className="smx-chain"
      style={color ? {
        color,
        borderColor: `${color}55`,
        background: `${color}1f`
      } : undefined}
    >
      {children}
    </span>
  );
}

function MetricCard({ tone, icon, label, value, valueTone, foot }) {
  return (
    <article className={`smx-metric is-${tone || 'cyan'}`}>
      <header className="smx-metric-top">
        <span className="smx-metric-ico" aria-hidden="true">{icon}</span>
        <span className="smx-metric-lab">{label}</span>
      </header>
      <div className={`smx-metric-val ${valueTone || ''}`}>{value}</div>
      <div className="smx-metric-foot">{foot}</div>
    </article>
  );
}

function FlowBar({ inflow, outflow }) {
  const total = Math.max(1, (inflow || 0) + (outflow || 0));
  const outPct = Math.round(((outflow || 0) / total) * 100);
  return (
    <div
      className="smx-flowbar"
      role="img"
      aria-label={`${Math.round(100 - outPct)}% / ${outPct}%`}
    >
      <i className="is-in" style={{ width: `${100 - outPct}%` }} />
      <i className="is-out" style={{ width: `${outPct}%` }} />
    </div>
  );
}

function FreshCard({ wallet, navigate, t }) {
  return (
    <button
      type="button"
      className="smx-fresh"
      onClick={() => navigate(`/smart-money/wallet/${wallet.chainId}/${wallet.address}`)}
    >
      <span className="smx-fresh-top">
        <ChainPill color={wallet.chainColor}>{wallet.chainShort}</ChainPill>
        {/*
          * This said «FRESH <48h» while `FRESH.maxAgeMs` — the window the
          * endpoint actually filters on — is 24 hours. The badge promised a
          * cohort the list could not contain. It now states the real window.
          */}
        <span className="smx-fresh-tag">FRESH &lt;24h</span>
        {/*
          * «Smart» came straight off the wire (`interesting`, i.e. «received a
          * lot»). That is a fact about money, not skill, and a wallet born an
          * hour ago cannot have a track record. The badge now names what was
          * actually measured, and stays silent when nothing was.
          */}
        {wallet.early?.score != null ? (
          <span
            className={`smx-fresh-star ${wallet.early.label === 'roundTrip' ? 'is-warn' : ''}`}
            title={t(`sm.earlyLabel${wallet.early.label.charAt(0).toUpperCase()}${wallet.early.label.slice(1)}`)}
          >
            {wallet.early.label === 'roundTrip' || wallet.early.label === 'late'
              ? null
              : <SmSparkGlyph width={11} height={11} />}
            {t(`sm.earlyLabel${wallet.early.label.charAt(0).toUpperCase()}${wallet.early.label.slice(1)}`)}
            {' '}<b className="mono">{wallet.early.score}</b>
          </span>
        ) : (
          <span className="smx-fresh-star is-muted" title={t('sm.earlyRefused')}>
            {t('sm.earlyLabelUnmeasured')}
          </span>
        )}
      </span>
      <span className="smx-fresh-addr mono">{wallet.short}</span>
      <span className="smx-fresh-meta">
        <span>
          <small>{t('sm.capital')}</small>
          <b className="sm-up">{fmtUsd(wallet.capitalUsd)}</b>
        </span>
        <span>
          <small>TX</small>
          <b>{wallet.txCount}</b>
        </span>
        <span className="smx-fresh-go" aria-hidden="true"><IconArrowUpRight width={13} height={13} /></span>
      </span>
    </button>
  );
}

/*
 * The fresh-wallet summary line. Reuses the chip language the whale tab already
 * uses, because it is the same kind of statement: a count, a concentration and
 * a caveat. Renders nothing when the read measured nothing — an empty feed is
 * already stated by the tab's own empty state.
 */
function FreshSummary({ read, t }) {
  if (!read?.measured || !read.count) return null;
  return (
    <div className="smx-chips" data-testid="sm-fresh-read">
      <span className="smx-chip">
        <SmFreshGlyph width={11} height={11} />
        {t('sm.freshReadCount', { n: read.count })}
      </span>
      {read.capitalUsd != null && (
        <span className="smx-chip">
          {t('sm.freshReadCapital')}
          <b className="mono">{fmtUsd(read.capitalUsd)}</b>
        </span>
      )}
      <span className={`smx-chip ${read.dominant ? 'is-warn' : ''}`}>
        {read.dominant
          ? t('sm.freshReadDominant', { pct: read.dominant.sharePct })
          : t('sm.freshReadBroad')}
      </span>
      {/*
        * «Still early» and «still actionable» are different claims and both are
        * printed: a wallet can be young and the news already 26 hours old, and
        * a list that printed only the first would be recommending a closed
        * window. `earlyLive` is the number the reader can act on.
        */}
      {read.early > 0 && (
        <span className="smx-chip" data-testid="sm-fresh-early">
          • {t('sm.freshReadEarly', { n: read.early })}
        </span>
      )}
      {read.earlyLive > 0 && (
        <span className="smx-chip">{t('sm.freshReadEarlyLive', { n: read.earlyLive })}</span>
      )}
      {read.roundTrips > 0 && (
        <span className="smx-chip is-warn">{t('sm.freshReadRoundTrips', { n: read.roundTrips })}</span>
      )}
      {read.unverified > 0 && (
        <span className="smx-chip smx-chip--note">{t('sm.freshReadUnverified', { n: read.unverified })}</span>
      )}
    </div>
  );
}

function WhaleCard({ wallet, index, navigate, t }) {
  const net = wallet.netUsd;
  const moved = Math.abs(wallet.movedUsd || 0);
  const netShare = net != null && moved > 0 ? Math.min(100, Math.round((Math.abs(net) / moved) * 100)) : null;
  return (
    <button
      type="button"
      className="smx-whale"
      onClick={() => navigate(`/smart-money/wallet/${wallet.chainId}/${wallet.address}`)}
    >
      <span className="smx-whale-rank mono">{String(index + 1).padStart(2, '0')}</span>
      <span className="smx-whale-body">
        <span className="smx-whale-top">
          <span className="smx-whale-addr mono">{wallet.short}</span>
          <ChainPill color={wallet.chainColor}>{wallet.chainShort}</ChainPill>
          <RiskPill band={wallet.riskBand} t={t} />
        </span>
        <span className="smx-whale-action">{wallet.lastAction}</span>
        <span className="smx-whale-foot">
          <span>
            <small>{t('sm.volume', { defaultValue: 'حجم جابه‌جایی' })}</small>
            <b>{fmtUsd(wallet.movedUsd)}</b>
          </span>
          {net != null && net !== 0 && (
            <span className={net > 0 ? 'is-up' : 'is-down'}>
              <small>{t(net > 0 ? 'sm.netIn' : 'sm.netOut')}</small>
              <b>{net > 0 ? '+' : '−'}{fmtUsd(Math.abs(net))}</b>
            </span>
          )}
        </span>
        {netShare != null && (
          <span className={`smx-whale-meter ${net > 0 ? 'is-up' : 'is-down'}`} aria-hidden="true">
            <i style={{ width: `${netShare}%` }} />
          </span>
        )}
      </span>
    </button>
  );
}

function EarlyGrid({ tokens, navigate, t }) {
  if (!tokens?.length) {
    return <EmptyArt icon={<SmCoinGlyph width={22} height={22} />} title={t('sm.noEarly')} />;
  }
  return (
    <div className="smx-early-grid">
      {tokens.map((tk) => {
        const chainId = chainIdForSlug(tk.chain);
        const open = () => {
          if (chainId) navigate(`/smart-money/token/${chainId}/${tk.address}`);
          else openUrl(`https://dexscreener.com/${tk.chain}/${tk.address}`);
        };
        return (
          <article key={`${tk.chain}:${tk.address}`} className="smx-early">
            <header className="smx-early-top">
              <span className="smx-early-logo">
                <TokenIcon
                  token={{ symbol: tk.symbol, address: tk.address, tokenLogo: tk.logo || tk.icon }}
                  chainId={chainId || 1}
                  size={38}
                />
              </span>
              <span className="smx-early-id">
                <b>{tk.symbol}</b>
                <span>
                  <em>{tk.chain}</em>
                  {tk.dex ? <i>{tk.dex}</i> : null}
                </span>
              </span>
              <RiskPill band={tk.risk} t={t} />
            </header>

            <div className="smx-early-stats">
              <div>
                <span className="smx-early-stat-ico"><IconClock width={12} height={12} /></span>
                <b>{tk.ageHours}h</b>
                <small>{t('sm.age')}</small>
              </div>
              <div>
                <span className="smx-early-stat-ico"><SmDropletGlyph width={12} height={12} /></span>
                <b>{fmtUsd(tk.liquidityUsd)}</b>
                <small>{t('sm.liquidity')}</small>
              </div>
              <div>
                <span className="smx-early-stat-ico"><SmWavesGlyph width={12} height={12} /></span>
                <b>{fmtUsd(tk.volumeH24)}</b>
                <small>{t('sm.volume24')}</small>
              </div>
              <div>
                <span className="smx-early-stat-ico"><SmCoinGlyph width={12} height={12} /></span>
                <b>{tk.fdvUsd ? fmtUsd(tk.fdvUsd) : '—'}</b>
                <small>FDV / Cap</small>
              </div>
            </div>

            <button type="button" className="smx-cta" onClick={open}>
              {t('sm.analyze')}
              <IconArrowUpRight width={14} height={14} />
            </button>
          </article>
        );
      })}
    </div>
  );
}

/*
 * THE TOKEN-ACTIVITY ROW — one component, three surfaces.
 * The overview, the token tab and (by the same markup) the intelligence tab
 * all answer the same question, so they must not drift into three different
 * row designs. The row is a <div> that holds TWO real buttons:
 *
 *   · `.smx-row-hit`  — navigate to this token's intelligence page;
 *   · «کپی تراکنش»    — open the swap screen with this contract preselected.
 *
 * A nested button inside a button is invalid HTML and swallows one of the two
 * taps on Android, which is exactly what the old single-button row would have
 * done had the copy action been bolted onto it.
 */
function TokenActivityRows({ rows, navigate, t }) {
  if (!rows?.length) return null;
  return (
    <div className="smx-rows">
      {rows.map((r) => {
        const neutral = r.signal === 'NEUTRAL';
        const up = r.netUsd >= 0;
        const confidence = r.signal === 'ACCUMULATION' ? r.accumulation : r.distribution;
        return (
          <div key={`${r.chainId}:${r.address || r.symbol}`} className="smx-row smx-row--split">
            <button
              type="button"
              className="smx-row-hit"
              onClick={() => r.address && navigate(`/smart-money/token/${r.chainId}/${r.address}`)}
            >
              <span className="smx-row-ico">
                <TokenIcon
                  token={{ symbol: r.symbol, address: r.address }}
                  chainId={r.chainId}
                  size={34}
                />
              </span>
              <span className="smx-row-main">
                <span className="smx-row-title">
                  {r.symbol}
                  <em>{r.chainShort}</em>
                </span>
                <span className="smx-row-sub">
                  {t('sm.walletsCount', { n: r.wallets ?? r.events })}
                  {r.labelledEvents ? ` · ${t('sm.labelledEvents', { n: r.labelledEvents })}` : ''}
                </span>
              </span>
              <span className="smx-row-end">
                {/* Labelled flow → signed net; unlabelled → total moved, no sign. */}
                <b className={neutral ? '' : up ? 'sm-up' : 'sm-down'}>
                  {neutral ? fmtUsd(r.totalUsd ?? Math.abs(r.netUsd)) : fmtUsd(r.netUsd)}
                </b>
                {/* The signal is a WORD first and a bar second: colour alone is
                    unreadable in grayscale and invisible to a screen reader. */}
                <SignalPill signal={neutral ? 'NEUTRAL' : r.signal} t={t} />
                {!neutral && (
                  <span className={`smx-mini ${up ? 'is-up' : 'is-down'}`} aria-hidden="true">
                    <span className="smx-mini-track">
                      <i style={{ width: `${Math.min(100, Math.max(0, confidence || 0))}%` }} />
                    </span>
                    <em>{confidence != null ? `${confidence}%` : '—'}</em>
                  </span>
                )}
              </span>
            </button>
            <span className="smx-row-action">
              {/* The row's own activity IS the evidence, so the button's
                  verdict and the row's signal are one reading — the same
                  `readSmartMoney` call the Signals cards make. */}
              <CopyTradeButton
                chain={r.chainId}
                token={r.address}
                side={neutral ? 'BUY' : r.signal === 'DISTRIBUTION' ? 'SELL' : 'BUY'}
                activity={r}
                window="24h"
                className="sm-copy--tight"
              />
            </span>
          </div>
        );
      })}
    </div>
  );
}

export default function SmartMoney() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { haptic } = useTelegram();
  const [tab, setTab] = useState(() => TABS.includes(params.get('tab')) ? params.get('tab') : 'overview');
  /*
   * Named `winKey`, NEVER `window`. It used to be `const [window, setWindow]`,
   * which shadows the global inside this component: every `window.open(...)`
   * in its body became `'24h'.open(...)` — a TypeError — and the rows that
   * should open an explorer silently did nothing (documented at each call
   * site). Every external link on this page now goes through `openUrl`, and a
   * state variable no longer eats a browser global.
   */
  const [winKey, setWinKey] = useState(() => {
    const fromUrl = WINDOWS.includes(String(params.get('window') || '')) ? String(params.get('window')) : null;
    return fromUrl || readStoredWindow() || '24h';
  });
  const [data, setData] = useState(() => readLastGood());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');
  const [earlyOpen, setEarlyOpen] = useState(false);
  const abortRef = useRef(null);

  const load = useCallback(async (win) => {
    abortRef.current?.abort?.();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    setError(null);
    try {
      const d = await fetchOverview(win, ctrl.signal);
      setData(d);
      writeLastGood(d);
    } catch (e) {
      if (e.message !== 'ABORTED') setError(e.message);
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }, []);

  /* 90 s and hidden tabs tick zero times: the flow window this screen shows is
     a rolling 24 h/7 d aggregate, so a 45 s refresh was re-reading the same
     numbers three times as often as anything could change — at the cost of a
     serverless invocation each time (see src/lib/visibilityPoll.js). */
  useEffect(() => {
    load(winKey);
    const i = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') load(winKey);
    }, 90_000);
    return () => { clearInterval(i); abortRef.current?.abort?.(); };
  }, [winKey, load]);

  /*
   * The rail is the single source of truth, and the URL mirrors it. `replace`
   * so a tap on «۷ روز» never piles up history entries the back button has to
   * walk through.
   */
  const selectTab = useCallback((id) => {
    if (!TABS.includes(id)) return;
    haptic?.('light');
    setTab(id);
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('tab', id);
      return next;
    }, { replace: true });
  }, [haptic, setParams]);

  useEffect(() => {
    const fromUrl = params.get('tab');
    if (TABS.includes(fromUrl)) setTab(fromUrl);
  }, [params]);

  const selectWindow = useCallback((win) => {
    if (!WINDOWS.includes(win)) return;
    haptic?.('light');
    setWinKey(win);
    writeStoredWindow(win);
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('window', win);
      return next;
    }, { replace: true });
  }, [haptic, setParams]);

  /* A back/forward or a pasted deep link changes `?window=` without this
     component re-mounting — follow it, or the rail would lie about what is
     selected. */
  useEffect(() => {
    const fromUrl = String(params.get('window') || '');
    if (WINDOWS.includes(fromUrl) && fromUrl !== winKey) setWinKey(fromUrl);
  }, [params, winKey]);

  const onSearch = () => {
    haptic?.('light');
    const c = classifyQuery(query);
    if (c.kind === 'address') {
      const chain = c.chain === 'solana' ? 'solana' : 1;
      navigate(`/smart-money/wallet/${chain}/${c.address}`);
    } else if (c.kind === 'tx') {
      /*
       * openUrl — never a raw `window.open`, for two independent reasons that
       * both produced the same «nothing happened» report:
       *
       *   · this component used to keep its selected window in a state called
       *     `window`, which shadowed the global, so `window.open(...)` here was
       *     `'24h'.open(...)` — a TypeError, thrown inside the click handler;
       *   · inside the packaged APK a `window.open` to an external host is
       *     swallowed by the WebView, so even correct code did nothing.
       *
       * lib/browser.js resolves both: Telegram's opener, then Android Custom
       * Tabs, then a real tab, then the same-tab fallback.
       */
      openUrl(c.chain === 'solana'
        ? `https://solscan.io/tx/${c.address}`
        : `https://etherscan.io/tx/${c.address}`);
    } else if (c.kind === 'symbol') {
      // Search token through early-token + token activity list
      selectTab('tokens');
      setQuery(c.query);
    } else {
      selectTab('tokens');
    }
  };

  const m = data?.metrics;
  /*
   * dataStatus 'unavailable' means EVERY source answered nothing — NOT that
   * on-chain activity is zero. The old render painted "0" and "$0"
   * everywhere, which read as working data. Now an unavailable stream shows
   * one honest banner + "—", with retry.
   *
   * `streamStatus` (new) tracks only the whale-transfer stream that feeds
   * the metric tiles; when it is down but other sections are live, the tiles
   * show "—" while early tokens / liquidity keep rendering real data.
   */
  const offline = data?.dataStatus === 'unavailable';
  const streamDown = offline || (data?.streamStatus ?? data?.dataStatus) === 'unavailable';
  /* stale = the scan is slow/failed but earlier observations exist: keep the
     numbers, add a soft notice (not the red offline banner). */
  const streamStale = !streamDown && data?.streamStatus === 'stale';
  const cov = data?.coverage;
  const observedHours = cov?.observedSince ? Math.max(1, Math.round((Date.now() - cov.observedSince) / 3600_000)) : null;
  const usdOrDash = (n, events) => (events === 0 || n == null ? '—' : fmtUsd(n));

  const verified = data?.verified;
  const vCov = verified?.coverage;
  /*
   * ─── THE THREE HERO PODS (2026-10-31) ─────────────────────────────────────
   * Reported: «کیف‌پول واجد شرایط» and «اجماع گروه‌های مستقل» were always zero.
   * Two different things could produce that number, and the pods could not tell
   * them apart:
   *
   *   · the engine was never read for this response (`verified.available ===
   *     false` — the overview's verified branch lost its budget), in which case
   *     printing `0` is a lie, or
   *   · the engine WAS read and really has no qualified wallets / no token with
   *     a live consensus, in which case `0` is the honest answer.
   *
   * The server now says which one it is (`available` + `counts`, see
   * server/smartMoney/index.js → verifiedSection) and both pods read it from
   * there. An unread engine renders «—» with a title explaining that it is
   * reading, never a fabricated zero; a read engine renders its real count,
   * including a real zero.
   */
  const verifiedRead = Boolean(verified)
    && verified.available !== false
    /* An older payload without `available` still says `unavailable` when the
       branch was dropped — same meaning, so it gets the same treatment. */
    && verified.dataStatus !== 'unavailable';
  const consensusActive = verified?.counts?.consensusActive
    ?? (verified?.consensus || []).filter((r) => r.confidence != null).length;
  /*
   * «واجد شرایط» HAS TO MEAN THE WALLETS THAT ACTUALLY VOTE.
   *
   * This pod used to read `coverage.classifiedWallets` — wallets that cleared
   * the ADMISSION gate — while the pod beside it counted consensus rows, which
   * only exist for wallets that cleared a STRICTER gate (score ≥ 70, coverage
   * ≥ 0.6, ≥ 5 closes, realized > 0, win rate ≥ 55, fresh profile). An index of
   * twelve admitted wallets could therefore print «۱۲ واجد شرایط» beside
   * «۰ اجماع» with nothing explaining the contradiction.
   *
   * `counts.qualified` is now the voting count (server/smartMoney/index.js →
   * summariseVerified) and `counts.admitted` keeps the wider number, which the
   * pod's tooltip names whenever the two disagree.
   */
  const qualifiedWallets = verified?.counts?.qualified ?? vCov?.classifiedWallets ?? null;
  const admittedWallets = verified?.counts?.admitted ?? null;
  const votingShortfall = verifiedRead && admittedWallets != null && qualifiedWallets != null
    && admittedWallets > qualifiedWallets;
  const analysedWallets = verified?.counts?.analysed ?? vCov?.analyzedWallets ?? null;
  const verifiedNote = !verifiedRead
    ? t('sm.pods.reading', { defaultValue: 'در حال خواندن موتور تأییدشده' })
    : verified?.stale
      ? t('sm.pods.stale', { defaultValue: 'آخرین خواندن موفق موتور' })
      : votingShortfall
        ? t('sm.pods.admittedButNotVoting', { admitted: admittedWallets, voting: qualifiedWallets })
        : undefined;
  const liveLabel = t(data?.dataStatus === 'live' ? 'sm.live' : data?.dataStatus === 'unavailable' ? 'sm.offlineShort' : 'sm.checking');

  const metricFoot = (metric) => {
    if (streamDown) return null;
    if (metric?.changePct != null) return <DeltaPill value={metric.changePct} up={metric.changePct >= 0} />;
    if (metric?.events) return <span className="smx-note">{t('sm.labelledEvents', { n: metric.events })}</span>;
    return null;
  };

  return (
    <PageTransition>
      <div className="sm-page smx-deck">
        {/* ── HERO ───────────────────────────────────────────────────────── */}
        <motion.section className="smx-hero" variants={riseIn} initial="hidden" animate="show">
          {/*
            THE ATMOSPHERE LAYER — five decorative children, all compositor
            only. `mesh` drifts, `orb`s float, `radar` sweeps, `scan` slides and
            `hairline` is a static light seam. Nothing here reads layout (no
            `left`/`width` animation), nothing here is measured by JS, and the
            whole set stops under `prefers-reduced-motion` and inside the APK
            (see the motion block in smart-money.css) — so "more motion" can
            never turn into "slower page".
          */}
          <span className="smx-hero-mesh" aria-hidden="true" />
          <span className="smx-hero-orb smx-hero-orb--a" aria-hidden="true" />
          <span className="smx-hero-orb smx-hero-orb--b" aria-hidden="true" />
          <span className="smx-hero-radar" aria-hidden="true"><i /><i /><i /><b /></span>
          <span className="smx-hero-scan" aria-hidden="true" />
          <span className="smx-hero-hairline" aria-hidden="true" />
          <div className="smx-hero-whale" aria-hidden="true">
            <svg className="smx-whale-svg" viewBox="0 0 360 180" fill="none" preserveAspectRatio="xMidYMid slice">
              <defs>
                <linearGradient id="smx-whale-grad" x1="20" y1="10" x2="330" y2="165" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.42" />
                  <stop offset="52%" stopColor="#3b82f6" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#1d4ed8" stopOpacity="0.06" />
                </linearGradient>
                <linearGradient id="smx-wave-grad" x1="0" y1="120" x2="360" y2="120" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#38bdf8" stopOpacity="0" />
                  <stop offset="35%" stopColor="#38bdf8" stopOpacity="0.38" />
                  <stop offset="70%" stopColor="#60a5fa" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#2563eb" stopOpacity="0" />
                </linearGradient>
              </defs>
              {/* Deep ocean sonar currents */}
              <path className="smx-whale-wave" d="M-20 138 C 55 112, 130 158, 215 126 C 275 104, 325 136, 380 116" stroke="url(#smx-wave-grad)" strokeWidth="1.8" strokeLinecap="round" />
              <path className="smx-whale-wave smx-whale-wave--sub" d="M-20 156 C 70 134, 150 168, 235 142 C 295 124, 335 148, 380 134" stroke="url(#smx-wave-grad)" strokeWidth="1.2" strokeDasharray="5 7" strokeLinecap="round" />
              {/* Stylized Whale Tail & Fluke Silhouette in Background */}
              <g className="smx-whale-tail">
                <path
                  d="M256 144 C 254 116, 264 92, 278 72 C 256 68, 230 56, 214 34 C 238 34, 264 42, 284 58 C 290 58, 296 58, 300 58 C 320 42, 344 32, 366 32 C 350 54, 326 68, 304 72 C 316 92, 324 116, 320 144"
                  fill="url(#smx-whale-grad)"
                  stroke="#38bdf8"
                  strokeOpacity="0.36"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M289 62 C 288 86, 288 112, 288 140"
                  stroke="#7dd3fc"
                  strokeOpacity="0.28"
                  strokeWidth="1.2"
                  strokeDasharray="3 5"
                />
                <circle cx="214" cy="34" r="2.5" fill="#7dd3fc" fillOpacity="0.65" />
                <circle cx="348" cy="36" r="2.5" fill="#38bdf8" fillOpacity="0.55" />
                <circle cx="290" cy="24" r="1.8" fill="#bae6fd" fillOpacity="0.5" />
              </g>
            </svg>
          </div>

          <header className="smx-hero-top">
            <span className="smx-kicker">
              <SmSignalGlyph width={13} height={13} />
              <b>FBT</b>
              <span>SMART MONEY</span>
            </span>
            <span className={`smx-live ${data?.dataStatus === 'live' ? 'is-live' : 'is-off'}`}>
              <i aria-hidden="true" />
              {liveLabel}
            </span>
          </header>

          <h1 className="smx-hero-title">{t('sm.title')}</h1>
          <p className="smx-hero-sub" dangerouslySetInnerHTML={{ __html: t('sm.tagline') }} />

          <form
            className="smx-search"
            onSubmit={(e) => { e.preventDefault(); onSearch(); }}
            role="search"
          >
            <span className="smx-search-ico" aria-hidden="true"><IconSearch width={17} height={17} /></span>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('sm.searchPlaceholder')}
              aria-label={t('sm.searchPlaceholder')}
              spellCheck="false"
              autoComplete="off"
            />
            {query ? (
              <button
                type="button"
                className="smx-search-clear"
                onClick={() => setQuery('')}
                aria-label={t('common.clear')}
              >
                <IconX width={13} height={13} />
              </button>
            ) : null}
            <button type="submit" className="smx-search-go" aria-label={t('sm.search')}>
              <IconArrowUpRight width={17} height={17} />
            </button>
          </form>

          <div className="smx-pods" data-testid="sm-hero-pods">
            <div className="smx-pod">
              <span className="smx-pod-ico is-cyan" aria-hidden="true"><SmWavesGlyph width={15} height={15} /></span>
              <b className="mono">{analysedWallets ?? '—'}</b>
              <small>{t('sm.engine.analysed')}</small>
            </div>
            <div className="smx-pod" data-testid="sm-pod-qualified" title={verifiedNote}>
              <span className="smx-pod-ico is-mint" aria-hidden="true"><SmVerifiedGlyph width={15} height={15} /></span>
              <b className="mono">{verifiedRead ? (qualifiedWallets ?? '—') : '—'}</b>
              <small>{t('sm.engine.qualified')}</small>
              {/* Only when the two gates disagree: the wider admission count,
                  so a reader is never left wondering why the next pod is 0. */}
              {votingShortfall && (
                <em className="smx-pod-sub" data-testid="sm-pod-admitted">
                  {t('sm.pods.admitted', { n: admittedWallets })}
                </em>
              )}
            </div>
            <div className="smx-pod" data-testid="sm-pod-consensus" title={verifiedNote}>
              <span className="smx-pod-ico is-violet" aria-hidden="true"><SmSignalGlyph width={15} height={15} /></span>
              <b className="mono">{verifiedRead ? consensusActive : '—'}</b>
              <small>{t('sm.engine.consensus')}</small>
            </div>
          </div>
        </motion.section>

        {/*
          THE NAVIGATION DOCK — seven tabs, ONE line.
          Reported: «تب‌ها به صورت افقی و در یک خط باشد». The previous 4+3 grid
          wrapped the last three tabs onto a second row, which on a phone read
          as two different groups of destinations and pushed the content down.
          Now it is a single seven-column rail: every tab visible at once, one
          glyph above one label, and a shared mint pill (`layoutId`) that slides
          between them instead of a hard colour snap.

          Labels are ellipsised by CSS, never truncated in the DOM: the full
          translated string stays the button's text (screen readers and the
          desk probe read it), while a 360px screen shows as much of it as fits.
        */}
        <nav className="smx-dock" role="tablist" aria-label={t('sm.title')}>
          {TABS.map((id) => {
            const Glyph = TAB_GLYPHS[id];
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`smx-dock-btn ${active ? 'is-active' : ''}`}
                onClick={() => selectTab(id)}
                data-testid={`sm-tab-${id}`}
              >
                {active && (
                  <motion.span
                    className="smx-dock-pill"
                    layoutId="sm-dock-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 36, mass: 0.55 }}
                    aria-hidden="true"
                  />
                )}
                <span className="smx-dock-ico" aria-hidden="true"><Glyph width={17} height={17} /></span>
                <span className="smx-dock-label">{t(`sm.tabs.${id}`)}</span>
              </button>
            );
          })}
        </nav>

        {/* THE PANEL — a 220ms/6px entrance on tab change. `key={tab}` makes
            Framer remount on each switch, which is what makes the transition
            run; it animates opacity + transform only, so the list below is
            laid out once and never re-measured mid-animation. */}
        <motion.div
          className="smx-panel"
          key={tab}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
        >
        {/* OVERVIEW */}
        {tab === 'overview' && (
          <>
            {/* The window control + a manual refresh: the page already polls
                every 45s, but a reader who just came back to the tab wants a
                way to ask *now*. */}
            <div className="smx-toolbar">
              <span className="smx-toolbar-ico" aria-hidden="true"><IconClock width={14} height={14} /></span>
              <span className="smx-toolbar-label">{t('sm.windowAria')}</span>
              <span className="smx-toolbar-spacer" />
              <WindowRail t={t} winKey={winKey} onChange={selectWindow} />
              <button
                type="button"
                className={`smx-refresh ${loading ? 'is-busy' : ''}`}
                onClick={() => load(winKey)}
                aria-label={t('common.refresh')}
              >
                <IconRefresh width={15} height={15} />
              </button>
            </div>

            {data?.coverage?.windowCoverage != null && data.coverage.windowCoverage < 0.95 && (
              <div className="smx-hint" data-testid="sm-window-coverage">
                <SmSignalGlyph width={14} height={14} />
                {t('sm.windowPartial', { window: t(`sm.windows.${winKey}`), pct: Math.round((data.coverage.windowCoverage || 0) * 100) })}
              </div>
            )}

            {loading && !data && <Spinner />}
            {error && !data && (
              <EmptyArt
                icon={<SmRiskGlyph width={22} height={22} />}
                title={t('sm.errorOverview')}
                body={error}
              />
            )}

            {/* Honest offline banner — see the `streamDown` flag above. */}
            {data && streamDown && (
              <div className="smx-banner is-warn sm-offline" role="status">
                <span className="smx-banner-ico"><SmRiskGlyph width={16} height={16} /></span>
                <span className="smx-banner-text">{t('sm.dataSourceOffline')}</span>
                <button type="button" className="smx-banner-btn" onClick={() => load(winKey)}>
                  {t('sm.retry')}
                </button>
              </div>
            )}
            {data && streamStale && (
              <div className="smx-banner is-info sm-stale" role="status" data-testid="sm-stale-notice">
                <span className="smx-banner-ico"><SmPulseGlyph width={16} height={16} /></span>
                <span className="smx-banner-text">{t('sm.streamStale')}</span>
              </div>
            )}

            {data && (
              <>
                <IntelligenceTeaser verified={data.verified} onOpen={() => selectTab('intelligence')} />

                {/*
                  Every tile states what it is based on. A window with no
                  labelled event shows «—», never «$0»: zero labelled flow
                  is the absence of an observation, not an observed zero.
                */}
                <div className="smx-metrics">
                  <MetricCard
                    tone="cyan"
                    icon={<SmWavesGlyph width={15} height={15} />}
                    label={t('sm.whaleActivity')}
                    value={streamDown ? '—' : m?.whaleActivity?.value ?? '—'}
                    foot={metricFoot(m?.whaleActivity)}
                  />
                  <MetricCard
                    tone="mint"
                    icon={<SmAccumulateGlyph width={15} height={15} />}
                    label={t('sm.accumulation')}
                    value={streamDown ? '—' : usdOrDash(m?.accumulation?.valueUsd, m?.accumulation?.events)}
                    valueTone={streamDown ? '' : 'sm-up'}
                    foot={metricFoot(m?.accumulation)}
                  />
                  <MetricCard
                    tone="rose"
                    icon={<SmDistributeGlyph width={15} height={15} />}
                    label={t('sm.distribution')}
                    value={streamDown ? '—' : usdOrDash(m?.distribution?.valueUsd, m?.distribution?.events)}
                    valueTone={streamDown ? '' : 'sm-down'}
                    foot={metricFoot(m?.distribution)}
                  />
                </div>

                <FlowSummary flows={data.flows} window={winKey} onMore={() => selectTab('flows')} t={t} m={m} streamDown={streamDown} />

                {!streamDown && cov && (
                  <div className="smx-stamp" data-testid="sm-coverage">
                    <SmPulseGlyph width={13} height={13} />
                    <span>
                      {cov.observedEvents > 0 && observedHours
                        ? t('sm.observedNote', { n: cov.observedEvents, hours: observedHours })
                        : t('sm.observedNoteNew')}
                      {!m?.flowEvents && cov.inWindow > 0 ? ` ${t('sm.noLabelledFlow')}` : ''}
                    </span>
                  </div>
                )}

                {/* Token activity */}
                <section className="sm-section">
                  <SectionHead
                    icon={<SmWavesGlyph width={16} height={16} />}
                    title={t('sm.smartMoneyActivity')}
                    meta={data.tokenActivity?.length ? t('sm.walletsCount', { n: data.tokenActivity.reduce((s, r) => s + (r.wallets || 0), 0) }) : null}
                  />
                  {data.tokenActivity?.length === 0 && (
                    <EmptyArt icon={<SmWavesGlyph width={22} height={22} />} title={t('sm.noActivity')} />
                  )}
                  <TokenActivityRows rows={data.tokenActivity} navigate={navigate} t={t} />
                </section>

                {/* Early detection (collapsible, closed by default) */}
                <section className={`sm-section smx-collapsible ${earlyOpen ? 'is-open' : ''}`} data-testid="sm-overview-early-collapse">
                  <button
                    type="button"
                    className="smx-collapse-head"
                    aria-expanded={earlyOpen}
                    onClick={() => setEarlyOpen((v) => !v)}
                  >
                    <SectionHead
                      icon={<SmSparkGlyph width={16} height={16} />}
                      title={t('sm.earlyDetection')}
                      meta={data.earlyTokens?.tokens?.length ? String(data.earlyTokens.tokens.length) : null}
                    />
                    <span className={`smx-collapse-caret ${earlyOpen ? 'is-open' : ''}`} aria-hidden="true">
                      <IconChevronLeft width={15} height={15} />
                    </span>
                  </button>
                  <div className="smx-collapse-body">
                    <EarlyGrid tokens={data.earlyTokens?.tokens || []} loading={!data.earlyTokens} navigate={navigate} t={t} />
                    <p className="smx-disclaimer">{data.earlyTokens?.note}</p>
                  </div>
                </section>

                {/* Fresh wallets */}
                {data.freshWallets && (data.freshWallets.dataStatus === 'live' || data.freshWallets.dataStatus === 'quiet') && (
                  <section className="sm-section">
                    <SectionHead
                      icon={<SmFreshGlyph width={16} height={16} />}
                      title={t('sm.freshWallets')}
                      meta={data.freshWallets.newWallets != null ? String(data.freshWallets.newWallets) : null}
                    />
                    {data.freshWallets.dataStatus === 'quiet' ? (
                      <EmptyArt icon={<SmFreshGlyph width={22} height={22} />} title={t('sm.quietFresh')} />
                    ) : (
                      <>
                        <div className="smx-miniMetrics">
                          <div><small>{t('sm.newWallets')}</small><b>{data.freshWallets.newWallets}</b></div>
                          <div><small>{t('sm.interesting')}</small><b>{data.freshWallets.interestingWallets}</b></div>
                          <div><small>{t('sm.capital')}</small><b>{fmtUsd(data.freshWallets.capitalUsd)}</b></div>
                        </div>
                        <div className="smx-fresh-grid">
                          {data.freshWallets.wallets?.slice(0, 6).map((w) => (
                            <FreshCard key={`${w.chainId}:${w.address}`} wallet={w} navigate={navigate} t={t} />
                          ))}
                        </div>
                      </>
                    )}
                    <p className="smx-disclaimer">{data.freshWallets.note}</p>
                  </section>
                )}

                {/* Liquidity */}
                {data.liquidityEvents?.events?.length > 0 && (
                  <section className="sm-section">
                    <SectionHead
                      icon={<SmDropletGlyph width={16} height={16} />}
                      title={t('sm.liquidityMovement')}
                      meta={String(data.liquidityEvents.events.length)}
                    />
                    {/* openUrl for the same two reasons as the tx search above:
                        the old `window` state shadowed the global here, and a
                        raw `window.open` is a no-op inside the APK — so tapping
                        a liquidity row silently did nothing. */}
                    <div className="smx-rows">
                      {data.liquidityEvents.events.slice(0, 6).map((e) => {
                        const added = e.kind === 'LP_ADDED';
                        return (
                          <button
                            type="button"
                            key={e.id}
                            className="smx-row"
                            onClick={() => e.explorerTx && openUrl(e.explorerTx)}
                          >
                            <span className={`smx-row-ico is-flat ${added ? 'is-up' : 'is-down'}`} aria-hidden="true">
                              <SmDropletGlyph width={16} height={16} />
                            </span>
                            <span className="smx-row-main">
                              <span className="smx-row-title">{e.symbols}</span>
                              <span className="smx-row-sub">
                                {added ? t('sm.lpAdded') : t('sm.lpRemoved')} · {e.chainShort}{e.dex ? ` · ${e.dex}` : ''}
                              </span>
                            </span>
                            <span className="smx-row-end">
                              <b className={added ? 'sm-up' : 'sm-down'}>{fmtUsd(e.liquidityUsd)}</b>
                              <RiskPill band={e.impact} t={t} />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Solana is not a footnote on an EVM board — and on this page
                    it is also not a call on the deployment's four hours.
                    `SolanaSmartMoneyCard` reads DexScreener and the PUBLIC
                    Solana nodes from the browser, so the Solana section of
                    Smart Money renders with zero function invocations and zero
                    Active CPU. It leads, because it answers "what is moving and
                    who holds it" without a server at all. */}
                <SolanaSmartMoneyCard />
                {/* The block-sample whale card is kept BELOW it, and it now
                    draws nothing when it has nothing: the production feed
                    returns `available:false · UPSTREAM_UNAVAILABLE` (the
                    keyless pool will not serve `getBlock`), and an outage card
                    above a working board is worse than no card. The Whales tab
                    still carries the full ledger + the explicit reason. */}
                <SolanaOverviewCard t={t} navigate={navigate} />

                <p className="smx-disclaimer smx-disclaimer--foot">{t('sm.disclaimer')}</p>
              </>
            )}
          </>
        )}

        {/* WHALES */}
        {tab === 'intelligence' && <SmartMoneyIntelligence />}
        {tab === 'whales' && <WhalesTab navigate={navigate} t={t} />}

        {/* Verified, profitability-backed registry first. Keep the historical
            whale-transfer ranking as explicitly separate context below. */}
        {/* The verified registry is EVM-indexed. The Solana whale list below it
            comes from the SAME sampled payload the whales tab already paid for,
            so this tab costs one chain read, not a second one. */}
        {tab === 'wallets' && <><VerifiedWallets /><WhalesTab navigate={navigate} t={t} smart /></>}

        {/* TOKEN INTELLIGENCE */}
        {tab === 'tokens' && <TokensTab navigate={navigate} t={t} query={query} setQuery={setQuery} winKey={winKey} activity={data?.tokenActivity} />}

        {/* MONEY FLOW */}
        {tab === 'flows' && <FlowsTab t={t} win={winKey} onWindow={selectWindow} />}

        {/* ALERTS */}
        {tab === 'alerts' && <AlertsTab navigate={navigate} t={t} />}
        </motion.div>
      </div>
    </PageTransition>
  );
}

/*
 * The flow card on the overview. Inflow (into an exchange) is the red side:
 * it is supply arriving where it can be sold. Outflow is the green side.
 */
function FlowSummary({ flows, window: win = '24h', onMore, t, m, streamDown }) {
  const f = flows?.windows?.[win] || flows?.windows?.['24h'];
  if (!f) return null;
  const hasFlow = (f.events || 0) > 0;
  const total = Math.max(1, (f.inflowUsd || 0) + (f.outflowUsd || 0));
  const outPct = Math.round(((f.outflowUsd || 0) / total) * 100);
  /* No labelled event in this window is the absence of an observation, not an
     observed zero — and a dead stream is not a quiet market. Both print «—». */
  const flowUsd = (n) => (streamDown || !m?.flowEvents ? '—' : fmtUsd(n));
  return (
    <section className="sm-section smx-flowcard">
      <SectionHead icon={<SmBankGlyph width={16} height={16} />} title={t('sm.moneyFlow')}>
        <button type="button" className="smx-link" onClick={onMore}>
          {t('sm.viewAll')}
          <IconChevronLeft width={13} height={13} />
        </button>
      </SectionHead>
      {hasFlow ? (
        <>
          <div className="smx-flow-nums">
            <div className="is-in">
              <span><SmDistributeGlyph width={12} height={12} />{t('sm.cexInflow')}</span>
              <b>{flowUsd(f.inflowUsd)}</b>
            </div>
            <div className="is-out">
              <span><SmAccumulateGlyph width={12} height={12} />{t('sm.cexOutflow')}</span>
              <b>{flowUsd(f.outflowUsd)}</b>
            </div>
          </div>
          <FlowBar inflow={f.inflowUsd} outflow={f.outflowUsd} />
          <div className="smx-flow-legend">
            <span className="is-in">{100 - outPct}%</span>
            <span className="is-out">{outPct}%</span>
          </div>
        </>
      ) : (
        /* A 0/0 bar reads as «no flow», which is exactly what we do NOT know. */
        <div className="smx-inline-empty">{t('sm.noLabelledFlow')}</div>
      )}
    </section>
  );
}

/**
 * ─── SOLANA ON THE OVERVIEW TAB ─────────────────────────────────────────────
 * «سولانا اسمارت مانی واقعاً کار بکند و در اسمارت مانی باشد»
 *
 * The Solana whale/wallet sections used to live ONLY under the Whales tab.
 * A reader who landed on Smart Money's default overview saw an EVM-only board
 * and reasonably concluded the Solana code was not there. This card puts the
 * same real feed on the first screen. It makes ONE read through `solTrack`,
 * which already de-duplicates for two minutes on the client and 15 minutes at
 * the CDN; it does not start a second poll.
 */
function SolanaOverviewCard({ t, navigate }) {
  const [watch, setWatch] = useState(null);
  const [state, setState] = useState('loading');
  useEffect(() => {
    let on = true;
    getSolanaWhales('usd')
      .then((out) => {
        if (!on) return;
        setWatch(out?.ok ? out.data : null);
        setState(out?.ok ? 'done' : (out?.code || 'NETWORK'));
      })
      .catch(() => { if (on) setState('NETWORK'); });
    return () => { on = false; };
  }, []);

  const read = useMemo(() => (watch ? readSolanaWhales({ watch }) : null), [watch]);
  const top = read?.measured && watch?.transfers?.length ? watch.transfers[0] : null;

  /* Nothing measured → nothing rendered. See the mount site: the browser-read
     Solana board above this one is the primary surface, and this card's job is
     to add the chain-sample ledger when there IS one. A `state !== 'loading'`
     outage message here would push a dead card under a live one on every load
     of the app's most-used Solana screen. The Whales tab keeps the reason. */
  if (read && !read.measured) return null;
  if (!read && state !== 'loading' && state !== 'idle') return null;

  return (
    <div className="smx-solover" data-testid="sm-solana-overview">
      <div className="smx-solwhale-head">
        <span className="smx-solwhale-ico" aria-hidden="true"><SmWavesGlyph width={14} height={14} /></span>
        <b>{t('sm.solWhalesTitle')}</b>
        <span className="smx-solover-open">
          <button type="button" onClick={() => navigate('/smart-money?tab=whales')}>
            {t('sm.solWhaleOpenTab', { defaultValue: 'همه نهنگ‌ها' })}
          </button>
        </span>
      </div>
      {read?.measured ? (
        <>
          <p className="smx-solwhale-lean" dir="auto">{t('sm.solWhaleMoved', { n: Math.round(read.solMoved).toLocaleString() })}</p>
          <p className="smx-solwhale-note">{t('sm.solWhaleCoverage', {
            n: watch?.coverage?.blocksPerRefresh ?? 0,
            reused: watch?.coverage?.sampleMs ? Math.round(watch.coverage.sampleMs / 60_000) : 20
          })}</p>
          {top && isSolanaAddress(top.to) && (
            <button
              type="button"
              className="smx-solwhale-track"
              data-testid="sm-solana-overview-track"
              onClick={() => {
                saveWatchedAddress(top.to);
                invalidateSolTrack();
                navigate(`/smart-wallet?track=${encodeURIComponent(top.to)}`);
              }}
            >
              {t('sm.solTrackWhale')}
            </button>
          )}
        </>
      ) : (
        <p className="smx-solwhale-note">
          {state === 'loading'
            ? '…'
            : (watch?.available === false || state !== 'done'
              ? t('sm.solWhaleUnavailable')
              : t('sm.solWhaleEmpty'))}
        </p>
      )}
    </div>
  );
}

function WhalesTab({ navigate, t, smart }) {
  const [rows, setRows] = useState(null);
  const [note, setNote] = useState(null);
  const [err, setErr] = useState(null);
  /*
   * ─── THE SOLANA FEED IS FETCHED HERE, ONCE ────────────────────────────────
   *
   * «نهنگ‌های سولانا و کیف پول‌های سولانا را در هوشمند مانی اضافه کن.»
   *
   * The two Solana surfaces — where the SOL went (the chain read) and who moved
   * it (the wallet read) — are two readings of ONE payload. They used to be
   * fetched inside the card that showed them, which was fine while there was
   * only one card; adding the wallet list would have made the same five-minute
   * cached read twice per view, and in the `wallets` tab (where two WhalesTabs
   * mount) four times.
   *
   * So the fetch moved up, next to the EVM board. `readSolanaWhales` and
   * `readSolanaWallets` are both pure functions over these bytes — no request,
   * no timer — and `getSolanaWhales` already de-duplicates inside 120 s on the
   * client and 15 min at the CDN. One payload, two readings.
   *
   * COST, because Fluid Active CPU is the budget this page lives on:
   *   · the wallet read is 8.8 µs over the full 40-row ledger (measured), and
   *     it runs once per payload change, not per render or per poll;
   *   · the request is the SAME one the card already made, so adding the wallet
   *     list adds ZERO invocations — the number of Solana reads per view is 1;
   *   · both readings happen inside a `useMemo` on `solWatch`, so a window
   *     change or an unrelated re-render does not re-aggregate anything.
   */
  const [solWatch, setSolWatch] = useState(null);
  const [solState, setSolState] = useState('idle');
  useEffect(() => {
    let on = true;
    fetchWhales(smart ? 1_000_000 : 250_000)
      .then((d) => { if (!on) return; setRows(d.wallets || []); setNote(d.note || null); })
      .catch((e) => on && setErr(e.message));
    setSolState('loading');
    getSolanaWhales('usd')
      .then((out) => {
        if (!on) return;
        setSolWatch(out?.ok ? out.data : null);
        setSolState(out?.ok ? 'done' : (out?.code || 'NETWORK'));
      })
      .catch(() => { if (on) { setSolWatch(null); setSolState('NETWORK'); } });
    return () => { on = false; };
  }, [smart]);

  const solWallets = useMemo(() => (solWatch ? readSolanaWallets({ watch: solWatch }) : null), [solWatch]);

  if (err) {
    return (
      <EmptyArt
        icon={<SmRiskGlyph width={22} height={22} />}
        title={t('sm.errorOverview')}
        body={err}
      />
    );
  }
  if (!rows) return <Spinner />;
  if (!rows.length) return <EmptyArt icon={<SmWhaleGlyph width={22} height={22} />} title={t('sm.noWhales')} />;

  /*
   * All three risk bands are counted and shown, including the ones with a zero
   * — a rail that only lists the bands that happen to appear makes «no LOW
   * wallet» indistinguishable from «LOW is not a band this page tracks».
   */
  const bands = ['LOW', 'MEDIUM', 'HIGH'];
  const bandCount = bands.reduce((acc, b) => {
    acc[b] = rows.filter((w) => (['LOW', 'MEDIUM', 'HIGH'].includes(w.riskBand) ? w.riskBand : 'MEDIUM') === b).length;
    return acc;
  }, {});

  return (
    <section className="sm-section">
      <SectionHead
        icon={<SmWhaleGlyph width={16} height={16} />}
        title={smart ? t('sm.smartWalletsTitle') : t('sm.whaleTracking')}
        meta={String(rows.length)}
      />
      <div className="smx-chips">
        {bands.map((b) => (
          <span key={b} className={`smx-chip smx-risk is-${b.toLowerCase()}`}>
            <SmRiskGlyph width={11} height={11} />
            {t(`sm.riskBand.${b}`)}
            <b className="mono">{bandCount[b]}</b>
          </span>
        ))}
        {/* Which chain the board actually covers. Everything below is EVM
            scanner output; saying so is what keeps the Solana card below from
            reading as "Solana has no whales". */}
        <span className="smx-chip smx-chip--note">
          {t('sm.whalesScope')}
        </span>
      </div>
      <div className="smx-whale-grid">
        {rows.map((w, i) => (
          <WhaleCard
            key={`${w.chainId}:${w.address}`}
            wallet={w}
            index={i}
            navigate={navigate}
            t={t}
          />
        ))}
      </div>
      <SolanaWhaleCard t={t} watch={solWatch} state={solState} navigate={navigate} />
      <SolanaWallets
        t={t}
        read={solWallets}
        state={solState}
        onOpen={(address) => navigate(`/smart-money/wallet/solana/${address}`)}
      />
      <p className="smx-disclaimer">{note || t('sm.whaleDisclaimer')}</p>
    </section>
  );
}

/*
 * ─── SOLANA WHALES, ON THE WHALE TAB ─────────────────────────────────────────
 * «نهنگ‌های سولانا هم نشان داده شوند»
 *
 * They were already READ — the Smart Wallet panel has shown them for a while —
 * but a reader looking at whales had no reason to open the wallet screen to
 * find out that a whole other chain exists. So the same payload is rendered
 * here, through `readSolanaWhales`, which is what turns raw movements into a
 * reading: which side of each movement is a NAMED venue (that is the only thing
 * that makes it sell intent vs accumulation), how much moved wallet-to-wallet
 * (which is flow, not intent), and how much of the chain the sample actually
 * saw.
 *
 * It costs NOTHING: the payload arrives as a prop from `WhalesTab`, which
 * already fetches it once for the wallet list below. This card and
 * `readSolanaWallets` are two readings of those same bytes. A blocked or empty
 * feed renders its REASON — an empty whale list is not the same claim as "the
 * node did not answer".
 */
function SolanaWhaleCard({ t, watch, state, navigate }) {
  const read = useMemo(() => (watch ? readSolanaWhales({ watch }) : null), [watch]);
  if (state === 'loading' && !read) return null;
  /* Nothing to say and nothing measured: stay silent rather than print an
     empty card that looks like a measured zero. */
  if (!read && !watch) return null;

  const lean = read?.direction === 'ACCUMULATION' ? 'up' : read?.direction === 'DISTRIBUTION' ? 'down' : null;
  const coverage = watch?.coverage || null;

  return (
    <div className="smx-solwhale" data-testid="sm-solana-whales">
      <div className="smx-solwhale-head">
        <span className="smx-solwhale-ico" aria-hidden="true"><SmWavesGlyph width={14} height={14} /></span>
        <b>{t('sm.solWhalesTitle')}</b>
        {read?.movements > 0 && (
          <span className="smx-solwhale-meta mono">
            {t('sm.solWhaleMoved', { n: Math.round(read.solMoved).toLocaleString() })}
          </span>
        )}
      </div>

      {read?.measured ? (
        <>
          <div className="smx-solwhale-stats">
            <div>
              <small>{t('sm.solWhaleToVenues')}</small>
              <b className="mono sm-down">{read.intoVenuesSol ? Math.round(read.intoVenuesSol).toLocaleString() : '—'}</b>
            </div>
            <div>
              <small>{t('sm.solWhaleFromVenues')}</small>
              <b className="mono sm-up">{read.outOfVenuesSol ? Math.round(read.outOfVenuesSol).toLocaleString() : '—'}</b>
            </div>
            <div>
              <small>{t('sm.solWhaleWalletToWallet')}</small>
              <b className="mono">{read.walletToWalletSol ? Math.round(read.walletToWalletSol).toLocaleString() : '—'}</b>
            </div>
          </div>
          {/* The lean needs breadth, not just size: `confident` is false when a
              single labelled movement carries the whole direction. */}
          <p className={`smx-solwhale-lean ${lean ? `is-${lean}` : ''}`}>
            {!lean
              ? t('sm.solWhaleNoLean')
              : t(read.confident ? 'sm.solWhaleLeanConfident' : 'sm.solWhaleLeanThin', {
                side: t(lean === 'up' ? 'sm.solWhaleAccumulating' : 'sm.solWhaleDistributing'),
                n: read.labelledMovements
              })}
          </p>
          <ul className="smx-solwhale-list">
            {(watch?.transfers || []).slice(0, 5).map((row) => (
              <li key={row.id}>
                <span className="mono" dir="ltr">{(Math.round(Number(row.sol) || 0)).toLocaleString()} SOL</span>
                <span className="smx-solwhale-path">
                  {row.fromLabel || (row.from ? shortAddr(row.from, 'solana') : '—')}
                  <i aria-hidden="true">→</i>
                  {row.toLabel || (row.to ? shortAddr(row.to, 'solana') : '—')}
                </span>
                {/* A whale row is a lead, not a dead statistic: tracking the
                    wallet has a real effect — Smart Wallet reads its live
                    balance and last 25 signatures. Only base-58 wallets get
                    the button; a labelled venue is not an address here. */}
                {isSolanaAddress(row.to) && (
                  <button
                    type="button"
                    className="smx-solwhale-track"
                    data-testid="sm-solana-track-whale"
                    onClick={() => {
                      saveWatchedAddress(row.to);
                      invalidateSolTrack();
                      navigate(`/smart-wallet?track=${encodeURIComponent(row.to)}`);
                    }}
                    title={t('sm.solTrackWhale')}
                  >
                    {t('sm.solTrackWhale')}
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p className="smx-solwhale-note">
            {t('sm.solWhaleCoverage', {
              n: coverage?.blocksPerRefresh ?? 0,
              reused: coverage?.sampleMs ? Math.round(coverage.sampleMs / 60_000) : 20
            })}
          </p>
        </>
      ) : (
        /* `available:false` means the node/Solscan did not answer. That is a
           different sentence from "no whale moved in the block we read". */
        <p className="smx-solwhale-note">
          {watch?.available === false
            ? (watch?.reason === 'UPSTREAM_UNAVAILABLE'
              ? t('sm.solWhaleUnavailable')
              : t('sm.solWhaleEmpty'))
            : t('sm.solWhaleUnavailable')}
        </p>
      )}
    </div>
  );
}

/*
 * ─── SOLANA WALLETS — «کیف پول‌های سولانا» ──────────────────────────────────
 * The chain read above answers «where is SOL going?». It does not answer the
 * question a reader asks next: «کدام کیف پول‌ها؟» — which wallets are the ones
 * doing it. That list used to be something you assembled in your head from the
 * five movement rows.
 *
 * It is built from the SAME payload the card above already paid for
 * (`readSolanaWallets`), so this section costs no request, no timer and no
 * state. Each row states the gross it moved, the observed net, and — only when
 * a venue is named on exactly one side — the lean, with its own sample count.
 *
 * A venue wallet (Binance, Kraken, …) is the counterparty, never a whale, and
 * the engine filters it out before it reaches here.
 */
function SolanaWallets({ t, read, state, onOpen }) {
  if (state === 'loading' && !read) return null;
  if (!read) return null;

  if (!read.measured) {
    return (
      <div className="smx-solwal" data-testid="sm-solana-wallets">
        <div className="smx-solwal-head">
          <b>{t('sm.solWalletsTitle')}</b>
        </div>
        <p className="smx-solwal-note">
          {read.available === false && read.reason === 'UPSTREAM_UNAVAILABLE'
            ? t('sm.solWhaleUnavailable')
            : t('sm.solWalletsEmpty')}
        </p>
      </div>
    );
  }

  const leanCls = (lean) => (lean === 'ACCUMULATION' ? 'is-up' : lean === 'DISTRIBUTION' ? 'is-down' : '');

  return (
    <div className="smx-solwal" data-testid="sm-solana-wallets">
      <div className="smx-solwal-head">
        <span className="smx-solwal-ico" aria-hidden="true"><SmWalletGlyph width={14} height={14} /></span>
        <b>{t('sm.solWalletsTitle')}</b>
        <span className="smx-solwal-meta mono">{read.count}</span>
        {/* Breadth before size: one wallet carrying most of the sample is a
            concentration, and saying it is cheaper than being misread. */}
        {read.topSharePct != null && read.topSharePct >= 50 && (
          <span className="smx-chip smx-chip--note">{t('sm.solWalletsConcentrated', { pct: read.topSharePct })}</span>
        )}
      </div>

      <ul className="smx-solwal-list">
        {read.wallets.map((w, i) => (
          <li key={w.address} className="smx-solwal-row">
            <span className="smx-solwal-rank mono">{String(i + 1).padStart(2, '0')}</span>
            <button
              type="button"
              className="smx-solwal-hit"
              onClick={() => onOpen(w.address)}
            >
              <span className="smx-solwal-body">
                <span className="smx-solwal-top">
                  <span className="mono" dir="ltr">{w.label || shortAddr(w.address, 'solana')}</span>
                  {w.lean && <i className={`smx-solwal-lean ${leanCls(w.lean)}`}>{t(`sm.solWhale${w.lean === 'ACCUMULATION' ? 'Accumulating' : 'Distributing'}`)}</i>}
                </span>
                <span className="smx-solwal-sub">
                  {t('sm.solWalletsMoved', { sol: Math.round(w.movedSol).toLocaleString() })}
                  {w.movements > 1 ? ` · ${t('sm.solWalletsMovements', { n: w.movements })}` : ''}
                </span>
              </span>
              <span className="smx-solwal-end">
                <b className={`mono ${w.netSol > 0 ? 'sm-up' : w.netSol < 0 ? 'sm-down' : ''}`} dir="ltr">
                  {w.netSol > 0 ? '+' : ''}{Math.round(w.netSol).toLocaleString()}
                </b>
                <small>{t('sm.solWalletsNet')}</small>
                {/* The lean is only printed when the sample behind it is wide
                    enough; otherwise the row says so instead of implying one. */}
                {w.lean && !w.confident && (
                  <small className="smx-solwal-thin">{t('sm.solWhaleLeanThin', { side: '', n: w.labelledMovements })}</small>
                )}
              </span>
              <span className="smx-solwal-go" aria-hidden="true"><IconArrowUpRight width={13} height={13} /></span>
            </button>
          </li>
        ))}
      </ul>

      <p className="smx-solwal-note">
        {t('sm.solWalletsSample', {
          n: read.sampled?.slot ? Math.round(read.sampled.slot) : 0
        })}
      </p>
    </div>
  );
}

/*
 * THE TOKEN TAB — «اطلاعات توکن‌ها تب در هوشمند مانی اطلاعاتی را نشان نمی‌دهد»
 * ───────────────────────────────────────────────────────────────────────────
 * The tab used to be ONE section: «تشخیص زودهنگام». When the DexScreener
 * early-token feed answered with an empty list (normal whenever no brand-new
 * pair cleared the liquidity filter in the last few hours), the whole tab was
 * a search box, an empty state and a paragraph — while the overview two taps
 * away was showing real token accumulations. Nothing was broken in the fetch;
 * the tab simply asked a narrower question than the page already had answers
 * for.
 *
 * It now leads with the same activity rows the overview renders (passed down,
 * not re-fetched), then the early-token grid and the fresh wallets. Search
 * filters all three. Every empty state is the honest one, and the window the
 * numbers belong to is printed in the header — so a quiet feed reads as
 * "nothing observed in this window", never as a broken screen.
 */
function TokensTab({ navigate, t, query, setQuery, winKey, activity }) {
  const [early, setEarly] = useState(null);
  const [fresh, setFresh] = useState(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let on = true;
    setBusy(true);
    Promise.allSettled([fetchEarlyTokens(30), fetchFreshWallets()]).then(([a, b]) => {
      if (!on) return;
      setEarly(a.status === 'fulfilled' ? (a.value?.tokens || []) : []);
      setFresh(b.status === 'fulfilled' ? b.value : null);
      setBusy(false);
    });
    return () => { on = false; };
  }, [tick]);

  const q = String(query || '').trim().toLowerCase();
  const hits = (row) => !q
    || String(row?.symbol || '').toLowerCase().includes(q)
    || String(row?.address || row?.token || '').toLowerCase().includes(q);

  const activityRows = (activity || []).filter(hits);
  const earlyRows = (early || []).filter(hits);
  const freshRows = (fresh?.wallets || []).filter(hits);
  /* One read over the whole (unfiltered) feed: concentration and breadth are
     properties of the feed, not of the reader's search box. */
  const freshRead = useMemo(() => readFreshWallets({ wallets: fresh?.wallets || [] }), [fresh]);
  /* The cards below render `fresh.wallets` (the raw payload, filtered by the
     search box), but the earlyness lives on the READ rows. One map, built once
     per payload, joins them — cheaper than re-running the engine per card and
     impossible for a card to show a different score than the summary chips. */
  const earlyByAddr = useMemo(() => {
    const m = new Map();
    for (const w of freshRead.rows || []) m.set(String(w.address).toLowerCase(), w.early);
    return m;
  }, [freshRead]);
  /*
   * THE READ WAS COMPUTED AND THEN IGNORED.
   *
   * `freshRead` decided which rows were verified-fresh, and the grid below
   * rendered `fresh.wallets` — the raw payload — so a row the read had thrown
   * out as unverifiable still got a card, with a «Smart» star and a capital
   * figure, while the summary chips above it counted a different set. Two
   * numbers about one payload, disagreeing on the same screen.
   *
   * The grid now renders the read's own rows (search-filtered), so the count in
   * the chips and the cards underneath it are the same list by construction.
   */
  const verifiedRows = useMemo(() => {
    const keep = new Set((freshRead.rows || []).map((w) => String(w.address).toLowerCase()));
    return freshRows.filter((w) => keep.has(String(w.address).toLowerCase()));
  }, [freshRows, freshRead]);
  const nothing = early !== null && !activityRows.length && !earlyRows.length && !freshRows.length;

  return (
    <>
      {/* Search and a manual refresh live in ONE bar: the tab reads three feeds
          and the reader should be able to ask all three again with one tap. */}
      <form
        className="smx-search smx-search--inline smx-toksearch"
        onSubmit={(e) => { e.preventDefault(); setTick((n) => n + 1); }}
        role="search"
      >
        <span className="smx-search-ico" aria-hidden="true"><IconSearch width={16} height={16} /></span>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('sm.tokenSearch')}
          aria-label={t('sm.tokenSearch')}
          spellCheck="false"
        />
        {query ? (
          <button type="button" className="smx-search-clear" onClick={() => setQuery('')} aria-label={t('common.clear')}>
            <IconX width={13} height={13} />
          </button>
        ) : null}
        <button
          type="submit"
          className={`smx-refresh smx-toksearch-go ${busy ? 'is-busy' : ''}`}
          aria-label={t('common.refresh')}
        >
          <IconRefresh width={15} height={15} />
        </button>
      </form>

      {/* What this tab is made of, in three numbers. */}
      <div className="smx-tokstats">
        <div>
          <span className="smx-tokstats-ico is-mint" aria-hidden="true"><SmAccumulateGlyph width={14} height={14} /></span>
          <b className="mono">{activity ? activityRows.length : '—'}</b>
          <small>{t('sm.smartMoneyActivity')}</small>
        </div>
        <div>
          <span className="smx-tokstats-ico is-cyan" aria-hidden="true"><SmSparkGlyph width={14} height={14} /></span>
          <b className="mono">{early ? earlyRows.length : '—'}</b>
          <small>{t('sm.earlyDetection')}</small>
        </div>
        <div>
          <span className="smx-tokstats-ico is-violet" aria-hidden="true"><SmFreshGlyph width={14} height={14} /></span>
          <b className="mono">{fresh ? freshRows.length : '—'}</b>
          <small>{t('sm.freshWallets')}</small>
        </div>
      </div>

      {nothing && (
        <EmptyArt
          icon={<SmCoinGlyph width={22} height={22} />}
          title={t('sm.noEarly')}
          body={t('sm.tokenTabEmpty')}
        />
      )}

      {activityRows.length > 0 && (
        <section className="sm-section" data-testid="sm-tokens-activity">
          <SectionHead
            icon={<SmWavesGlyph width={16} height={16} />}
            title={t('sm.smartMoneyActivity')}
            meta={`${t(`sm.windows.${winKey}`)} · ${t('sm.walletsCount', { n: activityRows.reduce((s, r) => s + (r.wallets || 0), 0) })}`}
          />
          <TokenActivityRows rows={activityRows} navigate={navigate} t={t} />
        </section>
      )}

      <section className="sm-section smx-tokens-dup">
        <SectionHead
          icon={<SmSparkGlyph width={16} height={16} />}
          title={t('sm.earlyDetection')}
          meta={early ? String(earlyRows.length) : null}
        />
        {!early ? <Spinner /> : <EarlyGrid tokens={earlyRows} navigate={navigate} t={t} />}
        <p className="smx-disclaimer">{t('sm.earlyNote')}</p>
      </section>

      {verifiedRows.length > 0 && (
        <section className="sm-section smx-tokens-dup">
          <SectionHead icon={<SmFreshGlyph width={16} height={16} />} title={t('sm.freshWallets')} meta={String(verifiedRows.length)} />
          {/*
            * «کیف پول‌های تازه» as a READING, not a row of cards. Three things
            * the list could not say: whether the feed is one actor or many
            * (`dominant`), whether the money ARRIVED and stayed or passed
            * through (`watch` vs `passThrough`), and how many rows were thrown
            * out for having no verifiable counter (`unverified`). All three are
            * computed from the same payload the grid below already renders.
            */}
          <FreshSummary read={freshRead} t={t} />
          <div className="smx-fresh-grid">
            {verifiedRows.slice(0, 6).map((w) => (
              <FreshCard
                key={`${w.chainId}:${w.address}`}
                wallet={{ ...w, early: earlyByAddr.get(String(w.address).toLowerCase()) || null }}
                navigate={navigate}
                t={t}
              />
            ))}
          </div>
        </section>
      )}

      <p className="smx-disclaimer">{t('sm.tokenTabNote')}</p>
    </>
  );
}

/*
 * The flow tab shows the SAME window the overview rail is showing. It used to
 * own a private `win` state that always started at '24h', so switching to «۷
 * روز» on the overview and then opening «جریان نقدینگی» reset the choice with
 * no visible cause — the second half of «تب هفته و ماه کار نمیده».
 */
function FlowsTab({ t, win = '24h', onWindow }) {
  const [flows, setFlows] = useState(null);
  const [liq, setLiq] = useState(null);
  const [exchanges, setExchanges] = useState(null);
  useEffect(() => {
    let on = true;
    fetchFlows().then((d) => on && setFlows(d)).catch(() => on && setFlows({ windows: {} }));
    fetchLiquidity().then((d) => on && setLiq(d.events || [])).catch(() => on && setLiq([]));
    fetchExchanges().then((d) => on && setExchanges(d)).catch(() => {});
    return () => { on = false; };
  }, []);

  const f = flows?.windows?.[win];
  const hasFlow = (f?.events || 0) > 0;
  const dash = (n) => (hasFlow ? fmtUsd(n) : '—');
  const total = Math.max(1, (f?.inflowUsd || 0) + (f?.outflowUsd || 0));
  const outPct = Math.round(((f?.outflowUsd || 0) / total) * 100);

  return (
    <>
      <section className="sm-section smx-flowtab">
        <SectionHead icon={<SmBankGlyph width={16} height={16} />} title={t('sm.exchangeFlow')} />
        <FlowsWindowRail t={t} win={win} onWindow={onWindow} />

        {!flows ? <Spinner /> : (
          <>
            <div className="smx-net">
              <span className="smx-net-lab">{t('sm.netFlow')}</span>
              <b className={(f?.netUsd || 0) >= 0 ? 'sm-up' : 'sm-down'}>{dash(f?.netUsd)}</b>
              <span className="smx-net-cols">
                <span className="is-in">↓ {t('sm.cexInflow')} · {dash(f?.inflowUsd)}</span>
                <span className="is-out">↑ {t('sm.cexOutflow')} · {dash(f?.outflowUsd)}</span>
              </span>
            </div>

            {hasFlow ? (
              <>
                <FlowBar inflow={f.inflowUsd} outflow={f.outflowUsd} />
                <div className="smx-flow-legend">
                  <span className="is-in">{100 - outPct}%</span>
                  <span className="is-out">{outPct}%</span>
                </div>
              </>
            ) : (
              <div className="smx-inline-empty">
                {flows.dataStatus === 'unavailable' ? t('sm.dataSourceOffline') : t('sm.noLabelledFlow')}
              </div>
            )}

            {f && typeof f.coverage === 'number' && f.coverage < 0.95 && (
              <div className="smx-hint">{t('sm.windowCoverage', { pct: Math.round(f.coverage * 100) })}</div>
            )}

            {f?.byExchange?.length > 0 && (
              <div className="smx-ex-grid">
                {f.byExchange.map((r) => {
                  const rowTotal = Math.max(1, (r.inflowUsd || 0) + (r.outflowUsd || 0));
                  return (
                    <div key={r.exchange} className="smx-ex">
                      <div className="smx-ex-top">
                        <b>{r.exchange}</b>
                        <span className={r.netUsd >= 0 ? 'sm-up' : 'sm-down'}>{fmtUsd(r.netUsd)}</span>
                      </div>
                      <div className="smx-ex-bar" aria-hidden="true">
                        <i className="is-in" style={{ width: `${Math.round(((r.inflowUsd || 0) / rowTotal) * 100)}%` }} />
                        <i className="is-out" style={{ width: `${Math.round(((r.outflowUsd || 0) / rowTotal) * 100)}%` }} />
                      </div>
                      <div className="smx-ex-legend">
                        <span className="is-in">↓ {fmtUsd(r.inflowUsd)}</span>
                        <span className="is-out">↑ {fmtUsd(r.outflowUsd)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
        <p className="smx-disclaimer">{flows?.note}</p>
      </section>

      <section className="sm-section">
        <SectionHead icon={<SmDropletGlyph width={16} height={16} />} title={t('sm.liquidityMovement')} />
        {!liq ? <Spinner /> : !liq.length ? (
          <EmptyArt icon={<SmDropletGlyph width={22} height={22} />} title={t('sm.noLiquidity')} />
        ) : (
          <div className="smx-rows">
            {liq.slice(0, 20).map((e) => {
              const added = e.kind === 'LP_ADDED';
              return (
                <button type="button" key={e.id} className="smx-row" onClick={() => e.explorerTx && openUrl(e.explorerTx)}>
                  <span className={`smx-row-ico is-flat ${added ? 'is-up' : 'is-down'}`} aria-hidden="true">
                    <SmDropletGlyph width={16} height={16} />
                  </span>
                  <span className="smx-row-main">
                    <span className="smx-row-title">{e.symbols}</span>
                    <span className="smx-row-sub">{e.chainShort}{e.dex ? ` · ${e.dex}` : ''}</span>
                  </span>
                  <span className="smx-row-end">
                    <b className={added ? 'sm-up' : 'sm-down'}>{fmtUsd(e.liquidityUsd)}</b>
                    <RiskPill band={e.impact} t={t} />
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {exchanges && (
        <section className="sm-section">
          <SectionHead icon={<SmBankGlyph width={16} height={16} />} title={t('sm.cexRegistry')} />
          <div className="smx-chips">
            {exchanges.exchanges?.map((ex) => <span key={ex} className="smx-chip">{ex}</span>)}
          </div>
          {flows?.observedExchanges?.length > 0 && (
            <div className="smx-hint">{t('sm.observedExchanges')}: {flows.observedExchanges.join(' · ')}</div>
          )}
          <p className="smx-disclaimer">{exchanges.note}</p>
        </section>
      )}
    </>
  );
}

/*
 * THE WATCHLIST DIGEST — «پیگیری کیف پول» finally says something.
 *
 * The tracking layer has always written rows to localStorage and posted them to
 * the server, and the reader has never been told anything about them: no count,
 * no status, no sign that a tracked wallet had moved. This is the read, and it
 * is deliberately CHEAP — it never fetches. Every tracked wallet's status is
 * `pending` until a wallet page has actually been opened, and a `pending` row
 * is rendered as «خوانده‌نشده», never as «۰ تغییر»:
 *
 *   · `readWatchlist` compares each row against the snapshot taken when the
 *     reader tapped «Track» (see lib/walletTracking.js);
 *   · `nextToRead` names which rows are worth opening, capped at 8, and this
 *     panel offers ONE button that opens them — the same wallet endpoint the
 *     wallet page already calls, at 120 s CDN / 30 s browser cache, so a full
 *     digest of eight wallets is at most eight cached reads per visit, and the
 *     server-side cache key is now per-wallet instead of per-clock (see
 *     `analyzeWallet`).
 *
 * No new page, no new route, no polling: the digest renders on the tab that
 * already exists and re-reads only when the reader taps.
 *
 * ─── COST (Fluid Active CPU, measured 2026-11-12) ───────────────────────────
 * RENDER  `readWatchlist` 12.9 µs / 24 rows, `nextToRead` 2.8 µs, both in a
 *         `useMemo` on [rows, wallets] — they run when the tab mounts or the
 *         reader taps, never on a timer. The digest renders nothing at all when
 *         no wallet is tracked, which is the default state.
 * READS   Zero on mount. One tap opens at most 8 wallets, SEQUENTIALLY, through
 *         the endpoint the wallet page already calls (30 s browser / 120 s CDN
 *         cache). Eight parallel reads would be eight simultaneous five-source
 *         fan-outs; sequential keeps the burst a burst.
 * CACHE   The real saving is in `analyzeWallet`: its cache key used to embed
 *         the live read budget, so it never hit and every open of a tracked
 *         wallet re-read five upstream sources. It now keys on `budgetTier`, so
 *         re-opening the same wallet inside the 120 s TTL costs no upstream
 *         call at all — a strict reduction against the previous build.
 * CLIENT  `readFreshWallets` grew from 8.8 µs to 41.4 µs over 40 rows (it now
 *         runs the earlyness ladder per row), still in the memo that only fires
 *         when the payload changes. 41 µs once per fetched payload is not a
 *         CPU line item; a second network round-trip would have been.
 */
function WatchDigest({ navigate, t }) {
  const [rows, setRows] = useState([]);
  const [wallets, setWallets] = useState({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);

  const reload = useCallback(() => {
    import('../lib/smartMoneyWatch').then(({ getTracked }) => setRows(getTracked() || []));
  }, []);
  useEffect(() => { reload(); }, [reload]);

  const read = useMemo(() => readWatchlist({ rows, wallets }), [rows, wallets]);
  const queue = useMemo(() => nextToRead({ rows }), [rows]);

  const readNow = useCallback(() => {
    if (busy || !queue.length) return;
    setBusy(true);
    setNote(null);
    // Sequential, not parallel: eight concurrent wallet reads is eight upstream
    // fan-outs at once, and the point of the cap is to spend the budget slowly.
    (async () => {
      const next = { ...wallets };
      let failures = 0;
      for (const item of queue) {
        const lowerKey = `${item.chain}:${item.chain === 'solana' ? item.address : String(item.address || '').toLowerCase()}`;
        try {
          const w = await fetchWallet(item.chain, item.address);
          next[item.key] = w;
          next[lowerKey] = w;
          const { stampRead } = await import('../lib/smartMoneyWatch');
          stampRead(item.chain, item.address);
        } catch {
          failures += 1;
          const fallback = { dataStatus: 'unavailable' };
          next[item.key] = fallback;
          next[lowerKey] = fallback;
        }
      }
      setWallets(next);
      reload();
      setNote(failures ? 'partial' : 'ok');
      setBusy(false);
    })();
  }, [busy, queue, wallets, reload]);

  if (!read.count) return null;

  const chainTag = (c) => {
    const s = String(c ?? '');
    if (s === '1' || s === 'eth' || s === 'ethereum') return 'ETH';
    if (s === '56' || s === 'bsc') return 'BSC';
    if (s === '8453' || s === 'base') return 'BASE';
    if (s === '42161' || s === 'arbitrum') return 'ARB';
    if (s === 'solana') return 'SOL';
    return s.toUpperCase() || 'EVM';
  };

  return (
    <div className="smx-chips smx-watchdigest" data-testid="sm-watch-digest">
      <div className="smx-watch-head">
        <span className="smx-chip">
          <SmBellGlyph width={12} height={12} />
          {t('sm.watchDigest')} · {read.count}
        </span>
        {read.active > 0 && (
          <span className="smx-chip is-mint">{t('sm.watchDigestActive', { n: read.active })}</span>
        )}
        {read.stillEarly > 0 && (
          <span className="smx-chip">{t('sm.watchDigestStillEarly', { n: read.stillEarly })}</span>
        )}
        {read.pending > 0 && (
          <span className="smx-chip smx-chip--note">{t('sm.watchDigestPending', { n: read.pending })}</span>
        )}
        {read.unavailable > 0 && (
          <span className="smx-chip is-warn">{t('sm.watchDigestUnavailable', { n: read.unavailable })}</span>
        )}
        {read.quiet > 0 && (
          <span className="smx-chip">{t('sm.watchDigestQuiet', { n: read.quiet })}</span>
        )}
        {note === 'partial' && <span className="smx-chip is-warn">{t('sm.watchStatusUnavailable')}</span>}
        <span className="smx-watch-spacer" />
        {queue.length > 0 && (
          <button
            type="button"
            className={`smx-chip smx-chip--act ${busy ? 'is-busy' : ''}`}
            onClick={readNow}
            disabled={busy}
          >
            <IconRefresh width={13} height={13} />
            <span>{t('sm.watchReadNow')} · {queue.length}</span>
          </button>
        )}
      </div>

      {read.rows.length > 0 && (
        <div className="smx-watch-list">
          {read.rows.map((r) => (
            <button
              key={`${r.chain}:${r.address}`}
              type="button"
              className="smx-chip smx-chip--nav smx-watch-card"
              onClick={() => navigate(`/smart-money/wallet/${r.chain}/${r.address}`)}
            >
              <span className="smx-watch-ico" aria-hidden="true">
                <SmWalletGlyph width={16} height={16} />
              </span>
              <span className="smx-watch-body">
                <span className="smx-watch-title">
                  <b>{r.label || t('sm.wallet')}</b>
                  <span className="smx-watch-chain mono">{chainTag(r.chain)}</span>
                </span>
                <span className="smx-watch-addr mono" dir="ltr">
                  {shortAddr(r.address)}
                </span>
              </span>
              <span className="smx-watch-end">
                {r.live && r.heldUsd != null ? (
                  <b className="smx-watch-val mono" dir="ltr">{fmtUsd(r.heldUsd)}</b>
                ) : null}
                <span className="smx-watch-go" aria-hidden="true">
                  <IconArrowUpRight width={14} height={14} />
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function AlertsTab({ navigate, t }) {
  const [alerts, setAlerts] = useState(null);
  useEffect(() => {
    let on = true;
    import('../lib/smartMoneyWatch').then(({ pullAlerts }) =>
      pullAlerts().then((d) => on && setAlerts(d.alerts || [])).catch(() => on && setAlerts([])));
    return () => { on = false; };
  }, []);

  return (
    <section className="sm-section">
      <SectionHead
        icon={<SmBellGlyph width={16} height={16} />}
        title={t('sm.whaleAlerts')}
        meta={alerts ? String(alerts.length) : null}
      />
      <WatchDigest navigate={navigate} t={t} />
      {!alerts ? <Spinner /> : alerts.length === 0 ? (
        <EmptyArt
          icon={<SmBellGlyph width={22} height={22} />}
          title={t('sm.noAlerts')}
          body={t('sm.noAlertsBody')}
        />
      ) : (
        <div className="smx-alerts">
          {alerts.map((a) => {
            const consensus = a.type?.startsWith('CONSENSUS');
            const reversal = a.type === 'MOMENTUM_REVERSAL';
            /* An alert names a wallet (chain + address) — it now LINKS to that
               wallet's intelligence page instead of being a dead row. */
            const target = a.chain && a.address
              ? `/smart-money/${a.target === 'token' || a.evidence?.classification === 'verified-paired-swaps' || a.watchId?.endsWith(':token') ? 'token' : 'wallet'}/${a.chain}/${a.address}`
              : null;
            return (
              <button
                type="button"
                key={a.id}
                className="smx-alert"
                disabled={!target}
                onClick={() => target && navigate(target)}
              >
                <span className={`smx-alert-ico ${consensus ? 'is-mint' : reversal ? 'is-violet' : 'is-cyan'}`} aria-hidden="true">
                  {consensus ? <SmVerifiedGlyph width={16} height={16} />
                    : reversal ? <SmFlowGlyph width={16} height={16} />
                      : <SmWhaleGlyph width={16} height={16} />}
                </span>
                <span className="smx-alert-body">
                  <span className="smx-alert-title">{a.title}</span>
                  <span className="smx-alert-msg">{a.message}</span>
                </span>
                <SmWhen at={a.at} className="smx-alert-ago" />
              </button>
            );
          })}
        </div>
      )}
      <p className="smx-disclaimer">{t('sm.alertHow')}</p>
    </section>
  );
}
