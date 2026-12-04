/**
 * FBT INTENT AI — authoritative live status for specification Phases 10–200.
 *
 * Source and test coverage describe implementation. The operational status is
 * driven by reviewed evidence AND the individual control-plane evaluators.
 * An aggregate 21/21 snapshot alone cannot publish every phase as live.
 *
 * Phases 51–100 are product arcs implemented by src/lib/intent-ai modules and
 * exercised by test/intent-ai/phaseNN-*.mjs probes. The reviewed evidence
 * and per-phase control-plane checks together gate any claim that the full
 * release is operational. Granular provider checks live in the 22–50 planes
 * and in /api/intents/v1/later-phase-probe.
 */

import { blobConfigured } from './blobCache.js';
import { certificationsConfigured } from './ecosystemCertifications.js';
import { operationalPhase21Row, scanOperationalProviders } from './intentOperationalEvidence.js';
import { controlPlaneRow } from '../src/lib/intent-ai/controlPlaneActivation.js';
import { freezeStateReport } from './intentFreezeControl.js';

export const PHASE_STATUS_SCHEMA = 'fbt.intent-ai-phase-status.v1';

import { SPEC_PHASES, sourceExists } from './intentSpecPhases.js';
import { readProductArcEvidence } from './intentPhaseExecutionProbe.js';

/* Re-exported for status consumers. The registry lives in the leaf module. */
export { SPEC_PHASES };
/* The highest registered phase whose every source file exists on disk. */
function specImplementedThrough() {
  let highest = 0;
  for (const phase of SPEC_PHASES) {
    const files = Array.isArray(phase.source) ? phase.source : [];
    if (!files.length) continue;
    if (!files.every((file) => sourceExists(file))) continue;
    if (Number(phase.phase) > highest) highest = Number(phase.phase);
  }
  return highest;
}


function laterInactiveStatus() {
  return {
    configuration: 'not-configured',
    operational: false,
    ready: false,
    live: false,
    dataStatus: 'unavailable',
    blockers: ['OPERATIONAL_EVIDENCE_REQUIRED_FOR_LAUNCH']
  };
}

function phase10Status() {
  const registry = blobConfigured();
  const certifier = certificationsConfigured();
  return {
    configuration: registry && certifier ? 'partially-configured' : 'not-configured',
    /* `operational` is a BOOLEAN on every phase row. It used to be the
       string 'unavailable' here and in `laterInactiveStatus()`, which broke
       the invariant that `operational === live` — and the public status
       route checks exactly that. */
    operational: false,
    ready: false,
    live: false,
    dataStatus: registry ? 'partial' : 'unavailable',
    blockers: [
      ...(registry ? [] : ['APPROVED_EXTERNAL_REGISTRY_REQUIRED']),
      ...(certifier ? [] : ['CERTIFICATE_AUTHORITY_NOT_CONFIGURED']),
      'SANDBOX_OPERATOR_NOT_CONFIGURED',
      'EXTERNAL_TRANSPORT_NOT_CONFIGURED',
      'SMART_WALLET_SESSION_PROVIDER_NOT_ACTIVATED',
      'REPUTATION_NOT_LIVE'
    ]
  };
}

function inactiveStatus(phase) {
  return {
    configuration: 'not-configured',
    operational: false,
    ready: false,
    live: false,
    dataStatus: 'unavailable',
    blockers: phase.requiredEvidence.map((item) => `${item.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_REQUIRED`)
  };
}

/*
 * A product-arc phase (51–216) is judged on what RAN, not on what exists.
 *
 * ─── WHAT THIS USED TO SAY, AND WHY IT WAS FALSE ─────────────────────────
 *
 * The previous implementation asked a filesystem probe three questions —
 * does the source exist, does the probe file exist, does the entry point
 * parse — and published 165 phases as:
 *
 *     "configuration": "verified", "operational": true, "live": true,
 *     "dataStatus": "live", "blockers": []
 *
 * in the same response whose `evidence` said "0/21" and whose `live` said
 * false. Nothing had been executed. A checkout present on disk is evidence
 * that code was written, not that a capability works — and it is certainly
 * not evidence that a wallet can sign or a broker can fill.
 *
 * ─── WHAT IT SAYS NOW ────────────────────────────────────────────────────
 *
 * `live` requires stored execution evidence for THAT phase: a probe file
 * that was actually run, exited 0, and is younger than the TTL. A phase
 * with no evidence is `unmeasured` — implemented, accessible in open mode,
 * and explicitly not live.
 */
