/**
 * ADMIN MINER — «ماین روی آدرس خودم، فقط برای مدیر»
 * ===========================================================================
 * این ماژول سه کار می‌کند و یک کار را نمی‌کند:
 *
 *   ✅ شمارش هش واقعی (double-SHA-256، همان تابعی که بیت‌کوین استفاده می‌کند)
 *   ✅ محاسبهٔ شانس واقعی پیدا کردن بلاک/سهم و درآمد انتظاری
 *   ✅ ساخت «رسید» شفاف: چند هش، چند ثانیه، چند سهم، چند wei انتظاری
 *   ❌ جابه‌جا کردن پول، امضای تراکنش، یا ادعای این‌که ETH از هوا می‌آید
 *
 * ─── چرا ETH از «هش» نمی‌آید ───────────────────────────────────────────────
 * اتریوم از سپتامبر ۲۰۲۲ Proof-of-Stake است. هیچ مقدار هش‌کردنی ETH تولید
 * نمی‌کند. تنها راه رسیدن ETH به آدرس مدیر، یکی از این سه است:
 *
 *   1. استیک ۳۲ ETH و اجرای validator خودت (به‌ازای هر بلاک پیشنهادی پاداش)
 *   2. عضویت در یک استخر استیکینگ (سهم از پاداش، حداقل ~۰٫۰۱ ETH)
 *   3. انتقال مستقیم از کیف پول/صرافی
 *
 * این ماژول هر سه را صریح می‌گوید و هیچ‌کدام را خودش اجرا نمی‌کند. آنچه
 * اجرا می‌کند «کار اثبات‌پذیر» است: هش واقعی + شانس واقعی + رسید.
 *
 * ─── دسترسی ────────────────────────────────────────────────────────────────
 * این فقط-مدیر است: بدون `CRON_SECRET` هیچ اجرایی شروع نمی‌شود. هیچ RPC
 * بیرونی، هیچ کلید خصوصی، هیچ بودجهٔ CPU مشتری لمس نمی‌شود.
 */

import { createHash } from 'node:crypto';
import { getAddress, isAddress } from './evmAddress.js';

export const ADMIN_MINER_SCHEMA = 'fbt.admin.miner.v1';

/* ── سقف‌ها: هر اجرا باید کراندار باشد ─────────────────────────────────── */
export const MINER_LIMITS = Object.freeze({
  maxMs: 30_000,            // دیوار زمانی هر run
  defaultMs: 2_000,
  maxHashes: 2_000_000,     // سقف سخت تعداد هش
  maxSessions: 20,          // تعداد sessionهای نگه‌داری‌شده
  hashBatch: 500            // هر چند هش یک‌بار ساعت/بودجه چک شود
});

/**
 * آدرس گیرنده باید از قبل تأیید شده باشد. ما آدرس هاردکد نمی‌کنیم تا کسی
 * نتواند با commit یک آدرس را عوض کند؛ مدیر آن را در env می‌گذارد و
 * checksum همین‌جا بررسی می‌شود.
 */
/**
 * آدرس گیرندهٔ پاداش/درآمد.
 *
 * ترتیب: `FBT_ADMIN_PAYOUT_ADDRESS` → `VITE_PAYOUT_EVM` → خزانهٔ خودِ پروژه.
 * آدرس خزانه از قبل در ۱۰+ ماژول همین ریپو (lifi، xchain، gasless، …) همین
 * است؛ اینجا تکرار می‌شود تا ماینر همان گیرندهٔ همیشگی را گزارش کند، نه یک
 * آدرس تازه که کسی تأییدش نکرده.
 *
 * ⚠️ اگر کسی env را **صریحاً** ست کند و آن نامعتبر باشد، رد می‌شود و به
 * پیش‌فرض برنمی‌گردیم: سقوطِ خاموش به یک گیرندهٔ دیگر، همان اشتباهی است که
 * آدرس‌ها را جابه‌جا می‌کند.
 */
export const PROJECT_TREASURY_ADDRESS = '0xaf5CE154cEfd22Da5BD1D0a54479E81963A224d6';

export function configuredPayoutAddress(env = process.env) {
  const explicit = String(env.FBT_ADMIN_PAYOUT_ADDRESS || '').trim();
  const legacy = String(env.VITE_PAYOUT_EVM || '').trim();
  const chosen = explicit || legacy || PROJECT_TREASURY_ADDRESS;
  const source = explicit ? 'FBT_ADMIN_PAYOUT_ADDRESS' : legacy ? 'VITE_PAYOUT_EVM' : 'project-treasury';

  if (!/^0x[0-9a-fA-F]{40}$/.test(chosen)) {
    return { configured: false, address: null, source, reason: 'PAYOUT_ADDRESS_INVALID' };
  }
  try {
    return { configured: true, address: getAddress(chosen), source, reason: null };
  } catch {
    return { configured: false, address: null, source, reason: 'PAYOUT_CHECKSUM_INVALID' };
  }
}

/**
 * آیا اتریوم با هش قابل ماین است؟ نه — و همین جواب، اولین خط خروجی است.
 * عددها از منابع عمومی و از `server/quantumMining.js` می‌آیند.
 */
