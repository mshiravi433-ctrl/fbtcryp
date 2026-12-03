# چه چیزهایی باقی مانده — فهرست کامل

**تاریخ:** ۳ دسامبر ۲۰۲۶
**منبع:** وضعیت زندهٔ سیستم (`/api/intents/v1/activation`)، ماتریس تولید، و کاوشگرهای خودِ مخزن — نه حافظه.

---

## خلاصهٔ یک‌خطی

کارِ **فازهای ۰ تا ۳** تمام شده و ادغام شده. آنچه باقی است دو دستهٔ کاملاً متفاوت است و اشتباه‌گرفتن‌شان خطرناک است:

| دسته | تعداد | کسی که باید انجام دهد |
|---|---|---|
| **الف) کار کد** که هیچ مانع بیرونی ندارد | **۳ مورد** | من / برنامه‌نویس |
| **ب) وابستگی بیرونی** — ارائه‌دهنده، مجوز، اپراتور، توکن | **~۸۰ مورد** | شما / شریک / اپراتور |

هیچ‌کدام از موارد (ب) با کد درست نمی‌شوند. ادعای خلافش همان چیزی است که این پروژه در چند نوبت اصلاح کرده است.

---

## الف — کار کدِ باقی‌مانده (بدون مانع بیرونی) — **انجام شد**

هر سه موردِ زیر کد شد و کاوشگر دارد. آنچه تغییر نکرد، **حدِ صداقت** است: بدون `UPSTASH_REDIS_REST_URL/TOKEN` هیچ‌کدام از این دو مورد «همه‌instancé» نمی‌شود و کد دقیقاً همین را می‌گوید — نه بیشتر.

| # | مورد | کاوشگر | وضعیت بدون Upstash |
|---|---|---|---|
| ۱ | ضدتکرار بین instanceها | `test/durable-central-state-probe.mjs` §D-2 | `durable:false, lease:'NO_ATOMIC_BACKEND'` — صادق، نه پنهان |
| ۲ | کش سلامت مشترک | `test/durable-central-state-probe.mjs` §D-3 | `scope:'per-instance'` + `caveat` در `/api/system/modules` |
| ۳ | شکستن i18n با هر کلید جدید | `test/i18n-coverage-sync-probe.mjs` (۱۴/۱۴) | خودترمیم: `node scripts/sync-coverage.mjs` |

**مهم:** موردهای ۱ و ۲ **کد شده‌اند ولی تا توکن Upstash ندهید اثر کامل ندارند.** کدی که بدون توکن ادعای اتمیک کند، دروغ است؛ این نسخه ادعا نمی‌کند و دلیلش را نام می‌برد.

### ۱. ضدتکرار بین instanceها — **انجام شد**
`createAction` حالا روی یک lease اتمی `SET NX` در Redis کار می‌کند (طول عمر ۹۰ ثانیه، فقط پنجرهٔ ساخت — نه عمر اکشن). سه حالت از هم تفکیک شده‌اند تا پیام به کاربر درست باشد:

- `acquired` → ساخته شد
- `held` → **درخواست تکراری است**؛ اکشن دوم ساخته نمی‌شود و `pipeline.js` همین را به کاربر می‌گوید (کارت تأیید تکراری باز نمی‌شود)
- `unavailable` → بک‌اند در دسترس نیست؛ سفارش جلو می‌رود ولی `durable:false` گزارش می‌شود

یک باگ واقعی هم پیدا و رفع شد: `upstashSetIfAbsent` قبلاً «قفل دست دیگری است» و «Redis قطع است» را هر دو `false` برمی‌گرداند. برای شمارش، یکی است؛ برای **گفتن به کاربر**، دو پیام متضاد. به همین دلیل `upstashTrySetIfAbsent` اضافه شد. سایر فراخوانی‌های موجود دست نخوردند.

### ۲. کش سلامت مشترک — **انجام شد**
`healthCache` حالا اول Redis را می‌خواند و بعد upstream را صدا می‌زند. دو instance در یک پنجرهٔ ۳۰ ثانیه‌ای **یک جواب** می‌دهند و upstream یک بار صدا زده می‌شود (کاوشگر همین را می‌شمارد: `hits` قبل و بعد برابر). `/api/system/modules` فیلد `healthCache` را اضافه کرده که می‌گوید کش «همه‌instancé» است یا «per-instance».

**تعمیرنشده و عامدانه:** `errorLedger` هنوز درون‌حافظه‌ای است. تفاوتش با `healthCache` این است که ledger یک **مشاهدهٔ محلی** است، نه یک حقیقت مشترک؛ اشتراکش نیاز به شمارنده‌های Redis و سیاست پنجره دارد و در این نوبت ادعا نمی‌شود.

