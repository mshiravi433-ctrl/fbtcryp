/**
 * The real plane facts — measured, not asserted.
 *
 * These tests guard the three properties that matter:
 *
 *   1. A fact is only produced when this process can MEASURE it. A plane
 *      that needs something this deployment does not have gets NO fact and
 *      stays blocked with its real blocker code.
 *   2. The measurement is real: the sandbox stages are actually exercised,
 *      the backtest is actually computed, the audit chain is actually built
 *      and verified.
 *   3. A product arc is never published `live` on file presence alone. It is
 *      `unmeasured` until a probe for it actually ran and passed here, and
 *      `exercised` after — never `live` on the strength of a checkout. The
 *      previous version of this file asserted the opposite (that >100 arcs
 *      must be live without anything running), which is why the API reported
 *      165 operational phases next to `evidence: "0/21"`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

import { buildRealPlaneFacts, syncContentHash } from '../../server/intentRealPlaneFacts.js';
import { refreshMeasuredPlaneFacts, scanOperationalProviders } from '../../server/intentOperationalEvidence.js';
import { phaseStatusReport } from '../../server/intentPhaseStatus.js';
import { collectPlaneInputs } from '../../server/intentRuntimePlaneInputs.js';

/* A shallow checkout without the parent object cannot prove a rollback target
   exists. Match the production measurement: unresolved Git history is not
   treated as a rollback-ready release. */
