# اتصال Open Quantum با Client ID / Client Secret

## نتیجهٔ بررسی مستندات رسمی

طبق https://docs.openquantum.com/core-sdk/authentication/ مقدار `s_…` همان **Client ID عمومی** است، نه API key سوم. همراه آن Client Secret همان SDK key لازم است. تغییر نام یا حدس‌زدن پیشوند انجام نمی‌دهیم؛ جفت جدید را دقیقاً از پنل بردارید.

Secret فرستاده‌شده در چت را تعویض کنید؛ مقادیر واقعی گفت‌وگو در کد، تست، Git یا فرمان‌های اجرا قرار نگرفته‌اند و با آن‌ها احراز هویت نشده است. کلید IBM هم در این اتصال استفاده نمی‌شود.

## اتصال واقعی کد و حدود آن

- `server/openQuantumClient.js`: آداپتور **Node سمت سرور**، بدون پایتون، بستهٔ جدید یا پردازهٔ دائمی. هم در اپ Express روی VM و هم در همان ورودی serverless قابل استفاده است.
- OAuth2 `client_credentials` به endpoint رسمی هویت، سپس GET metadata دستگاه‌ها. آدرس‌ها و shape پاسخ با کد SDK رسمی `openquantum-sdk==1.2.3` نصب‌شده و مستندات بررسی شده‌اند. خود SDK در dependencyهای production اضافه نشده است.
- فقط این دو متغیر از محیط خوانده می‌شوند:

```dotenv
OPENQUANTUM_CLIENT_ID=
OPENQUANTUM_CLIENT_SECRET=
```

- مقدار واقعی باید در تنظیمات خصوصی میزبان باشد، نه فایل سورس یا متغیر با پیشوند `VITE_`.
- URLهای اختیاری SDK، حساب ذخیره‌شده یا توکن جایگزین خوانده نمی‌شوند. فقط originهای رسمی ثابت استفاده می‌شوند و redirect رد می‌شود؛ Secret به URL دلخواه یا redirect ارسال نمی‌شود.
- هر درخواست حداکثر ۴ ثانیه (سقف قابل تنظیم ۵ ثانیه) و پاسخ حداکثر ۲۵۶ KiB است. دو مرحله روی‌هم معمولاً سقف ۸ ثانیه دارند؛ نه polling و نه انتظار برای صف QPU.
- access token فقط در همان فراخوانی در حافظه است؛ در پاسخ، cache عمومی، فایل یا log ذخیره نمی‌شود. متن خطاهای بیرونی نیز بازتاب داده نمی‌شود.
- فقط شناسهٔ معتبر، short code، پذیرش job و `spark_available` برای ردیف‌هایی با نوع صریح QPU نمایش داده می‌شود؛ شبیه‌ساز به‌عنوان سخت‌افزار واقعی شمرده نمی‌شود. پاسخ حداکثر ۵۰ ردیف و در صورت pagination نمونهٔ محدود است.
- **`spark_available` به معنی اعتبار رایگان حساب شما نیست.** طبق مدل SDK، این فیلد وجود miner عمومی اخیر را نشان می‌دهد، مستقل از وضعیت دستگاه. وجود آن به تصمیم مالی یا اجازهٔ ارسال job تبدیل نشده است.

## مسیرهای متصل به اپ موجود

هر دو مسیر با همان router در `server/app.js` نصب شده‌اند؛ ورودی serverless نیز همان اپ را import می‌کند:

| روش و مسیر | رفتار |
|---|---|
| `GET /api/research/openquantum/status` | فقط قالب تنظیمات، بدون هیچ تماس با ارائه‌دهنده |
| `POST /api/research/openquantum/check` | بررسی صریح احراز هویت و metadata، بدون ارسال job |

هر دو **فقط برای اپراتور** و نیازمند `Authorization: Bearer <CRON_SECRET>` موجودِ استقرارند. CRON_SECRET، Client Secret ارائه‌دهنده نیست. query string، پارامتر body و خود Client Secret مجوز این مسیرها محسوب نمی‌شوند. اگر CRON_SECRET تنظیم نشده باشد مسیر 503 و اگر مجوز نامعتبر باشد 401 می‌دهد. هیچ کلید مدیریتی در مرورگر قرار ندهید.

درخواست‌های هم‌زمان بررسی، داخل هر پردازه ادغام می‌شوند و بین تلاش‌های جدید حداقل ۳۰ ثانیه فاصله است. این قفل **توزیع‌شده نیست** و روی همهٔ instanceهای serverless سهمیهٔ سراسری ایجاد نمی‌کند؛ مسیر عمومی یا زمان‌بندی خودکار برای این کار اضافه نشده است.

تمام پاسخ‌ها `private, no-store` هستند. مسیر ارسال job، خرید اعتبار، شارژ خودکار، مدار دلخواه یا اجرای معامله وجود ندارد.

## راه ساده برای بررسی روی سرور، بدون HTTP مدیریتی

از Node 22 یا بالاتر استفاده کنید. کد جدید شاخهٔ جاری باید روی همان میزبان دریافت شده باشد. در Bash داخل پوشهٔ پروژه:

```bash
read -r -p "NEW Open Quantum Client ID (s_...): " OPENQUANTUM_CLIENT_ID
export OPENQUANTUM_CLIENT_ID
read -r -s -p "NEW Open Quantum Client Secret: " OPENQUANTUM_CLIENT_SECRET
printf '\n'
export OPENQUANTUM_CLIENT_SECRET

# فقط بررسی آفلاین قالب متغیرها
node scripts/check-openquantum.mjs

# احراز هویت و metadata؛ بدون job، بدون مصرف اعتبار اجرای مدار
node scripts/check-openquantum.mjs --check-connection

unset OPENQUANTUM_CLIENT_ID OPENQUANTUM_CLIENT_SECRET
```

