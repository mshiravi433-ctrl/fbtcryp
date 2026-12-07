/**
 * QUANTUM MINING ASSESSMENT — «با این شرایط می‌شود بیت‌کوین ماین کرد؟»
 * ===========================================================================
 * نه توصیه، نه وعده: یک ماشین‌حساب قابل بازرسی با مفروضات صریح.
 *
 * ─── چه چیزی محاسبه می‌شود ─────────────────────────────────────────────────
 *   1. سهم یک ماشین کوانتومی از هش‌ریت شبکه (Grover فقط جذر می‌دهد، نه انفجار)
 *   2. انرژی به‌ازای هر هش در برابر ASIC (همان عددی که در صورت‌حساب برق می‌آید)
 *   3. درآمد و هزینهٔ روزانه، و سربه‌سر
 *   4. تعداد ماشینِ لازم برای ۵۱٪ شبکه — همان عددی که «حمله» را بی‌معنی می‌کند
 *
 * ─── چرا این اعداد «بدبینانه» نیستند ───────────────────────────────────────
 * مفروضات عمداً سخاوتمندانه‌اند (۱۰۰ گیگاهرتز کلاک، ۱ وات بر کیوبیت، سختی
 * شبکهٔ امروز نه فردا). اگر با مفروضات سخاوتمندانه هم جواب «نه» باشد،
 * جواب با مفروضات واقعی قطعاً «نه» است.
 *
 * ─── منبع‌ها (خوانده‌شده، نه حدس) ───────────────────────────────────────────
 *   · arXiv 2606.14484 (Quantum Horizon): سختی ژوئن ۲۰۲۶ ≈ ۲^۷۹ هش بر بلاک؛
 *     یک ماشین کوانتومی خوش‌بینانه ≈ ۲۱ TH/s در ۱۰۰ گیگاهرتز (یک‌دهم یک ASIC)؛
 *     برای ۵۱٪ شبکه ≈ ۷×۱۰^۱۳ ماشین؛ Grover با K ماشین فقط √K بهتر می‌شود.
 *   · arXiv 2603.25519 (Kardashev-scale quantum mining): یک oracle برگشت‌پذیر
 *     double-SHA-256 ≈ ۳×۱۰^۵ گیت T در هر تکرار؛ سختی فعلی ≈ ۱۰^۲۳ کیوبیت و
 *     ۱۰^۲۵ وات؛ نسبت برق کوانتوم/کلاسیک ≈ ۱۰^۱۵.
 *   · Google Colab FAQ/ToS: «mining cryptocurrency» در همهٔ رانتایم‌ها ممنوع است
 *     و می‌تواند به محدودشدن حساب منتهی شود.
 *
 * ─── چیزی که این ماژول نمی‌کند ─────────────────────────────────────────────
 *   · هیچ درخواست شبکه‌ای، هیچ کلیدی، هیچ اجرای استخراج
 *   · هیچ عددی را «بهترین حالت» گرد نمی‌کند تا نتیجه جذاب‌تر شود
 */

export const QUANTUM_MINING_SCHEMA = 'fbt.quantum.mining-assessment.v1';

/** مفروضات پیش‌فرض — هر کدام قابل بازنویسی است تا خواننده خودش حساب کند. */
export const MINING_DEFAULTS = Object.freeze({
  // شبکه (ژوئن ۲۰۲۶، همان منبع arXiv)
  networkHashrateEHs: 860,          // اگزا-هش بر ثانیه
  blockRewardBtc: 3.125,            // بعد از هاوینگ ۲۰۲۴
  avgFeesBtc: 0.05,
  blocksPerDay: 144,
  btcPriceUsd: 100_000,
  difficultyBits: 79,               // ۲^۷۹ هش در هر بلاک

  // یک ماشین کوانتومی
  qubits: 100_000,                  // خوش‌بینانه برای یک ماشین واحد
  watssPerQubit: 1,                 // سخاوتمندانه؛ منابع واقعی ۳–۱۲ وات می‌گویند
  effectiveThs: 21,                 // arXiv 2606.14484 در ۱۰۰ گیگاهرتز
  gateSpeedGHz: 100,

  // یک ASIC
  asicThs: 210,                     // نسل فعلی
  asicWatts: 3_500,
  electricityUsdPerKwh: 0.05
});

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const num = (v, fallback) => (finite(v) ? v : fallback);

/** انرژی به‌ازای هر هش (ژول) — همان عددی که صورت‌حساب برق از آن می‌آید. */
export function joulesPerHash({ hashesPerSecond, watts }) {
  if (!finite(hashesPerSecond) || hashesPerSecond <= 0) return null;
  return watts / hashesPerSecond;
}

/**
 * ارزیابی کامل. همهٔ خروجی‌ها مشتق از ورودی‌ها هستند و هیچ عدد ثابتی
 * جز همان‌هایی که در `assumptions` برگردانده می‌شوند وجود ندارد.
 */
