# فاز ۳ — Predictive Intelligence: ثبت و ارزیابی، نه ادعای سودآوری

## وضعیت تحویل

زیرساخت محلی و تست کنترل‌شده پیاده شده است؛ **توان پیش‌بینی سودآور زنده، holdout مستقل یا پذیرش کامل فاز ۳ اثبات نشده‌اند**. Brain مستقل، Intent OS مصرف‌کننده، Memory برای recall و Learning برای نتایج باقی می‌مانند. این تغییر اختیار مالی ندارد و فاز مالی را فعال نمی‌کند.

## قرارداد پیش از نتیجه

`server/missionControl/predictionLedger.js` هنگام تکمیل اتمیک task داور، قرارداد `fbt.forecast.v1` را ثبت می‌کند:

- owner/mission/instrument، جهت `up/down/flat` و احتمال در بازهٔ بستهٔ صفر تا یک؛ احتمال یعنی درست‌بودن همان جهت نسبت به قیمت مبنای USD. `flat` دقیقاً برابری قیمت است، نه آستانهٔ نوسان.
- زمان صدور و قطع feature، افق بین یک ثانیه و ۳۶۵ روز، سررسید و پنجرهٔ مجاز مشاهده؛ پنجره برابر ۵٪ افق، حداقل یک ثانیه و حداکثر ۱۵ دقیقه است.
- شواهد verified همان owner/mission، هش raw، زمان دریافت و مشاهده؛ feature آینده یا منقضی رد می‌شود. مبنا باید به قیمت همان instrument در raw شواهد market/dex متصل باشد، نه صرفاً رسید خود داور.
- نسخهٔ روش فعلی `fbt-observed-momentum.v1` است؛ نام نسخه معادل آموزش مدل جدید نیست. احتمال‌های این روش هنوز کالیبراسیون تجربی زنده ندارند.
- دو baseline هنگام صدور منجمد می‌شوند: احتمال خنثی ۰٫۵ و فراوانی جهت با Laplace smoothing، `(successes+1)/(samples+2)`، از حداکثر ۱۰۰۰ نتیجهٔ قبلاً ارزیابی‌شدهٔ همان owner/instrument/horizon. نتیجهٔ هنوز در دسترس‌نبوده، از جمله نمونهٔ هم‌پوشان، وارد این prior نمی‌شود.

نامزدهای کاملاً یکسان یک instrument ادغام می‌شوند؛ تعارض پیش‌بینی‌های همان instrument موجب abstention و event می‌شود، نه انتخاب پنهانی یکی از آن‌ها.

## ذخیره‌سازی و سازگاری

SQLite به `user_version=2` مهاجرت می‌کند. `prediction_contracts` و `prediction_outcomes` append-only هستند و termهای مهرشدهٔ `predictions` با trigger حفاظت می‌شوند. هش SHA-256 هنگام خواندن بررسی می‌شود. این‌ها جلوی خطای مسیر عادی برنامه را می‌گیرند؛ **مدیر دارای اختیار کامل دیتابیس می‌تواند trigger/داده را عوض کند**. این دفتر timestamp خارجی یا دفتر عمومی غیرقابل‌تحریف نیست.

ردیف‌های نسخهٔ ۱ حفظ می‌شوند اما قرارداد پیش از نتیجه برایشان جعل/بازسازی نمی‌شود؛ در `legacyExcluded` گزارش می‌شوند. migration روی projection واقعی schema نسخهٔ ۱ با ردیف موجود و نیز reopen پایگاه نسخهٔ ۲ تست شده است؛ backup/restore یا دوام volume پس از redeploy واقعی هنوز آزمایش نشده است.

## پذیرش نتیجه و دادهٔ مفقود

نتیجه باید رسید مستقل `world.outcome`، منشأ tool، digest معتبر، instrument و قیمت یکسان با raw و وضعیت live/observed داشته باشد. دریافت و مشاهده باید از سررسید تا پایان پنجره باشند؛ دریافت آینده و رسید منقضی پذیرفته نیستند. استفادهٔ دوباره از feature به‌عنوان نتیجه مجاز نیست، ولی ثابت‌ماندن واقعی قیمت در رسید مستقل مجاز است.

adapter زمان `lastUpdated` فروشنده را، اگر موجود باشد، حفظ می‌کند و metadata آینده/نامعتبر و وضعیت صریح stale را رد می‌کند. در منبع بدون timestamp، زمان خواندن محلی با برچسب `local-read-no-vendor-timestamp` استفاده می‌شود؛ این **اثبات تازگی قیمت نزد فروشنده نیست**. تطبیق mint سولانا case-sensitive است.

دادهٔ مفقود/نامعتبر تا پایان پنجره pending می‌ماند، سپس expired می‌شود؛ صفر یا شکست مصنوعی به آن نسبت داده نمی‌شود. این حذف از مخرج امتیاز ممکن است selection bias ایجاد کند؛ coverage و expired باید همراه امتیاز خوانده شوند. یادگیری هر tick حداکثر پنج نتیجه می‌خواند؛ ظرفیت scheduler و کوتاهی افق می‌تواند coverage را پایین بیاورد. expire در batch حداکثر ۱۰۰۰‌ردیفی انجام می‌شود.

## معیار و رابط

`server/missionControl/predictiveMetrics.js` امتیاز binary Brier یعنی `(p-y)^2`، hit rate، امتیاز هر دو baseline، skill برابر `1 - Brier/BaselineBrier`، دهک‌های calibration و خطای calibration وزن‌دار را محاسبه می‌کند. معیار بدون نمونه `null` است، نه صفرِ موفقیت. Brier کمتر بهتر است؛ skill منفی یعنی بدتر از baseline.

