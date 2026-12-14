/**
 * MINING FRONTIER — «بین ۵ ارز، کدام با CPU می‌شود؟»
 * ===========================================================================
 * این تست‌ها یک چیز را تضمین می‌کنند: عددی که به کاربر نشان می‌دهیم از
 * فرمول در می‌آید، نه از حدس. اگر روزی کسی «سود» را دستی بالا ببرد یا
 * مونرو را از فهرست CPU بیرون بیندازد، باید اینجا قرمز شود.
 *
 * همهٔ تست‌ها stdlib-only هستند (این ریپو node_modules ندارد).
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  ASSUMPTIONS,
  FRONTIER_SCHEMA,
  XMR_CPU_TIERS,
  breakEvenElectricity,
  describeFrontier,
  evaluateAsset,
  faDuration,
  faNumber,
  faUsd,
  miningFrontier
} from '../server/miningFrontier.js';
import { analysePayoutAddress, decodeMoneroAddress } from '../server/miningPayoutGuard.js';

/* آدرس واقعی از README رسمی مونرو — تست با آدرس ساختگی، ادعای checksum را
   بی‌معنی می‌کند. */
const MONERO_README_ADDRESS =
  '44AFFq5kSiGBoZ4NMDwYtN18obc8AemS33DBLWs3H7otXft3XjrpDtQGv7SqSsaBYBb98uNbr2VBBEt7f2wfn3RVGQBEP3A';

const row = (report, symbol) => report.rows.find((r) => r.symbol === symbol);

describe('miningFrontier — ترکیب و برنده', () => {
  it('پنج دارایی PoW را دارد و اتریوم را جدا نگه می‌دارد', () => {
    const report = miningFrontier();
    assert.equal(report.schema, FRONTIER_SCHEMA);
    assert.deepEqual(report.rows.map((r) => r.symbol), ['BTC', 'XMR', 'LTC', 'DOGE', 'KAS']);
    assert.ok(report.rows.every((r) => r.consensus === 'proof-of-work'));
    /* ETH هرگز نباید به‌عنوان دارایی قابل‌ماین برگردد */
    assert.ok(!report.rows.some((r) => r.symbol === 'ETH'));
    assert.equal(report.ethereum.symbol, 'ETH');
    assert.equal(report.ethereum.consensus, 'proof-of-stake');
  });

  it('تنها برندهٔ CPU مونرو است', () => {
    const report = miningFrontier();
    assert.equal(report.verdict.cpuWinner, 'XMR');
    assert.deepEqual(report.verdict.cpuViableSymbols, ['XMR']);
    assert.equal(report.verdict.bestNonCpuSymbol, 'LTC');
    assert.ok(report.verdict.cpuAdvantageVsNextBest > 100);
    assert.equal(row(report, 'XMR').cpuCompetitive, true);
    for (const symbol of ['BTC', 'LTC', 'DOGE', 'KAS']) {
      assert.equal(row(report, symbol).cpuCompetitive, false, symbol);
    }
  });

  it('سهم شبکهٔ مونرو شش مرتبه بزرگی از بقیه بیشتر است', () => {
    const report = miningFrontier();
    const xmr = row(report, 'XMR').shareOfNetwork;
    for (const symbol of ['BTC', 'LTC', 'DOGE', 'KAS']) {
      assert.ok(xmr / row(report, symbol).shareOfNetwork > 1e3, symbol);
    }
  });

  it('هیچ عددی خارج از ASSUMPTIONS ساخته نمی‌شود (امولاسیون دستی)', () => {
    const report = miningFrontier();
    for (const r of report.rows) {
      const asset = ASSUMPTIONS.assets.find((a) => a.symbol === r.symbol);
      const blocksPerDay = 86400 / asset.blockTimeSeconds;
      const expectedShare = asset.cpuHashrate / asset.networkHashrate;
      assert.ok(Math.abs(r.shareOfNetwork - expectedShare) / expectedShare < 1e-3);
      const expectedCoins = expectedShare * blocksPerDay * asset.blockReward;
      assert.ok(Math.abs(r.coinsPerDay - expectedCoins) / expectedCoins < 1e-6);
      assert.ok(Math.abs(r.revenueUsdPerDay - expectedCoins * asset.priceUsd) < 1e-4);
    }
  });
});

