/** Independently verify direct EVM-destination DLN delivery, never infer it from source
 * confirmation or an indexer's status. One bounded log page per explicit read;
 * a destination hash, if supplied, is an untrusted discovery hint only.
 */
import { verifyDlnExternalCall } from './dln-external-call-proof.js';
import { verifyNativeDelivery } from './evm-value-proof.js';
import { Interface } from './ethersLite.js';
import { rpcSession, verifyEvmReceipt } from './insurance/verification.js';
import { DLN_EVM_CHAINS } from './dln.js';
import { readDlnSolanaDestination } from './dln-solana-destination.js';
import { readDlnSolanaSource } from './dln-solana-proof.js';
import config from './dln-proof-config.json' with { type: 'json' };
const lower = (v) => String(v || '').toLowerCase();
const hash = (v) => /^0x[0-9a-f]{64}$/i.test(String(v || ''));
const address = (v) => /^0x[0-9a-f]{40}$/i.test(String(v || ''));
const uint = (v) => /^\d+$/.test(String(v)) ? BigInt(v) : null;
const token = (v) => lower(v) === '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee' ? `0x${'0'.repeat(40)}` : lower(v);
const events = (receipt, iface, emitter, name) => (receipt.logs || []).flatMap((log) => {
  if (log.removed || lower(log.address) !== lower(emitter)) return [];
  try { const e = iface.parseLog(log); return e?.name === name ? [{ ...e, log }] : []; } catch { return []; }
});
const fail = (code) => ({ ok: false, code });
const pending = (state, reason, cursor) => ({ ok: true, provider: 'dln', patch: { executionStatus: state,
  providerStatus: reason, ...(cursor ? { dlnVerification: cursor } : {}) } });
