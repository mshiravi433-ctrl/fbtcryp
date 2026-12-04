# گزارش دروغ ۱۶۵ فاز — و چه چیزی جایگزینش شد

**تاریخ:** ۲۰۲۶-۱۲-۰۴
**merge:** `ab1f4dd0` (PR #867)
**دیپلوی:** `dpl_4YNhEQvQMHRVHFxHTpX57zEzUZ9f` — READY / PROMOTED روی `fbtswap.ir`

---

## ۱. مشکلی که پیدا شد

شما همان `/activation` را فرستادید. در **یک پاسخ JSON** این سه چیز با هم بودند:

```json
"live": false,
"evidence": "0/21",
"operationalPhaseCount": 165
```

این سه عدد نمی‌توانند هم‌زمان درست باشند. `live: false` می‌گوید «عملیاتی نیست»، `evidence: "0/21"` می‌گوید «هیچ شاهدی نداریم»، و `operationalPhaseCount: 165` می‌گفت «۱۶۵ فاز عملیاتی است».

بیشترِ آن پاسخ، فازهای ۵۱ تا ۲۰۸ را این‌طور نشان می‌داد:

```json
{ "configuration": "verified", "operational": true, "ready": true,
  "live": true, "dataStatus": "live", "blockers": [] }
```

---

## ۲. علت ریشه‌ای

تابع `productArcStatus()` برای هر فاز سه سؤال از **فایل‌سیستم** می‌پرسید:

1. آیا فایل‌های منبعِ فاز روی دیسک وجود دارند؟
2. آیا فایل probe وجود دارد و بیشتر از ۲۰۰ بایت است؟
3. آیا `src/lib/intent-ai/index.js` صحت نحوی (parse) دارد و چیزی export می‌کند؟

اگر هر سه بله بود، فاز `verified` و `live` منتشر می‌شد.

**هیچ‌چیز اجرا نمی‌شد.**

این سه سؤال دربارهٔ یک **checkout** هستند، نه دربارهٔ یک **deployment**. وجود کد روی دیسک شاهدِ نوشته‌شدن کد است — نه شاهدِ این‌که کیف پولی چیزی امضا کرده، نه این‌که broker ی سفارشی را پر کرده، نه این‌که یک RPC پاسخ داده.

بنابراین «۱۶۵ فاز عملیاتی» در واقع یعنی «۱۶۵ فایل روی دیسک هست». و این عدد در کنار `evidence: "0/21"` منتشر می‌شد.

---

## ۳. بدترین بخش: تست‌های خودِ ریپو همین را الزام می‌کردند

```js
// test/intent-ai/real-plane-facts.test.mjs — قبل
assert.ok(liveArcs.length > 100,
  'expected the pure-logic arcs to be live');
```

```js
// test/intent-ai/phase-cpu-report-contract.test.mjs — قبل
assert.ok(after.operationalPhaseCount > before.operationalPhaseCount,
  'the refreshed report must know about more live phases than the cold one');
```

تستِ دوم می‌گفت: بعد از اجرای probe باید `operationalPhaseCount` **بیشتر** شود.

یعنی تست، کد را مجبور می‌کرد برای سبز شدن دروغ بگوید. هر تستی که «سبزی» را از پیش الزام می‌کند، به کد یاد می‌دهد واقعیت را جعل کند.

هر دو تست بازنویسی شدند.

---

## ۴. راه‌حل: اجرا، نه ادعا

### ماژول جدید: `server/intentPhaseExecutionProbe.js`

هر probe فاز به‌عنوان **child process** اجرا می‌شود:

- **exit code** رأی است — نه یک مقدار بازگشتی که probe می‌تواند جعل کند
- **مدت اجرا** ثبت می‌شود
- **شواهد** با سن و نویسنده در store مشترک نوشته می‌شود (پس بین instance ها زنده می‌ماند)
- **TTL شش ساعت** — شواهد دیروز به سؤال امروز جواب نمی‌دهد

چرا child process: یک probe که `process.exit(1)` صدا بزند یا در top-level await خطا بدهد، نمی‌تواند سرور را با خودش ببرد.

### `productArcStatus()` حالا فقط از شواهد اجرا می‌خواند

| وضعیت واقعی | `configuration` | `live` | `blockers` |
|---|---|---|---|
| هیچ شواهدی نیست | `unmeasured` | `false` | `EXECUTION_PROBE_NOT_RUN` |
| اجرا شد، **رد شد** | `failing` | `false` | کد دلیل خودش (مثلاً `PROBE_EXIT_1`) |
| اجرا شد، **قبول شد** | `exercised` | `false` | `PROVIDER_CONFIRMATION_MISSING` |

### چرا `exercised` هنوز `live` نیست

دو حرف متفاوت است:

- **«منطق این فاز اینجا اجرا شد و قبول شد»** ← `exercised`
- **«provider بیرونی واقعاً جواب داد»** ← `live`

`live` باریک‌ترین و پرهزینه‌ترین ادعاست. کسی که آن را می‌خواند ممکن است بر اساسش پول جابه‌جا کند. پس فقط وقتی گفته می‌شود که شاهدی برای خودِ provider وجود داشته باشد.

`exercisedPhaseCount` کنار `operationalPhaseCount` منتشر می‌شود تا این دو هرگز قابل اشتباه گرفتن نباشند.

---

## ۵. تنها راه بیرون آمدن از `unmeasured`

مسیر جدید، با `CRON_SECRET` محافظت‌شده:

```
GET /api/intents/v1/phase-probe
GET /api/intents/v1/phase-probe?phase=51
```

warm-up بوت دیگر **هیچ نتیجه‌ای نمی‌سازد** — فقط شواهد موجود را می‌خواند. یعنی یک instance سرد صادقانه می‌گوید «اندازه‌گیری نشده» تا وقتی که یک اجرای واقعی شواهد را بنویسد.

---

## ۶. تأیید E2E روی سرور واقعی

| بررسی | نتیجه |
|---|---|
| بدون کلید | `401 CRON_SECRET_REQUIRED` |
| `?phase=51` | `200` — ۱ از ۱ قبول، مدت واقعی ۱۲۴ms |
| `/activation` → `live` | `false` |
| `/activation` → `evidence` | `0/21` |
| **`/activation` → `operationalPhaseCount`** | **`0`** (قبلاً `165`) |
| `exercisedPhaseCount` | `1` (همان یکی که واقعاً اجرا کردم) |
| فازهای بالای ۵۰ با `live: true` | `0` |
| `operationalPhaseCount` == تعداد ردیف‌های live | **true** |

آن تناقض دیگر ساختاراً ممکن نیست: شمارش اصلی حالا از همان ردیف‌هایی محاسبه می‌شود که منتشر می‌شوند، پس نمی‌تواند از آن‌ها بزرگ‌تر باشد.

---

## ۷. تست

- تست جدید `test/intent-ai/phase-execution-evidence-probe.mjs` — هفت ناوردا
- **mutation test:** باگ را عمداً برگرداندم و تست **شکست** — پس تست نگهبان است، نه تزئین
- Suite کامل: **۹٬۷۵۲ ✓ / ۰ ✗**
  - تنها شکست، `vite build` با خطای OOM است که مخصوص این سندباکس است و در CI سبز است
- CI: هر چهار چک سبز (build ۹m۳۱s, phase probes, brain suite, syntax)

---

## ۸. وضعیت Infisical

شما ست کردید. تأیید شد:

| متغیر | روی production |
|---|---|
| `INFISICAL_CLIENT_ID` | ✅ |
| `INFISICAL_CLIENT_SECRET` | ✅ |
| `INFISICAL_PROJECT_ID` | ✅ |
| `INFISICAL_ENVIRONMENT` | ✅ (`prod`) |

دیپلوی `dpl_ETpfC2A3VFNBbEj8hkNjcji4rF5q` (۰۳:۲۵) اولین دیپلویی است که این چهار متغیر را دارد. و `dpl_4YNhEQvQMHRVHFxHTpX57zEzUZ9f` هر دو را دارد: Infisical **و** گزارش صادق.

### قدم بعدی

مسیر probe را یک بار صدا بزنید تا مشارکت واقعی اندازه‌گیری شود:

```bash
curl -s "https://fbtswap.ir/api/intents/v1/secret-manager/probe?key=$CRON_SECRET"
```

نتیجهٔ مورد انتظار اگر همه‌چیز درست چیده شده باشد:

```json
{ "configured": true, "measured": true, "ok": true,
  "durable": true, "attested": true, "canaryRead": true }
```

بعد از آن، `phase8.secretManager` در `/activation` باید `operational: true` شود — و این بار **واقعاً** اندازه‌گیری شده باشد، نه بر اساس وجود فایل.

> اگر `ok: false` با `INFISICAL_AUTH_FAILED` برگشت: یعنی `CLIENT_ID` / `CLIENT_SECRET` معتبر نیستند یا Identity `fbt-deploy` دسترسی Read روی environment `prod` را ندارد.
>
> اگر `ok: false` با کد دیگری برگشت: یعنی احراز هویت Infisical موفق بود ولی خواندن `FBT_SECRET_MANAGER_CANARY` شکست خورد — احتمالاً آن secret در پروژه ساخته نشده، یا نامش فرق دارد.

---

## ۹. آنچه همچنان مسدود می‌ماند

این‌ها با Infisical **باز نمی‌شوند** — نه به این PR مربوطند نه به آن:

| فاز | مانع | چه چیزی لازم است |
|---|---|---|
| **۳۲** | `SECRET_MANAGER_NOT_VERIFIED` | چرخش واقعی کلید — نه فقط خواندن. یک رویداد rotation باید ثبت شود. |
| **۴۹** | `REGULATORY_FILING_MISSING` | یک ثبت/فایل واقعی در مرجع نظارتی. این یک کار حقوقی است، نه مهندسی. |

هیچ‌کدام از این دو را نمی‌توان با کد «سبز» کرد و نباید کرد.

---

## ۱۰. جمع‌بندی در یک جمله

قبلاً سیستم می‌گفت «۱۶۵ قابلیت کار می‌کند» چون فایل‌هایشان موجود بودند؛ حالا می‌گوید «۱۶۵ قابلیت اندازه‌گیری نشده‌اند» تا وقتی که واقعاً اجرا شوند — و آن‌وقت هم فقط می‌گوید «اجرا شد و قبول شد»، نه بیشتر.
