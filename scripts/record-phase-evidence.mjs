#!/usr/bin/env node
/**
 * FILE ONE THIRD-PARTY ATTESTATION — the only way a `third-party` check moves.
 *
 * The probe says ten of its checks are other people's facts: an incident
 * commander on call, a secret manager in production, a failover region, an SBOM
 * for the built image, a sustainment owner, a workforce SSO, and four more. No
 * amount of reading our own code proves them, so the operator who HAS the
 * document is the only one who can change the answer — and until now there was
 * nowhere to put it (see server/ai/phaseEvidence.js).
 *
 * Usage:
 *   node scripts/record-phase-evidence.mjs \
 *     --check incident-command \
 *     --hash <sha256 of the document, 64 hex> \
 *     --issuer acme-audit \
 *     --issued 2026-11-01 --expires 2027-05-01 \
 *     --title "on-call rotation policy v4"
 *
 *   node scripts/record-phase-evidence.mjs --list
 *
 * Requires the durable store (BLOB_READ_WRITE_TOKEN or Upstash) to be useful on
 * a serverless deployment: without it the row lives in this process only, and
 * the script says so instead of printing a green tick.
 *
 * What this never does: mark a check `proven`, raise `launchAllowed`, or accept
 * `--issuer self`. Evidence is a document we hold, not a control we tested.
 */
import { applyPhaseEvidence, readPhaseEvidence, recordPhaseEvidence, VALIDATION_CODES } from '../server/ai/phaseEvidence.js';
import { runLaterPhaseProbe } from '../server/intentLaterPhaseProbe.js';
import { describeClosure } from '../server/ai/evidenceOwnership.js';

const args = process.argv.slice(2);
const flag = (name, fallback = null) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const date = (name) => {
  const raw = flag(name);
  if (!raw) return null;
  const ms = /^\d+$/.test(raw) ? Number(raw) : Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
};

const probe = await runLaterPhaseProbe({ locale: 'en' });
const thirdPartyIds = probe.checks.filter((c) => c.thirdParty === true).map((c) => c.id);

if (args.includes('--list') || args.length === 0) {
  console.log('checks only a third party can move (the rest are ours):');
  let owedByOthers = 0;
  let owedByUs = 0;
  for (const id of thirdPartyIds) {
    const row = probe.reading.thirdParty.find((r) => r.id === id);
    /* WHO OWES IT — printed, not implied. A row we could measure ourselves is a
       backlog item; a row that needs a reviewer is somebody else's document, and
       the two must not look the same in a list an operator acts on. */
    const check = probe.checks.find((c) => c.id === id);
    /* The probe's own rows carry a required-evidence list but no closure object;
       derive it here so every third-party row says who owes it. */
    const closure = check?.closure || describeClosure(check?.missingEvidence || []);
    const external = closure?.external?.length || 0;
    const unmeasured = closure ? closure.ours.length - closure.measurable.length : 0;
    let note = row ? 'awaiting document' : 'document on file / attested';
    if (external) {
      owedByOthers += 1;
      note += `  · third party: ${closure.external.slice(0, 2).join(', ')}${external > 2 ? ` +${external - 2}` : ''}`;
    } else if (unmeasured) {
      owedByUs += 1;
      note += `  · ours, not measured yet: ${closure.ours.slice(0, 2).join(', ')}`;
    } else {
      owedByOthers += 1;
    }
    console.log(`  ${id.padEnd(28)} ${note}`);
  }
  console.log(`\n  ${owedByOthers} need somebody else's document · ${owedByUs} are ours but not measured yet`);
  const evidence = await readPhaseEvidence();
  console.log(`\nevidence store: durable=${evidence.durable} total=${evidence.total} valid=${evidence.valid} expired=${evidence.expired}`);
  if (!evidence.durable) console.log('  (no durable backend configured — a recorded row will not survive this process)');
  process.exit(0);
}

const record = await recordPhaseEvidence({
  checkId: flag('check'),
  evidenceHash: flag('hash'),
  issuer: flag('issuer'),
  title: flag('title'),
  issuedAt: date('issued'),
  expiresAt: date('expires')
}, { knownChecks: thirdPartyIds });

if (!record.ok) {
  console.error(`refused: ${record.code}${record.detail ? ` (${record.detail})` : ''}`);
  if (VALIDATION_CODES.includes(record.code)) {
    console.error('  the record must name a check the probe knows, a 64-hex document hash,');
    console.error('  a non-self issuer, an issue date not in the future, and a future expiry.');
  }
  process.exit(1);
}

const evidence = await readPhaseEvidence();
const attested = applyPhaseEvidence(probe.checks, evidence);
const after = attested.filter((c) => c.attested === true).map((c) => c.id);
console.log(`recorded ${record.row.checkId} (issuer ${record.row.issuer}, expires ${record.row.expiresAt})`);
console.log(`durable: ${record.durable}`);
console.log(`attested by the probe now: ${after.length ? after.join(', ') : '—'}`);
console.log('this is a document we hold, not a control we proved: launchAllowed stays false.');
if (!record.durable) {
  console.error('\nWARNING: stored in this process only. Configure the durable store, or the probe will not see it.');
  process.exitCode = 2;
}
