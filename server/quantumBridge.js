/**
 * FBT QUANTUM BRIDGE — سمت Node: اعتبارسنجی و تبدیل patch کوانتومی
 * ===========================================================================
 * لایهٔ کوانتومی (`quantum/fbt_quantum.py` → `quantum/fixtures/quantum-patch-sample.json`)
 * فقط یک سیگنال *توصیفی* تولید می‌کند. این ماژول:
 *
 *   1. شکل patch را با قرارداد `fbt.quantum.patch.v1` بررسی می‌کند — هر عدد
 *      خارج از بازه، هر action ناشناخته و هر ادعای «اجرا» رد می‌شود؛
 *   2. آن را به یک ردیف شواهد (`evidence`) تبدیل می‌کند که
 *      `buildEvidenceBlock` در aiOrchestrator می‌تواند مصرف کند:
 *      `- quantum_readout [observed] via quantum.statevector: {...}`
 *   3. برای استفاده در `POST /api/v1/ai/orchestrator/run` آماده است:
 *      `{ evidence: [...getQuantumEvidence()] }`
 *
 * قوانین سخت (همان دیوار پروژه):
 *   · canExecute / canSign / canMoveFunds همیشه false — اگر patch خلافش را
 *     بگوید، patch رد می‌شود، نه قانون؛
 *   · هیچ توصیهٔ سرمایه‌گذاری: noAdvice باید true باشد؛
 *   · patch بدون عدد قابل‌اندازه‌گیری معتبر نیست؛ هیچ مقدار پیش‌فرضی ساخته نمی‌شود.
 */

export const QUANTUM_PATCH_SCHEMA = 'fbt.quantum.patch.v1';
export const QUANTUM_REPORT_SCHEMA = 'fbt.quantum.bridge.v1';
export const QUANTUM_EVIDENCE_FACET = 'quantum_readout';

const ACTIONS = new Set(['lean_long', 'lean_short', 'neutral']);
const LAWS = Object.freeze({ canExecute: false, canSign: false, canMoveFunds: false, noAdvice: true });

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * patch چه چیزی دربارهٔ دقت خودش می‌گوید؟
 *
 *  · saysExact  : provenance.exact === true
 *  · saysApprox : provenance.exact === false یا honesty.approximation موجود
 *
 * هر دو با هم = patch متناقض، و متناقض رد می‌شود. دلیلش ساده است: تنها راه
 * «دقیق جلوه دادن یک عدد تقریبی» همین جابه‌جایی برچسب است، و اگر اجازه بدهیم
 * متنِ honesty برنده شود، یک patch می‌تواند هم بگوید تقریبی است و هم در
 * provenance بگوید دقیق — و مصرف‌کننده دیگر نمی‌داند کدام را باور کند.
 */
const saysExact = (patch) => patch?.provenance?.exact === true;
const saysApprox = (patch) => patch?.provenance?.exact === false;
const labelled = (patch) => Boolean(patch?.honesty?.approximation);

/**
 * «تقریبی بودن» از خودِ شکل اعداد هم استنتاج می‌شود: یک خوانش تقریبی،
 * بردار ⟨Z⟩ و آنتروپی ندارد — چون هیچ حالت کوانتومی‌ای ساخته نشده.
 *
 * این مهم است، چون رد کردن این حالت فقط به یک برچسب، یعنی «فراموش کردن
 * برچسب» مساوی می‌شود با «معتبر بودن ادعای دقت». شکل داده، برچسب را
 * پشتیبان می‌کند و برچسب شکل را.
 */
const shapeApprox = (patch) => {
  const r = patch?.readout;
  if (!r) return false;
  const noZ = !Array.isArray(r.z) || r.z.length === 0;
  const noEntropy = r.entropyRenyi2Bits == null;
  return noZ || noEntropy;
};

