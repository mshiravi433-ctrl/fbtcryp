/**
 * FBT NATIVE AGENTS — eleven first-party crypto analysts.
 * ---------------------------------------------------------------------------
 * These are not wrappers around a model and they are not a chat persona. Each
 * one is a small, auditable computation over data this app already serves:
 *
 *   AI Trading Analyst          price, trend, momentum, volatility, levels
 *   Smart Money Tracker         observed large transfers + per-token flow
 *   Token Research Agent        market identity + protocol fundamentals
 *   Strategy Backtesting Agent  a real SMA/DCA backtest with costs
 *   Yield Optimizer             DefiLlama yields, safety-filtered upstream
 *   Liquidity Pool Analyzer     APY quality, turnover, IL and exit depth
 *   Lending Risk Agent          lending supply rates + protocol incident facts
 *   Cross-chain Swap Assistant  a local draft, then an approved Bridge/Swap quote
 *   Token Risk Scanner          GoPlus contract flags + DEX liquidity/holders
 *   Wallet Exposure Auditor     a wallet's priced holdings and observed risk
 *   Protocol Security Brief     TVL, audits, age and incident history
 *
 * WHAT EVERY AGENT DOES WHEN IT CANNOT ANSWER
 * It says which input or which source was missing. It never fills a gap with a
 * plausible number, never turns an empty list into "no risk", and never claims
 * a recommendation. The disclaimer is part of the result, not a tooltip.
 *
 * NOTHING HERE HAS EXECUTION AUTHORITY. There is no import of a signer, a swap
 * builder or a payment path; the backtest is arithmetic and the bridge agent
 * returns a local draft. Bridge/Swap separately asks permission before any
 * route or quote lookup.
 */

import {
  BACKTEST_DEADLINE_MS,
  CHAINS,
  CHAIN_LABELS,
  GOPLUS_CHAINS,
  extractRequest,
  isEvmAddress,
  isSolanaAddress,
  resolveCoin,
  withDeadline
} from './data.js';
import { COINBASE_SOURCE, marketEvidence, marketFailureLines, marketCitations } from './market.js';
import { VERDICT_LEVELS, VERDICT_TONE } from '../../../src/lib/notificationDesign.js';

export const NATIVE_AGENT_SCHEMA = 'fbt.agent-hub.native-agent.v1';

/* ────────────────────────────── formatting ─────────────────────────────── */

const isFiniteNum = (v) => typeof v === 'number' && Number.isFinite(v);
const pct = (v, digits = 1) => (isFiniteNum(v) ? `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%` : '—');
const usd = (v) => {
  if (!isFiniteNum(v)) return '—';
  const abs = Math.abs(v);
  if (abs >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  if (abs >= 1) return `$${v.toFixed(2)}`;
  return `$${v.toFixed(6)}`;
};
const num = (v, digits = 2) => (isFiniteNum(v) ? v.toFixed(digits) : '—');
const int = (v) => (isFiniteNum(v) ? Math.round(v).toLocaleString('en-US') : '—');
const days = (ms) => (isFiniteNum(ms) ? `${Math.max(0, Math.round(ms / 86_400_000))}d` : '—');
const clock = (at) => new Date(at || Date.now()).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
const yesNo = (v) => (v === true ? 'YES' : v === false ? 'NO' : 'UNKNOWN');
const mentions = (text, needle) => {
  const n = String(needle || '').trim().toLowerCase();
  if (n.length < 3) return false;
  return new RegExp(`(^|[^a-z0-9])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`, 'i').test(String(text || ''));
};
const projectBase = (project) => String(project || '').split('-')[0].toLowerCase();
const sourceLine = (pairs, fa) => pairs
  .map(([name, status]) => `${name}: ${status}`)
  .join(' · ') + (fa ? ' — فقط مقادیری که خوانده شدند گزارش شده‌اند.' : ' — only values that were actually read are reported.');

export function hasPersian(text) {
  return /[\u0600-\u06FF]/.test(String(text || ''));
}

/* ─────────────────────────────── statistics ────────────────────────────── */

export function closesFromCandles(candles) {
  return (Array.isArray(candles) ? candles : [])
    .map((c) => Number(c?.c ?? c?.p))
    .filter((v) => Number.isFinite(v) && v > 0);
}

export function sma(values, period) {
  const n = Math.max(1, Number(period) || 1);
  return values.map((_, i) => (i + 1 < n ? null : values.slice(i + 1 - n, i + 1).reduce((a, b) => a + b, 0) / n));
}

export function rsi(values, period = 14) {
  if (!Array.isArray(values) || values.length <= period) return null;
  let gain = 0;
  let loss = 0;
  for (let i = values.length - period; i < values.length; i += 1) {
    const diff = values[i] - values[i - 1];
    if (diff >= 0) gain += diff;
    else loss -= diff;
  }
  if (loss === 0) return gain === 0 ? 50 : 100;
  const rs = (gain / period) / (loss / period);
  return 100 - 100 / (1 + rs);
}

export function maxDrawdown(values) {
  let peak = -Infinity;
  let worst = 0;
  for (const v of values) {
    if (v > peak) peak = v;
    const dd = peak > 0 ? (v / peak - 1) * 100 : 0;
    if (dd < worst) worst = dd;
  }
  return worst;
}

/** Annualised volatility of daily closes, in percent. */
export function volatility(values) {
  if (!Array.isArray(values) || values.length < 8) return null;
  const rets = [];
  for (let i = 1; i < values.length; i += 1) rets.push(values[i] / values[i - 1] - 1);
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, rets.length - 1);
  return Math.sqrt(variance) * Math.sqrt(365) * 100;
}

/** Change between the last close and the close `n` bars back, in percent. */
function changeOver(values, n) {
  if (!Array.isArray(values) || values.length < Math.max(2, n + 1)) return null;
  const last = values[values.length - 1];
  const then = values[values.length - 1 - n];
  return then > 0 ? (last / then - 1) * 100 : null;
}

/**
 * Long/flat SMA-cross backtest on daily closes.
 *
 * The signal is read on close `i` and applied to the return of `i → i+1`; this
 * is what prevents the classic look-ahead bug that makes every public backtest
 * look profitable. A round trip pays `feeBps` on both sides. No slippage, no
 * borrow cost, no funding — those are named in the output instead of modelled
 * with invented parameters.
 */
export function backtestSma(closes, { fast = 20, slow = 50, feeBps = 10 } = {}) {
  const values = Array.isArray(closes) ? closes : [];
  if (values.length < slow + 10) return { ok: false, code: 'NOT_ENOUGH_HISTORY', bars: values.length };
  const fastAvg = sma(values, fast);
  const slowAvg = sma(values, slow);
  const fee = Math.max(0, Number(feeBps) || 0) / 10_000;

  let equity = 1;
  let buyHold = 1;
  let position = 0;
  let trades = 0;
  const tradeReturns = [];
  let entry = null;
  const rets = [];

  for (let i = slow; i < values.length - 1; i += 1) {
    const want = fastAvg[i] != null && slowAvg[i] != null && fastAvg[i] > slowAvg[i] ? 1 : 0;
    const dayReturn = values[i + 1] / values[i] - 1;
    buyHold *= 1 + dayReturn;
    if (want !== position) {
      if (want === 1) {
        entry = values[i];
        equity *= 1 - fee;
      } else if (entry != null) {
        equity *= 1 - fee;
        tradeReturns.push(values[i] / entry - 1 - fee);
        trades += 1;
        entry = null;
      }
      position = want;
    }
    const strategyReturn = position === 1 ? dayReturn : 0;
    equity *= 1 + strategyReturn;
    rets.push(strategyReturn);
  }
  if (position === 1 && entry != null) {
    const last = values[values.length - 1];
    equity *= 1 - fee;
    tradeReturns.push(last / entry - 1 - fee);
    trades += 1;
  }

  const mean = rets.length ? rets.reduce((a, b) => a + b, 0) / rets.length : 0;
  const variance = rets.length > 1 ? rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1) : 0;
  const sharpe = variance > 0 ? (mean / Math.sqrt(variance)) * Math.sqrt(365) : null;
  const wins = tradeReturns.filter((r) => r > 0).length;

  let curve = 1;
  const equityCurve = [1];
  for (const r of rets) {
    curve *= 1 + r;
    equityCurve.push(curve);
  }

  return {
    ok: true,
    bars: values.length,
    fast,
    slow,
    feeBps,
    strategyReturnPct: (equity - 1) * 100,
    buyHoldReturnPct: (buyHold - 1) * 100,
    maxDrawdownPct: maxDrawdown(equityCurve),
    trades,
    winRatePct: trades ? (wins / tradeReturns.length) * 100 : null,
    exposurePct: rets.length ? (rets.filter((r) => r !== 0).length / rets.length) * 100 : null,
    sharpe: Number.isFinite(sharpe) ? sharpe : null
  };
}

/** Weekly equal-buy DCA against the same closing series. */
export function backtestDca(closes, { everyBars = 7, feeBps = 10 } = {}) {
  const values = Array.isArray(closes) ? closes : [];
  if (values.length < 30) return { ok: false, code: 'NOT_ENOUGH_HISTORY', bars: values.length };
  const every = Math.max(1, Number(everyBars) || 7);
  const fee = Math.max(0, Number(feeBps) || 0) / 10_000;
  let invested = 0;
  let units = 0;
  let buys = 0;
  for (let i = 0; i < values.length; i += every) {
    invested += 1;
    buys += 1;
    units += (1 * (1 - fee)) / values[i];
  }
  const last = values[values.length - 1];
  const value = units * last;
  return {
    ok: true,
    bars: values.length,
    everyBars: every,
    feeBps,
    buys,
    invested,
    value,
    returnPct: invested ? (value / invested - 1) * 100 : null,
    averageCost: units ? invested / units : null,
    lastPrice: last
  };
}

/* ─────────────────────────────── helpers ───────────────────────────────── */

const disclaimer = (fa) => (fa
  ? 'این خروجی تحلیل داده است، نه توصیهٔ سرمایه‌گذاری و نه دستور معامله. FBT هیچ تراکنشی نمی‌سازد، امضا نمی‌کند یا وجهی جابه‌جا نمی‌کند.'
  : 'This is a data analysis — not investment advice and not an order. FBT builds nothing, broadcasts nothing and cannot move funds.');

const footer = (fa, sources, at) => [
  `## ${fa ? 'داده و زمان' : 'Data and time'}`,
  `- ${sourceLine(sources, fa)}`,
  `- ${fa ? 'زمان خوانش: ' : 'Read at '}${clock(at)}`,
  '',
  disclaimer(fa)
].join('\n');

function needInput(fa, { title, need, examples }) {
  return {
    title,
    text: [
      `## ${fa ? 'ورودی لازم است' : 'An input is needed'}`,
      need,
      '',
      `## ${fa ? 'نمونهٔ درخواست' : 'Example requests'}`,
      ...examples.map((e) => `- ${e}`),
      '',
      disclaimer(fa)
    ].join('\n'),
    citations: [],
    dataStatus: 'awaiting_input'
  };
}

/* ─────────────────────── one machine-readable datum ────────────────────────
 * A proactive watch cannot diff prose. The footer stamps the read time, so the
 * same verdict reads differently a minute later, and a sentence cannot be
 * quoted as a fact the way a code can: wording drifts for cosmetic reasons and
 * every drift would become a notification about nothing — the most expensive
 * failure a background alerter has. So an agent that can be watched returns
 * `verdict` beside its text: a level, a stable key, and the number behind it.
 *
 * `complete:false` means a source THIS datum depends on did not answer, and the
 * level collapses to 'unknown'. For a chat turn the plugin still speaks and
 * says which source was unread; for a watch it is silence — an incomplete read
 * never arms a baseline and never fires. Measured, not assumed: with no egress
 * `token-risk-scanner` answers `ok:true, dataStatus:'partial'` and its lead
 * reads «پرچم پرخطرِ قطعی دیده نشد». Arming THAT as a baseline would make the
 * first real read look like a change in the token, when the only thing that
 * changed was our own network.
 */
/* The level vocabulary and its colours live in the notification design system —
   one source of truth for every surface, re-exported here so a plugin author
   reads them beside `verdictOf` without the mapping existing twice. */
export { VERDICT_LEVELS, VERDICT_TONE };

export function verdictOf(level, key, { metric = null, unit = null, complete = true, noteFa = null, noteEn = null } = {}) {
  const done = complete === true;
  const num = Number(metric);
  return Object.freeze({
    /* An incomplete read makes no claim, so it has no level to compare. */
    level: done && VERDICT_LEVELS.includes(level) ? level : 'unknown',
    key: done ? String(key == null ? '' : key).slice(0, 120) : null,
    metric: done && Number.isFinite(num) && metric !== null && metric !== '' ? num : null,
    unit: done && unit ? String(unit).slice(0, 12) : null,
    complete: done,
    noteFa: noteFa ? String(noteFa).slice(0, 200) : null,
    noteEn: noteEn ? String(noteEn).slice(0, 200) : null
  });
}

/**
 * What a plugin can be watched ON, declared in the catalog rather than implied
 * by the code path that happens to run.
 *
 * `subject` is what must be re-readable unattended, `datum` names the fact, and
 * `fires` says what is allowed to trigger: a changed `key` (a verdict flipped),
 * a moved `metric` (a number crossed the owner's threshold), or both. A plugin
 * with no entry here is NOT watchable and says so — a watch that can never fire
 * must be refused at arm time, not armed and then silent.
 */
export const WATCH_SPECS = Object.freeze({
  contractRiskFlags: Object.freeze({
    subject: 'address', datum: 'contract-risk-flags', fires: 'key',
    datumFa: 'پرچم‌های ریسک قرارداد', datumEn: 'contract risk flags', thresholdPct: null
  }),
  incidentRecord: Object.freeze({
    subject: 'protocol', datum: 'incident-record', fires: 'key',
    datumFa: 'سابقهٔ حادثه', datumEn: 'incident record', thresholdPct: null
  }),
  flowRiskLevel: Object.freeze({
    subject: 'address', datum: 'flow-risk-level', fires: 'key',
    datumFa: 'سطح ریسک جریان و تمرکز', datumEn: 'flow and concentration risk', thresholdPct: null
  }),
  walletExposure: Object.freeze({
    subject: 'address', datum: 'wallet-exposure', fires: 'key|metric',
    datumFa: 'مواجهه و تمرکز کیف‌پول', datumEn: 'wallet exposure', thresholdPct: Object.freeze({ min: 10, max: 90, default: 25 })
  }),
  supplyApy: Object.freeze({
    subject: 'protocol', datum: 'supply-apy', fires: 'metric',
    datumFa: 'نرخ تأمین', datumEn: 'supply rate', thresholdPct: Object.freeze({ min: 1, max: 50, default: 10 })
  })
});

/* ───────────────────── the subject a watch re-reads ────────────────────────
 * A watch is armed on a subject the plugin ALREADY parsed — an address or a
 * protocol name taken from the request, never from a guess and never from the
 * prose of the answer. `subjectToMessage` is the inverse: the sentence a stored
 * subject becomes when a cycle re-runs it, deliberately minimal because the
 * plugin is chosen by id, so the message only has to carry the subject.
 *
 * The pair MUST round-trip through `extractRequest`, and arming refuses one that
 * does not. The failure it prevents is not theoretical: a watch that re-reads a
 * different token than the one the user asked about would announce a change in
 * something nobody asked about, with a real number, in the plugin's own name.
 */
