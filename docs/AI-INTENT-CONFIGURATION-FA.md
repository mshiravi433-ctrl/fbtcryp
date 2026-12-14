# پیکربندی یکپارچهٔ AI و Intent OS

> به‌روزرسانی: [گزارش تکمیل LLM، حافظه و پذیرش](AI-INTENT-LLM-MEMORY-ACCEPTANCE-FA.md) مرجع وضعیت جاری است. حافظهٔ قدیمیِ scoped اکنون SQLite و کنترل رضایت جدا دارد؛ restart واقعی و restore محلی تأیید شد. پروفایل مدل رایگان و ابزار پذیرش اضافه شدند، ولی اتصال زنده هنوز به key سروری نیاز دارد. اعداد آزمون پایین مربوط به مرحلهٔ قبلی‌اند.


## نتیجه و مرز این تحویل

پروفایل **`local-safe-v1` در همین محیط Arena اعمال شده است**. frontend ساخته شده و سرور کامل `server/index.js` همراه Brain مستقل و worker موجود، روی **همان پورت ۸۷۸۷** اجرا می‌شود. entry قبلیِ API-only پیش از اجرای سرور کامل متوقف شد؛ دو writer برای snapshot راه‌اندازی نشده‌اند.

این تحویل **پیکربندی production روی Freestyle نیست**. هیچ credential مدل خارجی در اختیار این مرحله نبود؛ محدودیت دسترسی شبکهٔ این محیط نیز اجازهٔ بررسی endpointهای مدل و بازار را نمی‌دهد. موتور فعال gateway اکنون فقط **`internal`، یعنی موتور قطعی داخلی است، نه یک LLM عصبی محلی یا مدل عمومی هم‌سطح مدل‌های خارجی**. انتخاب حالت `max` توانایی جدیدی به این موتور اضافه نمی‌کند. چت عمومیِ نیازمند مدل ممکن است با `AI_UNAVAILABLE` بسته شود؛ این رفتار را اتصال موفق به مدل گزارش نمی‌کنیم.

## ماتریس پیکربندی

| بُعد | وضعیت اعمال‌شده | مرز و شرط باقی‌مانده |
|---|---|---|
| Brain مرکزی | مستقل از Intent OS؛ bootstrap پایدار SQLite | ماندگاری volume روی میزبان و backup/restore باید جداگانه اثبات شود |
| Intent OS | routeهای اصلی، دانش محصول، سیاست و تحلیل/طرح در سرور کامل در دسترس | اجرای عمومی بدون مجوز ایجاد نشده است |
| موتور وظایف | همان worker و صف پایدار Mission Control؛ scheduler فعال | فقط یک process نویسندهٔ snapshot؛ تضمین اجرای مجدد پس از reboot میزبان نصب نشده است |
| مدل‌ها | `FBT_AI_PROVIDERS=internal`؛ primary داخلی؛ anonymous خاموش | مدل خارجی/چندمدلی واقعی فعال یا ارزیابی نشده؛ credential و مجوز استفاده لازم است |
| ارکستریتور | فعال؛ deadline، concurrency، queue و rate limit صریح | وجود coordinator به معنی حضور چند مدل خارجی نیست |
| embedding و retrieval | محلی با ابعاد یکسان ۲۵۶؛ جست‌وجوی دانش تست شده | embedding عصبی و Qdrant زنده تست نشده‌اند |
| حافظهٔ شخصی | SmartMemory پایدار Brain، رضایت پیش‌فرض خاموش و retention مستقل | رضایت همهٔ کاربران خودکار روشن نشده؛ حذف فقط حوزهٔ governed SmartMemory را پوشش می‌دهد |
| حافظهٔ قدیمی Intent OS | SQLite scoped مجزا برای summary/pending/automation/agenda؛ summary فقط با رضایت مستقل | restart واقعی محلی تأیید شده؛ مخازن دیگر و volume میزبان جدا هستند |
| Walrus/حافظهٔ موازی قدیمی | در این پروفایل خاموش | این خاموشی دادهٔ قدیمی را پاک نمی‌کند؛ انتقال یا purge سراسری انجام نشده است |
| Learning | یادگیری ارزیابی‌شده/سایه و benchmark آفلاین موجود حفظ شده؛ training قدیمی remote خاموش | نتیجهٔ live، سودآوری یا کیفیت مستقل اعلام نمی‌شود؛ Memory از Learning جداست |
| Research | همان پروتکل‌های ثبت‌شده و محدود در صف پایدار | تست‌های مصنوعی development، نه holdout مستقل و نه AGI |
| داده‌های بازار | routeهای موجود حفظ شده | صحت/تازگی زندهٔ quote/RPC در این محیط تأیید نشده است |
| اختیار مالی | paid task خاموش؛ AI trade و broadcast bridge با `false` بسته | این تنظیمات kill-switch سراسری همهٔ مسیرهای مالی نیست؛ wallet flowهای مستقل تغییر نکرده‌اند و امضای کاربر همچنان لازم است |
| تأیید محتوای طرح | secret مستقل `AI_APPROVAL_SECRET` و TTL ده دقیقه | HMAC طرح اختیار مالی و امضای کیف پول نیست |
| شواهد Intent Network | boot probe و sandbox self-attestation خاموش | کلید coordinator، امضا، نام بازبین، bond یا رسید ساختگی تولید نشده؛ شواهد واقعی اپراتور لازم است |
| مشاهده‌پذیری | readiness بدون inference و بدون نمایش secret/owner/صف | Opik و prompt capture خارجی خاموش؛ supervisor و هشدار خارجی نصب نشده است |

