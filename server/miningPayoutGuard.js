/**
 * MINING PAYOUT GUARD — «این آدرس برای دریافت پاداش ماین کدام شبکه است؟»
 * ===========================================================================
 * این ماژول پول جابه‌جا نمی‌کند و ماین هم نمی‌کند. تنها کاری که می‌کند این
 * است که اگر کسی یک آدرس داد، **قبل از** هر عملی بگوید:
 *
 *   ۱. آدرس معتبر است یا نه (checksum، نه فقط ظاهر)
 *   ۲. متعلق به کدام شبکه/دارایی است
 *   ۳. ماینینگ آن دارایی «کوانتومی» و «رایگان» هست یا نه
 *   ۴. اگر پاداشی تولید شد، چه زنجیره‌ای می‌تواند آن را تحویل دهد
 *
 * ─── چرا لازم است ──────────────────────────────────────────────────────────
 * آدرس EVM (۰x…) روی بیت‌کوین قابل‌استفاده نیست. اگر کسی آدرس EVM بدهد و
 * انتظار BTC داشته باشد، دو چیز بد ممکن است: هیچ‌چیز واریز نمی‌شود، یا پاداش
 * به آدرسی می‌رود که کنترلش با او نیست. این ماژول همان لحظه، با جملهٔ
 * صریح، جلوی این را می‌گیرد.
 *
 * ─── قوانین سخت (همان دیوار پروژه) ─────────────────────────────────────────
 *   · canExecute / canSign / canMoveFunds همیشه false
 *   · هیچ کلید خصوصی‌ای خوانده، تولید یا نگهداری نمی‌شود
 *   · هیچ درخواست شبکه‌ای در این ماژول نیست
 *   · هیچ ادعای «ماین رایگان» بدون GPU/سخت‌افزار و بدون حساب استخر پذیرفته نمی‌شود
 */

import { getAddress, isAddress } from './evmAddress.js';

export const PAYOUT_GUARD_SCHEMA = 'fbt.mining.payout-guard.v1';

/** آیا این شکل آدرس، بیت‌کوین است؟ (bc1… / 1… / 3… با طول درست) */
export function looksLikeBitcoin(address) {
  const a = String(address || '').trim();
  if (/^(bc1)[02-9ac-hj-np-z]{11,71}$/i.test(a)) return 'segwit';
  if (/^[13][a-km-zA-HJ-NP-Z1-9]{25,34}$/.test(a)) return 'legacy';
  return null;
}

/**
 * تحلیل آدرس. خروجی همیشه شامل `safeToProceed:false` است مگر آدرس معتبر و
 * شبکه‌اش با داراییِ درخواستی یکی باشد — و حتی آن‌وقت هم اجرا مجاز نیست.
 */
export function analysePayoutAddress(address, { asset = 'BTC', network = null } = {}) {
  const raw = String(address || '').trim();
  const wanted = String(asset || 'BTC').toUpperCase();
  const result = {
    schema: PAYOUT_GUARD_SCHEMA,
    at: new Date().toISOString(),
    input: { address: raw.slice(0, 80), asset: wanted },
    detected: null,
    checksumValid: null,
    addressOk: false,
    matchesRequestedAsset: false,
    mining: null,
    safeToProceed: false,
    laws: { canExecute: false, canSign: false, canMoveFunds: false, noAdvice: true }
  };

  if (!raw) {
    result.reason = 'NO_ADDRESS';
    result.message = 'آدرسی داده نشده است.';
    return result;
  }

  const btcForm = looksLikeBitcoin(raw);
  if (btcForm) {
    result.detected = { chain: 'bitcoin', form: btcForm };
    result.checksumValid = null;              // بدون کتابخانهٔ bech32 ادعا نمی‌کنیم
    result.matchesRequestedAsset = wanted === 'BTC';
    result.reason = 'BITCOIN_ADDRESS_SHAPE_OK_CHECKSUM_UNVERIFIED';
    result.message =
      'این آدرس شکل بیت‌کوین دارد. checksum در این ماژول بررسی نشده؛ پیش از هر واریزی ' +
      'با /api/btc/address/:addr خودِ پروژه تأییدش کن.';
  } else if (isAddress(raw) || /^0x[0-9a-fA-F]{40}$/.test(raw)) {
    /* شکل هگز ۴۰ کاراکتری کافی است تا «EVM است» را بگوییم؛ اما معتبر بودن
       فقط با checksum ثابت می‌شود — و آدرس mixed-caseِ بد-checksum همان
       اشتباه تایپی است که نباید هرگز پول به آن برود. */
    let checksummed = null;
    try {
      checksummed = getAddress(raw);         // EIP-55؛ آدرس mixed-case بد-checksum پرتاب می‌کند
    } catch {
      checksummed = null;
    }
    result.detected = { chain: 'evm', checksummed };
    result.checksumValid = checksummed !== null;
    result.matchesRequestedAsset = ['ETH', 'USDT', 'USDC', 'EVM', 'BASE', 'ARBITRUM', 'POLYGON'].includes(wanted);
    if (!checksummed) {
      result.reason = 'EVM_CHECKSUM_INVALID';
      result.message = 'آدرس EVM است ولی checksum (EIP-55) درست نیست؛ احتمال غلط تایپی.';
    } else if (wanted === 'BTC') {
      result.reason = 'ADDRESS_IS_EVM_NOT_BITCOIN';
      result.message =
        'این آدرس یک حساب EVM است (۰x…) روی اتریوم/بیس/آربیتروم و …، نه بیت‌کوین. ' +
        'هیچ پاداش BTC به آن واریز نمی‌شود؛ آدرس بیت‌کوین یا bc1… یا 1…/3… است.';
    } else {
      result.reason = 'EVM_ADDRESS_OK';
      result.message = `آدرس EVM معتبر است (checksum: ${checksummed}).`;
    }
  } else {
    result.reason = 'UNRECOGNISED_ADDRESS';
    result.message = 'این رشته نه آدرس بیت‌کوین است و نه آدرس EVM معتبر.';
  }

  result.mining = miningVerdictFor(wanted, result.detected?.chain || null);

  /*
   * دو سؤال جداست و عمداً دو فیلد دارد:
   *   addressOk   : آیا این آدرس می‌تواند همین دارایی را «دریافت» کند؟
   *   safeToProceed: آیا می‌تواند پاداش «ماین» بگیرد؟ (تقریباً همیشه نه)
   * اگر یکی را با دیگری قاطی کنیم، یا آدرس سالم را رد می‌کنیم یا ماین
   * غیرممکن را مجاز نشان می‌دهیم.
   */
  result.addressOk =
    result.matchesRequestedAsset &&
    (result.detected?.chain === 'bitcoin' ? result.checksumValid !== false : result.checksumValid === true);
  result.safeToProceed = result.addressOk && result.mining?.blocked !== true;

  return result;
}

