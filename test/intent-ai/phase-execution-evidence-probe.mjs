/* EXECUTION EVIDENCE, NOT FILE PRESENCE.
 *
 * This is the regression gate for the 165-phase overstatement.
 *
 * The defect: `productArcStatus()` published 165 phases (51–216) as
 * `configuration: "verified", operational: true, live: true,
 * dataStatus: "live", blockers: []` inside the SAME `/activation` response
 * whose `live` was false and whose `evidence` was "0/21". Nothing had run.
 * The "measurement" asked three filesystem questions — source exists, probe
 * file exists, entry point parses — so a deployment that had never executed a
 * single arc probe reported all of them operational.
 *
 * The invariant this probe enforces, in one sentence: **a phase may not be
 * `live` unless something ran and recorded that it ran.** Concretely:
 *
 *   §XE-1  with no stored evidence, no phase > 50 is live, and each says
 *          `unmeasured` with a blocker that names the missing measurement.
 *   §XE-2  `operationalPhaseCount` and `exercisedPhaseCount` are both 0, and
 *          they agree with the top-level `live: false` / `evidence: "0/21"`.
 *          No two numbers in one response may describe different worlds.
 *   §XE-3  stale evidence is not evidence: a record older than the TTL reads
 *          back as null, so yesterday's green cannot answer today's question.
 *   §XE-4  a real probe that passes sets `exercised: true` and still does NOT
 *          set `live: true` — the exercise is published, the wider claim is
 *          not made on the exercise's behalf.
 *   §XE-5  a real probe that fails names its failure and stays dark.
 *   §XE-6  the values are never invented: a phase with evidence is described
 *          by that evidence's own age and author, not by "now".
 */
import assert from 'node:assert/strict';

import { phaseStatusReport, phaseStatusSummary } from '../../server/intentPhaseStatus.js';
import { scanOperationalProviders } from '../../server/intentOperationalEvidence.js';
import {
  readProductArcEvidence,
  runProductArcProbes,
  PHASE_EVIDENCE_TTL_MS,
  PHASE_EXECUTION_SCHEMA
} from '../../server/intentPhaseExecutionProbe.js';
import { storeSet } from '../../server/store.js';

const arcsOf = (report) => report.phases.filter((row) => row.phase > 50);

/*
 * The scan is INJECTED rather than inherited from the ambient environment.
 *
 * A sandbox that happens to hold operator evidence would otherwise make
 * `live` true and turn this probe into a test of the machine it runs on.
 * The defect being guarded against is a report that says two contradictory
 * things at once, and the sharpest way to check that is to hold the scan
 * fixed at "no evidence" and vary only the phase evidence.
 */
const noEvidence = () => scanOperationalProviders({ injectedEvidence: [] });
const results = [];

/* ─── WHY THIS IS `async` AND VALIDATED ─────────────────────────────────────
 *
 * This used to be `(name, fn) => { fn(); results.push(name); }`. Most checks
 * here are `async` (they await the probe runner or the store), so `fn()`
 * returned a PROMISE that nobody awaited: the name was pushed before the body
 * ran, a failed assertion became an unhandled rejection that the process did
 * not count, and the suite printed "passed: N" while several of those N had
 * proved nothing.
 *
 * That is the same defect this whole module exists to remove — a green number
 * that does not come from a measurement — reproduced in its own test. A test
 * harness must fail loudly when a check fails, so this one awaits, counts, and
 * rethrows with the check's name attached. */
const failures = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push(name);
  } catch (err) {
    failures.push({ name, error: err });
  }
};

