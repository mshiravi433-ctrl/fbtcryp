/**
 * FBT INTENT AI — VENUE EXECUTORS (the autonomy core, layer 1 of 4)
 * ---------------------------------------------------------------------------
 * User report that produced this file:
 *   «الان وقت می‌بره به صفحات خودش، به صورت اتوماسیون نمی‌تونه هیچ‌کدام خرید و
 *    فروش سهام و فیوچرز و فارم، سواپ و وام را انجام بده و فقط می‌بره صفحه مورد
 *    نظر و اتوماسیون انجام نمی‌ده.»
 *
 * The diagnosis was structural, not cosmetic. `executionRuntime.runAction`
 * walks a real state machine (validate → quote → allowance → simulate → sign →
 * broadcast → confirm), but every action was handed the SAME hook set —
 * `buildBrowserHooks` in browserExecution.js — and every function in that set
 * is a swap function (`getQuote` from lib/swap.js, `executeSwap` from
 * lib/swap.js). A FARM or LEND action therefore reached QUOTING, found no
 * `from`/`to` pair, and died with VALIDATION_FAILED before anything could be
 * signed. The chat fell back to the only thing left: a link to the page.
 *
 * This file is the missing half. A VENUE EXECUTOR is the single object that
 * knows how to turn one abstract action into one real signature at one real
 * venue, using the app's OWN trading primitives — never a re-implementation:
 *
 *   swap-evm     → lib/swap.js            (getQuote / needsApproval / executeSwap)
 *   lend-aave    → lib/lending.js         (reviewed supply / borrow — nothing else)
 *   aave-base    → lib/defi/aaveV3Base.js (buildSupplyPlan — the verified USDC pool)
 *   perp-velo    → lib/velocityTrade.js   (open / close / tp-sl)
 *   equity-sol   → lib/solana.js + lib/solanaAssets (the Stocks screen's own buy path)
 *
 * Executors return HOOKS, not transactions. That is deliberate: the existing
 * fail-closed state machine stays the only path to `CONFIRMED`, so a lending
 * deposit and a perp open are held to exactly the same bar as a swap — no
 * receipt, no success. Every primitive is injected (`drivers`), which is what
 * keeps the Node probes network-free while the browser binds ethers / the
 * Solana adapter for real.
 */

import { equityOperation } from './equityOrder.js';

export const VENUE_EXECUTOR_SCHEMA = 'fbt.ai-venue-executor.v1';

/* ── helpers ────────────────────────────────────────────────────────────── */

const upper = (v) => String(v ?? '').toUpperCase();
const finiteOrNull = (value) => (
  value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
    ? Number(value)
    : null
);

/** Every action the AI can emit, normalised once, read by every executor. */
export function normalizeVenueAction(action = {}) {
  const type = upper(action.type || action.kind || action.op || 'SWAP');
  const venueHint = action.venue ? String(action.venue) : null;
  const chainId = finiteOrNull(action.chainId);
  const symbol = action.asset || action.symbol || action.token
    || action.to || action.toSymbol || action.from || action.fromSymbol || null;
  const amountUsd = finiteOrNull(action.amountUsd);
  const amount = finiteOrNull(action.amount);
  return {
    raw: action,
    type,
    venue: venueHint,
    chainId,
    symbol,
    amountUsd,
    amount,
    amountUnit: action.amountUnit || null,
    parameters: action.parameters && typeof action.parameters === 'object' ? action.parameters : {},
    from: action.from || action.fromSymbol || null,
    to: action.to || action.toSymbol || null,
    side: upper(action.side) === 'SHORT' ? 'short' : (action.side ? 'long' : null),
    leverage: finiteOrNull(action.leverage),
    marketIndex: finiteOrNull(action.marketIndex),
    mint: action.mint || null,
    slippage: finiteOrNull(action.slippage),
    stopLossPct: finiteOrNull(action.stopLossPct),
    takeProfitPct: finiteOrNull(action.takeProfitPct)
  };
}

function fail(code, detail = null) {
  return { ok: false, code, detail };
}

function firstAddress(wallet) {
  return wallet?.address || wallet?.evmAddresses?.[0] || null;
}

/** Native balance in integer wei, read from the chain — or null when it cannot
 *  be proven. Never a cached UI number: the wallet context holds ether as a
 *  float, and a gas-floor check must not run on a rounded float. */
async function readNativeWei(provider, owner) {
  try {
    if (typeof provider?.getBalance !== 'function') return null;
    const wei = BigInt(await provider.getBalance(owner));
    return wei >= 0n ? wei : null;
  } catch { return null; }
}

function isUserReject(err) {
  return Number(err?.code) === 4001 || /user\s*(rejected|denied|cancell?ed)/i.test(String(err?.message || ''));
}

const rejectCode = (err) => (isUserReject(err) ? 'USER_REJECTED' : null);

/* ── Solana receipts ──────────────────────────────────────────────────────
   A Solana signature is NOT a receipt. The runtime's no-receipt-no-success
   rule (executionStateMachine.isSuccessfulReceipt) accepts a confirmed Solana
   signature only when it carries a slot or a confirmation count, so this
   builder refuses to invent either: no slot and no count means
   NO_RECEIPT_SOURCE, and the action ends CONFIRMATION_FAILED. That is the
   honest outcome for "we broadcast it and could not prove it landed", and it
   is why a perp or equity fill cannot be reported as a success on a guess.
   ──────────────────────────────────────────────────────────────────────── */

async function confirmSolana(confirmFn, txHash) {
  if (typeof confirmFn !== 'function') return { ok: false, code: 'NO_RECEIPT_SOURCE' };
  try {
    const value = await confirmFn(txHash);
    if (!value || value.ok === false) return { ok: false, code: value?.code || 'CONFIRMATION_FAILED', detail: value?.detail || null };
    return { ok: true, value };
  } catch (err) {
    return { ok: false, code: 'CONFIRMATION_FAILED', detail: String(err?.message || '').slice(0, 120) };
  }
}

function solanaReceipt(confirmed, txHash) {
  if (!confirmed?.ok) return { ok: false, code: confirmed?.code || 'CONFIRMATION_FAILED', detail: confirmed?.detail || null };
  const value = confirmed.value || {};
  const slot = Number.isFinite(Number(value.slot)) ? Number(value.slot) : null;
  const confirmations = Number.isFinite(Number(value.confirmations)) ? Number(value.confirmations) : null;
  if (slot == null && !(confirmations > 0)) return { ok: false, code: 'NO_RECEIPT_SOURCE' };
  const failed = value.err != null || value.error != null;
  const receipt = {
    status: failed ? 'FAILED' : 'CONFIRMED',
    signature: txHash,
    txHash,
    confirmed: !failed,
    slot,
    confirmations,
    err: value.err ?? value.error ?? null
  };
  return { ok: !failed, status: failed ? 'FAILED' : 'CONFIRMED', txHash, receipt, confirmed: !failed };
}

