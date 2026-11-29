#!/usr/bin/env node
/**
 * WHAT A COLD NEWS SWEEP COSTS IN CPU
 * ---------------------------------------------------------------------------
 * `/api/news` merges 21 keyless desks behind a 30 min cache. The money
 * question is not latency (the CDN absorbs that) but Fluid Active CPU: how much
 * processor time one refresh spends parsing and merging ~250 headlines. If
 * that number is small, the cache TTL is doing its job and the endpoint costs
 * nothing measurable; if it is large, the byte cap and the item cap are wrong.
 *
 * The benchmark stubs `fetch` with synthetic RSS 2.0 bodies (12 items each, the
 * per-feed cap in server/news.js) so it measures THIS code, not the internet,
 * and runs it the way Vercel will: one sweep, cold cache.
 *
 *   node scripts/news-sweep-bench.mjs [runs]
 */
import { performance } from 'node:perf_hooks';

const RUNS = Math.max(1, Number(process.argv[2] || 20));
const FEED_COUNT = 21;
const ITEMS_PER_FEED = 12;

const feedBody = (desk) => {
  const base = Date.parse('2026-11-28T12:00:00.000Z');
  const items = Array.from({ length: ITEMS_PER_FEED }, (_, i) => `
    <item>
      <title>Desk ${desk} story ${i}: a headline long enough to look like the real thing</title>
      <link>https://example.org/${desk}/${i}</link>
      <description><![CDATA[<p>${'Body copy about markets, policy and liquidity. '.repeat(6)}</p>]]></description>
      <pubDate>${new Date(base - i * 600_000).toUTCString()}</pubDate>
    </item>`).join('');
  return `<rss version="2.0"><channel><title>Desk ${desk}</title>${items}</channel></rss>`;
};

const bodies = Array.from({ length: FEED_COUNT }, (_, i) => feedBody(i));

globalThis.fetch = async (url, init) => {
  /* Cycle the bodies so repeated sweeps do not hit a warm string cache for the
   * same buffer 21 times. The abort signal is honoured so a bench cannot hang. */
  if (init?.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
  const idx = Math.abs(String(url).split('').reduce((a, c) => a + c.charCodeAt(0), 0)) % bodies.length;
  return new Response(bodies[idx], { status: 200 });
};

const { fetchNews, __resetNewsFailureForTests } = await import('../server/news.js');

/* One warm run (module init, JIT) then the measured runs. */
__resetNewsFailureForTests();
const first = await fetchNews();

const times = [];
let items = 0;
for (let r = 0; r < RUNS; r += 1) {
  __resetNewsFailureForTests();
  const t0 = performance.now();
  const out = await fetchNews();
  times.push(performance.now() - t0);
  items = out.items.length;
}

times.sort((a, b) => a - b);
const median = times[Math.floor(times.length / 2)];
const p95 = times[Math.min(times.length - 1, Math.floor(times.length * 0.95))];

const kb = (bodies.reduce((a, b) => a + Buffer.byteLength(b), 0) / 1024).toFixed(0);
console.log(`feeds parsed      : ${first.coverage.feeds} × ${ITEMS_PER_FEED} items (${kb} KB of RSS)`);
console.log(`items returned    : ${items} (after dedupe + language/macro trim)`);
console.log(`sweep CPU, median : ${median.toFixed(1)} ms`);
console.log(`sweep CPU, p95    : ${p95.toFixed(1)} ms`);
const perDay = (24 * 3600) / 1800; /* one sweep per 30 min cache window */
console.log(`projected at 30 min: ${perDay} sweeps/day ≈ ${((perDay * median) / 1000).toFixed(2)} s of CPU/day`);
