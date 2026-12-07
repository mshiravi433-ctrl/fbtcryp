#!/usr/bin/env node
/**
 * MINING FRONTIER — «بین ۵ ارز مهم، کدام با CPU می‌شود؟»
 * ===========================================================================
 * این اسکریپت هیچ‌چیز ماین نمی‌کند و به هیچ شبکه‌ای وصل نمی‌شود. فقط اعداد
 * ماژول `server/miningFrontier.js` را به شکل جدول چاپ می‌کند (و با `--json`
 * همان سند را می‌دهد) تا تصمیم «برویم سراغ کدام» روی عدد باشد، نه حس.
 *
 *   npm run frontier
 *   npm run frontier -- --kwh 0.20 --json quantum/fixtures/mining-frontier.json
 *   npm run frontier -- --xmr 265          # قیمت مونرو
 *   npm run frontier -- --asset 0x...        # تحلیل آدرس پرداخت (مونرو/EVM/BTC)
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { miningFrontier, describeFrontier, faNumber, faUsd, faDuration } from '../server/miningFrontier.js';
import { analysePayoutAddress } from '../server/miningPayoutGuard.js';

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const v = process.argv[i + 1];
  return !v || v.startsWith('--') ? true : v;
}

const kwhArg = arg('kwh');
const xmrArg = arg('xmr');
const assetArg = arg('asset');
const jsonPath = arg('json');

/* ── حالت ۱: تحلیل یک آدرس پرداخت ──────────────────────────────────────── */
if (typeof assetArg === 'string') {
  const r = analysePayoutAddress(assetArg, { asset: String(arg('chain', 'XMR')).toUpperCase() });
  console.log(`آدرس: ${r.input.address}`);
  console.log(`تشخیص: ${r.detected?.chain || 'نامشخص'}${r.detected?.form ? ` (${r.detected.form})` : ''}`);
  console.log(`checksum: ${r.checksumValid === null ? 'بررسی نشده' : r.checksumValid ? 'درست' : 'غلط'}`);
  console.log(`نتیجه: ${r.reason}`);
  console.log(`پیام: ${r.message}`);
  console.log(`آمادهٔ دریافت پاداش همین دارایی؟ ${r.addressOk ? 'بله' : 'خیر'}`);
  console.log(`اجرای خودکار/امضا/جابه‌جایی پول: ${r.laws.canExecute || r.laws.canSign || r.laws.canMoveFunds ? 'فعال' : 'هر سه خاموش'}`);
  process.exit(0);
}

/* ── حالت ۲: جدول مقایسه ────────────────────────────────────────────────── */
const overrides = {};
if (typeof kwhArg === 'string') {
  const v = Number(kwhArg);
  if (!Number.isFinite(v) || v < 0) {
    console.error('--kwh باید یک عدد نامنفی باشد (دلار بر کیلووات‌ساعت).');
    process.exit(2);
  }
  overrides.electricityUsdPerKwh = v;
}
if (typeof xmrArg === 'string') {
  const v = Number(xmrArg);
  if (!Number.isFinite(v) || v <= 0) {
    console.error('--xmr باید یک عدد مثبت باشد (دلار برای هر XMR).');
    process.exit(2);
  }
  overrides.prices = { ...(overrides.prices || {}), XMR: v };
}

const report = miningFrontier(overrides);
/* در جدول فقط «عدد» می‌آید و واحد در سرستون است — با متن فارسی وارونه،
   ستون‌های عددی مونو‌اسپیس در هم می‌ریزند. */
const num = (n) => faNumber(n, 2);

