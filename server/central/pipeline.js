/**
 * FBT CENTRAL INTELLIGENCE OS — Decision + Execution Pipeline (§18, §19,
 * §31, §32, §43, §44).
 * ---------------------------------------------------------------------------
 * The ultimate rule, as code:
 *
 *   USER REQUEST → UNDERSTAND → RESOLVE CONTEXT → READ REAL STATE →
 *   DISCOVER CAPABILITIES → SELECT TOOLS → BUILD PLAN → CHECK POLICY →
 *   QUOTE/SIMULATE → ASK CONFIRMATION → EXECUTE → VERIFY → UPDATE CENTRAL
 *   STATE → PUBLISH EVENTS → UPDATE ALL RELATED MODULES → RESPOND
 *
 * The forbidden path (USER → LLM → GENERIC ANSWER) is structurally
 * impossible here: the reply is BUILT from tool results (§19). If there is
 * no data, the reply names exactly what is missing — never a canned phrase.
 */
import { randomUUID } from 'node:crypto';
import { understanding } from './understanding.js';
import { getMemory, updateMemory, resolveContext, normalizePageContext } from './contextEngine.js';
import { assembleState, afterAction, getSession, recordPendingAction, recordRecentAction, recordError } from './stateStore.js';
import { planForIntent, planRequiresConfirmation, splitPlan } from './planner.js';
import { policyCheck, securityScan } from './policy.js';
import { runTool } from './toolRouter.js';
import { createAction, transitionAction, getAction, findActionByRequestId, actionSummary } from './actionEngine.js';
import { capabilityReport } from './capabilities.js';
import { portfolioRisk, concentrationCheck, lendingRisk, futuresRisk, scenarioShock } from './riskEngine.js';
import { concentrationRecommendation, loanSafetyRecommendation, whatIfRecommendation } from './recommendationEngine.js';
import { publish } from './eventBus.js';
import { CENTRAL_OS_VERSION, FORBIDDEN_GENERIC_PHRASES, INTENT_STATUS } from './constants.js';
import { getModule } from './registry.js';
import { storeGet, storeSet, storeDurable } from '../store.js';

/* §7 — the app's own default network (src/lib/chains.js DEFAULT_CHAIN = 56).
   Kept as a number here because the server never imports the browser bundle. */
const DEFAULT_NETWORK_CHAIN_ID = Number(process.env.CENTRAL_DEFAULT_CHAIN || 56);

const intents = new Map();     // intentId -> record
const byRequestId = new Map(); // requestId -> intentId

const nowMs = () => Date.now();
const fmtUsd = (n) => (Number.isFinite(Number(n)) ? `$${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}` : '—');

/*
 * ─── AN INTENT MUST OUTLIVE ONE REQUEST ─────────────────────────────────────
 * Every order that asks for confirmation spans at least TWO HTTP requests:
 * the one that proposes it and the one that confirms it. In a serverless
 * deployment (Vercel) those are not guaranteed to reach the same instance — a
 * cold start, a second lambda, or simply a different region all discard this
 * Map. The measured consequence was `POST /intent/:id/confirm` → 404
 * INTENT_NOT_FOUND on a fresh process, i.e. the user pressed «تأیید» on a real
 * order and was told it never existed.
 *
 * So the record is written through to the shared store, and `getIntent` reads
 * it back when this instance has never seen it. The Map stays as the hot path:
 * a warm instance answers from memory, which is the common case.
 *
 * What is NOT solved here: `byRequestId` (anti-duplicate) is still per-instance.
 * See `intentMemoryNotice()` — the honest consequence is reported rather than
 * papered over.
 */
const INTENT_TTL_MS = 6 * 3600_000;
const intentKey = (id) => `central:intent:v1:${id}`;

/* Fields that can be large and are not needed to resume or confirm an order.
   `trace` is kept (bounded) because the UI renders it; tool payloads can be
   hundreds of KB and are dropped. */
const PERSIST_MAX_BYTES = 24_000;

function persistableRecord(record) {
  const out = { ...record };
  delete out.durabilityHint;
  /* Trim the two unbounded parts before serialising. */
  if (Array.isArray(out.trace) && out.trace.length > 80) out.trace = out.trace.slice(-80);
  let json = JSON.stringify(out);
  if (json.length > PERSIST_MAX_BYTES) {
    /* Re-trim the biggest bounded things first, then give up on the rest. */
    out.trace = (out.trace || []).slice(-20);
    delete out.toolResults;
    json = JSON.stringify(out);
    if (json.length > PERSIST_MAX_BYTES) return null;
  }
  return out;
}

export function getIntent(intentId) { return intents.get(String(intentId || '')) || null; }

/**
 * Persist an intent after every state change that a later request depends on.
 * Best-effort by design: a failed write must never fail the order the user is
 * watching. `durable` is returned so the caller can tell the client the truth.
 */
async function saveIntent(record) {
  if (!record?.intentId) return false;
  const row = persistableRecord(record);
  if (!row) return false;
  try {
    await storeSet(intentKey(record.intentId), { ...row, at: nowMs() });
    return true;
  } catch {
    return false;
  }
}

/**
 * Read an intent this instance has never seen. Returns null when the store has
 * nothing (expired TTL, or a non-durable deployment) — the caller then answers
 * 404 exactly as before, which is the correct answer for an intent that really
 * does not exist on this deployment.
 */
export async function getIntentAsync(intentId) {
  const local = getIntent(intentId);
  if (local) return local;
  const id = String(intentId || '');
  if (!id) return null;
  let row = null;
  try { row = await storeGet(intentKey(id), null); } catch { row = null; }
  if (!row || typeof row !== 'object') return null;
  if (nowMs() - Number(row.at || 0) > INTENT_TTL_MS) return null;
  intents.set(id, row);                       // warm this instance
  if (row.requestId) byRequestId.set(row.requestId, id);
  return row;
}

/**
 * Test hook: exercise the real write path without running a whole intent.
 * Exported because the persistence boundary is the thing the serverless probe
 * has to assert, and re-implementing the trim logic in the test would prove
 * only that the test agrees with itself.
 */
export const saveIntentForTest = (record) => saveIntent(record);

/**
 * What a caller should be told about resume-ability on THIS deployment.
 * A confirmation card on an instance-local store is not wrong, but it is
 * fragile in a specific way the UI can state instead of discovering later.
 */
export function intentMemoryNotice() {
  const durable = storeDurable();
  /*
   * Three tiers, and the distinction matters to an operator reading health:
   *   durable      — a shared store: any instance can read the order.
   *   container    — /tmp on a serverless host: survives a soft restart of the
   *                  SAME container, never reaches another one.
   *   memory       — a Map: gone the moment the invocation ends.
   * Reporting "durable: false" alone would leave the middle tier invisible and
   * make the improvement look like it did not happen.
   */
  const containerTier = Boolean(process.env.VERCEL) || Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME);
  const tier = durable ? 'shared-store' : containerTier ? 'container-tmp' : 'process-memory';
  return {
    durable,
    tier,
    canResumeAcrossInstances: durable,
    canResumeAfterSoftRestart: durable || containerTier,
    note: durable
      ? 'orders are readable from any instance'
      : containerTier
        ? 'orders survive a soft restart of this container but NOT a move to another instance — set BLOB_READ_WRITE_TOKEN (or Upstash) for orders confirmable anywhere'
        : 'this deployment keeps orders in process memory; confirm before the instance is recycled (set BLOB_READ_WRITE_TOKEN for durable orders)'
  };
}

function createIntentRecord({ owner, message, requestId }) {
  const intentId = `intent_${randomUUID()}`;
  const record = {
    intentId,
    requestId: requestId || null,
    owner,
    userMessage: String(message || '').slice(0, 1200),
    intentType: null,
    entities: {},
    context: {},
    requiredModules: [],
    requiredTools: [],
    plan: [],
    risk: {},
    confirmationRequired: false,
    executionRequired: false,
    verificationRequired: false,
    status: 'PLANNING',
    state: 'RECEIVED',
    trace: [],
    toolResults: {},
    response: null,
    createdAt: nowMs(),
    updatedAt: nowMs()
  };
  intents.set(intentId, record);
  if (requestId) byRequestId.set(requestId, intentId);
  return record;
}

function mark(record, state, extra = {}) {
  record.state = state;
  record.updatedAt = nowMs();
  Object.assign(record, extra);
  record.trace.push({ stage: state, at: nowMs() });
}

/**
 * Run one plan through the tool router. Auto steps execute; optional steps
 * may fail softly (data enrichment), mandatory failures abort the intent.
 */
