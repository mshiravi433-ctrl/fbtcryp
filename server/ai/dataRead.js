/**
 * THE READING LAYER — what a data surface understands about its own numbers.
 * ---------------------------------------------------------------------------
 * The platform had plenty of endpoints that return numbers and almost none
 * that say what the numbers MEAN. `POST /api/forecast` answered with a cone of
 * predicted candles and nothing else; a user had to eyeball 48 bars to decide
 * whether the model was calling up, down, or noise. `/api/scenario/context`
 * answered with a dozen `status` fields and left the reader to count them.
 *
 * This module is the missing judgment — computed, not generated:
 *
 *   · it never calls a model, opens a socket, or reads the clock beyond the
 *     `now` it is handed, so it costs microseconds and can sit on a polled
 *     route;
 *   · it refuses to answer when the input cannot support an answer. Every
 *     function returns `ok:false` + `reason` + `summary:null` rather than a
 *     hedge dressed as a reading. A caller renders «—» for that, not a guess;
 *   · every number in the prose is derived from the payload the caller just
 *     produced, so nothing here can drift away from the data it describes.
 *
 * WHY THIS IS A REASONING MODULE AND NOT A FORMATTER. A formatter restates its
 * input. `readForecastCone` turns a predicted path plus the last close into a
 * bias, a confidence in [0,1] built from two independent measurements
 * (how much of the cone the net move is, and how consistently the steps agree
 * with it), and the price level at which the reading would be WRONG. The last
 * of those is the part a formatter cannot produce, and it is the part that
 * makes the reading falsifiable instead of decorative.
 *
 * Locales mirror the rest of the product: fa / ar / en. Anything else falls
 * back to English text with the caller's digits, because a reading in the wrong
 * language is worse than one in a second language.
 */

import { localizePlan, outputLocaleSupport, OUTPUT_LOCALES } from '../../src/lib/intent-ai/outputLocales.js';
import { PROFIT_PLAN_SCHEMA as PLANNER_PLAN_SCHEMA } from '../../src/lib/intent-ai/multiVenuePlanner.js';

export const DATA_READ_SCHEMA = 'fbt.ai.data-read.v1';

const FALLBACK_LOCALE = 'en';

/** Formatters are built once per locale: Intl construction is the expensive part. */
const NUMBER_FMT = new Map();
function fmt(value, locale, maxDigits = 2) {
  if (!Number.isFinite(value)) return '—';
  const key = `${locale}:${maxDigits}`;
  let nf = NUMBER_FMT.get(key);
  if (!nf) {
    nf = new Intl.NumberFormat(localeTag(locale), {
      minimumFractionDigits: 0,
      maximumFractionDigits: maxDigits
    });
    NUMBER_FMT.set(key, nf);
  }
  return nf.format(value);
}

function localeTag(locale) {
  const raw = String(locale || FALLBACK_LOCALE).toLowerCase();
  if (raw.startsWith('fa')) return 'fa-IR';
  if (raw.startsWith('ar')) return 'ar-EG';
  return 'en-US';
}

function lang(locale) {
  const raw = String(locale || FALLBACK_LOCALE).toLowerCase();
  if (raw.startsWith('fa')) return 'fa';
  if (raw.startsWith('ar')) return 'ar';
  return 'en';
}

/** Digits appropriate for the price magnitude: 0.5 needs more than 65 000. */
function priceDigits(value) {
  const abs = Math.abs(Number(value) || 0);
  if (abs >= 1000) return 0;
  if (abs >= 1) return 2;
  if (abs >= 0.01) return 4;
  return 6;
}

