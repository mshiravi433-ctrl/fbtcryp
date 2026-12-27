import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readSimplePriceSnapshot } from '../server/simplePriceSource.js';
import { fetchSimplePriceSnapshot, fetchSimplePrices } from '../server/providers.js';
import { marketContext } from '../server/aiIntentOS.js';
import { aiExternalConnectionStatus, resetExternalConnectionsForTests, recordExternalRead } from '../server/aiExternalConnections.js';
import { __clearCacheForTests } from '../server/cache.js';
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; resetExternalConnectionsForTests(); __clearCacheForTests(); });
const primaryUrl = 'https://api.coingecko.com/api/v3/simple/price?x_cg_demo_api_key=fixture-private';
const json = (value, status = 200) => new Response(JSON.stringify(value), { status });
const backup = (overrides = {}) => ({ id: '90', symbol: 'BTC', nameid: 'bitcoin', price_usd: '108000', percent_change_24h: '1.2', ...overrides });
const run = (fetchImpl, options = {}) => readSimplePriceSnapshot({ ids: ['bitcoin'], primaryUrl, timeoutMs: 200, fetchImpl, ...options });
const connection = id => aiExternalConnectionStatus().connections.find(row => row.id === id);

test('healthy primary quotes retain exact ID, quote currency, source and provider time', async () => {
  const at = Math.floor(Date.now() / 1000);
  const snapshot = await run(async (_url, options) => {
    assert.equal(options.redirect, 'error');
    return json({ bitcoin: { usd: 108000, usd_24h_change: null, last_updated_at: at } });
  });
  assert.equal(snapshot.source, 'coingecko'); assert.equal(snapshot.observedAt, at * 1000);
  assert.equal(snapshot.prices.bitcoin.usd_24h_change, null);
  assert.equal(connection('coingecko-prices').status, 'observed-working');
});
test('403 primary falls back to an independent, identity-checked USD quote, not a fake snapshot', async () => {
  const calls = [];
  const out = await run(async url => { calls.push(url); return calls.length === 1 ? json({ error: 'fixture-private' }, 403) : json([backup()]); });
  assert.equal(calls.length, 2); assert.ok(calls[1].startsWith('https://api.coinlore.net/api/ticker/?id=90'));
  assert.equal(out.source, 'coinlore'); assert.equal(out.prices.bitcoin.usd, 108000);
  assert.equal(connection('coingecko-prices').code, 'HTTP_403'); assert.equal(connection('coinlore-prices').reachable, true);
});
for (const hung of [() => new Promise(() => {}), async () => new Response(new ReadableStream({ start() {} }))]) test('a hung primary cannot consume the independent fallback deadline', async () => {
  let count = 0; const start = Date.now();
  const out = await run(async () => ++count === 1 ? hung() : json([backup()]), { timeoutMs: 50 });
  assert.equal(out.source, 'coinlore'); assert.ok(Date.now() - start < 2000);
});
for (const row of [backup({ id: 'wrong' }), backup({ symbol: 'ETH' }), backup({ nameid: 'bitcoin-fake' }), backup({ price_usd: null }), backup({ price_usd: true })]) test('a mismatched or malformed backup cannot impersonate the requested asset', async () => {
  let count = 0;
  await assert.rejects(run(async () => ++count === 1 ? json({}, 403) : json([row])), /PRICE_DATA_UNAVAILABLE/);
  assert.equal(connection('coinlore-prices').reachable, false);
});
test('duplicate identities with conflicting prices are rejected rather than selecting the first', async () => {
  let count = 0;
  await assert.rejects(run(async () => ++count === 1 ? json({}, 403) : json([backup(), backup({ price_usd: '1' })])), /PRICE_DATA_UNAVAILABLE/);
});
test('USD backup is never relabeled EUR', async () => {
  let count = 0;
  await assert.rejects(run(async () => { count++; return json({}, 403); }, { vs: 'eur' }), /PRICE_DATA_UNAVAILABLE/);
  assert.equal(count, 1);
});
test('an arbitrary contract-resolved stock ID never falls back to a symbol or underlying share', async () => {
  let count = 0;
  await assert.rejects(run(async () => { count++; return json({}, 403); }, { ids: ['nvidia-token'] }), /PRICE_DATA_UNAVAILABLE/);
  assert.equal(count, 1);
});
test('partial primary keeps its good quote and fills only a known missing identity', async () => {
  let count = 0;
  const out = await run(async () => ++count === 1 ? json({ ethereum: { usd: 2500 } }) : json([backup()]), { ids: ['bitcoin', 'ethereum', 'unlisted-token'] });
  assert.equal(out.prices.ethereum.usd, 2500); assert.equal(out.prices.bitcoin.usd, 108000);
  assert.equal(out.source, 'mixed'); assert.equal(out.dataStatus, 'partial'); assert.deepEqual(out.missingIds, ['unlisted-token']);
  assert.equal(out.prices['unlisted-token'], undefined);
});
for (const timestamp of [Math.floor(Date.now() / 1000) - 1000, Math.floor(Date.now() / 1000) + 1000, true]) test('stale/future/invalid upstream timestamp cannot be restamped as a current quote', async () => {
  let count = 0;
  const out = await run(async () => ++count === 1 ? json({ bitcoin: { usd: 1, last_updated_at: timestamp } }) : json([backup()]));
  assert.equal(out.source, 'coinlore'); assert.equal(out.prices.bitcoin.usd, 108000);
});
test('HTTP 200 with no usable data is not an observed healthy connection', async () => {
  let count = 0;
  await assert.rejects(run(async () => ++count === 1 ? json({ bitcoin: { usd: false } }) : json([])), /PRICE_DATA_UNAVAILABLE/);
  assert.equal(connection('coingecko-prices').reachable, false);
});
test('outage diagnostics contain no upstream URL, credential or arbitrary body/error text', async () => {
  await assert.rejects(run(async () => { throw Error('fixture-private body with token'); }), error => {
    assert.equal(error.message, 'PRICE_DATA_UNAVAILABLE'); assert.equal(JSON.stringify(error).includes('fixture-private'), false); return true;
  });
  assert.equal(JSON.stringify(aiExternalConnectionStatus()).includes('fixture-private'), false);
});
test('pre-aborted and in-flight aborted callers start no backup requests', async () => {
  const controller = new AbortController(); controller.abort();
  await assert.rejects(run(() => assert.fail('no external work'), { signal: controller.signal }), /ABORTED/);
  const active = new AbortController(); let count = 0;
  const pending = run(() => { count++; return new Promise(() => {}); }, { signal: active.signal });
  active.abort(); await assert.rejects(pending, /ABORTED/); assert.equal(count, 1);
  assert.equal(connection('coingecko-prices').status, 'unknown', 'a canceled caller is not evidence of an outage');
});
test('actual provider wrappers preserve the legacy price map and expose additive snapshot metadata', async () => {
  globalThis.fetch = async () => json({ bitcoin: { usd: 108000, usd_24h_change: 0 } });
  const map = await fetchSimplePrices(['bitcoin']);
  assert.equal(map.bitcoin.usd, 108000); assert.equal(map.bitcoin.usd_24h_change, 0);
  const snapshot = await fetchSimplePriceSnapshot(['bitcoin']); assert.equal(snapshot.source, 'coingecko');
});
test('actual AI context names the backup that answered, not a hardcoded primary provider', async () => {
  globalThis.fetch = async url => String(url).includes('coingecko') ? json({}, 403) : json([
    backup(), backup({ id: '80', symbol: 'ETH', nameid: 'ethereum', price_usd: '2500' }),
    backup({ id: '48543', symbol: 'SOL', nameid: 'solana', price_usd: '150' }),
  ]);
  const result = await marketContext();
  assert.equal(result.source, 'coinlore'); assert.equal(result.priceMap.ETH, 2500); assert.equal(result.partial, false);
});
test('configured credentials do not invent reachability, and old evidence expires', () => {
  const first = aiExternalConnectionStatus({ env: { JINA_API_KEY: 'fixture-private' } });
  assert.equal(first.connections.find(row => row.id === 'jina-search').configured, true);
  assert.ok(first.connections.every(row => row.status === 'unknown' && !row.reachable));
  recordExternalRead('jina-search', { ok: true, count: 1, at: 1000 });
  const expired = aiExternalConnectionStatus({ now: 301001 });
  assert.equal(expired.connections.find(row => row.id === 'jina-search').status, 'expired');
  assert.equal(expired.connections.find(row => row.id === 'jina-search').reachable, false);
  assert.equal(first.liveProbePerformed, false); assert.equal(first.modelQualityMeasured, false);
});
test('retrying a transient throttle stays within the shared primary budget', async () => {
  let count = 0;
  const out = await run(async () => ++count === 1 ? json({}, 429) : json({ bitcoin: { usd: 108000 } }), { retry: true });
  assert.equal(count, 2); assert.equal(out.source, 'coingecko');
});
test('provider ID normalization never turns an invalid request into a broader upstream query', async () => {
  globalThis.fetch = async url => {
    const parsed = new URL(url);
    assert.equal(parsed.searchParams.get('ids'), 'bitcoin');
    assert.equal(parsed.searchParams.get('vs_currencies'), 'usd');
    return json({ bitcoin: { usd: 108000 } });
  };
  const result = await fetchSimplePrices(['bitcoin', 'bitcoin', 'not a canonical id'], 'USD');
  assert.equal(result.bitcoin.usd, 108000);
});