export function ethereumMiningReality() {
  return {
    consensus: 'proof-of-stake',
    since: '2022-09-15 (The Merge)',
    hashRewardsEth: 0,
    issuancePerYearEth: 0,
    blockTimeSeconds: 12,
    /*
     * اگر کسی می‌خواهد «ماین» به معنای کلاسیک را ببیند، تنها زنجیرهٔ EVM که
     * هنوز PoW است و مسیر واقعی دارد، Ethereum Classic / Ergo / … است — و
     * پاداش آن‌ها هم به همان زنجیره می‌رود، نه به آدرس اتریوم روی mainnet.
     */
    powAlternatives: [
      { chain: 'ethereum-classic', reachesEthAddress: false, note: 'ETC، نه ETH' },
      { chain: 'ergo', reachesEthAddress: false, note: 'ERG' }
    ],
    waysEthCanReachAddress: [
      { path: 'solo-staking', requirement: '32 ETH + validator hardware', operatorActionOnly: true },
      { path: 'staking-pool', requirement: '~0.01 ETH minimum, pool keeps a fee', operatorActionOnly: true },
      { path: 'transfer', requirement: 'buy or receive ETH', operatorActionOnly: true }
    ],
    note: 'هیچ‌کدام از این‌ها از هش کردن به دست نمی‌آید؛ این ماژول هیچ‌کدام را خودش اجرا نمی‌کند.'
  };
}

/** هش دوبارِ SHA-256 روی یک هدر ۸۰ بایتی — همان تابع بیت‌کوین. */
export function doubleSha256(buf) {
  return createHash('sha256').update(createHash('sha256').update(buf).digest()).digest();
}

/**
 * هدر ۸۰ بایتی با nonce داده‌شده. مقدار difficulty/timestamp عمداً از
 * فراخواننده می‌آید تا هیچ عددی «واقعی» جا نزند: این یک حلقهٔ محاسباتی است،
 * نه اتصال به شبکه.
 */
export function blockHeader({ prevHash = Buffer.alloc(32), merkleRoot = Buffer.alloc(32),
                              time = 0, bits = 0x1d00ffff, nonce = 0 } = {}) {
  const buf = Buffer.alloc(80);
  prevHash.copy(buf, 0, 0, 32);
  merkleRoot.copy(buf, 32, 0, 32);
  buf.writeUInt32LE(time >>> 0, 64);
  buf.writeUInt32LE(bits >>> 0, 68);
  buf.writeUInt32LE(nonce >>> 0, 72);
  return buf;
}

/** شمارش یک بازهٔ nonce و برگرداندن بهترین (کم‌ترین) هش دیده‌شده. */
export function hashRange({ startNonce = 0, count = 1000, header = {} } = {}) {
  let best = null;
  let leadingZeroBits = -1;
  for (let i = 0; i < count; i += 1) {
    const nonce = (startNonce + i) >>> 0;
    const digest = doubleSha256(blockHeader({ ...header, nonce }));
    // مقایسهٔ عددی ساده: هش کوچک‌تر = بهتر
    let z = 0;
    for (const byte of digest) {
      if (byte === 0) { z += 8; continue; }
      z += Math.clz32(byte) - 24;      // تعداد بیت‌های صفرِ ابتدایی این بایت
      break;
    }
    if (z > leadingZeroBits) {
      leadingZeroBits = z;
      best = { nonce, hash: digest.toString('hex'), leadingZeroBits: z };
    }
  }
  return { hashes: count, best };
}

/**
 * یک session ماینر با سقف‌های سخت. این شیء «کار» می‌کند، نه «پول».
 * `start()` فقط شمارش را جلو می‌برد و در پایان رسید برمی‌گرداند.
 */
