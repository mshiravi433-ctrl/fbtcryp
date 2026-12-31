/** Read-only native-value proof for a canonical successful transaction.
 * A successful CALL below successful ancestors is required. DELEGATECALL,
 * STATICCALL, reverted children, receipt labels and balance guesses are not
 * native transfers. RPCs without the standard callTracer fail closed.
 */
import { rpcSession } from './insurance/verification.js';
const lower = (v) => String(v || '').toLowerCase();
const quantity = (v) => /^0x[0-9a-f]+$/i.test(String(v || '')) ? BigInt(v) : null;
const address = (v) => /^0x[0-9a-f]{40}$/i.test(String(v || ''));
const fail = (reason) => ({ verified: false, reason });
export async function verifySuccessfulValueCall({ chainId, receipt, from, to, amount, input = null, ancestorCall = null, rpc = rpcSession(chainId, {budgetMs:18000,timeoutMs:4000}) }) {
  if (!receipt || !address(from) || !address(to) || !/^\d+$/.test(String(amount)) || BigInt(amount) < 0n) return fail('NATIVE_DELIVERY_UNVERIFIED');
  const txRes = await rpc('eth_getTransactionByHash', [receipt.transactionHash]);
  const tx = txRes.result;
  if (!txRes.ok || lower(tx?.hash) !== lower(receipt.transactionHash) || lower(tx?.blockHash) !== lower(receipt.blockHash)
    || quantity(tx?.blockNumber) !== quantity(receipt.blockNumber) || quantity(tx?.chainId) !== BigInt(chainId)
    || !address(tx?.from) || !address(tx?.to) || typeof tx?.input !== 'string' || quantity(tx?.value) == null) return fail('NATIVE_TRANSACTION_CONTEXT_MISMATCH');
  const traceRes = await rpc('debug_traceTransaction', [receipt.transactionHash, { tracer: 'callTracer', timeout: '4s', tracerConfig: { onlyTopCall: false, withLog: false } }]);
  const root = traceRes.result;
  if (!traceRes.ok || !root || root.error || root.revertReason || root.type !== 'CALL'
    || lower(root.from) !== lower(tx.from) || lower(root.to) !== lower(tx.to)
    || lower(root.input) !== lower(tx.input) || quantity(root.value) !== quantity(tx.value)) return fail('NATIVE_TRACE_UNAVAILABLE');
  const queue = [{ node: root, depth: 0, ancestors: [] }]; let visited = 0, matches = 0;
  while (queue.length) {
    const { node, depth, ancestors } = queue.pop();
    if (!node || typeof node !== 'object' || ++visited > 4000 || depth > 64) return fail('NATIVE_TRACE_UNAVAILABLE');
    if (node.error || node.revertReason) continue; // descendants reverted too
    if (!['CALL','DELEGATECALL','STATICCALL','CALLCODE','CREATE','CREATE2','SELFDESTRUCT'].includes(node.type)) return fail('NATIVE_TRACE_UNAVAILABLE');
    if (node.type === 'CALL' && lower(node.from) === lower(from) && lower(node.to) === lower(to) && quantity(node.value) === BigInt(amount)
      && (input == null || lower(node.input) === lower(input))
      && (!ancestorCall || ancestors.some(a => a.type === 'CALL' && lower(a.from) === lower(ancestorCall.from) && lower(a.to) === lower(ancestorCall.to)))) matches++;
    if (node.calls != null && (!Array.isArray(node.calls) || node.calls.length + queue.length + visited > 4000)) return fail('NATIVE_TRACE_UNAVAILABLE');
    for (const child of node.calls || []) queue.push({ node: child, depth: depth + 1, ancestors: [...ancestors,node] });
  }
  if (matches !== 1) return fail('NATIVE_DELIVERY_UNVERIFIED');
  // Check canonicality again after the extra trace read, not just before it.
  const block = await rpc('eth_getBlockByNumber', [receipt.blockNumber, false]);
  if (!block.ok || lower(block.result?.hash) !== lower(receipt.blockHash)
    || quantity(block.result?.number) !== quantity(receipt.blockNumber)) return fail('BLOCK_UNAVAILABLE');
  return { verified: true, amountBase: String(amount), recipient: lower(to), method: 'canonical-call-trace', blockHash: receipt.blockHash };
}

export async function verifyNativeDelivery(input) {
  if (!/^\d+$/.test(String(input.amount)) || BigInt(input.amount) <= 0n) return fail('NATIVE_DELIVERY_UNVERIFIED');
  return verifySuccessfulValueCall(input);
}
