import { readSimplePriceSnapshot, normalizePriceIds } from './simplePriceSource.js';
/**
 * Upstream market-data providers.
 *
 * Keys live here (server-side, from env) and are never shipped to the browser.
 * Every provider has a timeout and normalises into the shape `src/lib/api.js`
 * expects, so the client doesn't care which source answered.
 */

import { fetchCoinLoreTickers, COINLORE_BASE, COINLORE_MAX_PAGE_SIZE } from '../src/lib/coinLore.js';
import { hydrateCoinRows, mergeVisuals, rememberVisuals } from '../src/lib/marketVisuals.js';
import { attachVenueSparklines } from '../src/lib/venueSparklines.js';
import { attachIndexLogos } from '../src/lib/coinLogoIndex.js';
import { MARKET_CATEGORIES, isBinanceRiskSector, sectorFromRows } from '../src/lib/marketSectors.js';
import { createBinanceRiskSource } from './binanceRiskCategories.js';
import { contractQuery } from '../src/lib/marketSearch.js';
import { getIndex } from './coinIndex.js';
import { getCached } from './cache.js';

const CG_BASE = process.env.COINGECKO_BASE || 'https://api.coingecko.com/api/v3';
const CG_PRO_BASE = 'https://pro-api.coingecko.com/api/v3';
const GT_BASE = 'https://api.geckoterminal.com/api/v2';

const CG_KEY = process.env.COINGECKO_API_KEY || '';
const CG_IS_PRO = process.env.COINGECKO_PLAN === 'pro';

const TIMEOUT_MS = Number(process.env.UPSTREAM_TIMEOUT_MS || 12000);

/*
 * RETRY POLICY — what is transient and what is not.
 *
 * 429 and 5xx are the two answers worth asking again: a rate-limit window on
 * CoinGecko's free tier lasts seconds, and upstream 502s clear on their own.
 * A 403 is NOT transient — it is an IP/plan block that the same request will
 * receive again, and burning seconds of mobile attention to rediscover it
 * delays the live CoinLore backup that exists for exactly this case. Timeouts
 * are also not retried: the attempt already spent its whole budget.
 */
const RETRY_ATTEMPTS = Number(process.env.UPSTREAM_RETRY_ATTEMPTS || 3);
const RETRY_BASE_MS = 700;
const RETRY_MAX_WAIT_MS = 4000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function isTransient(err) {
  const s = err?.status;
  return s === 429 || (Number.isFinite(s) && s >= 500) || (s == null && err?.name !== 'AbortError');
}

function retryWaitMs(err, attempt) {
  /* Honour Retry-After when the upstream states one; otherwise back off with
     jitter so parallel routes don't retry in lockstep. */
  const stated = Number(err?.retryAfterMs);
  const backoff = RETRY_BASE_MS * 2 ** attempt;
  const wait = Number.isFinite(stated) && stated > 0 ? stated : backoff;
  return Math.min(RETRY_MAX_WAIT_MS, wait) * (0.75 + Math.random() * 0.5);
}

async function reqOnce(url, { headers, timeout }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { accept: 'application/json', 'user-agent': 'fbt-swap-app/1.0', ...headers }
    });
    if (!res.ok) {
      // Never echo upstream URLs (query keys) or arbitrary error bodies.
      try { void res.body?.cancel?.().catch(() => {}); } catch { /* best effort */ }
      const err = new Error(`Upstream ${res.status}`);
      err.status = res.status;
      const retryAfter = Number(res.headers.get('retry-after'));
      if (Number.isFinite(retryAfter) && retryAfter > 0) err.retryAfterMs = retryAfter * 1000;
      throw err;
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function req(url, { headers = {}, timeout = TIMEOUT_MS, retry = false } = {}) {
  const attempts = retry ? Math.max(1, RETRY_ATTEMPTS) : 1;
  let lastErr = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (attempt > 0) await sleep(retryWaitMs(lastErr, attempt - 1));
    try {
      return await reqOnce(url, { headers, timeout });
    } catch (err) {
      lastErr = err;
      if (!isTransient(err)) break;
    }
  }
  throw lastErr;
}

/**
 * CoinGecko reads are the PRIMARY rail and get the retry budget; the CoinLore
 * backup and third-party feeds stay single-shot so the fallback chain cannot
 * multiply its latency.
 */
const cgReq = (url, opts = {}) => req(url, { ...opts, retry: true });

function cgUrl(path, params = {}) {
  const base = CG_IS_PRO ? CG_PRO_BASE : CG_BASE;
  const qs = new URLSearchParams(params);
  if (CG_KEY) qs.set(CG_IS_PRO ? 'x_cg_pro_api_key' : 'x_cg_demo_api_key', CG_KEY);
  return `${base}${path}?${qs.toString()}`;
}

/* ------------------------------- normalisers ------------------------------ */

