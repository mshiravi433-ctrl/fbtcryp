/**
 * MINING FRONTIER — «از بین ۵ ارز مهم، کدام با CPU ممکن است؟»
 * ===========================================================================
 * این ماژول یک جدول تصمیم است، نه تبلیغ. برای هر دارایی سه چیز را حساب
 * می‌کند و همه‌جا یک فرمول دارد:
 *
 *     سهم از شبکه = هش‌ریت شما ÷ هش‌ریت شبکه
 *     درآمد روزانه = سهم × انتشار روزانه
 *     سود روزانه  = درآمد − (وات × ۲۴ ÷ ۱۰۰۰ × قیمت برق)
 *
 * ─── نتیجه‌ای که این جدول می‌دهد (و چرا) ───────────────────────────────────
 * از پنج دارایی مهم، تنها **مونرو (XMR)** الگوریتمش (RandomX) عمداً طوری
 * طراحی شده که CPU رقابتی بماند. بقیه ASIC-only هستند و یک CPU در آن‌ها
 * سهمی در حد ۱۰⁻¹¹ دارد؛ یعنی حتی اگر صد سال روشن بماند، یک بلاک هم
 * نمی‌بیند.
 *
 * ─── اعداد از کجا ──────────────────────────────────────────────────────────
 * همه در `ASSUMPTIONS` با منبع آمده‌اند (نوامبر ۲۰۲۶). اگر قیمت یا هش‌ریت
 * شبکه عوض شد، همان‌جا را عوض کن؛ هیچ عددی در بدنهٔ کد هاردکد نشده.
 *
 * ─── چه چیزی *نیست* ────────────────────────────────────────────────────────
 *   · توصیهٔ سرمایه‌گذاری نیست
 *   · این ماژول ماین نمی‌کند، پول جابه‌جا نمی‌کند، کلید نمی‌خواهد
 *   · هیچ‌جا نمی‌گوید «روی Vercel/Colab ماین کن» — هر دو ممنوع/بی‌فایده‌اند
 */

export const FRONTIER_SCHEMA = 'fbt.mining.frontier.v1';

/**
 * مفروضات. منبع هر ردیف در `SOURCES` آمده است.
 * `cpuHashrate` عمداً محافظه‌کارانه است: یک دسکتاپ متوسط، نه ۹۹۵۰X.
 */
