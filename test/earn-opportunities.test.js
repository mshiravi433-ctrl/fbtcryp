import { describe, expect, it } from 'vitest';
import {
  BOARD_LIMIT,
  MAX_PLAUSIBLE_APY_PCT,
  ageLabel,
  bestRate,
  earnRows,
  freshnessOf,
  projectFor,
  riskBand,
  sortRows,
  trustExplain
} from '../src/lib/earn/opportunities.js';

/**
 * EARN — LIVE BOARD, TESTED AGAINST THE THREE WAYS IT WOULD HURT SOMEBODY
 * ============================================================================
 * A yield board fails in three ways, and none of them shows up as a broken
 * render:
 *
 *   1. it shows a number it did not measure (a 0% row, a fabricated rate, an
 *      "unknown" split rendered as 100%);
 *   2. it ranks by the headline number, so the scam wins (a 4,000% pool at
 *      $30k of liquidity above a 6% pool at $80m);
 *   3. it presents yesterday's data as current.
 *
 * Each describe() below is one of those, with fixtures shaped like the rows
 * `/api/yields` actually emits (see server/yields.js): `apy`, `apyBase`,
 * `apyMean30d`, `tvlUsd`, `chain`, `project`, `symbol`, `exposure`, `ilRisk`.
 */

const pool = (over = {}) => ({
  id: over.id ?? `p-${Math.random().toString(36).slice(2, 8)}`,
  chain: 'Base',
  project: 'aave-v3',
  symbol: 'USDC',
  exposure: 'single',
  ilRisk: false,
  stablecoin: true,
  apy: 5.2,
  apyBase: 4.8,
  apyReward: 0.4,
  apyMean30d: 5.0,
  tvlUsd: 80_000_000,
  ...over
});

const payload = (pools = [], over = {}) => ({
  pools,
  venues: [],
  at: Date.now() - 5 * 60_000,
  freshness: 'LIVE',
  ...over
});

describe('1 · it never invents a number', () => {
  it('drops a row with no measured APY instead of rendering 0%', () => {
    const rows = earnRows(payload([pool({ apy: null }), pool({ apy: '' }), pool({ apy: 'N/A' })]));
    expect(rows).toEqual([]);
  });

  it('drops a row paying exactly nothing — that is not an opportunity', () => {
    expect(earnRows(payload([pool({ apy: 0 }), pool({ apy: -1 })]))).toEqual([]);
  });

  it('drops a row with no liquidity, because trust cannot be scored without size', () => {
    expect(earnRows(payload([pool({ tvlUsd: null }), pool({ tvlUsd: 0 })]))).toEqual([]);
  });

  it('trips its own wire above the plausible ceiling', () => {
    expect(earnRows(payload([pool({ apy: MAX_PLAUSIBLE_APY_PCT + 1, tvlUsd: 1e9 })]))).toEqual([]);
    expect(earnRows(payload([pool({ apy: MAX_PLAUSIBLE_APY_PCT - 1, tvlUsd: 1e9 })]))).toHaveLength(1);
  });

  it('keeps an unknown real/emission split unknown, never "100% real"', () => {
    const [row] = earnRows(payload([pool({ apyBase: null, apyReward: null })]));
    expect(row.realShare).toBeNull();
  });

  it('passes the split through when the feed does break it down', () => {
    const [row] = earnRows(payload([pool({ apy: 10, apyBase: 7.5 })]));
    expect(row.realShare).toBeCloseTo(0.75, 5);
  });

  it('returns a path we can navigate, never an outbound URL', () => {
    const [row] = earnRows(payload([pool()]));
    expect(row.route.startsWith('/')).toBe(true);
    expect(row.route).not.toMatch(/^https?:/);
  });

  it('drops a row whose token our own swap cannot buy', () => {
    expect(earnRows(payload([pool({ chain: 'Zora' }), pool({ symbol: 'NOTATOKEN' })]))).toEqual([]);
  });

  it('refuses a projection it cannot defend', () => {
    const [row] = earnRows(payload([pool()]));
    expect(projectFor(row, { amount: 0 })).toBeNull();
    expect(projectFor(row, { amount: 'N/A' })).toBeNull();
    expect(projectFor(row, { amount: 1000, days: 0 })).toBeNull();
    expect(projectFor(row, { amount: 1000, days: 4000 })).toBeNull();
    expect(projectFor({ apy: null }, { amount: 1000 })).toBeNull();
  });
});