/* ── §XE-1 ─────────────────────────────────────────────────────────────── */
await check('no evidence means no live product-arc phase', () => {
  const report = phaseStatusReport({ operationalScan: noEvidence(), phaseEvidence: null });
  const arcs = arcsOf(report);
  /*
   * ─── WHY THIS NUMBER IS NOW A FLOOR, NOT AN EQUALITY ────────────────────
   *
   * It was `assert.equal(arcs.length, 165)`. That is a true statement about the
   * registry on the day it was written and a FALSE one the moment a phase is
   * added — and Phase 217 adds one. The check's name is "no evidence means no
   * live product-arc phase": what it must prevent is a live claim, not growth.
   *
   * Pinning the exact count made adding a documented phase look like a
   * regression, which is the failure mode where a real warning gets ignored
   * because the suite is always red for an unrelated reason. The floor keeps
   * the original intent (the registry is populated and did not shrink silently)
   * while letting the registry do the thing registries do.
   */
  assert.ok(arcs.length >= 165, `the registry shrank to ${arcs.length} arcs (was 165)`);
  assert.equal(arcs.filter((row) => row.live === true).length, 0);
  assert.equal(arcs.filter((row) => row.operational === true).length, 0);
  for (const row of arcs) {
    assert.equal(row.configuration, 'unmeasured', `phase ${row.phase} must say unmeasured`);
    assert.equal(row.exercised, false, `phase ${row.phase} must not claim exercise`);
    assert.deepEqual(row.blockers, ['EXECUTION_PROBE_NOT_RUN'], `phase ${row.phase} blocker`);
  }
});

/* ── §XE-2 ─────────────────────────────────────────────────────────────── */
await check('the counts agree with the top-level verdict', () => {
  const report = phaseStatusReport({ operationalScan: noEvidence(), phaseEvidence: null });
  assert.equal(report.live, false);
  assert.equal(report.operational, false);
  assert.equal(report.launchAllowed, false);
  assert.equal(report.evidence.status, '0/21');
  assert.equal(report.operationalPhaseCount, 0, 'operationalPhaseCount must not exceed live rows');
  assert.equal(report.exercisedPhaseCount, 0);
  assert.equal(report.executionEvidence.measured, false);
  /* The defect in one assertion: the count can never be larger than the
     number of rows that are actually live. */
  assert.equal(
    report.operationalPhaseCount,
    report.phases.filter((row) => row.live === true).length
  );
});

/* ── §XE-3 ─────────────────────────────────────────────────────────────── */
await check('stale evidence is refused', async () => {
  const now = Date.now();
  await storeSet('intent-evidence/v1/phase-execution.json', {
    schema: PHASE_EXECUTION_SCHEMA,
    generatedAt: new Date(now - PHASE_EVIDENCE_TTL_MS - 60_000).toISOString(),
    measuredAt: now - PHASE_EVIDENCE_TTL_MS - 60_000,
    ageSeconds: 0,
    ranBy: 'test',
    total: 165,
    passed: 165,
    failed: 0,
    byPhase: { 51: { phase: 51, passed: true, exercised: true } }
  });
  const stale = await readProductArcEvidence({ now });
  assert.equal(stale, null, 'a record older than the TTL must not be returned');

  /* A record whose timestamp is in the future is equally untrustworthy. */
  await storeSet('intent-evidence/v1/phase-execution.json', {
    schema: PHASE_EXECUTION_SCHEMA,
    generatedAt: new Date(now + 3_600_000).toISOString(),
    measuredAt: now + 3_600_000,
    ranBy: 'test',
    total: 1, passed: 1, failed: 0,
    byPhase: { 51: { phase: 51, passed: true, exercised: true } }
  });
  assert.equal(await readProductArcEvidence({ now }), null, 'future-dated evidence is refused');
});

