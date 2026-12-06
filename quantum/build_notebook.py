#!/usr/bin/env python3
"""تولید نوتبوک Colab از فهرست سلول‌ها — تا JSON دستی نوشته نشود."""
import json
import os

MD = "markdown"
CODE = "code"

cells = []


def md(text):
    cells.append({"cell_type": MD, "metadata": {}, "source": text.strip("\n").splitlines(keepends=True)})


def code(text):
    cells.append({
        "cell_type": CODE, "metadata": {}, "execution_count": None, "outputs": [],
        "source": text.strip("\n").splitlines(keepends=True)
    })


md(r"""
# 🧪 FBT Quantum Bridge — کوانتومی‌کردن رایگان هوش مصنوعی FBT

این نوتبوک همان چیزی را می‌سازد که در `docs/2026-12-06-quantum-ai-bridge-fa.md` توضیح داده شده:
یک **لایهٔ کوانتومی هیبرید** برای موتور AI همین پروژه، با سه مسیر اجرا:

| مسیر | هزینه | چه چیزی می‌دهد | محدودیت واقعی |
|---|---|---|---|
| **شبیه‌ساز بدون وابستگی** (همین ریپو) | ۰ | ⟨Z⟩ دقیق، ۶ تا ۱۴ کیوبیت | فقط شبیه‌سازی؛ کوانتوم واقعی نیست |
| **Google Colab + Qiskit/Aer** | ۰ | همان مدار با کتابخانهٔ صنعتی + نویز اختیاری | runtime محدود Colab؛ QPU ندارد |
| **IBM Quantum Open Plan** | ۰ (۱۰ دقیقه در هر ۲۸ روز) | اجرا روی QPU واقعی | صف، نویز، سهم کم |
| **Amazon Braket** | شبیه‌ساز محلی ۰؛ SV1 فقط ۱ ساعت در ماه (۱۲ ماه اول)؛ QPU پول دارد | QPU واقعی چندفروشنده | per-task + per-shot |

> ⚠️ **صادقانه:** این «کوانتومی کردن هوش مصنوعی» به معنی *مزیت کوانتومی* نیست.
> کاری که واقعاً می‌کنیم: ویژگی‌های بازار → حالت کوانتومی → خوانش ⟨Z⟩ → یک سیگنال
> **توصیفی** که کنار شواهد دیگر به موتور AI داده می‌شود. هیچ‌جا ادعا نمی‌کنیم از
> رگرسیون کلاسیک بهتر است؛ عدد هر دو را کنار هم چاپ می‌کنیم.
""")

md("""
## ۰ · آماده‌سازی

ریپو عمومی است؛ پس فقط کلون می‌کنیم تا **یک منبع حقیقت** داشته باشیم (کد داخل نوتبوک کپی نمی‌شود).
""")

code(r"""
import os, sys, subprocess, textwrap

REPO = "/content/fbtcryp"

# اگر نوتبوک از داخل خود ریپو باز شود، همان چک‌اوت محلی منبع است (هیچ کلون دومی).
local = next((d for d in [os.getcwd(), os.path.abspath(".."), "/home/user/fbtcryp"]
              if os.path.isfile(os.path.join(d, "quantum", "fbt_quantum.py"))), None)

if local:
    REPO = local
    print("using local checkout:", REPO)
elif not os.path.isdir(REPO):
    subprocess.run(["git", "clone", "--depth", "1",
                    "https://github.com/mshiravi433-ctrl/fbtcryp.git", REPO], check=True)

sys.path.insert(0, os.path.join(REPO, "quantum"))
print("repo:", REPO)
print("files:", sorted(os.listdir(os.path.join(REPO, "quantum"))))

import fbt_quantum as fq          # هستهٔ بدون وابستگی
print("schema:", fq.SCHEMA, "| qubits default:", 6, "| gates for 6q:", len(fq.gate_plan(6, [1.0]*6)))
""")