const T = {
  fa: {
    up: 'صعودی',
    down: 'نزولی',
    range: 'بدون‌روند',
    from: 'از',
    to: 'به',
    move: 'حرکت',
    band: 'پهنای مخروط',
    confidence: 'اطمینان',
    falsifierLow: 'اگر قیمت زیر {v} ببندد، این خوانشِ صعودی باطل است.',
    falsifierHigh: 'اگر قیمت بالای {v} ببندد، این خوانشِ نزولی باطل است.',
    falsifierRange: 'اگر قیمت از {lo} یا {hi} بیرون بزند، «بدون‌روند» دیگر برقرار نیست.',
    notATarget: 'این یک پیش‌بینیِ مدل است، نه هدف قیمتی و نه توصیهٔ مالی.',
    provider: 'مدل',
    insufficient: 'داده برای خوانش کافی نیست',
    ready: 'آماده — آخرین استنتاج با موفقیت انجام شد.',
    unverified: 'پیکربندی شده ولی هنوز استنتاجِ موفق ندیده؛ آمادهبودن اثبات نشده است.',
    degraded: 'مدارِ محافظ باز است؛ خروجی از مدلِ پایه می‌آید نه مدلِ اصلی.',
    baseline: 'هیچ مسیرِ مدلی پاسخ نداد؛ خروجی از مدلِ پایه (drift-volatility) است — نه از کرونوس.',
    localModel: 'مدلِ کرونوس روی همین سرور اجرا می‌شود (گراف‌های ONNX منتشرشده)؛ کارگرِ پایتون پیکربندی نشده، ولی خروجی از مدلِ واقعی است.',
    localFalsifier: 'اگر گراف‌های ONNX در استقرار نباشند یا بودجهٔ استنتاج تمام شود، همین مسیر هم به مدلِ پایه سقوط می‌کند.',
    allOk: 'همهٔ منابع خوانده شد',
    partial: 'بخشی از منابع خوانده نشد',
    dark: 'هیچ منبعی خوانده نشد',
    sources: 'منابع',
    missing: 'خوانده نشد',
    archiveOk: 'آرشیو: {n} روزِ مشاهده‌شده از {req} روز درخواستی.',
    archiveStale: 'آخرین روزِ آرشیو {d} است؛ {gap} روز فاصله یعنی داده کهنه است.',
    archiveEmpty: 'آرشیو خالی است (یا ذخیره‌سازی تنظیم نشده) — چیزی برای خواندن نیست.',
    today: 'امروز',
    daysAgo: '{n} روز پیش',
    channelsReady: 'کانال‌های اعلانِ آماده: {list}.',
    channelsBlocked: 'کانال‌های مسدود: {list}.',
    noChannel: 'هیچ کانال اعلانی آماده نیست؛ اعلان‌ها ارسال نمی‌شوند.',
    none: 'هیچ',
    observedDaysWord: 'روزِ مشاهده‌شده',
    rangeLabel: 'پهنای بازه',
    lastPoint: 'آخرین نقطه',
    historyNotForecast: 'این خوانش از گذشته است، نه پیش‌بینی آینده.',
    seriesFalsifier: 'اگر قیمت زیر {v} بسته شود، این روند در همین بازه دیگر برقرار نیست.',
    planTitle: 'پلنِ سود',
    planReachable: 'هدف در افقِ پلن دست‌یافتنی است',
    planUnreachable: 'هدف در افقِ پلن دست‌یافتنی نیست — {reason}',
    planYears: 'برآورد {n} سال',
    planNoYield: 'دادهٔ بازده برای این بخش زنده نیست؛ سهمش از پیش‌بینی حذف شده',
    planMissing: 'بازارِ خوانده‌نشده: {list}',
    planLocale: 'زبانِ درخواستی {lang} {state}',
    planLocaleOk: 'پشتیبانی می‌شود',
    planLocaleFallback: 'پشتیبانی نمی‌شود؛ خروجی به انگلیسی می‌افتد',
    planNotExecution: 'این پلن اجرا نمی‌کند؛ هر جابه‌جایی از دروازهٔ تأیید و امضای شما رد می‌شود.',
    planUnknown: 'دستیافتنی‌بودنِ هدف اعلام نشده — پلن دادهٔ کافی برای حکم ندارد',
    planProjected: 'بازدهِ سالانهٔ برآوردی {p}% در برابرِ نیازِ {n}%',
    localeCoverage: 'زبان‌های خروجی: {n} زبان ({list}).',
    fleetServing: 'ناوگان: {healthy} از {configured} صندلی با استنتاجِ اثبات‌شده پاسخ داده‌اند؛ سرو از {list}.',
    fleetAccepted: 'ناوگان: کلیدِ {authorized} صندلی همین حالا پذیرفته شد، ولی هنوز هیچ استنتاجی اثبات نشده — پاسخ‌ها از موتورِ قواعد می‌آید. «۰ مدلِ پاسخ‌داده» یعنی «نمی‌دانیم هنوز»، نه «خراب است».',
    fleetAcceptedAged: 'ناوگان: آخرین بررسیِ ثبت‌شده {age} دقیقه پیش بود و کلیدِ {authorized} صندلی را پذیرفت؛ «الآن» نیست و هیچ استنتاجی هم اثبات نشده. «{healthy} مدلِ پاسخ‌داده» یعنی «نمی‌دانیم»، نه «خراب».',
    fleetRefused: 'ناوگان: پروب به {probed} صندلی رسید و هیچ کلیدی پذیرفته نشد ({list}) — این یک خرابیِ واقعی است، نه ناشناخته.',
    fleetUnprobed: 'ناوگان: {configured} صندلی پیکربندی شده و هیچ‌کدام هرگز آزموده نشده — «۰ سالم» یعنی ناشناخته، نه خراب.',
    fleetUnconfigured: 'ناوگان: هیچ صندلیِ بیرونی پیکربندی نشده؛ پاسخ‌ها فقط از موتورِ قواعدِ داخلی است.',
    fleetFalsifierAccepted: 'اگر یک استنتاجِ واقعی هم شکست بخورد، «کلید پذیرفته شد» دیگر به معنای «کار می‌کند» نیست.',
    fleetFalsifierUnprobed: 'تا وقتی یک پروب یا یک استنتاج اجرا نشود، سالم‌بودن و خرابی از هم قابلِ تشخیص نیستند.',
    fleetFalsifierRefused: 'اگر کلیدها بعد از تمدید باز هم رد شوند، علت حساب است نه شبکه.',
    fleetNoAnswer: 'این خوانش دربارهٔ کلیدهاست، نه کیفیتِ پاسخ: فقط استنتاجِ واقعی کیفیت را نشان می‌دهد.',
    cronComplete: 'اجرای «{job}»: {ok} از {steps} گام بی‌خطا تمام شد؛ {observed} مورد بررسی و {delivered} اطلاع.',
    cronPartial: 'اجرای «{job}»: {ok} از {steps} گام بی‌خطا تمام شد؛ گام‌های شکسته: {failed}.',
    cronDark: 'اجرای «{job}»: هیچ‌یک از {steps} گام موفق نشد — این اجرا چیزی ندید.',
    cronUnmeasured: 'اجرای «{job}»: اجرا دربارهٔ گام‌هایش چیزی گزارش نکرد؛ موفقیتش اعلام‌نشده است.',
    cronFalsifierPartial: 'اگر همین گام در اجرای بعدی هم بشکند، خروجیِ شبانه یک‌طرفه می‌ماند.',
    cronFalsifierDark: '«هیچ اتفاقی نیفتاد» و «هیچ چیز اجرا نشد» یک حرف نیستند؛ تا وقتی هیچ گامی موفق نشود، سکوتِ شبانه را نمی‌شود «نبودِ سیگنال» خواند.',
    cronFalsifierUnmeasured: 'تا اجرا گام‌هایش را گزارش نکند، موفقیت و شکستِ شبانه از هم قابل تشخیص نیستند.',
    /* ── the HISTORY, not one run: «شب آرام بود» یا «شب چیزی ندید»؟ ── */
    historyNever: 'تاریخچهٔ اجراها خالی است: هیچ اجرایی تا حالا خودش را ثبت نکرده. این یعنی «خوانده‌نشده»، نه «شبِ سالم».',
    historyCurrent: 'اجراهای شبانه سالم‌اند: آخرین اجرا {age} پیش با حکمِ «{verdict}» ثبت شد؛ از {runs} اجرای ثبت‌شده هیچ‌کدام تاریک نبوده‌اند.',
    historyStale: 'آخرین اجرا {age} پیش ثبت شده — بیشتر از یک چرخهٔ روزانه. «شبِ آرام» و «اجرایی که ثبت نشد» از هم قابل تفکیک نیستند تا اجرای بعدی.',
    historyDegraded: 'در {dark} اجرا از آخرین {runs} اجرا هیچ گامی موفق نشد (تاریک). سکوتِ آن شب‌ها را نمی‌شود «نبودِ سیگنال» خواند.',
    historyUnstated: 'اجراهای ثبت‌شده گام‌هایشان را گزارش نکرده‌اند: {unmeasured} اجرا از آخرین {runs} بی‌گزارش است. «موفق» خوانده نمی‌شوند، چون چیزی اعلام نکرده‌اند.',
    historyPartial: 'اجراهای شبانه کاملاً سالم نیستند: {partial} اجرا از آخرین {runs} با گامِ شکسته ثبت شد ({failed}). «شب آرام بود» فقط جایی معتبر است که همهٔ گام‌ها اجرا و سالم باشند.',
    historyUnknown: '{runs} اجرا ثبت شده ولی حکمِ هیچ‌کدام خوانده نمی‌شود؛ موفقیت اعلام‌نشده است.',
    historyFalsifierCurrent: 'اگر اجرای فردا ثبت نشود، این خوانشِ «سالم» به «قدیمی» تبدیل می‌شود.',
    historyFalsifierStale: 'اگر یک اجرای تازه با حکمِ سالم ثبت شود، این هشدار برداشته می‌شود.',
    historyFalsifierPartial: 'اگر همان گام فردا هم بشکند، خروجیِ شبانه یک‌طرفه می‌ماند.',
    historyFalsifierDegraded: 'اگر همان گام‌ها در دو اجرای بعدی هم بشکنند، اعلانِ شبانه یک‌طرفه می‌ماند.',
    historyFalsifierNever: 'به‌محضِ ثبتِ یک اجرا، این جمله جایش را به حکمِ واقعی می‌دهد.',
    historyFalsifierUnmeasured: 'تا یک اجرا گام‌هایش را گزارش نکند، «شب آرام» و «شبِ نادیده» یکی به نظر می‌رسند.',
    historyCaveat: 'این خوانش فقط اجراهایی را می‌بیند که خودشان را ثبت کرده‌اند؛ اجرایی که چیزی ننوشت «ناموفق» نیست، «خوانده‌نشده» است.',
    historyDurable: 'تاریخچه روی ذخیره‌سازِ پایدار نوشته می‌شود و از راه‌اندازیِ سرد جان سالم می‌برد.',
    historyVolatile: 'تاریخچه فقط در حافظهٔ همین نمونه است: با راه‌اندازیِ سرد پاک می‌شود.',
    /* ── phase checks: 34 later-phase probes, read instead of listed ── */
    phaseAllProven: '«{source}»: هر {total} بررسی اثبات شد؛ هیچ گلوگاهِ خودی نمانده.',
    phasePartial: '«{source}»: {proven} از {total} بررسی اثبات شد؛ {blocked} گلوگاهِ خودی: {names}.',
    phaseBlocked: '«{source}»: هیچ‌یک از {total} بررسی اثبات نشد — این یک شکست است، نه «در انتظار».',
    phaseThirdParty: '«{source}»: {proven} از {total} اثبات شد؛ بقیه واقعیت‌های شخصِ ثالث است ({names}) که این پروسه نمی‌تواند خودش اثبات کند.',
    phaseUnmeasured: '«{source}»: هیچ بررسی‌ای گزارش نشد؛ وضعیت «اندازه‌گیری‌نشده» است، نه سالم.',
    phaseNeedsInput: '«{source}»: {proven} از {total} آماده است؛ بقیه ورودیِ کاربر است که هنوز نرسیده ({names}) — نبودِ ورودی خرابی نیست، انتظار است.',
    phaseAttested: '«{source}»: {proven} از {total} اثبات شد و {attested} موردش مدرکِ شخصِ ثالث دارد (نه اثباتِ ما): مدرک داشتن، اثبات نیست.',
    phaseUnverifiable: '«{source}»: {unverifiable} از {total} چک در این محیط قابلِ بررسی نیست (فایلش در بستهٔ استقرار نیست) — «نمی‌دانیم»، نه «خراب».',
    phaseAllReady: '«{source}»: هر {total} مورد آماده است — این «آماده‌بودن» است، نه «اثبات‌شدن».',
    phasePartialReady: '«{source}»: {proven} از {total} آماده است؛ نبودِ {names} مانعِ ادامه است.',
    phaseFalsifierProven: 'اگر یکی از این بررسی‌ها در اجرای بعدی بشکند، جملهٔ «همه اثبات شد» باطل می‌شود.',
    phaseFalsifierPartial: 'اگر همان گلوگاه در اجرای بعدی هم باز بماند، این عدد یک عددِ ثابت است نه پیشرفت.',
    phaseFalsifierThirdParty: 'اگر یک شخصِ ثالث مدرکش را بدهد و این عدد بالا نرود، اتصالِ مدرک شکسته است.',
    phaseFalsifierAttested: 'اگر تاریخِ انقضای یکی از این مدرک‌ها بگذرد و حکم پایین نیاید، خواندنِ مدرک شکسته است.',
    phaseFalsifierUnverifiable: 'اگر همان فایل در بستهٔ استقرار باشد و این چک همچنان «قابلِ بررسی نیست» بماند، خواندنِ محیط شکسته است.',
    phaseFalsifierUnexamined: 'این خوانش {examined} فاز را می‌بیند و {unexamined} فازِ ثبت‌شده هیچ چکی ندارد (مثلاً {names}) — نبودِ چک یعنی «نمی‌دانیم»، نه «سالم».',
    phaseFalsifierStructural: '{structural} فاز فقط «روی دیسک هست» بررسی شده‌اند، نه با import و اجرا: حضورِ فایل اثبات نیست، و اگر ادعای بیشتر از این شود، همین عدد ابطالش است.',
    phaseNotLive: '«اثبات‌شده» یعنی بررسی در این پروسه پاس شد؛ یعنی «زنده» نیست: launchAllowed عمداً false می‌ماند.',
    historyAgeMinutes: '{n} دقیقه',
    historyAgeHours: '{n} ساعت',
    historyAgeDays: '{n} روز',
    'cronVerdict.complete': 'کامل',
    'cronVerdict.partial': 'ناقص',
    'cronVerdict.dark': 'تاریک',
    'cronVerdict.unmeasured': 'اندازه‌گیری‌نشده',
    cronNotExecution: 'این اجرا فقط می‌خواند و اطلاع می‌دهد؛ هیچ سفارشی نمی‌سازد و امضا نمی‌کند.',
    cronStepSkipped: ' {n} گام اصلاً اجرا نشد (نه موفق، نه شکسته).',
  },
  ar: {
    up: 'صاعد',
    down: 'هابط',
    range: 'بلا اتجاه',
    from: 'من',
    to: 'إلى',
    move: 'الحركة',
    band: 'عرض المخروط',
    confidence: 'الثقة',
    falsifierLow: 'إغلاق السعر تحت {v} يُبطل هذه القراءة الصاعدة.',
    falsifierHigh: 'إغلاق السعر فوق {v} يُبطل هذه القراءة الهابطة.',
    falsifierRange: 'خروج السعر من {lo} أو {hi} يعني أن «بلا اتجاه» لم يعد صحيحاً.',
    notATarget: 'هذا تنبؤ من النموذج، وليس هدفاً سعرياً ولا نصيحة مالية.',
    provider: 'النموذج',
    insufficient: 'البيانات لا تكفي لقراءة',
    ready: 'جاهز — آخر استنتاج نجح.',
    unverified: 'مُهيّأ لكن دون استنتاج ناجح بعد؛ الجاهزية غير مُثبتة.',
    degraded: 'قاطع الحماية مفتوح؛ الناتج من النموذج الأساسي لا من النموذج الرئيسي.',
    baseline: 'لم يُجب أي مسار للنموذج؛ الناتج من النموذج الأساسي (drift-volatility) لا من كرونوس.',
    localModel: 'يعمل نموذج كرونوس على هذا الخادم نفسه (رسوم ONNX المنشورة)؛ العامل بلغة بايثون غير مُهيّأ، لكن الناتج من النموذج الحقيقي.',
    localFalsifier: 'إذا غابت رسوم ONNX من النشر أو نفدت ميزانية الاستنتاج، يسقط هذا المسار أيضاً إلى النموذج الأساسي.',
    allOk: 'تمت قراءة كل المصادر',
    partial: 'لم تُقرأ بعض المصادر',
    dark: 'لم يُقرأ أي مصدر',
    sources: 'المصادر',
    missing: 'لم يُقرأ',
    archiveOk: 'الأرشيف: {n} يوماً مرصوداً من {req} يوماً مطلوباً.',
    archiveStale: 'آخر يوم في الأرشيف هو {d}؛ فجوة {gap} يوماً تعني بيانات قديمة.',
    archiveEmpty: 'الأرشيف فارغ (أو التخزين غير مُهيّأ) — لا شيء لتقرأه.',
    today: 'اليوم',
    daysAgo: 'قبل {n} يوماً',
    channelsReady: 'قنوات الإشعار الجاهزة: {list}.',
    channelsBlocked: 'قنوات محجوبة: {list}.',
    noChannel: 'لا توجد قناة إشعار جاهزة؛ لن تُرسل الإشعارات.',
    none: 'لا شيء',
    observedDaysWord: 'يوماً مرصوداً',
    rangeLabel: 'عرض المجال',
    lastPoint: 'آخر نقطة',
    historyNotForecast: 'هذه قراءة للماضي، لا تنبؤ بالمستقبل.',
    seriesFalsifier: 'إغلاق السعر تحت {v} يعني أن هذا الاتجاه لم يعد قائماً في هذه النافذة.',
    planTitle: 'خطة الربح',
    planReachable: 'الهدف قابل للتحقيق داخل أفق الخطة',
    planUnreachable: 'الهدف غير قابل للتحقيق داخل أفق الخطة — {reason}',
    planYears: 'تقدير {n} سنة',
    planNoYield: 'لا توجد بيانات عائد حيّة لهذه الحصة؛ أُخرجت من التقدير',
    planMissing: 'أسواق لم تُقرأ: {list}',
    planLocale: 'اللغة المطلوبة {lang} {state}',
    planLocaleOk: 'مدعومة',
    planLocaleFallback: 'غير مدعومة؛ الناتج يعود إلى الإنجليزية',
    planNotExecution: 'هذه الخطة لا تنفّذ؛ كل حركة تمرّ عبر بوابة التأكيد وتوقيعك.',
    planUnknown: 'إمكانية بلوغ الهدف غير معلنة — لا تكفي بيانات الخطة للحكم',
    planProjected: 'العائد السنوي المقدّر {p}% مقابل المطلوب {n}%',
    localeCoverage: 'لغات الإخراج: {n} لغة ({list}).',
    fleetServing: 'الأسطول: {healthy} من {configured} مقعداً أجاب باستنتاج مُثبت؛ الخدمة من {list}.',
    fleetAccepted: 'الأسطول: مفتاح {authorized} مقعد قُبل الآن، لكن لم يُثبت أي استنتاج بعد — الأجوبة من محرك القواعد. «صفر نموذج أجاب» تعني «لا نعلم بعد»، لا «معطّل».',
    fleetAcceptedAged: 'الأسطول: آخر فحص مسجَّل كان قبل {age} دقيقة وقبل مفاتيح {authorized} مقعد؛ ليس «الآن»، ولم يُثبت أي استنتاج. «{healthy} نموذج أجاب» تعني «لا نعلم»، لا «معطّل».',
    fleetRefused: 'الأسطول: وصل الفحص إلى {probed} مقعداً ولم يُقبل أي مفتاح ({list}) — هذا عطل حقيقي لا مجهول.',
    fleetUnprobed: 'الأسطول: {configured} مقعداً مُهيّأ ولم يُختبر أي منها — «صفر سليم» يعني مجهولاً لا معطّلاً.',
    fleetUnconfigured: 'الأسطول: لا مقعد خارجي مُهيّأ؛ الأجوبة من محرك القواعد الداخلي فقط.',
    fleetFalsifierAccepted: 'إذا فشل استنتاج حقيقي أيضاً، فلم يعد «قُبل المفتاح» يعني «يعمل».',
    fleetFalsifierUnprobed: 'ما لم يُنفَّذ فحص أو استنتاج، لا يمكن تمييز السلامة من العطل.',
    fleetFalsifierRefused: 'إذا ظلت المفاتيح مرفوضة بعد التجديد فالسبب في الحساب لا في الشبكة.',
    fleetNoAnswer: 'هذه القراءة عن المفاتيح لا عن جودة الجواب: الاستنتاج الحقيقي وحده يُظهر الجودة.',
    cronComplete: 'تشغيل «{job}»: {ok} من {steps} خطوة بلا خطأ؛ فُحص {observed} وأُرسل {delivered} إشعار.',
    cronPartial: 'تشغيل «{job}»: {ok} من {steps} خطوة بلا خطأ؛ الخطوات المتعثرة: {failed}.',
    cronDark: 'تشغيل «{job}»: لم تنجح أي خطوة من {steps} — هذا التشغيل لم يرَ شيئاً.',
    cronUnmeasured: 'تشغيل «{job}»: لم يُبلّغ عن خطواته؛ نجاحه غير معلن.',
    cronFalsifierPartial: 'إذا تعثّرت الخطوة نفسها في التشغيل التالي، يبقى الخرج الليلي من طرف واحد.',
    cronFalsifierDark: '«لم يحدث شيء» و«لم يُنفَّذ شيء» ليسا الشيء نفسه؛ وما دام لا خطوة ناجحة، فصمت الليل لا يُقرأ كغياب إشارة.',
    cronFalsifierUnmeasured: 'ما لم يُبلّغ التشغيل عن خطواته، لا يمكن تمييز النجاح من الفشل الليلي.',
    historyNever: 'سجل التشغيل فارغ: لم يسجّل أي تشغيل نفسه بعد. هذا «غير مقروء»، لا «ليلة سليمة».',
    historyCurrent: 'التشغيلات الليلية سليمة: آخر تشغيل قبل {age} بحكم «{verdict}»، ولا تشغيل مظلم بين {runs} تشغيلاً مسجّلاً.',
    historyStale: 'آخر تشغيل سُجّل قبل {age} — أطول من دورة يومية. «ليلة هادئة» و«تشغيل لم يُسجَّل» لا يُفرَّق بينهما حتى التشغيل التالي.',
    historyDegraded: 'في {dark} تشغيل من آخر {runs} لم تنجح أي خطوة (مظلم). صمت تلك الليالي لا يُقرأ كغياب إشارة.',
    historyUnstated: 'التشغيلات المسجّلة لم تبلّغ عن خطواتها: {unmeasured} من آخر {runs} بلا إبلاغ. لا تُقرأ «ناجحة» لأنها لم تعلن شيئاً.',
    historyPartial: 'التشغيلات الليلية ليست سليمة تماماً: {partial} تشغيل من آخر {runs} سُجّل بخطوة متعثرة ({failed}). «كانت ليلة هادئة» لا تصح إلا إذا نُفّذت كل الخطوات وسلمت.',
    historyUnknown: '{runs} تشغيلاً مسجّلاً لكن حكم أي منها لا يُقرأ؛ النجاح غير معلن.',
    historyFalsifierCurrent: 'إذا لم يُسجَّل تشغيل الغد، تتحول هذه القراءة «السليمة» إلى «قديمة».',
    historyFalsifierStale: 'إذا سُجّل تشغيل جديد بحكم سليم، يُرفع هذا التنبيه.',
    historyFalsifierPartial: 'إذا تعثّرت الخطوة نفسها غداً أيضاً، يبقى الخرج الليلي من طرف واحد.',
    historyFalsifierDegraded: 'إذا تعثّرت الخطوات نفسها في تشغيلين تاليين، يبقى الإشعار الليلي من طرف واحد.',
    historyFalsifierNever: 'بمجرد تسجيل تشغيل، تحل هذه الجملة مكانها قراءة فعلية.',
    historyFalsifierUnmeasured: 'ما لم يبلّغ تشغيل عن خطواته، «ليلة هادئة» و«ليلة لم تُرَ» تبدوان واحدة.',
    historyCaveat: 'هذه القراءة ترى فقط التشغيلات التي سجّلت نفسها؛ تشغيل لم يكتب شيئاً ليس «فاشلاً» بل «غير مقروء».',
    historyDurable: 'السجل مكتوب على مخزن دائم وينجو من البدء البارد.',
    historyVolatile: 'السجل في ذاكرة هذه النسخة فقط: يُمحى بالبدء البارد.',
    phaseAllProven: '«{source}»: أُثبتت كل الفحوص ({total})؛ لا عائق داخلي.',
    phasePartial: '«{source}»: أُثبت {proven} من {total}؛ {blocked} عائق داخلي: {names}.',
    phaseBlocked: '«{source}»: لم يُثبت أي فحص من {total} — هذا فشل، لا «انتظار».',
    phaseThirdParty: '«{source}»: أُثبت {proven} من {total}؛ الباقي وقائع طرف ثالث ({names}) لا تستطيع هذه العملية إثباتها بنفسها.',
    phaseUnmeasured: '«{source}»: لم يُبلَّغ عن أي فحص؛ الحالة «غير مقيسة»، لا سليمة.',
    phaseNeedsInput: '«{source}»: {proven} من {total} جاهز؛ الباقي مدخلات من المستخدم لم تصل ({names}) — غياب المدخل ليس عطلاً بل انتظار.',
    phaseAttested: '«{source}»: أُثبت {proven} من {total} و{attested} منها لديها دليل طرف ثالث (لا إثباتنا): امتلاك الدليل ليس إثباتاً.',
    phaseUnverifiable: '«{source}»: {unverifiable} من {total} فحصاً غير قابل للفحص في هذه البيئة (ملفه ليس في حزمة النشر) — «لا نعلم»، لا «معطّل».',
    phaseAllReady: '«{source}»: كل {total} جاهز — «جاهزية» لا «إثبات».',
    phasePartialReady: '«{source}»: {proven} من {total} جاهز؛ غياب {names} يمنع المتابعة.',
    phaseFalsifierProven: 'إذا انكسر أحد هذه الفحوص في التشغيل التالي، بطلت جملة «أُثبت الكل».',
    phaseFalsifierPartial: 'إذا بقي العائق نفسه مفتوحاً غداً، فهذا الرقم ثابت لا تقدّم.',
    phaseFalsifierThirdParty: 'إذا قدّم طرف ثالث دليله ولم يرتفع الرقم، فوصلة الدليل مكسورة.',
    phaseFalsifierAttested: 'إذا انقضى أحد هذه الدلائل ولم ينخفض الحكم، فقراءة الدليل مكسورة.',
    phaseFalsifierUnverifiable: 'إذا وُجد الملف في حزمة النشر وبقي الفحص «غير قابل للفحص»، فقراءة البيئة مكسورة.',
    phaseFalsifierUnexamined: 'هذه القراءة ترى {examined} مرحلة، و{unexamined} مرحلة مسجَّلة بلا أي فحص (مثل {names}) — غياب الفحص يعني «لا نعلم»، لا «سليم».',
    phaseFalsifierStructural: '{structural} مرحلة فُحصت «على القرص» فقط، لا بالاستيراد والتشغيل: وجود الملف ليس إثباتاً، وأي ادعاء أكبر يُبطله هذا الرقم.',
    phaseNotLive: '«مُثبت» تعني أن الفحص نجح في هذه العملية؛ لا تعني «حيّ»: launchAllowed يبقى false عن قصد.',
    historyAgeMinutes: '{n} دقيقة',
    historyAgeHours: '{n} ساعة',
    historyAgeDays: '{n} يوم',
    'cronVerdict.complete': 'كامل',
    'cronVerdict.partial': 'جزئي',
    'cronVerdict.dark': 'مظلم',
    'cronVerdict.unmeasured': 'غير مقيس',
    cronNotExecution: 'هذا التشغيل يقرأ ويُبلغ فقط؛ لا ينشئ أمراً ولا يوقّع شيئاً.',
    cronStepSkipped: ' لم تُنفَّذ {n} خطوة أصلاً (لا نجاح ولا فشل).',
  },
  en: {
    up: 'up',
    down: 'down',
    range: 'range-bound',
    from: 'from',
    to: 'to',
    move: 'move',
    band: 'cone width',
    confidence: 'confidence',
    falsifierLow: 'A close below {v} invalidates this up-reading.',
    falsifierHigh: 'A close above {v} invalidates this down-reading.',
    falsifierRange: 'A break outside {lo}…{hi} ends the range read.',
    notATarget: 'This is the model projection, not a price target and not financial advice.',
    provider: 'model',
    insufficient: 'not enough data for a reading',
    ready: 'Ready — the last inference succeeded.',
    unverified: 'Configured but no successful inference yet; readiness is unproven.',
    degraded: 'Breaker is open; output comes from the baseline, not the main model.',
    baseline: 'No model path answered; the output is the drift-volatility baseline, not Kronos.',
    localModel: 'Kronos runs on this server from the published ONNX graphs; the Python worker is unconfigured, but the output comes from the real model.',
    localFalsifier: 'If the ONNX graphs are missing from the deployment or the inference budget runs out, this path falls back to the baseline too.',
    allOk: 'All sources read',
    partial: 'Some sources were not read',
    dark: 'No source was read',
    sources: 'sources',
    missing: 'not read',
    archiveOk: 'Archive: {n} observed days of {req} requested.',
    archiveStale: 'Latest archived day is {d}; a {gap}-day gap means the data is stale.',
    archiveEmpty: 'Archive is empty (or storage is not configured) — nothing to read.',
    today: 'today',
    daysAgo: '{n} days ago',
    channelsReady: 'Notification channels ready: {list}.',
    channelsBlocked: 'Blocked channels: {list}.',
    noChannel: 'No notification channel is ready; notifications cannot be sent.',
    none: 'none',
    observedDaysWord: 'observed days',
    rangeLabel: 'range width',
    lastPoint: 'last point',
    historyNotForecast: 'This reads the past, not the future.',
    seriesFalsifier: 'A close below {v} ends this trend within the window.',
    planTitle: 'Profit plan',
    planReachable: 'the target is reachable inside the plan horizon',
    planUnreachable: 'the target is NOT reachable inside the plan horizon — {reason}',
    planYears: 'about {n} years',
    planNoYield: 'no live yield data for this sleeve; it is excluded from the projection',
    planMissing: 'markets read: none for {list}',
    planLocale: 'requested language {lang} {state}',
    planLocaleOk: 'is supported',
    planLocaleFallback: 'is not supported; output falls back to English',
    planNotExecution: 'This plan executes nothing; every move crosses the confirmation gate and your signature.',
    planUnknown: 'reachability was not stated — the plan has no data for a verdict',
    planProjected: 'projected annual yield {p}% against the {n}% needed',
    localeCoverage: 'Output languages: {n} ({list}).',
    fleetServing: 'Fleet: {healthy} of {configured} seats answered with proven inference; serving from {list}.',
    fleetAccepted: 'Fleet: {authorized} seat(s) just accepted their key, but no inference is proven yet — answers come from the rules engine. "0 models answered" means "we do not know yet", not "broken".',
    fleetAcceptedAged: 'Fleet: the last recorded check was {age} minutes ago and it accepted {authorized} seat key(s); that is not "now", and no inference is proven either. "{healthy} models answered" means "we do not know", not "broken".',
    fleetRefused: 'Fleet: the probe reached {probed} seat(s) and no key was accepted ({list}) — a real failure, not an unknown.',
    fleetUnprobed: 'Fleet: {configured} seat(s) configured and none has ever been tested — "0 healthy" means unknown, not broken.',
    fleetUnconfigured: 'Fleet: no external seat is configured; answers come from the internal rules engine only.',
    fleetFalsifierAccepted: 'If a real inference also fails, "the key was accepted" no longer means "it works".',
    fleetFalsifierUnprobed: 'Until a probe or an inference runs, health and failure are indistinguishable.',
    fleetFalsifierRefused: 'If the keys are still refused after renewal, the cause is the account, not the network.',
    fleetNoAnswer: 'This reads the KEYS, not answer quality: only a real inference shows quality.',
    cronComplete: 'Run "{job}": {ok} of {steps} steps finished clean; {observed} checked, {delivered} notified.',
    cronPartial: 'Run "{job}": {ok} of {steps} steps finished clean; broken: {failed}.',
    cronDark: 'Run "{job}": none of {steps} steps succeeded — this run saw nothing.',
    cronUnmeasured: 'Run "{job}": the run did not report its steps; success is unstated.',
    cronFalsifierPartial: 'If the same step breaks again tomorrow, the nightly output stays one-sided.',
    cronFalsifierDark: '"Nothing happened" and "nothing ran" are not the same sentence; until a step succeeds, nightly silence cannot be read as no signal.',
    cronFalsifierUnmeasured: 'While a run does not report its steps, nightly success and failure are indistinguishable.',
    historyNever: 'The run history is empty: no run has recorded itself yet. That means "unread", not "a healthy night".',
    historyCurrent: 'The nightly runs are healthy: the last one recorded {age} ago with verdict "{verdict}", and none of the {runs} recorded runs was dark.',
    historyStale: 'The last recorded run was {age} ago — longer than one daily cycle. A quiet night and a run that never recorded itself are indistinguishable until the next one.',
    historyDegraded: '{dark} of the last {runs} runs had no successful step (dark). The silence of those nights cannot be read as no signal.',
    historyUnstated: 'The recorded runs did not report their steps: {unmeasured} of the last {runs} stated nothing. They are not read as "succeeded" — nothing was announced.',
    historyPartial: 'The nightly runs are not fully healthy: {partial} of the last {runs} runs recorded a broken step ({failed}). "A quiet night" only holds where every step ran and came back clean.',
    historyUnknown: '{runs} runs are recorded but none of their verdicts can be read; success is unstated.',
    historyFalsifierCurrent: 'If tomorrow\'s run records nothing, this "healthy" reading becomes "stale".',
    historyFalsifierStale: 'A new run recorded with a healthy verdict lifts this warning.',
    historyFalsifierPartial: 'If the same step breaks again tomorrow, the nightly output stays one-sided.',
    historyFalsifierDegraded: 'If the same steps break in the next two runs, the nightly notice stays one-sided.',
    historyFalsifierNever: 'The moment one run records itself, this sentence is replaced by a real verdict.',
    historyFalsifierUnmeasured: 'Until a run reports its steps, "a quiet night" and "a night nobody looked at" read the same.',
    historyCaveat: 'This reading sees only the runs that recorded themselves; a run that wrote nothing is "unread", not "failed".',
    historyDurable: 'The history is written to durable storage and survives a cold start.',
    historyVolatile: 'The history lives in this instance\'s memory only: a cold start clears it.',
    phaseAllProven: '"{source}": all {total} checks are proven; no own-side blocker is left.',
    phasePartial: '"{source}": {proven} of {total} proven; {blocked} own-side blocker(s): {names}.',
    phaseBlocked: '"{source}": none of the {total} checks is proven — that is a failure, not a wait.',
    phaseThirdParty: '"{source}": {proven} of {total} proven; the rest are third-party facts ({names}) this process cannot prove for itself.',
    phaseUnmeasured: '"{source}": no check was reported; the state is "unmeasured", not healthy.',
    phaseNeedsInput: '"{source}": {proven} of {total} ready; the rest are inputs only the user can supply ({names}) — a missing input is a wait, not a failure.',
    phaseAttested: '"{source}": {proven} of {total} proven, and {attested} carry a third party\'s document (not our proof): holding a document is not proof.',
    phaseUnverifiable: '"{source}": {unverifiable} of {total} checks cannot be looked at in this environment (the file is not in the deployment bundle) — "we do not know", not "broken".',
    phaseAllReady: '"{source}": all {total} present — that is READINESS, not proof.',
    phasePartialReady: '"{source}": {proven} of {total} present; the missing {names} blocks the rest.',
    phaseFalsifierProven: 'If one of these checks breaks on the next run, "all proven" is void.',
    phaseFalsifierPartial: 'If the same blocker is still open tomorrow, this number is a constant, not progress.',
    phaseFalsifierThirdParty: 'If a third party supplies its evidence and the number does not move, the evidence link is broken.',
    phaseFalsifierAttested: 'If one of these documents expires and the verdict does not fall back, the evidence reader is broken.',
    phaseFalsifierUnverifiable: 'If the same file is in the deployment bundle and the check still reads "unverifiable", the environment reader is broken.',
    phaseFalsifierUnexamined: 'This reading sees {examined} phases; {unexamined} registered phases have no check at all (e.g. {names}) — no check means "we do not know", not "healthy".',
    phaseFalsifierStructural: '{structural} phases were surveyed "on disk" only, not imported and executed: a file existing is not proof, and any larger claim is falsified by that number.',
    phaseNotLive: '"Proven" means the check passed in this process; it does not mean "live": launchAllowed stays false on purpose.',
    historyAgeMinutes: '{n} minutes',
    historyAgeHours: '{n} hours',
    historyAgeDays: '{n} days',
    'cronVerdict.complete': 'complete',
    'cronVerdict.partial': 'partial',
    'cronVerdict.dark': 'dark',
    'cronVerdict.unmeasured': 'unmeasured',
    cronNotExecution: 'This run only reads and notifies; it creates no order and signs nothing.',
    cronStepSkipped: ' {n} step(s) were not attempted at all (neither clean nor broken).',
  }
};