export const WATCH_SUBJECT_KINDS = Object.freeze(['address', 'protocol']);

/* A protocol name has to survive being put back into a sentence, so it is
   Latin, bounded and free of the separators `extractRequest` parses as pairs. */
const PROTOCOL_VALUE_RE = /^[A-Za-z0-9][A-Za-z0-9 ._]{1,29}$/;

/**
 * The chain WORD that parses back to this chain id, ascii-only. `CHAIN_LABELS`
 * holds the display names («بیس», «Solana») and those are what a human reads,
 * but a rendered sentence is parsed by `chainFromText`, so the word has to be
 * one of the parser's own keys — a display label would silently re-read the
 * default chain instead of the one that was watched.
 */
export function chainNameFor(chain) {
  if (chain === null || chain === undefined || chain === '') return null;
  const want = String(chain);
  const names = Object.keys(CHAINS).filter((k) => /^[a-z][a-z0-9]{1,12}$/.test(k));
  return names.find((k) => String(CHAINS[k]) === want) || null;
}

/** The subject this run holds, or null when it holds nothing re-readable. */
export function subjectOf(watchSpec, request) {
  const kind = watchSpec && WATCH_SUBJECT_KINDS.includes(String(watchSpec.subject))
    ? String(watchSpec.subject) : null;
  if (!kind || !request) return null;
  if (kind === 'address') {
    const value = String(request.address || '').trim();
    if (!value) return null;
    const chain = request.chainId === null || request.chainId === undefined ? null : String(request.chainId);
    /* A chain we cannot name back is a chain we cannot re-read on purpose. */
    if (chain !== null && !chainNameFor(chain)) return null;
    return Object.freeze({ kind, value, chain });
  }
  const value = String(request.protocolQuery || '').trim();
  if (!value || !PROTOCOL_VALUE_RE.test(value)) return null;
  return Object.freeze({ kind, value, chain: null });
}

/** The sentence a stored subject becomes. Null means it cannot be re-read. */
export function subjectToMessage(subject, locale = 'fa') {
  if (!subject || typeof subject !== 'object') return null;
  const fa = String(locale || 'fa') === 'fa';
  const value = String(subject.value || '').trim();
  if (!value) return null;
  const kind = String(subject.kind || '');
  if (kind === 'address') {
    const chainName = chainNameFor(subject.chain);
    if (subject.chain != null && subject.chain !== '' && !chainName) return null;
    if (chainName) return fa ? `بررسی آدرس ${value} روی ${chainName}` : `check address ${value} on ${chainName}`;
    return fa ? `بررسی آدرس ${value}` : `check address ${value}`;
  }
  if (kind === 'protocol') {
    if (!PROTOCOL_VALUE_RE.test(value)) return null;
    return fa ? `پروتکل ${value}` : `protocol ${value}`;
  }
  return null;
}

/** Did the subject survive the trip back through the parser, exactly? */
export function subjectRoundTrips(subject, request) {
  if (!subject || !request) return false;
  if (String(subject.kind) === 'address') {
    return String(request.address || '') === String(subject.value)
      && String(request.chainId ?? '') === String(subject.chain ?? '');
  }
  if (String(subject.kind) === 'protocol') {
    return String(request.protocolQuery || '').trim().toLowerCase() === String(subject.value).trim().toLowerCase();
  }
  return false;
}

function csv(values) {
  return values.map((v) => String(v).replace(/[,|]/g, ' ')).join(' | ');
}

/* ────────────────────────────────── agents ─────────────────────────────── */

const aiTradingAnalyst = {
  slug: 'ai-trading-analyst',
  name: 'AI Trading Analyst',
  nameFa: 'تحلیل‌گر معامله',
  summary: 'Reads trend, momentum, volatility and support/resistance from live candles. Describes the market, never places an order.',
  summaryFa: 'روند، مومنتوم، نوسان و سطوح حمایت/مقاومت را از کندل‌های واقعی می‌خواند؛ بازار را توصیف می‌کند و هیچ سفارشی نمی‌گذارد.',
  category: 'trading',
  capabilities: ['price-action', 'trend', 'momentum', 'volatility', 'levels'],
  examples: ['Analyse ETH on the daily timeframe', 'BTC trend and volatility'],
  examplesFa: ['ETH را در تایم‌فریم روزانه تحلیل کن', 'روند و نوسان BTC'],
  inputHint: null,
  inputHintFa: null,
  dataSources: ['CoinGecko', COINBASE_SOURCE],
  async run({ request, data, fa, at }) {
    const resolved = await resolveCoin(data, request);
    if (!resolved.ok) {
      return needInput(fa, {
        title: this.name,
        need: fa
          ? 'نماد یا شناسهٔ کوین را بنویسید تا قیمت و تاریخچهٔ واقعی خوانده شود (مثلاً «ETH» یا «bitcoin»).'
          : 'Name a coin symbol or id so the agent can read real prices and history (e.g. “ETH” or “bitcoin”).',
        examples: fa ? this.examplesFa : this.examples
      });
    }
    const coin = resolved.coin;
    const [detail, candles] = await Promise.all([
      withDeadline(data.coinDetail(coin.id, { allowCoinbaseFallback: true })),
      withDeadline(data.candles(coin.id, 180, { allowCoinbaseFallback: true }))
    ]);
    const closes = candles.ok ? closesFromCandles(candles.value) : [];
    const marketReads = [...marketEvidence(detail, 'quote'), ...marketEvidence(candles, 'daily_closes')];
    const quoteRead = marketReads.find(row => row.kind === 'quote' && row.status === 'live');
    const candleRead = marketReads.find(row => row.kind === 'daily_closes' && row.status === 'live');
    if (!quoteRead && !closes.length) {
      return {
        title: this.name,
        text: [
          `## ${fa ? 'داده‌ای خوانده نشد' : 'No data was read'}`,
          fa ? 'خواندن قیمت و تاریخچه از منابع مجاز ناموفق بود. عددی ساخته نمی‌شود.' : 'Price and history reads from the approved sources failed. No number is invented.',
          '',
          ...marketFailureLines(marketReads, fa),
          footer(fa, marketReads.map(row => [row.source, row.status]), at)
        ].join('\n'),
        citations: [], marketReads,
        dataStatus: 'unavailable'
      };
    }
    const d = detail.ok ? detail.value || {} : {};
    const last = closes[closes.length - 1] ?? (isFiniteNum(d.price) ? d.price : null);
    const f20 = sma(closes, 20);
    const f50 = sma(closes, 50);
    const r = rsi(closes, 14);
    const vol = volatility(closes.slice(-60));
    const dd = maxDrawdown(closes.slice(-90));
    const win = closes.slice(-30);
    const high30 = win.length ? Math.max(...win) : null;
    const low30 = win.length ? Math.min(...win) : null;
    const trend = (() => {
      if (closes.length < 60 || f20.at(-1) == null || f50.at(-1) == null) return 'UNKNOWN';
      if (last > f50.at(-1) && f20.at(-1) > f50.at(-1)) return fa ? 'صعودی' : 'UPTREND';
      if (last < f50.at(-1) && f20.at(-1) < f50.at(-1)) return fa ? 'نزولی' : 'DOWNTREND';
      return fa ? 'خنثی / بدون روند' : 'RANGE';
    })();
    const momentum = r == null ? 'UNKNOWN' : r > 70 ? (fa ? 'اشباع خرید' : 'OVERBOUGHT') : r < 30 ? (fa ? 'اشباع فروش' : 'OVERSOLD') : (fa ? 'میانه' : 'NEUTRAL');

    const lines = [
      `# ${coin.symbol} · ${coin.name}`,
      '',
      `## ${fa ? 'تصویر لحظه‌ای' : 'Snapshot'}`,
      `- ${fa ? 'قیمت' : 'Price'}: ${usd(quoteRead ? d.price : null)}`,
      `- ${fa ? 'تغییر ۲۴ ساعت' : '24h change'}: ${pct(d.change24h)}`,
      `- ${fa ? 'تغییر ۷ روز' : '7d change'}: ${pct(d.change7d)}`,
      `- ${fa ? 'ارزش بازار' : 'Market cap'}: ${usd(d.mcap)}`,
      `- ${fa ? 'حجم ۲۴ ساعت' : '24h volume'}: ${usd(d.volume)}`,
      `- ${fa ? 'رتبه' : 'Rank'}: ${d.rank ? `#${d.rank}` : '—'}`,
      '',
      `## ${fa ? 'روند و مومنتوم' : 'Trend and momentum'}`,
      `- ${fa ? 'روند (SMA20/SMA50 روزانه)' : 'Trend (daily SMA20/SMA50)'}: ${trend}`,
      `- SMA20: ${usd(f20.at(-1))} · SMA50: ${usd(f50.at(-1))}`,
      `- RSI14: ${num(r, 1)} (${momentum})`,
      `- ${fa ? 'بازدهی ۳۰ روز (از کندل‌ها)' : '30-day return (candles)'}: ${pct(changeOver(closes, 30))}`,
      `- ${fa ? 'بازدهی ۹۰ روز (از کندل‌ها)' : '90-day return (candles)'}: ${pct(changeOver(closes, 90))}`,
      '',
      `## ${fa ? 'نوسان و ریسک' : 'Volatility and risk'}`,
      `- ${fa ? 'نوسان سالانه‌شده (۶۰ کندل آخر)' : 'Annualised volatility (last 60 bars)'}: ${pct(vol)}`,
      `- ${fa ? 'بیشترین افت از سقف (۹۰ روز)' : 'Max drawdown (90 bars)'}: ${pct(dd)}`,
      `- ${fa ? 'فاصله از سقف تاریخی' : 'Below all-time high'}: ${pct(d.athChange)}`,
      '',
      `## ${fa ? 'سطوح قابل مشاهده' : 'Observable levels'}`,
      `- ${fa ? 'سقف/کف ۳۰ روز' : '30-bar high / low'}: ${usd(high30)} / ${usd(low30)}`,
      `- ${fa ? 'سقف/کف ۲۴ ساعت' : '24h high / low'}: ${usd(d.high24h)} / ${usd(d.low24h)}`,
      '',
      `## ${fa ? 'چطور این را بخوانیم' : 'How to read this'}`,
      fa
        ? '- روند از میانگین‌های متحرک روزانه می‌آید؛ در بازار رِنج، سیگنال‌های میانگین پرنویز هستند.\n- RSI بالا یعنی قیمت در ۱۴ کندل اخیر بیشتر صعود کرده است، نه این‌که «باید بفروشد».\n- نوسان بالا یعنی اندازهٔ حرکت بزرگ است؛ دربارهٔ جهت چیزی نمی‌گوید.'
        : '- Trend comes from daily moving averages; in a range those averages are noisy.\n- A high RSI means the price rose over the last 14 bars, not that it “must fall”.\n- High volatility describes the size of moves, not their direction.',
      '',
      ...(quoteRead?.source === COINBASE_SOURCE || candleRead?.source === COINBASE_SOURCE
        ? [fa ? 'منبع جایگزین Coinbase Exchange یک بازار USD است؛ قیمت آن تجمیع کل بازار نیست و ارزش بازار/حجم جهانی از آن ساخته نمی‌شود.' : 'Coinbase Exchange is a single USD venue, not a global aggregate. Market cap and global volume are not inferred.'] : []),
      ...marketFailureLines(marketReads, fa),
      footer(fa, marketReads.map(row => [row.source, row.status]), at)
    ];
    return {
      title: `${coin.symbol} · ${this.name}`,
      text: lines.join('\n'),
      citations: marketCitations(coin.id, detail, candles),
      marketReads,
      dataStatus: quoteRead && closes.length ? 'live' : 'partial'
    };
  }
};