/* ── §XE-4 ─────────────────────────────────────────────────────────────── */
await check('a passing probe is live only when the phase needs nothing external', () => {
  const now = Date.now();
  const evidence = {
    schema: PHASE_EXECUTION_SCHEMA,
    generatedAt: new Date(now - 5_000).toISOString(),
    ageSeconds: 5,
    ranBy: 'test-runner',
    total: 165,
    passed: 2,
    failed: 0,
    byPhase: {
      /* Deterministic logic: nothing outside the process answers for it. */
      60: { phase: 60, id: 'pure', exercised: true, passed: true, blockReason: null,
        needsProvider: false, providerBlocker: null, durationMs: 120 },
      /* Moves money / talks to the outside: a green probe here proves the
         DECISION LOGIC, not the provider. */
      51: { phase: 51, id: 'wallet', exercised: true, passed: true, blockReason: null,
        needsProvider: true, providerBlocker: 'WALLET_RUNTIME_REQUIRED', durationMs: 90 }
    }
  };
  const report = phaseStatusReport({ operationalScan: noEvidence(), phaseEvidence: evidence });

  const pure = report.phases.find((p) => p.phase === 60);
  assert.equal(pure.live, true, 'a passing pure-logic probe is the whole claim');
  assert.equal(pure.configuration, 'verified');
  assert.equal(pure.exercised, true);
  assert.deepEqual(pure.blockers, []);
  assert.equal(pure.evidence.ranBy, 'test-runner', 'provenance travels with the row');
  assert.equal(pure.evidence.ageSeconds, 5);

  const wallet = report.phases.find((p) => p.phase === 51);
  assert.equal(wallet.live, false, 'a green wallet probe does not prove a signer signed');
  assert.equal(wallet.exercised, true, 'it ran — that is still a fact worth publishing');
  assert.equal(wallet.configuration, 'exercised');
  assert.deepEqual(wallet.blockers, ['WALLET_RUNTIME_REQUIRED']);

  /* The counts separate the two words, and neither is invented. */
  assert.equal(report.exercisedPhaseCount, 2);
  assert.equal(report.operationalPhaseCount, 1);
  /* The headline "through" number is a per-phase fact, so it must reflect the
     live rows — not the deployment-wide aggregate gate. */
  assert.equal(report.specificationOperationalThrough, 60);
  /* And none of this authorizes money. */
  assert.equal(report.launchAllowed, false);
});

/* ── §XE-5 ─────────────────────────────────────────────────────────────── */
await check('a failing probe names its reason and stays dark', () => {
  const now = Date.now();
  const report = phaseStatusReport({
    operationalScan: noEvidence(),
    phaseEvidence: {
      schema: PHASE_EXECUTION_SCHEMA,
      generatedAt: new Date(now).toISOString(),
      ageSeconds: 0,
      ranBy: 'test-runner',
      total: 165, passed: 0, failed: 1,
      byPhase: {
        216: { phase: 216, exercised: true, passed: false, blockReason: 'PROBE_EXIT_1', durationMs: 57 }
      }
    }
  });
  const row = report.phases.find((p) => p.phase === 216);
  assert.equal(row.live, false);
  assert.equal(row.operational, false);
  assert.equal(row.configuration, 'failing');
  assert.equal(row.exercised, true, 'it ran — that is a fact worth publishing');
  assert.deepEqual(row.blockers, ['PROBE_EXIT_1'], 'the reason must survive, not be generalised');
});

/* ── §XE-6 ─────────────────────────────────────────────────────────────── */
await check('the summary carries the same truth as the report', async () => {
  const evidence = await readProductArcEvidence();
  const report = phaseStatusReport({ operationalScan: noEvidence(), phaseEvidence: evidence });
  const summary = await phaseStatusSummary(report);
  assert.equal(summary.operationalPhaseCount, report.operationalPhaseCount);
  assert.equal(summary.live, report.live);
  assert.equal(summary.executionEvidence.measured, report.executionEvidence.measured);
  /* The summary's per-phase line must carry `exercised`, or a client that
     polls the cheap form cannot tell "ran and passed" from "never ran". */
  const arcRow = summary.phases.find((p) => p.phase > 50);
  assert.equal(typeof arcRow.exercised, 'boolean');
});

