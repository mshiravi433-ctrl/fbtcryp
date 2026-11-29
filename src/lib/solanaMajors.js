/**
 * THE SOLANA MAJORS — one list, two readers.
 *
 * ─── WHY THIS IS ITS OWN MODULE ─────────────────────────────────────────────
 * The list started life inside `server/solanaIntel.js`, where it was the
 * curated set the Signals page offered in its Solana tab. The Smart Money
 * Solana board now needs the SAME list from the BROWSER (see
 * `src/lib/solanaSmartMoney.js`), and there are only two ways to do that:
 * duplicate seven mint addresses in a second file, or move the list to a module
 * both sides import. Duplication is how a mint gets updated in one place and
 * silently keeps failing in the other — a 44-character base58 string is not
 * something a reviewer eyeballs in a diff.
 *
 * ─── WHERE THE ADDRESSES COME FROM ──────────────────────────────────────────
 * Each mint below is the canonical SPL mint of a token that already has a
 * CoinGecko id in this app's own catalogue (used by `server/providers.js` for
 * prices). Nothing here was derived by guessing a prefix: a wrong mint would
 * answer "no pairs" on DexScreener and "0 holders" on the chain, which reads as
 * "this token is dead" rather than "this address is wrong", so the addresses are
 * the ones this repo has shipped since the Signals Solana tab.
 *
 * `symbol` is the display ticker; `coingeckoId` is what the price provider is
 * asked for; `mint` is what the chain and the DEX API are asked for.
 */
export const SOLANA_MAJOR_MINTS = Object.freeze([
  Object.freeze({ symbol: 'SOL', mint: 'So11111111111111111111111111111111111111112', coingeckoId: 'solana' }),
  Object.freeze({ symbol: 'JUP', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbHedAuSjReC', coingeckoId: 'jupiter-exchange-solana' }),
  Object.freeze({ symbol: 'BONK', mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', coingeckoId: 'bonk' }),
  Object.freeze({ symbol: 'JTO', mint: 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL', coingeckoId: 'jito-governance-token' }),
  Object.freeze({ symbol: 'PYTH', mint: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3', coingeckoId: 'pyth-network' }),
  Object.freeze({ symbol: 'WIF', mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', coingeckoId: 'dogwifcoin' }),
  Object.freeze({ symbol: 'RAY', mint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', coingeckoId: 'raydium' })
]);

/** The majors as a plain array of strings, in display order. */
export const SOLANA_MAJOR_MINTS_BY_SYMBOL = Object.freeze(
  Object.fromEntries(SOLANA_MAJOR_MINTS.map((row) => [row.symbol, row]))
);

/** Look one up by mint, or null. Case-sensitive: base58 is not hex. */
export const majorByMint = (mint) => SOLANA_MAJOR_MINTS.find((row) => row.mint === String(mint || '').trim()) || null;
