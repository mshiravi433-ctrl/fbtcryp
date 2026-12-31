/** Independent EVM purchase verification. Only established ABI decoding is used;
 * no client assertion, quote display field, or HTTP success activates coverage.
 */
import { INSURANCE_RPC_URLS, EVM_CONFIRMATIONS } from './env.js';

const CHAIN_RPC_DEFAULTS = Object.freeze({
  1: ['https://eth.llamarpc.com', 'https://rpc.ankr.com/eth', 'https://cloudflare-eth.com'],
  56: ['https://bsc-dataseed.binance.org', 'https://bsc.publicnode.com'],
  137: ['https://polygon-rpc.com', 'https://polygon.publicnode.com'],
  42161: ['https://arb1.arbitrum.io/rpc'], 10: ['https://mainnet.optimism.io'],
  8453: ['https://mainnet.base.org'], 43114: ['https://api.avax.network/ext/bc/C/rpc'],
  59144: ['https://rpc.linea.build']
});
const rpcsFor = (chainId) => [...new Set([...INSURANCE_RPC_URLS, ...(CHAIN_RPC_DEFAULTS[Number(chainId)] || [])])];
const lower = (s) => String(s || '').toLowerCase();
const hash = (s) => /^0x[0-9a-f]{64}$/i.test(String(s || ''));
const address = (s) => /^0x[0-9a-f]{40}$/i.test(String(s || ''));
const fail = (reason, extra = {}) => ({ verified: false, reason, ...extra });
const integer = (v) => { try { return v == null ? null : BigInt(v); } catch { return null; } };

/** Chain validation is per verification, including each fallback endpoint.
 * A globally configured RPC for one chain must not verify another chain.
 */
export function rpcSession(chainId, { budgetMs = Infinity, timeoutMs = 8000 } = {}) {
  const deadline = Date.now() + budgetMs;
  const validated = new Set();
  const call = async (url, method, params = []) => {
    if (Date.now() >= deadline) throw new Error('RPC_DEADLINE');
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(Math.max(1, Math.min(timeoutMs, deadline - Date.now()))) });
    if (!res.ok) throw new Error('RPC_HTTP_ERROR');
    const json = await res.json();
    if (json?.error || !Object.hasOwn(json || {}, 'result')) throw new Error('RPC_ERROR');
    return json.result;
  };
  return async (method, params = []) => {
    for (const url of rpcsFor(chainId)) {
      if (Date.now() >= deadline) break;
      try {
        if (!validated.has(url)) {
          if (integer(await call(url, 'eth_chainId')) !== BigInt(chainId)) continue;
          validated.add(url);
        }
        return { ok: true, result: await call(url, method, params) };
      } catch { /* read-only failover, never an assumed success */ }
    }
    return { ok: false };
  };
}

/** Expected fields are server-owned. `data` equality binds product, amount,
 * period, premium limit and metadata to the actual server-built purchase.
 */
