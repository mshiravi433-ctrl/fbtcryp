/* Constant-product 50/50 LP sensitivity only. Never an actual LP valuation. */
export function impermanentLoss(ratio) {
  const k =
    typeof ratio === "number" || typeof ratio === "string"
      ? Number(ratio)
      : NaN;
  if (!Number.isFinite(k) || k <= 0) return null;
  return (2 * Math.sqrt(k)) / (1 + k) - 1;
}
export function lpSensitivity({
  capitalUsd,
  relativePriceRatio,
  feesEarnedUsd = null,
  exitCostUsd = null,
} = {}) {
  const num = (v) =>
    v == null ||
    v === "" ||
    !["number", "string"].includes(typeof v) ||
    !Number.isFinite(Number(v))
      ? null
      : Number(v);
  const capital = num(capitalUsd),
    ratio = num(relativePriceRatio),
    fees = num(feesEarnedUsd),
    cost = num(exitCostUsd),
    il = ratio == null ? null : impermanentLoss(ratio);
  if (!(capital > 0) || il == null)
    return { ok: false, reason: "EXPLICIT_CAPITAL_AND_RATIO_REQUIRED" };
  // Token B held at a fixed unit price, token A changes by ratio. This is an
  // explicit pricing assumption, not a claim about a pair's current price.
  const holdValueUsd = (capital * (1 + ratio)) / 2,
    lpValueUsd = capital * Math.sqrt(ratio);
  return {
    ok: true,
    scenario: true,
    canExecute: false,
    ilPct: il * 100,
    holdValueUsd,
    lpValueUsd,
    relativeLossUsd: lpValueUsd - holdValueUsd,
    netAfterCostsUsd:
      fees != null && fees >= 0 && cost != null && cost >= 0
        ? lpValueUsd + fees - cost
        : null,
    assumptions: [
      "constant-product-50-50-full-range",
      "token-B-price-held-fixed",
      "no-depeg-contract-loss-or-price-oracle-risk",
      "not-concentrated-liquidity",
      "not-an-observed-position-or-forecast",
    ],
  };
}
