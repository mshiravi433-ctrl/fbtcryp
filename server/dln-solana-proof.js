/** Finalized Solana source proof. Only successful authentic program invocation
 * frames can contribute an event pair; arbitrary log strings are not proof. */
import { solanaSignature } from './solana-finalized-proof.js';
import { createHash } from 'node:crypto';
import config from './dln-solana-proof-config.json' with { type: 'json' };
const fail = (reason) => ({ verified: false, reason });
const hex = (v) => `0x${Buffer.from(v || []).toString('hex')}`;
const be = (v) => BigInt(hex(v));
// A bounded reader for the pinned IDL's two events. No SDK/Anchor runtime is
// needed. Reject truncated, noncanonical option and trailing bytes.
function decodeEvent(encoded) {
  if (encoded.length > 8192 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) throw new Error('BAD_EVENT');
  const bytes = Buffer.from(encoded, 'base64'); let offset = 8;
  const event = config.idl.events.find((e) => bytes.subarray(0,8).equals(createHash('sha256').update(`event:${e.name}`).digest().subarray(0,8)));
  if (!event) return null;
  const take = (n) => { if (n < 0 || offset+n > bytes.length) throw new Error('BAD_EVENT'); const v=bytes.subarray(offset,offset+n);offset+=n;return v; };
  const fields = (fs) => Object.fromEntries(fs.map((f)=>[f.name,read(f.type)]));
  const read = (t) => {
    if(t === 'u64')return take(8).readBigUInt64LE();
    if(t === 'bytes'){const n=take(4).readUInt32LE();if(n>64)throw new Error('BAD_EVENT');return take(n);}
    if(t.array?.[0]==='u8')return take(t.array[1]);
    if(t.option){const tag=take(1)[0];if(tag>1)throw new Error('BAD_EVENT');return tag ? read(t.option) : null;}
    const def=config.idl.types.find((v)=>v.name===t.defined);
    if(!def || def.type.kind!=='struct')throw new Error('BAD_EVENT');return fields(def.type.fields);
  };
  const data=fields(event.fields);
  if(offset!==bytes.length)throw new Error('BAD_EVENT');return {name:event.name,data};
}
export async function readDlnSolanaSource(record) {
  const { PublicKey } = await import('@solana/web3.js');
  let wallet, mint;
  try {
    wallet = new PublicKey(record.walletAddress);
    mint = new PublicKey(record.fromToken);
    if (!solanaSignature(record.sourceTxHash)) return fail('MALFORMED_TX_HASH');
  } catch { return fail('DLN_PROOF_INPUTS_UNAVAILABLE'); }
  const urls = [...new Set([...String(process.env.SOLANA_RPC_URL || process.env.VITE_SOLANA_RPC || '').split(',').map((v)=>v.trim()).filter((v)=>/^https:\/\//.test(v)),
    'https://solana-rpc.publicnode.com','https://api.mainnet-beta.solana.com'])];
  const deadline = Date.now() + 18000;
  for (const url of urls.slice(0,4)) {
    if (Date.now() >= deadline) break;
    const call = async (method,params=[]) => {
      if (Date.now() >= deadline) throw new Error('RPC_UNAVAILABLE');
      const res = await fetch(url,{method:'POST',headers:{'content-type':'application/json'},signal:AbortSignal.timeout(Math.max(1, Math.min(4000,deadline-Date.now()))),
        body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
      if(!res.ok)throw new Error('RPC_UNAVAILABLE');
      const json=await res.json();if(json.error || !Object.hasOwn(json,'result'))throw new Error('RPC_UNAVAILABLE');return json.result;
    };
    try {
      if(await call('getGenesisHash')!==config.genesisHash)continue;
      const tx=await call('getTransaction',[record.sourceTxHash,{commitment:'finalized',encoding:'json',maxSupportedTransactionVersion:0}]);
      if(!tx)return fail('RECEIPT_NOT_FOUND');
      if(!tx.meta || tx.meta.err!==null || tx.transaction?.signatures?.[0]!==record.sourceTxHash
        || !Number.isSafeInteger(tx.slot) || tx.slot<1)return fail('DLN_SOURCE_TRANSACTION_INVALID');
      const message=tx.transaction.message;
      const required=message?.header?.numRequiredSignatures;
      if(!Number.isSafeInteger(required) || required<1 || !Array.isArray(message.accountKeys)
        || required>message.accountKeys.length || !Array.isArray(tx.transaction.signatures) || tx.transaction.signatures.length!==required
        || !message.accountKeys.slice(0,required).includes(record.walletAddress))return fail('WRONG_SENDER');
      const status=await call('getSignatureStatuses',[[record.sourceTxHash],{searchTransactionHistory:true}]);
      if(status?.value?.length!==1 || status.value[0]?.err!==null || status.value[0]?.confirmationStatus!=='finalized'
        || status.value[0]?.slot!==tx.slot)return fail('NOT_ENOUGH_CONFIRMATIONS');
      const block=await call('getBlock',[tx.slot,{commitment:'finalized',transactionDetails:'signatures',rewards:false}]);
      if(typeof block?.blockhash!=='string' || !Array.isArray(block.signatures) || !block.signatures.includes(record.sourceTxHash))return fail('BLOCK_UNAVAILABLE');
      try { if(new PublicKey(block.blockhash).toBase58()!==block.blockhash)return fail('BLOCK_UNAVAILABLE'); } catch { return fail('BLOCK_UNAVAILABLE'); }
      const stack=[], groups=[];
      const logs=tx.meta.logMessages;
      if(!Array.isArray(logs) || logs.length>2000)return fail('DLN_SOURCE_EVENTS_UNAVAILABLE');
      for(const line of logs){
        if(typeof line!=='string' || line.length>9000)return fail('DLN_SOURCE_EVENTS_UNAVAILABLE');
        const enter=/^Program ([1-9A-HJ-NP-Za-km-z]+) invoke \[(\d+)\]$/.exec(line);
        if(enter){if(Number(enter[2])!==stack.length+1 || stack.length>=64)return fail('DLN_SOURCE_EVENTS_UNAVAILABLE');stack.push({program:enter[1],events:[],groups:[]});continue;}
        const exit=/^Program ([1-9A-HJ-NP-Za-km-z]+) (success|failed:.*)$/.exec(line);
        if(exit){const frame=stack.pop();if(!frame || frame.program!==exit[1])return fail('DLN_SOURCE_EVENTS_UNAVAILABLE');
          if(exit[2]==='success'){
            if(frame.program===config.programId && frame.events.length)frame.groups.push(frame.events);
            (stack.length?stack.at(-1).groups:groups).push(...frame.groups);
          }continue;}
        if(stack.at(-1)?.program===config.programId && line.startsWith('Program data: ')){
          let event;try{event=decodeEvent(line.slice(14));}catch{return fail('DLN_SOURCE_EVENTS_UNAVAILABLE');}
          if(event)stack.at(-1).events.push(event);
        }
      }
      if(stack.length)return fail('DLN_SOURCE_EVENTS_UNAVAILABLE');
      const pairs=groups.filter((events)=>events.filter(e=>e.name==='CreatedOrder').length===1 && events.filter(e=>e.name==='CreatedOrderId').length===1);
      if(pairs.length!==1 || groups.length!==1 || pairs[0].length!==2)return fail('DLN_ORDER_MISMATCH');
      const o=pairs[0].find(e=>e.name==='CreatedOrder').data.order;
      if(o.externalCall)return fail('EXTERNAL_TRACKER_REQUIRED');
      if(!Buffer.from(o.makerSrc).equals(wallet.toBuffer()) || !Buffer.from(o.give.tokenAddress).equals(mint.toBuffer()))return fail('DLN_ORDER_MISMATCH');
      const order=[BigInt(o.makerOrderNonce.toString()),hex(o.makerSrc),be(o.give.chainId),hex(o.give.tokenAddress),be(o.give.amount),
        be(o.take.chainId),hex(o.take.tokenAddress),be(o.take.amount),hex(o.receiverDst),hex(o.givePatchAuthoritySrc),
        hex(o.orderAuthorityAddressDst),hex(o.allowedTakerDst),hex(o.allowedCancelBeneficiarySrc),'0x'];
      return {verified:true,order,orderId:hex(pairs[0].find(e=>e.name==='CreatedOrderId').data.orderId),
        sourceBlockHash:block.blockhash,slot:tx.slot};
    }catch{/* bounded read-only fallback, never a fabricated success */}
  }
  return fail('RPC_UNAVAILABLE');
}
