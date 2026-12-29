/**
 * HYPERLIQUID — ORDER FORMATTING, ACTIONS, AND THE EXECUTOR (mainnet)
 * ---------------------------------------------------------------------------
 * The only file in the app that sends money-moving requests. It is called
 * ONLY after a user has approved one specific intent (engine.js). Before the
 * first request it re-checks caps against freshly read account state, and it
 * fails closed on anything it cannot read.
 *
 * Execution order for one approved intent:
 *   1. set leverage (cross)
 *   2. entry: IOC limit at mid ± slippage (fills now or not at all)
 *   3. stop-loss: reduce-only trigger order at the fill price ± stop distance
 *   4. if step 3 fails, attempt an immediate close (reduce-only IOC).
 *      This may fail or fill partially; OPEN is reported until fully closed.
 *      Closing the browser between entry and protection can interrupt this flow.
 *
 * Formatting follows the SDK: prices use 5 significant figures and at most
 * (6 - szDecimals) decimals; sizes use szDecimals decimals.
 */

import { networkForSigning } from './network.js';
import { signL1Action } from './signing.js';
import { checkOrderAgainstCaps } from './caps.js';
import { MIN_MARKET_VOLUME_USD, MAX_ORDER_SHARE_OF_VOLUME } from './engine.js';
import { HL_ERRORS } from './readonly.js';

export const HL_EXCHANGE_URL = 'https://api.hyperliquid.xyz/exchange';
export const HL_MIN_ORDER_USD = 10;
export const HL_DEFAULT_SLIPPAGE = 0.005;

export const HL_EXEC_CODES = Object.freeze({
  CAPS_REFUSED: 'HL_EXEC_CAPS_REFUSED',
  CANCELLED: 'HL_EXEC_CANCELLED',
  BAD_INPUT: 'HL_EXEC_BAD_INPUT',
  UNCERTAIN_ENTRY: 'HL_EXEC_UNCERTAIN_ENTRY',
  UNKNOWN_MARKET: 'HL_EXEC_UNKNOWN_MARKET',
  NO_PRICE: 'HL_EXEC_NO_PRICE',
  TOO_SMALL: 'HL_EXEC_TOO_SMALL',
  LEVERAGE_FAILED: 'HL_EXEC_LEVERAGE_FAILED',
  NOT_FILLED: 'HL_EXEC_NOT_FILLED',
  LEVERAGE_OVER_MARKET: 'HL_EXEC_LEVERAGE_OVER_MARKET',
  THIN_MARKET: 'HL_EXEC_THIN_MARKET',
  BAD_PRICE: 'HL_EXEC_BAD_PRICE',
  STOP_FAILED_CLOSED: 'HL_EXEC_STOP_FAILED_CLOSED',
  STOP_FAILED_OPEN: 'HL_EXEC_STOP_FAILED_OPEN',
  NETWORK: 'HL_EXEC_NETWORK',
  REJECTED: 'HL_EXEC_REJECTED'
});

/** Price rounding exactly as the SDK does it: 5 significant figures, then decimals. */
export function roundPrice(px, szDecimals) {
  const sig = Number(Number(px).toPrecision(5));
  const decimals = Math.max(0, 6 - szDecimals);
  return Number(sig.toFixed(decimals));
}

export function roundSize(sz, szDecimals) {
  return Number(Number(sz).toFixed(szDecimals));
}

// Entry sizing must never round an approved budget UP.
export function floorSize(sz, szDecimals) {
  const scale = 10 ** szDecimals;
  return Math.floor(sz * scale) / scale;
}

const validOrderId = value => (typeof value === 'number' && Number.isSafeInteger(value) && value > 0)
  || (typeof value === 'string' && /^[1-9][0-9]*$/.test(value));

export function isConfirmedFill(status) {
  return validOrderId(status?.oid) && status?.kind === 'filled' && Number.isFinite(status.totalSz) && status.totalSz > 0
    && Number.isFinite(status.avgPx) && status.avgPx > 0;
}

/** Wire string, no trailing zeros: 30000 → "30000", 0.0100 → "0.01". */
export function toWire(x) {
  const fixed = Number(x).toFixed(8);
  const trimmed = fixed.replace(/\.?0+$/, '');
  return trimmed === '-0' ? '0' : trimmed;
}

