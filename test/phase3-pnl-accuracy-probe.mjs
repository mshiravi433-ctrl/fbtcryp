/**
 * PHASE 3 — FINANCIAL INTELLIGENCE · P&L ACCURACY
 * ===========================================================================
 * Phase 3's brief from the Phase 0 report is "fix P&L accuracy and fill the
 * UI_ONLY gaps", not "build a portfolio engine" — the engine already existed
 * (`src/lib/wallet-engine/costBasisEngine.js`, 185 lines, FIFO lots).
 *
 * So the work was an audit of the arithmetic, and the audit found four defects.
 * All four are the same family: THE ENGINE PRODUCED A CONFIDENT NUMBER FROM
 * INSUFFICIENT DATA. That is the most expensive kind of bug in a financial
 * app, because it looks exactly like a correct answer.
 *
 *   D1  `computePnl()` hardcoded `realizedTotal = 0`. Every sale was forgotten
 *       the moment it happened — buy at 100, sell at 150, and the portfolio
 *       reported 0 realized profit because the lot carrying the profit had
 *       been consumed.
 *
 *   D2  `realizedTotal: 0` is also indistinguishable from "no sales yet",
 *       which is the missing-number-is-not-a-zero rule this repo applies
 *       everywhere else. It is now null when a sale had no price.
 *
 *   D3  The acquisition fee was counted twice. `makeLot` folds the buy fee
 *       into `costPerUnit`; `applyTrade` then subtracted `fee` again from the
 *       proceeds, charging the user for one fee in two places. Fees are now
 *       split into `sellFee` (reduces proceeds) and the fee already inside the
 *       lot's cost basis.
 *
 *   D4  An oversell FABRICATED a profit. Selling 5 SOL while holding 1
 *       computed proceeds on all 5 but cost on the 1 held: +900 instead of
 *       +100. Proceeds now use the units actually matched to lots, and the
 *       shortfall is named (`oversoldBy`) instead of averaged away.
 *
 * Every number below is arithmetic that can be checked by hand, deliberately:
 * a P&L test whose expected value was copied from a previous run proves only
 * that the code has not changed.
 */

import assert from 'node:assert/strict';
import {
  applyTrade,
  applySwapOutput,
  computePnl,
  makeLot,
  classifyTrade,
  TRADE_KINDS
} from '../src/lib/wallet-engine/costBasisEngine.js';
import { analyzePortfolio, portfolioSnapshot } from '../src/lib/wallet-engine/portfolioEngine.js';

let pass = 0;
let fail = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    pass += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    fail += 1;
    failures.push({ name, message: err.message });
    console.log(`  ✗ ${name}`);
    console.log(`      ${String(err.message).split('\n')[0].slice(0, 200)}`);
  }
}

const close = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;
const buy = (lots, asset, amount, priceUsd, feeUsd = 0) => applyTrade(lots, { kind: 'BUY', asset, amount, priceUsd, feeUsd });
const sell = (lots, asset, amount, priceUsd, feeUsd = 0) => applyTrade(lots, { kind: 'SELL', asset, amount, priceUsd, feeUsd });