export function normalizeCoin(c) {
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
     * The 24h CHANGE OF MARKET CAPITALISATION, in the quote currency — the one
     * field the feed gives us that measures capital being added to (or pulled
     * out of) an asset instead of its price moving. The News → هوشمندی tab
     * ranks «جذب سرمایه ۲۴ ساعته» by it. Null when the upstream did not report
     * it (the CoinLore backup does not), so a card can say «unread» instead of
     * treating an absent number as zero flow.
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
    sparkline: c.sparkline_in_7d?.price ?? []
  };
}

/**
 * ─── THE MARKET PAYLOAD WAS MOSTLY SPARKLINE ────────────────────────────────
 * Reported, twice: «هنوز سرعت سایت و سرعت لود پایینه».
 *
 * CoinGecko's `sparkline_in_7d.price` is 168 hourly floats per coin, and it is
 * sent for every row: at 250 rows that is ~42,000 numbers, roughly 700 kB of
 * JSON for one screen — on top of the two upstream calls needed to build it.
 * The list draws 40 of those points (`CoinRow` slices `-40`), the ticker draws
 * none, and the global-trend chart buckets them down to 84. So ~75% of the
 * bytes crossing the user's connection were points no component could reach.
 *
 * `compactMarketRows` thins each series to at most 48 points, stepped from the
 * END so "now" is always the real last observation, and records the step it
 * used. Nothing is interpolated, averaged or invented; the shape of the week is
 * the same shape at a lower sample rate, which is what a 44px-wide sparkline
 * can express anyway.
 *
 * The step is carried in `sparklineStepHours` so the ONE consumer that reasons
 * about time — lib/globalTrend.js, which rebuilds a market-cap series from
 * these arrays — computes its window from the real spacing instead of assuming
 * one point per hour. A chart that claims seven days from two days of data is
 * worse than a shorter chart.
 *
 * Rows that are already short (CoinLore quotes carry no sparkline at all) pass
 * through untouched, so the function is a no-op on the backup feed.
 */
export function compactMarketRows(rows, { maxPoints = 48 } = {}) {
  if (!Array.isArray(rows)) return rows;
  const cap = Math.max(2, Number(maxPoints) || 48);
  return rows.map((row) => {
    const spark = Array.isArray(row?.sparkline) ? row.sparkline : null;
    if (!spark || spark.length <= cap + 2) return row;
    const step = Math.max(2, Math.ceil(spark.length / cap));
    const out = [];
    /* Walked backwards from the newest point, then reversed: the LAST sample
       of the series is the price on screen, and dropping it would make the
       sparkline disagree with the row's own price. */
    for (let i = spark.length - 1; i >= 0; i -= step) out.push(spark[i]);
    out.reverse();
    return { ...row, sparkline: out, sparklineStepHours: step };
  });
}

function normalizeGlobalLore(g = {}) {
  return {
    coins: Number(g.coins_count) || 0,
    markets: Number(g.active_markets) || 0,
    mcap: Number(g.total_mcap) || 0,
    volume: Number(g.total_volume) || 0,
    btcDominance: Number(g.btc_d) || 0,
    ethDominance: Number(g.eth_d) || 0,
    mcapChange: Number(g.mcap_change) || 0,
    volumeChange: Number(g.volume_change) || 0,
    avgChange: Number(g.avg_change_percent) || 0,
    source: 'coinlore'
  };
}

/**
 * ─── «میانگین تغییر» همیشه صفر بود ─────────────────────────────────────────
 *
 * CoinGecko's `/global` payload is a market CAPITALISATION aggregate: it says
 * how much the whole market is worth and how that total moved, and it carries
 * NO average move across assets. `normalizeGlobalCg` therefore hard-coded
 * `avgChange: 0`, and the market page's «میانگین تغییر» tile — which reads
 * `global.avgChange` — printed `0.00%` on every load, on every device, forever.
 * A zero is not a neutral placeholder on a trading screen: it is a measurement,
 * and this one was invented.
 *
 * The honest number already exists on the device that asked: the markets list
 * this same server builds from CoinGecko's own `/coins/markets`. It is cached
 * under `markets:<vs>:1:<perPage>` (see app.js), so the average can be derived
 * from ALREADY-FETCHED rows with no extra upstream request — the two screens
 * then quote the same average instead of one real number and one zero.
 *
 * Returns `null` (not 0) when no sufficiently large cached page exists yet, so
 * the client can fall back to the rows it holds on screen. An unknown average
 * must never be displayed as "the market moved 0%".
 */
function averageChangeFromCachedMarkets() {
  for (const perPage of [500, 250, 100]) {
    const hit = getCached(`markets:usd:1:${perPage}`);
    const rows = Array.isArray(hit?.value) ? hit.value : null;
    if (!rows || rows.length < 20) continue;
    const moves = rows.map((row) => Number(row?.change24h)).filter((n) => Number.isFinite(n));
    /* A page with a handful of priced rows is not a market average. */
    if (moves.length < 20) continue;
    const mean = moves.reduce((sum, n) => sum + n, 0) / moves.length;
    return Math.round(mean * 100) / 100;
  }
  return null;
}

