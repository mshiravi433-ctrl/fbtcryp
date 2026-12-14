/**
 * FBT SMART INTENT OS — AI UPGRADE 4: CORE INTENT UNDERSTANDING ENGINE
 * ---------------------------------------------------------------------------
 * Implements full NLP understanding, request prediction, goal extraction,
 * reference resolution, typo tolerance, financial slang & Iranian market units,
 * question classification, conflict detection, user correction learning,
 * clarification priority ranking, confidence breakdown, and structured UserIntent.
 */

import { aliasChainId, aliasToken, TOKEN_ALIASES, CHAIN_ALIASES } from './moduleRouter.js';
import { getSessionOperationalSlots } from './intentSession.js';
import { findAllTerms, cachedRegExp } from './regexCache.js';
import { wordPattern } from '../multilingualBoundary.js';
import { normalizeFinancialNumberText, FINANCIAL_NUMBER_SOURCE } from '../financialNumberText.js';

export const INTENT_ENGINE_VERSION = '4.0.0';
export const USER_INTENT_SCHEMA = 'fbt.user-intent.v4';

/* -------------------------------------------------------------------------- */
/*  NORMALIZATION & ARABIC/PERSIAN FOLDING & TYPO TOLERANCE                    */
/* -------------------------------------------------------------------------- */

const AR_TO_FA = {
  'ي': 'ی', 'ك': 'ک', 'ة': 'ه', 'ۀ': 'ه', 'أ': 'ا', 'إ': 'ا', 'آ': 'ا',
  'ؤ': 'و', 'ى': 'ی', 'ئ': 'ی'
};

const DIGIT_MAP = {
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9'
};

/*
 * ─── PHASE 218: THIS DICTIONARY WAS DEAD IN PERSIAN ──────────────────────────
 *
 * TWENTY-TWO of the Persian rules below were anchored with `\b`, which
 * JavaScript defines against `\w = [A-Za-z0-9_]`. There is no word boundary
 * before a Persian letter, so `/\bبخر+[یر]?\b/g` could not match `بخرر` — or
 * anything else. Measured at 23a4b89f, before this change:
 *
 *     'بخرر'        → 'بخرر'        (unchanged; meant to become 'بخر')
 *     'سواپ کنش'    → 'سواپ کنش'    (unchanged)
 *     'اتروم'       → 'اتروم'       (unchanged)
 *     'بیتکویین'    → 'بیت کوین'    ← THIS ONE ALREADY WORKED
 *
 * ─── THE ONE THAT ALREADY WORKED, AND WHY THE COUNT MATTERS ─────────────
 *
 * `[/بیت\s*کویین/g, 'بیت کوین']` has no `\b` on either side, so it was live
 * the whole time. The first draft of this comment said "the entire Persian
 * half was a no-op", which was wrong: it was twenty-two of twenty-three.
 *
 * The difference is not pedantry. A claim that everything was broken cannot be
 * checked against a case that works, and a reader who tests `بیتکویین` and
 * sees it repaired would conclude the whole report was wrong. The corrected
 * table lives in docs/PHASE-218-WHAT-CHANGED.md and is asserted by
 * test/intent-ai/phase218-behaviour-deltas-probe.mjs.
 *
 * What remains true: a user who typed `بخرر` asked to buy, and the engine saw
 * a word it did not know. The English transliteration half (`\bbekhar\b`)
 * was also correct, because ASCII is what `\b` understands — which is exactly
 * why the bug survived review: the dictionary appears to work when it is
 * tested in English.
 *
 * `wordPattern` is the Unicode-aware boundary. The rules are otherwise
 * unchanged, and the intent of each is preserved exactly:
 *
 *   `بخر+[یر]?` matched `بخر`/`بخری`/`بخرر`; the same shape now matches the
 *   whole word in a Persian sentence. `[یر]?` is kept so `بخری` still
 *   normalises, but `\b` is replaced rather than worked around.
 */
const word = (source) => wordPattern(source, 'gu');

/*
 * ─── ORDER MATTERS, AND IT ONLY BECAME VISIBLE ONCE THE BOUNDARY WAS FIXED ───
 *
 * `بفروش+[سش]?` is greedy over the trailing letter, so it matches `بفروشش`
 * and rewrites it to plain `بفروش` — the specific rule below it
 * (`بفروشش` → `بفروش این`, "sell THIS") never got a chance.
 *
 * This was not a live bug before Phase 218: with `\b` the patterns matched
 * nothing at all, so the ordering of two dead rules could not matter. Repairing
 * the boundary is what made the collision reachable — which is the useful
 * lesson, and the reason the specific rules are now FIRST.
 *
 * `بخرش`/`بفروشش` mean "buy/sell THIS ONE" and carry an object; the repeated-
 * letter rules are typo repair and carry none. Specific before general.
 */
const TYPO_REPLACEMENTS = [
  /* Specific first: an object-carrying form must not be eaten by the typo rule
     below it. (`بخرش` has no collision today but is placed with its sibling so
     the invariant is visible rather than accidental.) */
  [word('بخرش'), 'بخر این'],
  [word('بفروشش'), 'بفروش این'],
  // Repeated Persian characters at end of words (e.g. بخرر -> بخر, تترر -> تتر)
  [word('بخر+[یر]?'), 'بخر'],
  [word('بفروش+[سش]?'), 'بفروش'],
  [word('تتر+'), 'تتر '],
  [word('سولانا+'), 'سولانا '],
  [word('اتر+وم'), 'اتریوم'],
  [word('بی\\s*کوین'), 'بیت کوین'],
  [word('بیتکویین'), 'بیت کوین'],
  [/بیت\s*کویین/g, 'بیت کوین'],
  [word('سواپ\\s*کنش'), 'سواپ کن این'],
  [word('تبدیلش\\s*کن'), 'تبدیل کن این'],
  [/\bswapp+\b/g, 'swap'],
  [/\bbitcoi+n\b/g, 'bitcoin'],
  [/\barbitro+m\b/g, 'arbitrum'],
  [/\bethereu+m\b/g, 'ethereum'],
  [/\bsolan+a+\b/g, 'solana'],
  [/\btethe+r\b/g, 'tether'],
  [/\bbekhar\b/g, 'بخر buy'],
  [/\bbefroo?sh\b/g, 'بفروش sell'],
  [/\bberiz\b/g, 'واریز deposit'],
  [/\benteghal\b/g, 'انتقال transfer'],
  [/\bsoot\b/g, 'سود yield'],
  [/\bpoolam\b/g, 'پولم balance'],
  [/\bmojoodi\b/g, 'موجودی balance']
];