async function runAutoSteps(record, plan, ctx) {
  const results = {};
  for (const step of plan) {
    const res = await runTool({
      module: step.module,
      operation: step.operation,
      input: { ...step.params, ...(step.params?.asset ? {} : {}), owner: record.owner },
      ctx,
      permissionGranted: 'EXECUTE', // the pipeline decides; the router still gates per-op
      trace: record.trace
    });
    results[`${step.module}.${step.operation}`] = res;
    if (!res.ok && !step.optional) {
      recordError(record.owner, { at: nowMs(), module: step.module, error: res.error, status: res.status });
      return { ok: false, failedStep: step, results, failure: res };
    }
  }
  return { ok: true, results };
}

const stepResult = (results, module, op) => results[`${module}.${op}`];
const liveResult = (r) => (r?.ok && r.result && r.result.dataStatus !== 'unavailable' ? r.result : null);

/* -------------------------------------------------------------------------- */
/* response builders (§43): result + reason + data + risk + confidence        */
/* -------------------------------------------------------------------------- */

function analysisResponse({ intentType, message, risk = {}, confidence = 0.7, recommendation = null, rows = [], data = [], suggestions = [], card = null, holdings = null, totalValueUsd = null }) {
  return {
    mode: 'ANSWER',
    intentType,
    message,
    result: { rows, card, ...(holdings ? { holdings } : {}) },
    ...(holdings ? { holdings, totalValueUsd } : {}),
    reason: recommendation?.reason?.length ? recommendation.reason : undefined,
    data: data.length || recommendation?.data?.length ? [...data, ...(recommendation?.data || [])] : undefined,
    risk,
    confidence,
    recommendation: recommendation?.recommendation || null,
    alternatives: recommendation?.alternatives || [],
    suggestions
  };
}

function actionResponse({ intentType, message, action, quote = null, plan, note = null }) {
  return {
    mode: 'ACTION',
    intentType,
    message,
    action: action ? actionSummary(action) : null,
    quote: quote || null,
    plan: plan.map((s) => ({ module: s.module, operation: s.operation, gated: s.permission === 'EXECUTE' })),
    note,
    confirmationRequired: true,
    suggestions: ['تایید و ادامه', 'انصراف']
  };
}

function questionResponse(message, missing) {
  return { mode: 'QUESTION', message, missing };
}

function errorResponse({ intentType, message, status, error, recovery = null, safeStop = false }) {
  return { mode: safeStop ? 'SAFE_STOP' : 'ERROR_AND_RECOVERY', intentType, message, status, error, recovery };
}

/* -------------------------------------------------------------------------- */
/* domain analysts — build answers from the assembled tool results            */
/* -------------------------------------------------------------------------- */

async function analyzePortfolio(record, results, state) {
  const portfolio = liveResult(stepResult(results, 'portfolio', 'read'));
  if (!portfolio) {
    return questionResponse(
      'برای بررسی پرتفوی باید کیف پول وصل باشد و دارایی‌ها از سمت کلاینت ارسال شوند.',
      ['wallet', 'portfolio']
    );
  }
  const risk = portfolioRisk(state);
  const markets = liveResult(stepResult(results, 'markets', 'read'));
  const priced = (portfolio.holdings || []).slice(0, 8).map((h) => {
    const coin = markets?.coins?.find((c) => c.symbol === String(h.symbol).toUpperCase());
    return {
      symbol: h.symbol,
      valueUsd: Number(h.valueUsd) || 0,
      sharePct: risk.dataStatus === 'live' && risk.totalValueUsd > 0 ? Number(((Number(h.valueUsd) || 0) / risk.totalValueUsd * 100).toFixed(1)) : null,
      change24hPct: coin?.change24hPct ?? null
    };
  });
  const rows = priced;
  let message = `ارزش کل پرتفوی ${fmtUsd(portfolio.totalValueUsd)} در ${portfolio.holdings.length} دارایی است.`;
  if (risk.dataStatus === 'live') {
    message += risk.concentrated
      ? ` پرتفوی متمرکز است (بیشترین سهم: ${risk.topAsset.symbol} با ${risk.topAsset.sharePct}٪).`
      : ` تمرکز پرتفوی متعادل است (بیشترین سهم: ${risk.topAsset.symbol} با ${risk.topAsset.sharePct}٪).`;
  }
  if (!markets) message += ' داده بازار در این لحظه در دسترس نیست؛ قیمت‌های لحظه‌ای نمایش داده نشد.';
  return analysisResponse({
    intentType: record.intentType,
    message,
    risk: risk.dataStatus === 'live' ? { hhi: risk.hhi, concentrated: risk.concentrated, topAsset: risk.topAsset } : {},
    confidence: markets ? 0.85 : 0.7,
    rows,
    /* The rows ARE the holdings; keep the raw list so the turn can be
       remembered as the anchor for anaphora ("بفروشم؟"). */
    holdings: priced,
    totalValueUsd: Number(portfolio.totalValueUsd) || null,
    data: [
      { source: 'wallet', metric: 'connected', value: Boolean(state.wallet?.connected) },
      { source: 'portfolio', metric: 'totalValueUsd', value: portfolio.totalValueUsd },
      ...(markets ? [{ source: 'markets', metric: 'coinsTracked', value: markets.count }] : [])
    ],
    suggestions: ['BTC زیاد دارم؟', 'ریسکم را کم کن', 'اگر BTC ۳۰٪ بریزد چه می‌شود؟']
  });
}

async function analyzeConcentration(record, results, state, entities) {
  const asset = entities.asset || state.activePage?.selectedAsset;
  const concentration = asset ? concentrationCheck(state, asset) : portfolioRisk(state);
  if (concentration.dataStatus !== 'live') {
    return questionResponse('برای محاسبه تمرکز، پرتفوی متصل لازم است.', ['portfolio']);
  }
  const signals = liveResult(stepResult(results, 'signals', 'read'));
  const news = liveResult(stepResult(results, 'news', 'read'));
  if (!asset) {
    const top = concentration.topAsset;
    return analysisResponse({
      intentType: record.intentType,
      message: `متمرکزترین دارایی شما ${top.symbol} با ${top.sharePct}٪ از پرتفوی است.`,
      confidence: 0.8,
      rows: concentration.rows,
      data: [{ source: 'portfolio', metric: 'hhi', value: concentration.hhi }],
      suggestions: [`${top.symbol} زیاد دارم؟`, 'بفروشم؟']
    });
  }
  const rec = concentrationRecommendation({ concentration, signals, news });
  if (!concentration.found) {
    return analysisResponse({
      intentType: record.intentType,
      message: `${asset} در پرتفوی فعلی شما پیدا نشد؛ دارایی‌های فعلی: ${concentration.rows.map((r) => r.symbol).join('، ')}.`,
      confidence: 0.85,
      rows: concentration.rows
    });
  }
  return analysisResponse({
    intentType: record.intentType,
    message: rec.recommendation,
    risk: rec.risk,
    confidence: rec.confidence,
    recommendation: rec,
    rows: concentration.rows,
    data: [{ source: 'portfolio', metric: 'assetSharePct', value: concentration.assetSharePct }],
    suggestions: ['بفروشم؟', 'اگر این دارایی ۳۰٪ بریزد چه می‌شود؟', 'یک هشدار قیمت تنظیم کن']
  });
}

async function analyzeLoanSafety(record, results, state) {
  const lending = liveResult(stepResult(results, 'lending', 'read'));
  const position = lending?.positions?.[0];
  if (!position) return questionResponse('برای بررسی امنیت وام، باید پوزیشن وام (وثیقه و بدهی) وصل باشد.', ['lending']);
  const risk = lendingRisk(position);
  const rec = loanSafetyRecommendation({ lendingRisk: risk });
  return analysisResponse({
    intentType: record.intentType,
    message: rec.recommendation,
    risk: { healthFactor: risk.healthFactor, ltvPct: risk.ltvPct, band: risk.riskBand, distanceToLiquidationPct: risk.distanceToLiquidationPct },
    confidence: rec.confidence,
    recommendation: rec,
    rows: [{
      label: 'Collateral', value: fmtUsd(risk.collateralUsd)
    }, {
      label: 'Borrowed', value: fmtUsd(risk.borrowedUsd)
    }, {
      label: 'Health Factor', value: risk.healthFactor
    }, {
      label: 'Borrow APR', value: position.borrowAprPct != null ? `${position.borrowAprPct}٪` : '—'
    }],
    card: {
      type: 'LOAN_STATUS',
      collateralUsd: risk.collateralUsd,
      borrowedUsd: risk.borrowedUsd,
      healthFactor: risk.healthFactor,
      borrowAprPct: position.borrowAprPct ?? null,
      riskBand: risk.riskBand
    },
    suggestions: ['چقدر دیگر می‌توانم وام بگیرم؟', 'اگر وثیقه ۲۰٪ بریزد چه می‌شود؟']
  });
}

