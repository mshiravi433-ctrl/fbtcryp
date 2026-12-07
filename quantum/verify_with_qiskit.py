#!/usr/bin/env python3
"""
CROSS-CHECK — verify the no-dependency simulator against Qiskit Aer
===================================================================
فایل ``fbt_quantum.py`` شبیه‌ساز خودش را دارد. این اسکریپت همان مدار را با
Qiskit/Aer می‌سازد و ⟨Z⟩ هر کیوبیت را مقایسه می‌کند. اگر اختلاف از ۱e-۶ بیشتر
باشد، شکست می‌خورد.

اجرا (نیاز به qiskit + qiskit-aer؛ در Colab از پیش نصب‌اند):
    pip install qiskit qiskit-aer
    python3 quantum/verify_with_qiskit.py --candles quantum/fixtures/candles-sample.json
    python3 quantum/verify_with_qiskit.py --self        # بدون فایل، سری ساختگی
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import fbt_quantum as fq


def build_qiskit_circuit(n, angles, layers=2):
    """همان مدار fbt_quantum.build_circuit — RY → (CZ ring + CX ladder + RX jitter) → RX/2."""
    from qiskit import QuantumCircuit

    qc = QuantumCircuit(n)
    for i, a in enumerate(angles):
        qc.ry(a, i)
    # jitter باید با همان RNG و همان ترتیب مصرف شود
    import random
    rng = random.Random(0x2050FB71 ^ 0x5EED)
    for _ in range(max(1, layers)):
        for i in range(n):
            qc.cz(i, (i + 1) % n)
        for i in range(n - 1):
            qc.cx(i, i + 1)
        for i in range(n):
            jitter = 0.15 + 0.25 * rng.random()
            qc.rx(angles[i] * jitter, i)
    for i, a in enumerate(angles):
        qc.rx(a / 2.0, i)
    return qc


def aer_expectations(qc, n):
    from qiskit.quantum_info import SparsePauliOp
    from qiskit_aer.primitives import EstimatorV2

    est = EstimatorV2()
    obs = []
    for q in range(n):
        label = "I" * (n - 1 - q) + "Z" + "I" * q   # qiskit: q0 = rightmost
        obs.append(SparsePauliOp(label))
    res = est.run([(qc, obs)]).result()[0]
    return [float(v) for v in res.data.evs]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--candles")
    ap.add_argument("--self", action="store_true")
    ap.add_argument("--qubits", type=int, default=6)
    ap.add_argument("--tol", type=float, default=1e-6)
    args = ap.parse_args()

    if args.candles:
        closes = fq.load_closes(args.candles)
    else:
        closes = fq.synthetic_candles(160, seed=11)
    n = args.qubits
    span = 20
    t = len(closes) - 2
    feats = fq.window_features(closes, t, span, n)
    angles = [math.pi * (max(-1.0, min(1.0, f)) + 1.0) / 2.0 for f in feats]

    state, gates = fq.build_circuit(n, angles, layers=2)
    z_ours = fq.z_expectations(state, n)
    z_ref = aer_expectations(build_qiskit_circuit(n, angles, 2), n)

    deltas = [abs(a - b) for a, b in zip(z_ours, z_ref)]
    worst = max(deltas) if deltas else 0.0
    # احتمال‌ها هم چک می‌شوند تا اگر فقط ⟨Z⟩ تصادفاً جور شد معلوم شود
    from qiskit.quantum_info import Statevector
    sv = Statevector(build_qiskit_circuit(n, angles, 2))
    p_ref = sv.probabilities_dict()
    p_ours = {format(i, f"0{n}b"): p for i, p in enumerate(fq.probs(state)) if p > 1e-12}
    common = set(p_ref) & set(p_ours)
    dp = max((abs(p_ref[k] - p_ours[k]) for k in common), default=0.0)

    result = {
        "ok": bool(worst <= args.tol and dp <= args.tol),
        "qubits": n,
        "gates": gates,
        "hilbertDim": 1 << n,
        "maxZDelta": float(worst),
        "maxProbabilityDelta": float(dp),
        "tolerance": args.tol,
        "zOurs": [round(v, 8) for v in z_ours],
        "zQiskitAer": [round(v, 8) for v in z_ref],
        "entropyRenyi2Bits": round(fq.renyi2_entropy(state, n), 8),
        "normAfterBuild": None
    }
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
