# وضعیت اجرایی فازهای ۴ تا ۶ و دروازه‌های استقرار

> مرحلهٔ جدید: [حافظهٔ قدیمی پایدار، مدل رایگان و پذیرش زنده](AI-INTENT-LLM-MEMORY-ACCEPTANCE-FA.md). SQLite قدیمی و restart محلی اکنون تأیید شده‌اند؛ LLM خارجی و production بدون key/میزبان واقعی تأیید نشده‌اند.


> وضعیت پیکربندی فعلی: [پروفایل یکپارچهٔ AI و Intent OS](AI-INTENT-CONFIGURATION-FA.md) در محیط Arena اعمال شده؛ سرور کامل، Brain و scheduler روی پورت قبلی ۸۷۸۷ فعال‌اند. مدل gateway فقط موتور قطعی داخلی است؛ آمادگی production/Freestyle یا مدل زنده اعلام نشده است.


## نتیجهٔ درخواست «۱۰۰٪ تکمیل و عملیاتی»

این تحویل تغییر اجرایی دارد، نه صرفاً نقشهٔ راه؛ اما **تکمیل ۱۰۰٪ production اعلام نمی‌شود**. تست محلی، وجود route یا نام یک فاز، جای استقرار، ارزیابی مستقل یا رسید واقعی زنجیره نیست. هیچ ادعای AGI، سودآوری، کیفیت تضمین‌شدهٔ شخصی‌سازی یا اختیار مالی خودکار ایجاد نشده است.

| دامنه | چیزی که اکنون اجرا و تست می‌شود | چیزی که هنوز اثبات نشده است |
|---|---|---|
| مالی، فاز ۴ | کنترل‌های paper قبلی؛ جلوگیری از rounding مبلغ پایه؛ بستن executor عمومیِ فاقد مجوز پایدار در production؛ تست مسیر محدود موجود کیف پول | quote/RPC واقعی، اجرای امضاشدهٔ مجاز، failure/reorg و recovery روی میزبان و کیف پول واقعی؛ کل دامنهٔ swap/farm/lending/bridge |
| حافظه، فاز ۵ | رضایت، retention، ویرایش ترجیح، حذف و tombstone پایدار روی SmartMemory موجود؛ API و رابط | پاک‌سازی یکپارچهٔ تمام مخازن قدیمی، backup خارجی، Qdrant واقعی production و کیفیت شخصی‌سازی روی holdout |
| پژوهش، فاز ۶ | پروتکل ثابتِ نسخه‌دار، ثبت hash پیش از اجرا، صف پایدار موجود، گزارش و بازتولید summary | پژوهش عمومیِ خودگستر، استدلال عمومی مستقل، مجموعهٔ دیده‌نشده و هرگونه ادعای AGI |

Brain مستقل از Intent OS باقی است. Mission Control همان صف و worker است، نه موتور موازی. Memory زمینهٔ کاربر است و Learning نتایج ارزیابی‌شده؛ هیچ کدام مجوز امضای تراکنش نیستند.

## ۱. اصلاح واقعی مرز مالی

در `src/lib/intent-ai/executionAdapters.js`:

- مقدار تراکنش و سقف آن به‌صورت uint256 دقیق مقایسه می‌شوند؛ `1000000000000000001` دیگر با تبدیل Number به سقف `1000000000000000000` گرد نمی‌شود.
- number ناامن، اعشار، نماد علمی، مقدار منفی/overflow و calldata با تعداد کاراکتر فرد رد می‌شوند. مقدار معتبر خروجی رشتهٔ صحیح در واحد پایه است، نه عدد اعشاری.
- `executeWithAdapter` عمومی فقط در harness با `environment='test'` قابل‌اجراست. در production با `BOUNDED_WALLET_EXECUTOR_REQUIRED` پیش از signer متوقف می‌شود؛ Map داخل process مدرک مجوز پایدار یا جلوگیری از اجرای دوباره پس از restart نیست.
- مسیر محدود موجود `financialBoundedExecution.js` در کنار کیف پول، جدا باقی مانده است؛ در این turn بازنویسی یا با paper grant جایگزین نشده است. ۲۰ تست کنترل‌شدهٔ آن اجرا شدند. دامنهٔ فعلی آن revokeهای محدود و collect-v3 است، نه مجوز عمومی معاملهٔ خودمختار.

این تصمیم سطح اختیار را بالا نمی‌برد. هیچ grant یا receipt کاغذی در wallet flow قابل‌مصرف نیست. موفقیت simulation یا یک جمله در چت مجوز مالی نیست. تست‌ها signer/provider شبیه‌سازی‌شده دارند؛ هیچ امضا یا ارسال واقعی انجام نشده است.

