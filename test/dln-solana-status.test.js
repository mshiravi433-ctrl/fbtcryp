import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { Interface } from 'ethers';
import config from '../server/dln-proof-config.json';
import sol from '../server/dln-solana-proof-config.json';
import vector from './fixtures/dln-solana-created-order.json';
import { getDlnTransferStatus } from '../server/dln-status.js';
import { readDlnSolanaSource } from '../server/dln-solana-proof.js';
const dst = new Interface(config.abi.DlnDestination);
const erc20 = new Interface(['event Transfer(address indexed from,address indexed to,uint256 value)']);
const receiver = `0x${'0c'.repeat(20)}`, takeToken = `0x${'0d'.repeat(20)}`;
const destinationHash = `0x${'2'.repeat(64)}`, destinationBlock = `0x${'4'.repeat(64)}`;
const other = '11111111111111111111111111111111';
const program = sol.programId;
const eventLines = () => [`Program data: ${vector.createdOrder}`, `Program data: ${vector.createdOrderId}`];
const frame = (id, data, depth = 1, exit = 'success') => [`Program ${id} invoke [${depth}]`, ...data, `Program ${id} ${exit}`];
let row, tx, status, block, destination, genesis, rpc, order;
const log = (iface, name, values, address) => ({ address, ...iface.encodeEventLog(iface.getEvent(name), values) });
beforeEach(() => {
  row = { ...vector, provider: 'dln', fromChain: '7565164', toChain: '8453', toToken: takeToken, destinationAddress: receiver,
    fromAmount: '1000', expectedAmount: '190' };
  tx = { slot: 900, transaction: { signatures: [row.sourceTxHash], message: { header: { numRequiredSignatures: 1 }, accountKeys: [row.walletAddress] } },
    meta: { err: null, logMessages: frame(program, eventLines()) } };
  status = { value: [{ slot: 900, confirmationStatus: 'finalized', err: null }] };
  block = { blockhash: vector.fromToken, signatures: [row.sourceTxHash] };
  genesis = sol.genesisHash;
  order = [18446744073709551614n, `0x${'0a'.repeat(32)}`, 7565164n, `0x${'0b'.repeat(32)}`, 980n,
    8453n, takeToken, 200n, receiver, `0x${'0a'.repeat(32)}`, receiver, '0x', '0x', '0x'];
  destination = { status: '0x1', transactionHash: destinationHash, blockHash: destinationBlock, blockNumber: '0x3df', logs: [
    log(dst, 'FulfilledOrder', [order,vector.orderId,receiver,receiver], config.addresses.destination),
    log(erc20, 'Transfer', [config.addresses.destination,receiver,200n], takeToken)] };
  rpc = vi.fn(async (_url, init) => {
    const { method } = JSON.parse(init.body);
    const result = { getGenesisHash: genesis, getTransaction: tx, getSignatureStatuses: status, getBlock: block,
      eth_chainId: '0x2105', eth_blockNumber: '0x3e8', eth_getTransactionReceipt: destination,
      eth_getBlockByNumber: { number: '0x3df', hash: destinationBlock, timestamp: '0x64' } }[method];
    if (result === undefined) throw new Error(`Unexpected network read ${method}`);
    return { ok: true, json: async () => ({ result }) };
  });
  vi.stubGlobal('fetch', rpc);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const verify = () => getDlnTransferStatus(row, { destinationTxHash: destinationHash });
it('decodes an independently Anchor-encoded vector, preserves uint64 nonce, and completes only with matching EVM delivery', async () => {
  expect(await readDlnSolanaSource(row)).toMatchObject({ verified: true, order, sourceBlockHash: block.blockhash, orderId: vector.orderId });
  expect(await verify()).toMatchObject({ ok: true, patch: { executionStatus: 'COMPLETED', actualAmount: '200', destinationTxHash: destinationHash,
    dlnVerification: { sourceBlockHash: block.blockhash, destinationBlockHash: destinationBlock } } });
  const calls = rpc.mock.calls.map(([,i])=>JSON.parse(i.body));
  expect(calls.filter((c)=>c.method==='getTransaction').every((c)=>c.params[1].commitment==='finalized')).toBe(true);
  expect(calls.filter((c)=>c.method==='getBlock').every((c)=>c.params[1].commitment==='finalized')).toBe(true);
  expect(calls.every((c)=>!['sendTransaction','eth_sendRawTransaction'].includes(c.method))).toBe(true);
});
it('supports a successful source CPI without trusting a child program copying the event bytes', async () => {
  tx.meta.logMessages = frame(other, frame(program,eventLines(),2));
  expect((await verify()).patch.executionStatus).toBe('COMPLETED');
  tx.meta.logMessages = frame(program,frame(other,eventLines(),2));
  expect((await verify()).ok).toBe(false);
});
it.each(['wrongProgram','unscoped','missingExit','wrongExit','depth','failedInvocation','rolledBackParent','splitPair','duplicate','twoOrders','truncated','trailing','malformed','missingId','oversized'])('rejects %s logs instead of treating copied Program data as source proof', async (field) => {
  if(field==='wrongProgram')tx.meta.logMessages=frame(other,eventLines());
  if(field==='unscoped')tx.meta.logMessages=eventLines();
  if(field==='missingExit')tx.meta.logMessages.pop();
  if(field==='wrongExit')tx.meta.logMessages[3]=`Program ${other} success`;
  if(field==='depth')tx.meta.logMessages=frame(program,eventLines(),2);
  if(field==='failedInvocation')tx.meta.logMessages=frame(program,eventLines(),1,'failed: custom program error');
  if(field==='rolledBackParent')tx.meta.logMessages=frame(other,frame(program,eventLines(),2),1,'failed: custom program error');
  if(field==='splitPair')tx.meta.logMessages=[...frame(program,[eventLines()[0]]),...frame(program,[eventLines()[1]])];
  if(field==='duplicate')tx.meta.logMessages=frame(program,[...eventLines(),eventLines()[1]]);
  if(field==='twoOrders')tx.meta.logMessages=[...frame(program,eventLines()),...frame(program,eventLines())];
  if(field==='truncated')tx.meta.logMessages=frame(program,[`Program data: ${Buffer.from(vector.createdOrder,'base64').subarray(0,40).toString('base64')}`,eventLines()[1]]);
  if(field==='trailing')tx.meta.logMessages=frame(program,[`Program data: ${Buffer.concat([Buffer.from(vector.createdOrder,'base64'),Buffer.from([0])]).toString('base64')}`,eventLines()[1]]);
  if(field==='malformed')tx.meta.logMessages=frame(program,['Program data: !!!!!',eventLines()[1]]);
  if(field==='missingId')tx.meta.logMessages=frame(program,[eventLines()[0]]);
  if(field==='oversized')tx.meta.logMessages=Array(2001).fill('Program log: excessive');
  const result = await verify(); expect(result.ok).toBe(false); expect(result.patch).toBeUndefined();
});
it.each(['genesis','finality','statusSlot','statusRevert','receiptRevert','txHash','signer','blockMissing','blockSignature','maker','mint','destinationReceiver','destinationToken','expectedAmount','sourceAmount','destinationTuple','delivery'])('does not complete with wrong or missing %s', async (field) => {
  if(field==='genesis')genesis='not-mainnet';
  if(field==='finality')status.value[0].confirmationStatus='confirmed';
  if(field==='statusSlot')status.value[0].slot++;
  if(field==='statusRevert')status.value[0].err={InstructionError:[0,'error']};
  if(field==='receiptRevert')tx.meta.err={InstructionError:[0,'error']};
  if(field==='txHash')tx.transaction.signatures[0]='wrong';
  if(field==='signer'){tx.transaction.message.header.numRequiredSignatures=1;tx.transaction.message.accountKeys=[other,row.walletAddress];}
  if(field==='blockMissing')block=null;
  if(field==='blockSignature')block.signatures=[];
  if(field==='maker')row.walletAddress=other;
  if(field==='mint')row.fromToken=other;
  if(field==='destinationReceiver')row.destinationAddress=takeToken;
  if(field==='destinationToken')row.toToken=receiver;
  if(field==='expectedAmount')row.expectedAmount='201';
  if(field==='sourceAmount')row.fromAmount='979';
  if(field==='destinationTuple'){order[0]=1;destination.logs[0]=log(dst,'FulfilledOrder',[order,vector.orderId,receiver,receiver],config.addresses.destination);}
  if(field==='delivery')destination.logs.pop();
  expect((await verify()).patch?.executionStatus).not.toBe('COMPLETED');
  if(field==='genesis')expect(rpc.mock.calls.every(([,i])=>JSON.parse(i.body).method==='getGenesisHash')).toBe(true);
});
it('pins genesis on every fallback and refuses RPC outages', async () => {
  vi.stubEnv('SOLANA_RPC_URL','https://custom.invalid');
  const original=rpc.getMockImplementation();
  rpc.mockImplementation(async (url,init) => url.includes('custom.invalid') ? { ok:true,json:async()=>({result:'devnet'}) } : original(url,init));
  expect((await verify()).patch.executionStatus).toBe('COMPLETED');
  expect(rpc.mock.calls.filter(([url])=>url.includes('custom.invalid'))).toHaveLength(1);
  rpc.mockRejectedValue(new Error('offline'));
  expect(await verify()).toEqual({ok:false,code:'RPC_UNAVAILABLE'});
});
it('does not enable native or Solana destinations without independent delivery proofs', async () => {
  row.toChain='7565164';expect(await verify()).toEqual({ok:false,code:'EXTERNAL_TRACKER_REQUIRED'});
  expect(rpc).not.toHaveBeenCalled();
});
it('rejects external-call orders and noncanonical option tags from the pinned layout', async () => {
  const bytes=Buffer.from(vector.createdOrder,'base64'), tag=bytes.length-17;
  const external=Buffer.concat([bytes.subarray(0,tag),Buffer.from([1]),Buffer.alloc(32,7),bytes.subarray(tag+1)]);
  tx.meta.logMessages=frame(program,[`Program data: ${external.toString('base64')}`,eventLines()[1]]);
  expect(await verify()).toEqual({ok:false,code:'EXTERNAL_TRACKER_REQUIRED'});
  bytes[tag]=2;
  tx.meta.logMessages=frame(program,[`Program data: ${bytes.toString('base64')}`,eventLines()[1]]);
  expect(await verify()).toEqual({ok:false,code:'DLN_SOURCE_EVENTS_UNAVAILABLE'});
});
it('bounds fallback latency across endpoints instead of multiplying the timeout per RPC call', async () => {
  vi.stubEnv('SOLANA_RPC_URL','https://one.invalid,https://two.invalid,https://three.invalid,https://four.invalid,https://five.invalid');
  let clock=1000;const now=vi.spyOn(Date,'now').mockImplementation(()=>clock);
  rpc.mockImplementation(async(_url,init)=>{clock+=4000;const {method}=JSON.parse(init.body);if(method==='getGenesisHash')return {ok:true,json:async()=>({result:sol.genesisHash})};throw new Error('unavailable');});
  try {expect(await verify()).toEqual({ok:false,code:'RPC_UNAVAILABLE'});expect(rpc.mock.calls.length).toBeLessThanOrEqual(5);}
  finally {now.mockRestore();}
});