console.log('\n§P3-1 · D1/D2 — realized P&L survives the sale');
{
  check('a sale reports its own realized P&L', () => {
    const b = buy([], 'BTC', 1, 100);
    const s = sell(b.lots, 'BTC', 1, 150);
    assert.equal(s.realizedPnl, 50, 'the engine lost the profit on a single sale');
  });

  check('computePnl sums realized P&L instead of hardcoding 0', () => {
    const b = buy([], 'BTC', 1, 100);
    const s = sell(b.lots, 'BTC', 1, 150);
    const p = computePnl(s.lots, { BTC: 200 }, [s.event]);
    assert.equal(p.realizedTotal, 50, 'a 50 gain was reported as 0');
  });

  check('realized and unrealized are separate, and net is their sum', () => {
    const b = buy([], 'BTC', 2, 100);
    const s = sell(b.lots, 'BTC', 1, 150);
    const p = computePnl(s.lots, { BTC: 300 }, [s.event]);
    assert.equal(p.realizedTotal, 50, 'realized');
    assert.equal(p.unrealizedTotal, 200, 'unrealized: 1 BTC at 300 against a cost of 100');
    assert.equal(p.netTotal, 250, 'net');
    assert.equal(p.incomplete, false);
  });

  check('realizedByAsset attributes each gain to its asset', () => {
    let lots = buy([], 'BTC', 1, 100).lots;
    lots = buy(lots, 'ETH', 10, 10).lots;
    const s1 = sell(lots, 'BTC', 1, 150);
    const s2 = sell(s1.lots, 'ETH', 10, 12);
    const p = computePnl(s2.lots, {}, [s1.event, s2.event]);
    assert.equal(p.realizedByAsset.BTC, 50);
    assert.equal(p.realizedByAsset.ETH, 20);
  });

  check('with no sales, realized is 0 (a real zero, not a missing one)', () => {
    const p = computePnl(buy([], 'BTC', 1, 100).lots, { BTC: 100 }, []);
    assert.equal(p.realizedTotal, 0);
    assert.equal(p.realizedCount, 0);
    assert.deepEqual(p.unpricedRealizations, []);
  });

  check('a sale with no price makes realized NULL, never 0', () => {
    const b = buy([], 'XRP', 10, 1);
    const s = sell(b.lots, 'XRP', 5, null);
    assert.equal(s.realizedPnl, null, 'an unpriced sale must not claim a number');
    const p = computePnl(s.lots, { XRP: 2 }, [s.event]);
    assert.equal(p.realizedTotal, null, 'a partial total printed as a total is the same lie as zero');
    assert.equal(p.realizedPriced, 0);
    assert.equal(p.unpricedRealizations.length, 1);
    assert.equal(p.unpricedRealizations[0].reason, 'NO_SALE_PRICE');
    assert.equal(p.netTotal, null, 'net cannot be stated when half of it is unknown');
    assert.equal(p.incomplete, true);
  });

  check('one unpriced sale poisons the total rather than silently dropping out', () => {
    let lots = buy([], 'BTC', 1, 100).lots;
    const good = sell(lots, 'BTC', 1, 150);
    lots = buy(good.lots, 'ETH', 1, 100).lots;
    const bad = sell(lots, 'ETH', 1, null);
    const p = computePnl(bad.lots, {}, [good.event, bad.event]);
    assert.equal(p.realizedTotal, null);
    assert.equal(p.realizedPriced, 50, 'the priced part is still available, named as such');
  });

  check('an explicit single realization object is accepted', () => {
    const b = buy([], 'BTC', 1, 100);
    const s = sell(b.lots, 'BTC', 1, 150);
    const p = computePnl(s.lots, {}, s.event);
    assert.equal(p.realizedTotal, 50);
  });
}

console.log('\n§P3-2 · D3 — a fee is charged once, in the right place');
{
  check('the buy fee is inside the lot cost basis', () => {
    const b = buy([], 'ETH', 10, 100, 50);
    assert.equal(b.lots[0].costPerUnit, 105, '(10 * 100 + 50) / 10');
  });

  check('the sale fee reduces proceeds — and the buy fee is NOT charged again', () => {
    const b = buy([], 'ETH', 1, 100, 5);
    const s = sell(b.lots, 'ETH', 1, 150, 3);
    assert.equal(s.event.costOfSold, 105, 'buy fee must be in the cost');
    assert.equal(s.event.proceeds, 147, 'sale fee must reduce proceeds exactly once');
    assert.equal(s.realizedPnl, 42, '105 cost, 147 proceeds, 42 gain');
  });

  check('a round trip at a flat price loses exactly the two fees', () => {
    const b = buy([], 'ETH', 1, 100, 5);
    const s = sell(b.lots, 'ETH', 1, 100, 3);
    assert.equal(s.realizedPnl, -8, '5 + 3 of fees, no invented gain');
  });

  check('fees are not counted when there are none', () => {
    const b = buy([], 'ETH', 1, 100);
    const s = sell(b.lots, 'ETH', 1, 130);
    assert.equal(s.realizedPnl, 30);
  });

  check('a sale fee larger than the proceeds produces a loss, not a clamp to zero', () => {
    const b = buy([], 'ETH', 1, 100);
    const s = sell(b.lots, 'ETH', 1, 10, 20);
    assert.equal(s.realizedPnl, -110);
  });
}