const fill = (template, vars) => String(template).replace(/\{(\w+)\}/g, (_, k) => (vars[k] == null ? '—' : String(vars[k])));

const clamp01 = (n) => Math.min(1, Math.max(0, n));
const round = (n, digits = 3) => Number(Number(n).toFixed(digits));

function insufficient(reason, locale) {
  return {
    schema: DATA_READ_SCHEMA,
    ok: false,
    reason,
    locale: lang(locale),
    summary: null,
    bias: null,
    confidence: null,
    falsifiers: []
  };
}

/**
 * Read a forecast cone against the last real close.
 *
 * `predicted` is the candle array the forecaster returned (it may be the
 * kronos output or the drift-volatility baseline — the reading says which,
 * because a baseline cone and a model cone do not deserve the same trust).
 */
export function readForecastCone({
  predicted = [],
  lastClose = null,
  symbol = '',
  provider = null,
  model = null,
  locale = 'fa'
} = {}) {
  const t = T[lang(locale)];
  const tag = localeTag(locale);
  /* A bar (`{c}`) or a bare close are both accepted: the forecast routes send
     candles, while a chart series is often just numbers, and forcing every
     caller to wrap them would be a reason for a caller to skip the reading. */
  const closes = (Array.isArray(predicted) ? predicted : [])
    .map((bar) => Number(bar && typeof bar === 'object' ? bar.c : bar))
    .filter((c) => Number.isFinite(c) && c > 0);

  /* Two things must be true before a reading exists: a real anchor price, and
     enough steps for "consistent" to mean anything. Otherwise say so. */
  if (!Number.isFinite(Number(lastClose)) || Number(lastClose) <= 0) return insufficient('NO_ANCHOR_PRICE', locale);
  if (closes.length < 3) return insufficient('TOO_FEW_STEPS', locale);

  const anchor = Number(lastClose);
  const first = closes[0];
  const last = closes[closes.length - 1];
  const hi = Math.max(...closes);
  const lo = Math.min(...closes);
  const netPct = ((last - anchor) / anchor) * 100;
  const bandPct = ((hi - lo) / anchor) * 100;

  /* Consistency: the share of individual steps that move the same way as the
     net result. A straight line scores 1; a cone that ends up by wandering
     scores near 0 even when the endpoints look decisive. */
  let agree = 0;
  let steps = 0;
  for (let i = 1; i < closes.length; i += 1) {
    const d = closes[i] - closes[i - 1];
    if (d === 0) continue;
    steps += 1;
    if (Math.sign(d) === Math.sign(netPct)) agree += 1;
  }
  const consistency = steps ? agree / steps : 0;

  /* Directionality: how much of the cone's own width the net move accounts for.
     A 10% drift inside a 2% band is a strong read; 10% inside a 40% band is
     noise with a slope. */
  const directionality = bandPct > 0
    ? clamp01((Math.abs(netPct) / bandPct) ** 0.5)
    : (Math.abs(netPct) > 0 ? 1 : 0);

  const confidence = steps >= 2 ? round(clamp01(0.5 * consistency + 0.5 * directionality), 2) : null;

  const flat = Math.abs(netPct) < Math.max(0.15, bandPct * 0.15);
  const bias = flat ? 'range' : (netPct > 0 ? 'up' : 'down');

  const falsifiers = [];
  if (bias === 'up') falsifiers.push(fill(t.falsifierLow, { v: fmt(lo, tag, priceDigits(lo)) }));
  else if (bias === 'down') falsifiers.push(fill(t.falsifierHigh, { v: fmt(hi, tag, priceDigits(hi)) }));
  else falsifiers.push(fill(t.falsifierRange, { lo: fmt(lo, tag, priceDigits(lo)), hi: fmt(hi, tag, priceDigits(hi)) }));

  const label = symbol ? `${String(symbol).toUpperCase()}: ` : '';
  const summary = [
    `${label}${t[bias]} — ${t.move} ${netPct >= 0 ? '+' : ''}${fmt(round(netPct, 2), tag, 2)}% ${t.from} ${fmt(anchor, tag, priceDigits(anchor))} ${t.to} ${fmt(last, tag, priceDigits(last))}`,
    `${t.band} ${fmt(round(bandPct, 2), tag, 2)}%`,
    confidence == null ? null : `${t.confidence} ${fmt(round(confidence * 100, 0), tag, 0)}%`
  ].filter(Boolean).join(' · ') + '.';

  return {
    schema: DATA_READ_SCHEMA,
    ok: true,
    locale: lang(locale),
    bias,
    confidence,
    netPct: round(netPct, 3),
    bandPct: round(bandPct, 3),
    consistency: round(consistency, 3),
    directionality: round(directionality, 3),
    levels: { anchor, first, last, lo, hi },
    steps: closes.length,
    model: model || provider || null,
    provider: provider || null,
    summary: `${summary} ${t.notATarget}`,
    falsifiers,
    caveats: [t.notATarget]
  };
}