/**
 * یک patch ممکن است دربارهٔ دقت خودش چه بگوید؟
 *    · exact    : provenance.exact === true  (و هیچ نشانهٔ تقریبی نباشد)
 *    · approx   : provenance.exact === false، یا honesty.approximation، یا شکل تقریبی
 *    · ‏ هیچ‌کدام : قابل‌اثبات نیست ⇒ PROVENANCE_UNVERIFIABLE
 * متناقض (هم exact و هم نشانهٔ تقریبی) ⇒ PROVENANCE_CONTRADICTION
 */
const provFlag = (patch) => !saysExact(patch) && (saysApprox(patch) || labelled(patch) || shapeApprox(patch));

/** خطای ساختاریافته — پیام‌ها کوتاه‌اند تا در ledger هم قابل‌خواندن بمانند. */
export class QuantumPatchError extends Error {
  constructor(code, detail) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'QuantumPatchError';
    this.code = code;
  }
}

/**
 * اعتبارسنجی patch. یا `true` برمی‌گرداند یا QuantumPatchError پرتاب می‌کند.
 * هیچ‌جا مقدار پیش‌فرض ساخته نمی‌شود: عدد غایب = patch نامعتبر.
 */
export function validateQuantumPatch(patch) {
  if (!patch || typeof patch !== 'object') throw new QuantumPatchError('PATCH_NOT_OBJECT');
  if (patch.schema !== QUANTUM_PATCH_SCHEMA) {
    throw new QuantumPatchError('PATCH_SCHEMA_MISMATCH', String(patch.schema || 'missing'));
  }

  const r = patch.readout;
  if (!r || typeof r !== 'object') throw new QuantumPatchError('READOUT_MISSING');

  for (const key of ['score', 'pUp']) {
    if (!finite(r[key])) throw new QuantumPatchError('READOUT_NOT_MEASURED', key);
  }
  if (r.score < -1 || r.score > 1) throw new QuantumPatchError('SCORE_OUT_OF_RANGE', String(r.score));
  if (r.pUp < 0 || r.pUp > 1) throw new QuantumPatchError('PUP_OUT_OF_RANGE', String(r.pUp));
  if (r.pUpTrained != null) {
    if (!finite(r.pUpTrained)) throw new QuantumPatchError('PUPTRAINED_NOT_MEASURED');
    if (r.pUpTrained < 0 || r.pUpTrained > 1) throw new QuantumPatchError('PUPTRAINED_OUT_OF_RANGE');
  }
  if (!ACTIONS.has(r.action)) throw new QuantumPatchError('ACTION_UNKNOWN', String(r.action));

  /*
   * patch «تقریبی» یعنی بودجهٔ CPU تمام شده و عدد از یک میان‌بر کلاسیک آمده،
   * نه از حالت کوانتومی. چنین patchی مجاز است — ولی فقط اگر خودش همین را
   * بگوید (honesty.approximation)؛ آن‌وقت نه بردار ⟨Z⟩ دارد و نه آنتروپی.
   * هر ادعای دیگری رد می‌شود، چون «برداشتِ تقریبی با برچسب دقیق» همان چیزی
   * است که این ماژول برای جلوگیری از آن نوشته شده.
   */
  if (saysExact(patch) && (labelled(patch) || shapeApprox(patch))) {
    throw new QuantumPatchError('PROVENANCE_CONTRADICTION',
      'provenance.exact=true is incompatible with an approximate readout');
  }
  const approximate = provFlag(patch);

  if (approximate) {
    if (!finite(r.qubits) || r.qubits < 2 || r.qubits > 14) {
      throw new QuantumPatchError('QUBITS_INVALID', String(r.qubits));
    }
    if (Array.isArray(r.z) && r.z.length && !r.z.every((v) => finite(v) && v >= -1.0001 && v <= 1.0001)) {
      throw new QuantumPatchError('Z_OUT_OF_RANGE');
    }
    if (r.entropyRenyi2Bits != null && (!finite(r.entropyRenyi2Bits) || r.entropyRenyi2Bits < 0)) {
      throw new QuantumPatchError('ENTROPY_INVALID');
    }
  } else {
    if (!Array.isArray(r.z) || r.z.length < 2 || r.z.length > 14) {
      throw new QuantumPatchError('Z_VECTOR_INVALID', String(r.z?.length));
    }
    if (!r.z.every((v) => finite(v) && v >= -1.0001 && v <= 1.0001)) {
      throw new QuantumPatchError('Z_OUT_OF_RANGE');
    }
    if (!finite(r.entropyRenyi2Bits) || r.entropyRenyi2Bits < 0) {
      throw new QuantumPatchError('ENTROPY_INVALID');
    }
  }

  const laws = patch.laws || {};
  for (const key of Object.keys(LAWS)) {
    if (laws[key] !== LAWS[key]) {
      // مهم‌ترین بررسی: patch نمی‌تواند به خودش اجازهٔ اجرا بدهد
      throw new QuantumPatchError('LAW_VIOLATION', `${key}=${laws[key]} (must be ${LAWS[key]})`);
    }
  }

  const prov = patch.provenance || {};
  const measuredOnDevice = finite(prov.shots) && prov.shots > 0;
  if (prov.exact !== true && !measuredOnDevice && !approximate) {
    throw new QuantumPatchError('PROVENANCE_UNVERIFIABLE');
  }
  if (!String(prov.engine || '').trim()) throw new QuantumPatchError('PROVENANCE_ENGINE_MISSING');

  return true;
}