console.log('\n§P3-3 · D4 — an oversell cannot fabricate units or profit');
{
  check('selling 5 with 1 held reports the profit on 1', () => {
    const b = buy([], 'SOL', 1, 100);
    const s = sell(b.lots, 'SOL', 5, 200);
    assert.equal(s.realizedPnl, 100, 'the 4 units that never existed must not pay out');
    assert.equal(s.overSold, true);
    assert.equal(s.event.soldQty, 1);
    assert.equal(s.event.requestedQty, 5);
    assert.equal(s.event.oversoldBy, 4);
  });

  check('the shortfall is surfaced to the caller, not averaged away', () => {
    const b = buy([], 'SOL', 1, 100);
    const s = sell(b.lots, 'SOL', 5, 200);
    const p = computePnl(s.lots, {}, [s.event]);
    assert.equal(p.oversold.length, 1);
    assert.equal(p.oversold[0].asset, 'SOL');
    assert.equal(p.incomplete, true, 'a ledger that disagreed with the chain is not a clean total');
  });

  check('lots are never driven negative', () => {
    const b = buy([], 'SOL', 1, 100);
    const s = sell(b.lots, 'SOL', 5, 200);
    for (const l of s.lots) assert.ok(l.remaining >= 0, `lot went negative: ${l.remaining}`);
    assert.equal(s.lots.length, 0, 'a fully sold asset leaves no lots');
  });

  check('an exactly-full sale is NOT an oversell', () => {
    const b = buy([], 'SOL', 2, 100);
    const s = sell(b.lots, 'SOL', 2, 150);
    assert.equal(s.overSold, false);
    assert.equal(s.event.oversoldBy, 0);
    assert.equal(s.realizedPnl, 100);
  });

  check('floating point at the lot boundary is not an oversell', () => {
    const a = buy([], 'SOL', 0.1, 100);
    const b = buy(a.lots, 'SOL', 0.2, 100);
    const s = sell(b.lots, 'SOL', 0.3, 100);
    assert.equal(s.overSold, false, '0.1 + 0.2 must be sellable as 0.3');
  });
}

console.log('\n§P3-4 · FIFO order and lot integrity');
{
  check('the OLDEST lot is consumed first', () => {
    let lots = buy([], 'BTC', 1, 100).lots;
    lots = buy(lots, 'BTC', 1, 200).lots;
    const s = sell(lots, 'BTC', 1, 300);
    assert.equal(s.event.costOfSold, 100, 'FIFO must take the 100 lot');
    assert.equal(s.realizedPnl, 200);
    assert.equal(s.lots[0].costPerUnit, 200, 'the 200 lot survives');
  });

  check('a partial sale keeps the remainder of one lot', () => {
    const b = buy([], 'BTC', 4, 100);
    const s = sell(b.lots, 'BTC', 1.5, 120);
    assert.equal(s.lots.length, 1);
    assert.equal(s.lots[0].remaining, 2.5);
    assert.equal(s.realizedPnl, 30, '1.5 * (120 - 100)');
  });

  check('selling one asset does not disturb another', () => {
    let lots = buy([], 'BTC', 1, 100).lots;
    lots = buy(lots, 'ETH', 5, 10).lots;
    const s = sell(lots, 'BTC', 1, 150);
    assert.equal(s.lots.length, 1);
    assert.equal(s.lots[0].asset, 'ETH');
    assert.equal(s.lots[0].remaining, 5);
  });

  check('a transfer out realizes nothing (same owner, different custody)', () => {
    const b = buy([], 'BTC', 1, 100);
    const s = applyTrade(b.lots, { kind: 'TRANSFER_OUT', asset: 'BTC', amount: 1, priceUsd: 500 });
    assert.equal(s.realizedPnl, 0, 'moving your own coins is not a taxable gain');
    assert.equal(s.event.costOfSold, 100, 'the cost still leaves the book');
  });

  check('a withdrawal realizes nothing', () => {
    const b = buy([], 'BTC', 1, 100);
    const s = applyTrade(b.lots, { kind: 'WITHDRAWAL', asset: 'BTC', amount: 1, priceUsd: 500 });
    assert.equal(s.realizedPnl, 0);
  });

  check('a deposit opens a lot at arrival price', () => {
    const d = applyTrade([], { kind: 'DEPOSIT', asset: 'BTC', amount: 1, priceUsd: 42000 });
    assert.equal(d.ok, true);
    assert.equal(d.lots[0].costPerUnit, 42000);
    assert.equal(d.realizedPnl, 0);
  });
}