code(r"""
# کتابخانه‌های اختیاری. در Colab معمولاً qiskit از قبل هست؛ در غیر این صورت نصب می‌شود.
import importlib, subprocess

def ensure(pip_name, import_name=None):
    import_name = import_name or pip_name
    try:
        m = importlib.import_module(import_name)
        return getattr(m, "__version__", "ok")
    except Exception:
        subprocess.run([sys.executable, "-m", "pip", "install", "-q", pip_name], check=False)
        try:
            importlib.invalidate_caches()
            m = importlib.import_module(import_name)
            return getattr(m, "__version__", "ok")
        except Exception as e:
            return f"unavailable ({e.__class__.__name__})"

print("qiskit          :", ensure("qiskit", "qiskit"))
print("qiskit-aer      :", ensure("qiskit-aer", "qiskit_aer"))
print("amazon-braket   :", ensure("amazon-braket-sdk", "braket"))
""")

md("""
## ۱ · دادهٔ واقعی بازار (رایگان، بدون کلید)

CoinGecko همان endpointی است که سرور پروژه استفاده می‌کند (`/coins/{id}/ohlc`).
اگر شبکه بسته بود، سری ساختگی با برچسب واضح `synthetic` استفاده می‌شود — نه دادهٔ قلابی به اسم واقعی.
""")

code(r"""
import json, urllib.request

def coingecko_closes(coin_id="bitcoin", days=30, vs="usd"):
    url = (f"https://api.coingecko.com/api/v3/coins/{coin_id}/ohlc"
           f"?vs_currency={vs}&days={days}")
    req = urllib.request.Request(url, headers={"User-Agent": "fbt-quantum-colab/1.0",
                                               "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=20) as r:
        raw = json.loads(r.read().decode())
    # [t, o, h, l, c] — همان نگاشتی که server/providers.js انجام می‌دهد
    return [c for t, o, h, l, c in raw if all(isinstance(x, (int, float)) for x in (t, o, h, l, c))]

try:
    closes = coingecko_closes("bitcoin", days=30)
    SOURCE, SYNTHETIC = f"coingecko bitcoin 30d ({len(closes)} bars, 4h)", False
except Exception as e:
    closes = fq.synthetic_candles(420, seed=7)
    SOURCE, SYNTHETIC = f"synthetic_candles (network failed: {e.__class__.__name__})", True

print("source:", SOURCE)
print("bars:", len(closes), "| first:", closes[0], "| last:", closes[-1])
""")

md("""
## ۲ · همان مسیر سمت سرور: گزارش + patch

`build_report` بک‌تست walk-forward می‌زند (ویژگی‌ها فقط از کندل‌های ≤ t، برچسب از t→t+1)
و سه خط پایه را کنار کوانتوم می‌گذارد: همیشه‌صعودی، رگرسیون لجستیک کلاسیک با همان ویژگی‌ها،
و خوانش خام مخزن.
""")

code(r"""
report = fq.build_report(closes, symbol="BTCUSDT", qubits=6, layers=2, span=20)
assert report["ok"], report

h = report["metrics"]["holdout"]
rows = [(k, v["hitRate"], v["brier"], v["logLoss"]) for k, v in h.items() if isinstance(v, dict)]
print(f"{'line':<22}{'hitRate':>9}{'brier':>9}{'logLoss':>9}")
for k, hr, br, ll in rows:
    print(f"{k:<22}{hr:>9.3f}{br:>9.4f}{ll:>9.4f}")
print()
print("windows:", report["input"]["windows"], "| gates:", report["engine"]["gates"],
      "| Hilbert dim:", report["engine"]["hilbertDim"])
print("latest:", json.dumps(report["latest"], ensure_ascii=False))

print("\nکالیبراسیون holdout (هرچه نزدیک‌تر به خط y=x بهتر):")
for b in report["calibration"]:
    print(f"  {b['bin']:>10}  n={b['samples']:<4} predicted={b['meanPredicted']:.3f}  observed={b['observedUpRate']:.3f}")

print("\npatch:", json.dumps(report["patch"]["readout"], ensure_ascii=False))
print("riskFlags:", report["patch"]["riskFlags"])
""")

