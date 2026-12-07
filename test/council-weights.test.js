/**
 * DEEP COUNCIL — قرارداد وزن‌دهی
 * ===========================================================================
 * چهار چیزی که اگر بشکنند، شورا بی‌معنی می‌شود:
 *   ۱. عضوی با نمونهٔ کم وزن نگیرد (وگرنه شانس، تصمیم می‌گیرد)
 *   ۲. هیچ عضوی از سقف نفوذ عبور نکند (وگرنه «شورا» تزئینی است)
 *   ۳. با نبود داده، وزن‌ها برابر و `degraded:true` باشند (نه وزن جعلی)
 *   ۴. جمع وزن‌ها دقیقاً ۱ و هیچ خروجی‌ای ادعای اجرا/توصیه نداشته باشد
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  COUNCIL_SCHEMA,
  MAX_USABLE_BRIER,
  MAX_WEIGHT_SHARE,
  MIN_EVALUATED_SAMPLES,
  buildCouncilWeights,
  combineWeightedVotes,
  explainCouncilDecision,
  rawWeight
} from '../server/councilWeights.js';

const member = (id, samples, brier) => ({ id, samples, brier });

describe('councilWeights — قاعدهٔ خام', () => {
  it('نمونهٔ کم ⇒ وزن صفر با دلیل', () => {
    const r = rawWeight(member('a', MIN_EVALUATED_SAMPLES - 1, 0.05));
    assert.equal(r.weight, 0);
    assert.match(r.reason, /samples/);
  });

  it('Brier ۰٫۲۵ (سکهٔ منصفه) ⇒ وزن صفر', () => {
    assert.equal(rawWeight(member('a', 100, MAX_USABLE_BRIER)).weight, 0);
  });

  it('بدتر از سکه ⇒ وزن صفر، نه منفی', () => {
    assert.equal(rawWeight(member('a', 100, 0.4)).weight, 0);
  });

  it('Brier بهتر ⇒ وزن بیشتر', () => {
    const good = rawWeight(member('a', 200, 0.05)).weight;
    const better = rawWeight(member('a', 200, 0.01)).weight;
    assert.ok(better > good);
    assert.ok(good > 0);
  });

  it('Brier غیرعددی ⇒ وزن صفر (نه NaN)', () => {
    const r = rawWeight(member('a', 100, null));
    assert.equal(r.weight, 0);
    assert.ok(Number.isFinite(r.weight));
  });

  it('نمونهٔ بسیار زیاد وزن را از سقف نمونه‌ای عبور نمی‌دهد', () => {
    const a = rawWeight(member('a', 100_000, 0.0)).weight;
    assert.ok(a <= 1.0);
  });
});

describe('councilWeights — شورا', () => {
  it('بدون داده ⇒ وزن برابر و degraded', () => {
    const w = buildCouncilWeights([member('a', 0, null), member('b', 3, null), member('c', 2, 0.9)]);
    assert.equal(w.degraded, true);
    assert.equal(w.eligibleCount, 0);
    for (const x of w.weights) assert.ok(Math.abs(x.weight - 1 / 3) < 1e-5);
    assert.ok(Math.abs(w.sum - 1) < 1e-5);
  });

  it('«اعمال‌شده» فقط وقتی تاریخچه هست', () => {
    assert.equal(buildCouncilWeights([member('a', 0, null)]).applied, false);
    assert.equal(buildCouncilWeights([member('a', 100, 0.1)]).applied, true);
  });

  it('با داده ⇒ وزن متناسب با کیفیت', () => {
    const w = buildCouncilWeights([
      member('good', 300, 0.02),
      member('ok', 300, 0.10),
      member('bad', 300, 0.22)
    ]);
    assert.equal(w.degraded, false);
    const by = Object.fromEntries(w.weights.map((x) => [x.id, x.weight]));
    assert.ok(by.good > by.ok);
    assert.ok(by.ok > by.bad);
  });

  it('هیچ عضوی از سقف نفوذ عبور نمی‌کند', () => {
    const w = buildCouncilWeights([
      member('star', 1000, 0.001),
      member('a', 300, 0.2),
      member('b', 300, 0.2),
      member('c', 300, 0.2)
    ]);
    for (const x of w.weights) assert.ok(x.weight <= MAX_WEIGHT_SHARE + 1e-6, x.id);
    assert.ok(Math.abs(w.sum - 1) < 1e-4);
  });

  it('با دو عضو سقف به ۱/n می‌رسد و جمع باز هم ۱ است', () => {
    const w = buildCouncilWeights([member('star', 1000, 0.001), member('meh', 50, 0.2)]);
    assert.ok(Math.abs(w.sum - 1) < 1e-4);
    for (const x of w.weights) assert.ok(x.weight <= 0.5 + 1e-6);
  });

  it('عضوی که داده ندارد کاملاً حذف نمی‌شود (وزن حداقلی)', () => {
    const w = buildCouncilWeights([member('has', 400, 0.02), member('none', 0, null)]);
    const none = w.weights.find((x) => x.id === 'none');
    /* با دو عضو، سقف ۰٫۵ است؛ پس «حذف‌نشدن» یعنی وزن مثبت، نه سهم کوچک. */
    assert.ok(none.weight > 0);
    const withMore = buildCouncilWeights([
      member('has', 400, 0.02),
      member('none', 0, null),
      member('x', 50, 0.2),
      member('y', 50, 0.2)
    ]);
    const noneWithMore = withMore.weights.find((x) => x.id === 'none');
    assert.ok(noneWithMore.weight < withMore.weights.find((x) => x.id === 'has').weight);
  });

  it('فهرست خالی یا نامعتبر ⇒ ok:false، بدون پرتاب', () => {
    for (const bad of [[], null, undefined, [{ samples: 3 }], ['x']]) {
      const w = buildCouncilWeights(bad);
      assert.equal(w.ok, false);
      assert.equal(w.degraded, true);
      assert.deepEqual(w.weights, []);
    }
  });

  it('همیشه schema و laws خاموش', () => {
    const w = buildCouncilWeights([member('a', 100, 0.1)]);
    assert.equal(w.schema, COUNCIL_SCHEMA);
    assert.equal(w.laws.canExecute, false);
    assert.equal(w.laws.canSign, false);
    assert.equal(w.laws.canMoveFunds, false);
  });
});

