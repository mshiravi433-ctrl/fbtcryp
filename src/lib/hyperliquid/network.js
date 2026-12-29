/** Fixed exchange hosts. A testnet signature must never be POSTed to mainnet. */
const NETWORKS = Object.freeze({
  mainnet: Object.freeze({ id: 'mainnet', isMainnet: true, infoUrl: 'https://api.hyperliquid.xyz/info', exchangeUrl: 'https://api.hyperliquid.xyz/exchange' }),
  testnet: Object.freeze({ id: 'testnet', isMainnet: false, infoUrl: 'https://api.hyperliquid-testnet.xyz/info', exchangeUrl: 'https://api.hyperliquid-testnet.xyz/exchange' }),
});
export function tradeNetwork(id) {
  if (!Object.hasOwn(NETWORKS, id)) throw new Error('HL_INVALID_NETWORK');
  return NETWORKS[id];
}
export function networkForSigning(isMainnet) {
  if (typeof isMainnet !== 'boolean') throw new Error('HL_INVALID_NETWORK');
  return tradeNetwork(isMainnet ? 'mainnet' : 'testnet');
}
