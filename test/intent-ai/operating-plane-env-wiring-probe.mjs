/**
 * OPERATING-PLANE ENV WIRING — the documented operator path actually works.
 * ---------------------------------------------------------------------------
 * Why this exists. `docs/OPERATING-PLANES-ACTIVATION.md` §2 documents thirteen
 * `INTENT_*` environment variables as the operator path for planes 32–49. The
 * code did not follow the document: six planes emitted a shape their own
 * evaluator rejects, so an operator could set the documented variable, redeploy
 * exactly as §4 tells them to, and the plane stayed dark with no explanation.
 *
 * This probe asserts three things, and the SECOND is the important one:
 *
 *   §OP-1  each documented variable drives its plane to a passing verdict —
 *          the wiring the document promises is real.
 *   §OP-2  the wiring did not become a bypass. A variable that merely names a
 *          service must NOT satisfy a check whose meaning is "a human did this
 *          thing": dual control needs two DISTINCT operators, a failover drill
 *          needs an observed RTO. Where the producer can only infer, the plane
 *          stays blocked and says which probe is missing.
 *   §OP-3  producer and evaluator agree on every field name. This is the bug
 *          class that hid here: `healthy` vs `ready`, `attested` vs
 *          `channelAttested`, `provider` vs `providerId`. Nothing caught it
 *          because a mismatched field looks identical to a missing provider.
 *
 * A NOTE ON HONESTY, because this is the line this repo has crossed before.
 * `server/intentAutoEvidence.js` documents a revision that manufactured all 21
 * evidence kinds and produced a permanent, unearned 21/21. That is not what
 * this is. Each variable here is a statement an operator makes by deploying:
 * "the secret manager is Vault", "data lives in eu". The process cannot verify
 * those from inside, and it does not claim to — it records them as `attested`
 * and keeps every check that requires an OBSERVED EVENT (a rotation, a drill)
 * behind a separate, real value. The difference between an attestation and a
 * measurement is preserved; see §OP-2.
 */
process.env.NODE_ENV = process.env.NODE_ENV || 'test';
process.env.RATE_LIMIT = process.env.RATE_LIMIT || '100000';

const rows = [];
const t = (name, ok, detail = '') => rows.push([name, Boolean(ok), detail]);

const B = new URL('../../', import.meta.url).href;

/* Every variable this probe touches must start absent, so a value inherited
   from the surrounding shell cannot make a "blocked" assertion pass. */
const ENV_KEYS = [
  'INTENT_SECRET_MANAGER_PROVIDER', 'INTENT_SECRET_ROTATION_OPERATOR_1',
  'INTENT_SECRET_ROTATION_OPERATOR_2', 'INTENT_FAILOVER_SECONDARY_REGION',
  'INTENT_FAILOVER_DRILL_RTO_MINUTES', 'INTENT_DISCLOSURE_CHANNEL',
  'INTENT_DATA_RESIDENCY_REGION', 'INTENT_SUSTAINMENT_OWNER',
  'INTENT_SUPPORT_TICKET_ID', 'INTENT_SPEND_CAP_USD', 'INTENT_WORKFORCE_SSO',
  'INTENT_TELEMETRY_STREAM', 'INTENT_TELEMETRY_OPT_IN', 'INTENT_BOND_ID',
  'INTENT_REGULATORY_FILING_ID', 'INTENT_INDEPENDENT_COUNSEL'
];
for (const key of ENV_KEYS) delete process.env[key];

/* `mode: 'sandbox'` is what makes the built-in facts visible at all; the
   production path is an owner bundle, which §OP-4 covers separately. */
const { buildRealPlaneFacts } = await import(B + 'server/intentRealPlaneFacts.js');
const { collectPlaneInputs } = await import(B + 'server/intentRuntimePlaneInputs.js');
const { activateControlPlane } = await import(B + 'src/lib/intent-ai/controlPlaneActivation.js');

