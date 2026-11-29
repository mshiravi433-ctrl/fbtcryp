// @vitest-environment jsdom
/**
 * THE NEWS CLIENT'S FALLBACK POLICY
 * ---------------------------------------------------------------------------
 * Three rules that are cheap to break and impossible to see from the outside:
 *
 *   1. a production build must NOT fall back to the public `rss2json` bridge —
 *      that path sends every reader's feed reads to a third party, spends a
 *      shared free quota, and returns a partial English-only list exactly when
 *      the app is already degraded. A dead backend in production produces the
 *      stale cache or the clearly-labelled market digest;
 *   2. an item whose feed did not state a date is `at:null`, `undated:true` —
 *      never stamped with the read time (which is how an undated desk holds the
 *      top of a recency-sorted list and calls itself breaking news);
 *   3. the server's `coverage` block survives a round trip AND a cache hit, so
 *      the page can keep saying "4 of 21 desks answered" after a reload.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bridgeAllowed, getNews, clearNewsCache } from '../src/lib/news.js';

const DAY = 24 * 60 * 60 * 1000;

const jsonOk = (body) => Promise.resolve({
  ok: true,
  status: 200,
  json: async () => body,
  text: async () => JSON.stringify(body)
});

beforeEach(() => {
  clearNewsCache();
  vi.restoreAllMocks();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the bridge is a development convenience, not a production fallback', () => {
  it('is refused in a production build and allowed otherwise', () => {
    expect(bridgeAllowed({ PROD: true })).toBe(false);
    expect(bridgeAllowed({ PROD: false, DEV: true })).toBe(true);
    expect(bridgeAllowed(undefined)).toBe(true);
  });
});

describe('getNews degradation', () => {
  it('returns the labelled market digest when the backend and the bridge both fail', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
    const out = await getNews({ coins: [{ symbol: 'BTC', change24h: 3.2 }, { symbol: 'ETH', change24h: -1.4 }] });
    expect(out.generated).toBe(true);
    expect(out.items.every((i) => i.digest)).toBe(true);
    expect(out.items[0].title.length).toBeGreaterThan(0);
  });

  it('keeps the server coverage block, and does not fetch the bridge when the backend answered', async () => {
    const items = Array.from({ length: 14 }, (_, i) => ({
      id: `s${i}`, title: `Server story ${i}`, summary: 's', url: `https://example.org/${i}`,
      source: 'coindesk', lang: 'en', at: Date.now() - i * 1000
    }));
    const coverage = { feeds: 21, answered: 18, failed: [], truncated: 0, undated: 0 };
    const fetchMock = vi.fn(() => jsonOk({ items, coverage, at: Date.now() }));
    vi.stubGlobal('fetch', fetchMock);

    const out = await getNews({ coins: [] });
    expect(out.coverage).toEqual(coverage);
    expect(out.items.length).toBeGreaterThanOrEqual(12);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('marks bridge items with no pubDate as undated instead of "now"', async () => {
    const bridgeItems = [
      { title: 'No date here', link: 'https://example.org/nodate', description: 'x' },
      { title: 'Has a date', link: 'https://example.org/dated', description: 'y', pubDate: new Date(Date.now() - 7200_000).toUTCString() }
    ];
    vi.stubGlobal('fetch', vi.fn((url) => (String(url).includes('/news')
      ? Promise.reject(new Error('502'))
      : jsonOk({ items: bridgeItems }))));

    const out = await getNews({ coins: [] });
    const undated = out.items.find((i) => i.title === 'No date here');
    const dated = out.items.find((i) => i.title === 'Has a date');
    expect(undated.at).toBe(null);
    expect(undated.undated).toBe(true);
    expect(dated.undated).toBe(false);
    expect(typeof dated.at).toBe('number');
  });

  it('a cache hit keeps the coverage of the sweep that produced it', async () => {
    const coverage = { feeds: 21, answered: 15, failed: [{ id: 'theblock', detail: 'HTTP 503' }], truncated: 0, undated: 0 };
    const items = [{ id: 'c1', title: 'Cached story', summary: 's', url: 'https://example.org/c1', source: 'decrypt', lang: 'en', at: Date.now() - 3600_000 }];
    localStorage.setItem('fbt-news-v1', JSON.stringify({ at: Date.now() - 60_000, items, coverage }));

    const fetchMock = vi.fn(() => Promise.reject(new Error('must not be called')));
    vi.stubGlobal('fetch', fetchMock);

    const out = await getNews({ coins: [] });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(out.coverage).toEqual(coverage);
    expect(out.stale).toBe(false);
  });

  it('an expired cache is served as stale, with its coverage, when the backend is down', async () => {
    const coverage = { feeds: 21, answered: 19, failed: [], truncated: 0, undated: 0 };
    const items = [{ id: 'old', title: 'Yesterday story', summary: 's', url: null, source: 'decrypt', lang: 'en', at: Date.now() - 2 * DAY }];
    localStorage.setItem('fbt-news-v1', JSON.stringify({ at: Date.now() - DAY - 1000, items, coverage }));

    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
    const out = await getNews({ coins: [] });
    expect(out.stale).toBe(true);
    expect(out.coverage).toEqual(coverage);
  });
});