/**
 * Read a series of DAILY CLOSES — what the scenario lab charts.
 *
 * This is deliberately NOT `readForecastCone` with a different name. A forecast
 * cone carries a model's claim about the future and earns a "confidence"; a
 * close series carries what already happened and earns a trend, a range, and
 * the age of its last point. Reusing the forecast vocabulary here would let a
 * historical chart be read as a projection, which is exactly the kind of
 * borrowed authority this module exists to avoid.
 *
 * `rows` are `{ t, c }` — the shape `/api/scenario/daily/:id` returns.
 */
export function readCloseSeries({ rows = [], locale = 'fa', now = Date.now() } = {}) {
  const t = T[lang(locale)];
  const tag = localeTag(locale);
  const points = (Array.isArray(rows) ? rows : [])
    .map((r) => ({ t: Number(r?.t), c: Number(r?.c) }))
    .filter((r) => Number.isFinite(r.c) && r.c > 0 && Number.isFinite(r.t) && r.t > 0)
    .sort((a, b) => a.t - b.t);

  if (points.length < 2) return insufficient('TOO_FEW_CLOSES', locale);

  const first = points[0];
  const last = points[points.length - 1];
  const closes = points.map((p) => p.c);
  const hi = Math.max(...closes);
  const lo = Math.min(...closes);
  const changePct = ((last.c - first.c) / first.c) * 100;
  const rangePct = ((hi - lo) / first.c) * 100;
  const ageDays = Math.max(0, Math.floor((now - last.t) / 86_400_000));

  /* Trend needs a direction big enough to be visible against the window's own
     range; otherwise "flat" is the honest word. */
  const flat = Math.abs(changePct) < Math.max(0.5, rangePct * 0.2);
  const trend = flat ? 'range' : (changePct > 0 ? 'up' : 'down');

  const summary = [
    `${t[trend]} — ${t.move} ${changePct >= 0 ? '+' : ''}${fmt(round(changePct, 2), tag, 2)}%`,
    `${fmt(points.length, tag, 0)} ${t.observedDaysWord}`,
    `${t.rangeLabel} ${fmt(round(rangePct, 2), tag, 2)}%`,
    `${t.lastPoint}: ${fmt(last.c, tag, priceDigits(last.c))} (${ageDays === 0 ? t.today : fill(t.daysAgo, { n: fmt(ageDays, tag, 0) })})`
  ].join(' · ') + '.';

  return {
    schema: DATA_READ_SCHEMA,
    ok: true,
    locale: lang(locale),
    trend,
    changePct: round(changePct, 3),
    rangePct: round(rangePct, 3),
    points: points.length,
    lastClose: last.c,
    lastAt: last.t,
    ageDays,
    summary,
    /* The reading is about HISTORY. Saying so is the caveat. */
    caveats: [t.historyNotForecast],
    falsifiers: [fill(t.seriesFalsifier, { v: fmt(lo, tag, priceDigits(lo)) })]
  };
}

