#!/usr/bin/env node
/**
 * AI COVERAGE — the snapshot must stay a measurement, not a memory.
 *
 * `/api/ai/status` now answers two different questions:
 *
 *   · `fleet`    — can a model answer right now? (live health memory)
 *   · `coverage` — how much of the platform is on a path to that model?
 *
 * The second one is a COMMITTED snapshot taken by
 * `scripts/measure-phase-wiring.mjs --json`, because walking 1411 modules
 * inside a request would cost seconds of Active CPU per poll. A snapshot is
 * only honest while three things hold, and this probe pins all three:
 *
 *   1. it is well-formed and internally consistent — a phase cannot "reach
 *      reasoning" without being imported, a route cannot reach a reasoning
 *      module more often than there are routes;
 *   2. it carries a real measurement date and is not older than 30 days, so a
 *      stale number fails loudly instead of quietly describing a past build;
 *   3. the numbers on the wire are the numbers in the file — `/api/ai/status`
 *      must import `AI_COVERAGE` and put it in the payload, and the declared
 *      external fleet in the snapshot must be the fleet the server would
 *      actually call today.
 *
 * It deliberately does NOT re-run the import walk: this test is a rot alarm,
 * not a second implementation of the measurement. `npm run measure:wiring`
 * produces a fresh snapshot when coverage genuinely changes.
 *
 * Run: node test/ai-coverage-snapshot.test.mjs
 */
import { readFileSync } from 'node:fs';

import { AI_COVERAGE, AI_COVERAGE_SCHEMA } from '../server/ai/coverageSnapshot.js';
import { DEFAULT_PROVIDER_FLEET } from '../server/aiProviderFleet.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (src) => src
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '');

let failures = 0;
const fail = (m) => { failures += 1; console.error(`✗ ${m}`); };
const ok = (m) => console.log(`✓ ${m}`);
const t = (name, cond) => (cond ? ok(name) : fail(name));

const c = AI_COVERAGE.counts || {};

t('the snapshot declares its schema', AI_COVERAGE.schema === AI_COVERAGE_SCHEMA && AI_COVERAGE_SCHEMA === 'fbt.ai-coverage.v1');
t('the snapshot names how it was measured',
  typeof AI_COVERAGE.measuredBy === 'string' && AI_COVERAGE.measuredBy.includes('measure-phase-wiring'));

/* ── 1. internal consistency ─────────────────────────────────────────────── */
const ascending = c.reachingReasoning <= c.onBackendPath
  && c.onBackendPath <= c.live
  && c.live <= c.importedBySomething
  && c.importedBySomething <= c.phases;

t('coverage numbers nest (reasoning ⊆ backend ⊆ live ⊆ imported ⊆ phases)', ascending);
t('every phase is either imported or counted as dark',
  c.importedBySomething + c.importedByNothing === c.phases);
t('no phase is claimed reachable that was never imported', c.reachingReasoning > 0 && c.reachingReasoning <= c.importedBySomething);
t('every count is a non-negative integer',
  Object.values(c).every((v) => Number.isInteger(v) && v >= 0));

const r = AI_COVERAGE.aiRoutes || {};
t('AI-route coverage is bounded by the route count',
  Number.isInteger(r.total) && r.total > 0
  && Number.isInteger(r.reachingReasoning)
  && r.reachingReasoning >= 0 && r.reachingReasoning <= r.total);
/*
 * ─── 20/20 IS ALLOWED ONLY BECAUSE IT IS TRUE, AND THE PROOF IS ELSEWHERE ───
 * This pin used to assert `reachingReasoning < total`: full coverage was
 * treated as evidence of inflation, because for two years the only way to reach
 * 20/20 was to fake it. After the scheduled runs were wired (each cron handler
 * now CALLS `readCronRun` and its response carries the verdict), 20/20 is the
 * measured truth. Keeping the old pin would have forced the snapshot to stay
 * wrong on purpose — the same failure as lowering it to make a build green.
 *
 * The anti-vanity guard moves to where it can be checked: every route must be
 * accounted for (wired + backlog = total), and test/ai-cron-readings.test.mjs
 * re-derives the cron routes' evidence from server/app.js with its own parser,
 * so "wired" is asserted twice by two different pieces of code. If a route ever
 * stops calling a reasoning module, that file fails before this one can flatter
 * it.
 */
t('wired coverage accounts for every AI route, with an empty backlog',
  r.reachingReasoning === r.total
  && Array.isArray(AI_COVERAGE.unwiredAiRoutes)
  && AI_COVERAGE.unwiredAiRoutes.length === 0);