export const ASSUMPTIONS = Object.freeze({
  electricityUsdPerKwh: 0.10,
  cpuWatts: 120,
  hoursPerDay: 24,

  assets: [
    {
      symbol: 'BTC',
      name: 'Bitcoin',
      algorithm: 'SHA-256d',
      consensus: 'proof-of-work',
      networkHashrate: 860e18,          // ۸۶۰ EH/s
      blockReward: 3.125,
      blockTimeSeconds: 600,
      priceUsd: 100_000,
      cpuHashrate: 30e6,                // CPU با SHA-NI ~۳۰ MH/s
      gpuHashrate: 900e6,
      asicHashrate: 210e12,
      cpuCompetitive: false,
      note: 'ASIC-only از ۲۰۱۳؛ CPU سهمی در حد ۱۰⁻¹۲ دارد.'
    },
    {
      symbol: 'XMR',
      name: 'Monero',
      algorithm: 'RandomX',
      consensus: 'proof-of-work',
      networkHashrate: 6.0e9,           // ~۶ GH/s (نوامبر ۲۰۲۶)
      blockReward: 0.6,                 // tail emission؛ هیچ هاوینگی ندارد
      blockTimeSeconds: 120,
      /* قیمت ۲۰۲۶-۱۲-۰۶ (میانگین Coinbase/CMC) — عمداً محافظه‌کارانه،
         نه سقف تاریخی. با هر تغییر بازار باید به‌روز شود. */
      priceUsd: 265,
      priceCheckedAt: '2026-12-06',
      cpuHashrate: 8_000,               // دسکتاپ متوسط ۸ kH/s
      gpuHashrate: 12_000,              // GPU روی RandomX معمولاً بهتر نیست
      asicHashrate: 1_000_000,
      cpuCompetitive: true,
      note: 'RandomX عمداً CPU-محور است؛ تنها موردی که CPU رقابتی است.'
    },
    {
      symbol: 'LTC',
      name: 'Litecoin (+DOGE merge-mined)',
      algorithm: 'scrypt',
      consensus: 'proof-of-work',
      networkHashrate: 2.64e15,         // ۲٫۶۴ PH/s
      blockReward: 6.25,
      blockTimeSeconds: 150,
      priceUsd: 50,
      cpuHashrate: 3e6,                 // CPU روی scrypt ~۳ MH/s
      gpuHashrate: 700e6,
      asicHashrate: 17e9,
      cpuCompetitive: false,
      note: 'Scrypt ASIC (L9) با ۱۷ GH/s؛ CPU هزاران برابر عقب‌تر.'
    },
    {
      symbol: 'DOGE',
      name: 'Dogecoin (merge-mined با LTC)',
      algorithm: 'scrypt (AuxPoW)',
      consensus: 'proof-of-work',
      networkHashrate: 2.9e15,
      blockReward: 10_000,
      blockTimeSeconds: 60,
      priceUsd: 0.066,
      cpuHashrate: 3e6,
      gpuHashrate: 700e6,
      asicHashrate: 17e9,
      cpuCompetitive: false,
      note: 'با LTC هم‌زمان ماین می‌شود؛ همان ASIC لازم است.'
    },
    {
      symbol: 'KAS',
      name: 'Kaspa',
      algorithm: 'kHeavyHash',
      consensus: 'proof-of-work',
      networkHashrate: 327e15,          // ۳۲۷ PH/s
      blockReward: 1.94,
      blockTimeSeconds: 0.1,            // ~۱۰ بلاک در ثانیه
      priceUsd: 0.029,
      cpuHashrate: 1.5e6,
      gpuHashrate: 900e6,
      asicHashrate: 20e12,
      cpuCompetitive: false,
      note: 'زمانی GPU-friendly بود؛ امروز kHeavyHash ASIC فقط.'
    }
  ],

  /* اتریوم جدا می‌آید: PoS است، پس «هش‌ریت» مفهومی ندارد. */
  ethereum: {
    symbol: 'ETH',
    consensus: 'proof-of-stake',
    mineableByHash: false,
    note: 'از ۲۰۲۲/۰۹/۱۵ هیچ هشی پاداش ETH نمی‌دهد؛ ماینینگ با CPU/GPU/کوانتوم وجود ندارد.'
  }
});

export const SOURCES = Object.freeze([
  { id: 'xmr-profit-2026', url: 'https://blog.monerica.com/articles/monero-mining-profitability',
    claim: 'XMR ~$496، شبکه ~۶٫۹ GH/s، tail emission 0.6 XMR/۲ دقیقه، سود ~$0.5–1/روز برای CPU نو' },
  { id: 'xmr-hashrates-2026', url: 'https://www.ypool.net/how-to-mine-monero/',
    claim: 'RandomX: 7950X ≈ 27 kH/s، 5600X ≈ 9 kH/s؛ شبکه ~۶ GH/s' },
  { id: 'ltc-doge-2026', url: 'https://cryptoticker.io/en/dogecoin-mining-merged-mining-litecoin-profit/',
    claim: 'LTC 2.5–2.6 PH/s، DOGE 2.5–2.9 PH/s، L9 = 16 GH/s؛ CPU در حد مگاهش' },
  { id: 'kas-2026', url: 'https://tokenmetrics.com/blog/the-best-cryptocurrencies-to-mine-in-2026-a-comprehensive-guide/',
    claim: 'KAS 327 PH/s، kHeavyHash ASIC-only' },
  { id: 'btc-2026', url: 'https://arxiv.org/html/2606.14484v1',
    claim: 'BTC ~۸۶۰ EH/s، سختی ۲^۷۹ هش بر بلاک' }
]);

const ONE_DAY_S = 86400;

/** رده‌های CPU برای سناریو (RandomX). */
export const XMR_CPU_TIERS = Object.freeze([
  { cpu: 'دسکتاپ متوسط (۶ هسته)', hashrate: 8_000, watts: 120 },
  { cpu: 'Ryzen 9 7950X', hashrate: 27_000, watts: 170 },
  { cpu: 'Ryzen 9 9950X', hashrate: 28_400, watts: 170 }
]);