const smartMoneyTracker = {
  slug: 'smart-money-tracker',
  /* Watchable: see WATCH_SPECS for what may trigger and on which subject. */
  watch: WATCH_SPECS.flowRiskLevel,
  name: 'Smart Money Tracker',
  nameFa: 'ردیاب پول هوشمند',
  summary: 'Observed large-transfer flow, per-token accumulation and holder concentration — measured, not narrated.',
  summaryFa: 'جریان انتقال‌های بزرگ مشاهده‌شده، انباشت به تفکیک توکن و تمرکز هولدرها؛ اندازه‌گیری‌شده، نه روایت‌شده.',
  category: 'trading',
  capabilities: ['whale-flow', 'token-flow', 'holders', 'liquidity'],
  dataSources: [
    'DexScreener',
    'Blockscout',
    'Public EVM RPC / Etherscan-compatible explorer',
    'CoinGecko / CryptoCompare / Coinbase',
    'Solana public RPC'
  ],
  examples: ['Smart money flow for token 0x… on Base', 'Where is large-wallet flow going today?'],
  examplesFa: ['جریان پول هوشمند برای توکن 0x… روی Base', 'امروز جریان کیف‌پول‌های بزرگ کجاست؟'],
  async run({ request, data, fa, at }) {
    if (request.address) {
      const chainId = request.chainId && request.chainId !== 'solana' ? Number(request.chainId) : (request.solanaAddress ? 'solana' : 1);
      const intel = await withDeadline(data.tokenIntel(request.address, chainId));
      if (!intel.ok || !intel.value) {
        return {
          title: this.name,
          text: [
            `## ${fa ? 'داده‌ای خوانده نشد' : 'No data was read'}`,
            fa ? 'منبع دادهٔ آن‌چین برای این توکن پاسخ نداد. عددی ساخته نمی‌شود.' : 'The on-chain source did not answer for this token. No number is invented.',
            '',
            footer(fa, [['DEX / holders', intel.code || 'unavailable']], at)
          ].join('\n'),
          citations: [], dataStatus: 'unavailable'
        };
      }
      const v = intel.value;
      const holders = v.holders || {};
      const lines = [
        `# ${v.symbol || 'Token'} ${fa ? 'روی' : 'on'} ${CHAIN_LABELS[chainId] || chainId}`,
        '',
        `## ${fa ? 'بازار و جریان' : 'Market and flow'}`,
        `- ${fa ? 'قیمت' : 'Price'}: ${usd(v.priceUsd)}`,
        `- ${fa ? 'نقدینگی' : 'Liquidity'}: ${usd(v.liquidityUsd)}`,
        `- ${fa ? 'حجم ۲۴ ساعت' : '24h volume'}: ${usd(v.volume?.h24)}`,
        `- ${fa ? 'خرید / فروش ۲۴ ساعت' : 'Buys / sells 24h'}: ${int(v.txns?.buys24)} / ${int(v.txns?.sells24)}`,
        `- ${fa ? 'جریان خالص برآوردی' : 'Estimated net flow'}: ${usd(v.netFlowUsd)}`,
        `- ${fa ? 'سن بازار' : 'Market age'}: ${days(v.ageMs)}`,
        '',
        `## ${fa ? 'تمرکز و هولدرها' : 'Concentration and holders'}`,
        `- ${fa ? 'تعداد هولدر' : 'Holders'}: ${int(holders.total)}`,
        `- Top-10: ${holders.top10Share != null ? `${num(holders.top10Share, 1)}%` : '—'} (${holders.whaleConcentration || 'UNKNOWN'})`,
        `- ${fa ? 'سهم صرافی‌ها' : 'Exchange-held share'}: ${holders.exchangeSupplyPct != null ? `${num(holders.exchangeSupplyPct, 1)}%` : '—'}`,
        `- ${fa ? 'سیگنال انباشت' : 'Accumulation signal'}: ${v.accumulation?.detected ? `${v.accumulation.confidence}%` : '—'}`,
        `- ${fa ? 'سیگنال توزیع' : 'Distribution signal'}: ${v.distribution?.detected ? `${v.distribution.confidence}%` : '—'}`,
        `- ${fa ? 'ریسک نقدینگی/تمرکز' : 'Liquidity/concentration risk'}: ${v.risk || 'UNKNOWN'}`,
        '',
        `## ${fa ? 'محدودیت' : 'Limits'}`,
        fa
          ? '- این اعداد از انتقال‌های بزرگ مشاهده‌شده و دفتر هولدرها می‌آیند، نه از تاریخ کامل زنجیره. «مشاهده‌نشده» با «صفر» یکی نیست.\n- کیف‌پول‌های برچسب‌نخورده صرافی یا نهنگ حساب نمی‌شوند.'
          : '- These numbers come from observed large transfers and the holder ledger, not from full chain history. “Not observed” is not “zero”.\n- Unlabelled wallets are never counted as an exchange or a whale.',
        '',
        footer(fa, [['DEX pairs', v.dataStatus === 'live' ? 'live' : v.dataStatus || 'unavailable'], [fa ? 'هولدرها' : 'Holders', holders.dataStatus || 'unavailable']], at)
      ];
      /* `earlyRisk` in server/smartMoney/moneyFlow.js returns HIGH/MEDIUM/LOW
         from liquidity depth and market age. The verdict quotes that scale as a
         code instead of re-deriving a level from the sentence that renders it. */
      const flowLevel = String(v.risk || '').toUpperCase();
      const flowStatus = v.dataStatus || 'live';
      const netFlow = Number(v.netFlowUsd);
      return {
        title: `${v.symbol || 'Token'} · ${this.name}`,
        text: lines.join('\n'),
        citations: chainId === 'solana' ? [] : [`https://dexscreener.com/`],
        dataStatus: flowStatus,
        verdict: verdictOf(
          flowLevel === 'HIGH' ? 'danger' : flowLevel === 'MEDIUM' ? 'warn' : flowLevel === 'LOW' ? 'clear' : 'unknown',
          `${flowLevel || 'unknown'}|acc:${v.accumulation?.detected ? 1 : 0}|dist:${v.distribution?.detected ? 1 : 0}`,
          {
            metric: Number.isFinite(netFlow) ? netFlow : null,
            unit: 'usd',
            complete: flowStatus === 'live',
            noteFa: 'این اعداد از انتقال‌های بزرگِ مشاهده‌شده می‌آیند، نه از تاریخِ کاملِ زنجیره؛ «مشاهده‌نشده» با «صفر» یکی نیست.',
            noteEn: 'These numbers come from observed large transfers, not full chain history; “not observed” is not “zero”.'
          }
        )
      };
    }

    const overview = await withDeadline(data.smartMoneyOverview('24h', { timeoutMs: 8_000 }), { ms: 8_500 });
    if (!overview.ok || !overview.value) {
      return needInput(fa, {
        title: this.name,
        need: fa
          ? 'برای تحلیل دقیق، آدرس توکن را بدهید (مثلاً «0x… روی Base»). نمای کلی جریان هم در این لحظه خوانده نشد.'
          : 'For a precise read, give a token address (e.g. “0x… on Base”). The overall flow ledger did not answer either right now.',
        examples: fa ? this.examplesFa : this.examples
      });
    }
    const v = overview.value;
    const metrics = v.metrics || {};
    const activity = Array.isArray(v.tokenActivity) ? v.tokenActivity.slice(0, 6) : [];
    const lines = [
      `# ${fa ? 'جریان پول هوشمند · ۲۴ ساعت' : 'Smart money flow · 24h'}`,
      '',
      `- ${fa ? 'وضعیت داده' : 'Data status'}: ${v.dataStatus || 'unknown'}${v.partial ? (fa ? ' (جزئی)' : ' (partial)') : ''}`,
      `- ${fa ? 'رویدادهای در پنجره' : 'Events in window'}: ${int(v.coverage?.inWindow)} · ${fa ? 'پوشش' : 'coverage'} ${v.coverage?.windowCoverage != null ? `${Math.round(v.coverage.windowCoverage * 100)}%` : '—'}`,
      `- ${fa ? 'انباشت' : 'Accumulation'}: ${usd(metrics.accumulation?.valueUsd)} (${pct(metrics.accumulation?.changePct)})`,
      `- ${fa ? 'توزیع' : 'Distribution'}: ${usd(metrics.distribution?.valueUsd)} (${pct(metrics.distribution?.changePct)})`,
      `- ${fa ? 'خروج خالص از صرافی‌ها' : 'Net exchange flow'}: ${usd(metrics.netFlow?.valueUsd ?? metrics.netFlow)}`,
      '',
      `## ${fa ? 'توکن‌های با بیشترین جریان' : 'Tokens with the largest flow'}`
    ];
    if (!activity.length) {
      lines.push(fa ? '- در این پنجره جریان برچسب‌خوردهٔ قابل‌گزارشی ثبت نشده است.' : '- No labelled flow worth reporting was recorded in this window.');
    } else {
      for (const row of activity) {
        lines.push(`- ${row.symbol || row.name || '—'} (${row.chainShort || CHAIN_LABELS[row.chainId] || '—'}): ${row.signal} · ${fa ? 'خالص' : 'net'} ${usd(row.netUsd)} · ${fa ? 'رویداد' : 'events'} ${int(row.events)}`);
      }
    }
    lines.push(
      '',
      `## ${fa ? 'محدودیت' : 'Limits'}`,
      fa
        ? '- این موتور فقط آنچه را در زمان اجرای اسکنر مشاهده شده اندازه می‌گیرد؛ تاریخ کامل زنجیره نیست.\n- اگر پوشش پنجره کمتر از ۱۰۰٪ باشد، مقایسه‌ها با پنجرهٔ قبل نمایش داده نمی‌شوند.'
        : '- This engine measures what the scanner observed while it was running, not full chain history.\n- When window coverage is below 100%, period-over-period comparisons are withheld.',
      '',
      footer(fa, [['Smart-money stream', v.streamStatus || v.dataStatus || 'unavailable']], at)
    );
    return {
      title: this.name,
      text: lines.join('\n'),
      citations: [],
      dataStatus: v.dataStatus || 'partial'
    };
  }
};

const tokenResearchAgent = {
  slug: 'token-research-agent',
  name: 'Token Research Agent',
  nameFa: 'پژوهشگر توکن',
  summary: 'Builds a token brief from market identity, 90-day performance, protocol TVL and contract risk when an address is given.',
  summaryFa: 'خلاصهٔ یک توکن را از هویت بازار، عملکرد ۹۰ روز، TVL پروتکل و ریسک قرارداد (اگر آدرس داده شود) می‌سازد.',
  category: 'research',
  capabilities: ['fundamentals', 'market-data', 'protocol-tvl', 'contract-risk'],
  dataSources: ['CoinGecko', COINBASE_SOURCE, 'DefiLlama', 'GoPlus'],
  examples: ['Research UNI', 'Research 0x… on Arbitrum'],
  examplesFa: ['دربارهٔ UNI تحقیق کن', 'دربارهٔ 0x… روی Arbitrum تحقیق کن'],
  async run({ request, data, fa, at }) {
    const resolved = await resolveCoin(data, request);
    const [detail, candles, protocols] = await Promise.all([
      resolved.ok ? withDeadline(data.coinDetail(resolved.coin.id, { allowCoinbaseFallback: true })) : Promise.resolve({ ok: false, code: 'COIN_NOT_RESOLVED' }),
      resolved.ok ? withDeadline(data.candles(resolved.coin.id, 90, { allowCoinbaseFallback: true })) : Promise.resolve({ ok: false, code: 'COIN_NOT_RESOLVED' }),
      withDeadline(data.protocols(), { ms: 9_000 })
    ]);
    if (!resolved.ok) {
      return needInput(fa, {
        title: this.name,
        need: fa ? 'نماد، نام یا آدرس قرارداد توکن را بدهید تا دادهٔ واقعی خوانده شود.' : 'Give a token symbol, name or contract address so real data can be read.',
        examples: fa ? this.examplesFa : this.examples
      });
    }
    const coin = resolved.coin;
    const d = detail.ok ? detail.value || {} : {};
    const closes = candles.ok ? closesFromCandles(candles.value) : [];
    const marketReads = [...marketEvidence(detail, 'quote'), ...marketEvidence(candles, 'daily_closes')];
    let protocol = null;
    if (protocols.ok && Array.isArray(protocols.value)) {
      const matches = protocols.value
        .filter((p) => String(p.symbol || '').toUpperCase() === coin.symbol || String(p.name || '').toLowerCase() === String(coin.name || '').toLowerCase())
        .sort((a, b) => (b.tvl || 0) - (a.tvl || 0));
      protocol = matches[0] || null;
    }
    let risk = null;
    if (request.evmAddress && GOPLUS_CHAINS.has(Number(request.chainId) || 1)) {
      const chainId = Number(request.chainId) || 1;
      const out = await withDeadline(data.tokenRisk(chainId, request.evmAddress));
      risk = out.ok ? out.value?.report || null : null;
    }
    const lines = [
      `# ${coin.symbol} · ${coin.name}`,
      '',
      `## ${fa ? 'هویت بازار' : 'Market identity'}`,
      `- ${fa ? 'قیمت' : 'Price'}: ${usd(d.price)}`,
      `- ${fa ? 'ارزش بازار' : 'Market cap'}: ${usd(d.mcap)}`,
      `- ${fa ? 'حجم ۲۴ ساعت' : '24h volume'}: ${usd(d.volume)}`,
      `- ${fa ? 'تغییر ۲۴ ساعت / ۷ روز' : '24h / 7d change'}: ${pct(d.change24h)} / ${pct(d.change7d)}`,
      `- ${fa ? 'رتبه' : 'Rank'}: ${d.rank ? `#${d.rank}` : '—'} · ${fa ? 'عرضهٔ در گردش' : 'Circulating supply'}: ${int(d.supply)}`,
      `- ${fa ? 'فاصله از ATH' : 'Below ATH'}: ${pct(d.athChange)}`,
      '',
      `## ${fa ? 'عملکرد ۹۰ روز (کندل‌ها)' : '90-day performance (candles)'}`,
      `- ${fa ? 'بازدهی' : 'Return'}: ${pct(changeOver(closes, 90))}`,
      `- ${fa ? 'بیشترین افت از سقف' : 'Max drawdown'}: ${pct(maxDrawdown(closes))}`,
      `- ${fa ? 'تعداد کندل' : 'Bars'}: ${closes.length || '—'}`,
      '',
      `## ${fa ? 'فاندامنتال پروتکل' : 'Protocol fundamentals'}`
    ];
    if (protocol) {
      lines.push(
        `- ${protocol.name} · ${protocol.category || '—'} · ${usd(protocol.tvl)} TVL`,
        `- ${fa ? 'تغییر TVL ۲۴ ساعت / ۷ روز' : 'TVL 1d / 7d change'}: ${pct(protocol.change_1d)} / ${pct(protocol.change_7d)}`,
        `- ${fa ? 'زنجیره‌ها' : 'Chains'}: ${(protocol.chains || []).slice(0, 6).join(', ') || '—'}`,
        `- ${fa ? 'بازبینی امنیتی ثبت‌شده' : 'Recorded audits'}: ${protocol.audits ? String(protocol.audits).slice(0, 120) : (fa ? 'ثبت نشده' : 'none recorded')}`
      );
    } else {
      lines.push(fa ? '- این توکن با هیچ پروتکل DefiLlama هم‌نامی قطعی نداشت؛ TVL ادعا نمی‌شود.' : '- No unambiguous DefiLlama protocol match; no TVL is claimed.');
    }
    if (risk) {
      lines.push(
        '',
        `## ${fa ? 'ریسک قرارداد (GoPlus)' : 'Contract risk (GoPlus)'}`,
        `- Honeypot: ${yesNo(risk.honeypot)} · ${fa ? 'قابل‌خرید/فروش' : 'Can buy/sell'}: ${yesNo(!risk.cannotBuy)} / ${yesNo(!risk.cannotSell)}`,
        `- ${fa ? 'مالیات خرید/فروش' : 'Buy/sell tax'}: ${num(risk.buyTax, 1)}% / ${num(risk.sellTax, 1)}%`,
        `- Mintable: ${yesNo(risk.mintable)} · Proxy: ${yesNo(risk.proxy)} · Blacklist: ${yesNo(risk.blacklist)}`,
        `- Top-10: ${risk.top10Share != null ? `${num(risk.top10Share * 100, 1)}%` : '—'}`
      );
    }
    lines.push(
      '',
      `## ${fa ? 'چیزی که این داده ندارد' : 'What this data does not contain'}`,
      fa
        ? '- جدول وستینگ/آنلاک، ترکیب تیم و کیفیت توکنومیک در این منابع نیست. آن‌ها را از مستندات رسمی پروژه بخوانید.'
        : '- Vesting/unlock schedules, team composition and tokenomics quality are not in these sources. Read them from the project’s own documentation.',
      '',
      ...marketFailureLines(marketReads, fa),
      ...(marketReads.some(row => row.source === COINBASE_SOURCE && row.status === 'live')
        ? [fa ? 'قیمت Coinbase Exchange مربوط به یک بازار USD است؛ ارزش بازار و حجم جهانی از آن ساخته نمی‌شود.' : 'Coinbase Exchange prices are from a single USD venue; global market cap/volume are not inferred.'] : []),
      footer(fa, [
        ...marketReads.map(row => [row.source, row.status]),
        ['DefiLlama', protocols.ok ? 'live' : 'unavailable'],
        ['GoPlus', risk ? 'live' : request.evmAddress ? 'unavailable' : 'not requested']
      ], at)
    );
    return {
      title: `${coin.symbol} · ${this.name}`,
      text: lines.join('\n'),
      citations: [
        ...marketCitations(coin.id, detail, candles),
        ...(protocol?.url ? [protocol.url] : [])
      ],
      marketReads,
      dataStatus: marketReads.every(row => row.status === 'live') ? 'live' : marketReads.some(row => row.status === 'live') || protocol || risk ? 'partial' : 'unavailable'
    };
  }
};

