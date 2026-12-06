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
        demo = fq.build_report(fq.synthetic_candles(420, seed=7), qubits=6, span=20)
        self.assertEqual(saved["readout"], demo["patch"]["readout"])
        self.assertEqual(saved["laws"], demo["patch"]["laws"])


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


if __name__ == "__main__":
    unittest.main(verbosity=2)
