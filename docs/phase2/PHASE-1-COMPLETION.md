# FBT PHASE 1 — UNIFIED CORE: COMPLETION RECORD

**Date:** 2 December 2026 · **Branch:** `arena/a996b645-fbtcryp` (from `main` @ `5d7660`)
**Status:** Phase 1 complete — 108/108 central-brain assertions, production build green, no 5xx under hostile input.

---

## 1. What "Phase 1" meant, and what was actually missing

Phase 1 of the roadmap is *FBT Unified Core*: every module behind one gateway,
one state store, one event bus, one tool registry, one identity/permission
layer, one provider manager, one observability surface.

**That infrastructure already existed** — `server/central/` (20 files, 3,785
lines) with 32 registered modules, `/api/system/*`, `/api/tools/*`,
`/api/intent*`, an event bus, a capability manager, a policy engine, a retry
and error-intelligence engine. The pre-existing probe `test/central-os-probe.mjs`
was already passing 60/60.

So this phase was **not** a build. It was a *forensic* pass against the running
server, and it found seven real defects. Each is listed below with the fix and
the assertion that now guards it.

---

## 2. Defects found and fixed

### D1 · 29 of 32 modules were permanently INCOMPLETE (§40)
`FEATURE_REQUIREMENTS` judged every module against a full
quote→prepare→simulate→execute→verify execution feature. Read-only modules
(markets, news, signals, lab…) can never satisfy that, so the dashboard was
permanently red — a warning nobody can act on is a warning everybody ignores.

**Fixed** with two honest axes (`registry.js`, `constants.js`):
* `CORE_REQUIREMENTS` — every module must have these: capability, state,
  health, read, tool, permissions, error, recovery, events.
* An **execution model**: `EXECUTE` modules must either provide a real
  `execute` operation or declare `executionModel: 'HAND_OFF'` (the user's wallet
  signs; the adapter refuses server-side execution *by design*).
* New `BLOCKED` verdict: a module that claims `SERVER_SIGN`, or claims
  `EXECUTE` with no path and no hand-off, is now **blocked**, not "incomplete".

Result: **32/32 COMPLETE, 0 BLOCKED** — and the audit still fails when it should
(proven by three deliberately broken test modules in the probe).

### D2 · The confirmation gate opened on EMPTY orders (§18)
`"سواپ کن"` produced a confirmation card for `{asset:null, targetAsset:null,
amountUsd:null}`. Policy passed it because nothing in it was invalid — only
absent. The user could press "تأیید و ادامه" on a trade with no asset, no
amount and no network.

**Fixed** with a slot gate (`pipeline.fillExecutionSlots` / `slotQuestion`):
* Missing parameters become a `QUESTION` with status `AWAITING_INPUT`.
* The intent stays alive: the **next message fills the remaining slots** and
  the same order continues (`"USDC به ETH"` → `"۵۰ دلار"` → confirmation).
* Slots are cleared on COMPLETED / CANCELLED, never on AWAITING_* — the first
  version of this fix cleared them on the question itself and broke the flow
  (found and fixed inside this phase).
* The same hole was closed on the **live browser path**
  (`server/aiIntentOS.js` `validateAction`) where `NEEDS_SIZE` now requires a
  positive amount and an asset before a card exists.

### D3 · Every chat order failed with `BAD_FROM_CHAIN` (§7)
`fromChain`/`toChain` reached the cross-chain engine as `null` for any order
that did not name a network, so the quote always failed.

**Fixed** with `resolveExecutionDefaults`: the app's own default network (BSC,
56) is applied and **reported as an assumption** (`params.assumed`) — the
confirmation text says "شبکه پیش‌فرض FBT (BSC) در نظر گرفته شد". A user-supplied
network is never overridden. A bridge destination spoken as "به آربیتروم" is
kept as the destination instead of being mistaken for the source.

### D4 · Cross-owner reads on `/api/intent/:id` (§35)
Without the `x-fbt-device` header a caller fell back to `ip:<addr>`. Behind a
proxy/CDN that address can be **shared**, so unrelated users could land in the
same brain session; and any caller who knew an intent id could read its full
record (message, entities, plan).