/** Read the forecaster's own status. No numbers beyond what it reports. */
export function readForecastReadiness({ status = {}, locale = 'fa' } = {}) {
  const t = T[lang(locale)];
  const s = status && typeof status === 'object' ? status : {};
  const source = typeof s.modelSource === 'string' ? s.modelSource : '';
  /*
   * ─── A MODEL THAT RUNS IN-PROCESS IS NOT A DEGRADED MODEL ─────────────────
   * `breakerOpen` describes the WORKER. On a deployment with no worker URL the
   * breaker used to open on the very first forecast, so this reading called a
   * server that answers from real Kronos weights "degraded" — the same sentence
   * it used for a dead worker. The verdict therefore follows the SOURCE:
   *   · onnx-local + verified → `local`: the model answered, here, in-process;
   *   · verified + breaker open → `degraded`: the model answered before and
   *     the worker has since failed;
   *   · nothing verified → `unverified` (configured) or `baseline` (absent).
   */
  /* `configured` only ever meant "a worker URL is set". A deployment with no
     worker but with the ONNX graphs on disk HAS a model path, so a first
     request that has not run yet is `unverified` — not `baseline`, which would
     claim the drift walk answered a question it was never asked. */
  const modelPath = s.configured === true || (s.provider === 'kronos' && source !== 'baseline');
  const verdict = s.verified
    ? (source === 'onnx-local' ? 'local' : (s.breakerOpen ? 'degraded' : 'ready'))
    : (s.breakerOpen ? 'degraded' : (modelPath ? 'unverified' : 'baseline'));
  const summaryKey = verdict === 'local' ? 'localModel' : verdict;
  const local = s.local && typeof s.local === 'object' ? s.local : null;
  return {
    schema: DATA_READ_SCHEMA,
    ok: true,
    locale: lang(locale),
    verdict,
    provider: s.provider || null,
    source: source || null,
    verified: Boolean(s.verified),
    model: local && local.modelId ? String(local.modelId) : null,
    graphs: local && Number.isFinite(local.graphs) ? local.graphs : null,
    summary: t[summaryKey],
    /* A ready verdict has nothing left to falsify; `local` carries the one
       dependency that could still take it down (the graphs themselves). */
    falsifiers: verdict === 'ready'
      ? []
      : (verdict === 'local' ? [t.localFalsifier] : [t.unverified])
  };
}

/**
 * Read how much of the scenario context was actually observed.
 *
 * `context` is the payload `/api/scenario/context` returns: quote rows, a
 * stablecoin reading, an exchange reading and headlines, each with `status`.
 * The reading counts them instead of leaving the client to scan for `OK`.
 */
export function readScenarioCoverage({ context = {}, locale = 'fa' } = {}) {
  const t = T[lang(locale)];
  const ctx = context && typeof context === 'object' ? context : {};
  const named = [];
  for (const [key, row] of Object.entries(ctx.quotes || {})) named.push([key, row]);
  if (ctx.stablecoin) named.push(['stablecoin', ctx.stablecoin]);
  if (ctx.exchange) named.push(['exchange', ctx.exchange]);
  if (ctx.headlines) named.push(['headlines', ctx.headlines]);

  if (!named.length) return insufficient('NO_SOURCES', locale);

  const ok = named.filter(([, row]) => row && row.status === 'OK').map(([key]) => key);
  const missing = named.filter(([, row]) => !row || row.status !== 'OK').map(([key]) => key);
  const verdict = missing.length === 0 ? 'complete' : (ok.length ? 'partial' : 'dark');
  const summary = verdict === 'complete'
    ? `${t.allOk} (${ok.length}/${named.length}) — ${t.sources}: ${ok.join(', ')}.`
    : verdict === 'partial'
      ? `${t.partial} (${ok.length}/${named.length}) — ${t.missing}: ${missing.join(', ')}.`
      : `${t.dark} — ${t.missing}: ${missing.join(', ')}.`;

  return {
    schema: DATA_READ_SCHEMA,
    ok: true,
    locale: lang(locale),
    verdict,
    total: named.length,
    observed: ok.length,
    observedKeys: ok,
    missing,
    summary
  };
}

/**
 * Read the scenario archive: how many days were actually observed, and how old
 * the newest one is. The archive interpolates nothing, so a gap is a fact about
 * coverage and the reading states it rather than smoothing it away.
 */
export function readArchiveFreshness({ history = {}, locale = 'fa', now = Date.now() } = {}) {
  const t = T[lang(locale)];
  const h = history && typeof history === 'object' ? history : {};
  const rows = Array.isArray(h.rows) ? h.rows : [];

  if (h.status === 'NOT_CONFIGURED') {
    return {
      schema: DATA_READ_SCHEMA,
      ok: false,
      reason: 'ARCHIVE_NOT_CONFIGURED',
      locale: lang(locale),
      summary: t.archiveEmpty,
      verdict: 'unavailable',
      falsifiers: []
    };
  }
  if (!rows.length) {
    return {
      schema: DATA_READ_SCHEMA,
      ok: false,
      reason: 'ARCHIVE_EMPTY',
      locale: lang(locale),
      summary: t.archiveEmpty,
      verdict: 'empty',
      falsifiers: []
    };
  }

  const days = rows
    .map((row) => String(row?.day || ''))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  const requested = Number(h.requestedDays) || days.length;
  if (!days.length) return insufficient('NO_DATED_ROWS', locale);

  const newest = days[days.length - 1];
  const newestMs = Date.parse(`${newest}T00:00:00Z`);
  const ageDays = Number.isFinite(newestMs) ? Math.floor((now - newestMs) / 86_400_000) : null;
  const gap = ageDays != null ? Math.max(0, ageDays) : null;

  const summary = gap != null && gap >= 2
    ? fill(t.archiveStale, { d: newest, gap: fmt(gap, localeTag(locale), 0) })
    : fill(t.archiveOk, { n: fmt(days.length, localeTag(locale), 0), req: fmt(requested, localeTag(locale), 0) });

  return {
    schema: DATA_READ_SCHEMA,
    ok: true,
    locale: lang(locale),
    verdict: gap != null && gap >= 2 ? 'stale' : 'current',
    observedDays: days.length,
    requestedDays: requested,
    newestDay: newest,
    ageDays: gap,
    summary,
    falsifiers: []
  };
}

