# پوششِ AI چطور اندازه‌گیری می‌شود (و سه بار چطور دروغ گفت)

`/api/ai/status` عددی منتشر می‌کند به اسمِ `coverage`. مردم آن را نقل می‌کنند، پس اندازه‌گیری باید بتواند «نه» بگوید. سه نسل از این سنجه سه عددِ متفاوت برای همان مخزن دادند و **هر سه در یک جهت اشتباه کردند: اتصالی را ادعا کردند که وجود نداشت.**

## سه نقص، و یک نقصِ خاموش

| # | نقص | نتیجه |
|---|---|---|
| ۱ | «نامِ فایل در متنِ فایل پیدا شود» | شش فاز «وصل» شمرده شدند که در کامنت یا رشته ظاهر شده بودند، نه در `import` |
| ۲ | `includes(basename)` برای تستِ «به استدلال می‌رسد» | مارکرِ `src/lib/central/intent.js` نامِ پایهٔ `intent` دارد → **هر** `server/intent*.js` یک «ماژولِ استدلال» شمرده می‌شد. ۳۵ فاز که به هیچ‌چیز نمی‌رسیدند، «وصل به AI» منتشر شدند |
| ۳ | پیمایش فقط `.js` و `.mjs` | `src/pages/IntentOS.jsx` و `src/components/IntentAIPanel.jsx` دیده نمی‌شدند → شش فاز «بی‌صاحب» خوانده شدند در حالی که روتر آن‌ها را mount می‌کند |
| ۴ | `importers.length` روی یک `Set` | `undefined` است؛ سطلی که باید بگوید «بار می‌شود ولی روی هیچ مسیرِ درخواستی نیست» **همیشه صفر** گزارش می‌شد — ۸۹ فاز پنهان |

## سنجهٔ فعلی: مسیر، نه اسم

- **Importها resolve می‌شوند.** هر specifier یک‌بار خوانده می‌شود و نسبت به فایلِ مبدأ حل می‌شود: `import('./pages/IntentOS')` (بدون پسوند)، `'./x/y.js'`، `'./x/y.css'`. هیچ تطبیقِ متنی‌ای باقی نمانده — همین بود که `import('./aiIntentOS.js')` را با `src/pages/IntentOS.jsx` یکی می‌گرفت و نه فاز را «روی بک‌اند» می‌دید.
- **«به استدلال می‌رسد» = پیمایشِ گراف.** از هر ماژولِ استدلال، یال‌های معکوس را بالا می‌رویم؛ فازی وصل است که یکی از import‌کننده‌هایش روی این مسیر باشد.
- **۴ سطل، نه یک کسر:**

| سطل | معنی |
|---|---|
| `onBackendPath` | یک ماژولِ سروری که یک route استفاده می‌کند آن را import می‌کند |
| `onClientPath` | ماژولی که از `src/App.jsx` واقعاً قابلِ دسترسی است آن را import می‌کند (مرورگر) |
| `barrelReachable` | فقط barrel آن را import می‌کند و barrel روی مسیرِ کلاینت است: **قابلِ بارگذاری، بدونِ اثباتِ فراخوانی** |
| `importedByNothing` | هیچ‌چیز آن را import نمی‌کند |

## عددهای امروز (۲۰۲۶-۱۲-۰۱)

```
۲۰۶ فاز
  ۸۳ روی بک‌اند · ۹۱ روی کلاینت · ۸۹ فقط barrel · ۰ بی‌صاحب
  ۴۲ روی بک‌اند به ماژولِ استدلال می‌رسند · ۱۳ در مرورگر
  ۴۱ فازِ بک‌اند که هنوز به استدلال نمی‌رسند  ← backlog با نام
  ۲۱ از ۲۱ مسیرِ AI
```

عدد از **۷۷ به ۴۲** آمد. این تنزلِ محصول نیست، **اصلاحِ سنجه** است: ۳۵ فاز با نامِ `intent` تطبیق می‌خوردند. عددِ بالاتر فقط با اتصالِ واقعی بالا می‌رود.

## چرا ratchet پایین آمد (و چرا تکرار نمی‌شود)

`test/ai-coverage-snapshot.test.mjs` کفِ `reachingReasoning ≥ 77` را به `≥ 42` آورد — تنها باری که یک کف در این فایل پایین آمده. کفی که روی عددِ متورم پین شده باشد، از پوشش محافظت نمی‌کند؛ **از باگ محافظت می‌کند**، چون تولیدِ صادقانهٔ snapshot آن را می‌شکند.

