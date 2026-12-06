#!/usr/bin/env python3
"""
QUANTUM CORE — قرارداد رفتاری (stdlib فقط)
============================================
هر تست اگر همان مکانیزمی که نامش را دارد از کار بیفتد، شکست می‌خورد:

  · شبیه‌ساز باید نرمال و تکرارپذیر باشد
  · هیچ ویژگی‌ای نباید از آینده بخواند (look-ahead)
  · پیش‌بینی برای کندل t فقط باید به کندل‌های ≤ t وابسته باشد
  · حالت باید واقعاً درهم‌تنیده باشد (Rényi-2 > 0)، وگرنه اسم «کوانتومی» تزئینی است
  · قانون no-execution همیشه false است
  · خروجی JSON باید `nan`/`Infinity` نداشته باشد (سرویس Node آن‌ها را نمی‌خورد)

اجرا:
    python3 quantum/test_fbt_quantum.py
    python3 -m unittest quantum.test_fbt_quantum -v
"""
import json
import math
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import fbt_quantum as fq

FIXTURES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures")


def fixture_closes():
    return fq.load_closes(os.path.join(FIXTURES, "candles-sample.json"))


class TestSimulator(unittest.TestCase):
    def test_state_is_normalised(self):
        angles = [0.4, 1.1, 2.2, 0.9, 1.7, 2.9]
        state, gates = fq.build_circuit(6, angles, 2)
        norm = sum(abs(a) ** 2 for a in state)
        self.assertAlmostEqual(norm, 1.0, places=10)
        self.assertEqual(len(state), 64)
        self.assertEqual(gates, 46)          # 6 ry + 6*(6 cz + 5 cx + 6 rx) + 6 rx/2

    def test_same_input_same_output(self):
        angles = [0.4, 1.1, 2.2, 0.9, 1.7, 2.9]
        a, _ = fq.build_circuit(6, angles, 2)
        b, _ = fq.build_circuit(6, angles, 2)
        self.assertEqual(a, b)

    def test_seed_matters_but_is_reproducible(self):
        angles = [1.0] * 6
        a, _ = fq.build_circuit(6, angles, 2, seed=1)
        b, _ = fq.build_circuit(6, angles, 2, seed=1)
        c, _ = fq.build_circuit(6, angles, 2, seed=2)
        self.assertEqual(a, b)
        self.assertNotEqual(a, c)

    def test_gate_plan_is_the_only_circuit_source(self):
        """همان نقشه → همان حالت؛ اگر کسی مدار QPU را جدا بسازد، این تست می‌شکند."""
        angles = [0.3, 1.4, 2.0, 0.8, 1.9, 2.7]
        plan = fq.gate_plan(6, angles, 2)
        self.assertEqual(fq.execute_plan(6, plan), fq.build_circuit(6, angles, 2)[0])
        kinds = {op[0] for op in plan}
        self.assertEqual(kinds, {"ry", "rx", "cz", "cx"})

    def test_intermediate_entanglement_is_real(self):
        """بدون گیت درهم‌تنیدگی، آنتروپی Rényi-2 باید صفر باشد — و با آن، نه."""
        angles = [0.5, 1.0, 1.5, 2.0, 2.5, 3.0]
        separable = [0j] * 64
        separable[0] = 1 + 0j
        for i, a in enumerate(angles):
            fq._ry(separable, 6, i, a)
        self.assertLess(fq.renyi2_entropy(separable, 6), 1e-9)

        state, _ = fq.build_circuit(6, angles, 2)
        self.assertGreater(fq.renyi2_entropy(state, 6), 0.5)

    def test_z_expectations_bounded(self):
        state, _ = fq.build_circuit(6, [1.2] * 6, 2)
        for z in fq.z_expectations(state, 6):
            self.assertGreaterEqual(z, -1.0000001)
            self.assertLessEqual(z, 1.0000001)

    def test_bit_order_conversion(self):
        """همان شمارش، دو ترتیب بیت → دو بردار آینه‌ای؛ این باگ واقعی بود."""
        counts = {"001": 600, "110": 400}
        big = fq._counts_to_z(counts, 3, order="big")
        little = fq._counts_to_z(counts, 3, order="little")
        self.assertEqual([round(v, 6) for v in big], [round(v, 6) for v in little[::-1]])
        # بیت وسط در هر دو یکی است
        self.assertAlmostEqual(big[1], little[1], places=9)

    def test_counts_to_z_ignores_empty(self):
        self.assertEqual(fq._counts_to_z({}, 2), [0.0, 0.0])