describe('2 · it will not let the scam win the ranking', () => {
  const deep = pool({ id: 'deep', symbol: 'USDC', project: 'aave-v3', apy: 6, apyBase: 5.8, apyMean30d: 6, tvlUsd: 120_000_000 });
  const scam = pool({ id: 'scam', symbol: 'USDT', project: 'uniswap-v3', apy: 180, apyBase: 0.5, apyMean30d: 4, tvlUsd: 6_000_000, ilRisk: true, exposure: 'multi', stablecoin: false });

  it('trust order puts the deep, real, stable pool first', () => {
    const rows = earnRows(payload([scam, deep]), { sort: 'trust' });
    expect(rows[0].id).toBe('deep');
  });

  it('rate order is available — and the screen can say which one is on', () => {
    const rows = earnRows(payload([scam, deep]), { sort: 'rate' });
    expect(rows[0].id).toBe('scam');
  });

  it('a pair with impermanent-loss exposure is never "low" risk', () => {
    expect(riskBand(pool({ ilRisk: true, exposure: 'multi', tvlUsd: 5e8 }))).toBe('high');
  });

  it('a mostly-emission rate is a high-risk row', () => {
    expect(riskBand(pool({ apy: 20, apyBase: 2, apyMean30d: 20, tvlUsd: 5e8 }))).toBe('high');
  });

  it('a rate far above its own 30-day mean is flagged, not celebrated', () => {
    const spike = pool({ apy: 40, apyBase: 39, apyMean30d: 5, tvlUsd: 5e8 });
    const [row] = earnRows(payload([spike]));
    expect(row.trend?.direction).toBe('above');
    expect(row.risk).toBe('high');
  });

  it('"low" means all three of deep, real and single — nothing weaker', () => {
    expect(riskBand(pool())).toBe('low');
    /* $10m is not "high" — it is not deep enough for "low". The band that must
       never be reachable downward is medium, which is what this asserts. */
    expect(riskBand(pool({ tvlUsd: 10_000_000 }))).toBe('medium');
    expect(riskBand(pool({ tvlUsd: 4_000_000 }))).toBe('high');
    /* A 40% real share is money, just not mostly money — so a deep single-asset
       pool sits at medium. At 20% it stops being an income and starts being a
       programme, and that is the row the "high" band exists for. The 30-day mean
       is pinned to today's rate in both fixtures so the spike rule cannot be
       what the assertion is secretly measuring. */
    expect(riskBand(pool({ apy: 10, apyBase: 4, apyMean30d: 10, tvlUsd: 5e8 }))).toBe('medium');
    expect(riskBand(pool({ apy: 10, apyBase: 2, apyMean30d: 10, tvlUsd: 5e8 }))).toBe('high');
  });

  it('the same market listed twice is one row, and the deeper copy wins', () => {
    const rows = earnRows(payload([
      pool({ id: 'a', tvlUsd: 1_000_000 }),
      pool({ id: 'b', tvlUsd: 9_000_000 })
    ]));
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe('b');
  });

  it('sorts deterministically: equal scores fall back to liquidity', () => {
    const a = pool({ id: 'a', symbol: 'USDC', tvlUsd: 8_000_000 });
    const b = pool({ id: 'b', symbol: 'USDT', tvlUsd: 40_000_000 });
    const rows = earnRows(payload([a, b]), { sort: 'trust' });
    expect(rows[0].tvlUsd).toBeGreaterThanOrEqual(rows[1].tvlUsd);
  });

  it('explains the rank in the same four terms the score uses', () => {
    const [row] = earnRows(payload([pool()]));
    const explain = trustExplain(pool());
    expect(explain.score).toBe(row.score);
    expect(explain.parts.map((p) => p.key)).toEqual(['baseYield', 'tvl', 'realYield', 'stability']);
    expect(explain.parts.every((p) => typeof p.known === 'boolean')).toBe(true);
  });

  it('caps the board at a readable length', () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      pool({ id: `m${i}`, symbol: ['USDC', 'USDT', 'DAI', 'WETH'][i % 4], project: `proj-${i}`, tvlUsd: 10_000_000 + i }));
    expect(earnRows(payload(many)).length).toBeLessThanOrEqual(BOARD_LIMIT);
    expect(earnRows(payload(many), { limit: 3 })).toHaveLength(3);
  });
});

