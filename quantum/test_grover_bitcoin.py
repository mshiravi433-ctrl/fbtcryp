#!/usr/bin/env python3
"""
GROVER × BITCOIN — قرارداد رفتاری (stdlib فقط)
==============================================
این تست‌ها جلوی سه دروغ احتمالی را می‌گیرند:

  ۱. «Grover واقعاً اجرا شد» — پس اوراکل باید هشِ واقعی باشد، و جواب باید
     مستقل از کد Grover با hashlib تأیید شود.
  ۲. «سرعتش زیاد است» — پس مدل هزینه باید با فرمول بسته و با همان اعداد
     مقاله بخواند؛ اگر کسی «سود» را دستی بالا ببرد، اینجا قرمز می‌شود.
  ۳. «هوش مصنوعی هش را می‌شکند» — پس نشت باید اندازه‌گیری شود، نه فرض.
     تست با نشت ۰ (اندازه‌گیری‌شده) هیچ سودی نمی‌پذیرد.

اجرا:
    python3 quantum/test_grover_bitcoin.py
"""
import json
import math
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import grover_bitcoin as gb


class TestOracleIsReal(unittest.TestCase):
    def test_header_is_80_bytes(self):
        self.assertEqual(len(gb.block_header()), 80)

    def test_double_sha256_matches_hashlib(self):
        hdr = gb.block_header(nonce=7)
        expected = gb.hashlib.sha256(gb.hashlib.sha256(hdr).digest()).hexdigest()
        self.assertEqual(gb.double_sha256(hdr).hex(), expected)

    def test_leading_zero_bits_counts_correctly(self):
        self.assertEqual(gb.leading_zero_bits(bytes([0x00, 0x00, 0x80]) + b"\x00" * 29), 16)
        self.assertEqual(gb.leading_zero_bits(bytes([0xFF]) + b"\x00" * 31), 0)
        self.assertEqual(gb.leading_zero_bits(b"\x00" * 32), 256)

    def test_target_predicate_is_honest(self):
        """هر عضوی که «مارک» می‌شود باید واقعاً بیت صفرِ کافی داشته باشد."""
        space, marked = gb.search_space(3, 6)
        self.assertEqual(len(space), 64)
        for hdr in marked:
            self.assertGreaterEqual(gb.leading_zero_bits(gb.double_sha256(hdr)), 3)
        # و هر عضو غیرمارک نباید داشته باشد
        marked_set = set(marked)
        for hdr in space:
            if hdr not in marked_set:
                self.assertLess(gb.leading_zero_bits(gb.double_sha256(hdr)), 3)


class TestGroverIsReal(unittest.TestCase):
    def test_probabilities_are_normalised(self):
        space, _ = gb.search_space(3, 6)
        probs, _ = gb.grover_probabilities(6, [gb.hits_target(h, 3) for h in space], 2)
        self.assertAlmostEqual(sum(probs), 1.0, places=9)
        self.assertTrue(all(p >= -1e-12 for p in probs))

    def test_success_probability_beats_classical_single_shot(self):
        core = gb.grover_core(need_bits=3, nonce_bits=6)
        # سرچ کلاسیک بدون تکرار: احتمال 8/64 = 0.125 در یک تست
        self.assertGreater(core["successProbability"], 0.8)
        self.assertLessEqual(core["successProbability"], 1.0 + 1e-9)

    def test_found_nonce_really_hits_target(self):
        core = gb.grover_core(need_bits=3, nonce_bits=6)
        hdr = gb.block_header(nonce=core["foundNonce"])
        self.assertTrue(gb.hits_target(hdr, 3))
        self.assertEqual(core["foundLeadingZeroBits"], gb.leading_zero_bits(gb.double_sha256(hdr)))
        self.assertGreaterEqual(core["foundLeadingZeroBits"], 3)

    def test_grover_uses_fewer_queries_than_classical(self):
        core = gb.grover_core(need_bits=3, nonce_bits=6)
        self.assertLess(core["quantumQueriesExpected"], core["classicalQueriesExpected"])
        self.assertGreater(core["speedupFactor"], 1.5)

    def test_no_iteration_means_no_amplification(self):
        """با صفر تکرار، احتمالِ موفقیت باید همان نسبت کلاسیک باشد — نه بیشتر."""
        space, _ = gb.search_space(3, 6)
        oracles = [gb.hits_target(h, 3) for h in space]
        probs, marked = gb.grover_probabilities(6, oracles, 0)
        self.assertAlmostEqual(sum(probs), 1.0, places=9)          # نرمال‌سازی
        hit = sum(probs[i] for i in range(64) if oracles[i])
        self.assertAlmostEqual(hit, marked / 64, places=9)          # بدون تقویت

    def test_iteration_count_formula(self):
        self.assertEqual(gb.optimal_iterations(64, 8), 2)
        self.assertEqual(gb.optimal_iterations(64, 0), 0)
        self.assertGreaterEqual(gb.optimal_iterations(1024, 1), 20)


