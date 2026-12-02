#!/usr/bin/env node
/**
 * PHASE CLOSURE — who owes each piece of evidence, measured
 * ========================================================
 *
 * The board said `31 third-party` and meant it, but it never said why. Two rows
 * with nothing in common were filed identically: one waiting on an independent
 * security review (nobody here can produce it), and one whose entire obligation
 * was an append-only audit check and a backup/restore drill — work this process
 * can do, and now does.
 *
 * This probe tests the mechanism that makes the difference measurable:
 *
 *   · every required-evidence token on the board is CLASSIFIED (an unknown
 *     token is reported, never guessed as somebody else's);
 *   · a row leaves `third-party` only when EVERY token is owed by us and every
 *     measurement passed — a partially measured row stays closed and names the
 *     gap;
 *   · the measurement is work, not a constant: the audit measurement refuses a
 *     tampered rewrite, the drills touch storage;
 *   · and none of it raises authority: `launchAllowed/live/operational` stay
 *     false on the rows that moved.
 *
 * Run: node test/phase-closure-probe.mjs
 */
import { pathToFileURL } from 'node:url';

process.env.NODE_ENV = process.env.NODE_ENV || 'test';

const rows = [];
const t = (name, ok, detail) => rows.push([name, Boolean(ok), detail]);

const {
  EVIDENCE_OWNERSHIP, classifyEvidence, describeClosure, measureEvidence,
  evidenceOwnershipSummary, CLOSURE_COMMAND, EVIDENCE_OWNERSHIP_SCHEMA
} = await import('../server/ai/evidenceOwnership.js');
const { runLaterPhaseProbe } = await import('../server/intentLaterPhaseProbe.js');
const { proveSpecPhases } = await import('../server/intentPhaseChecks.js');
const { storeDurable } = await import('../server/store.js');

const storeDurableProbe = () => {
  try { return storeDurable() === true; } catch { return false; }
};

const board = await runLaterPhaseProbe();
const counts = board.reading?.counts || {};

/* ── 1. the classification is complete ──────────────────────────────────── */
const tokens = new Set();
for (const check of board.checks) for (const token of (check.missingEvidence || [])) tokens.add(token);
const declared = [...tokens];
const { ours, external, unknown } = classifyEvidence(declared);

t('every required-evidence token on the board is classified', unknown.length === 0, unknown);
t(`the board names ${declared.length} distinct evidence tokens`, declared.length >= 40, { count: declared.length });
t(`the classification splits them (${ours.length} ours / ${external.length} external)`,
  ours.length > 0 && external.length > 0 && ours.length + external.length === declared.length,
  { ours: ours.length, external: external.length });
t('a token we have not classified is reported, never assumed external',
  classifyEvidence(['not-a-real-token']).unknown[0] === 'not-a-real-token');
t('an unclassified token keeps a row closed even when the rest is ours',
  describeClosure(['backup-restore-drill', 'not-a-real-token']).closableByCode === false);

/* ── 2. the measurements are work ───────────────────────────────────────── */
const audit = await measureEvidence(['durable-immutable-audit']);
t('the audit measurement actually ran and passed',
  audit?.ok === true && audit.results[0].code === 'AUDIT_APPEND_ONLY_MEASURED',
  audit?.results);
t('the audit measurement carries a digest of the event it wrote',
  /^[0-9a-f]{64}$/.test(String(audit?.results[0]?.digest || '')));

const drills = await measureEvidence(['backup-restore-drill', 'rollback-drill']);
t('both drills ran in this process and passed',
  drills?.ok === true && drills.results.length === 2 && drills.measured.length === 2, drills?.results);
t('nothing measurable is claimed for a purely external list',
  (await measureEvidence(['independent-security-review'])) === null);

/* ── 3. a row moves only when the whole obligation is met ───────────────── */
const partial = describeClosure(['rollback-drill', 'reproducible-deployment', 'slo-measurement']);
t('a row with one measurable token and two unmeasured ones is NOT closable',
  partial.ours.length === 3 && partial.measurable.length === 1 && partial.closableByCode === false,
  { measurable: partial.measurable });

const specRow = await proveSpecPhases({ phases: [{
  phase: 28, id: 'audit-dr-ops', source: ['src/lib/intent-ai/phase28AuditDrOps.js'],
  tests: ['test/intent-ai/phase28-audit-dr-ops-probe.mjs'],
  requiredEvidence: ['durable-immutable-audit', 'backup-restore-drill']
}] });
t('the audit/DR row is proven by measurement, not by paperwork',
  specRow[0]?.ok === true && specRow[0].code === 'CODE_PRESENT'
  && specRow[0].evidenceMeasured?.length === 2, specRow[0]);