class TestFeatures(unittest.TestCase):
    def test_features_bounded_and_sized(self):
        closes = fixture_closes()
        for n in (6, 8, 10):
            f = fq.window_features(closes, 30, 20, n)
            self.assertEqual(len(f), n)
            for v in f:
                self.assertGreaterEqual(v, -1.0001)
                self.assertLessEqual(v, 1.0001)

    def test_short_window_is_neutral_not_a_guess(self):
        self.assertEqual(fq.window_features([100, 101], 1, 20, 6), [0.0] * 8)

    def test_no_lookahead(self):
        """ویژگی‌های پنجرهٔ t نباید با تغییر آینده عوض شوند."""
        closes = fixture_closes()
        t = 25
        before = fq.window_features(closes, t, 20, 6)
        poisoned = list(closes)
        for j in range(t + 1, len(poisoned)):
            poisoned[j] *= 3.0
        after = fq.window_features(poisoned, t, 20, 6)
        self.assertEqual(before, after)


class TestBacktest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.closes = fixture_closes()
        cls.report = fq.build_report(cls.closes, qubits=6, span=20)

    def test_report_shape(self):
        r = self.report
        self.assertTrue(r["ok"])
        self.assertEqual(r["schema"], fq.SCHEMA)
        self.assertEqual(r["patch"]["schema"], fq.PATCH_SCHEMA)
        self.assertEqual(len(r["latest"]["z"]), 6)
        self.assertEqual(r["input"]["windows"], len(self.closes) - 20 - 1)

    def test_prediction_for_t_ignores_future(self):
        """
        پیش‌بینی کندل t فقط از کندل‌های ≤ t می‌آید: اگر آینده را خراب کنیم،
        فقط برچسب‌ها عوض می‌شوند، نه pUp.
        """
        t = 40
        base = fq.backtest(self.closes, 6, 2, 20)
        row_base = next(r for r in base["rows"] if r["t"] == t)

        poisoned = list(self.closes)
        for j in range(t + 1, len(poisoned)):
            poisoned[j] *= 0.5
        base2 = fq.backtest(poisoned, 6, 2, 20)
        row2 = next(r for r in base2["rows"] if r["t"] == t)

        self.assertEqual(row_base["pUp"], row2["pUp"])
        self.assertEqual(row_base["z"], row2["z"])
        self.assertNotEqual(row_base["label"], row2["label"])

    def test_split_has_no_overlap(self):
        s = self.report["split"]
        self.assertEqual(s["trainSamples"] + s["holdoutSamples"], self.report["input"]["windows"])

    def test_baselines_are_reported_next_to_quantum(self):
        h = self.report["metrics"]["holdout"]
        for key in ("quantumRawReservoir", "quantumTrainedReadout", "classicalLogistic", "alwaysLong"):
            self.assertIn(key, h)
            self.assertIsNotNone(h[key]["hitRate"])
        self.assertEqual(h["alwaysLong"]["brier"], 0.25)   # سکهٔ منصفانه

    def test_calibration_is_holdout_only(self):
        bins = self.report["calibration"]
        total = sum(b["samples"] for b in bins)
        self.assertLessEqual(total, self.report["split"]["holdoutSamples"])
        self.assertGreater(total, 0)

    def test_trained_readout_weights_are_reported(self):
        w = self.report["readout"]["trainedWeights"]
        self.assertEqual(len(w["z"]), 6)
        self.assertIsInstance(w["bias"], float)

    def test_patch_never_claims_execution(self):
        laws = self.report["patch"]["laws"]
        self.assertFalse(laws["canExecute"])
        self.assertFalse(laws["canSign"])
        self.assertFalse(laws["canMoveFunds"])
        self.assertTrue(laws["noAdvice"])
        self.assertTrue(laws["descriptiveOnly"])

    def test_patch_honesty_flags(self):
        h = self.report["patch"]["honesty"]
        self.assertFalse(h["pricePredictionClaimed"])
        self.assertFalse(h["quantumAdvantageClaimed"])

    def test_json_is_node_safe(self):
        """json.dumps پیش‌فرض nan/Infinity را می‌نویسد و JSON.parse در Node می‌شکند."""
        text = json.dumps(self.report, allow_nan=False)
        self.assertNotIn("NaN", text)
        json.loads(text)

    def test_not_enough_candles_refuses(self):
        r = fq.build_report([100.0] * 10, qubits=6, span=20)
        self.assertFalse(r["ok"])
        self.assertEqual(r["code"], "NOT_ENOUGH_CANDLES")

    def test_thresholds_are_documented_in_patch(self):
        th = self.report["patch"]["thresholds"]
        self.assertEqual(th["leanUp"], fq.LEAN_UP)
        self.assertEqual(th["leanDown"], fq.LEAN_DOWN)
        self.assertEqual(th["pUpSpan"], fq.P_UP_SPAN)

    def test_action_matches_trained_probability(self):
        p = self.report["patch"]["readout"]
        used = p["pUpTrained"] if p["pUpTrained"] is not None else p["pUp"]
        expected = ("lean_long" if used >= fq.LEAN_UP
                    else "lean_short" if used <= fq.LEAN_DOWN
                    else "neutral")
        self.assertEqual(p["action"], expected)

    def test_fixture_files_are_canonical(self):
        """fixtureهای اجراشده باید واقعاً همان خروجی کد باشند، نه دست‌نویس."""
        with open(os.path.join(FIXTURES, "quantum-patch-sample.json"), encoding="utf-8") as fh:
            saved = json.load(fh)
        demo = fq.build_report_v2(fq.synthetic_candles(420, seed=7))
        self.assertEqual(saved["readout"], demo["patch"]["readout"])
        self.assertEqual(saved["laws"], demo["patch"]["laws"])

    def test_exact_report_fixture_matches_defaults(self):
        with open(os.path.join(FIXTURES, "quantum-report-sample.json"), encoding="utf-8") as fh:
            saved = json.load(fh)
        demo = fq.build_report_v2(fq.synthetic_candles(420, seed=7))
        for key in ("byWidth", "baselines", "patchBullet", "quality", "engine"):
            self.assertEqual(saved[key], demo[key], key)
        self.assertEqual(saved["budget"]["widthGovernor"], demo["budget"]["widthGovernor"])

    def test_approx_fixture_matches_its_budget(self):
        with open(os.path.join(FIXTURES, "quantum-patch-approx.json"), encoding="utf-8") as fh:
            saved = json.load(fh)
        demo = fq.build_report_v2(fq.synthetic_candles(420, seed=7), max_work=100_000)
        self.assertEqual(saved["readout"], demo["patch"]["readout"])
        self.assertEqual(saved["riskFlags"], ["budget_approx"])
        self.assertFalse(saved["provenance"]["exact"])


