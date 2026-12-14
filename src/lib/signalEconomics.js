/** Explicit paper-scenario budgets, never a quote or a slippage-tolerance forecast. */
export function scenarioNumber(value) {
  if (value === '' || value == null || typeof value === 'boolean') return null;
  const n = typeof value === 'string' ? Number(value.trim() || NaN) : value;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function signalEconomics({ targetPct, stopPct, direction, mode = 'direction-only', notionalUsd, costs = {} } = {}) {
  const target = scenarioNumber(targetPct), stop = scenarioNumber(stopPct), size = scenarioNumber(notionalUsd);
  const grossRatio = target > 0 && stop > 0 ? target / stop : null;
  const names = ['platformBps', 'venueBps', 'slippageBps', 'spreadBps', 'impactBps', 'entryGasUsd', 'exitGasUsd', ...(mode === 'paper-short' ? ['carryUsd'] : [])];
  const values = Object.fromEntries(names.map((key) => [key, scenarioNumber(costs[key])]));
  const missing = names.filter((key) => values[key] == null);
  if (!(size > 0)) missing.push('notionalUsd');
  const base = { grossRatio, missing, netRewardUsd: null, netRiskUsd: null, netRatio: null, breakEvenWinRate: null, targetCostUsd: null, stopCostUsd: null };
  if (!['up', 'down'].includes(direction) || !(target > 0) || !(stop > 0) || target >= 100 || stop >= 100) return { ...base, status: 'noLevels' };
  if (!((direction === 'up' && mode === 'spot-long') || (direction === 'down' && mode === 'paper-short'))) return { ...base, status: 'directionOnly' };
  if (missing.length) return { ...base, status: 'unknownCosts' };
  const bps = values.platformBps + values.venueBps + values.slippageBps + values.spreadBps + values.impactBps;
  if (bps >= 10000) return { ...base, status: 'invalidCosts' };
  const fixed = values.entryGasUsd + values.exitGasUsd + (values.carryUsd ?? 0);
  const sign = direction === 'up' ? 1 : -1;
  // Same per-leg bps budget is explicitly assumed on both legs. Exit notional
  // follows the hypothetical exit price. Components are additive budgets,
  // not a claim about exact fee compounding or historical/quoted fills.
  const costAt = (move) => size * bps / 10000 * (2 + sign * move / 100) + fixed;
  const targetCostUsd = costAt(target), stopCostUsd = costAt(-stop);
  const netRewardUsd = size * target / 100 - targetCostUsd;
  const netRiskUsd = size * stop / 100 + stopCostUsd;
  if (![targetCostUsd, stopCostUsd, netRewardUsd, netRiskUsd].every(Number.isFinite)) return { ...base, status: 'invalidCosts' };
  return { ...base, status: netRewardUsd > 0 ? 'scenario' : 'costExceedsReward', targetCostUsd, stopCostUsd,
    netRewardUsd, netRiskUsd, netRatio: netRiskUsd > 0 ? netRewardUsd / netRiskUsd : null,
    breakEvenWinRate: netRewardUsd > 0 && netRiskUsd > 0 ? netRiskUsd / (netRiskUsd + netRewardUsd) * 100 : null };
}