class TestCostModel(unittest.TestCase):
    def setUp(self):
        self.k = gb.cost_model()

    def test_matches_published_order_of_magnitude(self):
        """b≈۷۹ ⇒ تکرار ~۶×۱۰¹¹ (همان چیزی که مقاله می‌دهد)."""
        self.assertTrue(5e11 < float(self.k["groverIterations"]) < 7e11)

    def test_one_machine_is_years_not_minutes(self):
        self.assertGreater(self.k["wallClockYearsOneMachine"], 1)
        self.assertLess(self.k["wallClockYearsOneMachine"], 1000)

    def test_t_gate_budget_and_machine_count_agree(self):
        total = float(self.k["totalTGates"])
        rate = float(self.k["tGateRateHz"])
        seconds = float(self.k["wallClockSecondsOneMachine"])
        self.assertAlmostEqual(total / rate / seconds, 1.0, places=2)
        machines = float(self.k["machinesToFitTenMinuteWindow"])
        self.assertAlmostEqual(machines, seconds / 600, delta=machines * 0.01)

    def test_more_difficulty_means_more_work_superlinearly(self):
        easy = gb.cost_model(difficulty_bits=60)
        hard = gb.cost_model(difficulty_bits=79)
        e_easy = math.log10(float(easy["totalTGates"]))
        e_hard = math.log10(float(hard["totalTGates"]))
        # Grover ∝ ۲^(b/۲): هر ۲ بیت سختی = ۱۰ برابر کار، یعنی log10(2)=۰٫۳۰۱ مرتبه
        self.assertAlmostEqual(e_hard - e_easy, 19 / 2 * math.log10(2), delta=0.1)

    def test_naive_overhead_constant(self):
        self.assertAlmostEqual(gb.NAIVE_TO_REAL, 2 ** 38)

    def test_external_anchors_are_labelled_external(self):
        self.assertIn("externalAnchors", self.k)
        self.assertIn("نقل", self.k["externalAnchors"]["note"])


class TestAiSideChannel(unittest.TestCase):
    def test_measured_leak_is_zero_or_negligible(self):
        leak = gb.measure_leakage(samples=1024)
        self.assertLessEqual(leak["leakBitsMeasured"], 0.01)
        # بایاس بیت‌ها در حد نوسان نمونه‌گیری (۳ سیگما)
        self.assertLess(leak["worstBitBias"], 5 * 0.5 / math.sqrt(1024))
        self.assertLess(abs(leak["nonceToFirstByteCorrelation"]), 0.1)
        self.assertAlmostEqual(leak["leadingZeroRate"], 0.5, delta=0.06)

    def test_zero_leak_gives_no_gain(self):
        s = gb.ai_side_channel(leak_bits=0.0, measured_leak_bits=0.0)
        self.assertAlmostEqual(s["groverIterationGain"], 1.0, places=9)
        self.assertEqual(s["effectiveDifficultyBits"], gb.DIFFICULTY_BITS_DEFAULT)

    def test_each_leaked_bit_halves_the_work(self):
        one = gb.ai_side_channel(leak_bits=1.0)
        two = gb.ai_side_channel(leak_bits=2.0)
        self.assertAlmostEqual(two["groverIterationGain"] / one["groverIterationGain"],
                               math.sqrt(2), delta=1e-4)

    def test_even_absurd_leak_does_not_fit_one_machine(self):
        """حتی با نشت ۳۰ بیت، یک ماشین نمی‌تواند در پنجرهٔ ۱۰ دقیقه تمام کند."""
        s = gb.ai_side_channel(leak_bits=30.0)
        row = [r for r in s["table"] if r["leakBits"] == 30][0]
        self.assertFalse(row["fitsTenMinuteWindow"])
        self.assertGreater(row["wallClockSecondsOneMachine"], 600)
        # و با نشت صفر اصلاً بحث ناوگان است، نه یک ماشین
        zero = [r for r in s["table"] if r["leakBits"] == 0][0]
        self.assertGreater(zero["wallClockSecondsOneMachine"], 3e7)

    def test_model_never_claims_leakage_it_measured(self):
        s = gb.ai_side_channel(leak_bits=12.0, measured_leak_bits=0.0)
        self.assertIn("0.0", s["verdict"])


class TestReportContract(unittest.TestCase):
    def setUp(self):
        self.r = gb.build_report(need_bits=3, nonce_bits=6)

    def test_schema_and_laws(self):
        self.assertEqual(self.r["schema"], gb.SCHEMA)
        for key in ("canExecute", "canSign", "canMoveFunds"):
            self.assertIs(self.r["laws"][key], False)

    def test_json_roundtrip_has_no_nan(self):
        text = json.dumps(self.r, ensure_ascii=False)
        self.assertNotIn("NaN", text)
        self.assertNotIn("Infinity", text)
        json.loads(text)

    def test_answer_mentions_both_limits(self):
        self.assertIn("Grover", self.r["answer"])
        self.assertIn("هوش مصنوعی", self.r["answer"])

    def test_sources_are_https(self):
        self.assertGreaterEqual(len(self.r["sources"]), 3)
        for s in self.r["sources"]:
            self.assertTrue(s["url"].startswith("https://"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
