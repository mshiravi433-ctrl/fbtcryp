/**
 * PHASE EVIDENCE — where a third party's paperwork becomes a fact we can cite
 * ===========================================================================
 *
 * The later-phase probe says the honest thing about its ten unproven checks:
 * «اینها واقعیت‌های شخصِ ثالث است» — an incident commander on call, a secret
 * manager in production, a failover region, an SBOM for the built image, a
 * sustainment owner, a workforce SSO. This process cannot prove any of them by
 * looking at itself, so the reading stops at `third-party` and stays there
 * forever. That is correct and it is also a dead end: the operator who HAS the
 * document has nowhere to put it, and the probe has no way to notice.
 *
 * This module is the place to put it — and, just as importantly, a place that
 * refuses to confuse three different things:
 *
 *   nothing            → the check stays `third-party` («ما نمی‌دانیم»)
 *   their paperwork    → the check becomes `attested` («مدرکش را داریم،
 *                        خودمان اثباتش نکردیم»)
 *   our own proof      → only a check that passes in this process is `proven`
 *
 * An attestation NEVER becomes `proven`, and it never raises authority:
 * `launchAllowed`, `live` and `operational` stay false. A document that says
 * "we have an incident commander" is a fact about a document.
 *
 * WHAT IS REQUIRED, AND WHY EACH FIELD EXISTS
 * -------------------------------------------
 *   · `checkId`      — must be one of the probe's own check ids; evidence for a
 *                      check that does not exist is refused, not stored.
 *   · `evidenceHash` — 64 hex chars (sha256 of the document). Without a hash the
 *                      record says "someone said so", which is the thing this
 *                      module exists to keep out of the reading.
 *   · `issuedAt`     — when the document was issued. Evidence from the future is
 *                      refused (a clock mistake must not read as fresh proof).
 *   · `expiresAt`    — REQUIRED. A secret-rotation attestation from 2024 is not
 *                      evidence about today, and an attestation without an end
 *                      date is a permanent claim nobody re-checked.
 *   · `issuer`       — who signed it. `self` is refused: our own assertion about
 *                      our own control is exactly what the `third-party` label
 *                      was protecting the reader from.
 *
 * Storage follows the rest of this repo: a durable backend is optional, the
 * record is bounded, and when the backend is absent the module says
 * `durable: false` instead of pretending the evidence survived a cold start.
 */

import { blobConfigured, blobGet, blobSet } from '../blobCache.js';

export const PHASE_EVIDENCE_SCHEMA = 'fbt.ai.phase-evidence.v1';
export const PHASE_EVIDENCE_KEY = 'fbt:ai:phase-evidence:v1';
export const PHASE_EVIDENCE_MAX = 40;

/** A fortnight after expiry, so an operator can still see what lapsed. */
const TTL_MS = 120 * 24 * 60 * 60 * 1000;

/* The refusals the CLI can explain, in one list, so the script never has to
   guess whether a failure was a validation or a storage problem. */
export const VALIDATION_CODES = Object.freeze([
  'CHECK_ID_REQUIRED', 'UNKNOWN_CHECK', 'EVIDENCE_HASH_REQUIRED', 'ISSUER_REQUIRED',
  'SELF_ATTESTATION_REFUSED', 'ISSUED_AT_REQUIRED', 'ISSUED_IN_FUTURE',
  'EXPIRES_AT_REQUIRED', 'EXPIRY_BEFORE_ISSUE', 'ALREADY_EXPIRED'
]);

const HASH_RE = /^[0-9a-f]{64}$/i;
const SELF_ISSUERS = new Set(['self', 'internal', 'ours', 'us', 'fbt']);

let memory = null;

let store = {
  configured: () => blobConfigured(),
  get: (key) => blobGet(key),
  set: (key, value, ttlMs) => blobSet(key, value, ttlMs)
};

export function __setPhaseEvidenceStoreForTests(next) {
  store = next || {
    configured: () => blobConfigured(),
    get: (key) => blobGet(key),
    set: (key, value, ttlMs) => blobSet(key, value, ttlMs)
  };
  memory = null;
}

export function __resetPhaseEvidenceForTests() {
  memory = null;
}

const trim = (value, max) => String(value == null ? '' : value).slice(0, max);

/**
 * Validate one attestation. Returns the stored row, or a named refusal — never a
 * silently-accepted record with a missing field.
 */
