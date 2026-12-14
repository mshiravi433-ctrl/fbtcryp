import { EVM_CHAINS, getToken } from '../chains';
import { AAVE_V3_POOLS } from '../lending';

// Canonical governance address book, immutable source revision. Native USDC
// (USDCn on Optimism), never bridged USDC.e or a static/wrapped aToken.
export const AAVE_EXPANSION_SOURCE = 'https://github.com/bgd-labs/aave-address-book/tree/3e0eddc4d1c304f1c2d8f08a5b475c02cebbb399/src';
function pinned(id, chainId, chain, addressesProvider, aUsdc) {
  const token = getToken(chainId, 'USDC');
  if (!token || token.decimals !== 6 || !EVM_CHAINS[chainId] || !AAVE_V3_POOLS[chainId]) {
    throw new Error('AAVE_EXPANSION_REGISTRY_MISMATCH');
  }
  return Object.freeze({ id, chainId, chain, pool: AAVE_V3_POOLS[chainId],
    addressesProvider, aUsdc, usdc: token.address, usdcDecimals: token.decimals,
    usdcSymbol: token.symbol, referralCode: 0, explorer: EVM_CHAINS[chainId].explorer });
}
export const AAVE_USDC_MARKETS = Object.freeze([
  pinned('aave-ethereum', 1, 'Ethereum', '0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e', '0x98C23E9d8f34FEFb1B7BD6a91B7FF122F4e16F5c'),
  pinned('aave-optimism', 10, 'Optimism', '0xa97684ead0e402dC232d5A977953DF7ECBaB3CDb', '0x38d693cE1dF5AaDF7bC62595A37D667aD57922e5')
]);
export function matchesAaveUsdcMarket(market, pool) {
  if (!pool || pool.ilRisk === true || pool.exposure === 'multi') return false;
  if (String(pool.project).toLowerCase() !== 'aave-v3' || String(pool.chain).toLowerCase() !== market.chain.toLowerCase()
    || String(pool.symbol).trim().toUpperCase() !== 'USDC') return false;
  // When discovery supplies underlying identities, they must agree too.
  if (Array.isArray(pool.underlyingTokens) && pool.underlyingTokens.length > 0 && (pool.underlyingTokens.length !== 1
    || String(pool.underlyingTokens[0]).toLowerCase() !== market.usdc.toLowerCase())) return false;
  return true;
}
