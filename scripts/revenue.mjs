#!/usr/bin/env node
/**
 * REVENUE — «چطور به درآمد برسیم؟»
 * ===========================================================================
 * جدول سناریو از `server/revenueModel.js`. هیچ اتصالی به شبکه، پایگاه‌داده
 * یا درگاه پرداخت ندارد؛ فقط اعداد سناریو را ضرب می‌کند تا تصمیم روی عدد
 * باشد، نه روی آرزو.
 *
 *   npm run revenue
 *   npm run revenue -- --volumes 100000,500000,2000000 --infra 120
 *   npm run revenue -- --sub 9 --users 100
 *   npm run revenue -- --json /tmp/revenue.json
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { buildRevenuePlan, PLATFORM_FEE_BPS } from '../server/revenueModel.js';

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const v = process.argv[i + 1];
  return !v || v.startsWith('--') ? true : v;
}

const FA = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
const fa = (n) => String(n).replace(/\d/g, (d) => FA[Number(d)]);
const usd = (n) => {
  const v = Number(n);
  const abs = Math.abs(v);
  const digits = abs >= 1000 ? 0 : abs >= 10 ? 2 : 4;
  const s = v.toLocaleString('fa-IR', { maximumFractionDigits: digits });
  return `${v < 0 ? '−' : ''}${s.replace('-', '')}`;
};

const volumesArg = arg('volumes');
const infraArg = arg('infra');
const feeArg = arg('fee');
const subArg = arg('sub');
const usersArg = arg('users');
const jsonPath = arg('json');

const volumesUsd = typeof volumesArg === 'string'
  ? volumesArg.split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n) && n >= 0)
  : undefined;

const feeBps = typeof feeArg === 'string' ? Number(feeArg) : PLATFORM_FEE_BPS;
if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 100) {
  console.error('--fee باید عدد صحیح ۰ تا ۱۰۰ باشد (بیسیس‌پوینت؛ سقف سخت ۱٪).');
  process.exit(2);
}

const plan = buildRevenuePlan({
  volumesUsd,
  feeBps,
  costs: {
    infraUsdPerMonth: typeof infraArg === 'string' ? Number(infraArg) : 60,
    rpcUsdPerMonth: 0,
    supportUsdPerMonth: 0,
    note: 'هزینهٔ سرور/دامنه؛ RPC فعلی رایگان است.'
  },
  subscriptionPriceUsd: typeof subArg === 'string' ? Number(subArg) : 0,
  payingUsers: typeof usersArg === 'string' ? Number(usersArg) : 0
});

console.log('');
console.log(`  مدل درآمد — کارمزد ${fa(plan.fee.pct)}٪ (${fa(plan.fee.bps)} بیسیس‌پوینت) از ${plan.fee.source}`);
console.log(`  هزینهٔ ماهانهٔ فرض‌شده: ${usd(plan.costs.infraUsdPerMonth)} دلار (سرور/دامنه)`);
console.log('  ' + '─'.repeat(84));
console.log('  ' + 'حجم ماهانهٔ سواپ'.padEnd(20) + 'کارمزد ماهانه'.padStart(16) + 'هزینه'.padStart(12) + 'خالص ماهانه'.padStart(16) + '  وضعیت');
console.log('  ' + '─'.repeat(84));
for (const s of plan.scenarios) {
  console.log(
    '  ' + `${usd(s.monthlyVolumeUsd)} دلار`.padEnd(20) +
    `${usd(s.grossUsdPerMonth)} دلار`.padStart(16) +
    `${usd(s.costUsdPerMonth)} دلار`.padStart(12) +
    `${usd(s.netUsdPerMonth)} دلار`.padStart(16) +
    '  ' + (s.profitable ? 'بالای سربه‌سر' : 'زیر سربه‌سر')
  );
}
console.log('  ' + '─'.repeat(84));
const be = plan.scenarios[0]?.breakevenVolumeUsd;
if (be) {
  console.log(`  نقطهٔ سربه‌سر: ماهانه ${usd(be)} دلار حجم سواپ (با همین نرخ و همین هزینه).`);
  console.log(`  یعنی ${usd(be / 30)} دلار حجم در روز — و این «حجم» است، نه «سرمایهٔ کاربر».`);
}
console.log('');
console.log('  افشای کارمزد (همان چیزی که کاربر باید ببیند):');
console.log(`   · هر ۱۰٬۰۰۰ دلار سواپ ⇒ ${usd(plan.disclosure.per10kUsd)} دلار کارمزد`);
console.log(`   · هر ۱۰۰٬۰۰۰ دلار سواپ ⇒ ${usd(plan.disclosure.per100kUsd)} دلار کارمزد`);
console.log(`   · مقایسه: ما ${plan.disclosure.comparison.us} · MetaMask ${plan.disclosure.comparison.walletBenchmarks.MetaMask} · Rabby ${plan.disclosure.comparison.walletBenchmarks.Rabby}`);
if (plan.subscription.priceUsdPerMonth > 0) {
  console.log('');
  console.log(`  اشتراک ${usd(plan.subscription.priceUsdPerMonth)} دلار در ماه با ${fa(plan.subscription.payingUsers)} کاربر:`);
  console.log(`   · درآمد ${usd(plan.subscription.grossUsdPerMonth)} دلار · خالص ${usd(plan.subscription.netUsdPerMonth)} دلار · سربه‌سر با ${fa(plan.subscription.usersToBreakeven ?? 0)} کاربر`);
}
console.log('');
console.log('  چیزی که این مدل نمی‌تواند بگوید:');
for (const line of plan.whatThisCannotTellYou) console.log(`   · ${line}`);
console.log('');
console.log('  قوانین: canExecute=false canSign=false canMoveFunds=false — این ابزار فقط حساب می‌کند.');
console.log('');

if (typeof jsonPath === 'string') {
  mkdirSync(dirname(jsonPath), { recursive: true });
  writeFileSync(jsonPath, JSON.stringify(plan, null, 2) + '\n');
  console.log(`  JSON نوشته شد: ${jsonPath}`);
}
