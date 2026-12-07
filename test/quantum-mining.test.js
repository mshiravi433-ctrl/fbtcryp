/**
 * QUANTUM MINING ASSESSMENT — قرارداد «نه» گفتن با عدد
 * ===========================================================================
 * این تست‌ها سه چیز را می‌سنجند:
 *   ۱. خروجی از مفروضات مشتق می‌شود (عوض کردن ورودی، عوض کردن نتیجه)
 *   ۲. هیچ ادعای اجرا نیست و منبع‌ها ذکر شده‌اند
 *   ۳. جملهٔ فارسی «نه» را با عدد می‌گوید، نه با شعار
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  MINING_DEFAULTS,
  QUANTUM_MINING_SCHEMA,
  assessBitcoinMining,
  describeMiningAssessment,
  joulesPerHash
} from '../server/quantumMining.js';

describe('quantumMining — فیزیک و اقتصاد', () => {
  it('خروجی کامل و با اسکیمای مشخص است', () => {
    const r = assessBitcoinMining();
    assert.equal(r.schema, QUANTUM_MINING_SCHEMA);
    assert.equal(r.ok, true);
    for (const key of ['quantum', 'asic', 'majority', 'difficulty', 'verdict', 'sources']) {
      assert.ok(r[key], key);
    }
  });

  it('ژول بر هش = وات ÷ هش بر ثانیه', () => {
    assert.equal(joulesPerHash({ hashesPerSecond: 100, watts: 10 }), 0.1);
    assert.equal(joulesPerHash({ hashesPerSecond: 0, watts: 10 }), null);
  });

  it('یک ماشین کوانتومی خوش‌بینانه هنوز زیان‌ده است', () => {
    const r = assessBitcoinMining();
    assert.ok(r.quantum.shareOfNetwork < 1e-4, 'سهم باید ناچیز باشد');
    assert.ok(r.quantum.profitUsdPerDay < 0, 'سود باید منفی باشد');
    assert.equal(r.verdict.profitable, false);
  });

  it('ASIC در همان مفروضات سود مثبت دارد — یعنی مشکل «کوانتوم» است، نه مدل', () => {
    const r = assessBitcoinMining();
    assert.ok(r.asic.profitUsdPerDay > 0);
  });

  it('۵۱٪ شبکه با هیچ حد معقولی قابل ساخت نیست', () => {
    const r = assessBitcoinMining();
    assert.ok(r.majority.machinesOnHashrateOnly > 1e6);
    assert.ok(r.majority.qubitsNeeded > 1e12);
    assert.equal(r.verdict.majorityAttackPractical, false);
    assert.ok(r.majority.machinesWithGroverSerial >= r.majority.machinesOnHashrateOnly);
  });

  it('Grover فقط جذر می‌دهد: تکرار ≈ ۲^(bits/2)، نه ۲^bits', () => {
    const r = assessBitcoinMining();
    assert.ok(r.difficulty.groverIterations < r.difficulty.hashesPerBlock);
    assert.ok(r.difficulty.groverIterations > r.difficulty.hashesPerBlock / 1e12);
  });

  it('مفروضات ورودی واقعاً نتیجه را تغییر می‌دهند (نه عدد ثابت)', () => {
    const cheap = assessBitcoinMining({ electricityUsdPerKwh: 0.0001 });
    const pricey = assessBitcoinMining({ electricityUsdPerKwh: 5 });
    assert.ok(cheap.quantum.profitUsdPerDay > pricey.quantum.profitUsdPerDay);

    const big = assessBitcoinMining({ effectiveThs: MINING_DEFAULTS.effectiveThs * 1000 });
    assert.ok(big.quantum.shareOfNetwork > assessBitcoinMining().quantum.shareOfNetwork * 100);
  });

  it('Colab هرگز مجاز نیست و این در حکم آمده', () => {
    assert.equal(assessBitcoinMining().verdict.colabAllowed, false);
  });

  it('منبع هر ادعا ذکر شده است', () => {
    const r = assessBitcoinMining();
    assert.ok(r.sources.length >= 3);
    assert.ok(r.sources.every((s) => s.url.startsWith('http') && s.claim.length > 10));
  });

  it('قانون no-execution در قواعد صریح است', () => {
    const rules = assessBitcoinMining().rules.join(' ');
    assert.match(rules, /noExecution/);
    assert.match(rules, /colab/);
    assert.match(rules, /noAdvice/);
  });
});

describe('quantumMining — جملهٔ فارسی', () => {
  it('«نه» با عدد و واحد فارسی گفته می‌شود', () => {
    const text = describeMiningAssessment();
    assert.match(text, /×۱۰/);
    assert.match(text, /درآمد روزانه/);
    assert.match(text, /Colab/);
    assert.match(text, /نه اقتصادی/);
  });

  it('هیچ عدد نمایی لاتین (2.4e-6) در جمله نمی‌ماند', () => {
    const text = describeMiningAssessment();
    assert.doesNotMatch(text, /\d\.\d+e[+-]?\d/i);
  });
});
