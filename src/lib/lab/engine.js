/**
 * Lab calculation engine.
 *
 * Pure functions, no React, no network. Anything in Lab that needs to compute
 * P&L, drawdown, Sharpe, backtest results, LP impermanent loss, etc. routes
 * through this file so the math is in one auditable place.
 *
 * Why centralised: the screens (Paper Trade, Strategy Lab, What-If, Compare
 * Portfolios) all show numbers that must agree. If each page has its own
 * P&L formula, a user running the same trade in two places will see two
 * answers and assume the app is broken.
 */

/* ─── helpers ─────────────────────────────────────────────────────────────── */

export const rand = (seed) => {
  // Deterministic pseudo-random for reproducible backtests (so a Strategy Lab
  // re-run gives the same result the user saw yesterday).
  let s = seed | 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) | 0;
    return ((s >>> 0) % 100000) / 100000;
  };
};

export const pct = (n) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;

/* ─── backtest engine ───────────────────────────────────────────────────────
   Runs a strategy over a synthetic price series. The series is generated with
   a seeded random walk so re-running a strategy gives the same numbers
   (deterministic, which is what a "Backtest" panel has to be). */

export function generatePriceSeries(
  days = 365,
  startPrice = 100,
  seed = 42,
  vol = 0.03
) {
  const r = rand(seed);
  const out = [{ t: 0, price: startPrice }];
  for (let i = 1; i <= days; i++) {
    const drift = 0.0003; // slight upward drift so the curve doesn't always crash
    const shock = (r() - 0.5) * 2 * vol;
    const next = out[i - 1].price * (1 + drift + shock);
    out.push({ t: i, price: Math.max(1, next) });
  }
  return out;
}

export function rsi(series, period = 14) {
  if (series.length < period + 1) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = series.length - period; i < series.length; i++) {
    const diff = series[i].price - series[i - 1].price;
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  if (losses === 0) return gains === 0 ? 50 : 100;
  const rs = gains / losses;
  return 100 - 100 / (1 + rs);
}

export function sma(series, period) {
  const slice = series.slice(-period);
  if (slice.length === 0) return 0;
  return slice.reduce((s, p) => s + p.price, 0) / slice.length;
}

export function maxDrawdown(equity) {
  let peak = equity[0];
  let maxDd = 0;
  for (const v of equity) {
    if (v > peak) peak = v;
    const dd = (peak - v) / peak;
    if (dd > maxDd) maxDd = dd;
  }
  return maxDd * 100; // %
}

export function sharpeRatio(returns, rf = 0, periodsPerYear = 365) {
  if (returns.length === 0) return 0;
  const mean = returns.reduce((s, r) => s + r, 0) / returns.length;
  const variance =
    returns.reduce((s, r) => s + (r - mean) ** 2, 0) / returns.length;
  const std = Math.sqrt(variance);
  if (!std) return 0;
  return ((mean - rf) / std) * Math.sqrt(periodsPerYear); // annualised
}

/**
 * Run a backtest over a synthetic series.
 * @param {Object} rules - { rsiBelow, priceAboveMa, action: 'buy'|'sell', sizePct, stopLoss, takeProfit }
 * @param {Object} opts - { days, startPrice, seed, initialCash }
 * @returns {Object} backtest result
 */
