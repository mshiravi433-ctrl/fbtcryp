# بررسی برنامهٔ «FBT Cryp — Phase 2» در برابر کد واقعی

**تاریخ:** ۲ دسامبر ۲۰۲۶ · **شاخه:** `arena/a996b645-fbtcryp` (از `main` @ `5d7660`)
**حالت:** فقط بررسی — هیچ خطی از کد محصول نوشته یا تغییر داده نشد. تنها خروجی این سند است.

---

## ۰. روش کار: چه چیزی واقعاً اجرا شد و چه چیزی فقط خوانده شد

«تأیید» در این سند یعنی با دستور اجرا شده، نه از روی نام فایل یا کامنت.

**اجرا شد (در همین sandbox):**

| کار | نتیجه |
|---|---|
| `node --check` روی ۴۴۹ فایل `server/ api/ mcp/ sdk/` | **۰ خطای نگارشی** (۱۱ ثانیه) |
| `node --check` روی ۴۰ فایل تست نمونه | ۰ خطا |
| بوت واقعی `server/index.js` (بدون هیچ API key) | بالا آمد روی `0.0.0.0:8787`؛ cold start = **۱۳۷٫۱ ms CPU** |
| ۱۲ اندپوینت زنده با `curl` | همه ۲۰۰: `health`, `version` (1.40.0), `ai/status`, `bridge/status`, `cron/status`, `revenue/readiness`, `openapi.json`, `lending/status`, `solana/status`, `system/health`, `system/modules`, `system/capabilities` |
| `node test/mcp/mcp-probe.mjs` | **۴۰/۴۰ پاس** (شامل «کیف پول تنها امضاکننده است» و رد توکن MCP) |
| `npx vitest run test/perp-routes.test.js` | **۱۸/۱۸ پاس** |
| `node --test` روی `abi-lite` + `ethers-lite-primitives` | **۱۸/۱۸ پاس** |
| `node --test` روی `seo-audit` + `seo-discovery` | ۳۰ تست: ۲ پاس، **۲۸ شکست** — به‌دلیل نبودن آرتیفکت `dist/` (این تست‌ها به build وابسته‌اند) |
| `node --test` روی ۴ فایل ترکیبی | ۲۷ تست: ۲۶ پاس، ۱ شکست (فایل به سبک `vitest` نوشته شده و با `node --test` اجرا شده) |
| `npm ci` کامل | موفق (۴۴ دپ + ۱۴ devDep) |

**اجرا نشد (عمداً یا به‌دلیل نبود زیرساخت):** کل `npm test` (فقط ۳ فایل `run.mjs` را دیده و خودش زنجیره‌ای از probe است)، کل ۴۵۵ فایل تست، build تولیدی، دیپلوی Vercel، و هر تماس واقعی با پرووایدرهای پول‌بر (key نداریم).

---

## ۱. اطلاعات پایهٔ برنامه — تأیید شد (با اصلاح جزئی)

| ادعای برنامه | وضعیت واقعی | حکم |
|---|---|---|
| ۲۳۳۹ کامیت | اکنون **۲۳۴۱** کامیت (`Link: … page=2341`)؛ حجم مخزن **۱٫۱۵ GB**؛ آخرین push: امروز ۱۶:۳۲ UTC | ✅ (عدد فقط کهنه شده) |
| پوشه‌های `src server api contracts sdk mcp android test` | همه هستند | ✅ |
| مستندات تا ۴ نوامبر | مستندات تا **۲۶ نوامبر** هم هست (مثلاً `docs/*2026-11-26*`، `2026-11-12-signals…`) | ✅ (برنامه از واقعیت عقب‌تر است) |
| AI Gateway، اجماع، MCP، AI Learning، Smart Money، Intent OS موجودند | همه فایل دارند و تست/پروب دارند | ✅ |
| مغز شش‌مرحله‌ای `Plan→Gather→Analyze→Judge→Decide→Learn` | خط ۶ `server/aiOrchestrator.js` و خط ۱۲۷ `aiOrchestratorRoutes.js` | ✅ دقیق |
| ابزارهای AI: `canExecute/canSign/canMoveFunds=false` | در ۲۰+ فایل (orchestrator، neuromorphic، centralBrain، MCP…) | ✅ دقیق |
| `server/agentHub/` و سیم‌کشی ایجنت‌های بومی (۲۳ اکتبر) | `server/agentHub/` با ۲۲ ورودی + `native/` + `adapters/`؛ سند `2026-10-23-native-agents-data-wiring-fa.md` | ✅ |
| «Central API جدید نساز، `server/central/` را توسعه بده» | دقیقاً همان‌جاست: ۲۰ فایل، ۳۷۸۵ خط، **۳۲ ماژول رجیسترشده**، زنده روی `/api/system/*` | ✅ (نکتهٔ مهم: مسیر `api/central/*` نیست، `api/system/*` است) |

