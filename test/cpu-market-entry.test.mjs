import test, { before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { memoryStore } from '../server/cache.js';
import { createMarketReadApp } from '../server/marketReadApp.js';

const originalFetch = globalThis.fetch;
const previousVercel = process.env.VERCEL;
const servers = [];
let full, slim, networkAttempts = 0;
async function listen(app) {
  const server = http.createServer(app); servers.push(server);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return server.address().port;
}
function request(port, path, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers }, res => {
      let text = ''; res.setEncoding('utf8'); res.on('data', chunk => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text, body: text ? JSON.parse(text) : null }));
    }); req.on('error', reject); req.end();
  });
}
function seed(key, value, { expired = false } = {}) {
  memoryStore.set(key, { value, at: Date.now() - 1, expires: Date.now() + (expired ? -100 : 60000) });
}
before(async () => {
  process.env.VERCEL = '1';
  globalThis.fetch = async () => { networkAttempts++; throw Error('FIXTURE_NETWORK_FORBIDDEN'); };
  full = await listen((await import('../server/app.js')).default);
  slim = await listen((await import('../api/market.js')).default);
});
afterEach(() => { memoryStore.clear(); assert.equal(networkAttempts, 0, 'cache/fixture tests must never call a real provider'); });
after(async () => {
  await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))));
  globalThis.fetch = originalFetch;
  if (previousVercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = previousVercel;
});

test('both hosts use exactly the same response body, cache policy and metadata for all extracted routes', async () => {
  const cases = [
    ['/api/global', 'global', { mcap: 1000 }],
    ['/api/markets?per_page=250&vs=eur&page=2', 'markets:eur:2:250', [{ id: 'bitcoin', price: 90 }]],
    ['/api/trending', 'trending', [{ id: 'bitcoin' }]],
    ['/api/chart/bitcoin?days=7&vs=eur', 'chart:bitcoin:7:eur', [[1, 90]]],
    ['/api/ohlc/bitcoin?days=7&vs=eur', 'ohlc:bitcoin:7:eur', [[1, 90, 91, 89, 90]]],
    ['/api/volume/bitcoin?days=7&vs=eur', 'volume:bitcoin:7:eur', [[1, 10000]]],
    ['/api/search?q=bit&vs=eur', 'search:eur:bit', [{ id: 'bitcoin' }]],
    ['/api/category/storage', 'cat:storage:usd:50:1', [{ id: 'filecoin' }]],
    ['/api/category/binance-seed', 'cat:binance-seed:usd:50:1', [{ id: 'fixture-seed' }]],
  ];
  for (const [path, key, expected] of cases) {
    seed(key, expected);
    const one = await request(full, path), two = await request(slim, path);
    assert.equal(one.status, 200, path); assert.equal(two.status, one.status, path);
    assert.equal(two.headers['x-fbt-api-surface'], 'market-read', path);
    assert.deepEqual(two.body, one.body, path); assert.deepEqual(two.body, expected, path);
    for (const header of ['cache-control', 'x-data-stale', 'x-cache', 'x-category-fetched-at', 'access-control-expose-headers']) {
      assert.equal(two.headers[header], one.headers[header], `${path}: ${header}`);
    }
  }
});

test('category allowlisting and partial/risk no-store policy stay fail-closed', async () => {
  assert.equal((await request(slim, '/api/category/not-allowed')).status, 400);
  seed('cat:storage:usd:50:1', [{ id: 'x', classificationFallback: true }]);
  assert.equal((await request(slim, '/api/category/storage')).headers['cache-control'], 'no-store');
  seed('cat:binance-seed:usd:50:1', [{ id: 'x' }]);
  assert.equal((await request(slim, '/api/category/binance-seed')).headers['cache-control'], 'no-store');
});

test('the lightweight host remains read-only and has no financial or private fallback', async () => {
  const post = await request(slim, '/api/markets', { method: 'POST' });
  assert.equal(post.status, 405); assert.equal(post.headers['cache-control'], 'no-store');
  assert.equal(post.headers.allow, 'GET, HEAD, OPTIONS');
  assert.equal((await request(slim, '/api/v1/buy-sell/orders', { method: 'POST' })).status, 405);
  for (const path of ['/api/me', '/api/cron/train', '/api/ai/status', '/api/market/overview-intel']) {
    assert.equal((await request(slim, path)).status, 404, path);
  }
});

test('HEAD and browser preflight work without a provider request or a response body', async () => {
  seed('global', { mcap: 1000 });
  const head = await request(slim, '/api/global', { method: 'HEAD' });
  assert.equal(head.status, 200); assert.equal(head.text, '');
  const preflight = await request(slim, '/api/global', { method: 'OPTIONS', headers: {
    origin: 'https://fbtcryp-kkxi.vercel.app', 'access-control-request-method': 'GET',
  } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers['access-control-allow-origin'], 'https://fbtcryp-kkxi.vercel.app');
});

test('concurrent market reads still coalesce and retain their original TTL', async () => {
  let calls = 0;
  const port = await listen(createMarketReadApp({ providers: { fetchGlobal: async () => ({ mcap: ++calls }) } }));
  const rows = await Promise.all(Array.from({ length: 20 }, () => request(port, '/api/global')));
  assert.ok(rows.every(row => row.status === 200 && row.body.mcap === 1)); assert.equal(calls, 1);
  const remaining = memoryStore.get('global').expires - Date.now();
  assert.ok(remaining > 40000 && remaining <= 45000, `${remaining} ms left, original TTL is 45 seconds`);
});

test('the existing API per-IP rate budget is not lost when the entrypoint is split', async () => {
  seed('global', { mcap: 1000 });
  const headers = { 'x-forwarded-for': '203.0.113.219' };
  for (let i = 0; i < 120; i++) assert.equal((await request(slim, '/api/global', { headers })).status, 200);
  const limited = await request(slim, '/api/global', { headers });
  assert.equal(limited.status, 429); assert.equal(limited.body.error, 'RATE_LIMITED');
  assert.ok(Number(limited.headers['retry-after']) > 0);
  assert.equal((await request(slim, '/api/global', { headers: { 'x-forwarded-for': '203.0.113.220' } })).status, 200);
});

test('only the exact public allowlist is rewritten; AI, cron, health and financial paths retain the full entry', () => {
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const expected = ['/api/global', '/api/markets', '/api/trending', '/api/search', '/api/chart/:id', '/api/ohlc/:id', '/api/volume/:id', '/api/category/:slug'];
  assert.deepEqual(config.rewrites.filter(rule => rule.destination === '/api/market').map(rule => rule.source), expected);
  assert.ok(config.rewrites.findIndex(rule => rule.destination === '/api/index') > expected.length - 1);
  assert.equal(config.functions['api/market.js'].maxDuration, config.functions['api/index.js'].maxDuration);
  assert.equal(config.functions['api/market.js'].includeFiles, undefined, 'market reads do not need the ONNX assets');
});