export function runBacktest(rules, opts = {}) {
  const {
    days = 365,
    startPrice = 100,
    seed = 42,
    initialCash = 10000,
    feeBps = 10,
    slippageBps = 5
  } = opts;
  const valid = [
    days,
    startPrice,
    initialCash,
    feeBps,
    slippageBps,
    rules?.sizePct,
    rules?.stopLoss,
    rules?.takeProfit
  ].every(Number.isFinite);
  if (
    !valid ||
    days < 1 ||
    days > 3650 ||
    startPrice <= 0 ||
    initialCash <= 0 ||
    feeBps < 0 ||
    feeBps > 1000 ||
    slippageBps < 0 ||
    slippageBps > 1000 ||
    rules.sizePct <= 0 ||
    rules.sizePct > 100 ||
    rules.stopLoss <= 0 ||
    rules.takeProfit <= 0
  )
    throw new Error('INVALID_SIMULATION_INPUT');
  const series = generatePriceSeries(Math.floor(days), startPrice, seed);
  const warmup = rules.priceAboveMa ? 200 : rules.rsiBelow ? 15 : 1;
  const fee = feeBps / 10000,
    slip = slippageBps / 10000;
  let cash = initialCash,
    position = 0,
    entry = 0,
    cost = 0,
    entryAt = null,
    totalFees = 0;
  const trades = [],
    equity = [initialCash];
  const close = (price, time) => {
    const fill = price * (1 - slip),
      gross = position * fill,
      exitFee = gross * fee;
    const proceeds = gross - exitFee;
    totalFees += exitFee;
    cash += proceeds;
    trades.push({
      entry,
      exit: fill,
      entryAt,
      exitAt: time,
      pnl: proceeds - cost,
      pnlPct: (proceeds / cost - 1) * 100
    });
    position = 0;
  };
  for (let i = warmup; i < series.length; i++) {
    // Signals use only the PREVIOUS close; never fill at a close used to decide.
    const history = series.slice(0, i),
      price = series[i].price;
    if (!position) {
      if (
        (!rules.rsiBelow || rsi(history) < rules.rsiBelow) &&
        (!rules.priceAboveMa || history.at(-1).price > sma(history, 200))
      ) {
        cost = (cash * rules.sizePct) / 100;
        entry = price * (1 + slip);
        entryAt = series[i].t;
        position = cost / (entry * (1 + fee));
        totalFees += position * entry * fee;
        cash -= cost;
      }
    } else {
      const change = (price / entry - 1) * 100;
      if (change <= -rules.stopLoss || change >= rules.takeProfit)
        close(price, series[i].t);
    }
    equity.push(cash + position * price);
  }
  if (position) {
    close(series.at(-1).price, series.at(-1).t);
    equity[equity.length - 1] = cash;
  }
  const returns = equity.slice(1).map((v, i) => v / equity[i] - 1);
  const benchmarkStart = series[warmup]?.price;
  const benchmarkReturnPct = benchmarkStart
    ? ((series.at(-1).price * (1 - slip) * (1 - fee)) /
        (benchmarkStart * (1 + slip) * (1 + fee)) -
        1) *
      100
    : 0;
  return {
    source: 'synthetic',
    seed,
    feeBps,
    slippageBps,
    totalFees: +totalFees.toFixed(2),
    warmup,
    periodDays: Math.floor(days),
    evaluatedDays: Math.max(0, series.length - warmup),
    startPrice,
    endPrice: series.at(-1).price,
    initialCash,
    finalCash: +cash.toFixed(2),
    returnPct: +((cash / initialCash - 1) * 100).toFixed(2),
    winRate: trades.length
      ? Math.round(
          (trades.filter((t) => t.pnl > 0).length / trades.length) * 100
        )
      : 0,
    trades: trades.length,
    maxDrawdown: +maxDrawdown(equity).toFixed(2),
    sharpe: +sharpeRatio(returns).toFixed(2),
    sharpeDefined: returns.length > 1 && new Set(returns).size > 1,
    benchmarkReturnPct: +benchmarkReturnPct.toFixed(2),
    equity,
    tradesList: trades.slice(0, 10)
  };
}

/* Same seeded path per asset across A/B; full weights, no hidden 50% cash.
 * Drawdown is measured on each portfolio's own equity, never randomised. */
export function comparePortfolios(
  allocationsA,
  allocationsB,
  days = 180,
  seed = 7,
  initialCash = 10000
) {
  if (!Number.isFinite(initialCash) || initialCash <= 0)
    throw new Error('INVALID_SIMULATION_INPUT');
  if (!Number.isInteger(days) || days < 1 || days > 3650)
    throw new Error('INVALID_SIMULATION_INPUT');
  const assets = [
    ...new Set([...Object.keys(allocationsA), ...Object.keys(allocationsB)])
  ];
  const paths = Object.fromEntries(
    assets.map((asset) => [
      asset,
      ['USDC', 'USDT', 'USD', 'CASH'].includes(asset.toUpperCase())
        ? Array.from({ length: days + 1 }, (_, t) => ({ t, price: 100 }))
        : generatePriceSeries(
            days,
            100,
            hashSeed(`${seed}:${asset}`),
            asset === 'GOLD' ? 0.012 : asset === 'STOCKS' ? 0.018 : 0.04
          )
    ])
  );
  const walk = (allocations) => {
    const weights = Object.values(allocations);
    const sum = weights.reduce((a, b) => a + b, 0);
    if (!weights.every((w) => Number.isFinite(w) && w >= 0) || sum > 100.00001)
      throw new Error('INVALID_ALLOCATION');
    const series = Array.from(
      { length: days + 1 },
      (_, i) =>
        initialCash *
        ((100 - sum) / 100 +
          Object.entries(allocations).reduce(
            (v, [asset, w]) =>
              v + ((w / 100) * paths[asset][i].price) / paths[asset][0].price,
            0
          ))
    );
    const final = series.at(-1);
    return {
      allocations,
      final: +final.toFixed(2),
      returnPct: +((final / initialCash - 1) * 100).toFixed(2),
      drawdown: +maxDrawdown(series).toFixed(2),
      cashWeight: 100 - sum,
      series
    };
  };
  const a = walk(allocationsA),
    b = walk(allocationsB);
  return {
    a,
    b,
    source: 'synthetic',
    seed,
    series: a.series.map((price, t) => ({ t, price }))
  };
}

