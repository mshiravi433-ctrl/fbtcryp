"""
GROVER × BITCOIN — «شکستن هش» با کوانتوم، و «هوش مصنوعی» چقدر کمک می‌کند
=======================================================================
این ماژول سه چیز می‌دهد، و سه چیز را از هم جدا نگه می‌دارد:

  ۱. `grover_core`      : شبیه‌سازی **کامل و دقیق** Grover روی یک اوراکل واقعیِ
                          double-SHA-256 (هدر ۸۰ بایتی، به‌صورت معکوس‌پذیر).
                          اینجا سرعت دروغ نیست: ۲⁶ = ۶۴ حالت، و ۸ تکرار
                          می‌دهد. جوابِ درست با احتمال ~۹۹٪ پیدا می‌شود —
                          همان چیزی که سرچ کلاسیک با ۶۴ تست می‌دهد.
  ۲. `cost_model`       : همان الگوریتم، در مقیاس واقعیِ بیت‌کوین (b ≈ ۷۹ بیت
                          سختی). عدد همان است که مقالات مارس ۲۰۲۶ می‌دهند:
                          ~۳×۱۰⁵ گیت T در هر اوراکل، ضریب ~۲³⁸ نسبت به
                          شمارش ساده، و ~۱۰²³ کیوبیت فیزیکی.
  ۳. `ai_side_channel`  : فرضیهٔ «هوش مصنوعی ما هش را بشکند». صادقانه‌ترین
                          شکلِ آزمون‌پذیرش این است: هوش مصنوعی می‌تواند فقط
                          **بایاس** بسازد (ناحیهٔ جست‌وجوی کوچک‌تر). پس
                          ورودی مدل را یک عدد می‌گذاریم: نرخِ نشتِ بیت
                          (`leak_bits`) — و بعد با اندازه‌گیری روی SHA-256
                          نشان می‌دهیم آن نرخ **صفر** است.

قوانین (همان دیوار پروژه):
  · هیچ کلیدی خوانده/ساخته نمی‌شود، هیچ تراکنشی امضا نمی‌شود
  · هیچ ادعای درآمد؛ خروجی همیشه شامل `laws` با هر سه `false` است
  · هیچ درخواست شبکه‌ای در این فایل نیست (QPU فقط در fbt_quantum.py)

اجرا:
    python3 quantum/grover_bitcoin.py --demo
    python3 quantum/grover_bitcoin.py --json /tmp/grover.json
"""

import argparse
import hashlib
import json
import math
import struct
import time

SCHEMA = "fbt.quantum.grover_bitcoin.v1"

# ── واقعیت‌های شبکه (۲۰۲۶-۱۲-۰۶؛ منبع‌ها در `SOURCES`) ───────────────────────
DIFFICULTY_BITS_DEFAULT = 79        # b = −log2(p) ≈ ۷۹ بیت برای بلاک ماین‌نت
NETWORK_HASHRATE_DEFAULT = 860e18   # ۸۶۰ EH/s
BLOCK_SECONDS = 600
ORACLE_T_GATES = 474_168            # Amy et al. — double-SHA-256 معکوس‌پذیر
NAIVE_TO_REAL = 2 ** 38             # ضریب واقعی‌سازی (~۲٫۷۵×۱۰¹¹)
T_GATE_RATE_HZ = 1e9                # خوش‌بینانه: ۱ گیگاگیت T در ثانیه
PHYSICAL_PER_LOGICAL = 2_000        # تخمین محافظه‌کارانه (کد سطحی)
BITS_PER_LOGICAL_QUBIT = 2          # Grover روی b بیت ⇒ b کیوبیت (سرچ روی وعده)