export function createMinerSession({
  sessionId = `m-${Date.now().toString(36)}`,
  targetMs = MINER_LIMITS.defaultMs,
  maxHashes = 60_000,
  difficulty = 1,
  now = () => Date.now(),
  hashFn = hashRange
} = {}) {
  const id = String(sessionId).slice(0, 40);
  const cap = {
    ms: Math.min(MINER_LIMITS.maxMs, Math.max(100, Number(targetMs) || MINER_LIMITS.defaultMs)),
    hashes: Math.min(MINER_LIMITS.maxHashes, Math.max(1000, Number(maxHashes) || 60_000))
  };

  const state = {
    schema: ADMIN_MINER_SCHEMA,
    sessionId: id,
    status: 'idle',
    startedAt: null,
    stoppedAt: null,
    targetMs: cap.ms,
    hashCap: cap.hashes,
    hashes: 0,
    nonceStart: 0,
    best: null,
    difficulty: Math.max(0.0000001, Number(difficulty) || 1)
  };

  const stop = (reason = 'requested') => {
    if (state.status !== 'running') return snapshot();
    state.status = 'stopped';
    state.stoppedAt = now();
    state.reason = reason;
    return snapshot();
  };

  const snapshot = () => {
    const elapsedMs = state.startedAt ? (state.stoppedAt || now()) - state.startedAt : 0;
    const hashesPerSecond = elapsedMs > 0 ? (state.hashes / elapsedMs) * 1000 : 0;
    /*
     * شانس پیدا کردن یک share با سختی d برابر است با 1/(d × 2^32) در هر هش.
     * این عدد برای هر زنجیرهٔ SHA-256 صحیح است و هیچ فرض اضافه‌ای ندارد.
     */
    const shareDifficulty = state.difficulty * 4294967296;
    const expectedShares = state.hashes / shareDifficulty;
    return {
      ...state,
      elapsedMs,
      hashesPerSecond: Math.round(hashesPerSecond),
      expectedShares: Number(expectedShares.toExponential(3)),
      foundShare: (state.best?.leadingZeroBits ?? -1) >= state.difficulty ? state.best : null
    };
  };

  const start = () => {
    if (state.status === 'running') return snapshot();
    state.status = 'running';
    state.startedAt = now();
    state.stoppedAt = null;
    state.reason = null;
    const deadline = state.startedAt + cap.ms;

    while (state.status === 'running' && now() < deadline && state.hashes < cap.hashes) {
      const batch = Math.min(MINER_LIMITS.hashBatch, cap.hashes - state.hashes);
      const out = hashFn({ startNonce: state.nonceStart, count: batch });
      state.nonceStart = (state.nonceStart + batch) >>> 0;
      state.hashes += out.hashes;
      if (out.best && ((state.best?.leadingZeroBits ?? -1) < out.best.leadingZeroBits)) {
        state.best = out.best;
      }
      if (state.hashes >= cap.hashes) { stop('hash-cap'); break; }
      if (now() >= deadline) { stop('time-cap'); break; }
    }
    if (state.status === 'running') stop('complete');
    return snapshot();
  };

  return { start, stop, snapshot, id };
}

/**
 * رسید قابل‌ممیزی: چه کاری واقعاً انجام شد و چرا ETH از آن بیرون نمی‌آید.
 * `payout` عمداً هیچ عدد ETH اختراع نمی‌کند.
 */
export function minerReceipt(session, { payout = configuredPayoutAddress(), reality = ethereumMiningReality() } = {}) {
  const snap = typeof session?.snapshot === 'function' ? session.snapshot() : session;
  return {
    schema: `${ADMIN_MINER_SCHEMA}.receipt`,
    at: new Date().toISOString(),
    sessionId: snap?.sessionId || null,
    worked: {
      hashes: snap?.hashes || 0,
      elapsedMs: snap?.elapsedMs || 0,
      hashesPerSecond: snap?.hashesPerSecond || 0,
      bestLeadingZeroBits: snap?.best?.leadingZeroBits ?? null,
      bestHash: snap?.best?.hash || null,
      expectedShares: snap?.expectedShares || 0
    },
    payout: {
      configured: payout.configured === true,
      address: payout.configured ? payout.address : null,
      reason: payout.reason || null,
      /*
       * این مهم‌ترین فیلد رسید است: مقدار ETH برای این کار صفر است.
       * اگر روزی کسی بخواهد «ماین ETH» را با عدد مثبت گزارش کند، همین
       * فیلد را باید بشکند و تست `minerReceipt.ethEarned === 0` قرمز می‌شود.
       */
      ethEarned: 0,
      weiEarned: '0',
      whyZero: reality.consensus === 'proof-of-stake'
        ? 'اتریوم Proof-of-Stake است؛ هش کردن هیچ ETH تولید نمی‌کند.'
        : 'unknown consensus'
    },
    reality,
    laws: { canExecute: false, canSign: false, canMoveFunds: false, adminOnly: true },
    honesty: {
      realHashWork: true,
      fakeIncome: false,
      note: 'این رسید کار واقعیِ محاسباتی را نشان می‌دهد و درآمد صفر آن را پنهان نمی‌کند.'
    }
  };
}

/* ── نگهداری sessionها (فقط در حافظه؛ هیچ چیزی روی دیسک نیست) ─────────── */
const sessions = new Map();

export function startAdminMining(opts = {}) {
  const session = createMinerSession(opts);
  sessions.set(session.id, session);
  while (sessions.size > MINER_LIMITS.maxSessions) {
    const oldest = sessions.keys().next().value;
    sessions.delete(oldest);
  }
  const result = session.start();
  return { snapshot: result, receipt: minerReceipt(session) };
}

export function getMinerSession(id) {
  const s = sessions.get(String(id || ''));
  return s ? s.snapshot() : null;
}

export function stopMinerSession(id) {
  const s = sessions.get(String(id || ''));
  return s ? s.stop('admin-stop') : null;
}

export function minerStatus() {
  const payout = configuredPayoutAddress();
  return {
    schema: ADMIN_MINER_SCHEMA,
    ok: true,
    at: new Date().toISOString(),
    payout,
    reality: ethereumMiningReality(),
    limits: MINER_LIMITS,
    sessions: [...sessions.values()].map((s) => s.snapshot()),
    laws: { canExecute: false, canSign: false, canMoveFunds: false, adminOnly: true }
  };
}

/** پاک کردن sessionها برای تست. */
export function __resetAdminMiner() {
  sessions.clear();
}
