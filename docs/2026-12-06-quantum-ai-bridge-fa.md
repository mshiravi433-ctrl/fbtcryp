# هوش مصنوعی FBT، کوانتومی و رایگان — راهنمای عملی
### Google Colab · IBM Quantum · Amazon Braket
**۶ دسامبر ۲۰۲۶ — شاخهٔ `arena/f75a334e-fbtcryp`** · بازبینی ۲: بودجهٔ CPU + ارزیابی ماینینگ

---

## ۰ · جواب کوتاه

«کوانتومی کردن هوش مصنوعی» یک دکمه ندارد. کاری که واقعاً می‌شود کرد و در همین
ریپو انجام شده، این است:

> ویژگی‌های بازار → یک **حالت کوانتومی** → اندازه‌گیری ⟨Z⟩ → یک **سیگنال توصیفی**
> که کنار بقیهٔ شواهد به موتور AI پروژه داده می‌شود؛ همهٔ اینها رایگان، روی
> شبیه‌ساز، و با امکان فرستادن **یک** مدار به QPU واقعی وقتی داده شد.

سه قطعه اضافه شد:

| فایل | نقش | وابستگی |
|---|---|---|
| `quantum/fbt_quantum.py` | شبیه‌ساز statevector دقیق + بک‌تست walk-forward + خروجی patch | **هیچ** (فقط stdlib) |
| `quantum/FBT_Quantum_AI_Bridge.ipynb` | همان مسیر در Colab، با Qiskit/Aer و Braket و IBM | Qiskit اختیاری |
| `server/quantumBridge.js` | اعتبارسنجی patch + تبدیل به شواهد `orchestrator` + سنسور مغز مرکزی | هیچ (ESM خالص) |

و دو چیز که **عمداً** نیست: «پیش‌بینی قیمت» و «مزیت کوانتومی». دلیلش را در §۶
با عدد نشان می‌دهیم.

---

## ۱ · دو دقیقه تئوری، بدون اغراق

### ۱.۱ «کوانتومی کردن» سه معنی کاملاً متفاوت دارد

| معنی | چه چیزی می‌خواهد | امروز واقعی است؟ |
|---|---|---|
| **الف) شبیه‌سازی کوانتومی** | مدل‌های فیزیک/شیمی را با QPU حساب کن | ✅ بله — تنها کاربرد اثبات‌شدهٔ «مزیت» |
| **ب) لایهٔ کوانتومی در مدل** (QML، reservoir، kernel) | یک مدار داخل pipeline یادگیری | 🟡 ممکن، ولی روی دادهٔ کم‌بعد معمولاً بهتر از کلاسیک نیست |
| **ج) «LLM کوانتومی»** | چت/استدلال روی QPU | ❌ نه — حافظه و عمق مدار امروز جواب نمی‌دهد |

ما مسیر **(ب)** را با صداقت کامل پیاده کردیم و هر سه مسیر اجرا را گذاشتیم.
هر کسی به شما بگوید «مدل من را کوانتومی کردم و بهتر شد»، باید مثل §۶ عدد
holdout و خط پایه نشان بدهد.

### ۱.۲ مدار ما چه می‌کند؟

```
φ_i  = π · (feature_i + 1) / 2          ← ۸ ویژگی بازار در بازهٔ [-1, 1]
|ψ⟩  = ( RX(φ_i/2) ⊗ … ) · U_ent · … · ( RY(φ_i) ⊗ … ) |0…0⟩
U_ent = CZ ring  +  CNOT ladder  +  RX(jitter·φ_i)      × layers
خوانش = ⟨Z_i⟩ برای هر کیوبیت → score = Σ w_i ⟨Z_i⟩  (w از seed، تکرارپذیر)
```

- **n = ۶ کیوبیت** پیش‌فرض است: ۶۴ دامنه، شبیه‌سازی در چند میلی‌ثانیه، و کافی
  برای فرستادن به QPU رایگان بدون سوختن سهم ماه.
- گیت‌ها از یک تابع (`gate_plan`) می‌آیند؛ **همان** نقشه هم در شبیه‌ساز، هم در
  Qiskit، هم در Braket، هم روی IBM اجرا می‌شود. اگر دو مسیر دو مدار بسازند،
  مقایسهٔ سخت‌افزار و شبیه‌ساز بی‌معنی می‌شود (این باگ را در همین کار گرفتیم و
  در §۷ توضیح داده شده).
- آنتروپی Rényi-2 هم گزارش می‌شود: یعنی «حالت واقعاً درهم‌تنیده است یا فقط
  چند چرخش جدا از هم؟» — بدون این عدد، اسم «کوانتومی» تزئینی است.

