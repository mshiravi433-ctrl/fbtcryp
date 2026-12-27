import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
process.env.NEWS_FEED_TIMEOUT_MS = '500';
process.env.NEWS_SWEEP_BUDGET_MS = '500';
const { fetchNews, __resetNewsFailureForTests } = await import('../server/news.js');
const { aiExternalConnectionStatus, resetExternalConnectionsForTests } = await import('../server/aiExternalConnections.js');
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; __resetNewsFailureForTests(); resetExternalConnectionsForTests(); });
for (const kind of ['headers', 'body']) test(`the entire RSS sweep settles even if a feed ignores abort during ${kind}`, async () => {
  let canceled = 0;
  globalThis.fetch = kind === 'headers' ? () => new Promise(() => {})
    : async () => new Response(new ReadableStream({ start() {}, cancel() { canceled++; } }));
  const start = Date.now();
  await assert.rejects(fetchNews(), /NO_FEEDS_REACHABLE/);
  assert.ok(Date.now() - start < 3000);
  if (kind === 'body') assert.ok(canceled > 0, 'stalled streams are canceled');
  const row = aiExternalConnectionStatus().connections.find(row => row.id === 'news-feeds');
  assert.equal(row.reachable, false);
});
test('partial real RSS reads are observable as degraded, not as fully healthy', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    if (++calls > 1) throw Error('fixture unavailable');
    return new Response('<rss><channel><item><title>Actual headline</title><link>https://example.test/story</link><description>An attributed report</description></item></channel></rss>');
  };
  const result = await fetchNews(); assert.ok(result.items.length > 0);
  const row = aiExternalConnectionStatus().connections.find(row => row.id === 'news-feeds');
  assert.equal(row.status, 'degraded'); assert.equal(row.partial, true);
});
