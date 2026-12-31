/** Atomic EVM V1 envelope support, not generic inference of arbitrary business
 * effects. Delayed calls, fees and fallback-only outcomes remain unverified.
 * Even a successful executor call still needs actual destination delivery.
 * Layout: dln-client 8.3.6 evm/core/client/dln-evm.client.js packCalldata.
 */
import { AbiCoder, Interface } from './ethersLite.js';
import { rpcSession } from './insurance/verification.js';
import { verifySuccessfulValueCall } from './evm-value-proof.js';
import config from './dln-proof-config.json' with { type:'json' };
const lower=(v)=>String(v||'').toLowerCase();
const ENVELOPE='tuple(address fallbackAddress,address executorAddress,uint160 executionFee,bool allowDelayedExecution,bool requireSuccessfullExecution,bytes payload)';
const fail=(reason)=>({verified:false,reason});
export async function verifyDlnExternalCall({chainId,receipt,order,receiver}) {
  const raw=order.externalCall;
  if(typeof raw!=='string' || raw.length>65538 || !/^0x01[0-9a-f]+$/i.test(raw))return fail('EXTERNAL_CALL_UNSUPPORTED');
  const coder=await AbiCoder();let envelope;
  try {
    const data=`0x${raw.slice(4)}`;envelope=coder.decode([ENVELOPE],data)[0];
    if(lower(coder.encode([ENVELOPE],[envelope]))!==lower(data))return fail('EXTERNAL_CALL_UNSUPPORTED');
  }catch{return fail('EXTERNAL_CALL_UNSUPPORTED');}
  if(lower(envelope.fallbackAddress)!==lower(receiver) || envelope.executionFee!==0n || envelope.allowDelayedExecution
    || !envelope.requireSuccessfullExecution || envelope.payload==='0x' || /^0x0{40}$/i.test(envelope.executorAddress))return fail('EXTERNAL_CALL_UNSUPPORTED');
  const rpc=rpcSession(chainId,{budgetMs:18000,timeoutMs:4000}),dst=await Interface(config.abi.DlnDestination);
  const state=await rpc('eth_call',[{to:config.addresses.destination,data:dst.encodeFunctionData('externalCallAdapter')},{blockHash:receipt.blockHash,requireCanonical:true}]);
  if(!state.ok)return fail('EXTERNAL_CALL_PROOF_UNAVAILABLE');
  let adapter;
  try {adapter=dst.decodeFunctionResult('externalCallAdapter',state.result)[0];}catch{return fail('EXTERNAL_CALL_PROOF_UNAVAILABLE');}
  if(/^0x0{40}$/i.test(adapter))return fail('EXTERNAL_CALL_PROOF_UNAVAILABLE');
  const proof=await verifySuccessfulValueCall({chainId,receipt,from:adapter,to:envelope.executorAddress,amount:'0',input:envelope.payload,
    ancestorCall:{from:config.addresses.destination,to:adapter},rpc});
  return proof.verified?{verified:true,executor:envelope.executorAddress,adapter,method:'atomic-v1-executor-and-delivery'}:fail('EXTERNAL_CALL_NOT_EXECUTED');
}
