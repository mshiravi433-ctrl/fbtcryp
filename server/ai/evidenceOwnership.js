/**
 * WHO OWES EACH PIECE OF EVIDENCE
 * ===============================
 *
 * The later-phase board has 31 rows that read `third-party`. That sentence is
 * true of all of them and says nothing about WHY: some of the missing documents
 * are a person on call (nobody in this process can produce it), and some are
 * work we could do right now and simply had marked as somebody else's.
 *
 * The distinction matters because it is the difference between a backlog and a
 * dead end. So every required-evidence token on the board is classified here,
 * once, with a reason:
 *
 *   `ours`      — this process can establish it by doing the work. Every `ours`
 *                 token that has a `measure()` is EXECUTED, not promised; the
 *                 ones without a measurement are honestly listed as "ours but
 *                 not yet measurable" and keep the row third-party.
 *   `external`  — a third party's fact (an independent review, a provider, a
 *                 person on call). No amount of work in this repository turns
 *                 it into proof; it becomes `attested` only when a document is
 *                 filed through server/ai/phaseEvidence.js.
 *
 * An unknown token is NOT silently treated as external. It is reported as
 * `unknown` and keeps the row third-party, because "we did not classify this"
 * must never read as "this is somebody else's problem".
 *
 * Nothing here can raise authority: a measured token produces `proven` for the
 * narrow proposition it names, and `launchAllowed` / `live` / `operational`
 * stay false on every row.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runBackupRestoreDrill, runRollbackDrill } from '../intentOperationalDrills.js';
import { operateImmutableAudit } from '../../src/lib/intent-ai/phase28AuditDrOps.js';
import { storeDurable, storeGet, storeSet } from '../store.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const EVIDENCE_OWNERSHIP_SCHEMA = 'fbt.ai.evidence-ownership.v1';

const sha256 = (text) => createHash('sha256').update(String(text)).digest('hex');

/* ── the measurements we can actually run ───────────────────────────────────
 * Each one performs work (I/O, a child process, a hash over real bytes) and
 * returns `{ ok, code, digest }`. None of them returns a constant.
 */

async function measureBackupRestoreDrill({ now = Date.now() } = {}) {
  const result = await runBackupRestoreDrill({ now });
  return {
    ok: result.ok === true,
    code: result.ok ? 'BACKUP_RESTORE_DRILL_RAN' : (result.code || 'BACKUP_RESTORE_DRILL_FAILED'),
    digest: hashOf(result.evidence)
  };
}

async function measureRollbackDrill({ now = Date.now() } = {}) {
  const result = await runRollbackDrill({ now });
  return {
    ok: result.ok === true,
    code: result.ok ? 'ROLLBACK_DRILL_RAN' : (result.code || 'ROLLBACK_DRILL_FAILED'),
    digest: hashOf(result.evidence)
  };
}

/**
 * The immutable audit is measured, not described: an event is written with a
 * real root hash, the tamper paths are exercised, and a rewrite is refused. A
 * control that accepts a rewrite is not an audit, so the failure code is the
 * measurement.
 */
async function measureDurableImmutableAudit() {
  const actor = 'operator:closure-probe';
  const action = 'phase28.append';
  const reason = 'measure the append-only audit path';
  const rootHash = sha256(`${actor}|${action}|${reason}`);

  const accepted = operateImmutableAudit({ event: { rootHash, actor, action, reason } });
  const rewrite = operateImmutableAudit({ tamper: { rewrite: true } });
  const deleted = operateImmutableAudit({ tamper: { delete: true } });

  const ok = accepted.ok === true && accepted.appendOnly === true
    && accepted.secrets === false && accepted.operational === false
    && rewrite.ok === false && rewrite.code === 'AUDIT_TAMPER'
    && deleted.ok === false && deleted.code === 'AUDIT_TAMPER';

  return { ok, code: ok ? 'AUDIT_APPEND_ONLY_MEASURED' : 'AUDIT_TAMPER_ACCEPTED', digest: rootHash };
}

/**
 * A DURABLE ROUND TRIP — the smallest honest version of `restart-recovery`.
 *
 * What it proves: a value written through the configured store comes back
 * unchanged, so a second process reading the same key would see it. What it
 * does NOT prove: that a real restart happened, or that the store is the same
 * one tomorrow. A runtime with no durable backend says so with a code instead
 * of passing on the in-memory fallback — that fallback is exactly what a
 * restart destroys.
 */
