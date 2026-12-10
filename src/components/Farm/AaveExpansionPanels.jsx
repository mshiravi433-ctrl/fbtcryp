import { createAaveUsdcPanel } from './createAaveUsdcPanel';
import { createAaveUsdcAdapter } from '../../lib/defi/createAaveUsdcAdapter';
import { createAaveUsdcHistory } from '../../lib/defi/createAaveUsdcHistory';
import { AAVE_USDC_MARKETS, matchesAaveUsdcMarket } from '../../lib/defi/aaveUsdcMarkets';
import { aaveExpansionRollout } from '../../lib/farmAaveExpansion';

const panels = AAVE_USDC_MARKETS.map(market => createAaveUsdcPanel({
  adapter: createAaveUsdcAdapter(market),
  history: createAaveUsdcHistory(market.id, market.chainId),
  rollout: aaveExpansionRollout(market.chain.toUpperCase()),
  matches: pool => matchesAaveUsdcMarket(market, pool),
  title: () => `Aave v3 · ${market.chain} · USDC`
}));
export const AaveEthereumUsdcPanel = panels[0];
export const AaveOptimismUsdcPanel = panels[1];
