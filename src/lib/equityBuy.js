/** USD is an intent budget, not an unconverted SOL/USDC token quantity. */
export function equityBuyUrl(asset, amountUsd) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(asset?.mint || '')) return null;
  const amount = String(amountUsd ?? '');
  if (!/^\d+(?:\.\d{1,2})?$/.test(amount) || !(Number(amount) > 0)) return null;
  return `/solana?${new URLSearchParams({ to: asset.mint, budgetUsd: amount })}`;
}
