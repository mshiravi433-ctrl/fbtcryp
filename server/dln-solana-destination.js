/** Finalized direct SPL/native delivery, not an indexer fulfillment label.
 * The complete fulfillOrder instruction, genuine scoped event, source tuple,
 * receiver ATA/native wallet, transfer CPI and receiver net credit all bind.
 */
import { PublicKey } from '@solana/web3.js';
import config from './dln-solana-proof-config.json' with { type:'json' };
import { anchorDiscriminator, decodeBase58, decodeBorsh, anchorOrderTuple, successfulProgramEvents, toHex } from './dln-solana-codec.js';
import { withFinalizedSolanaRpc, finalizedSolanaTransaction, solanaSignature } from './solana-finalized-proof.js';
const TOKEN='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const ATA='ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
const SYSTEM='11111111111111111111111111111111';
const fail=(reason)=>({verified:false,reason});
const tupleKey=(o)=>JSON.stringify(Array.from(o),(_k,v)=>typeof v==='bigint'?v.toString():typeof v==='string'?v.toLowerCase():v);
const units=(v)=>/^\d+$/.test(String(v))?BigInt(v):null;
export async function readDlnSolanaDestination({record,order,orderId,sourceBlockHash,destinationTxHash}) {
  let receiver,mint,target;
  try {
    receiver=new PublicKey(record.destinationAddress);mint=new PublicKey(record.toToken);
    if(toHex(receiver.toBuffer())!==order.receiverDst || toHex(mint.toBuffer())!==order.takeTokenAddress)return fail('DLN_ORDER_MISMATCH');
    target=mint.toBase58()===SYSTEM?receiver:PublicKey.findProgramAddressSync([receiver.toBuffer(),new PublicKey(TOKEN).toBuffer(),mint.toBuffer()],new PublicKey(ATA))[0];
  }catch{return fail('DLN_PROOF_INPUTS_UNAVAILABLE');}
  if(order.externalCall!=='0x')return fail('EXTERNAL_TRACKER_REQUIRED');
  if(destinationTxHash!=null && !solanaSignature(destinationTxHash))return fail('MALFORMED_TX_HASH');
  return withFinalizedSolanaRpc(async(call)=>{
    let candidate=destinationTxHash,cursor;
    if(!candidate){
      const prior=record.dlnVerification;
      const bound=prior?.orderId===orderId && prior?.sourceBlockHash===sourceBlockHash;
      const before=bound && solanaSignature(prior?.beforeSignature)?prior.beforeSignature:null;
      const checked=bound && Array.isArray(prior.latestChecked)?prior.latestChecked.filter(solanaSignature).slice(-10):[];
      // Always revisit the newest page: a backwards cursor established before
      // fulfillment must not hide a transaction which arrives later.
      const latest=await call('getSignaturesForAddress',[target.toBase58(),{limit:5},'finalized']);
      if(!Array.isArray(latest) || latest.length>5)return fail('DLN_LOGS_UNAVAILABLE');
      const fresh=latest.find(r=>r?.confirmationStatus==='finalized' && solanaSignature(r.signature) && !checked.includes(r.signature));
      let row=fresh;
      if(!row && before){
        const older=await call('getSignaturesForAddress',[target.toBase58(),{limit:5,before},'finalized']);
        if(!Array.isArray(older) || older.length>5)return fail('DLN_LOGS_UNAVAILABLE');
        row=older.find(r=>r?.confirmationStatus==='finalized' && solanaSignature(r.signature));
      }
      if(!row)return {verified:false,pending:true,reason:'DLN_AWAITING_FULFILLMENT',cursor:bound?prior:undefined};
      candidate=row.signature;
      cursor={orderId,sourceBlockHash,beforeSignature:fresh?(before || candidate):candidate,
        latestChecked:fresh?[...checked,candidate].slice(-10):checked};
      if(row.err!==null)return {verified:false,pending:true,reason:'DLN_LOCATING_FULFILLMENT',cursor};
    }
    const proof=await finalizedSolanaTransaction(call,candidate);
    const unverified=(reason)=>destinationTxHash?fail(reason):({verified:false,pending:true,reason,cursor});
    if(!proof.verified)return unverified(proof.reason);
    const {tx,keys}=proof, instructions=tx.transaction.message.instructions;
    const candidates=instructions.map((ix,index)=>({ix,index})).filter(({ix})=>ix.programId===config.destinationProgramId);
    if(candidates.length!==1)return unverified('DLN_LOCATING_FULFILLMENT');
    const {ix,index}=candidates[0];let decoded,events;
    try{
      const data=decodeBase58(ix.data),schema=config.destinationIdl.instructions[0];
      if(!data.subarray(0,8).equals(anchorDiscriminator('global','fulfill_order')))return unverified('DLN_DESTINATION_MISMATCH');
      decoded=decodeBorsh(data,schema.args,config.destinationIdl.types);
      events=successfulProgramEvents(tx.meta.logMessages,config.destinationProgramId,config.destinationIdl);
    }catch{return unverified('DLN_DESTINATION_MISMATCH');}
    if(toHex(decoded.orderId)!==orderId || tupleKey(anchorOrderTuple(decoded.unvalidatedOrder))!==tupleKey(order)
      || events.length!==1 || events[0].length!==1 || toHex(events[0][0].data.orderId)!==orderId)return unverified('DLN_DESTINATION_MISMATCH');
    if(!Array.isArray(ix.accounts) || ix.accounts.length!==8 || ix.accounts.some(k=>!keys.includes(k)) || ix.accounts[3]!==target.toBase58() || ix.accounts[6]!==TOKEN || ix.accounts[7]!==SYSTEM
      || !tx.transaction.message.accountKeys.some(k=>k.pubkey===ix.accounts[1] && k.signer)
      || new PublicKey(events[0][0].data.taker).toBase58()!==ix.accounts[1])return unverified('DLN_DESTINATION_MISMATCH');
    const groups=tx.meta.innerInstructions;
    if(!Array.isArray(groups))return unverified('DLN_DELIVERY_UNVERIFIED');
    const transfers=groups.filter(g=>g.index===index).flatMap(g=>Array.isArray(g.instructions)?g.instructions:[]);
    const native=mint.toBase58()===SYSTEM;
    const delivered=transfers.filter(i=>{
      const p=i.parsed,info=p?.info;
      if(!info || info.source!==ix.accounts[2] || info.destination!==target.toBase58())return false;
      if(native)return i.programId===SYSTEM && p.type==='transfer' && Number.isSafeInteger(info.lamports) && BigInt(info.lamports)===order.takeAmount;
      return i.programId===TOKEN && ['transfer','transferChecked'].includes(p.type) && (p.type!=='transferChecked' || info.mint===mint.toBase58())
        && units(info.amount ?? info.tokenAmount?.amount)===order.takeAmount;
    });
    if(delivered.length!==1)return unverified('DLN_DELIVERY_UNVERIFIED');
    const accountIndex=keys.indexOf(target.toBase58());
    if(accountIndex<0)return unverified('DLN_DELIVERY_UNVERIFIED');
    if(native){
      const pre=tx.meta.preBalances?.[accountIndex],post=tx.meta.postBalances?.[accountIndex];
      if(ix.accounts[2]!==ix.accounts[1] || !Number.isSafeInteger(pre) || !Number.isSafeInteger(post) || pre<0 || post<0 || BigInt(post)-BigInt(pre)<order.takeAmount)return unverified('DLN_DELIVERY_UNVERIFIED');
    }else{
      if(!Array.isArray(tx.meta.postTokenBalances) || !Array.isArray(tx.meta.preTokenBalances))return unverified('DLN_DELIVERY_UNVERIFIED');
      const post=(tx.meta.postTokenBalances || []).filter(b=>b.accountIndex===accountIndex),pre=(tx.meta.preTokenBalances || []).filter(b=>b.accountIndex===accountIndex);
      if(post.length!==1 || pre.length>1 || post[0].owner!==receiver.toBase58() || post[0].mint!==mint.toBase58()
        || (pre[0] && (pre[0].owner!==receiver.toBase58() || pre[0].mint!==mint.toBase58()))
        || (!pre.length && tx.meta.preBalances?.[accountIndex]!==0))return unverified('DLN_DELIVERY_UNVERIFIED');
      const before=pre.length?units(pre[0].uiTokenAmount?.amount):0n,after=units(post[0].uiTokenAmount?.amount);
      if(before==null || after==null || after-before<order.takeAmount)return unverified('DLN_DELIVERY_UNVERIFIED');
    }
    return {verified:true,destinationTxHash:candidate,sourceBlockHash,destinationBlockHash:proof.block.blockhash,
      slot:tx.slot,amountBase:order.takeAmount.toString()};
  });
}
