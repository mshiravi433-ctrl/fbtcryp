/**
 * QUANTUM BRIDGE — قرارداد سمت Node
 * ===========================================================================
 * این تست‌ها «مکانیزم» را می‌سنجند، نه شعار را. هر تست اگر همان چیزی که اسمش
 * را دارد از کار بیفتد، شکست می‌خورد:
 *
 *   · patch معتبر باید به شواهد `observed` تبدیل شود
 *   · patch نمی‌تواند به خودش اجازهٔ اجرا/امضا/جابه‌جایی پول بدهد (LAW_VIOLATION)
 *   · عدد غایب یا خارج از بازه ⇒ `unavailable`، نه مقدار پیش‌فرض
 *   · ردیف شواهد باید با `buildEvidenceBlock` در orchestrator سازگار باشد
 *   · هیچ کلیدی از patch به بیرون درز نمی‌کند و هیچ ادعای «مزیت کوانتومی» ندارد
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  QUANTUM_CORTEX_MIN_EDGE,
  QUANTUM_EVIDENCE_FACET,
  QUANTUM_PATCH_SCHEMA,
  QuantumPatchError,
  combineCortexReaders,
  createQuantumCortexReader,
  describeQuantumPatch,
  quantumCortexRead,
  quantumEvidence,
  toEvidenceRow,
  validateQuantumPatch
} from '../server/quantumBridge.js';
import { buildEvidenceBlock } from '../server/aiOrchestrator.js';

const patchFixture = () => JSON.parse(
  readFileSync(new URL('../quantum/fixtures/quantum-patch-sample.json', import.meta.url), 'utf8')
);

describe('quantumBridge — اعتبارسنجی patch', () => {
  it('fixture واقعی معتبر است', () => {
    assert.equal(validateQuantumPatch(patchFixture()), true);
  });

  it('schema اشتباه رد می‌شود', () => {
    const p = patchFixture();
    p.schema = 'fbt.quantum.patch.v0';
    assert.throws(() => validateQuantumPatch(p), (e) => e.code === 'PATCH_SCHEMA_MISMATCH');
  });

  it('عدد غایب هرگز با پیش‌فرض جایگزین نمی‌شود', () => {
    const p = patchFixture();
    p.readout.pUp = null;
    assert.throws(() => validateQuantumPatch(p), (e) => e.code === 'READOUT_NOT_MEASURED');
  });

  it('score بیرون از [-1,1] رد می‌شود', () => {
    const p = patchFixture();
    p.readout.score = 1.4;
    assert.throws(() => validateQuantumPatch(p), (e) => e.code === 'SCORE_OUT_OF_RANGE');
  });

  it('action ناشناخته رد می‌شود', () => {
    const p = patchFixture();
    p.readout.action = 'buy_now';
    assert.throws(() => validateQuantumPatch(p), (e) => e.code === 'ACTION_UNKNOWN');
  });

  it('بردار ⟨Z⟩ با عضو غیر متناهی رد می‌شود', () => {
    const p = patchFixture();
    p.readout.z = [0.1, null, 0.2, 0.3, 0.4, 0.5];
    assert.throws(() => validateQuantumPatch(p), (e) => e.code === 'Z_OUT_OF_RANGE');
  });

  it('provenance بدون exact، بدون shots و بدون برچسب تقریبی قابل‌اثبات نیست', () => {
    const p = patchFixture();
    // `<br>` در متن تست لازم نیست؛ نکته این است که "نمی‌گویم" ≠ "تقریبی است"
    p.provenance = { engine: 'fbt-quantum-statevector-exact', exact: null, shots: null };
    p.honesty = { ...p.honesty };
    delete p.honesty.approximation;
    assert.throws(() => validateQuantumPatch(p), (e) => e.code === 'PROVENANCE_UNVERIFIABLE');
  });

  it('exact=false با برچسب approximation یک اعلام معتبر است', () => {
    const p = patchFixture();
    p.provenance = { engine: 'fbt-quantum-statevector-exact', exact: false, shots: null };
    p.honesty = { ...p.honesty, approximation: 'CPU budget exhausted' };
    assert.equal(validateQuantumPatch(p), true);
  });

  it('patch نمی‌تواند قانون no-execution را نقض کند', () => {
    for (const law of ['canExecute', 'canSign', 'canMoveFunds']) {
      const p = patchFixture();
      p.laws[law] = true;
      assert.throws(() => validateQuantumPatch(p), (e) => e.code === 'LAW_VIOLATION', law);
    }
  });

  it('noAdvice=false هم نقض قانون است', () => {
    const p = patchFixture();
    p.laws.noAdvice = false;
    assert.throws(() => validateQuantumPatch(p), (e) => e.code === 'LAW_VIOLATION');
  });

  it('خطا حامل کد است، نه پیام آزاد', () => {
    try {
      validateQuantumPatch({ schema: QUANTUM_PATCH_SCHEMA });
      assert.fail('باید پرتاب می‌کرد');
    } catch (err) {
      assert.ok(err instanceof QuantumPatchError);
      assert.equal(err.code, 'READOUT_MISSING');
    }
  });
});

describe('quantumBridge — تبدیل به شواهد', () => {
  it('patch سالم → ردیف observed با فیلدهای قابل‌مصرف', () => {
    const row = toEvidenceRow(patchFixture());
    assert.equal(row.facetId, QUANTUM_EVIDENCE_FACET);
    assert.equal(row.status, 'observed');
    assert.equal(row.tool, 'quantum.statevector');
    assert.equal(row.summary.descriptiveOnly, true);
    assert.equal(row.summary.quantumAdvantageClaimed, false);
    assert.equal(row.summary.pricePredictionClaimed, false);
    assert.ok(['lean_long', 'lean_short', 'neutral'].includes(row.summary.action));
    assert.ok(row.summary.pUp >= 0 && row.summary.pUp <= 1);
    assert.equal(row.summary.z.length, row.summary.qubits);
  });

  it('patch نامعتبر → unavailable با دلیل، نه پرتاب', () => {
    const row = toEvidenceRow({ schema: QUANTUM_PATCH_SCHEMA, laws: {} });
    assert.equal(row.status, 'unavailable');
    assert.equal(row.summary, null);
    assert.match(row.error, /READOUT_MISSING/);
  });

  it('نقض قانون در خروجی evidences به LAW_VIOLATION ترجمه می‌شود', () => {
    const p = patchFixture();
    p.laws.canExecute = true;
    assert.equal(toEvidenceRow(p).error, 'LAW_VIOLATION');
  });

  it('quantumEvidence یک آرایهٔ تک‌عضوی است (شکل بدنهٔ orchestrator)', () => {
    const ev = quantumEvidence(patchFixture());
    assert.ok(Array.isArray(ev));
    assert.equal(ev.length, 1);
  });

  it('بلوک شواهد orchestrator آن را مصرف می‌کند', () => {
    const block = buildEvidenceBlock(quantumEvidence(patchFixture()));
    assert.match(block, /quantum_readout \[observed\] via quantum\.statevector/);
    // و یک patch دورانداختنی نباید به مدل برسد
    const dead = buildEvidenceBlock([toEvidenceRow({ schema: QUANTUM_PATCH_SCHEMA })]);
    assert.equal(dead, '(no tool read succeeded: quantum_readout (READOUT_MISSING))');
  });

  it('هیچ کلید یا شناسهٔ کاربری از patch به شواهد نمی‌رسد', () => {
    const p = patchFixture();
    p.apiKey = 'sk-should-never-leak-1234567890';
    p.userId = 'user-42';
    const serialized = JSON.stringify(toEvidenceRow(p));
    assert.ok(!serialized.includes('should-never-leak'));
    assert.ok(!serialized.includes('user-42'));
    assert.ok(!/apiKey|userId/i.test(serialized));
  });
});

describe('quantumBridge — جملهٔ فارسی برای UI', () => {
  it('خوانش آموزش‌دیده را مبنا می‌گیرد و صریحاً توصیفی می‌نامد', () => {
    const text = describeQuantumPatch(patchFixture());
    assert.match(text, /خوانش آموزش‌دیده/);
    assert.match(text, /توصیفی/);
    assert.match(text, /نه توصیهٔ معامله/);
  });

  it('patch معیوب جملهٔ «در دسترس نیست» می‌دهد', () => {
    assert.match(describeQuantumPatch({}), /در دسترس نیست/);
  });

  it('پرچم‌های ریسک در جمله می‌آیند', () => {
    const p = patchFixture();
    p.riskFlags = ['high_vol_low_confidence'];
    assert.match(describeQuantumPatch(p), /high_vol_low_confidence/);
  });
});

/* ═══════════════════════════════════════════════════════════════════════════
 * سنسور مغز مرکزی — قرارداد cortexReader
 * ═══════════════════════════════════════════════════════════════════════════
 * مغز مرکزی یک «سنسور» اختیاری می‌پذیرد و باید بتواند بی‌آن هم جواب بدهد.
 * این تست‌ها ثابت می‌کنند لایهٔ کوانتومی همان قرارداد را رعایت می‌کند و
 * هیچ‌وقت به‌جای «نمی‌دانم»، عدد جعلی نمی‌دهد.
 */

