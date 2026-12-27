import { recordExternalRead } from './aiExternalConnections.js';
/**
 * Server-side news aggregation.
 *
 * Doing this on the server rather than in the browser buys three things:
 * one upstream request per 24h instead of one per user, no CORS bridge in the
 * request path, and the option to add a paid wire later without shipping a
 * key to the client.
 *
 * Sources are all keyless RSS/JSON from the major desks. Every item keeps its
 * `source` and its original `url` — we aggregate headlines, we do not republish
 * anyone's article body.
 *
 * Since 2026-11-30 the payload also carries `cats` on every item: the same
 * category function the client uses (`src/lib/newsCats.js`), applied HERE so it
 * runs once per 30-minute sweep instead of once per reader. That is the whole
 * CPU argument — 90 items × a handful of `includes` on one cached refresh is
 * nothing, while the client previously had no tags at all on this path and its
 * "Policy" tab matched the literal word "policy" in a headline.
 */
import { categorize } from '../src/lib/newsCats.js';

/*
 * ─── THE THREE NUMBERS THAT DECIDE WHAT A COLD REFRESH COSTS ────────────────
 *
 * `/api/news` merges 16 keyless desks. Every number below exists because the
 * cheap version of this endpoint was unbounded: one 40 MB feed, or one desk
 * that never answers, used to decide how long the function lived and how much
 * of the 4 h Fluid Active CPU allowance a single refresh could eat.
 *
 *   feedTimeoutMs  how long ONE desk may take (default 6 s)
 *   sweepBudgetMs  how long the WHOLE sweep may take (default 9 s); each desk
 *                  gets `min(feedTimeout, budget left)` so 16 slow desks cannot
 *                  add up to 16 × 6 s
 *   maxFeedBytes   how much of one feed body is read (default 1.5 MB). Past
 *                  that the stream is cancelled and the part already read is
 *                  parsed — a feed that ships a video enclosure is not allowed
 *                  to decide this endpoint's cost
 *   cooldownMs     how long a fully failed sweep is remembered, so a burst of
 *                  visitors does not re-run 21 doomed fetches per request
 *
 * All four are overridable for an operator who buys a faster desk later.
 */
const FEED_TIMEOUT_MS = Number(process.env.NEWS_FEED_TIMEOUT_MS || 6000);
const SWEEP_BUDGET_MS = Number(process.env.NEWS_SWEEP_BUDGET_MS || 9000);
const MAX_FEED_BYTES = Number(process.env.NEWS_MAX_FEED_BYTES || 1_500_000);
const FAILURE_COOLDOWN_MS = Number(process.env.NEWS_FAILURE_COOLDOWN_MS || 300_000);

/* Remembered in-process: news is refetched every 30 min, so a cooldown that
 * outlives the instance is more machinery than the saving is worth. */
let lastFailure = null;

/*
 * ─── WHY THE "OTHER LANGUAGES" TAB WAS ALWAYS EMPTY ─────────────────────────
 * The client (src/lib/news.js) carries nine local-language RSS sources — fa,
 * de, hi, ar, tr, es — but only reaches for them when the backend returns
 * FEWER THAN 12 items. This server returned about 30, every time, so that
 * branch never ran in production and the tab was permanently empty. It looked
 * like the foreign feeds were broken; they were simply never requested.
 *
 * The fix belongs here rather than in the client: fetching a dozen RSS feeds
 * from a phone on a mobile connection is exactly what the backend exists to
 * avoid, and doing it server-side means the result is cached once for every
 * user instead of re-fetched per device.
 *
 * `lang` is now carried per item so the client can badge a headline that is
 * not in the reader's language — without it, tapping a story expecting Persian
 * and landing on German is a trap.
 */
/*
 * `class` marks the desk's role in the global intelligence chain.
 *   crypto — the coin desks the reader follows for price/flow news
 *   macro  — the world/business desks. Phase 211.1 widened the FEED with them
 *            because the macro domain (and the cross-asset economic outlook)
 *            must read POLITICS and the macro economy, not only whatever a
 *            crypto headline happens to mention. These are the keyless
 *            wire-class desks (BBC/CNBC/MarketWatch/Yahoo Finance/WSJ/Al
 *            Jazeera/DW) that stand in for the paid wires (Reuters/Bloomberg
 *            have no keyless RSS) — the same role the header comment above
 *            describes for the option of a paid wire later.
 */