const strategyBacktestingAgent = {
  slug: 'strategy-backtesting-agent',
  name: 'Strategy Backtesting Agent',
  nameFa: 'ایجنت بک‌تست استراتژی',
  summary: 'Runs a real SMA-crossover or weekly-DCA backtest on daily candles, with fees and honest assumptions.',
  summaryFa: 'یک بک‌تست واقعی کراس SMA یا DCA هفتگی را روی کندل‌های روزانه با کارمزد و فرض‌های شفاف اجرا می‌کند.',
  category: 'trading',
  capabilities: ['backtest', 'sma', 'dca', 'risk-metrics'],
  dataSources: ['CoinGecko daily candles', COINBASE_SOURCE],
  examples: ['Backtest SMA 20/50 on BTC', 'DCA weekly on ETH for a year'],
  examplesFa: ['بک‌تست SMA 20/50 روی BTC', 'DCA هفتگی روی ETH برای یک سال'],
  async run({ request, data, fa, at }) {
    const deadlineAt = Date.now() + BACKTEST_DEADLINE_MS;
    const resolvedRead = await withDeadline(resolveCoin(data, request), {
      ms: BACKTEST_DEADLINE_MS,
      code: 'BACKTEST_TIMEOUT'
    });
    if (!resolvedRead.ok) {
      return {
        title: this.name,
        text: [`## ${fa ? 'مهلت خواندن داده تمام شد' : 'Backtest data deadline reached'}`,
          fa ? 'خواندن نماد یا تاریخچه در مهلت ۲۵ ثانیه‌ای کامل نشد؛ نتیجه‌ای ساخته نمی‌شود.' : 'Symbol resolution did not finish within the 25-second outer budget; no result was invented.',
          '', footer(fa, [['CoinGecko', resolvedRead.code || 'BACKTEST_TIMEOUT']], at)].join('\n'),
        citations: [], dataStatus: 'unavailable'
      };
    }
    const resolved = resolvedRead.value;
    if (!resolved?.ok) {
      return needInput(fa, {
        title: this.name,
        need: fa ? 'نماد کوین را بدهید (و اگر می‌خواهید بنویسید «DCA» برای خرید دوره‌ای).' : 'Give a coin symbol (add “DCA” if you want a recurring-buy test).',
        examples: fa ? this.examplesFa : this.examples
      });
    }
    const coin = resolved.coin;
    const remainingMs = Math.max(250, Math.min(14_000, deadlineAt - Date.now()));
    const candles = await withDeadline(data.candles(coin.id, 365, { timeoutMs: remainingMs, allowCoinbaseFallback: true }), {
      ms: remainingMs,
      code: 'BACKTEST_TIMEOUT'
    });
    const closes = candles.ok ? closesFromCandles(candles.value) : [];
    const marketReads = marketEvidence(candles, 'daily_closes');
    const candleSource = marketReads.find(row => row.status === 'live')?.source || 'unavailable';
    if (!candles.ok || closes.length < 70) {
      return {
        title: this.name,
        text: [
          `## ${fa ? 'تاریخچهٔ کافی خوانده نشد' : 'Not enough history was read'}`,
          fa ? `برای بک‌تست معتبر حداقل ۷۰ کندل روزانه لازم است؛ این بار ${closes.length} کندل رسید.` : `A valid backtest needs at least 70 daily bars; ${closes.length} arrived.`,
          '',
          ...marketFailureLines(marketReads, fa),
          footer(fa, [['Candles', candles.code || `${closes.length} bars`]], at)
        ].join('\n'),
        citations: [], marketReads, dataStatus: 'unavailable'
      };
    }
    const wantDca = /\bdca\b|خرید\s*دوره|پس‌انداز\s*دوره|خرید\s*هفتگی/i.test(request.text);
    const lines = [
      `# ${coin.symbol} · ${this.name}`,
      '',
      `## ${fa ? 'فرض‌ها' : 'Assumptions'}`,
      `- ${fa ? 'داده' : 'Data'}: ${closes.length} ${fa ? 'قیمت پایانی روزانه از' : 'daily closes from'} ${candleSource}`,
      `- ${fa ? 'کارمزد' : 'Fee'}: 0.10% ${fa ? 'در هر سمت (رفت و برگشت ۰٫۲٪)' : 'per side (0.20% round trip)'}`,
      fa ? '- اسلیپیج، هزینهٔ استقراض و فاندینگ مدل نشده‌اند؛ سود وام‌گرفته یا اهرم در این آزمون نیست.' : '- Slippage, borrow cost and funding are not modelled; there is no leverage or borrowed capital here.',
      fa ? '- سیگنال در بستن هر کندل خوانده و روی بازدهٔ کندل بعد اعمال می‌شود (بدون نگاه به آینده).' : '- The signal is read at each close and applied to the next bar’s return (no look-ahead).',
      ''
    ];
    if (wantDca) {
      const dca = backtestDca(closes, { everyBars: 7, feeBps: 10 });
      lines.push(
        `## ${fa ? 'نتیجهٔ DCA هفتگی' : 'Weekly DCA result'}`,
        `- ${fa ? 'تعداد خرید' : 'Buys'}: ${dca.buys} · ${fa ? 'سرمایه' : 'Invested'}: ${num(dca.invested, 0)} × ${fa ? 'واحد' : 'unit'}`,
        `- ${fa ? 'میانگین بهای خرید' : 'Average cost'}: ${usd(dca.averageCost)}`,
        `- ${fa ? 'قیمت پایانی' : 'Last price'}: ${usd(dca.lastPrice)}`,
        `- ${fa ? 'بازدهی' : 'Return'}: ${pct(dca.returnPct)}`,
        '',
        `## ${fa ? 'مقایسه با خرید یک‌باره' : 'Against a single lump sum'}`,
        `- ${fa ? 'بازدهی خرید یک‌باره در همان بازه' : 'Lump-sum return over the same window'}: ${pct((closes.at(-1) / closes[0] - 1) * 100)}`
      );
    } else {
      const bt = backtestSma(closes, { fast: 20, slow: 50, feeBps: 10 });
      if (!bt.ok) {
        lines.push(`## ${fa ? 'داده کافی نبود' : 'Not enough data'}`, `- ${bt.bars} ${fa ? 'کندل' : 'bars'}`);
      } else {
        lines.push(
          `## ${fa ? 'نتیجهٔ کراس SMA 20/50' : 'SMA 20/50 result'}`,
          `- ${fa ? 'بازدهی استراتژی' : 'Strategy return'}: ${pct(bt.strategyReturnPct, 2)}`,
          `- ${fa ? 'بازدهی خرید و نگه‌داری' : 'Buy-and-hold return'}: ${pct(bt.buyHoldReturnPct, 2)}`,
          `- ${fa ? 'بیشترین افت' : 'Max drawdown'}: ${pct(bt.maxDrawdownPct, 2)}`,
          `- ${fa ? 'تعداد معامله (رفت و برگشت)' : 'Trades (round trips)'}: ${bt.trades} · ${fa ? 'نرخ برد' : 'Win rate'}: ${isFiniteNum(bt.winRatePct) ? `${num(bt.winRatePct, 1)}%` : '—'}`,
          `- ${fa ? 'زمان حضور در بازار' : 'Time in market'}: ${isFiniteNum(bt.exposurePct) ? `${num(bt.exposurePct, 1)}%` : '—'} · Sharpe ${num(bt.sharpe, 2)}`
        );
      }
    }
    lines.push(
      '',
      `## ${fa ? 'این بک‌تست چه چیزی را ثابت نمی‌کند' : 'What this backtest does not prove'}`,
      fa
        ? '- عملکرد گذشته تضمین آینده نیست و یک پارامتر خوب روی یک دارایی، روی دارایی دیگر معمولاً خوب نیست.\n- نتیجه به بازهٔ داده حساس است؛ تغییر ۲۰/۵۰ به ۱۰/۳۰ می‌تواند نتیجه را کامل عوض کند.\n- هزینه‌های واقعی (اسلیپیج در بازار کم‌عمق، مالیات، کارمزد شبکه) بیشتر از ۰٫۱٪ هستند.'
        : '- Past performance does not guarantee future results, and a parameter that worked on one asset usually does not transfer.\n- Results are sensitive to the window; 10/30 instead of 20/50 can change the answer completely.\n- Real costs (slippage in thin markets, tax, network fees) are larger than 0.1%.',
      '',
      footer(fa, [[candleSource, 'live']], at)
    );
    return {
      title: `${coin.symbol} · ${this.name}`,
      text: lines.join('\n'),
      citations: marketCitations(coin.id, candles),
      marketReads,
      dataStatus: 'live'
    };
  }
};

const yieldOptimizer = {
  slug: 'yield-optimizer',
  name: 'Yield Optimizer',
  nameFa: 'بهینه‌ساز بازده',
  summary: 'Ranks safety-filtered DefiLlama pools by real yield quality — reward share, TVL and IL risk shown, not hidden.',
  summaryFa: 'استخرهای فیلترشدهٔ DefiLlama را بر اساس کیفیت بازده رتبه‌بندی می‌کند؛ سهم پاداش، TVL و ریسک IL پنهان نمی‌شود.',
  category: 'defi',
  capabilities: ['yield', 'apy', 'risk-band', 'stablecoin'],
  dataSources: ['DefiLlama yields', 'Kamino public API'],
  examples: ['Best stablecoin yields on Arbitrum', 'USDC yield opportunities'],
  examplesFa: ['بهترین بازده استیبل‌کوین روی Arbitrum', 'فرصت‌های بازده USDC'],
  async run({ request, data, fa, at }) {
    const out = await withDeadline(data.yields({ timeoutMs: 12_000 }), { ms: 12_000 });
    if (!out.ok || !out.value) {
      return {
        title: this.name,
        text: [`## ${fa ? 'دادهٔ بازده خوانده نشد' : 'Yield data was not read'}`,
          fa ? 'منبع DefiLlama پاسخ نداد. هیچ APY‌ای حدس زده نمی‌شود.' : 'The DefiLlama source did not answer. No APY is guessed.',
          '', footer(fa, [['DefiLlama yields', out.code || 'unavailable']], at)].join('\n'),
        citations: [], dataStatus: 'unavailable'
      };
    }
    const pools = Array.isArray(out.value.pools) ? out.value.pools : [];
    const wantsStable = /stable|استیبل|usdc|usdt|dai/i.test(request.text);
    const chainLabel = request.chains.length ? CHAIN_LABELS[request.chains[0]] : null;
    let rows = pools.slice();
    if (chainLabel) rows = rows.filter((p) => String(p.chain || '').toLowerCase() === String(chainLabel).toLowerCase());
    if (wantsStable) rows = rows.filter((p) => p.stablecoin === true);
    const wantedProject = request.protocolQuery
      || pools.map((p) => projectBase(p.project)).find((base) => mentions(request.text, base))
      || null;
    if (wantedProject) rows = rows.filter((p) => String(p.project || '').toLowerCase().includes(String(wantedProject).toLowerCase()));
    rows = rows.slice(0, 6);
    const lines = [
      `# ${this.name}`,
      '',
      fa
        ? `این فهرست از ${int(out.value.considered)} استخر خام DefiLlama ساخته شد و ${int(out.value.passed)} استخر از فیلترهای ایمنی عبور کردند. رتبه‌بندی بر اساس بازدهٔ واقعی، اندازه و ریسک است، نه بالاترین عدد APY.`
        : `Built from ${int(out.value.considered)} raw DefiLlama pools; ${int(out.value.passed)} passed the safety filter. Ranking weighs real yield, size and risk — not the highest APY.`,
      ''
    ];
    if (!rows.length) {
      lines.push(fa ? '## چیزی با این فیلتر پیدا نشد\nاستخر واجدشرطی در مجموعهٔ فیلترشده نبود؛ عدد جایگزین ساخته نمی‌شود.' : '## Nothing matched these filters\nNo eligible pool in the filtered set; no substitute number is produced.');
    } else {
      lines.push(`## ${fa ? 'فرصت‌های برگزیده' : 'Selected opportunities'}`);
      for (const p of rows) {
        lines.push(
          `- **${p.symbol}** · ${p.project} · ${p.chain} — APY ${num(p.apy, 1)}% (${fa ? 'پایه' : 'base'} ${num(p.apyBase, 1)}% / ${fa ? 'پاداش' : 'reward'} ${num(p.apyReward, 1)}%)`,
          `  TVL ${usd(p.tvlUsd)} · ${fa ? 'میانگین ۳۰ روز' : '30d mean'} ${num(p.apyMean30d, 1)}% · ${fa ? 'ریسک' : 'risk'} ${p.risk}${p.ilRisk ? ` · IL ${fa ? 'دارد' : 'yes'}` : ''}`,
          `  ${p.url}`
        );
      }
    }
    lines.push(
      '',
      `## ${fa ? 'قبل از تصمیم' : 'Before deciding'}`,
      fa
        ? '- سهم پاداش را نادیده نگیرید: اگر بیشتر APY از توکن پاداش باشد، با کاهش برنامه یا قیمت آن، بازده می‌تواند سریع پایین بیاید.\n- TVL کم یعنی خروج از استخر می‌تواند روی قیمت اثر بگذارد.\n- «فیلتر ایمنی» یعنی پروتکل‌های بزرگ و قدیمی و استخرهای با TVL حداقلی؛ ضمانت نیست. Aave و Curve هم حادثه داشته‌اند.'
        : '- Do not ignore the reward share: when most of the APY is paid in a reward token, a programme or price change can remove it quickly.\n- Low TVL means an exit can move the price.\n- The safety filter means large, old protocols and a minimum TVL; it is not a guarantee. Aave and Curve have both had incidents.',
      '',
      footer(fa, [['DefiLlama yields', 'live']], at)
    );
    return {
      title: this.name,
      text: lines.join('\n'),
      citations: rows.slice(0, 3).map((p) => p.url),
      dataStatus: 'live'
    };
  }
};

