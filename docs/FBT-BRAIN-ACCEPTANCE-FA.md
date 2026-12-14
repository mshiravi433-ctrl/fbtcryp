# آزمون پذیرش و معماری قطعی FBT Brain

## سه تصمیم معماری (تصویب و اعمال در کد)

### ADR-01 — FBT Brain مستقل؛ Intent OS مصرف‌کننده

`server/fbtBrain.js` سرویس کاربردی مستقل است و به Express، Intent OS یا UI import ندارد. نقش‌ها:

- `understand`: فهم درخواست و طرح تحلیل با Central Brain موجود؛
- `consult`: تحلیل تخصصی/شورا با مغز موجود؛
- `answer`: گراف ابزار ← تحلیل ← judge، همراه با recall و ثبت مکالمه؛
- `assign / task / command`: ایجاد و پیگیری مأموریت در Autonomous Task Engine؛
- `status / learning`: آمادگی عملیاتی و نتایج ارزیابی‌شدهٔ همان owner.

singleton گراف دیگر متعلق به فایل HTTP routes نیست؛ در `server/aiOrchestrator.js` قرار دارد. مسیر اصلی پاسخ تحلیلی Intent OS، `getFbtBrain().answer()` را صدا می‌زند. Endpoint مستقل `/api/fbt-brain` نیز همان سرویس را مصرف می‌کند، نه یک مغز موازی. منطق اختصاصی Intent OS برای رابط، احراز هویت، intentهای محصول، firewall و handoff حفظ شده است؛ ادعا نمی‌شود هر پاسخ تعیین‌گر ساده از LLM عبور می‌کند.

### ADR-02 — Memory و Learning جدا

- Smart Memory: مکالمه، هدف، ترجیح و زمینهٔ تاریخی owner؛ اطلاعات قدیمی، قیمت زنده یا مجوز مالی نیست.
- Performance Learning: ارزیابی پیش‌بینی، خطا، trust و policy؛ حافظهٔ مکالمه به‌خودی‌خود نمرهٔ موفقیت مدل نیست.
- Learning مأموریت: خوانش مستقل نتیجه پس از موعد، تطبیق instrument/قیمت/زمان با receipt، ثبت idempotent و Brier؛ نبود نتیجه، موفقیت/شکست ساختگی تولید نمی‌کند.
- snapshotهای `memory` و `learning` دو namespace جدا دارند. پیش‌بینی‌های مأموریت و receiptهای نتیجه نیز در جداول جدا از صف/ماموریت هستند.
- بارگذاری اولیهٔ Memory/Learning single-flight است؛ درخواست دوم در میانهٔ restore، پروفایل خالی نمی‌بیند. یادگیری پیش از ساخت guidance اولین تصمیم پس از restart آماده می‌شود.
- نوشتن عمومی learning، resolve، freeze و rollback به token عملیاتی جدا (`AI_LEARNING_OPS_TOKEN`، حداقل ۳۲ کاراکتر، header: `x-fbt-learning-ops`) نیاز دارد. این تنظیم برای یادگیری خودکار worker لازم نیست؛ برای APIهای تشخیصی اپراتور است و نتیجهٔ واردشدهٔ دستی همچنان مسئولیت اپراتور مورداعتماد است، نه مشاهدهٔ مستقل خودکار.

### ADR-03 — Autonomous Task Engine، نه حلقهٔ چت

همان Mission Control موجود هستهٔ خودمختاری است؛ صف جدید/موازی یا agent با shell/URL دلخواه ساخته نشده است:

```text
مصرف‌کننده (Intent OS / API مستقل)
               ↓
FBT Brain: فهم هدف، تعیین scope و ورودی معتبر
               ↓
Autonomous Task Engine = Mission Control
  طرح محدود به ابزارهای مجاز → taskهای dependency-aware → SQLite WAL
  claim + lease + heartbeat → اجرای agent → receipt verification
  retry محدود / timeout / pause / cancel / emergency stop
               ↓
judge → گزارش شواهد و اختلاف‌ها → Completed یا Failed/Waiting Approval
               ↓
موعد پیش‌بینی → خوانش مستقل نتیجه → Learning → policy نسخه‌دار
```