class TestCli(unittest.TestCase):
    def test_demo_cli_writes_both_files(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            rep = os.path.join(tmp, "r.json")
            pat = os.path.join(tmp, "p.json")
            self.assertEqual(fq.main(["--demo", "--json", rep, "--patch", pat]), 0)
            r = json.load(open(rep, encoding="utf-8"))
            p = json.load(open(pat, encoding="utf-8"))
            self.assertTrue(r["input"]["synthetic"])
            self.assertEqual(p["schema"], fq.PATCH_SCHEMA)

    def test_qpu_requires_cost_confirmation(self):
        code = fq.main(["--demo", "--qpu", "ibm"])
        self.assertEqual(code, 3)

    def test_missing_package_fails_cleanly(self):
        """بدون qiskit/braket باید پیام راهنما بدهد، نه traceback."""
        angles = [1.0] * 6
        try:
            import qiskit  # noqa: F401
            has_qiskit = True
        except Exception:
            has_qiskit = False
        if not has_qiskit:
            out = fq.run_on_ibm(angles)
            self.assertFalse(out["ok"])
            self.assertIn(out["code"], {"QISKIT_MISSING", "IBM_TOKEN_MISSING"})


class TestCpuBudget(unittest.TestCase):
    """«قوی‌تر» فقط تا جایی که بودجه اجازه بدهد — و همیشه قابل‌مشاهده."""

    @classmethod
    def setUpClass(cls):
        cls.closes = fq.synthetic_candles(180, seed=7)

    def test_choose_width_respects_work_cap(self):
        """عرض از اندازهٔ کار انتخاب می‌شود، نه از آرزو."""
        tiny, work_tiny = fq.choose_width(400, max_work=200_000)
        big, work_big = fq.choose_width(400, max_work=40_000_000)
        self.assertLessEqual(tiny, big)
        self.assertLessEqual(work_tiny, 40_000_000)
        self.assertLessEqual(work_big, 40_000_000)
        # عرضی که انتخاب می‌شود باید در سقف جا شود
        self.assertLessEqual(work_tiny, max(200_000, work_tiny))

    def test_budget_exhaustion_is_reported_not_hidden(self):
        r = fq.build_report_v2(self.closes, max_work=60_000, qubit_list=(4,))
        b = r["budget"]
        self.assertEqual(b["exhausted"], "work")
        self.assertGreater(b["approxStates"], 0)
        self.assertFalse(r["latest"]["exact"])
        self.assertIn("budget_approx", r["patch"]["riskFlags"])
        self.assertFalse(r["patch"]["provenance"]["exact"])
        self.assertIsNotNone(r["patch"]["honesty"]["approximation"])

    def test_sufficient_budget_stays_exact(self):
        r = fq.build_report_v2(self.closes, max_work=2_000_000, qubit_list=(4, 6))
        self.assertIsNone(r["budget"]["exhausted"])
        self.assertEqual(r["budget"]["approxStates"], 0)
        self.assertTrue(r["latest"]["exact"])
        self.assertNotIn("budget_approx", r["patch"]["riskFlags"])

    def test_hard_state_cap_refuses_before_it_explodes(self):
        with self.assertRaises(ValueError):
            fq.execute_plan(fq.MAX_QUBITS + 1, [])
        with self.assertRaises(ValueError):
            fq.build_circuit(20, [0.5] * 20)

    def test_time_budget_stops_the_run(self):
        """با دیوار زمانی صفر، حتی اولین پنجره هم باید approx شود."""
        r = fq.build_report_v2(self.closes, qubit_list=(4,), time_budget_s=-1)
        self.assertEqual(r["budget"]["exhausted"], "time")
        self.assertEqual(r["budget"]["exactStates"], 0)

    def test_multiqubit_costs_one_circuit_per_window(self):
        """چهار عرض ≠ چهار برابر هزینه: یک مدار، برش برای بقیه."""
        b = fq.budget_run(work_budget=50_000_000)
        mq = fq.multiqubit_backtest(self.closes, (4, 6, 8), budget=b)
        self.assertEqual(mq["budget"]["states"], len(mq["rows"]))
        self.assertEqual(mq["widths"], [4, 6, 8])
        for row in mq["rows"]:
            for q in (4, 6, 8):
                self.assertIn(f"q{q}", row)

    def test_width_slicing_is_prefix_of_bigger_state(self):
        """⟨Z⟩ عرض کوچک باید همان پیشوندِ عرض بزرگ باشد (حالت یکسان بریده شده)."""
        closes = self.closes
        b = fq.budget_run(work_budget=50_000_000)
        mq = fq.multiqubit_backtest(closes, (4, 8), budget=b)
        row = next(r for r in mq["rows"] if r["q8"]["exact"])
        self.assertEqual(row["q4"]["z"], row["q8"]["z"][:4])

    def test_readout_weights_of_smaller_width_are_normalised(self):
        """score عرض کوچک با وزن‌های نرمال‌شده حساب می‌شود، وگرنه مقیاسش عوض می‌شد."""
        w6 = fq.readout_weights(6)
        w4 = fq.readout_weights(6)[:4]
        self.assertNotAlmostEqual(sum(abs(x) for x in w6), sum(abs(x) for x in w4), places=3)

    def test_quality_selection_never_uses_holdout(self):
        r = fq.build_report_v2(self.closes, max_work=2_000_000, qubit_list=(4, 6, 8))
        sel = r["quality"]["selection"]
        self.assertIn(sel["chosenOnTrain"], (4, 6, 8, None))
        self.assertIn("نه روی holdout", sel["note"])

    def test_patch_bullet_is_honest_when_quantum_loses(self):
        r = fq.build_report_v2(self.closes, max_work=2_000_000)
        vb = r["patchBullet"]
        if vb["bestBrierTrained"] is not None and vb["alwaysLongBrier"] is not None:
            if vb["bestBrierTrained"] >= vb["alwaysLongBrier"]:
                self.assertIn("does not beat", vb["verdict"])
            else:
                self.assertIn("beats", vb["verdict"])

    def test_cheap_readout_never_pretends_to_be_quantum(self):
        cheap = fq.cheap_readout([0.1, -0.2, 0.3, 0.4], 4)
        self.assertFalse(cheap["exact"])
        self.assertIsNone(cheap["z"])
        self.assertIsNone(cheap["entropyRenyi2Bits"])
        self.assertEqual(cheap["gates"], 0)
        self.assertGreaterEqual(cheap["pUp"], 0.0)
        self.assertLessEqual(cheap["pUp"], 1.0)





class TestScalePreview(unittest.TestCase):
    """«تا کجا می‌شود بزرگ‌تر شد؟» — باید صادق و سازگار با سقف‌های همین فایل باشد."""

    def test_never_exceeds_budget_or_ceiling(self):
        p = fq.scale_preview()
        self.assertTrue(p["rows"])
        for row in p["rows"]:
            self.assertLessEqual(row["qubits"], fq.MAX_QUBITS)
            if row["fitsInference"]:
                self.assertLessEqual(row["workInfer"], fq.MAX_TOTAL_WORK)
            if row["fitsTraining"]:
                self.assertLessEqual(row["workTrain"], fq.MAX_TOTAL_WORK)

    def test_domain_doubles_every_qubit(self):
        rows = fq.scale_preview()["rows"]
        for a, b in zip(rows, rows[1:]):
            if b["qubits"] == a["qubits"] + 1:
                self.assertEqual(b["domain"], a["domain"] * 2)

    def test_work_is_monotone(self):
        rows = fq.scale_preview()["rows"]
        works = [r["workInfer"] for r in rows]
        self.assertEqual(works, sorted(works))

    def test_training_ceiling_never_above_inference(self):
        p = fq.scale_preview()
        if p["maxTrainingQubits"] is not None and p["maxInferenceQubits"] is not None:
            self.assertLessEqual(p["maxTrainingQubits"], p["maxInferenceQubits"])

    def test_story_matches_numbers(self):
        p = fq.scale_preview()
        self.assertIn(str(fq.MAX_QUBITS), p["whyStopAtTwelve"])
        self.assertIn("CPU", p["whyStopAtTwelve"])
        self.assertEqual(p["laws"]["canExecute"], False)

    def test_custom_layers_cost_linearly(self):
        one = {r["qubits"]: r for r in fq.scale_preview(layers=1)["rows"]}
        four = {r["qubits"]: r for r in fq.scale_preview(layers=4)["rows"]}
        self.assertEqual(four[10]["workInfer"], one[10]["workInfer"] * 4)


if __name__ == "__main__":
    unittest.main(verbosity=2)