function tupleKey(order) { return JSON.stringify(Array.from(order), (_k,v) => typeof v === 'bigint' ? v.toString() : typeof v === 'string' ? lower(v) : v); }
export async function getDlnTransferStatus(record, { destinationTxHash = null } = {}) {
  const solanaSource = Number(record.fromChain) === 7565164;
  const solanaDestination = Number(record.toChain) === 7565164;
  let destinationAddress = lower(record.destinationAddress), destinationToken = token(record.toToken);
  if (solanaDestination) {
    try { const { PublicKey } = await import('@solana/web3.js');
      destinationAddress = `0x${new PublicKey(record.destinationAddress).toBuffer().toString('hex')}`;
      destinationToken = `0x${new PublicKey(record.toToken).toBuffer().toString('hex')}`;
    } catch { return fail('DLN_PROOF_INPUTS_UNAVAILABLE'); }
  }
  if ((!solanaSource && !DLN_EVM_CHAINS.has(Number(record.fromChain))) || (!solanaDestination && !DLN_EVM_CHAINS.has(Number(record.toChain)))) return fail('EXTERNAL_TRACKER_REQUIRED');
  if ((!solanaSource && (!hash(record.sourceTxHash) || !address(record.walletAddress) || !address(record.fromToken)))
      || (!solanaDestination && (!address(record.destinationAddress) || !address(record.toToken))) || uint(record.expectedAmount) == null || uint(record.fromAmount) == null) return fail('DLN_PROOF_INPUTS_UNAVAILABLE');
  const src = await Interface(config.abi.DlnSource), dst = await Interface(config.abi.DlnDestination);
  let order, orderId, sourceBlockHash;
  if (solanaSource) {
    const proof = await readDlnSolanaSource(record);
    if (!proof.verified) return fail(proof.reason);
    // Normalize to the same named ABI tuple consumed below. Solana maker/mint
    // equality was checked as raw 32-byte addresses, never lowercased base58.
    const encoded = src.encodeEventLog(src.getEvent('CreatedOrder'), [proof.order,proof.orderId,'0x',0,0,0,'0x']);
    ({order,orderId} = src.parseLog(encoded).args);
    sourceBlockHash = proof.sourceBlockHash;
    if (order.giveChainId !== 7565164n || order.takeChainId !== BigInt(record.toChain)
      || lower(order.receiverDst) !== destinationAddress || token(order.takeTokenAddress) !== destinationToken
      || order.takeAmount <= 0n || order.takeAmount < BigInt(record.expectedAmount)
      || order.giveAmount <= 0n || order.giveAmount > BigInt(record.fromAmount)) return fail('DLN_ORDER_MISMATCH');
  } else {
    const source = await verifyEvmReceipt({ chainId: Number(record.fromChain), txHash: record.sourceTxHash,
      expect: { from: record.walletAddress }, includeReceipt: true });
    if (!source.verified) return fail(source.reason);
    sourceBlockHash = source.receipt.blockHash;
    const orders = events(source.receipt, src, config.addresses.source, 'CreatedOrder').filter(({ args: { order: o } }) =>
      o.giveChainId === BigInt(record.fromChain) && o.takeChainId === BigInt(record.toChain)
      && (lower(o.makerSrc) === lower(record.walletAddress)
        || (lower(source.receipt.to) === lower(config.addresses.forwarder) && lower(o.makerSrc) === lower(config.addresses.forwarder)
          && lower(o.givePatchAuthoritySrc) === lower(record.walletAddress)))
      && lower(o.receiverDst) === destinationAddress
      && token(o.giveTokenAddress) === token(record.fromToken) && token(o.takeTokenAddress) === destinationToken
      && o.takeAmount > 0n && o.takeAmount >= BigInt(record.expectedAmount) && o.giveAmount > 0n && o.giveAmount <= BigInt(record.fromAmount));
    if (orders.length !== 1) return fail('DLN_ORDER_MISMATCH');
    ({ order, orderId } = orders[0].args);
  }
  if (order.externalCall !== '0x' && (solanaDestination || token(order.takeTokenAddress) === `0x${'0'.repeat(40)}`)) return fail('EXTERNAL_TRACKER_REQUIRED');
  if (solanaDestination) {
    const proof = await readDlnSolanaDestination({record,order,orderId,sourceBlockHash,destinationTxHash});
    if (!proof.verified) return proof.pending ? pending('DESTINATION_PENDING',proof.reason,proof.cursor) : fail(proof.reason);
    return {ok:true,provider:'dln',patch:{executionStatus:'COMPLETED',destinationTxHash:proof.destinationTxHash,
      actualAmount:proof.amountBase,providerStatus:'DLN_INDEPENDENTLY_VERIFIED',
      dlnVerification:{orderId,sourceBlockHash,destinationBlockHash:proof.destinationBlockHash,destinationSlot:proof.slot}}};
  }
  const rpc = rpcSession(Number(record.toChain));
  const head = await rpc('eth_blockNumber');
  if (!head.ok || !/^0x[0-9a-f]+$/i.test(head.result)) return fail('RPC_UNAVAILABLE');
  const height = BigInt(head.result);
  const old = record.dlnVerification;
  let scanTo = old?.orderId === orderId && old?.sourceBlockHash === sourceBlockHash && uint(old?.scanTo) != null
    ? BigInt(old.scanTo) : height;
  if (scanTo > height) scanTo = height;
  const from = scanTo > 399n ? scanTo - 399n : 0n;
  const cursor = { orderId, sourceBlockHash, scanTo: (from > 0n ? from - 1n : 0n).toString() };
  let candidate = destinationTxHash;
  if (candidate != null && !hash(candidate)) return fail('MALFORMED_TX_HASH');
  if (!candidate) {
    // Do not scan busy destination logs before the contract knows fulfillment.
    const state = await rpc('eth_call', [{ to: config.addresses.destination, data: dst.encodeFunctionData('takeOrders', [orderId]) }, 'latest']);
    if (!state.ok) return fail('RPC_UNAVAILABLE');
    try {
      const taken = dst.decodeFunctionResult('takeOrders', state.result);
      if (![1n, 2n].includes(taken.status) || taken.giveChainId !== BigInt(record.fromChain)) return pending('DESTINATION_PENDING', 'DLN_AWAITING_FULFILLMENT');
    } catch { return fail('DLN_STATE_UNAVAILABLE'); }
    const logs = await rpc('eth_getLogs', [{ address: config.addresses.destination,
      topics: [dst.getEvent('FulfilledOrder').topicHash], fromBlock: `0x${from.toString(16)}`, toBlock: `0x${scanTo.toString(16)}` }]);
    if (!logs.ok || !Array.isArray(logs.result) || logs.result.length > 2000) return fail('DLN_LOGS_UNAVAILABLE');
    const matches = events({ logs: logs.result }, dst, config.addresses.destination, 'FulfilledOrder')
      .filter((e) => lower(e.args.orderId) === lower(orderId) && tupleKey(e.args.order) === tupleKey(order));
    if (matches.length !== 1 || !hash(matches[0].log.transactionHash)) return pending('DESTINATION_PENDING', 'DLN_LOCATING_FULFILLMENT', cursor);
    candidate = matches[0].log.transactionHash;
  }
  const proof = await verifyEvmReceipt({ chainId: Number(record.toChain), txHash: candidate, includeReceipt: true });
  if (!proof.verified) return fail(proof.reason);
  const fulfilled = events(proof.receipt, dst, config.addresses.destination, 'FulfilledOrder')
    .filter((e) => lower(e.args.orderId) === lower(orderId) && tupleKey(e.args.order) === tupleKey(order));
  if (fulfilled.length !== 1) return fail('DLN_DESTINATION_MISMATCH');
  if (order.externalCall !== '0x') {
    const executed = await verifyDlnExternalCall({chainId:Number(record.toChain),receipt:proof.receipt,order,receiver:record.destinationAddress});
    if (!executed.verified) return fail(executed.reason);
  }
  // Native delivery requires an actual successful value CALL from the DLN
  // contract, not an event label or a floating-point balance difference.
  if (token(order.takeTokenAddress) !== `0x${'0'.repeat(40)}`) {
    const erc20 = await Interface(['event Transfer(address indexed from,address indexed to,uint256 value)']);
    if (!events(proof.receipt, erc20, order.takeTokenAddress, 'Transfer').some((e) =>
      lower(e.args.to) === lower(order.receiverDst) && e.args.value === order.takeAmount)) return fail('DLN_DELIVERY_UNVERIFIED');
  } else {
    const delivered = await verifyNativeDelivery({ chainId:Number(record.toChain), receipt:proof.receipt,
      from:config.addresses.destination, to:order.receiverDst, amount:order.takeAmount.toString() });
    if (!delivered.verified) return fail(delivered.reason);
  }
  return { ok: true, provider: 'dln', patch: { executionStatus: 'COMPLETED', destinationTxHash: candidate,
    actualAmount: order.takeAmount.toString(), providerStatus: 'DLN_INDEPENDENTLY_VERIFIED',
    dlnVerification: { orderId, sourceBlockHash, destinationBlockHash: proof.receipt.blockHash } } };
}