console.log('\n§P3-5 · swaps are a sale and a purchase, both accounted');
{
  check('a swap input realizes, and the output opens a lot at its own price', () => {
    let lots = buy([], 'USDC', 1000, 1).lots;
    const swapOut = sell(lots, 'USDC', 1000, 1);
    assert.equal(swapOut.realizedPnl, 0, 'stablecoin to stablecoin is flat');
    const into = applySwapOutput(swapOut.lots, { asset: 'ETH', amount: 0.5, priceUsd: 2000 });
    assert.equal(into.lots.length, 1);
    assert.equal(into.lots[0].asset, 'ETH');
    assert.equal(into.lots[0].costPerUnit, 2000);
  });

  check('a swap out of a winning position banks the gain', () => {
    let lots = buy([], 'BTC', 1, 100).lots;
    const swapOut = sell(lots, 'BTC', 1, 150);
    assert.equal(swapOut.realizedPnl, 50);
  });
}

console.log('\n§P3-6 · the classification of a movement stays honest');
{
  check('all seven trade kinds are classified', () => {
    assert.deepEqual([...TRADE_KINDS].sort(), ['BUY', 'DEPOSIT', 'SELL', 'SWAP', 'TRANSFER_IN', 'TRANSFER_OUT', 'WITHDRAWAL'].sort());
  });

  check('an in-transfer from outside is a DEPOSIT, from self is TRANSFER_IN', () => {
    assert.equal(classifyTrade({ type: 'TRANSFER', direction: 'in', fromExternal: true }), 'DEPOSIT');
    assert.equal(classifyTrade({ type: 'TRANSFER', direction: 'in', fromExternal: false }), 'TRANSFER_IN');
  });

  check('an out-transfer to outside is a WITHDRAWAL, to self is TRANSFER_OUT', () => {
    assert.equal(classifyTrade({ type: 'TRANSFER', direction: 'out', toExternal: true }), 'WITHDRAWAL');
    assert.equal(classifyTrade({ type: 'TRANSFER', direction: 'out', toExternal: false }), 'TRANSFER_OUT');
  });

  check('an unclassifiable movement is refused, not guessed', () => {
    assert.equal(classifyTrade({ type: 'MYSTERY' }), null);
    const out = applyTrade([], { type: 'MYSTERY', asset: 'BTC', amount: 1 });
    assert.equal(out.ok, false);
    assert.equal(out.code, 'UNCLASSIFIABLE');
    assert.equal(out.lots.length, 0);
  });

  check('a buy with no price is refused (cost basis cannot be invented)', () => {
    const out = applyTrade([], { kind: 'BUY', asset: 'BTC', amount: 1 });
    assert.equal(out.ok, false);
    assert.equal(out.code, 'NEEDS_PRICE_AND_AMOUNT');
  });

  check('applyTrade never mutates the lot list it was given', () => {
    const b = buy([], 'BTC', 4, 100);
    const before = JSON.stringify(b.lots);
    sell(b.lots, 'BTC', 1, 200);
    assert.equal(JSON.stringify(b.lots), before, 'the input lots were mutated');
  });
}

