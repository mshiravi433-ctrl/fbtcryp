/** A purchase preparation reservation never expires into permission to pay
 * again. Interrupted/partially written work requires reconciliation, not a
 * second purchase. No signed payload or secret is recorded here. */
import { randomUUID, createHash } from 'node:crypto';
import { upstashConfigured, upstashCommand } from '../blobCache.js';
import { isProduction } from './env.js';
const local = new Map();
const error = (code) => Object.assign(new Error(code), { code });
const sha = (s) => createHash('sha256').update(s).digest('hex');
export async function reservePurchase({ owner, quoteId, fingerprint, commit, legacy }) {
  const key = `insurance:purchase-reservation:v1:${sha(`${owner}:${quoteId}`)}`;
  const token = randomUUID();
  const initial = JSON.stringify({ state: 'pending', fingerprint, token });
  const remote = upstashConfigured();
  if (!remote && isProduction) throw error('RECEIPT_STORE_UNAVAILABLE');
  let existing;
  if (remote) {
    const r = await upstashCommand(['EVAL', "local v=redis.call('GET',KEYS[1]); if v then return v end; redis.call('SET',KEYS[1],ARGV[1]); return ARGV[1]", '1', key, initial]);
    if (!r.ok || typeof r.result !== 'string') throw error('RECEIPT_STORE_UNAVAILABLE');
    try { existing = JSON.parse(r.result); } catch { throw error('RECEIPT_STORE_UNAVAILABLE'); }
  } else {
    if (!local.has(key)) local.set(key, JSON.parse(initial));
    existing = local.get(key);
  }
  if (existing.fingerprint !== fingerprint) return { ok: false, code: 'IDEMPOTENCY_CONFLICT' };
  if (existing.state === 'done') return { ok: true, replay: true, result: existing.result };
  if (existing.token !== token) return { ok: false, code: 'PURCHASE_IN_PROGRESS' };
  // All failures retain the reservation. Safe availability beats a second buy
  // after a partial durable write or a lost acknowledgement. No timed lease.
  const previous = await legacy?.();
  const result = previous?.result ?? await commit();
  const complete = { state: 'done', fingerprint, result, token };
  if (remote) {
    const r = await upstashCommand(['EVAL', "if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end; redis.call('SET',KEYS[1],ARGV[2]); return 1", '1', key, initial, JSON.stringify(complete)]);
    if (!r.ok || Number(r.result) !== 1) throw error('RECEIPT_STORE_UNAVAILABLE');
  } else local.set(key, complete);
  return { ok: true, replay: !!previous, result };
}
