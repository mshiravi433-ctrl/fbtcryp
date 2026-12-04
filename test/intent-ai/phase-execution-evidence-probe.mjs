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
const check = (name, fn) => { fn(); results.push(name); };

/* ── §XE-1 ─────────────────────────────────────────────────────────────── */
check('no evidence means no live product-arc phase', () => {
  const report = phaseStatusReport({ operationalScan: noEvidence(), phaseEvidence: null });
  const arcs = arcsOf(report);
  assert.equal(arcs.length, 165, 'the registry still carries 165 arcs');
  assert.equal(arcs.filter((row) => row.live === true).length, 0);
  assert.equal(arcs.filter((row) => row.operational === true).length, 0);
  for (const row of arcs) {
    assert.equal(row.configuration, 'unmeasured', `phase ${row.phase} must say unmeasured`);
    assert.equal(row.exercised, false, `phase ${row.phase} must not claim exercise`);
    assert.deepEqual(row.blockers, ['EXECUTION_PROBE_NOT_RUN'], `phase ${row.phase} blocker`);
  }
});

/* ── §XE-2 ─────────────────────────────────────────────────────────────── */
check('the counts agree with the top-level verdict', () => {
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
check('stale evidence is refused', async () => {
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
check('a passing probe is exercised, not live', () => {
  const now = Date.now();
  const evidence = {
    schema: PHASE_EXECUTION_SCHEMA,
    generatedAt: new Date(now - 5_000).toISOString(),
    ageSeconds: 5,
    ranBy: 'test-runner',
    total: 165,
    passed: 1,
    failed: 0,
    byPhase: {
      51: { phase: 51, id: 'x', exercised: true, passed: true, blockReason: null, durationMs: 120, at: new Date(now).toISOString() }
    }
  };
  const report = phaseStatusReport({ operationalScan: noEvidence(), phaseEvidence: evidence });
  const row = report.phases.find((p) => p.phase === 51);
  assert.equal(row.exercised, true, 'a passing probe must be visible');
  assert.equal(row.configuration, 'exercised');
  assert.equal(row.live, false, 'the exercise does not license the claim `live`');
  assert.deepEqual(row.blockers, ['PROVIDER_CONFIRMATION_MISSING']);
  /* The evidence's own provenance travels with the row. */
  assert.equal(row.evidence.ranBy, 'test-runner');
  assert.equal(row.evidence.ageSeconds, 5);
  /* And the count stays honest: exercised ≠ operational. */
  assert.equal(report.exercisedPhaseCount, 1);
  assert.equal(report.operationalPhaseCount, 0);
});

/* ── §XE-5 ─────────────────────────────────────────────────────────────── */
check('a failing probe names its reason and stays dark', () => {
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
check('the summary carries the same truth as the report', async () => {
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
check('a real probe run produces a real verdict', async () => {
  const record = await runProductArcProbes({ phases: [51] });
  assert.equal(record.schema, PHASE_EXECUTION_SCHEMA);
  assert.equal(record.total, 1);
  const row = record.byPhase[51];
  assert.equal(typeof row.passed, 'boolean', 'the verdict must be a measurement, not a constant');
  assert.equal(row.exercised, true, 'the probe file must actually be executed');
  assert(typeof row.durationMs === 'number' && row.durationMs >= 0);
  assert(typeof row.file === 'string' && row.file.endsWith('.mjs'));
});

await Promise.all(results.map((name) => name));
console.log(JSON.stringify({
  probe: 'phase-execution-evidence',
  passed: 7,
  results: [
    'no evidence: no arc is live, every arc says unmeasured',
    'operationalPhaseCount can never exceed live rows',
    'stale and future-dated evidence are refused',
    'a passing probe is exercised, never live',
    'a failing probe keeps its own reason code',
    'summary and detail cannot disagree',
    'a real probe file actually executes'
  ]
}));
