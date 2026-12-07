/**
 * DEEP COUNCIL — «وزن شورا از کجا می‌آید؟»
 * ===========================================================================
 * مغز مرکزی چند «عضو شورا» دارد و باید نظرشان را جمع کند. تا امروز این
 * جمع‌کردن با وزن ثابت بود: هر عضو یک رأی. اما پروژه یک منبعِ اندازه‌گیری
 * دارد که تا حالا استفاده نمی‌شد: **Brier** هر عضو روی پیش‌بینی‌های
 * ارزیابی‌شده (`server/missionControl/store.js`).
 *
 * این ماژول همان عدد را به وزن تبدیل می‌کند، با سه قید:
 *
 *   ۱. **حداقل نمونه**: عضوی با ۴ نمونه ارزیابی‌شده وزن نمی‌گیرد
 *      (`MIN_EVALUATED_SAMPLES`). وگرنه یک حدسِ شانسی، شورا را می‌چرخاند.
 *   ۲. **سقف نفوذ**: هیچ عضوی بیش از `MAX_WEIGHT_SHARE` از کل وزن را نمی‌گیرد،
 *      و هیچ‌کس هم به صفر نمی‌رسد — شورا باید شورا بماند.
 *   ۳. **بی‌طرفی وقتی داده نیست**: بدون آمار، همه وزن برابر می‌گیرند و
 *      خروجی `degraded:true` دارد. «وزن‌دهی» با صفر داده، همان دروغِ
 *      عددی است که این پروژه از آن فرار می‌کند.
 *
 * ─── چرا Brier و نه «درصد درست» ───────────────────────────────────────────
 * Brier = میانگین (p − y)². هم اشتباه را جریمه می‌کند، هم **اطمینانِ بی‌جا**
 * را. عضوی که همیشه ۰٫۹ می‌گوید و نصف مواقع اشتباه می‌کند، Brier بدتری از
 * عضوی دارد که ۰٫۶ می‌گوید و همان تعداد را درست می‌گوید — و همین است که
 * یک شورا باید بفهمد.
 *
 * ─── چیزی که این ماژول نیست ──────────────────────────────────────────────
 * · هیچ I/O، هیچ شبکه، هیچ پایگاه‌داده‌ای. آمار را caller می‌دهد.
 * · هیچ تصمیم معاملاتی نمی‌گیرد و هیچ وزنِ کوانتومی‌ای را «درست» اعلام
 *   نمی‌کند؛ فقط عدد را با قاعده تبدیل می‌کند.
 * · `laws` هر سه false — مثل بقیهٔ لبه‌ها.
 */

export const COUNCIL_SCHEMA = 'fbt.council.weighted.v1';

/** کمترین تعداد پیش‌بینی ارزیابی‌شده تا یک عضو حق رأی وزن‌دار بگیرد. */
export const MIN_EVALUATED_SAMPLES = 8;
/** هیچ عضوی بیش از این سهم از کل وزن نمی‌گیرد (شورا، نه دیکتاتور). */
export const MAX_WEIGHT_SHARE = 0.4;
/** سقفِ Brier برای وزن‌گرفتن؛ بالاتر از این یعنی «بدتر از سکهٔ منصفه». */
export const MAX_USABLE_BRIER = 0.25;

const LAWS = Object.freeze({ canExecute: false, canSign: false, canMoveFunds: false, noAdvice: true });
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * یک عضو → یک وزن خام.
 *
 *   weight = (۱ − ۲·Brier)  برای Brier ≤ ۰٫۲۵
 *
 * دلیل شکل فرمول: Brier = ۰٫۲۵ همان «همیشه ۰٫۵ گفتن» است (بدون اطلاعات).
 * پس در ۰٫۲۵ وزن صفر می‌شود، در ۰ (بی‌نقص) وزن ۱، و خطی بین‌شان. عضوی که
 * بدتر از سکه است، وزن منفی نمی‌گیرد — حذف می‌شود.
 */
