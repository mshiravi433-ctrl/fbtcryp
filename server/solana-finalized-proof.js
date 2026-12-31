/** Bounded mainnet-only read session. Discovery is never settlement proof. */
import { decodeBase58 } from './dln-solana-codec.js';
import { PublicKey } from '@solana/web3.js';
import config from './dln-solana-proof-config.json' with { type: 'json' };
const fail = (reason) => ({ verified: false, reason });
export function solanaSignature(s) {
  if(typeof s!=='string' || !/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(s))return false;
  try{return decodeBase58(s).length===64;}catch{return false;}
}
export async function withFinalizedSolanaRpc(work) {
  const urls = [...new Set([...String(process.env.SOLANA_RPC_URL || process.env.VITE_SOLANA_RPC || '').split(',').map(s=>s.trim()).filter(s=>/^https:\/\//i.test(s)),
    'https://solana-rpc.publicnode.com','https://api.mainnet-beta.solana.com'])].slice(0,4);
  const deadline = Date.now()+18000;
  for (const url of urls) {
    if (Date.now() >= deadline) break;
    const call = async (method, params=[]) => {
      if (Date.now() >= deadline) throw new Error('RPC_DEADLINE');
      const response = await fetch(url,{method:'POST',headers:{'content-type':'application/json'},
        signal:AbortSignal.timeout(Math.max(1,Math.min(4000,deadline-Date.now()))),body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
      if(!response.ok)throw new Error('RPC_HTTP_ERROR');
      const json=await response.json();if(json?.error || !Object.hasOwn(json || {},'result'))throw new Error('RPC_ERROR');return json.result;
    };
    try { if(await call('getGenesisHash')!==config.genesisHash)continue;return await work(call); }
    catch { /* transport-only failover; never manufacture a successful proof */ }
  }
  return fail('RPC_UNAVAILABLE');
}
export async function finalizedSolanaTransaction(call, signature) {
  if(!solanaSignature(signature))return fail('MALFORMED_TX_HASH');
  const tx=await call('getTransaction',[signature,{commitment:'finalized',encoding:'jsonParsed',maxSupportedTransactionVersion:0}]);
  if(!tx)return fail('RECEIPT_NOT_FOUND');
  if(tx.meta?.err!==null || tx.transaction?.signatures?.[0]!==signature || !Number.isSafeInteger(tx.slot) || tx.slot<1)return fail('DLN_DESTINATION_TRANSACTION_INVALID');
  const message=tx.transaction.message;
  if(!Array.isArray(message?.accountKeys) || !Array.isArray(message.instructions) || message.instructions.length>1000
    || message.accountKeys.some(k=>typeof k?.pubkey!=='string' || typeof k?.signer!=='boolean'))return fail('DLN_DESTINATION_TRANSACTION_INVALID');
  const keys=message.accountKeys.map(k=>k.pubkey);
  if(new Set(keys).size!==keys.length || tx.transaction.signatures.length!==message.accountKeys.filter(k=>k.signer).length)return fail('DLN_DESTINATION_TRANSACTION_INVALID');
  try { if(keys.some(k=>new PublicKey(k).toBase58()!==k))return fail('DLN_DESTINATION_TRANSACTION_INVALID'); }catch{return fail('DLN_DESTINATION_TRANSACTION_INVALID');}
  const status=await call('getSignatureStatuses',[[signature],{searchTransactionHistory:true}]);
  if(status?.value?.length!==1 || status.value[0]?.err!==null || status.value[0]?.confirmationStatus!=='finalized'
    || status.value[0]?.slot!==tx.slot)return fail('NOT_ENOUGH_CONFIRMATIONS');
  const block=await call('getBlock',[tx.slot,{commitment:'finalized',transactionDetails:'signatures',rewards:false}]);
  if(typeof block?.blockhash!=='string' || !Array.isArray(block.signatures) || !block.signatures.includes(signature))return fail('BLOCK_UNAVAILABLE');
  try {if(new PublicKey(block.blockhash).toBase58()!==block.blockhash)return fail('BLOCK_UNAVAILABLE');}catch{return fail('BLOCK_UNAVAILABLE');}
  return {verified:true,tx,block,keys};
}
