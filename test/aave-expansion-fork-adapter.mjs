import { AAVE_USDC_MARKETS } from '../src/lib/defi/aaveUsdcMarkets';
import { createAaveUsdcAdapter } from '../src/lib/defi/createAaveUsdcAdapter';
export const adapters = Object.fromEntries(AAVE_USDC_MARKETS.map(m => [m.id, createAaveUsdcAdapter(m)]));
export { simulateGuardedStep } from '../src/lib/defi/guardedExecution';
export { assertSignerContext } from '../src/lib/defi/executionGuards';