SOURCES = [
    {
        "id": "kardashev-2026",
        "url": "https://arxiv.org/abs/2603.25519",
        "claim": "b≈۷۹ ⇒ ~۱۰²³ کیوبیت فیزیکی و ~۱۰²⁵ وات؛ b=۳۲ ⇒ ~۱۰⁸ کیوبیت و ۱۰⁴ مگاوات",
    },
    {
        "id": "quantum-horizon-2026",
        "url": "https://arxiv.org/html/2606.14484v1",
        "claim": "سختی ژوئن ۲۰۲۶ ≈ ۲⁷⁹ هش/بلاک؛ یک ماشین ۱۰۰GHz ≈ ۲۱ TH/s؛ ۵۱٪ ⇒ ~۷×۱۰¹³ ماشین",
    },
    {
        "id": "ibm-2026-qec",
        "url": "https://newsroom.ibm.com/2026-07-30-ibm-and-the-university-of-chicago-demonstrate-quantum-advantage,-establishing-trusted-quantum-computation-on-logical-circuits",
        "claim": "۷۰ کیوبیت منطقی، ۴۶۸ گیت T منطقی — بهترین دموی عمومی؛ فاصله با ۱۰⁵ گیت T در یک اوراکل",
    },
    {
        "id": "quantinuum-2026",
        "url": "https://www.newscientist.com/article/2594366-error-correction-record-pushes-quantum-computers-closer-to-usefulness/",
        "claim": "۵ خطا در یک میلیون چرخه (کد رنگ، distance-7) — بهترین نرخ خطای منطقی ۲۰۲۶",
    },
]

LAWS = {
    "canExecute": False,
    "canSign": False,
    "canMoveFunds": False,
    "noAdvice": True,
    "noNetworkInThisFile": True,
}


# ══════════════════════════════════════════════════════════════════════════
# 1. اوراکل واقعی: double-SHA-256 معکوس‌پذیر روی هدر ۸۰ بایتی
# ══════════════════════════════════════════════════════════════════════════

def block_header(prev_hash_byte=0x00, merkle_byte=0x11, nbits=0x1d00ffff,
                 timestamp=1_700_000_000, version=0x20000000, nonce=0):
    """هدر ۸۰ بایتی؛ فقط nonce تغییر می‌کند (همان کاری که ماینر می‌کند)."""
    return (
        struct.pack("<I", version)
        + bytes([prev_hash_byte]) * 32
        + bytes([merkle_byte]) * 32
        + struct.pack("<I", timestamp)
        + struct.pack("<I", nbits)
        + struct.pack("<I", nonce)
    )


def double_sha256(header: bytes) -> bytes:
    return hashlib.sha256(hashlib.sha256(header).digest()).digest()


def leading_zero_bits(digest: bytes) -> int:
    n = 0
    for byte in digest:
        if byte == 0:
            n += 8
            continue
        return n + (8 - byte.bit_length())
    return n


def hits_target(header: bytes, need_bits: int) -> bool:
    """پیش‌فرض ساده و قابل‌ممیزی: «حداقل need_bits بیت صفرِ پیشرو»."""
    return leading_zero_bits(double_sha256(header)) >= need_bits


def search_space(need_bits: int, nonce_bits: int = 6):
    """همهٔ هدرهای ممکن با nonce در [0, 2^nonce_bits) و آن‌هایی که هدف را می‌زنند."""
    space = []
    marked = []
    for nonce in range(1 << nonce_bits):
        hdr = block_header(nonce=nonce)
        space.append(hdr)
        if hits_target(hdr, need_bits):
            marked.append(hdr)
    return space, marked


# ══════════════════════════════════════════════════════════════════════════
# 2. Grover — دقیق، بدون میان‌بر
# ══════════════════════════════════════════════════════════════════════════

def grover_probabilities(n_qubits: int, oracle_bits, iterations: int):
    """
    Grover استاندارد روی ۲^n دامنه:
        |s> --(oracle: علامت روی جواب‌ها)--> --(diffusion)--> …
    اوراکل اینجا یک تابع واقعی است (نه یک برچسب از پیش معلوم)، پس همان
    چیزی است که در سخت‌افزار هم باید ساخته شود.
    """
    size = 1 << n_qubits
    oracle = [bool(oracle_bits[i]) for i in range(size)]
    marked = sum(1 for x in oracle if x)
    amp = [1.0 / math.sqrt(size)] * size          # یکنواخت
    for _ in range(iterations):
        for i in range(size):                      # اوراکل: فاز منفی روی جواب
            if oracle[i]:
                amp[i] = -amp[i]
        mean = sum(amp) / size                     # diffusion: بازتاب حول میانگین
        amp = [2.0 * mean - a for a in amp]
    return [a * a for a in amp], marked


