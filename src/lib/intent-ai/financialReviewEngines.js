/* Cross-engine computations; all inputs must come from measured evidence or
 * explicitly entered model assumptions. No candles, prices or costs generated. */
import { finite, financialExposures } from "./financialReview.js";
import {
  buildStressLegs,
  runCrash,
  runStableDepeg,
  runLiquidityFreeze,
  runCorrelationOne,
} from "../risk/stressTests.js";
import { backtestStrategy, getStrategy } from "./autonomy/strategyKit.js";
export function buildFinancialStress({
  portfolio,
  markets = [],
  history,
  accounts,
} = {}) {
  const holdings = portfolio.rows
    .filter((r) => r.valueUsd > 0)
    .map((r) => ({ ...r, value: r.valueUsd }));
  if (!holdings.length)
    return { status: "unavailable", scenarios: [], positionShocks: [] };
  const legs = buildStressLegs({
    holdings,
    markets,
    total: portfolio.pricedSubtotalUsd,
  });
  const scenarios = [
    runCrash({ legs, dropPct: -20 }),
    runStableDepeg({ legs, depthPct: -3 }),
    runLiquidityFreeze({ legs, spreadBps: 400 }),
    runCorrelationOne({
      legs,
      dropPct: -15,
      bookSigmaPct:
        history?.annualizedVolatilityPct != null
          ? history.annualizedVolatilityPct / Math.sqrt(365)
          : null,
    }),
  ];
  const positionShocks = (accounts?.positions || []).map((p) => ({
    id: p.id,
    symbol: p.symbol,
    adverseMovePct: 10,
    liquidatedUnderAssumption:
      p.liquidationDistancePct == null ? null : p.liquidationDistancePct <= 10,
    collateralAtRiskUsd: p.collateralUsd,
    model:
      "independent-10%-adverse-price-move-per-position; no shared-margin-netting",
  }));
  return {
    status: "modeled",
    scope: portfolio.complete ? "observed-wallet-only" : "priced-subset-only",
    scenarios,
    positionShocks,
    assumptions: [
      "fixed-bucket-betas-not-measured-betas",
      "stable-assumed-flat-except-depeg-scenario",
      "liquidity-haircut-400bps-assumption",
      "not-a-forecast",
      "positions-not-added-to-wallet-capital",
    ],
  };
}
export function evidenceBacktest({
  series = [],
  strategyId = "ema-cross",
  capitalUsd,
  feeBps,
  slippageBps,
  now = Date.now(),
} = {}) {
  const capital = finite(capitalUsd),
    fee = finite(feeBps),
    slip = finite(slippageBps);
  if (
    !(capital > 0) ||
    fee == null ||
    slip == null ||
    fee < 0 ||
    slip < 0 ||
    fee > 1000 ||
    slip > 1000
  )
    return {
      ok: false,
      reason: "EXPLICIT_CAPITAL_AND_COST_ASSUMPTIONS_REQUIRED",
    };
  if (!["ema-cross", "rsi-reversion"].includes(strategyId))
    return { ok: false, reason: "UNSUPPORTED_STRATEGY" };
  const seen = new Set(),
    candles = [];
  for (const p of series) {
    const t = finite(p?.t),
      close = finite(p?.c);
    if (
      t == null ||
      !(close > 0) ||
      t > now ||
      p.offline ||
      ["stale", "offline"].includes(p.dataProvenance)
    )
      return { ok: false, reason: "INVALID_HISTORY" };
    const day = Math.floor(t / 86400000);
    if (seen.has(day)) return { ok: false, reason: "DUPLICATE_DAILY_HISTORY" };
    seen.add(day);
    candles.push({ time: day * 86400000, close });
  }
  candles.sort((a, b) => a.time - b.time);
  if (
    candles.length < 35 ||
    now - candles.at(-1).time > 2 * 86400000 ||
    candles.some((c, i) => i > 0 && c.time - candles[i - 1].time !== 86400000)
  )
    return { ok: false, reason: "FRESH_CONTIGUOUS_35_DAILY_CLOSES_REQUIRED" };
  const strategy = { ...getStrategy(strategyId), timeframeMinutes: 1440 };
  const result = backtestStrategy({
    strategy,
    candles,
    initialUsd: capital,
    feePct: fee / 100,
    slippagePct: slip / 100,
    warmup: 30,
  });
  if (!result.ok) return result;
  const start = candles[30],
    end = candles.at(-1),
    benchmarkFinalUsd =
      (capital * (1 - (fee + slip) / 10000) * end.close) / start.close;
  return {
    ok: true,
    isSimulation: true,
    canExecute: false,
    strategyId,
    timeframe: "daily",
    dataBasis: "observed-daily-closes-only; no invented OHLC",
    startAt: start.time,
    endAt: end.time,
    capitalUsd: capital,
    feeBps: fee,
    slippageBps: slip,
    result: {
      finalUsd: result.finalUsd,
      returnPct: result.returnPct,
      maxDrawdownPct: result.maxDrawdownPct,
      trades: result.trades,
      winRatePct: result.winRatePct,
      openAtEnd: result.openAtEnd,
      equityCurve: result.equityCurve.slice(-90),
    },
    benchmark: {
      id: "buy-hold-same-window",
      finalUsd: benchmarkFinalUsd,
      returnPct: (benchmarkFinalUsd / capital - 1) * 100,
    },
    assumptions: [
      "user-entered-fees-and-slippage-not-quotes",
      "marked-to-market-not-liquidated-at-end",
      "entry-benchmark-fees-included",
      "no-tax-no-gas-no-cashflows",
      "daily-version-not-hourly-live-strategy",
      "not-a-forecast",
    ],
  };
}
export function evaluateAllocationPolicy(
  portfolio,
  targets,
  { maxAssetPct, minReservePct, reserveKeys = [] } = {},
) {
  const cap = finite(maxAssetPct),
    floor = finite(minReservePct);
  if (
    cap == null ||
    floor == null ||
    cap <= 0 ||
    cap > 100 ||
    floor < 0 ||
    floor > 100 ||
    !Array.isArray(reserveKeys) ||
    reserveKeys.some((k) => !portfolio.rows.some((r) => r.key === k))
  )
    return { ok: false, reason: "EXPLICIT_VALID_POLICY_REQUIRED" };
  if (!portfolio.complete || portfolio.totalValueUsd <= 0)
    return { ok: false, reason: "COMPLETE_PORTFOLIO_REQUIRED" };
  const weights = portfolio.rows.map((row) => ({
    ...row,
    valueUsd:
      (portfolio.totalValueUsd * (finite(targets[row.key]) ?? NaN)) / 100,
  }));
  if (
    weights.some((r) => !Number.isFinite(r.valueUsd) || r.valueUsd < 0) ||
    Math.abs(
      weights.reduce((s, r) => s + r.valueUsd, 0) - portfolio.totalValueUsd,
    ) > 0.01
  )
    return { ok: false, reason: "VALID_TARGETS_REQUIRED" };
  const exposure = financialExposures({ ...portfolio, rows: weights }),
    violations = exposure.assets
      .filter((a) => a.weightPct > cap + 0.00001)
      .map((a) => ({
        code: "ASSET_CAP",
        asset: a.id,
        actualPct: a.weightPct,
        limitPct: cap,
      }));
  const reservePct = portfolio.rows
    .filter((r) => reserveKeys.includes(r.key))
    .reduce((s, r) => s + Number(targets[r.key]), 0);
  if (reservePct < floor)
    violations.push({
      code: "RESERVE_FLOOR",
      actualPct: reservePct,
      limitPct: floor,
    });
  return {
    ok: true,
    compliant: !violations.length,
    violations,
    reservePct,
    maxAssetPct: cap,
    minReservePct: floor,
    canExecute: false,
  };
}
export function financialAutonomySnapshot(engine) {
  if (!engine?.snapshot) return null;
  const s = engine.snapshot(),
    rules = engine.rules || {};
  return {
    scope: "local-browser-engine-only",
    mode: ["PAPER", "ARMED", "LIVE"].includes(s.mode) ? s.mode : "UNKNOWN",
    running: s.running === true,
    automations: (s.automations || []).slice(0, 30).map((a) => ({
      id: a.id,
      strategyId: a.strategyId,
      asset: a.asset,
      stakeUsd: finite(a.stakeUsd),
      active: a.active === true,
    })),
    pendingCount: (s.pendingRuns || []).length,
    limits: {
      maxDailyLossPct: finite(rules.maxDailyLossPct),
      maxDrawdownPct: finite(rules.maxDrawdownPct),
      maxPositionSharePct: finite(rules.maxPositionSharePct),
      maxOpenPositions: finite(rules.maxOpenPositions),
    },
    canExecute: false,
    requiresWalletSignature: true,
  };
}
export function explicitGoalProgress(
  goal,
  { allocatedValueUsd, allocatedValue, now = Date.now() } = {},
) {
  const currency = String(goal.currency || "");
  const value = finite(
      allocatedValue ?? (currency === "USD" ? allocatedValueUsd : null),
    ),
    target = finite(goal.targetAmount),
    start = finite(goal.startingCapital),
    date = finite(goal.targetDate);
  if (
    value == null ||
    value < 0 ||
    !(target > 0) ||
    !(start >= 0) ||
    date == null
  )
    return { ok: false, reason: "EXPLICIT_ALLOCATED_VALUE_REQUIRED" };
  return {
    ok: true,
    goalId: goal.id,
    currency,
    currentAllocatedValue: value,
    targetAmount: target,
    remainingAmount: Math.max(0, target - value),
    targetProgressPct: (value / target) * 100,
    daysRemaining: Math.max(0, Math.ceil((date - now) / 86400000)),
    valueChangeSinceStart: value - start,
    notProfit: true,
    scope: "user-specified-allocation-not-auto-assigned-wallet",
  };
}
