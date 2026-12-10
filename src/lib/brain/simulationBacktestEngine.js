/**
 * FBT INTENT OS — Simulation & Backtesting Engine (Section 10)
 * ---------------------------------------------------------------------------
 * Quantitative sandbox to test and validate financial strategies before live execution.
 *
 * Capabilities:
 *   1. Backtesting             (Historical candle simulation & telemetry)
 *   2. Paper Trading           (Virtual balances, real-time fills, virtual PnL)
 *   3. Strategy Comparison     (Side-by-side benchmark of multiple strategies)
 *   4. Monte Carlo Simulation  (500+ stochastic return paths & percentile ranges)
 *   5. Drawdown Analysis       (Max DD, average recovery duration, underwater curve)
 *   6. Risk/Reward Analysis    (Sharpe, Sortino, Win/Loss ratio, Expectancy)
 *   7. Gas Cost Estimation     (L1/L2 gas consumption impact on net yield)
 *   8. Slippage Estimation     (AMM pool depth non-linear price impact)
 *   9. Liquidity Analysis      (Max executable size without market disruption)
 *  10. Strict Isolation        (isSimulation: true, strictly distinct from real trades)
 */

export const SIMULATION_SCHEMA = 'fbt.strategy-simulation.v1';

/**
 * 1. Historical Strategy Backtest
 */