/* ── what a hook is allowed to read ────────────────────────────────────────
   The runtime hands every hook a NORMALISED action: executionStateMachine
   keeps a fixed shape. It now preserves the reviewed-venue fields (`venue`,
   `protocol`, `market`, `op`, `parameters`, `amountUnit`) — a lending review's
   terms travel in them — but still drops the per-venue extras (`marketIndex`,
   `side`, `mint`, `leverage`). The venue planner needs those, so each hook
   closure reads the ORIGINAL action and overlays only the fields the runtime
   is authoritative for (amount, chain, the quote it just fetched).
   Without this, a perp open would reach the planner with no market index and
   die as MARKET_NOT_LISTED — a correct-looking failure with a wrong cause.
   ──────────────────────────────────────────────────────────────────────── */

function venueSource(original = {}, act = {}) {
  const out = { ...original };
  for (const key of ['amount', 'amountUsd', 'chainId', 'quote', 'type', 'asset', 'symbol']) {
    if (act?.[key] != null) out[key] = act[key];
  }
  return out;
}

/* ══════════════════════════════════════════════════════════════════════════
   EXECUTOR 1 — EVM swap (the venue that already worked; kept first so the
   default path is byte-identical to the pre-autonomy behaviour)
   ══════════════════════════════════════════════════════════════════════════ */

const swapEvmExecutor = {
  id: 'swap-evm',
  title: 'EVM swap (aggregator)',
  kinds: ['SWAP', 'BUY', 'SELL', 'CONVERT'],
  chains: null, // any EVM chain the aggregator answers for
  requiresEvm: true,
  /** The swap venue runs on the caller's own hooks, so it needs no driver. */
  hasDrivers: () => true,

  matches(action, norm) {
    if (norm.venue && norm.venue !== this.id) return false;
    if (!norm.from || !norm.to) return false;
    // Solana-only pairs belong to equity-sol / the Solana swap venue.
    if (norm.raw.network === 'solana' || norm.raw.chain === 'solana') return false;
    return this.kinds.includes(norm.type);
  },

  probe({ action, norm, wallet, drivers }) {
    if (!drivers?.swap?.getQuote) return fail('NO_SWAP_DRIVER');
    if (!wallet?.connected) return fail('WALLET_REQUIRED');
    if (!norm.from || !norm.to) return fail('PAIR_REQUIRED', 'from/to missing');
    if (!(norm.amountUsd > 0) && !(norm.amount > 0)) return fail('AMOUNT_REQUIRED');
    const token = drivers.swap.getToken?.(norm.chainId || wallet.chainId, norm.to);
    if (!token) return fail('TOKEN_NOT_LISTED', norm.to);
    return { ok: true, code: 'READY' };
  },

  /** The runtime already knows how to swap — reuse the browser hooks as-is. */
  hooks() {
    return {}; // empty merge = the caller's own (swap) hooks stay authoritative
  }
};

/* ══════════════════════════════════════════════════════════════════════════
   EXECUTOR 2 — Aave v3 lending (supply / borrow), live-reviewed only
   ══════════════════════════════════════════════════════════════════════════
   Only the two operations the chat can REVIEW are executable here: a supply
   (LEND/SUPPLY) and a borrow. Both refuse to sign unless the action carries
   the review the user confirmed — exact token amount and unit, the oracle
   price, the variable rate and, for a borrow, the projected health factor —
   and every one of those is read AGAIN from the pool immediately before the
   wallet is asked for a signature. A paused/frozen/partial reserve, a stale or
   missing oracle price, an unverifiable balance, capacity, liquidity, cap or
   health factor all fail closed with a named code; nothing is defaulted.

   FARM, DEPOSIT and YIELD_SWEEP are deliberately NOT here: a single-asset Aave
   supply is not an LP/farm position, so those never reach this venue.
   REPAY/WITHDRAW have no reviewed chat flow yet, so they have no executor.
   ══════════════════════════════════════════════════════════════════════════ */

const LEND_OPS = Object.freeze({
  SUPPLY: 'supply',
  LEND: 'supply',
  BORROW: 'borrow'
});

/** How long a confirmed review stays usable. The executor re-reads live state
 *  and compares it anyway; this only bounds how stale the user's view can be. */
export const LENDING_REVIEW_TTL_MS = 5 * 60_000;
const REVIEW_FUTURE_SKEW_MS = 60_000;
const PRICE_TOLERANCE_PCT = 1;
const MIN_PROJECTED_HEALTH_FACTOR = 1.2;
const CAPACITY_MARGIN = 0.99;
const RESERVE_STALE_AFTER_SECONDS = 3600;
const EVM_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

const asBig = (value) => {
  if (value === null || value === undefined || value === '') return null;
  try { return BigInt(value); } catch { return null; }
};

/**
 * The terms the user confirmed, read off the action. Anything missing means the
 * action was never reviewed in chat, so the executor refuses rather than
 * inventing a baseline to compare against.
 */
function lendingReviewTerms(norm, op, symbol, now = Date.now()) {
  const p = norm.parameters || {};
  if (p.requireLiveRateReview !== true) return fail('LENDING_REVIEW_REQUIRED', 'NO_REVIEW');
  if (!norm.amountUnit || upper(norm.amountUnit) !== upper(symbol)) return fail('LENDING_REVIEW_REQUIRED', 'AMOUNT_UNIT');
  const reviewedAt = finiteOrNull(p.reviewedAt);
  if (reviewedAt == null || reviewedAt <= 0) return fail('LENDING_REVIEW_REQUIRED', 'REVIEWED_AT');
  if (reviewedAt > now + REVIEW_FUTURE_SKEW_MS || now - reviewedAt > LENDING_REVIEW_TTL_MS) return fail('LENDING_REVIEW_EXPIRED');
  const priceUsd = finiteOrNull(p.reviewedPriceUsd);
  const ratePct = finiteOrNull(op === 'borrow' ? p.reviewedBorrowApyPct : p.reviewedSupplyApyPct);
  if (priceUsd == null || priceUsd <= 0 || ratePct == null || ratePct < 0) return fail('LENDING_REVIEW_REQUIRED', 'REVIEWED_TERMS');
  const terms = { ok: true, reviewedAt, priceUsd, ratePct, healthFactor: null, availableBorrowsUsd: null };
  if (op === 'borrow') {
    terms.healthFactor = finiteOrNull(p.reviewedProjectedHealthFactor);
    terms.availableBorrowsUsd = finiteOrNull(p.reviewedAvailableBorrowsUsd);
    if (terms.healthFactor == null || terms.healthFactor <= 0
      || terms.availableBorrowsUsd == null || terms.availableBorrowsUsd <= 0) {
      return fail('LENDING_REVIEW_REQUIRED', 'REVIEWED_RISK');
    }
  }
  return terms;
}

/**
 * Re-read everything the confirmed review depended on and refuse on any doubt.
 * Used by BOTH lending venues, so the generic pool and the verified Base
 * adapter are held to one bar.
 */
