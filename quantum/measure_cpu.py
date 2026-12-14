#!/usr/bin/env python3
"""
MEASURE — «چقدر CPU می‌خورد؟» با عدد، نه با اطمینان
=====================================================
این پروژه سقف Fluid Active CPU دارد (۴ ساعت در ۳۰ روز). هر قابلیت جدید باید
ثابت کند که سهمش از آن سقف چقدر است. این اسکریپت دو چیز را می‌سنجد:

  · CPU پردازه (user+system) — همان کمیتی که Vercel به‌عنوان Active CPU می‌شمارد
  · دیوار زمانی — آنچه کاربر حس می‌کند

و نتیجه را به درصد بودجهٔ روزانه ترجمه می‌کند (۴ ساعت/۳۰ روز ≈ ۴۸۰ ثانیه در روز).

اجرا:
    python3 quantum/measure_cpu.py
    python3 quantum/measure_cpu.py --json quantum/fixtures/quantum-cpu-budget.json
"""
from __future__ import annotations

import argparse
import json
import os
import platform
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fbt_quantum as fq

MONTHLY_CPU_SECONDS = 4 * 3600          # سهم Hobby: ۴ ساعت در ۳۰ روز
DAILY_CPU_SECONDS = MONTHLY_CPU_SECONDS / 30


def measure(label, fn):
    c0 = time.process_time()
    w0 = time.perf_counter()
    out = fn()
    cpu = time.process_time() - c0
    wall = time.perf_counter() - w0
    return {"case": label, "cpuMs": round(cpu * 1000, 2), "wallMs": round(wall * 1000, 2), "out": out}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--candles", default=os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                                     "fixtures", "candles-sample.json"))
    ap.add_argument("--demo", action="store_true", default=True)
    ap.add_argument("--json")
    ap.add_argument("--runs", type=int, default=3, help="میانگین چند اجرا")
    args = ap.parse_args(argv)

    closes = fq.synthetic_candles(420, seed=7)
    cases = {}

    def bench(label, fn):
        rows = []
        for _ in range(args.runs):
            r = measure(label, fn)
            rows.append(r)
        best = min(rows, key=lambda r: r["cpuMs"])       # کم‌ترین CPU = بهترین تخمین
        avg = sum(r["cpuMs"] for r in rows) / len(rows)
        cases[label] = {
            "cpuMsBest": best["cpuMs"],
            "cpuMsAvg": round(avg, 2),
            "wallMsBest": best["wallMs"],
            "out": best["out"]
        }

    bench("report_v2 default (governed width, 399 windows)",
          lambda: {k: v for k, v in fq.build_report_v2(closes)["budget"].items()
                   if k in ("chosenWidth", "usedWork", "exactStates", "approxStates")})
    bench("report_v2 max_work=2M (tight budget)",
          lambda: {k: v for k, v in fq.build_report_v2(closes, max_work=2_000_000)["budget"].items()
                   if k in ("chosenWidth", "usedWork", "exactStates", "approxStates")})
    bench("report_v2 max_work=40M (12q-class budget)",
          lambda: {k: v for k, v in fq.build_report_v2(closes, max_work=40_000_000)["budget"].items()
                   if k in ("chosenWidth", "exactStates", "approxStates")})
    bench("single 8-qubit circuit (one window)",
          lambda: len(fq.build_circuit(8, [1.0] * 8, 2)[0]))
    bench("single 12-qubit circuit (max width)",
          lambda: len(fq.build_circuit(12, [1.0] * 12, 2)[0]))
    bench("window_features only (no circuit, cheapest path)",
          lambda: len(fq.window_features(closes, 400, 20, 8)))

    default_cpu = cases["report_v2 default (governed width, 399 windows)"]["cpuMsBest"]
    per_cold_invocation = default_cpu / 1000
    result = {
        "ok": True,
        "schema": "fbt.quantum.cpu-budget.v1",
        "machine": {"platform": platform.platform(), "python": sys.version.split()[0]},
        "budget": {
            "monthlyCpuSeconds": MONTHLY_CPU_SECONDS,
            "dailyCpuSeconds": round(DAILY_CPU_SECONDS, 1),
            "note": "سهم Hobby: ۴ ساعت Fluid Active CPU در ۳۰ روز — همان سقفی که ۱۴۰۵/۰۸/۲۰ حساب را مکث کرد"
        },
        "cases": cases,
        "translation": {
            "defaultReportCpuMs": default_cpu,
            "defaultReportShareOfDailyBudget": round(per_cold_invocation / DAILY_CPU_SECONDS * 100, 4),
            "maxReportsPerDayOnBudget": int(DAILY_CPU_SECONDS / per_cold_invocation) if per_cold_invocation else None,
            "neverOnRequestPath": True,
            "note": "این لایه در هیچ مسیر درخواستی اجرا نمی‌شود؛ فقط CLI/cron/GitHub Action. اگر روزی به API وصل شد، همان سقف را با work_budget کمتر رعایت کن."
        }
    }

    text = json.dumps(result, ensure_ascii=False, indent=2)
    if args.json:
        with open(args.json, "w", encoding="utf-8") as fh:
            fh.write(text)
        print(f"cpu budget → {args.json}", file=sys.stderr)
    print(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