/**
 * Read the user's PROFIT PLAN back to them.
 *
 * `POST /api/intents/v1/profit-plan` returns a structure of allocations,
 * projected yields and a reachability verdict — and every one of those numbers
 * was left for the reader to assemble. This is the same judgement the forecast
 * cone gets: what the plan claims, which of its sleeves have no live data (and
 * are therefore silently excluded from the projection), and which one sentence
 * would invalidate it.
 *
 * The plan is a PROPOSAL. `executionRequired: false` is the planner's own flag
 * and the reading repeats it, because a plan that reads like an instruction is
 * how a suggestion becomes a trade.
 */
export function readProfitPlan({ plan = null, locale = 'fa', requestedLocale = null } = {}) {
  const t = T[lang(locale)];
  const tag = localeTag(locale);
  if (!plan || typeof plan !== 'object' || plan.schema !== PLANNER_PLAN_SCHEMA) {
    return insufficient('NO_PLAN', locale);
  }

  const allocations = Array.isArray(plan.allocations) ? plan.allocations : [];
  const live = allocations.filter((a) => a && a.live);
  const withoutYield = allocations.filter((a) => a && a.expectedYieldPct == null);
  const missing = Array.isArray(plan.venuesMissing) ? plan.venuesMissing : [];
  const reach = plan.targetReachability || null;
  const support = outputLocaleSupport(String(requestedLocale || locale));

  const lines = [];
  const localizedPlan = localizePlan(plan, support.supported ? String(requestedLocale || locale) : 'en');
  if (localizedPlan) lines.push(localizedPlan);
  /*
   * THREE STATES, NOT TWO. When the planner could not decide (no live yield
   * for any sleeve) `feasible` is null — and reporting that as "not reachable"
   * would turn "we do not know" into a negative claim, which is the same class
   * of error as turning it into a positive one.
   */
  const feasible = typeof reach?.feasible === 'boolean' ? reach.feasible : null;
  lines.push(feasible === true
    ? t.planReachable
    : feasible === false
      ? fill(t.planUnreachable, { reason: reach?.reason || '—' })
      : t.planUnknown);
  if (reach?.yearsEstimate != null) lines.push(fill(t.planYears, { n: fmt(reach.yearsEstimate, tag, 1) }));
  lines.push(fill(t.planProjected, {
    p: fmt(Number(plan.projectedAnnualYieldPct) || 0, tag, 1),
    n: fmt(Number(plan.neededPct) || 0, tag, 1)
  }));

  const falsifiers = [];
  if (feasible === null) falsifiers.push(t.planUnknown);
  if (missing.length) falsifiers.push(fill(t.planMissing, { list: missing.join(', ') }));
  if (withoutYield.length) falsifiers.push(t.planNoYield);

  return {
    schema: DATA_READ_SCHEMA,
    ok: true,
    locale: lang(locale),
    feasible,
    yearsEstimate: reach?.yearsEstimate ?? null,
    unreachableReason: reach?.reason || null,
    projectedAnnualYieldPct: Number(plan.projectedAnnualYieldPct) || 0,
    neededPct: Number(plan.neededPct) || 0,
    venuesSeen: Number(plan.venuesSeen) || 0,
    venuesMissing: missing,
    sleeves: allocations.length,
    liveSleeves: live.length,
    sleevesWithoutYield: withoutYield.length,
    localeSupport: { requested: support.requested, supported: support.supported, fallback: support.fallback },
    summary: `${lines.join(' · ')}. ${fill(t.planLocale, {
      lang: support.requested,
      state: support.supported ? t.planLocaleOk : t.planLocaleFallback
    })} ${t.planNotExecution}`,
    falsifiers,
    caveats: [t.planNotExecution]
  };
}

/** Which languages the output layer can speak — a static fact, so it is cheap. */
export function readLocaleCoverage() {
  return {
    schema: DATA_READ_SCHEMA,
    ok: true,
    count: OUTPUT_LOCALES.length,
    locales: [...OUTPUT_LOCALES]
  };
}

/**
 * Read a SCHEDULED RUN.
 *
 * ─── WHY THE CRON PATHS NEEDED A READING AT ALL ─────────────────────────────
 * The nightly jobs (`/api/cron/daily`, `train`, `watch`, `monitors`,
 * `smart-money`, `scenario-evidence`) are where the system acts without a user
 * watching, and every one of them already computed its own outcome — then
 * answered with bare counts. `{ checked: 0, triggered: 0, sent: 0 }` is the
 * SAME JSON whether the site was quiet or the price feed was down, and the two
 * mean opposite things:
 *
 *     quiet night   → nothing fired because nothing was true
 *     broken night  → nothing fired because nothing was read
 *
 * That is the exact confusion this codebase refuses elsewhere (a missing number
 * is `—`, never a zero). So each run reports its STEPS, and the reading answers
 * the only question a reader has at 3 a.m.: did this run see its inputs?
 *
 *   complete   — every step finished; a zero in the payload is a real zero
 *   partial    — some steps broke; name them, because the rest is trustworthy
 *   dark       — every step failed; "no signal tonight" is unproven
 *   unmeasured — the run reported no steps; success is simply unstated
 *
 * `unmeasured` is not a softer `complete`: a caller that does not say what it
 * did has not earned a verdict, and the reading says so instead of assuming
 * the best case.
 *
 * Nothing here executes: the reading of a run is a statement about a run.
 */
export function readCronRun({ job = '', facts = {}, locale = 'fa', now = Date.now() } = {}) {
  const t = T[lang(locale)];
  const f = facts && typeof facts === 'object' ? facts : {};
  const steps = Array.isArray(f.steps)
    ? f.steps.filter((s) => s && typeof s === 'object' && s.name)
    : Object.entries(f.steps && typeof f.steps === 'object' ? f.steps : {})
      .map(([name, status]) => ({ name, status }));
  /* A step is clean unless it says otherwise. `skipped` is neither: it was not
     attempted, so it cannot be evidence that the night was quiet. */
  const clean = steps.filter((s) => !s.status || s.status === 'ok' || s.status === 'OK');
  const failed = steps.filter((s) => s.status && s.status !== 'ok' && s.status !== 'OK' && s.status !== 'skipped');
  const skipped = steps.filter((s) => s.status === 'skipped');
  const errors = [
    ...(Array.isArray(f.errors) ? f.errors : []),
    ...failed.map((s) => (s.error ? `${s.name}:${s.error}` : s.name))
  ].filter(Boolean).map((e) => String(e).slice(0, 80)).slice(0, 6);
  const count = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
  const observed = count(f.observed);
  const delivered = count(f.delivered);

  const verdict = steps.length === 0
    ? 'unmeasured'
    : failed.length === steps.length
      ? 'dark'
      : failed.length > 0 || clean.length === 0
        ? 'partial'
        : 'complete';

  /* Counts are formatted with the reader's digits: «۱۱ مورد» in Persian, not
     `11` dropped into a Persian sentence (the same rule every other reading
     follows). */
  const num = (v) => (v === null || v === undefined ? '—' : fmt(Number(v), localeTag(locale), 0));
  const vars = {
    job: String(job || '—'),
    steps: num(steps.length),
    ok: num(clean.length),
    failed: failed.map((s) => s.name).join(', ') || '—',
    observed: num(observed),
    delivered: num(delivered)
  };
  const summaryKey = verdict === 'complete' ? 'cronComplete'
    : verdict === 'partial' ? 'cronPartial'
      : verdict === 'dark' ? 'cronDark' : 'cronUnmeasured';
  const falsifierKey = verdict === 'partial' ? 'cronFalsifierPartial'
    : verdict === 'dark' ? 'cronFalsifierDark'
      : verdict === 'unmeasured' ? 'cronFalsifierUnmeasured' : null;

  return {
    schema: DATA_READ_SCHEMA,
    ok: true,
    kind: 'cron-run',
    job: String(job || ''),
    locale: lang(locale),
    verdict,
    steps: {
      total: steps.length,
      clean: clean.map((s) => s.name),
      failed: failed.map((s) => s.name),
      skipped: skipped.map((s) => s.name)
    },
    observed,
    delivered,
    errors,
    /* A skipped step is neither clean nor broken, so it cannot live only in the
       payload: a reader of the sentence would count it as done. */
    summary: fill(t[summaryKey], vars) + (skipped.length ? fill(t.cronStepSkipped, { n: num(skipped.length) }) : ''),
    falsifiers: falsifierKey ? [t[falsifierKey]] : [],
    caveat: t.cronNotExecution,
    measuredAt: new Date(Number(now) || Date.now()).toISOString()
  };
}


/**
 * Read the EXTERNAL FLEET.
 *
 * ─── THE SENTENCE THE THREE BOOLEANS COULD NOT FORM ────────────────────────
 * `/api/ai/status` published `{configured: 3, healthy: 0, untested: 3}` on a
 * deployment whose keys were fine. `healthy` counts SEATS THAT ANSWERED, and on
 * a fresh instance nothing has asked yet — so "0 healthy" was rendered, by every
 * reader and by the panel, as "the AI is down". Three different worlds print it:
 * three dead keys, three keys nobody has used, or a fleet that just booted.
 *
 * The reading follows `fleet.state`, which the probe (see
 * server/aiFleetProbe.js) and the inference memory now distinguish:
 *
 *   serving       — a model answered                          → fact
 *   degraded      — a model was tried and refused             → fact
 *   keys-accepted — the provider accepted the key, no answer proven yet
 *   keys-refused  — the probe reached the provider, every key refused
 *   unprobed      — nothing has been tried                    → "we do not know"
 *   unconfigured  — no external seat at all
 *
 * `keys-accepted` is deliberately NOT `serving`: an accepted key proves auth and
 * the network path, not that a model will answer. Saying otherwise would move
 * the lie from one side to the other.
 */
