/** Code capabilities, NOT proof that credentials/RPCs/production are healthy.
 * Other providers stay discoverable but cannot inherit Nexus' financial proof.
 */
import { isProduction } from './env.js';
export function coverageProofImplemented(provider) {
  if (String(provider?.status).toUpperCase()==='SANDBOX') return !isProduction;
  const a=provider?.adapter?.addresses || {};
  return provider?.providerId==='nexus-mutual'
    && [a.CoverBroker,a.CoverNFT,a.CoverViewer].every(v=>/^0x[a-fA-F0-9]{40}$/.test(String(v || '')) && !/^0x0{40}$/i.test(v));
}
export function verificationCapabilities(provider) {
  const sandbox=String(provider?.status).toUpperCase()==='SANDBOX';
  const coveragePeriod=coverageProofImplemented(provider);
  const payoutAssets=!sandbox && provider?.providerId==='nexus-mutual'?['USDC','DAI']:[];
  return {
    scope:sandbox?'development-simulation':'independent-proof-code',
    coveragePeriod,
    purchaseReady:provider?.enabled===true && provider?.configured===true && coveragePeriod,
    payoutAssets, payoutChainIds:payoutAssets.length?[1]:[],
    productionValidated:false,
    blockedReason:coveragePeriod?null:'COVERAGE_PERIOD_READER_UNAVAILABLE'
  };
}