function normalizeGlobalCg(raw = {}) {
  const d = raw.data ?? {};
  return {
    coins: d.active_cryptocurrencies ?? 0,
    markets: d.markets ?? 0,
    mcap: d.total_market_cap?.usd ?? 0,
    volume: d.total_volume?.usd ?? 0,
    btcDominance: d.market_cap_percentage?.btc ?? 0,
    ethDominance: d.market_cap_percentage?.eth ?? 0,
    mcapChange: d.market_cap_change_percentage_24h_usd ?? 0,
    volumeChange: 0,
    /* Filled by fetchGlobal() from the cached markets page — see above. */
    avgChange: null,
    source: 'coingecko'
  };
}

/* -------------------------------- endpoints ------------------------------- */

/** CoinGecko primary (richer fields with API key), CoinLore as the fallback. */
export async function fetchGlobal() {
  try {
    const raw = await cgReq(cgUrl('/global'));
    const global = normalizeGlobalCg(raw);
    /* The average 24h move is not in this payload; take it from the markets
       page this server has already built and cached (see the helper's note). */
    global.avgChange = averageChangeFromCachedMarkets();
    return global;
  } catch {
    const raw = await req(`${COINLORE_BASE}/global/`);
    return normalizeGlobalLore(Array.isArray(raw) ? raw[0] : raw);
  }
}

/*
 * The paging itself lives in the shared adapter (src/lib/coinLore.js) so the
 * server and the browser fallback cannot page differently: CoinLore answers
 * 100 tickers per request, the market screen asks for 250, and the difference
 * used to be a page that arrived a hundred rows short.
 */
async function fetchCoinLoreMarkets({ page = 1, perPage = 50, fast = false } = {}) {
  return fetchCoinLoreTickers({
    fetchJson: (url) => req(url, fast ? { timeout: 3500 } : {}),
    parallel: fast,
    base: COINLORE_BASE,
    page,
    perPage,
    maxPages: 3
  });
}

/**
 * CoinGecko is the primary feed; CoinLore is an independent live backup for
 * USD markets. This is deliberately server-side so one upstream 403/429 does
 * not send every browser to a fake snapshot or fan out across user IPs.
 * CoinLore allows up to 100 tickers per request, so the fallback keeps that
 * cap even when the market screen asks for 250 rows.
 *
 * The backup rows are visually enriched before they leave this layer — logos
 * and sparklines restored from CoinGecko's unthrottled endpoints or from the
 * last healthy CoinGecko read — so a throttle window no longer strips the
 * market screen of artwork and charts. Numbers stay exactly what CoinLore
 * said; only the two visual fields are ever filled in.
 */
/**
 * ─── EVERY ROW, NOT THE FIRST SIX ───────────────────────────────────────────
 *   «در صفحه بازار فقط ۶ توکن اول لوگو و نمودار دارن»
 *
 * The fallback rows are live tickers and nothing else, so their artwork and
 * their 7-day line have to come from somewhere after the fact. Doing that per
 * coin against CoinGecko is what produced the "first six" screen: one chart
 * and one logo lookup per row, on a tier that answers a few dozen calls a
 * minute, with a per-call budget that only ever covered the top of the list.
 *
 * Three sources, cheapest first, all of them real and all of them labelled:
 *
 *   1. ARTWORK IN BULK — one keyless coin-list request carries thousands of
 *      tickers with their image URLs, so every row that can be verified by
 *      ticker AND name gets a face for the cost of one call. (lib/coinLogoIndex.js)
 *   2. THE 7-DAY LINE FROM A VENUE — one kline call per pair covers a row's
 *      whole week, and venues allow hundreds of those a minute, so the WHOLE
 *      page fills in one pass instead of trickling in six rows at a time.
 *      (lib/venueSparklines.js)
 *   3. COINGECKO FOR THE REST — coins no venue lists, and the exact-id logo
 *      check as a backstop. Budgeted, memory-first, so each poll advances
 *      until nothing is missing.
 *
 * Every step is fail-silent: a source that is unreachable, blocked or just
 * wrong about a ticker leaves the rows exactly as honest as they arrived, and
 * the price the user sees is never touched by any of it.
 *
 * The whole pass is deadline-bounded, and so is every stage inside it: this
 * runs in a request a phone is waiting on, so "try everything" has to still
 * mean "and then answer". Each stage's cap is clamped to whatever time is
 * left of the pass, so a slow first source cannot starve the ones behind it
 * — nor hold the response open behind a fetch nobody asked for. Whatever the
 * deadline cuts off is simply not known yet: the next poll picks it up, from
 * the top of the list, until the page is covered.
 */
