# LLM واقعی، حافظهٔ قدیمی پایدار و پذیرش زندهٔ AI / Intent OS

## نتیجهٔ دقیق این مرحله

| بخش خواسته‌شده | کاری که واقعاً انجام شد | وضعیت باقی‌مانده |
|---|---|---|
| اتصال مدل خارجی | پروفایل اختیاری `free-llm-v1` برای OpenModel یا OpenRouter Free؛ منع مدل پولی در خود gateway؛ ابزار تست inference واقعی | **کلید سروری در این محیط موجود نیست؛ LLM خارجی هنوز فعال/تأییدشده نیست.** دسترسی شبکهٔ این محیط هم endpoint مدل را مجاز نمی‌کند |
| دوام حافظهٔ قدیمی Intent OS | SQLite مجزا، اتصال به API و context موجود، رضایت پیش‌فرض خاموش، retention، حذف، revision و رابط کنترل مستقل | **در همین محیط حل شد:** خلاصه و رضایت از restart واقعی سرور کامل بازیابی شدند؛ دوام volume روی Freestyle هنوز باید همان‌جا آزموده شود |
| پذیرش زندهٔ production | ابزار fail-closed برای doctor، سرویس، frontend، inference واقعی و backup/restore سه DB؛ گزارش بدون secret | بررسی محلی سرویس و restore موفق؛ پذیرش inference به‌علت نبود profile/key مجاز مسدود است؛ **production تأیید نشده و روی Freestyle deploy نشده است** |

قابل‌حل‌بودن یک پیش‌نیاز در کد به معنی موجودبودن credential یا دسترسی به میزبان نیست. هیچ کلید، رسید مستقل، نتیجهٔ مدل یا مدرک production ساخته نشده است. هیچ inference پولی، معامله یا امضای واقعی انجام نشد.

## ۱. پروفایل LLM رایگان واقعی

موتور قطعی `internal` مدل عصبی نیست و همچنان fallback صادقانه است. برای استفاده از LLM خارجی، یکی از دو مسیر زیر اکنون قابل‌پیکربندی است؛ هر دو به **کلید واقعی سرور** نیاز دارند:

### OpenModel — انتخاب خودکار فقط از مدل‌های با قیمت صفرِ تأییدشده در catalog زنده

ابتدا `OPENMODEL_API_KEY` را فقط در secret environment سرور یا `.env` خصوصی همان میزبان قرار دهید؛ نه در Git، چت، خروجی ترمینال یا متغیر `VITE_`. environment سرویس و فرمان اپراتوری باید همان key را ببینند.

```sh
node scripts/configure-ai-intent.mjs --apply --profile=free-llm-v1 --provider=openmodel
```

این مسیر `OPENMODEL_MODEL=auto` را تنظیم می‌کند. خود gateway باید catalog زنده را دریافت کند؛ مدل با قیمت نامعلوم، قیمت غیرصفر، protocol نامناسب یا catalog منقضی/نامعتبر قابل‌مصرف نیست. نبودن مدل رایگان معتبر باعث توقف می‌شود؛ انتخاب مدل پولی جایگزین نمی‌شود. failover راه دورزدن quota نیست.

### OpenRouter Free — فقط seat و modelهای رایگان

با `OPENROUTER_API_KEY` سروری:

```sh
node scripts/configure-ai-intent.mjs --apply --profile=free-llm-v1 --provider=openrouterfree
```

مدل پیش‌فرض این پروفایل `openrouter/free` است. در خود `executeProviderChat`، provider خارج از پروفایل یا override مدل پولی، **پیش از هر درخواست شبکه** رد می‌شود. هر candidate در fallback نیز دوباره بررسی می‌شود. مسیرهای پولی OpenRouter، OpenAI و دیگر providerها در این پروفایل مجاز نمی‌شوند.

### رفتار ابزار

