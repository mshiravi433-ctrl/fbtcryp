/**
 * FBT AI — UPGRADED CENTRAL BRAIN ENGINE (Section 1 — مغز مرکزی FBT AI)
 * ---------------------------------------------------------------------------
 * Understands every user request and orchestrates the exact models, specialist
 * agents, read-only tools, semantic memory, and adaptive council needed:
 *
 *   1. تشخیص هوشمند نوع درخواست (`classifyRequest`)
 *   2. انتخاب خودکار بهترین مدل برای هر وظیفه با بودجه پیچیدگی و هزینه (`selectOptimalModels`)
 *   3. تقسیم وظایف پیچیده بین چند ایجنت (`decomposeTask`)
 *   4. مدیریت اجرای هم‌زمان ایجنت‌ها (`executeAgentsConcurrently`)
 *   5. بررسی و مقایسه نتایج ایجنت‌ها (`compareAgentResults`)
 *   6. شناسایی اختلاف و اطلاعات متناقض (`detectContradictions`)
 *   7. انتخاب نتیجه نهایی بر اساس شواهد و اعتبار منابع (`selectEvidenceBasedResult`)
 *   8. تشخیص عدم اطمینان و درخواست اطلاعات بیشتر (`assessUncertaintyAndClarify`)
 *   9. مدیریت خطا و انتخاب خودکار Provider جایگزین (`executeWithProviderFailover`)
 *  10. ثبت کامل مراحل تصمیم‌گیری (`decisionTrace`)
 *
 * Core Invariants:
 *   • NEVER invokes all models for every request: model count is strictly gated
 *     by complexity & cost (`0..1` for trivial/simple, `2` for moderate, `3..4` max for complex/critical).
 *   • Non-custodial & read-only: `canExecute: false`, `canSign: false`, `canMoveFunds: false`, `executionAuthorized: false`.
 *   • Every input/output/trace passes through `redactSecrets`.
 */

import { cachedRegExp } from '../os/regexCache.js';
import { normalizeFinancialNumberText, FINANCIAL_NUMBER_SOURCE } from '../financialNumberText.js';
import { buildSpecialistPacket } from './specialistProtocol.js';
import { cosine, embedText } from './vectorStore.js';
import { clipDeep, containsSensitiveKeyOrPhrase, redactSecrets } from './redact.js';
import { createSmartMemory } from './smartMemory.js';
import { createPerformanceLearning } from './performanceLearning.js';
import { COUNCIL_ROSTER, createAdaptiveCouncil, selectCouncilMembers } from './adaptiveCouncil.js';
import { searchKnowledge } from '../os/knowledgeCenter.js';

export const CENTRAL_BRAIN_SCHEMA = 'fbt.central-brain.v2';
export const CENTRAL_BRAIN_VERSION = '2.0.0';

/**
 * Capability, specialty, and relative cost catalogue for FBT's multi-provider fleet.
 * `costUnits`: 1 = ultra-low/free tier, 2 = economy, 3 = balanced, 5 = premium reasoning.
 */
export const MODEL_FLEET_CATALOGUE = Object.freeze({
  groq: {
    provider: 'groq',
    /* Groq retired llama-3.3-70b-versatile for free/developer tiers; the
       gateway's economy seat is the same id named here, so the plan a trace
       prints is an id that can actually answer. */
    defaultModel: 'openai/gpt-oss-20b',
    costUnits: 1,
    latencyClass: 'ultra_fast',
    specialties: { fast_general: 0.95, classification: 0.94, quant_technical: 0.72, macro_news: 0.75, strategy_design: 0.72, risk_safety: 0.70, onchain_defi: 0.70, smart_money_flow: 0.70, adversarial_critic: 0.68, synthesis_arbiter: 0.72 }
  },
  workersai: {
    provider: 'workersai',
    defaultModel: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    costUnits: 1,
    latencyClass: 'ultra_fast',
    specialties: { fast_general: 0.92, classification: 0.90, quant_technical: 0.68, macro_news: 0.70, strategy_design: 0.66, risk_safety: 0.66, onchain_defi: 0.66, smart_money_flow: 0.66, adversarial_critic: 0.62, synthesis_arbiter: 0.66 }
  },
  gemini: {
    provider: 'gemini',
    defaultModel: 'gemini-2.5-flash',
    costUnits: 2,
    latencyClass: 'fast',
    specialties: { fast_general: 0.90, macro_news: 0.94, smart_money_flow: 0.86, onchain_defi: 0.85, quant_technical: 0.84, strategy_design: 0.84, risk_safety: 0.82, adversarial_critic: 0.80, synthesis_arbiter: 0.86 }
  },
  deepseek: {
    provider: 'deepseek',
    defaultModel: 'deepseek-chat',
    costUnits: 2,
    latencyClass: 'balanced',
    specialties: { quant_technical: 0.96, onchain_defi: 0.90, strategy_design: 0.91, risk_safety: 0.89, adversarial_critic: 0.90, synthesis_arbiter: 0.89, smart_money_flow: 0.85, macro_news: 0.78, fast_general: 0.80 }
  },
  openrouter: {
    provider: 'openrouter',
    defaultModel: 'meta-llama/llama-3.3-70b-instruct',
    costUnits: 2,
    latencyClass: 'balanced',
    specialties: { macro_news: 0.90, smart_money_flow: 0.91, onchain_defi: 0.88, quant_technical: 0.86, strategy_design: 0.87, fast_general: 0.88, risk_safety: 0.84, adversarial_critic: 0.83, synthesis_arbiter: 0.87 }
  },
  mistral: {
    provider: 'mistral',
    defaultModel: 'mistral-small-latest',
    costUnits: 2,
    latencyClass: 'fast',
    specialties: { fast_general: 0.87, synthesis_arbiter: 0.84, macro_news: 0.83, strategy_design: 0.82, risk_safety: 0.80, quant_technical: 0.79, onchain_defi: 0.78, smart_money_flow: 0.78, adversarial_critic: 0.78 }
  },
  aimlapi: {
    provider: 'aimlapi',
    defaultModel: 'gpt-4o-mini',
    costUnits: 3,
    latencyClass: 'balanced',
    specialties: { strategy_design: 0.90, synthesis_arbiter: 0.90, macro_news: 0.88, smart_money_flow: 0.86, quant_technical: 0.85, onchain_defi: 0.85, risk_safety: 0.87, adversarial_critic: 0.86, fast_general: 0.85 }
  },
  anthropic: {
    provider: 'anthropic',
    defaultModel: 'claude-sonnet-4-20250514',
    costUnits: 5,
    latencyClass: 'deep',
    specialties: { risk_safety: 0.97, adversarial_critic: 0.97, synthesis_arbiter: 0.96, strategy_design: 0.93, macro_news: 0.90, onchain_defi: 0.88, quant_technical: 0.88, smart_money_flow: 0.86, fast_general: 0.75 }
  },
  openrouterfree: {
    provider: 'openrouterfree',
    defaultModel: 'nvidia/nemotron-3.5-super-vl:free',
    costUnits: 1,
    latencyClass: 'fast',
    specialties: { strategy_design: 0.91, synthesis_arbiter: 0.91, macro_news: 0.89, smart_money_flow: 0.88, quant_technical: 0.89, onchain_defi: 0.88, risk_safety: 0.89, adversarial_critic: 0.88, fast_general: 0.86 }
  },
  kilo: {
    provider: 'kilo',
    defaultModel: 'kilo-auto/efficient',
    costUnits: 3,
    latencyClass: 'fast',
    specialties: { strategy_design: 0.94, synthesis_arbiter: 0.94, macro_news: 0.91, smart_money_flow: 0.90, quant_technical: 0.92, onchain_defi: 0.91, risk_safety: 0.93, adversarial_critic: 0.92, fast_general: 0.89 }
  },
  kilofree: {
    provider: 'kilofree',
    defaultModel: 'nvidia/nemotron-3.5-super-vl:free',
    costUnits: 1,
    latencyClass: 'fast',
    specialties: { strategy_design: 0.91, synthesis_arbiter: 0.91, macro_news: 0.89, smart_money_flow: 0.88, quant_technical: 0.89, onchain_defi: 0.88, risk_safety: 0.89, adversarial_critic: 0.88, fast_general: 0.90, classification: 0.88 }
  }
});

const KNOWN_ASSETS = Object.freeze([
  ['BTC', /(?:\bbtc\b|\bbitcoin\b|بیت[\s\u200c]*کوین|بیتکوین)/i],
  /* `اتر`/`اتریوم` are Persian for ETH. `اتر\b` was dead — \b is ASCII-only —
     so a user writing «اتر» (the everyday short form) fell through to no token
     at all. The Latin alternatives keep their \b because "ether" must not match
     inside another word. */
  ['ETH', /(?:\beth\b|\bethereum\b|اتریوم|اتر)/i],
  ['SOL', /(?:\bsol\b|\bsolana\b|سولانا)/i],
  ['BNB', /(?:\bbnb\b|بایننس\s*کوین)/i],
  ['XRP', /(?:\bxrp\b|\bripple\b|ریپل)/i],
  ['TON', /(?:\bton\b|\btoncoin\b|تون[\s\u200c]*کوین)/i],
  ['ARB', /(?:\barb\b|\barbitrum\b|آربیتروم)/i],
  ['OP', /(?:\boptimism\b|اپتیمیزم)/i],
  ['BASE', /(?:\bbase\s+chain\b|شبکه\s*بیس)/i],
  ['AVAX', /(?:\bavax\b|\bavalanche\b|آوالانچ)/i],
  ['LINK', /(?:\blink\b|\bchainlink\b|چین[\s\u200c]*لینک)/i],
  ['DOGE', /(?:\bdoge\b|\bdogecoin\b|دوج[\s\u200c]*کوین|دوج)/i],
  ['PEPE', /(?:\bpepe\b|پپه)/i],
  ['USDT', /(?:\busdt\b|\btether\b|تتر)/i],
  ['USDC', /(?:\busdc\b|یو[\s\u200c]*اس[\s\u200c]*دی[\s\u200c]*سی)/i],
  ['GOLD', /(?:\bxau\b|\bgold\b|طلا|انس\s*جهانی)/i]
]);

