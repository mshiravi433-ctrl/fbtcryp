/** Address-first explorer handoff. Never resolve a tradable asset by symbol. */
const EVM_IDS = { ethereum: 1, base: 8453, bsc: 56, arbitrum: 42161, polygon: 137 };
const SOL = 'So11111111111111111111111111111111111111112';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export function launchSwapUrl(pair) {
  const address = pair?.baseToken?.address;
  const chain = pair?.chainId;
  if (typeof address !== 'string') return null;
  if (chain === 'solana') {
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return null;
    return `/solana?${new URLSearchParams({ fromMint: address === SOL ? USDC : SOL, toMint: address })}`;
  }
  const id = Object.hasOwn(EVM_IDS, chain) ? EVM_IDS[chain] : null;
  if (!id || !/^0x[a-fA-F0-9]{40}$/.test(address) || /^0x0{40}$/i.test(address)) return null;
  return `/swap?${new URLSearchParams({ chain: String(id), toAddress: address })}`;
}