async function fillFallbackVisuals(rows, vs = 'usd', { deadlineMs = 6000 } = {}) {
  const started = Date.now();
  const left = () => Math.max(0, deadlineMs - (Date.now() - started));
  const stage = (cap) => Math.max(200, Math.min(cap, left()));
  const fetchJson = (url, { timeoutMs } = {}) => req(url, { timeout: timeoutMs || 5000 });

  let out = rows;

  /* 1 — bulk artwork. One request, remembered for a day. */
  if (left() > 400) {
    try {
      out = await attachIndexLogos(out, { fetchJson, timeoutMs: stage(4000) });
    } catch {
      /* no artwork from here; the per-coin logo lookup below still can */
    }
  }

  /* 2 — the venue's own 7-day line for every pair it trades. */
  if (left() > 400) {
    try {
      const budget = stage(3500);
      out = await attachVenueSparklines(out, { fetchJson, vs, timeoutMs: budget, deadlineMs: budget });
    } catch {
      /* the per-coin charts below remain the source of last resort */
    }
  }

  /* 3 — CoinGecko, for whatever the two bulk sources could not answer. */
  if (left() > 300) {
    out = await hydrateCoinRows(out, { fetchJson, cgBase: CG_BASE, vs, deadlineMs: stage(2000) });
  }

  /*
   * Memory last, and unconditionally. Whatever earlier polls fetched — and
   * whatever the two bulk passes above could only partly finish — belongs on
   * these rows too, and merging it costs nothing. Without this the deadline
   * could cut the pass short and hand back a page that DROPPED visuals it
   * already had.
   */
  return out.map(mergeVisuals);
}

/** Bounded, read-only project metadata. No market quote is served here. */
export async function fetchTokenProfile(id) {
  if (!/^[a-z0-9][a-z0-9-]{0,99}$/i.test(String(id || ''))) throw new Error('INVALID_COIN_ID');
  try {
    const raw = await req(cgUrl(`/coins/${encodeURIComponent(id)}`, {
      localization: 'true', tickers: 'false', market_data: 'false',
      community_data: 'false', developer_data: 'false'
    }), { timeout: 4000, retry: false });
    if (raw?.id !== id) throw new Error('PROFILE_UNAVAILABLE');
    const descriptions = Object.fromEntries(Object.entries(raw.description || {})
      .filter(([key, value]) => /^[a-z-]{2,12}$/i.test(key) && typeof value === 'string')
      .slice(0, 32).map(([key, value]) => [key, value.slice(0, 30000)]));
    return { id: raw.id, description: descriptions,
      links: { homepage: Array.isArray(raw.links?.homepage) ? raw.links.homepage.filter((x) => typeof x === 'string').slice(0, 5) : [], whitepaper: typeof raw.links?.whitepaper === 'string' ? raw.links.whitepaper : null },
      categories: Array.isArray(raw.categories) ? raw.categories.filter((x) => typeof x === 'string').slice(0, 8) : [],
      genesis_date: typeof raw.genesis_date === 'string' ? raw.genesis_date : null,
      platforms: raw.platforms && typeof raw.platforms === 'object' && !Array.isArray(raw.platforms) ? Object.fromEntries(Object.entries(raw.platforms).slice(0, 50)) : {} };
  } catch {
    // Upstream URLs may contain an API key; never echo them to the browser.
    throw new Error('PROFILE_UNAVAILABLE');
  }
}

export async function fetchMarkets({ page = 1, perPage = 50, vs = 'usd' } = {}) {
  const currency = String(vs || 'usd').toLowerCase();
  try {
    const raw = await cgReq(
      cgUrl('/coins/markets', {
        vs_currency: currency,
        order: 'market_cap_desc',
        per_page: String(Math.min(250, perPage)),
        page: String(page),
        sparkline: 'true',
        price_change_percentage: '1h,24h,7d'
      }), { timeout: 3500 }
    );
    if (!Array.isArray(raw)) throw new Error('CoinGecko returned an invalid market response');
    if (raw.length) {
      const rows = raw.map((coin) => ({ ...normalizeCoin(coin), marketProvider: 'coingecko' }));
      rememberVisuals(rows);
      return rows;
    }
    /* An empty USD market page can also be a provider-side block page. */
    if (currency !== 'usd') return [];
  } catch (coinGeckoError) {
    /*
     * CoinLore quotes USD only. Do not relabel its dollar values as another
     * currency if a legacy client asks for EUR/IRT/etc.
     */
    if (currency !== 'usd') throw coinGeckoError;
  }

  try {
    const rows = await fetchCoinLoreMarkets({ page, perPage, fast: true });
    return await fillFallbackVisuals(rows, currency, { deadlineMs: 1000 });
  } catch {
    /* Do not leak a provider URL (or its API key query parameter) in an error
       payload. The client can still use its own direct-provider/offline chain. */
    throw new Error('MARKET_DATA_UNAVAILABLE: CoinGecko and CoinLore returned no usable market data');
  }
}

/** USD price and 24h move from a /search/trending item, or nulls when absent. */
export function trendingUsdQuote(item) {
  const data = item?.data ?? {};
  const price = Number(data.price);
  const change = Number(data.price_change_percentage_24h?.usd);
  return {
    price: Number.isFinite(price) && price > 0 ? price : null,
    change24h: data.price_change_percentage_24h?.usd != null && Number.isFinite(change) ? change : null
  };
}

export async function fetchTrending() {
  const raw = await cgReq(cgUrl('/search/trending'));
  return (raw.coins || []).slice(0, 10).map(({ item }) => ({
    id: item.id,
    symbol: (item.symbol || '').toUpperCase(),
    name: item.name,
    image: item.small,
    rank: item.market_cap_rank,
    score: item.score,
    /* The feed's own USD quote, when it carries one. Null is kept as null: a
       missing move must never be rendered as a measured 0%. */
    ...trendingUsdQuote(item)
  }));
}