/** هستهٔ محاسبه: هیچ عددی جز ورودی‌ها در آن نیست. */
export function evaluateAsset(asset, { electricityUsdPerKwh, cpuWatts, cpuHashrate, priceUsd } = {}) {
  const watts = cpuWatts ?? ASSUMPTIONS.cpuWatts;
  const rate = electricityUsdPerKwh ?? ASSUMPTIONS.electricityUsdPerKwh;
  const ownHash = cpuHashrate ?? asset.cpuHashrate;
  const price = priceUsd ?? asset.priceUsd;

  const blocksPerDay = ONE_DAY_S / asset.blockTimeSeconds;
  const emissionPerDay = blocksPerDay * asset.blockReward;

  const share = ownHash / asset.networkHashrate;
  const coinsPerDay = share * emissionPerDay;
  const revenueUsdPerDay = coinsPerDay * price;
  const kwhPerDay = (watts * ONE_DAY_S) / 3_600_000;
  const energyUsdPerDay = kwhPerDay * rate;
  const profitUsdPerDay = revenueUsdPerDay - energyUsdPerDay;

  /* «در یک ساعت چقدر؟» — همان نرخ روزانه تقسیم بر ۲۴، ولی جدا نوشته
     می‌شود تا در خروجی و تست، نرخ ساعتی قابل استناد باشد. */
  const hoursPerDay = ONE_DAY_S / 3600;
  const coinsPerHour = coinsPerDay / hoursPerDay;
  const revenueUsdPerHour = revenueUsdPerDay / hoursPerDay;
  const energyUsdPerHour = energyUsdPerDay / hoursPerDay;
  const profitUsdPerHour = profitUsdPerDay / hoursPerDay;

  /* روزهای انتظار برای یک بلاک سولو — با همین سهم از شبکه */
  const myBlocksPerDay = share * blocksPerDay;
  const daysToBlock = myBlocksPerDay > 0 ? 1 / myBlocksPerDay : null;

  return {
    symbol: asset.symbol,
    name: asset.name,
    algorithm: asset.algorithm,
    consensus: asset.consensus,
    shareOfNetwork: Number(share.toExponential(3)),
    emissionPerDay: Number(emissionPerDay.toFixed(4)),
    blocksPerDay: Number(blocksPerDay.toFixed(4)),
    coinsPerDay,
    coinsPerHour,
    revenueUsdPerHour,
    energyUsdPerHour,
    profitUsdPerHour,
    priceUsd: price,
    revenueUsdPerDay: Number(revenueUsdPerDay.toFixed(6)),
    energyUsdPerDay: Number(energyUsdPerDay.toFixed(2)),
    profitUsdPerDay: Number(profitUsdPerDay.toFixed(6)),
    profitable: profitUsdPerDay > 0,
    /* عدد یا null — قالب‌بندی کار نمایش است، نه محاسبه */
    daysToSoloBlock: daysToBlock === null ? null : daysToBlock,
    cpuHashrateUsed: ownHash,
    cpuWattsUsed: watts,
    cpuCompetitive: asset.cpuCompetitive === true,
    breakEvenElectricityUsdPerKwh: Number(((revenueUsdPerDay / kwhPerDay) || 0).toFixed(4)),
    note: asset.note
  };
}

/**
 * جدول کامل + حکم. عمداً مرتب‌شده بر اساس «شانس واقعی CPU»، نه قیمت.
 */