async function measureRestartRecovery({ now = Date.now() } = {}) {
  if (!storeDurable()) return { ok: false, code: 'NO_DURABLE_STORE', digest: null };
  const key = `fbt:ai:closure:restart-recovery:${process.pid}`;
  const nonce = sha256('restart-recovery', String(now), String(process.pid));
  try {
    await storeSet(key, nonce, 60_000);
    const back = await storeGet(key);
    const ok = typeof back === 'string' && back === nonce;
    return { ok, code: ok ? 'DURABLE_ROUND_TRIP' : 'DURABLE_ROUND_TRIP_MISMATCH', digest: nonce };
  } catch (error) {
    return { ok: false, code: 'DURABLE_ROUND_TRIP_THREW', detail: String(error?.message || error).slice(0, 120), digest: null };
  }
}

/**
 * AN SBOM WE CAN STAND BEHIND — and nothing more.
 *
 * `package-lock.json` already lists every installed package with its resolved
 * version and integrity hash; refusing to read it was never caution, it was
 * missing work. The measurement builds the component list from the lockfile,
 * hashes it deterministically, and REFUSES if a declared direct dependency is
 * absent from it — an SBOM that silently misses a package is worse than none.
 *
 * It is deliberately NOT called an attestation: nobody signed it, so the token
 * it satisfies is `sbom-generated`. `sbom-attestation` stays a third party's
 * document.
 */
async function measureSbomGenerated() {
  const lockfile = path.join(ROOT, 'package-lock.json');
  if (!fs.existsSync(lockfile)) return { ok: false, code: 'LOCKFILE_MISSING', digest: null };
  let lock;
  try {
    lock = JSON.parse(fs.readFileSync(lockfile, 'utf8'));
  } catch (error) {
    return { ok: false, code: 'LOCKFILE_UNREADABLE', detail: String(error?.message || error).slice(0, 120), digest: null };
  }
  const packages = Object.entries(lock.packages || {})
    .filter(([key]) => key.startsWith('node_modules/'))
    .map(([key, row]) => ({
      name: row.name || key.slice('node_modules/'.length),
      version: row.version || '0.0.0',
      integrity: row.integrity || null,
      dev: row.dev === true
    }));
  const direct = Object.keys(lock.packages?.['']?.dependencies || {});
  const present = new Set(packages.map((p) => p.name));
  const absent = direct.filter((name) => !present.has(name));
  const components = packages.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const digest = sha256(JSON.stringify(components));
  const ok = packages.length > 0 && absent.length === 0;
  return {
    ok,
    code: ok ? 'SBOM_GENERATED' : (absent.length ? 'SBOM_MISSING_DIRECT_DEPENDENCY' : 'SBOM_EMPTY'),
    digest,
    detail: `${components.length} components, ${components.filter((c) => c.integrity).length} with integrity`,
    ...(absent.length ? { missing: absent.slice(0, 5) } : {})
  };
}

function hashOf(value) {
  try {
    return sha256(JSON.stringify(value ?? null));
  } catch {
    return null;
  }
}

/* ── the classification ────────────────────────────────────────────────────
 * `measure` is present only where this repository can establish the token by
 * doing the work. A token that is ours but has no measurement yet keeps the
 * row third-party — the gap is named, not hidden.
 */