const liquidityPoolAnalyzer = {
  slug: 'liquidity-pool-analyzer',
  name: 'Liquidity Pool Analyzer',
  nameFa: 'تحلیل‌گر استخر نقدینگی',
  summary: 'Examines pool depth, APY quality, turnover and impermanent-loss exposure for a pair you name.',
  summaryFa: 'عمق استخر، کیفیت APY، گردش حجم و ریسک ضرر موقت را برای جفت‌ارز موردنظر بررسی می‌کند.',
  category: 'defi',
  capabilities: ['liquidity', 'apy-quality', 'turnover', 'impermanent-loss'],
  dataSources: ['DefiLlama yields', 'Kamino public API'],
  examples: ['Analyse the ETH/USDC pool', 'Deepest liquidity pools on Base'],
  examplesFa: ['استخر ETH/USDC را تحلیل کن', 'عمیق‌ترین استخرهای نقدینگی روی Base'],
  async run({ request, data, fa, at }) {
    const out = await withDeadline(data.yields({ timeoutMs: 12_000 }), { ms: 12_000 });
    if (!out.ok || !out.value) {
      return {
        title: this.name,
        text: [`## ${fa ? 'دادهٔ استخر خوانده نشد' : 'Pool data was not read'}`,
          fa ? 'منبع بازده پاسخ نداد؛ عددی ساخته نمی‌شود.' : 'The yield source did not answer; no number is invented.',
          '', footer(fa, [['DefiLlama yields', out.code || 'unavailable']], at)].join('\n'),
        citations: [], dataStatus: 'unavailable'
      };
    }
    const pools = Array.isArray(out.value.pools) ? out.value.pools : [];
    const chainLabel = request.chains.length ? CHAIN_LABELS[request.chains[0]] : null;
    let rows = pools.slice();
    if (chainLabel) rows = rows.filter((p) => String(p.chain || '').toLowerCase() === String(chainLabel).toLowerCase());
    if (request.pair) {
      const [a, b] = request.pair;
      rows = rows.filter((p) => {
        const s = String(p.symbol || '').toUpperCase();
        return s.includes(a.toUpperCase()) && s.includes(b.toUpperCase());
      });
    }
    const turnover = (p) => (p.tvlUsd > 0 && isFiniteNum(p.volumeUsd1d) ? p.volumeUsd1d / p.tvlUsd : null);
    rows = rows.filter((p) => isFiniteNum(p.tvlUsd) && p.tvlUsd > 0)
      .sort((a, b) => (turnover(b) ?? -1) - (turnover(a) ?? -1))
      .slice(0, 6);
    const lines = [`# ${this.name}`, ''];
    if (request.pair) {
      lines.push(fa ? `جست‌وجو برای جفت ${request.pair.join('/')}${chainLabel ? ` روی ${chainLabel}` : ''} در مجموعهٔ فیلترشده انجام شد.` : `Searched the filtered set for ${request.pair.join('/')}${chainLabel ? ` on ${chainLabel}` : ''}.`, '');
    }
    if (!rows.length) {
      lines.push(fa
        ? '## استخری پیدا نشد\nاین جفت در مجموعهٔ فیلترشدهٔ FBT نیست (استخرهای خارج از allow-list و TVL کم حذف شده‌اند). برای دیدن فهرست کلی، نام یک زنجیره یا توکن پایه را بدهید.'
        : '## No pool found\nThat pair is not in FBT’s filtered set (pools outside the allow-list and below the TVL floor are removed). Name a chain or a base token for the general list.');
    } else {
      for (const p of rows) {
        const t = turnover(p);
        lines.push(
          `## ${p.symbol} · ${p.project} · ${p.chain}`,
          `- TVL ${usd(p.tvlUsd)} · ${fa ? 'حجم ۲۴ ساعت' : '24h volume'} ${usd(p.volumeUsd1d)} · ${fa ? 'گردش' : 'turnover'} ${t != null ? `${num(t * 100, 0)}%` : '—'}`,
          `- APY ${num(p.apy, 1)}% (${num(p.apyBase, 1)}% ${fa ? 'پایه' : 'base'} + ${num(p.apyReward, 1)}% ${fa ? 'پاداش' : 'reward'}) · ${fa ? 'ریسک' : 'risk'} ${p.risk}`,
          `- ${fa ? 'ضرر موقت' : 'Impermanent loss'}: ${p.ilRisk ? (fa ? 'در معرض' : 'exposed') : (fa ? 'کم' : 'low')} · ${fa ? 'نوع مواجهه' : 'exposure'} ${p.exposure || '—'}`,
          `- ${p.url}`,
          ''
        );
      }
    }
    lines.push(
      `## ${fa ? 'نکتهٔ اجرایی' : 'Execution note'}`,
      fa
        ? '- گردش بالا یعنی کارمزد بیشتری تولید می‌شود، اما ورود و خروج پول زیاد هم می‌تواند نشانهٔ رفتار فرصت‌طلبانه باشد.\n- APY بالا با پاداش توکنی، در واقعیت به قیمت آن توکن وابسته است.'
        : '- High turnover means more fees, but also rapid money in and out that can be mercenary liquidity.\n- A high APY paid in a reward token is only worth that token’s price.',
      '',
      footer(fa, [['DefiLlama yields', 'live']], at)
    );
    return {
      title: this.name,
      text: lines.join('\n'),
      citations: rows.slice(0, 3).map((p) => p.url),
      dataStatus: 'live'
    };
  }
};

const lendingRiskAgent = {
  slug: 'lending-risk-agent',
  /* Watchable: see WATCH_SPECS for what may trigger and on which subject. */
  watch: WATCH_SPECS.supplyApy,
  name: 'Lending Risk Agent',
  nameFa: 'ایجنت ریسک وام‌دهی',
  summary: 'Compares lending supply rates on allow-listed protocols and adds protocol TVL and incident facts.',
  summaryFa: 'نرخ تأمین مالی پروتکل‌های تأییدشده را مقایسه می‌کند و TVL و سابقهٔ حادثهٔ پروتکل را کنار آن می‌گذارد.',
  category: 'defi',
  capabilities: ['lending', 'supply-apy', 'protocol-risk', 'incidents'],
  dataSources: ['DefiLlama yields', 'Kamino public API', 'DefiLlama hacks'],
  examples: ['Compare Aave and Compound USDC supply rates', 'Stablecoin lending on Base'],
  examplesFa: ['نرخ تأمین USDC در Aave و Compound را مقایسه کن', 'وام‌دهی استیبل‌کوین روی Base'],
  async run({ request, data, fa, at }) {
    const LENDING = new Set(['aave-v3', 'compound-v3', 'morpho-blue', 'venus-core-pool', 'spark', 'sparklend']);
    const [yieldsOut, incidentsOut] = await Promise.all([
      withDeadline(data.yields({ timeoutMs: 12_000 }), { ms: 12_000 }),
      withDeadline(data.incidents(), { ms: 9_000 })
    ]);
    if (!yieldsOut.ok || !yieldsOut.value) {
      return {
        title: this.name,
        text: [`## ${fa ? 'دادهٔ وام‌دهی خوانده نشد' : 'Lending data was not read'}`,
          fa ? 'منبع بازده پاسخ نداد؛ نرخی ساخته نمی‌شود.' : 'The yield source did not answer; no rate is invented.',
          '', footer(fa, [['DefiLlama yields', yieldsOut.code || 'unavailable']], at)].join('\n'),
        citations: [], dataStatus: 'unavailable'
      };
    }
    const pools = (yieldsOut.value.pools || []).filter((p) => LENDING.has(String(p.project || '')));
    const chainLabel = request.chains.length ? CHAIN_LABELS[request.chains[0]] : null;
    let rows = chainLabel ? pools.filter((p) => String(p.chain || '').toLowerCase() === String(chainLabel).toLowerCase()) : pools.slice();
    if (/stable|استیبل/i.test(request.text)) rows = rows.filter((p) => p.stablecoin === true);
    const wantedProject = request.protocolQuery
      || pools.map((p) => projectBase(p.project)).find((base) => mentions(request.text, base))
      || null;
    if (wantedProject) rows = rows.filter((p) => String(p.project || '').toLowerCase().includes(String(wantedProject).toLowerCase()));
    rows = rows.sort((a, b) => (b.apy || 0) - (a.apy || 0)).slice(0, 8);
    const incidents = incidentsOut.ok && Array.isArray(incidentsOut.value) ? incidentsOut.value : [];
    const lines = [
      `# ${this.name}`,
      '',
      fa
        ? 'نرخ‌های زیر APY تأمین (سپرده‌گذاری) از استخرهای وام‌دهی فیلترشده‌اند. نرخ استقراض و نرخ استفاده (utilization) در این فید نیست و ادعا نمی‌شود.'
        : 'Rates below are SUPPLY APYs from the filtered lending pools. Borrow rates and utilisation are not in this feed and are not claimed.',
      ''
    ];
    if (!rows.length) {
      lines.push(fa ? 'استخر وام‌دهی واجدشرطی با این فیلتر پیدا نشد.' : 'No eligible lending pool matched these filters.');
    } else {
      lines.push(`## ${fa ? 'نرخ تأمین' : 'Supply rates'}`);
      for (const p of rows) {
        const rewardShare = p.apy > 0 && p.apyReward != null ? (p.apyReward / p.apy) * 100 : null;
        lines.push(
          `- **${p.project} · ${p.symbol} · ${p.chain}** — APY ${num(p.apy, 2)}% (${fa ? 'پایه' : 'base'} ${num(p.apyBase, 2)}%${rewardShare != null ? `, ${fa ? 'سهم پاداش' : 'reward share'} ${num(rewardShare, 0)}%` : ''}) · TVL ${usd(p.tvlUsd)}`,
          `  ${p.url}`
        );
      }
    }
    if (wantedProject) {
      const q = String(wantedProject).toLowerCase();
      const matched = incidents.filter((i) => String(i.protocol || '').toLowerCase().includes(q)).slice(0, 5);
      lines.push('', `## ${fa ? 'سابقهٔ حادثه' : 'Incident history'}`);
      if (matched.length) {
        for (const i of matched) lines.push(`- ${i.dateLabel || '—'} · ${i.protocol} · ${usd(i.amountUsd)} · ${i.category || '—'}`);
      } else {
        lines.push(fa ? '- حادثه‌ای با این نام در فید ثبت نشده است؛ نبود رکورد یعنی «در این فید دیده نشده»، نه «امن است».' : '- No incident under that name is in the feed. Absence of a record means “not seen in this feed”, not “safe”.');
      }
    }
    lines.push(
      '',
      `## ${fa ? 'ریسک‌هایی که عدد ندارند' : 'Risks that have no number here'}`,
      fa
        ? '- نرخ استفادهٔ بالا و وثیقهٔ کم‌عمق می‌تواند باعث صف برداشت یا لیکوییدیشن شود؛ در داشبورد پروتکل بررسی کنید.\n- نرخ متغیر است و APY امروز تضمین فردا نیست.\n- سپرده‌گذاری، وام‌دهی و وثیقه‌گذاری می‌تواند کل اصل را از دست بدهد.'
        : '- High utilisation and thin collateral can cause withdrawal queues or liquidations; check the protocol dashboard.\n- Rates are variable; today’s APY is not tomorrow’s.\n- Supplying, borrowing and collateralising can lose the entire principal.',
      '',
      footer(fa, [
        ['DefiLlama yields', 'live'],
        ['DefiLlama hacks', incidentsOut.ok ? `${incidents.length} records` : 'unavailable']
      ], at)
    );
    const bestPool = rows[0] || null;
    const bestApy = Number(bestPool?.apy);
    return {
      title: this.name,
      text: lines.join('\n'),
      citations: rows.slice(0, 3).map((p) => p.url),
      dataStatus: 'live',
      /* A rate is a number, not a judgement, so the level is 'info' and the
         card must not borrow the colour of a safety verdict. What is worth
         announcing is a MOVE, and the owner's threshold decides how big one has
         to be — which is why this spec's `fires` is 'metric', not 'key'. */
      verdict: verdictOf(
        bestPool ? 'info' : 'unknown',
        bestPool ? `${bestPool.project}|${bestPool.symbol}|${bestPool.chain}` : 'no-pool',
        {
          metric: Number.isFinite(bestApy) ? bestApy : null,
          unit: '%',
          complete: yieldsOut.ok === true && rows.length > 0,
          noteFa: 'APY یک عددِ گذشته‌نگر است و نرخ متغیر است؛ وعدهٔ فردا نیست.',
          noteEn: 'APY is backward-looking and the rate is variable; it is not a promise about tomorrow.'
        }
      )
    };
  }
};

const crossChainSwapAssistant = {
  slug: 'cross-chain-swap-assistant',
  name: 'Cross-chain Swap Assistant',
  nameFa: 'دستیار سواپ بین‌زنجیره‌ای',
  summary: 'Turns a chat request into an in-app swap draft. No route or quote is requested until the user opens Bridge/Swap and approves LI.FI data sharing.',
  summaryFa: 'درخواست چت را به پیش‌نویس سواپ درون‌برنامه‌ای تبدیل می‌کند. تا وقتی کاربر Bridge/Swap را باز نکند و ارسال داده به LI.FI را نپذیرد، هیچ مسیری یا قیمتی درخواست نمی‌شود.',
  category: 'defi',
  capabilities: ['bridge-intent', 'route', 'fees', 'duration'],
  dataSources: [],
  examples: ['Swap 100 USDC from Arbitrum to Base', 'Route 1 ETH from Ethereum to Arbitrum'],
  examplesFa: ['۱۰۰ USDC را از Arbitrum به Base سواپ کن', '۱ ETH را از Ethereum به Arbitrum مسیریابی کن'],
  async run({ request, fa }) {
    const fromChain = request.chains[0] || null;
    const toChain = request.chains[1] || null;
    const toMatch = request.text.match(/\bto\s+\$?([A-Za-z][A-Za-z0-9]{1,9})\b/i)?.[1] || null;
    /* A chain after "to" is the destination chain; otherwise it can be the
       destination token. If omitted, keep the same symbol as a draft. */
    const explicitToToken = toMatch && !CHAINS[String(toMatch).toLowerCase()] && !/^(the|a|an)$/i.test(toMatch)
      ? String(toMatch).toUpperCase()
      : null;
    const toToken = explicitToToken || request.amountToken;
    if (!request.amount || !request.amountToken || !fromChain || !toChain) {
      return needInput(fa, {
        title: this.name,
        need: fa
          ? 'برای ساخت پیش‌نویس به مقدار، دارایی، زنجیرهٔ مبدأ و مقصد نیاز است — مثلاً «۱۰۰ USDC از Arbitrum به Base». هنوز هیچ قیمتی درخواست نمی‌شود.'
          : 'A draft needs an amount, asset, source chain and destination chain — e.g. “100 USDC from Arbitrum to Base”. No quote is requested yet.',
        examples: fa ? this.examplesFa : this.examples
      });
    }
    if (String(fromChain) === String(toChain)) {
      return needInput(fa, {
        title: this.name,
        need: fa ? 'مبدأ و مقصد یکسان است؛ برای سواپ درون‌زنجیره‌ای از بخش Swap خود FBT استفاده کنید.' : 'Source and destination are the same chain; use FBT’s Swap for an in-chain trade.',
        examples: fa ? this.examplesFa : this.examples
      });
    }

    const amount = request.amountText || String(request.amount);
    const chatAction = {
      type: 'cross_chain_swap',
      fromChain,
      toChain,
      fromToken: request.amountToken,
      toToken,
      amount,
      assumedDestinationToken: !explicitToToken
    };
    return {
      title: this.name,
      text: [
        `## ${fa ? 'پیش‌نویس سواپ' : 'Swap draft'}`,
        `- ${amount} ${request.amountToken} · ${CHAIN_LABELS[fromChain] || fromChain} → ${CHAIN_LABELS[toChain] || toChain}`,
        `- ${fa ? 'دارایی مقصد' : 'Destination asset'}: ${toToken}${explicitToToken ? '' : (fa ? ' (همان دارایی مبدأ، فقط برای پیش‌نویس)' : ' (same as source, draft only)')}`,
        '',
        fa
          ? 'هنوز هیچ درخواستی به LI.FI ارسال نشده است. برای ادامه، Bridge/Swap را باز کنید؛ پیش از دریافت قیمت، زنجیره، توکن، مقدار و در صورت اتصال، آدرس عمومی لازم برای مسیر نمایش داده می‌شود و رضایت جداگانه می‌گیرد.'
          : 'Nothing has been sent to LI.FI. Open Bridge/Swap to continue; before a quote, it will disclose the chain, token, amount and any public address needed for routing, then ask for separate approval.',
        '',
        fa ? 'هیچ تراکنشی ساخته، امضا یا ارسال نشده است.' : 'No transaction was built, signed or sent.'
      ].join('\n'),
      citations: [],
      dataStatus: 'intent',
      chatAction
    };
  }
};