export function miningFrontier(overrides = {}) {
  const assumptions = { ...ASSUMPTIONS, priceOverrides: overrides.prices || {}, ...overrides };
  const priceOverrides = assumptions.prices || {};
  const rows = assumptions.assets.map((a) => evaluateAsset(a, {
    electricityUsdPerKwh: assumptions.electricityUsdPerKwh,
    cpuWatts: assumptions.cpuWatts,
    priceUsd: priceOverrides[a.symbol]
  }));

  const cpuViable = rows.filter((r) => r.cpuCompetitive && r.revenueUsdPerDay > 0);
  const winner = rows
    .filter((r) => r.cpuCompetitive)
    .sort((a, b) => (b.shareOfNetwork - a.shareOfNetwork))[0] || null;

  /* «چقدر بهتر از بهترین رقیب غیر-CPU؟» — عددی که تصمیم را توضیح می‌دهد. */
  const nonCpu = rows.filter((r) => !r.cpuCompetitive).sort((a, b) => b.shareOfNetwork - a.shareOfNetwork);
  const advantageOverNext = winner && nonCpu.length && nonCpu[0].shareOfNetwork > 0
    ? Number((winner.shareOfNetwork / nonCpu[0].shareOfNetwork).toExponential(2))
    : null;

  return {
    ok: true,
    schema: FRONTIER_SCHEMA,
    at: new Date().toISOString(),
    assumptions: {
      electricityUsdPerKwh: assumptions.electricityUsdPerKwh,
      cpuWatts: assumptions.cpuWatts,
      prices: Object.fromEntries(rows.map((r) => [r.symbol, r.priceUsd])),
      priceCheckedAt: assumptions.assets.find((a) => a.symbol === 'XMR')?.priceCheckedAt || null,
      cpuHashrateNote: 'هر دارایی CPU hashrate خودش را دارد؛ RandomX در مونرو هزاران برابر کارآمدتر از SHA-256d است.'
    },
    rows,
    ethereum: assumptions.ethereum,
    verdict: {
      cpuWinner: winner?.symbol || null,
      cpuViableSymbols: cpuViable.map((r) => r.symbol),
      cpuAdvantageVsNextBest: advantageOverNext,
      bestNonCpuSymbol: nonCpu[0]?.symbol || null,
      reason: winner
        ? `${winner.symbol} تنها دارایی است که الگوریتمش CPU را رقابتی نگه می‌دارد؛ بقیه ASIC-only هستند.`
        : 'هیچ دارایی‌ای با CPU رقابتی نیست.',
      honestCaveats: [
        'درآمد مونرو با یک CPU معمولاً زیر ~۱ دلار در روز است و به قیمت برق وابسته است.',
        'ماینینگ روی Vercel/Colab ممنوع یا بی‌فایده است؛ محل درست، سخت‌افزار خودت است.',
        'این جدول توصیهٔ سرمایه‌گذاری نیست؛ عددها با تغییر شبکه/قیمت عوض می‌شوند.'
      ]
    },
    /*
     * سه ردهٔ CPU: محافظه‌کارانه (دسکتاپ متوسط)، خوب (7950X) و بهترین (9950X).
     * اعداد RandomX از منبع `xmr-hashrates-2026` آمده‌اند. فقط مونرو سناریو
     * دارد — برای بقیه هر CPUای همان «صفر» است.
     */
    scenarios: XMR_CPU_TIERS.map((tier) => {
      const xmr = assumptions.assets.find((a) => a.symbol === 'XMR');
      const row = evaluateAsset(xmr, {
        electricityUsdPerKwh: assumptions.electricityUsdPerKwh,
        cpuWatts: tier.watts,
        cpuHashrate: tier.hashrate,
        priceUsd: priceOverrides.XMR
      });
      return {
        cpu: tier.cpu,
        hashrate: tier.hashrate,
        watts: tier.watts,
        xmrPerDay: Number(row.coinsPerDay.toFixed(6)),
        xmrPerHour: row.coinsPerHour,
        revenueUsdPerHour: row.revenueUsdPerHour,
        profitUsdPerHour: row.profitUsdPerHour,
        revenueUsdPerDay: Number(row.revenueUsdPerDay.toFixed(3)),
        energyUsdPerDay: row.energyUsdPerDay,
        profitUsdPerDay: Number(row.profitUsdPerDay.toFixed(3)),
        breakEvenElectricityUsdPerKwh: row.breakEvenElectricityUsdPerKwh,
        daysToSoloBlock: row.daysToSoloBlock
      };
    }),
    sources: SOURCES,
    laws: { canExecute: false, canSign: false, canMoveFunds: false, noAdvice: true }
  };
}

/** آستانهٔ سربه‌سر: با این قیمت برق، سود صفر می‌شود. */
export function breakEvenElectricity(assetSymbol, overrides = {}) {
  const asset = ASSUMPTIONS.assets.find((a) => a.symbol === assetSymbol);
  if (!asset) return null;
  const row = evaluateAsset(asset, overrides);
  return row.breakEvenElectricityUsdPerKwh;
}

/** یک جملهٔ فارسی برای UI/چت: «کدام یکی؟» */
const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
const SUP = { '-': '⁻', 0: '⁰', 1: '۱', 2: '۲', 3: '۳', 4: '۴', 5: '۵', 6: '۶', 7: '۷', 8: '۸', 9: '۹' };