code(r"""
# نمودار: قیمت، احتمال، و کالیبراسیون. اگر عدد بد است، نمودار هم بد نشان می‌دهد.
import matplotlib.pyplot as plt

s = report["samples"]
fig, ax = plt.subplots(1, 3, figsize=(16, 3.6))

ax[0].plot([r["t"] for r in s], [r["close"] for r in s], lw=1.4)
ax[0].set_title("close (last 24 windows)")

ax[1].plot([r["t"] for r in s], [r["pUp"] for r in s], label="pUp raw", lw=1.2)
ax[1].plot([r["t"] for r in s], [r["pUpTrained"] for r in s], label="pUp trained", lw=1.2)
ax[1].axhline(0.5, color="grey", lw=0.8, ls="--")
ax[1].set_ylim(0, 1); ax[1].legend(fontsize=8); ax[1].set_title("quantum readout")

if report["calibration"]:
    ax[2].plot([0, 1], [0, 1], color="grey", lw=0.8, ls="--", label="perfect")
    ax[2].plot([b["meanPredicted"] for b in report["calibration"]],
               [b["observedUpRate"] for b in report["calibration"]], "o-", label="holdout")
    ax[2].set_xlim(0, 1); ax[2].set_ylim(0, 1)
    ax[2].set_xlabel("predicted"); ax[2].set_ylabel("observed")
    ax[2].legend(fontsize=8); ax[2].set_title("calibration")

plt.tight_layout(); plt.show()
""")

md("""
## ۳ · مسیر Qiskit/Aer — همان مدار، کتابخانهٔ صنعتی

مدار از `fq.gate_plan` ساخته می‌شود (همان نقشه‌ای که شبیه‌ساز محلی اجرا می‌کند)، پس ⟨Z⟩ باید
تا حد خطای ممیز شناور یکی باشد. اندازه‌گیری با `shots` نویز نمونه‌برداری اضافه می‌کند.
""")

code(r"""
from qiskit import QuantumCircuit
from qiskit.quantum_info import Statevector, SparsePauliOp
from qiskit_aer import AerSimulator
from qiskit_aer.primitives import EstimatorV2, SamplerV2

n = report["latest"]["z"].__len__()
angles = report["latest"]["angles"]

def circuit_from_plan(angles, layers=2):
    qc = QuantumCircuit(len(angles))
    for op in fq.gate_plan(len(angles), angles, layers):
        kind, a, b = op          # ('ry'|'rx'|'rz', qubit, θ) یا ('cz'|'cx', a, b)
        if kind == "ry": qc.ry(b, a)
        elif kind == "rx": qc.rx(b, a)
        elif kind == "rz": qc.rz(b, a)
        elif kind == "cz": qc.cz(a, b)
        elif kind == "cx": qc.cx(a, b)
    return qc

qc = circuit_from_plan(angles)
print("ops:", dict(qc.count_ops()), "| depth:", qc.depth())

# ۱) مقدار دقیق ⟨Z⟩ با Estimator
obs = [SparsePauliOp("I" * (n - 1 - q) + "Z" + "I" * q) for q in range(n)]
evs = EstimatorV2().run([(qc, obs)]).result()[0].data.evs
z_aer = [float(v) for v in evs]
print("z qiskit-aer :", [round(v, 6) for v in z_aer])
print("z our engine :", report["latest"]["z"])
print("max delta    :", max(abs(a - b) for a, b in zip(z_aer, report["latest"]["z"])))

# ۲) نمونه‌برداری با shot — این همان چیزی است که یک QPU واقعی هم برمی‌گرداند
qc_m = qc.copy(); qc_m.measure_all()
res = SamplerV2().run([qc_m], shots=4096).result()[0]
counts = res.data.meas.get_counts()
print("top bitstrings:", sorted(counts.items(), key=lambda kv: -kv[1])[:5])
""")

md("""
## ۴ · مسیر IBM Quantum (Open Plan — رایگان)

۱. در <https://quantum.cloud.ibm.com> حساب بساز (بدون کارت اعتباری؛ دانشجو هم می‌تواند).
۲. کلید ۴۴ کاراکتری API را از داشبورد بردار.
۳. در Colab **هرگز** توکن را داخل سلول ننویس. از Secrets استفاده کن:
   آیکون 🔑 در نوار کنار → name: `IBM_QUANTUM_TOKEN` → Notebook access را روشن کن.

سهم Open Plan: حدود **۱۰ دقیقه runtime در هر ۲۸ روز** (پس از ۲۰ دقیقه استفاده، ارتقای
یک‌بارهٔ ۱۸۰ دقیقه هم قابل درخواست است). یک مدار کوچک چند ثانیه است — اما هرگز ۴۰۰ مدار پشت‌سرهم نفرست.
""")