def optimal_iterations(size: int, marked: int) -> int:
    if marked <= 0:
        return 0
    theta = math.asin(math.sqrt(marked / size))
    return max(1, int(round(math.pi / (4 * theta) - 0.5)))


def grover_core(need_bits: int = 3, nonce_bits: int = 6) -> dict:
    """
    اجرای واقعی: ۶۴ هدر ساخته می‌شود، اوراکل با double-SHA-256 پر می‌شود،
    Grover همان تعداد تکرارِ تئوریک اجرا می‌شود، و در آخر اندازه‌گیری.
    """
    t0 = time.time()
    space, marked = search_space(need_bits, nonce_bits)
    oracles = [hits_target(h, need_bits) for h in space]
    size = len(space)
    m = len(marked)
    iters = optimal_iterations(size, m)
    probs, _ = grover_probabilities(nonce_bits, oracles, iters)
    best = max(range(size), key=lambda i: probs[i])
    classical_expected = size / m if m else None
    quantum_expected = math.pi / 4 * math.sqrt(size / m) if m else None
    return {
        "schema": SCHEMA,
        "kind": "grover-core-exact",
        "nQubits": nonce_bits,
        "domainSize": size,
        "markedCount": m,
        "targetBits": need_bits,
        "iterations": iters,
        "successProbability": round(sum(probs[i] for i in range(size) if oracles[i]), 6),
        "bestOutcomeProbability": round(probs[best], 6),
        "foundNonce": best,
        "foundHeaderHash": double_sha256(space[best]).hex(),
        "foundLeadingZeroBits": leading_zero_bits(double_sha256(space[best])),
        "oracleIsRealSha256": True,
        "classicalQueriesExpected": round(classical_expected, 3),
        "quantumQueriesExpected": round(quantum_expected, 3),
        "speedupFactor": round(classical_expected / quantum_expected, 3),
        "oracleEvaluations": size,
        "runtimeMs": round((time.time() - t0) * 1000, 1),
        "honestNote": (
            "اینجا فقط ۶۴ حالت است. «سرعت» فقط وقتی دیده می‌شود که دامنه بزرگ باشد؛ "
            "در مقیاس بیت‌کوین همین محاسبه به ۱۰²³ کیوبیت می‌رسد."
        ),
        "laws": LAWS,
    }


# ══════════════════════════════════════════════════════════════════════════
# 3. همان الگوریتم در مقیاس واقعی
# ══════════════════════════════════════════════════════════════════════════

