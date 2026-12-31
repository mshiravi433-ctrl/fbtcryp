import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { Interface, AbiCoder } from 'ethers';
import config from '../server/dln-proof-config.json';
import { getDlnTransferStatus } from '../server/dln-status.js';
const src = new Interface(config.abi.DlnSource), dst = new Interface(config.abi.DlnDestination);
const erc20 = new Interface(['event Transfer(address indexed from,address indexed to,uint256 value)']);
const owner = `0x${'a'.repeat(40)}`, receiver = `0x${'b'.repeat(40)}`;
const giveToken = `0x${'c'.repeat(40)}`, takeToken = `0x${'d'.repeat(40)}`;
const sourceHash = `0x${'1'.repeat(64)}`, destinationHash = `0x${'2'.repeat(64)}`;
const sourceBlock = `0x${'3'.repeat(64)}`, destinationBlock = `0x${'4'.repeat(64)}`, orderId = `0x${'5'.repeat(64)}`;
let row, order, source, destination, tx, fetchedLogs, taken, rpc, chainMismatch;
const log = (iface,name,values,address) => ({ address, ...iface.encodeEventLog(iface.getEvent(name),values) });
function rebuild() {
  source.logs = [log(src,'CreatedOrder',[order,orderId,'0x',1,1,0,'0x'],config.addresses.source)];
  destination.logs = [log(dst,'FulfilledOrder',[order,orderId,owner,owner],config.addresses.destination),
    log(erc20,'Transfer',[owner,receiver,200n],takeToken)];
  fetchedLogs = [{ ...destination.logs[0], transactionHash: destinationHash, blockHash: destinationBlock }];
}
beforeEach(() => {
  chainMismatch = false;
  row = { provider: 'dln', walletAddress: owner, sourceTxHash: sourceHash, fromChain: '1', toChain: '8453',
    fromToken: giveToken, toToken: takeToken, fromAmount: '1000', expectedAmount: '190', destinationAddress: receiver };
  order = [1,owner,1,giveToken,980,8453,takeToken,200,receiver,owner,owner,'0x','0x','0x'];
  source = { status: '0x1', transactionHash: sourceHash, blockHash: sourceBlock, blockNumber: '0x384', from: owner, to: config.addresses.source };
  destination = { status: '0x1', transactionHash: destinationHash, blockHash: destinationBlock, blockNumber: '0x3df' };
  tx = { hash: sourceHash, blockHash: sourceBlock, blockNumber: '0x384', chainId: '0x1', from: owner, to: config.addresses.source, value: '0x0' };
  taken = [1,owner,1]; rebuild();
  rpc = vi.fn(async (url,init) => {
    const chain = String(url).includes('base') ? 8453 : 1;
    const { method, params } = JSON.parse(init.body);
    const result = { eth_chainId: chainMismatch ? '0x38' : `0x${chain.toString(16)}`, eth_blockNumber: '0x3e8',
      eth_getTransactionReceipt: chain === 1 ? source : destination,
      eth_getTransactionByHash: tx,
      eth_getBlockByNumber: { number: chain===1?'0x384':'0x3df', hash: chain===1?sourceBlock:destinationBlock, timestamp: '0x64' },
      eth_call: dst.encodeFunctionResult('takeOrders',taken), eth_getLogs: fetchedLogs }[method];
    return { ok: true, json: async () => ({ result }) };
  }); vi.stubGlobal('fetch',rpc);
});
afterEach(() => vi.unstubAllGlobals());
it('completes only from both confirmed chain receipts, authentic order, exact receiver/token and destination transfer', async () => {
  expect(await getDlnTransferStatus(row)).toMatchObject({ ok: true, patch: { executionStatus: 'COMPLETED', destinationTxHash: destinationHash, actualAmount: '200' } });
  const pages = rpc.mock.calls.map(([,i])=>JSON.parse(i.body)).filter((c)=>c.method==='eth_getLogs');
  expect(pages).toHaveLength(1);
  expect(BigInt(pages[0].params[0].toBlock)-BigInt(pages[0].params[0].fromBlock)).toBe(399n);
});
it('uses a destination hash only as a fully verified discovery hint', async () => {
  expect((await getDlnTransferStatus(row,{destinationTxHash:destinationHash})).patch.executionStatus).toBe('COMPLETED');
  expect(rpc.mock.calls.some(([,i])=>JSON.parse(i.body).method==='eth_getLogs')).toBe(false);
  destination.logs=[];
  expect(await getDlnTransferStatus(row,{destinationTxHash:destinationHash})).toMatchObject({ok:false,code:'DLN_DESTINATION_MISMATCH'});
});
it.each(['sourceReceipt','sourceRevert','destinationReceipt','destinationRevert','sourceOwner','receiver','sourceToken','destinationToken','amount','externalCall','native','destinationOrder','transfer','removed','chain'])('never completes with missing/wrong %s', async (field) => {
  if(field==='sourceReceipt') source=null;
  if(field==='sourceRevert') source.status='0x0';
  if(field==='destinationReceipt') destination=null;
  if(field==='destinationRevert') destination.status='0x0';
  if(field==='sourceOwner') tx.from=receiver;
  if(field==='receiver') row.destinationAddress=owner;
  if(field==='sourceToken') row.fromToken=takeToken;
  if(field==='destinationToken') row.toToken=giveToken;
  if(field==='amount') row.expectedAmount='201';
  if(field==='externalCall') {order[13]='0x1234';rebuild();}
  if(field==='native') { order[6]=`0x${'0'.repeat(40)}`;row.toToken=order[6];rebuild(); }
  if(field==='destinationOrder') destination.logs[0]=log(dst,'FulfilledOrder',[order,sourceBlock,owner,owner],config.addresses.destination);
  if(field==='transfer') destination.logs.splice(1,1);
  if(field==='removed') destination.logs[0].removed=true;
  if(field==='chain') chainMismatch=true;
  const result=await getDlnTransferStatus(row);
  expect(result.patch?.executionStatus).not.toBe('COMPLETED');
  expect(result.patch?.executionStatus).not.toBe('FAILED');
});
it('preserves destination pending, avoids scans before fulfillment, and never maps cancellation to delivered', async () => {
  for(const status of [0,3]) {
    taken[0]=status;
    expect(await getDlnTransferStatus(row)).toMatchObject({ ok:true,patch:{executionStatus:'DESTINATION_PENDING'} });
  }
  expect(rpc.mock.calls.some(([,i])=>JSON.parse(i.body).method==='eth_getLogs')).toBe(false);
});
it('resumes a bounded historical log cursor without starting an unbounded scan', async () => {
  fetchedLogs=[];
  const first=await getDlnTransferStatus(row);
  expect(first).toMatchObject({ok:true,patch:{executionStatus:'DESTINATION_PENDING',dlnVerification:{scanTo:'600'}}});
  row.dlnVerification=first.patch.dlnVerification;
  expect((await getDlnTransferStatus(row)).patch.dlnVerification.scanTo).toBe('200');
});
it('keeps other non-EVM origins explicitly unsupported instead of using another provider',async()=>{
  row.fromChain='728126428';
  expect(await getDlnTransferStatus(row)).toEqual({ok:false,code:'EXTERNAL_TRACKER_REQUIRED'});
  expect(rpc).not.toHaveBeenCalled();
});

