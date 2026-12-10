# اتصال امن IBM Quantum — بدون قراردادن API key در سورس

## وضعیت واقعی این تغییر

- کلید ارسالی در گفت‌وگو در سورس، Git، فایل تنظیمات، تست یا فرمان‌های ابزار ذخیره/استفاده نشده است. آن کلید را افشاشده در نظر بگیرید؛ در پنل IBM آن را revoke کنید و یک کلید جدید بسازید. کلید جدید را در چت نفرستید.
- کد اتصال در `quantum/ibm_runtime.py` اضافه شده و از متغیر محیطی **سمت سرور** می‌خواند. متغیر با پیشوند `VITE_` نسازید؛ کلید هرگز نباید وارد مرورگر شود.
- اجرای پیش‌فرض فقط تنظیمات را به‌صورت آفلاین بررسی می‌کند؛ حتی SDK را import نمی‌کند.
- `--check-connection` فقط احراز هویت و فهرست metadata سخت‌افزار عملیاتی را می‌خواند. timeout پردازه ۲۵ ثانیه است. این فرمان job ارسال نمی‌کند، مدار اجرا نمی‌کند و حساب ذخیره نمی‌کند.
- CRN صریح لازم است؛ انتخاب خودکار instance یا استفاده از حساب ذخیره‌شدهٔ SDK مجاز نیست. CRN باید از instance مورد نظر در us-east کپی شود. **us-east بودن به‌تنهایی رایگان بودن پلن را اثبات نمی‌کند**؛ در پنل بررسی کنید که همان instance واقعاً Open Plan است.
- نتیجهٔ موفق فقط `credentialsVerified: true` و تعداد backendهای قابل مشاهده را نشان می‌دهد. هیچ job ID، اجرای QPU، دادهٔ مالی، مزیت کوانتومی یا رایگان‌بودن پلن را از روی آن ادعا نمی‌کنیم.
- این کد به مسیر درخواست عمومی، cron، معامله و مکمل پژوهشی مغز متصل نشده است؛ هیچ درخواست کاربر باعث مصرف سهمیه نمی‌شود. اتصال نتیجهٔ محاسبات معتبر به موتور مالی، مرحلهٔ جداگانه‌ای با شواهد دارایی/زمان و ارزیابی خارج از نمونه است.

## کد واقعی احراز هویت

کلاس رسمی با مقادیر متغیر محیطی مقداردهی می‌شود؛ هیچ کلید ثابتی در کد نیست:

```python
from qiskit_ibm_runtime import QiskitRuntimeService

service = QiskitRuntimeService(
    channel="ibm_quantum_platform",
    token=token,       # IBM_QUANTUM_API_KEY، فقط از محیط سرور
    instance=instance # IBM_QUANTUM_INSTANCE_CRN، صریح و اعتبارسنجی‌شده
)
backends = service.backends(operational=True, simulator=False)
```

کد اصلی خطاهای SDK و خروجی آن را به کاربر بازتاب نمی‌دهد؛ پیام خطا ممکن است اطلاعات محرمانه داشته باشد. خروجی فقط JSON با schema و کدهای ثابت است. ذخیرهٔ credential با `save_account()` انجام نمی‌شود.

## راه‌اندازی روی VM خودتان

ابتدا کد شاخهٔ جاری را مطابق روش قبلی روی VM به‌روزرسانی کنید؛ این محیط به shell آن VM دسترسی مستقیم ندارد. سپس داخل مسیر پروژه، با Bash اجرا کنید:

```bash
cd /home/kali/fbt-preview
python3 -m venv .venv
.venv/bin/python -m pip install -r quantum/requirements-ibm.txt

read -r -s -p "NEW IBM API key: " IBM_QUANTUM_API_KEY
printf '\n'
export IBM_QUANTUM_API_KEY
read -r -p "Open Plan instance CRN: " IBM_QUANTUM_INSTANCE_CRN
export IBM_QUANTUM_INSTANCE_CRN

# بدون شبکه و بدون job؛ فقط قالب تنظیمات
.venv/bin/python quantum/ibm_runtime.py

# اختیاری: احراز هویت/metadata، بدون اجرای مدار
.venv/bin/python quantum/ibm_runtime.py --check-connection

# پاک‌کردن از محیط همین shell پس از بررسی
unset IBM_QUANTUM_API_KEY IBM_QUANTUM_INSTANCE_CRN
```

اگر `.venv` موجود است از محیط پایتون مناسب موجود استفاده کنید و آن را حذف/بازنویسی نکنید. API key جدید را فقط در prompt مخفی وارد کنید؛ آن را در دستور `export ...=کلیدواقعی` تایپ نکنید تا وارد shell history نشود. CRN از صفحهٔ Instances و کلید از تنظیمات IBM گرفته می‌شود؛ هر دو را روی VM وارد کنید، نه در چت.

متغیرها فقط تا پایان همان shell باقی می‌مانند. برای نگهداری بعدی از secret manager یا تنظیمات امن process manager خودتان استفاده کنید. فایل نمونهٔ فاقد کلید `quantum/ibm.env.example` است؛ فایل محلی احتمالی `.env.ibm-quantum` در Git نادیده گرفته می‌شود، اما CLI خودکار آن را نمی‌خواند. هرگز فایل دارای مقدار واقعی را commit نکنید.

## تست و محدودیت تأیید

```bash
python3 -m unittest discover -s quantum -p 'test_ibm_runtime.py' -v
```

۱۰ تست آفلاین موفق: نبود کلید/CRN، جلوگیری از instance خودکار، رد CRN نامناسب، عدم نمایش secret، فراخوانی دقیق SDK فقط برای metadata، خطای SDK، timeout و محدودکردن خروجی پردازه.

نسخه‌های `qiskit==2.6.3` و `qiskit-ibm-runtime==0.52.1` در محیط موقت نصب و import شدند؛ وجود پارامترهای `channel`، `token` و `instance` و متد `backends` بررسی شد. **هیچ احراز هویت زنده، job، مصرف QPU یا استقرار روی VM کاربر در این مرحله انجام نشده است.**

مراجع رسمی API:
- https://quantum.cloud.ibm.com/docs/en/ibm-quantum-compute/hello-world
- https://quantum.cloud.ibm.com/docs/en/api/qiskit-ibm-runtime/qiskit-runtime-service