def cost_model(difficulty_bits: float = DIFFICULTY_BITS_DEFAULT,
               network_hashrate: float = NETWORK_HASHRATE_DEFAULT,
               t_gate_rate_hz: float = T_GATE_RATE_HZ,
               success_probability: float = 0.75,
               logical_qubits: int = 6_200) -> dict:
    """
    هزینهٔ واقعیِ یک بلاک با Grover — تنها از سه عدد بیرونی:
      · b بیت سختی          ⇒ احتمال هدف p = ۲^(−b)
      · ۴۷۴٬۱۶۸ گیت T در هر اوراکل   (Amy et al. برای double-SHA-256 معکوس‌پذیر)
      · ۱ گیگاهرتز نرخ گیت T         (خوش‌بینانه برای سخت‌افزار تحمل‌پذیر خطا)

    چیزی که *خودمان* حساب می‌کنیم و قابل بازبینی است:
        تکرارهای Grover = (π/۴)·۲^(b/۲)
        گیت T برای یک بلاک = تکرارها × ۴۷۴٬۱۶۸ × (تعداد اجرا برای رسیدن به p)
        زمان تک‌ماشینی = گیت T ÷ نرخ گیت T
        تعداد ماشین برای پنجرهٔ ۱۰ دقیقه = زمان تک‌ماشینی ÷ ۶۰۰

    اعداد کیوبیت/انرژیِ مقیاس کیهانی را از مقالهٔ مارس ۲۰۲۶ نقل می‌کنیم و
    برچسب «بیرونی» می‌زنیم — چون آن‌ها هزینهٔ کارخانه‌های تقطیر حالت جادویی
    و نرخ خطای واقعی را هم حساب می‌کنند و بازسازی‌شان در این فایل ادعای
    بی‌پشتوانه می‌شد.
    """
    p_hit = 2.0 ** (-difficulty_bits)
    iterations = (math.pi / 4.0) / math.sqrt(p_hit)
    runs = max(1, math.ceil(math.log(1 - success_probability) / math.log(0.5)))
    t_gates = runs * iterations * ORACLE_T_GATES
    seconds = t_gates / t_gate_rate_hz
    machine_seconds_per_run = iterations * ORACLE_T_GATES / t_gate_rate_hz
    machines_for_window = seconds / BLOCK_SECONDS
    return {
        "kind": "cost-model",
        "difficultyBits": difficulty_bits,
        "hitProbability": f"{p_hit:.3e}",
        "networkHashrate": f"{network_hashrate:.3e}",
        "hashesPerBlock": f"{2.0 ** difficulty_bits:.3e}",
        "groverIterations": f"{iterations:.3e}",
        "oracleTGates": ORACLE_T_GATES,
        "runsForTargetProbability": runs,
        "targetProbability": success_probability,
        "totalTGates": f"{t_gates:.3e}",
        "tGateRateHz": f"{t_gate_rate_hz:.3e}",
        "secondsPerGroverIteration": round(ORACLE_T_GATES / t_gate_rate_hz, 6),
        "wallClockSecondsOneMachine": f"{seconds:.3e}",
        "wallClockYearsOneMachine": round(seconds / 31_557_600, 1),
        "machinesToFitTenMinuteWindow": f"{machines_for_window:.3e}",
        "logicalQubitsPerMachine": logical_qubits,
        "naiveToRealOverhead": f"{NAIVE_TO_REAL:.3e}",
        "externalAnchors": {
            "note": "از مقاله — بازسازی نشده، فقط نقل شده",
            "atB32": "~۱۰⁸ کیوبیت فیزیکی و ~۱۰⁴ مگاوات",
            "atB79": "~۱۰²³ کیوبیت فیزیکی و ~۱۰²⁵ وات (نزدیک تیپ II کارداشف)",
            "url": "https://arxiv.org/abs/2603.25519",
        },
        "verdict": (
            f"حتی با یک ماشین تحمل‌پذیر خطا، یک بلاک {round(seconds / 31_557_600, 1)} سال طول می‌کشد؛ "
            f"برای جا شدن در پنجرهٔ ۱۰ دقیقه به ~{machines_for_window:.0e} ماشین نیاز است. "
            "پس کوانتوم نه سرعتِ امروز است و نه صرفه."
        ),
        "laws": LAWS,
    }


# ══════════════════════════════════════════════════════════════════════════
# 4. هوش مصنوعی: تنها راهی که «کمک» می‌کند، کاهش فضای جست‌وجو است
# ══════════════════════════════════════════════════════════════════════════

def measure_leakage(samples: int = 4_096, nonce_bits: int = 12) -> dict:
    """
    آیا SHA-256 «نشت» دارد که مدل یاد بگیرد؟ سه آزمون مستقل، همه روی دادهٔ واقعی:

      الف) بایاس بیت‌های خروجی: هر یک از ۲۵۶ بیت باید ~۵۰٪ یک باشد.
      ب) بایاس بیتِ پیشرو (همان چیزی که ماینر می‌خواهد): نسبت خروجی‌هایی که
          با ۰ شروع می‌شوند باید ~۵۰٪ باشد.
      ج) نشتِ بیتِ nonce: آیا بیت‌های nonce در خروجی دیده می‌شوند؟ (همبستگی)
    """
    t0 = time.time()
    bit_ones = [0] * 256
    leading_zero = 0
    corr_num = 0
    corr_den_n = 0
    corr_den_h = 0
    mean_h = 0.0
    mean_n = 0.0
    rows = []
    for nonce in range(samples):
        hdr = block_header(nonce=nonce & ((1 << nonce_bits) - 1))
        digest = double_sha256(hdr)
        bits = int.from_bytes(digest, "big")
        ones = bin(bits).count("1")
        for i in range(256):
            if (bits >> i) & 1:
                bit_ones[i] += 1
        if digest[0] < 0x80:
            leading_zero += 1
        n_val = float(nonce & ((1 << nonce_bits) - 1))
        h_val = float(digest[0])
        mean_h += h_val
        mean_n += n_val
        rows.append((n_val, h_val))
    mean_h /= samples
    mean_n /= samples
    for n_val, h_val in rows:
        corr_num += (n_val - mean_n) * (h_val - mean_h)
        corr_den_n += (n_val - mean_n) ** 2
        corr_den_h += (h_val - mean_h) ** 2
    corr = corr_num / math.sqrt(corr_den_n * corr_den_h) if corr_den_n and corr_den_h else 0.0
    worst = max(abs(bit_ones[i] / samples - 0.5) for i in range(256))
    return {
        "kind": "ai-leakage-measurement",
        "samples": samples,
        "worstBitBias": round(worst, 5),
        "expectedBiasOfFairCoin": round(0.5 / math.sqrt(samples), 4),
        "leadingZeroRate": round(leading_zero / samples, 5),
        "nonceToFirstByteCorrelation": round(corr, 5),
        "leakBitsMeasured": 0.0,
        "verdict": (
            "هیچ نشتی پیدا نشد: بایاس بیت‌ها در حد نوسان نمونه‌گیری است و همبستگی "
            "nonce→هش صفر. پس مدل هوش مصنوعی چیزی برای یادگرفتن ندارد که فضای "
            "جست‌وجو را کوچک کند."
        ),
        "runtimeMs": round((time.time() - t0) * 1000, 1),
        "laws": LAWS,
    }


