# FBT PHASE 2 — AI BRAIN 2.0: COMPLETION RECORD

**Date:** 2 December 2026 · **Branch:** `arena/a996b645-fbtcryp` (from `main` @ `5d7660`)
**Status:** Phase 2 complete — 40/40 new assertions, all Phase 1 gates still green, production build green, zero 5xx.

> **Naming note (required by the Phase 0 report §4-4):** this document belongs to
> the **Super App roadmap**. Phase 2 = **AI Brain 2.0**. It is *not*
> `server/phase2Schemas.js` (the old portfolio-agent schema) and *not*
> `docs/INTENT-AI-PHASE2-FA.md` (the older numbering).

---

## 1. What Phase 2 actually was

The Phase 0 audit settled this before any code was written: **all ten
capabilities already exist**. `aiConfidence.js`, `aiConsensus.js`,
`aiLearning.js`, `aiToolBroker.js`, `aiQuotaBudget.js`, `aiProviderFleet.js`,
`aiCollaboration.js` and the multilingual output layer are all present, wired,
and covered by unit tests (`ai-*.test.mjs`: 679 tests, 673 passing before this
phase and 673 passing after it — the 6 failures are pre-existing and unrelated,
see §7).

So Phase 2 was **proof and gap-closing**, exactly as the roadmap said. The gap
it closed is not a missing capability but a missing *answer*:

> **No surface could say which of the ten abilities this deployment has, right
> now, with the keys it has.**

`/api/system/capabilities` answers a different question — which **modules** are
registered. `/api/ai/status` answers a third — whether a **model** can answer.
Neither said *"consensus is DEGRADED because you configured one provider"*, and
nothing anywhere said *"the daily allowance is spent"* before a turn discovered
it by failing.

---

## 2. What was built

### 2.1 `server/ai/brainCapabilities.js` — the live capability report

`brainCapabilityReport({ owner })` returns the ten capabilities, each with:

| field | meaning |
|---|---|
| `status` | `AVAILABLE` · `DEGRADED` · `EMPTY` · `BLOCKED` |
| `reason` | a machine code (`NO_PROVIDER_KEY`, `QUOTA_EXHAUSTED`, …) — never prose |
| `fix` | the one action that would change the verdict, when one exists |
| `detail` | what the capability is for, one line |
| `evidence` | the measurements the verdict was derived from |

The four verdicts are deliberate and **`EMPTY` is the important one**:

* `AVAILABLE` — it can do its job now, proven by its own data.
* `DEGRADED` — it works, but a dependency is missing. `reason` names it.
* `EMPTY` — wired and healthy, **nothing has happened yet**. A brand-new
  deployment has zero decisions to learn from; that is not a fault, and
  reporting it as `AVAILABLE` with a fabricated number would be.
* `BLOCKED` — it cannot do its job and that is ours to state plainly.

