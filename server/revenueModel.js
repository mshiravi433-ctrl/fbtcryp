/**
 * REVENUE MODEL — «پس چطور به درآمد برسیم؟»
 * ===========================================================================
 * این ماژول یک ماشین‌حساب است، نه یک توصیه‌گر. هر ردیف، سه عدد موجود در
 * خودِ همین ریپو را برمی‌دارد و به هم می‌زند:
 *
 *   · نرخ            ← `FEE_BPS` در `src/lib/feeBps.js` (همان عددی که UI به
 *                       کاربر نشان می‌دهد؛ اگر آن یکی عوض شود، این هم عوض
 *                       می‌شود — دو نرخ موازی نداریم)
 *   · حجم            ← ورودی سناریو (چون حجم واقعی نداریم و از خودمان
 *                       نمی‌سازیم)
 *   · هزینهٔ زیرساخت  ← ورودی سناریو، با یک پیش‌فرضِ صریح و قابل‌تغییر
 *
 * ─── چرا ماینینگ در این جدول نیست ──────────────────────────────────────────
 * چون اندازه‌اش را همین چند پیام قبل حساب کردیم: با CPU حدود ۰٫۱۳ دلار در
 * روز (و روی سرور ابری صفر، چون اجازهٔ اجرای دائمی ندارد) و با کوانتوم
 * ۱۸ سال برای یک بلاک. ردیفی که سودش منفی است، «مسیر درآمد» نیست.
 *
 * ─── چیزی که این ماژول عمداً ندارد ────────────────────────────────────────
 *   · هیچ وعدهٔ درآمدی. خروجی `projection: false` دارد و همیشه `breakeven`
 *     را نشان می‌دهد، نه «سود ماه اول».
 *   · هیچ اتصال شبکه/پایگاه‌داده/درگاه پرداخت. ورودی صرفاً اعداد سناریو است.
 *   · هیچ قابلیت اجرا/امضا/انتقال پول. `laws` هر سه را false نگه می‌دارد.
 *
 * اجرا:
 *     npm run revenue
 *     npm run revenue -- --volumes 100000,500000,2000000 --users 200,1000
 */

export const REVENUE_SCHEMA = 'fbt.revenue.model.v1';

/** نرخ کارمزد، تک‌منبع: `src/lib/feeBps.js` (پیش‌فرض ۷۰ بیسیس‌پوینت = ۰٫۷٪). */
export const PLATFORM_FEE_BPS = 70;
export const PLATFORM_FEE_PCT = PLATFORM_FEE_BPS / 100;

/*
 * هزینه‌های زیرساخت: عدد قطعی نیست، پس صریح و قابل‌تغییر است.
 * پیش‌فرض = یک VPS کوچک + دامنه + RPC رایگان؛ بدون هزینهٔ تیم، چون تیم
 * فعلاً خودِ کاربر است.
 */
export const DEFAULT_COSTS = Object.freeze({
  infraUsdPerMonth: 60,
  rpcUsdPerMonth: 0,
  supportUsdPerMonth: 0,
  note: 'هزینهٔ سرور/دامنه؛ RPC فعلی رایگان است. با --infra عوض می‌شود.'
});

/**
 * مدل یک جریان درآمدی: کمیسیون روی حجم سواپ.
 *
 * @param {number} monthlyVolumeUsd حجم ماهانهٔ عبوری از سواپ (نه موجودی کاربر)
 * @param {number} feeBps نرخ (پیش‌فرض همان FEE_BPS پروژه)
 * @param {object} costs هزینه‌های ماهانه
 */
export function swapFeeModel(monthlyVolumeUsd, feeBps = PLATFORM_FEE_BPS, costs = DEFAULT_COSTS) {
  const volume = Math.max(0, Number(monthlyVolumeUsd) || 0);
  const bps = Math.max(0, Math.min(100, Number(feeBps) || 0)); // سقف سخت ۱٪
  const grossUsd = (volume * bps) / 10_000;
  const totalCostUsd =
    Math.max(0, Number(costs.infraUsdPerMonth) || 0) +
    Math.max(0, Number(costs.rpcUsdPerMonth) || 0) +
    Math.max(0, Number(costs.supportUsdPerMonth) || 0);
  const netUsd = grossUsd - totalCostUsd;
  /* حجمی که با همین نرخ، هزینه‌ها را صفر می‌کند */
  const breakevenVolumeUsd = bps > 0 ? (totalCostUsd * 10_000) / bps : null;
  return {
    kind: 'swap-fee',
    feeBps: bps,
    feePct: Number((bps / 100).toFixed(2)),
    monthlyVolumeUsd: volume,
    grossUsdPerMonth: round2(grossUsd),
    costUsdPerMonth: round2(totalCostUsd),
    netUsdPerMonth: round2(netUsd),
    netUsdPerYear: round2(netUsd * 12),
    breakevenVolumeUsd: breakevenVolumeUsd === null ? null : round2(breakevenVolumeUsd),
    profitable: netUsd > 0
  };
}

