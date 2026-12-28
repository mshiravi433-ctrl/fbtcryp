/**
 * Market data layer.
 *
 * All requests go through our own backend (`/api/...`) which caches responses
 * and — crucially — keeps the CoinGecko / Kraken keys server-side. The browser
 * never sees an API key.
 *
 * If the backend is unreachable, the client tries public CoinGecko, then the
 * independent public CoinLore ticker feed for USD markets, and finally a
 * deterministic offline dataset. Offline prices are visibly labelled.
 *
 * CoinLore tickers carry no artwork and no price history, and CoinGecko's bulk
 * endpoint — the one call that used to carry both for every row — is blocked
 * from the datacenter IP the backend runs on. So the visuals are rebuilt from
 * three real sources, cheapest first, and never invented (see the rescue
 * section below and lib/marketVisuals.js):
 *
 *   1. this browser, asking CoinGecko directly — one bulk request, all rows;
 *   2. a venue's own klines for its own USDT pairs, which covers a whole week
 *      per call (lib/venueSparklines.js);
 *   3. CoinGecko's per-coin endpoints for whatever is left, budgeted and
 *      memory-first so coverage advances instead of stopping at six rows.
 *
 * Global stats follow the same order: backend, CoinGecko, CoinLore, offline.
 */

import { offlineGlobal, offlineMarkets, offlineTrending, offlineChart } from './offlineData.js';
import { apiBase } from './apiBase.js';
import { fetchCoinLoreTickers, normalizeCoinLoreMarket, COINLORE_MAX_PAGE_SIZE } from './coinLore.js';
import { hydrateCoinRows, mergeVisuals, needsVisuals, rememberVisuals } from './marketVisuals.js';
import { attachVenueSparklines } from './venueSparklines.js';
import { MARKET_CATEGORIES, isBinanceRiskSector } from './marketSectors.js';
import { contractQuery } from './marketSearch.js';

// `apiBase()` is deliberately resolved at request time. In the Capacitor
// shell the page origin is https://localhost, so a relative `/api` would hit
// the WebView's asset server instead of the deployed backend. The helper also
// keeps the ordinary browser same-origin path unchanged.
const PUBLIC_CG = 'https://api.coingecko.com/api/v3';
const PUBLIC_COINLORE = 'https://api.coinlore.net/api';

const memo = new Map();
const pendingReads = new Map();

