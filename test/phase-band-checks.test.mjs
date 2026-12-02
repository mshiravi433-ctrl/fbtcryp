#!/usr/bin/env node
/**
 * PHASES 10–30 — measured instead of skipped, and still not called proven
 * =======================================================================
 *
 * The later-phase probe covers bands 1–9, 31–40, 41–50 and 51–100. Its reading
 * printed those bands and said nothing about 10–30, so the gap was invisible:
 * twenty-one registered phases that nothing checked.
 *
 * `server/intentPhaseChecks.js` judges them from their own declarations — does
 * the module exist, can it be imported, does it export a callable entry point,
 * are its schema constants namespaced, do the probe files it declares exist —
 * and then refuses to call any of them proven, because every one of them also
 * declares evidence only a third party can supply.
 *
 * This probe locks both halves: the measurement works, and the measurement
 * cannot be mistaken for a green light.
 *
 * Run: node --test --test-force-exit test/phase-band-checks.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { proveSpecPhases, specPhaseBand, surveySpecPhases } from '../server/intentPhaseChecks.js';
import { readPhaseChecks, classifyPhaseCheck } from '../server/ai/dataRead.js';
import { runLaterPhaseProbe } from '../server/intentLaterPhaseProbe.js';

/* ─────────────────────────── what the band measures ─────────────────────── */

test('every phase from 10 to 30 produces a check that names the phase', async () => {
  const band = specPhaseBand(10, 30);
  assert.equal(band.length, 21, 'the spec has 21 phases in this band');
  const checks = await proveSpecPhases();
  assert.equal(checks.length, 21);
  assert.deepEqual(checks.map((c) => c.id).sort(), band.map((p) => p.id).sort());
  for (const check of checks) {
    assert.equal(typeof check.code, 'string');
    assert.equal(check.band, '10-30');
    assert.equal(check.live, false);
    assert.equal(check.launchAllowed, false);
  }
});

/*
 * THE INVARIANT, SHARPENED (2026-12-02)
 *
 * This used to assert that all 21 phases read EVIDENCE_REQUIRED. Since
 * `server/ai/evidenceOwnership.js` splits the required-evidence list into who
 * owes what, one row (audit-dr-ops: append-only audit + backup/restore drill)
 * is now MEASURED here and reads CODE_PRESENT — and the assertion that "all 21
 * are third-party" would have to be relaxed to a number that hides which row
 * moved and why.
 *
 * So the rule is stated as the thing that actually protects the reader:
 *   · every phase is either third-party (and names non-empty evidence) or
 *     proven with EVERY required token measured in this process;
 *   · no phase is proven because one measurable token carried a list of
 *     unmeasured ones;
 *   · the count of third-party rows is what the board reports, not a constant.
 */
test('a phase is third-party unless every required token was measured here', async () => {
  const checks = await proveSpecPhases();
  assert.equal(checks.length, 21);
  const thirdParty = checks.filter((c) => c.thirdParty === true);
  const proven = checks.filter((c) => c.ok === true);
  assert.equal(thirdParty.length + proven.length, 21, 'every row is one or the other');
  assert.ok(thirdParty.length >= 20, 'almost every row still needs somebody else');
  for (const check of thirdParty) {
    assert.equal(check.ok, false, 'the code existing is not the control existing');
    assert.ok(Array.isArray(check.missingEvidence) && check.missingEvidence.length > 0);
    assert.equal(classifyPhaseCheck(check), 'third-party');
    assert.equal(check.closure?.closableByCode, false, 'it would not be third-party if we could prove it');
    /* A row stays third-party for one of three named reasons: somebody else
       owes it, the token is unclassified, or it is ours but not measurable
       yet. Silence is not one of them. */
    const unmeasured = check.closure.ours.length - check.closure.measurable.length;
    assert.ok(check.closure.external.length + check.closure.unknown.length + unmeasured > 0,
      'name what is missing');
    assert.equal(check.launchAllowed, false);
  }
  for (const check of proven) {
    /* Proven means measured: a digest per token, and the tokens ARE the
       required-evidence list — not a subset of it. */
    assert.equal(check.code, 'CODE_PRESENT');
    /** Every token the spec names was measured — the digest carries that count,
        and a proven row has no `missingEvidence` left to compare against. */
    assert.equal(check.evidenceMeasured.length, check.digest.evidenceRequired);
    assert.ok(check.evidenceMeasured.every((r) => r.ok === true && /^[0-9a-f]{64}$/.test(String(r.digest || ''))));
    assert.equal(check.launchAllowed, false);
    assert.equal(check.live, false);
  }
  /* Every row names at least a callable entry point, so the check is measuring
     something and not just failing open. */
  assert.ok(checks.every((c) => c.digest.functions > 0));
});

test('the code-side facts alone are visible when evidence is not demanded', async () => {
  const checks = await proveSpecPhases({ requireEvidence: false });
  assert.equal(checks.filter((c) => c.ok === true && c.code === 'CODE_PRESENT').length, 21);
  assert.equal(checks.filter((c) => c.thirdParty === true).length, 0);
});

