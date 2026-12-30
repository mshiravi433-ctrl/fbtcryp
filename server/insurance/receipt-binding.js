/** A verified receipt belongs permanently to one business operation.
 * Redis provides the cross-instance compare-and-set; memory is test/dev only.
 * No lease expiry may make an old receipt reusable. Values are public IDs.
 */
import { upstashCommand, upstashConfigured } from '../blobCache.js';
import { isProduction } from './env.js';

const local = new Map();
export const receiptKey = (chainId, txHash) => `${Number(chainId)}:${String(txHash).toLowerCase()}`;
export const bindingOf = (r) => JSON.stringify([
  r.kind, r.providerId, Number(r.chainId), String(r.owner || '').toLowerCase(),
  r.coverageId || null, r.claimId || null
]);
export const sameReceiptBinding = (a, b) => bindingOf(a) === bindingOf(b);

/** Refuse an unrecordable purchase BEFORE asking the wallet for payment. */
export async function assertReceiptBindingStore() {
  if (!isProduction) return;
  if (upstashConfigured()) {
    const ping = await upstashCommand(['PING']);
    if (ping.ok && ping.result === 'PONG') return;
  }
  throw Object.assign(new Error('RECEIPT_STORE_UNAVAILABLE'), { code: 'RECEIPT_STORE_UNAVAILABLE' });
}

export async function bindVerifiedReceipt(record) {
  const key = `insurance:receipt-binding:v1:${receiptKey(record.chainId, record.txHash)}`;
  const binding = bindingOf(record);
  if (upstashConfigured()) {
    // No TTL: a confirmed transaction must never become spendable proof again.
    const script = "local v=redis.call('GET',KEYS[1]); if v then if v==ARGV[1] then return 1 else return 0 end end; redis.call('SET',KEYS[1],ARGV[1]); return 1";
    const result = await upstashCommand(['EVAL', script, '1', key, binding]);
    if (!result.ok) throw Object.assign(new Error('RECEIPT_STORE_UNAVAILABLE'), { code: 'RECEIPT_STORE_UNAVAILABLE' });
    if (Number(result.result) !== 1) throw Object.assign(new Error('RECEIPT_ALREADY_PROCESSED'), { code: 'RECEIPT_ALREADY_PROCESSED' });
    return;
  }
  if (isProduction) throw Object.assign(new Error('RECEIPT_STORE_UNAVAILABLE'), { code: 'RECEIPT_STORE_UNAVAILABLE' });
  // Synchronous compare+set: no await between the read and assignment.
  const prior = local.get(key);
  if (prior && prior !== binding) throw Object.assign(new Error('RECEIPT_ALREADY_PROCESSED'), { code: 'RECEIPT_ALREADY_PROCESSED' });
  local.set(key, binding);
}
