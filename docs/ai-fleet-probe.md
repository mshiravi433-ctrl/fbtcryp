# آیا کلید زنده است؟ — پروبِ ناوگان (fleet probe)

## مسئله‌ای که این فایل حل می‌کند

`/api/ai/status` این را منتشر می‌کرد:

```json
"fleet": { "configured": 3, "healthy": 0, "failing": 0, "untested": 3,
           "servingFrom": ["internal-rules"] }
```

`healthy` فقط با **یک استنتاجِ واقعی** نوشته می‌شود. یک نمونهٔ تازه هیچ درخواستی سرو نکرده، پس صفر را گزارش می‌کند — و این خط، عیناً همان خطی است که یک استقرار با سه کلیدِ مرده چاپ می‌کند. سه دنیای متفاوت یک جمله می‌دهند:

| دنیا | `healthy` | واقعیت |
|---|---|---|
| سه کلید مرده | ۰ | خرابیِ واقعی |
| سه کلیدِ سالم، هیچ‌کس نپرسیده | ۰ | **نمی‌دانیم** |
| ناوگانی که همین حالا جواب داده | ۱+ | کار می‌کند |

پنلِ خودمان `۰ سالم` را به‌عنوان *مقدار* رندر می‌کرد؛ یعنی خودِ UI می‌گفت AI خوابیده است.

## پروب چه می‌کند

خوانش‌های **رایگان و نیازمندِ احراز**، بدونِ هیچ استنتاجی:

| صندلی | مسیر | هزینه |
|---|---|---|
| openrouter / openrouterfree | `GET https://openrouter.ai/api/v1/key` | صفر توکن |
| groq | `GET https://api.groq.com/openai/v1/models` | صفر توکن |
| kilo / kilofree | `GET https://api.kilo.ai/api/v1/models` | صفر توکن |
| gemini | `GET …/v1beta/models?key=` | صفر توکن |
| deepseek / mistral / openai / xai / anthropic | `GET …/models` با Bearer | صفر توکن |
| **workersai** | — | **هیچ بررسیِ ارزانی وجود ندارد** |

دربارهٔ Workers AI: توکن‌های account-scoped، `/user/tokens/verify` را رد می‌کنند در حالی که مدل‌ها را صدا می‌زنند. پس `NO_PROBE` با `reason` گزارش می‌شود، هرگز حدس.

### حالت‌ها

```
AUTHORIZED | UNAUTHORIZED | UNREACHABLE | RATE_LIMITED | PROVIDER_DOWN
NO_PROBE_ENDPOINT | NO_KEY | NO_PROBE | UNCLASSIFIED
```

- `404` → `NO_PROBE_ENDPOINT` (قراردادِ مسیر غلط است، نه کلید).
- `429` → `RATE_LIMITED`؛ `5xx` → `PROVIDER_DOWN`؛ خطای شبکه → `UNREACHABLE`.
- هر چیزِ دیگر → `UNCLASSIFIED` (گرد به «سالم» نمی‌شود).

## چرا `AUTHORIZED` یعنی «AI کار می‌کند» نیست

پذیرفته‌شدنِ کلید، **احراز هویت و مسیرِ شبکه** را اثبات می‌کند؛ نه اینکه مدلی پاسخ می‌دهد. پروب:

- هرگز حافظهٔ سلامتِ gateway را نمی‌نویسد (آن حافظه فقط با استنتاج نوشته می‌شود)؛
- در خوانش صریح می‌گوید: «کلید پذیرفته شد، هیچ استنتاجی اثبات نشده».

## وضعیتِ ناوگان (`fleet.state`)

```
serving        — مدلی پاسخ داده (healthy > 0)
degraded       — مدلی صدا زده و رد شده
keys-accepted  — کلیدها پذیرفته شده‌اند؛ استنتاج اثبات‌نشده
keys-refused   — پروب رسید و هیچ کلیدی پذیرفته نشد (خرابیِ واقعی)
unprobed       — هیچ چیز آزموده نشده (نمی‌دانیم)
unconfigured   — هیچ صندلیِ بیرونی پیکربندی نشده
```

`keys-accepted` عمداً `serving` نیست؛ وگرنه دروغ فقط از یک سمت به سمتِ دیگر می‌رفت.

## هزینه

- یک اسنپ‌شات برای هر نمونه در هر **۱۰ دقیقه**، single-flight، بودجهٔ ۲٫۵ ثانیه برای هر provider.
- روی `/api/ai/status` **اجرا نمی‌شود** (آن مسیر poll می‌شود). آن مسیر فقط اسنپ‌شاتِ موجود را می‌خواند.
- `GET /api/ai/fleet/probe` — اجرای پروب. `?force=1` فقط با `CRON_SECRET` (وگرنه هر کسی می‌تواند از IP ما چهار provider را بکوبد).
- کارِ روزانهٔ `fleet-probe` در `runAllDailyJobs()` — با `force: true`، یک‌بار در شب، تا صبح `unprobed` نماند.

## خروجی

```json
{ "ok": true, "schema": "fbt.ai-fleet-probe.v1", "at": 1764…, "cached": false,
  "counts": { "authorized": 2, "unauthorized": 0, "noProbe": 1, … },
  "anyAuthorized": true, "probed": 2,
  "results": [ { "id": "groq", "state": "AUTHORIZED", "httpStatus": 200, "ms": 84 } ],
  "fleet": { "state": "keys-accepted", "configured": 3, "healthy": 0, "unproven": 3 },
  "reading": { "summary": "…", "falsifiers": ["…"], "caveat": "…" } }
```

هیچ نتیجه‌ای کلید، هدر یا بدنهٔ پاسخ را حمل نمی‌کند — فقط `{id,state,httpStatus,ms,reason}`.

## تست

```bash
npm run test:ai-fleet-probe   # ۲۰ چک: طبقه‌بندی، هزینه، ماشینِ حالت، خوانشِ سه‌زبانه
```
