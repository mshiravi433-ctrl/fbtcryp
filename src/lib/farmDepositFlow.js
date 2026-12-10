// Navigation only. Neither discovery data nor a URL can authorize a signature.
export function farmDepositLocation(params, venue, { intent = 'deposit' } = {}) {
  const next = new URLSearchParams(params);
  // Keep the discovery tab and scroll position; `venue` opens a portal dialog.
  next.set('venue', venue);
  next.set('flow', intent === 'manage' ? 'manage' : 'deposit');
  // `amount` is the USD analysis calculator, NOT token units to be deposited.
  for (const key of ['pool', 'amount', 'depositAmount', 'focus']) next.delete(key);
  return next;
}

export function explicitFarmDepositAmount(params, venue) {
  if (venue === 'lido') return null;
  const raw = params.get('depositAmount') || '';
  // The four lending adapters accept native USDC, at most six decimals.
  if (!/^\d{1,7}(?:\.\d{1,6})?$/.test(raw)) return null;
  const value = Number(raw);
  return value > 0 && value <= 1_000_000 ? raw : null;
}
