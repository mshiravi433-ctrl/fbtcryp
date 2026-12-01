/**
 * THE AI'S OWN COVERAGE — measured, dated, and read instead of guessed.
 * ---------------------------------------------------------------------------
 * The question behind this file: «how much of this platform can the assistant
 * actually see?» Nothing in the product could answer it, and the honest answer
 * is four different fractions, because "connected" has four different meanings
 * and collapsing them into one number is how a coverage metric starts lying:
 *
 *   · 83 of 206 phases are on the BACKEND path (a server module a route uses imports them);
 *     42 of those reach a reasoning module.
 *   · 91 are on the CLIENT path (a module the app entry actually reaches imports them).
 *   · 13 reach a reasoning module through the browser's graph
 *     (78 more are on the client path without reaching one).
 *   · 89 are only re-exported by the barrel that the client loads: loadable,
 *     with nothing proving they are called.
 *   · 0 are imported by nothing at all.
 *
 * MEASURED BY PATH, NOT BY NAME. Until this pass the "reaches a reasoning
 * module" test compared FILE NAMES: the marker 'src/lib/central/intent.js' has
 * the basename 'intent', so every 'server/intent*.js' importer counted as
 * reasoning, and 35 phases that reached nothing were published as connected.
 * The measure is now a walk of the reverse import graph from the reasoning
 * modules plus the client entry, and the number went DOWN when it got honest.
 *
 * Of 21 AI-serving routes, 21 reach a reasoning module directly.
 *
 * MEASURED, NOT ASSERTED. Every number below came out of
 * `node scripts/measure-phase-wiring.mjs --json` against the real import graph —
 * 2039 server modules and 398 routes were walked to produce it.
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
  measuredAt: '2026-12-01T22:24:59Z',
  measuredBy: 'scripts/measure-phase-wiring.mjs',
  counts: Object.freeze({
    phases: 206,
    importedBySomething: 206,
    live: 117,
    onBackendPath: 83,
    reachingReasoning: 42,
    importedByNothing: 0,
    /* Wired in the BROWSER: a module the app entry reaches imports them. */
    onClientPath: 91,
    /* Loaded only because the barrel is on the client path — nothing proves a
       call site exists. Its own number so neither claim has to cover it. */
    barrelReachable: 89,
    barrelOnly: 89,
    /* Reach a reasoning module through the BROWSER's import graph. */
    reachingReasoningOnClient: 13
  }),
  aiRoutes: Object.freeze({ total: 21, reachingReasoning: 21 }),
  /*
   * Every AI-serving route that answers without a reasoning module behind it,
   * as of the measurement above. This is the backlog, published: it is what
   * "connect every part to the AI" still has left to do.
   */
  unwiredAiRoutes: Object.freeze([]),
  /*
   * ─── THE PHASE BACKLOG, NAMED ─────────────────────────────────────────────
   * Phases a backend module imports that still reach no reasoning module. This
   * is what "connect every part of the app to the AI" has left to do on the
   * backend, as ids rather than as a subtraction the reader has to perform.
   */
  backendWithoutReasoning: Object.freeze(["abuse-rate-limits","agent-fleet-gov","assurance-network","break-glass-support","capital-bond-ops","continuous-verification","cost-kill-spend","data-lifecycle","dependency-attestation","failover-capacity","fee-integrity","gameday-rehearsal","honest-backtest","incident-command","intent-chaos","lending-adapters","live-dca","live-quote-lock","mev-shield","model-supply-chain","onchain-receipt","program-control","public-api","public-disclosure","receipt-error-taxonomy","regulatory-reporting","release-train","residency-legal-hold","secret-rotation","session-persistence","signer-guardian-ops","simulation-gate","smart-wallet-policy-guardian","sustainment-governance","telemetry-integrity","terms-diff","third-party-verification","upgrade8-orchestration","user-sovereignty","wallet-signing-runtime","workforce-access"]),
  /*
   * Schedulers among the unwired routes. Not wired on purpose: a cron job that
   * calls a model so the metric looks better is a cost with no reader.
   */
  actuatorAiRoutes: Object.freeze([]),
  server: Object.freeze({ modulesScanned: 2039, routesFound: 398 }),
  /*
   * The external seats this deployment may call. Declared, not discovered —
   * see server/aiProviderFleet.js — so the pair (declared fleet, measured
   * coverage) reads as "these are the only models behind these numbers".
   */
  externalFleet: Object.freeze(["openrouterfree","kilofree","groq","workersai"])
});