const tokenRiskScanner = {
  slug: 'token-risk-scanner',
  /* Watchable: see WATCH_SPECS for what may trigger and on which subject. */
  watch: WATCH_SPECS.contractRiskFlags,
  name: 'Token Risk Scanner',
  nameFa: 'اسکنر ریسک توکن',
  summary: 'Checks honeypot, taxes, mintability, proxy, holder concentration and liquidity for a contract — with UNKNOWN kept as UNKNOWN.',
  summaryFa: 'هانی‌پات، مالیات، قابلیت ضرب، پروکسی، تمرکز هولدر و نقدینگی یک قرارداد را بررسی می‌کند — و «نامشخص» را نامشخص نگه می‌دارد.',
  category: 'security',
  capabilities: ['honeypot', 'taxes', 'ownership', 'liquidity', 'holders'],
  dataSources: ['GoPlus', 'DexScreener', 'Blockscout', 'Solana public RPC'],
  examples: ['Scan 0x… on Base', 'Is this token a honeypot? 0x…'],
  examplesFa: ['قرارداد 0x… روی Base را اسکن کن', 'آیا این توکن هانی‌پات است؟ 0x…'],
  async run({ request, data, fa, at }) {
    if (!request.address) {
      return needInput(fa, {
        title: this.name,
        need: fa ? 'آدرس قرارداد توکن (EVM یا Solana) را بدهید؛ بدون آدرس، اسکنی انجام نمی‌شود.' : 'Give the token contract address (EVM or Solana); without one there is nothing to scan.',
        examples: fa ? this.examplesFa : this.examples
      });
    }
    const isSol = Boolean(request.solanaAddress);
    const chainId = isSol ? 'solana' : (Number(request.chainId) || 1);
    const [intelOut, riskOut] = await Promise.all([
      withDeadline(data.tokenIntel(request.address, chainId)),
      !isSol && GOPLUS_CHAINS.has(Number(chainId))
        ? withDeadline(data.tokenRisk(Number(chainId), request.address))
        : Promise.resolve({ ok: false, code: isSol ? 'GOPLUS_NO_SOLANA' : 'CHAIN_UNSUPPORTED' })
    ]);
    const intel = intelOut.ok ? intelOut.value : null;
    const report = riskOut.ok ? riskOut.value?.report || null : null;
    if (!intel && !report) {
      return {
        title: this.name,
        text: [
          `## ${fa ? 'هیچ داده‌ای خوانده نشد' : 'No data was read'}`,
          fa ? 'هم اسکنر قرارداد و هم منبع بازار پاسخ ندادند. «امن» یا «ناسالم» اعلام نمی‌شود.' : 'Neither the contract scanner nor the market source answered. Nothing is declared safe or unsafe.',
          '',
          footer(fa, [['GoPlus', 'unavailable'], ['DEX', 'unavailable']], at)
        ].join('\n'),
        citations: [], dataStatus: 'unavailable'
      };
    }
    const flags = [];
    /* `isBad` is the risk direction, so a TRUE here is always a flag and a
       FALSE is always a clean check. Passing truthiness instead of direction
       is what produced a green "open source" line labelled HIGH. */
    /* `code` is the locale-independent identity of a flag. The label is what
       the user reads and changes with the language; the VERDICT KEY a watch
       compares must not, or arming a watch in Persian and reading it back in
       English would look like the token had changed. */
    const add = (code, label, isBad) => {
      if (isBad === null || isBad === undefined) flags.push({ code, label, state: 'UNKNOWN' });
      else flags.push({ code, label, state: isBad ? 'HIGH' : 'LOW' });
    };
    if (report) {
      add('honeypot', fa ? 'هانی‌پات' : 'Honeypot', report.honeypot);
      add('cannot-sell', fa ? 'امکان فروش' : 'Can sell', report.cannotSell == null ? null : report.cannotSell);
      add('mintable', fa ? 'قابلیت ضرب' : 'Mintable', report.mintable);
      add('pausable', fa ? 'قابل توقف (Pausable)' : 'Pausable', report.pausable);
      add('blacklist', fa ? 'لیست سیاه' : 'Blacklist', report.blacklist);
      add('proxy', fa ? 'قرارداد پروکسی' : 'Proxy contract', report.proxy);
      add('hidden-owner', fa ? 'مالک پنهان' : 'Hidden owner', report.hiddenOwner);
      add('ownership-takeback', fa ? 'تغییر مالکیت' : 'Take-back ownership', report.ownerChangeBalance);
      add('closed-source', fa ? 'سورس‌باز' : 'Open source', report.openSource == null ? null : !report.openSource);
      add('buy-tax-high', fa ? 'مالیات خرید > ۱۰٪' : 'Buy tax > 10%', report.buyTax == null ? null : report.buyTax > 10);
      add('sell-tax-high', fa ? 'مالیات فروش > ۱۰٪' : 'Sell tax > 10%', report.sellTax == null ? null : report.sellTax > 10);
      add('lp-unlocked', fa ? 'قفل نقدینگی' : 'LP locked', report.lpLocked == null ? null : !report.lpLocked);
    }
    const highs = flags.filter((f) => f.state === 'HIGH').length;
    const unknowns = flags.filter((f) => f.state === 'UNKNOWN').length;
    /* Sorted, so the key is the SET of flags and not the order the checks ran
       in — a re-read that answers in a different order is not a change. */
    const highCodes = flags.filter((f) => f.state === 'HIGH').map((f) => f.code).sort();
    const lines = [
      `# ${fa ? 'اسکن ریسک' : 'Risk scan'} · ${intel?.symbol || request.address.slice(0, 10)}`,
      '',
      `## ${fa ? 'قرارداد' : 'Contract'}`,
      `- ${fa ? 'آدرس' : 'Address'}: ${request.address}`,
      `- ${fa ? 'زنجیره' : 'Chain'}: ${CHAIN_LABELS[chainId] || chainId}`,
      `- ${fa ? 'وضعیت' : 'Result'}: ${highs ? (fa ? `${highs} پرچم پرخطر` : `${highs} high-risk flag(s)`) : (fa ? 'پرچم پرخطرِ قطعی دیده نشد' : 'No confirmed high-risk flag seen')} · ${unknowns} ${fa ? 'نامشخص' : 'unknown'}`,
      ''
    ];
    if (report) {
      lines.push(
        `## ${fa ? 'پرچم‌های قرارداد (GoPlus)' : 'Contract flags (GoPlus)'}`,
        `- ${fa ? 'مالیات خرید/فروش' : 'Buy/sell tax'}: ${num(report.buyTax, 1)}% / ${num(report.sellTax, 1)}%`,
        `- Top-10 ${fa ? 'هولدر' : 'holders'}: ${report.top10Share != null ? `${num(report.top10Share * 100, 1)}%` : '—'} · ${fa ? 'تعداد هولدر' : 'holders'}: ${int(report.holderCount)}`,
        `- LP locked: ${yesNo(report.lpLocked)} · ${fa ? 'نقدینگی DEX' : 'DEX liquidity'}: ${usd(report.liquidityUsd)}`
      );
      for (const f of flags) lines.push(`- ${f.state === 'HIGH' ? '⛔' : f.state === 'LOW' ? '✅' : '❔'} ${f.label}: ${f.state}`);
    } else {
      lines.push(`## ${fa ? 'اسکنر قرارداد' : 'Contract scanner'}`, fa ? `- در دسترس نبود (${riskOut.code || 'unavailable'}). قضاوت قرارداد انجام نشد.` : `- Unavailable (${riskOut.code || 'unavailable'}). No contract judgement was made.`);
    }
    if (intel) {
      lines.push(
        '',
        `## ${fa ? 'بازار و هولدرها' : 'Market and holders'}`,
        `- ${fa ? 'نقدینگی' : 'Liquidity'}: ${usd(intel.liquidityUsd)} · ${fa ? 'حجم ۲۴ ساعت' : '24h volume'}: ${usd(intel.volume?.h24)}`,
        `- ${fa ? 'سن بازار' : 'Market age'}: ${days(intel.ageMs)} · ${fa ? 'تمرکز' : 'concentration'}: ${intel.holders?.whaleConcentration || 'UNKNOWN'}`,
        `- ${fa ? 'ریسک نقدینگی' : 'Liquidity risk band'}: ${intel.risk || 'UNKNOWN'}`
      );
    }
    lines.push(
      '',
      `## ${fa ? 'مهم' : 'Important'}`,
      fa
        ? '- «هیچ پرچم پرخطری دیده نشد» یعنی اسکنرها چیزی پیدا نکردند، نه این‌که توکن امن است. کلاهبرداری می‌تواند بعد از اسکن شروع شود.\n- داده‌های نامشخص پایین‌آورندهٔ اطمینان‌اند، نه نشانهٔ امنیت.'
        : '- “No high-risk flag seen” means the scanners found nothing, not that the token is safe. A scam can begin after the scan.\n- Unknown data lowers confidence; it is never a sign of safety.',
      '',
      footer(fa, [
        ['GoPlus', report ? 'live' : riskOut.code || 'unavailable'],
        ['DEX / holders', intel?.dataStatus || 'unavailable']
      ], at)
    );
    return {
      title: `${intel?.symbol || 'Token'} · ${this.name}`,
      text: lines.join('\n'),
      citations: isSol ? [] : [`https://gopluslabs.io/`],
      dataStatus: report && intel ? 'live' : 'partial',
      /* `complete` needs BOTH reads: GoPlus for the flags and the market source
         for the identity. With one of them missing the report still says
         something true about the part it read, but it has no verdict to compare
         against — this is the run measured at `dataStatus:'partial'` on a
         machine with no egress, whose lead reads «پرچم پرخطرِ قطعی دیده نشد». */
      verdict: verdictOf(
        highCodes.length ? 'danger' : 'clear',
        highCodes.length ? highCodes.join('|') : 'no-high-flag',
        {
          metric: highCodes.length,
          unit: 'flags',
          complete: Boolean(report && intel),
          noteFa: highCodes.length ? null : 'پرچم پرخطرِ قطعی دیده نشد؛ یعنی اسکنرها چیزی پیدا نکردند، نه این‌که توکن امن است.',
          noteEn: highCodes.length ? null : 'No confirmed high-risk flag was seen: the scanners found nothing, which is not the same as the token being safe.'
        }
      )
    };
  }
};

const walletExposureAuditor = {
  slug: 'wallet-exposure-auditor',
  /* Watchable: see WATCH_SPECS for what may trigger and on which subject. */
  watch: WATCH_SPECS.walletExposure,
  name: 'Wallet Exposure Auditor',
  nameFa: 'ممیزی مواجههٔ کیف‌پول',
  summary: 'Prices a wallet’s visible holdings, measures concentration and lists observed risk flags — no signing, no connection.',
  summaryFa: 'دارایی‌های قابل‌مشاهدهٔ کیف‌پول را قیمت می‌زند، تمرکز را می‌سنجد و پرچم‌های ریسک مشاهده‌شده را فهرست می‌کند — بدون اتصال و بدون امضا.',
  category: 'security',
  capabilities: ['wallet', 'holdings', 'concentration', 'risk-flags'],
  dataSources: ['Blockscout / Etherscan-compatible explorer', 'DexScreener', 'CoinGecko', 'Solana public RPC'],
  examples: ['Audit wallet 0x…', 'What is this wallet exposed to? 0x…'],
  examplesFa: ['کیف‌پول 0x… را بررسی کن', 'این کیف‌پول در معرض چه چیزی است؟ 0x…'],
  async run({ request, data, fa, at }) {
    if (!request.address) {
      return needInput(fa, {
        title: this.name,
        need: fa ? 'آدرس عمومی کیف‌پول را بدهید. FBT کلید خصوصی یا عبارت بازیابی نمی‌خواهد و هرگز آن را نمی‌پرسد.' : 'Give a public wallet address. FBT never asks for a private key or recovery phrase.',
        examples: fa ? this.examplesFa : this.examples
      });
    }
    const chainHint = request.solanaAddress ? 'solana' : (Number(request.chainId) || 1);
    const out = await withDeadline(data.walletIntel(request.address, chainHint), { ms: 12_000 });
    if (!out.ok || !out.value) {
      return {
        title: this.name,
        text: [`## ${fa ? 'داده‌ای خوانده نشد' : 'No data was read'}`,
          fa ? 'منبع آن‌چین برای این کیف‌پول پاسخ نداد؛ ارزش یا ریسکی ساخته نمی‌شود.' : 'The on-chain source did not answer for this wallet; no value or risk is invented.',
          '', footer(fa, [['Wallet intel', out.code || 'unavailable']], at)].join('\n'),
        citations: [], dataStatus: 'unavailable'
      };
    }
    const v = out.value;
    const holdings = Array.isArray(v.holdings) ? v.holdings.filter((h) => (h.valueUsd || 0) > 0).slice(0, 8) : [];
    const total = v.portfolioUsd || 0;
    const lines = [
      `# ${fa ? 'مواجههٔ کیف‌پول' : 'Wallet exposure'}`,
      '',
      `- ${fa ? 'آدرس' : 'Address'}: ${v.address || request.address}`,
      `- ${fa ? 'زنجیره' : 'Chain'}: ${CHAIN_LABELS[chainHint] || chainHint}`,
      `- ${fa ? 'ارزش قابل‌مشاهده' : 'Visible value'}: ${usd(total)} (${v.dataStatus || 'unknown'})`,
      `- ${fa ? 'سن کیف‌پول' : 'Wallet age'}: ${days(v.ageMs)} · ${fa ? 'تعداد تراکنش' : 'transactions'}: ${int(v.txCount)}`,
      ''
    ];
    if (holdings.length) {
      lines.push(`## ${fa ? 'دارایی‌ها' : 'Holdings'}`);
      for (const h of holdings) {
        const share = total > 0 && h.valueUsd ? (h.valueUsd / total) * 100 : null;
        lines.push(`- ${h.symbol || '—'}: ${usd(h.valueUsd)}${share != null ? ` (${num(share, 1)}%)` : ''}`);
      }
      const top = holdings[0];
      const topShare = top && total > 0 && top.valueUsd ? (top.valueUsd / total) * 100 : null;
      if (topShare != null) {
        lines.push('', `## ${fa ? 'تمرکز' : 'Concentration'}`, `- ${fa ? 'بزرگ‌ترین دارایی' : 'Largest asset'}: ${top.symbol} ${num(topShare, 1)}% ${topShare > 60 ? (fa ? '— تمرکز بالا' : '— high concentration') : ''}`);
      }
    } else {
      lines.push(`## ${fa ? 'دارایی' : 'Holdings'}`, fa ? '- دارایی قیمت‌خورده‌ای در این زنجیره دیده نشد.' : '- No priced holding was visible on this chain.');
    }
    /* The watch datum, computed here rather than reused from inside the
       holdings branch so the verdict and the sentence are about the SAME
       number. The share is rounded: a 60.04 % ↔ 59.96 % wobble between two
       reads is a rounding artefact, not a change in anybody's wallet, and
       announcing it would teach the user to ignore the next notification. */
    const topHolding = holdings[0] || null;
    const topValueUsd = Number(topHolding?.valueUsd);
    const topSharePct = topHolding && Number(total) > 0 && Number.isFinite(topValueUsd) && topValueUsd > 0
      ? (topValueUsd / Number(total)) * 100
      : null;
    const risk = v.risk || null;
    lines.push('', `## ${fa ? 'پرچم‌های ریسک مشاهده‌شده' : 'Observed risk flags'}`);
    if (risk && typeof risk === 'object' && Object.keys(risk).length) {
      for (const [key, value] of Object.entries(risk).slice(0, 8)) {
        lines.push(`- ${key}: ${typeof value === 'object' ? JSON.stringify(value).slice(0, 120) : String(value).slice(0, 120)}`);
      }
    } else {
      lines.push(fa ? '- پرچم صریحی گزارش نشد؛ نبودِ پرچم یعنی دادهٔ کافی برای آن بررسی نبوده است.' : '- No explicit flag was reported; no flag can also mean the check had no data.');
    }
    lines.push(
      '',
      `## ${fa ? 'محدودهٔ این بررسی' : 'Scope'}`,
      fa
        ? `- فقط زنجیرهٔ ${CHAIN_LABELS[chainHint] || chainHint} خوانده شد؛ دارایی روی زنجیره‌های دیگر در این عدد نیست.\n- ارزش‌ها با قیمت بازار لحظهٔ خوانش‌اند و ممکن است برای توکن‌های کم‌عمق دقیق نباشند.\n- این بررسی به کیف‌پول وصل نمی‌شود و هیچ امضا یا تأییدی نمی‌خواهد.`
        : `- Only ${CHAIN_LABELS[chainHint] || chainHint} was read; assets on other chains are not in this number.\n- Values use market prices at read time and can be inaccurate for thin tokens.\n- This audit does not connect to the wallet and asks for no signature or approval.`,
      '',
      footer(fa, [
        ['Balances', v.sources?.balances || 'unavailable'],
        ['Pricing', v.sources?.pricing || 'unavailable'],
        ['History', v.sources?.history || 'unavailable']
      ], at)
    );
    return {
      title: `${String(request.address).slice(0, 10)}… · ${this.name}`,
      text: lines.join('\n'),
      citations: [],
      dataStatus: v.dataStatus || 'partial',
      verdict: verdictOf(
        topSharePct != null && topSharePct > 60 ? 'warn' : 'clear',
        `${topHolding?.symbol || 'none'}|${topSharePct != null ? Math.round(topSharePct) : 'na'}`,
        {
          metric: Number(total) > 0 ? Number(total) : null,
          unit: 'usd',
          complete: (v.dataStatus || 'partial') === 'live',
          noteFa: 'ارزشِ دیده‌شده فقط دارایی‌های قیمت‌خوردهٔ همین زنجیره است؛ «دیده‌نشده» با «صفر» یکی نیست.',
          noteEn: 'Visible value covers only the priced holdings on this chain; “not observed” is not “zero”.'
        }
      )
    };
  }
};