const specExternal = await proveSpecPhases({ phases: [{
  phase: 19, id: 'security-privacy-compliance', source: ['src/lib/intent-ai/securityCompliance.js'],
  tests: ['test/intent-ai/phase19-security-compliance-probe.mjs'],
  requiredEvidence: ['threat-review', 'independent-security-review']
}] });
t('a row that needs a reviewer stays third-party with a closure that names the gap',
  specExternal[0]?.thirdParty === true && specExternal[0].code === 'EVIDENCE_REQUIRED'
  && specExternal[0].closure?.external.includes('independent-security-review')
  && specExternal[0].closure.closableByCode === false, specExternal[0]?.closure);

const leaky = await proveSpecPhases({ phases: [{
  phase: 99, id: 'half-measured', source: ['src/lib/intent-ai/phase28AuditDrOps.js'],
  tests: ['test/intent-ai/phase28-audit-dr-ops-probe.mjs'],
  requiredEvidence: ['backup-restore-drill', 'slo-measurement']
}] });
t('a half-measured row keeps `third-party` and does not ride the drill to proven',
  leaky[0]?.ok === false && leaky[0].thirdParty === true, leaky[0]);

/* ── 3b. the SBOM we can build, and the signature we cannot ─────────────── */
const sbom = await measureEvidence(['sbom-generated']);
t('the SBOM is generated from the lockfile and reports its component count',
  sbom?.ok === true && sbom.results[0].code === 'SBOM_GENERATED'
  && /^[0-9a-f]{64}$/.test(String(sbom.results[0].digest || ''))
  && /\d+ components/.test(String(sbom.results[0].detail || '')), sbom?.results);

const sbomRow = board.missing.find((row) => row.id === 'dependency-sbom');
t('the SBOM row still needs a third party, and says which half is done',
  sbomRow?.thirdParty === true
  && sbomRow.closure?.ours.includes('sbom-generated')
  && sbomRow.closure?.external.includes('sbom-attestation')
  && sbomRow.closure.closableByCode === false, sbomRow?.closure);
t('that row now carries the generated SBOM as its digest, not the lockfile hash',
  /self-SBOM: \d+ components/.test(String(sbomRow?.detail || '')), sbomRow?.detail);

/* A durable round trip is measured, and refuses when there is no durable store
   — the in-memory fallback is exactly what a restart destroys. */
const restart = await measureEvidence(['restart-recovery']);
if (storeDurableProbe()) {
  t('restart-recovery round-trips through the durable store',
    restart?.ok === true && restart.results[0].code === 'DURABLE_ROUND_TRIP', restart?.results);
} else {
  t('restart-recovery refuses without a durable store instead of passing on memory',
    restart?.ok === false && restart.results[0].code === 'NO_DURABLE_STORE', restart?.results);
}

/* ── 4. the reading, and the authority that does not move ───────────────── */
t('every third-party row publishes what would close it',
  board.missing.filter((r) => r.thirdParty === true).every((r) => Array.isArray(r.closure?.ours)
    && Array.isArray(r.closure?.external) && typeof r.closure.command === 'string'),
  board.missing.filter((r) => r.thirdParty === true && !r.closure).map((r) => r.id));

t(`the board still reads ${counts.thirdParty} third-party of ${counts.total}`,
  Number(String(counts.thirdParty).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    + Number(String(counts.proven).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    + Number(String(counts.blocked).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
  === Number(String(counts.total).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))),
  counts);
t('no moved row grants authority',
  specRow[0]?.launchAllowed === false && specRow[0]?.live === false && specRow[0]?.operational === false);
t('the closure command is the one the operator script takes',
  CLOSURE_COMMAND.includes('scripts/record-phase-evidence.mjs') && CLOSURE_COMMAND.includes('--hash'));
t('the closure command survives a sanitiser (no angle brackets)',
  !/[<>]/.test(CLOSURE_COMMAND) && CLOSURE_COMMAND.includes('CHECK_ID') && CLOSURE_COMMAND.includes('SHA256_HEX'),
  CLOSURE_COMMAND);
t('the ownership summary declares its schema and counts every token',
  (() => {
    const summary = evidenceOwnershipSummary(Object.keys(EVIDENCE_OWNERSHIP));
    return summary.schema === EVIDENCE_OWNERSHIP_SCHEMA && summary.unknown === 0
      && summary.tokens === Object.keys(EVIDENCE_OWNERSHIP).length;
  })());

/* ── report ─────────────────────────────────────────────────────────────── */
const failed = rows.filter(([, ok]) => !ok);
for (const [name, ok] of rows) console.log(`${ok ? '  ✓' : '  ✗'} ${name}`);
console.log(`\nphase closure probe: ${rows.length - failed.length}/${rows.length} passed`);
if (failed.length) {
  for (const [name, , detail] of failed) console.error(`  ✗ ${name}`, detail ?? '');
  if (import.meta.url === pathToFileURL(process.argv[1] || '').href) process.exit(1);
  throw new Error(`phase-closure-probe: ${failed.length} check(s) failed`);
}
export default rows;
