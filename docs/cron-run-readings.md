# Scheduled runs, and what they owe the reader

Every AI route in this app reaches a reasoning module — except, until this pass,
the scheduled ones. The seven cron endpoints answered with bare counts:

```json
{ "checked": 0, "triggered": 0, "sent": 0 }
```

That JSON is **identical** for two opposite nights:

| what happened | what the payload said |
|---|---|
| the market was quiet; nothing met its trigger | `checked 12, triggered 0, sent 0` |
| the price feed was down; nothing could be judged | `checked 12, triggered 0, sent 0` |

One of these is a fact and the other is a blind spot wearing the same clothes.
A zero that means "we looked and there was nothing" must never be
indistinguishable from a zero that means "we could not look" — the same rule
that makes a missing reading `—` instead of `0` everywhere else in
`server/ai/dataRead.js`.

## The shape

Each run states its **steps** and the facts it actually produced, and
`readCronRun` (in `server/ai/dataRead.js`, the reading layer) returns a verdict:

| verdict | condition | what it means |
|---|---|---|
| `complete` | every step clean | a zero in the payload is a real zero |
| `partial` | some steps broke | name them; the rest is trustworthy |
| `dark` | every step broke | "no signal tonight" is **unproven** |
| `unmeasured` | the run reported no steps | success is unstated, not assumed |

`skipped` is its own state: a step that was never attempted cannot be evidence
that the night was quiet, so it is counted neither as clean nor as broken — and
the sentence says how many were not attempted.

## What each route reports

| route | steps | counters |
|---|---|---|
| `/api/cron/scenario-evidence` | `quotes`, `stablecoin`, `exchange`, `headlines` | archived days |
| `/api/cron/monitors` | `prices` (skipped when nothing is registered), `monitors` | checked, sent |
| `/api/cron/watch` | `watch`, `price`, `plugin` | checked, sent |
| `/api/cron/smart-money` | `alerts`, `intelligence` (a recent index pass is `skipped`, not failed) | checked, delivered |
| `/api/cron/daily` | all eleven jobs, by name | checked, sent (summed only over jobs that report them) |
| `/api/cron/daily/:job` | that one job | — |
| `/api/cron/train` | `sweep`, `training`, `execObservation` | samples |

## The log

`server/ai/cronRunLog.js` keeps the last 30 readings in one document (durable
backend when configured, instance memory otherwise — and it reports which).
`GET /api/cron/status` publishes them:

```bash
curl -s https://fbtswap.ir/api/cron/status | jq '.runs'
```

The question that matters — *did the jobs get quieter, or did they stop
seeing?* — needs a history, not one snapshot. A cron's own response body is
discarded by the caller that invokes it, so a verdict that lives only there is a
verdict nobody reads.

**Honest gap:** no screen renders `runs` yet. It is an operator endpoint
(`curl`) today; the ops panel is the natural home for it.

## Why this counts as wired

`scripts/measure-phase-wiring.mjs` counts a route as reaching reasoning only
when its handler text **calls an exported name** of a reasoning module. Each of
these handlers now calls `readCronRun(...)` and `recordCronReading(...)`
directly — no helper indirection, so the evidence is in the handler itself.
Result: **20/20 AI routes**, and `test/ai-cron-readings.test.mjs` re-derives
that evidence from `server/app.js` with its own parser, so the number is
asserted by two independent pieces of code.

That is also why `test/ai-coverage-snapshot.test.mjs` no longer pins
`reachingReasoning < total`: full coverage used to be the signature of a fake,
and now it is the measured truth. The anti-vanity guard moved to "wired +
backlog = total, backlog empty" plus the independent re-derivation above.

## Probes

```bash
npm run test:ai-cron-readings   # 63 checks: verdicts, languages, log ring, wiring, route
npm run test:ai-data-read       # 82 checks: the reading layer, including the local/verdict states
npm run test:ai-coverage        # the snapshot ratchet: ≥77 phases, ≥20 routes
```
