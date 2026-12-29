import { reconcilePilotAttempt } from '../../lib/hyperliquid/pilotReconciliation.js';
import PilotControls, { pilotMessage, PILOT_STATUS } from './PilotControls.jsx';
import { tradeNetwork } from '../../lib/hyperliquid/network.js';
import { armPilot, validatePilotTicket, readPilotAuthority, reservePilotAttempt, finishPilotAttempt, readPilotJournal, withPilotLock } from '../../lib/hyperliquid/pilot.js';
import { listProviderKeys } from '../../lib/intent-ai/agentHub/client.js';
import { requestHubProposals } from '../../lib/hyperliquid/hubAnalyst.js';
import ProviderLogo from '../AgentHub/ProviderLogo.jsx';
/**
 * «AI ترید» — NEURAL DESK. The tab on /perp, and the only screen in the app
 * that puts an AI between the reader and a live order book.
 *
 * SIX STEP STATIONS, one on screen at a time:
 *   1 اتصال      — public address + agent key (format check, session memory only)
 *   2 حساب       — live account, exposure, today's realised and open PnL
 *   3 سقف‌ها     — per-order, total, daily loss, leverage, markets, kill switch
 *   4 تحلیل       — BYOK AI proposes intents; the user's rules shape the prompt
 *   5 تأیید       — every intent is previewed; executes only after a 500 ms hold
 *   6 گزارش       — this session's record, plus realised PnL from Hyperliquid
 *
 * The AI never executes anything. Wallet agent/direct BYOK keys live only in this component's state and
 * are wiped on lock, after 10 minutes idle, or 2 minutes hidden. An optional
 * Hub provider key remains sealed on the server and can return proposals only.
 *
 * ─── THE DESIGN, AND WHY IT LOOKS LIKE THIS ────────────────────────────────
 * «بهترین و مدرن‌ترین UI/UX را بساز و خیلی مدرن‌تر و خاص‌تر کن از همه نظر»
 *
 * The old sheet was glass panels on a flat wash: correct, and identical to
 * five other routes. This pass gives the tab a ROOM and a LANGUAGE of its
 * own, and every added element is decorative, aria-hidden, and painted in
 * CSS — no number, no series, no route is invented to make the screen look
 * busier than it is.
 *
 *   · THE ROOM   a painted obsidian vault behind the whole tab: one drifting
 *                aurora, a fine instrument mesh, a slow vertical sweep, and
 *                photographic grain. Nothing is read back from the page.
 *   · THE CORE   the hero badge is a neural core — two counter-rotating
 *                orbits and a breathing halo — and it encodes state: it goes
 *                amber for «آماده», red and still for «توقف اضطراری».
 *   · THE RAIL   the stepper is a signal rail: numbered stations over a
 *                progress line with a travelling pulse, so "where am I" is
 *                answered at a glance and without reading.
 *   · THE TICKET every proposal is a decision docket with a side ribbon, a
 *                risk dial, a TTL ring and the analyst's rationale as a
 *                quote — the shape of an order confirmation, not a card.
 *   · THE HOLD   each money-moving action is a dial that fills for 500 ms.
 *                The dial is the ring, the ring is the commitment.
 *
 * Mobile-first, RTL-native, both themes, `data-lite` and reduced-motion aware,
 * 44px touch targets, and the hold gesture is unchanged.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { IconLock, IconSparkle, IconCheck, IconShield, IconKey, IconWallet, IconChart, IconDoc, IconAlertTriangle } from '../Icons';
import { validateAgentKeyFormat } from '../../lib/hyperliquid/agentKey';
import { agentAddressAsync } from '../../lib/hyperliquid/signing';
import { isValidHlAddress, readAccountSummary } from '../../lib/hyperliquid/readonly';
import { defaultCapsSettings, validateCapsSettings } from '../../lib/hyperliquid/capsSettings';
import {
  fetchMarkets, eligibleMarkets, fetchCandles, fetchRealisedSince,
  summarizeCandles, usableMarketPrice
} from '../../lib/hyperliquid/market';
import { executeIntent, isConfirmedFill, makeNonceSource } from '../../lib/hyperliquid/exchangeOps';
import {
  normalizeRules, buildPreview, createPending, approvePending, conservativeMaxOrderUsd, createLedger, recordEntry,
  tradesSince, lastTradeTimes, startOfLocalDay, STRATEGIES, RULE_DEFAULTS, MIN_MARKET_VOLUME_USD
} from '../../lib/hyperliquid/engine';
import {
  requestProposals, buildAnalystMessages, AI_DEFAULT_ENDPOINT, AI_PROVIDER_PRESETS,
  selectAIProvider
} from '../../lib/hyperliquid/aiClient';
import {
  clearQueuedTradeResearch,
  normalizeTradeResearch,
  subscribeTradeResearch,
  takeQueuedTradeResearch
} from '../../lib/hyperliquid/tradeResearch.js';
import { AI_TRADE_COPY as C, AI_TRADE_TAB_LABEL } from '../../lib/hyperliquid/aiTradeCopy';
import '../../styles/ai-trade.css';
import '../../styles/ai-trade-research.css';
import { pollWhileVisible } from '../../lib/visibilityPoll';

const STEPS = ['connect', 'account', 'limits', 'ai', 'approve', 'report'];
const FRESH_MS = 120000;
const IDLE_LOCK_MS = 10 * 60000;
const HIDDEN_LOCK_MS = 2 * 60000;
const HOLD_MS = 500;
const LEVERAGE_CHOICES = [1, 2, 3, 5, 10];
const TOP_ANALYSIS_COINS = 6;
const MAX_PICK = 40;

/* One glyph per station, so the rail says what each step IS. */
const STEP_ICONS = {
  connect: IconKey,
  account: IconWallet,
  limits: IconShield,
  ai: IconSparkle,
  approve: IconCheck,
  report: IconDoc
};

const volText = (v) => (!Number.isFinite(v) ? '–'
  : v >= 1e9 ? `${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : `${(v / 1e3).toFixed(0)}K`);

const EMPTY_SESSION = Object.freeze({ address: '', agentKey: '', aiKey: '', aiProvider: 'openai', aiHubProvider: '', aiEndpoint: AI_DEFAULT_ENDPOINT, aiModel: '', connected: false });

const num = (v) => (Number.isFinite(v) ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : C.account.unknown);
const signed = (v) => (Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${v.toLocaleString('en-US', { maximumFractionDigits: 2 })}` : C.account.unknown);
const tone = (v) => (Number.isFinite(v) ? (v >= 0 ? 'up' : 'down') : undefined);
const timeFa = (t) => new Date(t).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
const clamp01 = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

function formFromDefaults() {
  const d = defaultCapsSettings();
  return {
    totalExposureUsd: String(d.totalExposureUsd),
    maxOrderUsd: String(d.maxOrderUsd),
    dailyLossUsd: String(d.dailyLossUsd),
    maxLeverage: String(d.maxLeverage),
    allowedCoins: [...d.allowedCoins],
    killSwitch: d.killSwitch
  };
}

/**
 * Reads everything the caps and the rules need, in one go. Anything that cannot
 * be read becomes null, and caps then refuse (fail closed).
 */
async function readFresh(address, now = Date.now(), network = 'testnet') {
  const options = { isMainnet: tradeNetwork(network).isMainnet };
  const [summary, fills] = await Promise.all([
    readAccountSummary(address, options),
    fetchRealisedSince(address, startOfLocalDay(now), options)
  ]);
  if (!summary.ok) return { ok: false, code: summary.code };
  if (!fills.ok) return { ok: false, code: fills.code };
  const unrealised = summary.positions.every((p) => Number.isFinite(p.unrealizedPnl))
    ? summary.positions.reduce((a, p) => a + p.unrealizedPnl, 0)
    : null;
  return {
    ok: true,
    at: Date.now(),
    summary,
    fills,
    state: {
      currentExposureUsd: summary.notionalPositionUsd,
      dailyRealisedPnlUsd: fills.realisedPnlUsd,
      dailyUnrealisedPnlUsd: unrealised
    }
  };
}

function lossUsed(fresh, dailyLoss) {
  if (!fresh?.ok || !Number.isFinite(dailyLoss) || dailyLoss <= 0) return null;
  const s = fresh.state;
  if (!Number.isFinite(s.dailyRealisedPnlUsd) || !Number.isFinite(s.dailyUnrealisedPnlUsd)) return null;
  const loss = Math.max(0, -(s.dailyRealisedPnlUsd + Math.min(0, s.dailyUnrealisedPnlUsd)));
  return { loss, pct: Math.min(100, (loss / dailyLoss) * 100) };
}

/* ── hold to confirm ──────────────────────────────────────────────────────
 * Unchanged semantics, new gesture: the commitment is a ring that closes over
 * 500 ms. A tap does nothing; releasing early drains it. `kind="reject"` keeps
 * a plain sweep, because saying no is not a commitment.
 */
export function HoldButton({ onConfirm, disabled, kind = 'approve', children, label }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const start = () => {
    if (disabled || timer.current) return;
    setHolding(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setHolding(false);
      onConfirm();
    }, HOLD_MS);
  };
  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };
  return (
    <button
      type="button"
      className={`ai-trade-btn ai-trade-hold${holding ? ' is-holding' : ''}`}
      data-kind={kind}
      disabled={disabled}
      aria-label={label}
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); start(); } }}
      onKeyUp={(e) => { if (e.key === ' ' || e.key === 'Enter') cancel(); }}
      onBlur={cancel}
    >
      {kind === 'approve' && (
        <span className="ai-trade-hold-dial" aria-hidden="true">
          <svg viewBox="0 0 44 44" focusable="false">
            <circle className="ai-trade-hold-track" cx="22" cy="22" r="19" />
            <circle className="ai-trade-hold-fill" cx="22" cy="22" r="19" />
          </svg>
        </span>
      )}
      <span className="ai-trade-hold-label">{children}</span>
    </button>
  );
}

/* ── plates and nodes ──────────────────────────────────────────────────────
 * A Plate is the tab's only surface. Three painted planes (prismatic rim,
 * smoked body, top skylight) plus an optional accent and a head that can carry
 * a kicker, an icon and one action.
 */
