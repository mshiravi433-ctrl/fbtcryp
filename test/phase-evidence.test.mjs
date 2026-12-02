#!/usr/bin/env node
/**
 * PHASE EVIDENCE — a third party's document moves a check, and nothing else does
 * ===========================================================================
 *
 * The later-phase probe is honest about ten checks it cannot prove: they are
 * other people's facts. The danger in "let the operator file the paperwork" is
 * obvious — it turns into a self-service green light. So this probe tests the
 * three things that make the difference real:
 *
 *   · a document that is missing a hash, has a `self` issuer, comes from the
 *     future, is already expired or names a check that does not exist is
 *     REFUSED with a code, not stored;
 *   · valid evidence turns the check into `attested` — never into `proven`, and
 *     never into authority: `launchAllowed/live/operational` stay false;
 *   · evidence LAPSES at read time. Crossing the expiry must put the check back
 *     to `third-party`, because the document stopped being true.
 *
 * Run: node --test --test-force-exit test/phase-evidence.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { readPhaseChecks, classifyPhaseCheck } from '../server/ai/dataRead.js';
import {
  applyPhaseEvidence, readPhaseEvidence, recordPhaseEvidence, validatePhaseEvidence,
  PHASE_EVIDENCE_KEY, __resetPhaseEvidenceForTests, __setPhaseEvidenceStoreForTests
} from '../server/ai/phaseEvidence.js';

const HASH = 'c'.repeat(64);
const NOW = Date.UTC(2026, 11, 2, 6, 0, 0);
const DAY = 24 * 60 * 60 * 1000;

const fakeStore = (overrides = {}) => {
  const written = [];
  return {
    written,
    configured: () => true,
    set: async (key, value) => { written.push({ key, value }); return true; },
    get: async (key) => written.findLast((w) => w.key === key)?.value?.value ?? null,
    ...overrides
  };
};

const withStore = (store = fakeStore()) => {
  __resetPhaseEvidenceForTests();
  __setPhaseEvidenceStoreForTests(store);
  return store;
};

/* ─────────────────────────────── refusals ──────────────────────────────── */

test('an attestation without a document hash is refused', async () => {
  withStore();
  const out = await recordPhaseEvidence({ checkId: 'incident-command', issuer: 'acme', issuedAt: NOW - DAY, expiresAt: NOW + DAY }, { now: NOW });
  assert.equal(out.ok, false);
  assert.equal(out.code, 'EVIDENCE_HASH_REQUIRED');
});

test('our own word is not third-party evidence', async () => {
  withStore();
  for (const issuer of ['self', 'internal', 'FBT']) {
    const out = await recordPhaseEvidence({ checkId: 'incident-command', issuer, evidenceHash: HASH, issuedAt: NOW - DAY, expiresAt: NOW + DAY }, { now: NOW });
    assert.equal(out.code, 'SELF_ATTESTATION_REFUSED', issuer);
  }
});

test('a document from the future is a clock mistake, not proof', async () => {
  withStore();
  const out = await recordPhaseEvidence({
    checkId: 'incident-command', issuer: 'acme', evidenceHash: HASH,
    issuedAt: NOW + DAY, expiresAt: NOW + 2 * DAY
  }, { now: NOW });
  assert.equal(out.code, 'ISSUED_IN_FUTURE');
});

test('an expired document cannot be filed as evidence', async () => {
  withStore();
  const out = await recordPhaseEvidence({
    checkId: 'incident-command', issuer: 'acme', evidenceHash: HASH,
    issuedAt: NOW - 10 * DAY, expiresAt: NOW - DAY
  }, { now: NOW });
  assert.equal(out.code, 'ALREADY_EXPIRED');
});

test('no expiry date means "true forever", which is not evidence', async () => {
  withStore();
  const out = await recordPhaseEvidence({ checkId: 'incident-command', issuer: 'acme', evidenceHash: HASH, issuedAt: NOW - DAY }, { now: NOW });
  assert.equal(out.code, 'EXPIRES_AT_REQUIRED');
});