**نتیجه:** ستون فقرات گزارش برنامه درست است. اشکال در *جمع‌بندی* است، نه در جزئیات.

---

## ۲. اصلاح مهم: تعریف «اجرای واقعی DeFi» در برنامه دقیق نیست

برنامه می‌گوید «در طراحی فعلی ابزارها عمداً فقط خواندنی‌اند… باید یک موتور اجرای مستقل و امن ایجاد کنیم» و آن را **مهم‌ترین فاصلهٔ معماری** می‌نامد. این جمله دو بخش دارد: نیمهٔ اول کاملاً درست، نیمهٔ دوم گمراه‌کننده است.

**واقعیت کد:**

- **سطح AI** (مغز، MCP، ابزارها، Intent) واقعاً فقط خواندنی است. `mcp/src/tools.mjs` حتی یک `BOUNDARY` هاردکد دارد و نام‌هایی مثل `sign_swap`/`execute` را با «POLICY_REFUSAL» رد می‌کند. این یک ویژگی است، نه نقص.
- **سطح سرور** عمداً تراکنش امضا نمی‌کند: در کل `server/*.js` هیچ `new Wallet(` وجود ندارد؛ `server/lending.js` صریح می‌گوید «no key, no signer, no broadcast» و خروجی‌اش «unsigned transactions this BFF has BUILT» است.
- **سطح کیف پول** (بایت `src/lib/wallet-engine/` با ۲۲ ماژول: `simulationEngine`, `approvalManager`, `gasManager`, `walletStateMachine`, `tracker`…) همان جایی است که امضا و برادکست می‌شود.
- **سطح آن‌چین** از قبل وجود دارد: ۳۳ قرارداد Solidity (`FBTSplitRouter`, `IntentAtomicSwap`, `FlashLiquidityRouter`, `FeeRouter`, …) به‌علاوهٔ `deployments/` و `farm-fork-evidence/` و workflowهای fork-probe واقعی (Aave/Base/Arbitrum، Morpho، Compound، Lido).

**پس فاصلهٔ واقعی Phase 4 این است:** نه «ساخت موتور اجرا از صفر»، بلکه
۱) یکسان‌سازی مسیر «intent → unsigned tx → امضا در کیف پول → رهگیری → اثبات» که هم‌اکنون بین `lending.js`، `solanaOcean.js`، `xchain.js`، `lifi.js`، `flashLiquidity.js` چند پیاده‌سازی موازی دارد؛
۲) تعریف *اثبات* اجرا در سه سطح جدا: **quote/build** (سمت سرور) vs **sign/broadcast** (سمت کیف پول) vs **settlement** (آن‌چین).
اگر این سه از هم جدا نشوند، معیار پذیرش «Execution: اثبات تراکنش واقعی» خودش دعوت‌نامهٔ پاسخ موفقیت جعلی است. کد فعلی این تفکیک را رعایت کرده؛ برنامه باید آن را رسمی کند، نه دوباره بسازد.

---

## ۳. اصلاح دوم: چهار فاز از هشت فاز، بخش بزرگی‌شان **از قبل وجود دارد**

