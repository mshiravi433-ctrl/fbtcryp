/** Resource-scoped reservation for financial bookkeeping, not a timed lease.
 * Unknown partial writes remain blocked for operator reconciliation. Only an
 * explicit pre-mutation validation failure may release its own reservation.
 */
import { randomUUID, createHash } from 'node:crypto';
import { upstashConfigured, upstashCommand } from '../blobCache.js';
import { isProduction } from './env.js';
const local = new Map();
const sha = (s) => createHash('sha256').update(s).digest('hex');
const unavailable = () => Object.assign(new Error('RECEIPT_STORE_UNAVAILABLE'), { code: 'RECEIPT_STORE_UNAVAILABLE' });
const copy = (v) => JSON.parse(JSON.stringify(v, (_k, x) => typeof x === 'bigint' ? x.toString() : x));
export async function reserveOperation({ operation, owner, resourceId, fingerprint, commit, legacy, safeFailures = [] }) {
  const key = `insurance:operation:v1:${sha(JSON.stringify([operation, String(owner).toLowerCase(), resourceId]))}`;
  const token = randomUUID();
  const initial = JSON.stringify({ state: 'pending', fingerprint, token });
  const remote = upstashConfigured();
  if (!remote && isProduction) throw unavailable();
  const command = async (script, ...args) => {
    const r = await upstashCommand(['EVAL', script, '1', key, ...args]);
    if (!r.ok) throw unavailable();
    return r.result;
  };
  let prior;
  if (remote) {
    try { prior = JSON.parse(await command("local v=redis.call('GET',KEYS[1]); if v then return v end; redis.call('SET',KEYS[1],ARGV[1]); return ARGV[1]", initial)); }
    catch { throw unavailable(); }
  } else {
    if (!local.has(key)) local.set(key, JSON.parse(initial));
    prior = local.get(key);
  }
  if (prior?.fingerprint !== fingerprint) return { ok: false, code: 'IDEMPOTENCY_CONFLICT' };
  if (prior.state === 'done') return { ok: true, replay: true, result: copy(prior.result) };
  if (prior.token !== token) return { ok: false, code: 'OPERATION_IN_PROGRESS' };
  let result, previous;
  try {
    previous = await legacy?.();
    result = copy(previous ? previous.result : commit ? await commit() : { stored: true });
  } catch (error) {
    if (safeFailures.includes(error?.code)) {
      if (remote) {
        if (Number(await command("if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end; return 0", initial)) !== 1) throw unavailable();
      } else if (local.get(key)?.token === token) local.delete(key);
    }
    throw error;
  }
  const done = { state: 'done', fingerprint, token, result };
  if (remote) {
    if (Number(await command("if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end; redis.call('SET',KEYS[1],ARGV[2]); return 1", initial, JSON.stringify(done))) !== 1) throw unavailable();
  } else local.set(key, done);
  return { ok: true, replay: !!previous, result: copy(result) };
}

/** Serialize aggregate writes (e.g. different claims sharing one coverage).
 * A crashed/uncertain writer is never reopened by time: reconcile it first.
 * Successful or known pre-bookkeeping failures release only their own token.
 */
export async function withOperationLock({ operation, owner, resourceId, commit, safeFailures = [] }) {
  const key = `insurance:lock:v1:${sha(JSON.stringify([operation, String(owner).toLowerCase(), resourceId]))}`;
  const token = randomUUID();
  const remote = upstashConfigured();
  if (!remote && isProduction) throw unavailable();
  const command = async (script, ...args) => {
    const r = await upstashCommand(['EVAL', script, '1', key, ...args]);
    if (!r.ok) throw unavailable();
    return r.result;
  };
  const acquired = remote
    ? await command("local v=redis.call('GET',KEYS[1]); if v then return v end; redis.call('SET',KEYS[1],ARGV[1]); return ARGV[1]", token)
    : (local.has(key) ? local.get(key) : (local.set(key, token), token));
  if (acquired !== token) throw Object.assign(new Error('OPERATION_IN_PROGRESS'), { code: 'OPERATION_IN_PROGRESS' });
  const release = async () => {
    if (remote) {
      if (Number(await command("if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end; return 0", token)) !== 1) throw unavailable();
    } else if (local.get(key) === token) local.delete(key);
  };
  let result;
  try { result = await commit(); }
  catch (error) {
    if (safeFailures.includes(error?.code)) await release();
    throw error;
  }
  await release();
  return result;
}
