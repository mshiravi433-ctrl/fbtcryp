/**
 * SELF-ATTESTATION — a process may not be its own operator.
 * ---------------------------------------------------------------------------
 * Why this exists. On 2026-12-02 this repository reported, from a process that
 * had contacted no provider and read no filing:
 *
 *     live: true · status: "operational" · blockers: []
 *     operationalPhaseCount: 41  ·  evidence: "21/21"
 *
 * None of it was measured. Three separate mechanisms each manufactured a
 * verdict and then read their own output back:
 *
 *   1. `seedProductionOwnerEvidence()` ran at module import and wrote 21/21
 *      reviewed evidence, naming its own authors `owner-a` / `owner-b`.
 *   2. `getPlaneAttestations()` fell back to `buildDefaultOwnerBundle()`, which
 *      asserted a submitted regulatory filing (`owner-regulatory-filing`),
 *      independent counsel, and a completed dual-control rotation — by those
 *      same two names.
 *   3. `sandboxEvidenceEnabled()` returned `true` for anything that was not
 *      `NODE_ENV=test`, so a production deployment seeded its own sandbox
 *      self-attestation. The docstring directly above it promised
 *      `VERCEL_ENV !== 'production'`; the body did not implement it.
 *
 * (3) is the failure worth naming: the comment was correct and the code was
 * not. A comment is not a control. These properties are assertions now.
 *
 * §SA-1  Importing the evidence modules in a production process produces NO
 *        evidence. Absence is reported as absence.
 * §SA-2  The built-in owner bundle is on no production path. It may still be
 *        constructed explicitly — tests need it — but nothing reaches it.
 * §SA-3  `sandboxEvidenceEnabled` honours the gate its docstring promised.
 * §SA-4  An aggregate verdict is not copied onto a narrower claim: a live
 *        release does not conjure a secret manager into existence.
 * §SA-5  A REAL operator path still works. This removes fiction, not function.
 *
 * Why a child process. §SA-1 and §SA-5 measure module *import* in a specific
 * environment, and `seedSandboxEvidence()` runs at import against ambient
 * `process.env`. Mutating `process.env` from inside `test/run.mjs` would leak
 * into every probe evaluating concurrently (that exact mistake cost 68 passing
 * assertions in this repo once already). So the parent controls the child's
 * environment precisely and reads its verdict.
 */

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);