export async function fetchChart(id, days = 1, vs = 'usd') {
  const raw = await cgReq(cgUrl(`/coins/${encodeURIComponent(id)}/market_chart`, { vs_currency: vs, days: String(days) }));
  return (raw.prices || []).map(([t, p]) => ({ t, p }));
}

/**
 * VOLUME, for the chart's volume pane — WITHOUT inventing per-candle volume.
 *
 * ─── THE TRAP THIS AVOIDS ───────────────────────────────────────────────────
 * `/coins/{id}/ohlc` (the candle feed) has NO volume column. The obvious fix
 * is to fetch `/market_chart`'s `total_volumes` and sum each sample into its
 * candle — and it would be wrong twice: `total_volumes` is a ROLLING 24-hour
 * figure at each timestamp, so summing multiplies the real number by the
 * number of samples in the bucket, and dividing it by them would invent a
 * per-candle volume nobody measured.
 *
 * So the series is returned as what it is: the 24-hour volume reading at that
 * moment. The client plots it against the candle timestamps and labels the
 * pane "24h volume". Anyone reading it gets the number the provider actually
 * published; nobody gets a bar height that was manufactured to fill the pane.
 *
 * Returns `[{ t, v }]` in USD. An empty array is a real answer (the feed had
 * nothing) and the client hides the pane rather than drawing zeros.
 */
export async function fetchVolumeSeries(id, days = 30, vs = 'usd') {
  const raw = await cgReq(cgUrl(`/coins/${encodeURIComponent(id)}/market_chart`, { vs_currency: vs, days: String(days) }));
  const rows = Array.isArray(raw?.total_volumes) ? raw.total_volumes : [];
  return rows
    .map(([t, v]) => ({ t: Number(t), v: Number(v) }))
    .filter((d) => Number.isFinite(d.t) && Number.isFinite(d.v) && d.v >= 0)
    /* A year of five-minute samples is 100k points; the chart cannot use more
       than a few hundred and the payload should not be that size either. */
    .slice(-2000);
}

/**
 * Convert a provider's real price observations into one close per UTC day.
 * This is deliberately a close series, not synthetic OHLC: `market_chart`
 * does not report a daily high or low. Backtests and indicators that consume
 * closes can use it when CoinGecko's dedicated OHLC endpoint is unavailable.
 */
export function dailyCloseBarsFromChart(raw) {
  const prices = Array.isArray(raw?.prices) ? raw.prices : [];
  const sorted = prices
    .map((row) => ({ t: Number(row?.[0]), p: Number(row?.[1]) }))
    .filter((row) => Number.isFinite(row.t) && Number.isFinite(new Date(row.t).getTime()) && Number.isFinite(row.p) && row.p > 0)
    .sort((a, b) => a.t - b.t);
  const lastByDay = new Map();
  for (const row of sorted) {
    const day = new Date(row.t).toISOString().slice(0, 10);
    lastByDay.set(day, row.p);
  }
  return [...lastByDay.entries()].map(([day, c]) => ({ t: Date.parse(`${day}T00:00:00.000Z`), c }));
}

/** A one-shot close-history fallback for consumers that need closes only. */
export async function fetchDailyCloses(id, days = 365, vs = 'usd', { timeoutMs = 9_000 } = {}) {
  const boundedDays = Math.max(1, Math.min(365, Number(days) || 365));
  const url = cgUrl(`/coins/${encodeURIComponent(id)}/market_chart`, { vs_currency: vs, days: String(boundedDays) });
  const raw = await req(url, { timeout: Math.max(250, Number(timeoutMs) || 9_000), retry: false });
  return dailyCloseBarsFromChart(raw);
}

/** For factor validation, timestamp a daily closing observation at the
 * following UTC midnight (never at the START of the day whose last price we
 * sampled). Drop today's incomplete bucket entirely. This sacrifices up to a
 * day of freshness instead of making future intraday prices look historical. */
export function completedScenarioDays(bars, now = Date.now()) {
  const today = Math.floor(now / 86_400_000) * 86_400_000;
  return (Array.isArray(bars) ? bars : [])
    .filter((b) => Number.isFinite(b?.t) && Number.isFinite(b?.c) && b.c > 0
      && b.t + 86_400_000 <= today)
    .map((b) => ({ t: b.t + 86_400_000, c: b.c }));
}
export async function fetchScenarioDailyCloses(id, { now = Date.now() } = {}) {
  return completedScenarioDays(await fetchDailyCloses(id, 365), now);
}

