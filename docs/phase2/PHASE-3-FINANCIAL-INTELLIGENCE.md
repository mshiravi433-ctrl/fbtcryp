# FBT PHASE 3 — FINANCIAL INTELLIGENCE: P&L ACCURACY

**Date:** 2 December 2026 · **Branch:** `arena/a996b645-fbtcryp` (from `main` @ `5d7660`)
**Status:** Phase 3 (first slice) complete — 5 defects fixed, 44/44 new assertions, all prior gates green.

> **Naming note:** this is the **Super App roadmap** Phase 3 (Financial
> Intelligence), not `docs/INTENT-AI-PHASE3-FA.md` (the older numbering).

---

## 1. What Phase 3 actually was

The Phase 0 report defined Phase 3 as *"fix P&L accuracy and fill the UI_ONLY
gaps"* — explicitly **not** "build a portfolio engine". The engine already
existed: `src/lib/wallet-engine/costBasisEngine.js`, 185 lines, FIFO lots, seven
movement kinds, a documented honesty policy at the top of the file.

So this slice was an **audit of the arithmetic**. It found five defects. All
five share one shape, and it is the most expensive shape a financial bug can
take:

> **the engine produced a confident number from insufficient data.**

That is worse than an error, because an error is visible. A wrong number that
formats correctly looks exactly like a right one.

---

## 2. The five defects

### D1 · Every sale was forgotten

`computePnl()` hardcoded `realizedTotal = 0`. Buy BTC at 100, sell at 150, and
the portfolio reported **0 realized profit** — because the lot carrying the
profit is consumed by the sale and no longer exists to be summed.

Fixed: `computePnl(lots, priceMap, realized)` accepts the sale events
(`applyTrade().event`) and sums them, with `realizedByAsset` attribution.

```
before   realizedTotal: 0
after    realizedTotal: 50   (1 BTC: bought 100, sold 150)
```

### D2 · "Nothing realized" and "we do not know what was realized" printed the same

A sale with no price (`priceUsd: null`) contributed a silent `0`. Fixed: the
realized total is **`null`** when any sale lacks a price, with the offending
events named in `unpricedRealizations[]` and the partial figure kept separately
as `realizedPriced`. `netTotal` is withheld unless both halves are known.

This is the repo's own rule — *a missing number is `—`, never a zero* — applied
to the one place where breaking it costs money.

### D3 · The acquisition fee was charged twice

`makeLot` folds the buy fee into `costPerUnit`; `applyTrade` then subtracted
`fee` **again** from the proceeds. One fee, two deductions.

Fixed by separating the two fees: `sellFee` reduces proceeds, and the buy fee
stays where it belongs, inside the lot's cost basis.

```
buy 1 ETH @100 fee 5  → cost basis 105
sell 1 ETH @150 fee 3 → proceeds 147
before: realized 150 - 105 - 3 - 5 = 37   (5 charged twice)
after:  realized 147 - 105       = 42     ✓
```

### D4 · An oversell fabricated a profit out of units that never existed

Selling 5 SOL while holding 1: proceeds were computed on **all 5**, cost on the
**1 held**.

```
before   5 × 200 − 100 = +900     fabricated
after    1 × 200 − 100 = +100     the units that actually existed
```

Proceeds now use `soldQty` (units matched to real lots) and the shortfall is
named — `oversoldBy: 4`, plus an `oversold[]` list on the P&L — so a caller can
surface the disagreement between the ledger and the chain instead of displaying
a fabricated win. Lots can never go negative.

### D5 · `DEPOSIT` and `WITHDRAWAL` were unreachable for a transfer

`classifyTrade` checked the explicit-kind branch first, and its `TRANSFER` case
answered before the external/self distinction was consulted. A transfer **in**
from an exchange was `TRANSFER_IN`; out to an exchange was `TRANSFER_OUT`.

Both realize zero, so both were equally silent — but `DEPOSIT` vs `TRANSFER_IN`
is the difference between *new money entering the portfolio* and *my own coins
moving between my accounts*, and a total that adds inflows counts the first
twice. The `TRANSFER` case is now resolved first, and a transfer with no
`direction` is `null` (unclassifiable), not a coin flip.

---

## 3. The portfolio boundary

Fixing the engine is not enough if the layer above undoes it, and it did:

* `portfolioSnapshot` wrote `num(positions.realizedTotal) ?? 0`, which would
  coerce the new `null` back into a confident `0`. It now distinguishes
  *undefined* (no P&L supplied → a real zero) from *null* (unknown).
* `analyzePortfolio` called `portfolioSnapshot(pnl.positions, {})` with an
  **empty** price map, while `computePnl().positions` carries `marketValue` but
  not `priceUsd` — so a price the caller *did* supply was thrown away and every
  position came back unpriced.

Both are fixed; `analyzePortfolio` gained a third `realized` argument (so every
existing two-argument call keeps working) and now returns `realizedPnl`,
`unrealizedPnl`, `netPnl`, `realizedByAsset`, `oversold[]` and an `incomplete`
flag.

---

## 4. Evidence

| check | result |
|---|---|
| `node test/phase3-pnl-accuracy-probe.mjs` | **44/44** |
| `node test/wallet-engine-probe.mjs` (pre-existing, 76 assertions) | **76/76** — no regression |
| `test/phase1-unified-core-probe.mjs` | 46/46 |
| `test/phase2-brain-capabilities-probe.mjs` | 40/40 |
| `test/phase0-edge-policy-probe.mjs` | 39/39 |
| `test/central-os-probe.mjs` | 62/62 |
| `node test/run.mjs` (default suite) | exit 0, zero failures |
| `vite build` | exit 0 |

Every expected value in the probe is arithmetic that can be checked by hand
(`10 × 100 + 50 fee = 1050`), deliberately: a P&L test whose expectation was
copied from a previous run proves only that the code has not changed.

---

## 5. Files changed

```
src/lib/wallet-engine/costBasisEngine.js   realized P&L, fee split, oversell honesty,
                                           TRANSFER classification order
src/lib/wallet-engine/portfolioEngine.js   null-propagating realized total, price
                                           passthrough, incomplete flag, realized argument
test/phase3-pnl-accuracy-probe.mjs         NEW — 44 assertions
test/run.mjs                               registers the Phase 3 probe
```

No export was removed and no signature broke: both new parameters are optional
and appended.

---

## 6. What is still UI_ONLY (next slice of Phase 3)

This document covers the **P&L accuracy** half of Phase 3's brief. The other
half — *"fill the UI_ONLY gaps"* — is untouched and is the honest next step:

* `docs/PRODUCTION_FEATURE_MATRIX.md` still marks Business Finance as `UI_ONLY`
  and Payments as `PROVIDER_REQUIRED`; both need a data path, not a new screen.
* `analyzePortfolio` now returns `incomplete` and `oversold[]`; **no screen
  reads them yet**. Until one does, the user can still be shown a clean-looking
  total that the engine knows is incomplete. That is the highest-value next
  change, because the engine's honesty only reaches the user through the UI.
* Smart Money (`server/smartMoney/*`) was audited as WORKING in Phase 0 and is
  not part of this slice.