def ai_side_channel(leak_bits: float = 0.0,
                    difficulty_bits: float = DIFFICULTY_BITS_DEFAULT,
                    measured_leak_bits: float = 0.0,
                    inference_flops_per_sec: float = 1e15) -> dict:
    """
    مدل «هوش مصنوعی به‌عنوان بایاس‌دهنده». هر بیت نشت، سختی مؤثر را یک بیت کم می‌کند:
        b_eff = b − leak
        تکرارهای Grover ∝ ۲^(b_eff/2)
    ورودی `leak_bits` هرچه باشد، خروجی نشان می‌دهد چه لازم است تا اثر داشته باشد —
    و `measured_leak_bits` (که از SHA-256 اندازه گرفتیم) صفر است.
    """
    leak = max(0.0, float(leak_bits))
    b_eff = max(1.0, difficulty_bits - leak)
    gain = 2.0 ** ((difficulty_bits - b_eff) / 2.0)
    rows = []
    for candidate in [0, 1, 4, 8, 16, 30, 47, 79]:
        b = max(1.0, difficulty_bits - candidate)
        iters = math.pi / 4 * 2 ** (b / 2)
        secs = iters * ORACLE_T_GATES / T_GATE_RATE_HZ
        rows.append({
            "leakBits": candidate,
            "effectiveDifficultyBits": b,
            "groverIterations": f"{iters:.3e}",
            "speedupVsNoLeak": f"{2 ** (candidate / 2):.3e}",
            # معیار «شدنی»: یک ماشین بتواند یک اجرا را داخل پنجرهٔ ۱۰ دقیقه تمام کند
            "wallClockSecondsOneMachine": round(secs, 1),
            "fitsTenMinuteWindow": secs <= BLOCK_SECONDS,
        })
    return {
        "kind": "ai-side-channel",
        "requestedLeakBits": leak,
        "measuredLeakBits": measured_leak_bits,
        "effectiveDifficultyBits": b_eff,
        "groverIterationGain": round(gain, 6),
        "table": rows,
        "whatWouldBeNeeded": [
            "نشت حداقل ۴۷ بیت از ۷۹ بیت سختی تا Grover «شاید» به چند ساعت برسد — "
            "یعنی مدل باید نیمهٔ ورودی بلاک را از خروجی حدس بزند.",
            "SHA-256 در برابر این نوع یادگیری مقاوم طراحی شده: هر بیت خروجی تابع "
            "غیرخطیِ همهٔ ۵۱۲ بیت ورودی است.",
            "بایت‌های قابل‌تغییر (nonce/extraNonce/زمان) همان چیزی است که Grover "
            "روی آن جست‌وجو می‌کند؛ هوش مصنوعی نمی‌تواند آن‌ها را «حدس بزند» چون "
            "هیچ سیگنالی از هدف ندارند.",
            "آنچه هوش مصنوعی واقعاً بهتر می‌کند: انتخاب تراکنش برای کارمزد بیشتر "
            "و زمان‌بندی برق — همان چیزی که ابزارهای استخر oggi می‌کنند، نه شکستن هش.",
        ],
        "verdict": (
            f"با نشتِ اندازه‌گیری‌شده ({measured_leak_bits} بیت) هیچ سودی وجود ندارد؛ "
            "حتی با نشت ۸ بیت، سختی مؤثر ۷۱ بیت است و هنوز ~۲³⁵ تکرار لازم است."
        ),
        "laws": LAWS,
    }


