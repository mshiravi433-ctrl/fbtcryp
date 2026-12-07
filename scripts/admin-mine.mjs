#!/usr/bin/env node
/**
 * ADMIN MINE — «شروع کن»، از خط فرمان
 * ===========================================================================
 * این اسکریپت کار واقعی هش (double-SHA-256) انجام می‌دهد، اجازهٔ اجرای
 * کوتاه می‌دهد که به خواستهٔ «شروعش کن» جواب بدهد، و در پایان یک رسید
 * چاپ می‌کند که صادقانه می‌گوید درآمد ETH صفر است.
 *
 * استفاده:
 *   npm run miner -- --ms 2000 --hashes 60000
 *   FBT_ADMIN_PAYOUT_ADDRESS=0x… npm run miner -- --ms 3000
 *   node scripts/admin-mine.mjs --json out.json
 *
 * ندارد: هیچ کلید خصوصی، هیچ RPC، هیچ تراکنش. این «ماین» به معنای
 * کار-اثبات‌پذیر است، نه به معنای واریز پاداش (که فقط با استیک/انتقال ممکن است).
 */

import { writeFileSync } from 'node:fs';
import {
  MINER_LIMITS,
  configuredPayoutAddress,
  ethereumMiningReality,
  minerReceipt,
  startAdminMining
} from '../server/adminMiner.js';

const args = process.argv.slice(2);
const flag = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : def;
};
const has = (name) => args.includes(`--${name}`);

const targetMs = Number(flag('ms', 2000));
const maxHashes = Number(flag('hashes', 60_000));
const payout = configuredPayoutAddress();
const reality = ethereumMiningReality();

const fa = (n) => Number(n).toLocaleString('fa-IR', { maximumFractionDigits: 2 });

console.log('═'.repeat(64));
console.log('ADMIN MINER — کار واقعی، رسید شفاف');
console.log('═'.repeat(64));
console.log(`گیرنده   : ${payout.configured ? payout.address : `— (${payout.reason})`}`);
console.log(`اتریوم   : ${reality.consensus} از ${reality.since} ⇒ پاداش هش = ${fa(reality.hashRewardsEth)} ETH`);
console.log(`هدف      : ${fa(targetMs)} ms، سقف ${fa(maxHashes)} هش (حداکثر ${fa(MINER_LIMITS.maxHashes)})`);
console.log('─'.repeat(64));

if (!payout.configured && !has('quiet')) {
  console.log('⚠️  FBT_ADMIN_PAYOUT_ADDRESS تنظیم نشده — کار انجام می‌شود، ولی رسید می‌گوید گیرنده‌ای ثبت نشده.');
  console.log('   مثال: FBT_ADMIN_PAYOUT_ADDRESS=0xaf5CE154cEfd22Da5BD1D0a54479E81963A224d6');
  console.log('─'.repeat(64));
}

const t0 = process.hrtime.bigint();
const out = startAdminMining({ targetMs, maxHashes, difficulty: 1 });
const wallMs = Number(process.hrtime.bigint() - t0) / 1e6;
const receipt = minerReceipt(out.snapshot);
const s = out.snapshot;

console.log(`وضعیت    : ${s.status} (${s.reason || '—'})`);
console.log(`هش       : ${fa(s.hashes)} در ${fa(wallMs)} ms ⇒ ${fa(s.hashesPerSecond)} H/s`);
console.log(`بهترین   : ${s.best?.leadingZeroBits ?? '—'} بیت صفر ابتدایی`);
console.log(`شانس سهم : ${s.expectedShares} (حدود ${(s.expectedShares * 100).toFixed(6)} ٪)`);
console.log('─'.repeat(64));
console.log(`درآمد ETH: ${fa(receipt.payout.ethEarned)} — ${receipt.payout.whyZero}`);
console.log('─'.repeat(64));
console.log('راه‌های واقعی رسیدن ETH به همین آدرس (هیچ‌کدام از هش نمی‌آید):');
for (const w of reality.waysEthCanReachAddress) {
  console.log(`  · ${w.path.padEnd(14)} ← ${w.requirement}`);
}
console.log('═'.repeat(64));

if (has('json')) {
  const path = flag('json');
  writeFileSync(path, JSON.stringify({ session: s, receipt, wallMs }, null, 2), 'utf8');
  console.log(`رسید → ${path}`);
}
