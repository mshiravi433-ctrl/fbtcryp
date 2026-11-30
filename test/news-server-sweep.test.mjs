/**
 * THE NEWS SWEEP HAS A CEILING, AND IT REPORTS WHAT IT COULD NOT REACH
 * ---------------------------------------------------------------------------
 * `/api/news` merges 21 keyless desks. Before this file's subject existed, the
 * endpoint had no ceiling at all: `await res.text()` read a feed body of any
 * size, every desk had 12 s, and a sweep that failed was retried by the next
 * request, and the next. On a Hobby plan where the whole month is 4 h of Fluid
 * Active CPU, that is the same class of bug the Solana whale board had.
 *
 * Three behaviours are pinned here, because each one is invisible from the
 * outside when it breaks:
 *
 *   1. `at` is a DATE or `null` — never the fetch time. Two of the desks
 *      publish RSS 1.0, where the timestamp is `<dc:date>`; before this, every
 *      one of their items wore the sweep's clock and held the top of a
 *      recency-sorted list, labelled «همین حالا», on every refresh.
 *   2. the sweep is bounded (per-desk timeout, total budget, byte cap) and a
 *      body over the cap is parsed, not buffered forever;
 *   3. `coverage` says how many desks answered and why the others did not, and
 *      a totally failed sweep is remembered instead of re-attempted per boot.
 *
 * The budgets are read from the environment AT IMPORT TIME, so this file sets
 * them before importing the module — the same trick a probe uses.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.NEWS_FEED_TIMEOUT_MS = '120';
process.env.NEWS_SWEEP_BUDGET_MS = '400';
process.env.NEWS_MAX_FEED_BYTES = '4096';
process.env.NEWS_FAILURE_COOLDOWN_MS = '60000';

const { fetchNews, __resetNewsFailureForTests, trimKeepingLanguages } = await import('../server/news.js');

const ISO = '2026-11-28T09:30:00.000Z';
const ISO_AT = Date.parse(ISO);

/** RSS 2.0 with a pubDate. */
const RSS_DATED = `<?xml version="1.0"?><rss><channel>
  <item><title>Dated story one</title><link>https://example.org/a1</link>
    <description>d1</description><pubDate>${new Date(ISO_AT).toUTCString()}</pubDate></item>
  <item><title>Dated story two</title><link>https://example.org/a2</link>
    <description>d2</description><pubDate>${new Date(ISO_AT - 3600_000).toUTCString()}</pubDate></item>
</channel></rss>`;

/** RSS 1.0 / RDF — the DW shape: no pubDate, the timestamp is <dc:date>. */
const RSS_RDF = `<?xml version="1.0"?><rdf:RDF xmlns:dc="http://purl.org/dc/elements/1.1/">
  <item><title>RDF story with dc:date</title><link>https://example.org/r1</link>
    <description>r1</description><dc:date>${ISO}</dc:date></item>
</rdf:RDF>`;

/** RSS 2.0 with NO date at all. */
const RSS_UNDATED = `<rss><channel>
  <item><title>Undated story</title><link>https://example.org/u1</link>
    <description>u1</description></item>
</channel></rss>`;

const ok = (body, extra = {}) => Promise.resolve(new Response(body, { status: 200, ...extra }));

/**
 * Stub `fetch` for one scenario. `route(url)` returns a promise (or throws).
 * Returns the call log so a test can assert the sweep did NOT run twice.
 */
function stubFetch(route) {
  const calls = [];
  globalThis.fetch = (url, init) => {
    calls.push(String(url));
    return route(String(url), init);
  };
  return calls;
}

test.beforeEach(() => {
  __resetNewsFailureForTests();
  delete globalThis.fetch;
});

test('a dc:date is read as the story date, not replaced by the sweep clock', async () => {
  stubFetch((url) => (url.includes('dw.com') || url.includes('dowjones') || url.includes('aljazeera') || url.includes('bbci')
    ? ok(RSS_RDF)
    : ok(RSS_DATED)));
  const out = await fetchNews();
  const rdf = out.items.filter((i) => i.title.startsWith('RDF'));
  assert.ok(rdf.length > 0, 'the RDF items must survive the merge');
  for (const item of rdf) {
    assert.equal(item.at, ISO_AT, 'dc:date is the date');
    assert.equal(item.undated, false);
  }
});

test('an item whose feed gave no date has at:null, never "now"', async () => {
  stubFetch(() => ok(RSS_UNDATED));
  const out = await fetchNews();
  assert.ok(out.items.length > 0);
  for (const item of out.items) {
    assert.equal(item.at, null, 'no date must stay null');
    assert.equal(item.undated, true);
    assert.equal(out.coverage.undated, out.items.length);
  }
});

test('undated items sort AFTER dated ones, in both the merge and the trim', async () => {
  /* The two feed flavours are served alternately so the raw merge order would
     put an undated story first if the sort were naive. */
  let n = 0;
  stubFetch(() => ok((n += 1) % 2 ? RSS_UNDATED : RSS_DATED));
  const out = await fetchNews();
  const undated = out.items.filter((i) => i.at === null);
  const dated = out.items.filter((i) => i.at !== null);
  assert.ok(undated.length && dated.length, 'both kinds must be present');
  assert.equal(out.items[out.items.length - 1].at, null, 'the tail is undated');

  const trimmed = trimKeepingLanguages([
    { id: 'u', title: 'u', at: null },
    { id: 'd1', title: 'd1', at: ISO_AT },
    { id: 'd2', title: 'd2', at: ISO_AT - 1000 }
  ]);
  assert.deepEqual(trimmed.map((i) => i.id), ['d1', 'd2', 'u']);
});