## ۲. فاز ۵ روی همان SmartMemory موجود

### اتصال و پیش‌فرض

`server/personalMemory.js` یک مرز governance روی `createSmartMemory` موجود است. `getSmartMemory()` در runtime مرکزی همین مرز را برمی‌گرداند؛ مخزن دوم یا Learning تازه ساخته نشده است. ساخت مستقیم کتابخانهٔ خام در کدِ مورداعتماد/تست، به‌خودی‌خود governance نیست.

**در runtime مرکزی، ذخیره و recall پیش‌فرض خاموش‌اند تا همان owner رضایت بدهد.** رضایت فقط با backend پایدار SQLite قابل‌ثبت است. نبود `FBT_BRAIN_DB` یا backend دارای روش‌های policy با خطای `DURABLE_MEMORY_GOVERNANCE_REQUIRED` متوقف می‌شود؛ موفقیت ساختگی یا fallback رضایت در RAM نداریم.

اولین opt-in، دادهٔ قبل از زمان رضایت را قابل‌مصرف نمی‌کند. در مرز یک میلی‌ثانیه با tombstone، نوشتن ممکن است با `MEMORY_DELETION_CUTOFF` رد شود؛ caller باید بعد از آن زمان دوباره تلاش کند. این تغییر نسبت به auto-memory پیشین، تغییر عمدی و محافظه‌کارانهٔ رفتار است.

### ذخیرهٔ مستقل رضایت و حذف

`brain_memory_policy` در همان SQLite، مستقل از `brain_snapshots` است. policy شامل revision، enabled، مدت نگهداری، cutoff حذف و tombstone ترجیح‌های حذف‌شده است؛ متن گفتگو در policy نگهداری نمی‌شود.

- CAS روی revision مانع ویرایش کهنه می‌شود.
- opt-out/forget ابتدا policy غیرفعال و cutoff پایدار را ثبت می‌کنند، سپس vector و cache ساختاری را پاک می‌کنند. خطای پاک‌سازی به‌عنوان موفقیت گزارش نمی‌شود.
- عملیات governed در یک writer Node سریال می‌شوند تا write هم‌زمان با حذف، داده را بعد از حذف برنگرداند.
- retention بین ۱ و ۳۶۵ روز است؛ پیش از recall، رکورد منقضی/قدیمی و cache متناظر prune می‌شوند. دادهٔ با زمان آینده نیز در این مسیر نگه داشته نمی‌شود.
- حذف یک ترجیح tombstone همان کلید را نگه می‌دارد؛ ویرایش صریح تازه بعد از cutoff مجاز است.
- import کردن snapshot قدیمی روی policy فعلی غلبه نمی‌کند؛ ownerهای واردشده دوباره با policy فعلی prune می‌شوند.
- حذف حافظه، namespace مربوط به Learning یا policy مالی را پاک یا تغییر نمی‌دهد.

ترجیح‌های editor فقط language، responseStyle، riskTolerance و محدودیت NO_LEVERAGE_SPOT_ONLY هستند. canSign، سقف خرج، کلید کیف پول و مجوز دوره‌ای در این editor قابل‌ثبت نیستند. ترجیح ریسک هم فقط context پاسخ است، نه اعتبارسنجی صلاحیت یا مجوز معامله.

### API و رابط قابل‌استفاده

روی API مستقل `/api/fbt-brain`، با همان owner هویت‌سنجی‌شده:

- `GET /memory/status` — رضایت، revision و retention؛
- `GET /memory/profile` — ترجیح‌های همان owner؛
- `POST /memory/consent` — `{enabled, retentionDays, revision, confirm:'UPDATE_MEMORY_CONSENT'}`؛
- `POST /memory/preference` — `{key, value, revision}`؛
- `POST /memory/deletePreference` — `{key, revision, confirm:'DELETE_PREFERENCE'}`؛
- `POST /memory/forget` — `{revision, confirm:'DELETE_SMART_MEMORY'}`.

owner از header هویت گرفته می‌شود، نه body یا آدرس wallet. endpointهای privacy/forget برای namespace هویت قدیمی orchestrator نیز افزوده شدند؛ namespace قدیمی `dev:/tg:` و مستقل `mc_` خودکار ادغام نمی‌شوند.

در Mission Control، بخش **کنترل حافظهٔ شخصی** فقط با کلیک تنظیمات را می‌خواند، نه با هر poll. opt-in، retention، ویرایش/حذف زبان و سبک پاسخ، و حذف حافظه همراه لغو رضایت در دسترس‌اند. خطای ذخیرهٔ پایدار روی رابط نشان داده می‌شود. لغو dialog حذف، هیچ درخواستی برای حذف ارسال نمی‌کند.