async function analyzeWhatIf(record, results, state, entities) {
  const asset = entities.asset || state.activePage?.selectedAsset || 'BTC';
  const dropPct = entities.percent ?? 30;
  const scenario = scenarioShock(state, { asset, dropPct });
  if (scenario.dataStatus !== 'live') return questionResponse('سناریو به پرتفوی متصل نیاز دارد.', ['portfolio']);
  const rec = whatIfRecommendation({ scenario });
  return analysisResponse({
    intentType: record.intentType,
    message: rec.recommendation,
    risk: rec.risk,
    confidence: rec.confidence,
    recommendation: rec,
    rows: [
      { label: 'قبل از شوک', value: fmtUsd(scenario.beforeUsd) },
      { label: 'بعد از شوک', value: fmtUsd(scenario.afterUsd) },
      { label: 'زیان', value: fmtUsd(scenario.lossUsd) }
    ],
    card: { type: 'WHAT_IF', ...scenario },
    data: rec.data,
    suggestions: ['چطور ریسک را کم کنم؟', 'یک هشدار قیمت تنظیم کن']
  });
}

async function analyzeMarket(record, results) {
  const markets = liveResult(stepResult(results, 'markets', 'read'));
  if (!markets) return errorResponse({ intentType: record.intentType, message: 'داده بازار در دسترس نیست.', status: 'DATA_UNAVAILABLE', error: 'MARKETS_UNAVAILABLE' });
  const top = markets.coins.slice(0, 6).map((c) => ({ symbol: c.symbol, priceUsd: c.priceUsd, change24hPct: c.change24hPct, volumeUsd: c.volumeUsd }));
  return analysisResponse({
    intentType: record.intentType,
    message: `وضعیت بازار: ${top.map((c) => `${c.symbol} ${fmtUsd(c.priceUsd)} (${c.change24hPct ?? '—'}٪)`).join('، ')}.`,
    confidence: 0.9,
    rows: top,
    data: [{ source: 'markets', metric: 'coins', value: markets.count }],
    suggestions: ['سیگنال‌ها را نشان بده', 'اخبار مهم چیست؟']
  });
}

async function analyzeSignals(record, results, entities) {
  const signals = liveResult(stepResult(results, 'signals', 'read'));
  const news = liveResult(stepResult(results, 'news', 'read'));
  const futures = liveResult(stepResult(results, 'futures', 'read'));
  if (!signals) return errorResponse({ intentType: record.intentType, message: 'سیگنالی قابل ساخت نیست — داده بازار در دسترس نیست.', status: 'DATA_UNAVAILABLE', error: 'SIGNALS_UNAVAILABLE' });
  // §30: signal + news + funding combined into ONE intelligence row per asset.
  const combined = signals.rows.slice(0, 6).map((s) => {
    const newsRow = news?.items?.find((i) => String(i.title || '').toUpperCase().includes(s.symbol));
    const funding = futures?.rows?.find((r) => String(r.asset || '').toUpperCase().startsWith(s.symbol));
    return {
      symbol: s.symbol, momentum: s.momentum, volatility: s.volatility, change24hPct: s.change24hPct,
      fundingAprPct: funding?.fundingAprPct ?? null,
      news: newsRow ? { title: newsRow.title, source: newsRow.source } : null
    };
  });
  return analysisResponse({
    intentType: record.intentType,
    message: combined.length
      ? `هوش بازار (${entities.asset || 'کل بازار'}): ${combined.map((c) => `${c.symbol} ${c.momentum}`).join('، ')}.`
      : 'برای این دارایی داده سیگنال نداریم.',
    confidence: 0.75,
    rows: combined,
    data: [
      { source: 'signals', metric: 'rows', value: combined.length },
      ...(news ? [{ source: 'news', metric: 'items', value: news.items.length }] : []),
      ...(futures ? [{ source: 'futures', metric: 'venues', value: futures.rows.length }] : [])
    ],
    suggestions: ['BTC زیاد دارم؟', 'اخبار مهم چیست؟']
  });
}

async function analyzeNews(record, results, entities) {
  const news = liveResult(stepResult(results, 'news', 'read'));
  if (!news) return errorResponse({ intentType: record.intentType, message: 'هیچ فید خبری در دسترس نیست.', status: 'DATA_UNAVAILABLE', error: 'NEWS_UNAVAILABLE' });
  const rows = news.items.slice(0, 8).map((i) => ({ title: i.title, source: i.source, at: i.at, url: i.url }));
  return analysisResponse({
    intentType: record.intentType,
    message: entities.asset
      ? `${rows.length} خبر مرتبط با ${entities.asset} پیدا شد.`
      : `${rows.length} خبر اخیر ثبت شد.`,
    confidence: 0.85,
    rows,
    data: [{ source: 'news', metric: 'items', value: news.items.length }],
    suggestions: ['سیگنال‌ها را نشان بده', 'تاثیرش روی پرتفوی من چیست؟']
  });
}

async function analyzeGoals(record, results, state, entities) {
  const goals = liveResult(stepResult(results, 'goals', 'read'));
  const portfolio = liveResult(stepResult(results, 'portfolio', 'read'));
  const goalTarget = entities.amountUsd;
  if (record.intentType === 'GOAL_CREATE') {
    if (!goalTarget) return questionResponse('هدف مالی را با عدد بگویید، مثلاً: «می‌خواهم تا ۲ سال دیگر به ۱۰۰ هزار دلار برسم».', ['goalTarget']);
    const current = Number(portfolio?.totalValueUsd) || 0;
    const gap = Math.max(0, goalTarget - current);
    return analysisResponse({
      intentType: record.intentType,
      message: current > 0
        ? `برای هدف ${fmtUsd(goalTarget)} با پرتفوی فعلی ${fmtUsd(current)}، فاصله ${fmtUsd(gap)} است. برای ساخت برنامه، هدف را در ماژول Goals ثبت می‌کنم (نیازمند تایید).`
        : `هدف ${fmtUsd(goalTarget)} ثبت شد؛ پرتفوی متصل نیست — بعد از اتصال، برنامه ساخته می‌شود.`,
      confidence: 0.7,
      rows: [{ label: 'هدف', value: fmtUsd(goalTarget) }, { label: 'دارایی فعلی', value: fmtUsd(current) }, { label: 'فاصله', value: fmtUsd(gap) }],
      data: [{ source: 'portfolio', metric: 'totalValueUsd', value: current }],
      suggestions: ['برنامه‌اش را بساز', 'با ماهی ۵۰۰ دلار چقدر طول می‌کشد؟']
    });
  }
  const rows = goals?.goals?.length ? goals.goals.map((g) => ({ title: g.title || g.name || 'goal', target: g.targetUsd ?? g.target ?? null, status: g.status })) : [];
  return analysisResponse({
    intentType: record.intentType,
    message: rows.length ? `${rows.length} هدف فعال دارید.` : 'هنوز هدفی ثبت نشده است.',
    confidence: 0.85,
    rows,
    suggestions: ['می‌خواهم تا ۲ سال دیگر به ۱۰۰ هزار دلار برسم']
  });
}

/* -------------------------------------------------------------------------- */
/* execution intents → actions behind the confirmation gate                   */
/* -------------------------------------------------------------------------- */

/**
 * §18/§13 — SLOT FILLING, THE MISSING HALF OF THE CONFIRMATION GATE.
 * -------------------------------------------------------------------------
 * `executionIntent` used to open the confirmation gate on whatever it had.
 * A message of just "سواپ کن" therefore produced an ACTION card for
 * `{asset:null, targetAsset:null, amountUsd:null}` — the user could press
 * "تایید و ادامه" on an operation with no asset, no amount and no network.
 * Policy passed it because nothing in it was *invalid*, only absent.
 *
 * This gate runs BEFORE quote/prepare and turns "parameter missing" into a
 * QUESTION that keeps the intent alive (status AWAITING_INPUT + the missing
 * slots stored on the record), so a follow-up message such as "USDC" or
 * "۵۰ دلار" fills the gap instead of starting from zero.
 */
const EXECUTION_SLOTS = Object.freeze({
  SWAP: ['asset', 'targetAsset', 'amountUsd'],
  SELL: ['asset', 'targetAsset', 'amountUsd'],
  BUY: ['asset', 'targetAsset', 'amountUsd'],
  BRIDGE: ['asset', 'amountUsd', 'toChain'],
  SWAP_AND_BRIDGE: ['asset', 'targetAsset', 'amountUsd', 'toChain'],
  FUTURES_OPEN: ['asset', 'amountUsd', 'leverage'],
  FUTURES_CLOSE: ['asset'],
  DYDX_ORDER: ['asset', 'amountUsd']
});

