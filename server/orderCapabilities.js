import { COW_CHAIN_IDS, PLATFORM_FEE_BPS } from '../src/lib/cowOrders.js';
import { solanaLimitConfigured, solanaLimitFeeStatus } from './solanaLimitOrders.js';

// Configuration only. Never queries wallets, signs, submits or infers health
// from a present API key. No environment values or credentials are returned.
export function orderCapabilities() {
  const configured = solanaLimitConfigured();
  return {
    schema: 'fbt.order-capabilities.v1',
    mode: 'wallet-signed-conditional-orders',
    at: Date.now(),
    executionVerified: false,
    unattendedTradingAuthorized: false,
    serverHoldsSigningKey: false,
    cow: {
      configured: true,
      supportedChainIds: [...COW_CHAIN_IDS],
      upstreamReachability: 'not-checked',
      walletSignatureRequired: true,
      tokenAllowanceMayBeRequired: true,
      platformFeeBps: PLATFORM_FEE_BPS,
      executionVerified: false
    },
    jupiter: {
      configured,
      blocker: configured ? null : 'JUPITER_API_KEY_NOT_CONFIGURED',
      upstreamReachability: 'not-checked',
      walletSignatureRequired: true,
      apiVersion: 'trigger-v1',
      maintenance: 'legacy-critical-fixes-only-recheck-before-release',
      ...solanaLimitFeeStatus(),
      executionVerified: false
    }
  };
}

export function sendOrderCapabilities(_req, res) {
  return res.set('Cache-Control', 'no-store').json(orderCapabilities());
}