code(r"""
RUN_ON_IBM = False          # برای اجرای واقعی True کن
IBM_BACKEND = None          # None = least_busy

if RUN_ON_IBM:
    from google.colab import userdata
    from qiskit import transpile
    from qiskit_ibm_runtime import QiskitRuntimeService
    from qiskit_ibm_runtime.executor_sampler import Sampler

    token = userdata.get("IBM_QUANTUM_TOKEN")
    service = QiskitRuntimeService(channel="ibm_quantum_platform", token=token)
    backend = service.backend(IBM_BACKEND) if IBM_BACKEND else service.least_busy(
        operational=True, simulator=False)
    print("backend:", backend.name, "| qubits:", backend.num_qubits, "| queue:", backend.status().pending_jobs)

    isa = transpile(qc.copy(), backend=backend, optimization_level=1)
    isa.measure_all()
    sampler = Sampler(mode=backend)
    sampler.options.default_shots = 1024
    job = sampler.run([isa])
    print("job:", job.job_id())
    counts_hw = job.result()[0].data.meas.get_counts()

    z_hw = fq._counts_to_z(counts_hw, n)
    print("z hardware   :", [round(v, 4) for v in z_hw])
    print("z simulator  :", [round(v, 4) for v in report["latest"]["z"]])
    print("اختلاف = نویز دستگاه + خطای ترجمه؛ نه باگ.")
else:
    print("RUN_ON_IBM = False — سلول رد شد. برای اجرا: True کن و توکن را در Secrets بگذار.")
""")

md("""
## ۵ · مسیر Amazon Braket

- **LocalSimulator**: کاملاً رایگان، حتی بدون حساب AWS.
- **SV1/DM1/TN1**: فقط **۱ ساعت شبیه‌سازی در ماه برای ۱۲ ماه اول** حساب (Free Tier قدیمی)؛
  حساب‌های جدیدِ بعد از جولای ۲۰۲۵ با اعتبار ۲۰۰ دلاری کار می‌کنند، نه با همین سهم.
- **QPU**: `$0.30` به‌ازای هر task + هزینهٔ هر shot (IonQ Forte حدود `$0.08`/shot).
  یک اجرای ۳۶ کیوبیتی ۱۰۰۰ شات ≈ ۸۰ دلار. پس QPU را فقط با آگاهی کامل اجرا کن.
""")

code(r"""
RUN_ON_BRAKET_LOCAL = True
RUN_ON_BRAKET_QPU   = False
BRAKET_DEVICE_ARN   = "arn:aws:braket:us-east-1::device/qpu/ionq/Forte-1"   # نمونه
BRAKET_S3_BUCKET    = ""    # فقط برای QPU لازم است: amazon-braket-xxxx

from braket.circuits import Circuit
from braket.devices import LocalSimulator

def braket_circuit(angles, layers=2):
    circ = Circuit()
    for op in fq.gate_plan(len(angles), angles, layers):
        kind, a, b = op
        if kind == "ry": circ.ry(a, b)
        elif kind == "rx": circ.rx(a, b)
        elif kind == "rz": circ.rz(a, b)
        elif kind == "cz": circ.cz(a, b)
        elif kind == "cx": circ.cnot(a, b)
    return circ

circ = braket_circuit(angles)
print("braket instructions:", circ.instructions.__len__())

if RUN_ON_BRAKET_LOCAL:
    task = LocalSimulator().run(circ, shots=4096)
    counts_local = task.result().measurement_counts
    print("local z:", [round(v, 4) for v in fq._counts_to_z(dict(counts_local), n, order="little")])

if RUN_ON_BRAKET_QPU:
    from braket.aws import AwsDevice
    if not BRAKET_S3_BUCKET:
        raise SystemExit("BRAKET_S3_BUCKET لازم است")
    dev = AwsDevice(BRAKET_DEVICE_ARN)
    print("device:", dev.name, "| status:", dev.status)
    task = dev.run(circ, s3_location=(BRAKET_S3_BUCKET, "fbt-quantum"), shots=200)
    counts_qpu = task.result().measurement_counts
    print("qpu z:", [round(v, 4) for v in fq._counts_to_z(dict(counts_qpu), n, order="little")])
""")

