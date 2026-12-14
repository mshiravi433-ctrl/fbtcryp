/** Exact base-unit arithmetic for the send form. Never round through Number. */
export function parseSendAmount(value, decimals = 18) {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) return null;
  const text = String(value ?? '').trim();
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return null;
  const [whole = '', fraction = ''] = text.split('.');
  if (fraction.length > decimals) return null;
  return BigInt(whole || '0') * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, '0') || '0');
}

export function formatSendAmount(value, decimals = 18) {
  const raw = BigInt(value);
  const scale = 10n ** BigInt(decimals);
  const fraction = (raw % scale).toString().padStart(decimals, '0').replace(/0+$/, '');
  return `${raw / scale}${fraction ? `.${fraction}` : ''}`;
}

export function sendPortion({ balance, decimals = 18, percent = 100, reserve = 0n }) {
  if (!Number.isInteger(percent) || percent < 0 || percent > 100) return null;
  const raw = BigInt(balance);
  const available = raw > reserve ? raw - reserve : 0n;
  const portion = raw * BigInt(percent) / 100n;
  return formatSendAmount(portion < available ? portion : available, decimals);
}

/** A review authorizes this exact account/network/asset/recipient/amount. */
export function sendReviewKey({ address, chainId, token, to, amount }) {
  return JSON.stringify([
    String(address ?? '').toLowerCase(), Number(chainId),
    token?.native ? 'native' : String(token?.address ?? '').toLowerCase(),
    token?.decimals, String(to ?? '').trim().toLowerCase(), String(amount ?? '').trim()
  ]);
}