/* ────────────────────────────── refusals ────────────────────────────────── */

const fake = (overrides) => [{
  phase: 99, id: 'fake-phase', source: [], tests: [], requiredEvidence: [], ...overrides
}];

test('a phase with no module at all is refused by name', async () => {
  const [check] = await proveSpecPhases({ phases: fake({}), requireEvidence: false });
  assert.equal(check.ok, false);
  assert.equal(check.code, 'NO_MODULE');
});

test('a module that is declared but missing is MODULE_MISSING, not assumed', async () => {
  const [check] = await proveSpecPhases({
    phases: fake({ source: ['src/lib/intent-ai/doesNotExist.js'] }), requireEvidence: false
  });
  assert.equal(check.code, 'MODULE_MISSING');
  assert.match(check.detail, /doesNotExist/);
});

test('a module of constants is a description, not a control', async () => {
  const [check] = await proveSpecPhases({
    phases: fake({ source: ['server/ai/coverageSnapshot.js'] }), requireEvidence: false
  });
  assert.equal(check.code, 'NO_ENTRY_POINT', 'a snapshot exports objects, not behaviour');
});

test('a declared probe that is not on disk is PROBE_MISSING', async () => {
  const [check] = await proveSpecPhases({
    phases: fake({
      source: ['src/lib/intent-ai/smartWalletPolicy.js'],
      tests: ['test/intent-ai/phase12-smart-wallet-policy-probe.mjs', 'test/intent-ai/nope.mjs']
    }),
    requireEvidence: false
  });
  assert.equal(check.code, 'PROBE_MISSING');
  assert.match(check.detail, /nope\.mjs/);
});

test('a real phase with a real probe passes the code-side check', async () => {
  const [check] = await proveSpecPhases({
    phases: [{
      phase: 12, id: 'smart-wallet-policy-guardian',
      source: ['src/lib/intent-ai/smartWalletPolicy.js'],
      tests: ['test/intent-ai/phase12-smart-wallet-policy-probe.mjs'],
      requiredEvidence: []
    }],
    requireEvidence: false
  });
  assert.equal(check.ok, true);
  assert.equal(check.code, 'CODE_PRESENT');
  assert.ok(check.digest.functions > 5 && check.digest.schemas > 3);
});

/* ─────────────────────────── evidence still runs it ─────────────────────── */

test('a filed document attests a phase, and still does not prove it', async () => {
  const evidence = {
    byCheck: {
      'smart-wallet-policy-guardian': {
        checkId: 'smart-wallet-policy-guardian', status: 'valid',
        issuer: 'acme-audit', evidenceHash: 'd'.repeat(64),
        issuedAt: '2026-11-01T00:00:00.000Z', expiresAt: '2027-05-01T00:00:00.000Z'
      }
    }
  };
  const checks = await proveSpecPhases({
    phases: [{
      phase: 12, id: 'smart-wallet-policy-guardian',
      source: ['src/lib/intent-ai/smartWalletPolicy.js'],
      tests: ['test/intent-ai/phase12-smart-wallet-policy-probe.mjs'],
      requiredEvidence: ['smart-wallet-provider']
    }],
    evidence
  });
  assert.equal(checks[0].attested, true);
  assert.equal(checks[0].ok, false, 'a document is not a passing check');
  assert.equal(classifyPhaseCheck(checks[0]), 'attested');
});

test('an expired document does not attest anything', async () => {
  const evidence = {
    byCheck: {
      'smart-wallet-policy-guardian': {
        checkId: 'smart-wallet-policy-guardian', status: 'expired',
        issuer: 'acme-audit', evidenceHash: 'd'.repeat(64),
        issuedAt: '2024-01-01T00:00:00.000Z', expiresAt: '2025-01-01T00:00:00.000Z'
      }
    }
  };
  const checks = await proveSpecPhases({
    phases: [{
      phase: 12, id: 'smart-wallet-policy-guardian',
      source: ['src/lib/intent-ai/smartWalletPolicy.js'],
      tests: ['test/intent-ai/phase12-smart-wallet-policy-probe.mjs'],
      requiredEvidence: ['smart-wallet-provider']
    }],
    evidence
  });
  assert.equal(checks[0].attested, false);
  assert.equal(classifyPhaseCheck(checks[0]), 'third-party');
});

/* ─────────────────────── the reading this all feeds ─────────────────────── */

test('the probe now reads the band it used to skip, and says how much is left', async () => {
  const probe = await runLaterPhaseProbe({ locale: 'en' });
  const band = probe.reading.bands['10-30'];
  assert.ok(band, 'the 10–30 band is in the reading');
  assert.equal(band.total, 21);
  /* One row (audit-dr-ops) is now measured in-process; the rest still wait on
     a third party. The band reports what the checks said, not a constant. */
  assert.ok(band.proven >= 0 && band.proven < 21, 'the band does not prove itself');
  assert.equal(Number(band.proven) + Number(band.thirdParty ?? 0) + Number(band.blocked ?? 0), band.total);
  assert.ok(probe.reading.coverage.examinedPhases >= 32, '11 before, 32 now');
  const c = probe.reading.coverage;
  assert.equal(c.examinedPhases + c.structuralPhases + c.unexaminedPhases, c.registeredPhases);
  assert.equal(c.unexaminedPhases, 0, 'every phase is either measured or surveyed');
  assert.ok(c.structuralPhases > 100);
  assert.ok(probe.reading.falsifiers.some((f) => /phase|فاز/i.test(f)));
});