برنامه در بخش «چه چیزهایی نباید ساخته شوند» درست عمل کرده، اما در جدول زمانی، حجم کار فازها را طوری نوشته که انگار از صفر است. شواهد:

**Phase 1 (Unified Core):** همهٔ اجزای جدول برنامه وجود دارند —

| جزء برنامه | فایل موجود |
|---|---|
| Central API | `server/central/router.js` + mount `/api/system/*` |
| Shared State | `server/central/stateStore.js` |
| Event Bus | `server/central/eventBus.js` |
| Tool Registry | `server/central/registry.js` (۳۲ ماژول، الزام `FEATURE_REQUIREMENTS`) |
| Identity Layer | `server/telegramAuth.js`، `developerKeys.js` (اسکوپ‌دار، بدون `sign/execute/withdraw`) |
| Provider Manager | `server/providers/`، `providerStatus.js`، `aiProviderFleet.js` |
| Observability | `/api/system/health`، `cpuMeter.js`، `opikTrace.js` |

**Phase 2 (AI Brain 2.0):** هر ۱۰ قابلیت جدول برنامه فایل دارد: `aiConfidence.js`، `aiConsensus.js`، `aiLearning.js`، `aiToolBroker.js`، `aiQuotaBudget.js` (Cost Optimizer)، `aiProviderFleet.js` (Fallback)، `aiCollaboration.js` (Multi-Agent)، و تست‌های چندزبانه در `test/intent-ai/intent-language-*`. کار این فاز = «اثبات با تستِ زنده و بستن شکاف‌ها»، نه ساخت.

**Phase 3 (Financial Intelligence):** `portfolioEngine.js`، `costBasisEngine.js`، `intelligence.js`، `server/smartMoney/*`، `smartMoneyToken`/`smartMoneyWallet`/`SignalEngine` و ۹ سند Smart Money. کار = اصلاح دقت P&L و پر کردن موارد UI_ONLY.

**Phase 5 (Agent Economy):** `server/agentHub/` (ایجنت خارجی، consent، webhooks، plugin Registry، watch) + `portfolioAgents.js` که خودش `executeWithoutUser/withdrawFunds` را ممنوع می‌کند + `phase2Schemas.js` که `mode: 'approval_required'` را اجباری می‌کند. یعنی «اقتصاد ایجنت» نیمه‌ساخته است.

**Phase 6 (Global Ecosystem):** `rwa.js`، `shop.js`، `paymentsOs.js`، `store.js`، P2P (`hodlhodl.js` + `P2P.jsx`)، `businessFinance.js` وجود دارند. جدول `docs/PRODUCTION_FEATURE_MATRIX.md` خودش وضعیت هر کدام را نوشته (Payments = PROVIDER_REQUIRED، Business = UI_ONLY، RWA = PARTIAL).

**جمع‌بندی:** فقط **Phase 4 (استانداردسازی مسیر اجرا)** و **Phase 7 (CI/امنیت/مقیاس)** واقعاً کار جدیدند. سه هفتهٔ اول برنامه باید «حکم دادن» باشد، نه ساخت.

---

## ۴. یافته‌های تازه (که در برنامه دیده نشده‌اند) — به ترتیب ریسک

### ۴-۱. هیچ workflow‌ای تست اجرا نمی‌کند — و برنامه «No Regression» را روی همین بنا کرده
۱۲ فایل در `.github/workflows/` هست؛ **هیچ‌کدام** `npm test`، `vitest` یا `node --test` را صدا نمی‌زنند (grep مستقیم). `build-apk.yml` روی push اجرا می‌شود، `docker-image.yml` هم push+dispatch، بقیه دستی (`workflow_dispatch`) یا فقط schedule. یعنی قاعدهٔ «اگر تستی خراب شد انتشار متوقف شود» امروز **قابل اعمال نیست**. این باید اولین خروجی Phase 0 باشد، وگرنه کل معیارهای پذیرش بی‌پشتوانه‌اند. (تأیید شد که `test/` ۱۰۰۴ فایل و ~۲۳۴ هزار خط دارد؛ baseline گرفتن بدون تقسیم fast/slow عملاً غیرممکن است.)

