/**
 * SOLANA SMART MONEY — READ IN THE BROWSER, BECAUSE THE SERVER'S BUDGET IS 4h
 * ============================================================================
 * ─── THE INSTRUCTION ────────────────────────────────────────────────────────
 * «در قسمت هوشمند مانی برای سولنا بدون گرفتن جایی برای active cpu 4h درستش کن»
 *
 * The deployment's Fluid Active CPU allowance is four hours per rolling 30 days
 * and it has been spent once already (2026-11-10, 103%). Every server-side
 * Solana read is therefore competing with the AI seats and the Kamino lending
 * screen for the same budget — and the whale feed, which parsed a whole block
 * to find large transfers, was the single most expensive thing on it while
 * returning nothing in production (`/api/solana/track/whales` →
 * `available:false · UPSTREAM_UNAVAILABLE`, observed 2026-11-29).
 *
 * So this board is built out of two reads and neither of them touches the
 * server:
 *
 *   1. FLOW — DexScreener's public API, called by the browser, one request for
 *      all seven majors. Keyless, CORS-open, and answered by a CDN, which is
 *      exactly the shape a "what is moving on Solana" question wants.
 *   2. HOLDERS — the chain itself, through the PUBLIC Solana nodes the app
 *      already lists for the browser (`src/lib/solanaRpc.js` with `relay:null`,
 *      i.e. public nodes only — never our relay, because the relay IS the
 *      server and this module exists to spend none of it). Three small calls
 *      for ONE mint: `getTokenLargestAccounts`, `getTokenSupply`, and
 *      `getMultipleAccounts` to resolve the owners.
 *
 * ─── WHAT "SMART MONEY" MEANS HERE ──────────────────────────────────────────
 * Not identities. This app has no wallet-label indexer for Solana and does not
 * pretend to: it will not print "a fund bought X" when what it measured is that
 * two hundred more addresses bought than sold. What it shows is measurable:
 *
 *   · buy/sell COUNTS and traded volume per major over 24h (DexScreener), i.e.
 *     participation and direction;
 *   · the largest holders of ONE major and their share of supply (the chain),
 *     i.e. concentration — who could move it, not who is smart.
 *
 * Every row carries the source it came from, and every failure is reported as
 * the failure it was (`NO_PAIRS`, `RPC_REFUSED`, `NETWORK`) rather than as a
 * zero. A board that says "no smart money today" when a node refused to answer
 * is the same lie as a stale price.
 *
 * ─── COST ───────────────────────────────────────────────────────────────────
 * One DexScreener request, three RPC calls, five minutes of memory in the tab,
 * and no Vercel invocation anywhere on the path. The response bodies are tens
 * of kilobytes, parsed in the browser.
 */
import { SOLANA_MAJOR_MINTS, majorByMint } from './solanaMajors.js';
import { solanaRpcCandidates, solanaRpcCall } from './solanaRpc.js';

export const SOLANA_FLOW_SCHEMA = 'fbt.solana-flow.v1';
export const SOLANA_HOLDERS_SCHEMA = 'fbt.solana-holders.v1';

/** DexScreener's public host. Keyless; the browser talks to it directly. */
const DEX_BASE = 'https://api.dexscreener.com';
/** Five minutes: DEX flow moves intraday, not second to second. */
export const FLOW_TTL_MS = 300_000;
export const HOLDERS_TTL_MS = 600_000;

/**
 * A number, or null — and `null` is NOT zero.
 *
 * `Number(null)` is `0` and `Number('')` is `0`, so the obvious one-liner turns
 * every absent field into a measurement of zero: a token whose `txns.h24.buys`
 * the API omitted would be printed as "0 buys" (a market with no buyers) and a
 * supply of `null` would become a supply of 0 (and every share with it a
 * division by zero). The distinction between "measured zero" and "not reported"
 * is the whole point of this module, so it is made here, once.
 */
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/* ────────────────────────────────────────────────────────────────────────────
   1 · DEX FLOW — one public request, seven majors
   ──────────────────────────────────────────────────────────────────────────── */

/**
 * A base58 mint, checked before it is put in URL. Case-sensitive on purpose:
 * lowercasing a Solana mint rewrites it into a different string, and
 * DexScreener then honestly answers "no pairs" about a token nobody asked for.
 */