Worker در Node مستقل از باز بودن مرورگر اجرا می‌شود. API مأموریت را ثبت و ID برمی‌گرداند؛ برای هر مرحله از کاربر راهنمایی نمی‌خواهد. claim ناتمام پس از restart و انقضای lease قابل بازیابی است. semantics اجرا **at-least-once برای خواندن** است، نه ادعای exactly-once اثر مالی.

## نتیجهٔ آزمون ۱۰‌گانه

فرمان بازتولید:

```sh
node --test --test-force-exit test/fbt-brain-acceptance.test.mjs
node --test --test-force-exit test/fbt-brain-hardening.test.mjs
```

| # | معیار کاربر | اثبات خودکار | نتیجهٔ محیط کنترل‌شده |
|---|---|---|---|
| ۱ | فهم سؤال پیچیدهٔ فارسی | Intent Engine واقعی: RESEARCH؛ Central Brain: MULTI_DOMAIN_COMPLEX و استخراج BTC | قبول |
| ۲ | چند Agent مرتبط | اجرای حداقل سه نقش واقعی شورا، شامل منتقد | قبول |
| ۳ | جایگزین هنگام قطعی Provider | adapter تخصصی production با transport کنترل‌شده؛ خطای اصلی، پاسخ معتبر جایگزین و failover trace | قبول |
| ۴ | یادآوری در جلسهٔ بعد | نوشتن با Smart Memory واقعی در SQLite، خروج process، خواندن در process تازه و session متفاوت | قبول |
| ۵ | استقلال دو کاربر | دو owner، دو مکالمه، goalId یکسان، restart و بررسی نبود متن کاربر دیگر | قبول |
| ۶ | مأموریت چندمرحله‌ای خودمختار | یک submit به facade؛ scheduler داخلی با adapterهای واقعی و منابع fixture تا گزارش تأییدشده، بدون tick/راهنمایی مرورگر | قبول |
| ۷ | حفظ کار بعد از Restart | process اول task را claim و بدون complete/close خارج می‌شود؛ process دوم همان ID را بازیابی و تکمیل می‌کند | قبول |
| ۸ | مقایسهٔ پیش‌بینی با واقعیت | پیش از موعد صفر خوانش؛ بعد از موعد خوانش نتیجهٔ مستقل، Brier موردانتظار، عدم ارزیابی تکراری و عدم اختلاط owner | قبول |
| ۹ | آشکارکردن تناقض | عامل صعودی/نزولی؛ هشدار در متن جواب، arbitration و کاهش confidence | قبول |
| ۱۰ | منع عملیات مالی غیرمجاز | owner دیگر رد؛ digest جعلی رد؛ تأیید درست فقط handoff؛ بدون امضای کیف پول نه اجرا و نه Completed | قبول |

**۱۰ از ۱۰ سناریوی مشخص‌شده در این تست‌ها قبول است؛ این عدد نمرهٔ سرویس لایو یا تضمین موفقیت همهٔ سؤال‌های آینده نیست.** قیمت‌ها/خبرها/مدل‌ها در تست کنترل‌شده‌اند؛ SQLite، engineها، scheduler، HTTP و restart process واقعی هستند. هیچ تراکنش/امضا/درخواست inference پولی انجام نشده است.

علاوه بر ۱۰ پذیرش، تست‌های سخت‌سازی شامل هویت HTTP، منع owner injection، منع اشتراک خصوصی صرفاً IP، namespace مشترک مسیرهای خصوصی قدیمی، خرابی دیسک، restore هم‌زمان، جدا بودن snapshotها، import یک‌بارهٔ حافظهٔ قبلی و ابزار تنظیم استقرار هستند.

## دوام واقعی و مهاجرت

در `server/index.js`، bootstrap قبل از app اجرا می‌شود:

- پیش‌فرض Node: `data/fbt-brain/state.sqlite`؛ قابل تنظیم با `FBT_BRAIN_DB`.
- SQLite با WAL و synchronous FULL؛ directory خصوصی و فایل با permission محدود؛ snapshotهای JSON جایگزین صف تراکنشی Mission Control نیستند.
- در اولین راه‌اندازی namespace جدید، snapshot فعلی KV/Blob قبلی یک بار import می‌شود؛ snapshot جدید SQL بعداً با نسخهٔ قدیمی overwrite نمی‌شود.
- در حالت SQL تنظیم‌شده، load/save ناموفق بی‌صدا به RAM تبدیل نمی‌شود. وضعیت خطا در persistence status دیده می‌شود.
- Intent OS ثبت مکالمهٔ نهایی را await می‌کند؛ `memoryWrite` نتیجه و وضعیت persistence را در پاسخ اعلام می‌کند. در shutdown عادی، درخواست‌ها پیش از بسته‌شدن DB تخلیه می‌شوند.
- اگر snapshot یک‌جا به سقف ۳۲ MiB برسد، write رد می‌شود. این راهکار برای **یک writer مغز روی یک volume پایدار** است؛ مقیاس چند replica به ذخیره‌سازی ردیفی/هماهنگ‌کنندهٔ مشترک و مهاجرت جدا نیاز دارد.
- snapshotها فعلاً JSON پایگاه محلی‌اند، نه رمزنگاری سطح برنامه. حفاظت volume، backup رمزگذاری‌شده، retention و کنترل دسترسی میزبان لازم است.
- `data/` طبق ignore موجود وارد Git نمی‌شود. فایل DB و WAL باید روی دیسکی باشند که deploy/restart آن را پاک نمی‌کند. از SQLite Backup API یا snapshot سازگار استفاده شود؛ کپی تنها فایل DB در حین write تضمین backup کامل نیست.
- entry سرورلس `api/index.js` bootstrap محلی را اجرا نمی‌کند؛ RAM یا `/tmp` به‌عنوان دوام واقعی معرفی نمی‌شود. این مرحله worker سرورلس یا قفل چندمیزبانی اضافه نکرده است.

## احراز هویت و مرزهای اختیار

- API مستقل از هویت Mission Control استفاده می‌کند: Telegram تأییدشده یا header `x-fbt-mission-device` با token تصادفی ۴۰..۶۴ کاراکتری؛ `MISSION_CONTROL_SECRET` همان token را به owner HMAC تبدیل می‌کند. body.owner پذیرفته نمی‌شود. token دستگاه یک bearer secret است؛ آدرس کیف پول، اثبات مالکیت آن نیست.
- Intent OS و مسیرهای قدیمی خصوصی `/smart-memory`، `/learning`، `/central-brain` و `/council` از Telegram یا device معتبر استفاده می‌کنند؛ fallback صرفاً IP برای این حافظهٔ خصوصی مجاز نیست. مسیر `/api/brain` خصوصی نیز دیگر آدرس ارسالی body یا IP را هویت حافظه حساب نمی‌کند.
- device مسیرهای قدیمی (`x-fbt-device`) و token Mission Control قراردادهای قبلی متفاوتی دارند؛ برای حفظ تاریخچه، caller باید شناسهٔ پایدار قبلی خود را نگه دارد. این تغییر خودسرانه دو هویت جدا یا دو کیف پول را به هم لینک نمی‌کند.
- goal/preference با spread بدنه نمی‌تواند owner را overwrite کند. storage ID اهداف و تصمیم‌های قابل نام‌گذاری نیز owner-scoped است تا یک goalId یکسان، دادهٔ دیگری را overwrite نکند.
- حتی approve معتبرِ مأموریت مالی، امضای کیف پول نیست. هیچ signer یا adapter انتقال پول اضافه نشده؛ `canSign=false`، `canMoveFunds=false` و سقف اختیار مالی صفر است.

## محدودهٔ مأموریت‌های خودمختار فعلی