export function runBacktest({
  strategyId = 'TREND_FOLLOWING_EMA',
  candles = [], // Array of { time, open, high, low, close, volume }
  initialCapitalUsd,
  feeBps,
  slippageBps
} = {}) {
  const unavailable = reason => ({ok:false, status:'unavailable', reason,
    isSimulation:true, mode:'BACKTEST', strategyId, totalReturnPct:null,
    maxDrawdownPct:null, finalEquityUsd:null, tradesSample:[], equityCurveSample:[]});
  if (![initialCapitalUsd, feeBps, slippageBps].every(Number.isFinite) ||
      initialCapitalUsd <= 0 || feeBps < 0 || slippageBps < 0 || feeBps > 1000 || slippageBps > 1000)
    return unavailable('EXPLICIT_CAPITAL_AND_COST_ASSUMPTIONS_REQUIRED');
  if (!['TREND_FOLLOWING_EMA','MEAN_REVERSION_BB'].includes(strategyId))
    return unavailable('UNSUPPORTED_STRATEGY');
  if (!Array.isArray(candles) || candles.length < 25 || candles.length > 5000)
    return unavailable('HISTORICAL_CANDLES_REQUIRED');
  if (candles.some((c,i) => !c || !Number.isFinite(c.time) || c.time < 1e12 || c.time > Date.now()+60000 ||
      !Number.isFinite(c.close) || c.close <= 0 || c.offline || c.synthetic || c.stale ||
      (i > 0 && c.time <= candles[i-1].time)))
    return unavailable('INVALID_OR_UNORDERED_CANDLES');
  // Caller-supplied historical closes; provenance is NOT verified by this legacy API.
  // Require regular spacing before annualizing. Do not silently invent missing periods.
  const step = candles[1].time - candles[0].time;
  if (candles.some((c,i) => i && Math.abs(c.time-candles[i-1].time-step)>step*0.05))
    return unavailable('NONCONTIGUOUS_CANDLES');
  const periodsPerYear = 365.25 * 86400000 / step;

  let capital = initialCapitalUsd;
  let position = 0; // units of asset held
  let entryCost = 0;
  const trades = [];
  const equityCurve = [{ time: candles[20].time, equity: capital }];
  let peakCapital = capital;
  let maxDrawdownPct = 0;

  // Simple EMA calculation helper
  const closes = candles.map((c) => c.close);
  const calcEMA = (data, p) => {
    const k = 2 / (p + 1);
    const ema = [data[0]];
    for (let i = 1; i < data.length; i++) {
      ema.push(data[i] * k + ema[i - 1] * (1 - k));
    }
    return ema;
  };

  const fastEMA = calcEMA(closes, 9);
  const slowEMA = calcEMA(closes, 21);

  for (let i = 21; i < candles.length; i++) {
    const currentPrice = candles[i].close;
    const time = candles[i].time;

    // Signal logic:
    // Buy when Fast EMA crosses above Slow EMA
    // Sell when Fast EMA crosses below Slow EMA
    // Trade on the NEXT bar after the signal, not at a close before it is known.
    const j = i - 1;
    const window = closes.slice(j-19,j+1);
    const mean = window.reduce((sum,v)=>sum+v,0)/window.length;
    const sigma = Math.sqrt(window.reduce((sum,v)=>sum+(v-mean)**2,0)/window.length);
    const buySignal = strategyId === 'MEAN_REVERSION_BB'
      ? closes[j] < mean - 2*sigma
      : fastEMA[j] > slowEMA[j] && fastEMA[j-1] <= slowEMA[j-1];
    const sellSignal = strategyId === 'MEAN_REVERSION_BB'
      ? closes[j] >= mean
      : fastEMA[j] < slowEMA[j] && fastEMA[j-1] >= slowEMA[j-1];

    if (buySignal && position === 0 && capital > 50) {
      const execPrice = currentPrice * (1 + slippageBps / 10000);
      const feeCost = capital * (feeBps / 10000);
      entryCost = capital;
      const investable = capital - feeCost;
      position = investable / execPrice;
      capital = 0;

      trades.push({
        id: `t_${trades.length + 1}`,
        type: 'BUY',
        time,
        price: Math.round(execPrice * 100) / 100,
        feeUsd: Math.round(feeCost * 100) / 100,
        isSimulation: true
      });
    } else if (sellSignal && position > 0) {
      const execPrice = currentPrice * (1 - slippageBps / 10000);
      const gross = position * execPrice;
      const feeCost = gross * (feeBps / 10000);
      capital = gross - feeCost;

      const pnlUsd = capital - entryCost;
      const pnlPct = ((capital-entryCost) / entryCost) * 100;

      trades.push({
        id: `t_${trades.length + 1}`,
        type: 'SELL',
        time,
        price: Math.round(execPrice * 100) / 100,
        pnlUsd: Math.round(pnlUsd * 100) / 100,
        pnlPct: Math.round(pnlPct * 100) / 100,
        feeUsd: Math.round(feeCost * 100) / 100,
        isSimulation: true
      });

      position = 0;
    }

    const currentTotalEquity = capital + (position * currentPrice);
    if (currentTotalEquity > peakCapital) peakCapital = currentTotalEquity;
    const currentDrawdown = ((peakCapital - currentTotalEquity) / peakCapital) * 100;
    if (currentDrawdown > maxDrawdownPct) maxDrawdownPct = currentDrawdown;

    equityCurve.push({
      time,
      equity: Math.round(currentTotalEquity * 100) / 100,
      drawdownPct: Math.round(currentDrawdown * 10) / 10
    });
  }

  // Final mark to market
  const lastClose = candles[candles.length - 1].close;
  const finalEquity = capital + (position * lastClose);
  const totalReturnPct = Math.round(((finalEquity - initialCapitalUsd) / initialCapitalUsd) * 1000) / 10;

  // Win rate and stats
  const completedRounds = trades.filter((t) => t.type === 'SELL');
  const winningTrades = completedRounds.filter((t) => (t.pnlUsd || 0) > 0);
  const winRatePct = completedRounds.length > 0
    ? Math.round((winningTrades.length / completedRounds.length) * 1000) / 10
    : null;

  const totalGain = winningTrades.reduce((acc, t) => acc + t.pnlUsd, 0);
  const losingTrades = completedRounds.filter((t) => (t.pnlUsd || 0) <= 0);
  const totalLoss = Math.abs(losingTrades.reduce((acc, t) => acc + t.pnlUsd, 0));
  const profitFactor = totalLoss > 0 ? Math.round((totalGain / totalLoss) * 100) / 100 : null;

  // Sharpe and Sortino ratios
  const returns = [];
  for (let i = 1; i < equityCurve.length; i++) {
    returns.push((equityCurve[i].equity - equityCurve[i - 1].equity) / equityCurve[i - 1].equity);
  }
  const avgReturn = returns.reduce((a, b) => a + b, 0) / (returns.length || 1);
  const stdDev = Math.sqrt(returns.reduce((a, b) => a + Math.pow(b - avgReturn, 2), 0) / (returns.length || 1));
  const downsideDev = Math.sqrt(returns.filter((r) => r < 0).reduce((a, b) => a + Math.pow(b, 2), 0) / (returns.length || 1));

  const sharpe = stdDev > 0 ? Math.round((avgReturn / stdDev) * Math.sqrt(periodsPerYear) * 100) / 100 : null;
  const sortino = downsideDev > 0 ? Math.round((avgReturn / downsideDev) * Math.sqrt(periodsPerYear) * 100) / 100 : null;

  return {
    isSimulation: true,
    mode: 'BACKTEST',
    ok: true,
    status: 'modeled',
    source: 'caller-supplied-history-not-independently-verified',
    assumptions: ['next-bar-close-fill-with-explicit-costs','regular-millisecond-timestamps','terminal-open-position-marked-not-liquidated','no-tax-gas-or-funding'],
    strategyId,
    initialCapitalUsd,
    finalEquityUsd: Math.round(finalEquity * 100) / 100,
    totalReturnPct,
    maxDrawdownPct: Math.round(maxDrawdownPct * 10) / 10,
    winRatePct,
    profitFactor,
    sharpeRatio: sharpe,
    sortinoRatio: sortino,
    totalTrades: completedRounds.length,
    equityCurveSample: equityCurve.slice(-20),
    tradesSample: trades.slice(-6)
  };
}