// Whole asset names only: e.g. «اتر» must not match inside «پلاتر».
// Persian possessive/object endings keep «اتریومم» and «بیتکوینمو» usable.
const ASSET_PATTERNS = KNOWN_ASSETS.map(([symbol, re]) => [symbol,
  new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${re.source})(?:م|مو|رو|ها|هام|هامو)?(?![\p{L}\p{N}])`, 'iu')
]);

/**
 * SEAT WEIGHTS — what the brain optimises when it picks a model.
 *
 * The weights below decide whether a seat is chosen for its SPECIALTY or for
 * its PRICE. One table for every request was the old behaviour, and it made
 * the two modes lie about themselves: in «باهوش‌ترین» a cheap generalist could
 * outrank the specialist that is better at exactly this job (cost carried 12%
 * of the score and a 0.72 affinity gap could be paid for), while in «سریع» the
 * cheapest seat was not actually preferred enough to matter.
 *
 * `default` is the historical table, untouched, so a caller that says nothing
 * gets the same plan it always got.
 */
export const SEAT_WEIGHT_PROFILES = Object.freeze({
  default: Object.freeze({ affinity: 0.44, trust: 0.28, health: 0.16, cost: 0.12 }),
  /* `max`: the specialist wins unless it is much less trusted or unhealthy.
     Cost still breaks ties (6%), it just cannot buy a worse answer. */
  max: Object.freeze({ affinity: 0.54, trust: 0.26, health: 0.14, cost: 0.06 }),
  /* `swift`: the cheapest sufficient seat wins; affinity only has to clear
     «this model can do the job». */
  swift: Object.freeze({ affinity: 0.36, trust: 0.22, health: 0.18, cost: 0.24 }),
  balanced: Object.freeze({ affinity: 0.44, trust: 0.28, health: 0.16, cost: 0.12 })
});

/** The weights for a mode; an unknown/absent mode is the historical table. */
export function seatWeightsForMode(mode = null) {
  const key = String(mode || '').toLowerCase();
  return SEAT_WEIGHT_PROFILES[key] || SEAT_WEIGHT_PROFILES.default;
}

/**
 * Which model id a seat actually calls.
 *
 * `modelLadders` is the SAME flagship ladder the gateway uses (passed in by the
 * runtime from `aiIntelligence`, never imported here — this module is shipped
 * to the client and must stay server-free):
 *
 *   max      → the flagship head of the ladder, with the rest as a step-down
 *   swift    → the cheapest documented step
 *   balanced / no mode → the catalogue's historical default
 *
 * The step-down matters because a retired flagship id is one round-trip, not a
 * provider switch: the brain names the ids it will try, in order, and the
 * gateway can honour that list.
 */
export function resolveSeatModel(provider, { mode = null, modelLadders = null } = {}) {
  const base = MODEL_FLEET_CATALOGUE[provider]?.defaultModel || null;
  const ladder = Array.isArray(modelLadders?.[provider])
    ? modelLadders[provider].filter((id) => typeof id === 'string' && id.trim())
    : [];
  const key = String(mode || '').toLowerCase();

  if (!ladder.length || key === 'balanced' || !key) {
    return { model: base, modelFallbacks: [], modelSource: 'catalogue' };
  }
  if (key === 'max') {
    return { model: ladder[0], modelFallbacks: ladder.slice(1), modelSource: 'ladder_flagship' };
  }
  if (key === 'swift') {
    return { model: ladder[ladder.length - 1], modelFallbacks: [], modelSource: 'ladder_cheapest' };
  }
  return { model: base, modelFallbacks: [], modelSource: 'catalogue' };
}

export const SOURCE_CREDIBILITY_WEIGHTS = Object.freeze({
  observed_user_state: 1.00,   // Direct wallet / portfolio / quote read
  observed_market_feed: 0.92,  // Live market / smart-money / yield / macro feed
  verified_knowledge: 0.84,    // Verified FBT KB + explicit USER_SAID memory
  degraded_feed: 0.58,         // Cached / degraded feed
  unverified_inference: 0.28,  // Pure LLM prose with zero tool backing
  unsupported_numeric: 0.00    // Invented number without tool read
});

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function normalizeDigits(s = '') {
  return String(s)
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  CAPABILITY 1: تشخیص هوشمند نوع درخواست (`classifyRequest`)               */
/* ────────────────────────────────────────────────────────────────────────── */

export function classifyRequest(rawMessage = '', { userProfile = null } = {}) {
  const cleanMsg = normalizeFinancialNumberText(String(redactSecrets(String(rawMessage || ''))))
    .replace(/ي/g, 'ی').replace(/ك/g, 'ک').trim();
  const lower = cleanMsg.toLowerCase();

  const assets = [];
  for (const [sym, re] of ASSET_PATTERNS) {
    if (re.test(cleanMsg)) assets.push(sym);
  }

  // Extract USD amount if mentioned
  let amountUsd = null;
  const amtMatch = lower.match(cachedRegExp(`\\$\\s*(${FINANCIAL_NUMBER_SOURCE})\\s*(k|هزار)?`, 'iu'))
    || lower.match(cachedRegExp(`(${FINANCIAL_NUMBER_SOURCE})\\s*(هزار\\s*)?(?:دلار|usd\\b|usdt\\b|تتر)`, 'iu'));
  if (amtMatch) {
    const num = Number(String(amtMatch[1]).replace(/,/g, ''));
    if (Number.isFinite(num) && num > 0) amountUsd = num * (amtMatch[2] ? 1000 : 1);
  }

  let horizon = null;
  if (/(کوتاه[\s\u200c]*مدت|روزانه|امروز|ساعتی|اسکلپ|short[\s-]*term|intraday|scalp|today|24h)/i.test(cleanMsg)) horizon = 'SHORT_TERM';
  else if (/(میان[\s\u200c]*مدت|هفتگی|چند\s*هفته|چند\s*ماه|swing|medium[\s-]*term|weekly)/i.test(cleanMsg)) horizon = 'MEDIUM_TERM';
  else if (/(بلند[\s\u200c]*مدت|سالانه|هودل|چند\s*سال|long[\s-]*term|hodl|multi[\s-]*year)/i.test(cleanMsg)) horizon = 'LONG_TERM';

  // Domain signals
  const signals = {
    greeting: /^(?:(?:سلام|درود|وقت\s*بخیر|صبح\s*بخیر|عصر\s*بخیر|شب\s*بخیر|خوبی|چطوری|مرسی|ممنون|تشکر|خداحافظ|hi|hello|hey|thanks|thank\s+you)[\s!?.،]*)+$/i.test(cleanMsg),
    faqKnowledge: /(چیست|یعنی\s*چه|چطور\s*کار\s*می|آموزش|توضیح\s*بده|کارمزد\s*پلتفرم|غیرامانی\s*یعنی|what\s+is|how\s+does|explain)/i.test(cleanMsg),
    priceOnly: /(قیمت|چنده|چند\s*دلاره|\bprice\b)/i.test(cleanMsg),
    technical: /(تکنیکال|نمودار|چارت|حمایت|مقاومت|روند|مومنتوم|نوسان|آراس[\s\u200c]*آی|مکدی|technical|chart|trend|rsi|macd|support|resistance|volatility)/i.test(cleanMsg),
    onchain: /(آن[\s\u200c]*چین|درون[\s\u200c]*زنجیره|تی[\s\u200c]*وی[\s\u200c]*ال|نقدینگی\s*استخر|گس|تراکنش|on[\s-]*chain|tvl|liquidity\s+pool|gas)/i.test(cleanMsg),
    smartMoney: /(اسمارت[\s\u200c]*مانی|پول\s*هوشمند|نهنگ|انباشت|توزیع|ورود\s*پول\s*هوشمند|smart[\s-]*money|whale|accumulation|distribution)/i.test(cleanMsg),
    macroNews: /(اخبار|خبر|اقتصاد\s*کلان|نرخ\s*بهره|فدرال|تورم|تحریم|جنگ|چرا\s*ریخت|چرا\s*رشد|news|macro|fed|fomc|cpi|inflation|headline|why\s+did)/i.test(cleanMsg),
    defiYield: /(استیک|استیکینگ|دیفای|سود\s*سپرده|بازده|ای[\s\u200c]*پی[\s\u200c]*وای|فارمینگ|yield|apy|apr|staking|defi|vault|lending)/i.test(cleanMsg),
    portfolioWallet: /(پورتفولیو|پرتفوی|سبد\s*من|دارایی[\s\u200c]*هام|موجودی\s*(?:من|کیف)|کیف\s*پولم|کل\s*دارایی|my\s+portfolio|my\s+wallet|my\s+balance|my\s+holdings)/i.test(cleanMsg),
    risk: /(ریسک|خطر|ضرر|لیکویید|اهرم|لوریج|امنیت\s*سبد|دراداون|risk|drawdown|liquidation|leverage|exposure)/i.test(cleanMsg),
    strategyDecision: /(استراتژی|بخرم|بفروشم|نگه\s*دارم|صبر\s*کنم|سرمایه[\s\u200c]*گذاری\s*کنم|پیشنهاد\s*معاملاتی|چه\s*کار\s*کنم|پله[\s\u200c]*ای|ریبالانس|strategy|should\s+i\s+(?:buy|sell|hold|invest)|trade\s+setup|allocate|rebalance)/i.test(cleanMsg),
    executionQuote: /(سواپ|تبدیل\s*کن|بریج\s*کن|نرخ\s*تبدیل|مسیر\s*سواپ|swap|bridge|quote|convert)/i.test(cleanMsg),
    comparison: /(مقایسه|کدام\s*بهتر|یا\s+|در\s*برابر|\bvs\.?\b|\bversus\b|compare|better\s+than)/i.test(cleanMsg)
  };

  const activeDomainCount = [
    signals.technical,
    signals.onchain,
    signals.smartMoney,
    signals.macroNews,
    signals.defiYield,
    signals.portfolioWallet,
    signals.risk,
    signals.strategyDecision,
    signals.executionQuote
  ].filter(Boolean).length;

  // Determine primary request category
  let category = 'FACTUAL_KNOWLEDGE';
  if (!cleanMsg || cleanMsg.length < 2) category = 'AMBIGUOUS_INCOMPLETE';
  else if (signals.greeting) category = 'SOCIAL_CHITCHAT';
  else if (activeDomainCount >= 3 || (signals.strategyDecision && activeDomainCount >= 2) || (signals.comparison && assets.length >= 2 && activeDomainCount >= 1)) {
    category = 'MULTI_DOMAIN_COMPLEX';
  } else if (signals.portfolioWallet) category = 'PORTFOLIO_AUDIT';
  else if (signals.executionQuote) category = 'EXECUTION_PLANNING';
  else if (signals.strategyDecision) category = 'TRADING_STRATEGY';
  else if (signals.defiYield) category = 'DEFI_YIELD';
  else if (signals.smartMoney) category = 'SMART_MONEY_FLOW';
  else if (signals.onchain) category = 'ONCHAIN_ANALYSIS';
  else if (signals.macroNews) category = 'MACRO_NEWS_IMPACT';
  else if (signals.risk) category = 'RISK_ASSESSMENT';
  else if (signals.technical) category = 'TECHNICAL_ANALYSIS';
  else if (signals.priceOnly && assets.length > 0) category = 'PRICE_LOOKUP';
  else if (signals.faqKnowledge) category = 'FACTUAL_KNOWLEDGE';
  else if (/^(بخرم|بفروشم|الان\s*خوبه|پیشنهاد\s*بده|چی\s*بخرم|سرمایه[\s\u200c]*گذاری\s*کنم|should\s+i\s+buy|what\s+to\s+buy)[\s?؟!]*$/i.test(cleanMsg)) {
    category = 'AMBIGUOUS_INCOMPLETE';
  } else if (assets.length > 0) {
    category = 'TECHNICAL_ANALYSIS';
  }

  // Complexity score (0..100)
  let score = 10;
  if (signals.greeting) score = 5;
  else {
    score += activeDomainCount * 18;
    score += Math.min(20, assets.length * 8);
    if (signals.comparison) score += 14;
    if (signals.strategyDecision) score += 20;
    if (signals.portfolioWallet || signals.executionQuote) score += 16;
    if (amountUsd && amountUsd >= 5000) score += 15;
    if (/(اهرم|لوریج|کل\s*سرمایه|کل\s*پول|leverage|margin|all[\s-]*in)/i.test(cleanMsg)) score += 18;
    if (cleanMsg.length > 180) score += 8;
  }
  score = clamp(score, 0, 100);

  let complexity = 'SIMPLE';
  if (score <= 12 || category === 'SOCIAL_CHITCHAT') complexity = 'TRIVIAL';
  else if (score <= 34 && !signals.strategyDecision) complexity = 'SIMPLE';
  else if (score <= 58) complexity = 'MODERATE';
  else if (score <= 80) complexity = 'COMPLEX';
  else complexity = 'CRITICAL';

  // Cost budget gating (NEVER invoke all models!)
  const costBudget = complexity === 'TRIVIAL'
    ? 'ZERO_MODEL_OR_ULTRA_CHEAP'
    : complexity === 'SIMPLE'
      ? 'ECONOMY_SINGLE_MODEL'
      : complexity === 'MODERATE'
        ? 'BALANCED_DUAL_MODEL'
        : 'DEEP_SELECTIVE_COUNCIL';

  // Required read-only tools
  const requiredTools = new Set();
  if (assets.length > 0 || signals.priceOnly || signals.technical || signals.strategyDecision || category === 'MULTI_DOMAIN_COMPLEX') {
    requiredTools.add('fbt_get_market_snapshot');
  }
  if (signals.smartMoney || category === 'MULTI_DOMAIN_COMPLEX') requiredTools.add('fbt_get_signals');
  if (signals.macroNews || category === 'MULTI_DOMAIN_COMPLEX') {
    requiredTools.add('fbt_get_news');
    if (/(نرخ\s*بهره|فدرال|تورم|دلار|طلا|کلان|macro|fed|cpi|dxy|gold)/i.test(cleanMsg)) {
      requiredTools.add('fbt_get_macro_snapshot');
    }
  }
  if (signals.defiYield || signals.onchain) requiredTools.add('fbt_get_yields');
  if (signals.portfolioWallet || (signals.risk && userProfile)) {
    requiredTools.add('fbt_get_portfolio');
    requiredTools.add('fbt_get_wallet_state');
  }
  if (signals.executionQuote && assets.length >= 2) requiredTools.add('fbt_get_quote_preview');

  const requiresToolTruth = signals.portfolioWallet || signals.priceOnly || signals.executionQuote;
  const isDistress = (
    /(?:حالم\s*بد|ناراحتم|ترسیدم|پریشونم|داغونم|خسته\s*شدم|panic|scared|terrified|lost\s+everything)/i.test(cleanMsg)
    && /(?:ضرر|باخت|بفروشم|خروج|همشو|همه\s*چیمو|همه\s*پولمو|sell|loss|lose)/i.test(cleanMsg)
  ) || /(?:همشو|همه\s*چیمو|همه\s*پولمو|کل\s*سرمایه.{0,12}بفروشم|sell\s*everything|liquidate\s*all)/i.test(cleanMsg);
  const isDiscovery = /(?:ارز|توکن|کوین|گزینه).{0,28}(?:معرفی\s*کن|پیشنهاد\s*بده|چی\s*خوبه)|(?:معرفی\s*کن|پیشنهاد\s*بده).{0,28}(?:ارز|توکن|کوین)|(?:what|which)\s+(?:coin|token|asset)\s+(?:should\s+i|to)\s+buy|(?:suggest|recommend)\s+(?:a\s+)?(?:low[\s-]*risk\s+)?(?:coin|token|asset)/i.test(cleanMsg)
    && amountUsd == null;

  return {
    category,
    complexity,
    complexityScore: score,
    costBudget,
    language: /[\u0600-\u06FF]/.test(cleanMsg) ? 'fa' : 'en',
    entities: {
      assets,
      amountUsd,
      horizon,
      isComparison: signals.comparison,
      isDistress,
      isDiscovery
    },
    activeDomainCount,
    requiredTools: [...requiredTools],
    requiresToolTruth,
    needsCouncil: ['MODERATE', 'COMPLEX', 'CRITICAL'].includes(complexity) && !['SOCIAL_CHITCHAT', 'FACTUAL_KNOWLEDGE'].includes(category)
  };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  CAPABILITY 2: انتخاب خودکار بهترین مدل (Cost & Complexity Aware)          */
/* ────────────────────────────────────────────────────────────────────────── */

export function selectOptimalModels({
  classification,
  subTasks = [],
  availableProviders = null, // array of provider IDs; defaults to configured or full fleet
  providerHealth = {},       // { [provider]: { healthy: boolean, errorRate: 0..1 } }
  trustWeights = {},         // { [provider]: 0.35..1.65 } from PerformanceLearning
  /* 'max' | 'balanced' | 'swift' | null. Null = historical behaviour. */
  intelligenceMode = null,
  /* { provider: [modelId, …] } — the gateway's flagship ladders, passed in by
     the server runtime. Absent → the catalogue default, exactly as before. */
  modelLadders = null
} = {}) {
  const fleetIds = Array.isArray(availableProviders)
    ? [...new Set(availableProviders)].filter((id) => MODEL_FLEET_CATALOGUE[id])
    : Object.keys(MODEL_FLEET_CATALOGUE);

  const weights = seatWeightsForMode(intelligenceMode);
  const complexity = classification?.complexity || 'SIMPLE';
  // Strict model count budget by complexity!
  const maxDistinctModels = complexity === 'TRIVIAL'
    ? 0
    : complexity === 'SIMPLE'
      ? 1
      : complexity === 'MODERATE'
        ? 2
        : complexity === 'CRITICAL'
          ? 4
          : 3;

  // Max per-call cost unit allowed by budget
  const maxCostUnits = complexity === 'TRIVIAL'
    ? 1
    : complexity === 'SIMPLE'
      ? 2
      : complexity === 'MODERATE'
        ? 3
        : 5;

  if (maxDistinctModels === 0 || fleetIds.length === 0) {
    return {
      maxModelBudget: maxDistinctModels,
      selectedModels: [],
      taskAssignments: {},
      skippedModels: fleetIds.map((p) => ({
        provider: p,
        reason: maxDistinctModels === 0 ? 'TRIVIAL_REQUEST_ZERO_LLM_COST_SAVING' : 'NO_PROVIDER_CONFIGURED'
      })),
      estimatedCostUnits: 0,
      seatPolicy: { intelligenceMode: intelligenceMode || null, weights: { ...weights }, modelRule: 'none' }
    };
  }

  function rankForSpecialty(specialty = 'fast_general', allowPremium = false) {
    return fleetIds
      .map((id) => {
        const spec = MODEL_FLEET_CATALOGUE[id];
        const healthInfo = providerHealth[id] || { healthy: true, errorRate: 0 };
        if (healthInfo.healthy === false) return null;
        const costCap = allowPremium ? 5 : maxCostUnits;
        const overBudgetPenalty = spec.costUnits > costCap ? (spec.costUnits - costCap) * 0.25 : 0;
        const affinity = spec.specialties[specialty] ?? spec.specialties.fast_general ?? 0.7;
        const trust = clamp(Number(trustWeights[id] ?? 1.0), 0.35, 1.65);
        const healthScore = 1 - clamp(Number(healthInfo.errorRate || 0), 0, 1);
        const costEfficiency = (6 - spec.costUnits) / 5; // prefers cheaper when quality is equal
        const totalScore = affinity * weights.affinity
          + (trust / 1.4) * weights.trust
          + healthScore * weights.health
          + costEfficiency * weights.cost
          - overBudgetPenalty;
        const seat = resolveSeatModel(id, { mode: intelligenceMode, modelLadders });
        return {
          provider: id,
          model: seat.model || spec.defaultModel,
          modelFallbacks: seat.modelFallbacks,
          modelSource: seat.modelSource,
          catalogueDefaultModel: spec.defaultModel,
          costUnits: spec.costUnits,
          latencyClass: spec.latencyClass,
          specialty,
          affinity,
          trustWeight: trust,
          score: Math.round(totalScore * 10000) / 10000
        };
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score);
  }

  const effectiveTasks = subTasks.length
    ? subTasks
    : [{
      taskId: 'primary_response',
      agentId: 'primary_responder',
      specialty: complexity === 'SIMPLE' ? 'fast_general' : 'synthesis_arbiter'
    }];

  const chosenSet = new Map(); // provider -> modelDescriptor
  const taskAssignments = {};

  for (const task of effectiveTasks) {
    const ranked = rankForSpecialty(task.specialty || 'fast_general', complexity === 'CRITICAL');
    if (!ranked.length) continue;

    // Pick highest-scoring model, respecting maxDistinctModels cap across the whole turn!
    let primary = ranked[0];
    if (!chosenSet.has(primary.provider) && chosenSet.size >= maxDistinctModels) {
      // Reuse the best already-selected model for this specialty to stay strictly within cost budget!
      const fromChosen = ranked.find((r) => chosenSet.has(r.provider));
      if (fromChosen) primary = fromChosen;
    } else {
      chosenSet.set(primary.provider, primary);
    }

    const fallbacks = ranked
      .filter((r) => r.provider !== primary.provider)
      .slice(0, 3)
      .map((r) => ({ provider: r.provider, model: r.model, modelFallbacks: r.modelFallbacks || [], score: r.score }));

    taskAssignments[task.taskId] = {
      taskId: task.taskId,
      agentId: task.agentId,
      primaryProvider: primary.provider,
      primaryModel: primary.model,
      primaryModelFallbacks: primary.modelFallbacks || [],
      primaryModelSource: primary.modelSource || 'catalogue',
      selectionScore: primary.score,
      trustWeight: primary.trustWeight,
      costUnits: primary.costUnits,
      fallbackChain: fallbacks
    };
  }

  const selectedModels = [...chosenSet.values()];
  const skippedModels = fleetIds
    .filter((id) => !chosenSet.has(id))
    .map((id) => ({
      provider: id,
      model: MODEL_FLEET_CATALOGUE[id]?.defaultModel,
      costUnits: MODEL_FLEET_CATALOGUE[id]?.costUnits,
      reason: providerHealth[id]?.healthy === false
        ? 'PROVIDER_UNHEALTHY_CIRCUIT_OPEN'
        : MODEL_FLEET_CATALOGUE[id]?.costUnits > maxCostUnits
          ? `EXCEEDS_${complexity}_COST_BUDGET`
          : `NOT_NEEDED_CAP_${maxDistinctModels}_MODELS`
    }));

  return {
    maxModelBudget: maxDistinctModels,
    selectedModels,
    taskAssignments,
    skippedModels,
    estimatedCostUnits: selectedModels.reduce((s, m) => s + m.costUnits, 0),
    /* Why these seats: the weights the brain optimised and the rule it used to
       name a model id. Published so the trace explains the plan instead of
       only listing it. */
    seatPolicy: {
      intelligenceMode: intelligenceMode || null,
      weights: { ...weights },
      modelRule: intelligenceMode === 'max'
        ? 'ladder_flagship_with_stepdown'
        : (intelligenceMode === 'swift' ? 'ladder_cheapest_step' : 'catalogue_default')
    }
  };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  CAPABILITY 3: تقسیم وظایف پیچیده بین چند ایجنت (`decomposeTask`)          */
/* ────────────────────────────────────────────────────────────────────────── */

export function decomposeTask({ classification, message = '', learningGuidance = null, forceCouncilMembers = null } = {}) {
  const councilPlan = selectCouncilMembers({
    classification,
    message,
    learningGuidance,
    forceMembers: forceCouncilMembers
  });

  if (!councilPlan.councilRequired) {
    const specialty = classification.category === 'TECHNICAL_ANALYSIS'
      ? 'quant_technical'
      : classification.category === 'MACRO_NEWS_IMPACT'
        ? 'macro_news'
        : 'fast_general';
    return {
      multiAgent: false,
      councilPlan,
      subTasks: [{
        taskId: 'task_direct_1',
        wave: 1,
        agentId: 'direct_analyst',
        roleFa: 'تحلیلگر مستقیم مغز مرکزی',
        roleEn: 'Direct Brain Analyst',
        specialty,
        tools: classification.requiredTools || [],
        dependsOn: [],
        objective: `پاسخ مستقیم و کم‌هزینه به درخواست (${classification.category})`
      }]
    };
  }

  const subTasks = councilPlan.selectedMembers.map((m, idx) => {
    const spec = COUNCIL_ROSTER[m.memberId];
    const wave1Ids = councilPlan.selectedMembers.filter((x) => x.wave === 1).map((x) => `task_${x.memberId}`);
    const dependsOn = m.wave === 1
      ? []
      : m.wave === 2
        ? wave1Ids
        : [...wave1Ids, ...(councilPlan.selectedMembers.some((x) => x.wave === 2) ? ['task_decision_critic'] : [])];

    return {
      taskId: `task_${m.memberId}`,
      order: idx + 1,
      wave: m.wave,
      agentId: m.memberId,
      roleFa: spec.roleFa,
      roleEn: spec.roleEn,
      specialty: spec.preferredSpecialty,
      tools: spec.tools,
      facets: spec.facets,
      dependsOn,
      selectionReason: m.reason,
      objective: spec.descriptionFa
    };
  });

  return {
    multiAgent: subTasks.length > 1,
    councilPlan,
    subTasks
  };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  CAPABILITY 4 & 9: اجرای هم‌زمان ایجنت‌ها + انتخاب خودکار Provider جایگزین */
/* ────────────────────────────────────────────────────────────────────────── */

export async function executeWithProviderFailover({
  assignment,
  invokeProvider, // async ({ provider, model, prompt, agentId, timeoutMs }) => { text, stance, confidence, model }
  prompt,
  agentId,
  timeoutMs = 4500,
  onProviderError = null,
  signal = null,
  budget = null
} = {}) {
  if (!assignment || typeof invokeProvider !== 'function') {
    return {
      ok: false,
      usedFallbackDeterministic: true,
      provider: 'deterministic-specialist',
      model: 'fbt-deterministic-v2',
      failoverUsed: false,
      attemptedProviders: [],
      errorTrail: []
    };
  }

  const candidates = [
    { provider: assignment.primaryProvider, model: assignment.primaryModel },
    ...(assignment.fallbackChain || [])
  ].filter((c) => c?.provider);

  const attemptedProviders = [];
  const errorTrail = [];

  const deadline = Date.now() + Math.max(1, timeoutMs);
  for (let i = 0; i < Math.min(candidates.length, 4); i++) {
    if (signal?.aborted || Date.now() >= deadline) break;
    const remainingMs = Math.max(1, deadline - Date.now());
    const ctrl = new AbortController();
    const abort = () => ctrl.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const cand = candidates[i];
    attemptedProviders.push(cand.provider);
    let timer = null, timedOut = false;
    try {
      const res = await Promise.race([
        invokeProvider({
          provider: cand.provider,
          model: cand.model,
          prompt,
          agentId,
          timeoutMs: remainingMs,
          signal: ctrl.signal, budget
        }),
        new Promise((_, reject) => {
          timer = setTimeout(() => { timedOut = true; ctrl.abort(); reject(new Error(`PROVIDER_TIMEOUT_${timeoutMs}MS`)); }, remainingMs);
        })
      ]);
      const text = String(res?.text ?? res?.reply ?? res?.summary ?? '').trim();
      if (!text) throw new Error('EMPTY_PROVIDER_RESPONSE');

      return {
        ok: true,
        text: String(redactSecrets(text)),
        stance: res?.stance || null,
        action: res?.action || null,
        confidence: res?.confidence ?? null,
        ...(Array.isArray(res?.evidenceCited) ? { evidenceCited: res.evidenceCited, risks: res.risks || [], limits: res.limits || [], outputValidation: res.outputValidation || null } : {}),
        provider: cand.provider,
        model: res?.model || cand.model,
        failoverUsed: i > 0,
        failoverHops: i,
        attemptedProviders,
        errorTrail
      };
    } catch (err) {
      const errMsg = String(err?.message || err).slice(0, 140);
      errorTrail.push({ provider: cand.provider, error: errMsg });
      if (timedOut || signal?.aborted || err?.localBudget || ['AI_BUSY', 'AI_DEADLINE', 'ABORTED'].includes(err?.reasonCode)) break;
      if (typeof onProviderError === 'function') {
        onProviderError(cand.provider, errMsg);
      }
    } finally {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }

  return {
    ok: false,
    usedFallbackDeterministic: true,
    provider: 'deterministic-specialist',
    model: 'fbt-deterministic-v2',
    failoverUsed: attemptedProviders.length > 0,
    failoverHops: attemptedProviders.length,
    attemptedProviders,
    errorTrail
  };
}

/**
 * Bounded concurrent executor across parallel agent tasks inside a wave.
 */
export async function executeAgentsConcurrently(tasks = [], workerFn, { maxConcurrency = 4, taskTimeoutMs = 5000 } = {}) {
  if (!tasks.length) return [];
  const results = new Array(tasks.length);
  let cursor = 0;

  async function runWorker() {
    while (cursor < tasks.length) {
      const idx = cursor;
      cursor += 1;
      const task = tasks[idx];
      const started = Date.now();
      let timer = null;
      try {
        const value = await Promise.race([
          workerFn(task, idx),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`AGENT_TIMEOUT_${taskTimeoutMs}MS`)), taskTimeoutMs);
          })
        ]);
        results[idx] = { ok: true, taskId: task.taskId, agentId: task.agentId, durationMs: Date.now() - started, output: value };
      } catch (err) {
        results[idx] = {
          ok: false,
          taskId: task.taskId,
          agentId: task.agentId,
          durationMs: Date.now() - started,
          error: String(err?.message || err).slice(0, 160)
        };
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
  }

  const workers = Array.from({ length: Math.min(Math.max(1, maxConcurrency), tasks.length) }, () => runWorker());
  await Promise.all(workers);
  return results;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  CAPABILITIES 5 & 6: مقایسه نتایج ایجنت‌ها و شناسایی تناقض‌ها              */
/* ────────────────────────────────────────────────────────────────────────── */

export function compareAgentResults(agentOutputs = []) {
  const valid = agentOutputs.filter((a) => a && a.summary);
  if (!valid.length) {
    return {
      comparedCount: 0,
      stanceDistribution: {},
      semanticSimilarityAvg: 0,
      agreementScore: 0,
      pointsOfAgreement: []
    };
  }

  const stanceDistribution = {};
  for (const a of valid) {
    const st = String(a.stance || 'neutral').toLowerCase();
    stanceDistribution[st] = (stanceDistribution[st] || 0) + 1;
  }

  // Pairwise semantic similarity using dense bilingual semantic embeddings
  const vectors = valid.map((a) => embedText(a.summary));
  let pairSum = 0;
  let pairs = 0;
  for (let i = 0; i < vectors.length; i++) {
    for (let j = i + 1; j < vectors.length; j++) {
      pairSum += Math.max(0, cosine(vectors[i], vectors[j]));
      pairs += 1;
    }
  }
  const semanticSim = pairs > 0 ? pairSum / pairs : 1;
  const maxStanceVotes = Math.max(...Object.values(stanceDistribution));
  const stanceAgreement = maxStanceVotes / valid.length;
  const agreementScore = Math.round((stanceAgreement * 0.65 + semanticSim * 0.35) * 1000) / 1000;

  const pointsOfAgreement = [];
  for (const [st, cnt] of Object.entries(stanceDistribution)) {
    if (cnt >= 2) {
      const aligned = valid.filter((a) => String(a.stance || 'neutral').toLowerCase() === st);
      pointsOfAgreement.push({
        stance: st,
        agents: aligned.map((a) => a.memberId || a.agentId),
        summary: `هم‌سویی ${cnt} ایجنت (${aligned.map((a) => a.roleFa || a.agentId).join('، ')}) روی وضعیت «${st}».`
      });
    }
  }

  return {
    comparedCount: valid.length,
    stanceDistribution,
    semanticSimilarityAvg: Math.round(semanticSim * 1000) / 1000,
    stanceAgreement: Math.round(stanceAgreement * 1000) / 1000,
    agreementScore,
    pointsOfAgreement
  };
}

/**
 * NUMERIC CLAIMS — a number, its unit, and WHOSE number it is.
 *
 * The old extractor compared every percentage any agent mentioned against every
 * other percentage, across topics. That produced the two failures this fixes:
 *
 *   1. a FALSE conflict: «کارمزد رفت‌وبرگشت ۱٫۴٪» against «بازده هدف ۱۸٪» was
 *      reported as agents disagreeing about the same quantity — they were
 *      talking about different things entirely;
 *   2. a MISSED conflict: `checkSpread` returned after the first divergent pair,
 *      so a council that disagreed about both price and return reported one.
 *
 * A claim now carries a subject: the asset in its sentence (when any) plus the
 * nearest domain keyword BEFORE the number (price, return, drawdown, risk, fee,
 * probability, position). Two numbers are compared only when both subject and
 * unit match — the same quantity, stated differently.
 */
const CLAIM_DOMAINS = Object.freeze([
  ['price', /(?:\bprice\b|\bquote\b|\bmark\b|قیمت|نرخ|کوت\s*شدن)/i],
  ['return', /(?:\breturn\b|\byield\b|\bapr\b|\bapy\b|\bprofit\b|بازده|سود\s*دهی|سوددهی|بهره)/i],
  ['drawdown', /(?:\bdrawdown\b|\bmax(?:imum)?\s+loss\b|\bloss\b|دراودان|حداکثر\s*افت|افت|ضرر)/i],
  ['risk', /(?:\brisk\b|\bvolatil\w*|\bvar\b|ریسک|نوسان)/i],
  ['fee', /(?:\bfee\b|\bcommission\b|\bslippage\b|کارمزد|اسلیپیج|کمیسیون)/i],
  ['probability', /(?:\bprobability\b|\bchance\b|\blikelihood\b|احتمال)/i],
  ['position', /(?:\bposition\b|\ballocation\b|\bsize\b|پوزیشن|تخصیص|سرمایه|حجم)/i]
]);

const DOMAIN_LABELS_FA = Object.freeze({
  price: 'قیمت',
  return: 'بازده',
  drawdown: 'حداکثر افت',
  risk: 'ریسک',
  fee: 'کارمزد',
  probability: 'احتمال',
  position: 'اندازهٔ پوزیشن',
  rate: 'نرخ',
  amount: 'مبلغ'
});

/** «BTC:price» → «قیمت BTC» — a label a Persian reader can act on. */
function subjectLabelFa(subject = '') {
  const [assetPart, domainPart] = String(subject).split(':');
  const asset = assetPart && assetPart !== 'general' ? assetPart.toUpperCase() : '';
  const domain = DOMAIN_LABELS_FA[domainPart] || domainPart || 'مقدار';
  return asset ? `${domain} ${asset}` : domain;
}

function assetsInText(text = '') {
  const found = [];
  for (const [symbol, re] of KNOWN_ASSETS) {
    if (re.test(text)) found.push(symbol);
  }
  return found;
}

/** The sentence a character index falls in (Persian and Latin terminators). */
function sentenceAround(text, index) {
  const bounds = [];
  const re = /[.!?؟؛\n]/g;
  let m;
  while ((m = re.exec(text))) bounds.push(m.index);
  const start = bounds.filter((b) => b < index).pop();
  const end = bounds.find((b) => b >= index);
  return text.slice(start == null ? 0 : start + 1, end == null ? text.length : end);
}

/** The domain keyword closest to the number — before it wins over after it. */
function nearestDomain(text, index) {
  let best = null;
  for (const [name, re] of CLAIM_DOMAINS) {
    const scan = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    let m;
    while ((m = scan.exec(text))) {
      const isBefore = m.index + m[0].length <= index;
      const distance = isBefore
        ? index - (m.index + m[0].length)
        : Math.max(0, m.index - index) + 40; // a quantified "price rises 4%"
      if (!best || distance < best.distance) best = { name, distance };
      if (m[0].length === 0) scan.lastIndex += 1;
    }
  }
  return best ? best.name : null;
}

/**
 * Every meaningful number in a text, with its unit and subject.
 * Counters (۲ سناریو, 3 months) are excluded: they are not claims about the
 * market, and comparing them would manufacture conflicts ("3 scenarios vs
 * 2 scenarios").
 */
export function extractNumberClaims(text = '') {
  /* `normalizeDigits` maps Persian/Arabic DIGITS; the Persian thousands and
     decimal separators are separate code points (٬ U+066C, ٫ U+066B), so
     «۶۸٬۰۰۰» became 68 — a ten-thousand-fold error in a price claim. */
  const norm = normalizeDigits(String(text || ''))
    .replace(/\u066C/g, ',')
    .replace(/\u066B/g, '.');
  const claims = [];
  const re = /(?:\$\s*)?([0-9][0-9,]*(?:\.[0-9]+)?)\s*(%|درصد|٪|دلار|usd|تتر|تومان)?/gi;
  let m;
  while ((m = re.exec(norm))) {
    const value = Number(String(m[1]).replace(/,/g, ''));
    if (!Number.isFinite(value) || value <= 0 || value === 24 || value === 100) continue;
    const rawUnit = String(m[2] || '').toLowerCase();
    const unit = (rawUnit === '%' || rawUnit === 'درصد' || rawUnit === '٪')
      ? 'pct'
      : (rawUnit === 'دلار' || rawUnit === 'usd' || rawUnit === '$' || rawUnit === 'تتر' || rawUnit === 'تومان')
        ? 'usd'
        : (value >= 50 ? 'usd' : 'count');
    if (unit === 'count') continue;
    const sentence = sentenceAround(norm, m.index);
    const domain = nearestDomain(norm, m.index);
    const assets = assetsInText(sentence);
    claims.push({
      value,
      unit,
      domain,
      asset: assets[0] || null,
      subject: `${assets[0] || 'general'}:${domain || (unit === 'pct' ? 'rate' : 'amount')}`
    });
    if (m[0].length === 0) re.lastIndex += 1;
  }
  return claims;
}

/** Historical helper kept for callers that only need the raw numbers. */
function extractNumbers(text = '') {
  return extractNumberClaims(text).map((c) => ({ value: c.value, unit: c.unit }));
}

/**
 * Every numeric disagreement between two agents about the SAME quantity.
 *
 * Exported so a caller (and the tests) can see the full list, while
 * `detectContradictions` publishes the per-subject summary.
 */
export function findNumericConflicts(agentOutputs = []) {
  const domainAgents = (Array.isArray(agentOutputs) ? agentOutputs : [])
    .filter((a) => a && (a.memberId || a.agentId) !== 'final_arbiter');
  const parsed = domainAgents
    .map((a) => ({ agentId: a.memberId || a.agentId, claims: extractNumberClaims(a.summary || '') }))
    .filter((a) => a.claims.length > 0);

  const found = [];
  const seen = new Set();
  for (let i = 0; i < parsed.length; i++) {
    for (let j = i + 1; j < parsed.length; j++) {
      const a = parsed[i];
      const b = parsed[j];
      if (a.agentId === b.agentId) continue;
      for (const ca of a.claims) {
        for (const cb of b.claims) {
          /* Different subject or different unit = a different question. */
          if (ca.subject !== cb.subject || ca.unit !== cb.unit) continue;
          const hi = Math.max(ca.value, cb.value);
          const lo = Math.min(ca.value, cb.value);
          if (!(lo > 0)) continue;
          const spread = (hi - lo) / hi;
          const tolerance = ca.unit === 'pct' ? 0.35 : 0.15;
          if (spread <= tolerance || hi - lo < 1.5) continue;
          const key = `${ca.subject}|${lo}|${hi}|${[a.agentId, b.agentId].sort().join('|')}`;
          if (seen.has(key)) continue;
          seen.add(key);
          found.push({
            type: 'NUMERIC_CONTRADICTION',
            /* Half again as much money on the table is not a rounding detail. */
            severity: spread >= 0.5 ? 'HIGH' : 'MEDIUM',
            subject: ca.subject,
            unit: ca.unit,
            agentsA: [a.agentId],
            agentsB: [b.agentId],
            values: [ca.value, cb.value],
            spread: Math.round(spread * 1000) / 1000,
            subjectLabel: subjectLabelFa(ca.subject),
            description: `اختلاف عددی در ${subjectLabelFa(ca.subject)} (${ca.unit === 'pct' ? 'درصد' : 'مقدار دلاری'}): ${a.agentId} مقدار ${ca.value} و ${b.agentId} مقدار ${cb.value} را گزارش کرده‌اند.`
          });
        }
      }
    }
  }
  return found;
}

export function detectContradictions({ agentOutputs = [], evidence = [], userProfile = null } = {}) {
  const contradictions = [];
  const domainAgents = agentOutputs.filter((a) => (a.memberId || a.agentId) !== 'final_arbiter');

  // 1. Directional Conflict
  const bulls = domainAgents.filter((a) => a.stance === 'bullish');
  const bears = domainAgents.filter((a) => a.stance === 'bearish' || a.action === 'AVOID_REJECT');
  if (bulls.length > 0 && bears.length > 0) {
    contradictions.push({
      type: 'DIRECTIONAL_CONFLICT',
      severity: 'HIGH',
      agentsA: bulls.map((a) => a.memberId || a.agentId),
      agentsB: bears.map((a) => a.memberId || a.agentId),
      description: `تناقض جهتی: ${bulls.map((a) => a.roleFa || a.agentId).join('، ')} دیدگاه صعودی دارند اما ${bears.map((a) => a.roleFa || a.agentId).join('، ')} هشدار نزولی/رد صادر کرده‌اند.`
    });
  }

  // 2. Numeric Contradiction — SAME SUBJECT ONLY, every divergent pair, deduped
  const numericFound = findNumericConflicts(domainAgents);
  const bySubject = new Map();
  for (const c of numericFound) {
    if (!bySubject.has(c.subject)) bySubject.set(c.subject, []);
    bySubject.get(c.subject).push(c);
  }
  /* One row per subject is enough for the reviewer: two agents who disagree
     about price usually disagree about the derived return as well, and listing
     both would turn one disagreement into a wall of text. */
  for (const [, list] of bySubject) contradictions.push(list[0]);

  const usdClaims = [];
  for (const ag of domainAgents) {
    for (const c of extractNumberClaims(ag.summary || '')) {
      if (c.unit === 'usd') usdClaims.push({ agentId: ag.memberId || ag.agentId, value: c.value, subject: c.subject });
    }
  }

  // 3. Unsupported Numeric Claim when zero observed tools exist
  const observedTools = evidence.filter((e) => e.status === 'observed');
  if (observedTools.length === 0 && evidence.length > 0) {
    for (const ag of domainAgents) {
      if (usdClaims.some((c) => c.agentId === (ag.memberId || ag.agentId))) {
        contradictions.push({
          type: 'UNSUPPORTED_NUMERIC_CLAIM',
          severity: 'CRITICAL',
          agentsA: [ag.memberId || ag.agentId],
          agentsB: ['tool_truth_guard'],
          description: `ایجنت ${ag.memberId || ag.agentId} عدد قیمتی/موجودی ذکر کرده در حالی که هیچ ابزار داده‌ای مشاهده نشده است.`
        });
      }
    }
  }

  // 4. User Preference / Risk Policy Conflict
  const prefs = userProfile?.preferencesMap || {};
  if (prefs.riskTolerance === 'CONSERVATIVE' || prefs.leveragePolicy === 'NO_LEVERAGE_SPOT_ONLY') {
    for (const ag of domainAgents) {
      if (/(با\s*اهرم\s*وارد|استفاده\s*از\s*لوریج\s*توصیه|use\s+high\s+leverage|10x\s+long)/i.test(ag.summary || '')) {
        contradictions.push({
          type: 'USER_PREFERENCE_CONFLICT',
          severity: 'HIGH',
          agentsA: [ag.memberId || ag.agentId],
          agentsB: ['user_memory_profile'],
          description: `پیشنهاد ${ag.memberId || ag.agentId} با محدودیت ثبت‌شده کاربر در حافظه بلندمدت (${prefs.riskTolerance || prefs.leveragePolicy}) در تضاد است.`
        });
      }
    }
  }

  return contradictions;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  CAPABILITY 7: انتخاب نتیجه نهایی بر اساس شواهد و اعتبار منابع             */
/* ────────────────────────────────────────────────────────────────────────── */

/**
 * WHAT THE COUNCIL DISAGREED ABOUT — as a result, not as a footnote.
 *
 * `selectEvidenceBasedResult` picks one winner, and a winner is a single story
 * told over a council that may have split. A HIGH or CRITICAL contradiction is
 * therefore not only a scoring input: the answer must say so, and its
 * confidence cannot stay at a level that implies consensus.
 */
export function summarizeArbitration(contradictions = []) {
  const list = Array.isArray(contradictions) ? contradictions.filter(Boolean) : [];
  const bySeverity = (sev) => list.filter((c) => c.severity === sev);
  const critical = bySeverity('CRITICAL');
  const high = bySeverity('HIGH');
  const directionalSplit = list.find((c) => c.type === 'DIRECTIONAL_CONFLICT') || null;
  const numeric = list.filter((c) => c.type === 'NUMERIC_CONTRADICTION');
  return {
    schema: 'fbt.central-arbitration.v1',
    conflictCount: list.length,
    critical: critical.length,
    high: high.length,
    medium: bySeverity('MEDIUM').length,
    types: [...new Set(list.map((c) => c.type))],
    conflictingAgents: [...new Set(list.flatMap((c) => [...(c.agentsA || []), ...(c.agentsB || [])]))],
    directionalSplit: directionalSplit
      ? { bull: directionalSplit.agentsA || [], bear: directionalSplit.agentsB || [] }
      : null,
    numericUnresolved: numeric.map((c) => ({
      subject: c.subject,
      subjectLabel: c.subjectLabel || subjectLabelFa(c.subject),
      values: c.values,
      agents: [...(c.agentsA || []), ...(c.agentsB || [])]
    })),
    mustDisclose: critical.length + high.length > 0
  };
}

/** The one-line disclosure appended to an answer whose council was split. */
export function renderArbitrationDisclosure(arbitration, labels = {}) {
  if (!arbitration?.mustDisclose) return '';
  const name = (id) => labels[id] || id;
  const parts = [];
  const faNum = (n) => String(n).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
  const listNames = (ids = []) => {
    const names = ids.map(name);
    return names.length > 3 ? `${names.slice(0, 3).join('، ')} و ${faNum(names.length - 3)} نفر دیگر` : names.join('، ');
  };
  if (arbitration.directionalSplit) {
    const bull = listNames(arbitration.directionalSplit.bull);
    const bear = listNames(arbitration.directionalSplit.bear);
    if (bull || bear) parts.push(`جهت‌گیری یکدست نیست: ${bull || '—'} صعودی و ${bear || '—'} نزولی/محتاط است.`);
  }
  if (arbitration.numericUnresolved?.length) {
    const rows = arbitration.numericUnresolved
      .slice(0, 2)
      .map((n) => `${n.subjectLabel || subjectLabelFa(n.subject)} (${n.values.join(' در برابر ')})`)
      .join('، ');
    parts.push(`عددهای متناقض: ${rows}.`);
  }
  if (!parts.length) parts.push(`${arbitration.conflictCount} تناقض حل‌نشده در شورا ثبت شد.`);
  return `\n\n⚠️ ${parts.join(' ')}`;
}

export function selectEvidenceBasedResult({
  agentOutputs = [],
  evidence = [],
  contradictions = [],
  trustWeights = { models: {}, agents: {} }
} = {}) {
  const observedMap = new Map(evidence.map((e) => [e.facetId, e]));
  const unsupportedAgents = new Set(
    contradictions
      .filter((c) => c.type === 'UNSUPPORTED_NUMERIC_CLAIM' || c.type === 'USER_PREFERENCE_CONFLICT')
      .flatMap((c) => c.agentsA || [])
  );

  const scoredCandidates = agentOutputs
    .filter((a) => (a.memberId || a.agentId) !== 'final_arbiter')
    .map((a) => {
      const id = a.memberId || a.agentId;
      const cited = Array.isArray(a.evidenceCited) ? a.evidenceCited : [];
      let sourceCredibility = SOURCE_CREDIBILITY_WEIGHTS.unverified_inference;

      if (unsupportedAgents.has(id)) {
        sourceCredibility = SOURCE_CREDIBILITY_WEIGHTS.unsupported_numeric;
      } else if (cited.length > 0) {
        const creds = cited.map((fid) => {
          const ev = observedMap.get(fid);
          if (!ev) return SOURCE_CREDIBILITY_WEIGHTS.unverified_inference;
          if (ev.status === 'observed') {
            return (fid === 'portfolio_state' || fid === 'wallet_state' || fid === 'venue_quote')
              ? SOURCE_CREDIBILITY_WEIGHTS.observed_user_state
              : SOURCE_CREDIBILITY_WEIGHTS.observed_market_feed;
          }
          if (ev.status === 'degraded') return SOURCE_CREDIBILITY_WEIGHTS.degraded_feed;
          return 0.1;
        });
        sourceCredibility = creds.reduce((s, x) => s + x, 0) / creds.length;
      }

      const agentTrust = clamp(Number(trustWeights?.agents?.[id] ?? a.agentTrustWeight ?? 1.0), 0.35, 1.65);
      const modelTrust = clamp(Number(trustWeights?.models?.[a.provider] ?? a.modelTrustWeight ?? 1.0), 0.35, 1.65);
      const unsupportedPenalty = unsupportedAgents.has(id) ? 0.55 : 0;

      const compositeScore = Math.max(
        0,
        sourceCredibility * 0.52
        + (agentTrust / 1.5) * 0.28
        + (modelTrust / 1.5) * 0.20
        - unsupportedPenalty
      );

      return {
        agentId: id,
        roleFa: a.roleFa || id,
        stance: a.stance,
        action: a.action,
        summary: a.summary,
        provider: a.provider,
        sourceCredibility: Math.round(sourceCredibility * 1000) / 1000,
        agentTrust,
        modelTrust,
        compositeScore: Math.round(compositeScore * 10000) / 10000
      };
    })
    .sort((a, b) => b.compositeScore - a.compositeScore);

  return {
    winner: scoredCandidates[0] || null,
    rankedCandidates: scoredCandidates,
    credibilityHierarchyUsed: SOURCE_CREDIBILITY_WEIGHTS,
    /* The winner is a selection, not a consensus: say so when the council
       actually split, so no caller can present one voice as the whole room. */
    arbitration: summarizeArbitration(contradictions)
  };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  CAPABILITY 8: تشخیص عدم اطمینان و درخواست اطلاعات بیشتر                  */
/* ────────────────────────────────────────────────────────────────────────── */

export function assessUncertaintyAndClarify({
  classification,
  message = '',
  userProfile = null,
  evidence = [],
  contradictions = []
} = {}) {
  const missingSlots = [];
  const questions = [];
  const prefs = userProfile?.preferencesMap || {};
  const goals = userProfile?.goals || [];
  const assets = classification?.entities?.assets || [];
  const isDistress = Boolean(classification?.entities?.isDistress);
  const isDiscovery = Boolean(classification?.entities?.isDiscovery);

  // Emotional panic/distress or open-ended discovery recommendations must NOT
  // interrogate for a ticker symbol.
  if (isDistress) {
    return {
      uncertaintyScore: 15,
      isUncertain: false,
      requiredDataUnavailable: false,
      required: false,
      missingSlots: [],
      questions: []
    };
  }

  // Case 1: Ambiguous request with no asset/subject
  if (
    !isDiscovery && (
      classification.category === 'AMBIGUOUS_INCOMPLETE'
      || (['TRADING_STRATEGY', 'TECHNICAL_ANALYSIS', 'PRICE_LOOKUP', 'EXECUTION_PLANNING'].includes(classification.category) && assets.length === 0 && !/(بازار|مارکت|سبد|پرتفوی|market|portfolio|crypto)/i.test(message))
    )
  ) {
    missingSlots.push('target_asset');
    questions.push('لطفاً مشخص کنید کدام ارز یا دارایی مدنظر شماست؟ (مثلاً BTC، ETH یا SOL)');
  }

  // Case 2: Execution / swap planning missing amount or pair
  if (classification.category === 'EXECUTION_PLANNING') {
    if (assets.length < 2) {
      missingSlots.push('swap_pair');
      questions.push('قصد تبدیل کدام توکن مبدأ به کدام توکن مقصد را دارید؟');
    }
    if (!classification.entities?.amountUsd && !/[0-9]/.test(normalizeDigits(message))) {
      missingSlots.push('amount');
      questions.push('مقدار یا مبلغ موردنظر برای بررسی نرخ تبدیل چقدر است؟');
    }
  }

  // Case 3: Trading strategy / investment advice missing both risk tolerance AND horizon (when not in user's long-term memory!)
  if (!isDiscovery && classification.category === 'TRADING_STRATEGY' && !prefs.riskTolerance && !classification.entities?.horizon && goals.length === 0) {
    if (normalizeDigits(message).length < 45) {
      missingSlots.push('risk_and_horizon');
      questions.push('افق زمانی سرمایه‌گذاری شما (کوتاه‌مدت یا بلندمدت) و میزان ریسک‌پذیری‌تان (کم‌ریسک، متعادل یا پرریسک) چگونه است؟');
    }
  }

  const toolFacets = {
    fbt_get_market_snapshot: 'market_prices', fbt_get_signals: 'smart_money',
    fbt_get_news: 'news_flow', fbt_get_macro_snapshot: 'macro_state',
    fbt_get_yields: 'yield_rates', fbt_get_portfolio: 'portfolio_state',
    fbt_get_wallet_state: 'wallet_state', fbt_get_quote_preview: 'venue_quote'
  };
  const relevantFacets = (classification.requiredTools || []).map(t => toolFacets[t]).filter(Boolean);
  const requiredUnavailable = Boolean(classification.requiresToolTruth)
    && !evidence.some(e => e.status === 'observed' && (!relevantFacets.length || relevantFacets.includes(e.facetId)));

  const highConflictCount = contradictions.filter((c) => c.severity === 'HIGH' || c.severity === 'CRITICAL').length;
  const uncertaintyScore = clamp(
    (missingSlots.length * 32)
    + (requiredUnavailable ? 45 : 0)
    + (highConflictCount * 18),
    0,
    100
  );

  const needsClarification = missingSlots.length > 0 && uncertaintyScore >= 30;

  if (!needsClarification && highConflictCount > 0 && questions.length === 0) {
    questions.push('با توجه به اختلاف سیگنال‌های کوتاه‌مدت و ریسک، آیا تمایل دارید تحلیل بر اساس افق بلندمدت و ورود پله‌ای (DCA) محدود شود؟');
  }

  return {
    uncertaintyScore,
    isUncertain: uncertaintyScore >= 40,
    requiredDataUnavailable: requiredUnavailable,
    required: needsClarification,
    missingSlots,
    questions
  };
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  COMPLETE CENTRAL BRAIN ENGINE (`createCentralBrain`)                      */
/* ────────────────────────────────────────────────────────────────────────── */

export function createCentralBrain({
  smartMemory = null,
  performanceLearning = null,
  adaptiveCouncil = null,
  toolRunner = null,       // async (toolName, args, ctx) => { status, summary, ms }
  providerInvoker = null,  // async ({ provider, model, prompt, agentId, timeoutMs }) => { text, stance, confidence, model }
  availableProviders = null,
  executionContextFactory = null, // server-owned per-turn budget, never taken from request body
  internalSynthesizer = null, // optional server-side deterministic multi-domain reasoner
  /* Which intelligence mode the deployment/request is in, and the gateway's
     flagship ladders (`{ provider: [modelId, …] }`). Both are supplied by the
     server runtime; the brain never imports a provider table it cannot honour. */
  intelligenceMode = null,
  modelLadders = null,
  /*
   * ─── THE CORTEX (lever #5) ───────────────────────────────────────────────
   * An optional reader for the neuromorphic cortex: a trained spiking
   * reservoir that reads the SHAPE of a market state and reports a regime
   * and a directional bias.
   *
   * It is optional, and the brain works without it. That is deliberate:
   * the cortex is a SENSOR, and a brain that cannot consult one must still
   * answer. The brain asks the cortex only when the request is a MARKET
   * request, and it publishes whatever the cortex says — including "the
   * cortex had nothing trustworthy to say".
   *
   * The cortex never overrides the evidence. Its read is published alongside
   * the evidence, not above it, so a caller can see when the two disagree.
   */
  cortexReader = null,
  /*
   * ─── COUNCIL WEIGHTING (optional hook) ───────────────────────────────────
   * A pure function `(councilReport) => weighted|null` that re-reads a
   * convened council with MEASURED member weights (Brier from the
   * mission-control scoreboard). It is optional, and the brain works
   * without it exactly as before.
   *
   * Scope is deliberately narrow: it NEVER replaces `finalDecision`. The
   * original verdict stays authoritative and `council.weighted` is published
   * beside it, so a reader can see when the two disagree instead of having to
   * trust a number whose provenance is invisible. That is also why this hook
   * cannot throw into the request path — the runtime wraps it, and this file
   * wraps it again.
   */
  councilWeighting = null,
  maxTracesPerOwner = 60,
  now = () => Date.now()
} = {}) {
  const memory = smartMemory || createSmartMemory({ now });
  const learning = performanceLearning || createPerformanceLearning({ smartMemory: memory, now });
  const council = adaptiveCouncil || createAdaptiveCouncil({ smartMemory: memory, performanceLearning: learning, now });

  const providerHealth = new Map(); // provider -> { failures, successes, openUntil, lastError }
  const tracesByOwner = new Map();  // owner -> trace[]
  let runSeq = 0;

  function getHealthMap() {
    const ts = now();
    const out = {};
    for (const id of Object.keys(MODEL_FLEET_CATALOGUE)) {
      const h = providerHealth.get(id);
      if (!h) {
        out[id] = { healthy: true, errorRate: 0, failures: 0, successes: 0 };
      } else {
        const total = Math.max(1, h.failures + h.successes);
        out[id] = {
          healthy: h.openUntil <= ts,
          errorRate: h.failures / total,
          failures: h.failures,
          successes: h.successes,
          lastError: h.lastError
        };
      }
    }
    return out;
  }

  function recordProviderFailure(provider, errMsg) {
    const h = providerHealth.get(provider) || { failures: 0, successes: 0, openUntil: 0, lastError: null };
    h.failures += 1;
    h.lastError = errMsg;
    if (h.failures >= 2) h.openUntil = now() + 30_000;
    providerHealth.set(provider, h);
  }

  function recordProviderSuccess(provider) {
    const h = providerHealth.get(provider) || { failures: 0, successes: 0, openUntil: 0, lastError: null };
    h.successes += 1;
    h.openUntil = 0;
    providerHealth.set(provider, h);
  }

  function saveTrace(owner, traceRecord) {
    const key = owner || 'anon';
    const list = tracesByOwner.get(key) || [];
    list.push(traceRecord);
    while (list.length > maxTracesPerOwner) list.shift();
    tracesByOwner.set(key, list);
  }

  /* Both may be functions: the fleet and the health of a provider change while
     the brain lives, and a plan built from a snapshot taken at process start
     would keep naming a provider whose circuit opened ten minutes ago. */
  const providersNow = () => (typeof availableProviders === 'function' ? availableProviders() : availableProviders);
  const laddersNow = () => (typeof modelLadders === 'function' ? modelLadders() : modelLadders);

  /*
   * Ask the cortex about the market, if there is a cortex and if the
   * request is about the market.
   *
   * It returns null when there is no cortex, when the request is not a
   * market request, or when the cortex itself declined to answer — and the
   * three are distinguishable, because "the cortex was not consulted" and
   * "the cortex was consulted and had nothing to say" are different facts.
   */
  const consultCortex = async (message, classification = null) => {
    if (typeof cortexReader !== 'function') return { consulted: false, reason: 'no cortex is attached' };
    const isMarket = classification?.category === 'market'
      || /\b(analy[sz]e|market|trend|outlook|setup|chart|forecast|روند|بازار|تحلیل|نوسان)\b/i.test(String(message || ''));
    if (!isMarket) return { consulted: false, reason: 'the request is not about the market' };
    try {
      const read = await cortexReader({ message, assets: classification?.entities?.assets || [] });
      if (!read) return { consulted: true, read: null, reason: 'the cortex had no read' };
      return {
        consulted: true,
        read: {
          usable: read.usable === true,
          directional: read.directional || null,
          regime: read.regime || null,
          discrimination: read.discrimination ?? null,
          reason: read.reason || null,
          // Explicit projection only. A descriptive sensor stays next to, not
          // inside, the council verdict or execution authority.
          ...(read.quantum?.schema === 'fbt.quantum-supplement.v1' ? { quantum: {
            schema: read.quantum.schema,
            status: ['descriptive', 'unavailable'].includes(read.quantum.status) ? read.quantum.status : 'unavailable',
            symbol: typeof read.quantum.symbol === 'string' && /^[A-Z0-9_-]{2,24}$/.test(read.quantum.symbol) ? read.quantum.symbol : null,
            code: typeof read.quantum.code === 'string' && /^[A-Z_]{1,80}$/.test(read.quantum.code) ? read.quantum.code : null,
            quantumAdvantageClaimed: false, changesCouncilVerdict: false, canExecute: false
          } } : {})
        },
        reason: read.reason || null
      };
    } catch (err) {
      /* A cortex that fails must never take the answer down with it. */
      return { consulted: true, read: null, reason: `the cortex failed: ${String(err?.message || err).slice(0, 80)}` };
    }
  };

  return {
    schema: CENTRAL_BRAIN_SCHEMA,
    version: CENTRAL_BRAIN_VERSION,
    smartMemory: memory,
    performanceLearning: learning,
    adaptiveCouncil: council,

    /** Zero-LLM-cost inspection of how the Central Brain understands & plans a request. */
    async understand({ owner = 'anon', message = '' } = {}) {
      if (containsSensitiveKeyOrPhrase(message)) {
        return { ok: false, error: 'SENSITIVE_INPUT_REFUSED', executionAuthorized: false };
      }
      const userProfile = await memory.getUserProfile(owner);
      const classification = classifyRequest(message, { userProfile });
      await learning.ready?.();
      const guidance = learning.buildDecisionGuidance({
        owner,
        asset: classification.entities.assets[0] || null,
        taskType: classification.category,
        candidateProviders: providersNow() || Object.keys(MODEL_FLEET_CATALOGUE)
      });
      const decomposition = decomposeTask({ classification, message, learningGuidance: guidance });
      const modelPlan = selectOptimalModels({
        classification,
        subTasks: decomposition.subTasks,
        availableProviders: providersNow(),
        providerHealth: getHealthMap(),
        trustWeights: guidance.modelTrustWeights,
        intelligenceMode,
        modelLadders: laddersNow()
      });
      const uncertainty = assessUncertaintyAndClarify({
        classification,
        message,
        userProfile
      });

      return {
        ok: true,
        schema: CENTRAL_BRAIN_SCHEMA,
        classification,
        decomposition,
        modelPlan,
        uncertainty,
        learningGuidance: guidance,
        executionAuthorized: false
      };
    },

    /**
     * Full 10-stage Central Brain execution pipeline with complete decision trace.
     */
    async run({
      owner = 'anon',
      sessionId = null,
      message = '',
      preloadedEvidence = null, // optional pre-gathered evidence rows
      forceCouncilMembers = null,
      recordTurnMemory = true
    } = {}) {
      const startedAt = now();
      const executionContext = typeof executionContextFactory === 'function' ? executionContextFactory() : {};
      runSeq += 1;
      const runId = `cb_${startedAt.toString(36)}_${runSeq}`;
      const stages = [];

      const recordStage = (stageName, stageStarted, details, status = 'completed') => {
        stages.push({
          step: stages.length + 1,
          stage: stageName,
          status,
          durationMs: Math.max(0, now() - stageStarted),
          details: clipDeep(redactSecrets(details), 360)
        });
      };

      // Safety gate: never process or store private keys / seed phrases
      if (containsSensitiveKeyOrPhrase(message)) {
        recordStage('SAFETY_GATE', startedAt, { reason: 'SENSITIVE_CREDENTIAL_DETECTED' }, 'blocked');
        const blockedTrace = { runId, owner, at: startedAt, durationMs: now() - startedAt, stages };
        saveTrace(owner, blockedTrace);
        return {
          ok: false,
          runId,
          error: 'SENSITIVE_INPUT_REFUSED',
          answer: 'به‌منظور حفاظت از دارایی شما، عبارت بازیابی یا کلید خصوصی هرگز پردازش یا ذخیره نمی‌شود. هیچ کلیدی را در چت وارد نکنید.',
          decisionTrace: blockedTrace,
          executionAuthorized: false,
          canExecute: false,
          canSign: false,
          canMoveFunds: false
        };
      }

      // ── STAGE 1: تشخیص هوشمند نوع درخواست (Request Understanding) ──
      let t0 = now();
      const userProfile = await memory.getUserProfile(owner);
      const classification = classifyRequest(message, { userProfile });
      recordStage('1_REQUEST_CLASSIFICATION', t0, {
        category: classification.category,
        complexity: classification.complexity,
        complexityScore: classification.complexityScore,
        costBudget: classification.costBudget,
        entities: classification.entities,
        requiredTools: classification.requiredTools
      });

      // ── STAGE 2: بازیابی به‌موقع حافظه معنایی و سوابق یادگیری (Memory & Learning Recall) ──
      t0 = now();
      await learning.ready?.();
      const guidance = learning.buildDecisionGuidance({
        owner,
        asset: classification.entities.assets[0] || null,
        taskType: classification.category,
        candidateProviders: providersNow() || Object.keys(MODEL_FLEET_CATALOGUE)
      });
      const decomposition = decomposeTask({
        classification,
        message,
        learningGuidance: guidance,
        forceCouncilMembers
      });
      const activeAgentIds = decomposition.subTasks.map((t) => t.agentId);
      const memoryContext = await memory.contextualRecall({
        owner,
        query: message,
        intentType: classification.category,
        entities: { assets: classification.entities.assets },
        activeAgents: activeAgentIds,
        sessionId
      });
      recordStage('2_CONTEXTUAL_MEMORY_AND_LEARNING_RECALL', t0, {
        goalsCount: memoryContext.userProfile?.goals?.length || 0,
        preferencesCount: memoryContext.userProfile?.preferences?.length || 0,
        recalledConversations: memoryContext.relevantConversations?.length || 0,
        recalledDecisions: memoryContext.pastDecisions?.length || 0,
        pastWarningsCount: memoryContext.relevantExperiences?.warnings?.length || 0,
        activePolicyVersion: guidance.currentPolicyVersion
      });

      // ── STAGE 3: انتخاب خودکار مدل‌ها و تقسیم وظایف (Model Selection & Task Decomposition) ──
      t0 = now();
      const modelPlan = selectOptimalModels({
        classification,
        subTasks: decomposition.subTasks,
        availableProviders: providersNow(),
        providerHealth: getHealthMap(),
        trustWeights: guidance.modelTrustWeights,
        intelligenceMode,
        modelLadders: laddersNow()
      });
      recordStage('3_MODEL_SELECTION_AND_TASK_DECOMPOSITION', t0, {
        seatPolicy: modelPlan.seatPolicy,
        maxModelBudget: modelPlan.maxModelBudget,
        selectedModelCount: modelPlan.selectedModels.length,
        selectedModels: modelPlan.selectedModels.map((m) => ({
          provider: m.provider,
          model: m.model,
          modelFallbacks: m.modelFallbacks || [],
          modelSource: m.modelSource || 'catalogue',
          costUnits: m.costUnits,
          trustWeight: m.trustWeight
        })),
        skippedModelCount: modelPlan.skippedModels.length,
        skippedSample: modelPlan.skippedModels.slice(0, 4),
        subTaskCount: decomposition.subTasks.length,
        subTasks: decomposition.subTasks.map((t) => ({ taskId: t.taskId, agentId: t.agentId, wave: t.wave }))
      });

      // ── STAGE 4: گردآوری داده‌های ابزاری خواندنی (Read-Only Tool Gathering) ──
      t0 = now();
      let evidence = Array.isArray(preloadedEvidence) ? [...preloadedEvidence] : [];
      if (!preloadedEvidence && typeof toolRunner === 'function' && classification.requiredTools.length > 0) {
        const toolTasks = classification.requiredTools.map((toolName) => ({
          taskId: `tool_${toolName}`,
          agentId: 'tool_broker',
          toolName
        }));
        const gathered = await executeAgentsConcurrently(
          toolTasks,
          async (tt) => toolRunner(tt.toolName, { symbols: classification.entities.assets, owner }, { owner }),
          { maxConcurrency: 4, taskTimeoutMs: 3500 }
        );
        evidence = gathered.map((g, idx) => {
          const toolName = classification.requiredTools[idx];
          const facetMap = {
            fbt_get_market_snapshot: 'market_prices',
            fbt_get_signals: 'smart_money',
            fbt_get_news: 'news_flow',
            fbt_get_macro_snapshot: 'macro_state',
            fbt_get_yields: 'yield_rates',
            fbt_get_portfolio: 'portfolio_state',
            fbt_get_wallet_state: 'wallet_state',
            fbt_get_quote_preview: 'venue_quote'
          };
          if (!g.ok || !g.output) {
            return { facetId: facetMap[toolName] || toolName, tool: toolName, status: 'unavailable', error: g.error || 'TOOL_FAILED' };
          }
          return {
            facetId: g.output.facetId || facetMap[toolName] || toolName,
            tool: toolName,
            status: g.output.status || (g.output.ok === false ? 'unavailable' : 'observed'),
            summary: g.output.summary ?? g.output.data ?? g.output,
            provenance: g.output.provenance || null,
            ms: g.durationMs
          };
        });
      }
      recordStage('4_TOOL_EVIDENCE_GATHERING', t0, {
        requestedTools: classification.requiredTools,
        observedCount: evidence.filter((e) => e.status === 'observed').length,
        unavailableCount: evidence.filter((e) => e.status !== 'observed').length
      });

      // ── STAGE 5: ارزیابی عدم اطمینان اولیه (Initial Uncertainty Check) ──
      t0 = now();
      const preUncertainty = assessUncertaintyAndClarify({
        classification,
        message,
        userProfile: memoryContext.userProfile,
        evidence
      });
      recordStage('5_PRE_EXECUTION_UNCERTAINTY_CHECK', t0, preUncertainty);

      // ── STAGE 6: اجرای هم‌زمان ایجنت‌ها / شورای هوش مصنوعی تطبیقی + Failover ──
      t0 = now();
      const failoverEvents = [];

      const modelExecutor = !preUncertainty.required && !preUncertainty.requiredDataUnavailable
        && typeof providerInvoker === 'function' && modelPlan.selectedModels.length > 0
        ? async ({ member, baseline, peerOpinions = [] }) => {
          const taskId = `task_${member.id}`;
          const assignment = modelPlan.taskAssignments[taskId] || Object.values(modelPlan.taskAssignments)[0];
          if (!assignment) return null;
          const prompt = buildSpecialistPacket({
            question: message, role: `${member.roleFa} (${member.roleEn})`,
            memory: memoryContext.promptSummary, baseline: baseline.summary,
            evidence, preferredFacets: member.facets || [], peerOpinions, assets: classification.entities.assets
          });

          const res = await executeWithProviderFailover({
            assignment,
            invokeProvider: providerInvoker,
            prompt,
            agentId: member.id,
            ...executionContext,
            onProviderError: (prov, err) => recordProviderFailure(prov, err)
          });
          if (res.ok) recordProviderSuccess(res.provider);
          if (res.failoverUsed) {
            failoverEvents.push({
              agentId: member.id,
              attemptedProviders: res.attemptedProviders,
              finalProvider: res.provider,
              errorTrail: res.errorTrail
            });
          }
          return res.ok
            ? {
              summary: res.text,
              stance: res.stance || baseline.stance,
              confidence: Math.min(res.confidence ?? baseline.confidence, baseline.confidence),
              ...(Array.isArray(res.evidenceCited) ? { evidenceCited: res.evidenceCited, risks: res.risks, limits: res.limits, outputValidation: res.outputValidation } : {}),
              provider: res.provider,
              model: res.model,
              failoverUsed: res.failoverUsed,
              attemptedProviders: res.attemptedProviders
            }
            : null;
        }
        : null;

      let councilReport = null;
      let agentOutputs = [];

      if (decomposition.councilPlan.councilRequired) {
        councilReport = await council.convene({
          owner,
          sessionId,
          question: message,
          classification,
          evidence,
          memoryContext,
          learningGuidance: guidance,
          modelExecutor,
          forceMembers: forceCouncilMembers,
          clarificationNeeded: preUncertainty
        });
        agentOutputs = councilReport.memberOpinions || [];
        /* Weighted re-read of the same opinions — no second council run, no
           extra model call, no extra evidence fetch. One pure function. */
        if (typeof councilWeighting === 'function') {
          try {
            const weighted = councilWeighting(councilReport);
            if (weighted) councilReport = { ...councilReport, weighted };
          } catch {
            /* A weighting failure is not a council failure. */
          }
        }
      } else {
        // Fast single-agent / zero-model path for TRIVIAL & SIMPLE requests!
        const directTask = decomposition.subTasks[0];
        const assignment = modelPlan.taskAssignments[directTask.taskId];
        let directText = '';
        let usedProvider = 'deterministic-direct';
        let usedModel = 'fbt-fast-path-v2';
        let failoverUsed = false;
        let attemptedProviders = [];
        let directValidation = null;

        if (preUncertainty.required) {
          directText = preUncertainty.questions.join(' ');
        } else if (preUncertainty.requiredDataUnavailable) {
          directText = 'ابزار خوانش داده موردنیاز در این لحظه پاسخ نداد؛ برای جلوگیری از ارائه عدد نادرست، لطفاً لحظاتی دیگر تلاش کنید.';
        } else if (assignment && typeof providerInvoker === 'function') {
          const prompt = buildSpecialistPacket({
            question: message, role: directTask.roleFa || directTask.agentId,
            memory: memoryContext.promptSummary, evidence, assets: classification.entities.assets
          });
          const res = await executeWithProviderFailover({
            assignment,
            invokeProvider: providerInvoker,
            prompt,
            agentId: directTask.agentId,
            ...executionContext,
            onProviderError: (prov, err) => recordProviderFailure(prov, err)
          });
          if (res.ok) {
            recordProviderSuccess(res.provider);
            directText = res.text;
            if (Array.isArray(res.evidenceCited)) directValidation = res;
            usedProvider = res.provider;
            usedModel = res.model;
          }
          failoverUsed = res.failoverUsed;
          attemptedProviders = res.attemptedProviders;
          if (res.failoverUsed) {
            failoverEvents.push({
              agentId: directTask.agentId,
              attemptedProviders: res.attemptedProviders,
              finalProvider: res.provider,
              errorTrail: res.errorTrail
            });
          }
        }

        if (!directText) {
          const obsPrice = evidence.find((e) => e.facetId === 'market_prices' && e.status === 'observed');
          const obsPortfolio = evidence.find((e) => e.facetId === 'portfolio_state' && e.status === 'observed');
          const kbHits = searchKnowledge(message, { locale: classification.language, limit: 2 });
          let synthOut = null;
          if (typeof internalSynthesizer === 'function') {
            const priceMap = {};
            const rows = Array.isArray(obsPrice?.summary?.assets) ? obsPrice.summary.assets : [];
            for (const r of rows) {
              if (r?.symbol && r?.price != null) priceMap[String(r.symbol).toUpperCase()] = Number(r.price);
            }
            try {
              synthOut = internalSynthesizer({
                message,
                locale: classification.language,
                context: {
                  market: Object.keys(priceMap).length ? { dataStatus: 'live', priceMap } : { dataStatus: 'unavailable' },
                  portfolio: obsPortfolio?.summary || null
                },
                knowledge: kbHits
              });
            } catch { synthOut = null; }
          }

          if (classification.category === 'SOCIAL_CHITCHAT') {
            directText = 'سلام! مغز مرکزی FBT آماده تحلیل بازار، بررسی ریسک، مدیریت اهداف مالی و پاسخ به پرسش‌های شماست.';
          } else if (synthOut?.ok && synthOut.answer) {
            directText = synthOut.answer;
            usedProvider = 'internal-synthesizer';
            usedModel = 'fbt-internal-reasoner-v1';
          } else if (classification.entities?.isDistress) {
            directText = 'در شرایط ضرر سنگین و فشار عصبی، بهترین تصمیم این است که الان تحت استرس معامله جدید یا خروج هیجانی انجام ندهید. ابتدا نفس عمیق بکشید و مشخص کنید آیا پوزیشن اهرمی در خطر لیکوییدیشن دارید یا اسپات است؛ اگر هزینه‌های ضروری زندگی درگیر است، مدیریت نقدینگی در اولویت است و نیازی به تصمیم فوری زیر فشار احساسی نیست.';
          } else if (kbHits.length > 0) {
            const isFa = classification.language === 'fa';
            directText = kbHits.map((k) => (isFa ? k.body : k.bodyEn || k.body)).join('\n\n');
            if (obsPrice) {
              const sym = classification.entities.assets[0] || 'بازار';
              const rows = Array.isArray(obsPrice.summary?.assets) ? obsPrice.summary.assets : [];
              const row = rows.find((r) => String(r.symbol || '').toUpperCase() === sym) || rows[0];
              if (row?.price) {
                directText += `\n\nقیمت لحظه‌ای ${row.symbol || sym}: $${row.price}`;
              }
            }
          } else if (classification.entities?.isDiscovery) {
            directText = 'پیشنهاد یک ارز واحد بدون شناخت افق زمانی و تحمل ریسک شما علمی نیست، اما می‌توان دسته‌های ریسک را شفاف کرد:\n• ریسک بسیار پایین (حفظ نقدینگی): استیبل‌کوین‌های معتبر مانند USDC / USDT\n• هسته کم‌ریسک‌تر بازار کریپتو: BTC و ETH با نوسان کمتر نسبت به آلت‌کوین‌ها\n• ریسک بالا: آلت‌کوین‌ها و توکن‌های کوچک با خطر افت سنگین\nاگر افق زمانی و سطح ریسک خود را بگویید، چارچوب مقایسه را دقیق‌تر می‌چینم.';
          } else if (obsPrice) {
            const sym = classification.entities.assets[0] || 'بازار';
            const rows = Array.isArray(obsPrice.summary?.assets) ? obsPrice.summary.assets : [];
            const row = rows.find((r) => String(r.symbol || '').toUpperCase() === sym) || rows[0];
            directText = row?.price
              ? `بر اساس خوانش لحظه‌ای بازار، قیمت ${row.symbol || sym} حدود $${row.price} است${Number.isFinite(Number(row.change24h)) ? ` (تغییر ۲۴ساعته: ${row.change24h}%)` : ''}.`
              : `خلاصه داده بازار مشاهده شد: ${JSON.stringify(obsPrice.summary).slice(0, 220)}`;
          } else {
            directText = 'برای پاسخ دقیق‌تر به این پرسش، لازم است یا داده‌های زنده بازار/پرتفوی در دسترس باشد یا موضوع و دارایی موردنظرتان را دقیق‌تر مشخص کنید.';
          }
        }

        agentOutputs = [{
          memberId: directTask.agentId,
          agentId: directTask.agentId,
          roleFa: directTask.roleFa,
          stance: directValidation?.stance || (preUncertainty.required ? 'uncertain' : 'neutral'),
          action: preUncertainty.required ? 'CLARIFY' : (preUncertainty.requiredDataUnavailable ? 'ABSTAIN' : 'ANSWER'),
          confidence: directValidation ? Math.min(78, directValidation.confidence) : preUncertainty.required ? 35 : (preUncertainty.requiredDataUnavailable ? 20 : 78),
          summary: directText,
          evidenceCited: directValidation ? directValidation.evidenceCited : evidence.filter((e) => e.status === 'observed').map((e) => e.facetId),
          ...(directValidation ? { risks: directValidation.risks, limits: directValidation.limits, outputValidation: directValidation.outputValidation } : {}),
          provider: usedProvider,
          model: usedModel,
          failoverUsed,
          attemptedProviders
        }];
      }
      recordStage('6_CONCURRENT_AGENT_EXECUTION_AND_FAILOVER', t0, {
        executedAgentCount: agentOutputs.length,
        councilConvened: Boolean(councilReport?.councilConvened),
        failoverCount: failoverEvents.length,
        failoverEvents
      });

      // ── STAGE 7: مقایسه نتایج ایجنت‌ها و شناسایی تناقض‌ها ──
      t0 = now();
      const comparison = compareAgentResults(agentOutputs);
      const contradictions = detectContradictions({
        agentOutputs,
        evidence,
        userProfile: memoryContext.userProfile
      });
      recordStage('7_AGENT_COMPARISON_AND_CONTRADICTION_DETECTION', t0, {
        comparedCount: comparison.comparedCount,
        agreementScore: comparison.agreementScore,
        contradictionsFound: contradictions.length,
        contradictions
      });

      // ── STAGE 8: انتخاب نتیجه بر اساس شواهد و اعتبار منابع + تشخیص نهایی عدم اطمینان ──
      t0 = now();
      const trustSnapshot = learning.getTrustWeights();
      const evidenceSelection = selectEvidenceBasedResult({
        agentOutputs,
        evidence,
        contradictions,
        trustWeights: trustSnapshot
      });
      const finalUncertainty = assessUncertaintyAndClarify({
        classification,
        message,
        userProfile: memoryContext.userProfile,
        evidence,
        contradictions
      });
      recordStage('8_EVIDENCE_CREDIBILITY_SELECTION_AND_UNCERTAINTY', t0, {
        topCredibleAgent: evidenceSelection.winner?.agentId || null,
        topCompositeScore: evidenceSelection.winner?.compositeScore || null,
        uncertaintyScore: finalUncertainty.uncertaintyScore,
        clarificationRequired: finalUncertainty.required
      });

      // ── STAGE 9: سنتز خروجی نهایی (Final Verdict Assembly) ──
      t0 = now();
      let finalAction = councilReport?.finalDecision?.action || agentOutputs[0]?.action || 'ANSWER';
      let finalStance = councilReport?.finalDecision?.stance || agentOutputs[0]?.stance || 'neutral';
      let finalConfidence = councilReport?.confidence?.score ?? agentOutputs[0]?.confidence ?? 70;
      let answer = councilReport?.finalDecision?.summary || agentOutputs[0]?.summary || '';

      if (classification.entities?.isDistress) {
        finalAction = 'HOLD_WAIT';
        finalStance = 'cautious';
        finalConfidence = Math.min(60, finalConfidence);
        if (typeof internalSynthesizer === 'function') {
          try {
            const distressSynth = internalSynthesizer({ message, locale: classification.language, context: {} });
            if (distressSynth?.ok && distressSynth.answer) answer = distressSynth.answer;
          } catch { /* keep baseline */ }
        }
        if (!answer || /در مسیر بهینه بررسی شد/.test(answer)) {
          answer = 'در شرایط ضرر سنگین و فشار عصبی، هیچ تصمیم فروش یا خرید هیجانی نگیرید. ابتدا نفس عمیق بکشید و مشخص کنید آیا پوزیشن اهرمی در خطر لیکوییدیشن دارید یا اسپات است؛ اگر پول برای مخارج ضروری زندگی است، مدیریت ریسک در اولویت است.';
        }
      } else if (finalUncertainty.required) {
        finalAction = 'CLARIFY';
        finalStance = 'uncertain';
        finalConfidence = Math.min(42, finalConfidence);
        answer = `برای ارائه تحلیل و تصمیم دقیق، نیاز به اطلاعات تکمیلی دارم:\n• ${finalUncertainty.questions.join('\n• ')}`;
      } else if (finalUncertainty.requiredDataUnavailable) {
        const kbMatches = searchKnowledge(message, { locale: classification.language, limit: 2 });
        let partialSynth = null;
        if (typeof internalSynthesizer === 'function') {
          try {
            partialSynth = internalSynthesizer({ message, locale: classification.language, context: {}, knowledge: kbMatches });
          } catch { partialSynth = null; }
        }
        if (partialSynth?.ok && partialSynth.knowledgeUsed && partialSynth.answer) {
          answer = partialSynth.answer;
        } else if (kbMatches.length > 0 && /(چیست|چیه|کارمزد|غیرامانی|what\s+is|fee)/i.test(message)) {
          const isFa = classification.language === 'fa';
          answer = `${kbMatches.map((k) => (isFa ? k.body : k.bodyEn || k.body)).join('\n\n')}\n\nداده زنده قیمت یا موجودی در این لحظه از ابزار خوانده نشد؛ بنابراین عدد لحظه‌ای ارائه نمی‌دهم.`;
        } else {
          finalAction = 'ABSTAIN';
          finalStance = 'abstain';
          finalConfidence = Math.min(25, finalConfidence);
          answer = 'داده واقعی موردنیاز (کیف‌پول/پرتفوی/قیمت) در حال حاضر از ابزار خوانده نشد؛ بر اساس قوانین ایمنی FBT از حدس زدن ارقام خودداری می‌شود.';
        }
      } else if (councilReport?.councilConvened && agentOutputs.every((a) => !a.provider || ['deterministic-specialist', 'deterministic-direct', 'deterministic-fallback', 'local-kb', 'internal-reasoner', 'fbt-council-arbiter'].includes(a.provider)) && evidence.every((e) => e.status !== 'observed') && typeof internalSynthesizer === 'function') {
        try {
          const offlineCouncilSynth = internalSynthesizer({ message, locale: classification.language, context: {} });
          if (offlineCouncilSynth?.ok && offlineCouncilSynth.answer && (offlineCouncilSynth.internalSynthesis || offlineCouncilSynth.knowledgeUsed)) {
            answer = offlineCouncilSynth.answer;
          }
        } catch { /* keep council arbiter summary */ }
      }

      /* A split council is a fact the user is entitled to. The answer keeps the
         most credible finding, but it cannot carry a consensus-sized confidence
         over a room that disagreed. */
      const arbitration = evidenceSelection.arbitration;
      let arbitrationDisclosed = false;
      if (arbitration?.mustDisclose && !['CLARIFY', 'ABSTAIN'].includes(finalAction)) {
        const labels = {};
        for (const a of agentOutputs) labels[a.memberId || a.agentId] = a.roleFa || a.memberId || a.agentId;
        const disclosure = renderArbitrationDisclosure(arbitration, labels);
        if (disclosure) {
          answer = `${answer}${disclosure}`;
          finalConfidence = Math.min(Number.isFinite(finalConfidence) ? finalConfidence : 60, 62);
          arbitrationDisclosed = true;
        }
      }

      recordStage('9_FINAL_VERDICT', t0, {
        finalAction,
        finalStance,
        finalConfidence,
        arbitration: {
          conflicts: arbitration?.conflictCount ?? 0,
          mustDisclose: Boolean(arbitration?.mustDisclose),
          disclosed: arbitrationDisclosed
        }
      });

      // ── STAGE 10: ثبت در حافظه معنایی بلندمدت و لاگ پیش‌بینی برای یادگیری ──
      t0 = now();
      let recordedPredictionId = null;
      if (recordTurnMemory && message.trim()) {
        await memory.rememberConversation({
          owner,
          userMessage: message,
          assistantReply: answer,
          intentType: classification.category,
          assets: classification.entities.assets,
          sessionId,
          lang: classification.language,
          autoExtractTraits: true
        });

        if (councilReport?.councilConvened || ['TRADING_STRATEGY', 'TECHNICAL_ANALYSIS', 'MULTI_DOMAIN_COMPLEX', 'SMART_MONEY_FLOW'].includes(classification.category)) {
          const mktEv = evidence.find((e) => e.facetId === 'market_prices' && e.status === 'observed');
          const primarySym = classification.entities.assets[0] || null;
          const mktRows = Array.isArray(mktEv?.summary?.assets) ? mktEv.summary.assets : [];
          const entryPrice = Number(mktRows.find((r) => String(r.symbol || '').toUpperCase() === primarySym)?.price || NaN);

          await memory.rememberDecision({
            owner,
            question: message,
            assets: classification.entities.assets,
            verdict: finalAction,
            stance: finalStance,
            confidence: finalConfidence,
            summary: answer,
            reasons: councilReport?.decisionReasons || [answer.slice(0, 160)],
            entryPrice: Number.isFinite(entryPrice) ? entryPrice : null,
            specialists: agentOutputs.map((a) => a.memberId || a.agentId)
          });

          if (primarySym && !['CLARIFY', 'ABSTAIN'].includes(finalAction)) {
            const predRes = await learning.recordPrediction({
              owner,
              question: message,
              asset: primarySym,
              taskType: classification.category,
              predictedDirection: finalStance,
              confidence: finalConfidence,
              entryPrice: Number.isFinite(entryPrice) ? entryPrice : null,
              evidenceQuality: evidence.length ? evidence.filter((e) => e.status === 'observed').length / evidence.length : 0.6,
              modelVotes: agentOutputs
                .filter((a) => a.provider && !a.provider.startsWith('fbt-council'))
                .map((a) => ({ provider: a.provider, model: a.model, direction: a.stance, confidence: a.confidence })),
              agentVotes: agentOutputs.map((a) => ({ agentId: a.memberId || a.agentId, direction: a.stance, confidence: a.confidence, summary: a.summary }))
            });
            if (predRes.ok) recordedPredictionId = predRes.predictionId;
          }
        }
      }
      recordStage('10_MEMORY_AND_LEARNING_COMMIT', t0, {
        conversationSaved: Boolean(recordTurnMemory && message.trim()),
        recordedPredictionId
      });

      /*
       * The cortex is consulted AFTER the evidence has been gathered, and
       * before the trace is sealed — so the trace carries the read next to
       * the evidence it is a second opinion on.
       */
      const cortexConsult = await consultCortex(message, classification);
      recordStage('11_CORTEX_READ', t0, {
        consulted: cortexConsult.consulted === true,
        usable: cortexConsult.read?.usable === true,
        regime: cortexConsult.read?.regime || null
      });

      const decisionTrace = {
        runId,
        owner,
        at: startedAt,
        totalDurationMs: Math.max(0, now() - startedAt),
        stageCount: stages.length,
        stages
      };
      saveTrace(owner, decisionTrace);

      return {
        ok: true,
        schema: CENTRAL_BRAIN_SCHEMA,
        version: CENTRAL_BRAIN_VERSION,
        runId,
        answer,
        classification,
        modelSelection: {
          maxModelBudget: modelPlan.maxModelBudget,
          selectedModels: modelPlan.selectedModels,
          skippedModels: modelPlan.skippedModels,
          estimatedCostUnits: modelPlan.estimatedCostUnits
        },
        taskDecomposition: decomposition.subTasks,
        agentComparison: comparison,
        contradictions,
        evidenceSelection,
        uncertainty: finalUncertainty,
        failoverEvents,
        council: councilReport,
        memoryContextUsed: {
          hasRelevantContext: memoryContext.hasRelevantContext,
          goalsCount: memoryContext.userProfile?.goals?.length || 0,
          preferencesCount: memoryContext.userProfile?.preferences?.length || 0,
          recalledConversationsCount: memoryContext.relevantConversations?.length || 0,
          pastDecisionsCount: memoryContext.pastDecisions?.length || 0,
          warningsCount: memoryContext.relevantExperiences?.warnings?.length || 0
        },
        learning: {
          policyVersion: guidance.currentPolicyVersion,
          recordedPredictionId
        },
        decision: {
          action: finalAction,
          stance: finalStance,
          confidence: finalConfidence,
          clarificationQuestions: finalUncertainty.questions
        },
        /* What the seats were chosen for, and what the council disagreed about.
           Both are published so a caller explains the answer instead of only
           printing it. */
        seatPolicy: modelPlan.seatPolicy,
        arbitration,
        decisionTrace,
        /*
         * The cortex read, published next to the evidence — never above it.
         *
         * It is on the trace whether or not the cortex answered, because
         * "the cortex was not consulted" and "the cortex was consulted and
         * had nothing to say" are different facts about the turn, and an
         * operator needs to be able to tell them apart.
         */
        cortex: cortexConsult,
        // Mandatory non-custodial safety flags
        executionAuthorized: false,
        canExecute: false,
        canSign: false,
        canMoveFunds: false
      };
    },

    getTraces({ owner = null, limit = 20 } = {}) {
      if (owner) {
        return (tracesByOwner.get(owner) || []).slice(-Math.max(1, limit)).reverse();
      }
      const all = [];
      for (const list of tracesByOwner.values()) all.push(...list);
      return all.sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, Math.max(1, limit));
    },

    async status(owner = null) {
      const memStats = await memory.stats(owner);
      const learnSummary = learning.summary({ owner });
      return {
        ok: true,
        schema: CENTRAL_BRAIN_SCHEMA,
        version: CENTRAL_BRAIN_VERSION,
        capabilities: [
          '1_intelligent_request_classification',
          '2_cost_complexity_optimal_model_selection',
          '3_multi_agent_task_decomposition',
          '4_concurrent_agent_execution',
          '5_agent_result_comparison',
          '6_contradiction_detection',
          '7_evidence_credibility_selection',
          '8_uncertainty_and_clarification',
          '9_provider_error_failover',
          '10_complete_decision_trace'
        ],
        fleetHealth: getHealthMap(),
        councilSpecialists: Object.values(COUNCIL_ROSTER).map((r) => ({
          id: r.id,
          wave: r.wave,
          roleFa: r.roleFa,
          roleEn: r.roleEn
        })),
        memory: memStats,
        learning: learnSummary,
        laws: {
          neverCallsAllModelsUnnecessarily: true,
          baseModelsModified: false,
          executionAuthorized: false,
          canExecute: false,
          canSign: false,
          canMoveFunds: false
        }
      };
    }
  };
}

export default createCentralBrain;