const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * The URL for a set of mints, in the majors list's order.
 *
 * DexScreener accepts up to 30 addresses per call; the list is seven, so one
 * request covers the whole board and there is no batching to get wrong.
 */
export function flowUrl(mints = SOLANA_MAJOR_MINTS) {
  const addrs = mints
    .map((row) => (typeof row === 'string' ? row : row?.mint))
    .map((mint) => String(mint || '').trim())
    .filter((mint) => MINT_RE.test(mint));
  if (!addrs.length) return null;
  return `${DEX_BASE}/latest/dex/tokens/${addrs.slice(0, 30).join(',')}`;
}

/**
 * DexScreener pairs → one flow row per major.
 *
 * ─── WHY THIS IS PURE AND SEPARATE FROM THE FETCH ───────────────────────────
 * "Is this token being bought" is arithmetic over pairs, and arithmetic is the
 * part that can be wrong in a way nobody notices: a token with three Solana
 * pools must sum them, a pair where our mint is the QUOTE token counts too
 * (the trade is still a trade in it), and a pair on another chain that happens
 * to list the same address must not leak in. All three rules are asserted in
 * `test/solana-smart-money.test.js`.
 */
export function flowFromPairs(body, { mints = SOLANA_MAJOR_MINTS } = {}) {
  const pairs = Array.isArray(body?.pairs) ? body.pairs : [];
  const byMint = new Map();
  for (const major of mints) {
    byMint.set(major.mint, {
      ...major,
      buys: 0,
      sells: 0,
      volumeUsd: 0,
      liquidityUsd: 0,
      priceUsd: null,
      priceChange24hPct: null,
      pairs: 0,
      dexes: new Set()
    });
  }

  for (const pair of pairs) {
    /* Solana only: an EVM pair cannot be a reading of an SPL mint, even if the
       string collided (it cannot, but the filter is one line and the failure it
       prevents is a wrong number on a money screen). */
    if (String(pair?.chainId || '').toLowerCase() !== 'solana') continue;
    /*
     * ONE PAIR, ONE ROW.
     *
     * Solana majors trade against each other (SOL/JUP is a real pool), so a pair
     * can name two tokens this board tracks. Crediting it to both would add the
     * same traded volume to both rows and inflate the summary by it — the one
     * arithmetic mistake on this card that would be invisible and wrong. The
     * base token takes the pair; the quote is crediting only when the base is
     * not a major (which is the usual shape: JUP/USDC, BONK/SOL).
     */
    const base = String(pair?.baseToken?.address || '');
    const quote = String(pair?.quoteToken?.address || '');
    const row = byMint.get(base) || byMint.get(quote);
    if (!row) continue;

    const buys = num(pair?.txns?.h24?.buys);
    const sells = num(pair?.txns?.h24?.sells);
    const volume = num(pair?.volume?.h24);
    const liquidity = num(pair?.liquidity?.usd);
    if (buys !== null) row.buys += buys;
    if (sells !== null) row.sells += sells;
    if (volume !== null) row.volumeUsd += volume;
    if (liquidity !== null) row.liquidityUsd += liquidity;
    row.pairs += 1;
    if (pair?.dexId) row.dexes.add(String(pair.dexId));
    /* Price and change come from the DEEPEST pair, not summed: two pools of the
       same token quote the same price, and adding them would invent one. */
    if (num(pair?.priceUsd) !== null && (liquidity ?? 0) >= (row.liquidityOfPrice ?? -1)) {
      row.priceUsd = num(pair.priceUsd);
      row.priceChange24hPct = num(pair?.priceChange?.h24);
      row.liquidityOfPrice = liquidity ?? 0;
    }
  }

  const rows = [];
  for (const row of byMint.values()) {
    delete row.liquidityOfPrice;
    const trades = row.buys + row.sells;
    rows.push({
      ...row,
      dexes: [...row.dexes],
      trades,
      /* Net buys is the honest headline: 400 buys against 380 sells is a busy
         market, not accumulation. Direction needs the SIGN of the difference,
         and pressure needs the ratio — both are printed, neither is invented
         when there is no trade at all. */
      netBuys: trades > 0 ? row.buys - row.sells : null,
      buyPressurePct: trades > 0 ? Math.round((row.buys / trades) * 100) : null,
      dataStatus: trades > 0 ? 'live' : 'no-pairs'
    });
  }
  return rows;
}

