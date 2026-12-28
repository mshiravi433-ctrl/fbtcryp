/** Canonical public market READ routes, shared by both hosts.
 * Separate entrypoint: ordinary price/chart polls must not compile the AI,
 * financial coordinator, evidence probes or ONNX graph at every cold start.
 * No signing, quote execution, wallet state or private routes belong here.
 */
import * as marketProviders from './providers.js';
import { MARKET_CATEGORIES, isBinanceRiskSector } from '../src/lib/marketSectors.js';
import { withCache, getCached, setCached } from './cache.js';
import { serve } from './publicCacheResponse.js';

export function registerMarketReadRoutes(app, { providers = marketProviders } = {}) {
  const {
    compactMarketRows, fetchGlobal, fetchMarkets, fetchTrending,
    fetchChart, fetchOhlc, fetchVolumeSeries, fetchSearch, fetchCategory
  } = providers;

  app.get('/api/global', (_req, res) => serve(res, 45000)(fetchGlobal, 'global'));

  app.get('/api/markets', (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const perPage = Math.min(250, Math.max(1, Number(req.query.per_page) || 50));
    const vs = String(req.query.vs || 'usd').toLowerCase();
    /*
     * PAYLOAD BUDGET. 168 hourly sparkline points per row is ~700 kB of JSON at
     * 250 rows, and the screen can draw 40 of them per row. The thinning runs
     * INSIDE the cached producer, so a cache hit serves the small body and the
     * saving is paid once rather than per request. See compactMarketRows.
     */
    return serve(res, 30000)(
      async () => compactMarketRows(await fetchMarkets({ page, perPage, vs })),
      `markets:${vs}:${page}:${perPage}`
    );
  });

  app.get('/api/trending', (_req, res) => serve(res, 120000)(fetchTrending, 'trending'));

  app.get('/api/chart/:id', (req, res) => {
    const days = Math.min(365, Math.max(1, Number(req.query.days) || 1));
    const vs = String(req.query.vs || 'usd').toLowerCase();
    return serve(res, 60000)(() => fetchChart(req.params.id, days, vs), `chart:${req.params.id}:${days}:${vs}`);
  });

  /**
   * CANDLES for the coin page.
   *
   * Separate from /api/chart because the upstream is a different endpoint with
   * different data: /market_chart gives closes only, /ohlc gives the four
   * numbers a candle needs. The high and low are exactly what a line chart
   * cannot express, which is why this exists at all.
   *
   * Same 60s TTL as the line chart — they are read side by side and a shorter
   * TTL here would just double our upstream traffic for two views of one truth.
   */
  app.get('/api/ohlc/:id', (req, res) => {
    const days = Number(req.query.days) || 30;
    const vs = String(req.query.vs || 'usd').slice(0, 8);
    return serve(res, 60000)(() => fetchOhlc(req.params.id, days, vs), `ohlc:${req.params.id}:${days}:${vs}`);
  });

  /**
   * 24-HOUR VOLUME for the chart's volume pane.
   *
   * Deliberately its own route: the candle endpoint does not carry volume, and
   * the volume feed is a different shape (a rolling 24h figure per timestamp,
   * not a per-bar number). Keeping it separate means the coin page can open
   * with candles alone and fetch this only when the reader actually expands the
   * chart — a request nobody needed should not be paid for by everybody.
   */
  app.get('/api/volume/:id', (req, res) => {
    const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
    const vs = String(req.query.vs || 'usd').toLowerCase().slice(0, 8);
    return serve(res, 120000)(() => fetchVolumeSeries(req.params.id, days, vs), `volume:${req.params.id}:${days}:${vs}`);
  });

  app.get('/api/search', (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 64);
    const vs = String(req.query.vs || 'usd').toLowerCase();
    if (q.length < 2) return res.json([]);
    return serve(res, 120000)(() => fetchSearch(q, { vs }), `search:${vs}:${q}`);
  });

  app.get('/api/category/:slug', async (req, res) => {
    const slug = String(req.params.slug || '').slice(0, 60);
    if (!Object.values(MARKET_CATEGORIES).includes(slug)) return res.status(400).json({ error: 'BAD_CATEGORY' });
    /*
     * per_page accepts CoinGecko's own ceiling (250) and `page` walks the
     * category, so a screen that wants the WHOLE sector — /stocks does, it
     * labels the list with its row count — is not silently capped at the first
     * hundred rows the way it was until 2026-10-12 («اعداد را خیلی بیشتر کن»).
     * Ten pages is the walk limit: beyond 2,500 rows a category is no longer a
     * sector, and every page is a separate 60-second server-side cache entry.
     */
    const perPage = Math.min(250, Math.max(1, Number(req.query.per_page) || 50));
    const page = Math.min(10, Math.max(1, Number(req.query.page) || 1));
    const vs = /^[a-z]{2,5}$/.test(String(req.query.vs || '')) ? String(req.query.vs) : 'usd';
    const sector = Object.keys(MARKET_CATEGORIES).find((key) => MARKET_CATEGORIES[key] === slug);
    const key = `cat:${slug}:${vs}:${perPage}:${page}`;
    const producer = async () => compactMarketRows(await fetchCategory(slug, { perPage, vs, page }));
    try {
      const { value, cached, stale } = await withCache(key, 60_000, producer);
      const risk = isBinanceRiskSector(sector);
      const partial = value.some((row) => row.classificationFallback);
      // A partial ID-list backup must not suppress recovery for a full minute,
      // nor be stored at the edge as if it were a complete category.
      if (partial && !cached) setCached(key, value, 10_000);
      // Seed/Monitoring can be removed at any time; don't serve an old tag as
      // current on an upstream failure, either from memory or an edge cache.
      if (risk && stale) return res.status(503).json({ error: 'CATEGORY_DATA_UNAVAILABLE' });
      res.set('x-category-fetched-at', String(getCached(key)?.at || Date.now()));
      // Native clients call the API cross-origin and need these honesty markers.
      res.set('access-control-expose-headers', 'x-category-fetched-at, x-data-stale');
      // The timestamp remains attached to edge hits. Do not silently serve
      // stale-while-revalidate as fresh, and never edge-cache a risk tag.
      res.set('cache-control', risk || stale || partial ? 'no-store' : 'public, max-age=0, s-maxage=60');
      if (stale) res.set('x-data-stale', '1');
      if (cached) res.set('x-cache', 'HIT');
      return res.json(value);
    } catch {
      return res.status(503).json({ error: 'CATEGORY_DATA_UNAVAILABLE' });
    }
  });
}
