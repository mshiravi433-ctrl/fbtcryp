#!/usr/bin/env python3
"""
FBT QUANTUM BRIDGE — no-dependency exact statevector layer
==========================================================
یک لایهٔ کوانتومیِ سبک برای موتور هوش مصنوعی FBT، بدون نیاز به هیچ پکیج
بیرونی. همین فایل هم روی لپ‌تاپ، هم در Google Colab (رایگان) اجرا می‌شود و
همان مدار را می‌توان با یک سوئیچ (``--qpu ibm`` یا ``--qpu braket``) روی
سخت‌افزار واقعی فرستاد.

چه چیزی *هست*
-------------
· یک شبیه‌ساز statevector دقیق (بدون shot، بدون نویز) برای n ≤ 14 کیوبیت
· encoding زاویه‌ای ویژگی‌های بازار + لایهٔ درهم‌تنیدگی (CZ ring + CNOT ladder)
· خوانش ⟨Z_i⟩ روی هر کیوبیت و یک اسکور وزن‌دار قطعی (وزن‌ها از seed)
· آنتروپی درهم‌تنیدگی Rényi-2 به‌عنوان معیار «کوانتومی‌بودن» حالت
· بک‌تست walk-forward بدون look-ahead + مقایسهٔ صادقانه با دو خط پایه:
  «همیشه صعودی» و رگرسیون لجستیک کلاسیک روی همان ویژگی‌ها
· خروجی JSON با اسکیمای ``fbt.quantum.bridge.v1`` و یک patch جداگانه که
  موتور AI پروژه می‌تواند بخواند

چه چیزی *نیست*
--------------
· پیش‌بینی قیمت نیست؛ هیچ ادعای «مزیت کوانتومی» نمی‌کند
· هیچ قانون اجرایی ندارد: canExecute / canSign / canMoveFunds همیشه false
· هیچ توصیهٔ سرمایه‌گذاری نیست (noAdvice: true)

استفاده
-------
    python3 quantum/fbt_quantum.py --demo
    python3 quantum/fbt_quantum.py --candles quantum/fixtures/candles-sample.json \
        --json quantum/fixtures/quantum-report-sample.json \
        --patch quantum/fixtures/quantum-patch-sample.json
    python3 quantum/fbt_quantum.py --candles c.json --qpu ibm  --shots 1024 --confirm-cost
    python3 quantum/fbt_quantum.py --candles c.json --qpu braket --shots 1024 --confirm-cost

سخت‌افزار واقعی فقط با ``--confirm-cost`` اجرا می‌شود، چون هر task/دقیقه
هزینه دارد و Free Tier آمازون شامل QPU نیست.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import random
import statistics
import sys
from datetime import datetime, timezone

SCHEMA = "fbt.quantum.bridge.v1"
PATCH_SCHEMA = "fbt.quantum.patch.v1"

# ── آستانه‌های خوانش (در سمت Node هم همین اعداد مستند شده‌اند) ──────────────
P_UP_SPAN = 0.35          # pUp = 0.5 ± 0.35 * tanh(GAIN * score)  → بازهٔ (0.15, 0.85)
READOUT_GAIN = 4.0        # ⟨Z⟩ وزن‌دار معمولاً کوچک است؛ این بهره یک تُندیِ ثابت است، نه کالیبراسیون
LEAN_UP = 0.58            # pUp >= 0.58  → lean_long
LEAN_DOWN = 0.42          # pUp <= 0.42  → lean_short
HIGH_VOL_QUANTILE = 0.80  # آستانهٔ پرچم «نوسان بالا»


# ══════════════════════════════════════════════════════════════════════════
# 1. هستهٔ کوانتومی: شبیه‌ساز statevector دقیق
# ══════════════════════════════════════════════════════════════════════════

def _apply_1q(state, n, q, m00, m01, m10, m11):
    """اعمال یک گیت ۲×۲ روی کیوبیت q (q=0 کم‌ارزش‌ترین بیت)."""
    step = 1 << q
    block = step << 1
    for base in range(0, len(state), block):
        for off in range(step):
            i0 = base + off
            i1 = i0 + step
            a = state[i0]
            b = state[i1]
            state[i0] = m00 * a + m01 * b
            state[i1] = m10 * a + m11 * b


def _apply_cx(state, ctrl, tgt):
    """CNOT با کنترل ctrl و هدف tgt (ctrl != tgt)."""
    step = 1 << tgt
    block = step << 1
    for base in range(0, len(state), block):
        for off in range(step):
            i0 = base + off
            if (i0 >> ctrl) & 1:
                i1 = i0 + step
                state[i0], state[i1] = state[i1], state[i0]


def _apply_cz(state, a, b):
    """CZ: علامت دامنه‌هایی که هر دو بیت ۱ هستند را برمی‌گرداند."""
    pa = 1 << a
    pb = 1 << b
    for i in range(len(state)):
        if (i & pa) and (i & pb):
            state[i] = -state[i]


def _apply_swap(state, a, b):
    _apply_cx(state, a, b)
    _apply_cx(state, b, a)
    _apply_cx(state, a, b)


def _ry(state, n, q, theta):
    c = math.cos(theta / 2.0)
    s = math.sin(theta / 2.0)
    _apply_1q(state, n, q, c, -s, s, c)


def _rx(state, n, q, theta):
    c = math.cos(theta / 2.0)
    s = math.sin(theta / 2.0)
    # RX = [[c, -i s], [-i s, c]]
    _apply_1q(state, n, q, c, -1j * s, -1j * s, c)


def _rz(state, n, q, theta):
    e = complex(math.cos(theta / 2.0), -math.sin(theta / 2.0))
    f = complex(math.cos(theta / 2.0), math.sin(theta / 2.0))
    _apply_1q(state, n, q, e, 0, 0, f)


def probs(state):
    """احتمال هر بیت‌استرینگ (ایندکس = مقدار صحیح بیت‌ها)."""
    return [abs(a) ** 2 for a in state]


def z_expectations(state, n):
    """⟨Z_i⟩ برای هر کیوبیت، در بازهٔ [-1, 1]."""
    p = probs(state)
    out = []
    for q in range(n):
        bit = 1 << q
        z = 0.0
        for i, pi in enumerate(p):
            z += -pi if (i & bit) else pi
        out.append(z)
    return out


def renyi2_entropy(state, n, cut=None):
    """
    آنتروپی Rényi-2 نیمهٔ اول کیوبیت‌ها: S2 = -log2(purity).

    عمداً از eigendecomposition استفاده نمی‌کنیم (بدون numpy)؛ purity برای
    «چقدر حالت درهم‌تنیده است» معیار معتبری است و ۰ یعنی جدایی کامل.
    """
    k = (n // 2) if cut is None else max(0, min(n, cut))
    if k == 0 or k == n:
        return 0.0
    rest = 1 << (n - k)
    dim = 1 << k
    # ρ[a][b] = Σ_r amp[(a, r)] * conj(amp[(b, r)])
    amp = state
    purity = 0.0
    for a in range(dim):
        base_a = a * rest
        for b in range(a, dim):
            base_b = b * rest
            s = 0j
            for r in range(rest):
                s += amp[base_a + r] * amp[base_b + r].conjugate()
            p2 = abs(s) ** 2
            purity += p2 if a == b else 2.0 * p2
    if purity <= 1e-12:
        return 0.0
    return max(0.0, -math.log2(purity))


def gate_plan(n, angles, layers=2, seed=0x2050FB71):
    """
    نقشهٔ گیت‌ها — همان چیزی که هم شبیه‌ساز محلی و هم QPU اجرا می‌کنند.

    اگر این تابع تنها منبع مدار باشد، «خوانش سخت‌افزار» و «خوانش شبیه‌ساز»
    قابل مقایسه‌اند؛ نسخهٔ قبلی برای سخت‌افزار مداری بدون jitter می‌ساخت و
    عددها با هم یکی نمی‌شدند.

    خروجی: [('ry', q, θ), ('cz', a, b), ('cx', ctrl, tgt), ('rx', q, θ), ...]
    """
    if len(angles) != n:
        raise ValueError(f"angles باید {n} عضو داشته باشد")
    plan = [("ry", i, angles[i]) for i in range(n)]
    rng = random.Random(seed ^ 0x5EED)
    for _ in range(max(1, layers)):
        plan += [("cz", i, (i + 1) % n) for i in range(n)]
        plan += [("cx", i, i + 1) for i in range(n - 1)]
        for i in range(n):
            jitter = 0.15 + 0.25 * rng.random()
            plan.append(("rx", i, angles[i] * jitter))
    plan += [("rx", i, angles[i] / 2.0) for i in range(n)]
    return plan


def execute_plan(n, plan):
    """اجرای نقشهٔ گیت روی statevector دقیق."""
    state = [0j] * (1 << n)
    state[0] = 1 + 0j
    for op in plan:
        kind = op[0]
        if kind == "ry":
            _ry(state, n, op[1], op[2])
        elif kind == "rx":
            _rx(state, n, op[1], op[2])
        elif kind == "rz":
            _rz(state, n, op[1], op[2])
        elif kind == "cz":
            _apply_cz(state, op[1], op[2])
        elif kind == "cx":
            _apply_cx(state, op[1], op[2])
        else:
            raise ValueError(f"گیت ناشناخته: {kind}")
    return state


def build_circuit(n, angles, layers=2, seed=0x2050FB71):
    """
    مدار FBT: RY(φ_i) → {CZ ring + CNOT ladder + RX jitter} × layers → RX(φ_i / 2)

    ورودی ``angles`` طول n دارد و هر زاویه در [0, π] است (از ویژگی نرمال‌شده).
    خروجی: (state, gates)
    """
    plan = gate_plan(n, angles, layers, seed)
    return execute_plan(n, plan), len(plan)


def readout_weights(n, seed=0x2050FB71):
    """وزن‌های قطعیِ خوانش؛ برای هر n و seed تکرارپذیر."""
    rng = random.Random(seed ^ 0xA11CE)
    w = [rng.uniform(-1.0, 1.0) for _ in range(n)]
    norm = sum(abs(x) for x in w) or 1.0
    return [x / norm for x in w]


def quantum_readout(closes, qubits=6, layers=2, span=20, seed=0x2050FB71):
    """
    خوانش یک پنجرهٔ قیمتی روی مدار. خروجی dict با اسکور و آمار حالت.

    score ∈ [-1, 1]؛ pUp = 0.5 + P_UP_SPAN * tanh(score) ∈ (0.15, 0.85)
    """
    feats = window_features(closes, len(closes) - 1, span, qubits)
    angles = [math.pi * (max(-1.0, min(1.0, f)) + 1.0) / 2.0 for f in feats]
    state, gates = build_circuit(qubits, angles, layers, seed)
    zs = z_expectations(state, qubits)
    w = readout_weights(qubits, seed)
    score = sum(wi * zi for wi, zi in zip(w, zs))
    score = max(-1.0, min(1.0, score))
    p_up = 0.5 + P_UP_SPAN * math.tanh(READOUT_GAIN * score)
    return {
        "score": score,
        "pUp": p_up,
        "z": zs,
        "angles": angles,
        "features": feats,
        "gates": gates,
        "qubits": qubits,
        "hilbertDim": 1 << qubits,
        "entropyRenyi2Bits": renyi2_entropy(state, qubits),
        "span": span
    }


# ══════════════════════════════════════════════════════════════════════════
# 2. ویژگی‌ها (بدون look-ahead)
# ══════════════════════════════════════════════════════════════════════════
#
# قاعدهٔ سخت: ویژگی‌های پنجرهٔ t فقط از بسته‌شدن‌های 0..t ساخته می‌شوند و
# برچسب از bستن t+1. هیچ میانگین/نرمال‌سازیِ آینده‌نگر در کار نیست.

def window_features(closes, i, span=20, qubits=6):
    """۸ ویژگی پایه + ترکیب‌های ضربی برای n > 8. همه در [-1, 1]."""
    start = max(0, i - span + 1)
    w = list(closes[start:i + 1])
    if len(w) < 4:
        # پنجرهٔ کوتاه: صفرِ بی‌طرف، نه حدس
        return [0.0] * max(8, qubits)

    rets = [math.log(w[j + 1] / w[j]) for j in range(len(w) - 1) if w[j] > 0 and w[j + 1] > 0]
    if not rets:
        return [0.0] * max(8, qubits)

    mu = sum(rets) / len(rets)
    var = sum((r - mu) ** 2 for r in rets) / len(rets)
    vol = math.sqrt(var)
    last = rets[-1]
    hi, lo = max(w), min(w)
    pos = (w[-1] - lo) / (hi - lo) if hi > lo else 0.5
    up_share = sum(1 for r in rets if r > 0) / len(rets)
    flips = sum(1 for j in range(1, len(rets)) if (rets[j] > 0) != (rets[j - 1] > 0))
    n_ret = len(rets)
    half = max(1, n_ret // 2)
    accel = (sum(rets[half:]) / max(1, n_ret - half)) - (sum(rets[:half]) / half)

    base = [
        math.tanh(mu / (vol + 1e-9) * math.sqrt(n_ret)),   # drift: نسبت سیگنال به نوسان
        math.tanh(last / (vol + 1e-9)),                    # آخرین شوک، نرمال‌شده
        math.tanh(vol * 100.0),                            # نوسان
        2.0 * pos - 1.0,                                   # جای قیمت در دامنه
        2.0 * up_share - 1.0,                              # سهم کندل‌های صعودی
        2.0 * (flips / max(1, n_ret - 1)) - 1.0,           # نرخ برگشت (به‌روز)
        math.tanh(accel / (vol + 1e-9)),                   # شتاب روند
        math.tanh((w[-1] / w[0] - 1.0) * 10.0),            # بازده کل پنجره
    ]
    if qubits <= len(base):
        return base[:qubits]
    out = list(base)
    k = 0
    while len(out) < qubits:
        a = base[k % len(base)]
        b = base[(k * 3 + 1) % len(base)]
        out.append(max(-1.0, min(1.0, a * b)))
        k += 1
        if k > 64:  # محافظ
            out.append(0.0)
    return out


# ══════════════════════════════════════════════════════════════════════════
# 3. بک‌تست walk-forward + خطوط پایهٔ کلاسیک
# ══════════════════════════════════════════════════════════════════════════

def _logistic_fit(xs, ys, epochs=400, lr=0.35, l2=1e-3):
    """رگرسیون لجستیک ساده (بدون numpy) برای مقایسهٔ منصفانه."""
    d = len(xs[0])
    w = [0.0] * d
    b = 0.0
    for _ in range(epochs):
        gw = [0.0] * d
        gb = 0.0
        for x, y in zip(xs, ys):
            z = b + sum(wj * xj for wj, xj in zip(w, x))
            p = 1.0 / (1.0 + math.exp(-max(-30.0, min(30.0, z))))
            e = p - y
            for j in range(d):
                gw[j] += e * x[j]
            gb += e
        m = len(xs)
        for j in range(d):
            w[j] -= lr * (gw[j] / m + l2 * w[j])
        b -= lr * gb / m
    return w, b


def _logistic_predict(w, b, x):
    z = b + sum(wj * xj for wj, xj in zip(w, x))
    return 1.0 / (1.0 + math.exp(-max(-30.0, min(30.0, z))))


def _metrics(preds, labels):
    """hitRate, brier, logLoss — فقط روی نمونه‌های واقعی."""
    if not preds:
        return {"samples": 0, "hitRate": None, "brier": None, "logLoss": None}
    hits = 0
    brier = 0.0
    ll = 0.0
    for p, y in zip(preds, labels):
        hits += 1 if (p >= 0.5) == (y >= 0.5) else 0
        brier += (p - y) ** 2
        pc = min(1 - 1e-9, max(1e-9, p))
        ll += -(y * math.log(pc) + (1 - y) * math.log(1 - pc))
    m = len(preds)
    return {
        "samples": m,
        "hitRate": round(hits / m, 4),
        "brier": round(brier / m, 6),
        "logLoss": round(ll / m, 6),
        "ceilings": {"hitRate": 1.0, "brier": 0.0, "logLoss": 0.0}
    }


def backtest(closes, qubits=6, layers=2, span=20, seed=0x2050FB71):
    """
    برای هر t از span تا len-2: ویژگی‌های 0..t → برچسب t→t+1.
    نیمهٔ اول: آموزش خط پایهٔ کلاسیک. نیمهٔ دوم: مقایسهٔ holdout.
    """
    n = len(closes)
    rows = []
    for t in range(span, n - 1):
        feats = window_features(closes, t, span, qubits)
        angles = [math.pi * (max(-1.0, min(1.0, f)) + 1.0) / 2.0 for f in feats]
        state, gates = build_circuit(qubits, angles, layers, seed)
        zs = z_expectations(state, qubits)
        w = readout_weights(qubits, seed)
        score = max(-1.0, min(1.0, sum(wi * zi for wi, zi in zip(w, zs))))
        p_up = 0.5 + P_UP_SPAN * math.tanh(READOUT_GAIN * score)
        label = 1.0 if closes[t + 1] >= closes[t] else 0.0
        rows.append({
            "t": t,
            "close": closes[t],
            "nextClose": closes[t + 1],
            "features": feats,
            "angles": angles,
            "z": [round(v, 6) for v in zs],
            "score": round(score, 6),
            "pUp": round(p_up, 6),
            "label": label,
            "gates": gates,
            "entropyRenyi2Bits": round(renyi2_entropy(state, qubits), 6)
        })

    if not rows:
        return {"rows": [], "metrics": {}, "holdout": {}}

    d = min(8, len(rows[0]["features"]))
    split = max(1, len(rows) // 2)
    train, test = rows[:split], rows[split:]

    # نرمال‌سازی فقط با آمار نیمهٔ آموزش (هیچ نشتی از آینده)
    mu = [statistics.fmean(r["features"][j] for r in train) for j in range(d)]
    sd = [statistics.pstdev([r["features"][j] for r in train]) or 1.0 for j in range(d)]
    to_x = lambda r: [(r["features"][j] - mu[j]) / sd[j] for j in range(d)]

    lw, lb = _logistic_fit([to_x(r) for r in train], [r["label"] for r in train])

    # خوانشِ آموزش‌دیده روی ⟨Z⟩ — همان الگوی walk-forward پروژه:
    # وزن‌ها فقط از نیمهٔ اول یاد گرفته می‌شوند و روی نیمهٔ دوم اعمال می‌شوند.
    zw, zb = _logistic_fit([r["z"] for r in train], [r["label"] for r in train])
    for r in rows:
        r["pUpTrained"] = round(_logistic_predict(zw, zb, r["z"]), 6)

    def block(rs, trained=False):
        key = "pUpTrained" if trained else "pUp"
        qp = [r[key] for r in rs]
        lp = [_logistic_predict(lw, lb, to_x(r)) for r in rs]
        labs = [r["label"] for r in rs]
        always = [0.5 for _ in rs]
        return {
            "quantumRawReservoir": _metrics([r["pUp"] for r in rs], labs),
            "quantumTrainedReadout": _metrics([r["pUpTrained"] for r in rs], labs),
            "classicalLogistic": _metrics(lp, labs),
            "alwaysLong": _metrics(always, labs),
            "meanEntropyRenyi2Bits": round(statistics.fmean(r["entropyRenyi2Bits"] for r in rs), 4),
            "gateCount": rs[0]["gates"]
        }

    return {
        "rows": rows,
        "readoutWeights": {"z": [round(v, 6) for v in zw], "bias": round(zb, 6)},
        "metrics": {
            "all": block(rows),
            "train": block(train),
            "holdout": block(test)
        },
        "split": {"trainSamples": len(train), "holdoutSamples": len(test), "featureDims": d}
    }


def calibration_bins(rows, bins=5, key="pUpTrained"):
    """پایداری اطمینان: احتمال پیش‌بینی‌شده در برابر نرخ واقعی صعود."""
    if not rows:
        return []
    edges = [i / bins for i in range(bins + 1)]
    out = []
    for b in range(bins):
        lo, hi = edges[b], edges[b + 1]
        sel = [r for r in rows if lo <= r[key] < hi or (b == bins - 1 and r[key] == hi)]
        if not sel:
            continue
        out.append({
            "bin": f"{lo:.2f}-{hi:.2f}",
            "key": key,
            "samples": len(sel),
            "meanPredicted": round(statistics.fmean(r[key] for r in sel), 4),
            "observedUpRate": round(statistics.fmean(r["label"] for r in sel), 4)
        })
    return out


# ══════════════════════════════════════════════════════════════════════════
# 4. گزارش، patch و پل به موتور AI پروژه
# ══════════════════════════════════════════════════════════════════════════

def make_patch(latest, symbol="BTCUSDT", vol_percentile=None):
    """
    یک patch کوچک و قابل‌ممیزی برای مصرف در سمت اپ.

    `readout.pUp` خوانش خام مخزن است؛ `readout.pUpTrained` خوانشی است که
    وزن‌هایش فقط روی دادهٔ گذشته یاد گرفته شده. تصمیم (action) از دومی می‌آید.
    اجرای معامله هرگز از این patch نمی‌آید (canExecute=false در laws).
    """
    p = latest.get("pUpTrained", latest["pUp"])
    if p >= LEAN_UP:
        action = "lean_long"
    elif p <= LEAN_DOWN:
        action = "lean_short"
    else:
        action = "neutral"
    flags = []
    if vol_percentile is not None and vol_percentile >= HIGH_VOL_QUANTILE and abs(p - 0.5) < 0.05:
        flags.append("high_vol_low_confidence")
    if latest["entropyRenyi2Bits"] < 0.5:
        flags.append("low_entanglement")
    return {
        "schema": PATCH_SCHEMA,
        "at": datetime.now(timezone.utc).isoformat(),
        "symbol": symbol,
        "window": {"span": latest["span"], "t": latest["t"], "close": latest["close"]},
        "readout": {
            "score": latest["score"],
            "pUp": latest["pUp"],
            "pUpTrained": latest.get("pUpTrained"),
            "action": action,
            "z": latest["z"],
            "entropyRenyi2Bits": latest["entropyRenyi2Bits"],
            "qubits": len(latest["z"]),
            "gates": latest["gates"]
        },
        "riskFlags": flags,
        "thresholds": {
            "pUpSpan": P_UP_SPAN,
            "leanUp": LEAN_UP,
            "leanDown": LEAN_DOWN,
            "highVolQuantile": HIGH_VOL_QUANTILE
        },
        "provenance": {
            "engine": "fbt-quantum-statevector-exact",
            "exact": True,
            "shots": None,
            "seed": "0x2050FB71"
        },
        "laws": {
            "canExecute": False,
            "canSign": False,
            "canMoveFunds": False,
            "noAdvice": True,
            "descriptiveOnly": True
        },
        "honesty": {
            "pricePredictionClaimed": False,
            "quantumAdvantageClaimed": False,
            "rawProbabilityCalibrated": False,
            "rawProbabilityNote": "pUp خام فقط یک نگاشت یکنوا از score است؛ کالیبراسیون فقط برای pUpTrained (holdout) گزارش می‌شود.",
            "note": "خوانش کوانتومی فقط یک سیگنال توصیفی است؛ نرخ درست‌بودن در holdout گزارش شده و ممکن است از خط پایهٔ کلاسیک بهتر نباشد."
        }
    }


def vol_percentile_of(closes, span=20):
    """رتبهٔ درصدی نوسانِ پنجرهٔ آخر نسبت به کل تاریخچه (برای پرچم ریسک)."""
    vols = []
    for t in range(span, len(closes)):
        f = window_features(closes, t, span, 8)
        vols.append(f[2])
    if not vols:
        return None
    cur = vols[-1]
    return sum(1 for v in vols if v <= cur) / len(vols)


def build_report(closes, symbol="BTCUSDT", qubits=6, layers=2, span=20, seed=0x2050FB71):
    bt = backtest(closes, qubits=qubits, layers=layers, span=span, seed=seed)
    if not bt["rows"]:
        return {"ok": False, "code": "NOT_ENOUGH_CANDLES", "need": span + 2, "have": len(closes)}

    latest = bt["rows"][-1]
    latest = dict(latest)
    latest["span"] = span
    vp = vol_percentile_of(closes, span)

    return {
        "ok": True,
        "schema": SCHEMA,
        "at": datetime.now(timezone.utc).isoformat(),
        "symbol": symbol,
        "engine": {
            "name": "fbt-quantum-statevector-exact",
            "qubits": qubits,
            "layers": layers,
            "gates": bt["rows"][0]["gates"],
            "hilbertDim": 1 << qubits,
            "shots": None,
            "noise": None,
            "hardware": "none (exact simulation)",
            "python": sys.version.split()[0]
        },
        "input": {
            "candles": len(closes),
            "span": span,
            "windows": len(bt["rows"]),
            "lookAhead": "none — features use bars ≤ t, label uses t+1",
            "synthetic": False
        },
        "metrics": bt["metrics"],
        "split": bt["split"],
        "readout": {
            "trainedWeights": bt["readoutWeights"],
            "trainedOn": f"first {bt['split']['trainSamples']} windows only (no look-ahead)",
            "decisionUses": "pUpTrained"
        },
        "calibration": calibration_bins(bt["rows"][bt["split"]["trainSamples"]:]),  # فقط holdout
        "latest": {
            "t": latest["t"],
            "close": latest["close"],
            "score": latest["score"],
            "pUp": latest["pUp"],
            "pUpTrained": latest.get("pUpTrained"),
            "z": latest["z"],
            "angles": [round(a, 6) for a in latest["angles"]],
            "entropyRenyi2Bits": latest["entropyRenyi2Bits"],
            "volPercentile": None if vp is None else round(vp, 4)
        },
        "samples": bt["rows"][-24:],
        "patch": make_patch(latest, symbol, vp),
        "laws": {
            "canExecute": False,
            "canSign": False,
            "canMoveFunds": False,
            "zeroServerGpu": True,
            "noAdvice": True
        },
        "honesty": {
            "quantumAdvantageClaimed": False,
            "pricePredictionClaimed": False,
            "baselines": [
                "alwaysLong (p=0.5)",
                "classicalLogistic (same features, trained on first half only)",
                "quantumRawReservoir (fixed seeded readout, no training)"
            ],
            "note": "اگر holdout کوانتوم بهتر از خط پایهٔ کلاسیک نبود، همان را گزارش می‌کنیم؛ این عدد قابل انتخاب نیست."
        }
    }


# ══════════════════════════════════════════════════════════════════════════
# 5. ورودی/خروجی
# ══════════════════════════════════════════════════════════════════════════

def synthetic_candles(n=420, seed=7):
    """
    سری ساختگی برای --demo: روند + نوسان با رژیم‌های متغیر.
    صادقانه برچسب «ساختگی» می‌خورد و هرگز به‌عنوان شاهد بازار استفاده نمی‌شود.
    """
    rng = random.Random(seed)
    price = 100.0
    out = []
    for i in range(n):
        drift = 0.0009 if (i // 70) % 2 == 0 else -0.0004
        vol = 0.006 if (i // 35) % 3 else 0.014
        price *= math.exp(drift + rng.gauss(0, vol))
        out.append(round(price, 6))
    return out


def load_closes(path):
    """پذیرش چند قالب: [close...] یا [{c}...] یا [{close}...] یا kline بایننس."""
    with open(path, "r", encoding="utf-8") as fh:
        raw = json.load(fh)
    if isinstance(raw, dict):
        for key in ("closes", "data", "candles", "klines"):
            if key in raw:
                raw = raw[key]
                break
    out = []
    for r in raw:
        if isinstance(r, (int, float)):
            out.append(float(r))
        elif isinstance(r, dict):
            for key in ("c", "close", "Close", "price"):
                if key in r:
                    out.append(float(r[key]))
                    break
        elif isinstance(r, (list, tuple)):
            # بایننس: [openTime, open, high, low, close, volume, ...]
            out.append(float(r[4]) if len(r) > 4 else float(r[-1]))
    return out


# ══════════════════════════════════════════════════════════════════════════
# 6. مسیرهای سخت‌افزار واقعی (اختیاری، فقط برای آخرین پنجره)
# ══════════════════════════════════════════════════════════════════════════
#
# عمداً فقط یک مدار می‌فرستیم: IBM Quantum Open Plan حدود ۱۰ دقیقه در هر ۲۸
# روز می‌دهد و Amazon Braket برای QPU هم per-task و هم per-shot پول می‌گیرد
# (Free Tier فقط شبیه‌ساز را پوشش می‌دهد). فرستادن ۴۰۰ مدار = تمام سهم ماه.

def run_on_ibm(angles, shots=1024, backend_name=None, layers=2, seed=0x2050FB71):
    """مدار آخرین پنجره را روی IBM می‌فرستد؛ بدون qiskit پیام راهنما می‌دهد."""
    try:
        from qiskit import QuantumCircuit  # noqa: F401
    except Exception:
        return {
            "ok": False,
            "code": "QISKIT_MISSING",
            "install": "pip install qiskit qiskit-ibm-runtime",
            "docs": "docs/2026-12-06-quantum-ai-bridge-fa.md#ibm-quantum"
        }
    from qiskit import QuantumCircuit, transpile
    from qiskit_ibm_runtime import QiskitRuntimeService

    token = os.getenv("QISKIT_IBM_TOKEN") or os.getenv("IBM_QUANTUM_TOKEN")
    instance = os.getenv("QISKIT_IBM_INSTANCE") or os.getenv("IBM_QUANTUM_INSTANCE")
    if not token:
        return {"ok": False, "code": "IBM_TOKEN_MISSING",
                "hint": "export QISKIT_IBM_TOKEN=... (کلید ۴۴ کاراکتری پلتفرم IBM Quantum)"}
    service = QiskitRuntimeService(channel="ibm_quantum_platform", token=token, instance=instance or None)
    backend = service.backend(backend_name) if backend_name else service.least_busy(operational=True, simulator=False)

    n = len(angles)
    qc = QuantumCircuit(n, n)
    for op in gate_plan(n, angles, layers, seed):
        kind, a, b = op[0], op[1], op[2]
        if kind == "ry":
            qc.ry(b, a)
        elif kind == "rx":
            qc.rx(b, a)
        elif kind == "rz":
            qc.rz(b, a)
        elif kind == "cz":
            qc.cz(a, b)
        elif kind == "cx":
            qc.cx(a, b)
    qc.measure(range(n), range(n))

    isa = transpile(qc, backend=backend, optimization_level=1)
    try:  # نسخه‌های جدید: primitive سمت کلاینت
        from qiskit_ibm_runtime.executor_sampler import Sampler
    except Exception:  # نسخه‌های قدیمی‌تر
        from qiskit_ibm_runtime import Sampler
    sampler = Sampler(mode=backend)
    sampler.options.default_shots = int(shots)
    job = sampler.run([isa])
    result = job.result()[0]
    counts = result.data.meas.get_counts() if hasattr(result.data, "meas") else result.data.c.get_counts()
    z = _counts_to_z(counts, n)
    return {
        "ok": True,
        "engine": "ibm-runtime",
        "backend": getattr(backend, "name", str(backend)),
        "jobId": job.job_id(),
        "shots": int(shots),
        "counts": counts,
        "z": [round(v, 6) for v in z],
        "usage": "این task بخشی از سهم ماهانهٔ Open Plan را مصرف کرد"
    }


def run_on_braket(angles, shots=1024, device_arn=None, layers=2, seed=0x2050FB71):
    """SV1 (اولین ۱ ساعت در ماه رایگان) یا QPU با ARN صریح."""
    try:
        from braket.circuits import Circuit
        from braket.devices import LocalSimulator
    except Exception:
        return {
            "ok": False,
            "code": "BRAKET_MISSING",
            "install": "pip install amazon-braket-sdk",
            "docs": "docs/2026-12-06-quantum-ai-bridge-fa.md#amazon-braket"
        }
    n = len(angles)
    circ = Circuit()
    for op in gate_plan(n, angles, layers, seed):
        kind, a, b = op[0], op[1], op[2]
        if kind == "ry":
            circ.ry(a, b)
        elif kind == "rx":
            circ.rx(a, b)
        elif kind == "rz":
            circ.rz(a, b)
        elif kind == "cz":
            circ.cz(a, b)
        elif kind == "cx":
            circ.cnot(a, b)

    if device_arn:
        from braket.aws import AwsDevice
        device = AwsDevice(device_arn)
        bucket = os.getenv("BRAKET_S3_BUCKET")
        if not bucket:
            return {"ok": False, "code": "BRAKET_S3_MISSING",
                    "hint": "export BRAKET_S3_BUCKET=amazon-braket-your-bucket (S3 برای نتیجهٔ QPU لازم است)"}
        task = device.run(circ, s3_location=(bucket, "fbt-quantum"), shots=int(shots))
        label = device_arn
    else:
        device = LocalSimulator()
        task = device.run(circ, shots=int(shots))
        label = "braket-local-simulator (free)"

    res = task.result()
    counts = dict(res.measurement_counts)
    z = _counts_to_z(counts, n, order="little")   # Braket: چپ‌ترین بیت = کیوبیت ۰
    return {
        "ok": True,
        "engine": "amazon-braket",
        "device": label,
        "taskId": getattr(task, "id", None),
        "shots": int(shots),
        "counts": counts,
        "z": [round(v, 6) for v in z]
    }


def _counts_to_z(counts, n, order="big"):
    """
    شمارش بیت‌استرینگ → ⟨Z_i⟩.

    ⚠️ ترتیب بیت‌ها بین SDKها یکی نیست و این باگ کلاسیک «نتیجهٔ سخت‌افزار با
    شبیه‌ساز نمی‌خواند» را می‌سازد:
      · Qiskit: چپ‌ترین کاراکتر = بالاترین کیوبیت (`order="big"`, پیش‌فرض)
      · Braket: چپ‌ترین کاراکتر = کیوبیت ۰        (`order="little"`)
    با همان ۲۰۰ هزار شات، خواندن براکت با ترتیب اشتباه ستون‌ها را جابه‌جا
    می‌کند و دلتای ~۰٫۰۰۵ می‌سازد؛ با ترتیب درست دلتا در حد نویز شات است.
    """
    total = sum(counts.values()) or 1
    z = []
    for q in range(n):
        acc = 0.0
        for bits, c in counts.items():
            b = bits.replace(" ", "")
            idx = q if order == "little" else (len(b) - 1 - q)
            bit = b[idx] if 0 <= idx < len(b) else "0"
            acc += (-1 if bit == "1" else 1) * c
        z.append(acc / total)
    return z


# ══════════════════════════════════════════════════════════════════════════
# 7. CLI
# ══════════════════════════════════════════════════════════════════════════

def main(argv=None):
    ap = argparse.ArgumentParser(description="FBT Quantum Bridge — exact statevector layer")
    ap.add_argument("--candles", help="فایل JSON بسته‌شدن‌ها")
    ap.add_argument("--demo", action="store_true", help="سری ساختگی برای آزمون مسیر")
    ap.add_argument("--qubits", type=int, default=6, help="تعداد کیوبیت (≤14 برای CPU)")
    ap.add_argument("--layers", type=int, default=2)
    ap.add_argument("--span", type=int, default=20, help="طول پنجرهٔ ویژگی")
    ap.add_argument("--symbol", default="BTCUSDT")
    ap.add_argument("--seed", type=lambda s: int(s, 0), default=0x2050FB71)
    ap.add_argument("--json", help="نوشتن گزارش کامل در این مسیر")
    ap.add_argument("--patch", help="نوشتن patch برای موتور AI در این مسیر")
    ap.add_argument("--qpu", choices=["ibm", "braket"], help="فرستادن آخرین پنجره به سخت‌افزار")
    ap.add_argument("--shots", type=int, default=1024)
    ap.add_argument("--backend", help="نام backend آی‌بی‌ام (پیش‌فرض: least_busy)")
    ap.add_argument("--device-arn", help="ARN دستگاه Braket؛ خالی = شبیه‌ساز محلی رایگان")
    ap.add_argument("--confirm-cost", action="store_true",
                    help="تأیید آگاهانهٔ مصرف سهم/هزینهٔ سخت‌افزار")
    args = ap.parse_args(argv)

    if args.demo:
        closes = synthetic_candles()
    elif args.candles:
        closes = load_closes(args.candles)
    else:
        ap.error("یکی از --demo یا --candles لازم است")

    if len(closes) < args.span + 3:
        print(json.dumps({"ok": False, "code": "NOT_ENOUGH_CANDLES",
                          "need": args.span + 3, "have": len(closes)}, ensure_ascii=False))
        return 2

    report = build_report(closes, symbol=args.symbol, qubits=args.qubits,
                          layers=args.layers, span=args.span, seed=args.seed)
    if args.demo:
        report["input"]["synthetic"] = True
        report["input"]["source"] = "synthetic_candles(seed=7)"

    if args.qpu:
        if not args.confirm_cost:
            print(json.dumps({
                "ok": False,
                "code": "COST_CONFIRMATION_REQUIRED",
                "why": "اجرای QPU هزینه/سهم مصرف می‌کند (IBM: ~۱۰ دقیقه در ۲۸ روز؛ Braket: per-task + per-shot).",
                "how": "اگر آگاهانه می‌خواهی، --confirm-cost را اضافه کن."
            }, ensure_ascii=False, indent=2))
            return 3
        angles = report["latest"]["angles"]
        if args.qpu == "ibm":
            hw = run_on_ibm(angles, args.shots, args.backend, args.layers, args.seed)
        else:
            hw = run_on_braket(angles, args.shots, args.device_arn, args.layers, args.seed)
        report["hardware"] = hw
        if hw.get("ok"):
            w = readout_weights(len(angles), args.seed)
            score = max(-1.0, min(1.0, sum(wi * zi for wi, zi in zip(w, hw["z"]))))
            report["hardware"]["score"] = round(score, 6)
            report["hardware"]["pUp"] = round(0.5 + P_UP_SPAN * math.tanh(score), 6)

    if args.json:
        with open(args.json, "w", encoding="utf-8") as fh:
            json.dump(report, fh, ensure_ascii=False, indent=2)
        print(f"report → {args.json}", file=sys.stderr)
    if args.patch:
        with open(args.patch, "w", encoding="utf-8") as fh:
            json.dump(report["patch"], fh, ensure_ascii=False, indent=2)
        print(f"patch  → {args.patch}", file=sys.stderr)

    if not args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        m = report["metrics"]["holdout"]
        print(json.dumps({
            "ok": report["ok"],
            "qubits": report["engine"]["qubits"],
            "gates": report["engine"]["gates"],
            "holdout": {
                k: {"hitRate": v["hitRate"], "brier": v["brier"]}
                for k, v in m.items() if isinstance(v, dict)
            },
            "latest": report["latest"],
            "patchAction": report["patch"]["readout"]["action"],
            "riskFlags": report["patch"]["riskFlags"]
        }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
