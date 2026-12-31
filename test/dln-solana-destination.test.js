import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { PublicKey } from '@solana/web3.js';
import { Interface } from 'ethers';
import config from '../server/dln-proof-config.json';
import sol from '../server/dln-solana-proof-config.json';
import vector from './fixtures/dln-solana-fulfill.json';
import { getDlnTransferStatus } from '../server/dln-status.js';
const TOKEN='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', SYSTEM='11111111111111111111111111111111';
const ATA='ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
const src=new Interface(config.abi.DlnSource),owner=`0x${'0a'.repeat(20)}`,giveToken=`0x${'0b'.repeat(20)}`;
const sourceHash=`0x${'1'.repeat(64)}`,sourceBlock=`0x${'3'.repeat(64)}`;
const toHex=(v)=>`0x${new PublicKey(v).toBuffer().toString('hex')}`;
let row,order,source,solTx,status,block,rpc,genesis,records;
const log=(iface,name,values,address)=>({address,...iface.encodeEventLog(iface.getEvent(name),values)});
function rebuild(native=false){
  const target=native?vector.receiver:PublicKey.findProgramAddressSync([new PublicKey(vector.receiver).toBuffer(),new PublicKey(TOKEN).toBuffer(),new PublicKey(vector.mint).toBuffer()],new PublicKey(ATA))[0].toBase58();
  const accounts=[vector.mint,vector.taker,native?vector.taker:vector.takerWallet,target,vector.takerWallet,vector.mint,TOKEN,SYSTEM];
  const keys=[...new Set([...accounts,sol.destinationProgramId])];
  const index=keys.indexOf(target);
  solTx={slot:900,transaction:{signatures:[vector.signature],message:{accountKeys:keys.map(pubkey=>({pubkey,signer:pubkey===vector.taker,writable:true})),
    instructions:[{programId:sol.destinationProgramId,accounts,data:native?vector.encodedNativeFulfill:vector.encodedFulfill}]}},meta:{err:null,
    logMessages:[`Program ${sol.destinationProgramId} invoke [1]`,`Program data: ${vector.encodedFulfilledEvent}`,`Program ${sol.destinationProgramId} success`],
    innerInstructions:[{index:0,instructions:[native?{programId:SYSTEM,parsed:{type:'transfer',info:{source:vector.taker,destination:target,lamports:200}}}:
      {programId:TOKEN,parsed:{type:'transfer',info:{source:vector.takerWallet,destination:target,amount:'200'}}}]}],
    preBalances:keys.map(()=>1000),postBalances:keys.map((_,i)=>i===index?1200:1000),
    preTokenBalances:native?[]:[{accountIndex:index,mint:vector.mint,owner:vector.receiver,uiTokenAmount:{amount:'100'}}],
    postTokenBalances:native?[]:[{accountIndex:index,mint:vector.mint,owner:vector.receiver,uiTokenAmount:{amount:'300'}}]}};
  order=[1,owner,1,giveToken,980,7565164,native?toHex(SYSTEM):toHex(vector.mint),200,toHex(vector.receiver),owner,toHex(vector.receiver),'0x','0x','0x'];
  row.toToken=native?SYSTEM:vector.mint;
  source.logs=[log(src,'CreatedOrder',[order,vector.orderId,'0x',1,1,0,'0x'],config.addresses.source)];
}
beforeEach(()=>{
  row={provider:'dln',fromChain:'1',toChain:'7565164',walletAddress:owner,fromToken:giveToken,toToken:vector.mint,sourceTxHash:sourceHash,
    fromAmount:'1000',expectedAmount:'190',destinationAddress:vector.receiver};
  source={status:'0x1',transactionHash:sourceHash,blockHash:sourceBlock,blockNumber:'0x384',from:owner,to:config.addresses.source};
  genesis=sol.genesisHash;block={blockhash:vector.mint,signatures:[vector.signature]};
  status={value:[{slot:900,confirmationStatus:'finalized',err:null}]};records=[{signature:vector.signature,err:null,confirmationStatus:'finalized'}];rebuild();
  rpc=vi.fn(async(_url,init)=>{
    const {method}=JSON.parse(init.body);const result={eth_chainId:'0x1',eth_blockNumber:'0x3e8',eth_getTransactionReceipt:source,
      eth_getTransactionByHash:{hash:sourceHash,chainId:'0x1',blockHash:sourceBlock,blockNumber:'0x384',from:owner,to:config.addresses.source,value:'0x0'},
      eth_getBlockByNumber:{hash:sourceBlock,number:'0x384',timestamp:'0x64'},
      getGenesisHash:genesis,getTransaction:solTx,getSignatureStatuses:status,getBlock:block,getSignaturesForAddress:records}[method];
    if(result===undefined)throw new Error(`Unexpected call ${method}`);return {ok:true,json:async()=>({result})};
  });vi.stubGlobal('fetch',rpc);
});
afterEach(()=>vi.unstubAllGlobals());
const verify=()=>getDlnTransferStatus(row,{destinationTxHash:vector.signature});
it('verifies the full upstream-encoded order, scoped fulfillment, SPL transfer and receiver net credit',async()=>{
  expect(await verify()).toMatchObject({ok:true,patch:{executionStatus:'COMPLETED',destinationTxHash:vector.signature,actualAmount:'200',
    dlnVerification:{destinationBlockHash:vector.mint,destinationSlot:900}}});
});
it('verifies native SOL delivery using an exact successful transfer and integer receiver balance credit',async()=>{
  rebuild(true);expect((await verify()).patch.executionStatus).toBe('COMPLETED');
  solTx.meta.postBalances[solTx.transaction.message.accountKeys.findIndex(k=>k.pubkey===vector.receiver)]=1100;
  expect((await verify()).code).toBe('DLN_DELIVERY_UNVERIFIED');
});
it.each(['genesis','revert','finality','slot','block','signature','order','event','otherProgram','scope','failedScope','truncatedLogs','signer','receiver','tokenProgram','transfer','transferProgram','transferParent','transferRecipient','mint','netCredit','owner','unsafeNative'])('rejects wrong %s proof',async(field)=>{
  if(field==='genesis')genesis='devnet';
  if(field==='revert')solTx.meta.err={failed:true};
  if(field==='finality')status.value[0].confirmationStatus='confirmed';
  if(field==='slot')status.value[0].slot++;
  if(field==='block')block.signatures=[];
  if(field==='signature')solTx.transaction.signatures[0]='wrong';
  if(field==='order'){order[0]=2;source.logs=[log(src,'CreatedOrder',[order,vector.orderId,'0x',1,1,0,'0x'],config.addresses.source)];}
  if(field==='event')solTx.meta.logMessages[1]=`Program data: ${Buffer.alloc(72).toString('base64')}`;
  if(field==='otherProgram')solTx.transaction.message.instructions[0].programId=SYSTEM;
  if(field==='scope')solTx.meta.logMessages=[`Program ${SYSTEM} invoke [1]`,`Program data: ${vector.encodedFulfilledEvent}`,`Program ${SYSTEM} success`];
  if(field==='failedScope')solTx.meta.logMessages[2]=`Program ${sol.destinationProgramId} failed: error`;
  if(field==='truncatedLogs')solTx.meta.logMessages.pop();
  if(field==='signer')solTx.transaction.message.accountKeys.forEach(k=>{k.signer=false;});
  if(field==='receiver')solTx.transaction.message.instructions[0].accounts[3]=vector.taker;
  if(field==='tokenProgram')solTx.transaction.message.instructions[0].accounts[6]=SYSTEM;
  if(field==='transfer')solTx.meta.innerInstructions=[];
  if(field==='transferProgram')solTx.meta.innerInstructions[0].instructions[0].programId=SYSTEM;
  if(field==='transferParent')solTx.meta.innerInstructions[0].index=1;
  if(field==='transferRecipient')solTx.meta.innerInstructions[0].instructions[0].parsed.info.destination=vector.taker;
  if(field==='mint')solTx.meta.postTokenBalances[0].mint=vector.taker;
  if(field==='netCredit')solTx.meta.postTokenBalances[0].uiTokenAmount.amount='250';
  if(field==='owner')solTx.meta.postTokenBalances[0].owner=vector.taker;
  if(field==='unsafeNative'){rebuild(true);solTx.meta.innerInstructions[0].instructions[0].parsed.info.lamports=Number.MAX_SAFE_INTEGER+1;}
  expect((await verify()).patch?.executionStatus).not.toBe('COMPLETED');
});
it('discovers at most one candidate per click; an unrelated finalized transaction only advances a bound cursor',async()=>{
  expect((await getDlnTransferStatus(row)).patch.executionStatus).toBe('COMPLETED');
  solTx.transaction.message.instructions=[];
  const pending=await getDlnTransferStatus(row);
  expect(pending).toMatchObject({ok:true,patch:{executionStatus:'DESTINATION_PENDING',dlnVerification:{beforeSignature:vector.signature,orderId:vector.orderId,sourceBlockHash:sourceBlock}}});
  row.dlnVerification=pending.patch.dlnVerification;
  await getDlnTransferStatus(row);
  const calls=rpc.mock.calls.map(([,i])=>JSON.parse(i.body)).filter(c=>c.method==='getSignaturesForAddress');
  expect(calls.at(-1).params[1]).toEqual({limit:5,before:vector.signature});
});
it('does not retry the same failed discovery candidate or treat an empty page as completion',async()=>{
  records[0].err={failed:true};const p=await getDlnTransferStatus(row);
  expect(p.patch.dlnVerification.beforeSignature).toBe(vector.signature);
  expect(rpc.mock.calls.some(([,i])=>JSON.parse(i.body).method==='getTransaction')).toBe(false);
  records=[];expect((await getDlnTransferStatus(row)).patch.executionStatus).toBe('DESTINATION_PENDING');
});
it('allows a newly created receiver ATA only with a zero pre-account balance',async()=>{
  const index=solTx.meta.postTokenBalances[0].accountIndex;
  solTx.meta.preTokenBalances=[];solTx.meta.preBalances[index]=0;
  expect((await verify()).patch.executionStatus).toBe('COMPLETED');
  solTx.meta.preBalances[index]=1000;expect((await verify()).code).toBe('DLN_DELIVERY_UNVERIFIED');
});
it('rechecks the latest page so a fulfillment arriving after historical scanning is not hidden by its cursor',async()=>{
  const instructions=solTx.transaction.message.instructions;
  solTx.transaction.message.instructions=[];
  row.dlnVerification=(await getDlnTransferStatus(row)).patch.dlnVerification;
  expect(row.dlnVerification.beforeSignature).toBe(vector.signature);
  const newer=`4${vector.signature.slice(1)}`;
  records=[{signature:newer,err:null,confirmationStatus:'finalized'}];
  solTx.transaction.message.instructions=instructions;solTx.transaction.signatures=[newer];block.signatures=[newer];
  expect(await getDlnTransferStatus(row)).toMatchObject({ok:true,patch:{executionStatus:'COMPLETED',destinationTxHash:newer}});
});

it.each(['1'.repeat(88),'z'.repeat(88),'3'.repeat(64)])('rejects a base58 label that does not decode to a 64-byte signature',async(signature)=>{
  expect(await getDlnTransferStatus(row,{destinationTxHash:signature})).toMatchObject({ok:false,code:'MALFORMED_TX_HASH'});
  expect(rpc.mock.calls.map(([,init])=>JSON.parse(init.body).method)).not.toContain('getTransaction');
});