### ۱.۳ برچسب‌ها: هیچ نگاه به آینده

| چیز | از کجا می‌آید |
|---|---|
| ویژگی‌های پنجرهٔ `t` | کندل‌های `0 … t` |
| برچسب آموزش | `close[t] → close[t+1]` |
| نرمال‌سازی رگرسیون کلاسیک | فقط آمار نیمهٔ **اول** |
| وزن‌های خوانش آموزش‌دیده | فقط نیمهٔ **اول** |
| گزارش نهایی | نیمهٔ **دوم** (holdout) |

---

## ۲ · مسیر اول: Google Colab (رایگان، بدون کارت)

```python
# در Colab: Runtime → Change runtime type → CPU (GPU لازم نیست)
!git clone --depth 1 https://github.com/mshiravi433-ctrl/fbtcryp.git
%cd fbtcryp
!python3 quantum/fbt_quantum.py --demo --json /tmp/report.json --patch /tmp/patch.json
```

یا مستقیم نوتبوک آماده را باز کنید (۲۰ سلول، همه اجرا و تست شده):

```
quantum/FBT_Quantum_AI_Bridge.ipynb
```

چه چیزی داخلش هست: کلون/استفادهٔ چک‌اوت محلی، نصب اختیاری Qiskit، دادهٔ واقعی
CoinGecko (با fallback ساختگیِ **برچسب‌دار**)، بک‌تست، سه نمودار، مقایسهٔ
Qiskit/Aer، مسیر IBM، مسیر Braket و در آخر ساخت ردیف شواهد برای موتور AI.

**محدودیت واقعی Colab:** session موقت است (فایل‌ها می‌پرند)، RAM رایگان ~۱۲GB و
زمان اجرا محدود. برای ۱۴ کیوبیت (۱۶۳۸۴ دامنه) هنوز راحت است؛ برای ۲۰+ کیوبیت
باید به شبیه‌ساز ابری (SV1 تا ۳۴ کیوبیت) بروید.

---

## ۲٫۵ · محدودیت CPU: چرا «قوی‌تر» شده ولی سنگین‌تر نه

سهم Hobby این پروژه **۴ ساعت Fluid Active CPU در ۳۰ روز** است (~۴۸۰ ثانیه در روز)؛
همان سقفی که در ۱۰ نوامبر حساب را مکث کرد. پس هر چیزی که اضافه می‌شود باید
سهمش از این سقف را **با عدد** بگوید. اندازه‌گیری شده (`quantum/measure_cpu.py`):

| کاری که اجرا می‌شود | CPU | دیوار | ترجمه به سهم روزانه |
|---|---|---|---|
| گزارش کامل با عرضِ حاکم (۸ کیوبیت، ۳۹۹ پنجره) | **۰٫۸۲ ثانیه** | ۰٫۸۲ ثانیه | ۰٫۱۷ ٪ |
| همان با بودجهٔ تنگ (`--max-work 2M`، عرض ۶) | ۰٫۳۰ ثانیه | ۰٫۳۰ ثانیه | ۰٫۰۶ ٪ |
| همان با بودجهٔ ۴۰M (عرض ۱۰) | ۳٫۳ ثانیه | ۳٫۳ ثانیه | ۰٫۶۹ ٪ |
| یک مدار ۸ کیوبیتی (یک پنجره) | ۰٫۷ میلی‌ثانیه | — | ناچیز |
| یک مدار ۱۲ کیوبیتی | ۲۲ میلی‌ثانیه | — | ناچیز |
| فقط ویژگی‌ها، بدون مدار | ~۰ میلی‌ثانیه | — | ناچیز |

### قانونی که این جدول را تضمین می‌کند

1. **هیچ‌کدام از این‌ها در مسیر یک درخواست کاربر نیست.** فقط CLI، cron، Colab یا
   GitHub Action. یک GET عمومی با این هزینه، سهم ماه را در ~۵۸۰ درخواست می‌سوزاند.
2. **هر اجرا یک سقف کار دارد** (`max_work`، پیش‌فرض ۸ میلیون = ~۰٫۸ ثانیه).
3. **حاکمِ عرض** (`choose_width`) بزرگ‌ترین عرضی را انتخاب می‌کند که در سقف جا شود —
   نه بزرگ‌ترین عرضی که «خوب است». برای ۳۹۹ پنجره: بودجهٔ ۲M → عرض ۶، ۸M → عرض ۸، ۴۰M → عرض ۱۰.
