/** A purchase preparation reservation never expires into permission to pay
 * again. Interrupted/partially written work requires reconciliation, not a
 * second purchase. No signed payload or secret is recorded here. */
import { randomUUID, createHash } from 'node:crypto';
import { upstashConfigured, upstashCommand } from '../blobCache.js';
import { isProduction } from './env.js';
const local = new Map();
const error = (code) => Object.assign(new Error(code), { code });
const copy = (v) => JSON.parse(JSON.stringify(v, (_k,x) => typeof x === 'bigint' ? x.toString() : x));
const sha = (s) => createHash('sha256').update(s).digest('hex');
export async function reservePurchase({ owner, quoteId, fingerprint, commit, legacy, recover }) {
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
  if (existing?.fingerprint !== fingerprint) return { ok: false, code: 'IDEMPOTENCY_CONFLICT' };
  if (existing.state === 'done') return { ok: true, replay: true, result: copy(existing.result) };
  if (existing.state !== 'pending' || !existing.token) throw error('RECEIPT_STORE_UNAVAILABLE');
  if (existing.token !== token) {
    // Recovery must prove an already-complete preparation from fresh durable
    // checkpoints; it never invokes a provider, rebuilds a buy, or signs.
    const recovered = await recover?.();
    if (recovered == null) return { ok: false, code: 'PURCHASE_IN_PROGRESS' };
    const done = { ...existing, state: 'done', result: copy(recovered) };
    let current;
    if (remote) {
      const r = await upstashCommand(['EVAL', "local v=redis.call('GET',KEYS[1]); if v==ARGV[1] then redis.call('SET',KEYS[1],ARGV[2]); return ARGV[2] end; return v", '1', key, JSON.stringify(existing), JSON.stringify(done)]);
      if (!r.ok || typeof r.result !== 'string') throw error('RECEIPT_STORE_UNAVAILABLE');
      try { current = JSON.parse(r.result); } catch { throw error('RECEIPT_STORE_UNAVAILABLE'); }
    } else {
      current = local.get(key);
      if (current?.state === 'pending' && current.token === existing.token) { local.set(key,done); current=done; }
    }
    if (current?.state !== 'done' || current.fingerprint !== fingerprint) throw error('RECEIPT_STORE_UNAVAILABLE');
    return { ok: true, replay: true, recovered: true, result: copy(current.result) };
  }
  // All failures retain the reservation. Safe availability beats a second buy
  // after a partial durable write or a lost acknowledgement. No timed lease.
  const previous = await legacy?.();
  const result = copy(previous?.result ?? await commit());
  const complete = { state: 'done', fingerprint, result, token };
  if (remote) {
    const r = await upstashCommand(['EVAL', "if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end; redis.call('SET',KEYS[1],ARGV[2]); return 1", '1', key, initial, JSON.stringify(complete)]);
    if (!r.ok || Number(r.result) !== 1) throw error('RECEIPT_STORE_UNAVAILABLE');
  } else local.set(key, complete);
  return { ok: true, replay: !!previous, result: copy(result) };
}