/*
 * ─── FIVE DESKS WERE REMOVED BECAUSE THEY HAD BEEN DEAD FOR MONTHS ─────────
 *
 * Measured on production 2026-11-29 through the `coverage` block this module
 * now returns (the block exists exactly so a dead desk cannot hide):
 *
 *   yahoo-finance      HTTP 404   Yahoo's RSS index has been retired
 *   cointelegraph-ar   HTTP 410   Gone — the edition was closed, deliberately
 *   cointelegraph-tr   HTTP 410
 *   cointelegraph-es   HTTP 410
 *   cointelegraph-hi   NXDOMAIN  the subdomain does not resolve at all
 *
 * Keeping them was not neutral. Twenty-one desks were attempted on every cold
 * sweep, five of them could not answer, and — the part that reached the screen —
 * the "Other languages" tab promised Arabic, Turkish, Spanish and Hindi desks
 * that had produced nothing for a long time. The list looked healthy (200 OK,
 * ninety items) and four languages were simply absent.
 *
 * They are gone rather than merely marked: a 410 and a dead DNS record are not
 * transient, and a feed URL that returns them is a permanent 100% failure. If
 * an edition returns, add it back with the date and the status that was seen —
 * `coverage` will tell you within one sweep whether it came back to life.
 */
const FEEDS = [
  // English crypto desks
  { id: 'cointelegraph', url: 'https://cointelegraph.com/rss', lang: 'en', class: 'crypto' },
  { id: 'coindesk', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/', lang: 'en', class: 'crypto' },
  { id: 'decrypt', url: 'https://decrypt.co/feed', lang: 'en', class: 'crypto' },
  { id: 'bitcoinmagazine', url: 'https://bitcoinmagazine.com/feed', lang: 'en', class: 'crypto' },
  { id: 'theblock', url: 'https://www.theblock.co/rss.xml', lang: 'en', class: 'crypto' },
  { id: 'cryptoslate', url: 'https://cryptoslate.com/feed/', lang: 'en', class: 'crypto' },

  // World/business desks — the macro outlook layer (Phase 211.1).
  { id: 'bbc-business', url: 'https://feeds.bbci.co.uk/news/business/rss.xml', lang: 'en', class: 'macro' },
  { id: 'bbc-world', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', lang: 'en', class: 'macro' },
  { id: 'cnbc-top', url: 'https://www.cnbc.com/id/100003114/device/rss/rss.html', lang: 'en', class: 'macro' },
  { id: 'marketwatch-top', url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories', lang: 'en', class: 'macro' },
  { id: 'wsj-markets', url: 'https://feeds.a.dj.com/rss/RSSMarketsMain.xml', lang: 'en', class: 'macro' },
  { id: 'aljazeera-world', url: 'https://www.aljazeera.com/xml/rss/all.xml', lang: 'en', class: 'macro' },
  { id: 'dw-world', url: 'https://rss.dw.com/rdf/rss-en-all', lang: 'en', class: 'macro' },

  // Local-language desks. Persian first: it is the primary audience.
  { id: 'arzdigital', url: 'https://arzdigital.com/feed/', lang: 'fa', class: 'crypto' },
  { id: 'ramzarz', url: 'https://ramzarz.news/feed/', lang: 'fa', class: 'crypto' },
  { id: 'btc-echo', url: 'https://www.btc-echo.de/feed/', lang: 'de', class: 'crypto' }
];

/**
 * Read at most `MAX_FEED_BYTES` of a response body.
 *
 * `await res.text()` was unbounded: one feed that inlines base64 images or a
 * full archive (a real failure mode for the self-hosted desks) meant pulling
 * tens of megabytes through the function and holding them in memory to run a
 * regex over. Cancelling the stream at the cap keeps the cost of a bad feed
 * flat, and what was read is still a well-formed prefix of a `<item>` list —
 * the parser simply sees fewer items.
 */
async function readCapped(res, cap = MAX_FEED_BYTES, signal = null) {
  const reader = res.body?.getReader?.();
  if (!reader) return { text: String(await res.text()).slice(0, cap), truncated: false };
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) { cancel(); throw new Error('TIMEOUT'); }
  const chunks = [];
  let size = 0;
  let truncated = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (signal?.aborted) throw new Error('TIMEOUT');
      if (done) break;
      if (!value?.length) continue;
      chunks.push(value);
      size += value.length;
      if (size >= cap) { truncated = true; break; }
    }
  } finally {
    signal?.removeEventListener('abort', cancel);
    if (truncated || signal?.aborted) cancel();
  }
  const bytes = Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength))).subarray(0, cap);
  return { text: bytes.toString('utf8'), truncated };
}