/**
 * OHLC CANDLES.
 *
 * ─── WHY THIS IS A SEPARATE CALL FROM fetchChart ────────────────────────────
 * `/market_chart` returns CLOSING prices only — a single number per point.
 * That is all a line chart needs and it is why the coin page has only ever
 * had a line.
 *
 * A candle needs four numbers per bar (open, high, low, close), and the high
 * and the low are the two the line literally cannot show: a day that opened
 * at 100, spiked to 130, and closed back at 101 is a flat line and a very
 * loud candle. That intraday range is most of what a trader reads a chart
 * for, so it cannot be derived — it has to be fetched.
 *
 * `/coins/{id}/ohlc` is free, keyless, and returns exactly that.
 *
 * ─── CoinGecko PICKS THE CANDLE WIDTH, WE DO NOT ────────────────────────────
 * The granularity is decided by `days` and is not a parameter: 1-2 days gives
 * 30-minute candles, 3-30 days gives 4-hourly, beyond that daily. Worth
 * stating because a caller asking for 90 days and expecting hourly bars would
 * get four-day-old-looking data and assume the feed was broken.
 */
export async function fetchOhlc(id, days = 30, vs = 'usd', { timeoutMs = TIMEOUT_MS, retry = true } = {}) {
  const raw = await req(cgUrl(`/coins/${encodeURIComponent(id)}/ohlc`, { vs_currency: vs, days: String(days) }), {
    timeout: Math.max(250, Number(timeoutMs) || TIMEOUT_MS),
    retry: retry === true
  });
  if (!Array.isArray(raw)) return [];
  return raw
    .map(([t, o, h, l, c]) => ({ t, o, h, l, c }))
    /*
     * Drop malformed bars rather than rendering them. A candle with a high
     * below its low draws inverted and looks like a rendering bug; silently
     * omitting one bad bar from 180 is invisible and honest.
     */
    .filter((d) => [d.t, d.o, d.h, d.l, d.c].every(Number.isFinite) && d.h >= d.l);
}

export async function fetchSimplePriceSnapshot(ids = [], vs = 'usd', { timeoutMs = TIMEOUT_MS, retry = false, signal = null } = {}) {
  ids = normalizePriceIds(ids); vs = String(vs).toLowerCase();
  return readSimplePriceSnapshot({ ids, vs, timeoutMs, retry, signal,
    primaryUrl: cgUrl('/simple/price', { ids: (Array.isArray(ids) ? ids : []).join(','), vs_currencies: vs,
      include_24hr_change: 'true', include_last_updated_at: 'true' }) });
}

/** Legacy callers retain the exact ID -> quote map; AI can also consume the
 * snapshot's actual provider, missing IDs and observation timestamp. */
export async function fetchSimplePrices(ids = [], vs = 'usd', options = {}) {
  return (await fetchSimplePriceSnapshot(ids, vs, options)).prices;
}

/** One batched seven-day history read for contract-resolved stock-token ids.
 * Unlike fetchMarkets, this does NOT substitute another provider's coins by
 * ticker, synthesize history, or read the company's underlying share. Keep the
 * response raw so stockCharts can verify each id before attaching a series to
 * a contract. A failed optional chart read should not hold up the price rail
 * through the general market feed's retry budget. */
export async function fetchStockSparklines(ids = []) {
  if (!ids.length) return [];
  return req(cgUrl('/coins/markets', {
    vs_currency: 'usd',
    ids: ids.join(','),
    sparkline: 'true',
    per_page: String(ids.length)
  }), { timeout: 8_000 });
}

/** GeckoTerminal trending DEX pools (no key required). */
export async function fetchDexPools(network = 'bsc') {
  const raw = await req(`${GT_BASE}/networks/${encodeURIComponent(network)}/trending_pools`);
  return (raw.data || []).slice(0, 12).map((p) => {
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
  });
}

/**
 * One coin, in the SAME shape as a `/markets` row.
 *
 * The client's coin screen renders market rows, so returning a different shape
 * here meant the detail page silently lost 1h/7d change, high/low and the
 * sparkline. We try `/coins/markets?ids=` first for exactly that reason and
 * only fall back to the heavier detail endpoint for ids it does not cover.
 */
