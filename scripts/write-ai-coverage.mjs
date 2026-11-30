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

const { DEFAULT_PROVIDER_FLEET } = await import('../server/aiProviderFleet.js');

const body = `/**
 * THE AI'S OWN COVERAGE — measured, dated, and read instead of guessed.
 * ---------------------------------------------------------------------------
 * The question behind this file: «how much of this platform can the assistant
 * actually see?» Nothing in the product could answer it, and the honest answer
 * is a fraction: of ${c.phases} registered phases, ${c.connectedToAI} reach a reasoning
 * module; of ${routes.length} AI-serving routes, ${reaching.length} reach one directly.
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
    importedByNothing: ${c.dark}
  }),
  aiRoutes: Object.freeze({ total: ${routes.length}, reachingReasoning: ${reaching.length} }),
  /*
   * Every AI-serving route that answers without a reasoning module behind it,
   * as of the measurement above. This is the backlog, published: it is what
   * "connect every part to the AI" still has left to do.
   */
  unwiredAiRoutes: Object.freeze(${JSON.stringify(unwired)}),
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
console.log(`coverage snapshot → ${c.connectedToAI}/${c.phases} phases, ${reaching.length}/${routes.length} AI routes (${measuredAt})`);