/* `<pubDate>` (RSS 2.0), `<published>`/`<updated>` (Atom), `<dc:date>` (RDF —
 * DW, MarketWatch, several others), `<date>` (some custom feeds). */
const DATE_TAGS = ['pubDate', 'published', 'updated', 'dc:date', 'dc:created', 'date'];

async function getText(url, timeoutMs = FEED_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const budget = Math.max(500, Number.isFinite(timeoutMs) ? timeoutMs : 6000);
  let timer;
  try {
    return await Promise.race([
      (async () => {
        const res = await fetch(url, {
          signal: ctrl.signal,
          headers: { accept: 'application/rss+xml, application/xml, text/xml, */*', 'user-agent': 'fbt-swap-app/1.0' }
        });
        if (ctrl.signal.aborted) { void res.body?.cancel?.().catch(() => {}); throw new Error('TIMEOUT'); }
        if (!res.ok) { void res.body?.cancel?.().catch(() => {}); throw new Error(`HTTP ${res.status}`); }
        return readCapped(res, MAX_FEED_BYTES, ctrl.signal);
      })(),
      new Promise((_, reject) => {
        timer = setTimeout(() => { ctrl.abort(); reject(new Error(`TIMEOUT after ${Math.round(budget)} ms`)); }, budget);
      })
    ]);
  } catch (err) {
    if (err?.name === 'AbortError' || ctrl.signal.aborted) throw new Error(`TIMEOUT after ${Math.round(budget)} ms`);
    throw err;
  } finally {
    clearTimeout(timer); ctrl.abort();
  }
}

const strip = (s) =>
  String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();

const pick = (block, tag) => {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
  return m ? strip(m[1]) : '';
};

/**
 * Minimal RSS/Atom parser.
 *
 * A full XML parser is a dependency and an attack surface for what amounts to
 * pulling five fields out of a well-known document shape. If a feed changes
 * format we lose that feed, not the endpoint — every source is wrapped in its
 * own try/catch upstream.
 */
function parseFeed(xml, sourceId, lang = 'en', feedClass = 'crypto') {
  const items = [];
  const blocks = xml.split(/<item[\s>]|<entry[\s>]/i).slice(1);

  for (const raw of blocks.slice(0, 12)) {
    const block = `<item ${raw}`;
    const title = pick(block, 'title');
    if (!title) continue;

    // Atom puts the URL in a link@href attribute rather than element text.
    const linkText = pick(block, 'link');
    const hrefMatch = block.match(/<link[^>]*href=["']([^"']+)["']/i);
    const url = linkText || hrefMatch?.[1] || null;

    /*
     * ─── A DATE, OR NO DATE. NEVER "NOW". ─────────────────────────────────────
     * This used to be `dateStr ? Date.parse(dateStr) : Date.now()`. Two of the
     * 21 desks publish RSS 1.0 (RDF), where the timestamp lives in `<dc:date>`
     * and there is no `<pubDate>` at all — so every item from those desks was
     * stamped with the moment the server happened to fetch it. Measured on
     * production 2026-11-29: twelve DW world items all carried the same
     * `at` (the fetch time) and therefore held the top of a recency-sorted
     * list, each labelled «همین حالا», every 30 minutes. The feed was not
     * broken; it was lying about being breaking news.
     *
     * `at: null` says "this desk did not tell us when". The client shows the
     * source and no clock, and the sort puts undated items after dated ones.
     */
    const dateStr = DATE_TAGS.map((tag) => pick(block, tag)).find(Boolean) || '';
    const parsed = dateStr ? Date.parse(dateStr) : NaN;
    const at = Number.isFinite(parsed) ? parsed : null;

    const imgMatch =
      block.match(/<media:content[^>]*url=["']([^"']+)["']/i) ||
      block.match(/<enclosure[^>]*url=["']([^"']+)["']/i);

    const cleanTitle = title.slice(0, 180);
    const cleanSummary = (pick(block, 'description') || pick(block, 'summary')).slice(0, 320);

    items.push({
      id: pick(block, 'guid') || url || `${sourceId}-${title}`,
      title: cleanTitle,
      summary: cleanSummary,
      url,
      image: imgMatch?.[1] ?? null,
      source: sourceId,
      // Carried through so the client can badge a foreign-language headline
      // instead of silently mixing it into the reader's own language.
      lang,
      // Carried through so the trim can guarantee the macro desks survive
      // (Phase 211.1) and the client can tell coin news from world news.
      class: feedClass,
      at,
      /* Explicit, so a client never has to infer "is this a real time?". */
      undated: at === null
    });
  }
  return items;
}