### ۴-۲. Rate Limiting و CORS — ریسک امروز، نه هفتهٔ ۱۵
`grep -c rateLimit server/app.js` = **۰**. فقط ۵ محافظ محلی وجود دارد (`buySellPaymentRateLimit`, `iranBuyRateLimit`, `cronAuthorized`, `registryAuthorized`, `requireIranBuyTelegramAuth`). CORS هم `origin: process.env.CORS_ORIGIN?.split(',') ?? true` است، یعنی **پیش‌فرض = بازتاب هر Origin**. با ۳۷۶ مسیر عمومی `/api/*` و پرووایدرهای پول‌بر (AI، LI.FI، Jupiter…) این یک سطح سوءاستفادهٔ هزینه‌ای فعال است. برنامه Rate Limiting را در Phase 7 (هفتهٔ ۱۵–۱۶) گذاشته؛ باید به **قبل از Phase 4** منتقل شود.

### ۴-۳. سطح راز بسیار بزرگ: ۵۰۶ متغیر در `.env.example`
فقط ۱۱ کلید AI قابل شمارش است (`OPENROUTER`, `GROQ`, `GEMINI`, `ANTHROPIC`, `DEEPSEEK`, `XAI`, `MISTRAL`, …) اما مجموع متغیرها ۵۰۶ است. نه `dependabot.yml` هست، نه CodeQL. `SECURITY_BASELINE.md` فاز ۰ باید شامل ماتریس «کدام راز در کدام سرویس» و «چرخش» باشد، وگرنه Phase 7 دیر است.

### ۴-۴. دو دستگاه شماره‌گذاری «Phase 2» که با هم قاطی می‌شوند
- `server/phase2Schemas.js` و `docs/phase211/` مربوط به یک **Phase 2 قدیمی** (schemای portfolio-agent و revenue-event) هستند.
- `docs/INTENT-AI-PHASE1…PHASE15x` یک شماره‌گذاری سوم است.
- برنامهٔ جدید می‌خواهد `docs/phase2/` بسازد.
این سه بدون نام‌گذاری صریح، هر ایجنت کدنویسی (Cursor/Claude Code) را دیر یا زود گمراه می‌کنند. پیشنهاد: `docs/phase2/` بماند ولی در خط اول هر سند بنویسد «Phase 2 = برنامهٔ Super App، نه `phase2Schemas.js` و نه `INTENT-AI-PHASE*`».

### ۴-۵. وضعیت واقعی مغز مرکزی، از خود سرور (زنده خوانده شد)
- `/api/system/health` → `moduleCoverage: required 30 / registered 32 / complete: true`
- `/api/system/modules` → **۳ COMPLETE، ۲۹ INCOMPLETE**
- `/api/system/capabilities` → **۱۳ AVAILABLE، ۱۶ DEGRADED، ۳ READ_ONLY**

این دقیقاً همان ماتریسی است که Phase 0 می‌خواست بسازد — خود سیستم بخشی از آن را تولید می‌کند. `FEATURE_STATUS_MATRIX.md` باید از این خروجی زنده شروع شود، نه از صفر.

### ۴-۶. بوت بدون کلید «کار می‌کند» ولی با تنزل واقعی
`/api/ai/status` گفت: `1 provider key(s) present — serving from internal-rules`. `/api/bridge/status` گفت `keySet:false`. `/api/revenue/readiness` گفت `live 10/21` و `needsBuild: ["builder-hyperliquid","builder-drift"]`. یعنی «۲۰۰ OK» در این پروژه همیشه معنایش «قابلیت فعال» نیست. هر ادعای وضعیت در فاز ۰ باید **با کلید و بدون کلید** جدا ثبت شود (DEGRADED-by-design vs BROKEN).