it('binds a forwarded order to the actual wallet sender and its source authority',async()=>{
  order[1]=config.addresses.forwarder;source.to=config.addresses.forwarder;tx.to=config.addresses.forwarder;rebuild();
  expect((await getDlnTransferStatus(row)).patch.executionStatus).toBe('COMPLETED');
  order[9]=receiver;rebuild();
  expect(await getDlnTransferStatus(row)).toMatchObject({ok:false,code:'DLN_ORDER_MISMATCH'});
});

function nativeTraceFixture() {
  const to=config.addresses.destination;
  const destinationTx={hash:destinationHash,blockHash:destinationBlock,blockNumber:'0x3df',chainId:'0x2105',from:owner,to,value:'0xc8',input:'0x12345678'};
  const trace={type:'CALL',from:owner,to,value:'0xc8',input:destinationTx.input,calls:[{type:'CALL',from:to,to:receiver,value:'0xc8',input:'0x'}]};
  const original=rpc.getMockImplementation();
  rpc.mockImplementation(async(url,init)=>{
    const {method}=JSON.parse(init.body);
    if(method==='debug_traceTransaction')return {ok:true,json:async()=>({result:trace})};
    if(method==='eth_getTransactionByHash' && String(url).includes('base'))return {ok:true,json:async()=>({result:destinationTx})};
    return original(url,init);
  });return {trace,destinationTx};
}
it('completes native EVM delivery only with one canonical successful value CALL from DLN to the receiver',async()=>{
  order[6]=`0x${'0'.repeat(40)}`;row.toToken=order[6];rebuild();destination.logs.splice(1,1);
  nativeTraceFixture();
  expect((await getDlnTransferStatus(row,{destinationTxHash:destinationHash})).patch.executionStatus).toBe('COMPLETED');
});
it.each(['unavailable','error','parentError','delegate','recipient','amount','double','rootInput','txChain','context','reorg'])('never invents native delivery with wrong %s trace',async(field)=>{
  order[6]=`0x${'0'.repeat(40)}`;row.toToken=order[6];rebuild();destination.logs.splice(1,1);
  const {trace,destinationTx}=nativeTraceFixture();
  if(field==='unavailable')delete trace.type;
  if(field==='error')trace.calls[0].error='execution reverted';
  if(field==='parentError'){trace.calls=[{type:'CALL',from:owner,to:owner,value:'0x0',error:'reverted',calls:trace.calls}];}
  if(field==='delegate')trace.calls[0].type='DELEGATECALL';
  if(field==='recipient')trace.calls[0].to=owner;
  if(field==='amount')trace.calls[0].value='0xc7';
  if(field==='double')trace.calls.push({...trace.calls[0]});
  if(field==='rootInput')trace.input='0x9999';
  if(field==='txChain')destinationTx.chainId='0x1';
  if(field==='context')destinationTx.blockHash=sourceBlock;
  if(field==='reorg'){
    const original=rpc.getMockImplementation();let blocks=0;
    rpc.mockImplementation(async(url,init)=>{const {method}=JSON.parse(init.body);if(method==='eth_getBlockByNumber'&&String(url).includes('base')&&++blocks>1)return{ok:true,json:async()=>({result:{hash:sourceBlock,number:'0x3df'}})};return original(url,init);});
  }
  expect((await getDlnTransferStatus(row,{destinationTxHash:destinationHash})).patch?.executionStatus).not.toBe('COMPLETED');
});