**Fixed**:
* No device header → `anon` (a working read-only brain that never inherits, and
  never lists, another caller's session).
* `GET /api/intent/:id` is owner-checked and answers **404** (not 403 — a 403
  confirms the id exists and is an enumeration oracle).
* `GET /api/intents` never lists the anonymous bucket.

### D5 · The lending adapter refused instead of handing off (§33)
`lending.prepare` answered `OPERATION_NOT_SUPPORTED` while the BFF at
`POST /api/lending/transaction/:action` had been building exact unsigned Aave
calldata (approve + supply/borrow/repay/withdraw, idempotency, RPC failover,
gas estimate) all along. The brain simply was not calling it.

**Fixed**: `lending.prepare` now calls the real BFF **in-process**, with full
input validation (`action` allowlist, wallet required, positive amount) and
returns `{ unsignedTx, signer: 'user-wallet', signed:false, broadcast:false }`.
`borrowing.prepare` reuses it with `action:'borrow'`; `borrowing.simulate`
computes a projected health factor from the client's real positions.
When the upstream RPC is unreachable the refusal is the RPC's own code — never
a fabricated success.

### D6 · No global error handler — HTML stack traces for a JSON API
`next(err)` fell through to Express's default handler, which answers **HTML
containing the stack**, breaks every JSON client (central brain, MCP, developer
API) and leaks internals.

**Fixed** (`server/app.js`, last middleware): `/api/*` always answers JSON with
the right status — `400 INVALID_JSON`, `413 PAYLOAD_TOO_LARGE`,
`400 REQUEST_ABORTED`, `5xx` with the message withheld from the response and
logged instead. Verified: bad JSON, no body, 2 MB body, bad module id, negative
amount, unknown intent — all structured, **zero 5xx**, server stayed up.

### D7 · The slot question was invisible to the frontend
`needsInput()` added to `src/lib/central/client.js`; `CentralBrainContext` now
carries `awaitingInput { awaiting, missing, question, intentId }` on the turn so
the chat can show the question and the outstanding fields.

### Also fixed along the way
* `rememberTurn` now records the portfolio anchor so an anaphoric
  `"بفروشم؟"` resolves to the **largest holding** (`asset:largestHolding(70%)`
  — the source is reported, never guessed silently).
* `resolveContext` no longer overrides a clarification it just resolved.
* Slot continuation merges three layers: this message → the question's captured
  slots → the previous turn's entities.
* A SELL/BUY no longer demands a `targetAsset` (a market order sells *into* the
  quote asset).
* `POST /api/system/registry/resync` — re-registers the shipped adapters on a
  long-lived instance without a redeploy.

---

## 3. Evidence (all executed, none assumed)

| Check | Result |
|---|---|
| `test/phase1-unified-core-probe.mjs` (new, 46 assertions) | **46/46** |
| `test/central-os-probe.mjs` (pre-existing, 62 assertions) | **62/62** |
| `test/mcp/mcp-probe.mjs` (read-only boundary) | **40/40** |
| `test/fios/fios-core-probe.mjs` | **159/159** |
| `intent-os-confirm-http-probe` / `intent-os-execution-flow-probe` | **32/32**, **44/44** |
| `node --check` on all 449 server/api/mcp/sdk files | **0 errors** |
| Production `vite build` (`NODE_OPTIONS=--max-old-space-size=2700`) | **exit 0** |
| `seo-audit` + `seo-discovery` (needs `dist/`) | **30/30** (was 2/30 without a build) |
| Live boot without any API key, 12 endpoints | all **200**, cold start 137 ms CPU |
| Hostile input: empty/oversized/malformed JSON, path-ish module id, negative amount | all **4xx JSON**, no 5xx, server alive |
| Server log after the hostile run | **0** unhandled / uncaught / TypeError |

**Known pre-existing failures (not caused by this phase — verified by stashing
every change and re-running):**
* `test/intent-ai/phase-status-summary-and-cron-jobs.test.mjs` — 5/8. The daily
  cron has **9** jobs; the test still asserts 12. Also fails on unmodified
  `main`.
* `test/market-category-route.test.mjs` is a `node:test` file; it must be run
  with `node --test` (passes 2/2), not under vitest.
* `test/first-paint-lazy-css.test.mjs` is a vitest file (env-dependent).

None of these are touched by Phase 1. They belong to **Phase 0's CI baseline**
work: the repo still has **no workflow that runs tests**, which is why a
stale assertion like the cron one can sit red indefinitely.

---

## 4. Files changed

```
server/central/constants.js     CORE_REQUIREMENTS, execution models, verdicts, AWAITING_INPUT
server/central/registry.js      two-axis completeness, BLOCKED, registryStatus()
server/central/adapters.js      lending HAND-OFF→BFF, borrowing prepare/simulate,
                                dydx prepare/simulate, executionModel declarations
server/central/pipeline.js      slot gate + slot question, disclosed defaults,
                                slot continuation, portfolio anchor, pending-slot lifecycle
server/central/contextEngine.js largestHoldingAsset(), anaphora anchor
server/central/router.js        owner isolation (404), anon bucket, registryStatus
                                on /system/health, POST /system/registry/resync
server/central/index.js         new exports
server/aiIntentOS.js            NEEDS_SIZE slot gate on the live browser path
server/app.js                   global structured error handler (last middleware)
src/lib/central/client.js       needsInput()
src/context/CentralBrainContext.jsx  awaitingInput on the turn
test/phase1-unified-core-probe.mjs   NEW — 46 assertions
test/central-os-probe.mjs       4 assertions updated (documented) for the slot gate
test/run.mjs                    registers the new probe in the default suite
```

No route, module, feature or contract was removed. Every change is additive or
a tightening of an existing behaviour; the four updated assertions are the only
ones whose *meaning* changed, and each carries the reason in the test body.

---

## 5. What Phase 1 now guarantees

1. Every module is honestly accounted for — complete, or explicitly blocked.
2. No financial order can be confirmed before its size and asset are known; the
   brain asks for what is missing and remembers what it was told.
3. Every default the system applies is disclosed to the user.
4. One caller can never read or act on another caller's intent.
5. The server builds transactions and hands them to the wallet; it never signs,
   never broadcasts, and every `EXECUTE` module proves that by refusing.
6. The API always answers JSON with a correct status — including when it fails.

---

## 6. Before Phase 2 (recommended, from the Phase 0 report)

Phase 2 (AI Brain 2.0) builds on this core; two items from Phase 0 are still
open and are cheap relative to their risk:

* **CI runs zero tests.** Every guarantee above is enforced by a probe that
  nothing runs automatically. One workflow (`node test/run.mjs` +
  `test/phase1-unified-core-probe.mjs`) turns the whole record into a gate.
* **Rate limiting is a single global window** (`RATE_LIMIT`, default 120/min per
  tg-id or IP) with `CORS_ORIGIN` defaulting to reflective. The central brain
  now has a 6-slot-question loop guard (via the tool-router loop detector) but
  the HTTP surface itself has no per-route budget.

Neither blocks Phase 2; both should land before anything is exposed publicly.