export async function verifyEvmReceipt({ chainId, txHash, expect = {}, includeReceipt = false }) {
  if (!hash(txHash)) return fail('MALFORMED_TX_HASH');
  if (!Number.isSafeInteger(Number(chainId)) || Number(chainId) < 1) return fail('CHAIN_MISMATCH');
  const rpc = rpcSession(Number(chainId));
  const head = await rpc('eth_blockNumber');
  const res = await rpc('eth_getTransactionReceipt', [txHash]);
  if (!head.ok || !res.ok) return fail('RPC_UNAVAILABLE');
  const receipt = res.result;
  if (!receipt) return fail('RECEIPT_NOT_FOUND', { pending: true });
  if (lower(receipt.transactionHash) !== lower(txHash)) return fail('RECEIPT_HASH_MISMATCH');
  if (!hash(receipt.blockHash)) return fail('INVALID_BLOCK');
  if (integer(receipt.status) !== 1n) return fail('TX_FAILED_ON_CHAIN');
  const blockNum = integer(receipt.blockNumber);
  const height = integer(head.result);
  if (blockNum == null || height == null || blockNum <= 0n || blockNum > height) return fail('INVALID_BLOCK');
  const confirmations = Number(height - blockNum + 1n);
  if (confirmations < EVM_CONFIRMATIONS) return fail('NOT_ENOUGH_CONFIRMATIONS', { pending: true, confirmations, required: EVM_CONFIRMATIONS });
  if (expect.to && lower(receipt.to) !== lower(expect.to)) return fail('WRONG_CONTRACT');
  if (expect.from && lower(receipt.from) !== lower(expect.from)) return fail('WRONG_SENDER');

  if (expect.data != null || expect.value != null || expect.minAmountBase != null || expect.from) {
    const txRes = await rpc('eth_getTransactionByHash', [txHash]);
    if (!txRes.ok || !txRes.result) return fail('TRANSACTION_UNAVAILABLE', { pending: true });
    const tx = txRes.result;
    if (lower(tx.hash) !== lower(txHash) || lower(tx.blockHash) !== lower(receipt.blockHash)
      || integer(tx.blockNumber) !== blockNum || integer(tx.chainId) !== BigInt(chainId)) return fail('TRANSACTION_CONTEXT_MISMATCH');
    if (expect.to && lower(tx.to) !== lower(expect.to)) return fail('WRONG_CONTRACT');
    if (expect.from && lower(tx.from) !== lower(expect.from)) return fail('WRONG_SENDER');
    if (expect.data != null && lower(tx.input ?? tx.data) !== lower(expect.data)) return fail('PURCHASE_CALLDATA_MISMATCH');
    const value = integer(tx.value);
    if (value == null || (expect.value != null && value !== integer(expect.value))) return fail('PURCHASE_VALUE_MISMATCH');
    if (expect.minAmountBase != null && (integer(expect.minAmountBase) == null || value < integer(expect.minAmountBase))) return fail('PURCHASE_VALUE_MISMATCH');
  }

  const blockRes = await rpc('eth_getBlockByNumber', [receipt.blockNumber, false]);
  const block = blockRes.result;
  const timestamp = integer(block?.timestamp);
  if (!blockRes.ok || lower(block?.hash) !== lower(receipt.blockHash) || integer(block?.number) !== blockNum
    || timestamp == null || timestamp <= 0n || timestamp > BigInt(Math.floor(Date.now() / 1000) + 60)) return fail('BLOCK_UNAVAILABLE');
  const purchasedAt = Number(timestamp) * 1000;
  if (!Number.isSafeInteger(purchasedAt)) return fail('INVALID_BLOCK');
  // Seconds are truncated by EVM; allow the intent's own second, not old buys.
  if (expect.createdAt != null && purchasedAt + 1000 <= Number(expect.createdAt)) return fail('PURCHASE_PREDATES_INTENT');

  let coverId = null;
  if (expect.nftContract) {
    if (!address(expect.nftContract) || !address(expect.nftRecipient)) return fail('PURCHASE_INPUTS_UNAVAILABLE');
    const recipientTopic = `0x${lower(expect.nftRecipient).slice(2).padStart(64, '0')}`;
    const mint = (Array.isArray(receipt.logs) ? receipt.logs : []).find((l) =>
      lower(l.address) === lower(expect.nftContract) && l.removed !== true
      && lower(l.topics?.[0]) === '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
      && lower(l.topics?.[1]) === `0x${'0'.repeat(64)}` && lower(l.topics?.[2]) === recipientTopic && hash(l.topics?.[3]));
    if (!mint) return fail('COVER_NFT_NOT_MINTED_TO_OWNER');
    coverId = integer(mint.topics[3])?.toString() ?? null;
  }

  let period = {};
  if (expect.cover) {
    if (!coverId || !address(expect.cover.viewer)) return fail('COVERAGE_PERIOD_UNVERIFIED');
    // ABI pinned from @nexusmutual/deployments@3.4.0 CoverViewer.getCovers.
    const { Interface } = await import('../ethersLite.js');
    const iface = await Interface(['function getCovers(uint256[] coverIds) view returns (tuple(uint256 coverId,uint256 productId,uint256 coverAsset,uint256 amount,uint256 start,uint256 period,uint256 gracePeriod,uint256 originalCoverId,uint256 latestCoverId)[])']);
    const state = await rpc('eth_call', [{ to: expect.cover.viewer, data: iface.encodeFunctionData('getCovers', [[coverId]]) }, receipt.blockNumber]);
    if (!state.ok) return fail('COVERAGE_PERIOD_UNVERIFIED');
    try {
      const rows = iface.decodeFunctionResult('getCovers', state.result)[0];
      const c = rows[0];
      if (rows.length !== 1 || c.coverId !== BigInt(coverId)
        || c.productId !== BigInt(expect.cover.productId) || c.coverAsset !== BigInt(expect.cover.coverAsset)
        || c.amount !== BigInt(expect.cover.amount) || c.period !== BigInt(expect.cover.period)) return fail('COVERAGE_TERMS_MISMATCH');
      const startedAt = Number(c.start) * 1000;
      const expiresAt = Number(c.start + c.period) * 1000;
      if (!Number.isSafeInteger(startedAt) || !Number.isSafeInteger(expiresAt) || startedAt <= 0 || expiresAt <= startedAt) return fail('COVERAGE_PERIOD_UNVERIFIED');
      period = { startedAt, expiresAt };
    } catch { return fail('COVERAGE_PERIOD_UNVERIFIED'); }
  }
  return { verified: true, coverId, blockNumber: blockNum.toString(), confirmations, txHash,
    chainId: Number(chainId), verifiedAt: Date.now(), purchasedAt, ...period, ...(includeReceipt ? { receipt } : {}) };
}

export function verificationMode(chainId) { return rpcsFor(chainId).length > 0 ? 'LIVE' : 'NOT_AVAILABLE'; }