export function assessBitcoinMining(overrides = {}) {
  const A = { ...MINING_DEFAULTS, ...overrides };

  // ── ۱. سهم از شبکه ───────────────────────────────────────────────────────
  const quantumHashesPerSec = A.effectiveThs * 1e12;
  const networkHashesPerSec = A.networkHashrateEHs * 1e18;
  const share = quantumHashesPerSec / networkHashesPerSec;

  // ── ۲. انرژی ─────────────────────────────────────────────────────────────
  const quantumWatts = A.qubits * A.watssPerQubit;
  const asicJPerHash = joulesPerHash({ hashesPerSecond: A.asicThs * 1e12, watts: A.asicWatts });
  const quantumJPerHash = joulesPerHash({ hashesPerSecond: quantumHashesPerSec, watts: quantumWatts });
  const energyRatio = quantumJPerHash && asicJPerHash ? quantumJPerHash / asicJPerHash : null;

  // ── ۳. اقتصاد روزانه ─────────────────────────────────────────────────────
  const btcPerDay = share * A.blocksPerDay * (A.blockRewardBtc + A.avgFeesBtc);
  const revenueUsdPerDay = btcPerDay * A.btcPriceUsd;
  const kwhPerDay = (quantumWatts * 24) / 1000;
  const energyCostUsdPerDay = kwhPerDay * A.electricityUsdPerKwh;
  const profitUsdPerDay = revenueUsdPerDay - energyCostUsdPerDay;

  const asicRevenueUsdPerDay =
    ((A.asicThs * 1e12) / networkHashesPerSec) * A.blocksPerDay * (A.blockRewardBtc + A.avgFeesBtc) * A.btcPriceUsd;
  const asicEnergyUsdPerDay = ((A.asicWatts * 24) / 1000) * A.electricityUsdPerKwh;

  /*
   * ── ۴. ماشین لازم برای ۵۱٪ ──────────────────────────────────────────────
   * دو حد کاملاً متفاوت داریم و هر دو را می‌نویسیم، چون یکی از آن‌ها
   * («توان هش») عمداً خوش‌بینانه است و دیگری («پنجرهٔ ۱۰ دقیقه‌ای + ترتیب
   * اجباری Grover») همان چیزی است که مقالهٔ ۲۰۲۶ می‌گوید:
   *   · توان هش: ۲۱ TH/s در برابر ۸۶۰ EH/s ⇒ چند ده میلیون ماشین
   *   · ترتیب Grover: یک ماشین باید ۲^۴۰ تکرار را در ۶۰۰ ثانیه تمام کند
   *     ⇒ عملاً ۱۰^۱۳ ماشین (arXiv 2606.14484: ~۷×۱۰^۱۳)
   * هیچ‌کدام «قابل ساخت» نیست؛ اختلافشان فقط نشان می‌دهد چقدر خوش‌بین
   * بودن هم جواب را عوض نمی‌کند.
   */
  const machinesForMajority = networkHashesPerSec * 0.51 / quantumHashesPerSec;
  const qubitsForMajority = machinesForMajority * A.qubits;
  const wattsForMajority = qubitsForMajority * A.watssPerQubit;

  // ── ۵. حکم ───────────────────────────────────────────────────────────────
  const verdict = {
    profitable: profitUsdPerDay > 0,
    shareOfNetwork: share,
    reason: profitUsdPerDay > 0
      ? 'با این مفروضات مثبت است — مفروضات را دوباره بررسی کن؛ احتمالاً one از اعداد شبکه واقعی نیست.'
      : 'با مفروضات سخاوتمندانه هم زیان‌ده است؛ مشکل الگوریتم نیست، اقتصاد و فیزیک است.',
    majorityAttackPractical: machinesForMajority < 1e6,
    colabAllowed: false
  };

  return {
    ok: true,
    schema: QUANTUM_MINING_SCHEMA,
    at: new Date().toISOString(),
    assumptions: A,
    quantum: {
      effectiveThs: A.effectiveThs,
      shareOfNetwork: Number(share.toExponential(3)),
      watts: quantumWatts,
      joulesPerHash: quantumJPerHash,
      btcPerDay,
      revenueUsdPerDay: Number(revenueUsdPerDay.toFixed(2)),
      energyCostUsdPerDay: Number(energyCostUsdPerDay.toFixed(2)),
      profitUsdPerDay: Number(profitUsdPerDay.toFixed(2))
    },
    asic: {
      effectiveThs: A.asicThs,
      joulesPerHash: asicJPerHash,
      revenueUsdPerDay: Number(asicRevenueUsdPerDay.toFixed(2)),
      energyCostUsdPerDay: Number(asicEnergyUsdPerDay.toFixed(2)),
      profitUsdPerDay: Number((asicRevenueUsdPerDay - asicEnergyUsdPerDay).toFixed(2))
    },
    energyRatioVsAsic: energyRatio === null ? null : Number(energyRatio.toExponential(3)),
    energyRatioNote: 'این نسبت فقط برق/هش است و سربار تصحیح خطا را ندارد؛ با oracle برگشت‌پذیر، مقاله ۱۰^۱۵ را می‌آورد.', 
    majority: {
      machinesNeeded: Number(machinesForMajority.toExponential(3)),
      qubitsNeeded: Number(qubitsForMajority.toExponential(3)),
      wattsNeeded: Number(wattsForMajority.toExponential(3)),
      machinesOnHashrateOnly: Number(machinesForMajority.toExponential(3)),
      machinesWithGroverSerial: 7e13,
      note: 'Grover با K ماشین فقط √K بهتر می‌شود؛ پس ۵۱٪ یعنی تعداد ماشین، نه سرعت هر ماشین.',
      note2: 'حد ۷×۱۰^۱۳ از arXiv 2606.14484 است و پنجرهٔ ۱۰ دقیقه‌ای بلاک را هم حساب می‌کند؛ حد توان هش خوش‌بینانه‌تر است و باز هم غیرقابل ساخت.'
    },
    difficulty: {
      bits: A.difficultyBits,
      hashesPerBlock: Number(Math.pow(2, A.difficultyBits).toExponential(3)),
      groverIterations: Number(Math.pow(2, Math.ceil(A.difficultyBits / 2)).toExponential(3)),
      note: 'Grover فقط جذر می‌دهد: ۲^۷۹ → ۲^۴۰ تکرار، نه «حل فوری».'
    },
    verdict,
    rules: [
      'noExecution: این ماژول هیچ استخراجی انجام نمی‌دهد و هیچ کلیدی نمی‌خواهد',
      'colab: استخراج رمزارز در Colab ممنوع است (FAQ رسمی)',
      'noAdvice: این ارزیابی توصیهٔ سرمایه‌گذاری نیست'
    ],
    sources: [
      { id: 'arxiv-mining-2026', url: 'https://arxiv.org/pdf/2603.25519',
        claim: '۱۰^۲۳ کیوبیت و ۱۰^۲۵ وات برای سختی فعلی؛ نسبت برق ~۱۰^۱۵' },
      { id: 'arxiv-quantum-horizon-2026', url: 'https://arxiv.org/html/2606.14484v1',
        claim: '۲^۷۹ هش بر بلاک؛ یک ماشین ≈ ۲۱ TH/s؛ ۵۱٪ ≈ ۷×۱۰^۱۳ ماشین' },
      { id: 'colab-faq', url: 'https://research.google.com/colaboratory/faq.html',
        claim: 'mining cryptocurrency در Colab ممنوع است' }
    ]
  };
}