/**
 * حکم ماینینگ برای یک دارایی. اعداد از `server/quantumMining.js` و منابع
 * عمومی می‌آیند؛ این تابع هیچ عدد تازه‌ای اختراع نمی‌کند.
 */
export function miningVerdictFor(asset, chain) {
  const a = String(asset || '').toUpperCase();
  if (a === 'BTC') {
    return {
      asset: 'BTC',
      quantumFeasible: false,
      freeMiningPossible: false,
      blocked: true,
      why: [
        'Grover فقط جذر می‌دهد؛ سختی امروز ۲^۷۹ هش بر بلاک است.',
        'سود یک ماشین کوانتومی خوش‌بینانه ~−۱۱۹ دلار در روز در برابر ASIC '+'+۶٫۹۶ دلار.',
        '۵۱٪ شبکه با حد خوش‌بینانه ۲٫۱×۱۰⁷ ماشین لازم دارد؛ با ترتیب Grover ۷×۱۰¹³.',
        'استخراج در Colab ممنوع است و حساب را محدود می‌کند.'
      ]
    };
  }
  if (chain === 'evm' || ['ETH', 'USDT', 'USDC'].includes(a)) {
    return {
      asset: a,
      quantumFeasible: false,
      freeMiningPossible: false,
      blocked: true,
      why: [
        'اتریوم از سپتامبر ۲۰۲۲ Proof-of-Stake است؛ ماینینگ GPU/کوانتوم دیگر وجود ندارد.',
        'توکن‌های ERC-20 (USDT/USDC) دارایی بدهی‌اند، نه چیزی که «ماین» شود.',
        'تنها راه رسیدن به این آدرس، انتقال از کیف پول خودت یا دریافت از یک سرویس است — نه استخراج.'
      ]
    };
  }
  return {
    asset: a || 'UNKNOWN',
    quantumFeasible: false,
    freeMiningPossible: false,
    blocked: true,
    why: ['برای این دارایی مسیر ماینینگِ رایگانِ شناخته‌شده‌ای وجود ندارد.']
  };
}

/**
 * مسیرهای واقعی و رایگانِ *تست* (نه درآمد): فقط برای این‌که کسی که می‌خواهد
 * «ماین را ببیند» بداند کجا می‌تواند بدون هزینه و بدون ریسک لمسش کند.
 */
export const TESTNET_PATHS = Object.freeze({
  bitcoin: [
    { net: 'signet', faucet: 'https://signetfaucet.com', reward: 'BTC تستی — ارزش مالی ندارد' },
    { net: 'testnet4', faucet: 'https://mempool.space/testnet4/faucet', reward: 'tBTC — ارزش مالی ندارد' }
  ],
  ethereum: [
    { net: 'sepolia', faucet: 'https://sepoliafaucet.com', reward: 'ETH تستی' }
  ],
  note: 'پاداش تست‌نت از نظر اقتصادی صفر است؛ همان چیزی که «ماین رایگان» را غیرممکن می‌کند، ارزشمندبودن است.'
});

/** یک جملهٔ فارسی برای چت/UI. */
export function describePayoutGuard(result = analysePayoutAddress('')) {
  const head = result.detected
    ? `${result.input.address.slice(0, 12)}… → شبکهٔ ${result.detected.chain}`
    : 'آدرس شناسایی نشد';
  const verdict = result.safeToProceed ? 'برای دریافت پاداش قابل استفاده است' : 'قابل استفاده نیست';
  const why = result.mining?.why?.[0] || result.message || '';
  return `${head}؛ ${verdict}. ${result.message || ''} ${why}`.replace(/\s+/g, ' ').trim();
}
