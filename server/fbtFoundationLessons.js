/** Authored stable teaching notes, not market evidence. Formulas assume the
 * explicitly stated toy model; examples are never a quote or forecast.
 * IDs/version make corrections auditable. No execution permissions here.
 */
export const FOUNDATION_LESSONS_VERSION = '1.0.0';
export const FOUNDATION_LESSONS = Object.freeze({
  'loss-recovery': {
    anchor: /loss|drawdown|break.?even|جبران|سربه\s*سر|ضرر|زیان|افت/i,
    en: 'A percentage loss and its recovery use different bases. After a fractional loss L, the remaining value is V × (1 − L); the gain needed to break even is L / (1 − L), for 0 ≤ L < 1. Hypothetical example: 100 loses 20% and becomes 80; returning to 100 needs 20 / 80 = 25%, not 20%. A 100% loss has no finite percentage recovery from zero. Fees, deposits and withdrawals change this simple calculation.',
    fa: 'درصد افت و درصد جبران پایه یکسانی ندارند. بعد از زیان کسری L، ارزش باقی‌مانده V × (1 − L) است و رشد لازم برای سربه‌سر شدن L / (1 − L) است؛ برای 0 ≤ L < 1. مثال فرضی: 100 با افت 20% به 80 می‌رسد؛ بازگشت به 100 به 20 / 80 = 25% رشد نیاز دارد، نه 20%. زیان 100% از پایه صفر با درصد رشد متناهی جبران نمی‌شود. کارمزد، واریز و برداشت این محاسبه ساده را تغییر می‌دهند.'
  },
  'compound-growth': {
    anchor: /compound(?:ed)?\s+(?:interest|growth|returns?)|compounding|reinvestment|interest on interest|(?:سود|رشد|بهره|بازده)\s*مرکب|بهره روی بهره/i,
    en: 'Simple growth applies the rate to the initial principal: V = P × (1 + r × n). Compound growth reinvests returns: V = P × (1 + r)^n, assuming a constant per-period rate r and n periods. Hypothetical example: 100 at 10% for two periods becomes 120 with simple growth and 121 with compounding. Negative returns compound too. An advertised APR or APY is not a guaranteed realized return; variable rates, fees and losses matter.',
    fa: 'رشد ساده نرخ را روی اصل سرمایه اعمال می‌کند: V = P × (1 + r × n). رشد مرکب بازده را دوباره سرمایه‌گذاری می‌کند: V = P × (1 + r)^n، با فرض نرخ ثابت r در هر دوره و n دوره. مثال فرضی: 100 با نرخ 10% در دو دوره، با رشد ساده 120 و با رشد مرکب 121 می‌شود. بازده منفی هم مرکب می‌شود. APR یا APY اعلامی تضمین بازده تحقق‌یافته نیست؛ نرخ متغیر، کارمزد و زیان مهم‌اند.'
  },
  'real-return': {
    anchor: /inflation|purchasing power|nominal|real return|real interest|تورم|قدرت خرید|اسمی|بازده واقعی|سود واقعی|بهره واقعی/i,
    en: 'Nominal return measures the change in money; real return measures purchasing power. For the same period and currency, real return = (1 + nominal return) / (1 + inflation) − 1. Hypothetical example: 10% nominal growth with 5% inflation gives 1.10 / 1.05 − 1 ≈ 4.76% real growth, before fees and taxes. Subtracting inflation gives only an approximation. The inflation index may not match your own spending basket.',
    fa: 'بازده اسمی تغییر مبلغ پول است؛ بازده واقعی تغییر قدرت خرید است. برای دوره و ارز یکسان: بازده واقعی = (1 + بازده اسمی) / (1 + تورم) − 1. مثال فرضی: رشد اسمی 10% با تورم 5%، برابر 1.10 / 1.05 − 1 ≈ 4.76% رشد واقعی، پیش از کارمزد و مالیات است. کم کردن تورم فقط تقریب است. شاخص تورم ممکن است با سبد هزینه شخصی شما یکسان نباشد.'
  },
  'expected-value': {
    anchor: /expected\s+(?:value|return|profit|payoff)|mathematical expectation|weighted payoff|امید ریاضی|(?:ارزش|بازده|سود)\s*مورد انتظار|وزنی پیامد/i,
    en: 'Expected value is the probability-weighted average of possible outcomes: E[X] = Σ pᵢ × xᵢ. Probabilities must be nonnegative and sum to one; use net outcomes, including costs. Hypothetical example: a 50% chance of gaining 20 and a 50% chance of losing 10 gives 0.5 × 20 + 0.5 × (−10) = 5. This does not mean the next outcome will be 5 or that profit is guaranteed. Estimation error, tail losses and position size still matter.',
    fa: 'امید ریاضی میانگین وزنی پیامدهای ممکن با احتمال آن‌هاست: E[X] = Σ pᵢ × xᵢ. احتمال‌ها باید نامنفی و مجموعشان یک باشد؛ پیامد خالص پس از هزینه را حساب کنید. مثال فرضی: احتمال 50% برای سود 20 و احتمال 50% برای زیان 10، برابر 0.5 × 20 + 0.5 × (−10) = 5 است. این یعنی نه نتیجه بعدی حتماً 5 است و نه سود تضمین شده است. خطای تخمین، زیان‌های شدید و اندازه موقعیت همچنان مهم‌اند.'
  },
  'correlation-causation': {
    anchor: /correlat|causat|causal|confound|همبستگی|علیت|علت و معلول|مخدوش/i,
    en: 'Correlation describes variables moving together; causation means changing one produces a change in another under specified conditions. A shared driver, reverse causality or chance can create correlation. Hypothetical example: two asset prices may both respond to the same interest-rate announcement; their co-movement alone does not establish that one caused the other. A causal claim needs a mechanism and evidence that addresses alternative explanations. Historical correlation can change and is not a trading guarantee.',
    fa: 'همبستگی یعنی متغیرها با هم تغییر می‌کنند؛ علیت یعنی تغییر یکی، تحت شرایط مشخص، باعث تغییر دیگری می‌شود. عامل مشترک، علیت معکوس یا تصادف می‌تواند همبستگی بسازد. مثال فرضی: قیمت دو دارایی ممکن است به یک خبر نرخ بهره واکنش نشان دهد؛ حرکت همزمان به‌تنهایی ثابت نمی‌کند یکی علت دیگری است. ادعای علی به سازوکار و شواهدی نیاز دارد که توضیح‌های جایگزین را بررسی کند. همبستگی تاریخی ممکن است تغییر کند و تضمین معامله نیست.'
  },
  'independent-events': {
    anchor: /independent.{0,24}(?:event|coin|probability|odds|trial|outcome|loss)|dependent event|coin flip|gambler|random trial|استقلال|رویداد.{0,12}مستقل|مستقل.{0,12}(?:رویداد|احتمال)|پرتاب سکه|قمارباز/i,
    en: 'Independent events satisfy P(A and B) = P(A) × P(B); observing A does not change the probability of B. In a hypothetical fair, independent coin-toss model, earlier tails do not make heads more likely next time: it remains 50%. Thinking a win is due solely because of earlier losses is the gambler’s fallacy. Market returns are not automatically independent or fair coin tosses; changing conditions and dependence need evidence. Never increase a position merely to recover a losing streak.',
    fa: 'رویدادهای مستقل رابطه P(A و B) = P(A) × P(B) دارند؛ دیدن A احتمال B را تغییر نمی‌دهد. در مدل فرضی پرتاب سکه سالم و مستقل، خط‌های قبلی احتمال شیر بعدی را بیشتر نمی‌کنند؛ هنوز 50% است. تصور اینکه فقط به خاطر باخت‌های قبلی نوبت برد رسیده، مغالطه قمارباز است. بازده بازار لزوماً مستقل یا مانند سکه سالم نیست؛ تغییر شرایط و وابستگی نیازمند شواهد است. فقط برای جبران باخت‌های پیاپی اندازه موقعیت را افزایش ندهید.'
  }
});