### ۳. شکستن i18n با هر کلید جدید — **انجام شد**
`coverage.json` دیگر دستی درست نمی‌شود:
- `scripts/sync-coverage.mjs` فقط همان یک فایل را بازمی‌نویسد (ادعا شده در کاوشگر: دقیقاً یک `writeFileSync`، فقط به `coveragePath`).
- `--check` با `exit 1` در CI اجرا می‌شود، پس drift نمی‌تواند merge شود.
- `gen-locales.mjs` برای **افزودن ترجمهٔ واقعی** لازم است؛ برای اصلاح یک عدد، ابزار غلط بود — ۱۱ فایل را بازنویسی می‌کرد تا یک مخرج را درست کند.

---

## الف (تاریخی) — متن اصلی

### ۱. ضدتکرار بین instanceها کار نمی‌کند
`byRequestId` یک `Map` درون‌حافظه‌ای است. دو درخواست یکسان که هم‌زمان به دو lambda مختلف برسند، **هر دو پیش می‌روند**. روی Vercel استقرار می‌گیرید، پس این واقعی است.

**تعمیر:** `upstashSetIfAbsent` از قبل در `server/blobCache.js` هست (lease اتمی). باید در `createAction` استفاده شود.
**اندازه:** کوچک — یک مسیر کد، یک کاوشگر.
**پیش‌نیاز:** `UPSTASH_REDIS_REST_URL/TOKEN` (بدون آن نمی‌توان اتمی بود).

### ۲. کش سلامت capability به‌ازای instance است
`healthCache` و `errorLedger` در `server/central/capabilities.js`. ماژولی که روی یک lambda خطا داده، روی دیگری **سالم** گزارش می‌شود. `/api/system/health` این را زیر `volatile` می‌گوید، ولی تعمیر نشده.

**تعمیر:** همان لایهٔ ذخیره‌سازی مشترک.
**اندازه:** کوچک.
**نکته:** اگر تصمیم بگیرید این را تعمیر **نکنید**، باید در `volatile` بماند — که هست.

### ۳. یک تست i18n با هر کلید جدید می‌شکند
`test/signals-copy-trade-flow-probe.mjs` عدد کلیدهای `en.json` را با `coverage.json` مقایسه می‌کند. هر کلید ترجمهٔ جدیدی که اضافه شود، این تست را می‌شکند تا `node scripts/gen-locales.mjs` اجرا شود.

**تعمیر:** یا خودکار کردن این مرحله، یا تبدیل تست به «مجموعهٔ بستهٔ کلیدها» به‌جای عدد.
**اندازه:** خیلی کوچک. **این را باید انجام دهم** — سه بار در این جلسه به آن برخوردم.

---

## ب — وابستگی‌های بیرونی

### ب.۱ — تنها مانع *الزامی* کل سیستم (فاز ۸)

```
REAL_SECRET_MANAGER_REQUIRED
phase: 8 (production-activation)
operational: partial
```

`secretManager: { provider: null, configured: false, operational: false, durable: false, attested: false }`

یعنی: هیچ Secret Manager/KMS واقعیِ تأییدشده‌ای وصل نیست. تا این نباشد، **ادعاهای محرمانگی (confidential) در دسترس نیستند**.

- **کاری که از شما لازم است:** یک KMS/Secret Manager (AWS KMS، GCP KMS، Vault...) و توکنش.
- **کاری که از من لازم است:** اتصالش، و یک کاوشگر که «attested» را واقعاً بسنجد نه اینکه فرض کند.

**این تنها موردی است که `conditional: false` دارد — یعنی واقعاً جلوی چیزی را می‌گیرد.**

### ب.۲ — فاز ۱۰: ۷۱ مانع عملیاتی

همه `conditional` هستند، ولی همه واقعی‌اند. مهم‌ترین‌ها:

| مانع | چه می‌خواهد |
|---|---|
| `APPROVED_EXTERNAL_REGISTRY_REQUIRED` | رجیستری تأییدشدهٔ agentهای بیرونی |
| `CERTIFICATE_AUTHORITY_NOT_CONFIGURED` | CA برای هویت agent |
| `SANDBOX_OPERATOR_NOT_CONFIGURED` | اپراتور sandbox |
| `SMART_WALLET_SESSION_PROVIDER_NOT_ACTIVATED` | ارائه‌دهندهٔ session کیف پول هوشمند |
| `SIGNER_RUNTIME_REQUIRED` | runtime امضاکننده |
| `POLICY_CONTRACT_REQUIRED` | قرارداد policy روی زنجیره |
| `DURABLE_IMMUTABLE_AUDIT_REQUIRED` | ممیزی تغییرناپذیر |
| `INDEPENDENT_SECURITY_REVIEW_REQUIRED` | بازبینی امنیتی مستقل |
| `COMPLIANCE_REVIEW_REQUIRED` · `PRIVACY_REVIEW_REQUIRED` | بررسی حقوقی/انطباق |
| `BACKUP_DRILL_REQUIRED` · `ROLLBACK_DRILL_REQUIRED` · `INCIDENT_DRILL_REQUIRED` | تمرین‌های واقعی بازیابی |
| `BOND_NOT_DECLARED` · `REGULATORY_FILING_MISSING` | اوراق تضمین و ثبت مقرراتی |

