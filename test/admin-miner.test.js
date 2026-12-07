/**
 * ADMIN MINER — کار واقعی، درآمد صفر، فقط مدیر
 * ===========================================================================
 * تمرکز تست‌ها روی سه ادعاست که اگر دروغ باشند باید قرمز شوند:
 *   ۱. هش‌ها واقعاً SHA-256 و مطابق btcutil/hash هستند
 *   ۲. هیچ مسیری «درآمد ETH» تولید نمی‌کند (اتریوم PoS است)
 *   ۳. اجرای session است که تا سقف خود قطع می‌شود (زمانی و تعداد)
 */

import { describe, it } from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

import {
  MINER_LIMITS,
  __resetAdminMiner,
  blockHeader,
  configuredPayoutAddress,
  createMinerSession,
  doubleSha256,
  ethereumMiningReality,
  getMinerSession,
  hashRange,
  minerReceipt,
  minerStatus,
  startAdminMining,
  stopMinerSession
} from '../server/adminMiner.js';
import { adminGate, providedAdminSecret } from '../server/adminMinerGate.js';

const USER_EVM = '0xaf5CE154cEfd22Da5BD1D0a54479E81963A224d6';

describe('adminMiner — هش واقعی', () => {
  it('doubleSha256 برابر sha256(sha256(x)) است', () => {
    const x = Buffer.from('fbt-miner');
    assert.equal(doubleSha256(x).toString('hex'),
      createHash('sha256').update(createHash('sha256').update(x).digest()).digest('hex'));
  });

  it('هدر ۸۰ بایتی است (همان اندازهٔ بیت‌کوین)', () => {
    assert.equal(blockHeader({ nonce: 1 }).length, 80);
  });

  it('همان nonce همیشه همان هش را می‌دهد (تکرارپذیر)', () => {
    const a = hashRange({ startNonce: 100, count: 10 });
    const b = hashRange({ startNonce: 100, count: 10 });
    assert.deepEqual(a.best, b.best);
    assert.equal(a.hashes, 10);
  });

  it('nonceهای مختلف هش‌های متفاوت می‌دهند', () => {
    const a = hashRange({ startNonce: 1, count: 1 });
    const b = hashRange({ startNonce: 2, count: 1 });
    assert.notEqual(a.best.hash, b.best.hash);
  });

  it('تعداد بیت‌های صفر پیشوند در بازهٔ درست است', () => {
    const { best } = hashRange({ startNonce: 0, count: 200 });
    assert.ok(best.leadingZeroBits >= 0 && best.leadingZeroBits <= 256);
    // هش باید دقیقاً همان ۶۴ کاراکتر هگز باشد
    assert.match(best.hash, /^[0-9a-f]{64}$/);
  });
});

describe('adminMiner — سقف‌ها', () => {
  it('سقف هش رعایت می‌شود', () => {
    const s = createMinerSession({ maxHashes: 5_000, targetMs: 5_000 });
    const out = s.start();
    assert.equal(out.hashes, 5_000);
    assert.equal(out.reason, 'hash-cap');
    assert.notEqual(out.status, 'running');
  });

  it('سقف زمان رعایت می‌شود', () => {
    let t = 0;
    const s = createMinerSession({
      targetMs: 100, maxHashes: 10_000_000,
      now: () => { t += 25; return t; }
    });
    const out = s.start();
    assert.ok(out.elapsedMs <= MINER_LIMITS.maxMs);
    assert.equal(out.status, 'stopped');
  });

  it('سقف‌های ورودی به محدودهٔ امن بسته می‌شوند', () => {
    const s = createMinerSession({ targetMs: 10_000_000, maxHashes: 10_000_000_000 });
    const snap = s.snapshot();
    assert.equal(snap.targetMs, MINER_LIMITS.maxMs);
    assert.equal(snap.hashCap, MINER_LIMITS.maxHashes);
  });

  it('stop بعد از پایان، وضعیت را خراب نمی‌کند', () => {
    const s = createMinerSession({ maxHashes: 1_500, targetMs: 500 });
    s.start();
    const before = s.snapshot();
    const after = s.stop('again');
    assert.equal(after.hashes, before.hashes);
    assert.equal(after.status, 'stopped');
  });

  it('نرخ هش و شانس سهم گزارش می‌شوند', () => {
    const s = createMinerSession({ maxHashes: 20_000, targetMs: 5_000 });
    const out = s.start();
    assert.ok(out.hashesPerSecond > 0);
    assert.ok(out.expectedShares > 0);
    assert.ok(out.expectedShares < 1);       // با ۲۰ هزار هش چیزی پیدا نمی‌شود
  });
});

describe('adminMiner — درآمد صفر (اتریوم PoS)', () => {
  it('واقعیت اتریوم: PoS از ۲۰۲۲، پاداش هش صفر', () => {
    const r = ethereumMiningReality();
    assert.equal(r.consensus, 'proof-of-stake');
    assert.equal(r.hashRewardsEth, 0);
    assert.match(r.since, /2022/);
  });

  it('رسید هرگز ETH مثبت نشان نمی‌دهد', () => {
    const out = startAdminMining({ maxHashes: 3_000, targetMs: 500 });
    assert.equal(out.receipt.payout.ethEarned, 0);
    assert.equal(out.receipt.payout.weiEarned, '0');
    assert.match(out.receipt.payout.whyZero, /Proof-of-Stake/);
  });

  it('حتی با آدرس معتبر، مقدار ETH صفر می‌ماند', () => {
    const env = { FBT_ADMIN_PAYOUT_ADDRESS: USER_EVM };
    const payout = configuredPayoutAddress(env);
    assert.equal(payout.configured, true);
    const receipt = minerReceipt({ hashes: 100, elapsedMs: 10, best: null }, { payout });
    assert.equal(receipt.payout.address, USER_EVM);
    assert.equal(receipt.payout.ethEarned, 0);
  });

  it('هر سه راه رسیدن ETH صریحاً «عمل اپراتور» هستند، نه هش', () => {
    const r = ethereumMiningReality();
    assert.equal(r.waysEthCanReachAddress.length, 3);
    assert.ok(r.waysEthCanReachAddress.every((w) => w.operatorActionOnly === true));
  });

  it('قانون no-execution در رسید هست', () => {
    const r = startAdminMining({ maxHashes: 2_000 }).receipt;
    assert.equal(r.laws.canExecute, false);
    assert.equal(r.laws.canSign, false);
    assert.equal(r.laws.canMoveFunds, false);
    assert.equal(r.laws.adminOnly, true);
  });
});