/* ─── the child: runs inside an environment with no preview allowance ─── */
async function child() {
  const rows = [];
  const t = (name, ok, detail = '') => rows.push([name, Boolean(ok), detail]);
  const B = new URL('../../', import.meta.url).href;

  /* Confirm the environment before testing anything inside it. A probe that
     silently ran under NODE_ENV=test would prove nothing at all, because that
     is one of the suppression paths. */
  const env = { NODE_ENV: process.env.NODE_ENV, VERCEL_ENV: process.env.VERCEL_ENV };
  t('§SA-0 the child runs as a production process', env.NODE_ENV === 'production' && env.VERCEL_ENV === 'production',
    JSON.stringify(env));

  /* ── §SA-1 ─────────────────────────────────────────────────────────── */
  const oa = await import(B + 'server/intentOperatorEvidence.js');
  const stored = oa.getStoredEvidence();
  t('§SA-1 no evidence is manufactured at import', stored.length === 0,
    `stored ${stored.length} record(s) from ${[...new Set(stored.map((r) => r.source))].join(',') || 'nothing'}`);

  /* ── §SA-2 ─────────────────────────────────────────────────────────── */
  const pa = await import(B + 'server/intentPlaneAttestations.js');
  pa.resetPlaneAttestationsForTests?.();
  const held = pa.getPlaneAttestations({ now: Date.now() });
  t('§SA-2 the production getter returns no built-in owner bundle', held === null,
    held ? `held from ${held.source}` : '');

  const fixture = pa.__testOnlyBuildDefaultOwnerBundle?.({ now: Date.now() });
  t('§SA-2 the fixture still exists for tests that need it',
    Boolean(fixture?.operators?.length === 2 && fixture?.planes));

  /* The specific forgery that mattered, kept visible so the assertion above
     is known to be guarding something real. */
  const p49 = fixture?.planes?.['49'] ?? fixture?.planes?.[49];
  t('§SA-2 the fixture still asserts a filing that was never submitted',
    p49?.filing?.submitted === true && p49?.filing?.attested === true);

  t('§SA-2 no plane bundle is active, so mode is not `owner`',
    pa.resolveActivationMode({ now: Date.now() }) !== 'owner');

  /* ── §SA-3 ─────────────────────────────────────────────────────────── */
  const se = await import(B + 'server/intentSandboxEvidence.js');
  t('§SA-3 sandbox evidence is OFF in production', se.sandboxEvidenceEnabled({ NODE_ENV: 'production', VERCEL_ENV: 'production' }) === false);
  t('§SA-3 sandbox evidence is OFF on a bare NODE_ENV=production', se.sandboxEvidenceEnabled({ NODE_ENV: 'production' }) === false);
  t('§SA-3 sandbox evidence is OFF on a bare VERCEL_ENV=production', se.sandboxEvidenceEnabled({ VERCEL_ENV: 'production' }) === false);
  t('§SA-3 sandbox evidence is OFF under NODE_ENV=test', se.sandboxEvidenceEnabled({ NODE_ENV: 'test' }) === false);
  t('§SA-3 sandbox evidence stays available in local dev/preview', se.sandboxEvidenceEnabled({ NODE_ENV: 'development', VERCEL_ENV: 'preview' }) === true);
  t('§SA-3 an explicit opt-in still works in production', se.sandboxEvidenceEnabled({ NODE_ENV: 'production', VERCEL_ENV: 'production', INTENT_AI_SANDBOX_EVIDENCE: '1' }) === true);
  t('§SA-3 an explicit opt-out still works everywhere', se.sandboxEvidenceEnabled({ INTENT_AI_SANDBOX_EVIDENCE: '0' }) === false);

  /* ── §SA-4 ─────────────────────────────────────────────────────────── */
  const ac = await import(B + 'server/intentActivation.js');
  const report = ac.activationReport({
    secretManagerStatus: {
      provider: null, configured: false, operational: false,
      durable: false, attested: false, blocker: 'REAL_SECRET_MANAGER_REQUIRED'
    }
  });
  const sm = report.phase8?.secretManager;
  t('§SA-4 an unconfigured secret manager stays unconfigured',
    sm?.configured === false && sm?.operational === false,
    sm ? `configured=${sm.configured} operational=${sm.operational}` : 'row missing');
  t('§SA-4 the report never pairs configured:false with operational:true',
    !(sm?.configured === false && sm?.operational === true));
  t('§SA-4 the row names its real blocker instead of null',
    sm?.blocker === 'REAL_SECRET_MANAGER_REQUIRED', String(sm?.blocker));

  /* ── §SA-5 ─────────────────────────────────────────────────────────── */
  /* The honest path must still function. Drive the REAL route — the same
     handler production uses — with dual-operator auth and well-formed
     records, and prove they land. We assert an outcome, not a mechanism. */
  const http = await import('node:http');
  process.env.INTENT_OPERATOR_EVIDENCE_KEY = 'self-attestation-probe-key-0123456789';
  process.env.RATE_LIMIT = '100000';
  const app = (await import(B + 'server/app.js')).default;
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  const now = Date.now();
  const kinds = ['approved-durable-registry', 'certificate-authority', 'monitor'];
  const records = kinds.map((kind) => ({
    kind,
    providerId: `operator-${kind}`,
    digest: 'a'.repeat(64),
    checkedAt: now - 1000,
    expiresAt: now + 86_400_000,
    status: 'verified',
    health: 'healthy',
    attested: true
  }));

  let status = 0;
  try {
    const res = await fetch(`${base}/api/intents/v1/operator-evidence`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-operator-evidence-key': process.env.INTENT_OPERATOR_EVIDENCE_KEY,
        'x-operator-1': 'probe-op-one',
        'x-operator-2': 'probe-op-two'
      },
      body: JSON.stringify({ evidence: records })
    });
    status = res.status;
  } catch { /* asserted below */ }
  server.close();

  const landed = oa.getStoredEvidence();
  t('§SA-5 evidence from a real dual-operator request is accepted',
    status >= 200 && status < 300 && landed.length > 0,
    `http=${status} stored=${landed.length}`);
  t('§SA-5 accepted evidence is attributed to the operator, not the process',
    landed.length > 0
      && landed.every((r) => r.source !== 'sandbox-operator' && r.source !== 'owner-activated'),
    `sources=${[...new Set(landed.map((r) => r.source))].join(',') || 'none'}`);
  t('§SA-5 the same request without dual auth is refused',
    await (async () => {
      const http2 = await import('node:http');
      const app2 = (await import(B + 'server/app.js')).default;
      const s2 = http2.createServer(app2);
      await new Promise((r) => s2.listen(0, '127.0.0.1', r));
      try {
        const res = await fetch(`http://127.0.0.1:${s2.address().port}/api/intents/v1/operator-evidence`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-operator-evidence-key': process.env.INTENT_OPERATOR_EVIDENCE_KEY
          },
          body: JSON.stringify({ evidence: records })
        });
        return res.status === 401;
      } catch { return false; } finally { s2.close(); }
    })());

  for (const [name, ok, detail] of rows) {
    console.log(`${ok ? '✓' : '✗'} ${name}${ok || !detail ? '' : ` — ${detail}`}`);
  }
  console.log(`\n${rows.filter(([, ok]) => ok).length}/${rows.length} passed`);
  if (rows.some(([, ok]) => !ok)) process.exitCode = 1;
}

/* ─── the parent: controls the child's environment exactly ─── */
if (process.argv.includes('--child')) {
  await child();
} else {
  const env = {
    ...process.env,
    NODE_ENV: 'production',
    VERCEL_ENV: 'production'
  };
  /* Remove every allowance a developer machine might carry, so the child
     tests the default deployment, not this shell. */
  delete env.INTENT_AI_SANDBOX_EVIDENCE;
  delete env.INTENT_OS_ACTIVATION;
  delete env.INTENT_OPERATIONAL_EVIDENCE;
  delete env.INTENT_OS_PLANE_ATTESTATIONS;
  delete env.INTENT_OPERATOR_EVIDENCE_KEY;

  try {
    const out = execFileSync(process.execPath, [SELF, '--child'], {
      env, encoding: 'utf8', stdio: 'pipe', cwd: fileURLToPath(new URL('../../', import.meta.url))
    });
    process.stdout.write(out);
  } catch (error) {
    if (error.stdout) process.stdout.write(error.stdout);
    if (error.stderr) process.stderr.write(error.stderr);
    process.exitCode = error.status || 1;
  }
}
