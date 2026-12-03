# Phase 3, second half — the gaps stop lying

Phase 3 was opened with two halves: *"fix P&L accuracy"* and *"fill the UI_ONLY
gaps"*. The first half fixed five arithmetic defects and taught the engine to
report `incomplete`, `oversold[]` and `realizedTotal: null`. It then stopped.

That stopping point was the problem. **A correct engine whose caveats nothing
renders is indistinguishable, to the user, from a wrong one.** This document
covers the second half: making the honest readings reach a screen, and making
the unbuilt features say so themselves.

---

## The gap that Phase 3 left behind

The engine could now say:

```js
{ realizedTotal: null,              // a sale had no price
  oversold: [{ asset: 'SOL', amount: 4 }],
  incomplete: true }
```

The only P&L surface is `src/components/WalletPnl.jsx`, and it was fed by
`buildIntelligence()` — a **different, simpler path** in `src/lib/portfolioIntel.js`
that never touches the Phase-3 engine. So the engine's honesty never arrived.
Worse, the card's own rule was:

```js
const realisedBlock = !hasLots ? '—' : <span>+{fmtUsd(realised)}</span>;
```

`hasLots` is true whenever *any* lot exists — including a sale whose price is
unknown. The card therefore printed a realised total it could not back, which is
the D1/D2 defect reproduced one layer up.

---

## What was built

### `src/lib/wallet-engine/pnlDisclosure.js`

Turns engine output into the sentences, counts and severities a surface needs.
Not a component, because the wallet card and the AI chat render differently but
**must not disagree about what is missing**.

| Export | Purpose |
|---|---|
| `describePnlDisclosure(pnl, opts)` | `{ complete, severity, notes[], headline, realizedIsKnown, counts, missing[] }` |
| `realizedFigure(pnl)` | `{ show, value, reason }` — a screen that calls this cannot print `+$0` for an unpriced sale |
| `DISCLOSURE_SEVERITY` | `NONE → PARTIAL → INCOMPLETE → INTEGRITY` |

Three decisions worth naming:

**`complete: true` is a positive claim.** It means every input was present, not
that the function had nothing to say. A fully-priced portfolio produces *no*
notes and *no* headline — silence is the correct disclosure for a backed number,
and a caveat that always appears is one users learn to skip.

**Severity ranks the facts, not the count.** An oversell outranks an unpriced
holding. Both cost trust; only one means the books do not balance.

**`realizedIsKnown` separates "0 profit" from "profit unknown".** These are the
two values most often conflated in financial UI, and the flag exists so a caller
cannot conflate them by accident.

### `analyzePortfolio()` carries its own caveats

```js
return { ..., incomplete: ..., disclosure: describePnlDisclosure({...}) };
```

Attaching the disclosure to the result makes the honest reading part of the
value rather than something each caller has to remember to request. Every caller
that ignores it is now ignoring it *explicitly*.

### `WalletPnl` renders three distinct facts

| State | Renders |
|---|---|
| no lots at all | `—` "no recorded trades" |
| lots exist, but a sale had no price | `—` "unknown — a sale has no recorded price" |
| lots exist and every sale is priced | the number |

The notes render below the figures, styled by severity — an `INTEGRITY` note
(the books do not balance) must not look like a minor caveat about an unpriced
token.

### The brain adapter

`server/central/adapters.js` → `portfolio.read` used to pass through only
`partial`. It now carries `incomplete`, `oversold[]` and the full `disclosure`,
so the chat cannot describe a portfolio more confidently than the screen does.

---

## The UI_ONLY gaps

`docs/PRODUCTION_FEATURE_MATRIX.md` is a table a human maintains. A document is
not a control: nothing stopped a screen presenting an unbuilt feature as if it
worked.

`src/lib/central/productionGaps.js` is the same facts in a form the app reads.

### Business Finance — what `UI_ONLY` actually means here

The row says `UI_ONLY`, and an audit of `src/pages/Business.jsx` shows why the
label is precise rather than damning:

- The enquiry desk **is real**: the form validates five fields and composes a
  real `mailto:` to a real support mailbox.
- What does **not** exist is a **settlement path**: no invoice financing, no
  business credit line, no on-chain business account.

So the screen now says exactly that, in the reader's language, above the offers:

> میز درخواست تجاری فعال است و درخواست شما با ایمیل ارسال می‌شود. اما تسویهٔ
> مالی کسب‌وکار (فاکتور، اعتبار، حساب تجاری) هنوز فعال نیست.

Saying "the form works" would have been true and misleading at once. A partner
who reads four offers and a form will reasonably assume invoicing exists.

### The other six

`payments`, `options`, `structured-products`, `invoice-finance`, `credit`,
`rwa-marketplace` are all `PROVIDER_REQUIRED`. Each carries its blocker token;
`payments` and any other feature with a reachable route carries a user notice.
`GET /api/system/capabilities` now returns `productionGaps: blockedFeatures()`
alongside the capability report, so the brain can distinguish *"the registry
cannot do this"* from *"the product has not built this"* — two different
answers that both used to be silence.

---

## Verification

| Probe | Result |
|---|---|
| `phase3-pnl-accuracy-probe` | **44/44** (unchanged — the arithmetic is untouched) |
| `phase3-pnl-disclosure-probe` | **21/21** |
| `phase3-production-gaps-probe` | **16/16** |
| `phase1-unified-core-probe` | 46/46 |
| `central-os-probe` | 62/62 |
| `phase2-brain-capabilities-probe` | 40/40 |
| `phase0-edge-policy-probe` | 39/39 |
| `test/run.mjs` | exit 0, 0 failures |
| `vite build` | exit 0 |

`phase3-pnl-disclosure-probe` includes two **structural** assertions that grep
`WalletPnl.jsx` and `adapters.js` for the wiring. A unit test proving the
disclosure module is correct would not have caught the original defect — the
module did not exist, and the card was wrong. Only an assertion about the
surface can catch a surface that stops reading.

`phase3-production-gaps-probe` asserts against the **code**, not the doc: that
`Business.jsx` exists, that its form really composes a message, that no
settlement route has quietly appeared (which would make the `UI_ONLY` label
wrong), and that every unavailable feature with a route owes a notice.

---

## What is still not built

Nothing in this phase changes what the app can *do*. It changes what the app
*admits*. Specifically:

- Business settlement, payments, options, structured products, invoice finance,
  credit and the RWA marketplace still need providers.
- The RWA marketplace remains `PARTIAL` — Ostium feeds only.

These are provider/partner dependencies, not code gaps, and the matrix rows stay
non-`LIVE` until a real path exists. `productionGaps.js` fails the probe if a
route appears without the table being updated, so that day will not pass
silently.