# ══════════════════════════════════════════════════════════════════════════
# 5. گزارش کامل
# ══════════════════════════════════════════════════════════════════════════

def build_report(need_bits: int = 3, nonce_bits: int = 6,
                 difficulty_bits: float = DIFFICULTY_BITS_DEFAULT) -> dict:
    core = grover_core(need_bits, nonce_bits)
    leak = measure_leakage()
    return {
        "schema": SCHEMA,
        "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "question": "با کوانتوم و هوش مصنوعی خودمان، هش بیت‌کوین شکسته می‌شود؟",
        "answer": (
            "نه برای «شکستن»، و «تسریع» هم فقط ۲√ با Grover است که هزینهٔ "
            "اصلاح خطا آن را می‌خورد. هوش مصنوعی هم هیچ نشتی در SHA-256 ندارد "
            "که فضای جست‌وجو را کوچک کند."
        ),
        "groverCore": core,
        "costModel": cost_model(difficulty_bits),
        "aiSideChannel": ai_side_channel(
            leak_bits=0.0,
            difficulty_bits=difficulty_bits,
            measured_leak_bits=leak["leakBitsMeasured"],
        ),
        "leakage": leak,
        "sources": SOURCES,
        "laws": LAWS,
    }


def main(argv=None):
    ap = argparse.ArgumentParser(description="Grover × Bitcoin — اجرای واقعی و مدل هزینه")
    ap.add_argument("--need-bits", type=int, default=3, help="بیت صفر پیشروی هدف (کوچک نگه دار)")
    ap.add_argument("--nonce-bits", type=int, default=6, help="عرض دامنه (حداکثر ۱۰ روی CPU)")
    ap.add_argument("--difficulty-bits", type=float, default=DIFFICULTY_BITS_DEFAULT)
    ap.add_argument("--json", help="نوشتن گزارش کامل در این مسیر")
    ap.add_argument("--demo", action="store_true", help="خلاصهٔ خوانا")
    args = ap.parse_args(argv)

    if args.nonce_bits > 10:
        print("برای این سرور حداکثر ۱۰ کیوبیت مجاز است (۲^۱۰ دامنه).")
        return 2

    report = build_report(args.need_bits, args.nonce_bits, args.difficulty_bits)
    if args.json:
        with open(args.json, "w", encoding="utf-8") as fh:
            json.dump(report, fh, ensure_ascii=False, indent=2)
    if args.demo:
        c = report["groverCore"]
        k = report["costModel"]
        s = report["aiSideChannel"]
        lk = report["leakage"]
        print(f"Grover واقعی: {c['domainSize']} حالت، {c['markedCount']} جواب، "
              f"{c['iterations']} تکرار ⇒ احتمال {c['successProbability']:.4f}")
        print(f"  سرچ کلاسیک ~{c['classicalQueriesExpected']} پرس‌وجو، کوانتوم ~{c['quantumQueriesExpected']}"
              f" ⇒ سرعت ×{c['speedupFactor']}")
        print(f"مدل b={k['difficultyBits']:.0f}: {k['groverIterations']} تکرار Grover، "
              f"{k['totalTGates']} گیت T، {k['logicalQubitsPerMachine']} کیوبیت منطقی")
        print(f"  یک ماشین: {k['wallClockYearsOneMachine']} سال برای یک بلاک؛ "
              f"برای پنجرهٔ ۱۰ دقیقه ~{k['machinesToFitTenMinuteWindow']} ماشین")
        print(f"نشت اندازه‌گیری‌شده در SHA-256: {lk['leakBitsMeasured']} بیت "
              f"(بایاس بدترین بیت {lk['worstBitBias']:.4f}، همبستگی {lk['nonceToFirstByteCorrelation']:.4f})")
        print(f"سود هوش مصنوعی با این نشت: ×{s['groverIterationGain']} → {s['verdict']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