Brain رضایت خاموش را به graph منتقل می‌کند: حافظهٔ شخصی RAG درخواست نمی‌شود، knowledge عمومی همچنان قابل‌خواندن است و recording در مسیر همان پاسخ متوقف می‌شود. مسیر stateless صریح بدون دسترسی به policy شخصی کار می‌کند.

### مرز حذف و محدودیت مهم

**حذف SmartMemory به معنی حذف همهٔ داده‌های کاربر در کل محصول نیست.** تاریخچه‌ها/لاگ‌ها، Learning، RAG قدیمی از مسیرهای دیگر، ذخیرهٔ مرورگر، Walrus، backup خارجی و دیگر namespaceها در این API پاک نمی‌شوند. مسیرهای legacy که مستقیماً از graph یا مخزن دیگری استفاده می‌کنند، باید جداگانه inventory و کنترل شوند.

تستِ عدم احیا، restore یک **snapshot حافظه** در کنار policy فعلی را پوشش می‌دهد. rollback کل فایل SQLite یا backup قدیمی که خود policy/tombstone را نیز عقب می‌برد، خارج از این ضمانت است؛ برای restore production باید آخرین deletion ledger حفظ و دوباره اعمال شود. پاک‌شدن فیزیکی از دیسک/WAL/backup تضمین نشده است. Qdrant دچار outage با `MEMORY_PURGE_INCOMPLETE` fail-closed می‌شود، نه ادعای پاک‌سازی کامل.

این‌ها دلایل روشن برای اعلام‌نکردن پذیرش کامل فاز ۵ هستند. personalization در این تحویل با معیار مستقل مقایسه نشده است.

## ۳. فاز ۶ در همان Autonomous Task Engine

نوع جدید `research_experiment` و عامل `research_runner` به Mission Control افزوده شدند. این نوع، plan ثابت runner → final_judge دارد و judge آن مدل پولی صدا نمی‌زند.

دو پروتکل مجاز:

- `cognitive-regression-v1`؛ همان مجموعهٔ توسعهٔ ۵۵‌سناریویی؛
- `predictive-ledger-v1`؛ همان replay مصنوعی ۱۱‌سناریویی با skill منفیِ شناخته‌شده.

هنگام submit، hash داده، نسخهٔ corpus، فایل‌های صریح evaluator/implementation، runner، package-lock و major نسخهٔ Node در input مأموریت و fingerprint ثبت می‌شوند. drift پیش یا پس از اجرا رد می‌شود. فهرست فایل‌های hashشده صریح است؛ ادعای hash تمام dependencyهای transitively reachable وجود ندارد. نسخهٔ کامل Node در result ثبت می‌شود.

URL، مسیر، کد دلخواه یا evaluator ارسالی کاربر اجرا نمی‌شود. سقف corpus، هزار case و ۲۵۶ KiB است؛ budget مدل صفر، recurrence ممنوع و task دارای timeout و یک attempt است. این یک registry محدود از کد بررسی‌شده است، **نه sandbox سیستم‌عامل برای اجرای کد نامطمئن**. اجرای sync کد ثبت‌شده به trusted code و سقف dataset متکی است؛ آزمایش عمومیِ دلخواه نیازمند worker/process محدود جداست.

نتیجه و hash summary، evidence داور، nodeVersion و interpretation در SQLite نگه داشته می‌شوند؛ `policyApplied=false`، `financialAuthority=false` و `generalIntelligenceEstablished=false`. اتمام مأموریت یعنی اجرای ارزیاب؛ مقدار gatePassed یا امتیاز منفی در report پنهان نمی‌شود. این مجموعه‌ها مستقل یا دیده‌نشده نیستند.

رابط Mission Control انتخاب پروتکل ثابت را ارائه می‌کند و budget را صفر می‌فرستد. مصرف‌کنندهٔ مستقل Brain نیز می‌تواند با `POST /api/fbt-brain/experiments`، body شامل `protocolId` و `idempotencyKey`، به همان صف پایدار مأموریت بدهد و از `/tasks/:id` نتیجه را بخواند. این route به Intent OS وابسته نیست. توقف اضطراری/جداسازی owner از موتور فعلی اعمال می‌شوند.

## ۴. اعتبارسنجی محلی

