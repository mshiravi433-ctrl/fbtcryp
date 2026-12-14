import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createAiCentralRuntime } from '../server/aiCentralRuntime.js';
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const config = extra => ({ env: { AI_CENTRAL_CONCURRENCY: '2', AI_CENTRAL_PROVIDER_CONCURRENCY: '1', AI_CENTRAL_QUEUE_WAIT_MS: '30', ...extra } });

test('global and provider limits bound parallel work; another provider avoids head-of-line blocking', async () => {
  const r = createAiCentralRuntime(config()), first = deferred(); const started = [];
  const a = r.run('a', async () => { started.push('a1'); await first.promise; });
  const a2 = r.run('a', async () => { started.push('a2'); });
  const b = r.run('b', async () => { started.push('b'); });
  await b;
  assert.deepEqual(started, ['a1', 'b']); assert.equal(r.status().queued, 1);
  first.resolve(); await Promise.all([a, a2]); assert.deepEqual(started, ['a1', 'b', 'a2']);
  assert.equal(r.status().active, 0); assert.equal(r.status().queued, 0);
});
test('bounded queue rejects overload and queued callers time out cheaply', async () => {
  const r = createAiCentralRuntime(config({ AI_CENTRAL_CONCURRENCY: '1', AI_CENTRAL_QUEUE_LIMIT: '1' })), stop = deferred();
  const a = r.run('a', () => stop.promise);
  const queued = r.run('b', async () => assert.fail('timed-out waiter ran'));
  await assert.rejects(r.run('c', async () => assert.fail('overflow ran')), /AI_BUSY/);
  await assert.rejects(queued, /AI_BUSY/);
  assert.equal(r.status().active, 1); assert.equal(r.status().queued, 0);
  stop.resolve(); await a;
});
test('cancelling a queued request removes it without a provider call', async () => {
  const r = createAiCentralRuntime(config({ AI_CENTRAL_CONCURRENCY: '1' })), stop = deferred(), ctrl = new AbortController();
  const a = r.run('a', () => stop.promise);
  const b = r.run('b', () => assert.fail('aborted waiter ran'), { signal: ctrl.signal }); ctrl.abort();
  await assert.rejects(b, /ABORTED/); assert.equal(r.status().queued, 0);
  stop.resolve(); await a;
});
test('active deadline aborts upstream and releases capacity after completion', async () => {
  const r = createAiCentralRuntime(config());
  await assert.rejects(r.run('a', signal => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('upstream aborted')), { once: true });
  }), { timeout: 10 }), /AI_DEADLINE/);
  assert.equal(r.status().active, 0);
});
test('abort-ignoring operations cannot release their slot while still running', async () => {
  const r = createAiCentralRuntime(config()), stop = deferred();
  const a = r.run('a', () => stop.promise, { timeout: 5 });
  const assertion = assert.rejects(a, /AI_DEADLINE/);
  await delay(15); assert.equal(r.status().active, 1);
  stop.resolve(); await assertion; assert.equal(r.status().active, 0);
});
test('identical explicitly-scoped requests share work, return isolated clones and mark reuse', async () => {
  const r = createAiCentralRuntime(), stop = deferred(); let calls = 0;
  const opts = { scope: 'user:1', material: { question: 'q', evidence: 1 }, ttlMs: 1000, cacheable: () => true,
    onReuse: (value, from) => ({ ...value, from }) };
  const work = async () => { calls++; await stop.promise; return { rows: [1] }; };
  const a = r.shared(opts, work), b = r.shared(opts, work); stop.resolve();
  const [x, y] = await Promise.all([a, b]); assert.equal(calls, 1); assert.equal(y.from, 'inflight');
  x.rows.push(2); assert.deepEqual(y.rows, [1]);
  const z = await r.shared(opts, work); assert.equal(z.from, 'cache'); assert.deepEqual(z.rows, [1]);
  assert.equal(r.status().coalesced, 1); assert.equal(r.status().cacheHits, 1);
});
test('different owners, evidence, history, locale or model never collide', async () => {
  const r = createAiCentralRuntime(); let calls = 0;
  const work = async () => ({ id: ++calls });
  const base = { scope: 'user:1', material: { question: 'q', history: 'a', locale: 'fa', model: 'a', evidence: 1 }, ttlMs: 1000, cacheable: () => true };
  await r.shared(base, work);
  await r.shared({ ...base, scope: 'user:2' }, work);
  for (const [key, value] of [['history', 'b'], ['locale', 'en'], ['model', 'b'], ['evidence', 2]]) {
    await r.shared({ ...base, material: { ...base.material, [key]: value } }, work);
  }
  assert.equal(calls, 6);
});
test('no scope means no caching or coalescing; degraded answers are not cached', async () => {
  const r = createAiCentralRuntime(); let calls = 0;
  const work = async () => ({ degraded: true, id: ++calls });
  await Promise.all([r.shared({ material: 'same' }, work), r.shared({ material: 'same' }, work)]);
  const opts = { scope: 'u', material: 'q', ttlMs: 1000, cacheable: x => !x.degraded };
  await r.shared(opts, work); await r.shared(opts, work); assert.equal(calls, 4); assert.equal(r.status().cacheEntries, 0);
});
test('one cancelled subscriber does not abort the remaining subscriber', async () => {
  const r = createAiCentralRuntime(), ctrl = new AbortController(), stop = deferred(); let upstream;
  const work = async signal => { upstream = signal; await stop.promise; return { ok: true }; };
  const a = r.shared({ scope: 'u', material: 'q', signal: ctrl.signal }, work);
  const b = r.shared({ scope: 'u', material: 'q' }, work);
  await delay(0); ctrl.abort(); await assert.rejects(a, /ABORTED/); assert.equal(upstream.aborted, false);
  stop.resolve(); assert.deepEqual(await b, { ok: true });
});
test('when all subscribers disconnect upstream is cancelled and never cached', async () => {
  const r = createAiCentralRuntime(), ctrl = new AbortController(); let aborted = false;
  const a = r.shared({ scope: 'u', material: 'q', signal: ctrl.signal, ttlMs: 1000, cacheable: () => true }, signal => new Promise((_, reject) => {
    signal.addEventListener('abort', () => { aborted = true; reject(new Error('cancelled')); }, { once: true });
  }));
  await delay(0); ctrl.abort(); await assert.rejects(a, /ABORTED/); await delay(0);
  assert.equal(aborted, true); assert.equal(r.status().cacheEntries, 0); assert.equal(r.status().pending, 0);
});
test('failures clear single-flight state and permit a subsequent attempt', async () => {
  const r = createAiCentralRuntime(), opts = { scope: 'u', material: 'q' };
  await assert.rejects(r.shared(opts, async () => { throw new Error('failed'); }), /failed/);
  assert.equal(r.status().pending, 0);
  assert.equal(await r.shared(opts, async () => 7), 7);
});
test('cache expires rather than serving stale answers and has a finite entry limit', async () => {
  let clock = 100; const r = createAiCentralRuntime({ now: () => clock });
  const opts = { scope: 'u', material: 'q', ttlMs: 10, cacheable: () => true }; let calls = 0;
  await r.shared(opts, async () => ++calls); clock += 11;
  await r.shared(opts, async () => ++calls); assert.equal(calls, 2);
  for (let i = 0; i < 80; i++) await r.shared({ ...opts, material: i }, async () => ({ i }));
  assert.equal(r.status().cacheEntries, 64); assert.ok(r.status().cacheBytes <= 2 * 1024 * 1024);
  await assert.rejects(r.shared({ ...opts, material: 'x'.repeat(100001) }, async () => null), /AI_INPUT_TOO_LARGE/);
});

