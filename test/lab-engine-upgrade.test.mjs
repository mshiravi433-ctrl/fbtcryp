import test from 'node:test';
import assert from 'node:assert/strict';
import { calcPositionSize, calcLpImpermanentLoss, calcLpNetReturn, comparePortfolios, maxDrawdown, runBacktest, rsi, normalizeLabAllocation } from '../src/lib/lab/engine.js';
import { resolveLabView, labViewParams } from '../src/lib/lab/navigation.js';
import { validatePaperTicket } from '../src/lib/lab/paperTrading.js';

test('risk and reward use percent of notional, not a percent divided by another percent', () => {
  const out = calcPositionSize({ capital: 10000, riskPct: 1, stopLossPct: 3, takeProfitPct: 9, entryPrice: 100 });
  assert.equal(out.potentialLoss, 100); assert.equal(out.potentialProfit, 300); assert.equal(out.rrRatio, 3);
  assert.equal(out.positionValue, 3333.33);
  assert.equal(calcPositionSize({ capital: 10000, riskPct: 1, stopLossPct: 0, entryPrice: 100 }).valid, false);
});
test('LP compares absolute value to deposit and IL to holding, never adds IL as income', () => {
  assert.equal(calcLpImpermanentLoss(0), 0);
  assert.equal(calcLpNetReturn(10000, 0, 365, 0), 0);
  assert.equal(calcLpNetReturn(10000, 0, 365, 100), +(10000 * (Math.sqrt(2) - 1)).toFixed(2));
  assert.ok(calcLpNetReturn(10000, 0, 365, -50) < 0);
  assert.ok(calcLpImpermanentLoss(100) > 0);
  assert.equal(calcLpNetReturn(10000, 10, 365, 0), 1000);
});
test('comparison is reproducible, seed-dependent, and all-cash has no fabricated drawdown', () => {
  const result = comparePortfolios({ BTC: 100 }, { USDC: 100 });
  assert.deepEqual(result, comparePortfolios({ BTC: 100 }, { USDC: 100 }));
  assert.notEqual(result.a.final, comparePortfolios({ BTC: 100 }, { USDC: 100 }, 180, 8).a.final);
  assert.equal(result.b.final, 10000); assert.equal(result.b.drawdown, 0);
  assert.equal(result.a.cashWeight, 0); assert.equal(result.b.cashWeight, 0);
  assert.equal(result.a.drawdown, +maxDrawdown(result.a.series).toFixed(2));
});
test('portfolio weights consume the stated capital with only explicit unallocated cash', () => {
  const all = comparePortfolios({ BTC: 100 }, { BTC: 50 });
  assert.equal(all.b.cashWeight, 50);
  all.a.series.forEach((v, i) => assert.ok(Math.abs(all.b.series[i] - (5000 + v / 2)) < 1e-7));
  const same = comparePortfolios({ BTC: 70, ETH: 30 }, { BTC: 70, ETH: 30 });
  assert.deepEqual(same.a, same.b);
  assert.throws(() => comparePortfolios({ BTC: 110 }, {}), /INVALID_ALLOCATION/);
});
test('strategy curve reconciles cash, starts before fees, and all cost assumptions are surfaced', () => {
  const rules = { sizePct: 50, stopLoss: 3, takeProfit: 5 };
  const out = runBacktest(rules);
  assert.equal(out.equity[0], 10000);
  assert.ok(Math.abs(out.equity.at(-1) - out.finalCash) < .01);
  assert.equal(out.maxDrawdown, +maxDrawdown(out.equity).toFixed(2));
  assert.equal(out.source, 'synthetic'); assert.equal(out.feeBps, 10); assert.equal(out.slippageBps, 5);
  assert.ok(out.totalFees > 0);
  assert.ok(out.tradesList.every(t => t.exitAt > t.entryAt || t.exitAt === 365));
  assert.deepEqual(out, runBacktest(rules));
  const expensive = runBacktest({ sizePct: 100, stopLoss: 100, takeProfit: 1000 }, { feeBps: 100, slippageBps: 100 });
  const free = runBacktest({ sizePct: 100, stopLoss: 100, takeProfit: 1000 }, { feeBps: 0, slippageBps: 0 });
  assert.ok(expensive.finalCash < free.finalCash);
});
test('MA-200 rules wait for 200 previous observations; flat RSI is neutral', () => {
  const out = runBacktest({ priceAboveMa: true, sizePct: 10, stopLoss: 5, takeProfit: 10 });
  assert.equal(out.warmup, 200);
  assert.ok(out.tradesList.every(t => t.entryAt >= 200));
  assert.equal(rsi(Array.from({ length: 30 }, () => ({price: 100}))), 50);
  assert.throws(() => runBacktest({ sizePct: Infinity, stopLoss: 1, takeProfit: 2 }), /INVALID_SIMULATION_INPUT/);
});
test('URL resolution validates every part, infers a mismatched childs tab, and never emits undefined', () => {
  assert.deepEqual(resolveLabView(new URLSearchParams('tab=advanced&child=paper')), { tab: 'practice', child: 'paper', tool: null });
  assert.deepEqual(resolveLabView(new URLSearchParams('tab=bogus&child=unknown&tool=bad')), { tab: 'practice', child: null, tool: null });
  assert.deepEqual(resolveLabView(new URLSearchParams('tool=level&child=paper')), { tab: 'practice', child: null, tool: 'level' });
  assert.equal(labViewParams('practice').toString(), 'tab=practice');
  assert.equal(labViewParams('practice', null, null).has('child'), false);
});
test('ticket rejects invalid/oversized/parallel trades and wrong direction levels', () => {
  const t = { symbol: 'bitcoin', side: 'buy', entry: 100, qty: 10, leverage: 5, stop: 90, tp: 120 };
  assert.deepEqual(validatePaperTicket(t, 1000), { ok: true, margin: 200, leverage: 5 });
  for (const patch of [{qty: -1}, {qty: NaN}, {stop: 110}, {tp: 90}, {side: 'sell'}, {leverage: 51}]) assert.equal(validatePaperTicket({...t, ...patch}, 1000).ok, false);
  assert.equal(validatePaperTicket(t, 100).code, 'INSUFFICIENT_BALANCE');
  assert.equal(validatePaperTicket(t, 1000, [{closed:false}]).code, 'OPEN_POSITION');
});

test('allocation normalisation totals exactly 100% and capital scales each equity curve', () => {
  const weights = normalizeLabAllocation({BTC:1, ETH:1, SOL:1});
  assert.deepEqual(weights, {BTC:33.4, ETH:33.3, SOL:33.3});
  const a = comparePortfolios(weights, {USDC:100}, 30, 7, 50000);
  assert.equal(a.a.series[0], 50000); assert.equal(a.b.final, 50000);
  assert.equal(normalizeLabAllocation({BTC:0}), null);
});