### ۴-۷. تست‌ها به build وابسته‌اند
۲۸ از ۳۰ تست SEO فقط چون `dist/` نیست شکست خوردند، و یک فایل «test» به سبک vitest با `node --test` اجرا شد و افتاد. یعنی حتی وقتی CI اضافه شد، باید دو runner جدا (node:test / vitest) و یک مرحلهٔ prebuild در baseline تعریف شود؛ وگرنه اولین CI قرمز می‌شود و بی‌اعتبار.

### ۴-۸. قانون «No Feature Removal» با رویهٔ خود مخزن تناقض دارد
`src/lib/features.js` صریحاً می‌گوید Arcade **حذف شده** («NOT FLAGGED OFF, DELETED») چون ریسک رد شدن در استورها بود. قانون «هیچ چیز حذف نشود» خوب است، ولی باید **مسیر استثنا** داشته باشد: حذف فقط با سند، دلیل (انطباق/امنیت) و تأیید مالک. وگرنه در Phase 6 (سرویس‌های تجاری) به اولین بن‌بست می‌خورد.

---

## ۵. نمونهٔ ماتریس وضعیت (با شاهد — کاملش کار Phase 0 است)

| قابلیت | حکم پیشنهادی | شاهد |
|---|---|---|
| Swap EVM | WORKING (quote/build سمت سرور؛ امضا کیف‌پول) | `lifi.js`, `swapProxy.js`, `src/pages/Swap.jsx` |
| Swap Solana | WORKING-بدون‌برادکست | `solanaOcean.js:61` صریح: «does not broadcast» |
| Bridge | WORKING ولی DEGRADED بدون LI.FI key | `/api/bridge/status` → `keySet:false` |
| Lending (Aave/Compound/Morpho) | PARTIAL — feature-gated | `*_PUBLIC/*_ALLOWLIST` در `features.js` + fork probes دستی |
| Solana Lending | WORKING | `solanaLending.js` (۹۴۷ خط) |
| Farm | PARTIAL | `docs/defi/*` + canary/readiness |
| Perps | PARTIAL (flag) | `server/futures/*`, `PERP_TERMINAL_ENABLED` |
| Smart Money | WORKING | `server/smartMoney/*` + ۹ سند + probe |
| AI Brain | WORKING ولی DEGRADED بدون کلید | `/api/ai/status` → internal-rules |
| Intent OS | PARTIAL با گیت صریح | سرور خودش می‌گوید `launchAllowed=false` |
| Agent Hub | PARTIAL | `server/agentHub/` + سند ۲۳ اکتبر |
| MCP | WORKING (فقط read/quote — عمدی) | ۴۰/۴۰ probe |
| Payments / RWA / Business | NOT_IMPLEMENTED / PROVIDER_REQUIRED / UI_ONLY | `docs/PRODUCTION_FEATURE_MATRIX.md` |
| Android | موجود (1.40.0، `ir.fbtswap.app`) | `android/app/build.gradle` |
| کل ۴۵۵ فایل تست | **نامعلوم** — baseline ندارد | هیچ CI تست اجرا نمی‌کند |

---

## ۶. جدول زمانی ۱۶ هفته‌ای — ارزیابی

- ترتیب فازها درست است؛ **جابه‌جایی لازم:** CI تست + Rate Limit/CORS از Phase 7 به **Phase 0/1**.
- تخمین «هفته ۴–۵ برای AI Brain» بدون شمردن «اثبات زندهٔ ۱۰ قابلیت موجود» غیرواقعی است؛ این کار صرفاً بزرگ‌ترین صرفه‌جویی برنامه است (ساختن که لازم نیست).
- «هفته ۸–۱۰ برای Phase 4» اگر به معنی ساخت موتور جدید باشد، دوباره‌کاری با `wallet-engine/` و ۵ مسیر اجرای موجود است. اگر به معنی **یکسان‌سازی و اثبات** باشد، ۲–۳ هفته کافی است.

