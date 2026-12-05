# Phase 218 — what actually changed, measured

This file exists because the pull request description for #878 said
**"the entire Persian typo dictionary was a no-op"**, and that was too strong.
It is corrected here, with the measurement, because a wrong claim in a commit
message is the same defect this repository keeps fixing: a number that looks
like a measurement and is not.

## The claim, and the correction

> "Every Persian rule in `TYPO_REPLACEMENTS` was `\b`-anchored and therefore
> matched nothing at all."

**False.** One of the twenty-three rules had no `\b` on its Persian half and
worked the whole time:

```js
[/بیت\s*کویین/g, 'بیت کوین'],   // ← no \b, so this always worked
```

So the accurate statement is: **twenty-two of twenty-three rules were dead.**
The dictionary was *mostly* dead, not entirely — and the distinction matters
because "entirely dead" and "mostly dead" imply different urgency, and because
a future reader who tests the one working rule would conclude the report was
wrong about all of them.

## Measured, rule by rule

`normalizeUpgrade4`, run at `23a4b89f` (before) and `bc23618b` (after):

| input | before 218 | after 218 | rule |
|---|---|---|---|
| `میخوام بخرر` | `میخوام بخرر` | `میخوام بخر` | `بخر+[یر]?` — **was dead** |
| `بخرر` | `بخرر` | `بخر` | same — **was dead** |
| `سواپ کنش` | `سواپ کنش` | `سواپ کن این` | `سواپ\s*کنش` — **was dead** |
| `اتروم` | `اتروم` | `اتریوم` | `اتر+وم` — **was dead** |
| `بیتکویین` | `بیت کوین` | `بیت کوین` | `بیت\s*کویین` — **already worked** |
| `bekhar` | `بخر buy` | `بخر buy` | ASCII — always worked |

## Behaviour that genuinely changed on the live path

These were verified by importing the real product modules and calling them, not
by inspecting source. Each one is a real difference in what a customer gets.

| behaviour | module | before 218 | after 218 |
|---|---|---|---|
| contradictory order detection | `intentUnderstandingEngine` | `conflict: false` | `conflict: true` |
| `دو برابر` → target % | `fios/goalReasoning` | `null` | `100` |
| Persian refusal with ZWNJ | `aiEscalation` | not recognised | recognised |
| Persian refusal with space | `aiEscalation` | not recognised | recognised |
| Arabic «لا أستطيع» | `aiEscalation` | not recognised | recognised |
| `بخرر` typo repair | `intentUnderstandingEngine` | not repaired | repaired |
| `سواپ کنش` typo repair | `intentUnderstandingEngine` | not repaired | repaired |
| `اتروم` typo repair | `intentUnderstandingEngine` | not repaired | repaired |
| `بفروشش` keeps its object | `intentUnderstandingEngine` | (unreachable) | `بفروش این` |

## Fixes that turned out to be REDUNDANT

Honest accounting of the nine files I touched. `آپشن` / `قرارداد باز` /
`پوزیشن من` in `aiQuestionShape.js` were `\b`-anchored and dead **as patterns**,
but the question was still classified `conceptual: true` by other Persian
patterns in the same list:

```
  BEFORE: 'آپشن چیه؟' → conceptual: true     ← already correct
  AFTER : 'آپشن چیه؟' → conceptual: true     ← unchanged
```

So that file's change makes the *specific* pattern work without changing the
answer the product gave. It is a correctness fix, not a behaviour fix, and the
PR described it as the latter.

The same is true of `وال` / `من` in `IntentAIUnified.jsx`: the wallet detector
had other alternatives that matched those sentences. The dead alternatives are
now live, which is right, but no customer-visible outcome changed.

## Why this file exists rather than a silent edit

The wrong sentence is in the commit message of `81e89dfd` and in the merged PR
body. Neither can be edited without rewriting history, so the correction lives
next to the code where the next reader will find it, and
`test/intent-ai/phase218-behaviour-deltas-probe.mjs` asserts the table above.
If a future change makes one of these rows false, the probe fails — including
the rows that say "already worked", because regression in the opposite
direction is just as bad.

## What the phase is still worth

The dead patterns were real. `\b` next to a Persian letter is a boundary that
cannot be satisfied, and twenty-two rules plus two genuinely customer-visible
behaviours (the conflict guard and the refusal detector) depended on them.
The conflict guard is the one that matters most: a Persian "buy and sell the
same asset at once" was accepted as an unambiguous order.

Correcting the size of the claim does not change the fix. It changes whether
the report can be trusted, which is the part this repository keeps getting
wrong.

---

## Found but NOT fixed — recorded so it is not lost

Working through the behaviour table surfaced a bug that **predates Phase 218**.
It is deliberately not fixed here.

### A colloquial Persian price question is classified as conceptual

```
'قیمت اتریوم چیه؟'        → conceptual: true     ← wrong
'قیمت اتریوم چقدر است؟'   → conceptual: false    ← right
```

Verified identical at `23a4b89f` and `bc23618b`, so Phase 218 neither caused
nor worsened it.

**Why it matters.** `classifyQuestionShape` decides whether the AI answers from
live data or from knowledge. A user asking *"what's the price of ETH"* in the
way people actually type it gets a conceptual answer — a definition of ETH —
instead of a number. This is the same failure class as the ones Phase 217 and
218 were about: the product silently answers a different question than the one
asked, and nothing errors.

**Why it is not in this diff.** Phase 218 is nine files of `\b` replacement.
A fix for question classification arriving in that commit would be a fix
nobody looks for later, in a PR whose description is already being corrected
for overclaiming. It needs its own phase, its own probe, and its own
before/after measurement.

**How it stays visible.** `phase218-behaviour-deltas-probe.mjs` pins the
current wrong answer with the message
`KNOWN BUG (pre-218) has been fixed — update docs/PHASE-218-WHAT-CHANGED.md`.
The day someone fixes it, that test fails loudly and points at this document.

### Also worth a phase

The sweep in `phase218-multilingual-boundary-probe.mjs` §4 covers exactly
`server/*.js`, `server/**/*.js`, `src/**/*.js`, `src/**/*.jsx`. Everything
below is **unmeasured** — not "checked and clean":

- `scripts/**`, `api/**`, and `.mjs` tooling — the glob does not include them.
  I ran a one-off scan of `scripts/` and `api/` and found no `\b`+Persian, but
  that scan is not committed and will not run again. It is a fact about today,
  not a guarantee.
- `new RegExp(...)` assembled from string fragments at runtime — the sweep
  reads source lines, so a `\b` built by concatenation is invisible to it.
- `\B` (the negated boundary) — **measured**: zero occurrences next to
  Persian in the swept tree, so there is nothing to fix today. It is listed
  because the sweep does not look for it, and the next author may add one.
- Arabic and Urdu beyond the two phrases touched in `aiEscalation.js` — no
  coverage, no claim.