- ابزار بدون key سروری از فعال‌کردن پروفایل free خودداری می‌کند؛ secret موجود را نمی‌چرخاند یا نمایش نمی‌دهد.
- secret تزریق‌شده توسط میزبان در `.env` کپی نمی‌شود؛ key باید هنگام اجرای واقعی سرور نیز موجود باشد.
- دوباره‌اجرای `--apply` بدون انتخاب profile جدید، profile موجود را حفظ می‌کند؛ برای بازگشت عمدی به حالت داخلی از `--profile=local-safe-v1` استفاده کنید.
- متغیرهای shell/supervisor بر فایل `.env` مقدم‌اند. override ناسازگار باید همان‌جا اصلاح شود؛ فایل به‌تنهایی آن را دور نمی‌زند.
- key موجود، نام مدل یا label «free» مدرک پاسخ موفق یا کیفیت مدل نیست. تست زندهٔ زیر لازم است؛ ارائه‌دهنده همچنان مرجع محدودیت حساب و quota است.
- signing، broadcast، paid tasks و شواهد sandbox خودکار همچنان خاموش می‌مانند. هیچ مجوز مالی از تغییر profile ایجاد نمی‌شود.

## ۲. حافظهٔ قدیمی Intent OS اکنون چه چیزی را پایدار می‌کند؟

تنظیم جدید `INTENT_AI_DB` در این محیط روی `data/intent-ai/state.sqlite` قرار گرفته است. این DB با WAL، synchronous FULL، مسیر خصوصی و دسترسی فایل `0600` ساخته می‌شود. `.env` و DBها gitignored و untracked هستند.

فقط این namespaceهای دقیقِ ownerدار به SQLite محلی وصل می‌شوند:

- `ai:memory:v1:<owner>`: خلاصهٔ قدیمی گفتگو؛ **فقط با رضایت مستقل**؛
- `ai:pending:v1:<owner>`: draft گردش‌کار؛
- `ai:automations:v1:<owner>`: رکورد برنامهٔ خودکار، نه اختیار اجرای خودکار تراکنش؛
- `ai:research-agenda:v1:<owner>`: agenda همان owner.

صاحب داده از همان هویت سمت سرور تعیین می‌شود؛ فیلد `owner` در body مقصد ذخیره را تعیین نمی‌کند. summary مشترک IP وارد DB نمی‌شود. برای رضایت خلاصه، Telegram تأییدشده یا device token قوی لازم است.

### رضایت، حذف و race

- رضایت پیش‌فرض خاموش است. فعال‌شدن storage، رضایت همهٔ کاربران را روشن نمی‌کند.
- سیاست خلاصهٔ قدیمی از سیاست governed SmartMemory جداست؛ دو مورد به هم تبدیل یا با یک رضایت به‌صورت ضمنی فعال نمی‌شوند.
- هر write خلاصه به revision سیاستی که با آن شروع شده مقید است. revoke/delete و re-opt-in، write قدیمی را مجاز نمی‌کند.
- تغییر سیاست خلاصه، ردیف خلاصهٔ موجود را پاک می‌کند تا خلاصهٔ قبلی با رضایت جدید دوباره ظاهر نشود. رکورد pending/automation با این عمل حذف نمی‌شود.
- TTL در هر read پایدار بررسی می‌شود؛ cache گرم process نمی‌تواند summary منقضی یا حذف‌شده را برگرداند.
- خطای DB محلی به RAM، `/tmp` یا backend دیگر fallback نمی‌کند. write صریح موفقیت دروغین نمی‌دهد.
- probeهای scoped آزمایش، summary واقعی را بازنویسی نمی‌کنند.
- اطلاعات قدیمی remote/Map بدون رضایت به DB جدید import نمی‌شوند. مهاجرت/حذف سراسری مخازن پیشین یا backupهای خارجی انجام نشده است.

**مهم:** `storeDurable()` عمومی همچنان remote-only است. SQLite این بخش هرگز شرط دوام payment، approval مالی، lease، settlement یا financial idempotency را سبز نمی‌کند. فقط `storeDurableFor(key)` برای allowlist بالا پاسخ محلی می‌دهد. Monitorهای عمومی، Learning، cacheها و دیگر KVهای قدیمی به‌صورت ضمنی به این DB منتقل نشده‌اند.