/**
 * The board's ordering: what people are actually buying, not what is biggest.
 *
 * `netBuys` first (direction), then traded volume (size of the conviction), then
 * symbol for a stable order. Rows with no trades sort last and keep their own
 * status, so an unreadable token never silently becomes "the least bought one".
 */
export function rankFlow(rows = []) {
  return [...rows].sort((a, b) => {
    const an = a.netBuys;
    const bn = b.netBuys;
    if (an === null && bn !== null) return 1;
    if (bn === null && an !== null) return -1;
    if (an !== null && bn !== null && bn !== an) return bn - an;
    return (b.volumeUsd || 0) - (a.volumeUsd || 0) || String(a.symbol).localeCompare(String(b.symbol));
  });
}

/** The flow reading summary the card prints above the rows. */
export function flowSummary(rows = []) {
  const live = rows.filter((r) => r.dataStatus === 'live');
  const buying = live.filter((r) => (r.netBuys ?? 0) > 0);
  const selling = live.filter((r) => (r.netBuys ?? 0) < 0);
  return {
    majors: rows.length,
    measured: live.length,
    buying: buying.length,
    selling: selling.length,
    volumeUsd: live.reduce((sum, r) => sum + (r.volumeUsd || 0), 0),
    /* «۳ از ۷» is a different claim from «همه دارند می‌خرند», and this is the
       number that keeps the sentence honest when four tokens have no pairs. */
    topNet: live.length ? Math.max(...live.map((r) => r.netBuys ?? 0)) : null
  };
}

/* ────────────────────────────────────────────────────────────────────────────
   2 · HOLDERS — three small public-node reads for ONE mint
   ──────────────────────────────────────────────────────────────────────────── */

/** `getTokenLargestAccounts` → the 20 token accounts, largest first. */
export function parseLargestAccounts(result) {
  const rows = Array.isArray(result?.value) ? result.value : [];
  return rows
    .map((row) => ({
      tokenAccount: String(row?.address || ''),
      amount: num(row?.uiAmount) ?? num(row?.amount) ?? null,
      decimals: num(row?.decimals)
    }))
    .filter((row) => row.tokenAccount && row.amount !== null && row.amount >= 0);
}

/** `getTokenSupply` → circulating supply in UI units (the share denominator). */
export function parseSupply(result) {
  const value = result?.value ?? result;
  const supply = num(value?.uiAmount) ?? (num(value?.amount) !== null && num(value?.decimals) !== null
    ? num(value.amount) / 10 ** num(value.decimals)
    : null);
  return supply !== null && supply > 0 ? supply : null;
}

/**
 * `getMultipleAccounts` (jsonParsed) → owner of each token account.
 *
 * The owner is the WALLET; the account itself is an implementation detail of
 * the token program. Reading `parsed.info.owner` is the only correct way to get
 * it — the token account address is what a block explorer shows and what a user
 * must never be sent to as if it were a wallet. A null entry (a node that
 * answered with fewer accounts than asked) maps to null and the holder row is
 * dropped rather than printed with a wrong owner.
 */
export function parseOwnerAccounts(result) {
  const rows = Array.isArray(result?.value) ? result.value : [];
  return rows.map((account) => {
    const info = account?.data?.parsed?.info;
    const owner = info?.owner || null;
    const tokenAmount = num(info?.tokenAmount?.uiAmount);
    return owner ? { owner: String(owner), amount: tokenAmount } : null;
  });
}

/**
 * The holder board for one mint.
 *
 * `sharePct` is against TOTAL SUPPLY, not against the sampled 20 accounts:
 * "the top 20 hold 4% of supply" is the concentration fact, while "the top 20
 * hold 60% of each other" is a percentage that means nothing. Rows are
 * de-duplicated by OWNER because one wallet can own several token accounts (a
 * wallet with a private balance and an ATA is one holder, not two).
 */
