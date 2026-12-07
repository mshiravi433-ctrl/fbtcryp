/**
 * COUNCIL RUNTIME — قرارداد اتصال
 * ===========================================================================
 * چیزهایی که اگر بشکنند، مغز بی‌سر و صدا اشتباه تصمیم می‌گیرد:
 *   ۱. `inner` دقیقاً یک‌بار صدا زده شود (هزینهٔ CPU دو برابر نشود)
 *   ۲. تصمیم اصلی شورا هرگز بازنویسی نشود — فقط «در کنارش» ثبت شود
 *   ۳. بدون داده، وزن‌دهی اعمال نشود و trace همین را بگوید
 *   ۴. خروجی همیشه `laws` هر سه false داشته باشد
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  COUNCIL_RUNTIME_SCHEMA,
  confidenceToTrust,
  describeCouncilWeighting,
  opinionToVote,
  reweightedCouncilReport,
  weightedModelExecutor,
  weightsFromScoreboard
} from '../server/councilRuntime.js';
import { buildCouncilWeights } from '../server/councilWeights.js';

const report = (overrides = {}) => ({
  ok: true,
  councilConvened: true,
  memberOpinions: [
    { memberId: 'market_analyst', stance: 'bullish', confidence: 80 },
    { memberId: 'risk_manager', stance: 'cautious', confidence: 60 },
    { memberId: 'decision_critic', stance: 'bearish', confidence: 55 }
  ],
  confidence: { score: 64, band: 'medium' },
  finalDecision: { action: 'BUY_BIAS', stance: 'bullish', executionAuthorized: false },
  ...overrides
});

const goodWeights = buildCouncilWeights([
  { id: 'market_analyst', samples: 400, brier: 0.03 },
  { id: 'risk_manager', samples: 300, brier: 0.12 },
  { id: 'decision_critic', samples: 200, brier: 0.2 }
]);

describe('councilRuntime — نقشه‌ها', () => {
  it('stance → احتمال، ثابت و قابل‌بازبینی', () => {
    assert.equal(opinionToVote({ memberId: 'a', stance: 'bullish' }).probability, 0.75);
    assert.equal(opinionToVote({ memberId: 'a', stance: 'bearish' }).probability, 0.25);
    assert.equal(opinionToVote({ memberId: 'a', stance: 'neutral' }).probability, 0.5);
    assert.equal(opinionToVote({ memberId: 'a', stance: 'nonsense' }), null);
    assert.equal(opinionToVote(null), null);
  });

  it('احتمال صریح بر stance اولویت دارد', () => {
    const v = opinionToVote({ memberId: 'a', stance: 'bearish', probability: 0.9 });
    assert.equal(v.probability, 0.9);
  });

  it('confidence → trust، با کف ۰٫۲', () => {
    assert.equal(confidenceToTrust(100), 1);
    assert.equal(confidenceToTrust(50), 0.5);
    assert.equal(confidenceToTrust(0), 0.2);
    assert.equal(confidenceToTrust(NaN), 0.5);
  });

  it('scoreboard → وزن، با tolerance برای کلیدهای مختلف', () => {
    /* با دو عضو، سقف ۰٫۵ است و تفاوت وزن دیده نمی‌شود — پس چهار عضو. */
    const w = weightsFromScoreboard([
      { agent_id: 'a', samples: 100, brier: 0.05 },
      { agent_id: 'b', samples: 100, brier: 0.2 },
      { agent_id: 'c', samples: 100, brier: 0.2 },
      { agent_id: 'd', samples: 100, brier: 0.2 }
    ]);
    assert.equal(w.eligibleCount, 4);
    assert.ok(w.weights.find((x) => x.id === 'a').weight > w.weights.find((x) => x.id === 'b').weight);
    assert.equal(weightsFromScoreboard([]).ok, false);
  });
});