export function rawWeight(member) {
  const samples = Number(member?.samples) || 0;
  const raw = member?.brier;
  /* `Number(null)` صفر می‌شود و وزن کامل می‌دهد — همان باگ کلاسیکی که یک
     عضو بی‌تاریخ را «بی‌نقص» نشان می‌دهد. پس اول null/undefined را رد کن. */
  const brier = raw === null || raw === undefined || raw === '' ? NaN : Number(raw);
  if (samples < MIN_EVALUATED_SAMPLES) {
    return { weight: 0, reason: `samples ${samples} < ${MIN_EVALUATED_SAMPLES}` };
  }
  if (!Number.isFinite(brier)) return { weight: 0, reason: 'brier is not a number' };
  if (brier >= MAX_USABLE_BRIER) {
    return { weight: 0, reason: `brier ${brier.toFixed(3)} worse than coin-flip 0.25` };
  }
  const w = 1 - 2 * brier;                       // ۰٫۲۵ → ۰ ؛ ۰ → ۱
  /* اطمینانِ افراطی هم جریمه دارد: ۲۰۰ نمونه با Brier ۰٫۰۲ نباید ۱۰ برابر
     عضوی با ۸۰۰ نمونه وزن بگیرد. مهار لگاریتمی نمونه. */
  const sampleFactor = Math.min(1, Math.log2(1 + samples) / Math.log2(1 + 400));
  return {
    weight: Number((Math.max(0, w) * sampleFactor).toFixed(6)),
    reason: `brier ${brier.toFixed(3)} · samples ${samples}`,
    sampleFactor: Number(sampleFactor.toFixed(4))
  };
}

/**
 * آمار اعضا → وزن‌های نرمال‌شده.
 *
 * @param {Array<{id:string, samples:number, brier:number|null}>} members
 * @returns {{ok:boolean, degraded:boolean, weights:Array, note:string}}
 */
export function buildCouncilWeights(members = []) {
  const list = Array.isArray(members) ? members.filter((m) => m && typeof m.id === 'string' && m.id) : [];
  if (!list.length) {
    return {
      schema: COUNCIL_SCHEMA,
      ok: false,
      degraded: true,
      memberCount: 0,
      weights: [],
      /** تاریخچه‌ای نیست: وزن‌دهی «صفر» نیست، «اعمال‌نشده» است. */
      applied: false,
      note: 'هیچ عضوی داده نشد — وزنی ساخته نمی‌شود.',
      laws: LAWS
    };
  }

  const scored = list.map((m) => ({ id: m.id, ...rawWeight(m), samples: Number(m.samples) || 0, brier: m.brier ?? null }));
  const eligible = scored.filter((s) => s.weight > 0);
  const degraded = eligible.length === 0;

  /* بدون دادهٔ کافی: وزن برابر. این «حالت پایه» است، نه شکست. */
  /* سقف مؤثر برای هر دو شاخه لازم است (با n عضو، سقف کمتر از ۱/n ممکن نیست). */
  const cap = Math.max(MAX_WEIGHT_SHARE, 1 / list.length);
  let weights;
  if (degraded) {
    const even = Number((1 / list.length).toFixed(6));
    weights = list.map((m) => ({
      id: m.id,
      weight: even,
      share: even,
      capped: false,
      reason: 'no eligible history — equal weight'
    }));
  } else {
    /* اعضای بدون داده وزن حداقلی می‌گیرند تا کاملاً از شورا حذف نشوند. */
    const floor = 0.02;
    const raw = list.map((m) => {
      const s = scored.find((x) => x.id === m.id);
      return { id: m.id, raw: s.weight > 0 ? s.weight : floor, reason: s.reason };
    });
    let total = raw.reduce((a, b) => a + b.raw, 0) || 1;

    /* سقف سهم. نکتهٔ ریاضی: با n عضو، هیچ سقفی کمتر از ۱/n ممکن نیست
       (جمع باید ۱ باشد). پس سقف مؤثر = max(سقف، ۱/n) — وگرنه با دو عضو،
       حلقه هیچ‌وقت به جمع ۱ نمی‌رسد و وزن‌ها بی‌معنی می‌شوند. */
    let shares = raw.map((r) => r.raw / total);
    for (let pass = 0; pass < 6; pass += 1) {
      const over = shares.map((s) => s > cap + 1e-12);
      if (!over.some(Boolean)) break;
      let excess = 0;
      shares = shares.map((s, i) => {
        if (over[i]) { excess += s - cap; return cap; }
        return s;
      });
      const underIdx = shares.map((s, i) => (!over[i] ? i : -1)).filter((i) => i >= 0);
      const underTotal = underIdx.reduce((a, i) => a + shares[i], 0) || 1;
      for (const i of underIdx) shares[i] += (excess * shares[i]) / underTotal;
    }
    total = shares.reduce((a, b) => a + b, 0) || 1;
    weights = raw.map((r, i) => ({
      id: r.id,
      weight: Number((shares[i] / total).toFixed(6)),
      share: Number((shares[i] / total).toFixed(6)),
      ratioVsEven: Number(((shares[i] / total) * list.length).toFixed(3)),
      capped: shares[i] >= cap - 1e-9,
      reason: r.reason
    }));
  }

  /* جمع باید ۱ باشد — بدون استثنا. */
  const sum = weights.reduce((a, w) => a + w.weight, 0);
  const drift = Math.abs(sum - 1);
  return {
    schema: COUNCIL_SCHEMA,
    ok: true,
    /**
     * آیا این وزن‌ها را می‌توان «وزن اندازه‌گیری‌شده» نامید؟ با نبودِ
     * تاریخچه، وزن‌ها برابرند و `applied:false` است — تفاوت بین «همه
     * مساوی‌اند» و «همه اندازه‌گیری شده‌اند» را باید بشود دید.
     */
    applied: !degraded,
    degraded,
    memberCount: list.length,
    eligibleCount: eligible.length,
    weights,
    sum: Number(sum.toFixed(6)),
    normalised: drift < 1e-4,
    note: degraded
      ? 'دادهٔ ارزیابی‌شدهٔ کافی وجود ندارد؛ همه وزن برابر گرفتند (حالت پایه).'
      : `${eligible.length} عضو از ${list.length} عضو دادهٔ کافی داشتند؛ وزن‌ها با Brier و سقف ${Number(cap.toFixed(3))} نرمال شدند.`,
    laws: LAWS
  };
}