/**
 * patch → ردیف شواهد سازگار با `buildEvidenceBlock`.
 *
 * `status` فقط وقتی `observed` است که عدد از یک اندازه‌گیریِ کامل بیاید؛
 * خروجی ناقص → `degraded`، و patch نامعتبر → `unavailable` با دلیل.
 */
export function toEvidenceRow(patch, { at = Date.now() } = {}) {
  try {
    validateQuantumPatch(patch);
  } catch (err) {
    return {
      facetId: QUANTUM_EVIDENCE_FACET,
      tool: 'quantum.statevector',
      status: 'unavailable',
      error: err?.code === 'LAW_VIOLATION' ? 'LAW_VIOLATION' : (err?.message || 'INVALID_PATCH').slice(0, 160),
      summary: null,
      durationMs: 0
    };
  }

  const r = patch.readout;
  const flags = Array.isArray(patch.riskFlags) ? patch.riskFlags.slice(0, 6) : [];
  /*
   * `degraded` یعنی عدد از یک میان‌برِ کلاسیک آمده، نه از حالت کوانتومی.
   * `buildEvidenceBlock` هر دو را به مدل می‌دهد اما برچسب را با خودش می‌برد،
   * پس مدل می‌تواند وزن کمتری به آن بدهد — و این تنها شکل صادقانهٔ گزارش
   * «بودجهٔ CPU تمام شد» است.
   */
  if (saysExact(patch) && (labelled(patch) || shapeApprox(patch))) {
    throw new QuantumPatchError('PROVENANCE_CONTRADICTION',
      'provenance.exact=true is incompatible with an approximate readout');
  }
  const approximate = provFlag(patch);
  const z = Array.isArray(r.z) ? r.z : [];
  return {
    facetId: QUANTUM_EVIDENCE_FACET,
    tool: approximate ? 'quantum.features-approx' : 'quantum.statevector',
    status: approximate ? 'degraded' : 'observed',
    summary: {
      symbol: String(patch.symbol || 'UNKNOWN').slice(0, 24),
      action: r.action,
      pUp: r.pUp,
      pUpTrained: r.pUpTrained ?? null,
      score: r.score,
      qubits: r.qubits ?? z.length,
      gates: r.gates ?? null,
      entropyRenyi2Bits: r.entropyRenyi2Bits ?? null,
      z: z.map((v) => Number(v.toFixed(6))),
      riskFlags: flags,
      /*
       * عمداً داخل summary می‌نویسیم که هیچ‌کدام از این‌ها اعداد قیمتی نیستند.
       * مدل زبانی که این بلوک را می‌بیند باید بداند «کوانتومی» یعنی یک
       * بازخوانیِ توصیفی، نه یک پیش‌بینی گران‌تر.
       */
      descriptiveOnly: true,
      quantumAdvantageClaimed: false,
      pricePredictionClaimed: false,
      provenance: {
        engine: String(patch.provenance?.engine || '').slice(0, 60),
        exact: !approximate && patch.provenance?.exact === true,
        shots: finite(patch.provenance?.shots) ? patch.provenance.shots : null,
        approximation: approximate ? String(patch.honesty?.approximation || 'approximate').slice(0, 120) : null
      }
    },
    durationMs: 0,
    at
  };
}