test('evidence for a check the probe does not have is refused', async () => {
  withStore();
  const out = await recordPhaseEvidence(
    { checkId: 'made-up-control', issuer: 'acme', evidenceHash: HASH, issuedAt: NOW - DAY, expiresAt: NOW + DAY },
    { knownChecks: ['incident-command', 'secret-manager'], now: NOW }
  );
  assert.equal(out.code, 'UNKNOWN_CHECK');
  assert.equal(out.detail, 'made-up-control');
});

test('the validator is pure: it does not store anything', () => {
  const out = validatePhaseEvidence({ checkId: 'x', issuer: 'acme', evidenceHash: HASH, issuedAt: NOW - DAY, expiresAt: NOW + DAY }, { now: NOW });
  assert.equal(out.ok, true);
  assert.equal(out.row.checkId, 'x');
});

/* ──────────────────────────────── the round trip ───────────────────────── */

test('a valid document is stored and read back as attestation, not as proof', async () => {
  const store = withStore();
  const recorded = await recordPhaseEvidence({
    checkId: 'incident-command', issuer: 'acme-audit', evidenceHash: HASH,
    title: 'on-call rotation policy v4', issuedAt: NOW - DAY, expiresAt: NOW + 30 * DAY
  }, { now: NOW });
  assert.equal(recorded.ok, true);
  assert.equal(recorded.durable, true);
  assert.equal(store.written[0].key, PHASE_EVIDENCE_KEY);

  const evidence = await readPhaseEvidence({ now: NOW });
  assert.equal(evidence.valid, 1);
  assert.equal(evidence.total, 1);

  const checks = [
    { id: 'incident-command', thirdParty: true, ok: false },
    { id: 'secret-manager', thirdParty: true, ok: false },
    { id: 'provable-thing', ok: true }
  ];
  const overlaid = applyPhaseEvidence(checks, evidence);
  assert.equal(overlaid[0].attested, true);
  assert.equal(overlaid[0].evidenceIssuer, 'acme-audit');
  assert.equal(overlaid[1].attested, undefined, 'no document, no attestation');
  assert.equal(overlaid[2].attested, undefined, 'our own checks are untouched');

  assert.equal(classifyPhaseCheck(overlaid[0]), 'attested');
  assert.equal(classifyPhaseCheck(overlaid[1]), 'third-party');
});

test('evidence that lapses goes back to third-party, not to green', async () => {
  withStore();
  await recordPhaseEvidence({
    checkId: 'secret-manager', issuer: 'acme-audit', evidenceHash: HASH,
    issuedAt: NOW - DAY, expiresAt: NOW + DAY
  }, { now: NOW });

  const fresh = await readPhaseEvidence({ now: NOW });
  const later = await readPhaseEvidence({ now: NOW + 2 * DAY });
  const checks = [{ id: 'secret-manager', thirdParty: true, ok: false }];
  assert.equal(applyPhaseEvidence(checks, fresh)[0].attested, true);
  assert.equal(later.expired, 1, 'the row is still visible, as expired');
  const after = applyPhaseEvidence(checks, later)[0];
  assert.equal(after.attested, false);
  assert.equal(after.evidenceExpiredAt, new Date(NOW + DAY).toISOString());
  assert.equal(classifyPhaseCheck(after), 'third-party');
});

test('a newer document replaces the older one for the same check', async () => {
  withStore();
  await recordPhaseEvidence({ checkId: 'dependency-sbom', issuer: 'a', evidenceHash: 'a'.repeat(64), issuedAt: NOW - 5 * DAY, expiresAt: NOW + 5 * DAY }, { now: NOW });
  await recordPhaseEvidence({ checkId: 'dependency-sbom', issuer: 'b', evidenceHash: 'b'.repeat(64), issuedAt: NOW - DAY, expiresAt: NOW + 30 * DAY }, { now: NOW });
  const evidence = await readPhaseEvidence({ now: NOW });
  assert.equal(evidence.total, 1, 'one row per check, not a pile');
  assert.equal(evidence.byCheck['dependency-sbom'].issuer, 'b');
});