export function orderAction({ asset, isBuy, px, sz, reduceOnly = false, tif = 'Ioc', cloid }) {
  return {
    type: 'order',
    orders: [{
      a: asset,
      b: isBuy,
      p: toWire(px),
      s: toWire(sz),
      r: reduceOnly,
      t: { limit: { tif } },
      ...(cloid ? { c: cloid } : {})
    }],
    grouping: 'na'
  };
}

/** Stop-loss: a reduce-only trigger that becomes a market order when hit. */
export function stopAction({ asset, isBuy, triggerPx, sz }) {
  return {
    type: 'order',
    orders: [{
      a: asset,
      b: isBuy,
      p: toWire(triggerPx),
      s: toWire(sz),
      r: true,
      t: { trigger: { isMarket: true, triggerPx: toWire(triggerPx), tpsl: 'sl' } }
    }],
    grouping: 'na'
  };
}

/** Isolated-only markets must be set to isolated margin; every other market uses cross. */
export function leverageAction({ asset, leverage, isCross = true }) {
  return { type: 'updateLeverage', asset, isCross, leverage };
}

/** Monotonic nonces: milliseconds, never repeated or going backwards. */
export function makeNonceSource(clock = () => Date.now()) {
  let last = 0;
  return () => {
    last = Math.max(clock(), last + 1);
    return last;
  };
}

/** Reads the per-order statuses out of an /exchange response. */
export function parseOrderStatuses(response) {
  if (!response || response.status !== 'ok') {
    return [{ kind: response?.status === 'err' ? 'error' : 'unknown', error: typeof response?.response === 'string' ? response.response : 'REJECTED' }];
  }
  const statuses = response?.response?.data?.statuses;
  if (!Array.isArray(statuses) || statuses.length === 0) return [{ kind: 'unknown', error: 'NO_STATUS' }];
  return statuses.map((s) => {
    if (s && typeof s === 'object' && s.filled) {
      const fill = { kind: 'filled', oid: s.filled.oid, totalSz: Number(s.filled.totalSz), avgPx: Number(s.filled.avgPx) };
      return isConfirmedFill(fill) ? fill : { kind: 'unknown', error: 'INVALID_FILL' };
    }
    if (s && typeof s === 'object' && s.resting) return validOrderId(s.resting.oid)
      ? { kind: 'resting', oid: s.resting.oid } : { kind: 'unknown', error: 'INVALID_ORDER_ID' };
    if (s && typeof s === 'object' && typeof s.error === 'string') return { kind: 'error', error: s.error };
    return { kind: 'unknown', error: 'UNKNOWN_STATUS' };
  });
}