4. **اگر بودجه تمام شود، patch برچسب می‌خورد** (`budget_approx` + `provenance.exact:false`)
   و سمت Node آن را `degraded` می‌خواند، نه `observed`. هیچ عددی به‌جای «نمی‌دانم» جا نمی‌زند.
5. **سقف سخت قبل از انفجار نمایی:** `MAX_QUBITS = 12` و `STATE_BUDGET = 2¹⁶` دامنه؛
   بیش از آن `ValueError` می‌دهد، نه این‌که سرور را قفل کند.

### «قوی‌تر» دقیقاً چه چیزی خرید؟

| کار | کیفیت | هزینه |
|---|---|---|
| چند عرض مدار در **یک** مدار (۴/۶/۸/۱۰) | می‌بینی عرض بیشتر واقعاً چیزی می‌خرد یا نه | ~۱٫۳× بزرگ‌ترین عرض، نه جمع همه |
| `z_expectations` جفت‌محور | همان عدد تا ۱e-۱۲ | ~۲× سریع‌تر |
| `quality_from_widths` | بنچمارک هر عرض + انتخاب روی نیمهٔ اول | صفر (همان داده) |
| `cheap_readout` | گزارش ناقص نمی‌ماند | پنجره‌های باقی‌مانده ارزان |
| `verify_with_qiskit` روی ۸ و ۱۰ کیوبیت | اختلاف ۵×۱۰⁻¹⁶ با Aer | فقط محلی |

**و این «قوی‌تر» چه چیزی نخرید:** روی همین نمونه، عرض ۱۰ (۳٫۳ ثانیه) Brier
۰٫۲۶۶۱ داد و عرض ۸ (۰٫۸ ثانیه) ۰٫۲۶۶۵ — یعنی ۴ برابر CPU برای ۰٫۰۰۰۴ بهتر،
و هیچ‌کدام از `alwaysLong` (۰٫۲۵) بهتر نبودند. حاکمِ بودجه عمداً همین را قابل‌دیدن می‌کند.

## ۳ · مسیر دوم: IBM Quantum (رایگان)

### ۳.۱ سهم رایگان دقیقاً چقدر است؟

- **Open Plan: حدود ۱۰ دقیقه runtime در هر ۲۸ روز** — بدون کارت اعتباری.
- از ۱۶ مارس ۲۰۲۶: اگر ۲۰ دقیقه استفاده کرده باشید، می‌توانید یک‌بار ۱۸۰ دقیقه
  برای ۱۲ ماه بعد درخواست کنید.
- صف آزاد است، و Open Plan نمی‌تواند session بسازد (فقط job).

> ۱۰ دقیقه یعنی چی؟ یک مدار ۶ کیوبیتی ۴۶ گیتی چند صدم ثانیه runtime است.
> با ۱۰ دقیقه می‌شود صدها اجرای کوچک کرد — ولی اگر حلقهٔ ۴۰۰ پنجره‌ای بک‌تست
> را به QPU بفرستید، یک اجرا کل سهم ماه را می‌خورد. **پس فقط یک مدار بفرستید.**

### ۳.۲ حساب و توکن

```bash
# 1) حساب رایگان: https://quantum.cloud.ibm.com
# 2) API key 44 کاراکتری از داشبورد → Home
export QISKIT_IBM_TOKEN="..."          # هرگز commit نشود
export QISKIT_IBM_INSTANCE="..."       # CRN یا نام instance (Open Plan)
```

### ۳.۳ اجرا از همین ریپو

```bash
pip install qiskit qiskit-ibm-runtime

# بدون --confirm-cost اجرا نمی‌شود (نگهبان هزینه، عمدی)
python3 quantum/fbt_quantum.py --demo --qpu ibm --shots 1024 --confirm-cost
# → hardware: { backend, jobId, counts, z, score, pUp }
```

داخل کد (`run_on_ibm`):

```python
service = QiskitRuntimeService(channel="ibm_quantum_platform", token=..., instance=...)
backend = service.least_busy(operational=True, simulator=False)
isa     = transpile(qc_from_gate_plan, backend=backend, optimization_level=1)
sampler = Sampler(mode=backend)          # qiskit-ibm-runtime ≥ 0.50: executor_sampler
sampler.options.default_shots = 1024
job = sampler.run([isa])
counts = job.result()[0].data.meas.get_counts()
```

### ۳.۴ مقایسه با شبیه‌ساز — تنها چیزی که اهمیت دارد

```bash
python3 quantum/fbt_quantum.py --demo --json /tmp/r.json          # شبیه‌ساز
python3 quantum/fbt_quantum.py --demo --qpu ibm --confirm-cost    # سخت‌افزار
```

