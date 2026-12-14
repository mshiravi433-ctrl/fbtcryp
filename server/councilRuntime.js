/**
 * COUNCIL RUNTIME — وصل کردن وزن‌های Brier به شورای واقعی مغز
 * ===========================================================================
 * `server/councilWeights.js` ریاضیات را دارد؛ این ماژول آن را به دو نقطهٔ
 * واقعی وصل می‌کند، بدون اینکه منطق شورا را بازنویسی کند:
 *
 *   ۱. `weightedModelExecutor(inner)` — تابع `modelExecutor` شورا را می‌پیچد و
 *      یک رأی اضافه به **آرایشگر** (fbt-council-arbiter) می‌دهد که وزن‌دار
 *      است. خودِ اورکستریتور هیچ‌وقت وزن‌دهی نداشت؛ پس این کار کامل‌کنندهٔ
 *      یک قابلیتِ نیمه‌کاره است، نه ساختن شورای دوم.
 *
 *   ۲. `reweightedCouncilReport(report, weights)` — روی خروجی `convene`،
 *      احتمال‌های اعضا را با وزن‌شان جمع می‌زند و **در کنار** تصمیم قبلی
 *      می‌گذارد. تصمیم قبلی دست‌نخورده می‌ماند (`finalDecision`)، چون:
 *        · تغییر تصمیم یک شورای زنده بدون تست A/B، ریسک است؛
 *        · trace باید بتواند هر دو را نشان دهد و مغز بعداً انتخاب کند.
 *
 * ─── چرا «وزن صفر» مهم است ────────────────────────────────────────────────
 * عضوی که تاریخچه ندارد وزن صفر می‌گیرد، ولی **حذف نمی‌شود** — در
 * `ignored` می‌آید. حذفِ خاموش همان چیزی است که بعداً «چرا این تصمیم؟» را
 * بی‌جواب می‌گذارد.
 *
 * ─── هزینهٔ CPU ───────────────────────────────────────────────────────────
 * این ماژول هیچ مدل، هیچ شبکه و هیچ ابزاری صدا نمی‌زند. فقط چند ضرب و جمع
 * روی آرایه‌ای با اندازهٔ تعداد اعضا (≤ ۷). یعنی در مسیر درخواست، هزینه‌اش
 * قابل اندازه‌گیری با میکروثانیه است — و همین دلیل انتخاب «وزن‌دهی روی
 * خروجی موجود» به‌جای «اجرای دوبارهٔ شورا» است.
 */

import {
  COUNCIL_SCHEMA,
  buildCouncilWeights,
  combineWeightedVotes,
  explainCouncilDecision
} from './councilWeights.js';

export const COUNCIL_RUNTIME_SCHEMA = 'fbt.council.runtime.v1';

const LAWS = Object.freeze({ canExecute: false, canSign: false, canMoveFunds: false, noAdvice: true });

/** stance شورا → احتمالِ «بالا». نقشهٔ ثابت، بدون تفسیر آزاد. */
const STANCE_PROBABILITY = Object.freeze({
  bullish: 0.75,
  lean_long: 0.75,
  cautious: 0.6,
  neutral: 0.5,
  lean_short: 0.25,
  bearish: 0.25
});

/** confidence (۰..۱۰۰) → وزنِ درون‌عضوی؛ حداقل ۰٫۲ تا رأیِ کم‌اطمینان حذف نشود. */
export function confidenceToTrust(confidence) {
  const c = Number(confidence);
  if (!Number.isFinite(c)) return 0.5;
  return Math.max(0.2, Math.min(1, c / 100));
}

/**
 * آمار ارزیابی‌شده (همان شکل `missionControl.store.getAgentScoreboard`) را
 * به ورودی `buildCouncilWeights` تبدیل می‌کند.
 */
export function weightsFromScoreboard(rows = [], { agentIdKey = 'agent_id' } = {}) {
  const members = (Array.isArray(rows) ? rows : [])
    .map((r) => ({
      id: String(r?.[agentIdKey] ?? r?.agentId ?? r?.id ?? ''),
      samples: Number(r?.samples) || 0,
      brier: r?.brier === null || r?.brier === undefined ? null : Number(r.brier)
    }))
    .filter((m) => m.id);
  return buildCouncilWeights(members);
}

/** یک نظر شورا → یک رأی قابل‌وزن. بدون نظر ⇒ null (رأی جعلی ساخته نمی‌شود). */
export function opinionToVote(opinion) {
  if (!opinion || typeof opinion !== 'object') return null;
  const id = opinion.memberId || opinion.id;
  if (!id) return null;
  const stance = String(opinion.stance || '').toLowerCase();
  const probability = STANCE_PROBABILITY[stance];
  if (!Number.isFinite(probability)) return null;
  /* اگر شورا احتمال صریح داده باشد، همان اولویت دارد؛ stance فقط جانشین است. */
  const explicit = Number(
    opinion.probability ?? opinion.probabilityUp ?? opinion.confidenceProbability
  );
  return {
    id,
    probability: Number.isFinite(explicit) && explicit >= 0 && explicit <= 1 ? explicit : probability,
    trust: confidenceToTrust(opinion.confidence),
    stance,
    confidence: Number(opinion.confidence) || null
  };
}

/**
 * خروجی `convene` → خوانشِ وزن‌دار، در کنار تصمیم اصلی.
 *
 * فرمول رأی هر عضو:  weight(member) × trust(confidence) × P(stance)
 * یعنی عضوی که تاریخچهٔ خوبی دارد ولی مطمئن نیست، کمتر از عضوی با تاریخچهٔ
 * متوسط و اطمینان بالا اثر می‌گذارد.
 */