export function validatePhaseEvidence(input = {}, { knownChecks = null, now = Date.now() } = {}) {
  const checkId = trim(input.checkId, 80);
  if (!checkId) return { ok: false, code: 'CHECK_ID_REQUIRED' };
  if (Array.isArray(knownChecks) && knownChecks.length && !knownChecks.includes(checkId)) {
    return { ok: false, code: 'UNKNOWN_CHECK', detail: checkId };
  }
  const evidenceHash = trim(input.evidenceHash, 64).toLowerCase();
  if (!HASH_RE.test(evidenceHash)) return { ok: false, code: 'EVIDENCE_HASH_REQUIRED' };
  const issuer = trim(input.issuer, 80);
  if (!issuer) return { ok: false, code: 'ISSUER_REQUIRED' };
  if (SELF_ISSUERS.has(issuer.toLowerCase())) return { ok: false, code: 'SELF_ATTESTATION_REFUSED' };
  const issuedAt = Number(input.issuedAt);
  if (!Number.isFinite(issuedAt)) return { ok: false, code: 'ISSUED_AT_REQUIRED' };
  if (issuedAt > now + 5 * 60 * 1000) return { ok: false, code: 'ISSUED_IN_FUTURE' };
  const expiresAt = Number(input.expiresAt);
  if (!Number.isFinite(expiresAt)) return { ok: false, code: 'EXPIRES_AT_REQUIRED' };
  if (expiresAt <= issuedAt) return { ok: false, code: 'EXPIRY_BEFORE_ISSUE' };
  if (expiresAt <= now) return { ok: false, code: 'ALREADY_EXPIRED' };
  return {
    ok: true,
    row: {
      checkId,
      evidenceHash,
      issuer,
      /* A label for the document, not a URL: a link is not evidence and would
         leak whatever the operator pasted into it. */
      title: trim(input.title, 120) || null,
      issuedAt: new Date(issuedAt).toISOString(),
      expiresAt: new Date(expiresAt).toISOString(),
      recordedAt: new Date(now).toISOString()
    }
  };
}

async function load() {
  if (Array.isArray(memory)) return memory;
  if (!store.configured()) { memory = []; return memory; }
  try {
    const stored = await store.get(PHASE_EVIDENCE_KEY);
    memory = Array.isArray(stored?.entries) ? stored.entries : [];
  } catch {
    memory = [];
  }
  return memory;
}

async function save(entries) {
  memory = entries.slice(-PHASE_EVIDENCE_MAX);
  if (!store.configured()) return false;
  try {
    await store.set(PHASE_EVIDENCE_KEY, { schema: PHASE_EVIDENCE_SCHEMA, entries: memory }, TTL_MS);
    return true;
  } catch {
    return false;
  }
}

/**
 * Record one attestation. Never throws; a refusal is a code, not an exception.
 *
 * @returns {Promise<{ok: boolean, code?: string, durable?: boolean, row?: object}>}
 */
export async function recordPhaseEvidence(input = {}, { knownChecks = null, now = Date.now() } = {}) {
  const checked = validatePhaseEvidence(input, { knownChecks, now });
  if (!checked.ok) return { ok: false, code: checked.code, detail: checked.detail || null };
  const entries = await load();
  /* One row per check: a newer document replaces the older one, so the probe
     never has to choose between two live attestations for the same control. */
  const next = entries.filter((e) => e.checkId !== checked.row.checkId).concat(checked.row);
  const durable = await save(next);
  return { ok: true, durable, row: checked.row };
}

/**
 * The evidence as the probe needs it: per check, valid or expired.
 * Expiry is decided at READ time against the caller's clock, so a stored row can
 * never keep a lapsed control looking attested.
 */
export async function readPhaseEvidence({ now = Date.now() } = {}) {
  const entries = await load();
  const byCheck = {};
  for (const entry of entries) {
    const expiresAt = Date.parse(entry.expiresAt);
    const valid = Number.isFinite(expiresAt) && expiresAt > now;
    const previous = byCheck[entry.checkId];
    if (previous && previous.status === 'valid' && !valid) continue;
    byCheck[entry.checkId] = {
      checkId: entry.checkId,
      status: valid ? 'valid' : 'expired',
      evidenceHash: entry.evidenceHash,
      issuer: entry.issuer,
      title: entry.title || null,
      issuedAt: entry.issuedAt,
      expiresAt: entry.expiresAt,
      ageMs: Math.max(0, now - Date.parse(entry.issuedAt))
    };
  }
  return {
    schema: PHASE_EVIDENCE_SCHEMA,
    durable: store.configured(),
    total: Object.keys(byCheck).length,
    valid: Object.values(byCheck).filter((e) => e.status === 'valid').length,
    expired: Object.values(byCheck).filter((e) => e.status === 'expired').length,
    byCheck
  };
}

/**
 * Overlay evidence onto a probe's checks.
 *
 * A check that is a third party's fact and HAS valid evidence becomes
 * `attested` — still not `proven`, and still not allowed to go live. A check
 * whose evidence has expired goes back to plain `third-party`, because the
 * document stopped being true.
 */
export function applyPhaseEvidence(checks = [], evidence = {}) {
  const byCheck = evidence?.byCheck && typeof evidence.byCheck === 'object' ? evidence.byCheck : {};
  return (Array.isArray(checks) ? checks : []).map((check) => {
    if (!check || check.thirdParty !== true) return check;
    const record = byCheck[check.id];
    if (!record || record.status !== 'valid') {
      return record && record.status === 'expired'
        ? { ...check, attested: false, evidenceExpiredAt: record.expiresAt }
        : check;
    }
    return {
      ...check,
      attested: true,
      evidenceAt: record.issuedAt,
      evidenceExpiresAt: record.expiresAt,
      evidenceHash: record.evidenceHash,
      evidenceIssuer: record.issuer
    };
  });
}