اگر ⟨Z⟩ سخت‌افزار با شبیه‌ساز فاصلهٔ زیادی داشت، **سه** علت ممکن است و هر سه
قابل تشخیص‌اند:

1. **نویز دستگاه** — طبیعی؛ با DD و twirling کم می‌شود، صفر نمی‌شود.
2. **خطای ترجمه** — `transpile` گیت‌های ما را به گیت بومی می‌شکند؛ `optimization_level=1` را عوض نکنید مگر بدانید چه می‌کنید.
3. **جابه‌جایی بیت‌ها (endianness)** — همان باگی که در §۷ گرفتیم.

---

## ۴ · مسیر سوم: Amazon Braket

### ۴.۱ چه چیزی رایگان است و چه چیزی نه

| بخش | هزینه |
|---|---|
| `LocalSimulator` (داخل SDK) | **همیشه رایگان**، حتی بدون حساب AWS |
| SV1 / DM1 / TN1 (شبیه‌ساز ابری) | ۱ ساعت در ماه در Free Tier **۱۲ ماه اول** حساب‌های قدیمی؛ حساب‌های بعد از جولای ۲۰۲۵ با اعتبار ۲۰۰ دلاری |
| QPU (IonQ / Rigetti / IQM / QuEra) | `$0.30` هر task + هر shot از `$0.000425` تا `$0.08` |

محاسبهٔ واقع‌گرایانه: **IonQ Forte، ۱۰۰۰ شات ≈ ۸۰ دلار**. Free Tier شامل QPU
**نیست**. اگر هدف یادگیری است، `LocalSimulator` را بزنید و تمام.

### ۴.۲ اجرا

```bash
pip install amazon-braket-sdk
python3 quantum/fbt_quantum.py --demo --qpu braket --shots 1024 --confirm-cost
#   ← بدون --device-arn: شبیه‌ساز محلی رایگان
#   ← با --device-arn: QPU (نیاز به BRAKET_S3_BUCKET و بودجه)
```

```python
from braket.circuits import Circuit
from braket.devices import LocalSimulator
from braket.aws import AwsDevice

circ = Circuit()
for kind, a, b in gate_plan(n, angles):      # همان نقشهٔ Qiskit
    {"ry": circ.ry, "rx": circ.rx, "rz": circ.rz,
     "cz": circ.cz, "cx": circ.cnot}[kind](a, b)

counts = LocalSimulator().run(circ, shots=4096).result().measurement_counts
# QPU: AwsDevice("arn:aws:braket:us-east-1::device/qpu/ionq/Forte-1").run(circ, s3_location=(bucket, "fbt-quantum"), shots=200)
```

### ۴.۳ سه تلهٔ Braket

1. **S3 اجباری است** برای QPU؛ بدون bucket، task ساخته نمی‌شود.
2. **منطقه:** دستگاه‌های IonQ/Rigetti در `us-east-1` هستند؛ SDK خودش session می‌سازد ولی نتیجه در همان منطقه است.
3. **نویز و صف:** یک task ممکن است ساعت‌ها در صف بماند. برای مقایسهٔ منصفانه، `shots` را مثل شبیه‌ساز بگذارید و اختلاف را به نویز نسبت بدهید — نه به «هوش کوانتومی».

---

## ۵ · وصل کردن به موتور AI خود FBT

این بخش، همان «اضافه کردن» است. لایهٔ کوانتومی یک ردیف شواهد می‌سازد که
`buildEvidenceBlock` در `server/aiOrchestrator.js` آن را به مدل زبانی می‌دهد:

```
- quantum_readout [observed] via quantum.statevector: {"symbol":"BTCUSDT","action":"lean_long",...}
```

### ۵.۰ راه دوم (توصیه‌شده): سنسور مغز مرکزی

موتور AI این پروژه از قبل یک نقطهٔ اتصال دارد: `createCentralBrain({ cortexReader })`.
مغز سنسور را **فقط** برای پرسش‌های بازار صدا می‌زند، در مرحلهٔ ۱۱ (`11_CORTEX_READ`) —
یعنی **بعد** از تصمیم، نه قبلش. خطای سنسور هم جواب را ساقط نمی‌کند.

```js
import { readFileSync } from 'node:fs';
import { createCentralBrain } from './src/lib/intent-ai/orchestrator/centralBrain.js';
import { createQuantumCortexReader } from './server/quantumBridge.js';

const brain = createCentralBrain({
  cortexReader: createQuantumCortexReader({
    loadPatch: () => JSON.parse(readFileSync('quantum/fixtures/quantum-patch-sample.json', 'utf8'))
  })
});

const out = await brain.run({ owner: 'u1', message: 'analyze the market trend for BTC' });
// out.cortex = { consulted: true, read: { usable: true, directional: 'lean_long',
//                 regime: 'entangled', discrimination: null, ... } }
```

