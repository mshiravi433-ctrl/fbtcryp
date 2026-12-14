/**
 * REVENUE MODEL — قرارداد: حساب درست، ادعای صفر
 * ===========================================================================
 * این تست‌ها چهار چیز را قفل می‌کنند:
 *   ۱. نرخ کارمزد از `src/lib/feeBps.js` می‌آید (تک‌منبع، نه عدد جادویی)
 *   ۲. ضرب کردن درست است و سقف سخت ۱٪ رعایت می‌شود
 *   ۳. نقطهٔ سربه‌سر واقعاً «خالص = ۰» است
 *   ۴. هیچ خروجی‌ای ادعای درآمد/توصیه نمی‌کند و `laws` هر سه false است
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_COSTS,
  PLATFORM_FEE_BPS,
  REVENUE_SCHEMA,
  buildRevenuePlan,
  feeDisclosure,
  subscriptionModel,
  swapFeeModel
} from '../server/revenueModel.js';

describe('revenueModel — نرخ', () => {
  it('نرخ همان FEE_BPS پروژه است (۰٫۷٪)', () => {
    assert.equal(PLATFORM_FEE_BPS, 70);
    assert.equal(PLATFORM_FEE_BPS / 100, 0.7);
  });

  it('هر ۱۰۰٬۰۰۰ دلار حجم = ۷۰۰ دلار کارمزد', () => {
    const m = swapFeeModel(100_000);
    assert.equal(m.grossUsdPerMonth, 700);
    assert.equal(m.feePct, 0.7);
  });

  it('سقف سخت ۱٪ حتی اگر نرخِ بزرگ بدهند', () => {
    const m = swapFeeModel(100_000, 10_000);
    assert.equal(m.feeBps, 100);
    assert.equal(m.grossUsdPerMonth, 1000);
  });

  it('حجم منفی یا نامعتبر ⇒ صفر، نه NaN', () => {
    for (const v of [-5, NaN, undefined, 'abc']) {
      const m = swapFeeModel(v);
      assert.equal(m.grossUsdPerMonth, 0);
      assert.ok(Number.isFinite(m.netUsdPerMonth));
    }
  });
});

describe('revenueModel — سربه‌سر', () => {
  it('در نقطهٔ سربه‌سر، خالص صفر است', () => {
    const probe = swapFeeModel(1000);
    const be = probe.breakevenVolumeUsd;
    assert.ok(be > 0);
    const atBe = swapFeeModel(be);
    assert.ok(Math.abs(atBe.netUsdPerMonth) < 0.02);
  });

  it('یک دلار کمتر از سربه‌سر ⇒ منفی، یک دلار بیشتر ⇒ مثبت', () => {
    const be = swapFeeModel(1000).breakevenVolumeUsd;
    assert.ok(swapFeeModel(be - 1).netUsdPerMonth < 0);
    assert.ok(swapFeeModel(be + 1).netUsdPerMonth > 0);
  });

  it('هزینهٔ بالاتر ⇒ سربه‌سر بالاتر', () => {
    const cheap = swapFeeModel(1000, 70, { ...DEFAULT_COSTS, infraUsdPerMonth: 60 });
    const dear = swapFeeModel(1000, 70, { ...DEFAULT_COSTS, infraUsdPerMonth: 600 });
    assert.ok(dear.breakevenVolumeUsd > cheap.breakevenVolumeUsd * 9);
  });

  it('نرخ صفر ⇒ سربه‌سر null (هیچ حجمی هزینه را پوشش نمی‌دهد)', () => {
    assert.equal(swapFeeModel(1000, 0).breakevenVolumeUsd, null);
  });
});

describe('revenueModel — اشتراک و افشا', () => {
  it('اشتراک: ۹ دلار × ۱۰۰ کاربر، سربه‌سر با ۱۴ کاربر', () => {
    const s = subscriptionModel(9, 100, { ...DEFAULT_COSTS, infraUsdPerMonth: 120 });
    assert.equal(s.grossUsdPerMonth, 900);
    assert.equal(s.netUsdPerMonth, 780);
    assert.equal(s.usersToBreakeven, 14);
  });

  it('افشای کارمزد همان عددی است که UI نشان می‌دهد', () => {
    const d = feeDisclosure(100_000);
    assert.equal(d.per10kUsd, 70);
    assert.equal(d.per100kUsd, 700);
    assert.equal(d.comparison.us, '0.7%');
    assert.equal(d.comparison.walletBenchmarks.Trust, '0.70%');
  });
});

describe('revenueModel — گزارش کامل', () => {
  const plan = buildRevenuePlan({ volumesUsd: [10_000, 100_000, 1_000_000] });

  it('schema و projection=false', () => {
    assert.equal(plan.schema, REVENUE_SCHEMA);
    assert.equal(plan.projection, false);
    assert.match(plan.disclaimer, /نه پیش‌بینی/);
  });

  it('سه سناریو به همان ترتیب ورودی', () => {
    assert.equal(plan.scenarios.length, 3);
    assert.deepEqual(plan.scenarios.map((s) => s.monthlyVolumeUsd), [10_000, 100_000, 1_000_000]);
  });

  it('هیچ کلید «سود تضمین‌شده» یا «پیش‌بینی» در خروجی نیست', () => {
    const json = JSON.stringify(plan);
    assert.ok(!/guaranteed|پیش‌بینی سود|predictedRevenue/i.test(json));
    assert.ok(!/NaN|Infinity/.test(json));
  });

  it('قوانین همیشه خاموش‌اند', () => {
    assert.deepEqual(plan.laws, { canExecute: false, canSign: false, canMoveFunds: false, noAdvice: true });
  });

  it('صادقانه می‌گوید چه چیزی را نمی‌داند', () => {
    assert.ok(plan.whatThisCannotTellYou.length >= 3);
    assert.ok(plan.whatThisCannotTellYou.some((x) => /حجم واقعی/.test(x)));
  });

  it('آمار کاربران در خروجی نیست (چون ورودی‌اش را نداریم)', () => {
    const json = JSON.stringify(plan);
    assert.ok(!/activeUsers|MAU|dau/i.test(json));
  });
});
