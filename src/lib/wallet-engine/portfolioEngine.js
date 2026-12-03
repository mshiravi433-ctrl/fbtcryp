/**
 * FBT WALLET ENGINE — SMART PORTFOLIO ENGINE
 * ---------------------------------------------------------------------------
 * Turns a set of priced positions into the numbers a portfolio page needs:
 * allocation, concentration, realized/unrealized P&L, and performance.
 *
 * It builds on `costBasisEngine.computePnl` for the P&L and only adds the
 * distribution math (allocation shares, concentration risk, diversification).
 *
 * ─── HONESTY RULES ──────────────────────────────────────────────────────────
 * · `concentration` is computed from priced positions only, and reported as
 *   null when nothing is priced — a portfolio of unknowns is "unknown", not
 *   "diversified".
 * · `performancePct` needs BOTH a cost basis and a current value; otherwise
 *   it is null. The engine never divides by a missing basis to invent a %.
 */

import { computePnl } from './costBasisEngine.js';
import { describePnlDisclosure } from './pnlDisclosure.js';

export const PORTFOLIO_SCHEMA = 'fbt.portfolio.v1';

const num = (v) => (v === null || v === undefined || v === '' || typeof v === 'boolean'
  ? null
  : (Number.isFinite(Number(v)) ? Number(v) : null));

/**
 * Compute a portfolio snapshot from a set of positions and a price map.
 * `positions` may come straight from `computePnl().positions` or be raw
 * `{ asset, amount, priceUsd, costBasis }` rows.
 */
export function portfolioSnapshot(positions = [], { priceMap = null } = {}) {
  const rows = (Array.isArray(positions) ? positions : []).map((p) => {
    const price = num(p.priceUsd ?? priceMap?.[p.asset]);
    const amount = num(p.amount) ?? 0;
    const value = amount > 0 && price != null ? amount * price : null;
    return {
      asset: String(p.asset || p.symbol || '?').toUpperCase(),
      amount,
      priceUsd: price,
      valueUsd: value,
      costBasis: num(p.costBasis) ?? null
    };
  });

  const priced = rows.filter((r) => r.valueUsd != null);
  const totalUsd = priced.reduce((s, r) => s + r.valueUsd, 0);
  const costBasisTotal = rows.every((r) => r.costBasis != null)
    ? rows.reduce((s, r) => s + r.costBasis, 0)
    : null;

  const allocation = priced.map((r) => ({
    asset: r.asset,
    valueUsd: r.valueUsd,
    weightPct: totalUsd > 0 ? (r.valueUsd / totalUsd) * 100 : 0
  })).sort((a, b) => b.weightPct - a.weightPct);

  /* Concentration = share of the single largest priced position. */
  const concentrationPct = allocation.length ? allocation[0].weightPct : null;

  /*
   * `?? 0` here would undo the fix one layer up: computePnl now returns null
   * when a sale had no price, and coercing that to 0 at the portfolio boundary
   * would print "you have realized nothing" instead of "we do not know what
   * you realized". Zero and unknown are different answers.
   *
   * `undefined` (the caller did not pass a P&L at all) is still 0 — that is a
   * portfolio with no sales, which IS a real zero. Only an explicit null means
   * unknown.
   */
  const realized = positions.realizedTotal === undefined
    ? 0
    : num(positions.realizedTotal);
  const unrealized = rows.every((r) => r.valueUsd != null && r.costBasis != null)
    ? rows.reduce((s, r) => s + (r.valueUsd - r.costBasis), 0)
    : null;

  const performancePct = costBasisTotal != null && costBasisTotal > 0
    ? ((totalUsd - costBasisTotal) / costBasisTotal) * 100
    : null;

  return {
    schema: PORTFOLIO_SCHEMA,
    totalUsd,
    pricedCount: priced.length,
    totalCount: rows.length,
    partial: priced.length > 0 && priced.length < rows.length,
    allocation,
    concentrationPct,
    costBasisTotal,
    realizedPnl: realized,
    unrealizedPnl: unrealized,
    performancePct,
    /* True when ANY input to the totals was unknown. Carried out of the
       snapshot so a screen cannot render a confident number that this engine
       already knows is incomplete. */
    incomplete: positions.incomplete === true || unrealized == null
  };
}

/** Concentration risk band from the largest single position's weight. */
export function concentrationRisk(concentrationPct) {
  const c = num(concentrationPct);
  if (c == null) return { level: 'unknown', weightPct: null };
  if (c >= 60) return { level: 'high', weightPct: c };
  if (c >= 35) return { level: 'medium', weightPct: c };
  return { level: 'low', weightPct: c };
}

/** Convenience: positions + price map → full portfolio + risk in one call. */
export function analyzePortfolio(lots = [], priceMap = {}, realized = []) {
  /* `realized` is the list of sale events (`applyTrade().event`). It is the
     ONLY way realized P&L can reach a portfolio: the lots that carried the
     gain are gone by the time this runs. Third argument, so every existing
     two-argument call keeps working. */
  const pnl = computePnl(lots, priceMap, realized);
  /* `computePnl().positions` carries `marketValue` but not `priceUsd`, and
     `portfolioSnapshot` re-derives value from `priceUsd ?? priceMap[asset]`.
     Passing an empty price map here therefore threw away a price the caller
     DID provide — every position came back unpriced and `unrealizedPnl` was
     null even though P&L knew the price. The map is passed through now. */
  const snapshot = portfolioSnapshot(
    pnl.positions.map((p) => ({ ...p, priceUsd: p.marketValue != null && p.amount > 0 ? p.marketValue / p.amount : null })),
    { priceMap }
  );
  return {
    ...snapshot,
    realizedPnl: pnl.realizedTotal,
    unrealizedPnl: pnl.unrealizedTotal,
    netPnl: pnl.netTotal,
    realizedByAsset: pnl.realizedByAsset,
    oversold: pnl.oversold,
    concentration: concentrationRisk(snapshot.concentrationPct),
    incomplete: pnl.incomplete === true || snapshot.incomplete === true,
    /*
     * ─── THE CAVEATS TRAVEL WITH THE NUMBER ──────────────────────────────────
     * Phase 3 taught the engine to SAY what is missing (`oversold[]`,
     * `unpricedRealizations[]`, `incomplete`), but every surface downstream had
     * to re-derive the sentences from those fields — so in practice none did,
     * and the wallet showed a P&L with no caveat. Attaching the disclosure to
     * the result makes the honest reading part of the value rather than
     * something a caller has to remember to ask for.
     */
    disclosure: describePnlDisclosure({ ...pnl, incomplete: pnl.incomplete === true || snapshot.incomplete === true })
  };
}