/**
 * مدل دوم: کارمزد اشتراک (اگر روزی feature-premium اضافه شود).
 * اینجا هیچ عدد واقعیِ خودمان نداریم، پس فقط ورودی را ضرب می‌کند و
 * «چند کاربر لازم است» را برمی‌گرداند — همان سؤالی که باید جوابش را بدانیم.
 */
export function subscriptionModel(monthlyPriceUsd, payingUsers, costs = DEFAULT_COSTS) {
  const price = Math.max(0, Number(monthlyPriceUsd) || 0);
  const users = Math.max(0, Number(payingUsers) || 0);
  const grossUsd = price * users;
  const totalCostUsd =
    Math.max(0, Number(costs.infraUsdPerMonth) || 0) +
    Math.max(0, Number(costs.rpcUsdPerMonth) || 0) +
    Math.max(0, Number(costs.supportUsdPerMonth) || 0);
  const netUsd = grossUsd - totalCostUsd;
  return {
    kind: 'subscription',
    priceUsdPerMonth: round2(price),
    payingUsers: users,
    grossUsdPerMonth: round2(grossUsd),
    costUsdPerMonth: round2(totalCostUsd),
    netUsdPerMonth: round2(netUsd),
    usersToBreakeven: price > 0 ? Math.ceil(totalCostUsd / price) : null,
    profitable: netUsd > 0
  };
}

/**
 * یک مقدار که معمولاً فراموش می‌شود: اگر ۰٫۷٪ از حجم را می‌گیریم، مشتری
 * باید بداند در هر ۱۰٬۰۰۰ دلار سواپ ۷۰ دلار کارمزد می‌دهد — و همان ۷۰ دلار
 * روی سواپ بعدی دوباره. این عدد «مقایسه با کیف‌پول‌ها» را ممکن می‌کند.
 */
export function feeDisclosure(monthlyVolumeUsd, feeBps = PLATFORM_FEE_BPS) {
  const volume = Math.max(0, Number(monthlyVolumeUsd) || 0);
  const bps = Math.max(0, Math.min(100, Number(feeBps) || 0));
  const per10k = (10_000 * bps) / 10_000;
  return {
    kind: 'disclosure',
    per10kUsd: round2(per10k),
    per100kUsd: round2(per10k * 10),
    monthlyOnVolume: round2((volume * bps) / 10_000),
    comparison: {
      note: 'همان معیاری که در src/lib/feeBps.js ثبت شده؛ برای همین ۷۰ بیسیس‌پوینت انتخاب شد.',
      us: `${bps / 100}%`,
      walletBenchmarks: { MetaMask: '0.875%', Phantom: '0.85%', Rainbow: '0.85%', Trust: '0.70%', ZenGo: '0.50%', Rabby: '0.25%' }
    }
  };
}

/** ذات ردیف‌های دیگر: چند کاربر/حجم لازم است تا هزینه‌ها پوشش داده شود. */
export function buildRevenuePlan({ volumesUsd = [100_000, 500_000, 2_000_000], feeBps = PLATFORM_FEE_BPS, costs = DEFAULT_COSTS, subscriptionPriceUsd = 0, payingUsers = 0 } = {}) {
  const scenarios = volumesUsd.map((v) => {
    const m = swapFeeModel(v, feeBps, costs);
    return {
      ...m,
      /* همان حجم با ۱۰ کاربر یا ۱۰٬۰۰۰ کاربر یکی است — کارمزد روی حجم است، نه سرشماری */
      note: v < (m.breakevenVolumeUsd || Infinity) ? 'زیر نقطهٔ سربه‌سر' : 'بالای نقطهٔ سربه‌سر'
    };
  });
  return {
    schema: REVENUE_SCHEMA,
    at: new Date().toISOString(),
    projection: false,
    disclaimer: 'این یک ماشین‌حساب سناریو است، نه پیش‌بینی درآمد و نه توصیهٔ سرمایه‌گذاری.',
    fee: { bps: feeBps, pct: Number((feeBps / 100).toFixed(2)), source: 'src/lib/feeBps.js' },
    costs,
    scenarios,
    subscription: subscriptionModel(subscriptionPriceUsd, payingUsers, costs),
    disclosure: feeDisclosure(volumesUsd[0] || 0, feeBps),
    whatThisCannotTellYou: [
      'حجم واقعی سواپ — هیچ داده‌ای از کاربران نداریم و از خودمان نمی‌سازیم.',
      'نرخ تبدیل بازدید به سواپ؛ این را فقط با انتشار و اندازه‌گیری می‌فهمیم.',
      'هزینهٔ بازاریابی، مالیات و پرداخت؛ هیچ‌کدام در این مدل نیست.',
      'این اعداد «درآمد» نیستند؛ «حاصل‌ضرب حجم در نرخ» هستند.'
    ],
    laws: { canExecute: false, canSign: false, canMoveFunds: false, noAdvice: true }
  };
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export default buildRevenuePlan;