### نکتهٔ مهم broadcast

رفتار واقعی `draftTransactionBridge.js` این است: **فقط مقدار صریح `VITE_INTENT_BROADCAST_ENABLED=false` کلید خاموشی است؛ مقدار خالی، unset یا مقدار نامعتبر به معنی خاموش نیست.** توضیح ناسازگار قبلی `.env.example` اصلاح و خود تابع واقعی تست شد. بعد از تغییر این متغیر باید frontend دوباره build شود. `false` برای این bridge است، نه تعویض سیاست همهٔ صفحات swap/farm/lending.

### مرز مدل‌ها در gateway

علاوه بر فیلتر انتخاب provider، `executeProviderChat` اکنون fleet را برای **همهٔ providerها** قبل از دسترسی به مدل بررسی می‌کند؛ فراخوانی مستقیم نمی‌تواند فهرست محدود را دور بزند. تست با `fetch` ممنوع، ردشدن همهٔ providerهای خارجی در پروفایل داخلی را ثابت می‌کند. این کنترل مجوز استفادهٔ بعدی از مدل پولی یا دورزدن quota ایجاد نمی‌کند.

## ابزارها و secrets

```sh
node scripts/configure-ai-intent.mjs --apply
node scripts/configure-ai-intent.mjs --check
node scripts/check-ai-intent.mjs --probe-storage
```

- `--apply` تنظیمات **مدیریت‌شدهٔ این پروفایل امن** را در `.env` اعمال می‌کند؛ کل فایل را با example جایگزین نمی‌کند. پورت، credentialهای موجود و تنظیمات نامرتبط حفظ می‌شوند. اگر قبلاً از مدل خارجی استفاده می‌کردید، این پروفایل عمداً fleet آن را به داخلی محدود می‌کند.
- سه secret سروری `MISSION_CONTROL_SECRET`، `AI_APPROVAL_SECRET` و `CRON_SECRET` تنها در صورت نبودن، مستقل و تصادفی تولید می‌شوند؛ مقدار در خروجی چاپ نمی‌شود. secret کوتاه موجود خودکار rotate نمی‌شود و اجرای ابزار رد می‌شود.
- secret تزریق‌شده توسط میزبان در فایل کپی نمی‌شود. environment واقعی process بر `.env` مقدم است؛ override ناسازگار باعث شکست check می‌شود و باید در تنظیمات میزبان اصلاح شود.
- فایل به‌صورت atomic با دسترسی `0600` نوشته می‌شود. `.env` و دیتابیس‌ها gitignored و untracked هستند. فایل symlink پذیرفته نمی‌شود.
- `--check` و doctor عادی فقط می‌خوانند. `--probe-storage` صریحاً فایل دورریختنی در دایرکتوری دیتابیس می‌سازد، در process تازه باز می‌کند و حذف می‌کند؛ دادهٔ واقعی کاربر را بازنویسی نمی‌کند.
- doctor کامل وجود schema و integrity دو SQLite را بررسی می‌کند؛ صرف پرکردن مسیر با یک رشته موفقیت نیست. روی میزبان تازه، schemaها با شروع سرور/worker ایجاد می‌شوند و سپس doctor اجرا می‌شود.
- وضعیت `ok` doctor یعنی انطباق با **پروفایل محلی**، نه موفقیت تمام ابعاد production. ناسازگاری proxy خارجی، namespace آزمایشی و secret محتمل با پیشوند `VITE_` نیز fail می‌شود.

فایل `.env` یا مسیرهای مطلق این sandbox را روی Freestyle کپی نکنید. ابزار را در دایرکتوری واقعی میزبان اجرا کنید. provider key فقط در environment سرور میزبان قرار می‌گیرد، نه چت، Git یا متغیر `VITE_`.

## اجرا و بررسی سرویس

```sh
HOST=0.0.0.0 node server/index.js
```

