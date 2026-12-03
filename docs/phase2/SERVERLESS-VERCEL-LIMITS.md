# Vercel / serverless limits — what this app assumes, and what it must not

`vercel.json` runs `api/index.js` as a lambda. That is a different execution
model from `node server/index.js`, and four assumptions the Central OS was
written against do not survive the move. This document records each one, the
bug it caused, and what now holds.

---

## 1. No process outlives the request

A lambda handles one request and its module state is discarded (or, worse, kept
by a container that is later reused for a different request — you cannot rely on
either).

**The bug this caused.** Every order that needs confirmation spans at least two
HTTP requests: the one that *proposes* it and the one that *confirms* it. Those
were not guaranteed to reach the same instance. Measured on a fresh process:

```
POST /api/intent            → AWAITING_CONFIRMATION, intentId: intent_…
POST /api/intent/:id/confirm → 404 INTENT_NOT_FOUND
```

The user pressed «تأیید» on a real order and was told it never existed.

**What now holds.** `pipeline.js` writes the intent record through to the shared
store at every non-terminal branch, and `getIntentAsync()` reads it back when
this instance has never seen it.

There were **two** early-return branches that never reached the end-of-function
write — the slot gate (`AWAITING_INPUT`) and the clarification branch. Both are
the *common* case in serverless: a question the user has not answered yet is
exactly the state that has to survive. Both now persist explicitly, and
`serverless-contract-probe.mjs` asserts the write exists *inside the slot-gate
block* rather than merely somewhere in the file.

After the fix, the same sequence returns:

```
POST /api/intent/:id/confirm → 409 INTENT_NOT_AWAITING_CONFIRMATION:AWAITING_INPUT
```

409 is the correct answer. The order was found; it simply is not waiting for
confirmation. A 404 and a 409 are the difference between "your order vanished"
and "your order is waiting for you".

## 2. The filesystem is read-only except `/tmp`

`/tmp` is writable, is **not** shared between lambdas, and disappears when the
container is recycled. It does, however, survive a soft restart of the *same*
container — which process memory does not guarantee.

`server/store.js` therefore has three tiers, and reports which one is active
instead of implying the best one:

| Tier | Survives | Reported as |
|---|---|---|
| Shared store (Blob / Upstash) | any instance | `shared-store` |
| `/tmp` on a serverless host | soft restart of this container | `container-tmp` |
| Process memory | the current request | `process-memory` |

**`/tmp` is not durable storage and is never reported as such.** `storeDurable()`
still returns `false` without credentials, and
`canResumeAcrossInstances` stays `false`. If you need an order to be
confirmable on any instance, configure `BLOB_READ_WRITE_TOKEN` or Upstash —
nothing in this repo substitutes for that.

Writes go through a write-then-rename so a concurrent read never sees a
half-written file, and a failed `/tmp` write never fails the request.

## 3. The function budget is real

`functions["api/index.js"].maxDuration` is 60s. A quote that touches four
providers has to fail honestly inside that window rather than be killed at the
edge with no response. The probe asserts the key exists (so the platform default
never silently decides) and that it stays within the documented ceiling.

Cold-start cost, measured on this repo: **~350ms / 27MB heap**. That is billed
before the first byte is served, so module-level work has to stay cheap:

- No network calls at import time (verified — there are none).
- No synchronous file reads at import time. The one `readFileSync` in
  `server/app.js` is behind `readAppVersion()` and only runs on `/api/version`.

## 4. Timer callbacks do not run on a lambda

`server/app.js` has nine `setInterval` calls. **Every one is a rate-limit cache
pruner** — `for (const [k, v] of hits) if (now > v.reset) hits.delete(k)`.

They are harmless on lambda: the cache is per-instance and dies with it, so
there is nothing to prune. They are *not* business logic, and there is no
scheduled work hidden in a timer. Anything that must run on a schedule belongs
in `vercel.json` → `crons`, which is where the four existing jobs live
(`/api/cron/daily`, `/api/cron/train`, `/api/cron/smart-money`,
`/api/cron/scenario-evidence`), all gated on `CRON_SECRET`.

If you add a `setInterval` that does real work, it will silently never run in
production. That is the failure mode this section exists to prevent.

---

## What `/api/system/health` now reports

```json
"runtime": {
  "serverless": true,
  "region": "fra1",
  "deployment": "production",
  "intents": {
    "durable": false,
    "tier": "container-tmp",
    "canResumeAcrossInstances": false,
    "canResumeAfterSoftRestart": true,
    "note": "orders survive a soft restart of this container but NOT a move to another instance — set BLOB_READ_WRITE_TOKEN (or Upstash) for orders confirmable anywhere"
  },
  "volatile": ["module health cache", "capability error ledger", "cart/action dedupe window", "event ring buffer"]
}
```

An operator can see the deployment's own limits in one GET instead of finding
out when a user's confirmation 404s.

---

## Known limits that are NOT fixed

These are honest gaps, not oversights:

- **Anti-duplicate is atomic WITH Upstash, and says so when it is not.**
  `createAction` now claims a request id with `SET NX` (`upstashTrySetIfAbsent`,
  90 s lease covering the creation window only). A duplicate that lands on
  another lambda is refused and the user is told, instead of a second action
  being proposed. With no `UPSTASH_REDIS_REST_*` configured there is no atomic
  primitive available, so it returns `durable: false` with a named reason
  (`NO_ATOMIC_BACKEND`, or `LEASE_BACKEND_UNREACHABLE` if Redis is down).
  Blob storage is deliberately never used here: it is last-writer-wins and must
  not become a payment lock. Proven by `test/durable-central-state-probe.mjs`
  §D-1/§D-2.
- **The capability health cache is shared WITH Upstash; the error ledger is
  still local.** `healthCache` reads and writes Redis first, so two lambdas in
  the same 30 s window return one answer and upstream is probed once (§D-3
  counts the upstream hits). `/api/system/modules` reports which world it is in
  under `healthCache: { shared, backend, scope, caveat }` rather than implying a
  global truth it cannot see. `errorLedger` remains in-memory on purpose: it is
  a local observation, and sharing it needs Redis counters plus a window policy
  that this change does not claim to have.
- **Unpriced/underspecified behaviour under a cold start is unchanged.** If the
  memory tier is lost, «بفروشم؟» re-resolves the asset from the request context
  or asks — it does not guess. That is correct, but it does mean the first
  message after a hard cold start may ask a question the user thought was
  already answered. With a shared store configured, it does not.

## Verification

`test/serverless-contract-probe.mjs` — **16/16**, run in CI:

| Section | Asserts |
|---|---|
| §SL-1 | a durable read exists; a write exists at **every** resumable branch (counted, and inside the slot-gate block specifically); a written intent can be read back |
| §SL-2 | the three tiers are reported distinctly; durability is never claimed without credentials; `/tmp` never reported as durable |
| §SL-3 | `maxDuration` is declared and within the ceiling; cold-start work is measured |
| §SL-4 | a large-but-legitimate record is trimmed, not rejected |
| §SL-5 | no relative-path writes; no `.listen()`; the two browser-shipping modules import no `node:` builtins |
