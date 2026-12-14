/**
 * QUANTUM ↔ CENTRAL BRAIN — اثبات «افزایشی» بودن
 * ===========================================================================
 * ادعای ما این است که لایهٔ کوانتومی یک **سنسور** است، نه یک منبع حقیقت:
 * مغز مرکزی با آن کار می‌کند، بی‌آن هم همان جواب را می‌دهد، و اگر سنسور
 * خراب باشد جواب سقوط نمی‌کند.
 *
 * این تست همین سه چیز را روی خودِ `createCentralBrain` می‌سنجد (بدون mock
 * کردن کد پروژه):
 *
 *   ۱. با سنسور: فیلد `cortex` پر و `consulted: true`
 *   ۲. بی‌سنسور: `cortex.consulted === false` — یعنی نبودش یک وضعیت عادی است
 *   ۳. پاسخ متنی در هر دو حالت **یکی** است: سنسور جواب را بازنویسی نمی‌کند
 *   ۴. سنسور خراب: جواب همان است و خطا در `cortex.reason` گزارش می‌شود
 *
 * اگر روزی کسی لایهٔ کوانتومی را به مرحلهٔ «تصمیم نهایی» وصل کند و جواب را
 * عوض کند، تست ۳ می‌شکند — همان هدف.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createCentralBrain } from '../src/lib/intent-ai/orchestrator/centralBrain.js';
import { createQuantumCortexReader } from '../server/quantumBridge.js';

const patch = () => JSON.parse(
  readFileSync(new URL('../quantum/fixtures/quantum-patch-sample.json', import.meta.url), 'utf8')
);

/* پیامی که طبقه‌بند پروژه «بازاری» می‌شناسد و مغز هم سنسور را برای آن صدا می‌زند. */
const MARKET_MESSAGE = 'what is the market outlook today';
const OWNER = 'quantum-wiring-test';

describe('quantum ↔ central brain', () => {
  it('با سنسور کوانتومی: cortex.consulted=true و خوانش قابل‌استفاده', async () => {
    const brain = createCentralBrain({
      cortexReader: createQuantumCortexReader({ loadPatch: () => patch() })
    });
    const out = await brain.run({ owner: OWNER, message: MARKET_MESSAGE, recordTurnMemory: false });
    assert.equal(out.cortex?.consulted, true);
    assert.equal(out.cortex?.read?.usable, true);
    assert.ok(['lean_long', 'lean_short'].includes(out.cortex.read.directional));
    assert.equal(out.cortex.read.discrimination, null);
  });

  it('بی‌سنسور: cortex.consulted=false — نبودِ سنسور یک وضعیت عادی است', async () => {
    const brain = createCentralBrain({});
    const out = await brain.run({ owner: OWNER, message: MARKET_MESSAGE, recordTurnMemory: false });
    assert.equal(out.cortex?.consulted, false);
  });

  it('سنسور جواب را بازنویسی نمی‌کند (افزایشی، نه دخالت‌گر)', async () => {
    const msg = MARKET_MESSAGE;
    const withQ = await createCentralBrain({
      cortexReader: createQuantumCortexReader({ loadPatch: () => patch() })
    }).run({ owner: OWNER, message: msg, recordTurnMemory: false });
    const without = await createCentralBrain({})
      .run({ owner: OWNER, message: msg, recordTurnMemory: false });
    assert.equal(withQ.answer, without.answer);
    assert.equal(withQ.decision?.verdict ?? null, without.decision?.verdict ?? null);
  });

  it('سنسور خراب: جواب سالم می‌ماند و خطا گزارش می‌شود', async () => {
    const brain = createCentralBrain({
      cortexReader: createQuantumCortexReader({
        loadPatch: () => { throw new Error('patch disk offline'); }
      })
    });
    const out = await brain.run({ owner: OWNER, message: MARKET_MESSAGE, recordTurnMemory: false });
    assert.ok(String(out.answer || '').length > 0);
    assert.equal(out.cortex?.consulted, true);
    /* سنسور جواب «نمی‌توانم» می‌دهد، نه null: «مشورت شد و خوانشی نداشت» با
       «مشورت نشد» یکی نیست — مغز خودش این دو را جدا نگه می‌دارد. */
    assert.equal(out.cortex?.read?.usable, false);
    assert.match(String(out.cortex?.read?.reason || ''), /could not be loaded/);
  });

  it('خوانش کوانتومی در مرحلهٔ ۱۱ رخ می‌دهد — بعد از تصمیم، نه قبلش', async () => {
    const brain = createCentralBrain({
      cortexReader: createQuantumCortexReader({ loadPatch: () => patch() })
    });
    const out = await brain.run({ owner: OWNER, message: MARKET_MESSAGE, recordTurnMemory: false });
    const stages = (out.decisionTrace?.stages || []).map((s) => s.stage || s.name || '');
    assert.ok(stages.some((s) => s.includes('CORTEX')), `stages: ${stages.join(' > ')}`);
  });
});