`GET /api/v1/missions/learning` از مسیر احراز هویت موجود، بخش `predictive` مالک را ارائه می‌کند. گزارش شامل آخرین ۱۰۰۰ قرارداد، محدودیت/truncation پنجره، coverage، pending/expired، cohort برحسب instrument/horizon/method و ۲۰ قرارداد اخیر با هش/شناسهٔ شواهد است. امتیاز کلی، کیفیت تمام عمر سیستم یا تمام بازار نیست. رابط Mission Control این معیارها و نبود داده را جدا از معیارهای legacy نشان می‌دهد.

Learning دیگر از hit rate برای فعال‌کردن خودکار مدل یا تغییر policy استفاده نمی‌کند. بعد از حد نمونه، صرفاً توصیهٔ shadow برای بررسی با holdout یا حفظ policy ذخیره می‌شود؛ `policyApplied=false` و `financialAuthority=false`. rollback نسخه‌ای موجود حفظ شده است.

## replay آفلاین و بازتولید

```sh
node --test test/fbt-predictive-phase3.test.mjs test/fbt-predictive-replay.test.mjs
node scripts/run-fbt-predictive-benchmark.mjs
# مسیر اختیاری:
node scripts/run-fbt-predictive-benchmark.mjs --output .scratch/predictive-phase3/replay-report.json
npx vitest run test/mission-control-ui.test.jsx --maxWorkers=2 --no-file-parallelism
```

corpus نسخهٔ `1.0.0` در `test/fixtures/fbt-predictive-v1.json` شامل ۱۱ سناریوی مصنوعی دستی است: overlap، feature آینده، احتمال نامعتبر، دادهٔ غایب/دیر/قدیمی و instrument غلط. replay از store واقعی در DB موقت حافظه‌ای و ساعت کنترل‌شده استفاده می‌کند؛ رویدادها به‌ترتیب زمان دسترس‌پذیری پردازش می‌شوند. در timestamp مشترک، outcome قبل از صدور بعدی پردازش می‌شود. برچسب‌ها و مقدارهای انتظار از خروجی تولید نمی‌شوند؛ gold نادرست gate را رد می‌کند.

نتیجهٔ این نسخه: **۱۱/۱۱ gate قبول، ۹ ثبت، ۵ ارزیابی، ۴ منقضی**؛ hit rate برابر ۰٫۶، Brier برابر ۰٫۳۴۸، baseline خنثی ۰٫۲۵ و skill برابر **−۰٫۳۹۲**. بنابراین gate سبز عمداً با مدل ضعیف سازگار است: هدف سنجش صحت ثبت و امتیازدهی است، نه تبلیغ دقت مدل. این مجموعه دیده‌شده/مصنوعی و کوچک است؛ نه دادهٔ واقعی بازار، نه independent holdout و نه آزمایش alpha.

workflow `.github/workflows/fbt-brain-phase-gates.yml` تست‌های دفتر، replay و UI را اضافه و گزارش را artifact می‌کند؛ در این محیط GitHub Actions اجرا نشده است.

## پذیرش باقی‌مانده

۱. backup پیش از migration، اجرا روی volume پایدار میزبان واقعی و آزمون restart/redeploy و restore.
۲. سیاست timestamp و freshness قابل‌اعتماد برای هر provider؛ زمان receipt جای زمان مستقل تولید قیمت نیست.
۳. پیش‌ثبت روش و آستانه‌ها و جمع‌آوری آینده‌نگر کافی؛ holdout مستقل، کنترل overlap، coverage و drift، بدون تنظیم روش بر همان نتایج.
۴. مقایسهٔ هم‌دامنه با baseline، انتشار نتایج منفی و بررسی مستقل پیش از هر ارتقای policy. Brier مثبت به‌تنهایی سود بعد از کارمزد/slippage را اثبات نمی‌کند.
۵. اختیار مالی همچنان صفر؛ هر مسیر مالی آینده نیازمند مجوز محدود، شبیه‌سازی، quote تازه، idempotency و امضای لازم است.

در این مرحله هیچ provider زنده، inference پولی، معامله، امضا یا deploy انجام نشده؛ تغییرات نامرتبط workspace حفظ شده‌اند. لاگ‌های محلی در `.scratch/predictive-phase3/` هستند و به Git افزوده نمی‌شوند.

## نتیجهٔ اعتبارسنجی محلی این تحویل

- رگرسیون منتخب Node: **۳۰۳/۳۰۳ قبول**؛ شامل ۳۲ تست قرارداد/replay فاز ۳، تست‌های پیشین Mission Control، Brain و فهم درخواست.
- Vitest: **۶۰/۶۰ قبول** در چهار فایل، شامل چهار تست رابط Mission Control.
- replay مصنوعی: **۱۱/۱۱ gate قبول**؛ benchmark شناختی پیشین: **۵۵/۵۵ قبول**.
- `npm run build --ignore-scripts`: قبول؛ check first paint و تولید ۳۱۴ landing page موفق. prebuildهای شبکه‌ای اجرا نشدند.
- `git diff --check` و parse/permissions/timeout workflow: قبول؛ اجرای واقعی CI انجام نشده است.

این اعداد مربوط به مجموعه‌های منتخب و کنترل‌شده‌اند، نه تمام تست‌های مخزن و نه کیفیت مدل یا استقرار production.