/**
 * §7 — DEFAULTS THE USER MAY NOT KNOW THEY NEEDED.
 * The quote build returned `BAD_FROM_CHAIN` for every chat order that did not
 * name a network, because `fromChain`/`toChain` reached the cross-chain engine
 * as null. Nothing about the user's request was wrong: the chain simply has a
 * default (the app's own default network, BSC) and the SAME chain is the
 * obvious destination for a same-chain swap. Resolved here and REPORTED in
 * params.assumed so the confirmation card can say what was assumed rather
 * than pretending the user said it.
 */
export function resolveExecutionDefaults({ intentType, params = {} }) {
  const assumed = [];
  let network = params.network;
  if (!network) { network = DEFAULT_NETWORK_CHAIN_ID; assumed.push('network'); }
  let toChain = params.toChain;
  if (intentType === 'SWAP' || intentType === 'SELL' || intentType === 'BUY') {
    const chain = Number(network);
    if (Number.isFinite(chain) && chain > 0) toChain = chain;
  }
  if (intentType === 'BRIDGE' || intentType === 'SWAP_AND_BRIDGE') {
    /* understanding.js files a spoken bridge destination under `network`
       ("به آربیتروم ببر" → network:'arbitrum'), not `toChain`. Falling back
       to it here keeps the user's own words instead of reporting a missing
       destination they already said. */
    if (toChain == null) toChain = params.network || null;
    if (toChain == null) { assumed.push('toChain'); }
  }
  return { params: { ...params, network, fromChain: network, toChain }, assumed };
}

const SLOT_LABEL_FA = Object.freeze({
  asset: 'دارایی مبدأ',
  targetAsset: 'دارایی مقصد',
  amountUsd: 'مبلغ (دلار)',
  network: 'شبکه',
  toChain: 'شبکه مقصد',
  leverage: 'اهرم'
});

/**
 * @returns {{missing: string[], params: object}|{complete: true, params: object}}
 * `entities` is what understanding/resolveContext produced; `page` is the
 * page context. A symbol the user is looking at (page.selectedAsset) fills
 * the source asset, exactly like §7 page awareness does elsewhere.
 */
export function fillExecutionSlots({ intentType, entities = {}, page = null }) {
  const slots = EXECUTION_SLOTS[intentType] || [];
  const BROADCAST_TO = ['BRIDGE', 'SWAP_AND_BRIDGE'];
  const spokenNetwork = entities.network || page?.selectedNetwork || null;
  const params = {
    asset: entities.asset || page?.selectedAsset || null,
    targetAsset: entities.targetAsset || null,
    amountUsd: entities.amountUsd ?? null,
    network: BROADCAST_TO.includes(intentType) ? (entities.fromNetwork || page?.selectedNetwork || null) : spokenNetwork,
    /* For a bridge the destination is what the user names; a same-chain
       swap's destination is derived (resolveExecutionDefaults). */
    toChain: entities.toChain || entities.newNetwork || (BROADCAST_TO.includes(intentType) ? spokenNetwork : null),
    leverage: entities.leverage ?? null,
    side: entities.side || null
  };
  const filled = (slot) => {
    if (slot === 'amountUsd') return Number.isFinite(Number(params.amountUsd)) && Number(params.amountUsd) > 0;
    if (slot === 'leverage') return Number.isFinite(Number(params.leverage)) && Number(params.leverage) > 0;
    return params[slot] != null && String(params[slot]).trim() !== '';
  };
  return { missing: slots.filter((s) => !filled(s)), params };
}

/** The Persian question that names EXACTLY the slots the operation needs. */
export function slotQuestion(intentType, missing) {
  const labels = missing.map((m) => SLOT_LABEL_FA[m] || m);
  const example = intentType === 'BRIDGE'
    ? '«۵۰ دلار USDC را به Arbitrum ببر»'
    : intentType === 'FUTURES_OPEN'
      ? '«۵۰ دلار BTC با اهرم ۵»'
      : '«۵۰ دلار USDC را به ETH تبدیل کن»';
  return questionResponse(
    `برای ساخت این ${intentType === 'BRIDGE' ? 'بریج' : intentType === 'FUTURES_OPEN' ? 'پوزیشن' : 'معامله'}، این موارد لازم است: ${labels.join('، ')}. هیچ تراکنشی ساخته نشد. مثال: ${example}`,
    missing
  );
}

/**
 * Futures Engine v3 (§18): a leveraged order is never created from an
 * ambiguous sentence. Missing market or size → QUESTION. Provider read-only or
 * unavailable → the honest Persian fallback, no action. Otherwise the preview
 * carries the engine's fee breakdown, risk verdict and route so the user
 * confirms exactly what the On-Chain tab will sign.
 */
function futuresIntent(record, results, entities, page) {
  const quoteRes = stepResult(results, 'futures', 'quote');
  const quote = quoteRes?.ok ? quoteRes.result : null;
  const asset = entities.asset || page?.selectedAsset || null;
  if (!quoteRes || (!quoteRes.ok && ['MARKET_REQUIRED', 'SIZE_REQUIRED'].includes(quoteRes.error))) {
    const missing = !asset ? ['market'] : [entities.amountUsd == null ? 'amountUsd' : null, entities.leverage == null ? 'leverage' : null].filter(Boolean);
    const text = !asset
      ? 'روی کدام بازار؟ نام بازار (مثلاً BTC یا XAU) را بگویید یا تب آن‌چین را باز کنید.'
      : 'مبلغ وثیقه (به دلار) و اهرم را مشخص کنید؛ مثلاً «۵۰ دلار با اهرم ۵». بدون این دو، هیچ پوزیشنی ساخته نمی‌شود.';
    return { done: true, response: questionResponse(text, missing.length ? missing : ['market']) };
  }
  if (!quoteRes.ok) {
    const code = String(quoteRes.error || 'PROVIDER_UNAVAILABLE');
    const msg = code === 'PROVIDER_READ_ONLY' || quoteRes.detail === 'این بازار در حال حاضر فقط برای مشاهده در دسترس است.'
      ? 'این بازار در حال حاضر فقط برای مشاهده در دسترس است.'
      : code === 'MARKET_NOT_LISTED'
        ? `بازار ${asset || ''} روی پروتکل‌های آن‌چین فعال فهرست نشده است. بازار دیگری انتخاب کنید.`
        : `پروتکل فیوچرز در این لحظه در دسترس نیست (${code}). هیچ سفارشی ساخته نشد؛ می‌توانید بعداً دوباره تلاش کنید.`;
    return { done: true, response: errorResponse({ intentType: record.intentType, message: msg, status: quoteRes.status || 'PROVIDER_ERROR', error: code, recovery: quoteRes.recovery || null, safeStop: Boolean(quoteRes.securityStop) }) };
  }
  if (!quote.executable) {
    const msg = quote.userMessage || 'این قابلیت هنوز برای محیط Production پیکربندی نشده است.';
    return { done: true, response: analysisResponse({ intentType: record.intentType, message: `${msg} قیمت ${quote.market.symbol}: ${fmtUsd(quote.market.mid)} · ریسک: ${quote.risk.riskLevel} (${quote.risk.riskScore}/100).`, confidence: 0.9, rows: [{ label: 'market', value: quote.market.symbol }, { label: 'mid', value: quote.market.mid }, { label: 'providerStatus', value: quote.providerStatus }], data: [{ source: 'futures', metric: 'providerStatus', value: quote.providerStatus }], suggestions: ['تب آن‌چین را باز کن', 'ریسک این پوزیشن چقدر است؟'] }) };
  }
  if (quote.risk?.blocked) {
    return { done: true, response: errorResponse({ intentType: record.intentType, message: `موتور ریسک این سفارش را مسدود کرد: ${quote.risk.blockReasons.join('، ')}. اندازه، اهرم یا حد ضرر را تغییر دهید؛ هیچ تراکنشی ساخته نشد.`, status: 'POLICY', error: 'RISK_BLOCKED', recovery: { strategy: 'ADJUST_INPUT', risk: quote.risk } }) };
  }
  return { done: false, quote };
}

