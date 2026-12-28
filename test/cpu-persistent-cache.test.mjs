import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
const originalFetch = globalThis.fetch;
const env = { ...process.env };
const contextKey = Symbol.for('@vercel/request-context');
const originalContext = globalThis[contextKey];
afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalContext === undefined) delete globalThis[contextKey]; else globalThis[contextKey] = originalContext;
  for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
  Object.assign(process.env, env);
});
let index = 0;
async function cache({ redis = false } = {}) {
  delete process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  if (redis) {
    process.env.UPSTASH_REDIS_REST_URL = 'https://fixture.upstash.io';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'fixture-only-not-real-token';
  }
  return import(`../server/blobCache.js?cpu-cache=${index++}`);
}
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

test('20 simultaneous misses generate once, even without a durable backend', async () => {
  const { withPersistentCache } = await cache(); const memo = new Map(); let count = 0;
  globalThis.fetch = () => assert.fail('must stay offline');
  const reads = await Promise.all(Array.from({ length: 20 }, () => withPersistentCache('fixture:shared', 60000, async () => ({ generated: ++count }), memo)));
  assert.equal(count, 1); assert.ok(reads.every(row => row.value.generated === 1));
  assert.equal((await withPersistentCache('fixture:shared', 60000, () => assert.fail('warm cache'), memo)).tier, 'memory');
});
test('a concurrent durable hit performs one GET and no generation or SET', async () => {
  const { withPersistentCache } = await cache({ redis: true }); let gets = 0; const memo = new Map();
  const at = Date.now() - 50000, expires = Date.now() + 10000;
  globalThis.fetch = async (_url, options) => {
    const [command] = JSON.parse(options.body); assert.equal(command, 'GET'); gets++;
    return { ok: true, json: async () => ({ result: JSON.stringify({ value: { at, answer: 'saved' }, at, expires }) }) };
  };
  const rows = await Promise.all(Array.from({ length: 20 }, () => withPersistentCache('fixture:saved', 60000, () => assert.fail('no generation'), memo)));
  assert.equal(gets, 1); assert.ok(rows.every(row => row.tier === 'upstash'));
  assert.equal(memo.get('fixture:saved').expires, expires, 'a read must not extend the durable lifetime');
  assert.equal(memo.get('fixture:saved').at, at, 'keep acquisition time');
});
test('a durable miss coalesces both GET and producer without extra writes', async () => {
  const { withPersistentCache } = await cache({ redis: true }); const memo = new Map(); let gets = 0, sets = 0, generated = 0;
  globalThis.fetch = async (_url, options) => {
    const [command] = JSON.parse(options.body);
    if (command === 'GET') { gets++; return { ok: true, json: async () => ({ result: null }) }; }
    assert.equal(command, 'SET'); sets++; return { ok: true, json: async () => ({ result: 'OK' }) };
  };
  await Promise.all(Array.from({ length: 20 }, () => withPersistentCache('fixture:absent', 60000, async () => ({ n: ++generated }), memo)));
  assert.equal(gets, 1); assert.equal(generated, 1); assert.equal(sets, 1);
});
test('producer failures release the in-flight entry and let the next attempt recover', async () => {
  const { withPersistentCache } = await cache(); const memo = new Map(); let count = 0;
  const producer = async () => { if (++count === 1) throw Error('fixture outage'); return { recovered: true }; };
  const rows = await Promise.allSettled(Array.from({ length: 20 }, () => withPersistentCache('fixture:retry', 10, producer, memo)));
  assert.equal(count, 1); assert.ok(rows.every(row => row.status === 'rejected')); assert.equal(memo.size, 0);
  assert.equal((await withPersistentCache('fixture:retry', 10, producer, memo)).value.recovered, true);
});
test('different keys and different memo scopes do not merge their producers', async () => {
  const { withPersistentCache } = await cache(); const one = new Map(), two = new Map(); let count = 0;
  await Promise.all([
    withPersistentCache('owner:one', 10, async () => ++count, one),
    withPersistentCache('owner:two', 10, async () => ++count, one),
    withPersistentCache('owner:one', 10, async () => ++count, two),
  ]); assert.equal(count, 3);
});
test('an expired local entry refreshes once; its old value is not stamped as fresh', async () => {
  const { withPersistentCache } = await cache(); const memo = new Map([['fixture:old', { value: { at: 1 }, expires: 1 }]]); let count = 0;
  const gate = deferred();
  const reads = Array.from({ length: 8 }, () => withPersistentCache('fixture:old', 60000, async () => { count++; await gate.promise; return { at: Date.now() }; }, memo));
  gate.resolve(); const rows = await Promise.all(reads);
  assert.equal(count, 1); assert.ok(rows.every(row => row.value.at > 1));
});
test('degraded values retain their shorter TTL, not the normal success TTL', async () => {
  const { withPersistentCache } = await cache(); const memo = new Map(); const now = Date.now();
  const out = await withPersistentCache('fixture:degraded', 60000, async () => ({ degraded: true }), memo, { ttlForValue: () => 1000 });
  assert.equal(out.ttlMs, 1000); assert.ok(memo.get('fixture:degraded').expires - now < 2000);
});
test('legacy blobGet continues returning the stored value, not an envelope', async () => {
  const { blobGet } = await cache({ redis: true });
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ result: JSON.stringify({ value: { n: 3 }, expires: Date.now() + 10000 }) }) });
  assert.deepEqual(await blobGet('fixture:legacy'), { n: 3 });
});

test('one best-effort durable write is retained with waitUntil without delaying all readers', async () => {
  const { withPersistentCache } = await cache({ redis: true });
  const gate = deferred(), retained = []; let sets = 0;
  globalThis[contextKey] = { get: () => ({ waitUntil: promise => retained.push(promise) }) };
  globalThis.fetch = async (_url, options) => {
    const [command] = JSON.parse(options.body);
    if (command === 'GET') return { ok: true, json: async () => ({ result: null }) };
    sets++; await gate.promise; return { ok: true, json: async () => ({ result: 'OK' }) };
  };
  const memo = new Map();
  const reads = await Promise.all(Array.from({ length: 20 }, () => withPersistentCache('fixture:retained', 60000, async () => ({ result: 'ready' }), memo)));
  assert.equal(reads.length, 20); assert.equal(sets, 1); assert.equal(retained.length, 1);
  gate.resolve(); await Promise.all(retained);
});
test('a missing or throwing platform lifecycle hook cannot fail a cache read', async () => {
  const { withPersistentCache } = await cache();
  globalThis[contextKey] = { get() { throw Error('fixture missing request context'); } };
  assert.equal((await withPersistentCache('fixture:no-context', 60000, async () => 'ready', new Map())).value, 'ready');
});