export function readProviderFleet({ fleet = {}, locale = 'fa', now = Date.now() } = {}) {
  const t = T[lang(locale)];
  const f = fleet && typeof fleet === 'object' ? fleet : {};
  const configured = Number(f.configured) || 0;
  const healthy = Number(f.healthy) || 0;
  const probe = f.probe && typeof f.probe === 'object' ? f.probe : null;
  const counts = probe?.counts || {};
  const state = ['serving', 'degraded', 'keys-accepted', 'keys-refused', 'unprobed', 'unconfigured'].includes(f.state)
    ? f.state
    : (healthy > 0 ? 'serving' : (configured > 0 ? 'unprobed' : 'unconfigured'));

  const probedAt = probe?.at ? Date.parse(probe.at) : null;
  const ageMs = Number.isFinite(probedAt) ? Math.max(0, Number(now) - probedAt) : null;
  /* `keys-accepted` says «همین حالا» — which stops being true the moment the
     snapshot survives the instance that took it. Past the probe's own ten
     minutes, the sentence names the age instead of borrowing the present. */
  const stale = ageMs != null && ageMs > 10 * 60 * 1000;

  const join = (arr) => (Array.isArray(arr) && arr.length ? arr.join(', ') : '—');
  const reached = ['authorized', 'unauthorized', 'unreachable', 'rateLimited', 'providerDown']
    .reduce((sum, key) => sum + (Number(counts[key]) || 0), 0);
  const vars = {
    configured: fmt(configured, localeTag(locale), 0),
    healthy: fmt(healthy, localeTag(locale), 0),
    authorized: fmt(Number(counts.authorized) || 0, localeTag(locale), 0),
    probed: fmt(reached, localeTag(locale), 0),
    list: state === 'serving' ? join(f.servingFrom) : join(probe?.refusedIds),
    age: fmt(Math.round((ageMs || 0) / 60000), localeTag(locale), 0)
  };
  const summaryKey = {
    serving: 'fleetServing',
    degraded: 'fleetRefused',
    'keys-accepted': stale ? 'fleetAcceptedAged' : 'fleetAccepted',
    'keys-refused': 'fleetRefused',
    unprobed: 'fleetUnprobed',
    unconfigured: 'fleetUnconfigured'
  }[state];
  const falsifierKey = {
    serving: null,
    degraded: 'fleetFalsifierRefused',
    'keys-accepted': 'fleetFalsifierAccepted',
    'keys-refused': 'fleetFalsifierRefused',
    unprobed: 'fleetFalsifierUnprobed',
    unconfigured: 'fleetFalsifierUnprobed'
  }[state];

  return {
    schema: DATA_READ_SCHEMA,
    ok: true,
    kind: 'provider-fleet',
    locale: lang(locale),
    state,
    /* `probed` is how many seats the probe actually REACHED. The compact probe
       on `/api/ai/status` does not repeat that field — it carries the counts —
       and the first version of this line printed 0 while two keys had just been
       audited. Derive it from the counts instead of trusting one shape. */
    counts: { configured, healthy, probed: Number(probe?.probed) || reached, authorized: Number(counts.authorized) || 0 },
    servingFrom: Array.isArray(f.servingFrom) ? [...f.servingFrom] : [],
    probedAt: Number.isFinite(probedAt) ? new Date(probedAt).toISOString() : null,
    probeAgeMs: Number.isFinite(probedAt) ? Math.max(0, Number(now) - probedAt) : null,
    /* Where the snapshot was kept, and whether it is old enough that the reader
       should look at WHEN instead of only at WHAT. A probe answered from a store
       is a fact about the past — and the past is what made `unprobed` readable
       on an instance that had never probed anything. */
    probeSource: probe ? (f.probeSource === 'durable' || probe.source === 'durable' ? 'durable' : 'memory') : 'none',
    probeStale: Number.isFinite(probedAt) ? (Number(now) - probedAt) > 10 * 60 * 1000 : null,
    summary: fill(t[summaryKey], vars),
    falsifiers: falsifierKey ? [t[falsifierKey]] : [],
    caveat: t.fleetNoAnswer
  };
}


/**
 * READ THE HISTORY — "was the night quiet, or did it stop seeing?"
 * -----------------------------------------------------------------
 * `readCronRun` judges ONE run. The question an operator actually has in the
 * morning is comparative: did the jobs get quieter, or did they stop seeing?
 * A list of twelve rows does not answer it — the reader has to count verdicts,
 * notice the gap, and remember when the last run was. That counting is exactly
 * what this module exists to do instead of the person.
 *
 * The verdicts, and why each one is different:
 *
 *   never     — the ring is empty. NOT "healthy": nothing has recorded itself.
 *               A cron that never fired and a log that did not exist yet both
 *               look like this, and neither can be called a quiet night.
 *   stale     — a run exists but is older than one daily cycle (36 h: a day
 *               plus slack, so a late cron is not called stale at 24 h 5 min).
 *               This is the one that catches "the schedule silently stopped".
 *   degraded  — a DARK run is in the recent window: a night where no step
 *               succeeded. That night's silence is unread, not "no signal".
 *   current   — recent runs, none dark.
 *   unknown   — rows exist but carry no readable verdict (an older writer).
 *
 * `durable` is reported as its own flag, never folded into the verdict: a
 * history that lives only in this instance's memory will vanish on a cold start,
 * and that is a fact about the evidence, not about the nights.
 */
export function readCronHistory({ runs = {}, locale = 'fa', now = Date.now() } = {}) {
  const t = T[lang(locale)];
  const r = runs && typeof runs === 'object' ? runs : {};
  const recent = Array.isArray(r.recent) ? r.recent.filter((x) => x && typeof x === 'object') : [];
  const total = Number.isFinite(Number(r.total)) ? Number(r.total) : recent.length;
  const durable = r.durable === true;
  const tag = localeTag(locale);
  const VERDICTS = ['complete', 'partial', 'dark', 'unmeasured'];

  const known = recent.filter((x) => VERDICTS.includes(x.verdict));
  const dark = recent.filter((x) => x.verdict === 'dark');
  const latest = recent.length ? recent[recent.length - 1] : null;
  const latestAt = latest && Number.isFinite(Date.parse(latest.at)) ? Date.parse(latest.at) : null;
  const ageMs = latestAt === null ? null : Math.max(0, Number(now) - latestAt);

  /* A daily cadence plus slack: 36 h. Beyond that the absence of a run is a
     stronger signal than any verdict inside the window. */
  const STALE_AFTER_MS = 36 * 60 * 60 * 1000;

  const partial = recent.filter((x) => x.verdict === 'partial');
  const brokenSteps = [...new Set(recent.flatMap(( x ) => (Array.isArray(x?.steps?.failed) ? x.steps.failed : [])))].slice(0, 4);
  const verdict = total === 0 || recent.length === 0
    ? 'never'
    : ageMs !== null && ageMs > STALE_AFTER_MS
      ? 'stale'
      : dark.length > 0
        ? 'degraded'
        : partial.length > 0
          ? 'partial'
          : recent.some((x) => x.verdict === 'unmeasured')
            ? 'unstated'
            : known.length === 0
              ? 'unknown'
              : 'current';

  const ageText = ageMs === null ? '—' : humanAge(ageMs, t);
  const summaryKey = {
    never: 'historyNever',
    stale: 'historyStale',
    degraded: 'historyDegraded',
    partial: 'historyPartial',
    unstated: 'historyUnstated',
    unknown: 'historyUnknown',
    current: 'historyCurrent'
  }[verdict];
  const falsifierKey = {
    never: 'historyFalsifierNever',
    stale: 'historyFalsifierStale',
    degraded: 'historyFalsifierDegraded',
    partial: 'historyFalsifierPartial',
    unstated: 'historyFalsifierUnmeasured',
    unknown: 'historyFalsifierNever',
    current: 'historyFalsifierCurrent'
  }[verdict];

  return {
    schema: DATA_READ_SCHEMA,
    ok: true,
    kind: 'cron-history',
    locale: lang(locale),
    verdict,
    runs: {
      recorded: fmt(total, tag, 0),
      window: fmt(recent.length, tag, 0),
      dark: fmt(dark.length, tag, 0),
      complete: fmt(recent.filter((x) => x.verdict === 'complete').length, tag, 0),
      partial: fmt(recent.filter((x) => x.verdict === 'partial').length, tag, 0),
      unmeasured: fmt(recent.filter((x) => x.verdict === 'unmeasured').length, tag, 0)
    },
    lastRunAt: latestAt === null ? null : new Date(latestAt).toISOString(),
    lastRunJob: latest && latest.job ? String(latest.job) : null,
    ageMs,
    durable,
    summary: fill(t[summaryKey], {
      runs: fmt(total, tag, 0),
      dark: fmt(dark.length, tag, 0),
      partial: fmt(partial.length, tag, 0),
      unmeasured: fmt(recent.filter((x) => x.verdict === 'unmeasured').length, tag, 0),
      failed: brokenSteps.length ? brokenSteps.join(', ') : '—',
      age: ageText,
      verdict: latest && latest.verdict ? (t[`cronVerdict.${latest.verdict}`] || String(latest.verdict)) : '—'
    }),
    falsifiers: [t[falsifierKey]],
    caveat: t.historyCaveat,
    storage: durable ? t.historyDurable : t.historyVolatile
  };
}

/** "۹ ساعت", "۲ روز" — an age a person can hold, in their digits. */
function humanAge(ms, t) {
  const tag = t === T.en ? 'en-US' : t === T.ar ? 'ar-EG' : 'fa-IR';
  const hours = Math.round(Number(ms) / 3_600_000);
  if (!Number.isFinite(hours)) return '—';
  if (hours < 1) return fill(t.historyAgeMinutes, { n: fmt(Math.max(1, Math.round(Number(ms) / 60_000)), tag, 0) });
  if (hours < 48) return fill(t.historyAgeHours, { n: fmt(hours, tag, 0) });
  return fill(t.historyAgeDays, { n: fmt(Math.round(hours / 24), tag, 0) });
}


/**
 * READ A SET OF PHASE CHECKS — the difference between a board and a judgment.
 * ---------------------------------------------------------------------------
 * The later-phase probe answers with a list: `{id, ok, code, thirdParty}` for
 * every check, plus two counts. A list is not a reading. `provenCount: 27,
 * missingCount: 9` cannot tell an operator which nine, whether any of them is
 * OUR fault, or whether "missing" means broken or means "a third party has not
 * sent its paperwork". Those are three different mornings.
 *
 * So the checks become a verdict:
 *
 *   proven      — every check passed in this process;
 *   partial     — some passed, and at least one OWN-side check failed (named);
 *   blocked     — nothing passed: that is a failure, not a wait;
 *   third-party — every failure is a fact only a third party can supply, so the
 *                 process is not broken, it is un-supplied. Named all the same.
 *   unmeasured  — no checks were reported. Not healthy: unmeasured.
 *
 * `proven` and `live` are deliberately NOT the same word here. The probe's own
 * contract keeps `launchAllowed: false` no matter how many checks pass, and a
 * reading that blurred that would be the most expensive kind of mistake on this
 * platform.
 */
/**
 * What ONE check is, decided once. A third party's fact stays third party even
 * when its paperwork checks out — we witnessed it, we did not prove it.
 */
export function classifyPhaseCheck(c) {
  if (!c) return 'blocked';
  /* `unverifiable` is the runtime's blindness, not our failure: the file was
     never shipped to this machine. It must never be counted as `blocked`. */
  if (c.unverifiable === true && c.ok !== true) return 'unverifiable';
  if (c.ok !== true && c.input === true) return 'needs-input';
  /* A third party's fact with a valid document is ATTESTED: we hold their
     paperwork, we did not prove the control. It stays separate from `proven`
     for the same reason `third-party` did — merging them is the over-claim. */
  if (c.thirdParty === true) return c.attested === true ? 'attested' : 'third-party';
  return c.ok === true ? 'proven' : 'blocked';
}