---

## ۷. اسناد موجود که Phase 0 نباید از صفر بسازد

`docs/API-AUDIT-FA.md` (تست واقعی APIها)، `docs/FEATURES-FA.md`، `docs/APIS-FA.md`، `docs/PRODUCTION_FEATURE_MATRIX.md` (ماتریس ۹ ستونی)، `docs/phase211/routes-before.json` + `routes-after.json` + `phase211-route-diff.json` (اینونتوری مسیرها به‌صورت JSON — قابل تولید مجدد)، `docs/smart-money.md`، `docs/protocol/*`، `docs/defi/*`.

پیشنهاد: ۸ سند برنامه (ROUTES_INVENTORY …) **نسخهٔ ۲** همین‌ها باشند و شماره‌ها با اسکریپت تولید شوند (۸۲ مسیر UI از `App.jsx`، ۳۷۶ مسیر `/api` از `app.js`، ۳۲ ماژول از `/api/system/modules`). دستی نوشتن، همان روز اول کهنه می‌شود.

---

## ۸. کارهای Phase 0 — فهرست پیشنهادی (بدون کد محصول)

1. افزودن CI تست (node:test سریع + سنگین، vitest جدا، prebuild برای تست‌های وابسته به `dist/`) و ثبت baseline سبز/قرمز واقعی.
2. تولید خودکار `ROUTES_INVENTORY` و `API_INVENTORY` از کد (اسکریپت، نه دست).
3. ساخت `FEATURE_STATUS_MATRIX` از خروجی زندهٔ `/api/system/modules` (۲۹ INCOMPLETE) + `PRODUCTION_FEATURE_MATRIX.md`، با ستون «با کلید / بدون کلید».
4. تعریف رسمی سه‌سطح اثبات اجرا (build / sign / broadcast / settlement) و اینکه هر اندپوینت در کدام سطح است.
5. `SECURITY_BASELINE`: ماتریس ۵۰۶ متغیر محیطی، CORS، نبود rate limit، نبود dependabot.
6. رفع ابهام شماره‌گذاری فازها (این Phase 2 vs `phase2Schemas.js` vs `INTENT-AI-PHASE*`).
7. baseline عملکرد: cold start (۱۳۷ ms اندازه‌گیری شد)، بودجهٔ first-paint (`scripts/check-first-paint.mjs` موجود است)، حجم bundle.
8. ثبت «چه چیزی در این env بدون کلید DEGRADED است» تا در گزارش‌های بعدی با BROKEN اشتباه نشود.

---

## ۹. حکم نهایی

اصل برنامه و اصل «بدون Regression، بدون حذف، ممیزی قبل از ساخت» **درست و سازگار با این مخزن** است. اما سه تصحیح ضروری دارد:

1. **بیشتر Phase 1/2/3/5/6 از قبل وجود دارد** — این فازها باید «اثبات + تکمیل» شوند، نه «ساخت».
2. **Phase 4 = یکسان‌سازی مسیر اجرا و تعریف اثبات**، نه ساخت موتور از صفر؛ امضا عمداً سمت کیف پول است و باید همین‌طور بماند.
3. **بدون CI تست و بدون rate-limit/CORS، بقیهٔ برنامه قابل‌سنجش نیست** — این دو قبل از هر فاز دیگری.

هیچ ادعای «تست پاس شد» در این سند نیست مگر جایی که خروجی اجرا در جدول بخش ۰ آمده باشد.

---

### پیوست: بازتولید

```bash
npm ci --ignore-scripts
for f in $(find server api mcp/src sdk -name '*.js' -o -name '*.mjs'); do node --check "$f"; done
PORT=8787 node server/index.js &   # سپس curl روی /api/health /api/system/{health,modules,capabilities}
node --test test/intent-ai/abi-lite.test.mjs test/intent-ai/ethers-lite-primitives.test.mjs
node test/mcp/mcp-probe.mjs
npx vitest run test/perp-routes.test.js
```