describe('miningFrontier — اقتصاد و برق', () => {
  it('با برق گران‌تر، سود همه پایین می‌آید و هرگز وارونه نمی‌شود', () => {
    const cheap = miningFrontier({ electricityUsdPerKwh: 0.05 });
    const dear = miningFrontier({ electricityUsdPerKwh: 0.40 });
    for (const symbol of ['BTC', 'XMR', 'LTC', 'DOGE', 'KAS']) {
      assert.ok(row(dear, symbol).profitUsdPerDay < row(cheap, symbol).profitUsdPerDay, symbol);
      assert.equal(row(dear, symbol).energyUsdPerDay, 1.15); // ۲٫۸۸ kWh × ۰٫۴ دلار
    }
  });

  it('هزینهٔ برق مستقل از دارایی است (همان CPU، همان وات)', () => {
    const report = miningFrontier();
    const energies = new Set(report.rows.map((r) => r.energyUsdPerDay));
    assert.equal(energies.size, 1);
  });

  it('breakEvenElectricity دقیقاً همان نقطهٔ صفرِ سود است', () => {
    const be = breakEvenElectricity('XMR');
    assert.ok(be > 0);
    const atBe = miningFrontier({ electricityUsdPerKwh: be });
    assert.ok(Math.abs(row(atBe, 'XMR').profitUsdPerDay) < 1e-6);
    const above = miningFrontier({ electricityUsdPerKwh: be * 1.1 });
    assert.ok(row(above, 'XMR').profitUsdPerDay < 0);
    /* ۲ برابرِ سربه‌سر ⇒ ضرر دقیقاً به اندازهٔ درآمد (چون برق دو برابرِ درآمد است) */
    const double = miningFrontier({ electricityUsdPerKwh: be * 2 });
    const d = row(double, 'XMR');
    assert.ok(Math.abs(d.profitUsdPerDay + d.revenueUsdPerDay) < 1e-2);
    assert.ok(Math.abs(d.energyUsdPerDay - 2 * d.revenueUsdPerDay) < 1e-2);
  });

  it('دارایی ناموجود → null، نه استثنا', () => {
    assert.equal(breakEvenElectricity('DOGE2'), null);
  });

  it('سود BTC با CPU همیشه منفی است، هر چقدر برق ارزان', () => {
    const free = miningFrontier({ electricityUsdPerKwh: 0 });
    assert.ok(row(free, 'BTC').revenueUsdPerDay < 0.01);
    assert.equal(row(miningFrontier(), 'BTC').profitable, false);
  });
});

describe('miningFrontier — سناریوهای CPU', () => {
  it('سه سناریو دارد و همه برای مونرو هستند', () => {
    const report = miningFrontier();
    assert.equal(report.scenarios.length, XMR_CPU_TIERS.length);
    for (const s of report.scenarios) {
      assert.ok(s.xmrPerDay > 0);
      assert.ok(s.breakEvenElectricityUsdPerKwh > 0);
    }
  });

  it('هش‌ریت بالاتر ⇒ مونروی بیشتری در روز', () => {
    const s = miningFrontier().scenarios;
    const sorted = [...s].sort((a, b) => a.hashrate - b.hashrate);
    for (let i = 1; i < sorted.length; i += 1) {
      assert.ok(sorted[i].xmrPerDay > sorted[i - 1].xmrPerDay);
    }
  });

  it('هیچ سناریویی «درآمد تضمین‌شده» نیست — سناریو فقط تا سربه‌سر می‌رود', () => {
    const report = miningFrontier();
    for (const s of report.scenarios) {
      assert.ok(s.profitUsdPerDay < 5, 'سود روزانهٔ یک CPU باید کوچک باشد');
    }
  });
});