async function revalidateLendingAction({ action, norm, wallet, drivers, op, asset, chainId }) {
  const L = drivers?.lending;
  if (!L?.readReserve || !L?.readOraclePrices || !L?.toUnits) return fail('NO_LENDING_DRIVER');
  const owner = firstAddress(wallet);
  if (!owner) return fail('WALLET_REQUIRED');

  const terms = lendingReviewTerms(norm, op, asset.symbol);
  if (!terms.ok) return terms;
  if (action?.market && EVM_ADDRESS_RE.test(String(action.market))
    && String(action.market).toLowerCase() !== String(asset.address || '').toLowerCase()) {
    return fail('ASSET_MISMATCH');
  }

  const provider = await drivers.wallet?.getReadProvider?.(chainId);
  if (!provider) return fail('NO_PROVIDER');

  let reserve = null;
  try { reserve = await L.readReserve({ provider, chainId, asset }); } catch { reserve = null; }
  if (reserve?.ok !== true || reserve.listed !== true) return fail('RESERVE_UNAVAILABLE', reserve?.reason || null);
  if (reserve.status !== 'active') return fail(reserve.status === 'paused' ? 'RESERVE_PAUSED' : 'RESERVE_NOT_ACTIVE', reserve.status || null);
  if (reserve.dataStatus !== 'live') return fail('RESERVE_DATA_PARTIAL');
  const reserveAge = Math.floor(Date.now() / 1000) - Number(reserve.lastUpdateTimestamp);
  if (!Number.isFinite(reserveAge) || reserveAge < -60 || reserveAge > RESERVE_STALE_AFTER_SECONDS) return fail('RATE_STALE');
  const decimals = Number(reserve.decimals);
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36
    || reserve.decimalsMatch === false || decimals !== Number(asset.decimals)) {
    return fail('DECIMALS_UNVERIFIED');
  }

  let oracle = null;
  try {
    oracle = await L.readOraclePrices({ provider, chainId, assets: [asset], reserves: { [asset.id]: reserve } });
  } catch { oracle = null; }
  const priced = oracle?.prices?.[asset.id] || null;
  if (oracle?.ok !== true || oracle.status !== 'ok' || priced?.valid !== true || priced?.stale === true) {
    return fail('ORACLE_PRICE_UNAVAILABLE', oracle?.reason || priced?.reason || null);
  }
  const priceUsd = Number(priced.priceUsd);
  if (!Number.isFinite(priceUsd) || priceUsd <= 0) return fail('ORACLE_PRICE_UNAVAILABLE');
  if (Math.abs(priceUsd - terms.priceUsd) / terms.priceUsd * 100 > PRICE_TOLERANCE_PCT) {
    return fail('QUOTE_CHANGED', 'ORACLE_PRICE_MOVED');
  }
  const liveRate = finiteOrNull(op === 'borrow' ? reserve.borrowApyPct : reserve.supplyApyPct);
  if (liveRate == null) return fail('LENDING_RATE_UNAVAILABLE');
  if (Math.abs(liveRate - terms.ratePct) > Math.max(0.05, Math.abs(terms.ratePct) * 0.05)) {
    return fail('QUOTE_CHANGED', 'LENDING_RATE_MOVED');
  }
  if (op === 'borrow' && reserve.borrowingEnabled !== true) return fail('BORROW_DISABLED');

  /* The amount is the exact decimal string the user confirmed. `toUnits`
     truncates extra digits, so precision is checked first — nothing is rounded. */
  const amountText = String(action?.amount ?? '').trim();
  if (!/^\d+(\.\d+)?$/.test(amountText)) return fail('AMOUNT_REQUIRED');
  if ((amountText.split('.')[1] || '').length > decimals) return fail('AMOUNT_PRECISION_INVALID');
  const amountWei = asBig(L.toUnits(amountText, decimals));
  if (amountWei == null || amountWei <= 0n) return fail('AMOUNT_PRECISION_INVALID');
  const amountUsd = Number(amountText) * priceUsd;
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) return fail('ORACLE_PRICE_UNAVAILABLE');
  if (norm.amountUsd != null && Math.abs(amountUsd - norm.amountUsd) > Math.max(0.01, norm.amountUsd * 0.01)) {
    return fail('QUOTE_CHANGED', 'AMOUNT_USD_MOVED');
  }

  if (op === 'supply') {
    let position = null;
    try { position = await L.readAssetPosition?.({ provider, chainId, asset, user: owner, reserve }); } catch { position = null; }
    const balanceWei = position?.ok === true ? asBig(position.walletWei) : null;
    if (balanceWei == null) return fail('BALANCE_UNVERIFIED');
    if (balanceWei < amountWei) return fail('INSUFFICIENT_FUNDS');
    if (reserve.supplyCapWei != null) {
      const cap = asBig(reserve.supplyCapWei);
      const supplied = asBig(reserve.totalSupplyWei);
      if (cap == null || supplied == null) return fail('SUPPLY_CAP_UNVERIFIED');
      if (supplied + amountWei > cap) return fail('SUPPLY_CAP_EXCEEDED');
    }
    return { ok: true, owner, provider, reserve, decimals, priceUsd, amountText, amountWei, amountUsd, terms };
  }

  /* borrow — capacity, liquidity, caps and health factor all come from the pool */
  let account = null;
  try { account = await L.readUserAccount?.({ provider, chainId, user: owner }); } catch { account = null; }
  if (account?.ok !== true) return fail('BORROW_POSITION_UNAVAILABLE');
  const collateralUsd = finiteOrNull(account.totalCollateralUsd);
  const debtUsd = finiteOrNull(account.totalDebtUsd);
  const capacityUsd = finiteOrNull(account.availableBorrowsUsd);
  const thresholdPct = finiteOrNull(account.liquidationThresholdPct);
  if (collateralUsd == null || debtUsd == null || capacityUsd == null || thresholdPct == null
    || collateralUsd <= 0 || debtUsd < 0 || capacityUsd <= 0 || thresholdPct <= 0) {
    return fail('BORROW_CAPACITY_UNAVAILABLE');
  }
  if (amountUsd > capacityUsd * CAPACITY_MARGIN) return fail('BORROW_LIMIT_EXCEEDED');
  const liquidityWei = asBig(reserve.availableLiquidityWei);
  if (liquidityWei == null || liquidityWei <= 0n) return fail('BORROW_LIQUIDITY_UNAVAILABLE');
  if (amountWei > liquidityWei) return fail('BORROW_LIQUIDITY_EXCEEDED');
  if (reserve.borrowCapWei != null) {
    const cap = asBig(reserve.borrowCapWei);
    const debt = asBig(reserve.totalDebtWei);
    if (cap == null || debt == null) return fail('BORROW_CAP_UNVERIFIED');
    if (debt + amountWei > cap) return fail('BORROW_CAP_EXCEEDED');
  }
  const projectedHealthFactor = (collateralUsd * (thresholdPct / 100)) / (debtUsd + amountUsd);
  if (!Number.isFinite(projectedHealthFactor) || projectedHealthFactor < MIN_PROJECTED_HEALTH_FACTOR) {
    return fail('HEALTH_FACTOR_TOO_LOW');
  }
  if (projectedHealthFactor < terms.healthFactor - 0.05 || capacityUsd < terms.availableBorrowsUsd * 0.95) {
    return fail('QUOTE_CHANGED', 'BORROW_RISK_MOVED');
  }
  return {
    ok: true, owner, provider, reserve, decimals, priceUsd, amountText, amountWei, amountUsd, terms,
    projectedHealthFactor, availableBorrowsUsd: capacityUsd
  };
}