const protocolSecurityBrief = {
  slug: 'protocol-security-brief',
  /* Watchable: see WATCH_SPECS for what may trigger and on which subject. */
  watch: WATCH_SPECS.incidentRecord,
  name: 'Protocol Security Brief',
  nameFa: 'گزارش امنیتی پروتکل',
  summary: 'Gathers TVL, chain spread, recorded audits, age and incident history for a DeFi protocol.',
  summaryFa: 'TVL، پراکندگی زنجیره‌ها، بازبینی‌های ثبت‌شده، سن و سابقهٔ حادثهٔ یک پروتکل دیفای را جمع می‌کند.',
  category: 'security',
  capabilities: ['protocol', 'tvl', 'audits', 'incidents'],
  dataSources: ['DefiLlama protocols', 'DefiLlama hacks'],
  examples: ['Security brief for Aave', 'How risky is Curve?'],
  examplesFa: ['گزارش امنیتی Aave', 'ریسک Curve چقدر است؟'],
  async run({ request, data, fa, at }) {
    const protocolsOut = await withDeadline(data.protocols(), { ms: 9_000 });
    const matchedInText = protocolsOut.ok && Array.isArray(protocolsOut.value)
      ? protocolsOut.value
        .filter((p) => mentions(request.text, p.name) || mentions(request.text, p.slug))
        .sort((a, b) => (b.tvl || 0) - (a.tvl || 0))[0]
      : null;
    const query = request.protocolQuery || matchedInText?.name || request.symbol;
    if (!query || !protocolsOut.ok || !Array.isArray(protocolsOut.value)) {
      return needInput(fa, {
        title: this.name,
        need: fa ? 'نام پروتکل را بدهید (مثلاً «Aave» یا «Curve»). بدون نام، هیچ پروتکلی حدس زده نمی‌شود.' : 'Name a protocol (e.g. “Aave” or “Curve”). Without a name, no protocol is guessed.',
        examples: fa ? this.examplesFa : this.examples
      });
    }
    const q = String(query).toLowerCase();
    const match = protocolsOut.value
      .filter((p) => String(p.name || '').toLowerCase().includes(q) || String(p.slug || '').toLowerCase().includes(q))
      .sort((a, b) => (b.tvl || 0) - (a.tvl || 0))[0];
    if (!match) {
      return needInput(fa, {
        title: this.name,
        need: fa ? `پروتکلی با نام «${query}» در فید DefiLlama پیدا نشد. املای نام را بررسی کنید.` : `No protocol named “${query}” was found in the DefiLlama feed. Check the spelling.`,
        examples: fa ? this.examplesFa : this.examples
      });
    }
    const [detailOut, incidentsOut] = await Promise.all([
      withDeadline(data.protocolDetail(match.slug)),
      withDeadline(data.incidents(), { ms: 9_000 })
    ]);
    const detail = detailOut.ok ? detailOut.value : null;
    const incidents = incidentsOut.ok && Array.isArray(incidentsOut.value)
      ? incidentsOut.value.filter((i) => String(i.protocol || '').toLowerCase().includes(String(match.name || '').toLowerCase()))
      : [];
    const first = match.listedAt ? match.listedAt * 1000 : null;
    const ageMs = first ? Date.now() - first : null;
    const lines = [
      `# ${match.name} · ${this.name}`,
      '',
      `## ${fa ? 'اندازه و حضور' : 'Size and footprint'}`,
      `- TVL: ${usd(detail?.tvl ?? match.tvl)} · ${fa ? 'دسته' : 'category'}: ${detail?.category || match.category || '—'}`,
      `- ${fa ? 'تغییر ۱ روز / ۷ روز' : '1d / 7d change'}: ${pct(detail?.change_1d ?? match.change_1d)} / ${pct(detail?.change_7d ?? match.change_7d)}`,
      `- ${fa ? 'زنجیره‌ها' : 'Chains'}: ${(detail?.chains || match.chains || []).slice(0, 8).join(', ') || '—'}`,
      `- ${fa ? 'در فید از' : 'In feed since'}: ${first ? new Date(first).toISOString().slice(0, 10) : '—'} ${ageMs ? `(${days(ageMs)})` : ''}`,
      '',
      `## ${fa ? 'بازبینی' : 'Audits'}`,
      `- ${fa ? 'بازبینی ثبت‌شده' : 'Recorded audits'}: ${detail?.audits || match.audits || (fa ? 'در فید ثبت نشده' : 'none recorded in the feed')}`,
      `- ${fa ? 'پیوندهای گزارش' : 'Report links'}: ${(detail?.auditLinks || match.audit_links || []).length ? (detail?.auditLinks || match.audit_links).slice(0, 3).join(' · ') : '—'}`,
      fa ? '- «بازبینی‌شده» یعنی گزارشی وجود دارد؛ به معنی بی‌ریسک بودن نیست.' : '- “Audited” means a report exists; it does not mean risk-free.',
      '',
      `## ${fa ? 'سابقهٔ حادثه' : 'Incident history'}`
    ];
    if (!incidentsOut.ok) {
      lines.push(fa ? '- فید حادثه‌ها خوانده نشد؛ این بخش نامشخص است.' : '- The incident feed was not read; this section is unknown.');
    } else if (!incidents.length) {
      lines.push(fa ? '- حادثه‌ای با این نام در فید DefiLlama ثبت نشده است. نبودِ رکورد، اثبات نبود حادثه نیست.' : '- No incident under this name is in the DefiLlama feed. Absence of a record is not proof of absence.');
    } else {
      for (const i of incidents.slice(0, 5)) {
        lines.push(`- ${i.dateLabel || '—'} · ${usd(i.amountUsd)} · ${i.category || '—'}${i.link ? ` · ${i.link}` : ''}`);
      }
    }
    lines.push(
      '',
      `## ${fa ? 'جمع‌بندی صادقانه' : 'Honest summary'}`,
      fa
        ? '- بزرگ بودن TVL و قدیمی بودن پروتکل، ریسک قرارداد و حاکمیت را حذف نمی‌کند.\n- این گزارش وضعیت را توصیف می‌کند؛ «امن» یا «ناسالم» اعلام نمی‌کند.'
        : '- Large TVL and age do not remove contract or governance risk.\n- This brief describes facts; it does not declare a protocol safe or unsafe.',
      '',
      footer(fa, [
        ['DefiLlama protocols', 'live'],
        ['DefiLlama hacks', incidentsOut.ok ? `${incidents.length} matching` : 'unavailable']
      ], at)
    );
    /* Sorted, so the key is the SET of recorded incidents and not the order the
       feed happened to return them in. */
    const incidentKey = incidents
      .map((i) => String(i?.dateLabel || i?.link || '').trim())
      .filter(Boolean).sort().join(',');
    return {
      title: `${match.name} · ${this.name}`,
      text: lines.join('\n'),
      citations: [detail?.url || match.url || 'https://defillama.com/'].filter(Boolean),
      /* This used to say 'live' even when the incident feed was unread, while
         the body said «فید حادثه‌ها خوانده نشد؛ این بخش نامشخص است» — one object
         holding two truths. The section that is unknown makes the read partial. */
      dataStatus: incidentsOut.ok ? 'live' : 'partial',
      verdict: verdictOf(
        incidents.length ? 'warn' : 'clear',
        `${incidents.length}|${incidentKey}`,
        {
          metric: incidents.length,
          unit: 'incidents',
          complete: incidentsOut.ok === true,
          noteFa: incidents.length ? null : 'حادثه‌ای با این نام در فید DefiLlama ثبت نشده است؛ نبودِ رکورد، اثباتِ نبودِ حادثه نیست.',
          noteEn: incidents.length ? null : 'No incident under this name is in the DefiLlama feed; absence of a record is not proof of absence.'
        }
      )
    };
  }
};

/* ─────────────────────────────── registry ──────────────────────────────── */

export const NATIVE_AGENTS = Object.freeze([
  aiTradingAnalyst,
  smartMoneyTracker,
  tokenResearchAgent,
  strategyBacktestingAgent,
  yieldOptimizer,
  liquidityPoolAnalyzer,
  lendingRiskAgent,
  crossChainSwapAssistant,
  tokenRiskScanner,
  walletExposureAuditor,
  protocolSecurityBrief
].map((agent) => Object.freeze({ ...agent, schema: NATIVE_AGENT_SCHEMA })));

export const NATIVE_AGENT_IDS = Object.freeze(NATIVE_AGENTS.map((a) => a.slug));

export function getNativeAgent(slug) {
  return NATIVE_AGENTS.find((a) => a.slug === String(slug || '')) || null;
}

/**
 * Run one native agent. The result is already the shape the broker stores:
 * `{ ok, text, citations, dataStatus }`. Agent exceptions are converted into a
 * typed failure — a crash must not look like an empty answer.
 */
