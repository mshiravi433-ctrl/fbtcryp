// Exact token amounts at the Solana driver boundary. USD is only an input
// amount when paying USDC; a sale must specify the actual token quantity.
export function equityBaseUnits(value, decimals) {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) throw new Error('EQUITY_DECIMALS_REQUIRED');
  const match = /^(\d+)(?:\.(\d+))?$/.exec(String(value ?? ''));
  if (!match || (match[2] || '').length > decimals) throw new Error('EQUITY_AMOUNT_INVALID');
  const units = BigInt(match[1]) * (10n ** BigInt(decimals))
    + BigInt((match[2] || '').padEnd(decimals, '0') || '0');
  if (units <= 0n || units > 18446744073709551615n) throw new Error('EQUITY_AMOUNT_INVALID');
  return units.toString();
}

export function equityOrderRequest({ inputMint, outputMint, amountUsd, amount, inputDecimals, walletAddress, slippageBps, usdcMint }) {
  if (!walletAddress) throw new Error('SOLANA_WALLET_REQUIRED');
  const buying = inputMint === usdcMint;
  return {
    inputMint, outputMint,
    amount: equityBaseUnits(buying ? amountUsd : amount, buying ? 6 : inputDecimals),
    taker: walletAddress,
    ...(slippageBps == null ? {} : { slippageBps })
  };
}

export function equityOperation(action = {}) {
  const type = String(action.type || action.kind || '').toUpperCase();
  const op = String(action.op || '').toLowerCase();
  const side = String(action.side || '').toLowerCase();
  const sellType = ['SELL', 'SELL_STOCK'].includes(type);
  const buyType = ['BUY', 'BUY_STOCK'].includes(type);
  if (op && !['buy', 'sell'].includes(op)) return null;
  if (side && !['buy', 'sell'].includes(side)) return null;
  const declared = [sellType ? 'sell' : buyType ? 'buy' : null, op || null, side || null].filter(Boolean);
  return new Set(declared).size > 1 ? null : (declared[0] || 'buy');
}