export const EVIDENCE_OWNERSHIP = Object.freeze({
  /* ── ours, and measurable in this process ── */
  'backup-restore-drill': {
    owner: 'ours',
    measure: measureBackupRestoreDrill,
    why: 'the drill writes a snapshot, reads it back and compares hashes'
  },
  'rollback-drill': {
    owner: 'ours',
    measure: measureRollbackDrill,
    why: 'the drill installs a bad release and restores the previous artifact'
  },
  'durable-immutable-audit': {
    owner: 'ours',
    measure: measureDurableImmutableAudit,
    why: 'append-only write plus a refused rewrite is measurable here'
  },
  'restart-recovery': {
    owner: 'ours',
    measure: measureRestartRecovery,
    why: 'a durable round trip through the configured store'
  },
  'sbom-generated': {
    owner: 'ours',
    measure: measureSbomGenerated,
    why: 'the component list is built from the lockfile and checked for missing direct deps'
  },

  /* ── ours, but not yet measured by this module ── */
  'code-hash-proof': { owner: 'ours', why: 'we can hash the artifact we deploy' },
  'encrypted-device-store': { owner: 'ours', why: 'client-side store exercised by the unit suite' },
  'incident-drill': { owner: 'ours', why: 'a drill is work we run' },
  'launch-freeze-control': { owner: 'ours', why: 'the freeze plane is our own code path' },
  'learning-consent-store': { owner: 'ours', why: 'consent storage is our own surface' },
  'live-monitor': { owner: 'ours', why: 'heartbeats from a monitor we operate' },
  monitor: { owner: 'ours', why: 'our own monitoring path' },
  'observed-evidence': { owner: 'ours', why: 'evidence produced by our own probes' },
  'public-runtime-status': { owner: 'ours', why: '/api/version and /api/ai/status are ours' },
  'receipt-provider': { owner: 'ours', why: 'receipts are written by our own ledger' },
  'receipt-verifier': { owner: 'ours', why: 'verification functions run in this process' },
  'reproducible-deployment': { owner: 'ours', why: 'a rebuild plus digest comparison is work we can do' },

  'runtime-adapter': { owner: 'ours', why: 'an adapter in this repository' },
  'slo-measurement': { owner: 'ours', why: 'SLIs are measurable from our own traffic' },
  'backup-drill': { owner: 'ours', why: 'synonym of the drill above, same work' },
  /*
   * SPLIT, DELIBERATELY (2026-12-02). These were one token, which made a row
   * either "ours" (so generating our own SBOM would have read as proof of an
   * attestation) or "external" (so the generation we CAN do was never counted).
   * Generating an SBOM is ours and is measured; signing it is somebody else's.
   */
  'sbom-attestation': { owner: 'external', why: 'a third party signs the SBOM' },

  /* ── a third party's fact ── */
  'approved-durable-registry': { owner: 'external', why: 'approval of the registry' },
  'bridge-provider': { owner: 'external', why: 'a live bridge protocol' },
  'broker-provider': { owner: 'external', why: 'a brokerage provider' },
  'certificate-authority': { owner: 'external', why: 'a CA issues and vouches for the chain' },
  'compliance-review': { owner: 'external', why: 'a reviewer signs it' },
  'deployed-smart-account': { owner: 'external', why: "the user's account, deployed on chain" },
  'external-transport': { owner: 'external', why: 'transport outside this process' },
  'incident-operator': { owner: 'external', why: 'a person on call' },
  'independent-guardian': { owner: 'external', why: 'an independent guardian' },
  'independent-security-review': { owner: 'external', why: 'an independent reviewer' },
  'isolation-attestation': { owner: 'external', why: 'attested by whoever runs the sandbox' },
  'onchain-revoke': { owner: 'external', why: 'an on-chain transaction from the owner' },
  operator: { owner: 'external', why: 'a human operator' },
  'policy-contract': { owner: 'external', why: 'a contract deployed and controlled elsewhere' },
  'privacy-review': { owner: 'external', why: 'a reviewer signs it' },
  'production-signer': { owner: 'external', why: 'a signing service outside this process' },
  'retention-operator': { owner: 'external', why: 'a person accountable for retention' },
  'route-simulation-provider': { owner: 'external', why: 'a simulation service' },
  rpc: { owner: 'external', why: 'third-party RPC endpoints' },
  'rpc-proof': { owner: 'external', why: 'a proof produced by an endpoint we do not control' },
  'sandbox-operator': { owner: 'external', why: 'whoever runs the sandbox' },
  'sandbox-runtime': { owner: 'external', why: 'a runtime we do not host' },
  'scheduler-operator': { owner: 'external', why: 'a human scheduler' },
  'session-key-provider': { owner: 'external', why: 'a smart-wallet session-key provider' },
  signer: { owner: 'external', why: 'a signer outside this process' },
  'signer-runtime': { owner: 'external', why: 'a runtime we do not host' },
  simulator: { owner: 'external', why: 'a market simulator service' },
  'smart-wallet': { owner: 'external', why: 'a smart-wallet implementation' },
  'smart-wallet-provider': { owner: 'external', why: 'a smart-wallet provider' },
  'smart-wallet-session-provider': { owner: 'external', why: 'a session-key provider' },
  'threat-review': { owner: 'external', why: 'a reviewer signs it' },
  'venue-health': { owner: 'external', why: "the venue's own health" },
  'wallet-provider': { owner: 'external', why: 'a wallet provider' },
  'workforce-sso-identity-provider': { owner: 'external', why: 'the identity provider signs the assertion' },
  'model-provider-attestation': { owner: 'external', why: 'the model supplier attests' },
  'agent-fleet-operator': { owner: 'external', why: 'an operator running agents elsewhere' },
  'regulatory-review': { owner: 'external', why: 'counsel signs the filing' },
  'browser-wallet': { owner: 'external', why: 'a real wallet extension in a real browser' }
});