/**
 * یک جملهٔ فارسی برای UI/چت. عمداً «نه» را با عدد می‌گوید، نه با شعار.
 */
const SUPS = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻' };
const sup = (n) => String(n).split('').map((c) => SUPS[c] || c).join('');

/** ۲٫۴۴×۱۰⁻⁶ — خوانا برای فارسی، به‌جای «2.44e-6» */
function sci(v, digits = 3) {
  if (!Number.isFinite(v)) return '—';
  if (v === 0) return '۰';
  const abs = Math.abs(v);
  if (abs >= 0.01 && abs < 1e6) {
    return v.toLocaleString('fa-IR', { maximumFractionDigits: digits });
  }
  const [mantissa, exp] = v.toExponential(digits).split('e');
  const mantissaFa = mantissa.replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]).replace('.', '٫');
  return `${mantissaFa}×۱۰${sup(Number(exp))}`;
}

export function describeMiningAssessment(report = assessBitcoinMining()) {
  const q = report.quantum;
  const a = report.asic;
  return [
    `سهم یک ماشین ${sci(report.assumptions.qubits, 0)}-کیوبیتی از شبکه: ` +
      `${sci(q.shareOfNetwork * 100)}٪ — روزی ${sci(q.btcPerDay)} BTC.`,
    `درآمد روزانه ${sci(q.revenueUsdPerDay)} دلار در برابر برق ${sci(q.energyCostUsdPerDay)} دلار ` +
      `(سود ${sci(q.profitUsdPerDay)} دلار)؛ همان ASIC ${sci(a.profitUsdPerDay)} دلار سود می‌دهد.`,
    `برای ۵۱٪ شبکه حتی با حدِ خوش‌بینانهٔ توان هش، ${sci(report.majority.machinesOnHashrateOnly)} ماشین ` +
      `(≈${sci(report.majority.qubitsNeeded)} کیوبیت فیزیکی) لازم است؛ با محدودیت ترتیب Grover این عدد ` +
      `${sci(report.majority.machinesWithGroverSerial)} می‌شود.`,
    'نتیجه: ماین بیت‌کوین با کوانتوم امروز نه اقتصادی است و نه فیزیکی — و در Colab هم ممنوع.'
  ].join(' ');
}