export function holderBoard({ mint, symbol, largest = [], supply = null, owners = [] } = {}) {
  const majors = majorByMint(mint) || (symbol ? { symbol, mint } : null);
  const byAccount = new Map();
  for (const row of largest) byAccount.set(row.tokenAccount, row);

  const holders = [];
  for (const resolved of owners) {
    if (!resolved?.owner) continue;
    const amount = resolved.amount;
    if (amount === null || amount <= 0) continue;
    const existing = holders.find((h) => h.owner === resolved.owner);
    if (existing) existing.amount += amount;
    else holders.push({ owner: resolved.owner, amount });
  }
  holders.sort((a, b) => b.amount - a.amount);

  const readable = holders.length;
  const top10 = holders.slice(0, 10).reduce((sum, h) => sum + h.amount, 0);
  /* Percentages are printed, so they are rounded where they are computed: a
     share that reads 55.00000000000001 is float noise from `amount / supply`,
     not a measurement of that precision. Four decimals keep a dust-sized share
     visible (0.0001%) without pretending to more accuracy than the read has. */
  const pct = (part, whole) => (whole ? Math.round((part / whole) * 1e6) / 1e4 : null);
  const rows = holders.slice(0, 5).map((h) => ({
    ...h,
    sharePct: supply ? pct(h.amount, supply) : null
  }));

  return {
    schema: SOLANA_HOLDERS_SCHEMA,
    mint: majors?.mint || mint || null,
    symbol: majors?.symbol || symbol || null,
    supply,
    /* How many of the 20 largest accounts THIS read resolved — the denominator
       of every claim below it. Zero means "the node refused", not "no holders". */
    accountsRead: readable,
    accountsRequested: largest.length,
    top10SharePct: supply && readable ? pct(top10, supply) : null,
    holders: rows,
    dataStatus: readable ? 'live' : 'unavailable'
  };
}

/* ────────────────────────────────────────────────────────────────────────────
   3 · THE READERS — browser only, cached in the tab
   ──────────────────────────────────────────────────────────────────────────── */

const memory = new Map();

function cacheKey(kind, extra = '') {
  return `fbm:solana-smart-money:${kind}:${extra}`;
}

function cacheGet(key, ttlMs, now) {
  if (memory.has(key)) {
    const hit = memory.get(key);
    if (now - hit.at < ttlMs) return hit.value;
    memory.delete(key);
  }
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.at !== 'number' || now - parsed.at >= ttlMs) return null;
    memory.set(key, { at: parsed.at, value: parsed.value });
    return parsed.value;
  } catch { return null; }
}

function cacheSet(key, value, now) {
  memory.set(key, { at: now, value });
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify({ at: now, value }));
    writtenKeys.add(key);
  } catch { /* private mode, quota, or no storage: the memory cache still works */ }
}

/** The storage keys this module has written, so a refresh clears exactly them. */
const writtenKeys = new Set();

/** Forget both halves (used by the card's refresh button). */
export function invalidateSolanaSmartMoney() {
  memory.clear();
  for (const key of writtenKeys) {
    try { globalThis.localStorage?.removeItem(key); } catch { /* nothing to clear */ }
  }
  writtenKeys.clear();
}

/**
 * THE FLOW READ — one DexScreener request, made by the browser.
 *
 * Failure is a first-class answer: `{ ok:false, code }`. A CORS refusal, a
 * rate-limit and an empty answer are three different sentences on the card, and
 * collapsing them into "no data" is how a reader concludes that nobody is
 * trading Solana today.
 */