async function fetchJson(url, { timeout = 12000, withMeta = false } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return withMeta ? { data, stale: res.headers.get('x-data-stale') === '1', fetchedAt: Number(res.headers.get('x-category-fetched-at')) || 0 } : data;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * How long an EMPTY fallback result is allowed to be cached.
 *
 * ─── THE BUG THIS NUMBER FIXES ──────────────────────────────────────────────
 *   «وقتی وارد بازار نمیشوی و روی یک کوین میزنی کرش میخوره ... اما بار دوم
 *    خوب میشه»
 *
 * Open a coin WITHOUT visiting the market list first — error screen. Tap again
 * — fine. That "second time works" shape is the diagnosis, and it is a
 * different bug from the chunk-loading one in lib/lazyRetry.js. The page
 * loads perfectly here; it is the DATA that is missing.
 *
 * The sequence, all of it inside this function:
 *
 *   1. A cold open fires several requests at once — coin, chart, btc chart,
 *      global, markets. CoinGecko's free tier rate-limits that burst, so
 *      `backend` and `direct` both throw for the coin.
 *   2. `fallback()` runs. For getCoin that is a lookup in a 50-coin offline
 *      snapshot, and any coin outside those 50 — PENGU, and most of the
 *      market list — is genuinely absent, so it returns **null**.
 *   3. That null is written into `memo` and served for the full 30s TTL.
 *      A now-healthy backend is never consulted.
 *   4. CoinDetail sees `coin === null` with nothing loading and renders
 *      "ارز پیدا نشد" with Back and Refresh buttons — the screen reported.
 *
 * Step 3 is the actual defect. Caching a SUCCESS for 30s is the point of this
 * function; caching "we found nothing" for 30s is caching a failure and
 * calling it data.
 *
 * ─── WHY IT WORKS THE SECOND TIME ───────────────────────────────────────────
 * Two independent reasons, which is why it feels so reliable:
 *   • by the second tap the burst has passed and the rate limit has reset;
 *   • and if the user went via the market list, `coins` is populated so
 *     CoinDetail's `find()` supplies the row without needing this call.
 * Hence "when you don't enter Market first" — that is precisely the path with
 * no second source of the same data.
 *
 * Four seconds is long enough to still absorb a genuine burst of duplicate
 * calls for the same key, and short enough that a user retrying by hand
 * always gets a real request.
 */
const EMPTY_TTL_MS = 4000;

/** Try our backend, then live public providers, then the offline snapshot. */
async function resilient(key, { backend, direct, fallback, ttl = 30000 }) {
  const cached = memo.get(key);
  if (cached) {
    /*
     * An empty answer expires far sooner than a real one.
     *
     * `empty` is recorded at write time rather than re-derived here: by the
     * time we read it back, `[]` and `null` are indistinguishable from a
     * legitimately empty successful response, and treating a real empty list
     * as a failure would re-request it forever.
     */
    const maxAge = cached.empty ? Math.min(EMPTY_TTL_MS, ttl) : cached.stale || cached.partial ? Math.min(15000, ttl) : ttl;
    if (Date.now() - cached.at < maxAge) return cached.data;
  }

  if (pendingReads.has(key)) return pendingReads.get(key);
  const task = Promise.resolve().then(() => readResilient(key, { backend, direct, fallback }, task));
  pendingReads.set(key, task);
  try { return await task; }
  finally { if (pendingReads.get(key) === task) pendingReads.delete(key); }
}

async function readResilient(key, { backend, direct, fallback }, task) {
  const current = () => pendingReads.get(key) === task;
  let lastError = null;
  for (const attempt of [backend, direct]) {
    if (!attempt) continue;
    try {
      const data = await attempt();
      if (data) {
        if (current()) memo.set(key, { at: Date.now(), data, partial: Array.isArray(data) && data.some((row) => row?.classificationFallback) });
        return data;
      }
    } catch (err) {
      /*
       * Remembered, not swallowed. A caller that gets `null` cannot tell
       * "this coin does not exist" from "both sources were rate-limited",
       * and those two deserve completely different screens.
       */
      lastError = err;
    }
  }

  const data = fallback();
  /*
   * `stale` says the value came from the offline snapshot. `empty` says the
   * snapshot had nothing to give — the case that used to pin a null in place
   * for 30 seconds while the network recovered without us.
   */
  const empty = data == null || (Array.isArray(data) && data.length === 0);
  if (current()) memo.set(key, { at: Date.now(), data, stale: true, empty, error: lastError });
  return data;
}

/**
 * Did the last attempt for this key fail because of the NETWORK, rather than
 * because the thing genuinely does not exist?
 *
 * Lets a screen say "try again in a moment" instead of "this coin does not
 * exist", which are opposite messages and only one of them is ever true.
 * Reads the cache rather than changing what `resilient` returns, so no caller
 * has to be updated to benefit.
 */
export function lastFetchFailed(key) {
  return Boolean(memo.get(key)?.error);
}

/** Forget one key so the next call is guaranteed to hit the network. */
export function invalidate(key) {
  pendingReads.delete(key);
  memo.delete(key);
}

/** Clear all in-memory memoized API responses. */
export function clearApiCache() {
  pendingReads.clear();
  memo.clear();
}

/* -------------------------------------------------------------------------- */
/* Global market stats                                                         */
/* -------------------------------------------------------------------------- */

/**
 * CoinGecko `/global` first — the same feed the market rows use, so the
 * summary strip and the rows can never disagree about the day. The CoinLore
 * ticker stays as the live last resort, and the offline snapshot as the final
 * answer. `normalizeGlobal` accepts BOTH raw shapes.
 */
export function getGlobal() {
  return resilient('global', {
    ttl: 45000,
    backend: async () => {
      const { data, stale } = await fetchJson(`${apiBase()}/global`, { withMeta: true });
      return { ...data, dataProvenance: stale ? 'stale' : 'live' };
    },
    direct: async () => {
      try {
        const raw = await fetchJson(`${PUBLIC_CG}/global`);
        return { ...normalizeGlobal(raw), dataProvenance: 'live' };
      } catch {
        /* Fall through to the independent live backup below. */
      }
      const raw = await fetchJson(`${PUBLIC_COINLORE}/global/`);
      return { ...normalizeGlobal(Array.isArray(raw) ? raw[0] : raw), dataProvenance: 'live' };
    },
    fallback: () => ({ ...offlineGlobal(), dataProvenance: 'offline' })
  });
}

/**
 * Normalize BOTH provider shapes into one:
 *   CoinLore `/global/` ticker: { coins_count, active_markets, total_mcap, … }
 *   CoinGecko `/global`:        { data: { active_cryptocurrencies, markets,
 *                                    total_market_cap: { usd }, … } }
 * A field missing from a provider stays 0 rather than being invented.
 */
export function normalizeGlobal(g = {}) {
  const d = g && typeof g.data === 'object' && g.data !== null ? g.data : g;
  const objOrNum = (v, key) => {
    if (v && typeof v === 'object') return Number(v[key]) || 0;
    return Number(v) || 0;
  };
  return {
    coins: Number(d.coins_count) || Number(d.active_cryptocurrencies) || 0,
    markets: Number(d.active_markets) || Number(d.markets) || 0,
    mcap: Number(d.total_mcap) || objOrNum(d.total_market_cap, 'usd'),
    volume: objOrNum(d.total_volume, 'usd'),
    btcDominance: Number(d.btc_d) || Number(d.market_cap_percentage?.btc) || 0,
    ethDominance: Number(d.eth_d) || Number(d.market_cap_percentage?.eth) || 0,
    mcapChange: Number(d.mcap_change) || Number(d.market_cap_change_percentage_24h_usd) || 0,
    volumeChange: Number(d.volume_change) || Number(d.volume_change_percentage_24h_usd) || 0,
    /*
     * `null`, never 0, when the provider did not report an average move.
     *
     * The old `Number(...) || 0` turned "not part of this payload" into "the
     * market averaged exactly 0.00%", and the market page printed it as a
     * measurement. CoinGecko's /global has no such field at all; the server
     * now derives one from its own cached markets page (server/providers.js),
     * so a null here means "nothing to average yet", which the screen says
     * out loud instead of inventing a zero.
     */
    avgChange: d.avg_change_percent == null || !Number.isFinite(Number(d.avg_change_percent))
      ? null
      : Number(d.avg_change_percent)
  };
}

/* -------------------------------------------------------------------------- */
/* Bulk visual rescue for fallback rows                                        */
/* -------------------------------------------------------------------------- */

/**
 * ─── WHY THIS IS IN THE BROWSER AT ALL ──────────────────────────────────────
 *   «فقط ۶ توکن اول لوگو و نمودار دارن»
 *
 * The rows come from our backend, and when CoinGecko's bulk endpoint is
 * blocked from the DATACENTER the backend can only hand over live tickers:
 * price, change, no artwork, no history. The visual enrichment behind it is
 * per coin and budgeted, so it reaches the top of the list first and the
 * remainder a few rows per poll.
 *
 * The user's own connection does not share that block. CoinGecko's
 * `/coins/markets` — ONE request carrying the image AND the 7-day sparkline
 * for all 250 rows — is exactly the call this screen used to make directly,
 * and from a phone or a home connection it usually answers. So the client asks
 * for it once, merges the VISUALS into the rows the backend sent, and the
 * page looks the way it looked before the datacenter IP got throttled.
 *
 * Rules this follows, all of them the same rules the server layer follows:
 *   • gap-fill only — the price, the changes and every other number on the
 *     row stay exactly what the live backend said;
 *   • the merge is by CoinGecko id, never by ticker;
 *   • it must not hold the screen open. The rescue gets a short window to
 *     answer; if it misses it, it keeps running in the background and the
 *     NEXT poll picks the visuals up from memory;
 *   • a failure cools the whole thing down, so a blocked user pays one failed
 *     request every few minutes instead of one per poll.
 */
const VISUAL_RESCUE_WAIT_MS = 250;
const VISUAL_RESCUE_TIMEOUT_MS = 8000;
const VISUAL_RESCUE_COOLDOWN_MS = 5 * 60 * 1000;

let visualRescueBlockedUntil = 0;
let visualRescueInFlight = null;
const visualListeners = new Set();
export function onMarketVisualsReady(listener) {
  visualListeners.add(listener);
  return () => visualListeners.delete(listener);
}

/** One in-flight bulk read per client, however many screens ask for it. */
function startVisualRescue({ vs, perPage, page }) {
  if (visualRescueInFlight) return visualRescueInFlight;
  visualRescueInFlight = (async () => {
    const raw = await fetchJson(
      `${PUBLIC_CG}/coins/markets?vs_currency=${vs}&order=market_cap_desc&per_page=${Math.min(250, perPage)}` +
        `&page=${page}&sparkline=true&price_change_percentage=1h,24h,7d`,
      { timeout: VISUAL_RESCUE_TIMEOUT_MS }
    );
    if (!Array.isArray(raw) || !raw.length) throw new Error('CoinGecko returned no market rows');
    /* Remembered, not spliced: the same call also seeds the memory that gets
       the coin detail screen and the next poll its logos and lines. */
    rememberVisuals(raw.map((coin) => normalizeCoin(coin)));
    for (const listener of visualListeners) listener();
  })()
    .then(() => {
      visualRescueBlockedUntil = 0;
    })
    .catch(() => {
      visualRescueBlockedUntil = Date.now() + VISUAL_RESCUE_COOLDOWN_MS;
    })
    .finally(() => {
      visualRescueInFlight = null;
    });
  return visualRescueInFlight;
}

async function rescueMissingVisuals(rows, ctx) {
  const list = Array.isArray(rows) ? rows : [];
  /*
   * `needsVisuals` consults the visual memory, so a row whose artwork or line
   * was already fetched — by this screen, by another screen, by the server —
   * completes here with NO request at all. That is the steady state: the
   * backend keeps sending bare tickers and the page keeps rendering them
   * complete, which is why the merge below is unconditional. Only the fetch
   * is conditional.
   */
  const missing = list.some(needsVisuals);
  if (missing && Date.now() >= visualRescueBlockedUntil) {
    await Promise.race([
      startVisualRescue(ctx),
      new Promise((resolve) => setTimeout(resolve, VISUAL_RESCUE_WAIT_MS))
    ]);
  }
  /* A rescue that lands AFTER the wait window still fills the next poll,
     because it wrote to the memory above rather than to this array. */
  return list.map(mergeVisuals);
}

/* -------------------------------------------------------------------------- */
/* Coin markets                                                                */
/* -------------------------------------------------------------------------- */

export function getMarkets({ page = 1, perPage = 50, vs = 'usd' } = {}) {
  const withProvenance = (rows, dataProvenance) =>
    (Array.isArray(rows) ? rows : []).map((row) => ({ ...row, dataProvenance }));

  return resilient(`markets:${vs}:${page}:${perPage}`, {
    ttl: 30000,
    backend: async () => {
      const { data, stale } = await fetchJson(`${apiBase()}/markets?page=${page}&per_page=${perPage}&vs=${vs}`, { withMeta: true, timeout: 8500 });
      // The server may fall back to an expired in-memory cache on failure.
      // Its x-data-stale header must survive this client layer; a stale quote
      // is useful for browsing but is not an executable strategy observation.
      // The rescue then fills whatever artwork and history the backend could
      // not (see above) — numbers untouched, gaps only.
      const rows = await rescueMissingVisuals(data, { vs, perPage, page });
      return withProvenance(rows, stale ? 'stale' : 'live');
    },
    direct: async () => {
      let coinGeckoError;
      try {
        const raw = await fetchJson(
          `${PUBLIC_CG}/coins/markets?vs_currency=${vs}&order=market_cap_desc&per_page=${perPage}` +
            `&page=${page}&sparkline=true&price_change_percentage=1h,24h,7d`, { timeout: 3500 }
        );
        if (Array.isArray(raw) && raw.length) {
          const rows = raw.map((coin) => ({ ...normalizeCoin(coin), marketProvider: 'coingecko' }));
          rememberVisuals(rows);
          return withProvenance(rows, 'live');
        }
        coinGeckoError = new Error('CoinGecko returned no market rows');
      } catch (err) {
        coinGeckoError = err;
      }

      // CoinLore quotes USD only; do not mislabel dollars for a legacy currency.
      if (String(vs || 'usd').toLowerCase() !== 'usd') throw coinGeckoError;
      /* Paged by the shared adapter: 250 rows is three requests, in order. */
      let rows;
      try {
        rows = await fetchCoinLoreTickers({
          fetchJson: (url, opts) => fetchJson(url, { timeout: opts?.timeoutMs || 3500 }),
          parallel: true,
          base: PUBLIC_COINLORE,
          page,
          perPage,
          maxPages: 3
        });
      } catch {
        throw coinGeckoError;
      }
      /*
       * The backend is unreachable and CoinGecko's bulk endpoint just failed
       * here too, so the visuals are rebuilt from what this browser CAN reach:
       * a venue's klines for the whole week at a time (one call per pair, so
       * the page is covered in one pass), then CoinGecko's per-coin endpoints
       * for the leftovers — logos, and coins no venue lists. Both are
       * fail-silent and both are deadline-bounded, because the prices above
       * are already a complete answer.
       */
      const jsonFetch = (url, opts) => fetchJson(url, { timeout: opts?.timeoutMs || 8000 });
      let enriched = rows;
      try {
        enriched = await attachVenueSparklines(enriched, {
          fetchJson: jsonFetch,
          vs,
          timeoutMs: 5000,
          deadlineMs: 5000
        });
      } catch {
        /* per-coin charts below remain the fallback */
      }
      enriched = await hydrateCoinRows(enriched, {
        fetchJson: jsonFetch,
        cgBase: PUBLIC_CG,
        vs,
        chartBudget: 24,
        logoBudget: 24,
        deadlineMs: 4000
      });
      return withProvenance(enriched, 'live');
    },
    // The deterministic snapshot keeps the ordinary market screen useful
    // offline, but the Intelligence tab must never relabel it as a live fact.
    fallback: () => withProvenance(offlineMarkets(perPage), 'offline')
  });
}

/**
 * SECTOR CATEGORIES — gold, memecoins, RWA, AI…
 *
 * ─── WHY THIS IS A SEPARATE FUNCTION AND NOT A FILTER ───────────────────────
 * The Market screen's existing filters (gainers, losers, volume) all re-sort
 * the SAME 250 rows already in memory. A sector cannot work that way: there
 * are only a handful of tokenized-gold tokens in existence and none of them
 * is in the top 250 by market cap, so filtering the loaded page for "gold"
 * would correctly return almost nothing.
 *
 * CoinGecko's `category` parameter queries the whole universe instead. It is
 * free, needs no key, and is the same endpoint we already use — verified
 * live before writing this: `category=tokenized-gold` returns XAUT, PAXG,
 * Kinesis and others, none of which appear in the default list.
 *
 * ─── WHY THE CATEGORY IDS ARE HARD-CODED ────────────────────────────────────
 * CoinGecko's category slugs are not guessable ("meme-token", not "memes";
 * "tokenized-gold", not "gold"). A wrong slug returns an empty array rather
 * than an error, which would render as a blank screen with no explanation.
 * The map in marketSectors.js is shared with the server allowlist.
 */
export async function getCategory(category, { perPage = 100, vs = 'usd', page = 1, strict = false, force = false } = {}) {
  const slug = MARKET_CATEGORIES[category];
  if (!slug) return Promise.resolve([]);
  const pageNo = Math.min(10, Math.max(1, Number(page) || 1));
  const size = Math.min(250, Math.max(1, Number(perPage) || 100));

  const key = `cat:${slug}:${vs}:${size}:${pageNo}`;
  const risk = isBinanceRiskSector(category);
  const directCategory = async () => {
    const raw = await fetchJson(
      `${PUBLIC_CG}/coins/markets?vs_currency=${vs}&category=${slug}` +
        `&order=market_cap_desc&per_page=${size}&page=${pageNo}&sparkline=true` +
        `&price_change_percentage=1h,24h,7d`, { timeout: 5000 }
    );
    if (!Array.isArray(raw)) throw new Error('Invalid category response');
    const rows = raw.map((coin) => ({ ...normalizeCoin(coin), dataProvenance: 'live' }));
    Object.defineProperty(rows, 'fetchedAt', { value: Date.now() });
    return rows;
  };
  if (force) invalidate(key);
  const rows = await resilient(key, {
    // Membership is cached upstream too; prices are refreshed at most once
    // a minute while the selected sector is visible.
    ttl: 60_000,
    backend: async () => {
      const { data, stale, fetchedAt } = await fetchJson(`${apiBase()}/category/${slug}?per_page=${size}&vs=${vs}&page=${pageNo}`, {
        withMeta: true, timeout: isBinanceRiskSector(category) ? 35000 : 12000
      });
      if (!Array.isArray(data) || (stale && isBinanceRiskSector(category))) throw new Error('CATEGORY_DATA_UNAVAILABLE');
      const rows = data.map((row) => ({ ...row, dataProvenance: stale ? 'stale' : 'live' }));
      Object.defineProperty(rows, 'fetchedAt', { value: fetchedAt || Date.now() });
      // A server-side ID-list fallback is explicitly incomplete. Try the
      // browser's independent route before accepting it, but keep the honest
      // partial answer if the public provider is also unavailable.
      if (!risk && rows.some((row) => row.classificationFallback)) {
        try { return await directCategory(); } catch { /* retain partial rows */ }
      }
      return rows;
    },
    // The two Binance tags are not CoinGecko category slugs. Never turn a
    // failing tag provider into an unrelated CoinGecko category.
    direct: risk ? null : directCategory,
    /*
     * Empty, not the offline snapshot. That snapshot is the top coins by
     * market cap — showing Bitcoin under a "Gold" tab because the network was
     * down would be worse than an honest empty state.
     */
    fallback: () => []
  });
  // Existing callers deliberately receive [] on an outage. The market page
  // opts into a distinct error so it can show a retry instead of claiming the
  // category is empty (especially important for risk tags).
  if (strict && lastFetchFailed(key)) throw new Error('CATEGORY_DATA_UNAVAILABLE');
  return rows;
}

/**
 * ─── A WHOLE SECTOR, NOT JUST ITS FIRST PAGE (added 2026-10-12) ─────────────
 * The Stocks screen labels its RWA list with the number of rows it holds, and
 * that number used to be whatever page 1 of the category contained. Reported
 * as «تعداد توکنها ... خیلی کمه ... اعداد را خیلی بیشتر کن» — and the cap was
 * ours, not CoinGecko's.
 *
 * Page 1 is asked for alone: if it comes back short, the category is simply
 * that small and the remaining pages are never requested. Only when page 1 is
 * full are the rest fetched — in parallel, because the user is waiting.
 *
 * Failure of ONE page never discards the others. A partial sector is still a
 * true sector, and every row carries its own provenance; an empty tab because
 * page 3 timed out would be worse than the rows that did load.
 */
export async function getCategoryPages(category, { pages = 1, perPage = 250, vs = 'usd' } = {}) {
  const wanted = Math.min(10, Math.max(1, Number(pages) || 1));
  const size = Math.min(250, Math.max(1, Number(perPage) || 250));
  const first = await getCategory(category, { perPage: size, vs, page: 1 }).catch(() => []);

  const out = [];
  const seen = new Set();
  const push = (batch) => {
    for (const row of Array.isArray(batch) ? batch : []) {
      const key = row?.id ?? `${row?.symbol}:${row?.name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(row);
    }
  };
  push(first);
  if (!Array.isArray(first) || first.length < size || wanted === 1) return out;

  const rest = await Promise.all(
    Array.from({ length: wanted - 1 }, (_, i) =>
      getCategory(category, { perPage: size, vs, page: i + 2 }).catch(() => null)
    )
  );
  for (const batch of rest) {
    /*
     * ─── AN EMPTY PAGE IS NOT AN ANSWER (found by the paging test) ──────────
     * `getCategory` deliberately resolves to [] when every source failed — the
     * honest empty state the Market tab needs — so a page that timed out and a
     * page that is genuinely past the end of the category arrive here looking
     * identical. Treating the first one as evidence of the end silently threw
     * away every page that answered after it: the sector then rendered ONE
     * page while three more sat in memory, which is the same too-small number
     * this whole function exists to fix.
     *
     * A non-empty short page is still the real end — that is what the upstream
     * says when it has nothing left to give — so only that stops the walk. The
     * cost of the distinction is one extra request in the rare case where a
     * category's size is an exact multiple of the page size.
     */
    if (!Array.isArray(batch) || batch.length === 0) continue;
    push(batch);
    if (batch.length < size) break; // the category is exhausted upstream
  }
  return out;
}

export function normalizeCoin(c = {}) {
  return {
    id: c.id,
    symbol: (c.symbol || '').toUpperCase(),
    name: c.name,
    image: c.image,
    price: c.current_price ?? 0,
    lastUpdated: c.last_updated ?? c.lastUpdated ?? null,
    change1h: c.price_change_percentage_1h_in_currency ?? null,
    change24h: c.price_change_percentage_24h_in_currency ?? c.price_change_percentage_24h ?? null,
    change7d: c.price_change_percentage_7d_in_currency ?? null,
    mcap: c.market_cap ?? 0,
    /*
     * The direct (no-backend) CoinGecko path has to carry the SAME fields the
     * server path does, or the هوشمندی tab would rank capital flows when the
     * app talks to our API and show an honest gap when it talks to CoinGecko
     * directly. Null — never 0 — when the feed omits it.
     */
    mcapChange24h: c.market_cap_change_24h ?? null,
    mcapChangePct24h: c.market_cap_change_percentage_24h ?? null,
    volume: c.total_volume ?? 0,
    rank: c.market_cap_rank ?? 0,
    high24h: c.high_24h ?? 0,
    low24h: c.low_24h ?? 0,
    ath: c.ath ?? 0,
    athChange: c.ath_change_percentage ?? 0,
    supply: c.circulating_supply ?? 0,
    sparkline: c.sparkline_in_7d?.price ?? c.sparkline ?? []
  };
}

/* -------------------------------------------------------------------------- */
/* Single coin                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Look up ONE coin by id.
 *
 * WHY THIS EXISTS
 * The coin detail screen used to search the already-loaded markets page for
 * the id and render "coin not found" when it wasn't there. That is not an API
 * failure — the markets list is paged (top 60 by market cap), so tapping any
 * coin found via search, trending, or a deep link outside that window always
 * produced the error, and it looked like the data provider was broken.
 *
 * Now the detail screen asks for the coin directly. Order: our backend, then
 * public CoinGecko `/coins/markets?ids=`, then the single-coin endpoint, then
 * the offline snapshot. Only a coin that exists nowhere returns null.
 */
/**
 * The memo key for one coin, exported so a screen can ask `lastFetchFailed()`
 * about it. Derived in one place because a hand-built key that drifts from
 * this one would silently always answer false.
 */
export const coinKey = (id, vs = 'usd') => `coin:${id}:${vs}`;

export function getCoin(id, vs = 'usd') {
  if (!id) return Promise.resolve(null);
  return resilient(coinKey(id, vs), {
    ttl: 30000,
    backend: async () => {
      const { data, stale } = await fetchJson(`${apiBase()}/coin/${encodeURIComponent(id)}`, { withMeta: true });
      return data && typeof data === 'object' ? { ...data, dataProvenance: stale ? 'stale' : data.dataProvenance || 'live' } : data;
    },
    direct: async () => {
      let coinGeckoError;
      try {
        // The markets endpoint gives us sparkline + 1h/7d changes in one call,
        // which is exactly the shape the detail screen renders.
        const rows = await fetchJson(
          `${PUBLIC_CG}/coins/markets?vs_currency=${vs}&ids=${encodeURIComponent(id)}` +
            `&sparkline=true&price_change_percentage=1h,24h,7d`
        );
        if (Array.isArray(rows) && rows[0]) {
          const coin = { ...normalizeCoin(rows[0]), marketProvider: 'coingecko' };
          rememberVisuals([coin]);
          return coin;
        }

        // Some ids only resolve on the detail endpoint (delisted, or an id that
        // came from /search rather than /markets).
        const raw = await fetchJson(
          `${PUBLIC_CG}/coins/${encodeURIComponent(id)}?localization=false&tickers=false` +
            `&market_data=true&community_data=false&developer_data=false`
        );
        const md = raw.market_data ?? {};
        const coin = {
          id: raw.id,
          symbol: (raw.symbol || '').toUpperCase(),
          name: raw.name,
          image: raw.image?.large ?? raw.image?.small,
          price: md.current_price?.[vs] ?? 0,
          change1h: md.price_change_percentage_1h_in_currency?.[vs] ?? null,
          change24h: md.price_change_percentage_24h ?? null,
          change7d: md.price_change_percentage_7d ?? null,
          mcap: md.market_cap?.[vs] ?? 0,
          volume: md.total_volume?.[vs] ?? 0,
          rank: raw.market_cap_rank ?? 0,
          high24h: md.high_24h?.[vs] ?? 0,
          low24h: md.low_24h?.[vs] ?? 0,
          ath: md.ath?.[vs] ?? 0,
          /* The all-time LOW was already in the payload the detail endpoint
             returns and was the one history figure this client dropped — so a
             token's identity panel could say how far it is from its high and
             not how far it has come from its low. Null, not 0: a missing low
             must not be drawn as "$0.00", which reads as a real measurement. */
          atl: md.atl?.[vs] ?? null,
          athChange: md.ath_change_percentage?.[vs] ?? 0,
          atlChange: md.atl_change_percentage?.[vs] ?? null,
          supply: md.circulating_supply ?? 0,
          maxSupply: md.max_supply ?? null,
          totalSupply: md.total_supply ?? null,
          /* When the price readings above were last updated upstream. A panel
             that shows "24h high/low" without saying how old the reading is
             invites the reader to trust a stale number. */
          lastUpdated: md.last_updated ?? null,
          description: raw.description?.en?.slice(0, 700) || '',
          homepage: raw.links?.homepage?.[0] || null,
          sparkline: md.sparkline_7d?.price ?? [],
          marketProvider: 'coingecko'
        };
        rememberVisuals([coin]);
        return coin;
      } catch (err) {
        coinGeckoError = err;
      }

      if (String(vs || 'usd').toLowerCase() !== 'usd') throw coinGeckoError;
      const raw = await fetchJson(`${PUBLIC_COINLORE}/tickers/?start=0&limit=${COINLORE_MAX_PAGE_SIZE}`);
      if (!Array.isArray(raw?.data)) throw coinGeckoError;
      let coin = raw.data.map(normalizeCoinLoreMarket).find((row) => row?.id === id);
      for (let page = 2; !coin && page <= 5; page += 1) {
        // CoinLore caps each request at 100. Scan only until this coin is
        // found or the provider returns its last page (market can show 500).
        const rest = await fetchCoinLoreTickers({
          fetchJson: (url) => fetchJson(url), base: PUBLIC_COINLORE,
          page, perPage: 100, maxPages: 1
        });
        coin = rest.find((row) => row.id === id);
        if (rest.length < 100) break;
      }
      if (!coin) throw coinGeckoError;
      /*
       * The detail screen renders the SAME row shape as the list, so it wants
       * the same two things: a line and a face. A venue gets the line for the
       * whole week in one call (reachable where CoinGecko's bulk endpoint is
       * not), and CoinGecko's per-coin endpoints cover whatever is left — the
       * logo, and coins the venue does not trade. Both fail silent.
       */
      const jsonFetch = (url, opts) => fetchJson(url, { timeout: opts?.timeoutMs || 8000 });
      let candidate = { ...coin, description: '', homepage: null };
      try {
        [candidate] = await attachVenueSparklines([candidate], {
          fetchJson: jsonFetch,
          vs: 'usd',
          timeoutMs: 5000,
          deadlineMs: 5000
        });
      } catch {
        /* the per-coin hydration below remains the fallback */
      }
      const [enriched] = await hydrateCoinRows([candidate], {
        fetchJson: jsonFetch,
        cgBase: PUBLIC_CG,
        vs: 'usd',
        deadlineMs: 4000
      });
      return enriched;
    },
    fallback: () => offlineMarkets(250).find((c) => c.id === id) ?? null
  });
}

/**
 * Search the whole coin universe by name/ticker, not just the loaded page.
 * Falls back to filtering the offline snapshot so the box still does something
 * useful with no network.
 */
export function searchCoins(query, vs = 'usd') {
  const q = String(query || '').trim();
  if (q.length < 2) return Promise.resolve([]);
  const contract = contractQuery(q);
  return resilient(`search:${vs}:${q.toLowerCase()}`, {
    ttl: 120000,
    backend: () => fetchJson(`${apiBase()}/search?q=${encodeURIComponent(q)}&vs=${encodeURIComponent(vs)}`),
    direct: async () => {
      if (contract) return searchContractDirect(contract, vs);
      const raw = await fetchJson(`${PUBLIC_CG}/search?query=${encodeURIComponent(q)}`);
      const rows = (raw.coins || []).slice(0, 25).map((c) => ({
        id: c.id,
        symbol: (c.symbol || '').toUpperCase(),
        name: c.name,
        image: c.thumb || c.large,
        rank: c.market_cap_rank ?? 0
      }));
      return enrichSearchRowsDirect(rows, vs);
    },
    fallback: () => {
      if (contract) return [];
      const lower = q.toLowerCase();
      return offlineMarkets(250)
        .filter((c) => c.symbol.toLowerCase().includes(lower) || c.name.toLowerCase().includes(lower))
        .slice(0, 25);
    }
  });
}

async function enrichSearchRowsDirect(rows, vs) {
  const ids = rows.slice(0, 8).map((row) => row.id).filter(Boolean);
  if (!ids.length) return rows;
  try {
    const markets = await fetchJson(
      `${PUBLIC_CG}/coins/markets?vs_currency=${encodeURIComponent(vs)}&ids=${encodeURIComponent(ids.join(','))}&per_page=${ids.length}&sparkline=false`
    );
    const byId = new Map((Array.isArray(markets) ? markets : []).map((row) => [row.id, normalizeCoin(row)]));
    return rows.map((row) => (byId.has(row.id) ? { ...row, ...byId.get(row.id) } : row));
  } catch {
    return rows;
  }
}

async function searchContractDirect(contract, vs) {
  const platforms = contract.kind === 'solana'
    ? ['solana']
    : ['ethereum', 'binance-smart-chain', 'base'];
  for (const platform of platforms) {
    try {
      const raw = await fetchJson(`${PUBLIC_CG}/coins/${platform}/contract/${encodeURIComponent(contract.address)}`);
      if (!raw?.id) continue;
      const md = raw.market_data || {};
      return [{
        id: raw.id,
        symbol: (raw.symbol || '').toUpperCase(),
        name: raw.name,
        image: raw.image?.large ?? raw.image?.small,
        rank: raw.market_cap_rank ?? 0,
        price: md.current_price?.[vs] ?? null,
        change24h: md.price_change_percentage_24h ?? null
      }];
    } catch {
      /* Try the next likely platform; an unknown contract stays unknown. */
    }
  }
  return [];
}

/* -------------------------------------------------------------------------- */
/* Trending / charts / DEX                                                     */
/* -------------------------------------------------------------------------- */

export function getTrending() {
  return resilient('trending', {
    ttl: 120000,
    backend: () => fetchJson(`${apiBase()}/trending`),
    direct: async () => {
      const raw = await fetchJson(`${PUBLIC_CG}/search/trending`);
      return (raw.coins || []).slice(0, 10).map(({ item }) => {
        const data = item.data ?? {};
        const price = Number(data.price);
        const change = data.price_change_percentage_24h?.usd;
        return {
          id: item.id,
          symbol: (item.symbol || '').toUpperCase(),
          name: item.name,
          image: item.small,
          rank: item.market_cap_rank,
          score: item.score,
          price: Number.isFinite(price) && price > 0 ? price : null,
          change24h: change != null && Number.isFinite(Number(change)) ? Number(change) : null
        };
      });
    },
    fallback: () => offlineTrending()
  });
}

/**
 * OHLC candles.
 *
 * Deliberately NO offline fallback, unlike getChart. The bundled snapshot
 * holds closing prices only, so a fabricated candle would have to invent its
 * high and low — and those two numbers are the entire reason someone switched
 * to the candle view. Inventing them would be making up the data the user
 * came for. When it cannot load, the UI says so.
 */
export function getScenarioDailyCloses(id) {
  if (!/^[a-z0-9-]{2,80}$/.test(String(id || ''))) return Promise.reject(new Error('BAD_ASSET_ID'));
  // The server returns actual daily closes. No offline/sparkline fallback is
  // acceptable in a walk-forward model whose dates must align to evidence.
  return fetchJson(`${apiBase()}/scenario/daily/${id}`);
}

export function getOhlc(id, days = 30, vs = 'usd') {
  return resilient(`ohlc:${id}:${days}:${vs}`, {
    ttl: 60000,
    backend: () => fetchJson(`${apiBase()}/ohlc/${id}?days=${days}&vs=${vs}`),
    direct: async () => {
      const raw = await fetchJson(`${PUBLIC_CG}/coins/${id}/ohlc?vs_currency=${vs}&days=${days}`);
      return (Array.isArray(raw) ? raw : [])
        .map(([t, o, h, l, c]) => ({ t, o, h, l, c }))
        .filter((d) => [d.t, d.o, d.h, d.l, d.c].every(Number.isFinite) && d.h >= d.l);
    },
    fallback: () => []
  });
}

/**
 * 24-hour volume for the chart's volume pane.
 *
 * Same honesty rule as getOhlc: no offline fallback. The bundled snapshot has
 * no volume at all, so the only values this can return are values CoinGecko
 * measured. An empty array means "the feed had nothing", and the chart hides
 * the pane instead of drawing a flat zero the reader would read as a fact.
 *
 * It is a ROLLING 24-hour figure per timestamp, not per-candle volume — see
 * fetchVolumeSeries in server/providers.js for why that distinction matters.
 */
export function getVolumeSeries(id, days = 30, vs = 'usd') {
  return resilient(`volume:${id}:${days}:${vs}`, {
    ttl: 120000,
    backend: () => fetchJson(`${apiBase()}/volume/${id}?days=${days}&vs=${vs}`),
    direct: async () => {
      const raw = await fetchJson(`${PUBLIC_CG}/coins/${id}/market_chart?vs_currency=${vs}&days=${days}`);
      return (Array.isArray(raw?.total_volumes) ? raw.total_volumes : [])
        .map(([t, v]) => ({ t: Number(t), v: Number(v) }))
        .filter((d) => Number.isFinite(d.t) && Number.isFinite(d.v) && d.v >= 0)
        .slice(-2000);
    },
    fallback: () => []
  });
}

/**
 * KRONOS FORECAST — the projected next candles for the token terminal.
 *
 * Same honesty rule as getOhlc: NO offline fallback and no direct-upstream
 * twin. A projection is a model's opinion about the future; there is no
 * public endpoint that can substitute for it, and a fabricated one would be
 * worse than none. Failure THROWS — the chart shows «پیش‌بینی در دسترس
 * نیست» and draws nothing.
 *
 * The browser posts the candles it is already drawing, so the projection is
 * anchored to exactly the bars on screen. The response carries `provider`
 * (`kronos` | `baseline`) and the model name; the UI must display whichever
 * one came back, because the baseline is NOT the model and says so.
 *
 * Long timeout on purpose: the worker runs an autoregressive model on CPU
 * (seconds per forecast, cached server-side per new bar).
 */
export async function postTokenForecast(candles, { predLen, timeout = 35000, signal, refresh = false } = {}) {
  const ctrl = new AbortController();
  let timedOut = false;
  const cancel = () => ctrl.abort();
  if (signal?.aborted) ctrl.abort();
  else signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, timeout);
  try {
    const res = await fetch(`${apiBase()}/forecast`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify({ candles, predLen, refresh })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      const error = new Error(data?.error || `HTTP_${res.status}`);
      error.status = res.status;
      throw error;
    }
    if (!['kronos', 'baseline'].includes(data.provider)) throw new Error('INVALID_FORECAST_PROVIDER');
    if (!Array.isArray(data.candles) || !data.candles.length || data.candles.length > 120) throw new Error('INVALID_FORECAST');
    const anchor = candles[candles.length - 1]?.t;
    let previous = anchor;
    const rows = data.candles.map((row) => {
      const { t, o, h, l, c } = row || {};
      if (![t, o, h, l, c].every(Number.isFinite) || t <= previous || Math.min(o, h, l, c) <= 0 || h < Math.max(o, c) || l > Math.min(o, c)) {
        throw new Error('INVALID_FORECAST_CANDLE');
      }
      previous = t;
      return { t, o, h, l, c, v: Number.isFinite(row.v) && row.v >= 0 ? row.v : 0 };
    });
    if (!Number.isFinite(anchor) || !Number.isFinite(data.intervalMs) || data.intervalMs <= 0 || rows.some((row, i) => row.t !== anchor + data.intervalMs * (i + 1))) {
      throw new Error('INVALID_FORECAST_TIME');
    }
    return { ...data, candles: rows, anchorTime: anchor, predLen: rows.length };
  } catch (error) {
    if (timedOut) throw new Error('FORECAST_TIMEOUT');
    if (signal?.aborted) throw new Error('FORECAST_ABORTED');
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

export function getChart(id, days = 1, vs = 'usd') {
  return resilient(`chart:${id}:${days}:${vs}`, {
    ttl: 60000,
    backend: async () => {
      const { data, stale } = await fetchJson(`${apiBase()}/chart/${id}?days=${days}&vs=${vs}`, { withMeta: true });
      return Array.isArray(data) ? data.map((row) => Array.isArray(row)
        ? { t: row[0], p: row[1], dataProvenance: stale ? 'stale' : 'live' }
        : { ...row, dataProvenance: stale ? 'stale' : row?.dataProvenance || 'live' }) : data;
    },
    direct: async () => {
      const raw = await fetchJson(`${PUBLIC_CG}/coins/${id}/market_chart?vs_currency=${vs}&days=${days}`);
      return (raw.prices || []).map(([t, p]) => ({ t, p }));
    },
    fallback: () => offlineChart(id, days).map((row) => ({ ...row, offline: true }))
  });
}

/** GeckoTerminal — hottest DEX pools on a given network. */
export function getDexPools(network = 'bsc') {
  return resilient(`dex:${network}`, {
    ttl: 60000,
    backend: () => fetchJson(`${apiBase()}/dex/${network}`),
    direct: async () => {
      const raw = await fetchJson(`https://api.geckoterminal.com/api/v2/networks/${network}/trending_pools`);
      return (raw.data || []).slice(0, 12).map(normalizePool);
    },
    fallback: () => []
  });
}

export function normalizePool(p = {}) {
  const a = p.attributes || {};
  return {
    id: p.id,
    name: a.name,
    price: Number(a.base_token_price_usd) || 0,
    change24h: Number(a.price_change_percentage?.h24) || 0,
    volume24h: Number(a.volume_usd?.h24) || 0,
    liquidity: Number(a.reserve_in_usd) || 0,
    dex: p.relationships?.dex?.data?.id || '—'
  };
}

/** Simple spot price for a handful of symbols — used by the trade screen. */
export async function getSimplePrices(ids = []) {
  if (!ids.length) return {};
  const key = `simple:${ids.join(',')}`;
  return resilient(key, {
    ttl: 20000,
    backend: () => fetchJson(`${apiBase()}/prices?ids=${ids.join(',')}`),
    direct: () => fetchJson(`${PUBLIC_CG}/simple/price?ids=${ids.join(',')}&vs_currencies=usd&include_24hr_change=true`),
    fallback: () =>
      Object.fromEntries(
        offlineMarkets(60)
          .filter((c) => ids.includes(c.id))
          .map((c) => [c.id, { usd: c.price, usd_24h_change: c.change24h }])
      )
  });
}