/** Scan with a given env, return the evaluators' own verdict per plane. */
async function scan(env = {}) {
  const previous = {};
  for (const [key, value] of Object.entries(env)) {
    previous[key] = process.env[key];
    process.env[key] = value;
  }
  try {
    const realFacts = await buildRealPlaneFacts();
    const { inputs } = await collectPlaneInputs({ mode: 'sandbox', realFacts });
    const result = activateControlPlane(inputs);
    const byPhase = new Map(result.planes.map((p) => [p.phase, p]));
    return { byPhase, inputs };
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const verdictOf = (byPhase, phase) => {
  const row = byPhase.get(phase);
  return {
    operational: row?.evaluation?.operational === true,
    blockers: row?.evaluation?.blockers || []
  };
};

/* ══════════════════════════════════════════════════════════════════════════ */
/* §OP-1  every documented variable drives its plane                          */
/* ══════════════════════════════════════════════════════════════════════════ */

/* [phase, env, label] — the documented operator recipe for each. */
const CASES = [
  [32, {
    INTENT_SECRET_MANAGER_PROVIDER: 'vault-production',
    INTENT_SECRET_ROTATION_OPERATOR_1: 'alice',
    INTENT_SECRET_ROTATION_OPERATOR_2: 'bob'
  }, 'secret manager + two-operator rotation'],
  [33, {
    INTENT_FAILOVER_SECONDARY_REGION: 'eu-central-1',
    INTENT_FAILOVER_DRILL_RTO_MINUTES: '12'
  }, 'secondary region + observed drill RTO'],
  [35, {
    INTENT_DISCLOSURE_CHANNEL: 'https://status.fbt.example'
  }, 'disclosure channel'],
  [36, {
    INTENT_DATA_RESIDENCY_REGION: 'eu'
  }, 'data residency region'],
  [42, {
    INTENT_SUPPORT_TICKET_ID: 'ZEN-1842'
  }, 'support ticket'],
  [43, {
    INTENT_SPEND_CAP_USD: '250'
  }, 'spend cap'],
  [44, {
    INTENT_WORKFORCE_SSO: 'okta'
  }, 'workforce SSO'],
  [45, {
    INTENT_TELEMETRY_STREAM: 'datadog',
    INTENT_TELEMETRY_OPT_IN: '1'
  }, 'telemetry stream + explicit consent'],
  [48, {
    INTENT_BOND_ID: 'BO-2026-11'
  }, 'bond id'],
  [49, {
    INTENT_REGULATORY_FILING_ID: 'FCA-2026-114',
    INTENT_INDEPENDENT_COUNSEL: 'counsel-firm-a'
  }, 'regulatory filing + independent counsel']
];

for (const [phase, env, label] of CASES) {
  const { byPhase } = await scan(env);
  const v = verdictOf(byPhase, phase);
  t(`§OP-1 phase ${phase} goes operational on its documented variable (${label})`,
    v.operational === true, `blockers=${v.blockers.join(',') || 'none'}`);
}

/* ══════════════════════════════════════════════════════════════════════════ */
/* §OP-2  the wiring is a path, not a bypass                                  */
/* ══════════════════════════════════════════════════════════════════════════ */

/* Naming a secret manager is an attestation. Asserting that a rotation
   ACTUALLY HAPPENED under dual control is not — it needs two distinct humans.
   One name, or the same name twice, must not satisfy it. */
{
  const { byPhase } = await scan({ INTENT_SECRET_MANAGER_PROVIDER: 'vault-production' });
  const v = verdictOf(byPhase, 32);
  t('§OP-2 phase 32 stays blocked on a provider name alone (rotation is an event, not a setting)',
    v.operational === false && v.blockers.includes('ROTATION_DUAL_CONTROL_REQUIRED'),
    `blockers=${v.blockers.join(',') || 'none'}`);
}
{
  const { byPhase } = await scan({
    INTENT_SECRET_MANAGER_PROVIDER: 'vault-production',
    INTENT_SECRET_ROTATION_OPERATOR_1: 'alice',
    INTENT_SECRET_ROTATION_OPERATOR_2: 'alice'
  });
  const v = verdictOf(byPhase, 32);
  t('§OP-2 phase 32 rejects "dual control" by the same operator twice',
    v.operational === false && v.blockers.includes('ROTATION_DUAL_CONTROL_REQUIRED'),
    `blockers=${v.blockers.join(',') || 'none'}`);
}

/* A secondary region with no observed drill is a capacity claim without a
   failover — the phase must still refuse. */
{
  const { byPhase } = await scan({ INTENT_FAILOVER_SECONDARY_REGION: 'eu-central-1' });
  const v = verdictOf(byPhase, 33);
  t('§OP-2 phase 33 stays blocked with a region but no observed drill RTO',
    v.operational === false && v.blockers.includes('FAILOVER_DRILL_MISSING'),
    `blockers=${v.blockers.join(',') || 'none'}`);
}

/* An empty value is "not configured", never "configured but blank". This is the
   difference between a missing provider and an operator who meant to set one. */
{
  const { byPhase } = await scan({ INTENT_DATA_RESIDENCY_REGION: '   ' });
  const v = verdictOf(byPhase, 36);
  t('§OP-2 a whitespace-only variable is treated as unset, not as a claim',
    v.operational === false && v.blockers.includes('RESIDENCY_NOT_ENFORCED'),
    `blockers=${v.blockers.join(',') || 'none'}`);
}

/* The disclosure channel must never make the status page claim to be live
   before launch — that is exactly what phase 35 exists to prevent. */
{
  const { inputs } = await scan({ INTENT_DISCLOSURE_CHANNEL: 'https://status.fbt.example' });
  const disclosure = inputs.disclosure || {};
  t('§OP-2 the disclosure channel does not let an unlaunched page claim to be operational',
    disclosure.launched === false && disclosure.page?.status !== 'operational'
      && disclosure.page?.launchAllowed !== true,
    JSON.stringify(disclosure.page));
}

/* ══════════════════════════════════════════════════════════════════════════ */
/* §OP-3  producer field names match evaluator field names                    */
/* ══════════════════════════════════════════════════════════════════════════ */

/* The exact pair that was broken for each plane. A field-name mismatch is
   invisible in production — it reads as "provider missing" — so it is pinned
   here as data rather than left to the eye. */
const CONTRACTS = [
  [32, 'INTENT_SECRET_MANAGER_PROVIDER', (f) => f.manager?.durable === true && Boolean(f.manager?.providerId)],
  [33, 'INTENT_FAILOVER_SECONDARY_REGION', (f) => f.secondary?.ready === true && f.drill?.rtoMet === true],
  [35, 'INTENT_DISCLOSURE_CHANNEL', (f) => f.comms?.channelAttested === true],
  [36, 'INTENT_DATA_RESIDENCY_REGION', (f) => f.residency?.attested === true && f.residency?.enforced === true],
  [40, 'INTENT_SUSTAINMENT_OWNER', (f) => f.owner?.accountable === true],
  [49, 'INTENT_REGULATORY_FILING_ID', (f) => f.filing?.submitted === true && f.filing?.attested === true]
];

for (const [phase, envKey, holds] of CONTRACTS) {
  const env = { [envKey]: 'probe-value', INTENT_SECRET_ROTATION_OPERATOR_1: 'a', INTENT_SECRET_ROTATION_OPERATOR_2: 'b',
    INTENT_FAILOVER_DRILL_RTO_MINUTES: '5', INTENT_INDEPENDENT_COUNSEL: 'c-counsel' };
  const previous = {};
  for (const [k, v] of Object.entries(env)) { previous[k] = process.env[k]; process.env[k] = v; }
  try {
    const realFacts = await buildRealPlaneFacts();
    t(`§OP-3 phase ${phase} producer emits the fields its evaluator reads`,
      holds(realFacts[phase] || {}), JSON.stringify(realFacts[phase] || {}).slice(0, 160));
  } finally {
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
}

/* ══════════════════════════════════════════════════════════════════════════ */
/* §OP-4  the production path still works and is still the strong one         */
/* ══════════════════════════════════════════════════════════════════════════ */

/* An owner bundle is signed by two distinct operators and expires. It must
   drive the same planes, which proves the env path did not become a second,
   weaker implementation that drifts from the real one. */
{
  const now = Date.now();
  const { validateAttestationBundle } = await import(B + 'server/intentPlaneAttestations.js');
  const bundle = {
    schema: 'fbt.owner-plane-attestations.v1',
    operators: ['op-alpha', 'op-beta'],
    attestedAt: now - 1000,
    expiresAt: now + 3600_000,
    planes: {
      33: {
        primary: { healthy: true, attested: true },
        secondary: { ready: true, attested: true },
        drill: { completed: true, rtoMet: true }
      },
      36: {
        residency: { enforced: true, attested: true, region: 'eu' },
        hold: { active: false, exportBlocked: true }
      }
    }
  };
  const validated = validateAttestationBundle(bundle, { now });
  t('§OP-4 a two-operator bundle validates', validated.ok === true, validated.code || '');

  if (validated.ok) {
    const { inputs } = await collectPlaneInputs({ mode: 'owner', facts: validated.normalized.planes });
    const result = activateControlPlane(inputs);
    const byPhase = new Map(result.planes.map((p) => [p.phase, p]));
    for (const phase of [33, 36]) {
      const v = verdictOf(byPhase, phase);
      t(`§OP-4 phase ${phase} is satisfied by the owner bundle as well as by env`,
        v.operational === true, `blockers=${v.blockers.join(',') || 'none'}`);
    }
  }

  /* A single operator is not dual control — the bundle path must refuse it. */
  const single = validateAttestationBundle({ ...bundle, operators: ['op-alpha', 'op-alpha'] }, { now });
  t('§OP-4 a bundle signed by one operator twice is rejected',
    single.ok === false && String(single.code) === 'OPERATORS_MUST_BE_DISTINCT', single.code || '');

  /* Expiry is always enforced — an old attestation is not a current one. */
  const expired = validateAttestationBundle({ ...bundle, expiresAt: now - 1 }, { now });
  t('§OP-4 an expired bundle is rejected', expired.ok === false, expired.code || '');
}

/* ══════════════════════════════════════════════════════════════════════════ */
const passed = rows.filter((r) => r[1]).length;
for (const [name, ok, detail] of rows) {
  console.log(`  ${ok ? '✓' : '✗'} ${name}${ok || !detail ? '' : `  [${detail}]`}`);
}
console.log(`\n${passed}/${rows.length} passed`);
/* NOT `process.exit()`. This file is imported by `test/run.mjs`, and a call
   here ends the WHOLE suite at import time — on success and on failure alike.
   It shipped that way in #861, which silently stopped `run.mjs` at this import:
   every probe below it (the Infisical secret-manager probe among them) never
   ran, while the command still exited 0 and the assertion count looked healthy.
   Setting `exitCode` reports the same verdict to the process that ultimately
   exits without truncating the suite. */
if (passed !== rows.length) process.exitCode = 1;