function hashSeed(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h) || 1;
}

/* ─── risk / reward ────────────────────────────────────────────────────────── */

export function calcPositionSize({
  capital,
  riskPct,
  stopLossPct,
  entryPrice,
  takeProfitPct = stopLossPct * 3
}) {
  if (
    ![capital, riskPct, stopLossPct, entryPrice, takeProfitPct].every(
      Number.isFinite
    ) ||
    capital <= 0 ||
    riskPct <= 0 ||
    stopLossPct <= 0 ||
    entryPrice <= 0 ||
    takeProfitPct < 0
  )
    return {
      qty: 0,
      positionValue: 0,
      potentialLoss: 0,
      potentialProfit: 0,
      rrRatio: 0,
      valid: false
    };
  const riskAmount = capital * (riskPct / 100);
  const positionValue = riskAmount / (stopLossPct / 100);
  const qty = positionValue / entryPrice;
  const potentialLoss = riskAmount;
  const potentialProfit = (positionValue * takeProfitPct) / 100;
  return {
    qty: +qty.toFixed(6),
    positionValue: +positionValue.toFixed(2),
    potentialLoss: +potentialLoss.toFixed(2),
    potentialProfit: +potentialProfit.toFixed(2),
    rrRatio: takeProfitPct / stopLossPct,
    valid: true
  };
}

/* ─── DeFi math ────────────────────────────────────────────────────────────── */

export function calcLendingEarnings(principal, apyPct, days) {
  const r = apyPct / 100;
  const years = days / 365;
  return +(principal * r * years).toFixed(2);
}

export function calcLpImpermanentLoss(priceChangePct) {
  // Classic IL formula for a 50/50 constant-product pool.
  const k = Math.sqrt(1 + priceChangePct / 100);
  return +(((2 * k) / (1 + k * k) - 1) * -100).toFixed(2);
}

export function calcLpNetReturn(principal, apyPct, days, priceChangePct) {
  const earnings = calcLendingEarnings(principal, apyPct, days);
  // Constant-product 50/50 pool: one asset changes, the other stays in USD.
  // IL is relative to holding, not an extra source of profit. Net is vs deposit.
  return +(
    earnings +
    principal * Math.sqrt(1 + priceChangePct / 100) -
    principal
  ).toFixed(2);
}

/* ─── what-if impact ────────────────────────────────────────────────────────
   Applies a list of shocks to a portfolio and reports the net effect. Shocks
   are { coin, pct } where pct is the price change (e.g. -30 for -30%). */

export function applyWhatIf(portfolio, shocks) {
  let totalImpact = 0;
  const details = [];
  for (const [coin, allocPct] of Object.entries(portfolio.allocations || {})) {
    const shock = shocks.find((s) => s.coin === coin);
    const pct = shock?.pct ?? 0;
    const impact = (allocPct / 100) * pct;
    totalImpact += impact;
    details.push({ coin, allocPct, pct, impact });
  }
  return { totalImpact: +totalImpact.toFixed(2), details };
}

/** Largest remainder rounding to tenths: normalisation always totals 100.0%. */
export function normalizeLabAllocation(allocations) {
  const entries = Object.entries(allocations);
  const total = entries.reduce((sum, [, v]) => sum + v, 0);
  if (!entries.every(([, v]) => Number.isFinite(v) && v >= 0) || total <= 0)
    return null;
  const rows = entries.map(([key, v]) => ({
    key,
    exact: (v / total) * 1000,
    units: Math.floor((v / total) * 1000)
  }));
  let remaining = 1000 - rows.reduce((sum, r) => sum + r.units, 0);
  const ranked = [...rows].sort(
    (a, b) => b.exact - b.units - (a.exact - a.units)
  );
  for (let i = 0; i < remaining; i++) ranked[i % ranked.length].units++;
  return Object.fromEntries(rows.map((r) => [r.key, r.units / 10]));
}