describe('3 · it never presents stale data as current', () => {
  it('marks every row of a STALE payload, not just a banner', () => {
    const rows = earnRows(payload([pool()], { freshness: 'STALE', at: Date.now() - 3 * 60 * 60_000 }));
    expect(rows.every((row) => row.stale === true)).toBe(true);
  });

  it('a live payload is not marked stale', () => {
    const rows = earnRows(payload([pool()]));
    expect(rows.every((row) => row.stale === false)).toBe(true);
  });

  it('no payload at all is "unavailable", which is not the same as stale', () => {
    expect(freshnessOf(null).state).toBe('unavailable');
    expect(freshnessOf({ at: 0 }).state).toBe('unavailable');
    expect(freshnessOf({ at: Date.now() - 1000, freshness: 'STALE' }).state).toBe('stale');
    expect(freshnessOf({ at: Date.now() - 1000 }).state).toBe('live');
  });

  it('measures the age it prints', () => {
    const now = Date.now();
    expect(ageLabel(30_000)).toEqual({ unit: 'now', value: 0 });
    expect(ageLabel(90_000)).toEqual({ unit: 'minute', value: 1 });
    expect(ageLabel(2 * 60 * 60_000)).toEqual({ unit: 'hour', value: 2 });
    expect(ageLabel(3 * 24 * 60 * 60_000)).toEqual({ unit: 'day', value: 3 });
    expect(ageLabel(NaN)).toBeNull();
    expect(freshnessOf({ at: now - 120_000 }, now).ageMs).toBe(120_000);
  });

  it('points at the best rate on the board, or at nothing', () => {
    expect(bestRate([])).toBeNull();
    const rows = earnRows(payload([
      pool({ id: 'low', apy: 4, apyBase: 4, apyMean30d: 4 }),
      pool({ id: 'high', apy: 9, apyBase: 8.8, apyMean30d: 9, symbol: 'USDT' })
    ]), { sort: 'trust' });
    expect(bestRate(rows).id).toBe('high');
  });

  it('projection is simple interest over the horizon and says so', () => {
    const [row] = earnRows(payload([pool({ apy: 10, apyBase: 10 })]));
    const thirty = projectFor(row, { amount: 1000, days: 30 });
    expect(thirty.profit).toBeCloseTo((1000 * 0.10 * 30) / 365, 6);
    expect(thirty.total).toBeCloseTo(1000 + thirty.profit, 6);
    expect(thirty.realProfit).toBeCloseTo(thirty.profit, 6);
    const year = projectFor(row, { amount: 1000, days: 365 });
    expect(year.profit).toBeCloseTo(100, 6);
  });

  it('a stale row produces a projection that still says stale', () => {
    const rows = earnRows(payload([pool()], { freshness: 'STALE' }));
    expect(projectFor(rows[0], { amount: 500, days: 7 }).stale).toBe(true);
  });

  it('sortRows does not mutate its input', () => {
    const rows = earnRows(payload([pool({ id: 'a' }), pool({ id: 'b', tvlUsd: 4e7 })]));
    const before = rows.map((r) => r.id);
    sortRows(rows, 'rate');
    expect(rows.map((r) => r.id)).toEqual(before);
  });
});