این سه چیز در `test/quantum-cortex-wiring.test.js` **اندازه‌گیری** شده‌اند:

| ویژگی | نتیجه |
|---|---|
| با سنسور | `cortex.consulted === true`، خوانش قابل‌استفاده |
| بی‌سنسور | `cortex.consulted === false` — نبودش وضعیت عادی است |
| پاسخ متنی | **دقیقاً یکی** در هر دو حالت ⇒ سنسور افزایشی است، نه دخالت‌گر |
| سنسور خراب | جواب سالم؛ دلیل در `cortex.read.reason` |

> `discrimination` را عمداً `null` می‌فرستیم. در قرارداد مغز این عدد یعنی
> «جداییِ اندازه‌گیری‌شده» و ما آن را نداریم؛ عدد ساختگی بدتر از `null` است.

### ۵.۱ سمت Node

```js
import { quantumEvidence, describeQuantumPatch, validateQuantumPatch } from './server/quantumBridge.js';
import patch from './quantum/fixtures/quantum-patch-sample.json' with { type: 'json' };

validateQuantumPatch(patch);          // پرتاب می‌کند اگر شکل/قانون غلط باشد
quantumEvidence(patch);               // [{ facetId: 'quantum_readout', status: 'observed', ... }]
describeQuantumPatch(patch);          // یک جملهٔ فارسی برای UI
```

### ۵.۲ تزریق در orchestrator (HTTP)

```bash
curl -s http://localhost:8787/api/v1/ai/orchestrator/run \
  -H 'content-type: application/json' \
  -d '{"message":"سیگنال کوانتومی امروز چه می‌گوید؟","evidence":[ ...ردیف بالا... ]}'
```

### ۵.۳ چه چیزی از patch عبور می‌کند و چه چیزی نه

`server/quantumBridge.js` **قبل** از رسیدن به مدل، این‌ها را رد می‌کند:

| بررسی | خطا |
|---|---|
| `schema` اشتباه | `PATCH_SCHEMA_MISMATCH` |
| عدد غایب/غیر متناهی | `READOUT_NOT_MEASURED` |
| `score` بیرون از [-1,1] یا `pUp` بیرون از [0,1] | `*_OUT_OF_RANGE` |
| `action` ناشناخته | `ACTION_UNKNOWN` |
| بردار ⟨Z⟩ خارج از بازه یا طول ۱ یا ۱۵+ | `Z_*` |
| `laws.canExecute / canSign / canMoveFunds` هر چیزی جز `false` | **`LAW_VIOLATION`** |
| `exact !== true` و بدون `shots` | `PROVENANCE_UNVERIFIABLE` |

یعنی حتی اگر یک فایل patch دست‌کاری‌شده بگوید «اجازهٔ معامله دارم»،
`LAW_VIOLATION` می‌خورد و ردیف `unavailable` می‌شود — نه اینکه سرویس اجرا کند.

### ۵.۴ چرا این «کوانتومی کردن» واقعی است، نه تزئینی

- عدد از یک اندازه‌گیری می‌آید (statevector دقیق، یا counts واقعی).
- نرخ درست‌بودن در holdout گزارش می‌شود و **قابل انتخاب نیست**.
- اگر کوانتوم از خط پایهٔ کلاسیک بدتر بود، همان را می‌نویسیم (بخش §۶).
- شواهد برچسب `descriptiveOnly: true` دارد؛ مدل حق ندارد آن را به توصیه تبدیل کند.

---

## ۶ · نتیجهٔ صادقانه: عددها

اجرای روی سری ساختگی ۴۲۰ کندلی (`--demo`، seed ثابت) — همان چیزی که در
`quantum/fixtures/quantum-report-sample.json` است:

```
windows: 399 · holdout: 200 · widths: 4/6/8 · display: 8 · gates: 62 · dim: 256
budget: 6.33M work · 399 exact · 0 approx · 0.68s
```

| خط (holdout) | hitRate | Brier |
|---|---|---|
| quantum q4 | 0.525 | 0.275 |
| quantum q6 | 0.515 | 0.266 |
| quantum q8 | 0.515 | 0.267 |
| classicalLogistic (همان ویژگی‌ها) | 0.520 | 0.278 |
| **alwaysLong** | 0.525 | **0.250** |

سه چیز از این جدول بیرون می‌آید و هر سه در `patchBullet` گزارش می‌شوند:

1. عرض بیشتر ≈ بدون تغییر: q4 → q8 فقط ۰٫۰۰۸ Brier بهتر، و q6 از q8 بهتر است.
2. کوانتوم از رگرسیون کلاسیک روی همان ویژگی‌ها کمی بهتر است (۰٫۲۶۶ در برابر ۰٫۲۷۸)
   — که طبیعی است، چون حالت ۲۵۶-بعدی فضای بیشتری از ۸ ویژگی خام دارد.
3. **از alwaysLong بدتر است.** یعنی این سیگنال هنوز چیزی بیش از «بازار صعودی بود»
   نمی‌گوید. `alwaysLong` روی یک سری ساختگیِ صعودی، خط پایهٔ سختی است — و همین
   چیزی است که باید شکستش می‌دادیم و ندادیم.

روی نمونهٔ ۱۶۰ کندلی با نوسان رژیمی، کوانتوم در Brier از کلاسیک بهتر بود — یعنی
در یک نمونه برنده و در نمونهٔ دیگر بازنده. **یک نمونه هیچ چیز را ثابت نمی‌کند.**

**ترجمهٔ این جدول:**

1. هیچ‌کدام از این خط‌ها «پیش‌بینی قیمت» نیستند؛ hitRate ۰٫۵۲ روی ۴۰۰ نمونه یعنی «تقریباً سکه انداختن».
2. Brier ۰٫۲۵ همان عدد یک سکهٔ منصفانه است. مدلی که از این بهتر نباشد، سیگنال ندارد.
3. کالیبراسیون holdout نشان می‌دهد اطمینان مدل **بیش‌برآورد** است (بازهٔ ۰٫۸۰ پیش‌بینی، ۰٫۴۴ واقعیت) — و همین را گزارش می‌کنیم، پنهانش نمی‌کنیم.
4. بنابراین این لایه امروز **یک ورودی توضیحی** است، نه موتور سود. برای QPU پول دادن با این عدد، اشتباه است.

> اگر روزی جایی خواندید «کوانتوم ۹۰٪ دقت داد»، سه سؤال بپرسید: چند نمونه؟ چه
> خط پایه‌ای؟ آیا روی نیمهٔ ندیده تست شده؟ جدول بالا جواب همین سه سؤال است.

---

## ۷ · چیزهایی که در همین کار یاد گرفتیم (و باگ‌های واقعی)

1. **endianness** — Qiskit چپ‌ترین کاراکتر را بالاترین کیوبیت می‌خواند، Braket کیوبیت ۰.
   با ۲۰۰٬۰۰۰ شات، خواندن نتایج Braket با فرض Qiskit ستون‌های ⟨Z⟩ را جابه‌جا می‌کرد.
   اصلاح: `_counts_to_z(counts, n, order=...)`.
2. **مدار دوگانه** — نسخهٔ اول برای سخت‌افزار مداری بدون `jitter` می‌ساخت؛ یعنی
   مقایسهٔ QPU و شبیه‌ساز از پایه بی‌اعتبار بود. اصلاح: یک `gate_plan` برای همه.
3. **تصادف سبز** — وقتی خط کوانتوم روی نیمهٔ آموزش برنده می‌شد، وسوسه‌کننده بود
   همان را گزارش کنیم. جملهٔ «کوانتوم بهتر است» فقط وقتی مجاز است که holdout
   بهتر باشد — و در نمونهٔ ما نبود.
4. **دقت شبیه‌ساز** — `verify_with_qiskit.py` اختلاف ⟨Z⟩ با Qiskit/Aer را روی
   ۶ و ۱۰ کیوبیت در حد `1e-16` نشان داد؛ پس عددهای محلی قابل اتکا هستند و هر
   اختلاف بعدی با سخت‌افزار = نویز/ترجمه/بیت‌ها.
5. **«کوانتومی» بدون درهم‌تنیدگی** — اگر فقط RY بگذاریم، حالت جدایی‌پذیر است و
   اسم «کوانتومی» تزئینی می‌شود. `test_intermediate_entanglement_is_real` این را
   می‌سنجد: حالت جدایی‌پذیر آنتروپی صفر، مدار ما ~۲٫۲ بیت.
6. **«قوی‌تر» می‌تواند تله باشد** — عرض ۱۰ چهار برابر CPU عرض ۸ خورد و
   ۰٫۰۰۰۴ Brier بهتر داد. اگر حاکمِ بودجه نبود، همین یک عدد «بهبود» فروخته می‌شد.