/* ─────────────── the survey: present is not the same as measured ─────────── */

test('a survey is reported beside the counts, never inside them', async () => {
  const probe = await runLaterPhaseProbe({ locale: 'en' });
  const c = probe.reading.coverage;
  /* If the survey leaked into the counts, proven would jump by ~170 phases. */
  const proven = Number(String(probe.reading.counts.proven).replace(/[^0-9]/g, ''));
  assert.ok(proven < 60, `proven stays small (${proven}); a survey is not a check`);
  assert.ok(c.structuralPhases > 0 && c.structuralPhases !== proven);
});

test('a phase whose module is gone is MISSING in the survey, not present', () => {
  const survey = surveySpecPhases({ phases: [
    { phase: 99, id: 'ghost', source: ['src/lib/intent-ai/nope.js'], tests: [] },
    { phase: 98, id: 'real', source: ['src/lib/intent-ai/smartWalletPolicy.js'], tests: ['test/intent-ai/phase12-smart-wallet-policy-probe.mjs'] }
  ] });
  assert.equal(survey.total, 2);
  assert.deepEqual(survey.present.map((p) => p.id), ['real']);
  assert.equal(survey.missing[0].id, 'ghost');
  assert.equal(survey.missing[0].code, 'MODULE_MISSING');
});

test('a phase whose probe file is gone is reported, not quietly surveyed', () => {
  const survey = surveySpecPhases({ phases: [
    { phase: 97, id: 'no-probe', source: ['src/lib/intent-ai/smartWalletPolicy.js'], tests: ['test/intent-ai/gone.mjs'] }
  ] });
  assert.equal(survey.present.length, 0);
  assert.equal(survey.missing[0].code, 'PROBE_MISSING');
});

test('the counts still add up with 57 checks', async () => {
  const probe = await runLaterPhaseProbe({ locale: 'en' });
  const c = probe.reading.counts;
  const n = (v) => Number(String(v).replace(/[^0-9۰-۹]/g, '').replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))));
  assert.equal(n(c.total), 57);
  assert.equal(n(c.proven) + n(c.blocked) + n(c.thirdParty) + n(c.attested)
    + n(c.missingInput) + n(c.unverifiable || '0'), n(c.total));
  assert.equal(probe.reading.verdict, 'third-party');
  assert.equal(probe.reading.authority.launchAllowed, false);
});

test('a check the runtime cannot look at is unverifiable, never blocked', async () => {
  /* The first deployment of these checks read every unshipped file as
     MODULE_MISSING — i.e. as our break — when the truth was "this machine does
     not have the file". This locks the difference. */
  const checks = [
    { id: 'a', ok: true },
    { id: 'smart-wallet-policy-guardian', ok: false, unverifiable: true, code: 'NOT_SHIPPED' }
  ];
  const reading = readPhaseChecks({ source: 'later-phase-probe', checks, locale: 'en' });
  assert.equal(reading.verdict, 'unverifiable');
  assert.equal(classifyPhaseCheck(checks[1]), 'unverifiable');
  assert.equal(reading.counts.blocked, '0');
  assert.equal(reading.counts.unverifiable, '1');
  assert.equal(reading.authority.launchAllowed, false);
  assert.match(reading.summary, /cannot be looked at/);

  /* …and one real break still outranks it. */
  const withBreak = readPhaseChecks({
    source: 'x',
    checks: [...checks, { id: 'b', ok: false }],
    locale: 'en'
  });
  assert.equal(withBreak.verdict, 'partial');
});

test('a reading over the band still cannot grant authority', () => {
  const reading = readPhaseChecks({
    source: 'later-phase-probe',
    checks: [{ id: 'smart-wallet-policy-guardian', thirdParty: true, ok: false, attested: true }],
    locale: 'fa'
  });
  assert.equal(reading.authority.live, false);
  assert.equal(reading.authority.operational, false);
  assert.equal(reading.verdict, 'attested');
});

test('the PUBLIC probe route cannot drop the reading on the floor', async () => {
  const { laterPhasePublicSummary } = await import('../server/intentLaterPhaseProbe.js');
  const probe = await runLaterPhaseProbe({ locale: 'fa' });
  const pub = laterPhasePublicSummary(probe);
  assert.ok(pub.reading, 'the whitelist keeps the reading, not only the counts');
  assert.equal(pub.reading.verdict, probe.reading.verdict);
  assert.equal(pub.reading.coverage.registeredPhases, 206);
  assert.equal(pub.reading.authority.launchAllowed, false);
  assert.equal(pub.launchAllowed, false);
});