/**
 * 2. Monte Carlo Simulation (500 stochastic paths)
 */
export function runMonteCarloSimulation({
  initialCapitalUsd = 10000,
  expectedReturnAnnualPct = 25,
  volatilityAnnualPct = 35,
  simulatedDays = 180,
  iterations = 500
} = {}) {
  const dailyReturn = expectedReturnAnnualPct / 100 / 365;
  const dailyVol = volatilityAnnualPct / 100 / Math.sqrt(365);
  const finalEquities = [];
  const maxDrawdowns = [];

  for (let iter = 0; iter < iterations; iter++) {
    let eq = initialCapitalUsd;
    let peak = eq;
    let maxDd = 0;

    for (let d = 0; d < simulatedDays; d++) {
      // Box-Muller normal random variate
      const u1 = Math.max(0.0001, Math.random());
      const u2 = Math.random();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);

      const r = dailyReturn + dailyVol * z;
      eq = Math.max(1, eq * (1 + r));

      if (eq > peak) peak = eq;
      const dd = ((peak - eq) / peak) * 100;
      if (dd > maxDd) maxDd = dd;
    }

    finalEquities.push(eq);
    maxDrawdowns.push(maxDd);
  }

  finalEquities.sort((a, b) => a - b);
  maxDrawdowns.sort((a, b) => a - b);

  const getPercentile = (arr, p) => arr[Math.floor(arr.length * (p / 100))];

  const p5 = Math.round(getPercentile(finalEquities, 5));
  const p25 = Math.round(getPercentile(finalEquities, 25));
  const p50 = Math.round(getPercentile(finalEquities, 50)); // Median
  const p75 = Math.round(getPercentile(finalEquities, 75));
  const p95 = Math.round(getPercentile(finalEquities, 95));

  const profitableCount = finalEquities.filter((e) => e > initialCapitalUsd).length;
  const profitProbabilityPct = Math.round((profitableCount / iterations) * 100);

  return {
    isSimulation: true,
    mode: 'MONTE_CARLO',
    iterations,
    simulatedDays,
    percentiles: {
      p5WorstCaseUsd: p5,
      p25ConservativeUsd: p25,
      p50MedianUsd: p50,
      p75OptimisticUsd: p75,
      p95BestCaseUsd: p95
    },
    profitProbabilityPct,
    medianReturnPct: Math.round(((p50 - initialCapitalUsd) / initialCapitalUsd) * 1000) / 10,
    expectedMaxDrawdownPct: Math.round(getPercentile(maxDrawdowns, 50) * 10) / 10,
    worstSimulatedDrawdownPct: Math.round(getPercentile(maxDrawdowns, 95) * 10) / 10
  };
}