**The report calls no provider.** It is polled, CDN-cached for a minute, and a
status read that spent quota would be a status read that causes the outage it
reports. This is asserted (`§P2-D`, "the new route does not spend provider
quota").

### 2.2 The honesty rules (this is the real deliverable)

A status endpoint is the easiest place in a codebase to lie, because nobody
diffs it against reality. Each way this report *could* lie is now a test:

| the lie | the rule enforced |
|---|---|
| "consensus works" on a one-key deployment | one seat → `DEGRADED` / `ONE_PROVIDER_CONFIGURED`; two seats → `AVAILABLE` |
| "0 used / 0 limit" when no provider exists | a keyless fleet reports `null`, never `0` — zero reads as *spent*, the opposite of *nothing to spend* |
| "learning is fine" with no decisions | `EMPTY`, not `AVAILABLE` |
| "learning crashed, so: 0 decisions" | an unreadable store reports `null`, not `0` |
| "memory works" for an IP address | an `ip:` bucket is a rate-limit key, not a person → `DEGRADED` / `NO_USER_IDENTITY` |
| a device id echoed into a cached payload | only the *kind* of identity is published (`dev:(redacted)`) |
| a provider's error text in a public payload | `servingFrom` is collapsed to `degraded`; the provider's own words stay on the operator surface |
| "complete" while things are degraded | `complete` means **all ten** `AVAILABLE`; `ready` means **none BLOCKED** |

`ready` and `complete` are two different questions and the report refuses to
merge them: a keyless server is `ready: true, complete: false` — it can answer
from internal rules, and it is not a fully-keyed brain.

### 2.3 `GET /api/brain/system/brain-capabilities`

Mounted on the existing brain router (`server/ci/api.js`), next to
`/system/health` and `/system/capabilities` — not a new gateway.

* `200` with all ten and `cache-control: max-age=60`.
* `?capability=CONSENSUS` narrows to one entry **and keeps the summary**, so a
  single badge does not lose the context.
* An unknown id is a **404 that names the ten**, never an empty object (which
  would read as "no such ability" *and* "no abilities" at once).

### 2.4 `src/lib/central/client.js` — the reading side

* `brainCapabilities()` — the whole report.
* `brainCapability(id)` — one entry.
* `describeBrainCapability(cap, { locale })` — the one-line sentence for a
  panel, in Persian or English. **It never upgrades a verdict**: `DEGRADED`
  does not become "fine" and `EMPTY` does not become "zero results". The
  `reason` is passed through as the server's own code — a client that re-words
  it will eventually contradict the server.

---

## 3. Live output (this sandbox, no API keys)

```
GET /api/brain/system/brain-capabilities → 200

UNDERSTANDING   AVAILABLE
CONFIDENCE      AVAILABLE   score 85 · HIGH · CONFIRM_INTERPRETATION
CONSENSUS       DEGRADED    ONE_PROVIDER_CONFIGURED — a debate needs two seats
TOOLS           AVAILABLE   catalogue read-only by construction
COST_CONTROL    AVAILABLE
FAILOVER        DEGRADED    SINGLE_PROVIDER — there is nowhere to fail over to
COLLABORATION   DEGRADED    collaboration degrades to a single voice
LEARNING        EMPTY       NO_CONFIRMED_DECISIONS_YET
MEMORY          DEGRADED    NO_USER_IDENTITY
MULTILINGUAL    AVAILABLE   12 output locales (fa, ar, ur = RTL)

summary: ready=true  complete=false  blocked=[]  byStatus={AVAILABLE:5, DEGRADED:4, EMPTY:1}
```

That output is the point: **five available, four honestly degraded, one
honestly empty, zero blocked** — and every non-AVAILABLE row carries the fix.

---

## 4. Evidence

| check | result |
|---|---|
| `node test/phase2-brain-capabilities-probe.mjs` | **40/40** |
| `node test/central-os-probe.mjs` (Phase 1 gate) | **62/62** |
| `node test/phase1-unified-core-probe.mjs` | **46/46** |
| `intent-os-confirm-http-probe` | **32/32** |
| `intent-os-execution-flow-probe` | **44/44** |
| `mcp/mcp-probe.mjs` | **40/40** |
| `fios/fios-core-probe.mjs` | **159/159** |
| `node --test test/intent-ai/ai-*.test.mjs` | 673/679 — **identical to the pre-change baseline** |
| 16 live routes (`/api/health`, `/api/system/*`, `/api/brain/system/*`, …) | all as before; `/api/markets` 502 and `/api/crypto` 404 verified **pre-existing** by running the unmodified tree |
| hostile input on the new route (unknown id, 5 KB query, POST to a GET) | 404 / 404 / 404 — **zero 5xx** |
| server log | 0 unhandled, 0 TypeError, 0 ReferenceError |
| `vite build` (with the repo's documented heap flags) | exit 0 |

---

## 5. Files changed

```
server/ai/brainCapabilities.js        NEW — the ten-capability report + honesty rules
server/ci/api.js                      GET /system/brain-capabilities (+ docs header)
src/lib/central/client.js             brainCapabilities(), brainCapability(),
                                      describeBrainCapability()
test/phase2-brain-capabilities-probe.mjs  NEW — 40 assertions
test/run.mjs                          registers the Phase 2 probe in the default suite
```

No route, module, feature or contract was removed. The only existing file with
behavioural change is `client.js`, which gained three exports; every previous
export is untouched (21 → 24).

---

## 6. What Phase 2 now guarantees

1. **Any deployment can be asked what it can do** — from the running server, in
   one call, without spending a token.
2. **The answer cannot overstate it.** One key is not consensus, a cold start is
   not a fault, and an exhausted budget is not a surprise discovered mid-turn.
3. **Every degraded capability names its fix**, in the order that would fix the
   weakest thing first.
4. **No secret, no device id, and no provider error text** reaches a payload
   that a CDN caches for a minute.
5. **The brain still cannot execute, sign, or move funds** — the report says so
   in its own `authority` block, and `TOOLS` proves the catalogue is read-only
   by construction.

---

## 7. Known pre-existing failures (verified, NOT caused by this phase)

The same six `ai-*.test.mjs` failures exist on the untouched tree:

* `ai-benchmark-suite.test.mjs` — asserts a pinned model id
  (`gemini-2.5-(pro|flash)`); the ladder now resolves `gemini-flash-latest`.
* `ai-deploy-patience.test.mjs` P4 — counts 3 curl helpers where it expects 2.
* `B4`–`B7` (retry/offline surface) — same file family, same pre-existing drift.

Plus, unchanged from Phase 1: `phase-status-summary-and-cron-jobs` (asserts 12
cron jobs, there are 9), and the two runner-mismatch files.

None of these are touched by Phase 2, and none are in the Phase 2 surface.

---

## 8. Before Phase 3

Two items from Phase 0 remain open and still cost nothing to fix relative to
their risk:

* **CI runs zero tests.** The 40 assertions above — and all 108 from Phase 1 —
  are enforced by a probe that nothing runs automatically. One workflow
  (`node test/run.mjs`) turns both records into a gate.
* **Rate limiting is a single global window.** `/api/brain` has its own
  per-device budget, but the HTTP surface as a whole still has no per-route
  allowance, and `CORS_ORIGIN` still defaults to reflective.
