import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { webSearch, fetchNews } from '../server/ai.js';
import { researchWeb } from '../server/aiWebResearch.js';
import router from '../server/aiIntentOS.js';
import { aiExternalConnectionStatus, resetExternalConnectionsForTests, recordExternalRead } from '../server/aiExternalConnections.js';
const realFetch = globalThis.fetch, env = { ...process.env };
afterEach(() => {
  globalThis.fetch = realFetch; resetExternalConnectionsForTests();
  for (const name of Object.keys(process.env)) if (!(name in env)) delete process.env[name];
  Object.assign(process.env, env);
});
const json = (value, status = 200) => new Response(JSON.stringify(value), { status });
const ddg = () => ({ Heading: 'Bitcoin reference', AbstractText: 'A reference overview of the Bitcoin network.', AbstractURL: 'https://en.wikipedia.org/wiki/Bitcoin', RelatedTopics: [] });
const jina = () => ({ data: [{ title: 'Published article', url: 'https://example.test/story', description: 'An attributed excerpt from a supplied article.', date: '2026-12-01' }] });
const state = id => aiExternalConnectionStatus().connections.find(row => row.id === id);
function noKey() { delete process.env.JINA_API_KEY; delete process.env.JINA_KEY; }

test('Jina results keep source publication date separate from retrieval time', async () => {
  process.env.JINA_API_KEY = 'fixture-private';
  globalThis.fetch = async (_url, options) => { assert.equal(options.redirect, 'error'); assert.equal(options.headers.Authorization, 'Bearer fixture-private'); return json(jina()); };
  const rows = await fetchNews('bitcoin report', 4);
  assert.equal(rows.length, 1); assert.equal(rows[0].retrievalKind, 'web-search');
  assert.equal(rows[0].date, '2026-12-01'); assert.equal(typeof rows[0].retrievedAt, 'number');
  assert.equal(state('jina-search').status, 'observed-working');
});
test('primary authentication failure falls back without leaking its credential or arbitrary error body', async () => {
  process.env.JINA_API_KEY = 'fixture-private'; let calls = 0;
  globalThis.fetch = async () => ++calls === 1 ? json({ error: 'fixture-private' }, 401) : json(ddg());
  const rows = await webSearch('bitcoin');
  assert.equal(calls, 2); assert.equal(rows[0].retrievalKind, 'instant-answer');
  assert.equal(rows[0].supportsCurrentEvents, false); assert.equal(state('jina-search').code, 'HTTP_401');
  assert.equal(JSON.stringify(aiExternalConnectionStatus()).includes('fixture-private'), false);
});
test('one total search deadline includes a stalled primary body and leaves time for fallback', async () => {
  process.env.JINA_API_KEY = 'fixture-private'; let calls = 0; const start = Date.now();
  globalThis.fetch = async () => ++calls === 1 ? new Response(new ReadableStream({ start() {} })) : json(ddg());
  const rows = await webSearch('bitcoin', 4, { timeoutMs: 50 });
  assert.equal(rows.length, 1); assert.ok(Date.now() - start < 2000); assert.equal(state('jina-search').code, 'TIMEOUT');
});
test('Instant Answers stay usable as static reference material, not current news', async () => {
  noKey(); globalThis.fetch = async () => json(ddg());
  const background = await researchWeb({ query: 'Explain Bitcoin', freshness: 'STATIC' });
  assert.equal(background.sources.length, 1); assert.equal(background.sources[0].retrievalKind, 'instant-answer');
  const current = await researchWeb({ query: 'Latest Bitcoin news today', freshness: 'BREAKING' });
  assert.equal(current.sources.length, 0); assert.equal(current.ok, false); assert.equal(current.corroborated, false);
  assert.ok(current.limitations.includes('INSTANT_ANSWERS_ARE_NOT_CURRENT_NEWS'));
});
test('empty or malformed HTTP 200 search responses are not healthy source reads', async () => {
  process.env.JINA_API_KEY = 'fixture-private';
  globalThis.fetch = async () => json({ data: {}, RelatedTopics: {}, AbstractText: null });
  assert.deepEqual(await webSearch('bitcoin'), []);
  assert.equal(state('jina-search').reachable, false); assert.equal(state('ddg-instant').reachable, false);
});
test('unsafe URLs and non-text excerpts cannot become citable search material', async () => {
  process.env.JINA_API_KEY = 'fixture-private';
  globalThis.fetch = async () => json({ data: [
    { title: 'Unsafe', url: 'javascript:alert(1)', description: 'Do not cite this' },
    { title: 'Credentials', url: 'https://user:password@example.test', description: 'Do not cite this' },
    { title: 'Object', url: 'https://example.test', description: {} },
  ] });
  assert.deepEqual(await fetchNews('test'), []); assert.equal(state('jina-search').reachable, false);
});
test('nested DDG background topics are read without claiming they are live headlines', async () => {
  noKey(); globalThis.fetch = async () => json({ RelatedTopics: [{ Topics: [{ Text: 'Reference topic - a background explanation', FirstURL: 'https://example.test/reference' }] }] });
  const rows = await webSearch('topic');
  assert.equal(rows.length, 1); assert.equal(rows[0].supportsCurrentEvents, false);
});
test('blank queries and pre-aborted callers send no external requests', async () => {
  globalThis.fetch = () => assert.fail('no external request');
  assert.deepEqual(await webSearch('  '), []);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(webSearch('bitcoin', 4, { signal: controller.signal }), /ABORTED/);
});
test('in-flight cancellation prevents a second-provider request and does not mark an outage', async () => {
  process.env.JINA_API_KEY = 'fixture-private'; let count = 0;
  globalThis.fetch = () => { count++; return new Promise(() => {}); };
  const controller = new AbortController(); const pending = webSearch('bitcoin', 4, { signal: controller.signal });
  controller.abort(); await assert.rejects(pending, /ABORTED/);
  assert.equal(count, 1); assert.equal(state('jina-search').status, 'unknown');
});
test('actual health HTTP route reads cached evidence without triggering provider/search/model calls', async t => {
  process.env.FBT_AI_PROVIDERS = 'internal';
  recordExternalRead('coingecko-prices', { ok: true, count: 1 });
  const app = express(); app.use('/api/v1/ai', router);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  globalThis.fetch = () => assert.fail('health read must not call external services');
  const response = await realFetch(`http://127.0.0.1:${server.address().port}/api/v1/ai/gateway/health`);
  assert.equal(response.status, 200); const result = await response.json();
  assert.equal(result.externalData.liveProbePerformed, false);
  assert.equal(result.externalData.connections.find(row => row.id === 'coingecko-prices').status, 'observed-working');
  assert.equal(result.externalData.connections.find(row => row.id === 'coinlore-prices').status, 'unknown');
});
test('oversized URLs are rejected rather than truncated into a different citation', async () => {
  process.env.JINA_API_KEY = 'fixture-private';
  globalThis.fetch = async () => json({ data: [{ title: 'Article', description: 'An excerpt', url: `https://example.test/${'a'.repeat(1001)}` }] });
  assert.deepEqual(await fetchNews('test'), []);
});
test('non-text publication dates do not become unbounded research metadata', async () => {
  process.env.JINA_API_KEY = 'fixture-private';
  const data = jina(); data.data[0].date = { secret: 'arbitrary metadata' };
  globalThis.fetch = async () => json(data);
  const rows = await fetchNews('test'); assert.equal(rows[0].date, null);
});
