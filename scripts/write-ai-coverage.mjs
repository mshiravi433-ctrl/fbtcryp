#!/usr/bin/env node
/**
 * Refresh `server/ai/coverageSnapshot.js` from a real import-graph measurement.
 *
 * The snapshot is what `/api/ai/status` publishes as `coverage`, so it has to
 * be produced the only way a coverage number can be honest: by walking the
 * server tree and reading it, not by editing a constant. This script runs
 * `scripts/measure-phase-wiring.mjs --json` (the single source of truth for the
 * walk), then rewrites the module with fresh numbers and a fresh
 * `measuredAt`.
 *
 * Run it when wiring actually changed — after connecting a phase or a route to
 * a reasoning module — and commit the result. `test/ai-coverage-snapshot.test.mjs`
 * fails once the date is older than 30 days, which is the reminder.
 *
 * Run: npm run measure:coverage
 */
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

const run = spawnSync(process.execPath, [resolve(root, 'scripts/measure-phase-wiring.mjs'), '--json'], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024
});

if (run.status !== 0) {
  console.error(run.stderr || 'measurement failed');
  process.exit(1);
}

const measured = JSON.parse(run.stdout);
const c = measured.counts || {};
const routes = measured.aiRoutes || [];
const reaching = routes.filter((r) => (r.reasoning || []).length > 0);
const measuredAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

/* The routes that reach NO reasoning module, kept as an actionable list rather
   than only a count: "3 of 20" tells an operator coverage is thin, this tells
   them which three are wired and which seventeen are not. It is read by
   /api/ai/diagnose so the backlog is visible in production, not just in a PR. */
const unwired = routes
  .filter((r) => !(r.reasoning || []).length)
  .map((r) => `${r.method || 'GET'} ${r.path}`)
  .sort();

/*
 * ACTUATORS ARE NOT DEBT.
 *
 * The cron endpoints serve the AI in the scheduling sense — they run a job,
 * they do not answer a question — so "reaches no reasoning module" describes
 * them correctly and is not a defect to fix by bolting a model call onto a job
 * that already costs money to run. They stay in the report, in their own list
 * with a reason, so the number of routes that genuinely answer without
 * reasoning cannot hide behind them.
 */
const ACTUATOR_PATHS = /^\/api\/cron\/(watch|monitors|train|daily|smart-money|scenario-evidence)(\/|$)/;
const actuators = unwired.filter((route) => ACTUATOR_PATHS.test(route.replace(/^(GET|POST|PUT|PATCH|DELETE|ALL)\s+/, '')));

/* The actionable backlog, named: phases a backend module imports and that still
   reach no reasoning module. A count alone sends the next pass looking for them. */
const backendWithoutReasoning = (measured.rows || [])
  .filter((r) => r.routeImporters && r.routeImporters.length && !r.connectedToAI)
  .map((r) => r.id)
  .sort();

const { DEFAULT_PROVIDER_FLEET } = await import('../server/aiProviderFleet.js');