async function executionIntent(record, results, state, entities, page) {
  const module = record.intentType === 'BRIDGE' ? 'bridge'
    : ['FUTURES_OPEN', 'FUTURES_CLOSE'].includes(record.intentType) ? 'futures'
    : record.intentType === 'DYDX_ORDER' ? 'dydx'
    : 'swap';
  const operation = 'prepare';
  const filled = fillExecutionSlots({ intentType: record.intentType, entities, page }).params;
  const { params: slotParams, assumed } = resolveExecutionDefaults({ intentType: record.intentType, params: filled });
  const actionParams = {
    asset: slotParams.asset,
    targetAsset: slotParams.targetAsset,
    amountUsd: slotParams.amountUsd,
    network: slotParams.network,
    fromChain: slotParams.fromChain,
    toChain: slotParams.toChain,
    assumed,
    ...(module === 'futures' ? { leverage: entities.leverage ?? null, side: entities.side || 'long', provider: 'ostium' } : {})
  };
  let futuresPreview = null;
  if (module === 'futures') {
    const gate = futuresIntent(record, results, entities, page);
    if (gate.done) {
      record.response = gate.response;
      record.status = gate.response.mode === 'QUESTION' || gate.response.mode === 'ANSWER' ? INTENT_STATUS.COMPLETED : INTENT_STATUS.ERROR;
      return gate.response;
    }
    futuresPreview = gate.quote;
  }
  /* §18 — DO NOT OPEN THE GATE ON AN INCOMPLETE ORDER. */
  const slots = fillExecutionSlots({ intentType: record.intentType, entities, page });
  /* Network has a safe, DISCLOSED default (§7): when this very message
     supplied assets + amount (or is continuing a slot conversation), a
     missing network must not keep the order stuck in a question loop —
     resolveExecutionDefaults records the assumption on the action instead. */
  const suppliedNow = Array.isArray(record.slotsFilledNow) ? record.slotsFilledNow : [];
  const completedByMessage = suppliedNow.includes('amountUsd')
    && suppliedNow.some((k) => ['asset', 'targetAsset', 'toChain'].includes(k));
  /* A SELL/BUY sells/buys INTO a quote asset or the network's native token,
     so `targetAsset` is optional there by definition — requiring it asked the
     user for a destination a market order does not have. */
  const optionalForSide = ['SELL', 'BUY'].includes(record.intentType) ? ['targetAsset'] : [];
  /* "۵۰ دلار USDC" + a spoken destination is a complete instruction even
     when the crypto leg's destination token was not named: any DEX route
     picks it. Requiring a targetAsset here refused a request the user had
     fully expressed. */
  if (record.intentType === 'SWAP_AND_BRIDGE' && suppliedNow.includes('asset') && suppliedNow.includes('amountUsd')) {
    optionalForSide.push('targetAsset');
  }
  const blocking = (completedByMessage ? slots.missing.filter((m) => m !== 'network') : slots.missing)
    .filter((m) => !optionalForSide.includes(m));
  if (blocking.length) {
    record.missingSlots = slots.missing;
    record.status = INTENT_STATUS.AWAITING_INPUT;
    record.awaitingSlots = { intentType: record.intentType, filled: slots.params, at: nowMs() };
    /* Persist it too, so a follow-up that lands on another instance still
       continues the same order; handleIntent uses the durable copy. */
    await updateMemory(record.owner, { awaitingSlots: record.awaitingSlots });
    /* The intent record itself must be persisted as well: this branch RETURNS,
       so the write at the end of handleIntent never runs for the single most
       common serverless case (a question the user has not answered yet). */
    await saveIntent(record).catch(() => {});
    return slotQuestion(record.intentType, blocking);
  }
  await updateMemory(record.owner, { awaitingSlots: null });

  const quoteRes = stepResult(results, module, 'quote');
  const quote = liveResult(quoteRes) || null;

  const { action, deduplicated, durable: dedupeDurable, lease: dedupeLease } = await createAction({
    intentId: record.intentId,
    module,
    operation,
    params: actionParams,
    requiresConfirmation: true,
    verificationRequired: true,
    requestId: record.requestId,
    owner: record.owner
  });

  /*
   * A DUPLICATE IN FLIGHT. Another instance claimed this exact requestId a
   * moment ago and is building the same order. Creating a second action here is
   * precisely what the lease exists to prevent, so the honest response is to
   * say so and point at the one already running — not to open a second card.
   */
  if (!action) {
    record.status = INTENT_STATUS.AWAITING_CONFIRMATION;
    record.response = {
      mode: 'ANSWER',
      intentType: record.intentType,
      confidence: 0.99,
      message: 'این درخواست همین حالا در حال پردازش است و کارت تأیید آن ساخته شده. برای جلوگیری از ثبت دوبارهٔ سفارش، سفارش تکراری ساخته نشد. اگر کارت را نمی‌بینید، چند لحظه صبر کنید و صفحه را بازخوانی کنید.',
      deduplicated: true,
      duplicateReason: dedupeLease || 'DUPLICATE_IN_FLIGHT'
    };
    mark(record, 'DUPLICATE_SUPPRESSED');
    await rememberTurn(record.owner, record, record.response);
    return { intentId: record.intentId, status: record.status, state: record.state, response: record.response, plan: [], duplicate: true };
  }

  record.pendingActionId = action.actionId;
  record.executionRequired = true;
  record.verificationRequired = true;
  record.confirmationRequired = true;
  record.status = INTENT_STATUS.AWAITING_CONFIRMATION;
  record.risk = quote?.quote?.estimate ? { estGasUsd: quote.quote.estimate.gasCosts?.[0]?.amount?.usd ?? null } : {};
  recordPendingAction(record.owner, actionSummary(action));
  /* The confirmation card is about to be shown. THIS is the state a follow-up
     request must be able to read on another instance. */
  await saveIntent(record).catch(() => {});

  const amountTxt = actionParams.amountUsd ? `${fmtUsd(actionParams.amountUsd)} ` : '';
  const assetTxt = actionParams.asset || 'دارایی انتخابی';
  const targetTxt = actionParams.targetAsset ? ` به ${actionParams.targetAsset}` : (actionParams.network ? ` به ${actionParams.network}` : '');
  const quoteTxt = quote?.quote
    ? ` نرخ زنده دریافت شد: خروجی تخمینی ${quote.quote.estimate?.toAmountMin ?? quote.quote.estimate?.toAmount ?? '—'} ${quote.quote.tool || ''}`.trim()
    : quoteRes && !quoteRes.ok ? ` نقل‌قول زنده در دسترس نیست (${quoteRes.error}) — پس از تایید دوباره تلاش می‌شود.` : '';
  const dedupeTxt = deduplicated ? ' (درخواست تکراری بود؛ همان عملیات قبلی بازگردانده شد و معامله جدیدی ساخته نشد)' : '';

  if (futuresPreview) {
    const f = futuresPreview;
    record.risk = { riskScore: f.risk.riskScore, riskLevel: f.risk.riskLevel, liquidationDistancePct: f.risk.liquidationDistancePct, warnings: f.risk.warnings };
    const feeTxt = f.fee ? `کارمزد پروتکل ${f.fee.protocol.known ? fmtUsd(f.fee.protocol.feeUsd) : 'نامشخص'} + کارمزد FBT ${fmtUsd(f.fee.fbt.feeUsd)} (${f.fee.fbt.bps} bps) + کارمزد شبکه (در کیف پول)` : '';
    const liqTxt = f.risk.liquidationDistancePct != null ? ` فاصله تا لیکویید ≈ ${f.risk.liquidationDistancePct.toFixed(2)}٪.` : '';
    return actionResponse({
      intentType: record.intentType,
      message: `پیش‌نمایش پوزیشن ${f.order.side === 'short' ? 'شورت' : 'لانگ'} ${f.market.symbol} روی ${f.provider} — وثیقه ${fmtUsd(f.order.collateralUsd)} × اهرم ${f.order.leverage} = ${fmtUsd(f.order.notionalUsd)} اسمی، قیمت مرجع ${fmtUsd(f.market.mid)}. ${feeTxt}. ریسک: ${f.risk.riskLevel} (${f.risk.riskScore}/100).${liqTxt}${dedupeTxt} برای ساخت تراکنش تایید کنید؛ امضا فقط در کیف پول شما و در تب آن‌چین انجام می‌شود.`,
      action,
      quote: { futures: f },
      plan: record.plan,
      note: f.risk.warnings.length ? `هشدارها: ${f.risk.warnings.join('، ')}` : null
    });
  }

  /* Say what was ASSUMED, never let a default masquerade as user input. */
  const assumedBits = [];
  if (assumed.includes('network')) assumedBits.push('شبکه پیش‌فرض FBT (BSC)');
  if (assumed.includes('toChain')) assumedBits.push('شبکه مقصد');
  const assumedTxt = assumedBits.length ? ` (${assumedBits.join(' و ')} در نظر گرفته شد.)` : '';
  return actionResponse({
    intentType: record.intentType,
    message: `آماده اجرا: ${module === 'swap' ? 'سواپ' : module === 'bridge' ? 'بریج' : module === 'futures' ? 'پوزیشن فیوچرز' : 'سفارش dYdX'} — ${amountTxt}${assetTxt}${targetTxt}.${quoteTxt}${assumedTxt}${dedupeTxt} برای اجرا تایید کنید؛ هیچ تراکنشی بدون تایید شما امضا نمی‌شود.`,
    action,
    quote,
    plan: record.plan
  });
}