/** A signer proven to be on `chainId` (never the React chain label) — or why not. */
async function signerOnChain(drivers, chainId) {
  const walletApi = drivers?.wallet;
  if (typeof walletApi?.getSignerForChain !== 'function') return { ok: false, code: 'CHAIN_UNVERIFIED' };
  try {
    const out = await walletApi.getSignerForChain(chainId);
    if (!out?.ok || !out.signer) return { ok: false, code: out?.code || 'NO_SIGNER' };
    return out;
  } catch (err) {
    return { ok: false, code: isUserReject(err) ? 'USER_REJECTED' : 'CHAIN_SWITCH_FAILED' };
  }
}

/** The signer must be the account the review and the balance reads were for. */
async function signerMatchesAccount(signer, account) {
  let address = null;
  try { address = typeof signer?.getAddress === 'function' ? await signer.getAddress() : signer?.address; } catch { address = null; }
  return Boolean(address && account && String(address).toLowerCase() === String(account).toLowerCase());
}

const lendAaveExecutor = {
  id: 'lend-aave',
  title: 'Aave v3 lending (reviewed supply / borrow)',
  kinds: Object.keys(LEND_OPS),
  chains: [1, 10, 56, 137, 8453, 42161, 43114],
  requiresEvm: true,
  hasDrivers: (drivers) => Boolean(drivers?.lending?.runLendingPlan),

  matches(action, norm) {
    if (norm.venue && norm.venue !== this.id) return false;
    return Boolean(LEND_OPS[norm.type]);
  },

  probe({ action, norm, wallet, drivers }) {
    const L = drivers?.lending;
    if (!L) return fail('NO_LENDING_DRIVER');
    const chainId = norm.chainId;
    if (chainId == null) return fail('CHAIN_REQUIRED');
    if (!L.lendingVenue?.(chainId)) return fail('VENUE_UNSUPPORTED_CHAIN', chainId);
    const assets = L.lendingAssetsFor?.(chainId) || [];
    const asset = assets.find((a) => upper(a.symbol) === upper(norm.symbol));
    if (!asset) return fail('ASSET_NOT_LISTED', `${norm.symbol} on ${chainId}`);
    if (!wallet?.connected) return fail('WALLET_REQUIRED');
    if (!(norm.amount > 0)) return fail('AMOUNT_REQUIRED');
    return { ok: true, code: 'READY', asset, chainId };
  },

  /**
   * Re-verify the confirmed review against the pool and build the exact steps.
   * Nothing here is signed; a failure names the one thing that could not be
   * proven, and the action goes no further.
   */
  async plan({ action, norm, wallet, drivers }) {
    const probe = this.probe({ action, norm, wallet, drivers });
    if (!probe.ok) return probe;
    const L = drivers.lending;
    const { asset, chainId } = probe;
    const op = LEND_OPS[norm.type];

    const live = await revalidateLendingAction({ action, norm, wallet, drivers, op, asset, chainId });
    if (!live.ok) return live;

    let allowanceWei = null;
    if (op === 'supply') {
      try { allowanceWei = await L.readAllowance?.({ provider: live.provider, chainId, asset, owner: live.owner }); }
      catch { allowanceWei = null; }
    }
    if (typeof L.buildLendingPlan !== 'function') return fail('PLAN_BUILD_FAILED');
    /* A borrow never adds collateral on this path: only the reviewed leg runs. */
    const built = L.buildLendingPlan({
      action: op, asset, amount: live.amountText, collateral: null, allowanceWei, decimals: live.decimals
    });
    if (!built || built.ok === false) return fail(built?.error || 'PLAN_BUILD_FAILED');
    const steps = Array.isArray(built.steps) ? built.steps : [];
    const allowed = op === 'supply' ? ['approve', 'supply'] : ['borrow'];
    const finalStep = steps[steps.length - 1];
    if (!steps.length || !steps.every((s) => allowed.includes(s?.id))
      || finalStep?.id !== op || String(finalStep.amountWei) !== String(live.amountWei)
      || steps.some((s) => s.id === 'approve' && String(s.amountWei) !== String(live.amountWei))) {
      return fail('PLAN_MISMATCH');
    }

    return {
      ok: true,
      code: 'PLAN_READY',
      venue: this.id,
      op,
      chainId,
      asset,
      amount: live.amountText,
      amountUsd: live.amountUsd,
      amountWei: String(live.amountWei),
      supplyApyPct: live.reserve.supplyApyPct ?? null,
      borrowApyPct: live.reserve.borrowApyPct ?? null,
      priceUsd: live.priceUsd,
      projectedHealthFactor: live.projectedHealthFactor ?? null,
      needsApproval: steps.some((s) => s.id === 'approve'),
      steps,
      action: {
        ...action, venue: this.id, op, chainId, asset: asset.symbol,
        amount: live.amountText, amountUnit: asset.symbol, amountUsd: live.amountUsd
      }
    };
  },

  /**
   * Hooks bound to lib/lending.js. `sendTransaction` runs the WHOLE built plan
   * (approve → supply) through `runLendingPlan`, because on Aave a deposit
   * without its allowance is two signatures the user must both see; splitting
   * them across two state-machine passes would report the first as a success
   * and lose the second.
   */
  hooks({ action, norm, wallet, drivers }) {
    const L = drivers.lending;
    const state = { planned: null };

    return {
      async getQuote(act) {
        const src = venueSource(action, act);
        const planned = await lendAaveExecutor.plan({ action: src, norm: normalizeVenueAction(src), wallet, drivers });
        if (!planned.ok) return planned;
        state.planned = planned;
        return {
          ok: true,
          venue: planned.venue,
          op: planned.op,
          chainId: planned.chainId,
          asset: planned.asset,
          amount: planned.amount,
          amountWei: planned.amountWei,
          supplyApyPct: planned.supplyApyPct,
          borrowApyPct: planned.borrowApyPct,
          projectedHealthFactor: planned.projectedHealthFactor,
          steps: planned.steps
        };
      },

      /** Allowance is a step inside runLendingPlan, never a separate pass. */
      async checkAllowance() { return false; },

      /*
       * `runLendingPlan` awaits every `tx.wait()` itself and hands back only
       * the hashes, so the receipt the runtime demands is read straight from
       * the chain here. No provider receipt means NO_RECEIPT_SOURCE and the
       * action ends CONFIRMATION_FAILED — the venue is never allowed to attest
       * to its own success.
       */
      async waitForConfirmation(txHash) {
        const chainId = state.planned?.chainId || norm.chainId;
        const provider = chainId != null ? await drivers.wallet?.getReadProvider?.(chainId) : null;
        if (typeof provider?.getTransactionReceipt !== 'function') return { ok: false, code: 'NO_RECEIPT_SOURCE' };
        try {
          const receipt = await provider.getTransactionReceipt(txHash);
          if (!receipt) return { ok: false, code: 'NO_RECEIPT' };
          const ok = Number(receipt.status ?? 0) === 1;
          return { ok, status: ok ? 'CONFIRMED' : 'FAILED', txHash, receipt, confirmed: ok };
        } catch (err) {
          return { ok: false, code: 'CONFIRMATION_FAILED', detail: String(err?.message || '').slice(0, 120) };
        }
      },

      async sendTransaction(built) {
        const quote = built?.quote || state.planned;
        if (!quote?.steps?.length) return { ok: false, code: 'NO_PLAN' };
        const account = firstAddress(wallet);
        const signed = await signerOnChain(drivers, quote.chainId);
        if (!signed.ok) {
          if (signed.code === 'USER_REJECTED') throw Object.assign(new Error('USER_REJECTED'), { code: 4001 });
          return { ok: false, code: signed.code };
        }
        if (!(await signerMatchesAccount(signed.signer, account))) return { ok: false, code: 'WALLET_ACCOUNT_CHANGED' };
        let result;
        try {
          result = await L.runLendingPlan?.({
            steps: quote.steps,
            signer: signed.signer,
            chainId: quote.chainId,
            asset: quote.asset,
            account,
            onStep: drivers.onStep
          });
        } catch (err) {
          const rej = rejectCode(err);
          if (rej) throw Object.assign(new Error(rej), { code: 4001 });
          throw err;
        }
        const completed = Array.isArray(result?.completed) ? result.completed : [];
        if (!result?.ok) {
          if (result?.code === 'USER_REJECTED' && !completed.length) throw Object.assign(new Error('USER_REJECTED'), { code: 4001 });
          /* An approval that landed before the main step failed is real, so a
             partial run is reported as one — never as "nothing moved". */
          if (completed.length) {
            return { ok: false, code: 'LENDING_PARTIAL', detail: completed.map((s) => s.id).join('+') };
          }
          return { ok: false, code: result?.code || 'LENDING_FAILED', detail: result?.failedStep || null };
        }
        /* The proof is the LAST step's own hash — and that last step must be
           the reviewed action itself, not an approval. lib/lending.js reports
           per-step hashes in `completed`; it has no top-level `hash`. */
        const last = completed[completed.length - 1];
        const lastHash = last?.hash || null;
        if (!lastHash || last.id !== quote.op) return { ok: false, code: 'NO_TX_HASH' };
        return { txHash: lastHash, steps: completed };
      }
    };
  }
};