- **۳۷۱/۳۷۱ تست منتخب Node قبول**؛ شامل تست‌های فازهای قبلی، مرز production مالی، رضایت/حذف/retention، restore، owner isolation، پروتکل پژوهش، drift و صف پایدار.
- **۸۶/۸۶ تست Vitest قبول** در شش فایل؛ شامل ۲۰ تست مسیر محدود موجود کیف پول، کنترل حافظه و فرم آزمایش.
- probe graph: **۱۱/۱۱ قبول**؛ پاسخ stateless و منع recording/recall شخصی با flags خاموش پوشش داده شد.
- probe vector/memory: **۷/۷ قبول در سرور HTTP شبیه‌سازی‌شدهٔ محلی**؛ نام «Live Qdrant» در خروجی این probe، گواهی اتصال Qdrant واقعی production نیست.
- `npm run build --ignore-scripts` قبول؛ check first paint و تولید ۳۱۴ landing page موفق. هشدار اندازهٔ بعضی chunkها باقی است و prebuildهای شبکه‌ای اجرا نشدند.
- `git diff --check` و parse/permissions/timeout workflow قبول؛ GitHub Actions واقعاً اجرا نشده است.

لاگ‌ها و diff نسبت به شروع همین turn در `.scratch/operational-phases/` هستند؛ این پوشه وارد Git نمی‌شود. کل مجموعهٔ تست مخزن اجرا نشده است. تغییرات قبلی و نامرتبط workspace حفظ شده‌اند؛ commit/push/deploy انجام نشده است.

## به‌روزرسانی پیکربندی محلی

پس از این گزارش، پیکربندی sandbox، مقداردهی DBها، راه‌اندازی worker و آزمون restart واقعی انجام و doctor محلی قبول شد. [گزارش پیکربندی](FBT-LOCAL-CONFIGURATION-FA.md) وضعیت محلی جدید را ثبت می‌کند؛ Freestyle و production همچنان تأیید نشده‌اند.

## ۵. موانع ثبت‌شده پیش از پیکربندی

`node scripts/check-fbt-brain.mjs` اجرا شد و **exit 1** داد:

- `MISSION_CONTROL_DISABLED`؛
- `MISSION_SECRET_NOT_CONFIGURED`؛
- مسیر durable DB برای memory و mission پیکربندی نشده است.

این گزارش، وضعیت همین sandbox است، نه تشخیص تنظیمات Freestyle کاربر. هیچ‌یک از live provider، volume پس از redeploy، backup/restore میزبان، مسیر امضای واقعی و receipt زنجیره در این محیط اثبات نشده‌اند. تغییر flag این واقعیت را عوض نمی‌کند.

## ۶. مسیر پذیرش روی میزبان واقعی

۱. تغییرات این branch باید ابتدا بازبینی و به‌صورت جداگانه به میزبان منتقل شوند؛ کد این turn هنوز push نشده است. پیش از migration، backup سازگار با WAL از DBها و آخرین policy/tombstone بگیرید؛ کپی سادهٔ فایل باز SQLite کافی نیست.

۲. روی Freestyle با مسیرهای volume پایدار و secret فقط در محیط سرور، worker واحد را راه‌اندازی کنید. port موجود عوض نشود. فرمان پیکربندی موجود secret را در خروجی چاپ نمی‌کند، اما اجرای آن در این turn انجام نشده است.

۳. بعد از boot و مقداردهی DBها، بررسی محلی میزبان:

```sh
cd /home/kali/fbt-preview && node scripts/check-fbt-brain.mjs --probe-storage
```

۴. برای پذیرش حافظه: رضایت صریح همان هویت، ذخیره/تصحیح، restart process، recall، حذف، snapshot restore با tombstone فعلی، opt-out و owner دوم را آزمایش کنید. سپس backup/restore واقعی را روی clone جدا بسنجید، نه روی DB زنده. هیچ تست destructive روی production به‌صورت خودکار اجرا نشده است.

۵. یک آزمایش ثبت‌شده را از رابط submit کنید؛ بستن مرورگر، restart worker، نتیجه و evidence را بررسی کنید. این آزمون provider یا AGI را ارزیابی نمی‌کند.

۶. برای مالی: ابتدا read-only RPC/fork و quote واقعی با budget مشخص، سپس wallet review و مجوز دقیق مستقل لازم است. هیچ معامله/امضا/برداشت یا تست زندهٔ مخرب از این درخواست توسعه استنباط نمی‌شود. secrets و عبارت بازیابی هرگز در چت ارسال نشوند.

۷. پذیرش آینده‌نگر و holdout فاز ۳، کنترل تمام مخازن و backup در فاز ۵، و ارزیابی مستقل/پژوهش عمومی فاز ۶ همچنان بازند. تا بسته‌شدن این دروازه‌ها، برچسب «۱۰۰٪ عملیاتی» صحیح نیست.
