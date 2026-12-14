/** Shared AI execution plane. Per-process bounds; no local model, polling or prompt logs. */
import { createHash } from 'node:crypto';

const error = code => Object.assign(new Error(code), { reasonCode: code, code });
const abortError = () => error('ABORTED');
const cap = (value, fallback, max) => Number.isInteger(Number(value)) && Number(value) > 0 ? Math.min(Number(value), max) : fallback;

export function createAiCentralRuntime({ env = process.env, now = Date.now } = {}) {
  let active = 0, bytes = 0;
  const byProvider = new Map(), queue = [], cache = new Map(), pending = new Map();
  const counts = { admitted: 0, busy: 0, cacheHits: 0, coalesced: 0 };
  const limits = () => ({
    concurrent: cap(env.AI_CENTRAL_CONCURRENCY, 4, 16),
    perProvider: cap(env.AI_CENTRAL_PROVIDER_CONCURRENCY, 2, 8),
    queue: cap(env.AI_CENTRAL_QUEUE_LIMIT, 16, 64),
    waitMs: cap(env.AI_CENTRAL_QUEUE_WAIT_MS, 750, 3000),
    deadlineMs: cap(env.AI_CENTRAL_DEADLINE_MS, 45000, 55000)
  });
  const available = provider => active < limits().concurrent && (byProvider.get(provider) || 0) < limits().perProvider;
  function admit(provider) {
    active++; counts.admitted++;
    byProvider.set(provider, (byProvider.get(provider) || 0) + 1);
    let released = false;
    return () => {
      if (released) return; released = true;
      active--; const n = (byProvider.get(provider) || 1) - 1;
      if (n) byProvider.set(provider, n); else byProvider.delete(provider);
      drain();
    };
  }
  function drain() {
    // Skip a saturated provider, not every other provider behind it.
    for (let i = 0; i < queue.length;) {
      const item = queue[i];
      if (!available(item.provider)) { i++; continue; }
      queue.splice(i, 1); item.cleanup(); item.resolve(admit(item.provider));
    }
  }
  function acquire(provider, signal) {
    if (signal?.aborted) return Promise.reject(abortError());
    if (available(provider)) return Promise.resolve(admit(provider));
    if (queue.length >= limits().queue) { counts.busy++; return Promise.reject(error('AI_BUSY')); }
    return new Promise((resolve, reject) => {
      const remove = e => {
        const i = queue.indexOf(item); if (i !== -1) queue.splice(i, 1);
        item.cleanup(); reject(e);
      };
      const abort = () => remove(abortError());
      const timer = setTimeout(() => { counts.busy++; remove(error('AI_BUSY')); }, limits().waitMs);
      const item = { provider, resolve, cleanup: () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); } };
      queue.push(item); signal?.addEventListener('abort', abort, { once: true });
    });
  }
  async function run(provider, work, { signal = null, timeout = null } = {}) {
    const ctrl = new AbortController();
    const abort = () => ctrl.abort();
    if (signal?.aborted) ctrl.abort(); else signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, Math.min(cap(timeout, limits().deadlineMs, 55000), limits().deadlineMs));
    let release;
    try {
      release = await acquire(provider, ctrl.signal);
      if (ctrl.signal.aborted) throw abortError();
      const out = await work(ctrl.signal);
      if (ctrl.signal.aborted) throw abortError();
      return out;
    } catch (e) {
      if (ctrl.signal.aborted) throw error(signal?.aborted ? 'ABORTED' : 'AI_DEADLINE');
      throw e;
    } finally {
      // Never free a slot while an upstream operation is still running.
      release?.(); clearTimeout(timer); signal?.removeEventListener('abort', abort);
    }
  }
  function drop(key) {
    const row = cache.get(key); if (row) bytes -= row.bytes;
    cache.delete(key);
  }
  function prune() {
    for (const [key, row] of cache) if (row.until <= now()) drop(key);
  }
  function wait(entry, signal) {
    if (signal?.aborted) return Promise.reject(abortError());
    entry.waiters++;
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (fn, value) => {
        if (done) return; done = true;
        signal?.removeEventListener('abort', abort); entry.waiters--;
        if (!entry.waiters && !entry.settled) entry.ctrl.abort();
        fn(value);
      };
      const abort = () => finish(reject, abortError());
      signal?.addEventListener('abort', abort, { once: true });
      entry.promise.then(value => {
        try { finish(resolve, structuredClone(value)); } catch (e) { finish(reject, e); }
      }, e => finish(reject, e));
    });
  }
  async function shared({ scope, material, ttlMs = 0, signal = null, cacheable = () => false, onReuse = value => value }, work) {
    if (signal?.aborted) throw abortError();
    // No implicit IP/public scope: private callers must opt in with a trusted owner.
    if (!scope) return work(signal);
    const text = JSON.stringify([scope, material]);
    if (text.length > 100_000) throw error('AI_INPUT_TOO_LARGE');
    const key = createHash('sha256').update(text).digest('hex');
    prune();
    const hit = cache.get(key);
    if (hit) { counts.cacheHits++; return onReuse(structuredClone(hit.value), 'cache'); }
    let reused = false;
    let entry = pending.get(key);
    if (entry?.ctrl.signal.aborted) entry = null;
    if (!entry) {
      if (pending.size >= 32) { counts.busy++; throw error('AI_BUSY'); }
      entry = { ctrl: new AbortController(), waiters: 0, settled: false, promise: null };
      pending.set(key, entry);
      const own = entry;
      entry.promise = Promise.resolve().then(() => work(own.ctrl.signal)).then(value => {
        if (!own.ctrl.signal.aborted && ttlMs > 0 && cacheable(value)) {
          const size = Buffer.byteLength(JSON.stringify(value));
          if (size <= 65536) {
            prune(); drop(key);
            while (cache.size >= 64 || bytes + size > 2 * 1024 * 1024) drop(cache.keys().next().value);
            cache.set(key, { value: structuredClone(value), bytes: size, until: now() + Math.min(ttlMs, 120000) }); bytes += size;
          }
        }
        return value;
      }).finally(() => {
        own.settled = true;
        if (pending.get(key) === own) pending.delete(key);
      });
    } else { counts.coalesced++; reused = true; }
    const value = await wait(entry, signal);
    return reused ? onReuse(value, 'inflight') : value;
  }
  function status() {
    prune();
    return { schema: 'fbt.ai-central-runtime.v1', scope: 'process', active, queued: queue.length,
      activeByProvider: Object.fromEntries(byProvider), pending: pending.size, cacheEntries: cache.size, cacheBytes: bytes,
      limits: limits(), ...counts };
  }
  return { run, shared, status };
}
export const centralAiRuntime = createAiCentralRuntime();
