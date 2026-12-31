/** Repair missing activation bookkeeping only after fresh independent proof.
 * Never rewrites the coverage, increases limits, pays, signs, or starts a new
 * period. Unknown/cancelled/mismatched aggregates remain operator work.
 */
import * as store from './store.js';
import { verifyReceipt } from './indexer.js';
import { emit } from './events.js';
import { insertDerivedRecord } from './conditional-record.js';
import { isProduction } from './env.js';
const lower=(v)=>String(v||'').toLowerCase();
export async function recoverActivation({coverageId,owner,txHash}) {
  const cov=await store.getFresh('coverage',coverageId);
  if(!cov || cov.coverageId!==coverageId || !['ACTIVE','EXPIRED'].includes(cov.status) || cov.verificationVersion!==2 || lower(cov.owner)!==lower(owner)
    || !cov.txHash || lower(cov.txHash)!==lower(txHash))return null;
  const snapshot=JSON.stringify(cov);
  const proof=await verifyReceipt({kind:'coverage-activation',providerId:cov.providerId,txHash,chainId:cov.chainId,owner:cov.owner,
    recipient:cov.contractAddress,amountMicro:cov.premiumMicro,coverageId});
  if(!proof.verified)return null;
  if(proof.method==='sandbox-simulated'){if(isProduction)return null;}
  else if(String(proof.coverId)!==String(cov.coverId) || proof.startedAt!==cov.startedAt || proof.expiresAt!==cov.expiresAt)return null;
  if(JSON.stringify(await store.getFresh('coverage',coverageId))!==snapshot)return null;
  let ledger=await store.getFresh('provider-ledger',`coverage-${coverageId}`);
  const fields=['coverageId','providerId','quoteId','productId','chainId','protectionType','protocol','coverageAmountMicro',
    'premiumMicro','totalCostMicro','currency','coverId','startedAt','expiresAt','verificationVersion','contractAddress'];
  if(ledger && (!['ACTIVE','EXPIRED'].includes(ledger.status) || lower(ledger.owner)!==lower(cov.owner)
    || lower(ledger.txHash)!==lower(cov.txHash) || fields.some(k=>String(ledger[k] ?? '')!==String(cov[k] ?? ''))))return null;
  if(!ledger){
    const inserted=await insertDerivedRecord({kind:'provider-ledger',id:`coverage-${coverageId}`,value:{...cov},
      guardKind:'coverage',guardId:coverageId,guardValue:cov,read:store.getFresh,write:store.set});
    if(!inserted)return null; // concurrent writer/cancellation: retry fresh, never overwrite
  }
  if(JSON.stringify(await store.getFresh('coverage',coverageId))!==snapshot)return null;
  const { trackCoverageForIncidents } = await import('./monitoring.js');
  await trackCoverageForIncidents(coverageId);
  // Idempotent persisted event ID. External delivery remains at-least-once.
  await emit({id:`coverage-activated:${coverageId}`,type:'CoverageActivated',wallet:cov.owner,providerId:cov.providerId,coverageId,payload:{coverageId,txHash:cov.txHash}});
  return {coverage:cov,recovered:true};
}