function externalFixture() {
  const adapter=`0x${'e'.repeat(40)}`,executor=`0x${'f'.repeat(40)}`,payload='0xdeadbeef';
  const envelope={fallbackAddress:receiver,executorAddress:executor,executionFee:0,allowDelayedExecution:false,requireSuccessfullExecution:true,payload};
  const encode=()=>{order[13]=`0x01${AbiCoder.defaultAbiCoder().encode(['tuple(address fallbackAddress,address executorAddress,uint160 executionFee,bool allowDelayedExecution,bool requireSuccessfullExecution,bytes payload)'],[envelope]).slice(2)}`;rebuild();};
  encode();
  const trace={type:'CALL',from:owner,to:config.addresses.destination,value:'0x0',input:'0x12345678',calls:[{type:'CALL',from:config.addresses.destination,to:adapter,value:'0x0',input:'0x4321',calls:[{type:'CALL',from:adapter,to:executor,value:'0x0',input:payload}]}]};
  const original=rpc.getMockImplementation();
  rpc.mockImplementation(async(url,init)=>{
    const {method,params}=JSON.parse(init.body);
    if(method==='eth_call'&&params[0].data===dst.encodeFunctionData('externalCallAdapter'))return{ok:true,json:async()=>({result:dst.encodeFunctionResult('externalCallAdapter',[adapter])})};
    if(method==='eth_getTransactionByHash'&&String(url).includes('base'))return{ok:true,json:async()=>({result:{hash:destinationHash,blockHash:destinationBlock,blockNumber:'0x3df',chainId:'0x2105',from:owner,to:config.addresses.destination,value:'0x0',input:'0x12345678'}})};
    if(method==='debug_traceTransaction')return{ok:true,json:async()=>({result:trace})};
    return original(url,init);
  });return {trace,envelope,encode};
}
it('verifies an atomic v1 external call only with canonical adapter binding, exact successful payload and actual ERC20 delivery',async()=>{
  externalFixture();expect((await getDlnTransferStatus(row,{destinationTxHash:destinationHash})).patch.executionStatus).toBe('COMPLETED');
  const adapterRead=rpc.mock.calls.map(([,i])=>JSON.parse(i.body)).find(c=>c.method==='eth_call');
  expect(adapterRead.params[1]).toEqual({blockHash:destinationBlock,requireCanonical:true});
});
it.each(['delayed','fee','optionalSuccess','fallback','payload','executorFailure','parentFailure','fakeAdapterAncestry','noDelivery'])('does not promote external calls with %s to complete',async(field)=>{
  const {trace,envelope,encode}=externalFixture();
  if(field==='delayed'){envelope.allowDelayedExecution=true;encode();}
  if(field==='fee'){envelope.executionFee=1;encode();}
  if(field==='optionalSuccess'){envelope.requireSuccessfullExecution=false;encode();}
  if(field==='fallback'){envelope.fallbackAddress=owner;encode();}
  if(field==='payload')trace.calls[0].calls[0].input='0x9999';
  if(field==='executorFailure')trace.calls[0].calls[0].error='execution reverted';
  if(field==='parentFailure')trace.calls[0].error='execution reverted';
  if(field==='fakeAdapterAncestry')trace.calls[0].from=owner;
  if(field==='noDelivery')destination.logs.pop();
  expect((await getDlnTransferStatus(row,{destinationTxHash:destinationHash})).patch?.executionStatus).not.toBe('COMPLETED');
});