export async function fetchCoinDetail(id, vs = 'usd', options = {}) {
  const boundedTimeout = Math.max(250, Number(options.timeoutMs) || TIMEOUT_MS);
  const noRetry = options.retry === false;
  const deadlineAt = Date.now() + boundedTimeout;
  const read = (url) => {
    if (!noRetry) return cgReq(url);
    const remaining = deadlineAt - Date.now();
    if (remaining < 250) throw new Error('Coin detail read deadline exceeded');
    return req(url, { timeout: remaining, retry: false });
  };
  let coinGeckoError = null;
  try {
    const rows = await read(
      cgUrl('/coins/markets', {
        vs_currency: vs,
        ids: id,
        sparkline: 'true',
        price_change_percentage: '1h,24h,7d'
      })
    );
    if (Array.isArray(rows) && rows[0]) {
      const coin = { ...normalizeCoin(rows[0]), marketProvider: 'coingecko' };
      rememberVisuals([coin]);
      return coin;
    }
  } catch (err) {
    coinGeckoError = err;
  }

  try {
    const raw = await read(
      cgUrl(`/coins/${encodeURIComponent(id)}`, {
        localization: 'false',
        tickers: 'false',
        market_data: 'true',
        community_data: 'false',
        developer_data: 'false'
      })
    );
    const md = raw.market_data || {};
    const coin = {
      id: raw.id,
      symbol: (raw.symbol || '').toUpperCase(),
      name: raw.name,
      image: raw.image?.large ?? raw.image?.small,
      description: raw.description?.en?.slice(0, 700) || '',
      homepage: raw.links?.homepage?.[0] || null,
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
      atl: md.atl?.[vs] ?? 0,
      athChange: md.ath_change_percentage?.[vs] ?? 0,
      supply: md.circulating_supply ?? 0,
      lastUpdated: md.last_updated ?? raw.last_updated ?? null,
      sparkline: md.sparkline_7d?.price ?? [],
      marketProvider: 'coingecko'
    };
    rememberVisuals([coin]);
    return coin;
  } catch (err) {
    coinGeckoError = err;
  }

  if (String(vs || 'usd').toLowerCase() !== 'usd' || options.allowCoinLoreFallback === false) throw coinGeckoError;

  /* CoinLore cannot look up a slug directly. Scan the same 250 live rows
     the home page shows, not only its first 100. */
  try {
    const rows = await fetchCoinLoreMarkets({ page: 1, perPage: 250 });
    let coin = rows.find((row) => row.id === id);
    if (!coin && rows.length === 250) {
      const next = await fetchCoinLoreMarkets({ page: 2, perPage: 250 });
      coin = next.find((row) => row.id === id);
    }
    if (coin) {
      /* Same visual enrichment as the market list: the detail page's header
         artwork and its 7d sparkline come from CoinGecko's unthrottled
         endpoints (or the last healthy read), while every number on screen
         stays the live CoinLore quote. */
      const [enriched] = await fillFallbackVisuals([{ ...coin, description: '', homepage: null }]);
      return enriched;
    }
  } catch {
    /* Return one safe failure below; never serve a CoinGecko API key in it. */
  }
  throw new Error('COIN_DETAIL_UNAVAILABLE: CoinGecko and CoinLore did not return this coin');
}

/** Universe-wide coin search by name, ticker, or exact contract address. */
export async function fetchSearch(query, { timeoutMs = TIMEOUT_MS, retry = true, vs = 'usd' } = {}) {
  const q = String(query || '').trim();
  const contract = contractQuery(q);
  if (contract) return fetchContractSearch(contract, vs, timeoutMs);
  const raw = await req(cgUrl('/search', { query: q }), {
    timeout: Math.max(250, Number(timeoutMs) || TIMEOUT_MS),
    retry: retry === true
  });
  const rows = (raw.coins || []).slice(0, 25).map((c) => ({
    id: c.id,
    symbol: (c.symbol || '').toUpperCase(),
    name: c.name,
    image: c.thumb || c.large,
    rank: c.market_cap_rank ?? 0
  }));
  return enrichSearchRows(rows, vs, timeoutMs);
}

/** One batched quote read gives autocomplete rows a real price, never a guess. */
async function enrichSearchRows(rows, vs, timeoutMs) {
  const ids = rows.slice(0, 8).map((row) => row.id).filter(Boolean);
  if (!ids.length) return rows;
  try {
    const markets = await req(cgUrl('/coins/markets', {
      vs_currency: vs,
      ids: ids.join(','),
      per_page: String(ids.length),
      sparkline: 'false'
    }), { timeout: Math.max(250, Number(timeoutMs) || TIMEOUT_MS) });
    const byId = new Map((Array.isArray(markets) ? markets : []).map((row) => [row.id, normalizeCoin(row)]));
    return rows.map((row) => {
      const quote = byId.get(row.id);
      return quote ? { ...row, ...quote } : row;
    });
  } catch {
    return rows;
  }
}

/**
 * Exact contract lookup. EVM addresses are resolved through the same six-hour
 * id index the swap/order surfaces use, so a token is never matched by ticker.
 * Solana mints use CoinGecko's contract endpoint directly.
 */
async function fetchContractSearch(contract, vs, timeoutMs) {
  const timeout = Math.max(250, Number(timeoutMs) || TIMEOUT_MS);
  if (contract.kind === 'solana') {
    const raw = await req(cgUrl(`/coins/solana/contract/${encodeURIComponent(contract.address)}`), { timeout });
    const md = raw.market_data || {};
    return [{
      id: raw.id,
      symbol: (raw.symbol || '').toUpperCase(),
      name: raw.name,
      image: raw.image?.large ?? raw.image?.small,
      rank: raw.market_cap_rank ?? 0,
      price: md.current_price?.[vs] ?? null,
      change24h: md.price_change_percentage_24h ?? null
    }].filter((row) => row.id);
  }
  let index;
  try {
    index = await getIndex();
  } catch {
    return [];
  }
  const ids = [];
  for (const chain of index.byChain.values()) {
    const id = chain.get(contract.address);
    if (id && !ids.includes(id)) ids.push(id);
  }
  if (!ids.length) return [];
  const markets = await req(cgUrl('/coins/markets', {
    vs_currency: vs,
    ids: ids.slice(0, 8).join(','),
    per_page: String(Math.min(8, ids.length)),
    sparkline: 'false'
  }), { timeout });
  return (Array.isArray(markets) ? markets : []).map(normalizeCoin);
}