/** راحت‌ترین راه برای تزریق در orchestrator: آرایهٔ یک‌عضوی از شواهد. */
export function quantumEvidence(patch, opts) {
  return [toEvidenceRow(patch, opts)];
}

/**
 * خلاصهٔ فارسی برای نمایش در UI/گفتار (بدون هیچ پیشنهاد معاملاتی).
 * pUpTrained اگر موجود باشد مبنای جمله است، وگرنه صریحاً «خام» گفته می‌شود.
 */
export function describeQuantumPatch(patch) {
  try {
    validateQuantumPatch(patch);
  } catch (err) {
    return `سیگنال کوانتومی در دسترس نیست (${err?.code || 'INVALID_PATCH'}).`;
  }
  const r = patch.readout;
  const used = r.pUpTrained ?? r.pUp;
  const exact = !provFlag(patch);
  const basis = exact
    ? (r.pUpTrained != null ? 'خوانش آموزش‌دیده' : 'خوانش خام')
    : 'خوانش تقریبی (بودجهٔ CPU تمام شد)';
  const dir = r.action === 'lean_long' ? 'تمایل به بالا' : r.action === 'lean_short' ? 'تمایل به پایین' : 'بی‌طرف';
  const flags = Array.isArray(patch.riskFlags) && patch.riskFlags.length
    ? ` پرچم‌ها: ${patch.riskFlags.join('، ')}.`
    : '';
  return `${basis} روی ${r.qubits ?? (r.z || []).length} کیوبیت: احتمال صعود ${(used * 100).toFixed(1)}٪، ${dir}. ` +
    `این یک سیگنال توصیفی است، نه توصیهٔ معامله.${flags}`;
}

/* ══════════════════════════════════════════════════════════════════════════
 * اتصال به «سنسور» مغز مرکزی (نقطهٔ اتصال موجود، بدون دست‌زدن به هسته)
 * ==========================================================================
 * `createCentralBrain({ cortexReader })` یک تابع می‌پذیرد با این قرارداد:
 *
 *     async ({ message }) => { usable, directional, regime, discrimination, reason }
 *
 * مغز آن را فقط برای پرسش‌های بازار صدا می‌زند، خطای آن را می‌بلعد و همیشه
 * جواب می‌دهد — یعنی یک سنسور اضافه هرگز «موتور AI را از کار نمی‌اندازد».
 * لایهٔ کوانتومی دقیقاً همین جنس است: یک سنسور، نه یک منبع حقیقت.
 *
 * نکتهٔ صداقت: `discrimination` در قرارداد یعنی «جداییِ اندازه‌گیری‌شده»؛ ما
 * آن را نداریم، پس `null` می‌فرستیم — نه یک عدد ساختگی.
 * ══════════════════════════════════════════════════════════════════════════ */

export const QUANTUM_CORTEX_MIN_EDGE = 0.08;  // |p - 0.5| کمتر از این = «خوانش بی‌اثر»
export const QUANTUM_CORTEX_SCHEMA = 'fbt.quantum.cortex-read.v1';

/**
 * patch → خوانشِ سنسور با همان شکل cortexReader.
 * اگر patch معیوب باشد، `usable:false` با دلیل برمی‌گردد (بدون پرتاب).
 */