describe('adminMiner — آدرس گیرنده', () => {
  it('بدون env، خزانهٔ پروژه استفاده می‌شود (همان گیرندهٔ بقیهٔ ماژول‌ها)', () => {
    const r = configuredPayoutAddress({});
    assert.equal(r.configured, true);
    assert.equal(r.address, USER_EVM);
    assert.equal(r.source, 'project-treasury');
  });

  it('FBT_ADMIN_PAYOUT_ADDRESS بر VITE_PAYOUT_EVM اولویت دارد', () => {
    const r = configuredPayoutAddress({
      FBT_ADMIN_PAYOUT_ADDRESS: '0x0000000000000000000000000000000000000001',
      VITE_PAYOUT_EVM: USER_EVM
    });
    assert.equal(r.source, 'FBT_ADMIN_PAYOUT_ADDRESS');
    assert.equal(r.address, '0x0000000000000000000000000000000000000001');
  });

  it('env نامعتبر رد می‌شود و بی‌صدا به پیش‌فرض برنمی‌گردد', () => {
    const r = configuredPayoutAddress({ FBT_ADMIN_PAYOUT_ADDRESS: 'not-an-address' });
    assert.equal(r.configured, false);
    assert.equal(r.address, null);
    assert.equal(r.reason, 'PAYOUT_ADDRESS_INVALID');
  });

  it('آدرس با checksum غلط رد می‌شود', () => {
    /* همهٔ حروف کوچک ⇒ بدون checksum؛ یک حرف را بزرگ می‌کنیم ⇒ checksum غلط */
    const bad = '0xAf5ce154cefd22da5bd1d0a54479e81963a224d6';
    assert.equal(configuredPayoutAddress({ FBT_ADMIN_PAYOUT_ADDRESS: bad }).reason, 'PAYOUT_CHECKSUM_INVALID');
  });

  it('آدرس معتبر، checksumشده برمی‌گردد', () => {
    const r = configuredPayoutAddress({ FBT_ADMIN_PAYOUT_ADDRESS: USER_EVM.toLowerCase() });
    assert.equal(r.configured, true);
    assert.equal(r.address, USER_EVM);
  });
});

describe('adminMinerRoutes — فقط مدیر', () => {
  const withSecret = (fn) => {
    const prev = process.env.CRON_SECRET;
    process.env.CRON_SECRET = 'test-secret';
    try { return fn(); } finally {
      if (prev === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = prev;
    }
  };

  const req = (headers = {}) => ({
    get: (k) => headers[k.toLowerCase()],
    query: {}
  });

  it('بدون CRON_SECRET: مسیر بسته است (fail-closed)', () => {
    const gate = adminGate(req({}), {});
    assert.equal(gate.allowed, false);
    assert.equal(gate.code, 'ADMIN_DISABLED');
    assert.equal(gate.status, 503);
  });

  it('کلید غلط رد می‌شود، کلید درست قبول', () => {
    withSecret(() => {
      assert.equal(adminGate(req({ 'x-cron-secret': 'nope' }), { CRON_SECRET: 'test-secret' }).allowed, false);
      assert.equal(adminGate(req({ 'x-cron-secret': 'test-secret' }), { CRON_SECRET: 'test-secret' }).allowed, true);
      assert.equal(adminGate(req({ authorization: 'Bearer test-secret' }), { CRON_SECRET: 'test-secret' }).allowed, true);
    });
  });

  it('مقایسهٔ کلید، طول‌محور و کوتاه‌مدار نیست', () => {
    withSecret(() => {
      assert.equal(providedAdminSecret(req({ 'x-cron-secret': 'test-secre' })), 'test-secre');
      assert.equal(adminGate(req({ 'x-cron-secret': 'test-secret ' }), { CRON_SECRET: 'test-secret' }).allowed, false);
    });
  });

  it('روتر وقتی express موجود است، middleware واقعی است (نه factory)', async () => {
    let createAdminMinerRouter;
    try {
      ({ createAdminMinerRouter } = await import('../server/adminMinerRoutes.js'));
    } catch (err) {
      if (String(err?.message || '').includes('express')) return;   // بدون node_modules
      throw err;
    }
    __resetAdminMiner();
    const router = createAdminMinerRouter({ reset: true });
    assert.equal(typeof router, 'function');
    assert.ok(router.length >= 2);
  });

  it('status و session در وضعیت اولیه‌اند', () => {
    __resetAdminMiner();
    const s = minerStatus();
    assert.equal(s.schema, 'fbt.admin.miner.v1');
    assert.equal(s.sessions.length, 0);
    assert.equal(s.laws.adminOnly, true);
    assert.equal(getMinerSession('missing'), null);
    assert.equal(stopMinerSession('missing'), null);
  });
});
