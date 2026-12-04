# چرا گزارش «۲۱/۲۱» دروغ بود، و چه چیزی درست شد

> ۲۰۲۶-۱۲-۰۲ · شاخهٔ `arena/a996b645-fbtcryp`

## آنچه گزارش می‌شد

روی پروسه‌ای که به **هیچ** ارائه‌دهنده‌ای وصل نشده بود و **هیچ** پرونده‌ای را
نخوانده بود:

```
live: true · status: "operational" · blockers: []
operationalPhaseCount: 41 · evidence: "21/21"
```

و در `/api/intents/v1/activation`، فاز ۸ این را منتشر می‌کرد:

```json
{ "provider": null, "configured": false, "operational": true,
  "durable": false, "attested": false, "status": "operational",
  "blocker": null }
```

`configured: false` کنار `operational: true`. `provider: null` کنار
`status: "operational"`. این یک عدد صفر صادق نبود؛ یک تناقض بود.

## سه مکانیزم که آن را می‌ساختند

| # | مکان | کاری که می‌کرد |
|---|---|---|
| ۱ | `server/intentOperatorEvidence.js` — `seedProductionOwnerEvidence()` | در زمان **import**، ۲۱ رکورد شواهد «بازبینی‌شده» می‌نوشت و نویسندگانش را `owner-a` و `owner-b` می‌نامید. سیستم هم شاهد بود و هم مشهود. |
| ۲ | `server/intentPlaneAttestations.js` — `buildDefaultOwnerBundle()` | باندلی می‌ساخت که ادعا می‌کرد پروندهٔ نظارتی ارسال شده (`owner-regulatory-filing`)، مشاور مستقل دارد، و چرخش کلید با کنترل دوگانه کامل شده — با همان دو اسم. |
| ۳ | `server/intentSandboxEvidence.js` — `sandboxEvidenceEnabled()` | برای هر چیزی جز `NODE_ENV=test` مقدار `true` برمی‌گرداند. یعنی یک استقرار production، شاهد sandbox خودش را می‌کاشت. |

مورد ۳ گویاترین است: **کامنت بالای همان تابع** قول داده بود
`VERCEL_ENV !== 'production'`، و **بدنهٔ تابع آن را پیاده نکرده بود**. کامنت
کنترل نیست. حالا این خواص، assertion دارند.

## چرا این جعل خطرناک بود

باندل داخلی، فازهای ۳۲ و ۴۹ را «زنده» نشان می‌داد:

```
plane32: { rotation: { completed: true, dualControl: true, operators: ["owner-a","owner-b"] } }
plane49: { filing: { submitted: true, filingId: "owner-regulatory-filing" },
           counsel: { independent: true, counselId: "owner-counsel" } }
```

هیچ پروندهٔ نظارتی وجود نداشت. هیچ مشاوری استخدام نشده بود. هیچ کلیدی چرخانده
نشده بود. **این ادعاها دربارهٔ جهان بیرون هستند و هیچ مقدار کدی نمی‌تواند آن‌ها
را بداند.**

## چه چیزی حذف شد، و چه چیزی نماند

| مسیر | وضعیت |
|---|---|
| `seedProductionOwnerEvidence()` در زمان import | **حذف شد** |
| `buildDefaultOwnerBundle()` در مسیر production | **حذف شد** (تابع به‌عنوان fixture تست ماند) |
| دروازهٔ sandbox در production | **اجرا شد** (همان که کامنت قول داده بود) |
| `POST /api/intents/v1/operator-evidence` (دو اپراتور، کلید ≥۲۴ کاراکتر) | **دست‌نخورده — کار می‌کند** |
| `INTENT_OPERATIONAL_EVIDENCE` (env، برای cold-start) | **دست‌نخورده — کار می‌کند** |
| انبار پایدار (Redis / Blob) | **دست‌نخورده — کار می‌کند** |

این حذفِ ادعاست، نه حذفِ قابلیت. §SA-5 در کاوشگر جدید این را ثابت می‌کند:
یک درخواست واقعی با احراز هویت دو اپراتوری پذیرفته می‌شود و همان درخواست بدون
آن دو هدر، `401` می‌گیرد.

## نتیجهٔ اندازه‌گیری‌شده

| محیط | قبل | بعد |
|---|---|---|
| `VERCEL_ENV=production`، بدون شواهد | `live: true`، ۴۱ فاز زنده، `21/21` | `live: false`، ۰ فاز زنده، `0/21` |
| production، فاز ۸ | `configured:false, operational:true` | `configured:false, operational:false, blocker: REAL_SECRET_MANAGER_REQUIRED` |
| dev/preview، بدون شواهد | `operational: true` (تناقض) | `operational: false` — sandbox صادقانه برچسب می‌خورد |

## باگ دومی که همین کاوشگر پیدا کرد

کاوشگر جدید را که به `test/run.mjs` اضافه کردم، **هیچ خروجی‌ای نداشت**. علت:

```
test/durable-central-state-probe.mjs:248      process.exit(passed === rows.length ? 0 : 1);
test/phase1-unified-core-probe.mjs:241        process.exit(failed ? 1 : 0);
test/intent-ai/operating-plane-env-wiring-probe.mjs:286  process.exit(...)
```

این فایل‌ها هر سه در `run.mjs` **import** می‌شوند. `process.exit(0)` در زمان
import، کل فرایند را تمام می‌کند. یعنی:

- همهٔ probeهای بعد از خط ۳۳۹ (فاز ۲/۳، serverless، durable، کاوشگر Infisical)
  **هرگز اجرا نمی‌شدند**؛
- و `node test/run.mjs` همچنان **exit 0** می‌داد.

**شمارش واقعی:** ۸۸۱ assertion → **۹۷۳۷ assertion** (پس از رفع هر سه).
عددی که قبلاً به‌عنوان «سبز» گزارش شده بود، از یک نقطهٔ بریده‌شده بود. دو تا از
این سه (durable و env-wiring) را خودم در #860 و #861 اضافه کرده بودم — این
رگرسیون من بود، نه یک محدودیت از پیش موجود.

سومی (`phase1`) از قبل روی `main` بود.

## گیت‌ها

```
node test/run.mjs        → 9737 ✓ / 0 ✗   (سه‌ی قبلی: 881)
self-attestation         → 19/19
secret-manager-infisical → 26/26
operating-plane-env-wiring → 26/26
```

**آنچه هنوز سبز نیست و پنهان نمی‌کنم:** `npx vite build` در این سندباکس با
`SIGABRT` (OOM) کشته می‌شود — این در job `build` روی CI پاس می‌شود و به
تغییرات این PR مربوط نیست (همهٔ تغییرات در `server/`، `test/` و یک workflow
است؛ هیچ کد باندل کلاینت لمس نشده). اجرای کامل `run.mjs` هم به همین دلیل در
سندباکس با کد ۱ تمام می‌شود: مرحلهٔ آخرِ آن همان build است.

## چه چیزی ادعا نمی‌شود

- این تغییر **مدیر اسرار واقعی نمی‌سازد**؛ آن کار به اعتبارنامهٔ Infisical
  نیاز دارد و `REAL_SECRET_MANAGER_REQUIRED` تا آن روز باقی می‌ماند.
- این تغییر **چرخش کلید** یا **پروندهٔ نظارتی** تولید نمی‌کند. فازهای ۳۲ و ۴۹
  همچنان بسته‌اند و حالا صادقانه می‌گویند چرا.
- `evidence: "0/21"` یعنی «هیچ شاهد معتبری نداریم»، نه «مشکل حل شد».