/* ══════════════════════════════════════════════════════════════════════════
   EXECUTOR 3 — Aave v3 USDC on Base, through the VERIFIED adapter
   ══════════════════════════════════════════════════════════════════════════
   The Base USDC pool is the one pool this app has a fork probe for
   (`npm run test:aave-base-fork`, 36/36 on Base mainnet). When the user's
   chain is Base and the asset is USDC, a SUPPLY goes through that adapter's
   own plan builder rather than the generic one — the adapter asserts its pool
   address against lib/lending.js at load and refuses to load if they differ.
   It is held to the same live-review gate as every other lending action, and
   it only ever supplies: no FARM/DEPOSIT alias reaches it.
   ══════════════════════════════════════════════════════════════════════════ */

const aaveBaseExecutor = {
  id: 'aave-base-usdc',
  title: 'Aave v3 USDC on Base (verified adapter)',
  kinds: ['SUPPLY', 'LEND'],
  chains: [8453],
  requiresEvm: true,
  /** Wins over lend-aave when both match — most specific venue first. */
  priority: 20,
  hasDrivers: (drivers) => Boolean(drivers?.aaveBase?.buildSupplyPlan),

  matches(action, norm) {
    if (norm.venue && norm.venue !== this.id) return false;
    /* Base is chosen only when the action NAMES Base — never assumed. */
    if (norm.chainId !== 8453) return false;
    if (upper(norm.symbol) !== 'USDC') return false;
    return this.kinds.includes(norm.type);
  },

  probe({ action, norm, wallet, drivers }) {
    if (!drivers?.aaveBase?.buildSupplyPlan) return fail('NO_AAVE_BASE_DRIVER');
    if (!drivers?.lending) return fail('NO_LENDING_DRIVER');
    if (!wallet?.connected) return fail('WALLET_REQUIRED');
    if (!(norm.amount > 0)) return fail('AMOUNT_REQUIRED');
    return { ok: true, code: 'READY' };
  },

  async plan({ action, norm, wallet, drivers }) {
    const probe = this.probe({ action, norm, wallet, drivers });
    if (!probe.ok) return probe;
    const A = drivers.aaveBase;
    const L = drivers.lending;
    const asset = (L.lendingAssetsFor?.(8453) || []).find((row) => upper(row.symbol) === 'USDC');
    if (!asset) return fail('ASSET_NOT_LISTED', 'USDC on 8453');

    const live = await revalidateLendingAction({ action, norm, wallet, drivers, op: 'supply', asset, chainId: 8453 });
    if (!live.ok) return live;

    let built = null;
    try {
      /* `nativeBalance` is integer wei read from the chain; the adapter's own
         gas-floor check refuses to build without it. */
      built = await A.buildSupplyPlan({
        provider: live.provider,
        owner: live.owner,
        amountUsdc: live.amountText,
        nativeBalance: await readNativeWei(live.provider, live.owner)
      });
    } catch (err) {
      return fail('PLAN_BUILD_FAILED', String(err?.message || '').slice(0, 160));
    }
    const blocked = Array.isArray(built?.checks?.blocked) ? built.checks.blocked : [];
    if (!built || built.ok === false || blocked.length || !Array.isArray(built.steps) || !built.steps.length) {
      return fail(blocked[0] || built?.code || 'PLAN_BUILD_FAILED', built?.reason || null);
    }
    /* The adapter must have planned the SAME amount the user confirmed, and
       every step may only touch the USDC token or the Aave pool. */
    const plannedWei = asBig(built.checks?.amountWei);
    if (plannedWei == null || plannedWei !== live.amountWei) return fail('PLAN_MISMATCH', 'AMOUNT');
    const known = new Set([A.AAVE_V3_BASE?.usdc, A.AAVE_V3_BASE?.pool]
      .filter(Boolean).map((address) => String(address).toLowerCase()));
    if (known.size !== 2 || !built.steps.every((s) => known.has(String(s?.to || '').toLowerCase()))) {
      return fail('PLAN_MISMATCH', 'STEP_TARGET');
    }

    return {
      ok: true,
      code: 'PLAN_READY',
      venue: this.id,
      op: 'supply',
      chainId: 8453,
      asset,
      amountUsd: live.amountUsd,
      amount: live.amountText,
      amountWei: String(live.amountWei),
      supplyApyPct: live.reserve.supplyApyPct ?? null,
      borrowApyPct: live.reserve.borrowApyPct ?? null,
      priceUsd: live.priceUsd,
      steps: built.steps,
      plan: built,
      action: {
        ...action, venue: this.id, op: 'supply', chainId: 8453, asset: 'USDC',
        amount: live.amountText, amountUnit: 'USDC', amountUsd: live.amountUsd
      }
    };
  },

  hooks({ action, norm, wallet, drivers }) {
    const state = { planned: null };
    return {
      async getQuote(act) {
        const src = venueSource(action, act);
        const planned = await aaveBaseExecutor.plan({ action: src, norm: normalizeVenueAction(src), wallet, drivers });
        if (!planned.ok) return planned;
        state.planned = planned;
        return { ok: true, venue: planned.venue, ...planned.plan, supplyApyPct: planned.supplyApyPct, chainId: 8453 };
      },
      async checkAllowance() { return false; },
      async sendTransaction(built) {
        const quote = built?.quote;
        const txs = quote?.transactions || quote?.steps || [];
        if (!Array.isArray(txs) || !txs.length) return { ok: false, code: 'NO_PLAN' };
        const account = firstAddress(wallet);
        const signed = await signerOnChain(drivers, 8453);
        if (!signed.ok) {
          if (signed.code === 'USER_REJECTED') throw Object.assign(new Error('USER_REJECTED'), { code: 4001 });
          return { ok: false, code: signed.code };
        }
        const signer = signed.signer;
        if (!(await signerMatchesAccount(signer, account))) return { ok: false, code: 'WALLET_ACCOUNT_CHANGED' };
        /* The adapter builds a tx per step; the LAST one (the supply) is the
           receipt that proves the deposit. Earlier steps (approve) are awaited
           first because the supply reverts without them. Only the fields a
           wallet understands are forwarded. */
        let last = null;
        let sent = 0;
        for (const tx of txs) {
          try {
            last = await (typeof tx === 'function'
              ? tx(signer)
              : signer.sendTransaction({ to: tx.to, data: tx.data, value: tx.value ?? 0n }));
            await last.wait?.();
            sent += 1;
          } catch (err) {
            const rej = rejectCode(err);
            if (rej && sent === 0) throw Object.assign(new Error(rej), { code: 4001 });
            return sent > 0
              ? { ok: false, code: 'LENDING_PARTIAL', detail: `${sent}/${txs.length}` }
              : { ok: false, code: 'AAVE_BASE_TX_FAILED', detail: String(err?.message || '').slice(0, 160) };
          }
        }
        if (!last?.hash) return { ok: false, code: 'NO_TX_HASH' };
        return { txHash: last.hash };
      },
      async waitForConfirmation(txHash) {
        const provider = await drivers.wallet?.getReadProvider?.(8453);
        let receipt = null;
        try {
          if (typeof provider?.getTransactionReceipt === 'function') receipt = await provider.getTransactionReceipt(txHash);
          else if (typeof provider?.waitForTransaction === 'function') receipt = await provider.waitForTransaction(txHash);
          else return { ok: false, code: 'NO_RECEIPT_SOURCE' };
        } catch (err) {
          return { ok: false, code: 'CONFIRMATION_FAILED', detail: String(err?.message || '').slice(0, 120) };
        }
        if (!receipt) return { ok: false, code: 'NO_RECEIPT' };
        const ok = Number(receipt.status ?? 0) === 1;
        return { ok, status: ok ? 'CONFIRMED' : 'FAILED', txHash, receipt, confirmed: ok };
      }
    };
  }
};

