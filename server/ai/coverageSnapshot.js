/**
 * THE AI'S OWN COVERAGE — measured, dated, and read instead of guessed.
 * ---------------------------------------------------------------------------
 * The question behind this file: «how much of this platform can the assistant
 * actually see?» Nothing in the product could answer it, and the honest answer
 * is a fraction: of 206 registered phases, 56 reach a reasoning
 * module; of 20 AI-serving routes, 6 reach one directly.
 *
 * MEASURED, NOT ASSERTED. Every number below came out of
 * `node scripts/measure-phase-wiring.mjs --json` against the real import graph —
 * 1412 server modules and 397 routes were walked to produce it.
 *
 * WHY A SNAPSHOT AND NOT A LIVE COUNT. That walk parses the whole server tree;
 * running it inside a request would cost seconds of Active CPU on every call,
 * which is the one thing this deployment cannot afford (4 h/month). So the
 * measurement is taken by a script, committed with its date, and read here in
 * microseconds. `test/ai-coverage-snapshot.test.mjs` fails when the snapshot is
 * missing, malformed, or older than 30 days, so it cannot rot into a
 * comfortable lie.
 *
 * WHAT IT IS NOT. Not a capability claim: "a phase reaches a reasoning module"
 * says which modules are ON THE PATH from that phase to the model — not that
 * the model reasons well about it. The route list says the same kind of thing.
 *
 * Regenerate with: npm run measure:coverage
 */

export const AI_COVERAGE_SCHEMA = 'fbt.ai-coverage.v1';

export const AI_COVERAGE = Object.freeze({
  schema: AI_COVERAGE_SCHEMA,
  measuredAt: '2026-11-30T20:46:00Z',
  measuredBy: 'scripts/measure-phase-wiring.mjs',
  counts: Object.freeze({
    phases: 206,
    importedBySomething: 200,
    live: 111,
    onBackendPath: 85,
    reachingReasoning: 56,
    importedByNothing: 6
  }),
  aiRoutes: Object.freeze({ total: 20, reachingReasoning: 6 }),
  /*
   * Every AI-serving route that answers without a reasoning module behind it,
   * as of the measurement above. This is the backlog, published: it is what
   * "connect every part to the AI" still has left to do.
   */
  unwiredAiRoutes: Object.freeze(["GET /api/cron/daily","GET /api/cron/daily/:job","GET /api/cron/monitors","GET /api/cron/scenario-evidence","GET /api/cron/smart-money","GET /api/cron/status","GET /api/cron/train","GET /api/cron/watch","GET /api/forecast/:id","GET /api/forecast/status","GET /api/scenario/context","GET /api/scenario/daily/:id","GET /api/scenario/history","POST /api/forecast"]),
  server: Object.freeze({ modulesScanned: 1412, routesFound: 397 }),
  /*
   * The external seats this deployment may call. Declared, not discovered —
   * see server/aiProviderFleet.js — so the pair (declared fleet, measured
   * coverage) reads as "these are the only models behind these numbers".
   */
  externalFleet: Object.freeze(["openrouterfree","kilofree","groq","workersai"])
});