function Card({ title, kicker, action, icon, children, className = '', span = '', accent, bare = false }) {
  return (
    <section
      className={`ai-trade-card ${span} ${className}`.trim()}
      data-accent={accent}
      data-bare={bare ? 'true' : undefined}
    >
      {(title || action) && (
        <header className="ai-trade-card-head">
          {title && (
            <div className="ai-trade-card-title">
              {icon && <span className="ai-trade-card-ico" aria-hidden="true">{icon}</span>}
              <span className="ai-trade-card-heading">
                {kicker && <span className="ai-trade-kicker">{kicker}</span>}
                <h2>{title}</h2>
              </span>
            </div>
          )}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

/* A KPI is a number with a provenance: caption, value, foot hint, and a level
   bar that only appears when the caller has a real 0..1 to draw. */
function Kpi({ label, value, toneName, hint, level, icon, suffix }) {
  return (
    <div className="ai-trade-kpi" data-tone={toneName}>
      <span className="ai-trade-kpi-top">
        <span className="ai-trade-kpi-label">{label}</span>
        {icon && <span className="ai-trade-kpi-ico" aria-hidden="true">{icon}</span>}
      </span>
      <span className="ai-trade-kpi-line">
        <span className="ai-trade-kpi-value" data-unknown={value === C.account.unknown ? 'true' : undefined}>{value}</span>
        {suffix && value !== C.account.unknown && <span className="ai-trade-kpi-suffix">{suffix}</span>}
      </span>
      {Number.isFinite(level) && (
        <span className="ai-trade-kpi-level" aria-hidden="true"><span style={{ '--p': clamp01(level) }} /></span>
      )}
      {hint && <span className="ai-trade-small ai-trade-muted">{hint}</span>}
    </div>
  );
}

/* The risk dial: one 0..1 value, drawn as an arc. Used for the daily-loss
   budget and for a proposal's worst case, so risk is read the same way twice. */
function RiskDial({ value, label, caption, toneName }) {
  const p = clamp01(value);
  return (
    <div className="ai-trade-dial" data-tone={toneName} data-warn={p >= 0.7 ? 'true' : 'false'}>
      <div className="ai-trade-dial-face" style={{ '--p': p }} aria-hidden="true">
        <span className="ai-trade-dial-ring" />
        <span className="ai-trade-dial-core">
          <b>{Math.round(p * 100)}%</b>
          <small>{label}</small>
        </span>
      </div>
      {caption && <p className="ai-trade-small ai-trade-muted">{caption}</p>}
    </div>
  );
}

/* ── step 1: connect ────────────────────────────────────────────────────── */
function ConnectStep({ session, setSession, onConnect, busy, error, network, onNetwork }) {
  const addressOk = isValidHlAddress(session.address.trim());
  const keyCheck = session.agentKey ? validateAgentKeyFormat(session.agentKey) : null;
  const keyOk = keyCheck?.ok === true;
  /*
   * The agent address needs secp256k1, which is loaded on demand — so it is
   * derived in an effect, not during render. Rendering used to call a
   * synchronous `agentAddress()` that no longer exists, and the masked
   * address silently showed nothing.
   */
  const [shown, setShown] = useState(null);
  useEffect(() => {
    let alive = true;
    if (!keyOk) { setShown(null); return () => { alive = false; }; }
    agentAddressAsync(session.agentKey.trim())
      .then((a) => { if (alive) setShown(`${a.slice(0, 6)}…${a.slice(-4)}`); })
      .catch(() => { if (alive) setShown(null); });
    return () => { alive = false; };
  }, [keyOk, session.agentKey]);
  const keyError = keyCheck && !keyCheck.ok ? C.connect.errors[keyCheck.code] || C.connect.errors.AGENT_KEY_BAD_FORMAT : null;
  const ready = addressOk && keyOk && !busy;

  return (
    <div className="ai-trade-bento">
      <Card title={C.connect.title} kicker="STATION 01" icon={<IconKey width={18} height={18} />} span="ai-trade-span-2" accent="cyan">
        <p className="ai-trade-muted">{C.connect.help}</p>
        <label className="ai-trade-field"><span>شبکهٔ پایلوت</span>
          <select value={network} onChange={e => onNetwork(e.target.value)}>
            <option value="testnet">Testnet — دارایی آزمایشی</option>
            <option value="mainnet">Mainnet — پول واقعی</option>
          </select>
        </label>
        <p className="ai-trade-small">حساب، API wallet و موجودی باید متعلق به همین شبکه باشند. انتخاب شبکه هیچ سفارشی ارسال نمی‌کند.</p>
        <div className="ai-trade-form">
          <label className="ai-trade-field ai-trade-field-wide">
            <span className="ai-trade-field-label">{C.connect.addressLabel}</span>
            <span className="ai-trade-input-shell" data-ok={addressOk ? 'true' : undefined}>
              <span className="ai-trade-input-ico" aria-hidden="true"><IconWallet width={16} height={16} /></span>
              <input
                type="text" inputMode="text" dir="ltr" autoComplete="off" spellCheck={false}
                value={session.address} placeholder="0x…"
                onChange={(e) => setSession((s) => ({ ...s, address: e.target.value, connected: false }))}
              />
              {addressOk && <span className="ai-trade-input-mark" aria-hidden="true"><IconCheck width={14} height={14} /></span>}
            </span>
          </label>
          <label className="ai-trade-field ai-trade-field-wide">
            <span className="ai-trade-field-label">{C.connect.keyLabel}</span>
            <span className="ai-trade-input-shell" data-ok={keyOk ? 'true' : undefined}>
              <span className="ai-trade-input-ico" aria-hidden="true"><IconLock width={16} height={16} /></span>
              <input
                type="password" dir="ltr" autoComplete="off" spellCheck={false} data-lpignore="true"
                value={session.agentKey} placeholder="0x…"
                onChange={(e) => setSession((s) => ({ ...s, agentKey: e.target.value, connected: false }))}
              />
              {keyOk && <span className="ai-trade-input-mark" aria-hidden="true"><IconCheck width={14} height={14} /></span>}
            </span>
          </label>
        </div>
        {keyError && <p className="ai-trade-error" role="alert">{keyError}</p>}
        {keyOk && shown && <p className="ai-trade-ok">{C.connect.ok} <span className="ai-trade-small" dir="ltr">{C.connect.agentShown}{shown}</span></p>}
        {error && <p className="ai-trade-error" role="alert">{C.account.errors[error] || C.exec.HL_HTTP_ERROR}</p>}
        <div className="ai-trade-actions">
          <button type="button" className="ai-trade-btn ai-trade-btn-primary" disabled={!ready} onClick={onConnect}>
            {busy ? <><span className="ai-trade-spin" aria-hidden="true" />{C.ai.analyzing}</> : <><IconSparkle width={17} height={17} aria-hidden="true" />{C.connect.connectBtn}</>}
          </button>
          <span className="ai-trade-small ai-trade-muted">{C.connect.notStored}</span>
        </div>
      </Card>

      <Card title="راهنمای سریع" kicker="CHECKLIST" icon={<IconSparkle width={18} height={18} />} span="ai-trade-span-2" accent="violet">
        <ol className="ai-trade-steps-list">
          {C.connect.steps.map((t) => <li key={t}>{t}</li>)}
        </ol>
        <div className="ai-trade-note ai-trade-warn" role="note">
          <IconAlertTriangle width={16} height={16} aria-hidden="true" />
          <span>{C.connect.mainKeyWarning}</span>
        </div>
      </Card>
    </div>
  );
}

/* ── step 2: account ────────────────────────────────────────────────────── */
function AccountStep({ session, account, onRefresh, refreshing, dailyLoss, onGo }) {
  if (!session.connected) return <Gate onGo={onGo} />;
  if (!account || !account.ok) {
    return (
      <Card title={C.account.title} icon={<IconWallet width={18} height={18} />} accent="amber">
        <p className="ai-trade-error" role="alert">{C.account.errors[account?.code] || C.account.errors.HL_NETWORK}</p>
        <div className="ai-trade-actions">
          <button type="button" className="ai-trade-btn" onClick={onRefresh} disabled={refreshing}>{C.account.refresh}</button>
        </div>
      </Card>
    );
  }
  const { summary, fills, state, at } = account;
  const used = lossUsed(account, dailyLoss);
  const stale = Date.now() - at > FRESH_MS;
  const equity = Number.isFinite(summary.accountValueUsd) ? summary.accountValueUsd : null;
  const exposureLevel = Number.isFinite(dailyLoss) && dailyLoss > 0 && Number.isFinite(state.currentExposureUsd)
    ? state.currentExposureUsd / (dailyLoss * 10) : NaN;

  return (
    <div className="ai-trade-bento">
      <Kpi label={C.account.equity} value={num(summary.accountValueUsd)} suffix="$" icon={<IconWallet width={14} height={14} />} />
      <Kpi label={C.account.exposure} value={num(state.currentExposureUsd)} suffix="$" level={exposureLevel}
        hint={`قابل برداشت: ${num(summary.withdrawableUsd)}`} icon={<IconChart width={14} height={14} />} />
      <Kpi label={C.account.unrealised} value={signed(state.dailyUnrealisedPnlUsd)} suffix="$" toneName={tone(state.dailyUnrealisedPnlUsd)} />
      <Kpi label={C.account.realisedToday} value={signed(fills.realisedPnlUsd)} suffix="$" toneName={tone(fills.realisedPnlUsd)}
        hint={`${fills.fillCount} پرشدن امروز`} />

      <Card title={C.account.dailyUsed} kicker="RISK BUDGET" icon={<IconShield width={18} height={18} />} span="ai-trade-span-2" accent={used && used.pct >= 70 ? 'down' : 'mint'}>
        <div className="ai-trade-budget">
          <RiskDial
            value={used ? used.pct / 100 : 0}
            label={used ? `${num(used.loss)}$` : '—'}
            caption={used ? `${num(used.loss)} از ${num(dailyLoss)} دلار` : C.account.unknown}
            toneName={used && used.pct >= 70 ? 'down' : 'up'}
          />
          <div className="ai-trade-budget-body">
            <div className="ai-trade-meter" data-warn={used && used.pct >= 70 ? 'true' : 'false'}
              role="progressbar" aria-valuenow={Math.round(used?.pct ?? 0)} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ width: `${used ? used.pct : 0}%` }} />
            </div>
            <p className="ai-trade-small ai-trade-muted">
              {used ? `${num(used.loss)} از ${num(dailyLoss)} دلار` : C.account.unknown}
            </p>
            <span className="ai-trade-tag" data-tone={!used || used.pct >= 70 ? 'down' : 'up'}>
              {!used ? 'دادهٔ ریسک نامشخص' : used.pct >= 70 ? 'نزدیک سقف' : 'زیر سقف تنظیم‌شده؛ نه تضمین ایمنی'}
            </span>
          </div>
        </div>
      </Card>

      <Card title={C.account.positions} kicker="OPEN BOOK" icon={<IconWallet width={18} height={18} />} span="ai-trade-span-2"
        action={(
          <button type="button" className="ai-trade-btn ai-trade-btn-ghost ai-trade-btn-sm" onClick={onRefresh} disabled={refreshing}>
            {refreshing ? C.ai.analyzing : C.account.refresh}
          </button>
        )}>
        {summary.positions.length === 0
          ? <p className="ai-trade-muted">{C.account.noPositions}</p>
          : (
            <ul className="ai-trade-rows">
              {summary.positions.map((p) => (
                <li key={p.coin} className="ai-trade-row" data-tone={tone(p.unrealizedPnl)}>
                  <span className="ai-trade-row-lead">
                    <strong>{p.coin}</strong>
                    <span className="ai-trade-tag" data-tone={p.size > 0 ? 'up' : 'down'}>{p.size > 0 ? 'long' : 'short'}</span>
                  </span>
                  <span className="ai-trade-small">{num(Math.abs(p.size))}</span>
                  <span className="ai-trade-small">ورود <b>{num(p.entryPx)}</b></span>
                  <span className="ai-trade-small">uPnL <b>{signed(p.unrealizedPnl)}</b></span>
                </li>
              ))}
            </ul>
          )}
        <p className="ai-trade-small ai-trade-muted ai-trade-stamp">
          <span className="ai-trade-live-dot" aria-hidden="true" />
          {C.account.updated}{timeFa(at)}{stale ? ` · ${C.account.stale}` : ''}
        </p>
      </Card>

      {Number.isFinite(equity) && (
        <p className="ai-trade-strip ai-trade-span-4 ai-trade-small ai-trade-muted">
          این اعداد از حساب Hyperliquid خوانده شده‌اند؛ هر عددی که خوانده نشود «{C.account.unknown}» می‌ماند.
        </p>
      )}
    </div>
  );
}

function Gate({ onGo }) {
  return (
    <Card className="ai-trade-gate" accent="violet" bare>
      <span className="ai-trade-gate-ico" aria-hidden="true"><IconLock width={26} height={26} /></span>
      <p className="ai-trade-muted">{C.needConnect}</p>
      <div className="ai-trade-actions" style={{ justifyContent: 'center' }}>
        <button type="button" className="ai-trade-btn ai-trade-btn-primary" onClick={onGo}>{C.steps.connect}</button>
      </div>
    </Card>
  );
}

/* ── step 3: limits and markets ─────────────────────────────────────────── */
function LimitsStep({ form, setForm, result, markets, marketsError, marketsLoading, onLoadMarkets }) {
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const [query, setQuery] = useState('');
  const eligible = useMemo(() => (markets ? eligibleMarkets(markets, { minVolumeUsd: MIN_MARKET_VOLUME_USD }) : []), [markets]);
  const selected = form.allowedCoins;
  const setCoins = (coins) => setForm((f) => ({ ...f, allowedCoins: coins }));
  const toggle = (coin) => {
    if (selected.includes(coin)) setCoins(selected.filter((c) => c !== coin));
    else if (selected.length < MAX_PICK) setCoins([...selected, coin]);
  };
  const q = query.trim().toUpperCase();
  const shown = eligible.filter((m) => !q || m.coin.toUpperCase().includes(q)).slice(0, 80);
  const current = Number(form.maxLeverage);
  return (
    <div className="ai-trade-bento">
      <Card title={C.limits.title} kicker="GUARDRAILS" icon={<IconShield width={18} height={18} />} span="ai-trade-span-2" accent="cyan">
        <div className="ai-trade-form">
          <label className="ai-trade-field"><span className="ai-trade-field-label">{C.limits.total}</span>
            <span className="ai-trade-input-shell"><input type="number" inputMode="decimal" dir="ltr" value={form.totalExposureUsd} onChange={set('totalExposureUsd')} /></span></label>
          <label className="ai-trade-field"><span className="ai-trade-field-label">{C.limits.perOrder}</span>
            <span className="ai-trade-input-shell"><input type="number" inputMode="decimal" dir="ltr" value={form.maxOrderUsd} onChange={set('maxOrderUsd')} /></span></label>
          <label className="ai-trade-field"><span className="ai-trade-field-label">{C.limits.dailyLoss}</span>
            <span className="ai-trade-input-shell"><input type="number" inputMode="decimal" dir="ltr" value={form.dailyLossUsd} onChange={set('dailyLossUsd')} /></span></label>
          <div className="ai-trade-field">
            <span className="ai-trade-field-label">{C.limits.leverage}</span>
            <div className="ai-trade-chips ai-trade-chips-even" role="radiogroup" aria-label={C.limits.leverage}>
              {LEVERAGE_CHOICES.map((n) => (
                <button key={n} type="button" role="radio" aria-checked={current === n} className="ai-trade-chip"
                  onClick={() => setForm((f) => ({ ...f, maxLeverage: String(n) }))}>{n}x</button>
              ))}
            </div>
          </div>
        </div>
        <p className="ai-trade-small ai-trade-muted">{C.limits.stopRule}</p>
        {!result.ok && result.errors.map((code) => <p key={code} className="ai-trade-error" role="alert">{C.limits.errors[code]}</p>)}
        {result.ok && <p className="ai-trade-ok"><IconCheck width={15} height={15} aria-hidden="true" /> {C.limits.saved}</p>}
      </Card>

      <Card title={C.limits.killSwitch} kicker="CIRCUIT BREAKER" icon={<IconShield width={18} height={18} />} span="ai-trade-span-2" accent={form.killSwitch ? 'down' : 'mint'}>
        <button type="button" role="switch" aria-checked={form.killSwitch} className="ai-trade-kill"
          onClick={() => setForm((f) => ({ ...f, killSwitch: !f.killSwitch }))}>
          <span className="ai-trade-kill-text">
            <span className="ai-trade-kill-state">
              <span className="ai-trade-pulse" aria-hidden="true" />
              <strong>{form.killSwitch ? C.statusLabel.stopped : C.statusLabel.ready}</strong>
            </span>
            <span className="ai-trade-small ai-trade-muted">{C.limits.killSwitchHelp}</span>
          </span>
          <span className="ai-trade-switch" aria-hidden="true" />
        </button>
      </Card>

      <Card title={C.markets.title} kicker="UNIVERSE" icon={<IconChart width={18} height={18} />} span="ai-trade-span-4" accent="violet"
        action={<span className="ai-trade-pill ai-trade-pill-flat">{C.markets.selected}: {selected.length} / {MAX_PICK}</span>}>
        <p className="ai-trade-small ai-trade-muted">{C.markets.hint}</p>
        {!markets && (
          <div className="ai-trade-actions">
            <button type="button" className="ai-trade-btn ai-trade-btn-primary" onClick={onLoadMarkets} disabled={marketsLoading}>
              {marketsLoading ? C.markets.loading : C.markets.load}
            </button>
          </div>
        )}
        {marketsError && <p className="ai-trade-error" role="alert">{C.markets.errors[marketsError] || C.markets.errors.HL_NETWORK}</p>}
        {markets && (
          <>
            <div className="ai-trade-actions">
              <button type="button" className="ai-trade-btn ai-trade-btn-ghost ai-trade-btn-sm" disabled={eligible.length === 0}
                onClick={() => setCoins(eligible.slice(0, 10).map((m) => m.coin))}>{C.markets.top10}</button>
              <button type="button" className="ai-trade-btn ai-trade-btn-ghost ai-trade-btn-sm"
                onClick={() => setCoins(['BTC', 'ETH'].filter((c) => eligible.some((m) => m.coin === c)))}>{C.markets.btcEth}</button>
              <button type="button" className="ai-trade-btn ai-trade-btn-ghost ai-trade-btn-sm" onClick={() => setCoins([])}>{C.markets.clear}</button>
            </div>
            <label className="ai-trade-field">
              <span className="ai-trade-field-label">{C.markets.search}</span>
              <span className="ai-trade-input-shell">
                <input type="search" dir="ltr" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="BTC" />
              </span>
            </label>
            {shown.length === 0
              ? <p className="ai-trade-muted">{C.markets.empty}</p>
              : (
                <div className="ai-trade-market-grid" role="group" aria-label={C.markets.title}>
                  {shown.map((m) => {
                    const on = selected.includes(m.coin);
                    return (
                      <button key={m.coin} type="button" className="ai-trade-market" aria-pressed={on} onClick={() => toggle(m.coin)}
                        title={`${C.markets.volume}: ${volText(m.dayNtlVlm)} · ${C.markets.maxLev} ${m.maxLeverage ?? '–'}x${m.onlyIsolated ? ' · isolated' : ''}`}>
                        <span className="ai-trade-market-coin">
                          <b>{m.coin}</b>
                          <span className="ai-trade-market-check" aria-hidden="true">{on ? '✓' : ''}</span>
                        </span>
                        <span className="ai-trade-market-meta">
                          <small>{volText(m.dayNtlVlm)}</small>
                          <small>{m.maxLeverage ?? '–'}x</small>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
          </>
        )}
      </Card>
    </div>
  );
}

/* ── step 4: AI and rules ───────────────────────────────────────────────── */
function AiStep({
  session, setSession, rules, setRules, onAnalyze, analyzing, gate, lastRun,
  researchReport, includeResearch, onToggleResearch, onClearResearch, hubProviders, hubState, onRefreshHub
}) {
  const setS = (key) => (e) => setSession((s) => ({ ...s, [key]: e.target.value }));
  const setR = (key) => (e) => setRules((r) => normalizeRules({ ...r, [key]: e.target.value }));
  const research = normalizeTradeResearch(researchReport);
  return (
    <div className="ai-trade-bento">
      <Card title={C.ai.title} kicker="ANALYST · BYOK" icon={<IconSparkle width={18} height={18} />} span="ai-trade-span-2" accent="violet">
        <div className="ai-trade-form">
          <label className="ai-trade-field ai-trade-field-wide"><span className="ai-trade-field-label">ارائه‌دهندهٔ تحلیل</span>
            <span className="ai-trade-input-shell">
              <select
                value={session.aiHubProvider ? `hub:${session.aiHubProvider}` : session.aiProvider || 'openai'}
                data-testid="ai-trade-provider"
                onChange={(event) => setSession((current) => event.target.value.startsWith('hub:') ? { ...current, aiHubProvider: event.target.value.slice(4), aiKey: '', aiModel: '' } : { ...selectAIProvider(current, event.target.value), aiHubProvider: '' })}
              >
                {session.aiHubProvider && !hubProviders.some(p => p.id === session.aiHubProvider) && <option value={`hub:${session.aiHubProvider}`} disabled>{session.aiHubProvider} · اتصال در دسترس نیست</option>}
                {hubProviders.map(p => <option key={`hub:${p.id}`} value={`hub:${p.id}`}>{p.name} · کلید متصل FBT</option>)}
                {Object.values(AI_PROVIDER_PRESETS).map((provider) => (
                  <option key={provider.id} value={provider.id}>{provider.label}</option>
                ))}
              </select>
            </span>
          </label>
          {!session.aiHubProvider && <><label className="ai-trade-field ai-trade-field-wide"><span className="ai-trade-field-label">{C.ai.keyLabel}</span>
            <span className="ai-trade-input-shell">
              <span className="ai-trade-input-ico" aria-hidden="true"><IconKey width={16} height={16} /></span>
              <input type="password" dir="ltr" autoComplete="off" spellCheck={false} data-lpignore="true" value={session.aiKey} onChange={setS('aiKey')} placeholder="API key" data-testid="ai-trade-ai-key" />
            </span>
          </label>
          <label className="ai-trade-field"><span className="ai-trade-field-label">{C.ai.modelLabel}</span>
            <span className="ai-trade-input-shell"><input type="text" dir="ltr" autoComplete="off" value={session.aiModel} onChange={setS('aiModel')} placeholder="model-name" data-testid="ai-trade-model" /></span></label></>}
        </div>
        <button type="button" className="ai-trade-btn" onClick={onRefreshHub} disabled={hubState === 'loading'} data-testid="ai-trade-refresh-hub">تازه‌سازی کلیدهای متصل FBT</button>
        {hubState === 'error' && <p role="status">وضعیت کلیدهای ایجنت خوانده نشد؛ دوباره تلاش کنید.</p>}
        {session.aiHubProvider ? <div data-testid="ai-trade-hub-key"><ProviderLogo id={session.aiHubProvider} name={hubProviders.find(p => p.id === session.aiHubProvider)?.name} /><p>کلید از ذخیره‌گاه امن FBT استفاده می‌شود و به مرورگر برنمی‌گردد. با زدن تحلیل، خلاصهٔ حساب، محدودیت ریسک و دادهٔ بازار از مرورگر از طریق سرور FBT به همین ارائه‌دهنده ارسال می‌شود و ممکن است از اعتبار API شما مصرف شود. امضا و کلید معاملاتی ارسال نمی‌شود. خروجی فقط پیشنهاد است و نیاز به بررسی و تأیید هر سفارش دارد.</p></div> : <p className="ai-trade-small ai-trade-muted">{C.ai.keyHelp}</p>}
        {!session.aiHubProvider && <p className="ai-trade-small ai-trade-muted" data-testid="ai-trade-data-disclosure">{C.ai.dataDisclosure}</p>}
        {!session.aiHubProvider && session.aiProvider === 'custom' ? (
          <p className="ai-trade-small ai-trade-custom-endpoint-warning" data-testid="ai-trade-custom-endpoint-warning">
            کلید در درخواست مستقیم به نشانی سفارشی می‌رود؛ فقط نشانی‌ای را وارد کن که به آن اعتماد داری.
          </p>
        ) : null}
        {!session.aiHubProvider && session.aiProvider === 'custom' ? (
          <details className="ai-trade-adv" open>
            <summary>تنظیمات ارائه‌دهندهٔ سفارشی</summary>
            <label className="ai-trade-field" style={{ marginTop: 10 }}><span className="ai-trade-field-label">{C.ai.endpointLabel}</span>
              <span className="ai-trade-input-shell"><input type="url" dir="ltr" value={session.aiEndpoint} onChange={(event) => setSession((current) => ({ ...current, aiEndpoint: event.target.value, aiKey: '', aiModel: '' }))} placeholder="https://…" data-testid="ai-trade-endpoint" /></span></label>
          </details>
        ) : (
          !session.aiHubProvider && <p className="ai-trade-small ai-trade-muted" data-testid="ai-trade-endpoint-preset">نشانی امنِ ارائه‌دهنده: {session.aiEndpoint}</p>
        )}
        <div className="ai-trade-actions">
          <button type="button" className="ai-trade-btn ai-trade-btn-primary" onClick={onAnalyze} disabled={analyzing || !!gate}>
            {analyzing
              ? <><span className="ai-trade-spin" aria-hidden="true" />{C.ai.analyzing}</>
              : <><IconSparkle width={18} height={18} aria-hidden="true" /> {C.ai.analyze}</>}
          </button>
          {gate && <span className="ai-trade-small ai-trade-muted">{gate}</span>}
        </div>
        {lastRun && <p className={lastRun.tone === 'error' ? 'ai-trade-error' : 'ai-trade-ok'} role="status">{lastRun.text}</p>}
      </Card>

      <Card title="پژوهش زندهٔ ایجنت‌های FBT" kicker="FIRST-PARTY EVIDENCE" icon={<IconDoc width={18} height={18} />} span="ai-trade-span-4" accent="cyan">
        {session.aiHubProvider && <p className="ai-trade-small ai-trade-muted">در مسیر کلید متصل، گزارش ایجنت ضمیمه نمی‌شود؛ فقط دادهٔ حساب و بازار همین میز ارسال می‌شود.</p>}
        {research ? (
          <div data-testid="ai-trade-research">
            <div className="ai-trade-research-head">
              <strong>{research.title}</strong>
              <span className="ai-trade-tag" data-tone="up">خوانش زنده</span>
            </div>
            <p className="ai-trade-small ai-trade-muted">{research.slug} · خوانده‌شده در {new Date(research.readAt).toLocaleString('fa-IR')}</p>
            <p className="ai-trade-research-text" dir="auto">{research.text.slice(0, 900)}{research.text.length > 900 ? '…' : ''}</p>
            {research.citations.length ? (
              <ul className="ai-trade-research-citations" aria-label="منابع گزارش">
                {research.citations.map((url) => <li key={url}><a href={url} target="_blank" rel="noopener noreferrer nofollow">{url}</a></li>)}
              </ul>
            ) : <p className="ai-trade-small ai-trade-muted">این گزارش پیوند منبع قابل‌نمایش ندارد.</p>}
            <label className="ai-trade-research-include">
              <input
                type="checkbox"
                checked={includeResearch && !session.aiHubProvider}
                disabled={!!session.aiHubProvider}
                onChange={(event) => onToggleResearch(event.target.checked)}
                data-testid="ai-trade-include-research"
              />
              <span>این گزارش را به متن درخواست تحلیل بعدی اضافه کن.</span>
            </label>
            <button type="button" className="ai-trade-btn ai-trade-btn-ghost ai-trade-btn-sm" onClick={onClearResearch} data-testid="ai-trade-clear-research">پاک‌کردن گزارش</button>
          </div>
        ) : (
          <p className="ai-trade-small ai-trade-muted" data-testid="ai-trade-research-empty">
            از گفت‌وگوی ایجنت‌های FBT، فقط گزارش کامل و زندهٔ یک افزونهٔ داخلی را انتخاب کن. دادهٔ ناقص یا خارجی وارد این تحلیل نمی‌شود.
          </p>
        )}
      </Card>

      <Card title={C.ai.strategyTitle} kicker="PLAYBOOK" icon={<IconChart width={18} height={18} />} span="ai-trade-span-2" accent="cyan">
        <div className="ai-trade-seg" role="radiogroup" aria-label={C.ai.strategyTitle}>
          {STRATEGIES.map((s) => (
            <button key={s} type="button" role="radio" aria-checked={rules.strategy === s}
              onClick={() => setRules((r) => ({ ...r, strategy: s }))}>{C.ai.strategies[s]}</button>
          ))}
        </div>
        <div className="ai-trade-form">
          <label className="ai-trade-field"><span className="ai-trade-field-label">{C.ai.maxTrades}</span>
            <span className="ai-trade-input-shell"><input type="number" dir="ltr" min={1} max={10} value={rules.maxTradesPerDay} onChange={setR('maxTradesPerDay')} /></span></label>
          <label className="ai-trade-field"><span className="ai-trade-field-label">{C.ai.cooldown}</span>
            <span className="ai-trade-input-shell"><input type="number" dir="ltr" min={0} max={1440} value={rules.cooldownMinutes} onChange={setR('cooldownMinutes')} /></span></label>
          <label className="ai-trade-field ai-trade-field-wide"><span className="ai-trade-field-label">{C.ai.notes}</span>
            <span className="ai-trade-input-shell"><textarea value={rules.notes} maxLength={300} onChange={setR('notes')} placeholder={C.ai.notesHint} /></span></label>
        </div>
        <p className="ai-trade-small ai-trade-muted">{C.ai.none}</p>
      </Card>
    </div>
  );
}

/* ── step 5: approve ────────────────────────────────────────────────────── */
function PendingCard({ item, onApprove, onReject, now, approvalBusy }) {
  const { intent, preview } = item;
  const expired = item.status === 'pending' && now > item.expiresAt;
  const status = expired ? 'expired' : item.status;
  const secs = Math.max(0, Math.ceil((item.expiresAt - now) / 1000));
  const ttl = clamp01((item.expiresAt - now) / 60000);
  const blockers = [];
  if (!preview.capsOk && preview.capsCode) blockers.push(C.approve.errors[preview.capsCode] || preview.capsCode);
  if (!preview.rulesOk && preview.rulesCode) blockers.push(C.approve.errors[preview.rulesCode] || preview.rulesCode);
  const canHold = status === 'pending' && preview.canApprove && !expired && !approvalBusy;
  /* worst-case loss as a share of the notional, so the dial means the same
     thing on a 20$ ticket and a 2,000$ one. */
  const risk = Number.isFinite(preview.worstCaseLossUsd) && intent.notionalUsd > 0
    ? clamp01(preview.worstCaseLossUsd / intent.notionalUsd) : 0;
  return (
    <section className="ai-trade-card ai-trade-ticket" data-state={status} data-side={intent.side} data-accent={intent.side === 'long' ? 'up' : 'down'}>
      <span className="ai-trade-ticket-ribbon" aria-hidden="true" />
      <div className="ai-trade-card-head">
        <div className="ai-trade-ticket-head">
          <span className="ai-trade-side" data-side={intent.side}>{intent.coin} · {C.approve.side[intent.side]}</span>
          <span className="ai-trade-pill" data-tone={status === 'executed' ? 'ready' : status === 'failed' ? 'stopped' : undefined}>{C.approve.statusLabels[status]}</span>
        </div>
        {status === 'pending' && (
          <span className="ai-trade-ttl-ring" style={{ '--p': ttl }} title={`${secs}s`} aria-hidden="true">
            <span className="ai-trade-ttl-ring-face"><b>{secs}</b><small>s</small></span>
          </span>
        )}
      </div>

      <div className="ai-trade-ticket-body">
        <div className="ai-trade-ticket-hero">
          <span className="ai-trade-ticket-notional">
            <b>{num(intent.notionalUsd)}</b><small>$</small>
          </span>
          <span className="ai-trade-ticket-lev">{intent.leverage}x</span>
        </div>

        <dl className="ai-trade-facts">
          <div><dt>{C.approve.labels.marketMax}</dt><dd>{preview.marketMaxLeverage ? `${preview.marketMaxLeverage}x` : C.account.unknown}</dd></div>
          <div><dt>قیمت مبنای تأیید · لغزش حداکثر ۰٫۵٪</dt><dd>{num(item.pilotTicket?.reviewedMid)}</dd></div>
          <div><dt>{C.approve.labels.margin}</dt><dd>{num(preview.marginUsd)}$</dd></div>
          <div><dt>{C.approve.labels.stop}</dt><dd>{preview.estimatedStopPx ? `${num(preview.estimatedStopPx)} (${(intent.stopLossPct * 100).toFixed(1)}%)` : C.account.unknown}</dd></div>
          <div><dt>{C.approve.labels.worst}</dt><dd className="ai-trade-ticket-worst">{num(preview.worstCaseLossUsd)}$</dd></div>
        </dl>

        <div className="ai-trade-ticket-risk">
          <RiskDial value={risk} label="ریسک" toneName={risk >= 0.6 ? 'down' : 'up'} />
          <div className="ai-trade-ticket-risk-body">
            {intent.rationale
              ? (
                <blockquote className="ai-trade-quote">
                  <span className="ai-trade-quote-k">{C.approve.labels.rationale}</span>
                  {intent.rationale}
                </blockquote>
              )
              : <p className="ai-trade-small ai-trade-muted">—</p>}
            {blockers.length > 0 && (
              <div className="ai-trade-blocked" role="alert">
                <IconAlertTriangle width={15} height={15} aria-hidden="true" />
                <span>{C.approve.blockedBy}<br />{blockers.join(' · ')}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {status === 'pending' && (
        <div className="ai-trade-actions ai-trade-ticket-actions">
          <HoldButton onConfirm={() => onApprove(item.id)} disabled={!canHold} label={`${C.approve.hold}: ${intent.coin}`}>
            <IconCheck width={18} height={18} aria-hidden="true" /> {C.approve.hold}
          </HoldButton>
          <HoldButton kind="reject" onConfirm={() => onReject(item.id)} label={C.approve.reject}>{C.approve.reject}</HoldButton>
        </div>
      )}
      {status === 'pending' && <p className="ai-trade-small ai-trade-muted">{C.approve.holdHint}</p>}
      {status === 'executing' && <p className="ai-trade-muted" role="status"><span className="ai-trade-spin" aria-hidden="true" />{C.approve.working}</p>}
      {item.resultText && <p className={item.failed ? 'ai-trade-error' : 'ai-trade-ok'} role="status">{item.resultText}</p>}
      {expired && <p className="ai-trade-small ai-trade-muted">{C.approve.expired}</p>}
    </section>
  );
}

function ApproveStep({ pending, onApprove, onReject, approvalBusy }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    /* A hold-timer display. Gated like every other ticker in the app: a hidden
       tab has no clock on screen, and coming back ticks immediately, so the
       first frame a user sees is the correct remaining time. */
    return pollWhileVisible(() => setNow(Date.now()), 1000);
  }, []);
  if (pending.length === 0) {
    return (
      <Card accent="violet" bare className="ai-trade-empty">
        <span className="ai-trade-empty-ico" aria-hidden="true"><IconCheck width={22} height={22} /></span>
        <p className="ai-trade-muted">{C.approve.empty}</p>
        <p className="ai-trade-small ai-trade-muted">{C.approve.holdHint}</p>
      </Card>
    );
  }
  return (
    <div className="ai-trade-bento">
      {pending.map((item) => (
        <div key={item.id} className="ai-trade-span-2">
          <PendingCard item={item} onApprove={onApprove} onReject={onReject} now={now} approvalBusy={approvalBusy} />
        </div>
      ))}
    </div>
  );
}

/* ── step 6: report ─────────────────────────────────────────────────────── */
function ReportStep({ ledger, account, onRefresh, refreshing }) {
  const executed = ledger.entries.filter((e) => e.status === 'executed' || Number.isFinite(e.entryPx));
  const fills = account?.ok ? account.fills : null;
  const rejected = ledger.entries.filter((e) => e.status === 'rejected').length;
  const failed = ledger.entries.filter((e) => e.status === 'failed').length;
  const uncertain = ledger.entries.filter((e) => e.status === 'uncertain').length;
  return (
    <div className="ai-trade-bento">
      <Kpi label={C.report.executed} value={String(executed.length)} icon={<IconCheck width={14} height={14} />} />
      <Kpi label={C.report.realised} value={signed(fills?.realisedPnlUsd)} suffix="$" toneName={tone(fills?.realisedPnlUsd)} />
      <Kpi label={C.report.fees} value={num(fills?.feesUsd)} suffix="$" />
      <Kpi label={C.report.fills} value={String(fills?.fillCount ?? C.account.unknown)} />
      <Card title={C.report.title} kicker="SESSION LEDGER" icon={<IconDoc width={18} height={18} />} span="ai-trade-span-4" accent="cyan"
        action={<button type="button" className="ai-trade-btn ai-trade-btn-ghost ai-trade-btn-sm" onClick={onRefresh} disabled={refreshing}>{C.report.refresh}</button>}>
        {(rejected + failed + uncertain) > 0 && (
          <div className="ai-trade-ledger-sum">
            <span className="ai-trade-tag" data-tone="up">{C.approve.statusLabels.executed}: {executed.length}</span>
            <span className="ai-trade-tag" data-tone="down">{C.approve.statusLabels.rejected}: {rejected}</span>
            <span className="ai-trade-tag" data-tone="down">{C.approve.statusLabels.failed}: {failed}</span>
            {uncertain > 0 && <span className="ai-trade-tag" data-tone="down">{C.approve.statusLabels.uncertain}: {uncertain}</span>}
          </div>
        )}
        {ledger.entries.length === 0
          ? <p className="ai-trade-muted">{C.report.empty}</p>
          : (
            <ul className="ai-trade-timeline">
              {[...ledger.entries].reverse().map((e) => (
                <li key={e.id} className="ai-trade-tl" data-tone={e.status === 'executed' ? 'up' : e.status === 'failed' ? 'down' : undefined}>
                  <span className="ai-trade-tl-node" aria-hidden="true" />
                  <div className="ai-trade-tl-body">
                    <span className="ai-trade-tl-head">
                      <strong>{e.coin}</strong>
                      <span className="ai-trade-tag" data-tone={e.status === 'executed' ? 'up' : e.status === 'failed' ? 'down' : undefined}>
                        {C.approve.statusLabels[e.status]}
                      </span>
                      <span className="ai-trade-tl-time">{timeFa(e.at)}</span>
                    </span>
                    <span className="ai-trade-small ai-trade-muted">
                      {C.approve.side[e.side]} · {num(e.notionalUsd)}$
                      {e.entryPx ? ` · ${C.report.entryLine}${num(e.entryPx)}` : ''}
                      {e.stopPx ? ` · ${C.report.stopLine}${num(e.stopPx)}` : ''}
                    </span>
                    {e.message && <span className="ai-trade-small ai-trade-error">{e.message}</span>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        <p className="ai-trade-small ai-trade-muted">{C.report.disclaimer}</p>
      </Card>
    </div>
  );
}

/* ── the room ─────────────────────────────────────────────────────────────
 * Painted, aria-hidden, pointer-events: none. Four layers: aurora, mesh,
 * sweep, grain. Lite mode drops the moving ones; nothing here is data.
 */
function Room() {
  return (
    <div className="ai-trade-room" aria-hidden="true">
      <span className="ai-trade-room-aurora" />
      <span className="ai-trade-room-mesh" />
      <span className="ai-trade-room-sweep" />
      <span className="ai-trade-room-grain" />
    </div>
  );
}

/* The neural core: two orbits, a halo, a glyph. The tone mirrors the session
   state, so the hero answers "is this thing armed?" before any word does. */
function Core({ tone: coreTone }) {
  return (
    <div className="ai-trade-core" data-tone={coreTone} aria-hidden="true">
      <span className="ai-trade-core-halo" />
      <span className="ai-trade-core-orbit" />
      <span className="ai-trade-core-orbit ai-trade-core-orbit-2" />
      <span className="ai-trade-core-orb"><IconSparkle width={22} height={22} /></span>
    </div>
  );
}

/* ── the tab ────────────────────────────────────────────────────────────── */
export default function AiTradePanel() {
  const [step, setStep] = useState('connect');
  const [network, setNetwork] = useState('testnet');
  const [pilotScope, setPilotScope] = useState(null);
  const [pilotError, setPilotError] = useState(null);
  const [pilotEntries, setPilotEntries] = useState([]);
  const pilotRef = useRef(null);
  pilotRef.current = pilotScope;
  const [session, setSessionState] = useState(EMPTY_SESSION);
  const sessionGeneration = useRef(0);
  const setSession = (update) => {
    sessionGeneration.current += 1;
    setSessionState(update);
  };
  useEffect(() => () => { sessionGeneration.current += 1; }, []);
  const [lockNotice, setLockNotice] = useState('');
  const [capsForm, setCapsForm] = useState(formFromDefaults);
  const capsResult = useMemo(() => validateCapsSettings(capsForm), [capsForm]);
  const [rules, setRules] = useState(() => normalizeRules(RULE_DEFAULTS));
  const currentAuthority = useRef(null);
  currentAuthority.current = { session, caps: JSON.stringify(capsForm), rules: JSON.stringify(rules) };
  const [account, setAccount] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [connectError, setConnectError] = useState(null);
  const [ledger, setLedger] = useState(createLedger);
  const activeLedger = useMemo(() => ({ entries: ledger.entries.filter(e => e.account === session.address.trim().toLowerCase() && e.network === network) }), [ledger, session.address, network]);
  const [researchReport, setResearchReport] = useState(null);
  const [includeResearch, setIncludeResearch] = useState(false);
  const [pending, setPending] = useState([]);
  const [approvalBusy, setApprovalBusy] = useState(false);
  const approvalInFlight = useRef(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [lastRun, setLastRun] = useState(null);
  const nextNonce = useRef(makeNonceSource());
  const [markets, setMarkets] = useState(null);
  const [marketsError, setMarketsError] = useState(null);
  const [marketsLoading, setMarketsLoading] = useState(false);
  const [hubProviders, setHubProviders] = useState([]);
  const [hubState, setHubState] = useState('idle');
  const hubRead = useRef(0);
  const refreshHub = async () => {
    const id = ++hubRead.current;
    setHubState('loading');
    const out = await listProviderKeys();
    if (id !== hubRead.current) return;
    setHubState(out.ok ? 'ready' : 'error');
    setHubProviders(out.ok ? (out.providers || []).filter(p => p.connected === true && p.kind === 'ai') : []);
  };
  useEffect(() => {
    if (step === 'ai') void refreshHub();
    return () => { hubRead.current++; };
  }, [step]);
  const analysisRound = useRef(0);

  useEffect(() => {
    const acceptResearch = (value) => {
      const safe = normalizeTradeResearch(value);
      setResearchReport(safe);
      setIncludeResearch(false);
    };
    const unsubscribe = subscribeTradeResearch(acceptResearch);
    const queued = takeQueuedTradeResearch();
    if (queued) acceptResearch(queued);
    return unsubscribe;
  }, []);

  const loadMarkets = async () => {
    setMarketsLoading(true);
    setMarketsError(null);
    const generation = sessionGeneration.current;
    const res = await fetchMarkets({ isMainnet: tradeNetwork(network).isMainnet });
    setMarketsLoading(false);
    if (generation !== sessionGeneration.current) return { ok: false, code: 'HL_NETWORK' };
    if (!res.ok) { setMarketsError(res.code); return { ok: false, code: res.code }; }
    setMarkets(res.markets);
    return { ok: true, markets: res.markets };
  };
  useEffect(() => {
    if (step === 'limits' && !markets && !marketsLoading) loadMarkets();
    // loads once when the limits step opens; the button retries after an error
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const hasSecrets = !!(session.agentKey || session.aiKey);
  const lock = (notice = '') => {
    pilotRef.current = null;
    setPilotScope(null);
    setSession((s) => ({
      ...EMPTY_SESSION,
      aiProvider: s.aiProvider || 'openai',
      aiEndpoint: s.aiProvider === 'custom' ? s.aiEndpoint : (AI_PROVIDER_PRESETS[s.aiProvider]?.endpoint || AI_DEFAULT_ENDPOINT)
    }));
    setAccount(null);
    setPending([]);
    clearQueuedTradeResearch();
    setResearchReport(null);
    setIncludeResearch(false);
    setLockNotice(notice);
  };

  // Auto-lock: idle for 10 minutes, or hidden for 2 minutes.
  useEffect(() => {
    if (!hasSecrets) return undefined;
    let idle = null;
    let hidden = null;
    const reset = () => {
      clearTimeout(idle);
      idle = setTimeout(() => lock(C.autoLock), IDLE_LOCK_MS);
    };
    const onVis = () => {
      clearTimeout(hidden);
      if (document.hidden) hidden = setTimeout(() => lock(C.autoLock), HIDDEN_LOCK_MS);
    };
    reset();
    window.addEventListener('pointerdown', reset);
    window.addEventListener('keydown', reset);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearTimeout(idle);
      clearTimeout(hidden);
      window.removeEventListener('pointerdown', reset);
      window.removeEventListener('keydown', reset);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [hasSecrets]);

  const killed = capsResult.ok && capsResult.value.killSwitch;
  const aiReady = session.aiHubProvider ? hubState === 'ready' && hubProviders.some(p => p.id === session.aiHubProvider && p.connected) : !!session.aiKey && !!session.aiEndpoint.trim() && !!session.aiModel.trim();
  const status = !session.connected && !hasSecrets ? 'locked'
    : killed ? 'stopped'
      : session.connected && capsResult.ok && aiReady && pilotScope && Date.now() < pilotScope.expiresAt ? 'ready'
        : 'connected';
  const statusText = C.statusLabel[status];
  const statusTone = status === 'locked' ? undefined : status;

  const refresh = async () => {
    if (!session.connected) return null;
    setRefreshing(true);
    const generation = sessionGeneration.current;
    const fresh = await readFresh(session.address.trim(), Date.now(), network);
    setRefreshing(false);
    if (generation !== sessionGeneration.current) return null;
    setAccount(fresh.ok ? fresh : { ok: false, code: fresh.code, at: Date.now() });
    return fresh;
  };

  const connect = async () => {
    setConnectError(null);
    setRefreshing(true);
    const generation = sessionGeneration.current;
    const fresh = await readFresh(session.address.trim(), Date.now(), network);
    setRefreshing(false);
    if (generation !== sessionGeneration.current) return;
    if (!fresh.ok) { setConnectError(fresh.code); return; }
    setSession((s) => ({ ...s, connected: true }));
    setAccount(fresh);
    const saved = readPilotJournal(window.localStorage);
    if (saved.ok) setPilotEntries(saved.entries); else setPilotError(saved.code);
    loadMarkets();
    setStep('account');
  };

  const setPendingItem = (id, patch) => setPending((list) => list.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  const approveLocked = async (id) => {
    if (approvalInFlight.current || !session.connected) return;
    const item = pending.find((p) => p.id === id);
    const gate = item && approvePending(item, { now: Date.now() });
    if (!item || !gate.ok) { setPendingItem(id, { status: 'expired' }); return; }
    approvalInFlight.current = true;
    setApprovalBusy(true);
    setPendingItem(id, { status: 'executing', resultText: null });
    const now = Date.now();
    const generation = sessionGeneration.current;
    const capsSignature = JSON.stringify(capsForm);
    const rulesSignature = JSON.stringify(rules);
    const canSubmit = () => generation === sessionGeneration.current
      && currentAuthority.current?.session.connected === true
      && currentAuthority.current.caps === capsSignature
      && currentAuthority.current.rules === rulesSignature
      && Date.now() < item.expiresAt
      && pilotRef.current === scope
      && Date.now() < (scope?.expiresAt ?? 0);
    const scope = pilotRef.current;
    const coin = item.intent.coin;
    let reserved = false;
    let resultRecorded = false;
    const fail = (message, code) => {
      setPendingItem(id, { status: reserved ? 'uncertain' : 'failed', failed: true, resultText: message });
      setLedger((l) => recordEntry(l, { id, account: session.address.trim().toLowerCase(), network, at: now, coin, side: item.intent.side, notionalUsd: item.intent.notionalUsd, status: reserved ? 'uncertain' : 'failed', message, code }));
    };
    try {
      if (!capsResult.ok) {
        const code = capsResult.errors[0] || 'CAPS_INVALID';
        fail(C.limits.errors[code] || C.ai.needFresh, code);
        return;
      }
      if (!canSubmit()) { fail(pilotMessage('PILOT_REARM_REQUIRED'), 'PILOT_REARM_REQUIRED'); return; }
      // Serialize approvals and read again at execution time so two held tickets
      // cannot both pass the exposure and daily-loss checks against one snapshot.
      const fresh = await readFresh(session.address.trim(), now, network);
      if (!canSubmit()) { fail(pilotMessage('PILOT_REARM_REQUIRED'), 'PILOT_REARM_REQUIRED'); return; }
      if (!fresh.ok) { fail(C.account.errors[fresh.code] || C.exec.HL_EXEC_NETWORK, fresh.code); return; }
      setAccount(fresh);
      const mk = await loadMarkets();
      if (!mk.ok) { fail(C.markets.errors[mk.code] || C.exec.HL_EXEC_NETWORK, mk.code); return; }
      const market = mk.markets[coin];
      const mid = usableMarketPrice(market) ?? 0;
      const preview = buildPreview(item.intent, {
        mid, caps: capsResult.value, state: fresh.state, rules,
        tradesToday: tradesSince(activeLedger, startOfLocalDay(now)), lastTradeAtByCoin: lastTradeTimes(activeLedger), now, market
      });
      if (!preview.canApprove) {
        const code = !preview.capsOk ? preview.capsCode : !preview.rulesOk ? preview.rulesCode : !preview.marketOk ? preview.marketCode : 'NO_PRICE';
        fail(C.approve.errors[code] || C.exec.HL_EXEC_NO_PRICE, code);
        return;
      }
      const ticket = validatePilotTicket({ item, account: session.address.trim(), network, caps: capsResult.value, rules, mid });
      if (!ticket.ok) { setPilotError(ticket.code); fail(pilotMessage(ticket.code), ticket.code); return; }
      if (!canSubmit()) { fail(pilotMessage('PILOT_REARM_REQUIRED'), 'PILOT_REARM_REQUIRED'); return; }
      const agent = await agentAddressAsync(session.agentKey.trim());
      const authority = await readPilotAuthority({ account: session.address.trim(), agent, network });
      if (!authority.ok) { setPilotError(authority.code); fail(pilotMessage(authority.code), authority.code); return; }
      if (!canSubmit()) { fail(pilotMessage('PILOT_REARM_REQUIRED'), 'PILOT_REARM_REQUIRED'); return; }
      const reservation = reservePilotAttempt({
        storage: window.localStorage, scope, account: session.address.trim(), network,
        caps: capsResult.value, rules, intent: item.intent, authority, summary: fresh.summary,
        id, cloid: `0x${globalThis.crypto.randomUUID().replace(/-/g, '')}`, accountReadAt: fresh.at, now: Date.now()
      });
      if (!reservation.ok) { setPilotError(reservation.code); fail(pilotMessage(reservation.code), reservation.code); return; }
      reserved = true;
      setPilotEntries(reservation.entries);
      const report = await executeIntent({
        privateKey: session.agentKey.trim(), intent: item.intent, market, mid: ticket.reviewedMid,
        caps: capsResult.value, state: fresh.state, nextNonce: nextNonce.current, canSubmit, isMainnet: tradeNetwork(network).isMainnet, entryCloid: reservation.entries.find(e => e.id === id).cloid
      });
      const saved = finishPilotAttempt({ storage: window.localStorage, id, report });
      if (saved.ok) setPilotEntries(saved.entries);
      const needsReview = !saved.ok || saved.entries?.some(e => e.id === id && e.status === 'review-required');
      if (needsReview) {
        setPilotError(saved.ok ? 'PILOT_RECONCILIATION_REQUIRED' : saved.code);
        pilotRef.current = null;
        setPilotScope(null);
      }
      const filled = isConfirmedFill(report.entry);
      const entryPx = report.entry?.avgPx ?? null;
      const stopPx = report.stop?.triggerPx ?? null;
      const message = report.ok ? null : (C.exec[report.code] || C.exec.HL_EXEC_REJECTED);
      setLedger((l) => recordEntry(l, {
        id, account: session.address.trim().toLowerCase(), network, at: now, coin, side: item.intent.side, notionalUsd: item.intent.notionalUsd,
        status: needsReview ? 'uncertain' : filled ? 'executed' : 'failed', code: report.code, message, entryPx, stopPx
      }));
      setPendingItem(id, report.ok
        ? { status: 'executed', resultText: `اجرا شد. ورود ${num(entryPx)} · حد ضرر ${num(stopPx)}` }
        : { status: needsReview ? 'uncertain' : filled ? 'executed' : 'failed', failed: !filled || !report.stop, resultText: message });
      resultRecorded = true;
      try { if (generation === sessionGeneration.current) await refresh(); } catch { /* the execution result remains authoritative */ }
    } catch {
      if (!resultRecorded) {
        if (reserved) { pilotRef.current = null; setPilotScope(null); setPilotError('PILOT_RECONCILIATION_REQUIRED'); }
        fail(reserved ? pilotMessage('PILOT_RECONCILIATION_REQUIRED') : C.exec.HL_EXEC_NETWORK, 'APPROVAL_FAILED');
      }
    } finally {
      approvalInFlight.current = false;
      setApprovalBusy(false);
    }
  };

  const approve = async id => {
    try {
      const out = await withPilotLock(globalThis.navigator?.locks, () => approveLocked(id));
      if (out?.ok === false) setPilotError(out.code);
    } catch { setPilotError('PILOT_STORAGE_UNAVAILABLE'); }
  };
  const registerPilot = input => {
    if (!session.connected || !capsResult.ok) { setPilotError('PILOT_REARM_REQUIRED'); return; }
    const result = armPilot({ ...input, account: session.address.trim(), network, caps: capsResult.value, rules });
    if (!result.ok) { setPilotError(result.code); return; }
    const journal = readPilotJournal(window.localStorage);
    if (!journal.ok) { setPilotError(journal.code); return; }
    if (typeof globalThis.navigator?.locks?.request !== 'function' || typeof globalThis.crypto?.randomUUID !== 'function') { setPilotError('PILOT_BROWSER_LOCK_UNAVAILABLE'); return; }
    if (journal.entries.some(e => e.account === result.scope.account && e.network === network && ['reserved', 'review-required'].includes(e.status))) {
      setPilotError('PILOT_RECONCILIATION_REQUIRED'); return;
    }
    setPilotError(null);
    setPilotEntries(journal.entries);
    setPilotScope(result.scope);
    pilotRef.current = result.scope;
  };
  const reconcile = async id => {
    try {
      const out = await withPilotLock(globalThis.navigator?.locks, () => reconcilePilotAttempt({ storage: window.localStorage, id }));
      if (!out?.ok) { setPilotError(out?.code || 'PILOT_RECONCILIATION_REQUIRED'); return; }
      setPilotEntries(out.entries);
      setPilotError(null);
    } catch { setPilotError('PILOT_RECONCILIATION_REQUIRED'); }
  };
  const changeNetwork = value => {
    if (!['mainnet', 'testnet'].includes(value)) return;
    lock(C.lockNotice);
    setNetwork(value);
    setMarkets(null);
    setPilotEntries([]);
    setPilotError(null);
    setLedger(createLedger());
    setLastRun(null);
  };

  const reject = (id) => {
    setPendingItem(id, { status: 'rejected' });
    const item = pending.find((p) => p.id === id);
    if (item) setLedger((l) => recordEntry(l, { id, account: session.address.trim().toLowerCase(), network, at: Date.now(), coin: item.intent.coin, side: item.intent.side, notionalUsd: item.intent.notionalUsd, status: 'rejected' }));
  };

  const analyze = async () => {
    if (!session.connected) return;
    const generation = sessionGeneration.current;
    const stillCurrent = () => generation === sessionGeneration.current;
    if (!aiReady) { setLastRun({ tone: 'error', text: C.ai.needAi }); return; }
    if (!capsResult.ok) { setLastRun({ tone: 'error', text: C.limits.errors[capsResult.errors[0]] || C.ai.needFresh }); return; }
    const selectedResearch = includeResearch && !session.aiHubProvider ? normalizeTradeResearch(researchReport) : null;
    if (includeResearch) setIncludeResearch(false); // consent applies to this analysis attempt only
    if (includeResearch && !session.aiHubProvider && !selectedResearch) {
      setLastRun({ tone: 'error', text: 'گزارش انتخاب‌شده تازه نیست؛ از ایجنت داخلی دوباره گزارش زنده بگیر.' });
      return;
    }
    setAnalyzing(true);
    const now = Date.now();
    const fresh = await readFresh(session.address.trim(), now, network);
    if (!stillCurrent()) { setAnalyzing(false); return; }
    if (!fresh.ok) { setAnalyzing(false); setLastRun({ tone: 'error', text: C.account.errors[fresh.code] || C.account.errors.HL_NETWORK }); return; }
    setAccount(fresh);
    const mk = await loadMarkets();
    if (!stillCurrent()) { setAnalyzing(false); return; }
    if (!mk.ok) { setAnalyzing(false); setLastRun({ tone: 'error', text: C.markets.errors[mk.code] || C.markets.errors.HL_NETWORK }); return; }
    const caps = capsResult.value;
    // Allowed AND liquid, busiest first. Each run takes the next batch, so repeated runs cover more pairs.
    const pool = eligibleMarkets(mk.markets, { minVolumeUsd: MIN_MARKET_VOLUME_USD })
      .map((m) => m.coin).filter((c) => caps.allowedCoins.includes(c));
    if (pool.length === 0) { setAnalyzing(false); setLastRun({ tone: 'error', text: C.markets.noneAllowed }); return; }
    const offset = (analysisRound.current * TOP_ANALYSIS_COINS) % pool.length;
    analysisRound.current += 1;
    const batch = [...pool.slice(offset), ...pool.slice(0, offset)].slice(0, TOP_ANALYSIS_COINS);
    const candleSets = await Promise.all(batch.map((c) => fetchCandles(c, { interval: '1h', count: 48, now }, { isMainnet: tradeNetwork(network).isMainnet })));
    if (!stillCurrent()) { setAnalyzing(false); return; }
    const marketAnalysis = Object.fromEntries(batch.map((coin, index) => [
      coin,
      summarizeCandles(candleSets[index].ok ? candleSets[index].candles : [], {
        interval: '1h', now, midPrice: usableMarketPrice(mk.markets[coin])
      })
    ]));
    const analysisCoins = batch.filter((coin) => marketAnalysis[coin].dataStatus === 'live'
      && usableMarketPrice(mk.markets[coin]) !== null
      && Number.isInteger(mk.markets[coin]?.maxLeverage)
      && mk.markets[coin].maxLeverage > 0);
    if (analysisCoins.length === 0) {
      setAnalyzing(false);
      setLastRun({ tone: 'error', text: C.ai.insufficientMarketHistory });
      return;
    }
    const candles = Object.fromEntries(analysisCoins.map((coin) => [
      coin, candleSets[batch.indexOf(coin)].candles
    ]));
    const mids = Object.fromEntries(analysisCoins.map((coin) => [coin, usableMarketPrice(mk.markets[coin])]));
    const marketConstraints = Object.fromEntries(analysisCoins.map((coin) => [coin, {
      dayNtlVlmUsd: mk.markets[coin].dayNtlVlm,
      maxLeverage: mk.markets[coin].maxLeverage,
      onlyIsolated: mk.markets[coin].onlyIsolated
    }]));
    const analysisContext = Object.fromEntries(analysisCoins.map((coin) => [coin, marketAnalysis[coin]]));
    const aiCaps = { ...caps, allowedCoins: analysisCoins };
    const promptAt = Date.now();
    const promptResearch = selectedResearch ? normalizeTradeResearch(selectedResearch, { now: promptAt }) : null;
    if (selectedResearch && !promptResearch) {
      setAnalyzing(false);
      setLastRun({ tone: 'error', text: 'گزارش پیش از ساخت درخواست منقضی شد؛ تحلیل ارسال نشد.' });
      return;
    }
    const messages = buildAnalystMessages({
      rules, caps: aiCaps,
      account: { accountValueUsd: fresh.summary.accountValueUsd, exposureUsd: fresh.state.currentExposureUsd, dailyRealisedPnlUsd: fresh.state.dailyRealisedPnlUsd, dailyUnrealisedPnlUsd: fresh.state.dailyUnrealisedPnlUsd, positions: fresh.summary.positions.map((p) => ({ coin: p.coin, size: p.size, entryPx: p.entryPx, unrealizedPnl: p.unrealizedPnl })) },
      mids, candles, marketAnalysis: analysisContext, marketConstraints,
      firstPartyResearch: promptResearch, now: promptAt
    });
    const requestAnalyst = session.aiHubProvider ? requestHubProposals : requestProposals;
    const res = await requestAnalyst({
      providerId: session.aiHubProvider,
      apiKey: session.aiKey.trim(), endpoint: session.aiEndpoint.trim(), model: session.aiModel.trim(), messages,
      limits: {
        allowedCoins: analysisCoins,
        maxOrderUsd: caps.maxOrderUsd,
        maxOrderByCoin: Object.fromEntries(analysisCoins.map((coin) => [
          coin,
          conservativeMaxOrderUsd({ caps, state: fresh.state, market: mk.markets[coin] }) ?? 0
        ])),
        maxLeverageByCoin: Object.fromEntries(analysisCoins.map((coin) => [coin, mk.markets[coin].maxLeverage])),
        maxLeverage: caps.maxLeverage,
        maxStopLossPct: caps.maxStopLossPct
      }
    });
    setAnalyzing(false);
    if (!stillCurrent()) return;
    if (!res.ok) { if (session.aiHubProvider) void refreshHub(); setLastRun({ tone: 'error', text: C.ai.errors[res.code] || (session.aiHubProvider ? `تحلیل ارائه‌دهندهٔ متصل انجام نشد (${res.code}). وضعیت کلید را بررسی کنید.` : C.ai.errors.AI_NETWORK) }); return; }
    if (res.proposals.length === 0) {
      setLastRun({ tone: 'ok', text: res.dropped.length ? C.ai.dropped : C.ai.none });
      return;
    }
    /* The approval clock starts when the proposal reaches the user, not when
       market reads began; an AI request can take most of the 60-second TTL. */
    const proposalAt = Date.now();
    const tradesToday = tradesSince(activeLedger, startOfLocalDay(proposalAt));
    const lastAt = lastTradeTimes(activeLedger);
    const items = res.proposals.map((intent, i) => {
      const market = mk.markets[intent.coin];
      const preview = buildPreview(intent, {
        mid: usableMarketPrice(market) ?? 0, caps, state: fresh.state, rules,
        tradesToday, lastTradeAtByCoin: lastAt, now: proposalAt, market
      });
      return { ...createPending(intent, preview, { id: globalThis.crypto.randomUUID(), now: proposalAt }),
        pilotTicket: { account: session.address.trim().toLowerCase(), network, caps: JSON.stringify(caps), rules: JSON.stringify(rules), reviewedMid: usableMarketPrice(market) } };
    });
    setPending((list) => [...items, ...list].slice(0, 20));
    setLastRun({ tone: 'ok', text: `${C.ai.done}${res.dropped.length ? ` ${C.ai.dropped}` : ''}` });
    setStep('approve');
  };

  const stepDone = {
    connect: session.connected,
    limits: capsResult.ok,
    ai: aiReady,
    approve: ledger.entries.some((e) => e.status === 'executed'),
    report: false
  };
  const analyzeGate = !session.connected ? C.needConnect
    : !aiReady ? session.aiHubProvider ? 'کلید متصل در دسترس نیست؛ وضعیت اتصال را تازه کنید.' : C.ai.needAi
      : !capsResult.ok ? C.ai.needFresh
        : killed ? C.limits.killSwitchHelp
          : null;
  const dailyLoss = capsResult.ok ? capsResult.value.dailyLossUsd : Number(capsForm.dailyLossUsd);
  const stepIndex = STEPS.indexOf(step);
  const waitingApprovals = pending.filter((p) => p.status === 'pending').length;

  /* the hero's vitals: only what has actually been read */
  const vitals = [
    { k: 'مرحله', v: `${stepIndex + 1}/${STEPS.length}` },
    { k: 'ارزش حساب', v: account?.ok ? `${num(account.summary.accountValueUsd)}$` : C.account.unknown },
    { k: 'پوزیشن باز', v: account?.ok ? `${num(account.state.currentExposureUsd)}$` : C.account.unknown },
    { k: 'در صف تأیید', v: String(waitingApprovals) }
  ];

  return (
    <section className="ai-trade" aria-label={AI_TRADE_TAB_LABEL} data-status={status}>
      <Room />

      <header className="ai-trade-hero">
        <Core tone={status} />
        <div className="ai-trade-hero-text">
          <span className="ai-trade-eyebrow">
            <span className="ai-trade-eyebrow-line" aria-hidden="true" />
            FBT · NEURAL DESK
          </span>
          <h1 className="ai-trade-title">{C.title}</h1>
          <p className="ai-trade-sub">{C.subtitle}</p>
        </div>
        <div className="ai-trade-hero-side">
          <span className="ai-trade-pill" data-tone={statusTone}>{statusText}</span>
          <span className="ai-trade-hero-risk">
            <IconShield width={14} height={14} aria-hidden="true" />
            {C.riskNotice}
          </span>
        </div>

        <ul className="ai-trade-vitals">
          {vitals.map((x) => (
            <li key={x.k}>
              <span className="ai-trade-vitals-k">{x.k}</span>
              <span className="ai-trade-vitals-v">{x.v}</span>
            </li>
          ))}
        </ul>
      </header>

      <aside className="ai-trade-note" aria-label="دامنه و مجوز معاملات" data-testid="ai-trade-execution-scope">
        <div>
          <strong>اتصال، مجوز معاملهٔ خودکار نیست.</strong>
          <p>این پنل: معاملات پرپچوال Hyperliquid با کلید agent مجاز، سقف‌های ریسک و تأیید هر سفارش؛ نه سواپ و نه کارگزاری سهام.</p>
          <p>سواپ، سهام توکنیزهٔ Solana و فیوچرز Velocity مسیرهای جدا دارند و برای اجرا به کیف‌پول سازگار، تأیید و رسید معتبر نیاز دارند. دریافت قیمت یا اتصال حساب، اثبات انجام معامله نیست.</p>
          <p>معاملهٔ بی‌نظارت و ادامهٔ کار با بستن مرورگر در این پنل فعال نیست. قفل‌کردن جلوی ورود جدید را می‌گیرد؛ پوزیشن باز را خودکار نمی‌بندد و مجوز agent را در صرافی لغو نمی‌کند.</p>
        </div>
      </aside>

      {lockNotice && (
        <div className="ai-trade-note ai-trade-warn" role="status">
          <IconAlertTriangle width={16} height={16} aria-hidden="true" />
          <span>{lockNotice}</span>
        </div>
      )}

      <aside className="ai-trade-note" role="status" data-testid="ai-trade-network-status">
        {network === 'mainnet' ? 'Mainnet — پول واقعی؛ هر ورود تأیید جداگانه می‌خواهد.' : 'Testnet — اتصال واقعی به محیط آزمایشی صرافی، بدون پول واقعی.'}
      </aside>
      {pilotError && step !== 'limits' && <p className="ai-trade-error" role="alert">{pilotMessage(pilotError)}</p>}
      {step === 'limits' && <PilotControls network={network} scope={pilotScope} enabled={session.connected && capsResult.ok}
        onArm={registerPilot} onDisarm={() => { pilotRef.current = null; setPilotScope(null); }} error={pilotError} />}
      {step === 'report' && <section className="ai-trade-card" aria-label="دفتر پایلوت بدون کلید">
        <h2>دفتر پایلوت همین مرورگر</h2>
        <p>اطلاعات ذخیره‌شده اثبات مستقل صرافی نیست؛ وضعیت نامشخص باید در صرافی بررسی شود. این دفتر کلید یا متن تحلیل ندارد.</p>
        {pilotEntries.filter(e => e.account === session.address.trim().toLowerCase() && e.network === network).map(e => <p key={e.id} dir="ltr">
          {e.coin} · {e.notionalUsd} USD · {PILOT_STATUS[e.status]} · entry: {e.entryOid || '—'} · stop: {e.stopOid || '—'}
          {' '}<button type="button" className="ai-trade-btn" onClick={() => reconcile(e.id)}>بررسی فقط‌خواندنی نتیجه در صرافی</button>
        </p>)}
      </section>}

      <nav className="ai-trade-rail" role="tablist" aria-label={AI_TRADE_TAB_LABEL}>
        {STEPS.map((id, i) => {
          const Icon = STEP_ICONS[id];
          return (
            <button
              key={id}
              type="button"
              role="tab"
              id={`ai-tab-${id}`}
              aria-selected={step === id}
              aria-controls={`ai-panel-${id}`}
              className="ai-trade-step"
              data-done={stepDone[id] ? 'true' : 'false'}
              data-pos={i <= stepIndex ? 'past' : 'ahead'}
              onClick={() => setStep(id)}
            >
              <span className="ai-trade-step-node" aria-hidden="true">
                <span className="ai-trade-step-n">{stepDone[id] ? '✓' : i + 1}</span>
                <span className="ai-trade-step-ico"><Icon width={16} height={16} /></span>
              </span>
              <span className="ai-trade-step-label">{C.steps[id]}</span>
              {id === 'approve' && waitingApprovals > 0 && (
                <span className="ai-trade-step-badge" aria-hidden="true">{waitingApprovals}</span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="ai-trade-stage" role="tabpanel" id={`ai-panel-${step}`} aria-labelledby={`ai-tab-${step}`} key={step}>
        {step === 'connect' && (
          <ConnectStep session={session} setSession={setSession} onConnect={connect} busy={refreshing} error={connectError} network={network} onNetwork={changeNetwork} />
        )}
        {step === 'account' && (
          <AccountStep session={session} account={account} onRefresh={refresh} refreshing={refreshing} dailyLoss={dailyLoss} onGo={() => setStep('connect')} />
        )}
        {step === 'limits' && (
          <LimitsStep form={capsForm} setForm={setCapsForm} result={capsResult} markets={markets}
            marketsError={marketsError} marketsLoading={marketsLoading} onLoadMarkets={loadMarkets} />
        )}
        {step === 'ai' && (
          <AiStep session={session} setSession={setSession} rules={rules} setRules={setRules}
            onAnalyze={analyze} analyzing={analyzing} gate={analyzeGate} lastRun={lastRun}
            hubProviders={hubProviders} hubState={hubState} onRefreshHub={refreshHub}
            researchReport={researchReport} includeResearch={includeResearch}
            onToggleResearch={setIncludeResearch}
            onClearResearch={() => { clearQueuedTradeResearch(); setResearchReport(null); setIncludeResearch(false); }} />
        )}
        {step === 'approve' && !pilotScope && <p className="ai-trade-error">{pilotMessage('PILOT_REARM_REQUIRED')}</p>}
        {step === 'approve' && <ApproveStep pending={pending} onApprove={approve} onReject={reject} approvalBusy={approvalBusy} />}
        {step === 'report' && (
          <ReportStep ledger={activeLedger} account={account} onRefresh={refresh} refreshing={refreshing} />
        )}
      </div>

      <footer className="ai-trade-console">
        <span className="ai-trade-console-state" data-tone={statusTone}>
          <span className="ai-trade-pulse" aria-hidden="true" />
          <span className="ai-trade-small">{C.steps[step]}</span>
        </span>
        <span className="ai-trade-console-bar" aria-hidden="true">
          <span style={{ '--p': stepIndex / (STEPS.length - 1) }} />
        </span>
        {(session.connected || hasSecrets) ? (
          <button type="button" className="ai-trade-btn ai-trade-btn-ghost ai-trade-btn-sm" onClick={() => lock(C.lockNotice)}>
            <IconLock width={16} height={16} aria-hidden="true" /> {C.lockNow}
          </button>
        ) : (
          <span className="ai-trade-small ai-trade-muted">{C.connect.notStored}</span>
        )}
      </footer>
    </section>
  );
}