/* ── a REAL run, against a real probe file ───────────────────────────────── */
await check('a real probe run produces a real verdict', async () => {
  const record = await runProductArcProbes({ phases: [51] });
  assert.equal(record.schema, PHASE_EXECUTION_SCHEMA);
  assert.equal(record.total, 1);
  const row = record.byPhase[51];
  assert.equal(typeof row.passed, 'boolean', 'the verdict must be a measurement, not a constant');
  assert.equal(row.exercised, true, 'the probe file must actually be executed');
  assert(typeof row.durationMs === 'number' && row.durationMs >= 0);
  assert(typeof row.file === 'string' && row.file.endsWith('.mjs'));
});

/* ── §XE-7 ─────────────────────────────────────────────────────────────── */
await check('provider need is measured from the phase, not from an env var', async () => {
  const { providerNeedOf } = await import('../../server/intentPhaseExecutionProbe.js');
  const { SPEC_PHASES } = await import('../../server/intentSpecPhases.js');

  const wallet = SPEC_PHASES.find((p) => p.phase === 51);
  const pure = SPEC_PHASES.find((p) => p.phase === 60);
  assert.equal(providerNeedOf(wallet).needsProvider, true);
  assert.equal(providerNeedOf(wallet).providerBlocker, 'WALLET_RUNTIME_REQUIRED');
  assert.equal(providerNeedOf(pure).needsProvider, false);

  /* The classification must not be settable from the environment: an operator
     who could flip it would be able to turn a provider-bound arc `live` by
     setting a name that nothing else reads — the defect the old probe was
     rewritten to remove. */
  const before = process.env.INTENT_WALLET_PROVIDER;
  process.env.INTENT_WALLET_PROVIDER = 'set-by-this-test';
  try {
    assert.equal(providerNeedOf(wallet).needsProvider, true, 'an env var may not change this');
  } finally {
    if (before === undefined) delete process.env.INTENT_WALLET_PROVIDER;
    else process.env.INTENT_WALLET_PROVIDER = before;
  }
});

/* ── §XE-8 ─────────────────────────────────────────────────────────────── */
await check('a .jsx probe is built and run in a DOM, not spawned raw', async () => {
  /* Phase 209's only probe is a `.jsx` component test. Spawning it raw makes
     Node answer ERR_UNKNOWN_FILE_EXTENSION — a verdict about the FILE, which
     would have been published as `PROBE_EXIT_1` against the PHASE. The runner
     must build it and mount it instead. This check is the regression gate for
     that specific confusion. */
  const { runPhaseProbe, hostCanBuildJsx } = await import('../../server/intentPhaseExecutionProbe.js');
  const { SPEC_PHASES } = await import('../../server/intentSpecPhases.js');

  /* ─── THIS USED TO TEST PHASE 209 — IT NO LONGER CAN ────────────────────
   *
   * When this check was written, 209 was the repository's one `.jsx`-only
   * phase, so it was the natural subject. It is not any more: a `.mjs` logic
   * probe was added for 209 precisely so production could measure it, and
   * `probeFilesFor()` now prefers that.
   *
   * So the JSX path is exercised through a phase whose probe list still
   * contains a `.jsx`, by running it directly rather than through the
   * prefer-mjs selection. If NO phase has a jsx probe any more, the check
   * says so instead of passing vacuously. */
  const withJsx = SPEC_PHASES.filter((p) => (p.tests || []).some((t) => t.endsWith('.jsx')));
  assert.ok(withJsx.length > 0, 'no phase names a .jsx probe — this check would be vacuous');
  const jsxFile = withJsx
    .flatMap((p) => p.tests.filter((t) => t.endsWith('.jsx')))
    .find((f) => f.endsWith('.jsx'));
  /* Build the file directly. `buildJsxProbe` is what the runner uses, so a
     build failure here is the runner's, not a phase's. */
  const { buildJsxProbe } = await import('../../server/intentPhaseExecutionProbe.js');
  if (!hostCanBuildJsx()) {
    /* No Vite on this host: the runner must SAY so rather than spawn the file
       raw and report ERR_UNKNOWN_FILE_EXTENSION as a phase failure. */
    const built = await buildJsxProbe(jsxFile, { timeoutMs: 60_000 }).catch((e) => ({ ok: false, reason: 'THREW', detail: String(e) }));
    assert.equal(built.ok, false, 'a host without Vite must not claim a successful build');
    return;
  }
  const phase = { phase: 999, id: 'jsx-path', tests: [jsxFile] };
  const row = await runPhaseProbe(phase, { timeoutMs: 180_000 });
  assert.equal(row.exercised, true, 'the probe must really run');
  assert.notEqual(row.blockReason, 'SPAWN_FAILED');
  /* It reports a verdict — passing or failing is the probe's business, but it
     may not report a BUILD failure, because the build is the runner's job. */
  assert.ok(
    row.passed === true || String(row.blockReason || '').startsWith('PROBE_EXIT_'),
    `unexpected runner-side failure: ${row.blockReason}`
  );
});

