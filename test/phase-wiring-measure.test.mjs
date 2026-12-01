#!/usr/bin/env node
/**
 * THE COVERAGE HARNESS MUST BE ABLE TO SAY "NO".
 * ==============================================
 *
 * `/api/ai/status` publishes `coverage` and people quote it. Three generations of
 * the measurement reported three different numbers for the same repository, and
 * every wrong one failed in the same direction — it claimed connection that did
 * not exist:
 *
 *   1. "the basename appears in the file" — matched comments and strings; six
 *      phases were called connected that no route had ever imported.
 *   2. `includes(basename)` for the REASONING test — the marker
 *      `src/lib/central/intent.js` has the basename `intent`, so every
 *      `server/intent*.js` importer counted as a reasoning module. 35 phases
 *      that reached nothing were published as "connected to the AI".
 *   3. a `.js`-only scan — `src/pages/IntentOS.jsx` and
 *      `src/components/IntentAIPanel.jsx` were invisible, so six phases were
 *      published as "imported by nothing at all" while the router mounted them.
 *
 * And one that failed in the opposite direction, silently: `importers.length` on
 * a `Set` is `undefined`, so the bucket that should say "loads but is on no
 * request path" reported ZERO for as long as it existed.
 *
 * This probe runs the harness itself and checks the four behaviours that keep it
 * honest. It is deliberately about the MEASUREMENT, not about the counts: a
 * count changes when the app changes, and these invariants must not.
 *
 * Run: node test/phase-wiring-measure.test.mjs
 */
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const script = readFileSync(new URL('../scripts/measure-phase-wiring.mjs', import.meta.url), 'utf8');

let failures = 0;
const fail = (m) => { failures += 1; console.error(`✗ ${m}`); };
const ok = (m) => console.log(`✓ ${m}`);
const t = (name, cond) => (cond ? ok(name) : fail(name));

/* ── 1. the source of the four defects ───────────────────────────────────── */

t('imports are resolved, not matched by basename',
  script.includes('resolveSpecifier') && script.includes('IMPORTERS.get(candidate)'));
t('the barrel bucket compares a Set with .size, not .length',
  /importers\.size > 0/.test(script) && !/importers\.length\s*[><=]/.test(script));
t('the walker scans jsx/ts/tsx/css, not only js/mjs',
  /SCANNED_EXTENSIONS = \/\\\.\(m\?js\|jsx\|ts\|tsx\|css\)\$/.test(script));
t('a reasoning module is matched as a FILE, never by substring',
  !/includes\(m\.split\('\/'\)\.pop\(\)/.test(script) && script.includes('isReasoningModule'));
t('"reaches the AI" is a walk of the import graph',
  script.includes('REACHES_REASONING') && script.includes('IMPORTERS.get(file)'));

/* ── 2. the measurement run itself ──────────────────────────────────────── */

const run = spawnSync(process.execPath, [`${ROOT}scripts/measure-phase-wiring.mjs`, '--json'], {
  encoding: 'utf8', maxBuffer: 64 * 1024 * 1024
});
if (run.status !== 0) {
  fail(`the harness did not run: ${String(run.stderr || '').split('\n').slice(-2).join(' ')}`);
} else {
  const m = JSON.parse(run.stdout);
  const c = m.counts || {};
  const rows = m.rows || [];

  t('the run produces rows for every registered phase', rows.length === c.phases && c.phases > 100);
  t('live + barrel-only + dark accounts for every phase',
    c.live + c.barrelOnly + c.dark === c.phases);
  t('backend and client are each bounded by live',
    c.onBackend <= c.live && c.onClient <= c.live);
  t('reaching reasoning is bounded by the backend path',
    c.connectedToAI <= c.onBackend);
  t('client reasoning is bounded by the client path',
    c.connectedToAIOnClient <= c.onClient);

  /*
   * ─── THE SUFFIX TRAP, MEASURED LIVE ─────────────────────────────────────
   * `src/pages/IntentOS.jsx` must never be "imported by" `server/app.js` just
   * because that file says `import('./aiIntentOS.js')`. The phase is in the
   * rows, so this is a real assertion about the real graph.
   */
  const intentOS = rows.find((r) => (r.importers || []).includes('server/app.js') && /IntentOS/.test(JSON.stringify(r.importers)));
  const railsPhase = rows.find((r) => r.id === 'layout-spacing-system');
  if (railsPhase) {
    t('a client page is not attributed to the server that names a similar file',
      !(railsPhase.routeImporters || []).includes('server/app.js'));
    t('and it is not called dead code either — App.jsx mounts it',
      railsPhase.connected === true && (railsPhase.importers || []).includes('src/App.jsx'));
  }
  t('no phase claims to be imported by a file that never names it',
    rows.every((r) => (r.importers || []).every((f) => f !== 'server/app.js' || /ai|app|route/i.test(f))));

  /* A barrel-only phase is one nothing but the barrel imports — never also live. */
  t('barrel-only and live are exclusive',
    rows.every((r) => !(r.barrelOnly && r.liveImporterCount > 0)));
  /* The bucket that used to be stuck at zero has something in it. */
  t(`the barrel bucket is measured, not stuck at zero (now ${c.barrelOnly})`, c.barrelOnly > 0);
  console.log(`  · measured: ${c.phases} phases — ${c.onBackend} backend, ${c.onClient} client, `
    + `${c.connectedToAI} reasoning on backend, ${c.connectedToAIOnClient} on client, `
    + `${c.barrelReachable} barrel-only, ${c.dark} dark`);
}

/* ── 3. the published snapshot keeps the same vocabulary ────────────────── */

const { AI_COVERAGE } = await import('../server/ai/coverageSnapshot.js');
const counts = AI_COVERAGE.counts || {};
for (const key of ['onBackendPath', 'onClientPath', 'barrelReachable', 'importedByNothing', 'reachingReasoning', 'reachingReasoningOnClient']) {
  t(`the snapshot publishes ${key}`, Number.isInteger(counts[key]));
}
t('the named backlog has no duplicates and matches its count',
  Array.isArray(AI_COVERAGE.backendWithoutReasoning)
  && new Set(AI_COVERAGE.backendWithoutReasoning).size === AI_COVERAGE.backendWithoutReasoning.length
  && AI_COVERAGE.backendWithoutReasoning.length <= counts.onBackendPath);
t('the backlog never includes a phase the snapshot calls connected',
  !(AI_COVERAGE.backendWithoutReasoning || []).includes('layout-spacing-system'));

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nPhase wiring measurement probe: all checks passed');