export function quantumCortexRead(patch) {
  try {
    validateQuantumPatch(patch);
  } catch (err) {
    return {
      schema: QUANTUM_CORTEX_SCHEMA,
      usable: false,
      directional: null,
      regime: null,
      discrimination: null,
      reason: `quantum read refused: ${err?.code || 'INVALID_PATCH'}`
    };
  }

  if (provFlag(patch)) {
    return { schema: QUANTUM_CORTEX_SCHEMA, usable: false, directional: null,
      regime: null, discrimination: null, probability: null,
      reason: 'approximate classical features are descriptive only; no quantum state was measured' };
  }
  const r = patch.readout;
  const p = r.pUpTrained ?? r.pUp;
  const edge = Math.abs(p - 0.5);
  const usable = r.action !== 'neutral' && edge >= QUANTUM_CORTEX_MIN_EDGE;
  const regime = r.entropyRenyi2Bits >= 1.0 ? 'entangled' : 'near-separable';

  return {
    schema: QUANTUM_CORTEX_SCHEMA,
    usable,
    directional: r.action,
    regime,
    discrimination: null,                    // اندازه‌گیری نشده → null، نه حدس
    reason: usable
      ? `quantum readout: ${(p * 100).toFixed(1)}% up (edge ${edge.toFixed(3)}), state ${regime}`
      : `quantum readout is descriptive only (edge ${edge.toFixed(3)} < ${QUANTUM_CORTEX_MIN_EDGE})`,
    probability: Number(p.toFixed(4)),
    entropyRenyi2Bits: Number(r.entropyRenyi2Bits.toFixed(4)),
    qubits: r.qubits ?? r.z.length,
    riskFlags: Array.isArray(patch.riskFlags) ? patch.riskFlags.slice(0, 6) : []
  };
}

/**
 * یک cortexReader آماده برای تزریق در `createCentralBrain`:
 *
 *     const brain = createCentralBrain({ cortexReader: createQuantumCortexReader({ loadPatch }) });
 *
 * `loadPatch` می‌تواند sync یا async باشد و باید آخرین patch را برگرداند
 * (مثلاً از فایل `quantum-patch.json` که CLI نوشته). نبودِ فایل = «سنسور
 * خوانشی ندارد» — نه خطا، نه عدد جعلی.
 */
export function createQuantumCortexReader({ loadPatch, log = () => {} } = {}) {
  return async function quantumCortexReader() {
    if (typeof loadPatch !== 'function') {
      return { ...quantumCortexRead(null), reason: 'no quantum patch source is attached' };
    }
    let patch = null;
    try {
      patch = await loadPatch();
    } catch (err) {
      log('quantum-reader-load-error', String(err?.message || err).slice(0, 160));
      return { ...quantumCortexRead(null), reason: 'quantum patch could not be loaded' };
    }
    if (!patch) return { ...quantumCortexRead(null), reason: 'no quantum patch available yet' };
    return quantumCortexRead(patch);
  };
}

/**
 * چند سنسور، یک نقطهٔ اتصال: به ترتیب مشورت می‌کند و اولین خوانشِ قابل‌استفاده
 * را برمی‌گرداند. همهٔ دلایل نگه داشته می‌شوند تا معلوم باشد چه چیزی دیده نشد.
 */
export function combineCortexReaders(readers = []) {
  const list = readers.filter((r) => typeof r === 'function');
  return async function combinedCortexReader(ctx = {}) {
    const reasons = [];
    for (const reader of list) {
      try {
        const read = await reader(ctx);
        if (read?.usable) return { ...read, consulted: reasons.length + 1, skipped: reasons };
        reasons.push(read?.reason || 'no read');
      } catch (err) {
        reasons.push(`reader failed: ${String(err?.message || err).slice(0, 80)}`);
      }
    }
    return { usable: false, directional: null, regime: null, discrimination: null, reason: reasons.join(' | ') || 'no readers', skipped: reasons };
  };
}