test('coverage reports who answered and who did not', async () => {
  stubFetch((url) => (url.includes('coindesk') ? Promise.reject(new Error('HTTP 503')) : ok(RSS_DATED)));
  const out = await fetchNews();
  assert.ok(out.coverage, 'a coverage block is always attached');
  assert.equal(out.coverage.feeds, 16);
  assert.ok(out.coverage.answered > 0 && out.coverage.answered < 16);
  const failedIds = out.coverage.failed.map((f) => f.id);
  assert.ok(failedIds.includes('coindesk'), `failed: ${failedIds.join(',')}`);
  assert.match(out.coverage.failed.find((f) => f.id === 'coindesk').detail, /503/);
});

test('a body over the byte cap is truncated, parsed, and counted', async () => {
  /* 200 dated items ≈ far past the 4 KB cap this file set. */
  const fat = `<rss><channel>${Array.from({ length: 200 }, (_, i) => `
    <item><title>Fat story ${i}</title><link>https://example.org/f${i}</link>
      <description>${'x'.repeat(60)}</description>
      <pubDate>${new Date(ISO_AT).toUTCString()}</pubDate></item>`).join('')}
  </channel></rss>`;
  stubFetch(() => ok(fat));
  const out = await fetchNews();
  assert.ok(out.items.length > 0, 'a truncated body still yields items');
  assert.equal(out.coverage.maxFeedBytes, 4096);
  assert.ok(out.coverage.truncated > 0, 'the cap must be reported, not silent');
  /* The point: the response never grew with the feed. 16 feeds × 4 KB cap. */
  assert.ok(out.coverage.truncated <= out.coverage.feeds);
});

test('a desk that never answers costs the sweep its budget, not its life', async () => {
  const started = Date.now();
  stubFetch((url, init) => {
    if (url.includes('theblock')) {
      /* Honour the abort signal like a real fetch: never resolve on its own. */
      return new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      });
    }
    return ok(RSS_DATED);
  });
  const out = await fetchNews();
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 3000, `the sweep must not wait for a hung desk (took ${elapsed} ms)`);
  assert.ok(out.items.length > 0, 'the other desks still answer');
  const hung = out.coverage.failed.find((f) => f.id === 'theblock');
  assert.ok(hung, 'the hung desk is named');
  assert.match(hung.detail, /TIMEOUT/);
});

test('a totally failed sweep is remembered instead of re-attempted per boot', async () => {
  const calls = stubFetch(() => Promise.reject(new Error('HTTP 500')));
  await assert.rejects(() => fetchNews(), (err) => err.message === 'NO_FEEDS_REACHABLE' && !err.cooldown);
  const after = calls.length;
  assert.equal(after, 16, 'one sweep = one attempt per desk');

  await assert.rejects(() => fetchNews(), (err) => err.cooldown === true && /cooling down/.test(err.detail));
  assert.equal(calls.length, after, 'the cooldown must not touch the network');

  __resetNewsFailureForTests();
  await assert.rejects(() => fetchNews());
  assert.equal(calls.length, after * 2, 'after the cooldown it tries again');
});

test('desks that answer with no items are an outage, reported with coverage', async () => {
  stubFetch(() => ok('<rss><channel></channel></rss>'));
  await assert.rejects(() => fetchNews(), (err) => {
    assert.equal(err.message, 'NO_FEEDS_REACHABLE');
    assert.equal(err.coverage.answered, 16, 'answered is not "produced items"');
    assert.equal(err.coverage.feeds, 16);
    return true;
  });
});

test('every item leaves the server already tagged for the tab row', async () => {
  /* DW is a macro desk publishing RDF in English; the two Persian desks are
     crypto desks. The tabs must be able to tell them apart WITHOUT matching
     words in the headline — that was the whole defect: the backend payload
     carried no `cats`, so "Policy" and "World" only ever matched a literal
     word, and "Other languages" matched the string "fa". */
  const RDF = `<?xml version="1.0"?><rdf:RDF xmlns:dc="http://purl.org/dc/elements/1.1/">
    <item><title>Parliament passes a new tax law</title><link>https://example.org/w1</link>
      <description>d</description><dc:date>${ISO}</dc:date></item>
  </rdf:RDF>`;
  /* Unique titles AND unique links per desk. The trim tracks items by `id`
     (guid, or the link) while reserving slots, so sixteen feeds serving the
     same fixture link would make every English item look like a reserved
     minority-language item and drop the lot. Real desks never share a URL;
     the fixture has to not share one either. */
  const dated = (tag) =>
    RSS_DATED.replace(/Dated story/g, `Dated ${tag} story`).replace(/example\.org/g, `example.org/${tag}`);
  stubFetch((url) => ok(url.includes('dw.com') ? RDF : dated(new URL(url).hostname)));
  const out = await fetchNews();

  const dw = out.items.find((i) => i.source === 'dw-world');
  assert.ok(dw, 'the macro desk survived the trim');
  assert.ok(Array.isArray(dw.cats), 'cats is an array, never absent');
  assert.ok(dw.cats.includes('all') && dw.cats.includes('world'), `dw cats: ${dw.cats}`);
  assert.ok(dw.cats.includes('policy'), 'a tax law headline is policy');
  if (dw.lang !== 'en') assert.ok(dw.cats.includes('lang'));

  const crypto = out.items.find((i) => i.source === 'coindesk');
  assert.ok(crypto.cats.includes('all'));
  assert.ok(!crypto.cats.includes('world'), 'a coin desk is not world news');
  assert.ok(!crypto.cats.includes('lang'), 'English is not "other languages"');
});