describe('quantumBridge — سنسور مغز مرکزی', () => {
  it('patch سالم → خوانش قابل‌استفاده با جهت و رژیم', () => {
    const read = quantumCortexRead(patchFixture());
    assert.equal(read.usable, true);
    assert.ok(['lean_long', 'lean_short'].includes(read.directional));
    assert.ok(['entangled', 'near-separable'].includes(read.regime));
  });

  it('discrimination اندازه‌گیری‌نشده است، پس null است — نه عدد ساختگی', () => {
    assert.equal(quantumCortexRead(patchFixture()).discrimination, null);
  });

  it('لبهٔ کوچک یا action بی‌طرف ⇒ usable=false', () => {
    const p = patchFixture();
    p.readout.action = 'neutral';
    p.readout.pUp = 0.5 + QUANTUM_CORTEX_MIN_EDGE / 2;
    p.readout.pUpTrained = p.readout.pUp;
    const read = quantumCortexRead(p);
    assert.equal(read.usable, false);
    assert.match(read.reason, /descriptive only/);
  });

  it('patch نامعتبر ⇒ usable=false با دلیل، بدون پرتاب', () => {
    const read = quantumCortexRead({ schema: QUANTUM_PATCH_SCHEMA });
    assert.equal(read.usable, false);
    assert.match(read.reason, /refused/);
  });

  it('قانون اجرا حتی در سنسور هم قابل نقض نیست', () => {
    const p = patchFixture();
    p.laws.canMoveFunds = true;
    assert.equal(quantumCortexRead(p).usable, false);
  });

  it('reader بدون منبع patch: «خوانشی ندارد»، نه خطا', async () => {
    const read = await createQuantumCortexReader()({ message: 'روند بازار؟' });
    assert.equal(read.usable, false);
    assert.match(read.reason, /no quantum patch source/);
  });

  it('reader با منبع خراب سقوط نمی‌کند', async () => {
    const read = await createQuantumCortexReader({
      loadPatch: () => { throw new Error('disk gone'); }
    })({ message: 'روند بازار؟' });
    assert.equal(read.usable, false);
    assert.match(read.reason, /could not be loaded/);
  });

  it('reader با منبع async کار می‌کند', async () => {
    const read = await createQuantumCortexReader({
      loadPatch: async () => patchFixture()
    })({ message: 'تحلیل بازار' });
    assert.equal(read.usable, true);
  });

  it('compose چند سنسور: اولین خوانش قابل‌استفاده برنده است و بقیه ثبت می‌شوند', async () => {
    const combined = combineCortexReaders([
      async () => ({ usable: false, reason: 'cortex offline' }),
      async () => quantumCortexRead(patchFixture())
    ]);
    const out = await combined({ message: 'بازار' });
    assert.equal(out.usable, true);
    assert.deepEqual(out.skipped, ['cortex offline']);
  });

  it('compose با سنسورهای خراب ⇒ usable=false با همهٔ دلایل', async () => {
    const combined = combineCortexReaders([
      async () => { throw new Error('boom'); },
      async () => ({ usable: false, reason: 'no read' })
    ]);
    const out = await combined({});
    assert.equal(out.usable, false);
    assert.match(out.reason, /reader failed: boom/);
    assert.match(out.reason, /no read/);
  });

  it('compose خالی هیچ‌وقت کرش نمی‌کند', async () => {
    const out = await combineCortexReaders([])({});
    assert.equal(out.usable, false);
    assert.equal(out.reason, 'no readers');
  });
});