describe('councilWeights — رأی', () => {
  const weights = buildCouncilWeights([
    member('sharp', 500, 0.02),
    member('dull', 500, 0.20)
  ]);

  it('رأی وزن‌دار به سمت عضو بهتر می‌چرخد', () => {
    const sharp = weights.weights.find((w) => w.id === 'sharp').weight;
    const dull = weights.weights.find((w) => w.id === 'dull').weight;
    const r = combineWeightedVotes(weights, [
      { id: 'sharp', probability: 0.9 },
      { id: 'dull', probability: 0.1 }
    ]);
    const expected = (sharp * 0.9 + dull * 0.1) / (sharp + dull);
    assert.ok(Math.abs(r.probability - expected) < 1e-3);
    assert.equal(r.decision, 'lean_long');
  });

  it('رأیِ عضو بدون وزن نادیده گرفته می‌شود ولی ثبت می‌شود', () => {
    const r = combineWeightedVotes(weights, [
      { id: 'ghost', probability: 0.99 },
      { id: 'sharp', probability: 0.6 }
    ]);
    assert.equal(r.ignored.length, 1);
    assert.equal(r.ignored[0].id, 'ghost');
    assert.ok(r.probability < 0.7);
  });

  it('بدون رأی معتبر ⇒ decision:null، نه ۰٫۵ ساختگی', () => {
    const r = combineWeightedVotes(weights, []);
    assert.equal(r.decision, null);
    assert.equal(r.probability, null);
    assert.ok(r.laws.canMoveFunds === false);
  });

  it('احتمال خارج از بازه مهار می‌شود، نه اینکه تصمیم را بشکند', () => {
    const r = combineWeightedVotes(weights, [
      { id: 'sharp', probability: 5 },
      { id: 'dull', probability: -3 }
    ]);
    assert.ok(r.probability <= 1 && r.probability >= 0);
  });

  it('لبهٔ کوچک ⇒ actionable:false (سیگنال نیست)', () => {
    const r = combineWeightedVotes(weights, [
      { id: 'sharp', probability: 0.505 },
      { id: 'dull', probability: 0.5 }
    ]);
    assert.equal(r.actionable, false);
  });

  it('توضیح تصمیم: سهم هر عضو و بزرگ‌ترین نفوذ', () => {
    const x = explainCouncilDecision(weights, [
      { id: 'sharp', probability: 0.8 },
      { id: 'dull', probability: 0.4 }
    ]);
    assert.equal(x.contributions.length, 2);
    assert.equal(x.biggestInfluence, 'sharp');
    assert.ok(x.disagreement > 0.3);
    const sum = x.contributions.reduce((a, c) => a + c.contribution, 0);
    assert.ok(Math.abs(sum - x.combined.probability) < 1e-3);
  });
});