test('a store that throws does not fake durability', async () => {
  withStore(fakeStore({ set: async () => { throw new Error('blob down'); } }));
  const recorded = await recordPhaseEvidence({
    checkId: 'failover-secondary', issuer: 'acme', evidenceHash: HASH,
    issuedAt: NOW - DAY, expiresAt: NOW + DAY
  }, { now: NOW });
  assert.equal(recorded.ok, true);
  assert.equal(recorded.durable, false);
});

test('with no durable backend the record is honest about living one process', async () => {
  withStore({ configured: () => false, get: async () => null, set: async () => true });
  await recordPhaseEvidence({ checkId: 'workforce-sso', issuer: 'acme', evidenceHash: HASH, issuedAt: NOW - DAY, expiresAt: NOW + DAY }, { now: NOW });
  const evidence = await readPhaseEvidence({ now: NOW });
  assert.equal(evidence.durable, false);
  assert.equal(evidence.valid, 1, 'in this process it is readable — and says it is only that');
});

/* ─────────────────────────── the reading it produces ────────────────────── */

test('an all-attested set reads as attested, never as proven', () => {
  const checks = [
    { id: 'incident-command', thirdParty: true, ok: false, attested: true, evidenceIssuer: 'acme', evidenceExpiresAt: '2027-01-01T00:00:00.000Z' },
    { id: 'secret-manager', thirdParty: true, ok: false, attested: true, evidenceIssuer: 'acme', evidenceExpiresAt: '2027-01-01T00:00:00.000Z' }
  ];
  for (const locale of ['fa', 'ar', 'en']) {
    const reading = readPhaseChecks({ source: 'later-phase-probe', checks, locale });
    assert.equal(reading.verdict, 'attested', locale);
    assert.equal(reading.counts.proven, locale === 'en' ? '0' : reading.counts.proven);
    assert.equal(reading.authority.launchAllowed, false);
    assert.equal(reading.authority.live, false);
    assert.ok(reading.falsifiers.length === 1, `${locale}: an attested claim can be falsified`);
    /* The sentence may SAY «۰ اثبات شد» — the lie would be claiming the
       attested ones as proven, so the check is on the claim, not the word. */
    const zeroProven = /\b0\b|۰|٠/.test(String(reading.counts.proven));
    assert.ok(zeroProven, `${locale}: nothing attested is counted as proven`);
  }
  const en = readPhaseChecks({ source: 'later-phase-probe', checks, locale: 'en' });
  assert.match(en.summary, /document/);
  assert.equal(en.attested.length, 2);
  assert.equal(en.attested[0].issuer, 'acme');
});

test('a half-attested set stays third-party and names what is missing', () => {
  const checks = [
    { id: 'incident-command', thirdParty: true, ok: false, attested: true },
    { id: 'dependency-sbom', thirdParty: true, ok: false }
  ];
  const reading = readPhaseChecks({ source: 'later-phase-probe', checks, locale: 'en' });
  assert.equal(reading.verdict, 'third-party');
  assert.match(reading.summary, /dependency-sbom/);
  assert.equal(reading.counts.attested, '1');
  assert.equal(reading.counts.thirdParty, '1');
});

test('the counts still add up once attestation exists', () => {
  const checks = [
    { id: 'a', ok: true },
    { id: 'b', thirdParty: true, ok: false, attested: true },
    { id: 'c', thirdParty: true, ok: false },
    { id: 'd', ok: false },
    { id: 'e', ok: false, input: true }
  ];
  const r = readPhaseChecks({ source: 'x', checks, locale: 'en' });
  const n = (v) => Number(String(v).replace(/[^0-9۰-۹]/g, '').replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))));
  assert.equal(n(r.counts.proven) + n(r.counts.blocked) + n(r.counts.thirdParty)
    + n(r.counts.attested) + n(r.counts.missingInput) + n(r.counts.unverifiable || '0'), n(r.counts.total));
  assert.equal(r.verdict, 'partial', 'one own-side break still wins over the paperwork');
});