جای آن، خودِ اصلاح پین شده است: `test/phase-wiring-measure.test.mjs` (۲۳ چک) اجرا می‌کند و می‌سنجد که:
- importها resolve می‌شوند (نه تطبیقِ متنی)؛
- ماژولِ استدلال به‌صورتِ **فایل** تطبیق می‌خورد، نه زیررشته؛
- «رسیدن به AI» پیمایشِ گراف است؛
- `server/app.js` هرگز import‌کنندهٔ `src/pages/IntentOS.jsx` نیست (تلهٔ پسوندِ مشابه)؛
- سطلِ barrel صفر نیست؛
- `live + barrelOnly + dark = phases`.

## فرمان‌ها

```bash
node scripts/measure-phase-wiring.mjs --json   # ~۱۲ ثانیه (قبلاً ~۶۳ ثانیه)
npm run measure:coverage                       # snapshot را بازتولید می‌کند
npm run test:phase-wiring                      # خودِ سنجه را می‌سنجد
```

## ۴۱ فازِ بی‌استدلال → ۰ (۲۰۲۶-۱۲-۰۲)

backlog با نام ۴۱ فاز بود، اما **۴۱ مشکل نبود: ۶ فایل بود.** هر فاز از یک ماژول import می‌شد:

| import‌کننده | فازها | چه چیزی خوانده می‌شود |
|---|---|---|
| `server/intentLaterPhaseProbe.js` | ۳۴ | ۳۶ چکِ خودِ probe (۲۶ اثبات‌شده، ۱۰ ثالث) |
| `server/intentStage3Probe.js` | ۲ | `STAGE3_KINDS` × earned/missing |
| `server/aiStrategyFrame.js` | ۲ | capital/weights/live_prices/risk_band/horizon/goal |
| `server/intentRuntimePlaneInputs.js` | ۱ | planeهای تأمین‌شده در برابر planeهای در نظر گرفته‌شده |
| `server/intentOsUpgrade8.js` | ۱ | conversations/intents/goals/tasks/questions |
| `server/fios/router.js` | ۱ | آداپترهای lending که این deployment دارد |

هر شش، `readPhaseChecks()` را روی **ردیف‌های خودشان** صدا می‌زنند؛ هیچ جمله‌ای hard-code نشده. عدد `reachingReasoning` از ۴۲ به ۸۳ رفت، `backendWithoutReasoning` خالی شد، و `test/phase-readings-wiring.test.mjs` (۴۲ چک) ورودی را عوض می‌کند و می‌سنجد که حکم و جمله **همراه** تغییر می‌کنند.

### «آماده» با «اثبات‌شده» یکی نیست

`semantics: 'ready'` برای آداپترهایی است که چکشان فقط یعنی «این ورودی هست» (plane، فیلدِ استراتژی، آداپتر، state مالک). جمله‌شان «آماده است — این آماده‌بودن است، نه اثبات‌شدن» است. اگر همان را «اثبات شد» بنویسیم، دقیقاً همان over-claim را کرده‌ایم که این لایه برای جلوگیری از آن ساخته شد.

### اختیار هرگز بالا نمی‌رود

هر reading — حتی `unmeasured` — یک بلوکِ `authority` دارد که `launchAllowed/live/operational/claimedLive` را false نگه می‌دارد. یک چکِ پاس‌شده مجوزِ رفتن به production نیست.

### سه اَسِرشنِ از قبل قرمز

`npm test` روی `main` هم قرمز بود: `coverage.json total` با تعداد واقعی برگ‌های `en.json` نمی‌خواند (۱۵۵۷۴ در برابر ۱۵۵۸۰) و همین باعث می‌شد بقیهٔ suite زودتر تمام شود. با اصلاحِ total، سه اَسِرشنِ **قدیمی** دیده شد که به این کار مربوط نیستند و دست‌نخورده می‌مانند:

- `intent-anchor-probe` → «anchor calldata refuses an unconfigured chain»
- `intent-atomic-swap-probe` → «the workflow-batch compiler itself still refuses cross-chain (unchanged)»
- `intent-os-human-layer-probe` → «local BRIDGE is plain text with only the optional /bridge inspection route»

سومی یک انتظارِ کهنه است، نه باگ: اکشنِ `/bridge` امروز با کوئریِ پیش‌پر (`/bridge?token=USDC&amount=10&fromChain=1&toChain=8453`) برمی‌گردد. تا وقتی کسی آن سه را جدا تعمیر نکند، این فایل‌ها قرمز می‌مانند و پنهان نمی‌شوند.