این فرمان پورت موجود در environment یا `.env` را حفظ می‌کند؛ پیش‌فرض پروژه ۸۷۸۷ است. باید همان supervisor یا سازوکار restart موجود میزبان آن را اداره کند. سرور کامل و `server/missionControl/worker.js` را هم‌زمان با دو writer مستقل اجرا نکنید. در این محیط، process tool سرویس را نگه می‌دارد؛ تضمین reboot/redeploy production ایجاد نمی‌کند.

وضعیت یکپارچهٔ بدون هزینهٔ مدل:

```sh
curl --fail http://127.0.0.1:8787/api/ai/readiness
```

`localhost` بالا فقط بررسی در ترمینال همان میزبان است؛ frontend از مسیر نسبی `/api/ai/readiness` استفاده می‌کند. endpoint عمومی است ولی فقط وضعیت‌ها، نام تنظیمات و booleanهای سلامت را می‌دهد؛ نه secret، owner، مسیر فایل یا محتوای workload. ناهماهنگی پروفایل، scheduler متوقف یا خرابی storage پاسخ ۵۰۳ می‌دهد. در حالت سالم `localReady=true`، و هم‌زمان `productionVerified=false` و `liveProvidersVerified=false` است. `frontendBuildVerified` در endpoint عمداً false است؛ این handler بدون بررسی artifact ادعای بیلد نمی‌کند. بیلد انجام‌شده در گزارش عملیاتی جدا ثبت شده است.

در entry کامل مسیر `/` frontend است و `/api/health` heartbeat عمومی؛ `/healthz` متعلق به entry مستقل قدیمی است و دیگر مبنای بررسی این process نیست.

## بیلد در محیط محدود به ۴GB

بیلد معمول ابتدا با محدودیت حافظه متوقف شد؛ کاهش سادهٔ heap نیز کافی نبود. pipeline یکسان، با محدودکردن هم‌زمانی esbuild و arenaهای allocator، بدون خاموش‌کردن minify یا حذف قابلیت‌ها موفق شد:

```sh
. ./ci/farm-rollout.env.sh &&
node scripts/verify-farm-rollout.mjs &&
GOMAXPROCS=1 MALLOC_ARENA_MAX=2 NODE_OPTIONS='--max-old-space-size=2700 --max-semi-space-size=4' ./node_modules/.bin/vite build &&
node scripts/check-first-paint.mjs &&
node scripts/gen-landing.mjs
```

همان gateهای rollout عمومی Farm و owner-canary باقی ماندند. صرف build مجوز اجرای مالی ایجاد نکرد.

## شواهد همین اجرا

- **۵۱/۵۱ بررسی doctor محلی**، شامل بازکردن آزمایشی storage در process تازه؛
- **۳۷۶/۳۷۶ تست منتخب Node** روی درخت فعلی، شامل ۱۶ تست جدید پیکربندی/مرز مدل/خطاهای readiness؛ این کل suite مخزن نیست؛
- **۳۰/۳۰ تست Vitest** در سه فایل Mission Control، کنترل حافظه و bounded-wallet؛
- probe سیم‌کشی provider با پاسخ‌های کنترل‌شده: **۲۷/۲۷**؛ نه تماس واقعی provider؛
- build، first-paint و تولید landing: موفق با فرمان کم‌هم‌زمانی بالا؛
- بررسی HTTP واقعی سرور کامل: `/`، `/api/health`، `/api/ai/readiness`، providers، constitution و capabilities همگی ۲۰۰؛
- API مستقل Brain و وضعیت حافظه ۲۰۰؛ حافظه برای هویت آزمایشی جدید `enabled=false` و `revision=0`؛
- understand، جست‌وجوی دانش و پاسخ قطعی کوتاه چت ۲۰۰؛ پاسخ چت `executed=false` و `broadcasts=false`؛
- scheduler، دوام task store و دوام Brain memory در process کامل تأیید شدند؛
- گزارش قبلی restart و بازیابی experiment/ترجیح مربوط به entry مستقل در `FBT-LOCAL-CONFIGURATION-FA.md` نگه داشته شده است؛ آزمون restart سرور کامل جداگانه در این مرحله ادعا نمی‌شود.

گزارش‌های بدون secret در `.scratch/ai-intent-configuration/`: `doctor.json`، `runtime.json`، `regression-final.log`، `vitest.log`، `provider-wiring.log` و `build-serial.log`. این فایل‌ها artifact موقت‌اند، نه دادهٔ موردنیاز Git.

**هیچ commit/push/deploy روی Freestyle، inference پولی، معامله، مجوز مالی جدید یا امضای واقعی انجام نشده است.** برای پذیرش production هنوز credential مجاز و بررسی کیفیت مدل، دادهٔ مستقل زنده، شواهد واقعی Intent، تست volume و backup روی میزبان و بررسی مالیِ جداگانه و صریحاً مجاز لازم است.