export function normalizeUpgrade4(raw) {
  let str = normalizeFinancialNumberText(raw ?? '')
    .replace(/[يكةۀأإآؤىئ]/g, (c) => AR_TO_FA[c] || c)
    .replace(/[۰-۹٠-٩०-९০-৯]/g, (d) => DIGIT_MAP[d] || d)
    .replace(/[\u200c\u200f\u200e\u064b-\u0652\u0670]/g, ' ')
    .replace(/(?<=\d)[.,/](?=\d)/g, c => ({ '.': '__DECIMAL__', ',': '__COMMA__', '/': '__FRACTION__' })[c])
    .replace(/[?!.,;:؛،؟)("'`\/\\]/g, ' ')
    .replace(/__DECIMAL__/g, '.')
    .replace(/__COMMA__/g, ',')
    .replace(/__FRACTION__/g, '/')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  for (const [pattern, repl] of TYPO_REPLACEMENTS) {
    str = str.replace(pattern, repl);
  }
  return str.replace(/\s+/g, ' ').trim();
}

/* -------------------------------------------------------------------------- */
/*  FINANCIAL SLANG & IRANIAN MARKET UNITS & ALIASES                           */
/* -------------------------------------------------------------------------- */

export const SLANG_ASSET_MAP = Object.freeze({
  'بیت': 'BTC',
  'بیت کوین': 'BTC',
  'بیتکوین': 'BTC',
  'بی کوین': 'BTC',
  'bitcoin': 'BTC',
  'btc': 'BTC',
  'اتریوم': 'ETH',
  'اتر': 'ETH',
  'اتروم': 'ETH',
  'ethereum': 'ETH',
  'eth': 'ETH',
  'تتر': 'USDT',
  'tether': 'USDT',
  'usdt': 'USDT',
  'usdc': 'USDC',
  'dai': 'DAI',
  'دلار': 'USD',
  'usd': 'USD',
  'سول': 'SOL',
  'سولانا': 'SOL',
  'solana': 'SOL',
  'sol': 'SOL',
  'بایننس': 'BNB',
  'بی ان بی': 'BNB',
  'bnb': 'BNB',
  'آربیتروم': 'ARB',
  'اربیتروم': 'ARB',
  'اریتروم': 'ARB',
  'arbitrum': 'ARB',
  'arb': 'ARB',
  'پالیگان': 'MATIC',
  'متیک': 'MATIC',
  'polygon': 'MATIC',
  'matic': 'MATIC',
  'اوپتیمیزم': 'OP',
  'آپتیمیزم': 'OP',
  'optimism': 'OP',
  'op': 'OP',
  'آوالانچ': 'AVAX',
  'avalanche': 'AVAX',
  'avax': 'AVAX',
  'ترون': 'TRX',
  'tron': 'TRX',
  'trx': 'TRX',
  'دوج': 'DOGE',
  'دوج کوین': 'DOGE',
  'doge': 'DOGE',
  'ریپل': 'XRP',
  'xrp': 'XRP',
  'کاردانو': 'ADA',
  'ada': 'ADA',
  'تون': 'TON',
  'تون کوین': 'TON',
  'ton': 'TON'
});

export const IRANIAN_CURRENCY_PATTERNS = Object.freeze([
  { pattern: /(\d+(?:\.\d+)?)\s*(?:میلیون|میلیون\s*تومان|میلیون\s*تومن)/i, multiplier: 1_000_000, unit: 'TOMAN' },
  { pattern: /(\d+(?:\.\d+)?)\s*(?:میلیارد|میلیارد\s*تومان|میلیارد\s*تومن)/i, multiplier: 1_000_000_000, unit: 'TOMAN' },
  { pattern: /(\d+(?:\.\d+)?)\s*(?:تومن|تومان)/i, multiplier: 1, unit: 'TOMAN' },
  { pattern: /(\d+(?:\.\d+)?)\s*(?:ریال)/i, multiplier: 0.1, unit: 'TOMAN' },
  { pattern: /(?:ده|۱۰)\s*تومن/i, value: 10, unit: 'TOMAN' },
  { pattern: /(?:صد|۱۰۰)\s*تومن/i, value: 100, unit: 'TOMAN' },
  { pattern: /(?:یک|یه|۱)\s*میلیون/i, value: 1_000_000, unit: 'TOMAN' },
  { pattern: /(?:دو|۲)\s*میلیون/i, value: 2_000_000, unit: 'TOMAN' },
  { pattern: /(?:پنج|۵)\s*میلیون/i, value: 5_000_000, unit: 'TOMAN' },
  { pattern: /(?:ده|۱۰)\s*میلیون/i, value: 10_000_000, unit: 'TOMAN' }
]);

const EXACT_AMOUNT_WORDS = Object.freeze({
  نیم: '0.5',
  یه: '1',
  یک: '1',
  دو: '2',
  سه: '3',
  چهار: '4',
  پنج: '5',
  شش: '6',
  هفت: '7',
  هشت: '8',
  نه: '9',
  ده: '10'
});

const CHAIN_WORDS = Object.freeze([...new Set([
  'ethereum', 'arbitrum', 'آربیتروم', 'اربیتروم', 'اریتروم', 'base', 'بیس',
  'optimism', 'آپتیمیزم', 'bsc', 'bnb', 'بایننس', 'polygon', 'پالیگان',
  'avalanche', 'آوالانچ', 'solana', 'سولانا', 'اتریوم', ...Object.keys(CHAIN_ALIASES)
])]);

function exactAmount(value) {
  const text = String(value ?? '').trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(EXACT_AMOUNT_WORDS, text)) {
    return EXACT_AMOUNT_WORDS[text];
  }
  const normalized = text.replace(/[۰-۹٠-٩]/g, (digit) => DIGIT_MAP[digit] || digit).replace(/,/g, '');
  // Keep the decimal as text: converting through Number would round large
  // amounts and switch very small token quantities to scientific notation.
  return /^\d+(?:\.\d+)?$/.test(normalized) ? normalized : null;
}

function termStart(text, term, approximateIndex = 0) {
  const at = String(text || '').indexOf(String(term || ''), Math.max(0, approximateIndex));
  return at >= 0 ? at : approximateIndex;
}

/** A word shared by the token and chain vocabularies is a chain only when
 * the sentence supplies chain context. This keeps "on Arbitrum" from becoming
 * an ARB output token, and "0.5 Ethereum" from becoming Ethereum mainnet. */
function isChainContext(text, term, approximateIndex, bridgeLike) {
  const start = termStart(text, term, approximateIndex);
  const before = text.slice(Math.max(0, start - 48), start);
  const after = text.slice(start + String(term).length, start + String(term).length + 20);
  if (/(?:^|\s)(?:on|in|via|across)\s+(?:the\s+)?$/i.test(before)) return true;
  if (/(?:^|\s)(?:روی|در|بر\s+روی)\s*$/i.test(before)) return true;
  if (/^\s*(?:chain|network|شبکه|زنجیره)(?:\b|\s|$)/i.test(after)) return true;
  if (bridgeLike && /(?:^|\s)(?:from|to)\s+(?:the\s+)?$/i.test(before)) return true;
  if (bridgeLike && /(?:^|\s)(?:از|به)\s*$/i.test(before)) return true;
  return false;
}

/* -------------------------------------------------------------------------- */
/*  QUESTION & INTENT CLASSIFICATION TAXONOMY                                  */
/* -------------------------------------------------------------------------- */

export const QUESTION_TYPES = Object.freeze({
  INFORMATION: 'INFORMATION',         // "بیت کوین چیه؟"
  PORTFOLIO_QUERY: 'PORTFOLIO_QUERY', // "من بیت کوین دارم؟"
  BALANCE_QUERY: 'BALANCE_QUERY',     // "چقدر بیت دارم؟", "چقدر سرمایه دارم؟"
  MARKET_QUERY: 'MARKET_QUERY',       // "بیت کوین الان چطوره؟"
  RECOMMENDATION: 'RECOMMENDATION',   // "به نظرت بیت بخرم؟"
  EXECUTION: 'EXECUTION',             // "بیت کوین بخر", "برام بیت کوین بخر"
  CONDITIONAL: 'CONDITIONAL',         // "اگر بیت زیر 100 هزار شد بخر"
  GOAL_PLANNING: 'GOAL_PLANNING',     // "میخوام پولم رشد کنه"
  HELP: 'HELP'                        // "چه کاری بلدی؟"
});

/* -------------------------------------------------------------------------- */
/*  INTENT RECOGNITION PATTERNS & HEURISTICS                                   */
/* -------------------------------------------------------------------------- */

export function classifyQuestionType(text) {
  const norm = normalizeUpgrade4(text);

  // 1. Definition / Explanation question
  if (/(چیست|چیه|تعریف|توضیح|what is|tell me about|explain)/i.test(norm) && !/(چقدر|کیف|پرتفوی|دارم|سود|بخرم|قیمت)/i.test(norm)) {
    return QUESTION_TYPES.INFORMATION;
  }

  // 2. Balance query ("چقدر بیت دارم؟", "موجودیم چقدره؟", "چقدر سرمایه دارم؟")
  if (/(چقدر.*دارم|چقدر.*موجودی|موجودیم.*چقدر|موجودیم|چقدر.*سرمایه|how much.*have|my balance|my funds)/i.test(norm)) {
    return QUESTION_TYPES.BALANCE_QUERY;
  }

  // 3. Portfolio query ("من بیت کوین دارم؟", "بیت کوین دارم؟", "چیا دارم که بفروشم؟", "سبدم چیه")
  if (/(دارم\s*\?|دارم\s*$|من.*دارم|چیا دارم|چه دارایی.*دارم|سبدم|پرتفوی من|do i have|my portfolio)/i.test(norm)) {
    return QUESTION_TYPES.PORTFOLIO_QUERY;
  }

  // 4. Recommendation request ("به نظرت بیت بخرم؟", "چی بخرم؟", "پیشنهادت چیه؟")
  // Lending questions must stay analysis, not accidentally become a supply
  // order just because they contain the word "lend" or "borrow".
  if (/(should i|can i|could i|would you|recommend|نظرت|پیشنهاد|به نظرت|آیا|بهتر).*(lend|borrow|supply|deposit|وام|قرض|لند|سپرده)|(?:lend|borrow|supply|deposit|وام|قرض|لند|سپرده).*(بهتر|چطور|آیا|نظرت)/i.test(norm)
    || /(نظرت|پیشنهاد|چی بخرم|کدوم ارز|به نظرت|should i buy|what to buy|recommend)/i.test(norm)) {
    return QUESTION_TYPES.RECOMMENDATION;
  }

  // 5. Conditional strategy ("اگر بیت زیر 100 هزار شد بخر", "اگه رسید خبر بده")
  if (/(اگر|اگه|هر وقت|چنانچه|if\b|when\b)/i.test(norm) && /(بخر|بفروش|سواپ|خبر|هشدار|اطلاع|alert|buy|sell)/i.test(norm)) {
    return QUESTION_TYPES.CONDITIONAL;
  }

  // 6. Market analysis question ("بیت کوین الان چطوره؟", "وضعیت بازار")
  if (/(چطوره|چگونه است|وضعیت|تحلیل|روند|قیمت|پیش\s*بینی|پیشبینی|how is|how's|price of|market status|forecast|prediction)/i.test(norm)) {
    return QUESTION_TYPES.MARKET_QUERY;
  }

  // 7. Goal planning ("پولم رو زیاد کن", "میخوام سرمایه‌ام رشد کنه")
  if (/(پولم.*زیاد|سرمایه‌ام.*بیشتر|سرمایه.*رشد|سود کنم|هدف مالی|grow.*money|make.*profit|build wealth)/i.test(norm)) {
    return QUESTION_TYPES.GOAL_PLANNING;
  }

  // 8. Explicit execution request ("بخر", "بفروش", "سواپ کن", "ارسال کن").
  // These verbs only classify the utterance; the caller still requires a
  // positive amount, an asset, a live plan and an explicit confirmation.
  if (/(بخر|خرید کن|بفروش|فروش|سواپ|تبدیل کن|بفرست|انتقال بده|buy\b|sell\b|swap\b|send\b|transfer\b|supply\b|lend\b|deposit\b|borrow\b|سپرده[‌\s]*(?:کن|بگذار|بذار)|وام[‌\s]*بده|لند[‌\s]*کن|واریز[‌\s]*کن)/i.test(norm)) {
    return QUESTION_TYPES.EXECUTION;
  }

  // 9. Help / capabilities
  if (/(چه کاری بلدی|چیکار میتونی|قابلیت|راهنما|help\b|capabilities\b|what can you do)/i.test(norm)) {
    return QUESTION_TYPES.HELP;
  }

  return 'GENERAL';
}

/* -------------------------------------------------------------------------- */
/*  CONFLICT & CORRECTION DETECTION                                            */
/* -------------------------------------------------------------------------- */

export function detectConflict(text) {
  const norm = normalizeUpgrade4(text);
  // User asked both BUY and SELL on the same thing at once: "بیت رو بخر و بفروش"
  /*
   * ─── PHASE 218: THE CONFLICT GUARD WAS BLIND IN PERSIAN ─────────────────
   *
   * These three tests were `\b(بخر|خرید|buy)\b` and friends. With `\b` being
   * ASCII-only, the Persian alternatives could never match, so for a Persian
   * sentence `hasBuy` and `hasSell` were both false and the function always
   * answered `conflict: false`. Measured before this change:
   *
   *     'بیت رو بخر و بفروش' → { conflict: false }      ← wrong
   *     'buy and sell btc'   → { conflict: true, … }    ← right
   *
   * The user said "buy and sell the same asset at once" and the engine
   * accepted it as an unambiguous order. In a trading product that is not a
   * classification miss; it is the one input that most needs a clarifying
   * question being waved through.
   */
  const hasBuy = wordPattern('بخر|خرید|buy').test(norm);
  const hasSell = wordPattern('بفروش|فروش|sell').test(norm);
  const hasAnd = wordPattern('و|and|هم').test(norm);

  if (hasBuy && hasSell && (hasAnd || norm.includes('بخر و بفروش') || norm.includes('buy and sell'))) {
    return {
      conflict: true,
      reason: 'MUTUALLY_EXCLUSIVE_ACTIONS',
      messageFa: 'منظورتان خرید است یا فروش آن؟',
      messageEn: 'Did you mean to buy or sell?'
    };
  }
  return { conflict: false };
}

export function detectUserCorrection(text, session = null) {
  const norm = normalizeUpgrade4(text);
  // User correction: "نه، منظورم فروش بود", "نه ETH", "نه ۵۰۰ دلار", "اشتباه شد بخر"
  const isCorrection = cachedRegExp(`^${wordPattern('نه|نخیر|اشتباه شد|no|nope|not that|instead|منظورم', 'iu').source}`, 'iu').test(norm);
  if (!isCorrection) return null;

  let newIntent = null;
  if (wordPattern('فروش|بفروش|sell', 'iu').test(norm)) newIntent = 'SELL';
  else if (wordPattern('خرید|بخر|buy', 'iu').test(norm)) newIntent = 'BUY';
  else if (wordPattern('سواپ|تبدیل|swap', 'iu').test(norm)) newIntent = 'SWAP';

  let newAsset = null;
  for (const [key, sym] of Object.entries(SLANG_ASSET_MAP)) {
    if (wordPattern(key, 'iu').test(norm)) {
      newAsset = sym;
      break;
    }
  }

  return {
    isCorrection: true,
    newIntent,
    newAsset,
    raw: text
  };
}

/* -------------------------------------------------------------------------- */
/*  PRONOUN & REFERENCE RESOLUTION                                             */
/* -------------------------------------------------------------------------- */

export function resolveReferences(text, historyOrContext = {}, extraContext = {}) {
  let conversation = [];
  let context = {};

  if (Array.isArray(historyOrContext)) {
    conversation = historyOrContext;
    context = extraContext || {};
  } else if (historyOrContext && typeof historyOrContext === 'object') {
    conversation = historyOrContext.conversation || [];
    context = historyOrContext;
  }

  const norm = normalizeUpgrade4(text);
  const hasPronoun = /(?:^|\s)(?:اینو|اونو|همونو|این|اون|همین|این ارز|ارز قبلی|همون|این یکی|این رو|اون رو|آن|بقیه\s*اش|بقیه‌اش|بقیه|مابقی)(?:[\s\u200c]|$)/i.test(norm)
    || /\b(this|it|that|the same|the rest|all of it|rest|same)\b/i.test(norm)
    || /(?:بقیه|مابقی|همه‌اش)/.test(text);

  if (!hasPronoun) return { hasPronoun: false, resolvedAsset: null, resolvedFrom: null, resolvedText: text, inferredEntities: {}, resolvedToken: null };
  let resolved = String(text || '');
  const inferredEntities = {};
  let resolvedAsset = null;
  let resolvedFrom = null;

  const slots = context.operational || (context.sessionId ? getSessionOperationalSlots(context.sessionId) : {}) || {};

  // 1. Check operational slots from previous turn
  if (slots.asset || slots.token || slots.fromToken || slots.toToken) {
    resolvedAsset = slots.asset || slots.token || slots.toToken || slots.fromToken;
    resolvedFrom = 'previous_turn_slot';
  }

  // 2. Check context asset / selected asset / last token
  if (!resolvedAsset && (context.selectedAsset || context.lastToken || context.asset)) {
    resolvedAsset = context.selectedAsset || context.lastToken || context.asset;
    resolvedFrom = 'page_context';
  }

  // 3. Check conversation history
  if (!resolvedAsset && Array.isArray(conversation) && conversation.length) {
    for (let i = conversation.length - 1; i >= 0; i--) {
      const turn = conversation[i];
      // A model suggestion is not a user selection. Legacy role-less turns
      // remain readable, but tool/system/assistant text cannot pick an asset.
      if (turn?.role && !['user', 'human'].includes(turn.role)) continue;
      const msg = normalizeUpgrade4(turn?.content || '');
      const candidates = [...new Set(findAllTerms(msg, Object.keys(SLANG_ASSET_MAP))
        .map(({ term }) => SLANG_ASSET_MAP[term]))];
      if (candidates.length > 1) break; // "BTC or ETH?" needs clarification.
      if (candidates.length === 1) {
        resolvedAsset = candidates[0]; resolvedFrom = 'conversation_history'; break;
      }
    }
  }

  if (resolvedAsset) {
    inferredEntities.token = resolvedAsset;
    resolved = resolved
      .replace(/\b(it|that|this)\b/gi, resolvedAsset)
      .replace(wordPattern('آن|این|اون|همون|اینو|اونو|همونو', 'gu'), resolvedAsset)
      .replace(/\b(the rest|all of it)\b/gi, `remaining ${resolvedAsset}`)
      .replace(/(?:بقیه[\s\u200c]*اش|همه‌[\s\u200c]*اش|مابقیش|بقیه)/g, `باقیمانده ${resolvedAsset}`);
  }

  return {
    hasPronoun,
    resolvedAsset: resolvedAsset || null,
    resolvedFrom: resolvedFrom || (hasPronoun ? 'unresolved' : null),
    resolvedText: resolved,
    inferredEntities,
    resolvedToken: resolvedAsset || null
  };
}

/* -------------------------------------------------------------------------- */
/*  ENTITY EXTRACTION (Upgrade 4)                                              */
/* -------------------------------------------------------------------------- */

export function extractEntitiesUpgrade4(rawText, context = {}) {
  const text = String(rawText || '');
  const norm = normalizeUpgrade4(text);
  const entities = {
    assets: [],
    tokens: [],
    token: null,
    fromToken: null,
    toToken: null,
    amount: null,
    amountUsd: null,
    amountUnit: null,
    amountPct: null,
    isFuzzyAmount: false,
    fuzzyType: null,
    currency: 'USD',
    network: null,
    chainIds: [],
    timeframe: null,
    riskPreference: null,
    targetReturn: null,
    targetReturnNote: null,
    priceTrigger: null,
    priceTriggerOperator: null,
    constraints: [],
    urgency: 'normal',
    isCorrection: false,
    isConflict: false,
    resolvedReferences: {}
  };

  // 1. Resolve Pronouns / References
  const ref = resolveReferences(text, context);
  if (ref.hasPronoun && ref.resolvedAsset) {
    entities.resolvedReferences.asset = ref.resolvedAsset;
    entities.resolvedReferences.from = ref.resolvedFrom;
    entities.token = ref.resolvedAsset;
    entities.tokens.push(ref.resolvedAsset);
  }

  // 2. Asset Extraction (including Slang & Typos)
  /*
   * ONE regex execution for the whole 52-entry slang map, instead of 52.
   * The vocabulary ORDER is preserved by `findAllTerms`, which matters:
   * «تتر» must be seen before «دلار», or the wrong symbol wins.
   */
  const bridgeLike = /\bbridge\b|cross[\s-]*chain|بریج|بریدج|کراس\s*چین|بین\s*زنجیره/i.test(norm);
  const foundTokens = [];
  for (const { term: slang, index: slangIndex } of findAllTerms(norm, Object.keys(SLANG_ASSET_MAP))) {
    const sym = SLANG_ASSET_MAP[slang];
    if (sym === 'USD' && (norm.includes('تتر') || norm.includes('usdt'))) {
      // If "تتر" also appears, ignore generic "دلار"
      continue;
    }
    if (aliasChainId(slang) != null && isChainContext(norm, slang, slangIndex, bridgeLike)) {
      // Several natural names are dual-use (Ethereum/ETH, Arbitrum/ARB,
      // Solana/SOL). A chain-qualified occurrence is not also an asset.
      continue;
    }
    foundTokens.push({ symbol: sym, word: slang, index: slangIndex });
  }

  foundTokens.sort((a, b) => a.index - b.index);
  const uniqTokens = [...new Set(foundTokens.map((t) => t.symbol))];

  if (uniqTokens.length) {
    entities.tokens = uniqTokens;
    if (uniqTokens.length >= 2) {
      entities.fromToken = uniqTokens[0];
      entities.toToken = uniqTokens[1];
      entities.token = uniqTokens[0];
    } else {
      entities.token = uniqTokens[0];
    }
  }

  // Explicit swap destination phrasing: "بیت رو تبدیل کن به تتر", "تبدیل به USDT"
  const toMatch = cachedRegExp(`${wordPattern('به سمت|تبدیل به|به|swap to|convert to|into', 'iu').source}\\s*([A-Za-z]{2,20}|تتر|اتریوم|سولانا|بیت\\s*کوین)(?![\\p{L}\\p{N}])`, 'iu').exec(norm);
  if (toMatch) {
    const destWord = toMatch[1].trim();
    const candidate = SLANG_ASSET_MAP[destWord] || TOKEN_ALIASES[destWord] || aliasToken(destWord);
    const knownSymbols = new Set([...Object.values(SLANG_ASSET_MAP), ...Object.values(TOKEN_ALIASES), 'USDC', 'DAI']);
    const destSym = knownSymbols.has(candidate) ? candidate : null;
    const destIndex = toMatch.index + toMatch[0].lastIndexOf(destWord);
    if (destSym && !isChainContext(norm, destWord, destIndex, bridgeLike)) {
      entities.toToken = destSym;
      if (entities.token && entities.token !== destSym) {
        entities.fromToken = entities.token;
      }
    }
  }

  // 3. Amount Extraction (Exact, Iranian Units, Percentages, Relative)
  // Check Iranian Currency patterns first
  for (const row of IRANIAN_CURRENCY_PATTERNS) {
    const guarded = cachedRegExp(row.pattern.source.replace('\\d+(?:\\.\\d+)?', FINANCIAL_NUMBER_SOURCE), 'iu');
    const m = norm.match(guarded);
    if (m) {
      const val = row.value != null ? row.value : Number(m[1]) * row.multiplier;
      entities.amount = String(val);
      entities.amountUnit = row.unit;
      entities.currency = row.unit;
      break;
    }
  }

  // Exact amount with a currency or token unit ($500, 500 دلار, 0.5 ETH,
  // «دو اتریوم»). Upgrade 4's normalizer has already folded Persian/Arabic
  // digits and preserved decimal points before this expression runs.
  const amountMatch = norm.match(cachedRegExp(`(${FINANCIAL_NUMBER_SOURCE}|${wordPattern('نیم|یه|یک|دو|سه|چهار|پنج|شش|هفت|هشت|نه|ده', 'u').source})\\s*(USDC|USDT|USD\\b|\\$|ETH\\b|BTC\\b|SOL\\b|BNB\\b|ARB\\b|MATIC\\b|AVAX\\b|OP\\b|DAI\\b|ethereum|arbitrum|bitcoin|tether|solana|دلار|تتر|اتریوم|اتر|بیت\\s*کوین|بیتکوین|سولانا|بایننس)`, 'iu'));
  if (amountMatch && !entities.amount && !(amountMatch[1] === 'نه' && amountMatch.index === 0)) {
    const parsedAmount = exactAmount(amountMatch[1]);
    if (parsedAmount != null) {
      entities.amount = String(parsedAmount);
      const sym = aliasToken(amountMatch[2]) || SLANG_ASSET_MAP[amountMatch[2].toLowerCase()] || amountMatch[2];
      entities.amountSymbol = sym;
      entities.amountUnit = sym;
    }
  }

  // `USD` needs a word boundary: without it, `100 USDC` was misread as
  // `100 USD`, changing the unit of a token amount and the bridge prefill.
  const dollarMatch = norm.match(cachedRegExp(`(?:\\$|usd\\b|dollars?|دلار)\\s*(${FINANCIAL_NUMBER_SOURCE})|(${FINANCIAL_NUMBER_SOURCE})\\s*(?:dollars?|دلار|usd\\b)`, 'iu'));
  if (dollarMatch && !entities.amountUsd) {
    entities.amountUsd = dollarMatch[1] || dollarMatch[2];
    if (!entities.amount) {
      entities.amount = entities.amountUsd;
      entities.amountUnit = 'USD';
    }
    // A valuation is a separate quantity: 0.5 ETH worth $1000 is not 0.5 USD.
  }

  // Bare number when context is already buying/selling (e.g. "1000")
  if (!entities.amount) {
    const bareNumberMatch = norm.match(/^(\d+(?:\.\d+)?)$/);
    if (bareNumberMatch) {
      entities.amount = bareNumberMatch[1].replace(/,/g, '');
    }
  }

  // Relative amounts & percentages ("نصفشو", "همشو", "50%", "20 درصد")
  if (/نصف|نصفش|نصفشو|نصف پولم|half/i.test(norm)) {
    entities.amountPct = 50;
    entities.isRelative = true;
  } else if (/همشو|همش|همه پولم|کل پولم|تمامش|everything|all of it/i.test(norm)) {
    entities.amountPct = 100;
    entities.isRelative = true;
  } else if (/یک سوم|یک‌سوم|a third/i.test(norm)) {
    entities.amountPct = 33;
    entities.isRelative = true;
  } else if (/یک چهارم|یک‌چهارم|quarter/i.test(norm)) {
    entities.amountPct = 25;
    entities.isRelative = true;
  } else {
    const pctMatch = norm.match(cachedRegExp(`(${FINANCIAL_NUMBER_SOURCE})\\s*(?:درصد|%|percent\\b)`, 'iu'));
    if (pctMatch) {
      const p = parseFloat(pctMatch[1]);
      if (p > 0 && p <= 100) entities.amountPct = p;
    }
  }

  // Fuzzy amounts ("یه مقدار", "مقداری", "یک کم", "a bit", "some")
  if (/یه مقدار|یک مقدار|مقداری|کمی|یک کم|a bit|some|a little/i.test(norm)) {
    entities.isFuzzyAmount = true;
    entities.fuzzyType = 'unspecified';
  }

  // 4. Timeframe Extraction (الان, امروز, امشب, فردا, این هفته, این ماه, 6 ماه, یک سال)
  if (/الان|فوراً|همین الان|now|immediately/i.test(norm)) {
    entities.timeframe = { raw: 'الان', normalizedHrs: 0, label: 'Immediate' };
    entities.urgency = 'high';
  } else if (/امروز|today/i.test(norm)) {
    entities.timeframe = { raw: 'امروز', normalizedHrs: 24, label: 'Today (24h)' };
  } else if (/امشب|tonight/i.test(norm)) {
    entities.timeframe = { raw: 'امشب', normalizedHrs: 12, label: 'Tonight (12h)' };
  } else if (/فردا|tomorrow/i.test(norm)) {
    entities.timeframe = { raw: 'فردا', normalizedHrs: 24, label: 'Tomorrow (24h)' };
  } else if (/این هفته|this week/i.test(norm)) {
    entities.timeframe = { raw: 'این هفته', normalizedHrs: 168, label: '1 Week' };
  } else if (/این ماه|this month/i.test(norm)) {
    entities.timeframe = { raw: 'این ماه', normalizedHrs: 720, label: '1 Month' };
  } else if (/(\d+)\s*(?:ماه|month|months|mo)/i.test(norm)) {
    const m = norm.match(/(\d+)\s*(?:ماه|month|months|mo)/i);
    const months = parseInt(m[1], 10);
    entities.timeframe = { raw: `${months} ماه`, normalizedHrs: months * 720, label: `${months} Months` };
  } else if (/(\d+)\s*(?:سال|year|years|y)/i.test(norm)) {
    const y = norm.match(/(\d+)\s*(?:سال|year|years|y)/i);
    const years = parseInt(y[1], 10);
    entities.timeframe = { raw: `${years} سال`, normalizedHrs: years * 8760, label: `${years} Years` };
  } else if (/کوتاه[\s-]?مدت|short[\s-]?term/i.test(norm)) {
    entities.timeframe = { raw: 'کوتاه‌مدت', normalizedHrs: 720, label: 'Short-term' };
  } else if (/بلند[\s-]?مدت|long[\s-]?term/i.test(norm)) {
    entities.timeframe = { raw: 'بلندمدت', normalizedHrs: 4320, label: 'Long-term' };
  }

  // 5. Target Return Detection (20 درصد سود, دو برابر, 10% رشد, etc.)
  if (/دو برابر|double|2x/i.test(norm)) {
    entities.targetReturn = 100;
  } else if (/سه برابر|triple|3x/i.test(norm)) {
    entities.targetReturn = 200;
  } else if (/(\d+(?:\.\d+)?)\s*(?:درصد سود|درصد رشد|% سود|% رشد|percent return|percent profit)/i.test(norm)) {
    const r = norm.match(/(\d+(?:\.\d+)?)\s*(?:درصد سود|درصد رشد|% سود|% رشد|percent return|percent profit)/i);
    entities.targetReturn = parseFloat(r[1]);
  }

  // «سود ۲۰ درصد» — the goal comes before the number, not after it.
  if (entities.targetReturn == null) {
    const goalBeforePct = norm.match(/(?:سود|بازدهی|بازده|رشد|return|profit)\s*[^.!?]{0,20}?\s*(\d+(?:\.\d+)?)\s*(?:درصد|%|percent)/i);
    if (goalBeforePct) entities.targetReturn = parseFloat(goalBeforePct[1]);
  }

  if (entities.targetReturn != null) {
    entities.targetReturnNote = 'این یک هدف است و تضمینی برای تحقق سود وجود ندارد.';
  }

  // 5b. Price trigger for conditional orders / alerts
  // «وقتی قیمتش به ۲۷۰۰ رسید» / «اگر ETH کمتر از 3000 شد خبر بده» / «alert me if eth hits 2700»
  let triggerMatch = null;
  try {
    triggerMatch = norm.match(/(?:قیمتش?\s*(?:به|reached|hits|is|equals)\s*(\d+(?:\.\d+)?))|(?:اگر\s*[a-z\u0600-\u06ff]+\s*(?:کمتر از|بالاتر از|زیر|بالای|بالاتر|کمتر|below|above|under|over|>=|<=|>|<)\s*(\d+(?:\.\d+)?))|(?:اگر\s*[a-z\u0600-\u06ff]+\s*(?:به|رسید|reached|hits)\s*(\d+(?:\.\d+)?))|(?:when(?:ever)?\s*[^.!?]{0,40}?(?:hits|reaches|goes above|goes below|above|below)\s*(\d+(?:\.\d+)?))/i);
  } catch { /* ignore malformed regex */ }
  if (triggerMatch) {
    const rawTrigger = triggerMatch[1] || triggerMatch[2] || triggerMatch[3] || triggerMatch[4];
    const trigger = rawTrigger ? parseFloat(rawTrigger) : null;
    if (trigger != null && Number.isFinite(trigger)) {
      entities.priceTrigger = trigger;
      entities.priceTriggerOperator = /بالاتر از|بالای|بالاتر|above|over|>=|>/.test(norm) ? 'above'
        : /کمتر از|زیر|کمتر|below|under|<=|</.test(norm) ? 'below'
          : 'at';
    }
  }

  // 6. Risk Preference (low, moderate, high, aggressive, capital_preservation)
  if (/اصل پولم حفظ بشه|حفظ اصل سرمایه|بدون ریسک|بی ریسک|protect capital/i.test(norm)) {
    entities.riskPreference = 'capital_preservation';
  } else if (/ریسک کم|کم ریسک|low risk|conservative|محافظه/i.test(norm)) {
    entities.riskPreference = 'low';
  } else if (/ریسک متعادل|ریسک متوسط|متعادل|moderate|medium risk/i.test(norm)) {
    entities.riskPreference = 'moderate';
  } else if (/ریسک بالا|پرریسک|high risk|aggressive/i.test(norm)) {
    entities.riskPreference = 'high';
  } else if (/هرچی شد بشه|yolo|all in|بترکونم/i.test(norm)) {
    entities.riskPreference = 'aggressive';
  }

  // 7. Network / Chain Resolution. Chain names are accepted only in an
  // explicit chain position («on Arbitrum», «روی آربیتروم», or bridge
  // endpoints «from Ethereum to Arbitrum»). A token name such as «اتریوم»
  // after an amount must not create a phantom Ethereum→Arbitrum bridge route.
  const foundChains = findAllTerms(norm, CHAIN_WORDS)
    .map(({ term, index }) => ({
      word: term,
      index: termStart(norm, term, index),
      id: aliasChainId(term)
    }))
    .filter((chain) => chain.id != null && isChainContext(norm, chain.word, chain.index, bridgeLike))
    .sort((a, b) => a.index - b.index);
  const chainIds = foundChains.map((chain) => chain.id);
  if (chainIds.length) {
    const uniqueIds = [...new Set(chainIds)];
    entities.chains = [...new Set(foundChains.map((chain) => chain.word))];
    entities.chainIds = uniqueIds;
    entities.network = uniqueIds[0];
    if (uniqueIds.length > 1) {
      entities.fromChain = uniqueIds[0];
      entities.toChain = uniqueIds[1];
      entities.destinationNetwork = uniqueIds[1];
    }
  }

  // 8. EVM / Solana Address
  const evm = text.match(/0x[a-fA-F0-9]{40}/);
  if (evm) entities.toAddress = evm[0];

  return entities;
}

/* -------------------------------------------------------------------------- */
/*  CLARIFICATION PRIORITY & MINIMAL QUESTION ENGINE                           */
/* -------------------------------------------------------------------------- */

export function calculateClarificationPriority({ intentType, entities = {}, context = {}, locale = 'fa' } = {}) {
  const isFa = locale.startsWith('fa') || locale === 'fa';
  const missing = [];
  const priorityList = [];

  const hasToken = Boolean(entities.token || entities.toToken);
  const hasAmount = Boolean(entities.amount || entities.amountUsd || entities.amountPct);

  if (['BUY', 'SELL', 'SWAP'].includes(intentType)) {
    // 1. Asset check
    if (!hasToken) {
      missing.push('asset');
      priorityList.push({
        priority: 2, // Execution-critical
        field: 'asset',
        questionFa: 'کدام ارز را مدنظر دارید؟ (مثلاً BTC، ETH، SOL)',
        questionEn: 'Which asset do you have in mind? (e.g. BTC, ETH, SOL)'
      });
    }

    // 2. Amount check
    if (hasToken && !hasAmount && !entities.isFuzzyAmount) {
      missing.push('amount');
      const tokenName = entities.token || 'ارز';
      priorityList.push({
        priority: 2, // Execution-critical
        field: 'amount',
        questionFa: `مبلغ یا مقدار موردنظر برای ${intentType === 'BUY' ? 'خرید' : intentType === 'SELL' ? 'فروش' : 'سواپ'} ${tokenName} را مشخص می‌کنید؟`,
        questionEn: `What amount would you like to ${intentType.toLowerCase()} for ${tokenName}?`
      });
    }

    // 3. Swap destination check
    if (intentType === 'SWAP' && !entities.toToken && entities.token) {
      missing.push('destination_asset');
      priorityList.push({
        priority: 2, // Execution-critical
        field: 'destination_asset',
        questionFa: `می‌خواهید ${entities.token} را به چه ارزی تبدیل کنید؟ (مثلاً USDT)`,
        questionEn: `Which asset do you want to convert ${entities.token} into? (e.g. USDT)`
      });
    }
  }

  if (intentType === 'GOAL' || intentType === 'INVESTMENT_PLAN') {
    if (!entities.timeframe) {
      missing.push('timeframe');
      priorityList.push({
        priority: 4, // Optimization-related
        field: 'timeframe',
        questionFa: 'افق زمانی مدنظرتان چقدر است؟ (مثلاً ۶ ماه، ۱ سال)',
        questionEn: 'What is your investment timeframe? (e.g. 6 months, 1 year)'
      });
    }
    if (!entities.riskPreference) {
      missing.push('riskPreference');
      priorityList.push({
        priority: 4, // Optimization-related
        field: 'riskPreference',
        questionFa: 'سطح ریسک موردنظر شما چیست؟ (کم / متعادل / بالا)',
        questionEn: 'What is your preferred risk level? (Low / Moderate / High)'
      });
    }
  }

  // Sort by priority ascending (1 = highest priority)
  priorityList.sort((a, b) => a.priority - b.priority);

  const top = priorityList[0] || null;
  const minimalQuestion = top ? {
    fa: top.questionFa,
    en: top.questionEn
  } : null;

  return {
    missingFields: missing,
    priorityList,
    minimalQuestion,
    needsClarification: missing.length > 0 && priorityList.length > 0
  };
}

/* -------------------------------------------------------------------------- */
/*  CONFIDENCE BREAKDOWN ENGINE (Section 27 & 56)                              */
/* -------------------------------------------------------------------------- */

export function calculateIntentConfidenceBreakdown({ intentType, entities = {}, context = {}, questionType = 'GENERAL' } = {}) {
  let intentConfidence = 0.90;
  let contextConfidence = 0.85;
  let entityConfidence = 0.85;
  let executionConfidence = 0.90;

  if (questionType === QUESTION_TYPES.INFORMATION || questionType === QUESTION_TYPES.HELP) {
    intentConfidence = 0.98;
    entityConfidence = 0.95;
    executionConfidence = 1.0;
  } else if (['BUY', 'SELL', 'SWAP', 'SEND'].includes(intentType)) {
    if (!entities.token && !entities.toToken) {
      entityConfidence = 0.50;
      executionConfidence = 0.40;
    } else {
      entityConfidence = 0.95;
    }

    if (!entities.amount && !entities.amountUsd && !entities.amountPct && !entities.isFuzzyAmount) {
      executionConfidence = Math.min(executionConfidence, 0.70);
    }
  }

  if (context.hasWallet || context.wallet?.connected) {
    contextConfidence = 0.98;
  }

  const overallConfidence = Math.round(((intentConfidence * 0.35) + (entityConfidence * 0.30) + (contextConfidence * 0.15) + (executionConfidence * 0.20)) * 100) / 100;

  return {
    intent: intentConfidence,
    context: contextConfidence,
    entity: entityConfidence,
    execution: executionConfidence,
    overall: overallConfidence
  };
}

export { calculateIntentConfidenceBreakdown as calculateConfidenceBreakdown };

/* -------------------------------------------------------------------------- */
/*  SMART NEXT-ACTION PREDICTION (Section 24)                                  */
/* -------------------------------------------------------------------------- */

export function predictNextActions(intentOrParams = {}, contextParam = {}) {
  let intentType = 'GENERAL';
  let entities = {};
  let context = {};
  let missingInformation = [];

  if (intentOrParams && (intentOrParams.primaryIntent || intentOrParams.type || intentOrParams.entities)) {
    intentType = intentOrParams.primaryIntent || intentOrParams.type || 'GENERAL';
    entities = intentOrParams.entities || {};
    context = contextParam || {};
    missingInformation = intentOrParams.missingInformation || intentOrParams.missingFields || [];
  } else if (intentOrParams && typeof intentOrParams === 'object') {
    intentType = intentOrParams.intentType || intentOrParams.type || 'GENERAL';
    entities = intentOrParams.entities || {};
    context = intentOrParams.context || {};
    missingInformation = intentOrParams.missingInformation || intentOrParams.missingFields || [];
  }

  const slotOf = (value) => {
    const raw = typeof value === 'string' ? value : value?.slot || value?.field || '';
    const key = String(raw).replace(/[\s-]/g, '').toLowerCase();
    if (['asset', 'token', 'tokenin', 'fromtoken'].includes(key)) return 'asset';
    if (['destination_asset', 'destinationasset', 'tokenout', 'totoken'].includes(key)) return 'destination_asset';
    if (['amount', 'capital', 'capitalusd'].includes(key)) return 'amount';
    if (['timeframe', 'horizon', 'horizondays'].includes(key)) return 'timeframe';
    if (['riskpreference', 'risk_preference', 'risklevel', 'risk_tolerance'].includes(key)) return 'riskPreference';
    if (['network', 'chain', 'sourcechain', 'destinationnetwork'].includes(key)) return 'network';
    return key || null;
  };
  const missingSlots = (Array.isArray(missingInformation) ? missingInformation : []).map(slotOf).filter(Boolean);
  if (missingSlots.length) {
    const slot = missingSlots[0];
    const fa = String(context?.locale || intentOrParams?.locale || 'fa').toLowerCase().startsWith('fa');
    const choices = (rows) => rows.map(([labelFa, labelEn, promptFa, promptEn]) => ({
      labelFa, labelEn, prompt: fa ? promptFa : promptEn, intent: 'ANSWER_CLARIFICATION'
    }));
    const options = {
      asset: choices([
        ['BTC', 'BTC', 'BTC', 'BTC'],
        ['ETH', 'ETH', 'ETH', 'ETH'],
        ['SOL', 'SOL', 'SOL', 'SOL']
      ]),
      destination_asset: choices([
        ['USDT', 'USDT', 'USDT', 'USDT'],
        ['ETH', 'ETH', 'ETH', 'ETH'],
        ['SOL', 'SOL', 'SOL', 'SOL']
      ]),
      amount: choices([
        ['۱۰٪ از موجودی', '10% of balance', '۱۰٪ از موجودی کیف پول', '10% of my available wallet balance'],
        ['۲۵٪ از موجودی', '25% of balance', '۲۵٪ از موجودی کیف پول', '25% of my available wallet balance'],
        ['۵۰٪ از موجودی', '50% of balance', '۵۰٪ از موجودی کیف پول', '50% of my available wallet balance']
      ]),
      timeframe: choices([
        ['۳ ماه', '3 months', '۳ ماه', '3 months'],
        ['۶ ماه', '6 months', '۶ ماه', '6 months'],
        ['۱ سال', '1 year', '۱ سال', '1 year']
      ]),
      riskPreference: choices([
        ['کم', 'Low', 'ریسک کم', 'low risk'],
        ['متعادل', 'Moderate', 'ریسک متعادل', 'moderate risk'],
        ['بالا', 'High', 'ریسک بالا', 'high risk']
      ]),
      network: choices([
        ['اتریوم', 'Ethereum', 'شبکه Ethereum', 'Ethereum network'],
        ['آربیتروم', 'Arbitrum', 'شبکه Arbitrum', 'Arbitrum network'],
        ['سولانا', 'Solana', 'شبکه Solana', 'Solana network']
      ])
    };
    /* These are explicit user choices, not auto-filled values. A tap only
       supplies the selected clarification; the existing confirmation gates
       still control any later money-moving action. */
    return options[slot] || [];
  }

  const token = entities.token || entities.toToken || entities.tokenOut || entities.fromToken || entities.tokenIn || 'BTC';
  const sym = String(token).toUpperCase();

  switch (intentType) {
    case 'MARKET_ANALYSIS':
    case 'ANALYZE_TOKEN':
      return [
        { labelFa: `خرید ${sym}`, labelEn: `Buy ${sym}`, prompt: `${sym} بخر`, intent: 'BUY' },
        { labelFa: `تنظیم هشدار ${sym}`, labelEn: `Alert ${sym}`, prompt: `اگر ${sym} تغییر کرد خبرم کن`, intent: 'ALERT' },
        { labelFa: 'تحلیل بیشتر', labelEn: 'Deep Analysis', prompt: `تحلیل عمیق ${sym}`, intent: 'MARKET_ANALYSIS' },
        { labelFa: 'مقایسه با ETH', labelEn: 'Compare with ETH', prompt: `مقایسه ${sym} با ETH`, intent: 'COMPARE' }
      ];
    case 'PORTFOLIO_ANALYSIS':
    case 'WALLET_BALANCE':
      return [
        { labelFa: 'بررسی ریسک پرتفوی', labelEn: 'Check Risk', prompt: 'ریسک پرتفوی من چقدر است', intent: 'RISK_ANALYSIS' },
        { labelFa: 'متعادل‌سازی', labelEn: 'Rebalance', prompt: 'پرتفوی من را متعادل کن', intent: 'REBALANCE' },
        { labelFa: 'فرصت‌های سود', labelEn: 'Yield Opportunities', prompt: 'بهترین فرصت سود را پیدا کن', intent: 'YIELD_DISCOVERY' }
      ];
    case 'SWAP':
    case 'BUY':
      return [
        { labelFa: 'بررسی لغزش قیمت (Slippage)', labelEn: 'Check Slippage', prompt: 'اسلیپیج سواپ چقدر است؟', intent: 'CHECK_SLIPPAGE' },
        { labelFa: 'تایید سواپ', labelEn: 'Confirm Swap', prompt: 'انجامش بده', intent: 'CONFIRM_SWAP' },
        { labelFa: 'بررسی موجودی کیف پول', labelEn: 'Check Balance', prompt: 'موجودی من چقدر است؟', intent: 'CHECK_BALANCE' },
        { labelFa: 'تنظیم حد ضرر', labelEn: 'Set Stop Loss', prompt: `حد ضرر برای ${sym}`, intent: 'STOP_LOSS' }
      ];
    default:
      return [
        { labelFa: 'تحلیل پرتفوی', labelEn: 'Analyze Portfolio', prompt: 'پرتفوی من را تحلیل کن', intent: 'PORTFOLIO_ANALYSIS' },
        { labelFa: 'وضعیت بازار', labelEn: 'Market Overview', prompt: 'وضعیت بازار چطوره', intent: 'MARKET_ANALYSIS' },
        { labelFa: 'فرصت‌های سود', labelEn: 'Yield', prompt: 'بهترین فرصت‌های سود', intent: 'YIELD_DISCOVERY' }
      ];
  }
}

export const normalizeEngineText = normalizeUpgrade4;
export const extractAdvancedEntities = extractEntitiesUpgrade4;

export function parseSlangAndUnits(text) {
  const norm = normalizeUpgrade4(text);
  let parsedAmount = null;
  let relativePercentage = null;

  // Slang fractions
  if (/(?:half|نصف|نیمه)\s*(?:of\s*(?:my\s*)?(?:money|portfolio|balance|holdings)|پولم|داراییم|موجودیم)/i.test(norm) || cachedRegExp(`(${FINANCIAL_NUMBER_SOURCE})\\s*%`, 'iu').exec(norm)?.[1] === '50') {
    relativePercentage = 50;
  } else if (/(?:all|همه|کل)\s*(?:of\s*(?:my\s*)?(?:money|portfolio|balance|holdings)|داراییم|پولم|موجودیم|همه‌چیز)/i.test(norm) || cachedRegExp(`(${FINANCIAL_NUMBER_SOURCE})\\s*%`, 'iu').exec(norm)?.[1] === '100') {
    relativePercentage = 100;
  } else if (/quarter|یک چهارم|ربع/i.test(norm) || cachedRegExp(`(${FINANCIAL_NUMBER_SOURCE})\\s*%`, 'iu').exec(norm)?.[1] === '25') {
    relativePercentage = 25;
  }

  // Persian fraction like "نیم بیت" (0.5 BTC)
  const nimMatch = norm.match(/نیم\s+(?:بیت|اتریوم|تتر|[a-zA-Z]+)/i);
  if (nimMatch) {
    parsedAmount = 0.5;
  }

  // English multipliers: 100k, 2.5m, 50 bucks
  const kMatch = norm.match(cachedRegExp(`(${FINANCIAL_NUMBER_SOURCE})\\s*k\\b`, 'iu'));
  if (kMatch) {
    parsedAmount = parseFloat(kMatch[1]) * 1000;
  }

  const mMatch = norm.match(cachedRegExp(`(${FINANCIAL_NUMBER_SOURCE})\\s*m\\b`, 'iu'));
  if (mMatch) {
    parsedAmount = parseFloat(mMatch[1]) * 1000000;
  }

  const bucksMatch = norm.match(cachedRegExp(`(${FINANCIAL_NUMBER_SOURCE})\\s*(?:bucks|dollars?\\b|\\$)`, 'iu'));
  if (bucksMatch && parsedAmount === null) {
    parsedAmount = parseFloat(bucksMatch[1]);
  }

  return {
    parsedAmount,
    relativePercentage,
    raw: text
  };
}

export function buildStructuredUserIntent(text, baseIntent = {}) {
  const norm = normalizeUpgrade4(text);
  const entities = extractEntitiesUpgrade4(norm);
  const slang = parseSlangAndUnits(norm);

  const primaryIntent = baseIntent.primaryIntent || baseIntent.type || 'GENERAL';

  // Extract constraints
  const slippageMatch = norm.match(/(?:slippage|لغزش|اسلیپیج)\s*(?:is|بود|باشد)?\s*(?:حداکثر|max|under|<|<=)?\s*(\d+(?:\.\d+)?)\s*%/i);
  const gasMatch = norm.match(/(?:gas|گس|کارمزد)\s*(?:is|بود|باشد)?\s*(?:under|below|زیر|کمتر\s*از|<|<=)?\s*(\d+(?:\.\d+)?)\s*gwei/i);

  const constraints = {
    maxSlippagePercent: slippageMatch ? parseFloat(slippageMatch[1]) : (baseIntent.constraints?.maxSlippagePercent ?? 1.0),
    maxGasGwei: gasMatch ? parseFloat(gasMatch[1]) : (baseIntent.constraints?.maxGasGwei ?? null),
    allowedChains: entities.network ? [entities.network] : ['ethereum', 'arbitrum', 'polygon', 'solana'],
    preferredVenue: entities.venue || null
  };

  // Extract conditional strategy
  let conditionalStrategy = null;
  const conditionMatch = norm.match(/(?:if|اگر|هنگامی که|چنانچه)\s*(?:قیمت|price)?\s*([a-zA-Z0-9\u0600-\u06FF]+)?\s*(?:به|reached|hits|is|equals|>=|<=|>|<)\s*(\d+(?:\.\d+)?)/i);
  if (conditionMatch || norm.includes('اگر') || norm.includes('if')) {
    const targetPrice = conditionMatch ? parseFloat(conditionMatch[2]) : (norm.match(/(\d{4,})/)?.[1] ? parseFloat(norm.match(/(\d{4,})/)[1]) : null);
    conditionalStrategy = {
      condition: 'PRICE_TRIGGER',
      targetPrice,
      action: primaryIntent === 'BUY' || norm.includes('بخر') || norm.includes('buy') ? 'BUY' : 'SELL'
    };
  }

  // Extract timeframe
  let timeframe = { horizonDays: null, frequency: null, duration: null };
  const monthMatch = norm.match(/(\d+)\s*(?:month|months|ماه)/i);
  const weekMatch = norm.match(/(\d+)\s*(?:week|weeks|هفته)/i);
  const dayMatch = norm.match(/(\d+)\s*(?:day|days|روز)/i);
  if (monthMatch) {
    timeframe.horizonDays = parseInt(monthMatch[1], 10) * 30;
  } else if (weekMatch) {
    timeframe.horizonDays = parseInt(weekMatch[1], 10) * 7;
  } else if (dayMatch) {
    timeframe.horizonDays = parseInt(dayMatch[1], 10);
  }

  // Extract risk preference
  let riskTolerance = 'MEDIUM';
  if (/low\s*risk|کم\s*ریسک|بدون\s*ریسک|ریسک\s*نکن|محافظه‌کار/i.test(norm)) {
    riskTolerance = 'LOW';
  } else if (/high\s*risk|پر\s*ریسک|ریسک\s*بالا|اهرم|leverage/i.test(norm)) {
    riskTolerance = 'HIGH';
  }

  const riskPreference = {
    riskTolerance,
    maxDrawdownPercent: riskTolerance === 'LOW' ? 5 : riskTolerance === 'HIGH' ? 30 : 15,
    preferProtected: riskTolerance === 'LOW'
  };

  // Implicit intents
  const implicitIntents = [];
  if (primaryIntent === 'SWAP' || primaryIntent === 'BUY' || primaryIntent === 'SELL' || slang.relativePercentage !== null) {
    implicitIntents.push('CHECK_BALANCE');
  }
  if (primaryIntent === 'SWAP' || primaryIntent === 'BRIDGE') {
    implicitIntents.push('CHECK_GAS_ESTIMATE');
  }

  return {
    primaryIntent,
    subIntents: baseIntent.subIntents || [],
    goal: baseIntent.goal || null,
    constraints,
    relativeAmount: {
      isRelative: slang.relativePercentage !== null,
      percentage: slang.relativePercentage,
      baseUnit: entities.fromToken || entities.token || 'portfolio'
    },
    implicitIntents,
    conditionalStrategy,
    timeframe,
    riskPreference,
    urgency: {
      priority: norm.includes('سریع') || norm.includes('fast') || norm.includes('urgent') ? 'HIGH' : 'NORMAL',
      deadline: null
    },
    entities: {
      ...entities,
      amount: slang.parsedAmount || entities.amount || baseIntent.entities?.amount || null,
      ...(baseIntent.entities || {})
    }
  };
}

export function determineMinimalClarification(intent = {}, context = {}) {
  const primaryIntent = intent.primaryIntent || intent.type || 'GENERAL';
  const entities = intent.entities || {};
  const missing = intent.missingFields || [];

  if (['SWAP', 'BUY', 'SELL'].includes(primaryIntent)) {
    if (!entities.tokenIn && !entities.fromToken && missing.includes('tokenIn')) {
      return {
        priority: 'EXECUTION',
        field: 'tokenIn',
        question: 'Which token would you like to swap from?',
        fa: 'از کدام توکن می‌خواهید تبدیل را انجام دهید؟',
        en: 'Which token would you like to swap from?'
      };
    }
    if (!entities.tokenOut && !entities.toToken && missing.includes('tokenOut')) {
      return {
        priority: 'EXECUTION',
        field: 'tokenOut',
        question: 'Which token would you like to receive?',
        fa: 'کدام ارز را می‌خواهید دریافت کنید؟',
        en: 'Which token would you like to receive?'
      };
    }
    if (!entities.amount && !entities.amountUsd && !entities.amountPct && missing.includes('amount')) {
      return {
        priority: 'FINANCIAL',
        field: 'amount',
        question: 'How much would you like to swap?',
        fa: 'چه مقدار می‌خواهید تبدیل کنید؟',
        en: 'How much would you like to swap?'
      };
    }
  }

  if (primaryIntent === 'SEND') {
    if (!entities.recipient && missing.includes('recipient')) {
      return {
        priority: 'SAFETY',
        field: 'recipient',
        question: 'What is the recipient address?',
        fa: 'آدرس گیرنده را مشخص کنید.',
        en: 'What is the recipient address?'
      };
    }
    if (!entities.token && missing.includes('token')) {
      return {
        priority: 'EXECUTION',
        field: 'token',
        question: 'Which token do you want to send?',
        fa: 'کدام توکن را می‌خواهید ارسال کنید؟',
        en: 'Which token do you want to send?'
      };
    }
  }

  if (missing.length > 0) {
    const f = missing[0];
    return {
      priority: 'OPTIONAL',
      field: f,
      question: `Please specify ${f}.`,
      fa: `لطفاً ${f} را مشخص کنید.`,
      en: `Please specify ${f}.`
    };
  }

  return null;
}

export function detectCorrectionOrConflict(text, session = null) {
  const isCorr = detectUserCorrection(text, session);
  const isConf = detectConflict(text);
  return {
    isCorrection: isCorr.isCorrection,
    isConflict: isConf.isConflict,
    details: isCorr.isCorrection ? isCorr : isConf
  };
}
