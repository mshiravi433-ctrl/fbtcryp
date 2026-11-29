/**
 * EARN — THE DECISION LAYER OVER THE LIVE YIELD FEED
 * ============================================================================
 * The Earn screen used to answer one question: «چه محصولی دارید؟» — a list of
 * our own products, each with a tag and a risk pill. That is a catalogue, not
 * a decision. Every serious DEX in 2026 answers the harder question on the same
 * screen — «الان کجا بگذارم که هم نرخ داشته باشد هم فردا نشم» — and the ones
 * that answer it badly are the ones whose lists are sorted by APY.
 *
 * Sorting by yield is sorting by scam: anybody can deploy a pool advertising
 * 90,000% paid in a token with no exit, and it wins every list that ranks by
 * the number in the headline. `server/yields.js` already refuses to *serve*
 * those rows (TVL floor, APY band, emission ceiling, dedupe). This module is
 * the second half of the same rule: given the rows that survived, which one
 * deserves the top of the screen, and what is honest to say about it.
 *
 * ─── WHAT THIS FILE IS NOT ─────────────────────────────────────────────────
 * It is not a second source of truth. Every number it returns comes from a row
 * the server already emitted, and every judgement (real share, rate spike,
 * trust score, route, projection) is delegated to `src/lib/yields.js`, the same
 * module the Farm screen and the opportunity engine use. If that module says
 * "unknown", this one returns null and the UI says "unknown" — it never fills
 * the gap with a plausible zero. The repo already learned that lesson with a
 * hand-written "APR 15–40%" and it is not being re-learned here.
 *
 * ─── THE THREE REFUSALS ────────────────────────────────────────────────────
 *   1. A row with no finite `apy` is dropped, never rendered as 0%. A 0% pool
 *      on an earnings screen reads as "this pays nothing", which is a claim we
 *      have not measured.
 *   2. A row with no finite TVL is dropped. Trust cannot be scored without
 *      size, and a row we cannot rank is a row we cannot recommend above the
 *      ones we can.
 *   3. A row whose only action would be an outbound link is dropped. The
 *      screen's standing rule is that every row opens one of our own screens.
 */

import {
  farmScore,
  farmScoreBreakdown,
  investRoute,
  pairTokens,
  projectCompoundedEarnings,
  rateIsUnusual,
  realShare,
  swapPathForRoute
} from '../yields.js';

/**
 * A ceiling that is deliberately far above the server's own 60% band.
 *
 * It is not a yield filter — the server already applies the reviewed band. It
 * is a tripwire: if the upstream contract ever changes shape and something
 * absurd reaches the client, this surface must degrade to "fewer rows" rather
 * than to "here is your 4,000% pool". Cheap insurance on a money screen.
 */
export const MAX_PLAUSIBLE_APY_PCT = 200;

/** Below this, a pool is too thin to be somebody's main position. */
export const MIN_TVL_USD = 1_000;

/** How many rows the board shows. Long enough to compare, short enough to read. */
export const BOARD_LIMIT = 6;