/*
 * ── A RATCHET, NOT A TARGET ────────────────────────────────────────────────
 * These floors exist so coverage cannot go DOWN unnoticed. They are raised when
 * wiring actually improves and they are never lowered to make a build green.
 *
 * ─── THE ONE RE-BASELINE, AND WHY IT IS NOT A LOWERING ─────────────────────
 * The floor was 77. It is now 42, and this is the only time a floor in this file
 * has moved DOWN. It moved because the MEASUREMENT was wrong, not because the
 * product regressed: "reaches a reasoning module" used to compare file NAMES, so
 * the marker `src/lib/central/intent.js` matched every `server/intent*.js`
 * importer through its basename `intent`. 35 phases that reached nothing were
 * published as connected to the AI.
 *
 * A floor pinned to an inflated number does not protect coverage — it protects
 * the bug, because regenerating the snapshot honestly then fails the build. So
 * the floor follows the corrected definition, and the correction is itself
 * pinned: `test/phase-wiring-measure.test.mjs` asserts that imports are RESOLVED
 * (not matched), that a reasoning module is matched as a FILE, that the walk
 * from reasoning modules is what decides "connected", and that the bucket which
 * was silently stuck at zero is measured. If name-matching ever comes back, that
 * probe fails on the same commit.
 */
t(`at least 42 phases reach a reasoning module on the backend (now ${c.reachingReasoning})`, c.reachingReasoning >= 42);
t(`the client path covers phases the backend does not (now ${c.reachingReasoningOnClient})`,
  Number.isInteger(c.reachingReasoningOnClient) && c.reachingReasoningOnClient >= 13);
t(`barrel-only phases are labelled instead of hidden (now ${c.barrelReachable})`,
  Number.isInteger(c.barrelReachable) && c.barrelReachable >= 89);
/* 20/20 after the scheduled runs were wired to readCronRun: every AI route now
   reaches a reasoning module. The floor is the FALSE claim to watch — a route
   that stops calling one drops this number, and the snapshot test says so. */
t(`at least 20 AI routes reach a reasoning module (now ${AI_COVERAGE.aiRoutes?.reachingReasoning})`,
  (AI_COVERAGE.aiRoutes?.reachingReasoning || 0) >= 20);
t('no AI route is left unwired', (AI_COVERAGE.unwiredAiRoutes || []).length === 0);

/* ── 2. the date is real and current ─────────────────────────────────────── */
const measured = Date.parse(AI_COVERAGE.measuredAt);
const ageDays = (Date.now() - measured) / 86_400_000;
t('measuredAt is a real ISO timestamp', Number.isFinite(measured));
t(`snapshot is fresher than 30 days (age ${Number.isFinite(ageDays) ? ageDays.toFixed(1) : '—'} d)`,
  Number.isFinite(ageDays) && ageDays > -1 && ageDays < 30);

/* ── 3. what the server publishes is what the file says ──────────────────── */
const app = strip(read('../server/app.js'));
const statusStart = app.indexOf("app.get('/api/ai/status'");
const statusEnd = app.indexOf('app.get(', statusStart + 10);
const statusRoute = statusStart >= 0 && statusEnd > statusStart ? app.slice(statusStart, statusEnd) : '';

t('the status route imports the committed snapshot', /import\s*\{\s*AI_COVERAGE\s*\}\s*from\s*'\.\/ai\/coverageSnapshot\.js'/.test(app));
t('the status payload carries coverage', statusRoute.includes('coverage: AI_COVERAGE'));
t('the status route does not compute coverage per request',
  !/measure-phase-wiring|readdirSync|globSync/.test(statusRoute));

/* ── 4. the backlog is a list, not a feeling ─────────────────────────────── */
const unwired = AI_COVERAGE.unwiredAiRoutes;
/* An EMPTY backlog is a legitimate value now; a malformed one never is. */
t('unwiredAiRoutes is a list of method+path strings',
  Array.isArray(unwired)
  && unwired.every((x) => typeof x === 'string' && /^(GET|POST|PUT|PATCH|DELETE|ALL) \//.test(x)));
t('wired + unwired accounts for every AI route',
  Array.isArray(unwired) && unwired.length + r.reachingReasoning === r.total);
t('the backlog names no duplicates', Array.isArray(unwired) && new Set(unwired).size === unwired.length);
t('the diagnose route publishes the same backlog',
  /unwiredAiRoutes:\s*AI_COVERAGE\.unwiredAiRoutes/.test(app));

t('actuatorAiRoutes is a subset of the backlog',
  Array.isArray(AI_COVERAGE.actuatorAiRoutes)
  && AI_COVERAGE.actuatorAiRoutes.every((x) => unwired.includes(x)));
t('the backend is excluded from the actuator list',
  Array.isArray(AI_COVERAGE.actuatorAiRoutes) && !AI_COVERAGE.actuatorAiRoutes.some((x) => x.includes('/api/ai/')));

const declared = [...AI_COVERAGE.externalFleet].sort().join(',');
const live = [...DEFAULT_PROVIDER_FLEET].sort().join(',');
t(`the snapshot names the fleet the server would call (${declared || '—'})`, declared === live);

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nall checks pass');