/* -------------------------------------------------------------------------- */
/* the pipeline itself                                                         */
/* -------------------------------------------------------------------------- */

export async function handleIntent({ message, owner, requestId = null, page = null, context = null }) {
  /* §34 — replayed requestId returns the SAME intent, never a second one. */
  if (requestId && byRequestId.has(requestId)) {
    const existing = intents.get(byRequestId.get(requestId));
    if (existing) return { intentId: existing.intentId, deduplicated: true, status: existing.status, response: existing.response, state: existing.state };
  }

  const record = createIntentRecord({ owner, message, requestId });
  publish('INTENT_RECEIVED', { intentId: record.intentId, owner }, { source: 'pipeline' });
  const trace = record.trace;

  try {
    /* UNDERSTAND */
    mark(record, 'UNDERSTANDING');
    const { type, entities, confidence } = understanding(message);
    record.intentType = type;
    record.entities = entities;
    trace.push({ stage: 'UNDERSTAND', at: nowMs(), intentType: type, confidence });

    /* CONTEXT RESOLUTION (§5, §6, §7) */
    mark(record, 'CONTEXT_RESOLUTION');
    const pageCtx = normalizePageContext(page);
    if (pageCtx) {
      const s = getSession(owner);
      s.page = pageCtx;
    }
    const memory = await getMemory(owner);
    const resolvedCtx = resolveContext({ message, entities, memory, page: pageCtx });
    /* A resolved CLARIFICATION must not be overridden by the remembered
       "which asset?" question from an earlier turn: resolveContext has just
       given the intent its asset back (§42-C), and inheriting slots on top
       would re-open the question the user already answered. */
    const resolvedByContext = Boolean(resolvedCtx.intentHint?.kind);
    /* §18 SLOT CONTINUATION: if the previous turn asked for parameters, a
       short follow-up ("۵۰ دلار", "USDC") must fill them instead of being
       re-planned from zero — otherwise the user can never complete an order
       that started with a bare verb. Only slots the user did NOT supply this
       turn are inherited, so nothing overrides a fresh value. */
    /* The answer to "where did my half-finished order go?" is the previous
       intent record itself: a QUESTION turn returns before rememberTurn, so
       the durable memory may not carry awaitingSlots yet. Both sources are
       consulted; durable memory first, then the last intent of this owner. */
    const pending = !resolvedByContext && (memory.awaitingSlots
      || (memory.lastIntent?.status === INTENT_STATUS.AWAITING_INPUT
        ? getIntent(memory.lastIntent.intentId)?.awaitingSlots || null
        : null));
    if (pending && pending.intentType) {
      const slotTypes = Object.keys(EXECUTION_SLOTS);
      /* A message that clearly starts a NEW operation replaces the pending
         one; anything else (a bare "USDC", "۵۰ دلار", "بله") continues it. */
      const continues = type === 'GENERIC'
        || (type === pending.intentType && slotTypes.includes(type))
        || type === 'PORTFOLIO_ANALYSIS'; /* "بفروشم؟"-style anaphora keeps its own path */
      if (continues) {
        const carried = { ...resolvedCtx.resolved };
        /* Three layers, weakest last: this turn's message → what the slot
           question already captured (`filled`) → the entities the PREVIOUS
           turn resolved (e.g. "BTC" inherited by "بفروشم؟"). Without the
           third layer the answer "۵۰ دلار" dropped the asset the user had
           just been shown, and the order re-asked for it. */
        for (const [k, v] of Object.entries(pending.filled || {})) {
          if (carried[k] == null || carried[k] === '') carried[k] = v;
        }
        for (const [k, v] of Object.entries(memory.lastEntities || {})) {
          if (carried[k] == null || carried[k] === '') carried[k] = v;
        }
        resolvedCtx.resolved = carried;
        record.intentType = pending.intentType;
        resolvedCtx.inheritedFrom.push('slots:lastIntent');
      } else {
        await updateMemory(owner, { awaitingSlots: null });
      }
    }
    record.entities = resolvedCtx.resolved;
    record.context = { page: pageCtx, inheritedFrom: resolvedCtx.inheritedFrom, memoryHint: resolvedCtx.intentHint };
    trace.push({ stage: 'CONTEXT_RESOLUTION', at: nowMs(), inherited: resolvedCtx.inheritedFrom });

    /* "انجامش بده" with a pending confirmation → resume, don't re-plan. */
    if (resolvedCtx.intentHint?.kind === 'CONFIRM_PENDING') {
      const pendingConfirm = memory.pendingConfirmation;
      const target = pendingConfirm?.intentId ? getIntent(pendingConfirm.intentId) : null;
      if (target && target.status === INTENT_STATUS.AWAITING_CONFIRMATION) {
        return confirmIntent(owner, target.intentId, { viaMessage: true });
      }
    }
    /* How many slots the CURRENT message filled on its own — the slot gate
       treats "the user just completed this order" as sufficient even when a
       parameter with a safe default (the network) is still unset. */
    record.slotsFilledNow = Object.keys(entities || {}).filter((k) => {
      const v = entities[k];
      if (k === 'amountUsd' || k === 'leverage' || k === 'percent') return Number(v) > 0;
      return v != null && String(v).trim() !== '';
    });
    if (resolvedCtx.needsClarification && !resolvedCtx.resolved.asset) {
      const resp = questionResponse('روی کدام دارایی؟ نام دارایی را بگویید یا اول صفحه آن را باز کنید.', ['asset']);
      record.response = resp;
      record.status = INTENT_STATUS.AWAITING_INPUT;
      record.awaitingSlots = {
        intentType: record.intentType,
        /* Whatever was resolved is already known; only the rest is asked. */
        filled: {
          asset: resolvedCtx.resolved.asset ?? null,
          targetAsset: resolvedCtx.resolved.targetAsset ?? null,
          amountUsd: resolvedCtx.resolved.amountUsd ?? null,
          network: resolvedCtx.resolved.network ?? null,
          toChain: resolvedCtx.resolved.toChain ?? null,
          leverage: resolvedCtx.resolved.leverage ?? null,
          side: resolvedCtx.resolved.side ?? null
        },
        at: nowMs()
      };
      /* Also put the question on the conversation memory so the answer can
         resume THIS operation instead of being re-planned as a generic
         message (see the slot-continuation block in handleIntent). */
      await updateMemory(owner, { awaitingSlots: record.awaitingSlots });
      mark(record, 'AWAITING_INPUT');
      const turn = await rememberTurn(owner, record, resp);
      /* Re-assert after rememberTurn: that call is also what writes
         lastIntent, and its patch must not be able to drop awaitingSlots.
         Cheap (memory + at most one durable write) and makes the ordering
         between the two writers irrelevant. */
      await updateMemory(owner, { ...turn, awaitingSlots: record.awaitingSlots });
      await saveIntent(record).catch(() => {});
      return { intentId: record.intentId, status: record.status, response: resp, state: record.state };
    }

    /* STATE INSPECTION — read the real unified state (§4) */
    mark(record, 'STATE_INSPECTION');
    if (context && typeof context === 'object') {
      // Client truth (wallet/portfolio/positions) arrives with the request.
      const { ingestClientData } = await import('./stateStore.js');
      ingestClientData(owner, context);
    }
    const state = await assembleState(owner);
    trace.push({ stage: 'STATE_INSPECTION', at: nowMs(), lastUpdated: state.lastUpdated });

    /* DISCOVER CAPABILITIES + PLAN */
    mark(record, 'PLANNING');
    const capabilities = await capabilityReport({ owner });
    record.context.capabilities = Object.fromEntries(Object.entries(capabilities).map(([k, v]) => [k, v.status]));
    const plan = planForIntent(record.intentType, { entities: record.entities, state, page: pageCtx });
    record.plan = plan;
    record.requiredModules = [...new Set(plan.map((s) => s.module))];
    record.requiredTools = plan.map((s) => `${s.module}.${s.operation}`);
    record.confirmationRequired = planRequiresConfirmation(plan);
    trace.push({ stage: 'PLANNING', at: nowMs(), steps: plan.length, confirmationRequired: record.confirmationRequired });

    /* POLICY CHECK up front (§33) */
    mark(record, 'POLICY_CHECK');
    const sec = securityScan({ action: { amountUsd: record.entities.amountUsd, recipient: record.entities.recipient }, state });
    if (sec.length) {
      record.status = INTENT_STATUS.SAFE_STOP;
      record.response = errorResponse({ intentType: record.intentType, message: 'این عملیات به دلیل بررسی امنیتی متوقف شد. برای جلوگیری از انتقال اشتباه، تراکنش اجرا نشد.', status: 'SAFE_STOP', error: sec[0].code, safeStop: true });
      mark(record, 'SAFE_STOP');
      publish('SECURITY_STOP', { intentId: record.intentId, code: sec[0].code }, { source: 'pipeline' });
      await rememberTurn(owner, record, record.response);
      return { intentId: record.intentId, status: record.status, response: record.response, state: record.state };
    }

    /* RUN READ/PREPARE STEPS through the tool router */
    mark(record, 'QUOTE');
    const { auto } = splitPlan(plan);
    const ctx = { owner, clientData: getSession(owner).clientData, page: pageCtx };
    const run = await runAutoSteps(record, auto, ctx);
    record.toolResults = run.results;
    trace.push({ stage: 'AUTO_STEPS', at: nowMs(), ok: run.ok, failedStep: run.failedStep ? `${run.failedStep.module}.${run.failedStep.operation}` : null });

    if (!run.ok) {
      const f = run.failure;
      record.status = INTENT_STATUS.ERROR;
      record.response = errorResponse({ intentType: record.intentType, message: 'اجرای این درخواست با خطا مواجه شد.', status: f.status, error: f.error, recovery: f.recovery || null, safeStop: Boolean(f.securityStop) });
      mark(record, f.securityStop ? 'SAFE_STOP' : 'ERROR');
      await rememberTurn(owner, record, record.response);
      return { intentId: record.intentId, status: record.status, response: record.response, state: record.state };
    }

    /* STATE-BOUND ANSWERS OR THE CONFIRMATION GATE */
    mark(record, 'SIMULATION');
    const execTypes = ['SWAP', 'SELL', 'BUY', 'BRIDGE', 'SWAP_AND_BRIDGE', 'FUTURES_OPEN', 'FUTURES_CLOSE', 'DYDX_ORDER'];
    let response;
    if (execTypes.includes(record.intentType)) {
      response = await executionIntent(record, run.results, state, record.entities, pageCtx);
    } else {
      mark(record, 'EXECUTION'); // read-only intents "execute" their analysis here
      switch (record.intentType) {
        case 'PORTFOLIO_ANALYSIS': response = await analyzePortfolio(record, run.results, state); break;
        case 'CONCENTRATION_CHECK': response = await analyzeConcentration(record, run.results, state, record.entities); break;
        case 'LOAN_SAFETY': response = await analyzeLoanSafety(record, run.results, state); break;
        case 'BORROW': case 'LEND': case 'REPAY': response = await analyzeLoanSafety(record, run.results, state); break;
        case 'WHAT_IF': response = await analyzeWhatIf(record, run.results, state, record.entities); break;
        case 'MARKET_OVERVIEW': response = await analyzeMarket(record, run.results); break;
        case 'SIGNALS_BRIEF': response = await analyzeSignals(record, run.results, record.entities); break;
        case 'NEWS_BRIEF': response = await analyzeNews(record, run.results, record.entities); break;
        case 'GOAL_CREATE': case 'GOAL_PROGRESS': response = await analyzeGoals(record, run.results, state, record.entities); break;
        case 'RISK_REVIEW': response = await analyzePortfolio(record, run.results, state); break;
        case 'REBALANCE': response = await analyzePortfolio(record, run.results, state); break;
        case 'TRANSACTION_STATUS': {
          const tx = liveResult(stepResult(run.results, 'transactions', 'read'));
          response = tx
            ? analysisResponse({ intentType: record.intentType, message: 'تراکنش پیدا شد.', confidence: 0.9, rows: [{ label: 'status', value: tx.transaction?.status || tx.transaction?.executionStatus || 'UNKNOWN' }] })
            : questionResponse('برای بررسی تراکنش، شناسه یا آدرس کیف پول لازم است.', ['txId']);
          break;
        }
        default: {
          /* GENERIC: answer ONLY with what the real state can say. */
          const caps = record.context.capabilities || {};
          const available = Object.entries(caps).filter(([, v]) => v === 'AVAILABLE').map(([k]) => k).slice(0, 8);
          response = questionResponse(
            `درخواست شما به یک عملیات مشخص نگاشت نشد.${available.length ? ` ماژول‌های در دسترس: ${available.join('، ')}.` : ''} مثال‌های قابل اجرا: «پرتفوی من را بررسی کن»، «500 دلار USDC را به ETH تبدیل کن»، «وضعیت وامم چطوره؟».`,
            ['intent']
          );
        }
      }
      record.status = INTENT_STATUS.COMPLETED;
    }

    /* sanity: never ship a forbidden generic phrase (§20) */
    if (response?.message) {
      const lower = String(response.message).toLowerCase();
      if (FORBIDDEN_GENERIC_PHRASES.some((p) => lower.includes(p.toLowerCase()))) {
        response = { ...response, message: `${response.message} (داده لازم برای این بخش در دسترس نبود.)` };
      }
    }

    record.response = response;
    /* Clear the pending slots ONLY on a terminal state. The order is still
       alive in two non-terminal ones, and clearing there was a real bug:
         · AWAITING_CONFIRMATION — waiting for the user to confirm
         · AWAITING_INPUT        — waiting for the user to answer the question
       Leaving them behind after COMPLETED/ERROR made the NEXT, unrelated
       message inherit an order from ten minutes ago. */
    if (![INTENT_STATUS.AWAITING_CONFIRMATION, INTENT_STATUS.AWAITING_INPUT].includes(record.status)) {
      await updateMemory(owner, { awaitingSlots: null });
      mark(record, 'COMPLETED');
      publish('INTENT_COMPLETED', { intentId: record.intentId, type: record.intentType }, { source: 'pipeline' });
    } else {
      trace.push({ stage: 'CONFIRMATION_GATE', at: nowMs(), actionId: record.pendingActionId });
    }
    /* Persist BOTH non-terminal outcomes. AWAITING_INPUT is the one the slot
       gate produces, and it is precisely the state a follow-up word
       («۵۰ دلار USDC») must find — on whatever instance serves that word. */
    if ([INTENT_STATUS.AWAITING_CONFIRMATION, INTENT_STATUS.AWAITING_INPUT].includes(record.status)) {
      await saveIntent(record).catch(() => {});
    }
    await rememberTurn(owner, record, response);
    return {
      intentId: record.intentId,
      status: record.status,
      state: record.state,
      response,
      plan: record.plan.map((s) => ({ module: s.module, operation: s.operation, gated: s.permission === 'EXECUTE' })),
      trace: record.trace,
      capabilities: record.context.capabilities
    };
  } catch (err) {
    record.status = INTENT_STATUS.ERROR;
    record.response = errorResponse({ intentType: record.intentType, message: 'خطای داخلی در پردازش درخواست.', status: 'INTERNAL', error: String(err?.message || 'INTERNAL').slice(0, 160) });
    mark(record, 'ERROR');
    publish('INTENT_FAILED', { intentId: record.intentId, error: record.response.error }, { source: 'pipeline' });
    await rememberTurn(owner, record, record.response);
    return { intentId: record.intentId, status: record.status, response: record.response, state: record.state };
  }
}

