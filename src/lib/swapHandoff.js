/** Resolve both URL legs before applying either. A handoff is never a trade. */
export async function resolveSwapAddressHandoff({ params, chainId, knownTokens, curated, importToken }) {
  const address = key => {
    const value = params.get(key);
    if (value && !/^0x[a-fA-F0-9]{40}$/.test(value)) throw new Error('INVALID_HANDOFF_ADDRESS');
    return value;
  };
  const from = address('fromAddress'), to = address('toAddress');
  const adopt = async value => {
    if (!value) return null;
    const token = knownTokens.find(row => row.address?.toLowerCase() === value.toLowerCase()) || await importToken(value, chainId);
    if (!token || token.address?.toLowerCase() !== value.toLowerCase()) throw new Error('HANDOFF_IDENTITY_MISMATCH');
    return token;
  };
  const [importedFrom, importedTo] = await Promise.all([adopt(from), adopt(to)]);
  const explicitFrom = curated.find(row => row.symbol === params.get('from'));
  const explicitTo = curated.find(row => row.symbol === params.get('to'));
  const fallback = curated.find(row => row.symbol === 'USDT') || curated.find(row => row.symbol === 'USDC');
  const fromToken = importedFrom || explicitFrom || (fallback?.address?.toLowerCase() !== to?.toLowerCase() ? fallback : null);
  const toToken = importedTo || explicitTo || null;
  const amount = params.get('amount');
  return { fromToken, toToken, amount: /^\d+(?:\.\d+)?$/.test(amount || '') && Number.isFinite(Number(amount)) && Number(amount) > 0 ? amount : null };
}