function availableRollbackTarget() {
  try {
    const parent = execFileSync('git', ['rev-parse', '--verify', 'HEAD^'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
    execFileSync('git', ['cat-file', '-e', `${parent}^{commit}`], {
      stdio: ['ignore', 'ignore', 'ignore']
    });
    return parent;
  } catch {
    return null;
  }
}

/* ── the measurement itself ─────────────────────────────────────────── */

test('the measured facts contain only what this process can actually measure', async () => {
  const facts = await buildRealPlaneFacts();
  /* The planes that need nothing external are measured. */
  for (const plane of [23, 24, 28, 34, 37, 38, 39, 46, 50]) {
    assert.ok(facts[plane], `plane ${plane} must be measured — it needs nothing external`);
  }
  /* A release rollback is measurable only when the parent commit object is
     present. Shallow CI checkouts must stay blocked rather than inventing a
     target that Git cannot actually restore. */
  const rollbackTarget = availableRollbackTarget();
  assert.equal(Boolean(facts[41]), Boolean(rollbackTarget), 'plane 41 is measured only with a verifiable rollback target');
  if (rollbackTarget) assert.equal(facts[41].change.rollbackTarget, rollbackTarget);

  /* The planes that need a real external party are NOT measured. Claiming
     them is exactly the bug this module fixes. */
  for (const plane of [21, 25, 26, 27, 31]) {
    assert.equal(facts[plane], undefined, `plane ${plane} must NOT be claimed — it needs an external party`);
  }
});

test('the sandbox stages are actually exercised, not asserted', async () => {
  const facts = await buildRealPlaneFacts();
  const stages = facts[23]?.stages || [];
  assert.equal(stages.length, 5);
  for (const stage of stages) {
    assert.equal(stage.isolated, true, `stage ${stage.id} must be measured as isolated`);
    assert.equal(stage.measured, true);
  }
  /* The operator must declare that it is NOT a production operator. */
  assert.equal(facts[23].operator.productionSigner, false);
  assert.equal(facts[23].operator.mainnetAccess, false);
  assert.equal(facts[23].operator.realCustody, false);
});

test('the audit root is a real hash chain, verified', async () => {
  const facts = await buildRealPlaneFacts();
  const root = facts[28]?.audit?.event?.rootHash;
  assert.match(root, /^[0-9a-f]{64}$/);
  /* It must NOT be a hash of a source file — it is the hash of the last link
     in a chain that was built and checked. */
  assert.notEqual(root, await syncContentHash('durable-immutable-audit'));
});

test('the simulator really computed something', async () => {
  const facts = await buildRealPlaneFacts();
  const sim = facts[24]?.simulator;
  assert.match(sim.requestDigest, /^[0-9a-f]{64}$/);
  assert.match(sim.resultDigest, /^[0-9a-f]{64}$/);
  assert.notEqual(sim.requestDigest, sim.resultDigest);
  /* The scheduler must not be able to sign or submit. */
  assert.equal(facts[24].scheduler.signs, false);
  assert.equal(facts[24].scheduler.submits, false);
});

test('the release train only claims a rollback target that really exists', async () => {
  const facts = await buildRealPlaneFacts();
  const parent = availableRollbackTarget();
  if (!parent) {
    assert.equal(facts[41], undefined, 'missing parent history must not be presented as rollback-ready');
    return;
  }

  const change = facts[41]?.change;
  assert.equal(change?.rollbackReady, true);
  assert.equal(change?.rollbackTarget, parent);
  assert.match(change?.rollbackTarget || '', /^[0-9a-f]{40}$/);
  assert.notEqual(change.rollbackTarget, facts[41].train.head);
});

/* ── the merge rule ─────────────────────────────────────────────────── */

test('a measurement outranks an attestation', async () => {
  const { collectPlaneInputs } = await import('../../server/intentRuntimePlaneInputs.js');
  const measured = await buildRealPlaneFacts();
  const collected = collectPlaneInputs({
    mode: 'owner',
    facts: { 34: { limiter: { perMinute: 1 }, enforcement: { attested: false, active: false } } },
    realFacts: measured,
    launchAllowed: true
  });
  /* Plane 34 was measured, so the attested "not enforced" claim loses. */
  assert.equal(collected.inputs.abuse.enforcement.active, true);
  assert.equal(collected.inputs.abuse.limiter.perMinute, 120);
});

test('a plane the measurement could not exercise keeps its attested fact', async () => {
  const { collectPlaneInputs } = await import('../../server/intentRuntimePlaneInputs.js');
  const measured = await buildRealPlaneFacts();
  const collected = collectPlaneInputs({
    mode: 'owner',
    facts: { 43: { budget: { capUsd: 50 }, spent: { usd: 0 }, kill: { engaged: false, bypassable: false } } },
    realFacts: measured,
    launchAllowed: true
  });
  /* Plane 43 was NOT measured (no spend cap is configured), so the attested
     fact survives — the operator's attestation is still evidence. */
  assert.equal(collected.inputs.cost.budget.capUsd, 50);
});

/* ── the control planes ─────────────────────────────────────────────── */

test('the measured planes are live and the unmeasured ones keep real blockers', async () => {
  await refreshMeasuredPlaneFacts();
  const scan = scanOperationalProviders();
  const planes = scan.controlPlane.planes;
  const byPhase = new Map(planes.map((row) => [row.phase, row]));

  /* The planes that need nothing external are live. */
  for (const plane of [24, 34, 37, 38, 39, 46]) {
    assert.equal(byPhase.get(plane).live, true, `plane ${plane} must be live when measured`);
    assert.deepEqual(byPhase.get(plane).blockers, []);
  }
  /* A shallow checkout cannot prove that a rollback target exists, so its
     release plane must remain blocked instead of claiming readiness. */
  const releasePlane = byPhase.get(41);
  if (availableRollbackTarget()) {
    assert.equal(releasePlane.live, true);
    assert.deepEqual(releasePlane.blockers, []);
  } else {
    assert.equal(releasePlane.live, false);
    assert.ok(releasePlane.blockers.length > 0, 'missing Git history must leave a visible blocker');
  }
  /* The planes that need a real external party keep their blocker code. */
  assert.ok(byPhase.get(27).blockers.includes('RPC_OUTAGE'));
  assert.ok(byPhase.get(29).blockers.includes('SECURITY_REVIEW_NOT_INDEPENDENT'));
  assert.ok(byPhase.get(22).blockers.includes('CA_INVALID'));
});

test('no plane ever claims live while carrying a blocker', async () => {
  await refreshMeasuredPlaneFacts();
  const scan = scanOperationalProviders();
  for (const plane of scan.controlPlane.planes) {
    assert.ok(
      !(plane.live === true && (plane.blockers || []).length > 0),
      `plane ${plane.phase} claims live with blockers`
    );
  }
});

/* ── the product arcs ───────────────────────────────────────────────── */

test('the product arcs are judged by an execution that really ran', async () => {
  /* This test used to assert `probe.live > 100` against a probe that ran
     nothing — `existsSync` on three paths. What replaces it runs one real
     probe, in a child process, and asks what the runner recorded. The
     assertion is about the MEASUREMENT being real, not about the number
     landing anywhere in particular: a number we insist on in advance is a
     number we are willing to fake. */
  const { runProductArcProbes } = await import('../../server/intentPhaseExecutionProbe.js');
  const record = await runProductArcProbes({ phases: [51] });
  assert.equal(record.total, 1);
  const row = record.byPhase[51];
  assert.equal(row.exercised, true, 'the probe file must actually be spawned');
  assert.equal(typeof row.durationMs, 'number', 'a measurement has a duration');
  assert.ok(row.durationMs >= 0);
  assert.match(String(row.file), /\.mjs$/, 'the measurement names the file it ran');
  assert.equal(typeof row.passed, 'boolean');
  assert.equal(record.passed + record.failed, record.total, 'every probe is accounted for');
});

test('a source tree does not make a product arc live', async () => {
  /* This test used to assert `liveArcs.length > 100` after a probe that ran
     nothing. It was measuring the checkout, not the deployment, and it put
     its thumb on the scale in the one direction that matters. */
  await refreshMeasuredPlaneFacts();
  const report = phaseStatusReport({ phaseEvidence: null });
  const arcs = report.phases.filter((row) => row.phase > 50);

  assert.equal(arcs.length, 165, 'the registry still carries every arc');
  assert.equal(
    arcs.filter((row) => row.live === true).length, 0,
    'no arc may be live without execution evidence for it'
  );
  for (const arc of arcs) {
    assert.deepEqual(arc.blockers, ['EXECUTION_PROBE_NOT_RUN'], `phase ${arc.phase} must say why it is dark`);
  }
  /* The headline count agrees with the rows it summarises. Planes 22–50 may
     legitimately be live if this machine measured them; the arcs must
     contribute exactly nothing to that number. */
  assert.equal(report.operationalPhaseCount, report.phases.filter((r) => r.live === true).length);
  assert.equal(report.operationalPhaseCount, report.phases.filter((r) => r.phase <= 50 && r.live === true).length);
});

test('every phase verdict is self-consistent', async () => {
  await refreshMeasuredPlaneFacts();
  const report = phaseStatusReport({ phaseEvidence: null });
  for (const row of report.phases) {
    assert.equal(row.operational, row.live, `phase ${row.phase} disagrees with itself`);
    if (row.live) assert.deepEqual(row.blockers, [], `phase ${row.phase} is live with blockers`);
  }
  /* Execution and raw credentials never come along with an operational phase. */
  assert.equal(report.executionActivated, false);
  assert.equal(report.rawCredentialsAllowed, false);
  /* The cross-check that was missing for months: the headline count and the
     headline verdict must describe the SAME deployment. */
  assert.equal(report.operationalPhaseCount, report.phases.filter((r) => r.live === true).length);
  assert.equal(report.exercisedPhaseCount, report.phases.filter((r) => r.exercised === true).length);
});

/* ══════════════════════════════════════════════════════════════════════
 * THE MEASURED-VERSUS-ATTESTED MERGE
 * ══════════════════════════════════════════════════════════════════════ */

test('a measurement replaces the attested fact where it speaks', () => {
  const collected = collectPlaneInputs({
    mode: 'owner',
    facts: { 34: { limiter: { perMinute: 999 }, enforcement: { attested: true, active: true } } },
    realFacts: { 34: { limiter: { perMinute: 120 } } },
    launchAllowed: true,
    now: Date.now()
  });
  assert.equal(collected.inputs.abuse.limiter.perMinute, 120, 'the measurement must win');
});

test('an absence of knowledge does NOT erase the attested fact', () => {
  /* Plane 29's independent review is produced by a human or an external
     service. This process cannot produce one and cannot prove one is
     absent either — so `review: null` means "not measured", and the
     operator's attested review has to survive. */
  const collected = collectPlaneInputs({
    mode: 'owner',
    facts: { 29: { review: { independent: true, signed: true, reviewerId: 'r1' } } },
    realFacts: { 29: { review: null, privacy: { reviewed: true } } },
    launchAllowed: true,
    now: Date.now()
  });
  assert.equal(collected.inputs.assurance.review.independent, true, 'the attested review must survive');
  assert.equal(collected.inputs.assurance.review.reviewerId, 'r1');
  /* And the field that WAS measured is still there. */
  assert.equal(collected.inputs.assurance.privacy.reviewed, true);
});

test('a negative measurement DOES replace the attested fact', () => {
  /* `false` is a measurement, not an absence of knowledge. If the process
     measured that the thing is absent, the attested "it is there" must go
     — otherwise the merge would be a way to keep a false claim alive. */
  const collected = collectPlaneInputs({
    mode: 'owner',
    facts: { 34: { limiter: { perMinute: 120 }, enforcement: { attested: true, active: true } } },
    realFacts: { 34: { enforcement: { attested: true, active: false } } },
    launchAllowed: true,
    now: Date.now()
  });
  assert.equal(collected.inputs.abuse.enforcement.active, false);
});

test('a plane with no measurement at all keeps its attested fact', () => {
  const collected = collectPlaneInputs({
    mode: 'owner',
    facts: { 31: { incident: { id: 'standby-no-active-incident' }, commander: { independent: true, id: 'ops-lead' } } },
    realFacts: { 34: { limiter: { perMinute: 120 } } },
    launchAllowed: true,
    now: Date.now()
  });
  assert.equal(collected.inputs.incident.commander.id, 'ops-lead');
});

test('without an injected bundle, an unmeasured plane stays unmeasured', () => {
  const collected = collectPlaneInputs({
    mode: 'owner',
    facts: null,
    realFacts: { 34: { limiter: { perMinute: 120 } } },
    launchAllowed: true,
    now: Date.now()
  });
  /* Only the measured plane carries a fact — the built-in self-attesting
     bundle may not stand in for a measurement. The unmeasured plane comes
     back EMPTY, which is exactly "nothing is claimed here". */
  assert.ok(collected.inputs.abuse);
  assert.deepEqual(collected.inputs.incident, {});
  assert.equal(collected.meta.provenance, 'measured-in-process');
});