7. **سکوت ≠ صداقت** — patch تقریبی که برچسب نمی‌خورد، از نظر شکل داده
   (⟨Z⟩ خالی، آنتروپی غایب) هم تشخیص داده می‌شود و `degraded` می‌گیرد؛
   ولی اگر همان را «دقیق» بنامیم، `PROVENANCE_CONTRADICTION` می‌خورد.
8. **سنسور باید بی‌اثر باشد** — مغز مرکزی با و بدون سنسور **همان** پاسخ را
   می‌دهد (`test/quantum-cortex-wiring.test.js`). اگر روزی کسی لایه را به مرحلهٔ
   تصمیم وصل کند و پاسخ عوض شود، آن تست می‌شکند — و باید بشکند.

---

## ۸ · هزینه، امنیت، و مرزها

**هزینه**
- شبیه‌ساز محلی و `LocalSimulator`: ۰، بی‌نهایت.
- IBM Open Plan: ۱۰ دقیقه/۲۸ روز. با `--confirm-cost` و فقط یک مدار.
- Braket SV1: ۱ ساعت/ماه (۱۲ ماه اول) → بعد `$0.075/دقیقه`. QPU: از `$0.30`/task + shot.
- همیشه **AWS Budget Alert** و **IBM usage dashboard** را قبل از اولین اجرا ببینید.

**امنیت**
- توکن‌ها فقط در env یا Colab Secrets؛ در نوتبوک نوشته نمی‌شوند.
- `quantumBridge.js` هیچ کلیدی نمی‌خواند و هیچ درخواست شبکه‌ای نمی‌زند.
- خروجی patch هیچ شناسهٔ کاربر/دستگاه ندارد (فقط symbol و پنجرهٔ عددی).

**مرزهای سخت (همان دیوار پروژه)**
```
canExecute = false · canSign = false · canMoveFunds = false · noAdvice = true
quantumAdvantageClaimed = false · pricePredictionClaimed = false
```
این‌ها در خود patch نوشته می‌شوند و در سمت Node **اعتبارسنجی** می‌شوند؛ اگر کسی
عکسش را بنویسد، patch دور انداخته می‌شود.

---

## ۸٫۵ · سؤال ماین: «با این شرایط می‌شود بیت‌کوین ماین کرد؟»

جواب کوتاه: **نه — نه اقتصادی، نه فیزیکی، و در Colab حتی مجاز نیست.**

ماشین‌حسابِ قابل بازرسی اضافه شد: `server/quantumMining.js` (فقط محاسبه؛ هیچ
استخراجی انجام نمی‌دهد، هیچ کلیدی نمی‌خواهد، هیچ درخواست شبکه‌ای نمی‌زند).
مفروضات عمداً **سخاوتمندانه**‌اند: ۱۰۰٬۰۰۰ کیوبیت فیزیکی، ۱ وات بر کیوبیت،
۱۰۰ گیگاهرتز کلاک، سختی شبکهٔ ژوئن ۲۰۲۶ (۲^۷۹ هش بر بلاک)، بیت‌کوین ۱۰۰ هزار دلار.

| سنجه | یک ماشین کوانتومی | همان ASIC (۲۱۰ TH/s) |
|---|---|---|
| توان هش مؤثر | ۲۱ TH/s | ۲۱۰ TH/s |
| سهم از شبکه (۸۶۰ EH/s) | ۲٫۴۴×۱۰⁻⁶ ٪ | ~۱۰⁻¹۰ ٪ |
| BTC در روز | ۰٫۰۰۰۰۱۱ | ۰٫۰۰۰۱۱ |
| درآمد روزانه | ~۱٫۱۲ دلار | ~۱۱٫۱۶ دلار |
| برق روزانه | **~۱۲۰ دلار** | ~۴٫۲۰ دلار |
| **سود روزانه** | **~−۱۱۸٫۹ دلار** | ~+۶٫۹۶ دلار |
| انرژی به‌ازای هر هش | ~۲۸۶× بدتر از ASIC | ۱× |

و برای ۵۱٪ شبکه (یعنی «حمله»):

- حد **خوش‌بینانهٔ توان هش**: ۲٫۱×۱۰⁷ ماشین ≈ ۲٫۱×۱۰¹² کیوبیت فیزیکی، ۲٫۱×۱۰¹² وات.
- حد **واقع‌گرایانهٔ ترتیب Grover** (پنجرهٔ ۱۰ دقیقه‌ای بلاک + ترتیب اجباری):
  ۷×۱۰¹³ ماشین — عددی که arXiv 2606.14484 می‌دهد.