describe('miningFrontier — نرخ ساعتی', () => {
  it('نرخ ساعتی دقیقاً یک‌بیست‌وچهارم نرخ روزانه است', () => {
    const report = miningFrontier();
    for (const r of report.rows) {
      assert.ok(Math.abs(r.revenueUsdPerHour * 24 - r.revenueUsdPerDay) < 1e-6, r.symbol);
      assert.ok(Math.abs(r.coinsPerHour * 24 - r.coinsPerDay) / r.coinsPerDay < 1e-9, r.symbol);
      assert.ok(Math.abs(r.profitUsdPerHour * 24 - r.profitUsdPerDay) < 1e-5, r.symbol);
    }
  });

  it('یک ساعت مونرو با دسکتاپ متوسط ≈ یک سنت است، نه یک دلار', () => {
    const xmr = row(miningFrontier(), 'XMR');
    assert.ok(xmr.revenueUsdPerHour > 0.005 && xmr.revenueUsdPerHour < 0.02);
    assert.ok(xmr.profitUsdPerHour > -0.01 && xmr.profitUsdPerHour < 0.01);
  });

  it('سناریوی ۹۹۵۰X در ساعت هم چند سنت بیشتر نیست', () => {
    const top = miningFrontier().scenarios.at(-1);
    assert.ok(top.revenueUsdPerHour < 0.1);
    assert.ok(Math.abs(top.profitUsdPerHour * 24 - top.profitUsdPerDay) < 1e-3);
  });

  it('قیمت را می‌شود دستی داد و اثرش خطی است', () => {
    const base = miningFrontier();
    const twice = miningFrontier({ prices: { XMR: base.assumptions.prices.XMR * 2 } });
    const a = row(base, 'XMR');
    const b = row(twice, 'XMR');
    assert.ok(Math.abs(b.revenueUsdPerHour - 2 * a.revenueUsdPerHour) < 1e-9);
    assert.ok(Math.abs(b.energyUsdPerHour - a.energyUsdPerHour) < 1e-9);
    assert.equal(b.coinsPerHour, a.coinsPerHour); // سکه‌ها عوض نمی‌شوند، فقط ارزششان
    assert.equal(row(twice, 'BTC').priceUsd, 100000); // بقیه دست‌نخورده
  });

  it('قیمت مونرو در فرض‌ها با تاریخ ثبت شده و معقول است', () => {
    const a = miningFrontier().assumptions;
    assert.ok(a.prices.XMR > 50 && a.prices.XMR < 5000, 'قیمت باید در بازهٔ باورپذیر باشد');
    assert.match(a.priceCheckedAt, /^\d{4}-\d{2}-\d{2}$/);
  });

  it('faUsd خطای ممیز شناور را «۰» نشان می‌دهد نه ۲٫۳×۱۰⁻¹⁸', () => {
    assert.equal(faUsd(2.31e-18), '۰');
    assert.equal(faUsd(-1e-12), '۰');
    assert.equal(faUsd(0.0123), '۰٫۰۱۲۳');
    assert.ok(!/e[+-]?\d/i.test(faUsd(0.0426)));
  });
});