/* ------------------------- confirmation & cancellation --------------------- */

export async function confirmIntent(owner, intentId, { viaMessage = false } = {}) {
  /* Durable read: on a serverless deploy the instance that proposed this order
     is frequently NOT the one confirming it. */
  const record = await getIntentAsync(intentId);
  if (!record) return { ok: false, status: 404, error: 'INTENT_NOT_FOUND' };
  if (record.owner !== owner) return { ok: false, status: 403, error: 'OWNER_MISMATCH' };
  if (record.status !== INTENT_STATUS.AWAITING_CONFIRMATION) {
    return { ok: false, status: 409, error: `INTENT_NOT_AWAITING_CONFIRMATION:${record.status}` };
  }
  const action = getAction(record.pendingActionId);
  if (!action) return { ok: false, status: 409, error: 'ACTION_MISSING' };

  mark(record, 'CONFIRMATION');
  transitionAction(action.actionId, 'CONFIRMED', { note: viaMessage ? 'confirmed by message' : 'confirmed by user' });

  /* re-check policy with the CURRENT state (§18: is the data fresh?) */
  const state = await assembleState(owner, { force: true });
  const policy = policyCheck({ plan: record.plan, action: action.params, state });
  if (!policy.allowed) {
    transitionAction(action.actionId, 'REJECTED', { note: policy.stopCode });
    record.status = policy.safeStop ? INTENT_STATUS.SAFE_STOP : INTENT_STATUS.ERROR;
    record.response = errorResponse({
      intentType: record.intentType,
      message: 'این عملیات به دلیل بررسی امنیتی متوقف شد. برای جلوگیری از انتقال اشتباه، تراکنش اجرا نشد.',
      status: 'SAFE_STOP', error: policy.stopCode, safeStop: policy.safeStop
    });
    mark(record, policy.safeStop ? 'SAFE_STOP' : 'ERROR');
    publish('SECURITY_STOP', { intentId, code: policy.stopCode }, { source: 'pipeline' });
    await saveIntent(record).catch(() => {});
    await rememberTurn(owner, record, record.response);
    return { ok: true, intentId, status: record.status, response: record.response };
  }

  /* EXECUTE — server-side execution is: build the unsigned tx / hand-off. */
  mark(record, 'EXECUTION');
  transitionAction(action.actionId, 'EXECUTING');
  const session = getSession(owner);
  const ctx = { owner, clientData: session.clientData, page: record.context?.page || null };
  /* Map the connected wallet onto the prepared tx input — the brain reads
     the real wallet state instead of asking the user again (§1). */
  const execInput = { ...action.params, owner };
  if (!execInput.fromAddress && session.clientData?.wallet?.evmAddresses?.length) {
    execInput.fromAddress = session.clientData.wallet.evmAddresses[0];
  }
  const exec = await runTool({
    module: action.module,
    operation: action.operation, // 'prepare' — real signing stays in the user wallet
    input: execInput,
    ctx,
    permissionGranted: 'EXECUTE',
    trace: record.trace
  });

  if (!exec.ok) {
    transitionAction(action.actionId, 'FAILED', { result: { error: exec.error, status: exec.status } });
    record.status = exec.securityStop ? INTENT_STATUS.SAFE_STOP : INTENT_STATUS.ERROR;
    const retried = (exec.attempts?.length || 1) > 1 || exec.recoveries?.length > 0;
    record.response = errorResponse({
      intentType: record.intentType,
      message: exec.securityStop
        ? 'این عملیات به دلیل بررسی امنیتی متوقف شد. برای جلوگیری از انتقال اشتباه، تراکنش اجرا نشد.'
        : `آماده‌سازی تراکنش ناموفق بود (${String(exec.error || 'PROVIDER_ERROR').slice(0, 80)}).${retried ? ' تلاش مجدد و مسیر جایگزین به‌صورت خودکار امتحان شد؛' : ''} هیچ تراکنشی ناقص ارسال نشد.`,
      status: exec.status, error: exec.error, recovery: exec.recovery || null, safeStop: Boolean(exec.securityStop)
    });
    mark(record, exec.securityStop ? 'SAFE_STOP' : 'ERROR');
    await rememberTurn(owner, record, record.response);
    return { ok: true, intentId, status: record.status, response: record.response };
  }

  /* VERIFY */
  mark(record, 'VERIFICATION');
  transitionAction(action.actionId, 'VERIFYING');
  const verify = await runTool({
    module: action.module, operation: 'verify',
    input: { ...action.params, owner, prepared: exec.result },
    ctx, permissionGranted: 'EXECUTE', trace: record.trace
  });

  /* STATE UPDATE + EVENTS (§16): refresh everything affected. */
  mark(record, 'STATE_UPDATE');
  await afterAction(owner, {
    module: action.module, operation: action.operation, result: exec.result,
    eventPayload: { intentId, actionId: action.actionId, params: action.params }
  });

  transitionAction(action.actionId, 'COMPLETED', {
    result: exec.result,
    verification: verify.ok ? verify.result : { note: 'verification pending on-chain confirmation' }
  });
  recordRecentAction(owner, actionSummary(getAction(action.actionId)));
  record.status = INTENT_STATUS.COMPLETED;

  const prepared = exec.result?.quote || exec.result || null;
  const feeInfo = prepared?.estimate?.gasCosts?.[0]?.amount?.usd;
  record.response = {
    mode: 'ACTION_RESULT',
    intentType: record.intentType,
    message: action.module === 'swap' || action.module === 'bridge'
      ? `تراکنش ${action.module === 'swap' ? 'سواپ' : 'بریج'} آماده شد و برای امضا به کیف پول شما تحویل می‌شود. سرور هیچ کلیدی را امضا نمی‌کند. پس از تایید در کیف پول، وضعیت از مسیر Verify پیگیری و تمام ماژول‌ها به‌روزرسانی می‌شوند.`
      : `عملیات ${action.module} آماده اجرا شد و به کیف پول تحویل می‌شود.`,
    action: actionSummary(getAction(action.actionId)),
    result: {
      action: `${action.module}.${action.operation}`,
      amountUsd: action.params.amountUsd ?? null,
      network: action.params.network || action.params.fromChain || null,
      feeUsd: feeInfo ?? null,
      status: 'PREPARED_FOR_WALLET',
      transaction: exec.result?.unsignedTx ? 'unsigned tx attached' : null,
      verification: verify.ok ? verify.result : { pending: true },
      finalResult: 'HANDED_TO_WALLET'
    },
    verificationRequired: true,
    suggestions: ['وضعیت تراکنش را بررسی کن', 'پرتفوی من را بررسی کن']
  };
  mark(record, 'COMPLETED');
  publish('INTENT_COMPLETED', { intentId, type: record.intentType, module: action.module }, { source: 'pipeline' });
  await rememberTurn(owner, record, record.response);
  return { ok: true, intentId, status: record.status, response: record.response, action: actionSummary(getAction(action.actionId)) };
}

