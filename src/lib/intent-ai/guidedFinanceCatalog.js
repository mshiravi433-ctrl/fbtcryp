import { EVM_CHAINS, EVM_CHAIN_ORDER, TOKENS } from "../chains.js";
import { BRIDGE_CHAINS, BRIDGE_TOKENS } from "../bridge.js";
import {
  lendingChains,
  lendingAssetsFor,
  SOLANA_LENDING_CHAIN_ID,
} from "../lending.js";
import { SOLANA_BASE_TOKENS } from "../solanaUniverse.js";

const tokenRows = (rows = []) =>
  rows.map((t) => ({ ...t, key: String(t.address || t.mint || t.symbol) }));
export async function guidedCatalog(state, { solanaMarket } = {}) {
  const { category, values: v = {} } = state;
  if (category === "stocks") return (await import('./guidedStockResearch.js')).loadStockResearchCatalog(state);
  if (category === "futures" && !["positions", "spot"].includes(state.action)) return (await import('./guidedFuturesResearch.js')).loadFuturesResearchCatalog(state);
  if (category === "shop") return (await import('./guidedDomainResearch.js')).loadShopResearchCatalog(state);
  const evm = EVM_CHAIN_ORDER.map((id) => ({
    id: String(id),
    name: EVM_CHAINS[id].name,
  }));
  let chains = [...evm, { id: "solana", name: "Solana" }];
  if (category === "bridge")
    chains = BRIDGE_CHAINS.map((c) => ({ ...c, id: String(c.id) }));
  if (category === "loan")
    chains = lendingChains().map((id) => ({
      id: String(id),
      name:
        id === SOLANA_LENDING_CHAIN_ID
          ? "Solana · Kamino"
          : EVM_CHAINS[id]?.name || String(id),
    }));
  if (["security", "protection"].includes(category)) chains = evm;
  const chain = v.chain || chains[0]?.id;
  let tokens = tokenRows(
    chain === "solana" ? SOLANA_BASE_TOKENS : TOKENS[chain],
  );
  const bridgeRows = chainId => tokenRows(BRIDGE_TOKENS[chainId]).map(token => {
    const pinned = (TOKENS[chainId] || []).find(row => row.address?.toLowerCase() === token.address?.toLowerCase());
    return { ...token, coingeckoId: pinned?.coingeckoId || null };
  });
  if (category === "bridge") tokens = bridgeRows(chain);
  if (category === "loan")
    tokens = tokenRows(
      Number(chain) === SOLANA_LENDING_CHAIN_ID
        ? solanaMarket?.assets || []
        : lendingAssetsFor(chain),
    );
  if (["security", "protection"].includes(category))
    tokens = tokens.filter(
      (t) => !t.native && /^0x[a-fA-F0-9]{40}$/.test(t.address || ""),
    );
  return {
    chains,
    tokens,
    destinationTokens: bridgeRows(v.toChain),
    chainName:
      chains.find((c) => c.id === String(chain))?.name || String(chain),
    // Llama uses BSC, not the UI's full BNB chain name.
    yieldChain:
      {
        56: "BSC",
        1: "Ethereum",
        42161: "Arbitrum",
        8453: "Base",
        137: "Polygon",
        10: "Optimism",
        43114: "Avalanche",
        solana: "Solana",
      }[chain] || EVM_CHAINS[chain]?.name,
  };
}
export function guidedToken(state, catalog, field = "from") {
  return (
    field === "to" && state.category === "bridge"
      ? catalog.destinationTokens
      : catalog.tokens
  )?.find((t) => t.key === state.values?.[field]);
}