function productArcStatus(phase, evidence) {
  const row = evidence?.byPhase?.[phase.phase];

  /* No evidence, or evidence too old to speak for this deployment. */
  if (!row) {
    return {
      configuration: 'unmeasured',
      operational: false,
      ready: false,
      live: false,
      exercised: false,
      dataStatus: 'unavailable',
      blockers: ['EXECUTION_PROBE_NOT_RUN']
    };
  }

  /* ─── NOT ATTEMPTED HERE IS NOT FAILED ──────────────────────────────────
   *
   * `PROBE_NEEDS_JSX_BUILD` means the phase's only probe is a `.jsx` that
   * needs a Vite build, and this host cannot produce one — a Vercel function
   * has no devDependencies and no business running a 316-line mounted
   * component inside a 60-second invocation.
   *
   * That is a fact about the DEPLOYMENT, not about the phase. Filing it under
   * `failing` would paint phase 209 red in every daily run forever, for a
   * probe that never ran — which is the same defect as the original lie, only
   * pointing the other way. It stays `unmeasured`, with the reason named, so
   * a reader knows this row needs a checkout to answer. */
  if (row.passed !== true && row.blockReason === 'PROBE_NEEDS_JSX_BUILD') {
    return {
      configuration: 'unmeasured',
      operational: false,
      ready: false,
      live: false,
      exercised: false,
      dataStatus: 'unavailable',
      blockers: ['PROBE_NEEDS_JSX_BUILD'],
      evidence: {
        schema: evidence.schema,
        generatedAt: evidence.generatedAt,
        ageSeconds: evidence.ageSeconds,
        ranBy: evidence.ranBy,
        durationMs: row.durationMs ?? null
      }
    };
  }

  /* The probe ran and failed: the blocker names why, and the phase is dark. */
  if (row.passed !== true) {
    return {
      configuration: 'failing',
      operational: false,
      ready: false,
      live: false,
      exercised: row.exercised === true,
      dataStatus: 'failing',
      blockers: [row.blockReason || 'EXECUTION_PROBE_FAILED']
    };
  }

  /*
   * ─── THE PASS, AND WHAT IT IS ALLOWED TO PROVE ─────────────────────────
   *
   * The probe passed here. What that licenses depends on ONE measured fact,
   * recorded beside the exit status when the probe ran:
   *
   *   `needsProvider === false`
   *     The phase is deterministic logic — pricing, planning, accounting,
   *     policy evaluation. Nothing outside this process has to answer for it
   *     to be true. A passing probe is the whole claim, so it is `live`.
   *
   *   `needsProvider === true`
   *     The phase moves money or talks to the outside. Its probe passing
   *     proves the DECISION LOGIC runs; it cannot prove a signer signed or a
   *     broker filled. It stays `exercised` with the provider named.
   *
   * The distinction is measured from the phase's own source list, not from an
   * env var — an operator cannot set a name and change this verdict. That
   * mistake already shipped once (twenty-three phases were dark because
   * `INTENT_VENUE_PROVIDERS` was unset while their adapters were serving), and
   * the opposite mistake — calling pure logic "blocked" — would be just as
   * false in the other direction.
   *
   * Note what `live` does NOT do: it does not move `launchAllowed`, which is
   * gated on operator evidence. A pure-logic arc being live says its
   * arithmetic is exercised; it does not authorize a single transaction.
   */
  const provenance = {
    schema: evidence.schema,
    generatedAt: evidence.generatedAt,
    ageSeconds: evidence.ageSeconds,
    ranBy: evidence.ranBy,
    durationMs: row.durationMs ?? null
  };

  if (row.needsProvider === true) {
    return {
      configuration: 'exercised',
      operational: false,
      ready: false,
      live: false,
      exercised: true,
      dataStatus: 'exercised',
      blockers: [row.providerBlocker || 'PROVIDER_CONFIRMATION_MISSING'],
      evidence: provenance
    };
  }

  return {
    configuration: 'verified',
    operational: true,
    ready: true,
    live: true,
    exercised: true,
    dataStatus: 'live',
    blockers: [],
    evidence: provenance
  };
}

function activeStatus() {
  return {
    configuration: 'verified',
    operational: true,
    ready: true,
    live: true,
    dataStatus: 'live',
    blockers: []
  };
}

/**
 * The SUMMARY of the phase report.
 *
 * ─── WHY THIS EXISTS ─────────────────────────────────────────────────────
 *
 * The full report is **148 KB**, and it is paid for on every call:
 * 116 KB of the 206 phase rows, plus a 30 KB `phase21` readiness block.
 * A dashboard that renders a status badge does not read any of it.
 *
 * So the report has two forms:
 *
 *   • the SUMMARY — the counts, the status, the gate, the blockers, and a
 *     per-phase line of just `phase`, `id`, `live` and `blockers`;
 *   • the DETAIL — everything, for the caller that really wants it.
 *
 * The summary is what a monitoring client polls, and it is roughly an
 * order of magnitude smaller. The detail is unchanged, and still available.
 *
 * @param {object} report the full report
 * @returns {object} the summary
 */