/* ══════════════════════════════════════════════════════════════════════════
   EXECUTOR 4 — Solana perpetuals (Velocity) — open / close / manage
   ══════════════════════════════════════════════════════════════════════════ */

const perpVeloExecutor = {
  id: 'perp-velocity',
  title: 'Velocity perpetuals (Solana)',
  kinds: ['FUTURES', 'PERP', 'OPEN_POSITION', 'CLOSE_POSITION', 'MANAGE_POSITION'],
  chains: [501],
  requiresSolana: true,
  priority: 15,
  hasDrivers: (drivers) => Boolean(drivers?.perp?.openVelocityPosition),

  matches(action, norm) {
    if (norm.venue && norm.venue !== this.id) return false;
    return this.kinds.includes(norm.type) || (norm.type === 'BUY' && norm.raw.venue === 'perp');
  },

  probe({ action, norm, wallet, drivers }) {
    const P = drivers?.perp;
    if (!P?.openVelocityPosition) return fail('NO_PERP_DRIVER');
    if (!wallet?.solana?.connected && !wallet?.connected) return fail('WALLET_REQUIRED');
    const market = P.velocityPerpIndex?.(norm.symbol) ?? (norm.marketIndex != null ? { marketIndex: norm.marketIndex } : null);
    if (!market) return fail('MARKET_NOT_LISTED', norm.symbol);
    const op = norm.type === 'CLOSE_POSITION' ? 'close' : (norm.type === 'MANAGE_POSITION' ? 'manage' : 'open');
    if (op === 'open' && !(norm.amountUsd > 0)) return fail('AMOUNT_REQUIRED');
    return { ok: true, code: 'READY', market, op };
  },

  async plan({ action, norm, wallet, drivers }) {
    const probe = this.probe({ action, norm, wallet, drivers });
    if (!probe.ok) return probe;
    const P = drivers.perp;
    const { market, op } = probe;
    let priceUsd = Number(action.priceUsd ?? market?.priceUsd ?? NaN);
    if (!Number.isFinite(priceUsd) && drivers.market?.priceOf) {
      try { priceUsd = Number(await drivers.market.priceOf(norm.symbol)); } catch { priceUsd = NaN; }
    }
    if (!Number.isFinite(priceUsd) || priceUsd <= 0) return fail('NO_MARK_PRICE', norm.symbol);
    const leverage = norm.leverage || 1;
    const collateralUsd = norm.amountUsd;
    const notionalUsd = op === 'open' ? collateralUsd * leverage : null;
    return {
      ok: true,
      code: 'PLAN_READY',
      venue: this.id,
      op,
      chainId: 501,
      asset: norm.symbol,
      marketIndex: market.marketIndex ?? market.index ?? null,
      side: norm.side || 'long',
      leverage,
      priceUsd,
      collateralUsd,
      notionalUsd,
      /* The venue's own liquidation model lives in lib/futures-engine/risk.js —
         surfaced here so the confirmation card shows the real distance, not a
         generic warning. */
      liquidationDistancePct: drivers.risk?.liquidationDistancePct
        ? drivers.risk.liquidationDistancePct({ leverage, side: norm.side || 'long' })
        : null,
      action: {
        ...action, venue: this.id, op, chainId: 501, asset: norm.symbol,
        marketIndex: market.marketIndex ?? market.index ?? null,
        side: norm.side || 'long', leverage, priceUsd, amountUsd: collateralUsd, notionalUsd
      }
    };
  },

  hooks({ action, norm, wallet, drivers }) {
    const P = drivers.perp;
    return {
      async getQuote(act) {
        const src = venueSource(action, act);
        const planned = await perpVeloExecutor.plan({ action: src, norm: normalizeVenueAction(src), wallet, drivers });
        if (!planned.ok) return planned;
        return { ok: true, ...planned };
      },
      /* No EVM allowance concept on the perp venue; margin is deposited inside
         openVelocityPosition itself (it tops up only what is missing). */
      async checkAllowance() { return false; },
      async sendTransaction(built) {
        const quote = built?.quote;
        if (!quote) return { ok: false, code: 'NO_QUOTE' };
        /* velocityTrade accepts the Solana authority as a base58 address and
           resolves its signer through the wallet module. Passing the context
           object here makes PublicKey(context) throw before any signature. */
        const solWallet = wallet?.solana?.address || wallet?.solanaAddress || null;
        if (!solWallet) return { ok: false, code: 'NO_SOLANA_WALLET' };
        try {
          if (quote.op === 'close') {
            const res = await P.closeVelocityPosition({ wallet: solWallet, marketIndex: quote.marketIndex });
            const sig = res?.signature || null;
            if (!sig) return { ok: false, code: res?.code || 'NO_TX_HASH' };
            return { txHash: sig };
          }
          if (quote.op === 'manage') {
            const res = await P.setVelocityTpSl({
              wallet: solWallet,
              marketIndex: quote.marketIndex,
              tpPrice: quote.takeProfitPrice ?? null,
              slPrice: quote.stopLossPrice ?? null
            });
            const sig = res?.signature || null;
            if (!sig) return { ok: false, code: res?.code || 'NO_TX_HASH' };
            return { txHash: sig };
          }
          const res = await P.openVelocityPosition({
            wallet: solWallet,
            marketIndex: quote.marketIndex,
            side: quote.side,
            notionalUsd: quote.notionalUsd,
            oraclePrice: quote.priceUsd,
            slippageBps: norm.slippage != null ? Math.round(norm.slippage * 100) : 25,
            depositUsdc: quote.collateralUsd
          });
          const sig = res?.signature || null;
          if (!sig) return { ok: false, code: 'NO_TX_HASH' };
          return { txHash: sig };
        } catch (err) {
          const rej = rejectCode(err);
          if (rej) throw Object.assign(new Error(rej), { code: 4001 });
          return { ok: false, code: err?.code || 'PERP_FAILED', detail: String(err?.message || '').slice(0, 160) };
        }
      },
      async waitForConfirmation(txHash) {
        return solanaReceipt(await confirmSolana(drivers.perp.confirmSignature, txHash), txHash);
      }
    };
  }
};