describe('miningFrontier — قوانین و زبان', () => {
  it('هیچ قابلیت اجرا/امضا/انتقال پول وجود ندارد', () => {
    const report = miningFrontier();
    assert.deepEqual(report.laws, {
      canExecute: false,
      canSign: false,
      canMoveFunds: false,
      noAdvice: true
    });
  });

  it('هر عدد خروجی متناهی است و هیچ NaN/Infinity در گزارش نیست', () => {
    const json = JSON.stringify(miningFrontier());
    assert.ok(!/NaN|Infinity/.test(json));
  });

  it('faNumber نماد علمی لاتین تولید نمی‌کند', () => {
    for (const n of [0, 1e-14, 1.33e-6, 0.00021, 0.29, 1234.5678, -0.29, 2.9e9]) {
      const s = faNumber(n);
      assert.ok(!/e[+-]?\d/i.test(s), `${n} → ${s}`);
      assert.ok(!/[0-9]/.test(s), `رقم لاتین در «${s}» نباید باشد`);
    }
  });

  it('faDuration برای «هرگز» و «سال» جملهٔ فارسی می‌دهد', () => {
    assert.equal(faDuration(null), '—');
    assert.equal(faDuration(1e12), 'عملاً هرگز');
    assert.match(faDuration(1042), /سال/);
    assert.match(faDuration(3), /روز/);
    assert.match(faDuration(0.5), /ساعت/);
    for (const d of [null, 1e12, 1042, 3, 0.5]) {
      assert.ok(!/e[+-]?\d/i.test(faDuration(d)));
    }
  });

  it('describeFrontier بیت‌کوین را صریح رد می‌کند و برنده را نام می‌برد', () => {
    const text = describeFrontier();
    assert.match(text, /Monero/);
    assert.match(text, /بیت‌کوین/);
    assert.match(text, /نه/);
    assert.ok(!/e[+-]?\d/i.test(text), 'نماد علمی لاتین در متن فارسی');
  });

  it('مسیر /frontier در روتر مدیر ثبت شده و فقط خواندن است', async () => {
    const routeSrc = readFileSync(new URL('../server/adminMinerRoutes.js', import.meta.url), 'utf8');
    assert.match(routeSrc, /router\.get\('\/frontier'/);
    assert.match(routeSrc, /miningFrontier\(overrides\)/);
    /* هیچ مسیر frontier نباید POST باشد یا چیزی اجرا کند */
    assert.ok(!/router\.post\('\/frontier'/.test(routeSrc));
    /* اگر express نصب بود، خود روتر هم بارگذاری می‌شود */
    try {
      const mod = await import('../server/adminMinerRoutes.js');
      const router = mod.createAdminMinerRouter();
      assert.equal(typeof router, 'function');
    } catch (err) {
      assert.match(String(err?.code || err?.message), /ERR_MODULE_NOT_FOUND|Cannot find package/);
    }
  });

  /*
   * رگرسیون واقعی: این مسیر در تولید ۵۰۰ می‌داد.
   *
   * `lazyMount` عمداً هر چیزی که arity کمتر از ۲ دارد را رد می‌کند، چون
   * کارخانهٔ روتر را نمی‌توان به‌جای middleware به Express داد. پس mount باید
   * کارخانه را *صدا بزند*. این تست خودِ mount را از app.js می‌خواند تا اگر
   * دوباره کارخانه پاس داده شود، همین‌جا سرخ شود — نه در لایو.
   */
  it('mount مسیر مدیر کارخانه را صدا می‌زند، نه خودش را', () => {
    const appSrc = readFileSync(new URL('../server/app.js', import.meta.url), 'utf8');
    const line = appSrc
      .split('\n')
      .filter((l) => l.includes("lazyMount('admin-miner'"))
      .join('\n');
    assert.ok(line.length > 0, 'mount برای admin-miner پیدا نشد');
    assert.match(line, /createAdminMinerRouter\(\)/, 'mount باید createAdminMinerRouter() را صدا بزند');
    assert.ok(!/import\('\.\/adminMinerRoutes\.js'\)\)\)/.test(line), 'خودِ کارخانهٔ arity-0 پاس داده شده');
  });

  it('فرض‌ها منبع دارند (هیچ عددی بی‌منبع نیست)', () => {
    const report = miningFrontier();
    assert.ok(report.sources.length >= 3);
    for (const s of report.sources) {
      assert.match(s.url, /^https:\/\//);
      assert.ok(s.claim.length > 10);
    }
  });
});

describe('miningPayoutGuard — آدرس مونرو', () => {
  it('آدرس استاندارد واقعی مونرو را می‌شناسد و checksum را تأیید می‌کند', () => {
    const decoded = decodeMoneroAddress(MONERO_README_ADDRESS);
    assert.ok(decoded);
    assert.equal(decoded.checksumValid, true);
    assert.equal(decoded.standardPrefix, true);
    assert.equal(decoded.networkByte, 18);
  });

  it('یک کاراکتر عوض‌شده checksum را می‌شکند (نه اینکه آدرس را نشناسد)', () => {
    const tampered = MONERO_README_ADDRESS.slice(0, 30) +
      (MONERO_README_ADDRESS[30] === 'z' ? 'y' : 'z') + MONERO_README_ADDRESS.slice(31);
    const decoded = decodeMoneroAddress(tampered);
    assert.ok(decoded, 'شکل آدرس باید هنوز مونرو تشخیص داده شود');
    assert.equal(decoded.checksumValid, false);
    assert.equal(analysePayoutAddress(tampered, { asset: 'XMR' }).reason, 'MONERO_CHECKSUM_INVALID');
  });

  it('آدرس مونرو با asset=XMR: آدرس سالم است ولی ماین «آزاد» تأیید نمی‌شود', () => {
    const r = analysePayoutAddress(MONERO_README_ADDRESS, { asset: 'XMR' });
    assert.equal(r.reason, 'MONERO_ADDRESS_OK');
    assert.equal(r.addressOk, true);
    assert.equal(r.safeToProceed, false);
    assert.equal(r.mining.cpuCompetitive, true);
    assert.equal(r.mining.freeMiningPossible, false);
    assert.equal(r.laws.canMoveFunds, false);
  });

  it('آدرس EVM به‌عنوان XMR پذیرفته نمی‌شود', () => {
    const r = analysePayoutAddress('0xaf5CE154cEfd22Da5BD1D0a54479E81963A224d6', { asset: 'XMR' });
    assert.equal(r.matchesRequestedAsset, false);
    assert.equal(r.addressOk, false);
  });

  it('base58 اشتباه (یک عدد بزرگ) دیگر کافی نیست — بلوک‌محور است', () => {
    /* اگر کسی به روش بیت‌کوینی decode کند، طول ۷۰ می‌شود؛ ما ۶۹ می‌خواهیم. */
    assert.equal(decodeMoneroAddress('4' + '1'.repeat(94))?.checksumValid, false);
    assert.equal(decodeMoneroAddress('5' + '1'.repeat(94)), null); // پیشوند غیراستاندارد
    assert.equal(decodeMoneroAddress('44AFFq5kSiGBoZ4NMDwYtN18obc8AemS33DBLWs3H7otXft3X'), null);
  });
});