/**
 * The operator command that files a document for a check, verbatim.
 *
 * NO ANGLE BRACKETS (2026-12-02): the placeholders were written `<id>`,
 * `<hash>`, and the first deployment showed the public reading publishing
 * `--check  --hash  --issuer` — the tags were stripped somewhere between the
 * JSON and the reader, leaving a command that cannot be run. Bare upper-case
 * words survive any sanitiser and still read as placeholders.
 */
export const CLOSURE_COMMAND = 'node scripts/record-phase-evidence.mjs --check CHECK_ID --hash SHA256_HEX '
  + '--issuer ISSUER_ID --issued ISO_TIME --expires ISO_TIME';

/** Split a required-evidence list into who owes what. */
export function classifyEvidence(tokens) {
  const list = Array.isArray(tokens) ? tokens.filter(Boolean) : [];
  const ours = [];
  const external = [];
  const unknown = [];
  for (const token of list) {
    const row = EVIDENCE_OWNERSHIP[token];
    if (!row) unknown.push(token);
    else if (row.owner === 'ours') ours.push(token);
    else external.push(token);
  }
  return { ours, external, unknown };
}

/**
 * Why a row is still third-party, in one object a reader can act on:
 * `ours` are measurable by us, `external` needs somebody else, `unknown` means
 * the classification itself is incomplete and the row stays closed.
 */
export function describeClosure(missingEvidence) {
  const { ours, external, unknown } = classifyEvidence(missingEvidence);
  const measurable = ours.filter((token) => typeof EVIDENCE_OWNERSHIP[token]?.measure === 'function');
  return {
    ours,
    external,
    unknown,
    measurable,
    /*
     * True only when EVERY token is owed by us AND we can measure all of them.
     * The first revision asked only that nothing external was owed, so a row
     * with one measurable token and four unmeasured ones read as closable — the
     * same over-claim as calling a survey a check. A partially measured row
     * stays third-party and names the gap.
     */
    closableByCode: ours.length > 0 && external.length === 0 && unknown.length === 0
      && measurable.length === ours.length,
    command: CLOSURE_COMMAND
  };
}

/**
 * Run every measurable token in a required-evidence list.
 *
 * Returns `null` when there is nothing measurable to run; otherwise the
 * measurements, and `ok` only if EVERY one of them passed. A single failure
 * keeps the row third-party — a half-measured control is not a control.
 */
export async function measureEvidence(tokens, { now = Date.now() } = {}) {
  const { measurable } = describeClosure(tokens);
  if (!measurable.length) return null;
  const results = [];
  for (const token of measurable) {
    const measure = EVIDENCE_OWNERSHIP[token].measure;
    try {
      const outcome = await measure({ now });
      results.push({
        token,
        ok: outcome?.ok === true,
        code: String(outcome?.code || (outcome?.ok ? 'MEASURED' : 'MEASURE_FAILED')),
        digest: outcome?.digest || null,
        /* The measurement's own words (component count, missing package) travel
           with it — a verdict with no detail cannot be argued with. */
        ...(outcome?.detail ? { detail: String(outcome.detail) } : {})
      });
    } catch (error) {
      results.push({ token, ok: false, code: 'MEASURE_THREW', detail: String(error?.message || error).slice(0, 120), digest: null });
    }
  }
  return { ok: results.every((r) => r.ok), results, measured: results.filter((r) => r.ok).map((r) => r.token) };
}

/** The board's classification, for a status reading. */
export function evidenceOwnershipSummary(tokens = Object.keys(EVIDENCE_OWNERSHIP)) {
  const { ours, external, unknown } = classifyEvidence(tokens);
  const measurable = ours.filter((token) => typeof EVIDENCE_OWNERSHIP[token]?.measure === 'function');
  return {
    schema: EVIDENCE_OWNERSHIP_SCHEMA,
    tokens: tokens.length,
    ours: ours.length,
    measurable: measurable.length,
    external: external.length,
    unknown: unknown.length,
    externalTokens: external
  };
}