/**
 * Fetch and merge every feed. One dead desk must not empty the response.
 *
 * ─── WHAT A SWEEP IS ALLOWED TO COST ───────────────────────────────────────
 * Every desk starts at once, but each one's timeout is `min(feedTimeout,
 * budget left)`, so the whole sweep answers within `SWEEP_BUDGET_MS` no matter
 * how many desks are slow — the difference between "16 desks × 6 s" and 9 s.
 * Whatever answered in time is merged; the rest is REPORTED, not silently
 * dropped: `coverage.failed` names the desk and why, `coverage.answered` says
 * how many did answer, and `coverage.truncated` says how many bodies hit the
 * byte cap. A short list therefore reads as "four desks did not answer",
 * never as "the news day was quiet".
 *
 * A sweep that returns NOTHING is remembered for `cooldownMs`: `/api/news` is
 * called on every app boot, and without that memory a dead upstream turned
 * every boot into another 21-request attempt against the planets's slowest
 * responders. The next caller inside the cooldown is told immediately that the
 * upstream is down instead of paying for it again.
 */
export async function fetchNews({ now = Date.now() } = {}) {
  if (lastFailure && now - lastFailure.at < FAILURE_COOLDOWN_MS) {
    const err = new Error('NO_FEEDS_REACHABLE');
    err.cooldown = true;
    err.detail = `cooling down for ${Math.round((FAILURE_COOLDOWN_MS - (now - lastFailure.at)) / 1000)} s after: ${lastFailure.detail}`;
    throw err;
  }

  const deadline = Date.now() + SWEEP_BUDGET_MS;
  const failed = [];
  let answered = 0;
  let truncated = 0;

  const results = await Promise.allSettled(
    FEEDS.map(async (f) => {
      const budgetLeft = Math.max(500, deadline - Date.now());
      try {
        const body = await getText(f.url, Math.min(FEED_TIMEOUT_MS, budgetLeft));
        const items = parseFeed(body.text, f.id, f.lang ?? 'en', f.class ?? 'crypto');
        if (body.truncated) truncated += 1;
        answered += 1;
        return items;
      } catch (err) {
        /* Keep the first few reasons: enough to diagnose, not a log dump. */
        if (failed.length < 6) failed.push({ id: f.id, detail: String(err?.message || err).slice(0, 120) });
        throw err;
      }
    })
  );

  const all = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));

  const seen = new Set();
  const deduped = all
    .filter((i) => {
      const k = i.title.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    /* Dated, newest first; undated last. `null` cannot be subtracted, and
     * treating it as 0 would sort every undated item to the bottom of history
     * in a way that looks like a real date — so it is compared explicitly. */
    .sort((a, b) => (b.at ?? -Infinity) - (a.at ?? -Infinity));

  /*
   * ─── TAGS ARE COMPUTED ON WHAT SURVIVES, NOT ON WHAT ARRIVED ────────────
   * Sixteen desks × 12 items is ~190 stories parsed and 90 kept. Tagging
   * before the trim would run the term lists twice per surviving item for no
   * benefit; here it runs once, inside the cached producer, and the result is
   * served from cache for 30 minutes. Measured with scripts/news-sweep-bench.mjs.
   */
  const items = trimKeepingLanguages(deduped).map((item) => ({
    ...item,
    cats: categorize({ title: item.title, summary: item.summary, desk: item.class, lang: item.lang })
  }));
  const coverage = {
    feeds: FEEDS.length,
    answered,
    failed,
    truncated,
    undated: items.filter((i) => i.undated).length,
    budgetMs: SWEEP_BUDGET_MS,
    feedTimeoutMs: FEED_TIMEOUT_MS,
    maxFeedBytes: MAX_FEED_BYTES
  };

  // Every desk unreachable is an outage, not an empty news day — surface it so
  // the client falls back to its own RSS path instead of caching nothing.
  if (!items.length) {
    recordExternalRead('news-feeds', { code: 'NO_USABLE_DATA' });
    lastFailure = { at: Date.now(), detail: failed.map((f) => `${f.id}: ${f.detail}`).join(' · ') || 'no items parsed' };
    const err = new Error('NO_FEEDS_REACHABLE');
    err.coverage = coverage;
    throw err;
  }
  lastFailure = null;
  recordExternalRead('news-feeds', { ok: true, partial: answered < FEEDS.length || truncated > 0, count: items.length, code: answered < FEEDS.length || truncated > 0 ? 'PARTIAL_DATA' : 'OK' });
  return { items, at: Date.now(), sources: FEEDS.map((f) => f.id), coverage };
}

/** Tests only: forget the failure memory between scenarios. */
export function __resetNewsFailureForTests() {
  lastFailure = null;
}

/**
 * Trim the merged feed to a display budget WITHOUT losing minority languages.
 *
 * Exported so it can be unit-tested. The bug it fixes was invisible from the
 * outside — the endpoint returned a perfectly healthy 60 items and the "other
 * languages" tab was empty — so the only way to catch a regression is to
 * assert this function directly.
 *
 * @param {Array}  deduped        items, already de-duplicated, newest first
 * @param {object} [opts]
 * @param {number} [opts.limit]        total items to return
 * @param {number} [opts.keepPerLang]  minimum reserved per non-English language
 * @param {number} [opts.keepMacro]    reserved for the macro/world desks
 */
export function trimKeepingLanguages(deduped, { limit = 90, keepPerLang = 6, keepMacro = 12 } = {}) {
  /*
   * RESERVE A SLOT FOR EVERY LANGUAGE BEFORE TRIMMING.
   *
   * The English desks publish many times more often than the local ones, so a
   * plain newest-first slice can contain zero non-English items on a busy day
   * — and the "Other languages" tab silently empties again, which is the exact
   * bug being fixed. Sorting by recency alone cannot express "keep some of
   * each".
   *
   * So: take up to KEEP_PER_LANG of each language first, then fill the rest
   * with whatever is newest. Recency still decides within a language and
   * across the remainder.
   */
  const KEEP_PER_LANG = keepPerLang;
  const perLang = new Map();
  const reserved = [];
  for (const item of deduped) {
    const lang = item.lang ?? 'en';
    if (lang === 'en') continue;
    const n = perLang.get(lang) ?? 0;
    if (n >= KEEP_PER_LANG) continue;
    perLang.set(lang, n + 1);
    reserved.push(item);
  }

  /*
   * RESERVE A SLOT FOR THE MACRO DESKS TOO (Phase 211.1).
   *
   * The same trap in the other direction: on a day the crypto desks publish
   * fast and the world desks slow, a newest-first cut can contain ZERO
   * business/politics headlines — and the macro domain (and the cross-asset
   * economic outlook that reads politics into the economy) goes quiet while
   * the feed looks perfectly healthy. The world/business desks are tagged
   * `class: 'macro'` in FEEDS; up to keepMacro of them are reserved exactly
   * like the minority languages, so the macro classifier always has fresh
   * politics/economy headlines to classify when a desk answered at all.
   */
  const KEEP_MACRO = keepMacro;
  let macroKept = 0;
  for (const item of deduped) {
    if (macroKept >= KEEP_MACRO) break;
    if ((item.class ?? 'crypto') !== 'macro') continue;
    if (reserved.some((r) => r.id === item.id)) continue;
    reserved.push(item);
    macroKept += 1;
  }

  /*
   * Fill the remaining budget with the newest of everything else, THEN sort
   * the union for display.
   *
   * The trim and the sort must happen in this order. Re-sorting a combined
   * list by recency and slicing afterwards would throw the reserved items back
   * out — the older Persian stories would fall past the cut and the guarantee
   * above would silently buy nothing. Reserve, trim, then sort.
   */
  const LIMIT = limit;
  const reservedIds = new Set(reserved.map((i) => i.id));
  const rest = deduped.filter((i) => !reservedIds.has(i.id));
  /* Undated items (`at: null`, see parseFeed) sort AFTER dated ones instead of
   * being coerced to 0 — a feed that does not say when a story ran must not be
   * ranked as if it had said "1970". */
  const byRecency = (a, b) => (b.at ?? -Infinity) - (a.at ?? -Infinity);
  return [...reserved, ...rest.slice(0, Math.max(0, LIMIT - reserved.length))].sort(byRecency);
}