console.log('\n§P3-7 · computePnl reports the position honestly');
{
  check('an asset with no price has a null market value, not zero', () => {
    const p = computePnl(buy([], 'NEWCOIN', 100, 0.5).lots, {});
    assert.equal(p.positions[0].marketValue, null);
    assert.equal(p.positions[0].unrealizedPnl, null);
    assert.equal(p.unrealizedTotal, null);
  });

  check('one unpriced asset makes the total unavailable but keeps the others', () => {
    let lots = buy([], 'BTC', 1, 100).lots;
    lots = buy(lots, 'NEWCOIN', 100, 0.5).lots;
    const p = computePnl(lots, { BTC: 200 });
    assert.equal(p.unrealizedTotal, null);
    assert.equal(p.partial, true);
    const btc = p.positions.find((x) => x.asset === 'BTC');
    assert.equal(btc.unrealizedPnl, 100, 'the priced asset still reports its own number');
  });

  check('positions are sorted by value, largest first', () => {
    let lots = buy([], 'SMALL', 1, 1).lots;
    lots = buy(lots, 'BIG', 1, 1000).lots;
    const p = computePnl(lots, { SMALL: 1, BIG: 1000 });
    assert.equal(p.positions[0].asset, 'BIG');
  });

  check('avgCostPerUnit is the fee-inclusive cost per unit', () => {
    const p = computePnl(buy([], 'ETH', 10, 100, 50).lots, { ETH: 100 });
    assert.equal(p.positions[0].avgCostPerUnit, 105);
    assert.equal(p.positions[0].costBasis, 1050);
  });

  check('an empty portfolio is a clean zero, not incomplete', () => {
    const p = computePnl([], {});
    assert.equal(p.realizedTotal, 0);
    assert.equal(p.unrealizedTotal, 0);
    assert.equal(p.incomplete, false);
    assert.deepEqual(p.positions, []);
  });

  check('computePnl tolerates garbage input without throwing', () => {
    for (const bad of [null, undefined, 'nope', 42, {}]) {
      const p = computePnl(bad, bad);
      assert.equal(p.realizedTotal, 0);
      assert.deepEqual(p.positions, []);
    }
  });
}

console.log('\n§P3-8 · the portfolio carries the corrected P&L, end to end');
{
  check('analyzePortfolio reports realized, unrealized and net together', () => {
    const b = buy([], 'BTC', 2, 100);
    const s = sell(b.lots, 'BTC', 1, 150);
    const a = analyzePortfolio(s.lots, { BTC: 300 }, [s.event]);
    assert.equal(a.realizedPnl, 50, 'realized was lost before the third argument existed');
    assert.equal(a.unrealizedPnl, 200);
    assert.equal(a.netPnl, 250);
    assert.equal(a.totalUsd, 300);
    assert.equal(a.incomplete, false);
  });

  check('a portfolio with no sales reports a real 0 realized', () => {
    const a = analyzePortfolio(buy([], 'BTC', 1, 100).lots, { BTC: 100 });
    assert.equal(a.realizedPnl, 0, 'no sales is a true zero');
    assert.equal(a.incomplete, false);
  });

  check('an unpriced sale keeps realizedPnl null all the way to the portfolio', () => {
    const b = buy([], 'XRP', 10, 1);
    const s = sell(b.lots, 'XRP', 5, null);
    const a = analyzePortfolio(s.lots, { XRP: 2 }, [s.event]);
    assert.equal(a.realizedPnl, null, 'the `?? 0` at the portfolio boundary undid the fix');
    assert.equal(a.incomplete, true);
  });

  check('an oversold ledger is flagged at the portfolio level', () => {
    const b = buy([], 'SOL', 1, 100);
    const s = sell(b.lots, 'SOL', 5, 200);
    const a = analyzePortfolio(s.lots, { SOL: 200 }, [s.event]);
    assert.equal(a.realizedPnl, 100, 'the profit on the 1 real unit only');
    assert.equal(a.oversold.length, 1);
    assert.equal(a.incomplete, true);
  });

  check('a price the caller passed is not thrown away', () => {
    const a = analyzePortfolio(buy([], 'BTC', 1, 100).lots, { BTC: 250 });
    assert.equal(a.totalUsd, 250, 'the price map was dropped on the way to the snapshot');
    assert.equal(a.unrealizedPnl, 150);
  });

  check('the legacy two-argument call still works', () => {
    const a = analyzePortfolio(buy([], 'BTC', 1, 100).lots, { BTC: 100 });
    assert.equal(a.realizedPnl, 0);
    assert.equal(a.unrealizedPnl, 0);
  });
}

console.log(`\n${pass}/${pass + fail} passed`);
if (fail) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  · ${f.name}: ${f.message.split('\n')[0]}`);
  process.exit(1);
}