Secret جدید را در prompt مخفی وارد کنید، نه در متن دستور یا چت. خروجی CLI هیچ‌یک از دو مقدار، توکن یا متن خطای ارائه‌دهنده را چاپ نمی‌کند. این روش موقت است و با پایان shell از محیط حذف می‌شود؛ env پردازهٔ در حال اجرای وب را هم تغییر نمی‌دهد. برای فعال‌کردن مسیرهای وب، متغیرها باید در محیط همان پردازهٔ API تنظیم و آن پردازه مجدداً راه‌اندازی شود.

در صورت نگهداری فایل محلی با دسترسی 600، نام `.env.openquantum` در Git نادیده گرفته می‌شود و Node می‌تواند آن را فقط برای CLI بخواند:

```bash
node --env-file=.env.openquantum scripts/check-openquantum.mjs --check-connection
```

فایل نمونهٔ **فاقد مقدار** در `quantum/openquantum.env.example` است. وب‌سرور خودکار این فایل را نمی‌خواند؛ تنظیمات امن میزبان مرجع محیط وب است. پس از بازگشت به Vercel، متغیرها را در Environment Variables همان پروژه ثبت و redeploy کنید؛ فایل VM و نصب پایتون لازم نیست منتقل شوند. ابزار اتصال Vercel یا تنظیمات واقعی پروژه در این تغییر دست‌کاری نشده‌اند.

## چه چیزی هنوز انجام نشده؟

این تغییر **اجرای واقعی QPU را فعال یا تأیید نمی‌کند**. نتیجهٔ اتصال موفق به معنی `credentialsVerified: true` و دریافت metadata است؛ همچنان:

```json
{
  "qpuExecutionVerified": false,
  "freeCreditsVerified": false,
  "jobSubmissionEnabled": false,
  "financialResearchConnected": false,
  "canExecute": false,
  "canSign": false,
  "canMoveFunds": false
}
```

علت بسته‌بودن ارسال job: مستندات رسمی `JobSubmissionConfig` پیش‌فرض `auto_approve_quote=True` و plan/queue خودکار را معرفی می‌کنند. Public Compute لزوماً مجوز استفادهٔ رایگان از موجودی شخص نیست. تا موجودی Spark حساب، قیمت دقیق quote، نوع backend، پلن public و سقف مصرف رایگان کنترل نشده‌اند، wrapper یک‌مرحله‌ای `submit_job` را فراخوانی نمی‌کنیم. هیچ fallback به موجودی خریداری‌شده یا پرداختی وجود ندارد.

آزمایش Bell روی QPU فقط پس از این کنترل‌ها می‌تواند دسترسی سخت‌افزاری را اثبات کند؛ حتی نتیجهٔ موفق آن، سودآوری یا دقت تحلیل بازار را ثابت نمی‌کند. هیچ دادهٔ کیف پول یا استراتژی محرمانه به Public Compute ارسال نشده است.

## تست‌ها و تأیید استقرار

```bash
node --test test/openquantum-connection.test.mjs
```

تست‌ها کاملاً تزریقی و بدون کلید واقعی‌اند: فرم رسمی OAuth، origin ثابت، رد redirect، نشت‌نکردن کلید/توکن/خطا، پاسخ بزرگ، timeout، رد simulator و هویت نامعتبر، احراز هویت اپراتور، cooldown و نبود مسیر ارسال job. ۲۱ تست جدید اتصال و در مجموع **۹۱ تست Node** با آزمون‌های رگرسیون پژوهش/کوانتوم/ایمنی موفق شدند. `npm run build` نیز موفق است: first-paint برابر **1859.75 KB** زیر بودجهٔ **1860 KB** و ۳۱۴ صفحهٔ landing؛ هشدار chunkهای lazy بزرگ همچنان وجود دارد. نصب/import و قراردادهای SDK رسمی به‌صورت محلی بررسی شدند؛ احراز هویت زنده با کلیدهای کاربر انجام نشده است.

CI `report-evidence.yml` این تست‌ها را کنار گیت‌های پژوهش و ایمنی قبلی اجرا می‌کند. push سورس، اثبات به‌روزشدن VM فعلی یا سلامت حساب نیست؛ برای استقرار باید commit نسخهٔ عمومی و خروجی check مجاز جداگانه بررسی شوند.

### مراجع

- https://docs.openquantum.com/core-sdk/quickstart/
- https://docs.openquantum.com/core-sdk/authentication/
- https://docs.openquantum.com/core-sdk/overview/
- https://docs.openquantum.com/core-sdk/job-submission/

## نمایش نتیجهٔ واردشده در برنامه

مسیر مستقل و فقط‌خواندنیِ نمایش counts اکنون وجود دارد: `/api/research/openquantum/result` و پنل «نتیجهٔ آزمایش Open Quantum» در کورتکس. این مسیر credential نمی‌خواهد و از ارائه‌دهنده job دریافت نمی‌کند. جزئیات و محدودیت‌ها در [راهنمای اتصال نتیجه](OPENQUANTUM-RESULT-INTEGRATION-FA.md) آمده است؛ این تغییر، adapter احراز هویت قبلی را به منبع مالی یا مسیر اجرای job تبدیل نمی‌کند.