console.log('');
console.log('  مقایسهٔ ۵ دارایی قابل‌ماین + اتریوم — فقط CPU (هیچ ASIC یا GPU‌ای در کار نیست)');
console.log(
  `  فرض: برق ${num(report.assumptions.electricityUsdPerKwh)} دلار بر کیلووات‌ساعت · ` +
  `CPU مرجع ${faNumber(report.assumptions.cpuWatts, 0)} وات`
);
console.log('  ' + '─'.repeat(88));
console.log(
  '  ' + 'ارز'.padEnd(7) + 'سهم از شبکه'.padStart(16) + 'درآمد روزانه'.padStart(15) +
  'برق روزانه'.padStart(13) + 'سود روزانه'.padStart(13) + '  ' + 'تا یک بلاک سولو'
);
console.log('  ' + ' '.repeat(7) + ' '.repeat(16) + '(دلار)'.padStart(15) + '(دلار)'.padStart(13) + '(دلار)'.padStart(13));
console.log('  ' + '─'.repeat(88));
for (const r of report.rows) {
  console.log(
    '  ' + r.symbol.padEnd(7) +
    faNumber(r.shareOfNetwork, 2).padStart(16) +
    num(r.revenueUsdPerDay).padStart(15) +
    num(r.energyUsdPerDay).padStart(13) +
    num(r.profitUsdPerDay).padStart(13) +
    '  ' + faDuration(r.daysToSoloBlock) + (r.cpuCompetitive ? '  ← CPU' : '')
  );
}
console.log('  ' + '─'.repeat(88));
const winnerRow = report.rows.find((r) => r.symbol === report.verdict.cpuWinner);
if (winnerRow) {
  console.log('');
  console.log(`  درآمد یک ساعت (${winnerRow.symbol}، CPU مرجع ${faNumber(winnerRow.cpuWattsUsed, 0)} وات):`);
  console.log(
    `   · ${faNumber(winnerRow.coinsPerHour, 8)} XMR در ساعت ≈ ${faUsd(winnerRow.revenueUsdPerHour)} دلار ناخالص`
  );
  console.log(
    `   · برق همان یک ساعت ${faUsd(winnerRow.energyUsdPerHour)} دلار ⇒ سود خالص ${faUsd(winnerRow.profitUsdPerHour)} دلار`
  );
  for (const sc of report.scenarios) {
    console.log(
      `   · با ${sc.cpu}: ${faNumber(sc.xmrPerHour, 8)} XMR ≈ ${faUsd(sc.revenueUsdPerHour)} دلار در ساعت ` +
      `⇒ خالص ${sc.profitUsdPerHour >= 0 ? '+' : '−'}${faUsd(Math.abs(sc.profitUsdPerHour))}`
    );
  }
  console.log('  (سود خالص = درآمد منهای برق؛ سخت‌افزار و استهلاک حساب نشده است.)');
}
console.log('');
console.log('  اتریوم در این جدول نیست: از ۲۰۲۲ Proof-of-Stake است و هیچ هشی برای فروش ندارد.');
console.log('');
console.log('  سناریوهای CPU برای برنده (همان شبکه، فقط بسته به پردازنده و برق):');
for (const sc of report.scenarios) {
  const sign = sc.profitUsdPerDay >= 0 ? '+' : '−';
  console.log(
    `   · ${sc.cpu.padEnd(24)} ${String(sc.hashrate).padStart(6)} H/s · ${sc.watts} W → ` +
    `${faNumber(sc.xmrPerDay, 6)} XMR در روز ≈ ${num(sc.revenueUsdPerDay)} − برق ${num(sc.energyUsdPerDay)} ` +
    `= ${sign}${num(Math.abs(sc.profitUsdPerDay))} دلار در روز`
  );
  console.log(`     ${' '.repeat(24)} سربه‌سر تا ${num(sc.breakEvenElectricityUsdPerKwh)} دلار بر کیلووات‌ساعت`);
}
console.log('');
console.log('  ' + describeFrontier(report));
console.log('');
console.log(`  منابع: ${report.sources.map((src) => src.url).join(' , ')}`);
console.log('  قوانین: canExecute=false canSign=false canMoveFunds=false — این ابزار فقط عدد نشان می‌دهد.');
console.log('');

if (typeof jsonPath === 'string') {
  mkdirSync(dirname(jsonPath), { recursive: true });
  writeFileSync(jsonPath, JSON.stringify(report, null, 2) + '\n');
  console.log(`  JSON نوشته شد: ${jsonPath}`);
}

/* کد خروج صفر است حتی وقتی سود منفی است — این خروجی یک گزارش است، نه خطا. */