test('a 50-request burst cannot grow active work or the queue without bound', async () => {
  const r = createAiCentralRuntime(config({ AI_CENTRAL_QUEUE_WAIT_MS: '1000' }));
  let current = 0, peak = 0;
  const jobs = Array.from({ length: 50 }, (_, i) => r.run(`provider-${i}`, async () => {
    current++; peak = Math.max(peak, current); await delay(2); current--; return true;
  }));
  assert.ok(r.status().queued <= 16);
  const results = await Promise.allSettled(jobs);
  assert.equal(peak, 2); assert.equal(results.filter(row => row.status === 'fulfilled').length, 18);
  assert.equal(r.status().active, 0); assert.equal(r.status().queued, 0);
});
test('large responses and a stampede of unique shared work respect memory limits', async () => {
  const r = createAiCentralRuntime(), stop = deferred();
  const opts = { scope: 'u', material: 'q', ttlMs: 1000, cacheable: () => true };
  await r.shared(opts, async () => ({ text: 'x'.repeat(70000) }));
  assert.equal(r.status().cacheEntries, 0);
  const jobs = Array.from({ length: 32 }, (_, i) => r.shared({ ...opts, material: i }, async () => { await stop.promise; return { i }; }));
  await assert.rejects(r.shared({ ...opts, material: 100 }, async () => null), /AI_BUSY/);
  assert.equal(r.status().pending, 32); stop.resolve(); await Promise.all(jobs);
  assert.equal(r.status().pending, 0);
});