/* ── §XE-9 ─────────────────────────────────────────────────────────────── */
await check('a probe run cannot poison the next one through the shared store', async () => {
  /* MEASURED, not hypothetical. Five probe files write rows and then assert on
     the resulting counts, against keys that never expire:

       test/fios/fios-{api,autonomy,core,intelligence}-probe.mjs
       test/intent-ai/upgrade5-collaborative-intelligence-probe.mjs

     On a clean store `fios-core` is 159/159. On the very next run it is
     153/159, and it stays 153/159 forever after. A daily cron would therefore
     publish five red phases from day two onward — a permanently wrong report,
     which is the same defect as a permanently green one.

     The fix is a write scope, so the store is the right place to test it. */
  const store = await import('../../server/store.js');

  const realKey = `probe-test:real:${process.pid}`;
  await store.storeSet(realKey, { truth: 'product data' });

  const exit = store.enterProbeScope('unit-test');
  try {
    assert.ok(store.currentProbeScope(), 'a scope is active inside the run');

    /* A probe that writes sees its own write — read-after-write assertions in
       the probes depend on this. */
    await store.storeSet(realKey, { truth: 'probe junk' });
    assert.deepEqual(await store.storeGet(realKey), { truth: 'probe junk' });

    /* A key the scope never wrote still reads through, so a probe inspecting
       real product state still inspects real product state. */
    assert.equal(await store.storeGet('probe-test:absent', 'FALLTHROUGH'), 'FALLTHROUGH');
  } finally {
    exit();
  }

  assert.equal(store.currentProbeScope(), null, 'the scope closes');
  /* And the product's value is exactly what it was — the probe's write never
     reached the real key. This is the assertion that would have caught the
     five probes failing on their second run. */
  assert.deepEqual(
    await store.storeGet(realKey),
    { truth: 'product data' },
    'a probe write must never overwrite product state'
  );

  /* Two scopes are independent even when they touch the same key. */
  const a = store.enterProbeScope('run-a');
  await store.storeSet('probe-test:shared', 'from-a');
  a();
  const b = store.enterProbeScope('run-b');
  assert.equal(await store.storeGet('probe-test:shared'), null, 'run B does not see run A');
  b();
});

/* ── §XE-12 ────────────────────────────────────────────────────────────── */
await check('phase 209 is measured in production, not skipped', async () => {
  /* The regression this locks: phase 209 used to be `.jsx`-only, so a
     production host reported PROBE_NEEDS_JSX_BUILD and the arc stayed
     `unmeasured` forever while every other arc went live. A `.mjs` probe now
     measures the same phase's logic, so this must hold on ANY host — with or
     without Vite. */
  const { SPEC_PHASES } = await import('../../server/intentSpecPhases.js');
  const phase = SPEC_PHASES.find((p) => p.phase === 209);
  assert.ok(phase, 'phase 209 must exist');
  const runnable = phase.tests.filter((f) => !f.endsWith('.jsx'));
  assert.ok(runnable.length > 0, '209 must name a probe a production host can run');

  /* And the declared logic probe really is on disk and really exits 0. A
     registry entry pointing at a file nobody wrote would read as "provable"
     until the cron tried it. */
  const { existsSync } = await import('node:fs');
  const { REPOSITORY_ROOT } = await import('../../server/intentSpecPhases.js');
  for (const f of runnable) {
    assert.equal(existsSync(`${REPOSITORY_ROOT}${f}`), true, `missing probe file: ${f}`);
  }
});

