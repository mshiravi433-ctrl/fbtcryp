import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { marketContext, yieldContext } from '../server/aiIntentOS.js';
import { setCached, memoryStore, __clearCacheForTests } from '../server/cache.js';
import { assessAnswerEvidence } from '../server/aiEvidenceFallback.js';
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; __clearCacheForTests(); });
const quotes = () => ({ bitcoin: { usd: 108000, usd_24h_change: null }, ethereum: { usd: null }, solana: { usd: true } });

test('warm market cache preserves acquisition time instead of restamping the quote on every read', async () => {
  globalThis.fetch = async () => { throw Error('NETWORK_DISABLED_BY_TEST'); };
  const at = Date.now() - 120000;
  setCached('ai-os:market:v2', { prices: quotes(), observedAt: at }, 60000);
  const first = await marketContext(), second = await marketContext();
  assert.equal(first.at, at); assert.equal(second.at, at);
  assert.equal(first.priceMap.BTC, 108000);
  assert.equal(first.priceMap.ETH, null); assert.equal(first.priceMap.SOL, null);
  assert.equal(first.change24hPct, null, 'a missing change is not zero');
});
test('a fresh cache entry with an old observation cannot pass as a fresh market source', async () => {
  globalThis.fetch = async () => { throw Error('NETWORK_DISABLED_BY_TEST'); };
  const at = Date.now() - 20 * 60_000;
  setCached('ai-os:market:v2', { prices: quotes(), observedAt: at }, 60000);
  const market = await marketContext();
  const result = assessAnswerEvidence({ context: { schema: 'fbt.ai-context.v1', market }, intentType: 'MARKET_ANALYSIS', freshness: 'LIVE' });
  assert.equal(result.available, false);
});
test('stale-while-revalidate does not reset the timestamp of the stale market payload', async () => {
  globalThis.fetch = async () => { throw Error('NETWORK_DISABLED_BY_TEST'); };
  const at = Date.now() - 20 * 60_000;
  setCached('ai-os:market:v2', { prices: quotes(), observedAt: at }, 60000);
  memoryStore.get('ai-os:market:v2').expires = Date.now() - 1;
  const market = await marketContext();
  assert.equal(market.dataStatus, 'stale'); assert.equal(market.at, at);
});
test('yield cache also preserves source-read time and distinguishes a real zero from null/boolean', async () => {
  globalThis.fetch = async () => { throw Error('NETWORK_DISABLED_BY_TEST'); };
  const at = Date.now() - 60000;
  setCached('ai-os:yields:v2', { observedAt: at, data: { pools: [
    { protocol: 'fixture', apy: 0, tvlUsd: null },
    { protocol: 'bad-null', apy: null }, { protocol: 'bad-bool', apy: false },
    { protocol: 'fixture-positive', apy: 4.2, tvlUsd: 100000 },
  ] } }, 60000);
  const rows = await yieldContext();
  assert.equal(rows.length, 2); assert.ok(rows.every(row => row.at === at));
  assert.equal(rows[0].apy, 0); assert.equal(rows[0].tvlUsd, null);
  assert.equal(rows[1].apy, 4.2);
});