### کنترل کاربر و API

در کنترل حافظهٔ Mission Control یک بخش بستهٔ «حافظهٔ قدیمی Intent OS — رضایت جداگانه» اضافه شده است:

- خواندن وضعیت؛
- رضایت مستقل و retention یک تا ۳۶۵ روز؛
- حذف خلاصه و لغو رضایت، پس از تأیید کاربر.

device token تازه با random امن مرورگر ساخته می‌شود. token قدیمی ضعیف **خودکار rotate نمی‌شود**؛ فقط با تأیید کاربر هویت قوی جدید ایجاد می‌شود. داده‌های namespace قدیم خودکار منتقل نمی‌شوند و token قدیمی برای بازیابی دستی فقط در همان localStorage با پسوند `.before-durable` نگه داشته می‌شود. پاک‌کردن localStorage می‌تواند دسترسی به هویت دستگاه را از بین ببرد؛ این هویت جای حساب تأییدشده نیست.

routeهای جدید:

- `GET /api/v1/ai/memory/privacy`
- `POST /api/v1/ai/memory/privacy` با `{enabled,retentionDays,revision,confirm:"UPDATE_INTENT_MEMORY_CONSENT"}`
- `DELETE /api/v1/ai/memory` با `{revision,confirm:"DELETE_INTENT_MEMORY"}`

`POST /api/v1/ai/memory` در حالت محلی بدون رضایت ۴۰۳ می‌دهد. `GET /memory` همان shape قبلی را حفظ می‌کند؛ `durable` اکنون دوام همان namespace را بیان می‌کند، نه دوام عمومی همهٔ app.

## ۳. پذیرش اپراتوری: چه چیزی واقعاً تست می‌شود؟

در **ترمینال همان میزبان که سرور و volumeهای واقعی را دارد**، پس از تنظیم key و profile و restart سرویس:

```sh
node scripts/check-ai-intent.mjs --probe-storage
node scripts/accept-ai-intent.mjs --base-url=http://127.0.0.1:8787 --live-provider --probe-backup
```

آدرس loopback فقط برای فرمان اپراتوری روی همان میزبان است؛ کد browser همچنان URLهای نسبی `/api/...` دارد. پورت موجود تغییر نمی‌کند؛ اگر تنظیم میزبان پورت دیگری دارد، در فرمان بررسی همان را استفاده کنید.

ابزار پذیرش:

1. انطباق profile و integrity/schema واقعی DBها را بررسی می‌کند؛
2. readiness سرویس فعال، scheduler، حافظهٔ Brain و حافظهٔ قدیمی را می‌خواند؛
3. وجود frontend HTML را بررسی می‌کند؛
4. فقط با `--live-provider`، روی profile رایگان و key سروری یک درخواست کوتاه با marker ثابت و بدون دادهٔ کاربر می‌فرستد؛ پاسخ داخلی، provider اشتباه یا marker نادرست موفقیت نیست؛
5. فقط با `--probe-backup`، از هر سه DB snapshot سازگار با WAL می‌گیرد، در دایرکتوری خصوصی یک کپی بازیابی‌شده می‌سازد، checksum را تطبیق می‌دهد و integrity را در process تازه بررسی می‌کند؛ سپس فایل‌های موقت را حذف می‌کند. DB اصلی overwrite نمی‌شود.

خطاهای upstream، key، متن مدل و داده‌های خصوصی DB در گزارش چاپ نمی‌شوند. نبود probe مجاز یا پیش‌نیاز باعث خروج غیرصفر می‌شود؛ `ok` با پرکردن یک flag فرضی production تغییر نمی‌کند.

حتی موفقیت این ابزار، پذیرش **محدود سرویس read-only AI** است؛ نه اثبات کیفیت مستقل reasoning، بقا در redeploy واقعی، disaster recovery خارج میزبان، شواهد مستقل Intent، صحت دادهٔ بازار یا عملیات مالی. فیلد `productionVerified` عمداً false باقی می‌ماند تا این مرزها با یک تست marker جعل نشوند.