describe('councilRuntime — گزارش وزن‌دار', () => {
  it('تصمیم اصلی دست‌نخورده می‌ماند', () => {
    const out = reweightedCouncilReport(report(), goodWeights);
    assert.equal(out.applied, true);
    assert.equal(out.original.stance, 'bullish');
    assert.equal(out.original.action, 'BUY_BIAS');
    assert.equal(out.original.confidence, 64);
  });

  it('سه رأی وزن‌دار مصرف می‌شود و هیچ‌کدام نادیده نمی‌رود', () => {
    const out = reweightedCouncilReport(report(), goodWeights);
    assert.equal(out.weighted.used.length, 3);
    assert.equal(out.weighted.ignored.length, 0);
    assert.ok(out.weighted.probability > 0.4 && out.weighted.probability < 0.75);
  });

  it('بدون convene ⇒ applied:false، بدون پرتاب', () => {
    for (const r of [null, {}, { councilConvened: false }]) {
      const out = reweightedCouncilReport(r, goodWeights);
      assert.equal(out.applied, false);
      assert.equal(out.schema, COUNCIL_RUNTIME_SCHEMA);
      assert.equal(out.laws.canExecute, false);
    }
  });

  it('وزن‌های پایه (بدون داده) هم کار می‌کنند و degraded را می‌گویند', () => {
    const base = buildCouncilWeights([
      { id: 'market_analyst', samples: 0, brier: null },
      { id: 'risk_manager', samples: 0, brier: null },
      { id: 'decision_critic', samples: 0, brier: null }
    ]);
    const out = reweightedCouncilReport(report(), base);
    assert.equal(out.weightSet.degraded, true);
    assert.equal(out.applied, false);          // وزن برابر ≠ وزن اندازه‌گیری‌شده
    assert.equal(out.hasWeightedRead, true);   // ولی خوانش ثبت می‌شود
    assert.ok(out.weighted.probability !== null);
  });

  it('نظر بدون stance معتبر رأی نمی‌دهد ولی شورا را نمی‌شکند', () => {
    const out = reweightedCouncilReport(
      report({ memberOpinions: [{ memberId: 'x', stance: 'weird', confidence: 90 }] }),
      goodWeights
    );
    assert.equal(out.applied, false);
    assert.equal(out.weighted.probability, null);
  });

  it('laws همیشه خاموش', () => {
    const out = reweightedCouncilReport(report(), goodWeights);
    assert.deepEqual(out.laws, { canExecute: false, canSign: false, canMoveFunds: false, noAdvice: true });
  });
});

describe('councilRuntime — modelExecutor', () => {
  it('inner دقیقاً یک‌بار صدا زده می‌شود', async () => {
    let calls = 0;
    const inner = async () => { calls += 1; return { summary: 'ok', stance: 'bullish', confidence: 70 }; };
    const wrapped = weightedModelExecutor({ inner, weights: goodWeights });
    await wrapped({ member: { memberId: 'market_analyst' } });
    assert.equal(calls, 1);
  });

  it('نتیجهٔ اصلی حفظ می‌شود و weighted اضافه می‌شود', async () => {
    const inner = async () => ({ summary: 's', stance: 'bearish', confidence: 55, provider: 'p' });
    const wrapped = weightedModelExecutor({ inner, weights: goodWeights });
    const out = await wrapped({ member: { memberId: 'decision_critic' } });
    assert.equal(out.summary, 's');
    assert.equal(out.provider, 'p');
    assert.equal(out.weighted.memberId, 'decision_critic');
    assert.ok(out.weighted.weight > 0);
    assert.ok(out.weighted.weightedProbability < 0.5);
  });

  it('بدون memberId، خروجی دست‌نخورده برمی‌گردد', async () => {
    const inner = async () => ({ summary: 's', stance: 'bullish' });
    const wrapped = weightedModelExecutor({ inner, weights: goodWeights });
    const out = await wrapped({});
    assert.deepEqual(out, { summary: 's', stance: 'bullish' });
  });

  it('inner که خطا می‌دهد، خطایش را رد می‌کند (بلعیده نمی‌شود)', async () => {
    const inner = async () => { throw new Error('boom'); };
    const wrapped = weightedModelExecutor({ inner, weights: goodWeights });
    await assert.rejects(() => wrapped({ member: { memberId: 'a' } }), /boom/);
  });

  it('بدون inner ⇒ TypeError در ساخت (نه در مسیر درخواست)', () => {
    assert.throws(() => weightedModelExecutor({}), TypeError);
  });
});

describe('councilRuntime — trace', () => {
  it('می‌گوید وزن‌دار بود یا نه — بدون حدس', () => {
    const out = reweightedCouncilReport(report(), goodWeights);
    const text = describeCouncilWeighting(out);
    assert.match(text, /وزن‌دار/);
    assert.match(text, /بیشترین نفوذ/);
    assert.equal(describeCouncilWeighting(null), 'وزن‌دهی اعمال نشد (دادهٔ کافی نبود)');
    assert.equal(describeCouncilWeighting({ applied: false, reason: 'x' }), 'x');
  });

  it('لبهٔ کوچک را «سیگنال نیست» می‌گوید', () => {
    const neutral = report({
      memberOpinions: [
        { memberId: 'market_analyst', stance: 'neutral', confidence: 70 },
        { memberId: 'risk_manager', stance: 'neutral', confidence: 70 }
      ]
    });
    const text = describeCouncilWeighting(reweightedCouncilReport(neutral, goodWeights));
    assert.match(text, /سیگنال نیست/);
  });
});