export async function cancelIntent(owner, intentId) {
  const record = await getIntentAsync(intentId);
  if (!record) return { ok: false, status: 404, error: 'INTENT_NOT_FOUND' };
  if (record.owner !== owner) return { ok: false, status: 403, error: 'OWNER_MISMATCH' };
  if (record.pendingActionId) {
    const action = getAction(record.pendingActionId);
    if (action && ['PENDING', 'CONFIRMED'].includes(action.status)) transitionAction(action.actionId, 'CANCELLED');
  }
  record.status = INTENT_STATUS.CANCELLED;
  record.response = { mode: 'ANSWER', intentType: record.intentType, message: 'عملیات لغو شد. هیچ تراکنشی اجرا نشد.' };
  mark(record, 'CANCELLED');
  await updateMemory(owner, { pendingConfirmation: null, awaitingSlots: null });
  /* Persist the terminal state so a retried confirm on another instance sees
     CANCELLED (409) instead of resurrecting an order the user killed. */
  await saveIntent(record).catch(() => {});
  return { ok: true, intentId, status: record.status, response: record.response };
}

/* ------------------------------ memory of turns ---------------------------- */

async function rememberTurn(owner, record, response) {
  const portfolioAnchor = (() => {
    const rows = Array.isArray(response?.rows) ? response.rows : [];
    const card = response?.result?.card || null;
    const holdings = Array.isArray(response?.result?.holdings) ? response.result.holdings
      : Array.isArray(card?.holdings) ? card.holdings
      : Array.isArray(record?.toolResults?.portfolio?.result?.holdings) ? record.toolResults.portfolio.result.holdings
      : [];
    const total = Number(response?.totalValueUsd ?? record?.toolResults?.portfolio?.result?.totalValueUsd ?? 0);
    if (!holdings.length) return null;
    return { holdings: holdings.slice(0, 40), totalValueUsd: total, at: nowMs() };
  })();
  await updateMemory(owner, {
    lastIntent: { type: record.intentType, status: record.status, at: nowMs(), pendingAmount: record.entities?.amountUsd ?? null, intentId: record.intentId },
    lastEntities: record.entities || null,
    lastTool: record.requiredTools?.length ? record.requiredTools[record.requiredTools.length - 1] : null,
    lastResult: response?.mode === 'ANSWER' ? { mode: response.mode, confidence: response.confidence } : null,
    lastAction: record.pendingActionId ? { actionId: record.pendingActionId, module: getAction(record.pendingActionId)?.module } : null,
    lastError: response?.mode === 'ERROR_AND_RECOVERY' ? { status: response.status, error: response.error } : null,
    pendingConfirmation: record.status === INTENT_STATUS.AWAITING_CONFIRMATION
      ? { intentId: record.intentId, actionId: record.pendingActionId, at: nowMs() }
      : null,
    conversationTurn: { at: nowMs(), intentType: record.intentType, entities: record.entities, mode: response?.mode || null },
    /* §5 — the anchor for anaphora: what the answer was actually about.
       Only recorded when the turn really carried a portfolio read. */
    ...(portfolioAnchor ? { lastPortfolio: portfolioAnchor } : {})
  });
}

export function listIntents({ owner = null, limit = 20 } = {}) {
  return [...intents.values()]
    .filter((i) => (owner ? i.owner === owner : true))
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, limit)
    .map((i) => ({ intentId: i.intentId, type: i.intentType, status: i.status, state: i.state, at: i.createdAt, requestId: i.requestId }));
}

/** Test hook. */
export function resetPipeline() { intents.clear(); byRequestId.clear(); }