const body = `/**
 * THE AI'S OWN COVERAGE — measured, dated, and read instead of guessed.
 * ---------------------------------------------------------------------------
 * The question behind this file: «how much of this platform can the assistant
 * actually see?» Nothing in the product could answer it, and the honest answer
 * is four different fractions, because "connected" has four different meanings
 * and collapsing them into one number is how a coverage metric starts lying:
 *
 *   · ${c.onBackend} of ${c.phases} phases are on the BACKEND path (a server module a route uses imports them);
 *     ${c.connectedToAI} of those reach a reasoning module.
 *   · ${c.onClient} are on the CLIENT path (a module the app entry actually reaches imports them).
 *   · ${c.connectedToAIOnClient} reach a reasoning module through the browser's graph
 *     (${c.onClient - c.connectedToAIOnClient} more are on the client path without reaching one).
 *   · ${c.barrelReachable} are only re-exported by the barrel that the client loads: loadable,
 *     with nothing proving they are called.
 *   · ${c.dark} are imported by nothing at all.
 *
 * MEASURED BY PATH, NOT BY NAME. Until this pass the "reaches a reasoning
 * module" test compared FILE NAMES: the marker 'src/lib/central/intent.js' has
 * the basename 'intent', so every 'server/intent*.js' importer counted as
 * reasoning, and 35 phases that reached nothing were published as connected.
 * The measure is now a walk of the reverse import graph from the reasoning
 * modules plus the client entry, and the number went DOWN when it got honest.
 *
 * Of ${routes.length} AI-serving routes, ${reaching.length} reach a reasoning module directly.
 *
 * MEASURED, NOT ASSERTED. Every number below came out of
 * \`node scripts/measure-phase-wiring.mjs --json\` against the real import graph —
 * ${measured.server?.modulesScanned} server modules and ${measured.server?.routesFound} routes were walked to produce it.
 *
 * WHY A SNAPSHOT AND NOT A LIVE COUNT. That walk parses the whole server tree;
 * running it inside a request would cost seconds of Active CPU on every call,
 * which is the one thing this deployment cannot afford (4 h/month). So the
 * measurement is taken by a script, committed with its date, and read here in
 * microseconds. \`test/ai-coverage-snapshot.test.mjs\` fails when the snapshot is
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
  measuredAt: '${measuredAt}',
  measuredBy: 'scripts/measure-phase-wiring.mjs',
  counts: Object.freeze({
    phases: ${c.phases},
    importedBySomething: ${c.imported},
    live: ${c.live},
    onBackendPath: ${c.onBackend},
    reachingReasoning: ${c.connectedToAI},
    importedByNothing: ${c.dark},
    /* Wired in the BROWSER: a module the app entry reaches imports them. */
    onClientPath: ${c.onClient},
    /* Loaded only because the barrel is on the client path — nothing proves a
       call site exists. Its own number so neither claim has to cover it. */
    barrelReachable: ${c.barrelReachable},
    barrelOnly: ${c.barrelOnly},
    /* Reach a reasoning module through the BROWSER's import graph. */
    reachingReasoningOnClient: ${c.connectedToAIOnClient}
  }),
  aiRoutes: Object.freeze({ total: ${routes.length}, reachingReasoning: ${reaching.length} }),
  /*
   * Every AI-serving route that answers without a reasoning module behind it,
   * as of the measurement above. This is the backlog, published: it is what
   * "connect every part to the AI" still has left to do.
   */
  unwiredAiRoutes: Object.freeze(${JSON.stringify(unwired)}),
  /*
   * ─── THE PHASE BACKLOG, NAMED ─────────────────────────────────────────────
   * Phases a backend module imports that still reach no reasoning module. This
   * is what "connect every part of the app to the AI" has left to do on the
   * backend, as ids rather than as a subtraction the reader has to perform.
   */
  backendWithoutReasoning: Object.freeze(${JSON.stringify(backendWithoutReasoning)}),
  /*
   * Schedulers among the unwired routes. Not wired on purpose: a cron job that
   * calls a model so the metric looks better is a cost with no reader.
   */
  actuatorAiRoutes: Object.freeze(${JSON.stringify(actuators)}),
  server: Object.freeze({ modulesScanned: ${measured.server?.modulesScanned}, routesFound: ${measured.server?.routesFound} }),
  /*
   * The external seats this deployment may call. Declared, not discovered —
   * see server/aiProviderFleet.js — so the pair (declared fleet, measured
   * coverage) reads as "these are the only models behind these numbers".
   */
  externalFleet: Object.freeze(${JSON.stringify([...DEFAULT_PROVIDER_FLEET])})
});
`;

writeFileSync(resolve(root, 'server/ai/coverageSnapshot.js'), body, 'utf8');
console.log(`coverage snapshot → ${c.connectedToAI}/${c.phases} reaching reasoning, `
  + `${c.onBackend} backend / ${c.onClient} client / ${c.barrelReachable} barrel-only / ${c.dark} dark, `
  + `${reaching.length}/${routes.length} AI routes (${measuredAt})`);