const numberOr = (value, fallback = null) => {
  if (value == null || value === '' || typeof value === 'boolean') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

/**
 * Risk band for a row, from facts the feed actually carries.
 *
 * The bands are intentionally conservative about what "low" means: it takes
 * size AND a real-revenue share AND no impermanent-loss exposure. Everything
 * else is "medium" unless it has a named hazard, and a named hazard is "high".
 * A three-band scale that never says "high" is decoration, so the hazards that
 * produce it are listed rather than weighted away:
 *
 *   · `ilRisk`               — the position is a pair; a price move costs money
 *                              even when the rate holds.
 *   · `realShare < 0.35`     — most of the headline stops when the programme
 *                              does. That is a countdown, not an income.
 *   · TVL under $5m          — thin enough that an exit is a price event.
 *   · a rate spike           — today is far above the 30-day mean, so the
 *                              headline is a moment, not a rate.
 */
export function riskBand(pool) {
  if (!pool || typeof pool !== 'object') return null;
  const tvl = numberOr(pool.tvlUsd);
  const apy = numberOr(pool.apy);
  if (apy == null) return null;

  const share = realShare(pool);
  const spike = rateIsUnusual(pool);

  if (pool.ilRisk === true) return 'high';
  if (share != null && share < 0.35) return 'high';
  if (tvl != null && tvl < 5_000_000) return 'high';
  if (spike) return 'high';

  const deep = tvl != null && tvl >= 25_000_000;
  const real = share != null && share >= 0.6;
  const single = pool.ilRisk === false || pool.exposure === 'single';
  if (deep && real && single) return 'low';

  return 'medium';
}

/**
 * The 30-day comparison, or null. `rateIsUnusual` already imposes the ratio
 * threshold and returns the direction; this only adds the wording decision, so
 * exactly one place decides what counts as a spike.
 */
export function trendOf(pool) {
  return rateIsUnusual(pool);
}

/**
 * Why a row sits where it sits, in the same four terms the score uses.
 *
 * Returned as labelled parts rather than a bare number because a score nobody
 * can interrogate is a score nobody should trust — and the whole promise of
 * this screen is that its ranking is explainable. Unknown inputs come back
 * with `known: false` and contribute nothing, exactly as in `farmScore`.
 */
export function trustExplain(pool) {
  /*
   * `farmScoreBreakdown`, not `farmScore`: the score is a single number and the
   * whole point of this panel is that the number can be taken apart. Using the
   * summarising function here would have rendered nothing at all (its result is
   * a number, not an object) — caught by the test, which is why the test asserts
   * the parts and not just the presence of the panel.
   */
  const breakdown = farmScoreBreakdown(pool);
  if (breakdown == null) return null;
  const known = (key) => breakdown.components?.[key]?.known === true;
  return {
    score: breakdown.score,
    parts: [
      { key: 'baseYield', points: breakdown.components.baseYield.points, weight: breakdown.components.baseYield.weight, known: known('baseYield') },
      { key: 'tvl', points: breakdown.components.tvl.points, weight: breakdown.components.tvl.weight, known: known('tvl') },
      { key: 'realYield', points: breakdown.components.realYield.points, weight: breakdown.components.realYield.weight, known: known('realYield') },
      { key: 'stability', points: breakdown.components.stability.points, weight: breakdown.components.stability.weight, known: known('stability') }
    ],
    spike: breakdown.unusual
  };
}

function dedupeKey(pool) {
  return `${String(pool?.chain ?? '')}|${String(pool?.project ?? '')}|${String(pool?.symbol ?? '')}`;
}

/**
 * Turn a `/api/yields` payload into the rows this screen is allowed to show.
 *
 * `payload` is whatever `useFarmYields()` returned: `{ pools, venues, at,
 * freshness }`. `venues` are the pinned, directly-measured markets (Aave,
 * Compound, Lido, Morpho, Kamino); they are appended rather than preferred,
 * because a pinned row's APY is read from the protocol itself and is therefore
 * a stronger claim than an aggregate row — the score decides, not the source.
 *
 * A `STALE` payload produces rows with `stale: true`. They are still shown —
 * yesterday's measured rate is more useful than an empty screen — but nothing
 * in the UI may present them as current, which is why the flag travels with
 * every row instead of living in a banner the caller might forget.
 */
export function earnRows(payload, { limit = BOARD_LIMIT, sort = 'trust' } = {}) {
  const pools = [
    ...(Array.isArray(payload?.pools) ? payload.pools : []),
    ...(Array.isArray(payload?.venues) ? payload.venues : [])
  ];
  const stale = payload?.freshness === 'STALE' || (payload?.at > 0 && payload?.freshness === 'STALE');

  const seen = new Map();
  for (const pool of pools) {
    if (!pool || typeof pool !== 'object') continue;

    const apy = numberOr(pool.apy);
    if (apy == null || apy <= 0 || apy > MAX_PLAUSIBLE_APY_PCT) continue;

    const tvl = numberOr(pool.tvlUsd);
    if (tvl == null || tvl < MIN_TVL_USD) continue;

    /*
     * The destination is an IN-APP path, resolved through the same helper the
     * Farm card uses, so a row can never open somebody else's site and a legs
     * query string is built in exactly one place. No path = no row.
     */
    const route = swapPathForRoute(investRoute(pool));
    if (!route) continue;

    const score = farmScore(pool);
    if (score == null) continue;

    const legs = pairTokens(pool);
    const row = {
      id: String(pool.id ?? pool.pool ?? dedupeKey(pool)),
      symbol: String(pool.symbol ?? '').toUpperCase() || '—',
      legs,
      chain: pool.chain ? String(pool.chain) : null,
      project: pool.project ? String(pool.project) : null,
      apy,
      apyBase: numberOr(pool.apyBase),
      apyReward: numberOr(pool.apyReward),
      realShare: realShare(pool),
      tvlUsd: tvl,
      stablecoin: pool.stablecoin === true,
      singleSided: pool.exposure === 'single' || pool.ilRisk === false,
      risk: riskBand(pool),
      trend: trendOf(pool),
      score,
      stale: Boolean(stale || pool.freshness === 'STALE'),
      /* The source row travels with the view model so the "why this rank"
         panel explains the row it is showing rather than a reconstruction. */
      pool,
      route
    };
    /* Highest-TVL copy wins: the same market listed twice is one market. */
    const previous = seen.get(dedupeKey(pool));
    if (!previous || row.tvlUsd > previous.tvlUsd) seen.set(dedupeKey(pool), row);
  }

  return sortRows([...seen.values()], sort).slice(0, Math.max(0, limit));
}

/**
 * Trust first, rate second — and tie-break on liquidity so two rows with the
 * same score do not swap places between renders.
 *
 * `rate` is offered, because a user is allowed to want the highest number. It
 * is just not the default, and the screen says which order it is using.
 */
export function sortRows(rows = [], sort = 'trust') {
  const list = [...rows];
  list.sort((a, b) => {
    if (sort === 'rate') {
      if (b.apy !== a.apy) return b.apy - a.apy;
    } else {
      if ((b.score ?? -1) !== (a.score ?? -1)) return (b.score ?? -1) - (a.score ?? -1);
      if (b.apy !== a.apy) return b.apy - a.apy;
    }
    return (b.tvlUsd ?? 0) - (a.tvlUsd ?? 0);
  });
  return list;
}

/** The single row worth pointing at, or null when the board is empty. */
export function bestRate(rows = []) {
  const usable = rows.filter((row) => Number.isFinite(row?.apy));
  if (!usable.length) return null;
  return usable.reduce((best, row) => (row.apy > best.apy ? row : best), usable[0]);
}

/**
 * What a deposit would pay over a horizon, using the row's own measured rate.
 *
 * ─── WHY THIS TAKES `days` AND NOT A "FREQUENCY" ───────────────────────────
 * A variable rate does not compound on a schedule we can observe, and the
 * screen would be inventing one. So the projection is simple interest over the
 * chosen window against today's APY, and the caveat printed beside it says the
 * rate moves. It is the same arithmetic `projectCompoundedEarnings` performs in
 * its `simple` mode, which is why this delegates instead of re-deriving it.
 *
 * Returns null for any input it cannot defend: no rate, no amount, a horizon
 * outside 1–3650 days. Nothing here ever returns a "plausible" zero.
 */
export function projectFor(row, { amount, days = 30 } = {}) {
  const apy = numberOr(row?.apy);
  const amt = numberOr(amount);
  const horizon = numberOr(days);
  if (apy == null || apy <= 0) return null;
  if (amt == null || amt <= 0) return null;
  if (horizon == null || horizon < 1 || horizon > 3650) return null;

  const profit = projectCompoundedEarnings({ amount: amt, apy, frequency: 'simple', years: horizon / 365 });
  if (profit == null) return null;

  const share = row?.realShare;
  return {
    days: horizon,
    principal: amt,
    profit,
    total: amt + profit,
    /* Null when the feed did not split base from emissions. Never "all real". */
    realProfit: Number.isFinite(share) ? profit * share : null,
    stale: Boolean(row?.stale)
  };
}

/**
 * Freshness, as three states and an age.
 *
 * `unavailable` is not "stale with a long age" — no payload at all is a
 * different sentence to the user than a payload from two hours ago, and the UI
 * says both differently.
 */
export function freshnessOf(payload, now = Date.now()) {
  const at = numberOr(payload?.at);
  if (at == null || at <= 0) return { state: 'unavailable', ageMs: null, at: null };
  const ageMs = Math.max(0, now - at);
  const stale = payload?.freshness === 'STALE';
  return { state: stale ? 'stale' : 'live', ageMs, at };
}

/** Compact "12 min / 3 h" age, in the units the label actually needs. */
export function ageLabel(ageMs) {
  if (!Number.isFinite(ageMs) || ageMs < 0) return null;
  const minutes = Math.floor(ageMs / 60_000);
  if (minutes < 1) return { unit: 'now', value: 0 };
  if (minutes < 60) return { unit: 'minute', value: minutes };
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return { unit: 'hour', value: hours };
  return { unit: 'day', value: Math.floor(hours / 24) };
}