md("""
## ۶ · اتصال به موتور AI خودِ FBT

`server/quantumBridge.js` این patch را اعتبارسنجی می‌کند و به ردیف شواهد تبدیل می‌کند.
همان چیزی که `POST /api/v1/ai/orchestrator/run` با بدنهٔ `{"evidence": [...]}` می‌پذیرد.

در Colab سمت پایتون فقط شکل شواهد را می‌سازیم (سرویس Node در Colab نیست)؛ در سرور/محلی
همان یک خط `quantumEvidence(patch)` کافی است.
""")

code(r"""
patch = report["patch"]

# همان نگاشتی که server/quantumBridge.js → toEvidenceRow انجام می‌دهد
evidence_row = {
    "facetId": "quantum_readout",
    "tool": "quantum.statevector",
    "status": "observed",
    "summary": {
        "symbol": patch["symbol"],
        "action": patch["readout"]["action"],
        "pUp": patch["readout"]["pUp"],
        "pUpTrained": patch["readout"].get("pUpTrained"),
        "score": patch["readout"]["score"],
        "qubits": patch["readout"].get("qubits"),
        "gates": patch["readout"].get("gates"),
        "entropyRenyi2Bits": patch["readout"]["entropyRenyi2Bits"],
        "z": [round(v, 6) for v in patch["readout"]["z"]],
        "riskFlags": patch["riskFlags"],
        "descriptiveOnly": True,
        "quantumAdvantageClaimed": False,
        "pricePredictionClaimed": False,
        "provenance": {"engine": patch["provenance"]["engine"],
                       "exact": patch["provenance"]["exact"], "shots": patch["provenance"]["shots"]},
    },
    "durationMs": 0,
}
print(json.dumps(evidence_row, ensure_ascii=False, indent=2))

# همین را به موتور AI بده (سرویس باید در حال اجرا باشد):
# import requests
# r = requests.post("http://localhost:8787/api/v1/ai/orchestrator/run",
#                   json={"message": "سیگنال کوانتومی امروز چه می‌گوید؟",
#                         "evidence": [evidence_row]}, timeout=60)
# print(r.json())

OUT_PATH = os.path.join(os.getcwd(), "fbt-quantum-out.json")   # در Colab: /content/fbt-quantum-out.json
json.dump({"report": report, "evidence": evidence_row}, open(OUT_PATH, "w"), ensure_ascii=False, indent=1)
print("\nنوشته شد:", OUT_PATH)
""")

md("""
## ۷ · چک نهایی: آیا شبیه‌ساز خودمان همان جواب Qiskit را می‌دهد؟

اگر این سلول `ok: true` چاپ نکند، بقیهٔ اعداد قابل اتکا نیستند.
""")

code(r"""
import subprocess
out = subprocess.run([sys.executable, os.path.join(REPO, "quantum", "verify_with_qiskit.py"),
                      "--candles", os.path.join(REPO, "quantum", "fixtures", "candles-sample.json")],
                     capture_output=True, text=True)
print(out.stdout[-1200:] or out.stderr[-1200:])
""")

md("""
## ۷.۵ · بودجهٔ CPU — «قوی‌تر» فقط تا جایی که سرور سالم بماند

سهم این پروژه ۴ ساعت Fluid Active CPU در ۳۰ روز است (همان سقفی که ۱۴۰۰ بار
حساب را مکث کرد). پس هر اجرای کوانتومی یک **سقف کار** دارد و اگر از آن بگذرد،
صادقانه `budget_approx` می‌دهد، نه این‌که بی‌صدا کند شود:

```python
report = fq.build_report_v2(
    closes,
    max_work=8_000_000,      # ~۰٫۸ ثانیه CPU؛ بزرگ‌ترین عرضی که جا شود انتخاب می‌شود
    time_budget_s=8.0,       # دیوار زمانی
)
report["budget"]["widthGovernor"]   # chosenWidth / plannedWork / rule
report["budget"]["exhausted"]       # None | 'work' | 'time'
report["patch"]["riskFlags"]        # اگر approx شد: ['budget_approx']
```
""")