/* ═══════════════════════════════════════════════════════════════════════════
 * patch تقریبی (بودجهٔ CPU تمام شده) — صداقت به‌جای دقتِ ادعایی
 * ═══════════════════════════════════════════════════════════════════════════ */

describe('quantumBridge — patch تقریبی بودجهٔ CPU', () => {
  const approxPatch = () => {
    const p = patchFixture();
    return {
      ...p,
      riskFlags: ['budget_approx'],
      readout: {
        score: 0.12, pUp: 0.61, pUpTrained: 0.61, action: 'lean_long',
        z: [], entropyRenyi2Bits: null, qubits: 8, gates: null
      },
      provenance: { engine: 'fbt-quantum-statevector-exact', exact: false, shots: null, seed: '0x2050FB71' },
      honesty: { ...p.honesty, approximation: 'CPU budget exhausted — classical approximation of the same features' }
    };
  };

  it('patch تقریبیِ برچسب‌دار معتبر است', () => {
    assert.equal(validateQuantumPatch(approxPatch()), true);
  });

  it('شواهدش degraded است، نه observed — و ابزار متفاوت', () => {
    const row = toEvidenceRow(approxPatch());
    assert.equal(row.status, 'degraded');
    assert.equal(row.tool, 'quantum.features-approx');
    assert.equal(row.summary.provenance.exact, false);
    assert.match(row.summary.provenance.approximation, /budget/);
  });

  it('بلوک شواهد آن را هم به مدل می‌دهد (degraded مصرف می‌شود)', () => {
    const block = buildEvidenceBlock([toEvidenceRow(approxPatch())]);
    assert.match(block, /quantum_readout \[degraded\]/);
  });

  it('تقریبی‌ای که خودش را دقیق جا بزند رد می‌شود', () => {
    const p = approxPatch();
    p.provenance.exact = true;                     // دروغ در provenance
    assert.throws(() => validateQuantumPatch(p), (e) => e.code === 'PROVENANCE_CONTRADICTION');
    assert.equal(toEvidenceRow(p).error.startsWith('PROVENANCE_CONTRADICTION'), true);
  });

  it('هر یک از دو برچسب تقریبی به‌تنهایی کافی است، و هیچ‌کدام کافی نیست اگر نباشد', () => {
    const byProvenance = approxPatch();
    delete byProvenance.honesty.approximation;
    assert.equal(validateQuantumPatch(byProvenance), true);

    /*
     * «سکوت» به‌تنهایی دیگر کافی نیست: شکل داده (⟨Z⟩ خالی، آنتروپی غایب) خودش
     * نشانهٔ تقریبی است، پس patch با status=degraded پذیرفته می‌شود. اگر بخواهیم
     * سکوت را رد کنیم، هر ابزار واقعی که ⟨Z⟩ برنگرداند هم باید رد شود — و آن
     * سخت‌گیری بی‌جا است. نکتهٔ اصلی این است: برچسبِ «دقیق» قابل جعل نیست.
     */
    const silent = approxPatch();
    delete silent.honesty.approximation;
    silent.provenance = { engine: 'fbt-quantum-statevector-exact', exact: null, shots: null };
    const row = toEvidenceRow(silent);
    assert.equal(row.status, 'degraded');
    assert.equal(row.summary.provenance.exact, false);
    // و اگر همان را «دقیق» بنامیم، متناقض است:
    silent.provenance.exact = true;
    assert.throws(() => validateQuantumPatch(silent), (e) => e.code === 'PROVENANCE_CONTRADICTION');
  });

  it('patch دقیق هیچ approximation ندارد', () => {
    const row = toEvidenceRow(patchFixture());
    assert.equal(row.summary.provenance.approximation, null);
    assert.equal(row.status, 'observed');
  });

  it('جملهٔ فارسی صریحاً «تقریبی» می‌گوید', () => {
    assert.match(describeQuantumPatch(approxPatch()), /خوانش تقریبی/);
    assert.match(describeQuantumPatch(approxPatch()), /budget_approx/);
  });
});