### نتیجهٔ واقعی همین اجرا

- doctor: **۵۴/۵۴ قبول**؛
- `/api/ai/readiness`: `localReady=true` و `legacyMemoryDurable=true`؛
- restart واقعی سرور کامل روی همان ۸۷۸۷: summary آزمایشی و رضایت بازیابی شدند؛ سپس summary حذف و رضایت همان هویت آزمایشی لغو شد؛ token آزمایش هم پاک شد؛
- backup/restore دورریختنی هر سه DB: موفق؛ **نه backup خارج میزبان**؛
- inference زنده: **مسدود** با `FREE_PROFILE_AND_SERVER_KEY_REQUIRED`؛ هیچ درخواست مدل به شبکه ارسال نشد؛
- کل پذیرش مدل زنده: **ناموفق/مسدود**، نه سبز؛ production و Freestyle تأیید نشده‌اند.

شواهد موقت بدون secret در `.scratch/ai-intent-completion/doctor.json`، `runtime.json` و `acceptance.json` نگهداری شده‌اند.

## ۴. فرمان آمادهٔ میزبان Freestyle

**این فرمان در این مرحله اجرا نشده است.** تغییرات این session هنوز commit/push نشده‌اند؛ فرمان merge زیر فقط پس از انتقال یا commit/push بازبینی‌شدهٔ همین تغییرات معنی دارد. ابتدا key مربوط به provider انتخابی را در محیط خصوصی سرور و ابزار اپراتوری همان میزبان ثبت کنید. `.env` و DB این sandbox را روی میزبان کپی نکنید.

نمونهٔ OpenModel، با حفظ مسیر و پورت قبلی:

```sh
cd /home/kali/fbt-preview &&
git fetch origin &&
git merge origin/arena/26c53091-fbtcryp &&
npm ci --ignore-scripts &&
node scripts/configure-ai-intent.mjs --apply --profile=free-llm-v1 --provider=openmodel &&
. ./ci/farm-rollout.env.sh &&
node scripts/verify-farm-rollout.mjs &&
GOMAXPROCS=1 MALLOC_ARENA_MAX=2 NODE_OPTIONS='--max-old-space-size=2700 --max-semi-space-size=4' ./node_modules/.bin/vite build &&
node scripts/check-first-paint.mjs &&
node scripts/gen-landing.mjs &&
touch server/index.js
```

از همان سازوکار restart میزبان استفاده کنید؛ `touch` بدون watcher/supervisor، خودبه‌خود process را restart نمی‌کند. سرور کامل و worker مستقل را هم‌زمان با writerهای جدا اجرا نکنید. پس از تأیید restart در log میزبان، دو فرمان doctor/acceptance بخش قبل را اجرا کنید. برای OpenRouter Free تنها provider و key متناظر را انتخاب کنید؛ هر دو profile را پشت سر هم اعمال نکنید.

## ۵. آزمون‌های این تحویل

- **۳۸۸/۳۸۸ تست منتخب Node** در درخت فعلی؛ شامل ۱۲ تست جدید تکمیل حافظه/مدل رایگان/backup/پذیرش، و تست‌های پیشین Brain، صف، policy و مرز مالی؛ این کل suite مخزن نیست؛
- **۳۵/۳۵ تست Vitest** در چهار فایل، شامل پنج تست کنترل رضایت قدیمی و هویت امن؛
- build با همان minification و بدون حذف قابلیت‌ها، first-paint و تولید landing: موفق؛
- diff whitespace و CI YAML بررسی می‌شوند؛ اجرای GitHub CI یا deploy remote در این مرحله ادعا نمی‌شود.

**آنچه هنوز به اقدام بیرونی نیاز دارد:** ثبت key معتبر در سرور، اجرای تست زنده روی شبکهٔ مجاز، استقرار/آزمون volume و بازیابی خارج میزبان روی Freestyle و ارزیابی مستقل مدل/بازار. این موارد را بدون credential و دسترسی واقعی نمی‌توان با کد یا تغییر label کامل اعلام کرد.