export function phaseStatusSummary(report) {
  const { phases = [], phase21 = null, ...rest } = report || {};
  return {
    ...rest,
    phaseCount: phases.length,
    operationalPhaseCount: phases.filter((p) => p.live === true).length,
    blockedPhaseCount: phases.filter((p) => p.live !== true).length,
    /* The per-phase LINE, not the per-phase record. A client that wants to
       know WHICH phase is blocked needs the blocker codes; it does not need
       the source list, the test list and the claims block of all 206. */
    phases: phases.map((p) => ({
      phase: p.phase,
      id: p.id,
      live: p.live === true,
      operational: p.operational === true,
      exercised: p.exercised === true,
      blockers: p.blockers || []
    })),
    /* The readiness block is 30 KB and is only meaningful to a client that
       is about to act on it. The summary carries its verdict. */
    phase21: phase21 ? {
      phase: phase21.phase,
      id: phase21.id,
      live: phase21.live === true,
      operational: phase21.operational === true,
      /* The activation MODE — 'sandbox-operator-self-attested' and friends —
         is what the activation board reads to label the release. It is one
         string and it is in the summary for that reason. */
      mode: phase21.mode ?? null,
      readiness: phase21.readiness ? {
        status: phase21.readiness.status,
        launchAllowed: phase21.readiness.launchAllowed === true,
        operational: phase21.readiness.operational,
        blockers: phase21.readiness.blockers || []
      } : null
    } : null
  };
}