/**
 * 3. Strategy Comparison Engine
 */
export function compareStrategies({initialCapitalUsd, candles = [], feeBps, slippageBps} = {}) {
  const opts = {initialCapitalUsd,candles,feeBps,slippageBps};
  const stratA = runBacktest({...opts,strategyId:'TREND_FOLLOWING_EMA'});
  const stratB = runBacktest({...opts,strategyId:'MEAN_REVERSION_BB'});
  if (!stratA.ok || !stratB.ok) return {ok:false, isSimulation:true,
    mode:'STRATEGY_COMPARISON', reason:stratA.reason || stratB.reason,
    strategies:[], recommendedStrategy:null};
  // Benchmark uses the same supplied window and explicit entry AND exit costs.
  const benchmarkCandles = candles.slice(20);
  const units = initialCapitalUsd*(1-feeBps/10000)/(benchmarkCandles[0].close*(1+slippageBps/10000));
  const equities = benchmarkCandles.map(c=>units*c.close*(1-slippageBps/10000)*(1-feeBps/10000));
  let peak=initialCapitalUsd, dd=0;
  for (const equity of equities) {peak=Math.max(peak,equity);dd=Math.max(dd,(peak-equity)/peak*100);}
  const row=(r,name,nameFa)=>({name,nameFa,returnPct:r.totalReturnPct,
    maxDrawdownPct:r.maxDrawdownPct,winRatePct:r.winRatePct,sharpeRatio:r.sharpeRatio,trades:r.totalTrades});
  return {ok:true,isSimulation:true,mode:'STRATEGY_COMPARISON',
    startAt: benchmarkCandles[0].time, endAt: benchmarkCandles.at(-1).time,
    assumptions:['caller-supplied-history-not-independently-verified','benchmark-liquidated-at-end-strategies-marked','no-forward-performance-guarantee'],
    strategies:[row(stratA,'Trend Following EMA','روند پیگیر تقاطع EMA'),
      row(stratB,'Mean Reversion Bollinger','بازگشت به میانگین باندهای بولینگر'),
      {name:'Buy & Hold Benchmark',nameFa:'خرید و نگهداری (معیار پایه)',
        returnPct:(equities.at(-1)/initialCapitalUsd-1)*100,maxDrawdownPct:dd,
        winRatePct:null,sharpeRatio:null,trades:1}],
    recommendedStrategy:null};
}

/**
 * 4. Paper Trading Session State
 */
export class PaperTradingSession {
  constructor({ initialBalanceUsd = 10000 } = {}) {
    this.initialBalanceUsd = initialBalanceUsd;
    this.virtualBalanceUsd = initialBalanceUsd;
    this.positions = {}; // { ETH: { units: 1.5, avgEntryPrice: 3200 } }
    this.orderHistory = [];
    this.createdAt = Date.now();
  }