export function readPhaseChecks({
  source = '', checks = [], locale = 'fa', now = Date.now(), total = null, extra = {},
  /*
   * `semantics` renames what a passing check MEANS. The default is 'proven':
   * the check ran and succeeded, which is the later-phase probe's contract.
   * 'ready' is for adapters whose check is only "this input is present" — a
   * plane that has inputs, a strategy frame that has capital and weights. Saying
   * "proven" about those would be the exact over-claim this layer exists to stop.
   */
  semantics = 'proven'
} = {}) {
  const t = T[lang(locale)];
  const tag = localeTag(locale);
  const rows = (Array.isArray(checks) ? checks : []).filter((c) => c && (c.id || c.kind));
  /* `Number(null)` is 0 — a caller that passes no total must not get "0 checks". */
  const totalN = total !== null && total !== undefined && Number.isFinite(Number(total))
    ? Number(total)
    : rows.length;
  if (!rows.length) {
    return {
      schema: DATA_READ_SCHEMA,
      ok: false,
      kind: 'phase-checks',
      source,
      locale: lang(locale),
      verdict: 'unmeasured',
      counts: { total: fmt(totalN, tag, 0), proven: '—', blocked: '—', thirdParty: '—', missingInput: '—', attested: '—' },
      blocked: [],
      thirdParty: [],
      missingInput: [],
      attested: [],
      unverifiable: [],
      proven: [],
      summary: fill(t.phaseUnmeasured, { source }),
      falsifiers: [],
      semantics,
      caveat: t.phaseNotLive,
      /* An unmeasured set grants no authority either — and it is the one most
         likely to be read as "nothing is wrong". */
      authority: {
        launchAllowed: false,
        live: false,
        operational: false,
        claimedLive: false,
        ...(extra && extra.authority ? extra.authority : {})
      },
      measuredAt: new Date(now).toISOString()
    };
  }
  /* ONE classification, used by the counts, the verdict, the bands and the
     sentences. Two overlapping filters produced a reading whose parts did not
     add up (26 proven + 2 third-party out of 36 checks): a check can be `ok`
     AND be a third party's fact, and it must land in exactly one bucket. */
  const proven = rows.filter((c) => classifyPhaseCheck(c) === 'proven');
  const thirdPartyRows = rows.filter((c) => classifyPhaseCheck(c) === 'third-party');
  const attestedRows = rows.filter((c) => classifyPhaseCheck(c) === 'attested');
  const inputRows = rows.filter((c) => classifyPhaseCheck(c) === 'needs-input');
  const blocked = rows.filter((c) => classifyPhaseCheck(c) === 'blocked');
  const unverifiableRows = rows.filter((c) => classifyPhaseCheck(c) === 'unverifiable');

  const verdict = blocked.length === 0 && proven.length === rows.length
    ? 'proven'
    /* Nothing of ours broke and everything left is unlooked-at: the honest
       answer is "we could not look here", not "third party" and not "broken". */
    : blocked.length === 0 && thirdPartyRows.length === 0 && attestedRows.length === 0
      && inputRows.length === 0 && unverifiableRows.length > 0
      ? 'unverifiable'
    /* Nothing is OUR fault and something is missing: un-supplied, not broken —
       "proven: 1 of 5" with four third-party facts is not "partial failure". */
    : blocked.length === 0 && inputRows.length === 0 && thirdPartyRows.length === 0 && attestedRows.length > 0
      ? 'attested'
    : blocked.length === 0 && thirdPartyRows.length > 0 && inputRows.length === 0
      ? 'third-party'
      : blocked.length === 0 && inputRows.length > 0 && thirdPartyRows.length === 0
        ? 'needs-input'
        : blocked.length === 0
          ? 'third-party'
          : proven.length === 0
            ? 'blocked'
            : 'partial';

  const names = (list) => (list.length ? list.map((c) => c.id || c.kind).slice(0, 6).join(', ') : '—');
  const missingLabel = (v) => (v === 'third-party' ? names(thirdPartyRows)
    : v === 'needs-input' ? names(inputRows)
      : v === 'attested' ? names(attestedRows)
        : v === 'unverifiable' ? names(unverifiableRows) : names(blocked));
  const vars = {
    source,
    total: fmt(totalN, tag, 0),
    proven: fmt(proven.length, tag, 0),
    blocked: fmt(blocked.length, tag, 0),
    attested: fmt(attestedRows.length, tag, 0),
    unverifiable: fmt(unverifiableRows.length, tag, 0),
    names: missingLabel(verdict)
  };
  const summaryKey = {
    proven: semantics === 'ready' ? 'phaseAllReady' : 'phaseAllProven',
    partial: semantics === 'ready' ? 'phasePartialReady' : 'phasePartial',
    blocked: 'phaseBlocked',
    'third-party': 'phaseThirdParty',
    attested: 'phaseAttested',
    unverifiable: 'phaseUnverifiable',
    'needs-input': 'phaseNeedsInput',
    unmeasured: 'phaseUnmeasured'
  }[verdict];
  const falsifierKey = {
    proven: 'phaseFalsifierProven',
    partial: 'phaseFalsifierPartial',
    blocked: 'phaseFalsifierPartial',
    'third-party': 'phaseFalsifierThirdParty',
    attested: 'phaseFalsifierAttested',
    unverifiable: 'phaseFalsifierUnverifiable',
    'needs-input': 'phaseFalsifierPartial',
    unmeasured: null
  }[verdict];

  return {
    schema: DATA_READ_SCHEMA,
    ok: true,
    kind: 'phase-checks',
    source,
    locale: lang(locale),
    verdict,
    counts: {
      total: fmt(totalN, tag, 0),
      proven: fmt(proven.length, tag, 0),
      blocked: fmt(blocked.length, tag, 0),
      thirdParty: fmt(thirdPartyRows.length, tag, 0),
      missingInput: fmt(inputRows.length, tag, 0),
      attested: fmt(attestedRows.length, tag, 0),
      unverifiable: fmt(unverifiableRows.length, tag, 0)
    },
    blocked: blocked.map((c) => ({ id: c.id || c.kind, code: c.code || null })),
    thirdParty: thirdPartyRows.map((c) => ({ id: c.id || c.kind, code: c.code || null })),
    missingInput: inputRows.map((c) => ({ id: c.id || c.kind })),
    attested: attestedRows.map((c) => ({ id: c.id || c.kind, issuer: c.evidenceIssuer || null, expiresAt: c.evidenceExpiresAt || null })),
    unverifiable: unverifiableRows.map((c) => ({ id: c.id || c.kind, code: c.code || null })),
    proven: proven.map((c) => c.id || c.kind),
    summary: fill(t[summaryKey], vars),
    /* A caller may add its own falsifier (the coverage gap, for instance); the
       verdict's own line is never dropped to make room for it. */
    falsifiers: [
      ...(falsifierKey ? [t[falsifierKey]] : []),
      ...(Array.isArray(extra?.falsifiers) ? extra.falsifiers : [])
    ],
    semantics,
    caveat: t.phaseNotLive,
    /* Every reading states authority on its own terms. A caller may pass a
       stronger claim in `extra.authority`, but the default has to be "nothing
       here grants permission", because a passed check never does. */
    authority: {
      launchAllowed: false,
      live: false,
      operational: false,
      claimedLive: false,
      ...(extra && extra.authority ? extra.authority : {})
    },
    measuredAt: new Date(now).toISOString(),
    ...(extra
      ? Object.fromEntries(Object.entries(extra).filter(([k]) => k !== 'authority' && k !== 'falsifiers'))
      : {})
  };
}

/**
 * THE LATER PHASES (31–100), READ.
 *
 * The probe's own contract — `launchAllowed: false`, `live: false`,
 * `operational: false` — is a fact about authority, not about the checks, and it
 * is passed through untouched. This adds the judgment the counts were missing:
 * which band is stuck, whose fault it is, and what would falsify the claim.
 */
export function readLaterPhaseSet({ report = {}, locale = 'fa', now = Date.now(), coverage = null } = {}) {
  const t = T[lang(locale)];
  const r = report && typeof report === 'object' ? report : {};
  const checks = Array.isArray(r.checks) ? r.checks : [];
  const reading = readPhaseChecks({
    source: 'later-phase-probe',
    checks,
    locale,
    now,
    total: Number.isFinite(Number(r.totalChecks)) ? Number(r.totalChecks) : checks.length,
    extra: {
      authority: {
        launchAllowed: r.launchAllowed === true,
        live: r.live === true,
        operational: r.operational === true,
        claimedLive: r.claimedLive === true
      },
      bands: bands(checks),
      /* What the checks cover, not only what they say: a reading over 36 checks
         must not imply it speaks for all 206 registered phases. */
      coverage: coverage || null,
      /* The sentence that makes the gap impossible to skim past. */
      falsifiers: [
        ...(coverage && Number(coverage.unexaminedPhases) > 0
          ? [fill(t.phaseFalsifierUnexamined, {
            registered: fmt(Number(coverage.registeredPhases) || 0, localeTag(locale), 0),
            examined: fmt(Number(coverage.examinedPhases) || 0, localeTag(locale), 0),
            unexamined: fmt(Number(coverage.unexaminedPhases) || 0, localeTag(locale), 0),
            names: Array.isArray(coverage.unexaminedSample) ? coverage.unexaminedSample.slice(0, 6).join(', ') : '—'
          })]
          : []),
        /* "On disk" is a weaker fact than "imported and callable", and the
           reading says which of the two it used. */
        ...(coverage && Number(coverage.structuralPhases) > 0
          ? [fill(t.phaseFalsifierStructural, {
            structural: fmt(Number(coverage.structuralPhases) || 0, localeTag(locale), 0)
          })]
          : [])
      ]
    }
  });
  return reading;
}

/** Proven/blocked per band, so "the ops band is stuck" is a sentence, not a scan. */
function bands(checks) {
  const out = {};
  for (const c of Array.isArray(checks) ? checks : []) {
    const band = String(c.band || 'ungrouped');
    if (!out[band]) out[band] = { total: 0, proven: 0, blocked: 0, thirdParty: 0, needsInput: 0, attested: 0, unverifiable: 0 };
    out[band].total += 1;
    const kind = classifyPhaseCheck(c);
    if (kind === 'proven') out[band].proven += 1;
    else if (kind === 'third-party') out[band].thirdParty += 1;
    else if (kind === 'attested') out[band].attested += 1;
    else if (kind === 'needs-input') out[band].needsInput += 1;
    else if (kind === 'unverifiable') out[band].unverifiable += 1;
    else out[band].blocked += 1;
  }
  return out;
}

/**
 * Read the notification channels. The route already lists which env vars are
 * missing; the reading is the part a user needs — whether a notification would
 * leave the building at all, and which channel is the reason it would not.
 */
export function readNotificationChannels({ status = {}, locale = 'fa' } = {}) {
  const t = T[lang(locale)];
  const s = status && typeof status === 'object' ? status : {};
  const channels = [
    ['web', s.web],
    ['fcm', s.fcm]
  ].filter(([, row]) => row && typeof row === 'object');

  if (!channels.length) return insufficient('NO_CHANNELS', locale);

  const ready = channels.filter(([, row]) => row.configured).map(([name]) => name);
  const blocked = channels.filter(([, row]) => !row.configured).map(([name]) => name);
  const list = (names) => (names.length ? names.join(', ') : t.none);

  const summary = ready.length
    ? `${fill(t.channelsReady, { list: list(ready) })}${blocked.length ? ` ${fill(t.channelsBlocked, { list: list(blocked) })}` : ''}`
    : t.noChannel;

  return {
    schema: DATA_READ_SCHEMA,
    ok: true,
    locale: lang(locale),
    verdict: ready.length === channels.length ? 'all' : (ready.length ? 'partial' : 'none'),
    ready,
    blocked,
    summary,
    falsifiers: []
  };
}
