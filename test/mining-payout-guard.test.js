/**
 * PAYOUT GUARD — «این آدرس برای ماین کدام شبکه است؟»
 * ===========================================================================
 * این تست‌ها همان سؤالی را می‌سنجند که کاربر پرسید: یک آدرس EVM داد و
 * انتظار پاداش بیت‌کوین داشت. جواب باید صریح، بی‌ابهام و بدون اجرا باشد.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  PAYOUT_GUARD_SCHEMA,
  TESTNET_PATHS,
  analysePayoutAddress,
  describePayoutGuard,
  looksLikeBitcoin,
  miningVerdictFor
} from '../server/miningPayoutGuard.js';

/* همان آدرسی که کاربر داد — checksum آن معتبر است. */
const USER_EVM = '0xaf5CE154cEfd22Da5BD1D0a54479E81963A224d6';
const BTC_MAINNET = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';

describe('miningPayoutGuard — تشخیص شبکه', () => {
  it('آدرس کاربر EVM است، نه بیت‌کوین', () => {
    const r = analysePayoutAddress(USER_EVM, { asset: 'BTC' });
    assert.equal(r.detected.chain, 'evm');
    assert.equal(r.reason, 'ADDRESS_IS_EVM_NOT_BITCOIN');
    assert.equal(r.matchesRequestedAsset, false);
    assert.equal(r.addressOk, false);
  });

  it('همان آدرس برای USDC معتبر است — مشکل شبکه است، نه آدرس', () => {
    const r = analysePayoutAddress(USER_EVM, { asset: 'USDC' });
    assert.equal(r.reason, 'EVM_ADDRESS_OK');
    assert.equal(r.addressOk, true);
    assert.equal(r.checksumValid, true);
  });

  it('checksum آدرس کاربر معتبر است (EIP-55 با keccak پروژه)', () => {
    assert.equal(analysePayoutAddress(USER_EVM).checksumValid, true);
  });

  it('یک کاراکتر عوض‌شده ⇒ checksum می‌شکند و رد می‌شود', () => {
    const typo = '0xaf5CE154cEfd22Da5BD1D0a54479E81963A224d7';
    const r = analysePayoutAddress(typo, { asset: 'USDC' });
    assert.equal(r.checksumValid, false);
    assert.equal(r.reason, 'EVM_CHECKSUM_INVALID');
    assert.equal(r.addressOk, false);
  });

  it('آدرس بیت‌کوین شکل درست را می‌شناسد و ادعای checksum نمی‌کند', () => {
    assert.equal(looksLikeBitcoin(BTC_MAINNET), 'segwit');
    assert.equal(looksLikeBitcoin('1BoatSLRHtKNngkdXEeobR76b53LETtpyT'), 'legacy');
    const r = analysePayoutAddress(BTC_MAINNET, { asset: 'BTC' });
    assert.equal(r.detected.chain, 'bitcoin');
    assert.equal(r.checksumValid, null);          // صادقانه: بررسی نشده
    assert.match(r.message, /checksum/);
  });

  it('ورودی بی‌ربط شناسایی نمی‌شود', () => {
    assert.equal(analysePayoutAddress('hello', { asset: 'BTC' }).reason, 'UNRECOGNISED_ADDRESS');
    assert.equal(analysePayoutAddress('', { asset: 'BTC' }).reason, 'NO_ADDRESS');
  });
});

describe('miningPayoutGuard — حکم ماینینگ', () => {
  it('BTC هیچ مسیر کوانتومی/رایگانی ندارد و blocked است', () => {
    const v = miningVerdictFor('BTC', 'bitcoin');
    assert.equal(v.blocked, true);
    assert.equal(v.quantumFeasible, false);
    assert.equal(v.freeMiningPossible, false);
    assert.ok(v.why.length >= 3);
    assert.match(v.why.join(' '), /Grover/);
  });

  it('اتریوم PoS است: ماینینگ وجود ندارد', () => {
    const v = miningVerdictFor('ETH', 'evm');
    assert.equal(v.blocked, true);
    assert.match(v.why.join(' '), /Proof-of-Stake/);
  });

  it('هیچ patch‌ای هرگز safeToProceed برای ماین نمی‌شود', () => {
    for (const asset of ['BTC', 'ETH', 'USDC', 'USDT']) {
      assert.equal(analysePayoutAddress(USER_EVM, { asset }).safeToProceed, false, asset);
    }
  });

  it('قانون no-execution در هر خروجی هست', () => {
    const r = analysePayoutAddress(USER_EVM, { asset: 'BTC' });
    assert.equal(r.laws.canExecute, false);
    assert.equal(r.laws.canSign, false);
    assert.equal(r.laws.canMoveFunds, false);
  });

  it('آدرس کامل در خروجی برنمی‌گردد (حداکثر ۸۰ کاراکتر ورودی)', () => {
    const r = analysePayoutAddress(USER_EVM);
    assert.equal(r.schema, PAYOUT_GUARD_SCHEMA);
    assert.ok(r.input.address.length <= 80);
  });

  it('مسیرهای تست‌نت صریحاً «ارزش صفر» هستند', () => {
    const btc = TESTNET_PATHS.bitcoin;
    assert.ok(btc.length >= 2);
    assert.ok(btc.every((p) => /ارزش/.test(p.reward)));
    assert.match(TESTNET_PATHS.note, /صفر/);
  });
});

describe('miningPayoutGuard — جملهٔ فارسی', () => {
  it('برای آدرس کاربر می‌گوید EVM است، نه بیت‌کوین', () => {
    const text = describePayoutGuard(analysePayoutAddress(USER_EVM, { asset: 'BTC' }));
    assert.match(text, /EVM/);
    assert.match(text, /نه بیت‌کوین/);
    assert.match(text, /قابل استفاده نیست/);
  });
});