این‌ها **کار سازمانی‌اند، نه کد**. هیچ برنامه‌نویسی نمی‌تواند «بازبینی امنیتی مستقل» را بنویسد.

### ب.۳ — فاز ۹: bridge فقط quote دارد

```
BRIDGE_EXECUTION_NOT_WIRED (conditional)
"Bridge has quote support only; execution is intentionally unavailable
 until a reviewed adapter exists."
```

این **باگ نیست — تصمیم درست است.** آداپتر پل:
```js
prepare: → unsignedTx, signer: 'user-wallet'
execute: → { ok: false, error: 'UNSIGNED_EXECUTION_ATTEMPT',
             detail: 'broadcast is performed by the user wallet' }
```
کیف پول کاربر اجرا می‌کند. تا آداپتر بازبینی‌شده نباشد، همین باید بماند.

### ب.۴ — ۱۱ ردیف غیر-LIVE در ماتریس تولید (از مجموع ۲۶)

| ردیف | وضعیت | مانع |
|---|---|---|
| Payments | UNAVAILABLE | PROVIDER_REQUIRED |
| Options | UNAVAILABLE | PROVIDER_REQUIRED |
| Structured Products | UNAVAILABLE | PROVIDER_REQUIRED |
| Credit | UNAVAILABLE | PROVIDER_REQUIRED |
| Invoice Finance | UNAVAILABLE | PROVIDER_REQUIRED |
| Tokenization Factory | UNAVAILABLE | PROVIDER_REQUIRED |
| RWA Marketplace | PARTIAL | PROVIDER_REQUIRED (فقط فید Ostium) |
| Business Finance | UI_ONLY | PROVIDER_REQUIRED (تسویه) |
| Developer Platform | MISSING | — |
| Fiat / FX | PARTIAL | — |
| Accounting | PARTIAL | — |

**نکته:** برنامه حالا این ردیف‌ها را **اعلام می‌کند** (`productionGaps.js` + `GET /api/system/capabilities`)، ولی نمی‌سازد. تفاوت را باید صریح نگه داشت.

### ب.۵ — شش تست AI که از قبل شکسته‌اند

```
679 tests / 673 pass / 6 fail
```

| تست |
|---|
| `routedChat skips an excluded provider and attributes the answer to the next one` |
| `P4 · both network readers go through the retrying helper` |
| `B4–B7 · retry-notice family` |

این‌ها **از قبل از همهٔ کارهای این جلسه** شکسته بودند و در CI به‌صورت فهرست نام‌دار مجاز شده‌اند (نه با شمارش، تا شکست تازه پنهان نشود). تعمیرشان کردنی است ولی هیچ‌کدام در مسیر پول نیست.

---

## آنچه باقی **نیست**

برای جلوگیری از سردرگمی:

- ✅ فاز ۰ (CORS + بودجهٔ نرخ) — تمام
- ✅ فاز ۱ (Unified Core، گیت اسلات، رجیستری) — تمام، ۴۶/۴۶
- ✅ فاز ۲ (Brain 2.0) — تمام، ۴۰/۴۰
- ✅ فاز ۳ نیمهٔ اول (دقت سود و زیان، ۵ نقص) — تمام، ۴۴/۴۴
- ✅ فاز ۳ نیمهٔ دوم (رساندن هشدارها به صفحه + اعلام شکاف‌ها) — تمام، ۲۱/۲۱ + ۱۶/۱۶
- ✅ سازگاری Vercel (هفت باگ) — تمام، ۱۶/۱۶
- ✅ CI (۴ بررسی، ۱۱ کاوشگر) — سبز

**۲۱/۲۱ مدرک فعال‌سازی ثبت شده و `launchAllowed: true`.** آن سند قدیمی `DARK-PHASES-AND-NEXT-STEP.md` که می‌گفت «۲۰۶ فاز، ۰ live» **منقضی شده** — وضعیت جاری در `/api/intents/v1/activation` است، نه در آن سند.

---

## اگر بخواهید ادامه دهم، ترتیب پیشنهادی

۱. **مورد الف/۳** (تست i18n) — ۱۰ دقیقه، و سه بار وقت من را گرفته.
۲. **مورد الف/۱ و ۲** (ضدتکرار + کش سلامت) — نیاز به Upstash دارد، ولی کدش را می‌توانم بنویسم و بدون توکن هم به‌صورت «غیرفعال و اعلام‌شده» بماند.
۳. **ب.۱** (Secret Manager) — **این نیاز به تصمیم شما دارد**: کدام ارائه‌دهنده؟
۴. بقیهٔ (ب) — بدون شما جلو نمی‌رود.