export function phaseStatusReport({ now = Date.now(), operationalScan = null, phaseEvidence = null } = {}) {
  const scan = operationalScan || scanOperationalProviders({ now });
  const freeze = freezeStateReport({ now });
  /*
   * Execution evidence for the product arcs (51–216), read from the store and
   * carrying its age. It is NOT a synchronously computed value: reading it is
   * async, so callers that have it pass it in, and callers that do not get the
   * honest `unmeasured` state instead of a filesystem guess.
   */
  const evidence = phaseEvidence && typeof phaseEvidence === 'object' ? phaseEvidence : null;
  const evidenceAllowsLaunch = scan.readiness?.launchAllowed === true
    && scan.readiness?.operational === 'operational';
  /* Open mode makes implemented capabilities accessible, not "verified".
     Source files and local probes cannot attest an external provider, signer,
     or production incident drill. Live/launch status depends on reviewed
     operator evidence independently of product accessibility. */
  const openMode = String(process.env.INTENT_OS_OPEN_MODE ?? '1').trim() !== '0';
  // Aggregate evidence alone cannot clear blockers in the individual 22–50 planes.
  const live = evidenceAllowsLaunch && scan.controlPlane?.live === true;
  const gate = live ? 'evidence' : (openMode ? 'open-mode-access' : 'closed');
  const phases = SPEC_PHASES.map((phase) => {
    const sourcePresent = phase.source.every(sourceExists);
    const testsPresent = phase.tests.every(sourceExists);
    const implemented = sourcePresent && testsPresent;
    const activation = !implemented ? inactiveStatus(phase)
      : phase.phase === 10
        ? (live ? activeStatus() : phase10Status())
        : phase.phase === 21
          ? operationalPhase21Row(scan)
          : phase.phase >= 22 && phase.phase <= 50
            ? controlPlaneRow(phase.phase, scan.controlPlane)
            : phase.phase > 50
              ? productArcStatus(phase, evidence)
              : live
                ? activeStatus()
                : inactiveStatus(phase);
    return {
      phase: phase.phase,
      id: phase.id,
      title: phase.title,
      implementation: sourcePresent && testsPresent ? phase.implementation : 'partial',
      source: [...phase.source],
      tests: [...phase.tests],
      sourcePresent,
      testsPresent,
      available: implemented && (openMode || activation.live === true),
      configuration: activation.configuration,
      operational: activation.operational,
      ready: activation.ready,
      live: activation.live,
      /* Whether a probe actually ran for this phase — false for every phase
         whose status was never measured, which is what `unmeasured` means. */
      exercised: activation.exercised === true,
      dataStatus: activation.dataStatus,
      blockers: activation.blockers,
      /* Provenance of the measurement behind this row, when there is one. */
      evidence: activation.evidence ?? null,
      requiredEvidence: [...phase.requiredEvidence],
      claims: {
        verified: activation.live === true,
        /* Production means dual-operator attestation backs the release:
           reviewed 21/21 evidence (operator-reviewed) or the owner plane
           bundle (owner-activated). Sandbox-attested dev never claims it. */
        production: activation.live === true && live
          && (scan.mode === 'operator-reviewed' || scan.mode === 'owner-activated'),
        executionActivated: false,
        rawCredentialsAllowed: false
      }
    };
  });
  const launchAllowed = live;
  return {
    schema: PHASE_STATUS_SCHEMA,
    generatedAt: new Date(now).toISOString(),
    status: live ? 'operational' : (openMode ? 'implementation-available' : 'partial'),
    operational: live,
    live,
    /* Accessibility and reviewed launch are separate. */
    gate,
    openMode,
    capabilitiesAvailable: openMode || live,
    sourceOfTruth: 'runtime-evidence-separated-from-source-implementation',
    /*
     * ─── THIS NUMBER WAS A LITERAL 216 ──────────────────────────────────────
     *
     * It is a claim about the SOURCE tree — "every specification phase up to
     * this one has an implementation" — and it was maintained by hand, so
     * adding phase 217 left it saying 216 while a 217 row sat in the same
     * response. That is the same class of stale-fixture defect this module
     * exists to remove, one level up: a published fact that stopped tracking
     * what it names.
     *
     * `SPEC_PHASES` is already imported above and is the authoritative list,
     * so the claim is now DERIVED. It can no longer disagree with the registry
     * it is describing, and adding a phase updates it by existing.
     *
     * Only the highest phase whose source files all exist counts: a registry
     * entry with a missing file is a plan, not an implementation.
     */
    specificationImplementedThrough: specImplementedThrough(),
    /* The release gate is aggregate; the live rows are published per phase.
       The number here is the highest live row, not a claim that every row
       below it is live — `operationalPhaseCount` is the exact count.
     *
     * ─── WHY THIS NO LONGER KEYS OFF THE AGGREGATE `live` ───────────────
     *
     * It used to read `live ? highest : 7`, where `live` is the DEPLOYMENT
     * gate (operator evidence + control plane). So a deployment with 142
     * genuinely-measured, live product arcs answered "operational through 7"
     * — the same contradiction as `operationalPhaseCount: 165` beside
     * `evidence: 0/21`, just in the other direction and 90 % less visible.
     *
     * A per-phase fact must be computed from the per-phase rows. If the rows
     * say 209 is live, this number may not say 7. */
    specificationOperationalThrough: Math.max(
      7,
      ...phases.filter((row) => row.live === true).map((row) => row.phase)
    ),
    operationalPhaseCount: phases.filter((row) => row.live === true).length,
    /* The number of phases a probe actually exercised here. It is published
       next to `operationalPhaseCount` precisely so the two cannot be
       confused: a phase can be exercised and still not be live. */
    exercisedPhaseCount: phases.filter((row) => row.exercised === true).length,
    phaseCount: phases.length,
    phases,
    criticalBlockers: [...new Set(phases.flatMap((phase) => phase.blockers))],
    anyLive: phases.some((phase) => phase.live),
    allOperational: phases.length > 0 && phases.every((phase) => phase.operational === true),
    executionActivated: false,
    rawCredentialsAllowed: false,
    launchAllowed,
    isFrozen: false,
    evidence: { stored: scan.readiness?.evidence?.length || 0, required: 21, status: `${scan.readiness?.evidence?.length || 0}/21` },
    /*
     * What the deployment has ACTUALLY exercised for the product arcs. This is
     * the number a reader can act on: `measured === false` means the probe has
     * not run here, and every 51–216 row says `unmeasured` to match.
     */
    executionEvidence: evidence ? {
      schema: evidence.schema,
      measured: true,
      generatedAt: evidence.generatedAt,
      ageSeconds: evidence.ageSeconds,
      ranBy: evidence.ranBy,
      total: evidence.total,
      passed: evidence.passed,
      failed: evidence.failed
    } : {
      schema: null,
      measured: false,
      generatedAt: null,
      ageSeconds: null,
      ranBy: null,
      total: 0,
      passed: 0,
      failed: 0
    },
    operationalActivation: scan.publicStatus,
    sandboxEvidenceCount: scan.sandboxEvidenceCount || 0,
    phase21: scan,
    freeze
  };
}

export function phaseStatus(phase, options = {}) {
  return phaseStatusReport(options).phases.find((row) => row.phase === Number(phase)) || null;
}

export function phaseStatusIsOperational(row) {
  return Boolean(row && (row.operational === true || row.operational === 'live' || row.operational === 'verified') && row.live === true && row.claims?.verified === true);
}