export function reweightedCouncilReport(report, weights) {
  if (!report || report.councilConvened !== true) {
    return {
      schema: COUNCIL_RUNTIME_SCHEMA,
      applied: false,
      reason: 'council did not convene — nothing to reweight',
      laws: LAWS
    };
  }

  const opinions = Array.isArray(report.memberOpinions) ? report.memberOpinions : [];
  const votes = opinions.map(opinionToVote).filter(Boolean)
    /* trust را در احتمال ضرب نمی‌کنیم (وزن را باید وزن‌دهی کند)، پس اینجا
       احتمال را با trust به سمت ۰٫۵ می‌کشیم — یعنی «کم‌اطمینان = رأی ضعیف». */
    .map((v) => ({
      id: v.id,
      probability: 0.5 + (v.probability - 0.5) * v.trust
    }));

  const combined = combineWeightedVotes(weights, votes);
  const explained = explainCouncilDecision(weights, votes);

  return {
    schema: COUNCIL_RUNTIME_SCHEMA,
    /* «اعمال‌شده» یعنی هم رأی وزن‌دار داشته باشیم و هم وزن‌ها اندازه‌گیری‌شده
       باشند. وزن برابر (بدون تاریخچه) یعنی اعمال نشده — ولی خوانش ثبت می‌شود. */
    applied: combined.decision !== null && weights?.applied === true,
    hasWeightedRead: combined.decision !== null,
    weighted: combined,
    explanation: explained,
    weightSet: {
      degraded: weights?.degraded !== false,
      memberCount: weights?.memberCount ?? 0,
      eligibleCount: weights?.eligibleCount ?? 0,
      applied: weights?.applied === true,
      sum: weights?.sum ?? null
    },
    /**
     * تصمیم اصلی شورا دست‌نخورده می‌ماند. اگر وزن‌دار با آن اختلاف داشته
     * باشد، این اختلاف **ثبت** می‌شود، نه اینکه به‌جای آن بنشیند.
     */
    original: {
      action: report?.finalDecision?.action ?? null,
      stance: report?.finalDecision?.stance ?? null,
      confidence: report?.confidence?.score ?? null
    },
    agreesWithOriginal:
      combined.decision === null
        ? null
        : (combined.decision === 'lean_long' && ['bullish', 'lean_long'].includes(String(report?.finalDecision?.stance)))
          || (combined.decision === 'lean_short' && ['bearish', 'lean_short'].includes(String(report?.finalDecision?.stance)))
          || (combined.decision === 'lean_long' && Number(report?.finalDecision?.stance === 'neutral' ? 0.5 : 1) === 0.5),
    laws: LAWS
  };
}

/**
 * `modelExecutor` شورا را می‌پیچد و یک رأی وزن‌دار برای آرایشگر اضافه می‌کند.
 *
 *   const out = await brain.run({ ..., modelExecutor: weightedModelExecutor({ inner: executor, weights }) })
 *
 * قواعد:
 *   · هرگز `inner` را دوبار صدا نمی‌زند (هزینهٔ CPU دو برابر می‌شد)؛
 *   · نتیجهٔ ارکستراسیون دست‌نخورده برمی‌گردد؛ فقط `weighted` اضافه می‌شود؛
 *   · اگر وزن‌ها آماده نباشند (`applied:false`)، آرایشگر همان مسیر قبلی را
 *     می‌رود — «وزن‌دهی» هرگز جای تصمیم را نمی‌گیرد.
 */
export function weightedModelExecutor({ inner, weights, now = () => Date.now() } = {}) {
  if (typeof inner !== 'function') {
    throw new TypeError('weightedModelExecutor needs an `inner` modelExecutor');
  }
  const w = weights || buildCouncilWeights([]);
  return async function wrappedModelExecutor(args) {
    const result = await inner(args);
    /* CPU: این بخش فقط چند ضرب است؛ هیچ فراخوانی مدلی اینجا نیست. */
    const memberId = args?.member?.memberId || args?.member?.id || args?.baseline?.memberId;
    if (!memberId || !result) return result;
    const vote = opinionToVote({
      memberId,
      stance: result.stance,
      confidence: result.confidence,
      probability: result.probability
    });
    if (!vote) return result;
    const one = combineWeightedVotes(w, [{ id: vote.id, probability: vote.probability }]);
    return {
      ...result,
      weighted: {
        schema: COUNCIL_SCHEMA,
        memberId,
        weight: (w.weights || []).find((x) => x.id === memberId)?.weight ?? 0,
        weightedProbability: one.probability,
        degraded: w.degraded === true,
        at: now()
      }
    };
  };
}

/**
 * ملخص یک‌خطی برای trace مغز. همیشه می‌گوید وزن‌دار بوده یا نه، تا کسی
 * «وزن‌دهی» را از خروجی حدس نزند.
 */
export function describeCouncilWeighting(weighted) {
  if (!weighted || weighted.applied !== true) {
    return weighted?.reason || 'وزن‌دهی اعمال نشد (دادهٔ کافی نبود)';
  }
  const w = weighted.weighted;
  const who = weighted.explanation?.biggestInfluence || '—';
  return (
    `وزن‌دار: ${Math.round(w.probability * 100)}٪ بالا از ${w.used.length} رأی، ` +
    `بیشترین نفوذ ${who}، لبه ${w.edge.toFixed(3)}` +
    (w.actionable ? '' : ' — لبه کم است، سیگنال نیست') +
    (weighted.weightSet.degraded ? ' (حالت پایه: وزن برابر)' : '')
  );
}

export default weightedModelExecutor;