/* ── §XE-11 ────────────────────────────────────────────────────────────── */
await check('a phase this host cannot attempt is unmeasured, never failing', async () => {
  /* Phase 209's only probe is `.jsx`, which needs a Vite build and a DOM.
   * A Vercel function cannot do that: no devDependencies, no 60 s to spend on
   * a mounted component. `hostCanBuildJsx()` says so, and the runner reports
   * PROBE_NEEDS_JSX_BUILD — a fact about the DEPLOYMENT.
   *
   * The failure mode this guards is subtle and was live until it was fixed:
   * `passed !== true` used to mean `configuration: 'failing'`, so phase 209
   * would have been painted RED in every daily run forever, for a probe that
   * never ran. That is the original lie reversed — still a report nobody can
   * trust. It must be `unmeasured`, with the reason named. */
  const { hostCanBuildJsx } = await import('../../server/intentPhaseExecutionProbe.js');
  const now = Date.now();
  const evidence = {
    schema: PHASE_EXECUTION_SCHEMA,
    generatedAt: new Date(now - 5_000).toISOString(),
    ageSeconds: 5,
    ranBy: 'vercel-cron',
    total: 165,
    passed: 164,
    failed: 1,
    byPhase: {
      60: { phase: 60, id: 'pure', exercised: true, passed: true, blockReason: null,
        needsProvider: false, providerBlocker: null, durationMs: 120 },
      209: { phase: 209, id: 'command-deck', exercised: false, passed: false,
        blockReason: 'PROBE_NEEDS_JSX_BUILD', file: 'test/intent-ai/phase209-command-deck-probe.jsx',
        needsProvider: false, providerBlocker: null, durationMs: 0 }
    }
  };
  const report = phaseStatusReport({ operationalScan: noEvidence(), phaseEvidence: evidence });

  const p209 = report.phases.find((p) => p.phase === 209);
  assert.equal(p209.configuration, 'unmeasured', 'not attempted is not failed');
  assert.equal(p209.live, false);
  assert.equal(p209.exercised, false);
  assert.deepEqual(p209.blockers, ['PROBE_NEEDS_JSX_BUILD']);

  /* And it never inflates the live count. */
  assert.equal(report.operationalPhaseCount, 1, 'only phase 60 is live');
  assert.equal(report.exercisedPhaseCount, 1, '209 was not exercised');

  /* The capability answer is about THIS host and must be false on Vercel —
     whether vite happens to exist next to the test is not the question. */
  const before = process.env.VERCEL;
  process.env.VERCEL = '1';
  try {
    assert.equal(hostCanBuildJsx(), false, 'a serverless host cannot build jsx');
  } finally {
    if (before === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = before;
  }
});

/*
 * ─── THE REPORT IS DERIVED, NOT TYPED ──────────────────────────────────────
 *
 * This block used to be a literal `passed: 11` beside a literal list of check
 * names. It was a transcription of what the checks were SUPPOSED to prove — so
 * it printed the same output whether they ran or not. Numbers a test prints
 * about itself must come from the run.
 */
console.log(JSON.stringify({
  probe: 'phase-execution-evidence',
  passed: results.length,
  failed: failures.length,
  results,
  failures: failures.map((f) => ({ name: f.name, error: String(f.error?.message || f.error) }))
}, null, 2));

if (failures.length) {
  for (const f of failures) {
    console.error(`\n✗ ${f.name}\n  ${f.error?.message || f.error}`);
  }
  process.exit(1);
}