/**
 * رأی‌های وزنی → یک تصمیم.
 *
 * هر رأی: `{ id, probability }` — احتمالِ «بالا» از دید آن عضو.
 * عضوی که وزن ندارد رأی نمی‌دهد، ولی **دیده می‌شود** (در `ignored`)، چون
 * حذفِ خاموشِ یک عضو همان چیزی است که بعداً «چرا این تصمیم گرفته شد؟» را
 * بی‌جواب می‌گذارد.
 */
export function combineWeightedVotes(weights, votes = []) {
  const wById = new Map((weights?.weights || []).map((w) => [w.id, w.weight]));
  const used = [];
  const ignored = [];
  let num = 0;
  let den = 0;
  for (const v of votes) {
    const w = wById.get(v.id);
    if (!w || !Number.isFinite(Number(v.probability))) { ignored.push({ id: v.id, reason: w ? 'bad probability' : 'no weight' }); continue; }
    const p = clamp(Number(v.probability), 0, 1);
    num += w * p;
    den += w;
    used.push({ id: v.id, weight: w, probability: Number(p.toFixed(4)) });
  }
  if (!den) {
    return {
      schema: COUNCIL_SCHEMA,
      decision: null,
      probability: null,
      used,
      ignored,
      reason: 'هیچ رأی وزن‌داری نرسید',
      laws: LAWS
    };
  }
  const p = num / den;
  return {
    schema: COUNCIL_SCHEMA,
    decision: p >= 0.5 ? 'lean_long' : 'lean_short',
    probability: Number(p.toFixed(4)),
    edge: Number(Math.abs(p - 0.5).toFixed(4)),
    /** اگر لبه کوچک باشد، تصمیم «بی‌اثر» است — نه سیگنال. */
    actionable: Math.abs(p - 0.5) >= 0.02,
    used,
    ignored,
    coverage: Number((den / Math.max(1e-9, [...wById.values()].reduce((a, b) => a + b, 0))).toFixed(3)),
    reason: `وزن‌دار: ${used.length} رأی از ${used.length + ignored.length}`,
    laws: LAWS
  };
}

/**
 * گزارش «چرا این تصمیم»: هر عضو، وزنش، رأیش، و سهمش در نتیجه.
 * این چیزی است که یک جعبه‌سیاه ندارد و باید در trace مغز دیده شود.
 */
export function explainCouncilDecision(weights, votes = []) {
  const combined = combineWeightedVotes(weights, votes);
  const contrib = combined.used.map((u) => ({
    id: u.id,
    weight: u.weight,
    probability: u.probability,
    contribution: Number((u.weight * u.probability).toFixed(6)),
    pull: u.probability >= 0.5 ? 'up' : 'down'
  }));
  return {
    schema: COUNCIL_SCHEMA,
    combined,
    contributions: contrib,
    biggestInfluence: contrib.length ? contrib.slice().sort((a, b) => b.weight - a.weight)[0].id : null,
    disagreement: contrib.length
      ? Number((Math.max(...contrib.map((c) => c.probability)) - Math.min(...contrib.map((c) => c.probability))).toFixed(3))
      : null,
    laws: LAWS
  };
}

export default buildCouncilWeights;
