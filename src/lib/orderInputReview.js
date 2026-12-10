import { computeBuyAmountRaw, toBaseUnits } from './cowOrders.js';

// The same exact base-unit arithmetic used to build CoW and Jupiter orders.
// This is input validation and a minimum, not a venue quote or a fill estimate.
export function keeperInputReview({ fromToken, toToken, amountIn, targetRate } = {}) {
  const sellDecimals = fromToken?.decimals;
  const buyDecimals = toToken?.decimals;
  if (!fromToken || !toToken || sellDecimals == null || buyDecimals == null) {
    return { error: 'BAD_TOKENS', minimumOut: null };
  }
  if (String(amountIn ?? '').length > 256) return { error: 'BAD_AMOUNT', minimumOut: null };
  if (String(targetRate ?? '').length > 256) return { error: 'BAD_TARGET', minimumOut: null };
  const sellRaw = toBaseUnits(amountIn, sellDecimals);
  if (sellRaw == null || sellRaw <= 0n) return { error: 'BAD_AMOUNT', minimumOut: null };
  const buyRaw = computeBuyAmountRaw({ sellAmountRaw: sellRaw, sellDecimals, buyDecimals, targetRate });
  if (buyRaw == null || buyRaw <= 0n) return { error: 'BAD_TARGET', minimumOut: null };
  const d = Number(buyDecimals);
  const digits = buyRaw.toString().padStart(d + 1, '0');
  const minimumOut = d === 0 ? digits : `${digits.slice(0, -d)}.${digits.slice(-d)}`.replace(/\.?0+$/, '');
  return { error: null, minimumOut };
}