**چرا کوانتوم اینجا شکست می‌خورد؟** Grover فقط **جذر** می‌دهد: ۲^۷۹ → ۲^۴۰ تکرار،
نه «حل فوری». هر تکرار یک oracle برگشت‌پذیرِ double-SHA-256 است با ~۳×۱۰⁵ گیت T،
و هر گیت T به کارخانهٔ تقطیر حالت جادویی نیاز دارد. سختی شبکه هم با هر بلاک
تنظیم می‌شود، پس هیچ ماینرِ سریع‌تری سهم ثابتی نمی‌گیرد.

### و Colab؟

استخراج رمزارز در Colab در **همهٔ** رانتایم‌ها (رایگان و پولی) ممنوع است و
می‌تواند به محدودشدن حساب منتهی شود — این را FAQ رسمی Google می‌گوید. پس
حتی اگر از نظر فنی ممکن بود (که نیست)، مسیرش بسته است.

> اگر هدف «درآمد از کوانتوم» است، مسیر واقعی این است: پژوهش + IBM Quantum Credits،
> یا کاربردهای شیمی/بهینه‌سازی. ماینینگ بیت‌کوین جزو همان دسته‌ای است که
> مقالات ۲۰۲۶ صریحاً «غیرممکن فیزیکی» می‌نامند.

## ۹ · قدم بعدی، به ترتیب ارزش

| اگر… | کار بعدی |
|---|---|
| فقط می‌خواهی ببینی کار می‌کند | `python3 quantum/fbt_quantum.py --demo` |
| می‌خواهی روی دادهٔ واقعی ببینی | نوتبوک، سلول CoinGecko، `days=90` |
| می‌خواهی به AI وصل شود | `quantumEvidence(patch)` → `POST /orchestrator/run` |
| می‌خواهی کوانتوم واقعی ببینی | IBM، **یک** مدار، `--confirm-cost` |
| می‌خواهی جدی پژوهش کنی | pre-register، دیتاست بزرگ‌تر، سپس IBM Quantum Credits |
| می‌خواهی مدل LLM را کوانتومی کنی | نکن. امروز جواب نمی‌دهد؛ انرژی را روی RAG/ابزار بگذار |

---

## ۱۰ · فایل‌ها

```
quantum/
├── fbt_quantum.py                     # هستهٔ بدون وابستگی + CLI + مسیرهای QPU
├── verify_with_qiskit.py              # اثبات تطابق با Qiskit/Aer (1e-16)
├── build_notebook.py                  # تولید نوتبوک از سلول‌ها
├── FBT_Quantum_AI_Bridge.ipynb        # نوتبوک Colab (۲۰ سلول، اجرا شده)
├── test_fbt_quantum.py                # ۴۰ تست std-lib (شبیه‌ساز، look-ahead، بودجه، JSON امن)
├── measure_cpu.py                     # اندازه‌گیری CPU و ترجمه به سهم روزانه
├── README-fa.md                       # قانون «هیچ‌چیز در مسیر درخواست نیست»
└── fixtures/
    ├── candles-sample.json            # ۱۶۰ کندل ساختگیِ برچسب‌دار
    ├── quantum-report-sample.json     # خروجی کامل (ساختگی، عرضِ حاکم)
    ├── quantum-patch-sample.json      # patch دقیق برای تزریق در orchestrator
    ├── quantum-report-budget-limited.json  # همان با بودجهٔ تنگ
    ├── quantum-patch-approx.json      # patch تقریبی (budget_approx)
    └── quantum-cpu-budget.json        # اندازه‌گیری CPU
server/quantumBridge.js                # اعتبارسنجی + شواهد + سنسور مغز مرکزی
test/quantum-bridge.test.js            # ۳۰ تست قرارداد Node
test/quantum-cortex-wiring.test.js     # ۵ تست اتصال به createCentralBrain
test/quantum-mining.test.js            # ۱۲ تست ارزیابی ماینینگ
server/quantumMining.js                # ماشین‌حساب ماینینگ (بدون اجرا، با منبع)
```

```bash
npm run test:quantum                     # ۴۰ پایتون + ۵۵ Node
python3 quantum/fbt_quantum.py --demo --json /tmp/r.json --patch /tmp/p.json
python3 quantum/fbt_quantum.py --candles quantum/fixtures/candles-sample.json
pip install qiskit qiskit-aer && python3 quantum/verify_with_qiskit.py --self
python3 -c "import json;print(json.load(open('quantum/fixtures/quantum-patch-sample.json'))['readout'])"
node -e "import('./server/quantumBridge.js').then(m=>console.log(m.describeQuantumPatch(JSON.parse(require('fs').readFileSync('quantum/fixtures/quantum-patch-sample.json')))))"
```
