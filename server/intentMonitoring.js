/**
 * FBT INTENT OS — USER MARKET MONITORING ENGINE (server side).
 * ---------------------------------------------------------------------------
 * This is the real, persistent half of "بازار را بپای" (watch the market).
 * It stores monitor jobs per device, evaluates them against LIVE prices and
 * records honest events. It never fabricates a price, a trigger or a push:
 *
 *   · prices come from the same provider feed the market screens use
 *   · an unknown asset or a missing price leaves the monitor UNCHECKED
 *     (status stays ACTIVE, lastCheck records the error), never "triggered"
 *   · a triggered monitor becomes TRIGGERED and records an event; if the
 *     device registered a push endpoint, a notification is attempted and the
 *     record says whether it was sent — if it was not, the event still exists
 *     and the in-app History shows it
 *   · no signing, no keys, no execution: this engine only watches and alerts
 *
 * Storage lives in the same durable store as the rest of the Intent OS
 * (storeGet/storeSet), keyed by a hashed device identity like the V1 AI
 * gateway does — a device-scoped behavioural profile, never a name.
 */

import { createHash } from 'node:crypto';
import { storeGet, storeSet, storeDurable } from './store.js';
/* Phase 217 — a monitor could only ever watch a CoinGecko id, so «اگر طلا ۵٪
   اصلاح کرد…» had nothing to watch: gold was UNKNOWN_ASSET. The registry says
   which instruments have a real read path, and crossAssetPrice reads them
   through it (macro for gold/DXY/WTI/SPX, the brain for equities/FX/RWA). */
import { instrumentFor } from '../src/lib/intent-ai/crossAssetInstruments.js';
import { readCrossAssetPrices } from './crossAssetPrice.js';
import { yieldMonitorReading } from './yieldMonitorReading.js';
import { verifiedToken } from '../src/lib/smartMoneyEvidence.js';

export const MONITOR_STORE_KEY = 'intent-os.monitors.v1';
export const MONITOR_SCHEMA = 'fbt.intent-monitor.v2';
export const MONITOR_MAX = 40;

export const MONITOR_STATUSES = Object.freeze([
  'ACTIVE', 'PAUSED', 'TRIGGERED', 'COMPLETED', 'CANCELLED', 'ERROR'
]);

export const MONITOR_METRICS = Object.freeze([
  'PRICE', 'PERCENT_CHANGE', 'VOLATILITY', 'OPPORTUNITY',
  /* Smart-money / flow metrics — evaluated against the live smart-money
     overview (same feed the Intelligence page reads). Never fabricated. */
  'VOLUME', 'WHALE', 'SMART_MONEY_NET', 'EXCHANGE_FLOW',
  'SMART_MONEY_BUYERS', 'SMART_MONEY_REVERSAL'
]);
export const MONITOR_OPERATORS = Object.freeze(['ABOVE', 'BELOW']);
export const MONITOR_INTERVALS = Object.freeze([5, 15, 30, 60, 180, 360, 720, 1440]);

/** Metrics that do not need a single priced asset (they read feeds). */
export const FEED_METRICS = Object.freeze(['OPPORTUNITY', 'VOLUME', 'WHALE', 'SMART_MONEY_NET', 'EXCHANGE_FLOW', 'SMART_MONEY_BUYERS', 'SMART_MONEY_REVERSAL']);
const VERIFIED_SM_METRICS = Object.freeze(['SMART_MONEY_NET', 'SMART_MONEY_BUYERS', 'SMART_MONEY_REVERSAL']);
const SM_CHAINS = new Set([1, 56, 137, 42161, 8453, 10, 43114]);
const SM_ADDRESS = /^0x[a-f0-9]{40}$/;

/**
 * Symbol → CoinGecko id for the assets this app can actually price and trade.
 * Sources are the same ids used by src/lib/chains.js. An unknown symbol is
 * refused at creation time — watching a price we cannot fetch is exactly the
 * "wired to nothing" failure this module exists to prevent.
 */
export const SYMBOL_COINGECKO = Object.freeze({
  BTC: 'bitcoin',
  WBTC: 'bitcoin',
  'cbBTC': 'bitcoin',
  ETH: 'ethereum',
  WETH: 'ethereum',
  SOL: 'solana',
  WSOL: 'solana',
  USDT: 'tether',
  USDC: 'usd-coin',
  DAI: 'dai',
  BNB: 'binancecoin',
  ARB: 'arbitrum',
  AVAX: 'avalanche-2',
  WAVAX: 'avalanche-2',
  LINK: 'chainlink',
  UNI: 'uniswap',
  MATIC: 'matic-network',
  POL: 'matic-network',
  DOGE: 'dogecoin',
  AAVE: 'aave',
  OP: 'optimism',
  LDO: 'lido-dao',
  STETH: 'staked-ether',
  PAXG: 'pax-gold',
  XAUT: 'tether-gold',
  S: 'sonic-3',
  SEI: 'sei-network',
  INJ: 'injective-protocol',
  TIA: 'celestia',
  SUI: 'sui',
  APT: 'aptos',
  NEAR: 'near',
  FIL: 'filecoin',
  DOT: 'polkadot',
  ATOM: 'cosmos',
  XRP: 'ripple',
  ADA: 'cardano',
  TRX: 'tron',
  SHIB: 'shiba-inu',
  PEPE: 'pepe',
  'BONK': 'bonk'
});

/* ------------------------------------------------------------------------- */
/* pure helpers (kept separate so the probe can test them without storage)    */
/* ------------------------------------------------------------------------- */