/* ══════════════════════════════════════════════════════════════════════════
   EXECUTOR 5 — tokenised equities (the Stocks screen's real buy path)
   ══════════════════════════════════════════════════════════════════════════
   Stocks.jsx buys a tokenised equity by handing off to the Solana swap with
   the MINT pre-filled — `navigate('/solana?to=<mint>')`. That hand-off is the
   app's honest position (no broker licence, no share register), so the
   executor does exactly the same thing with a signature instead of a link:
   it swaps into the mint the asset registry published. The mint travels,
   never the symbol, because the symbol is the thing the fakes clone.
   ══════════════════════════════════════════════════════════════════════════ */

const equitySolExecutor = {
  id: 'equity-solana',
  title: 'Tokenised equity (Solana swap)',
  kinds: ['STOCKS', 'EQUITY', 'BUY_STOCK', 'SELL_STOCK', 'RWA', 'HORIZON'],
  chains: [501],
  requiresSolana: true,
  priority: 18,
  hasDrivers: (drivers) => Boolean(drivers?.equity?.resolveAsset),

  matches(action, norm) {
    if (norm.venue && norm.venue !== this.id) return false;
    if (norm.venue === this.id) return true;
    if (norm.raw.kind === 'equity' || norm.raw.equity === true) return true;
    return this.kinds.includes(norm.type);
  },

  probe({ action, norm, wallet, drivers }) {
    const E = drivers?.equity;
    if (!E?.resolveAsset) return fail('NO_EQUITY_DRIVER');
    // An EVM connection is not a Solana signer or taker address.
    if (!wallet?.solana?.connected || !wallet.solana.address) return fail('SOLANA_WALLET_REQUIRED');
    const op = equityOperation(action);
    if (!op) return fail('EQUITY_OPERATION_INVALID');
    const asset = E.resolveAsset(norm.symbol || norm.raw.ticker);
    if (!asset?.mint) return fail('EQUITY_NOT_BUYABLE', norm.symbol);
    if (op === 'sell') {
      if (!(norm.amount > 0)) return fail('EQUITY_TOKEN_AMOUNT_REQUIRED');
      if (upper(norm.amountUnit) !== upper(asset.symbol)) return fail('EQUITY_AMOUNT_UNIT_REQUIRED');
      if (!Number.isInteger(asset.decimals)) return fail('EQUITY_DECIMALS_REQUIRED');
    } else if (!(norm.amountUsd > 0)) return fail('AMOUNT_REQUIRED');
    return { ok: true, code: 'READY', asset, op };
  },

  async plan({ action, norm, wallet, drivers }) {
    const probe = this.probe({ action, norm, wallet, drivers });
    if (!probe.ok) return probe;
    const E = drivers.equity;
    const { asset, op } = probe;
    let order = null;
    try {
      order = await E.getOrder?.({
        inputMint: op === 'sell' ? asset.mint : E.USDC_MINT,
        outputMint: op === 'sell' ? E.USDC_MINT : asset.mint,
        amountUsd: norm.amountUsd,
        amount: action.amount,
        inputDecimals: asset.decimals,
        walletAddress: wallet.solana.address
      });
    } catch (err) {
      return fail('QUOTE_FAILED', String(err?.message || '').slice(0, 160));
    }
    if (!order || order.error) return fail(order?.errorKey || 'NO_ROUTE', order?.error || null);
    return {
      ok: true,
      code: 'PLAN_READY',
      venue: this.id,
      op,
      chainId: 501,
      asset,
      amountUsd: norm.amountUsd,
      order,
      action: { ...action, venue: this.id, op, chainId: 501, asset: asset.symbol, mint: asset.mint, amountUsd: norm.amountUsd }
    };
  },

  hooks({ action, norm, wallet, drivers }) {
    const E = drivers.equity;
    return {
      async getQuote(act) {
        const src = venueSource(action, act);
        const planned = await equitySolExecutor.plan({ action: src, norm: normalizeVenueAction(src), wallet, drivers });
        if (!planned.ok) return planned;
        return { ok: true, venue: planned.venue, order: planned.order, asset: planned.asset, chainId: 501 };
      },
      async checkAllowance() { return false; },
      async sendTransaction(built) {
        const quote = built?.quote;
        const order = quote?.order;
        if (!order) return { ok: false, code: 'NO_ORDER' };
        if (typeof E.signAndLand === 'function') {
          /* The driver owns the Jupiter-vs-sign-and-send split, because getting
             it wrong leaves a trade unlanded while the UI reports success. */
          try {
            const landed = await E.signAndLand({ order });
            if (!landed?.ok) return { ok: false, code: landed?.code || 'SEND_FAILED' };
            return landed.signature ? { txHash: landed.signature } : { ok: false, code: 'NO_TX_HASH' };
          } catch (err) {
            const rej = rejectCode(err);
            if (rej) throw Object.assign(new Error(rej), { code: 4001 });
            return { ok: false, code: err?.code || 'EQUITY_EXEC_FAILED', detail: String(err?.message || '').slice(0, 160) };
          }
        }
        /* Driver without signAndLand (older binding, or a probe): the explicit
           two-step contract. A driver that has neither is a named failure. */
        if (typeof E.signOrder !== 'function' || typeof E.executeOrder !== 'function') {
          return { ok: false, code: 'NO_EQUITY_SIGNER' };
        }
        try {
          const signed = await E.signOrder({ order, wallet: wallet?.solana || null });
          const res = await E.executeOrder({ signedTransaction: signed });
          if (!E.executeSucceeded?.(res)) return { ok: false, code: E.orderErrorKey?.(res) || 'EXECUTION_FAILED' };
          const sig = E.executeSignature?.(res);
          if (!sig) return { ok: false, code: 'NO_TX_HASH' };
          return { txHash: sig };
        } catch (err) {
          const rej = rejectCode(err);
          if (rej) throw Object.assign(new Error(rej), { code: 4001 });
          return { ok: false, code: 'EQUITY_EXEC_FAILED', detail: String(err?.message || '').slice(0, 160) };
        }
      },
      async waitForConfirmation(txHash) {
        return solanaReceipt(await confirmSolana(drivers.equity.confirmSignature, txHash), txHash);
      }
    };
  }
};