/** رقم فارسی، بدون نماد علمی لاتین (e+ / e- در متن فارسی ممنوع است). */
export function faNumber(n, digits = 2) {
  if (!Number.isFinite(n)) return '—';
  if (n === 0) return '۰';
  const abs = Math.abs(n);
  if (abs >= 0.01 && abs < 1e7) {
    return n.toLocaleString('fa-IR', { maximumFractionDigits: digits });
  }
  if (abs >= 1e-4) {
    /* بین ۰٫۰۱ و ۰٫۰۰۰۱ — نمایش اعشاری با ۵ رقم، خوانا‌تر از نماد علمی */
    return n.toLocaleString('fa-IR', { maximumFractionDigits: 5 });
  }
  const exp = Math.floor(Math.log10(abs));
  const mant = n / 10 ** exp;
  const mantStr = mant.toLocaleString('fa-IR', { maximumFractionDigits: 2 });
  const expStr = String(exp).split('').map((c) => SUP[c] ?? c).join('');
  return `${mantStr}×۱۰${expStr}`;
}

/** دلار با رقمی که برای مبلغ‌های کوچک هم معنی داشته باشد (سنت، هزارم سنت). */
export function faUsd(n) {
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  /* کمتر از یک‌میلیونیم دلار = صفر. چاپ «۲٫۳×۱۰⁻¹⁸ دلار» فقط خطای ممیز
     شناور را به‌نمایش می‌گذارد و کاربر را گمراه می‌کند. */
  if (abs < 1e-6) return '۰';
  const digits = abs >= 100 ? 0 : abs >= 1 ? 2 : abs >= 0.01 ? 4 : 6;
  return faNumber(n, digits);
}

/** نمایش «چند وقت تا یک بلاک سولو» — بدون عدد علمی لاتین. */
export function faDuration(days) {
  if (days === null || !Number.isFinite(days)) return '—';
  if (days > 36500) return 'عملاً هرگز';
  if (days >= 365) return `${faNumber(days / 365, 1)} سال`;
  if (days >= 1) return `${faNumber(days, 0)} روز`;
  return `${faNumber(days * 24, 1)} ساعت`;
}

export function describeFrontier(report = miningFrontier()) {
  const w = report.rows.find((r) => r.symbol === report.verdict.cpuWinner);
  const others = report.rows.filter((r) => !r.cpuCompetitive);
  if (!w) return 'هیچ‌کدام از این ارزها با CPU معنی ندارند.';
  const profit = w.profitUsdPerDay;
  const verdictWord = profit > 0.01 ? 'سربه‌سر با برق، کمی مثبت' : profit >= -0.01 ? 'دقیقاً سربه‌سر با برق' : 'زیر خط برق';
  return [
    `از بین ${faNumber(report.rows.length, 0)} ارز، فقط ${w.name} (${w.symbol}) با CPU واقعاً ماین می‌شود:`,
    `سهم شبکه ${faNumber(w.shareOfNetwork, 2)}، در ساعت ${faNumber(w.coinsPerHour, 8)} سکه ≈ ` +
      `${faUsd(w.revenueUsdPerHour)} دلار، و در روز ${faUsd(w.revenueUsdPerDay)} دلار درآمد ناخالص.`,
    `برق همان ساعت ${faUsd(w.energyUsdPerHour)} دلار ⇒ سود خالص ساعتی ${faUsd(w.profitUsdPerHour)} دلار (${verdictWord}).`,
    `سربه‌سر با برق ${faNumber(w.breakEvenElectricityUsdPerKwh, 3)} دلار بر کیلووات‌ساعت.`,
    `بقیه (${others.map((o) => o.symbol).join('، ')}) ASIC-only هستند؛ CPU در آن‌ها سهمی در حد ۱۰⁻¹¹ یا کمتر دارد.`,
    'و بیت‌کوین همان جواب قبلی است: نه — با CPU حتی یک ساتوشی در عمر ما نمی‌رسد.',
    'این محاسبه فقط روی سخت‌افزار خودت معنی دارد؛ روی سرور ابری/Vercel نه CPU آزاد است و نه اجازهٔ اجرای دائمی.'
  ].join(' ');
}