/** Reuse one backup ticker read across sector tabs on an instance. */
const sectorBackups = new Map();
async function backupSectorRows(page = 1) {
  let entry = sectorBackups.get(page);
  if (!entry || Date.now() - entry.at > 30_000) {
    const promise = fetchCoinLoreMarkets({ page, perPage: 250 });
    entry = { at: Date.now(), promise };
    sectorBackups.set(page, entry);
    promise.catch(() => { if (sectorBackups.get(page)?.promise === promise) sectorBackups.delete(page); });
  }
  return entry.promise;
}

// The exchange's product feed carries explicit Seed/Monitoring tags. The
// CoinGecko venue ticker confirms the exact Binance pair -> coin ID before a
// quote is admitted. Neither the tag nor a price is inferred from a ticker.
const binanceRiskSource = createBinanceRiskSource({
  fetchProducts: () => req('https://www.binance.com/bapi/asset/v2/public/asset-service/product/get-products?includeEtf=true', { timeout: 10000 }),
  fetchCatalog: () => req(cgUrl('/coins/list', { status: 'active' }), { timeout: 15000 }),
  fetchTickers: (ids, page) => req(cgUrl('/exchanges/binance/tickers', {
    coin_ids: ids.join(','), order: 'volume_desc', page
  }), { timeout: 10000 }),
  fetchMarkets: (ids, vs) => cgReq(cgUrl('/coins/markets', {
    vs_currency: vs, ids: ids.join(','), order: 'market_cap_desc',
    per_page: Math.min(250, ids.length), page: 1, sparkline: true,
    price_change_percentage: '1h,24h,7d'
  })),
  normalizeCoin
});

/** A blocked CoinGecko category must not turn an entire sector into a blank tab.
 * Backup rows are real USD quotes, selected by an explicit CoinGecko ID list.
 * CoinLore has no EUR quotes or 24h extrema, so never synthesize either. */
export async function fetchCategory(slug, { perPage = 50, vs = 'usd', page = 1 } = {}) {
  const sector = Object.keys(MARKET_CATEGORIES).find((key) => MARKET_CATEGORIES[key] === slug);
  if (!sector) throw new Error('BAD_CATEGORY');
  if (isBinanceRiskSector(sector)) {
    // Never replace an unavailable risk feed with a fixed/stale membership.
    return binanceRiskSource(sector, { perPage, vs, page });
  }
  /*
   * ─── PAGE, NOT JUST PER-PAGE (added 2026-10-12) ──────────────────────────
   * The sector view used to be pinned to `page: 1` with per_page clamped at
   * 100, so every category was silently truncated at its first hundred rows —
   * «تعداد توکنها خیلی کمه» on the RWA tab was this constant, not the size of
   * CoinGecko's category. `page` is now a real parameter (1–10) so a caller
   * that wants the whole universe can walk it, and per_page accepts
   * CoinGecko's documented maximum of 250. The default is unchanged, so the
   * Market screen still makes exactly one request per sector.
   */
  const pageNo = Math.min(10, Math.max(1, Number(page) || 1));
  /* Normalised ONCE: the upstream request, the backup slice and the cache key
     must agree on one number, or a page-sized answer becomes a lesser one. */
  const size = Math.min(250, Math.max(1, Number(perPage) || 50));
  try {
    const raw = await req(
      cgUrl('/coins/markets', {
        vs_currency: vs, category: slug, order: 'market_cap_desc',
        per_page: size, page: pageNo, sparkline: true,
        price_change_percentage: '1h,24h,7d'
      }), { timeout: 5000 }
    );
    if (Array.isArray(raw)) {
      const rows = raw.map(normalizeCoin);
      rememberVisuals(rows);
      return rows; // an empty later page is a valid end of the category
    }
    throw new Error('CATEGORY_DATA_UNAVAILABLE');
  } catch (err) {
    if (String(vs).toLowerCase() !== 'usd') throw err;
    if (pageNo > 1) throw err;
  }
  /*
   * The CoinLore backup is a list of explicit CoinGecko IDs — ten of them — so
   * it can only ever answer page 1. Answering a page-2 request with page-1
   * rows would duplicate the first twenty-five rows on the screen, so a later
   * page refuses instead: an honest short list beats a silently repeated one.
   */
  if (String(vs).toLowerCase() !== 'usd' || pageNo > 1) throw new Error('CATEGORY_DATA_UNAVAILABLE');
  const first = await backupSectorRows();
  let matches = sectorFromRows(sector, first).slice(0, size);
  if (!matches.length && first.length === 250) {
    matches = sectorFromRows(sector, await backupSectorRows(2)).slice(0, size);
  }
  if (!matches.length) throw new Error('CATEGORY_DATA_UNAVAILABLE');
  // Do not delay a partial result for decorative visuals; the client can
  // hydrate those separately while it attempts the full category feed.
  return matches.map((row) => ({ ...row, classificationFallback: true }));
}