export async function readSolanaFlow({
  fetchImpl = globalThis.fetch?.bind(globalThis),
  mints = SOLANA_MAJOR_MINTS,
  now = Date.now(),
  timeoutMs = 9_000,
  cache = true
} = {}) {
  const key = cacheKey('flow', mints.map((m) => m.symbol).join(','));
  if (cache) {
    const hit = cacheGet(key, FLOW_TTL_MS, now);
    if (hit) return { ...hit, cached: true };
  }
  const url = flowUrl(mints);
  if (!url) return { ok: false, code: 'NO_MINTS' };
  if (typeof fetchImpl !== 'function') return { ok: false, code: 'NO_FETCH' };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { signal: ctrl.signal, headers: { accept: 'application/json' } });
    if (!res?.ok) return { ok: false, code: res?.status === 429 ? 'RATE_LIMITED' : 'UPSTREAM', status: res?.status ?? null };
    const body = await res.json();
    const rows = flowFromPairs(body, { mints });
    const measured = rows.some((row) => row.dataStatus === 'live');
    const value = {
      ok: measured,
      code: measured ? null : 'NO_PAIRS',
      schema: SOLANA_FLOW_SCHEMA,
      at: now,
      rows: rankFlow(rows),
      summary: flowSummary(rows)
    };
    /* Only a MEASURED answer is cached: caching "no pairs" for five minutes
       would turn one rate-limited request into five minutes of a false calm. */
    if (measured && cache) cacheSet(key, value, now);
    return value;
  } catch (err) {
    const aborted = err?.name === 'AbortError';
    return { ok: false, code: aborted ? 'TIMEOUT' : 'NETWORK' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * One RPC read across the public candidates, never the relay.
 *
 * `solanaRpcCandidates({ relay: null })` is the public list only — the relay is
 * our own serverless origin, and routing a Smart Money read through it would
 * put the exact cost this module exists to avoid back on the 4h budget. A host
 * that refuses is cooled by the shared client (`noteSolanaRpcFailure`), so the
 * next read starts where this one ended rather than at the top again.
 */
async function publicRpc(method, params, { cluster = 'mainnet-beta', timeoutMs = 8_000 } = {}) {
  const candidates = solanaRpcCandidates({ cluster, relay: null });
  let last = null;
  for (const url of candidates.slice(0, 4)) {
    const out = await solanaRpcCall(url, method, params, { timeoutMs });
    if (out?.ok) return { ok: true, result: out.result, url };
    /* `solanaRpcCall` never throws and names its failures: RATE_LIMITED,
       BLOCKED, BAD_RESPONSE, RPC_ERROR, TIMEOUT, UNREACHABLE. The card prints
       this word, so "the node throttled us" and "the node does not know this
       method" do not collapse into one shrug. */
    last = out?.reason || 'RPC_FAILED';
  }
  return { ok: false, code: 'RPC_REFUSED', detail: last ? String(last).slice(0, 120) : null };
}

/**
 * THE HOLDERS READ — three public-node calls for one mint.
 *
 * Partial failure is reported part by part: a node that answers supply but
 * refuses largest-accounts gives a board with `accountsRead: 0` and a supply,
 * and the card prints the reason instead of "no holders". That distinction is
 * the whole point of returning a structure rather than a list.
 */
export async function readSolanaHolders({
  mint,
  symbol = null,
  cluster = 'mainnet-beta',
  now = Date.now(),
  cache = true,
  rpc = publicRpc
} = {}) {
  const major = majorByMint(mint) || (mint ? { mint: String(mint), symbol } : null);
  if (!major || !MINT_RE.test(String(major.mint || ''))) return { ok: false, code: 'BAD_MINT' };
  const key = cacheKey('holders', major.mint);
  if (cache) {
    const hit = cacheGet(key, HOLDERS_TTL_MS, now);
    if (hit) return { ...hit, cached: true };
  }

  const [largestOut, supplyOut] = await Promise.all([
    rpc('getTokenLargestAccounts', [major.mint]),
    rpc('getTokenSupply', [major.mint])
  ]);
  const largest = largestOut.ok ? parseLargestAccounts(largestOut.result) : [];
  const supply = supplyOut.ok ? parseSupply(supplyOut.result) : null;
  const errors = [];
  if (!largestOut.ok) errors.push({ source: 'getTokenLargestAccounts', code: largestOut.code, detail: largestOut.detail ?? null });
  if (!supplyOut.ok) errors.push({ source: 'getTokenSupply', code: supplyOut.code, detail: supplyOut.detail ?? null });

  let owners = [];
  if (largest.length) {
    const keys = largest.map((row) => row.tokenAccount);
    const multi = await rpc('getMultipleAccounts', [keys, { encoding: 'jsonParsed' }]);
    if (multi.ok) owners = parseOwnerAccounts(multi.result).filter(Boolean);
    else errors.push({ source: 'getMultipleAccounts', code: multi.code, detail: multi.detail ?? null });
  }

  const board = holderBoard({ mint: major.mint, symbol: major.symbol, largest, supply, owners });
  const value = { ok: board.dataStatus === 'live', code: board.dataStatus === 'live' ? null : 'RPC_REFUSED', at: now, ...board, errors };
  if (value.ok && cache) cacheSet(key, value, now);
  return value;
}