export function makeId() {
  return `mon_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function ownerFromRequest(req) {
  const device = String(req?.get?.('x-fbt-device') || '').trim();
  if (!device) return null;
  return `dev:${createHash('sha256').update(device).digest('hex').slice(0, 24)}`;
}

export const num = (v) => {
  // Missing signed/zero-valued feeds must stay MISSING, not Number(null)=0.
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Resolve a monitor's price asset. Returns { coinId, symbol } or null. */
export function resolveAsset({ symbol = '', coinId = '' } = {}) {
  const sym = String(symbol || '').trim().toUpperCase();
  const id = String(coinId || '').trim().toLowerCase();
  if (id) return { coinId: id, symbol: sym || id };
  if (sym && SYMBOL_COINGECKO[sym]) return { coinId: SYMBOL_COINGECKO[sym], symbol: sym };
  // CoinGecko ids are often given directly as the "symbol".
  if (Object.values(SYMBOL_COINGECKO).includes(sym.toLowerCase())) {
    return { coinId: sym.toLowerCase(), symbol: sym };
  }
  return null;
}

/**
 * The asset a monitor may watch — crypto first, then the cross-asset registry.
 *
 * `resolveAsset` stays the CRYPTO resolver on purpose: callers such as the
 * token card feed a coin id to CoinGecko and would break on a `coinId: null`
 * row. This function is the monitor's own resolver, and it accepts anything
 * with a real read path:
 *
 *   crypto   → { coinId: 'bitcoin',  symbol: 'BTC',  assetClass: 'crypto' }
 *   macro    → { coinId: null, symbol: 'GOLD', assetClass: 'commodities', read: { kind:'macro', symbol:'GOLD' } }
 *
 * An instrument the registry knows but which has NO feed (an ETF in this
 * deployment) is still refused. A monitor that could never read its own
 * trigger is the exact "wired to nothing" failure this module exists to
 * prevent — the refusal is the feature.
 */
export function resolveMonitorAsset({ symbol = '', coinId = '' } = {}) {
  const crypto = resolveAsset({ symbol, coinId });
  if (crypto) return { ...crypto, assetClass: 'crypto' };
  const sym = String(symbol || '').trim().toUpperCase();
  const inst = instrumentFor(sym);
  if (!inst || inst.read?.kind === 'unreadable') return null;
  return { coinId: null, symbol: inst.symbol, assetClass: inst.assetClass, read: inst.read };
}

/**
 * The extra conditions of ONE instruction («اگر طلا اصلاح کرد و BTC بالای X
 * بود»), normalised the same way the primary condition is.
 *
 * Storing them is not the same as evaluating them — before Phase 217 the
 * array was persisted and never read, so a two-leg instruction silently
 * became a one-leg watch. Each row now carries its own asset, metric,
 * operator, threshold and baseline, and `evaluateMonitor` requires ALL of
 * them (or ANY, for OR) before the monitor fires.
 */
export function normalizeConditions(input = [], logic = 'AND') {
  const rows = [];
  for (const raw of (Array.isArray(input) ? input : []).slice(0, 8)) {
    const metric = String(raw?.metric || 'PRICE').toUpperCase();
    if (!MONITOR_METRICS.includes(metric)) continue;
    const asset = FEED_METRICS.includes(metric)
      ? { symbol: String(raw?.asset?.symbol || 'YIELD').toUpperCase().slice(0, 12), coinId: null, assetClass: 'feed' }
      : resolveMonitorAsset({ symbol: raw?.asset?.symbol, coinId: raw?.asset?.coinId });
    if (!asset) continue;
    const operator = String(raw?.operator || 'ABOVE').toUpperCase();
    if (!MONITOR_OPERATORS.includes(operator)) continue;
    const threshold = num(raw?.threshold);
    if (threshold == null || threshold <= 0) continue;
    rows.push({
      id: String(raw?.id || '').trim() || `c${rows.length + 1}`,
      asset, metric, operator, threshold,
      basis: raw?.basis ? String(raw.basis).slice(0, 24) : null,
      baseline: num(raw?.baseline)
    });
  }
  return { rows, logic: String(logic || 'AND').toUpperCase() === 'OR' ? 'OR' : 'AND' };
}

/**
 * Validate a monitor draft. Returns { error } or { monitor } — the monitor is
 * the durable record shape (no owner, no store ids).
 */
export function normalizeMonitor(input = {}, { now = Date.now() } = {}) {
  const metric = String(input?.metric || 'PRICE').toUpperCase();
  if (!MONITOR_METRICS.includes(metric)) return { error: 'BAD_METRIC' };

  /* Feed metrics (yield / volume / whale / smart-money) do not need a single
     priced asset — they read live feeds. Asset is optional context only. */
  const asset = FEED_METRICS.includes(metric)
    ? {
        symbol: String(input?.asset?.symbol || (
          metric === 'OPPORTUNITY' ? 'YIELD'
            : metric === 'VOLUME' ? 'VOLUME'
              : metric === 'WHALE' ? 'WHALE'
                : metric === 'SMART_MONEY_NET' ? 'SM_NET'
                  : 'FLOW'
        )).toUpperCase().slice(0, 12),
        coinId: null
      }
    : resolveMonitorAsset({ symbol: input?.asset?.symbol, coinId: input?.asset?.coinId });
  if (!asset) return { error: 'UNKNOWN_ASSET' };

  const operator = String(input?.operator || 'ABOVE').toUpperCase();
  if (!MONITOR_OPERATORS.includes(operator)) return { error: 'BAD_OPERATOR' };
  if (metric === 'SMART_MONEY_BUYERS' && operator !== 'ABOVE') return { error: 'BAD_OPERATOR' };
  const rawTarget = input?.smartTarget;
  const targetChain = Number(rawTarget?.chain);
  const targetToken = String(rawTarget?.token || '').trim().toLowerCase();
  const smartTarget = VERIFIED_SM_METRICS.includes(metric) && SM_CHAINS.has(targetChain) && SM_ADDRESS.test(targetToken)
    ? { chain: targetChain, token: targetToken } : null;
  if (VERIFIED_SM_METRICS.includes(metric) && !smartTarget) return { error: 'BAD_SM_TARGET' };
  const fromUsd = num(input?.reversal?.fromUsd);
  const toUsd = num(input?.reversal?.toUsd);
  if (metric === 'SMART_MONEY_REVERSAL' && !(fromUsd > 0 && toUsd < 0)) return { error: 'BAD_REVERSAL' };

  const threshold = num(input?.threshold);
  // Signed net flow can be BELOW -$3M; the old code rejected all negative
  // thresholds and took abs(net), so a drain read as a positive buy signal.
  if (threshold == null || (metric === 'SMART_MONEY_NET' ? threshold === 0 : threshold <= 0)) return { error: 'BAD_THRESHOLD' };

  const intervalMinutes = num(input?.intervalMinutes);
  const interval = MONITOR_INTERVALS.includes(intervalMinutes) ? intervalMinutes : 60;

  const label = String(input?.label || '').trim().slice(0, 120);
  const goalText = String(input?.goalText || '').trim().slice(0, 240);
  const targetReturnPct = num(input?.targetReturnPct);
  const conditions = normalizeConditions(input?.conditions, input?.conditionLogic);

  const monitor = {
    id: String(input?.id || '').trim() || makeId(),
    schema: MONITOR_SCHEMA,
    type: String(input?.type || 'MARKET').toUpperCase().slice(0, 24),
    asset,
    metric,
    operator,
    threshold,
    smartTarget,
    lookbackMinutes: metric === 'SMART_MONEY_BUYERS' ? 30 : null,
    reversal: metric === 'SMART_MONEY_REVERSAL' ? { fromUsd, toUsd } : null,
    baseline: num(input?.baseline),
    intervalMinutes: interval,
    status: 'ACTIVE',
    label: label || (
      metric === 'PRICE'
        ? `${asset.symbol} ${operator === 'ABOVE' ? '≥' : '≤'} ${threshold}`
        : metric === 'VOLUME'
          ? `volume ${operator === 'ABOVE' ? '≥' : '≤'} $${threshold}`
          : metric === 'WHALE'
            ? `whale events ${operator === 'ABOVE' ? '≥' : '≤'} ${threshold}`
            : metric === 'SMART_MONEY_NET'
              ? `verified ${asset.symbol} net ${operator === 'ABOVE' ? '≥' : '≤'} $${threshold}`
              : metric === 'SMART_MONEY_BUYERS'
                ? `${asset.symbol} · ≥${threshold} independent qualified buyers / 30m`
                : metric === 'SMART_MONEY_REVERSAL'
                  ? `${asset.symbol} · verified netflow $${fromUsd} → $${toUsd}`
                  : metric === 'EXCHANGE_FLOW'
                ? `exchange flow ${operator === 'ABOVE' ? '≥' : '≤'} $${threshold}`
                : `${asset.symbol} ${operator} ${threshold}${metric === 'OPPORTUNITY' || metric === 'PERCENT_CHANGE' || metric === 'VOLATILITY' ? '%' : ''}`
    ),
    goalText,
    targetReturnPct,
    /* Phase 217 — the extra conditions are NORMALISED, not copied: an
       unresolvable leg is dropped and named, and a frame whose legs all
       failed to resolve would silently degrade into a single-condition watch
       that fires on half an instruction. `conditionLogic` says how they
       combine (AND by default — «اگر A و B» means both). */
    conditions: conditions.rows,
    conditionLogic: conditions.logic,
    droppedConditions: (Array.isArray(input?.conditions) ? input.conditions.length : 0) - conditions.rows.length,
    /* The allocation this monitor is GUARDING, when the instruction had one.
       It is data on the record — the monitor notifies, it does not allocate. */
    allocation: input?.allocation && typeof input.allocation === 'object' ? {
      symbol: String(input.allocation.symbol || '').toUpperCase().slice(0, 16) || null,
      assetClass: String(input.allocation.assetClass || '').toLowerCase().slice(0, 16) || null,
      sizePct: num(input.allocation.sizePct),
      sizeUsd: num(input.allocation.sizeUsd),
      kind: String(input.allocation.kind || 'ALLOCATE').toUpperCase().slice(0, 16)
    } : null,
    alert: {
      endpoint: String(input?.alert?.endpoint || '').trim().slice(0, 320) || null,
      lang: String(input?.alert?.lang || 'fa').slice(0, 5)
    },
    createdAt: now,
    updatedAt: now,
    lastCheckAt: null,
    nextCheckAt: now + interval * 60_000,
    lastValue: null,
    lastError: null,
    eventCount: 0,
    lastEvent: null,
    events: [],
    /* Per-condition baselines. The primary keeps `baseline` for backwards
       compatibility with every monitor created before Phase 217; the multi-
       leg rows key theirs by condition id. */
    baselines: (input?.baselines && typeof input.baselines === 'object' && !Array.isArray(input.baselines)) ? input.baselines : {},
    source: String(input?.source || 'intent-os').slice(0, 24),
    conversationId: String(input?.conversationId || '').trim().slice(0, 64) || null
  };
  return { monitor };
}

/** Apply the metric/operator/threshold to a live sample. Pure. */
export function evaluateCondition({
  metric = 'PRICE',
  operator = 'ABOVE',
  threshold = 0,
  value = null,
  baseline = null
} = {}) {
  const v = num(value);
  /* Count/flow metrics (WHALE, SMART_MONEY_NET, EXCHANGE_FLOW, VOLUME) may
     legitimately read 0 — that is an observation, not a missing feed. Price
     and percent still require a positive sample. */
  const signed = metric === 'SMART_MONEY_NET';
  const allowZero = ['WHALE', 'SMART_MONEY_NET', 'EXCHANGE_FLOW', 'VOLUME', 'SMART_MONEY_BUYERS'].includes(String(metric || '').toUpperCase());
  if (v == null || (!allowZero && v <= 0)) return { ok: false, reason: 'NO_VALUE' };
  if (allowZero && !signed && v < 0) return { ok: false, reason: 'NO_VALUE' };
  const t = num(threshold);
  if (t == null || (signed ? t === 0 : t <= 0)) return { ok: false, reason: 'NO_THRESHOLD' };

  let sample = v;
  let display = v;
  if (metric === 'PERCENT_CHANGE') {
    const b = num(baseline);
    if (b == null || b <= 0) return { ok: false, reason: 'NO_BASELINE' };
    sample = ((v - b) / b) * 100;
    display = sample;
  }
  /* OPPORTUNITY value is the best real APY in percent — compared like a price.
     VOLUME / WHALE / SMART_MONEY_NET / EXCHANGE_FLOW compare absolute units.
     PERCENT_CHANGE + BELOW + a POSITIVE threshold means "a drop of t% or
     more" (sample <= -t): a drawdown guard created as "alert me on a 10%
     drop" must not fire on every flat reading. */
  const hit = metric === 'PERCENT_CHANGE' && operator === 'BELOW' && t > 0
    ? sample <= -t
    : (operator === 'ABOVE' ? sample >= t : sample <= t);
  return { ok: true, hit, sample, display, value: v, threshold: t };
}

/** Human-readable (localizable by key, not hard-coded strings) event summary. */
export function eventCopy(monitor, evaluation, lang = 'fa') {
  if (VERIFIED_SM_METRICS.includes(monitor.metric)) {
    const symbol = monitor.asset?.symbol || monitor.smartTarget?.token?.slice(0, 10) || 'TOKEN';
    const buyers = monitor.metric === 'SMART_MONEY_BUYERS';
    const reversal = monitor.metric === 'SMART_MONEY_REVERSAL';
    return lang === 'fa' ? {
      title: 'هشدار پول هوشمند تأییدشده',
      body: buyers
        ? `${evaluation.display} گروه مستقل با سابقهٔ قابل‌سنجش، ${symbol} را در بازهٔ ۳۰ دقیقهٔ مشاهده‌شده خریده‌اند (آستانه ${monitor.threshold}).`
        : reversal
          ? `جریان خالص ${symbol} از $${evaluation.previousNetUsd} به $${evaluation.display} تغییر کرد؛ این مشاهدهٔ معاملات جفت‌شده است، نه پیش‌بینی.`
          : `جریان خالص تأییدشدهٔ ${symbol}: $${evaluation.display} (آستانه $${monitor.threshold}).`
    } : {
      title: 'Verified smart-money alert',
      body: buyers
        ? `${evaluation.display} independent performance-qualified groups bought ${symbol} in the observed 30-minute window (threshold ${monitor.threshold}).`
        : reversal
          ? `${symbol} verified net flow reversed from $${evaluation.previousNetUsd} to $${evaluation.display}. Observed paired swaps, not a forecast.`
          : `${symbol} verified signed net flow: $${evaluation.display} (threshold $${monitor.threshold}).`
    };
  }
  const symbol = monitor.asset.symbol;
  const metric = monitor.metric;
  const isPrice = metric === 'PRICE';
  const isOpp = metric === 'OPPORTUNITY';
  const isWhale = metric === 'WHALE';
  const isVolume = metric === 'VOLUME';
  const isExchange = metric === 'EXCHANGE_FLOW';
  const op = monitor.operator === 'ABOVE' ? 'above' : 'below';
  if (lang === 'en') {
    return {
      title: isOpp ? 'Opportunity alert'
        : isWhale ? 'Whale activity alert'
          : isVolume ? 'Volume alert'
            : isExchange ? 'Exchange transfer proxy alert'
              : isPrice ? `${symbol} price alert`
                : `${symbol} ${metric.toLowerCase()} alert`,
      body: isOpp
        ? `Observed annual APY reached ${evaluation.display}% (target ${monitor.threshold}%). Not realised wallet profit.`
        : isWhale
          ? `Whale events reached ${evaluation.display} (target ${monitor.threshold}).`
          : isVolume
            ? `Market volume is ${op} $${monitor.threshold} (observed $${evaluation.display}).`
            : isExchange
              ? `Labelled exchange transfers reached $${evaluation.display} (threshold $${monitor.threshold}). Proxy only; no paired trade was verified.`
              : isPrice
                ? `${symbol} is now ${op} ${monitor.threshold} USD (${evaluation.display}).`
                : `${symbol} ${metric.toLowerCase()} is ${op} ${monitor.threshold}% (${evaluation.display}%).`
    };
  }
  if (lang === 'ar') {
    return {
      title: isOpp ? 'تنبيه فرصة' : isWhale ? 'تنبيه الحيتان'
        : isExchange ? 'تنبيه تحويلات الصرافة (بيانات وصفية)' : isPrice ? `تنبيه سعر ${symbol}` : `تنبيه ${symbol}`,
      body: isOpp
        ? `أفضل عائد حقيقي بلغ ${evaluation.display}٪ (الهدف ${monitor.threshold}٪).`
        : isWhale
          ? `أحداث الحيتان بلغت ${evaluation.display} (الهدف ${monitor.threshold}).`
          : isExchange
            ? `تحويلات الصرافة الموصوفة بلغت $${evaluation.display} (الحد $${monitor.threshold}). ليست صفقات مؤكدة.`
          : isPrice
            ? `${symbol} الآن ${op === 'above' ? 'فوق' : 'تحت'} ${monitor.threshold} دولار (${evaluation.display}).`
            : `${symbol} ${op === 'above' ? 'فوق' : 'تحت'} ${monitor.threshold}٪ (${evaluation.display}٪).`
    };
  }
  return {
    title: isOpp ? 'هشدار فرصت'
      : isWhale ? 'هشدار فعالیت نهنگ'
        : isVolume ? 'هشدار حجم'
          : isExchange ? 'هشدار انتقال برچسب‌خوردهٔ صرافی (نمایه)'
            : isPrice ? `هشدار قیمت ${symbol}`
              : `هشدار ${symbol}`,
    body: isOpp
      ? `APY سالانهٔ مشاهده‌شده به ${evaluation.display}٪ رسید (هدف ${monitor.threshold}٪). این سود محقق‌شدهٔ کیف‌پول نیست.`
      : isWhale
        ? `تعداد رویداد نهنگ به ${evaluation.display} رسید (هدف ${monitor.threshold}).`
        : isVolume
          ? `حجم بازار ${op === 'above' ? 'بالای' : 'زیر'} $${monitor.threshold} است (مشاهده $${evaluation.display}).`
          : isExchange
            ? `انتقال‌های برچسب‌خوردهٔ صرافی: $${evaluation.display} (آستانه $${monitor.threshold}). این نمایه است؛ معاملهٔ جفت‌شده تأیید نشده است.`
            : isPrice
              ? `${symbol} ${op === 'above' ? 'به' : 'به'} ${monitor.threshold} دلار رسید (${evaluation.display}).`
              : `${symbol} ${op === 'above' ? 'بالاتر' : 'پایین‌تر'} از ${monitor.threshold}٪ شد (${evaluation.display}٪).`
  };
}

/* ------------------------------------------------------------------------- */
/* storage-backed API                                                         */
/* ------------------------------------------------------------------------- */

/*
 * Read-modify-write cycles must be atomic: two concurrent creates (two
 * devices hitting the server at once, or two probes sharing one process)
 * used to read the same blob and the second write silently dropped the
 * first monitor. A lost alert is a lost promise — the write side goes
 * through a module-level chain so every cycle sees the previous write.
 */
let monitorWriteChain = Promise.resolve();
function withMonitorLock(fn) {
  const run = monitorWriteChain.then(fn, fn);
  // The chain itself never rejects, or every later write would stall.
  monitorWriteChain = run.then(() => undefined, () => undefined);
  return run;
}

export async function readMonitors() {
  const rows = await storeGet(MONITOR_STORE_KEY, []);
  return Array.isArray(rows) ? rows : [];
}

export async function writeMonitors(rows) {
  return storeSet(MONITOR_STORE_KEY, rows.slice(0, MONITOR_MAX * 8));
}

export async function listMonitors(owner) {
  const all = await readMonitors();
  const rows = owner ? all.filter((m) => m.owner === owner) : all;
  return rows
    .map((m) => ({ ...m, events: Array.isArray(m.events) ? m.events.slice(-5) : [] }))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

/** Create one monitor for a device. Returns { monitor } or { error }. */
export async function createMonitor(owner, input = {}, { now = Date.now() } = {}) {
  if (!owner) return { error: 'NO_OWNER' };
  const { monitor, error } = normalizeMonitor(input, { now });
  if (error) return { error };
  return withMonitorLock(async () => {
    const all = await readMonitors();
    const mine = all.filter((m) => m.owner === owner);
    if (mine.filter((m) => m.status === 'ACTIVE' || m.status === 'PAUSED').length >= MONITOR_MAX) {
      return { error: 'TOO_MANY' };
    }
    const row = { ...monitor, owner, updatedAt: now };
    await writeMonitors([row, ...all]);
    return { monitor: row };
  });
}

export async function getMonitor(owner, id, { now = Date.now() } = {}) {
  const all = await readMonitors();
  const row = all.find((m) => m.owner === owner && m.id === id);
  if (!row) return null;
  return row;
}

export async function patchMonitor(owner, id, patch, { now = Date.now() } = {}) {
  return withMonitorLock(async () => {
    const all = await readMonitors();
    let found = null;
    const next = all.map((m) => {
      if (m.owner === owner && m.id === id) {
        found = { ...m, ...patch, updatedAt: now };
        return found;
      }
      return m;
    });
    if (!found) return null;
    await writeMonitors(next);
    return found;
  });
}

export async function setMonitorStatus(owner, id, status, { now = Date.now() } = {}) {
  if (!MONITOR_STATUSES.includes(String(status || '').toUpperCase())) {
    return { error: 'BAD_STATUS' };
  }
  const row = await patchMonitor(owner, id, { status: String(status).toUpperCase() }, { now });
  if (!row) return { error: 'NOT_FOUND' };
  return { monitor: row };
}

export async function deleteMonitor(owner, id) {
  return withMonitorLock(async () => {
    const all = await readMonitors();
    const next = all.filter((m) => !(m.owner === owner && m.id === id));
    if (next.length === all.length) return { error: 'NOT_FOUND' };
    await writeMonitors(next);
    return { deleted: true, id };
  });
}

/**
 * Evaluate one monitor against live prices.
 *
 * @param {object} row      stored monitor (owner included)
 * @param {object} opts
 * @param {object} [opts.prices]  { coinId: { usd } } — injected for tests
 * @param {function} [opts.fetchPrices]  async (ids) => prices (default: providers)
 * @param {function} [opts.send] async ({ endpoint, message, lang }) => boolean
 * @param {number} [opts.now]
 * @returns {Promise<{monitor, evaluation, triggered, sent, error?}>}
 */
export async function evaluateMonitor(row, {
  prices = null,
  /* Phase 217 — `cryptoPrices` is the name the cross-asset reader uses; both
     names are accepted so a caller that already holds a CoinGecko map can
     hand it in without learning which module coined which word. */
  cryptoPrices = null,
  fetchPrices = null,
  fetchSmartMoney = null,
  fetchGlobalVolume = null,
  fetchYieldFeed = null,
  /* Phase 217 — the global-intel snapshot (stocks / forex / commodities / rwa)
     and the macro quote payload. Both are OPTIONAL and both default to a live
     read; passing them lets a caller batch one read across many monitors. */
  globalSnapshot = null,
  macroQuotes = null,
  send = null,
  now = Date.now()
} = {}) {
  if (!prices && cryptoPrices) prices = cryptoPrices;
  if (!row || row.status !== 'ACTIVE') {
    return { monitor: row, evaluation: null, triggered: false, skipped: row?.status || 'INACTIVE' };
  }
  let value = null;
  let verifiedEvidence = null;
  let yieldEvidence = null;
  if (row.metric === 'OPPORTUNITY') {
    let error = null, sourceFailures = [];
    try {
      const read = fetchYieldFeed || (await import('./yields.js')).fetchYields;
      // The browser has a 10s request budget. Reserve time for persistence/HTTP.
      const reading = yieldMonitorReading(await read({ timeoutMs: 7_000 }), { now });
      error = reading.error || null;
      value = reading.value ?? null;
      yieldEvidence = reading.evidence || null;
    } catch (err) {
      error = 'YIELDS_UNAVAILABLE';
      sourceFailures = Array.isArray(err?.sourceFailures) ? err.sourceFailures.slice(0, 4) : [];
    }
    if (error) {
      const patched = await patchMonitor(row.owner, row.id, {
        lastCheckAt: now, nextCheckAt: now + row.intervalMinutes * 60_000,
        lastError: error, updatedAt: now
      }, { now });
      return { monitor: patched, evaluation: { ok: false, reason: error }, triggered: false, error, sourceFailures };
    }
  } else if (row.metric === 'VOLUME') {
    /* Global 24h market volume from the same providers the markets screen uses. */
    try {
      let vol = null;
      if (typeof fetchGlobalVolume === 'function') {
        vol = await fetchGlobalVolume();
      } else {
        const { fetchGlobal } = await import('./providers.js');
        const g = await fetchGlobal();
        vol = Number(g?.volume);
      }
      value = Number.isFinite(vol) && vol > 0 ? vol : null;
    } catch (err) {
      const patched = await patchMonitor(row.owner, row.id, {
        lastCheckAt: now,
        nextCheckAt: now + row.intervalMinutes * 60_000,
        lastError: 'VOLUME_UNAVAILABLE',
        updatedAt: now
      }, { now });
      return { monitor: patched, evaluation: null, triggered: false, error: 'VOLUME_UNAVAILABLE', detail: String(err?.message || '').slice(0, 120) };
    }
  } else if (VERIFIED_SM_METRICS.includes(row.metric)) {
    // This is the ONLY Smart Money monitor read. The old SMART_MONEY_NET
    // compared abs(CEX withdrawals), counting outflows as "smart buys";
    // qualified wallets + paired swaps now supply signed net flow instead.
    try {
      const target = row.smartTarget;
      if (!target || !SM_CHAINS.has(target.chain) || !SM_ADDRESS.test(target.token)) throw new Error('NO_VERIFIED_TARGET');
      const window = row.metric === 'SMART_MONEY_BUYERS' ? '30m' : '24h';
      const intel = typeof fetchSmartMoney === 'function'
        ? await fetchSmartMoney({ window, chain: target.chain, token: target.token, verified: true })
        : await (await import('./smartMoney/index.js')).getVerifiedIntelligence({ window, chain: target.chain, token: target.token, now, refresh: 'background' });
      // Same gate as Signals/FIOS: paired swaps, ≥3 independent qualified
      // groups, confidence ≥75 and a non-stale indexed sample. One wallet's
      // large transfer can never arm a reversal or trigger an Intent alert.
      const fact = verifiedToken(intel, target.chain, target.token, { now, window });
      if (fact) {
        verifiedEvidence = { schema: intel.schema, chain: target.chain, token: target.token,
          window, buyers: fact.buyers, independentBuyers: fact.independentBuyers,
          sellers: fact.sellers, netFlowUsd: fact.netFlowUsd, swaps: fact.swaps,
          confidence: fact.confidence, indexedAt: intel.indexedAt };
        value = row.metric === 'SMART_MONEY_BUYERS' ? fact.independentBuyers : fact.netFlowUsd;
      }
      if (!Number.isFinite(value)) throw new Error('INSUFFICIENT_VERIFIED_SWAPS');
    } catch (err) {
      const error = String(err?.message || 'SMART_MONEY_UNAVAILABLE').slice(0, 80);
      const patched = await patchMonitor(row.owner, row.id, {
        lastCheckAt: now, nextCheckAt: now + row.intervalMinutes * 60_000,
        lastError: error, updatedAt: now
      }, { now });
      return { monitor: patched, evaluation: null, triggered: false, error };
    }
  } else if (['WHALE', 'EXCHANGE_FLOW'].includes(row.metric)) {
    /* Smart-money / whale metrics — same overview the Intelligence page reads. */
    try {
      let overview = null;
      if (typeof fetchSmartMoney === 'function') {
        overview = await fetchSmartMoney({ window: '24h' });
      } else {
        const sm = await import('./smartMoney/index.js');
        overview = await sm.getOverview({ window: '24h' });
      }
      const m = overview?.metrics || {};
      if (row.metric === 'WHALE') {
        value = num(m.whaleActivity?.value);
      } else {
        /* EXCHANGE_FLOW — max of inflow/outflow magnitude. */
        const inn = num(m.exchangeInflow?.value ?? overview?.flows?.windows?.['24h']?.inflowUsd);
        const out = num(m.exchangeOutflow?.value ?? overview?.flows?.windows?.['24h']?.outflowUsd);
        const candidates = [inn, out].filter(Number.isFinite);
        value = candidates.length ? Math.max(...candidates.map(Math.abs)) : null;
      }
      if (!Number.isFinite(value) || value < 0) value = null;
      if (overview?.dataStatus === 'unavailable' && value == null) {
        const patched = await patchMonitor(row.owner, row.id, {
          lastCheckAt: now,
          nextCheckAt: now + row.intervalMinutes * 60_000,
          lastError: 'SMART_MONEY_UNAVAILABLE',
          updatedAt: now
        }, { now });
        return { monitor: patched, evaluation: null, triggered: false, error: 'SMART_MONEY_UNAVAILABLE' };
      }
    } catch (err) {
      const patched = await patchMonitor(row.owner, row.id, {
        lastCheckAt: now,
        nextCheckAt: now + row.intervalMinutes * 60_000,
        lastError: 'SMART_MONEY_UNAVAILABLE',
        updatedAt: now
      }, { now });
      return { monitor: patched, evaluation: null, triggered: false, error: 'SMART_MONEY_UNAVAILABLE', detail: String(err?.message || '').slice(0, 120) };
    }
  } else if (!row.asset.coinId && row.asset.assetClass) {
    /* Phase 217 — a CROSS-ASSET leg: gold, the dollar index, WTI, a stock, a
       tokenised treasury. Read through the path its registry row declares
       (macro for gold/DXY/WTI/SPX, the brain's Avantis/Ostium read for the
       rest). `macro:GOLD` is a real feed; a refusal here is a real refusal. */
    const reads = await readCrossAssetPrices([row.asset.symbol], {
      cryptoPrices: prices, macroQuotes, globalSnapshot, fetchPrices, now
    });
    const got = reads?.[row.asset.symbol];
    value = got?.ok ? got.value : null;
    if (value == null) {
      const patched = await patchMonitor(row.owner, row.id, {
        lastCheckAt: now,
        nextCheckAt: now + row.intervalMinutes * 60_000,
        lastError: got?.code || 'PRICES_UNAVAILABLE',
        updatedAt: now
      }, { now });
      return { monitor: patched, evaluation: null, triggered: false, error: got?.code || 'PRICES_UNAVAILABLE', detail: got?.detail || null };
    }
  } else {
    const id = row.asset.coinId;
    let priceMap = prices;
    if (!priceMap) {
      if (!fetchPrices) {
        const { fetchSimplePrices } = await import('./providers.js');
        fetchPrices = fetchSimplePrices;
      }
      try {
        priceMap = await fetchPrices([id]);
      } catch (err) {
        const patched = await patchMonitor(row.owner, row.id, {
          lastCheckAt: now,
          nextCheckAt: now + row.intervalMinutes * 60_000,
          lastError: 'PRICES_UNAVAILABLE',
          updatedAt: now
        }, { now });
        return { monitor: patched, evaluation: null, triggered: false, error: 'PRICES_UNAVAILABLE', detail: String(err?.message || '').slice(0, 120) };
      }
    }
    value = priceMap?.[id]?.usd;
  }
  /* A PERCENT_CHANGE monitor without a baseline arms itself from the first
     live read: "watch for a 10% drop from NOW" is creatable without knowing
     the price at creation. The arming turn records the baseline and never
     triggers — the first comparison happens on the next read. */
  let baseline = row.baseline;
  if (row.metric === 'PERCENT_CHANGE' && !(Number(baseline) > 0) && Number(value) > 0) {
    baseline = Number(value);
    const patched = await patchMonitor(row.owner, row.id, {
      lastCheckAt: now,
      nextCheckAt: now + row.intervalMinutes * 60_000,
      lastValue: Number(value),
      baseline,
      lastError: null,
      updatedAt: now
    }, { now });
    return {
      monitor: patched,
      evaluation: { ok: true, hit: false, armed: true, sample: 0, display: 0, value: Number(value), threshold: row.threshold },
      triggered: false,
      armed: true
    };
  }

  const evaluation = row.metric === 'SMART_MONEY_REVERSAL'
    ? {
      ok: Number.isFinite(value),
      hit: Number.isFinite(value) && Number.isFinite(row.lastValue)
        && row.lastValue >= row.reversal?.fromUsd && value <= row.reversal?.toUsd,
      sample: value, display: value, value,
      threshold: row.reversal?.toUsd,
      previousNetUsd: row.lastValue ?? null,
      reason: Number.isFinite(value) ? null : 'NO_VALUE'
    }
    : evaluateCondition({
      metric: row.metric,
      operator: row.operator,
      threshold: row.threshold,
      value,
      baseline
    });

  if (yieldEvidence) evaluation.yieldEvidence = yieldEvidence;

  /* ── Phase 217 — the OTHER legs of the instruction ───────────────────────
     «اگر طلا ۵٪ اصلاح کرد و BTC بالای X بود» is ONE instruction with two
     legs. Before this the extra legs were stored and never read, so a
     two-part instruction silently became a one-part watch and could fire on
     half of what the user asked for. The primary condition is necessary but
     no longer sufficient: every leg must hold (or any leg, for OR) before the
     monitor is allowed to trigger. */
  const extra = Array.isArray(row.conditions) ? row.conditions : [];
  let legs = null;
  if (extra.length) {
    const symbols = [...new Set(extra.map((c) => c?.asset?.symbol).filter(Boolean))];
    const reads = await readCrossAssetPrices(symbols, {
      cryptoPrices: prices, macroQuotes, globalSnapshot, fetchPrices, now
    });
    const baselines = (row.baselines && typeof row.baselines === 'object' && !Array.isArray(row.baselines)) ? { ...row.baselines } : {};
    const evals = [];
    const arming = [];
    for (const c of extra) {
      const got = reads?.[c.asset.symbol];
      const base = c.metric === 'PERCENT_CHANGE' ? num(baselines[c.id]) : null;
      const ev = evaluateCondition({
        metric: c.metric, operator: c.operator, threshold: c.threshold,
        value: got?.ok ? got.value : null, baseline: base
      });
      evals.push({
        id: c.id, asset: c.asset?.symbol || null, assetClass: c.asset?.assetClass || null,
        metric: c.metric, operator: c.operator, threshold: c.threshold,
        value: got?.ok ? got.value : null, source: got?.ok ? got.source : null,
        ...ev
      });
      /* A percent leg arms itself from the first real read, exactly like the
         primary does: a drawdown is measured from a baseline, and inventing
         one would be a fabricated trigger. The arming turn never fires. */
      if (c.metric === 'PERCENT_CHANGE' && !(Number(base) > 0) && Number(got?.value) > 0) {
        arming.push({ id: c.id, baseline: Number(got.value) });
      }
    }
    if (arming.length) {
      for (const a of arming) baselines[a.id] = a.baseline;
      const patched = await patchMonitor(row.owner, row.id, {
        lastCheckAt: now, nextCheckAt: now + row.intervalMinutes * 60_000,
        lastValue: value ?? null, baselines, lastError: null, updatedAt: now
      }, { now });
      return { monitor: patched, evaluation, triggered: false, armed: true, legs: evals, arming: arming.length };
    }
    const dead = evals.filter((e) => !e.ok);
    if (dead.length) {
      const patched = await patchMonitor(row.owner, row.id, {
        lastCheckAt: now, nextCheckAt: now + row.intervalMinutes * 60_000,
        lastValue: value ?? null, lastError: dead[0].reason || 'NO_VALUE', updatedAt: now
      }, { now });
      return { monitor: patched, evaluation, triggered: false, error: dead[0].reason || 'NO_VALUE', legs: evals };
    }
    const logic = row.conditionLogic === 'OR' ? 'OR' : 'AND';
    const legsMet = logic === 'OR' ? evals.some((e) => e.hit) : evals.every((e) => e.hit);
    if (!legsMet) {
      const patched = await patchMonitor(row.owner, row.id, {
        lastCheckAt: now, nextCheckAt: now + row.intervalMinutes * 60_000,
        lastValue: value ?? null, lastError: null, updatedAt: now
      }, { now });
      return { monitor: patched, evaluation, triggered: false, legs: evals, waitingOnLegs: evals.filter((e) => !e.hit).map((e) => e.asset) };
    }
    legs = evals;
  }

  const basePatch = {
    lastCheckAt: now,
    nextCheckAt: now + row.intervalMinutes * 60_000,
    lastValue: value ?? null,
    ...(yieldEvidence ? { lastYieldReading: yieldEvidence } : {}),
    lastError: evaluation.ok ? null : (evaluation.reason || 'NO_VALUE'),
    updatedAt: now
  };

  if (!evaluation.ok) {
    const patched = await patchMonitor(row.owner, row.id, basePatch, { now });
    return { monitor: patched, evaluation, triggered: false, error: evaluation.reason };
  }

  if (!evaluation.hit) {
    const patched = await patchMonitor(row.owner, row.id, basePatch, { now });
    return { monitor: patched, evaluation, triggered: false };
  }

  /* Triggered. Record the event, then attempt the push. */
  const copy = eventCopy(row, evaluation, row.alert?.lang || 'fa');
  const event = {
    at: now,
    kind: VERIFIED_SM_METRICS.includes(row.metric) ? 'SMART_MONEY'
      : row.metric === 'WHALE' ? 'WHALE'
        : row.metric === 'EXCHANGE_FLOW' ? 'EXCHANGE_FLOW'
      : row.metric === 'VOLUME'
        ? 'VOLUME'
        : row.metric === 'OPPORTUNITY'
          ? 'OPPORTUNITY'
          : 'PRICE',
    metric: row.metric,
    value: evaluation.display,
    threshold: row.threshold,
    evidence: yieldEvidence || verifiedEvidence,
    message: copy.body,
    /* Phase 217 — the other legs that also held, so «why did this fire?» is
       answerable from the event itself and not only from the monitor row. */
    legs: legs ? legs.map((l) => ({ asset: l.asset, assetClass: l.assetClass, metric: l.metric, operator: l.operator, threshold: l.threshold, value: l.value, hit: l.hit })) : null,
    sent: false,
    pushError: null
  };
  let sent = false;
  if (row.alert?.endpoint && send) {
    try {
      sent = Boolean(await send({
        endpoint: row.alert.endpoint,
        lang: row.alert.lang || 'fa',
        title: copy.title,
        body: copy.body
      })) === true;
      event.sent = sent;
      if (!sent) event.pushError = 'SEND_FAILED';
    } catch (err) {
      event.pushError = String(err?.message || 'SEND_FAILED').slice(0, 120);
    }
  } else {
    event.pushError = 'NO_ENDPOINT';
  }
  const patched = await patchMonitor(row.owner, row.id, {
    ...basePatch,
    status: 'TRIGGERED',
    eventCount: (row.eventCount || 0) + 1,
    lastEvent: event,
    events: [...(Array.isArray(row.events) ? row.events : []), event].slice(-20)
  }, { now });
  return { monitor: patched, evaluation, triggered: true, sent, legs };
}

/**
 * Evaluate every ACTIVE monitor (optionally scoped to one owner).
 * Returns honest per-monitor outcomes; one failing monitor never stops the
 * others — they are settled, not awaited sequentially.
 */
export async function evaluateAllMonitors({
  owner = null,
  fetchPrices = null,
  fetchYieldFeed = null,
  send = null,
  /* Phase 217 — optional shared reads. A caller holding a fresh global-intel
     snapshot (or a macro quote payload) can hand it in once instead of every
     cross-asset monitor re-reading it; left null, each monitor reads for
     itself and the macro cache absorbs the cost. */
  globalSnapshot = null,
  macroQuotes = null,
  now = Date.now()
} = {}) {
  const all = await readMonitors();
  const rows = all.filter((m) => (owner ? m.owner === owner : true) && m.status === 'ACTIVE');
  const uniqueIds = [...new Set(rows.map((m) => m.asset?.coinId).filter(Boolean))];
  let prices = null;
  let priceFailure = null;
  if (uniqueIds.length) {
    try {
      if (!fetchPrices) {
        const { fetchSimplePrices } = await import('./providers.js');
        fetchPrices = fetchSimplePrices;
      }
      prices = await fetchPrices(uniqueIds);
    } catch (err) {
      priceFailure = err;
    }
  }
  let yieldPromise;
  const sharedYieldRead = options => (yieldPromise ||= Promise.resolve().then(async () => {
    const read = fetchYieldFeed || (await import('./yields.js')).fetchYields;
    return read(options);
  }));
  const priceReader = priceFailure ? async () => { throw priceFailure; } : fetchPrices;
  const results = await Promise.allSettled(
    rows.map((row) => evaluateMonitor(row, { prices, fetchPrices: priceReader, fetchYieldFeed: sharedYieldRead, send, globalSnapshot, macroQuotes, now }))
  );
  const outcomes = results.map((r) => (r.status === 'fulfilled' ? r.value : { error: String(r.reason || 'EVAL_FAILED') }));
  return {
    checked: rows.length,
    triggered: outcomes.filter((o) => o?.triggered).length,
    sent: outcomes.filter((o) => o?.sent).length,
    errored: outcomes.filter((o) => o?.error && !o?.triggered).length,
    results: outcomes,
    at: now
  };
}

/** Engine health / status read for the Status page and /monitor-status. */
export async function monitorEngineStatus({ now = Date.now() } = {}) {
  const all = await readMonitors().catch(() => []);
  const byStatus = all.reduce((acc, m) => {
    const s = m.status || 'UNKNOWN';
    acc[s] = (acc[s] || 0) + 1;
    return acc;
  }, {});
  /* "Active" in the Operations/Status strip means a monitor that is still
     armed and watching: ACTIVE (ready), PAUSED (user-held) and TRIGGERED
     (condition matched but still a live record). Counting only `ACTIVE` made
     the summary disagree with History's monitoring tab, which uses all three
     — one panel said 4/8 where the other showed 8. */
  const live = (byStatus.ACTIVE || 0) + (byStatus.PAUSED || 0) + (byStatus.TRIGGERED || 0);
  return {
    ok: true,
    schema: MONITOR_SCHEMA,
    total: all.length,
    byStatus,
    active: live,
    triggered: byStatus.TRIGGERED || 0,
    paused: byStatus.PAUSED || 0,
    lastCheckAt: all.reduce((max, m) => Math.max(max, m.lastCheckAt || 0), 0) || null,
    durable: storeDurable(),
    cronSecretSet: Boolean(process.env.CRON_SECRET),
    now
  };
}