export async function runNativeAgent(slug, { text = '', context = null } = {}, data, { now = () => Date.now() } = {}) {
  const agent = getNativeAgent(slug);
  if (!agent) return { ok: false, code: 'NATIVE_AGENT_NOT_FOUND' };
  const fa = hasPersian(text);
  const at = now();
  const request = extractRequest(text);
  try {
    const out = await agent.run({ request, text, context, data, fa, at });
    if (!out || !out.text) return { ok: false, code: 'NATIVE_AGENT_EMPTY' };
    /* The card name is localised in the UI, so the RESULT title must be too —
       otherwise a Persian request came back headed "AI Trading Analyst" while
       the card that opened it said «تحلیل‌گر معامله». Only the display title is
       mapped; the agent identity (`agent.slug`) never changes. */
    const rawTitle = out.title || agent.name;
    const title = fa && agent.nameFa ? String(rawTitle).split(agent.name).join(agent.nameFa) : rawTitle;
    /* The card name is localised in the UI and the title above is localised,
       but the BODY was not: a Persian request came back headed
       «# Yield Optimizer» even though the card that opened it said
       «بهینه‌ساز بازده». The body is generated by each agent with its own
       English `this.name`, so the same single substitution is applied to the
       text — one place, not eleven agents that can each forget it. */
    const localizedText = fa && agent.nameFa ? String(out.text).split(agent.name).join(agent.nameFa) : out.text;
    const dataStatus = out.dataStatus || 'live';
    const chatAction = out.chatAction?.type === 'cross_chain_swap' ? {
      type: 'cross_chain_swap',
      fromChain: out.chatAction.fromChain,
      toChain: out.chatAction.toChain,
      fromToken: String(out.chatAction.fromToken || '').slice(0, 16),
      toToken: String(out.chatAction.toToken || '').slice(0, 16),
      amount: String(out.chatAction.amount || '').slice(0, 40),
      assumedDestinationToken: out.chatAction.assumedDestinationToken === true
    } : null;
    return {
      ok: true,
      agent,
      title,
      text: localizedText,
      citations: Array.isArray(out.citations) ? out.citations.filter((u) => /^https:\/\//i.test(String(u))).slice(0, 8) : [],
      dataStatus,
      /* The watch datum when this plugin has one. `null` is the honest value for
         a plugin that answers but holds nothing stable to compare, and it is why
         a watch on one is refused at arm time rather than armed and silent. */
      verdict: out.verdict || null,
      data: {
        agent: agent.slug,
        lang: fa ? 'fa' : 'en',
        dataStatus,
        verdict: out.verdict || null,
        watch: agent.watch || null,
        /* The subject this run actually read, derived once here so that BOTH
           surfaces that can offer a watch — the hub dock, which runs agents as
           tasks, and the chat brain, which reaches them through the attach —
           arm the same thing. `request.hasAddress` is a boolean and cannot be
           turned back into an address, so the value itself has to travel. */
        subject: agent.watch ? subjectOf(agent.watch, request) : null,
        /* `awaiting_input` is a completed run that needs a better question.
           Saying so explicitly stops the UI from painting it as a failure. */
        needsInput: dataStatus === 'awaiting_input',
        ...(chatAction ? { chatAction } : {}),
        readAt: at,
        ...(Array.isArray(out.marketReads) ? { marketReads: out.marketReads.slice(0, 8) } : {}),
        request: {
          symbol: request.symbol,
          chainId: request.chainId,
          hasAddress: Boolean(request.address),
          protocol: request.protocolQuery || null
        }
      }
    };
  } catch (error) {
    return {
      ok: false,
      code: 'NATIVE_AGENT_FAILED',
      detail: String(error?.message || error).slice(0, 160),
      agent
    };
  }
}

/** Metadata used by the catalog and by tests. No user data, no network. */
const NATIVE_DATA_DISCLOSURES = Object.freeze({
  'ai-trading-analyst': [
    { source: 'CoinGecko', en: 'FBT sends the resolved coin ID (or search symbol for an unknown asset), USD currency and requested candle range to read public prices. The full natural-language prompt is not sent.', fa: 'FBT برای خواندن قیمت عمومی، شناسهٔ کوین (یا نماد جست‌وجو برای دارایی ناشناخته)، ارز USD و بازهٔ کندل را به CoinGecko می‌فرستد؛ متن کامل درخواست ارسال نمی‌شود.' },
    { source: COINBASE_SOURCE, en: 'If CoinGecko fails, curated major assets use public USD product stats and completed daily candles from Coinbase Exchange. Only the product ID and time range are sent, not the prompt or wallet. This is a single venue, not global market cap or volume.', fa: 'در صورت شکست CoinGecko، برای دارایی‌های اصلیِ دارای نگاشت معتبر، آمار جفت USD و کندل روزانهٔ بسته‌شده از Coinbase Exchange خوانده می‌شود. فقط شناسهٔ جفت و بازهٔ زمانی ارسال می‌شود، نه متن درخواست یا کیف‌پول. این منبع یک بازار است، نه ارزش بازار یا حجم جهانی.' },
  ],
  'smart-money-tracker': [
    { source: 'DexScreener', en: 'Token or mint addresses and chain IDs are queried for public pairs, liquidity and trading data; overview reads public token profiles and pairs too. The full chat is not sent.', fa: 'آدرس توکن یا مینت و شناسهٔ زنجیره برای جفت‌ها، نقدینگی و معامله‌های عمومی پرس‌وجو می‌شود؛ نمای کلی پروفایل و جفت‌های عمومی توکن را هم می‌خواند. متن کامل گفتگو ارسال نمی‌شود.' },
    { source: 'Blockscout', en: 'For EVM token or wallet reads, public contract/address IDs are queried for holders, balances, history, counters and labels. Overview may query public addresses seen in chain events; no private key or wallet connection is used.', fa: 'برای خواندن توکن یا کیف‌پول EVM، شناسهٔ عمومی قرارداد/آدرس جهت هولدر، موجودی، تاریخچه، شمارنده و برچسب پرس‌وجو می‌شود. نمای کلی ممکن است آدرس‌های عمومیِ دیده‌شده در رویدادهای زنجیره را بخواند؛ کلید خصوصی یا اتصال کیف‌پول استفاده نمی‌شود.' },
    { source: 'Public EVM RPC / Etherscan-compatible explorer', en: 'Overview reads public block numbers, transfer/liquidity logs and (when configured) explorer token transfers. Requests contain chain, block range, event topics and public token IDs—not the chat text.', fa: 'نمای کلی شمارهٔ بلاک‌ها، رویدادهای انتقال/نقدینگی و در صورت پیکربندی، انتقال توکن در اکسپلورر را می‌خواند. پرس‌وجو شامل زنجیره، بازهٔ بلاک، موضوع رویداد و شناسهٔ عمومی توکن است، نه متن گفتگو.' },
    { source: 'CoinGecko / CryptoCompare / Coinbase', en: 'Price lookup sends public asset IDs and the requested quote currency. CoinGecko is tried first; CryptoCompare and Coinbase are fallbacks if needed. No wallet address or chat prompt is sent to price services.', fa: 'برای قیمت، شناسهٔ عمومی دارایی و ارز مظنه ارسال می‌شود. ابتدا CoinGecko و در صورت نیاز CryptoCompare و Coinbase به‌عنوان جایگزین بررسی می‌شوند. آدرس کیف‌پول یا متن گفتگو به سرویس قیمت ارسال نمی‌شود.' },
    { source: 'Solana public RPC', en: 'Only for a Solana token or wallet read: the public mint/address is queried for holder, balance or activity data. No signing or transaction is requested.', fa: 'فقط برای خواندن توکن یا کیف‌پول Solana، مینت/آدرس عمومی جهت دریافت دادهٔ هولدر، موجودی یا فعالیت پرس‌وجو می‌شود. امضا یا تراکنش درخواست نمی‌شود.' }
  ],
  'token-research-agent': [
    { source: 'CoinGecko', en: 'The resolved coin ID (or search symbol), USD currency and requested 90-day candle range are used for public market data.', fa: 'شناسهٔ کوین (یا نماد جست‌وجو)، ارز USD و بازهٔ کندل ۹۰روزه برای دادهٔ عمومی بازار استفاده می‌شود.' },
    { source: COINBASE_SOURCE, en: 'If CoinGecko fails, curated major assets use public USD product stats and completed daily candles from Coinbase Exchange. Only the product ID and time range are sent, not the prompt or wallet. This is a single venue, not global market cap or volume.', fa: 'در صورت شکست CoinGecko، برای دارایی‌های اصلیِ دارای نگاشت معتبر، آمار جفت USD و کندل روزانهٔ بسته‌شده از Coinbase Exchange خوانده می‌شود. فقط شناسهٔ جفت و بازهٔ زمانی ارسال می‌شود، نه متن درخواست یا کیف‌پول. این منبع یک بازار است، نه ارزش بازار یا حجم جهانی.' },
    { source: 'DefiLlama', en: 'FBT reads the public protocol catalogue, then filters it inside FBT using the requested asset/protocol; the full prompt is not sent.', fa: 'FBT فهرست عمومی پروتکل‌ها را می‌خواند و فیلتر دارایی/پروتکل را داخل FBT انجام می‌دهد؛ متن کامل درخواست ارسال نمی‌شود.' },
    { source: 'GoPlus', en: 'Only when you provide a contract: its public contract address and chain are sent for a read-only risk scan.', fa: 'فقط اگر قرارداد بدهید، آدرس عمومی قرارداد و زنجیره برای اسکن فقط‌خواندنی ریسک ارسال می‌شود.' }
  ],
  'strategy-backtesting-agent': [
    { source: 'CoinGecko daily candles', en: 'FBT requests the resolved coin ID, USD currency and up to 365 days of public daily closing prices. The strategy text stays inside FBT.', fa: 'FBT شناسهٔ کوین، ارز USD و حداکثر ۳۶۵ روز قیمت پایانی روزانهٔ عمومی را می‌خواند؛ متن استراتژی داخل FBT می‌ماند.' },
    { source: COINBASE_SOURCE, en: 'If CoinGecko fails, curated major assets use public USD product stats and completed daily candles from Coinbase Exchange. Only the product ID and time range are sent, not the prompt or wallet. This is a single venue, not global market cap or volume.', fa: 'در صورت شکست CoinGecko، برای دارایی‌های اصلیِ دارای نگاشت معتبر، آمار جفت USD و کندل روزانهٔ بسته‌شده از Coinbase Exchange خوانده می‌شود. فقط شناسهٔ جفت و بازهٔ زمانی ارسال می‌شود، نه متن درخواست یا کیف‌پول. این منبع یک بازار است، نه ارزش بازار یا حجم جهانی.' },
  ],
  'yield-optimizer': [
    { source: 'DefiLlama yields', en: 'FBT requests the public yield-pool feed. Any requested chain, asset or protocol filter is applied inside FBT; no wallet address or full prompt is sent.', fa: 'FBT فید عمومی استخرهای بازده را می‌خواند. فیلتر زنجیره، دارایی یا پروتکل داخل FBT انجام می‌شود؛ آدرس کیف‌پول یا متن کامل درخواست ارسال نمی‌شود.' },
    { source: 'Kamino public API', en: 'The shared yield reader also queries public Kamino Main Market reserve metrics for independently reported APY and available liquidity on Solana. No wallet address, full prompt, key or transaction is sent.', fa: 'خوانندهٔ مشترک بازده، معیارهای عمومی ذخایر Main Market کامینو در سولانا را نیز برای APY و نقدینگی در دسترس می‌خواند. آدرس کیف‌پول، متن کامل درخواست، کلید یا تراکنشی ارسال نمی‌شود.' },
  ],
  'liquidity-pool-analyzer': [
    { source: 'DefiLlama yields', en: 'FBT requests the public pool feed and applies the named pair/chain filter inside FBT; no wallet address or full prompt is sent.', fa: 'FBT فید عمومی استخرها را می‌خواند و فیلتر جفت/زنجیره را داخل FBT اعمال می‌کند؛ آدرس کیف‌پول یا متن کامل درخواست ارسال نمی‌شود.' },
    { source: 'Kamino public API', en: 'The shared yield reader also queries public Kamino Main Market reserve metrics for independently reported APY and available liquidity on Solana. No wallet address, full prompt, key or transaction is sent.', fa: 'خوانندهٔ مشترک بازده، معیارهای عمومی ذخایر Main Market کامینو در سولانا را نیز برای APY و نقدینگی در دسترس می‌خواند. آدرس کیف‌پول، متن کامل درخواست، کلید یا تراکنشی ارسال نمی‌شود.' },
  ],
  'lending-risk-agent': [
    { source: 'DefiLlama yields', en: 'FBT reads the public lending-pool feed and filters by the requested chain, asset or protocol inside FBT.', fa: 'FBT فید عمومی استخرهای وام‌دهی را می‌خواند و فیلتر زنجیره، دارایی یا پروتکل را داخل FBT انجام می‌دهد.' },
    { source: 'Kamino public API', en: 'The shared yield reader also queries public Kamino Main Market reserve metrics for independently reported APY and available liquidity on Solana. No wallet address, full prompt, key or transaction is sent.', fa: 'خوانندهٔ مشترک بازده، معیارهای عمومی ذخایر Main Market کامینو در سولانا را نیز برای APY و نقدینگی در دسترس می‌خواند. آدرس کیف‌پول، متن کامل درخواست، کلید یا تراکنشی ارسال نمی‌شود.' },
    { source: 'DefiLlama hacks', en: 'FBT reads the public incident catalogue and matches the requested protocol locally; no wallet data is sent.', fa: 'FBT فهرست عمومی رخدادها را می‌خواند و پروتکل را داخل FBT تطبیق می‌دهد؛ دادهٔ کیف‌پول ارسال نمی‌شود.' }
  ],
  'cross-chain-swap-assistant': [
    { source: 'Local intent only', en: 'This agent only parses a swap draft inside FBT. It makes no LI.FI call. If you open Bridge/Swap, a separate consent notice appears before LI.FI receives chain, token, amount and optional public wallet/destination details.', fa: 'این ایجنت فقط پیش‌نویس سواپ را داخل FBT می‌سازد و LI.FI را صدا نمی‌زند. در صورت بازکردن Bridge/Swap، پیش از ارسال زنجیره، توکن، مقدار و در صورت وجود آدرس عمومی کیف‌پول/مقصد به LI.FI، رضایت جداگانه نمایش داده می‌شود.' }
  ],
  'token-risk-scanner': [
    { source: 'GoPlus', en: 'Only for supported EVM chains, the public token contract address and chain are sent for a read-only risk report; GoPlus is not called for Solana.', fa: 'فقط در زنجیره‌های EVM پشتیبانی‌شده، آدرس عمومی قرارداد و زنجیره برای گزارش ریسکِ فقط‌خواندنی ارسال می‌شود؛ GoPlus برای Solana فراخوانی نمی‌شود.' },
    { source: 'DexScreener', en: 'The public token/mint address and chain are queried for pair, liquidity and market signals; no wallet connection is used.', fa: 'آدرس عمومی توکن/مینت و زنجیره برای جفت، نقدینگی و نشانه‌های بازار پرس‌وجو می‌شود؛ اتصال کیف‌پول استفاده نمی‌شود.' },
    { source: 'Blockscout', en: 'For EVM tokens, the public contract address is used to query holder concentration and token facts.', fa: 'برای توکن‌های EVM، آدرس عمومی قرارداد جهت خواندن تمرکز هولدرها و اطلاعات توکن پرس‌وجو می‌شود.' },
    { source: 'Solana public RPC', en: 'For a Solana mint, the public mint address is queried for supply and largest-holder data; no signing or transaction is requested.', fa: 'برای مینت Solana، آدرس عمومی مینت جهت دریافت عرضه و بزرگ‌ترین هولدرها پرس‌وجو می‌شود؛ امضا یا تراکنش درخواست نمی‌شود.' }
  ],
  'wallet-exposure-auditor': [
    { source: 'Blockscout / Etherscan-compatible explorer', en: 'The public EVM wallet address and chain are queried for balances, history, counters and labels; an explorer fast path is used only when configured. No connection, signature or private key is used.', fa: 'آدرس عمومی کیف‌پول EVM و زنجیره برای موجودی، تاریخچه، شمارنده و برچسب پرس‌وجو می‌شود؛ مسیر اکسپلورر فقط در صورت پیکربندی استفاده می‌شود. اتصال، امضا یا کلید خصوصی لازم نیست.' },
    { source: 'DexScreener', en: 'Public token identifiers found in the wallet are queried for pair prices and liquidity; the wallet address is not sent to this price lookup.', fa: 'شناسهٔ عمومی توکن‌های موجود در کیف‌پول برای قیمت جفت‌ها و نقدینگی پرس‌وجو می‌شود؛ آدرس کیف‌پول به این جست‌وجوی قیمت ارسال نمی‌شود.' },
    { source: 'CoinGecko', en: 'CoinGecko may receive public asset IDs for SOL pricing or optional historical exit analysis; the wallet address itself is not sent.', fa: 'CoinGecko ممکن است شناسهٔ عمومی دارایی را برای قیمت SOL یا تحلیل اختیاری قیمت تاریخی دریافت کند؛ خود آدرس کیف‌پول ارسال نمی‌شود.' },
    { source: 'Solana public RPC', en: 'For a Solana wallet, its public address is queried for signatures, SOL balance and token accounts. This is a read-only request with no signature or transaction.', fa: 'برای کیف‌پول Solana، آدرس عمومی جهت امضاهای ثبت‌شده، موجودی SOL و حساب‌های توکن پرس‌وجو می‌شود. درخواست فقط‌خواندنی است و امضا یا تراکنشی ندارد.' }
  ],
  'protocol-security-brief': [
    { source: 'DefiLlama protocols', en: 'FBT reads the public protocol catalogue and requests metadata for the matched protocol slug/name.', fa: 'FBT فهرست عمومی پروتکل‌ها را می‌خواند و فرادادهٔ نام/شناسهٔ پروتکلِ تطبیق‌یافته را درخواست می‌کند.' },
    { source: 'DefiLlama hacks', en: 'FBT reads the public incident catalogue and filters it inside FBT for the matched protocol; no wallet data is sent.', fa: 'FBT فهرست عمومی رخدادها را می‌خواند و داخل FBT بر اساس پروتکل فیلتر می‌کند؛ دادهٔ کیف‌پول ارسال نمی‌شود.' }
  ]
});

export function nativeAgentCatalog() {
  return NATIVE_AGENTS.map((a) => ({
    slug: a.slug,
    name: a.name,
    nameFa: a.nameFa,
    summary: a.summary,
    summaryFa: a.summaryFa,
    category: a.category,
    capabilities: [...a.capabilities],
    examples: [...a.examples],
    examplesFa: [...a.examplesFa],
    inputHint: a.inputHint || null,
    inputHintFa: a.inputHintFa || null,
    dataSources: [...a.dataSources],
    dataDisclosure: (NATIVE_DATA_DISCLOSURES[a.slug] || []).map((row) => ({ ...row }))
  }));
}