code(r"""
# چند بودجه، همان داده: ببین عرض انتخاب‌شده و هزینه چطور عوض می‌شوند
import time
rows = []
for budget in (2_000_000, 8_000_000, 40_000_000):
    t0 = time.process_time()
    rep = fq.build_report_v2(closes, max_work=budget)
    cpu = time.process_time() - t0
    b = rep["budget"]
    rows.append(dict(
        max_work=budget,
        width=b["widthGovernor"]["chosenWidth"],
        cpu_ms=round(cpu * 1000, 1),
        exact=b["exactStates"], approx=b["approxStates"],
        exhausted=b["exhausted"],
        best_brier=rep["patchBullet"]["bestBrierTrained"],
        always_long=rep["patchBullet"]["alwaysLongBrier"],
    ))
for r in rows:
    print(r)

print("\nترجمه به سهم روزانه (۴۸۰ ثانیه CPU در روز):")
daily = 4 * 3600 / 30
for r in rows:
    print(f"  {r['max_work']:>12,}: {r['cpu_ms']/1000:.2f}s CPU = "
          f"{r['cpu_ms']/1000/daily*100:.3f}% سهم روزانه")
""")

md(r"""
## ۸ · چک‌لیست هزینه و امنیت

- [ ] توکن‌ها فقط در **Colab Secrets** یا env؛ هیچ‌وقت در سلول یا ریپو.
- [ ] قبل از هر اجرای IBM/Braket: خروجی `--confirm-cost` را در CLI یا پرچم `RUN_ON_*` را چک کن.
- [ ] Billing Alert و بودجه در AWS بساز **قبل** از اولین QPU.
- [ ] این لایه را هرگز به GET عمومی وصل نکن؛ cron + `x-cron-secret`، یا GitHub Action.
- [ ] هرگز حلقه‌ای روی ۲۰۰ مدار روی QPU نزن؛ مدار را شبیه‌سازی کن، فقط **یک** اجرای سخت‌افزاری برای اعتبارسنجی.
- [ ] نتیجهٔ سخت‌افزار باید با شبیه‌ساز مقایسه شود؛ اختلاف = نویز، نه موفقیت.

## ۸.۵ · ماین بیت‌کوین؟ — جواب با عدد

ماشین‌حساب (`server/quantumMining.js`) با مفروضات سخاوتمندانه (۱۰۰٬۰۰۰ کیوبیت،
۱ وات بر کیوبیت، ۱۰۰ گیگاهرتز) می‌دهد:

| سنجه | یک ماشین کوانتومی | همان ASIC |
|---|---|---|
| سهم از شبکه | ۲٫۴۴×۱۰⁻⁶ ٪ | ~۱۰⁻¹۰ ٪ |
| سود روزانه | **−۱۱۹ دلار** | +۶٫۹۶ دلار |

و برای ۵۱٪ شبکه: ۲٫۱×۱۰⁷ ماشین (حد توان هش) یا ۷×۱۰¹³ ماشین (حد ترتیب
Grover). علاوه بر این، **استخراج رمزارز در Colab ممنوع است** و به محدودشدن
حساب منتهی می‌شود. پس: نه اقتصادی، نه فیزیکی، نه مجاز.

## ۹ · وقتی کوانتوم به کار **نمی‌آید**

- برای رگرسیون روی ۴۰۰ کندل، QPU هیچ مزیتی ندارد (و کندتر/نویزی‌تر است).
- برای LLM/چت، کوانتوم امروز جایگزین GPU نیست.
- اگر هدف «یادگیری» است، شبیه‌ساز کافی است؛ پول دادن به QPU برای این کار اشتباه است.
- اگر هدف «پژوهش» است، مسیر درست: مقاله، داده، pre-register، و بعد درخواست IBM Quantum Credits.
""")

nb = {
    "cells": cells,
    "metadata": {
        "colab": {"provenance": [], "toc_visible": True, "name": "FBT_Quantum_AI_Bridge.ipynb"},
        "kernelspec": {"display_name": "Python 3", "name": "python3"},
        "language_info": {"name": "python"}
    },
    "nbformat": 4,
    "nbformat_minor": 0
}

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "FBT_Quantum_AI_Bridge.ipynb")
with open(out, "w", encoding="utf-8") as fh:
    json.dump(nb, fh, ensure_ascii=False, indent=1)
print("wrote", out, len(cells), "cells")