/** Signs and posts one L1 action. Returns the parsed response or an error code. */
export async function postL1Action(privateKey, action, nonce, {
  fetchImpl = globalThis.fetch,
  url,
  timeoutMs = 10000,
  isMainnet = true,
  canSubmit = () => true
} = {}) {
  let network;
  try { network = networkForSigning(isMainnet); } catch { return { ok: false, code: HL_EXEC_CODES.BAD_INPUT }; }
  // Custom hosts are not accepted for signed orders. Tests inject transport, not a destination.
  if (url !== undefined && url !== network.exchangeUrl) return { ok: false, code: HL_EXEC_CODES.BAD_INPUT };
  url = network.exchangeUrl;
  const authorized = () => { try { return canSubmit() === true; } catch { return false; } };
  if (!authorized()) return { ok: false, code: HL_EXEC_CODES.CANCELLED };
  if (typeof fetchImpl !== 'function') return { ok: false, code: HL_ERRORS.NETWORK };
  let signature;
  try {
    signature = await signL1Action(privateKey, action, nonce, { isMainnet });
  } catch {
    return { ok: false, code: HL_EXEC_CODES.REJECTED };
  }
  // Signing can be asynchronous: re-check revocation immediately before I/O.
  if (!authorized()) return { ok: false, code: HL_EXEC_CODES.CANCELLED };
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, nonce, signature, vaultAddress: null }),
      signal: controller?.signal
    });
    if (res.status === 429) return { ok: false, code: HL_ERRORS.RATE_LIMITED };
    if (!res.ok) return { ok: false, code: HL_ERRORS.HTTP_ERROR, status: res.status };
    const data = await res.json();
    return { ok: true, data };
  } catch (cause) {
    if (cause?.name === 'AbortError') return { ok: false, code: HL_ERRORS.TIMEOUT };
    return { ok: false, code: HL_EXEC_CODES.NETWORK };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Executes ONE approved intent. Every step is explicit and every failure is
 * reported; nothing here guesses.
 *
 * @param {object} args
 * @param {string} args.privateKey      agent key, session memory only
 * @param {object} args.intent          { coin, side: 'long'|'short', notionalUsd, leverage, stopLossPct }
 * @param {object} args.market          { asset, szDecimals } from meta
 * @param {number} args.mid             current mid price
 * @param {object} args.caps            caps settings (HL_CAP_DEFAULTS shape)
 * @param {object} args.state           fresh { currentExposureUsd, dailyRealisedPnlUsd, dailyUnrealisedPnlUsd }
 * @param {function} args.nextNonce     from makeNonceSource()
 */
export async function executeIntent({
  privateKey, intent, market, mid, caps, state, nextNonce,
  fetchImpl, isMainnet = true, slippage = HL_DEFAULT_SLIPPAGE, canSubmit = () => true, entryCloid
}) {
  const net = { fetchImpl, isMainnet };
  const report = { ok: false, code: null, entry: null, stop: null, closed: false, entryAttempted: false, steps: [] };

  if ((entryCloid !== undefined && !/^0x[0-9a-f]{32}$/.test(entryCloid)) || !intent || !['long', 'short'].includes(intent.side) || !Number.isInteger(intent.leverage)
      || !Number.isFinite(mid) || !Number.isFinite(slippage) || slippage < 0 || slippage > 0.05
      || typeof nextNonce !== 'function') return { ...report, code: HL_EXEC_CODES.BAD_INPUT };

  // Fail closed: caps are checked again against state read just before this call.
  const verdict = checkOrderAgainstCaps(
    { coin: intent.coin, notionalUsd: intent.notionalUsd, leverage: intent.leverage, stopLossPct: intent.stopLossPct },
    state, caps
  );
  if (!verdict.ok) return { ...report, code: HL_EXEC_CODES.CAPS_REFUSED, capsCode: verdict.code };
  if (!market || !Number.isInteger(market.asset) || !Number.isInteger(market.szDecimals) || market.szDecimals < 0 || market.szDecimals > 6 || market.asset < 0) {
    return { ...report, code: HL_EXEC_CODES.UNKNOWN_MARKET };
  }
  // Each market has its own leverage ceiling; a request above it would be rejected by the exchange anyway.
  if (!Number.isInteger(market.maxLeverage) || market.maxLeverage < 1) return { ...report, code: HL_EXEC_CODES.UNKNOWN_MARKET };
  if (intent.leverage > market.maxLeverage) return { ...report, code: HL_EXEC_CODES.LEVERAGE_OVER_MARKET };
  // Liquidity guard, repeated here so the executor is safe even if a caller skips the preview.
  if (!Number.isFinite(market.dayNtlVlm) || market.dayNtlVlm < MIN_MARKET_VOLUME_USD
      || intent.notionalUsd > market.dayNtlVlm * MAX_ORDER_SHARE_OF_VOLUME) {
    return { ...report, code: HL_EXEC_CODES.THIN_MARKET };
  }
  if (!(mid > 0)) return { ...report, code: HL_EXEC_CODES.NO_PRICE };

  const isBuy = intent.side === 'long';
  // Checked before anything is sent: a price that rounds to zero must not reach the exchange.
  const entryPx = roundPrice(intent.side === 'long' ? mid * (1 + slippage) : mid * (1 - slippage), market.szDecimals);
  if (!(entryPx > 0)) return { ...report, code: HL_EXEC_CODES.BAD_PRICE };

  const sz = floorSize(intent.notionalUsd / Math.max(mid, entryPx), market.szDecimals);
  if (!(sz > 0) || sz * mid < HL_MIN_ORDER_USD) return { ...report, code: HL_EXEC_CODES.TOO_SMALL };

  // Only new risk is revocable here. Once an entry has filled, protective
  // stop/close operations must continue even after a lock or kill switch.
  const openingNet = { ...net, canSubmit };

  // 1. leverage (isolated for isolated-only markets)
  const lev = await postL1Action(privateKey, leverageAction({ asset: market.asset, leverage: intent.leverage, isCross: !market.onlyIsolated }), nextNonce(), openingNet);
  report.steps.push({ step: 'leverage', ok: lev.ok && lev.data?.status === 'ok' });
  if (!lev.ok || lev.data?.status !== 'ok') return { ...report, code: lev.code === HL_EXEC_CODES.CANCELLED ? lev.code : HL_EXEC_CODES.LEVERAGE_FAILED };

  // 2. entry: IOC limit at mid ± slippage
  report.entryAttempted = true;
  const entry = await postL1Action(privateKey, orderAction({ asset: market.asset, isBuy, px: entryPx, sz, tif: 'Ioc', cloid: entryCloid }), nextNonce(), openingNet);
  if (!entry.ok) return { ...report, code: entry.code, needsReconciliation: entry.code !== HL_EXEC_CODES.CANCELLED && entry.code !== HL_EXEC_CODES.REJECTED, steps: [...report.steps, { step: 'entry', ok: false }] };
  const entryStatus = parseOrderStatuses(entry.data)[0];
  report.steps.push({ step: 'entry', ok: entryStatus.kind === 'filled' });
  if (!isConfirmedFill(entryStatus)) {
    return { ...report, code: entryStatus.kind === 'error' ? HL_EXEC_CODES.NOT_FILLED : HL_EXEC_CODES.UNCERTAIN_ENTRY, entryStatus };
  }
  report.entry = entryStatus;

  // 3. stop-loss on the real filled size and price
  const filledSz = roundSize(entryStatus.totalSz, market.szDecimals);
  const stopPx = roundPrice(isBuy ? entryStatus.avgPx * (1 - intent.stopLossPct) : entryStatus.avgPx * (1 + intent.stopLossPct), market.szDecimals);
  // A zero trigger would be meaningless; treat it as a failed stop so the position is closed instead.
  const stop = stopPx > 0
    ? await postL1Action(privateKey, stopAction({ asset: market.asset, isBuy: !isBuy, triggerPx: stopPx, sz: filledSz }), nextNonce(), net)
    : { ok: false, code: HL_EXEC_CODES.BAD_PRICE };
  const stopStatus = stop.ok ? parseOrderStatuses(stop.data)[0] : { kind: 'error', error: stop.code };
  const stopPlaced = (stopStatus.kind === 'resting' && validOrderId(stopStatus.oid)) || isConfirmedFill(stopStatus);
  report.steps.push({ step: 'stop', ok: stopPlaced });
  if (stopPlaced) {
    report.stop = { oid: stopStatus.oid, triggerPx: stopPx };
    return { ...report, ok: true, code: null };
  }

  // 4. the stop failed: close the position now, so it does not stay unprotected
  const closePx = roundPrice(isBuy ? entryStatus.avgPx * (1 - slippage) : entryStatus.avgPx * (1 + slippage), market.szDecimals);
  const close = await postL1Action(privateKey, orderAction({ asset: market.asset, isBuy: !isBuy, px: closePx, sz: filledSz, reduceOnly: true, tif: 'Ioc' }), nextNonce(), net);
  const closeStatus = close.ok ? parseOrderStatuses(close.data)[0] : { kind: 'error' };
  const closed = isConfirmedFill(closeStatus)
    && closeStatus.totalSz >= filledSz - (10 ** -market.szDecimals) / 2;
  report.steps.push({ step: 'close-after-stop-failure', ok: closed });
  return {
    ...report,
    closed,
    remainingSize: Math.max(0, filledSz - (isConfirmedFill(closeStatus) ? closeStatus.totalSz : 0)),
    code: closed ? HL_EXEC_CODES.STOP_FAILED_CLOSED : HL_EXEC_CODES.STOP_FAILED_OPEN,
    stopError: stopStatus.error || null
  };
}