  placeVirtualOrder({ type = 'BUY', symbol = 'ETH', currentPrice = 3400, amountUsd = 1000 } = {}) {
    if (type === 'BUY') {
      if (this.virtualBalanceUsd < amountUsd) {
        return { ok: false, error: 'INSUFFICIENT_VIRTUAL_BALANCE' };
      }

      const slippage = currentPrice * 0.001; // 0.1% virtual slippage
      const execPrice = currentPrice + slippage;
      const units = amountUsd / execPrice;

      this.virtualBalanceUsd -= amountUsd;
      const existing = this.positions[symbol] || { units: 0, avgEntryPrice: 0 };
      const newUnits = existing.units + units;
      const newAvgPrice = (existing.units * existing.avgEntryPrice + amountUsd) / newUnits;

      this.positions[symbol] = {
        units: newUnits,
        avgEntryPrice: Math.round(newAvgPrice * 100) / 100
      };

      const order = {
        id: `paper_${Date.now()}`,
        isSimulation: true,
        type: 'BUY',
        symbol,
        units: Math.round(units * 10000) / 10000,
        execPrice: Math.round(execPrice * 100) / 100,
        amountUsd,
        timestamp: Date.now()
      };
      this.orderHistory.unshift(order);
      return { ok: true, order, balanceUsd: this.virtualBalanceUsd };
    }

    if (type === 'SELL') {
      const pos = this.positions[symbol];
      if (!pos || pos.units <= 0) {
        return { ok: false, error: 'NO_OPEN_VIRTUAL_POSITION' };
      }

      const execPrice = currentPrice * 0.999;
      const grossUsd = pos.units * execPrice;
      const pnlUsd = grossUsd - (pos.units * pos.avgEntryPrice);

      this.virtualBalanceUsd += grossUsd;
      delete this.positions[symbol];

      const order = {
        id: `paper_${Date.now()}`,
        isSimulation: true,
        type: 'SELL',
        symbol,
        units: pos.units,
        execPrice: Math.round(execPrice * 100) / 100,
        grossUsd: Math.round(grossUsd * 100) / 100,
        pnlUsd: Math.round(pnlUsd * 100) / 100,
        timestamp: Date.now()
      };
      this.orderHistory.unshift(order);
      return { ok: true, order, balanceUsd: this.virtualBalanceUsd };
    }

    return { ok: false, error: 'UNRECOGNIZED_ORDER_TYPE' };
  }

  getSnapshot(currentPrices = { ETH: 3450, BTC: 68000, SOL: 175 }) {
    let positionsValUsd = 0;
    const openPositions = [];

    for (const [sym, p] of Object.entries(this.positions)) {
      const livePrice = currentPrices[sym] || p.avgEntryPrice;
      const currentVal = p.units * livePrice;
      const unrealizedPnl = currentVal - (p.units * p.avgEntryPrice);
      positionsValUsd += currentVal;

      openPositions.push({
        symbol: sym,
        units: p.units,
        entryPrice: p.avgEntryPrice,
        currentPrice: livePrice,
        unrealizedPnlUsd: Math.round(unrealizedPnl * 100) / 100,
        pnlPct: Math.round(((livePrice - p.avgEntryPrice) / p.avgEntryPrice) * 1000) / 10
      });
    }

    const totalEquity = this.virtualBalanceUsd + positionsValUsd;

    return {
      isSimulation: true,
      mode: 'PAPER_TRADING',
      virtualCashUsd: Math.round(this.virtualBalanceUsd * 100) / 100,
      positionsValueUsd: Math.round(positionsValUsd * 100) / 100,
      totalEquityUsd: Math.round(totalEquity * 100) / 100,
      totalPnlPct: Math.round(((totalEquity - this.initialBalanceUsd) / this.initialBalanceUsd) * 1000) / 10,
      openPositions,
      totalOrders: this.orderHistory.length
    };
  }
}

/**
 * 5. Slippage, Gas Cost & Liquidity Impact Calculator
 */
export function estimateExecutionImpact({
  tradeSizeUsd = 5000,
  poolTvlUsd = 1_000_000,
  chain = 'arbitrum' // 'ethereum', 'arbitrum', 'base', 'solana'
} = {}) {
  // Constant product AMM price impact model: impact = tradeSize / (2 * poolDepth)
  const poolDepth = poolTvlUsd * 0.5;
  const rawImpact = poolDepth > 0 ? tradeSizeUsd / (2 * poolDepth) : 0.05;
  const slippageBps = Math.round(Math.min(1000, rawImpact * 10000));
  const slippagePct = Math.round((slippageBps / 100) * 100) / 100;

  // Gas cost estimation
  let gasEstimateUsd = 1.2;
  if (chain === 'ethereum') gasEstimateUsd = 18.5;
  else if (chain === 'solana') gasEstimateUsd = 0.005;
  else if (chain === 'base') gasEstimateUsd = 0.25;

  return {
    isSimulation: true,
    tradeSizeUsd,
    poolTvlUsd,
    estimatedSlippagePct: slippagePct,
    slippageBps,
    estimatedGasUsd: gasEstimateUsd,
    maxSafeTradeUnder05PctSlippage: Math.round(poolDepth * 0.01)
  };
}