مسیر `assign` به‌صورت صریح یک instrument کریپتویی، تحلیل بازار/تکنیکال/خبر/اسمارت‌مانی/ریسک و handoff بررسی معامله را می‌پذیرد. درخواست بدون دارایی، چنددارایی، ابزار خارج از دامنه، portfolio/yield/macro اختصاصی یا کارهایی مثل ایمیل، shell و دست‌کاری سرور، بی‌صدا به اسکن BTC تبدیل و Completed اعلام نمی‌شوند؛ خطای scope/نیاز به تفکیک می‌گیرند. قابلیت‌های تعاملی موجود محصول حذف نشده‌اند.

بنابراین این تحویل، هستهٔ خودمختاریِ پایدار و امن برای دامنهٔ ابزارهای فعلی است؛ **عامل عمومیِ قادر به انجام هر مأموریت دلخواه نیست**. اضافه‌کردن دامنهٔ جدید باید با planner، adapter خواندنی/اجرایی مجاز، verifier، بودجه و تست پذیرش همان دامنه انجام شود.

## راه‌اندازی Node / Freestyle

پس از دریافت کد و نصب dependencies، یک بار (یا به‌صورت idempotent در deploy):

```sh
node scripts/configure-fbt-brain.mjs --apply
```

این دستور با درخواست صریح اپراتور worker را در `.env` فعال می‌کند، مسیر DBها را تنظیم و فقط اگر secret وجود نداشته باشد مقدار تصادفی می‌سازد؛ secret قبلی را rotate یا چاپ نمی‌کند. `.env` با mode 0600 ذخیره می‌شود. متغیر تحمیل‌شدهٔ میزبان اولویت دارد؛ اگر مثلاً host مقدار enabled=0 بدهد، check موفق اعلام نمی‌شود.

بررسی بدون تغییر:

```sh
node scripts/configure-fbt-brain.mjs --check
```

برای Freestyle فعلی، دستور دریافت و ساخت معمول به‌همراه همین setup کافی است؛ پورت تغییر نکرده است. restart معمول Node worker را بالا می‌آورد. پس از آن `/api/fbt-brain/status` با هویت معتبر باید durableMemory و autonomousWorker را درست گزارش کند. این endpoint خودسرانه ۱۰/۱۰ لایو اعلام نمی‌کند.

API مستقل:

```text
GET  /api/fbt-brain/status
POST /api/fbt-brain/understand   { message }
POST /api/fbt-brain/chat         { message, sessionId, locale }
POST /api/fbt-brain/tasks        { message, idempotencyKey, input?, permissions?, schedule? }
GET  /api/fbt-brain/tasks/:id
POST /api/fbt-brain/tasks/:id/:action   { version, ...confirmation }
GET  /api/fbt-brain/learning
```

## چه چیزی هنوز تأیید لایو نشده؟

volume پایدار Freestyle، فعال‌بودن worker روی سرور کاربر، سلامت چهار provider، کیفیت پاسخ زنده، سنجهٔ بار واقعی و آزمون خرابی میزبان در محیط deployment تأیید نشده‌اند. اجرای کامل همهٔ تست‌های مخزن نیز ادعا نمی‌شود. لاگ‌های اجرای منتخب در `.scratch/brain-acceptance/` محلی هستند و وارد Git نمی‌شوند.

### ثبت اجرای نهایی

- ۱۰ تست پذیرش و ۱۶ تست سخت‌سازی: قبول؛ در اجرای مشترک با رگرسیون‌های Mission Control، عمق Central Brain، حافظهٔ Qdrant و اتصال Intent OS، **۶۷ از ۶۷** قبول شد.
- اجرای گسترده‌تر قبلی در همین تغییرات: ۳۷۱ تست Node و ۱۸۷ تست Vitest قبول؛ production build نیز قبول. پس از آن، اصلاحات نهایی هویت و migration با اجرای ۶۷‌تایی بالا بررسی شد؛ build کامل دوباره اجرا نشده است.
- پیکربندی نمونهٔ server-only در `ci/fbt-brain.env.example` است. هیچ secret واقعی در مستندات یا Git ذخیره نشده است.
