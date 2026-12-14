/**
 * COUNCIL WIRING — قرارداد اتصال به مغز
 * ===========================================================================
 * این تست روی خودِ `createCentralBrain` کار می‌کند (نه روی ماژول وزن‌دهی)،
 * چون ادعای ما این است: «مغز، وزن‌دهی را در کنار تصمیم منتشر می‌کند و
 * وزن‌دهیِ خراب، شورا را نمی‌شکند». فقط اینجا معلوم می‌شود.
 *
 * محیط: بدون provider خارجی، بدون ابزار، بدون شبکه — یک run خالص.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { createCentralBrain } from '../src/lib/intent-ai/orchestrator/centralBrain.js';
import { reweightedCouncilReport, describeCouncilWeighting } from '../server/councilRuntime.js';
import { buildCouncilWeights } from '../server/councilWeights.js';

const question = 'تحلیل کامل بازار بیت‌کوین و ریسک پوزیشن را بده و سناریوی معاملاتی بساز';

/* شناسه‌های واقعیِ COUNCIL_ROSTER — اگر روزی رستر عوض شود، این تست باید
   قرمز شود، نه اینکه با شناسهٔ ساختگی سبز بماند. */
const weights = buildCouncilWeights([
  { id: 'technical_analyst', samples: 400, brier: 0.03 },
  { id: 'risk_specialist', samples: 300, brier: 0.15 },
  { id: 'final_arbiter', samples: 200, brier: 0.22 }
]);

async function runWith(hook) {
  const brain = createCentralBrain(hook === undefined ? {} : { councilWeighting: hook });
  return brain.run({
    owner: 'test-owner',
    sessionId: 'test-session',
    message: question
  });
}

describe('council wiring — مغز', () => {
  it('بدون hook، مغز دقیقاً مثل قبل کار می‌کند', async () => {
    const out = await runWith(undefined);
    assert.ok(out && typeof out === 'object');
    assert.equal(out.council?.weighted ?? null, null);
    assert.equal(out.decision?.executionAuthorized ?? false, false);
  });

  it('با hook، `weighted` روی trace منتشر می‌شود', async () => {
    const out = await runWith((report) => reweightedCouncilReport(report, weights));
    const w = out.council?.weighted;
    assert.ok(w, 'weighted باید روی خروجی council باشد');
    assert.equal(w.schema, 'fbt.council.runtime.v1');
    assert.equal(w.original.stance, out.council.finalDecision?.stance);
    assert.ok(w.weighted.used.length >= 1);
  });

  it('hook که پرتاب می‌کند، درخواست را نمی‌شکند', async () => {
    const out = await runWith(() => { throw new Error('weights exploded'); });
    assert.ok(out && typeof out === 'object');
    assert.equal(out.council?.weighted ?? null, null);
    assert.ok(out.decision);
  });

  it('hook که null برمی‌گرداند، چیزی اضافه نمی‌کند و چیزی حذف نمی‌کند', async () => {
    const out = await runWith(() => null);
    assert.equal(out.council?.weighted ?? null, null);
    assert.ok(out.council?.finalDecision);
  });

  it('تصمیم اصلی با وزن‌دهی بازنویسی نمی‌شود (فقط در کنارش می‌آید)', async () => {
    const plain = await runWith(undefined);
    const weighted = await runWith((report) => reweightedCouncilReport(report, weights));
    assert.equal(
      weighted.trace?.council?.finalDecision?.action,
      plain.trace?.council?.finalDecision?.action
    );
    assert.equal(
      weighted.trace?.decision?.stance,
      plain.trace?.decision?.stance
    );
  });

  it('وزن‌دهی هرگز اجازهٔ اجرا نمی‌دهد', async () => {
    const out = await runWith((report) => reweightedCouncilReport(report, weights));
    const w = out.council.weighted;
    assert.equal(w.laws.canExecute, false);
    assert.equal(w.laws.canSign, false);
    assert.equal(w.laws.canMoveFunds, false);
    assert.equal(out.council.finalDecision.executionAuthorized, false);
  });

  it('trace می‌تواند وزن‌دهی را یک‌خطی توضیح دهد', async () => {
    const out = await runWith((report) => reweightedCouncilReport(report, weights));
    const text = describeCouncilWeighting(out.council.weighted);
    assert.match(text, /وزن‌دار/);
  });
});
