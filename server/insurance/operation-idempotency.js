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
export async function reserveOperation({ operation, owner, resourceId, fingerprint, commit, legacy, recover, safeFailures = [] }) {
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
  if (prior.token !== token) {
    // Independent business proof may finish an already-complete financial
    // commit, or repair idempotent derived bookkeeping with its own CAS. It
    // must never repeat financial effects or reopen unknown partial writes.
    const recovered = await recover?.();
    if (recovered == null) return { ok: false, code: 'OPERATION_IN_PROGRESS' };
    const done = { ...prior, state: 'done', result: copy(recovered) };
    let current;
    if (remote) {
      current = JSON.parse(await command("local v=redis.call('GET',KEYS[1]); if v==ARGV[1] then redis.call('SET',KEYS[1],ARGV[2]); return ARGV[2] end; return v", JSON.stringify(prior), JSON.stringify(done)));
    } else {
      current = local.get(key);
      if (current?.token === prior.token && current.state === 'pending') { local.set(key, done); current = done; }
    }
    if (current?.state !== 'done' || current.fingerprint !== fingerprint) throw unavailable();
    return { ok: true, replay: true, recovered: true, result: copy(current.result) };
  }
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
export async function withOperationLock({ operation, owner, resourceId, operationId = null, commit, safeFailures = [] }) {
  const key = `insurance:lock:v1:${sha(JSON.stringify([operation, String(owner).toLowerCase(), resourceId]))}`;
  const token = operationId ? JSON.stringify({ token: randomUUID(), operationId }) : randomUUID();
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

/** Called only after independent proof that ALL financial writes completed.
 * A legacy/untagged lock is not attributable and is never deleted here.
 */
export async function releaseCompletedLock({ operation, owner, resourceId, operationId }) {
  const key = `insurance:lock:v1:${sha(JSON.stringify([operation, String(owner).toLowerCase(), resourceId]))}`;
  const remote = upstashConfigured();
  if (!remote && isProduction) throw unavailable();
  const command = async (args) => {
    const r = await upstashCommand(args); if (!r.ok) throw unavailable(); return r.result;
  };
  const raw = remote ? await command(['GET', key]) : local.get(key);
  if (raw == null) return true;
  let lock; try { lock = JSON.parse(raw); } catch { return false; }
  if (!lock || typeof lock !== 'object' || typeof lock.token !== 'string' || typeof lock.operationId !== 'string') return false;
  if (lock.operationId !== operationId) return true; // another claim owns it
  if (remote) await command(['EVAL', "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end; return 0", '1', key, raw]);
  else if (local.get(key) === raw) local.delete(key);
  return true;
}