/* ── registry ───────────────────────────────────────────────────────────── */

export const VENUE_EXECUTORS = Object.freeze([
  aaveBaseExecutor,
  perpVeloExecutor,
  equitySolExecutor,
  lendAaveExecutor,
  swapEvmExecutor
]);

/**
 * Pick the executor for an action. Most specific venue wins (priority), so a
 * Base USDC supply uses the verified adapter and never the generic pool path.
 */
export function getVenueExecutor(action, drivers = {}) {
  const norm = normalizeVenueAction(action);
  let best = null;
  for (const ex of VENUE_EXECUTORS) {
    let matched = false;
    try { matched = ex.matches(action, norm); } catch { matched = false; }
    if (!matched) continue;
    if (ex.requiresSolana && drivers.perp === undefined && drivers.equity === undefined) {
      /* Browser has not bound a Solana driver — still the right venue, it just
         cannot run yet; `probe` is what names that, so the chat can say
         "connect Solana" instead of silently picking the swap venue. */
    }
    if (!best || (ex.priority || 0) > (best.priority || 0)) best = ex;
  }
  return best ? { executor: best, norm } : { executor: null, norm };
}

/** What the chat can advertise — enumerated from this registry, never typed. */
export function describeVenueExecutors() {
  return VENUE_EXECUTORS.map((ex) => ({
    id: ex.id,
    title: ex.title,
    kinds: ex.kinds,
    chains: ex.chains
  }));
}

/**
 * Merge an executor's venue hooks over the caller's hooks. The swap executor
 * returns `{}` on purpose: the pre-existing browser swap hooks stay exactly as
 * they were, which is what keeps every older probe and the live swap flow
 * unchanged.
 */
export function resolveVenueHooks(action, { wallet = null, drivers = {}, hooks = {} } = {}) {
  const { executor, norm } = getVenueExecutor(action, drivers || {});
  if (!executor || typeof executor.hooks !== 'function') return { hooks, executor: null, norm, code: null };
  const missingDriver = typeof executor.hasDrivers === 'function' && !executor.hasDrivers(drivers || {});
  if (missingDriver) {
    return {
      hooks: {
        ...hooks,
        getQuote: async () => ({ ok: false, code: 'VENUE_DRIVER_MISSING', venue: executor.id })
      },
      executor,
      norm,
      code: 'VENUE_DRIVER_MISSING'
    };
  }
  let venueHooks = null;
  try {
    venueHooks = executor.hooks({ action, norm, wallet, drivers: drivers || {} }) || {};
  } catch {
    venueHooks = null;
  }
  /*
   * A matched venue with no driver must NEVER fall through to the swap hooks.
   * That silent fallthrough is precisely the bug this file exists to remove:
   * a FARM action reached the swap quoter, found no token pair, and died with
   * VALIDATION_FAILED while the chat offered a link to the page instead. Now
   * the failure is named at the venue that could not run.
   */
  if (venueHooks === null) {
    return {
      hooks: {
        ...hooks,
        getQuote: async () => ({ ok: false, code: 'VENUE_DRIVER_MISSING', venue: executor.id })
      },
      executor,
      norm,
      code: 'VENUE_DRIVER_MISSING'
    };
  }
  /* onProgress belongs to the runtime, never to a venue. */
  const { onProgress, ...rest } = venueHooks;
  return { hooks: { ...hooks, ...rest }, executor, norm, code: null };
}

/** Can this action run right now? One honest answer, with the reason. */
export async function probeVenue(action, { wallet = null, drivers = {} } = {}) {
  const { executor, norm } = getVenueExecutor(action, drivers);
  if (!executor) return fail('NO_VENUE_FOR_ACTION', norm.type);
  try {
    const res = await executor.probe({ action, norm, wallet, drivers });
    return { ...res, venue: executor.id, title: executor.title };
  } catch (err) {
    return { ...fail('PROBE_FAILED', String(err?.message || '').slice(0, 160)), venue: executor.id };
  }
}

/** Real plan (live rates, live allowance, live route) for the confirm card. */
export async function planVenue(action, { wallet = null, drivers = {} } = {}) {
  const { executor, norm } = getVenueExecutor(action, drivers);
  if (!executor) return fail('NO_VENUE_FOR_ACTION', norm.type);
  if (typeof executor.plan !== 'function') return fail('VENUE_HAS_NO_PLANNER', executor.id);
  try {
    const res = await executor.plan({ action, norm, wallet, drivers });
    return { ...res, venue: executor.id, title: executor.title };
  } catch (err) {
    return { ...fail('PLAN_FAILED', String(err?.message || '').slice(0, 160)), venue: executor.id };
  }
}
