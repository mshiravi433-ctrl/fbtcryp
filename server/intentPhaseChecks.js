/**
 * PHASES 10–30 — the block the later-phase probe never looked at
 * ===============================================================
 *
 * `runLaterPhaseProbe` checks bands 1–9, 31–40, 41–50 and 51–100. Between 10 and
 * 30 it checked nothing — and said nothing about that, so a reader of the band
 * table could only conclude those twenty-one phases were covered. They are
 * registered in `server/intentSpecPhases.js` with a module, a probe and, for
 * every one of them, a list of evidence only a third party can supply.
 *
 * This module turns that declared spec into checks that are measured, not
 * restated:
 *
 *   · the phase's source module EXISTS and can be imported;
 *   · it exports at least one callable entry point (a module of constants is a
 *     description, not a control);
 *   · every `*_SCHEMA` it exports is namespaced (`fbt.…`) — an unnamespaced
 *     schema is a payload nobody can route or version;
 *   · every probe file the spec declares EXISTS (a phase with no probe is a
 *     phase nothing tests);
 *   · and then the honest part: every phase here declares `requiredEvidence`
 *     — an independent security review, a smart-wallet provider, a deployment
 *     signing key. None of those are facts about our own code, so a phase whose
 *     code is present is `third-party`, NOT `proven`. Only a filed document
 *     (server/ai/phaseEvidence.js) moves it to `attested`, and never past that.
 *
 * Nothing here is a claim about correctness: `CODE_PRESENT` means the code is
 * there and callable, and the reading says so in those words.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { SPEC_PHASES } from './intentSpecPhases.js';
import { applyPhaseEvidence } from './ai/phaseEvidence.js';
import { describeClosure, measureEvidence } from './ai/evidenceOwnership.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = new Map();

/**
 * IS THIS RUNTIME THE REPO, OR A PACKAGED SLICE OF IT?
 *
 * On Vercel the lambda ships only what the bundler traced: `test/` is never
 * there, and a module reached only through a computed `import()` is not traced
 * either. The first deployment of these checks read every such absence as
 * `MODULE_MISSING` / `PROBE_MISSING` — i.e. as OUR break — when the fact was
 * "this machine does not have the file", which is `unverifiable`, not `broken`.
 * A reading that calls a packaging artefact a failure is the same class of lie
 * as one that calls a missing check a success.
 */
export function runtimeHasRepoTree() {
  return fs.existsSync(path.join(ROOT, 'test')) && fs.existsSync(path.join(ROOT, 'package.json'));
}

function resolveInside(file) {
  const abs = path.resolve(ROOT, file);
  /* The spec is ours, but a path that escapes the repo is still not something
     to `import()`. */
  return abs.startsWith(ROOT) ? abs : null;
}

async function inspect(file) {
  if (CACHE.has(file)) return CACHE.get(file);
  const abs = resolveInside(file);
  const info = { file, exists: false, functions: 0, schemas: 0, badSchemas: [], error: null };
  if (abs && fs.existsSync(abs)) {
    info.exists = true;
    try {
      const mod = await import(abs);
      for (const [name, value] of Object.entries(mod)) {
        if (typeof value === 'function') info.functions += 1;
        if (/SCHEMA$/.test(name)) {
          info.schemas += 1;
          if (!String(value).startsWith('fbt.')) info.badSchemas.push(`${name}=${String(value).slice(0, 24)}`);
        }
      }
    } catch (error) {
      info.error = String(error?.message || error).slice(0, 120);
    }
  }
  CACHE.set(file, info);
  return info;
}

/**
 * The cheap half of `inspect`: the file is there and it exports something.
 * Deliberately not called "present and working" — a file that exports symbols
 * has not been executed, and the label says `CODE_ON_DISK`.
 */
function inspectStatic(file) {
  if (CACHE.has(`static:${file}`)) return CACHE.get(`static:${file}`);
  const abs = resolveInside(file);
  const info = { file, exists: false, exportLines: 0, error: null };
  if (abs && fs.existsSync(abs)) {
    info.exists = true;
    try {
      const text = fs.readFileSync(abs, 'utf8');
      info.exportLines = text.split('\n').filter((line) => /^export\s/.test(line)).length;
    } catch (error) {
      info.error = String(error?.message || error).slice(0, 120);
    }
  }
  CACHE.set(`static:${file}`, info);
  return info;
}

export function __resetPhaseSpecCacheForTests() {
  CACHE.clear();
}

/**
 * The checks for a band of the spec.
 *
 * @param {object} args
 * @param {number} [args.from]      first phase number (inclusive)
 * @param {number} [args.to]        last phase number (inclusive)
 * @param {Array}  [args.phases]    an explicit spec slice (tests)
 * @param {object} [args.evidence]  readPhaseEvidence() output, to attest
 * @param {number} [args.now]
 * @param {boolean} [args.requireEvidence] false only for tests that want to see
 *        what the code-side check alone says
 */
const catalogue = { runtimeHasRepoTree };

export async function proveSpecPhases({
  from = 10, to = 30, phases = null, evidence = null, now = Date.now(), requireEvidence = true,
  excludeIds = []
} = {}) {
  const excluded = new Set(Array.isArray(excludeIds) ? excludeIds : []);
  const rows = (Array.isArray(phases) ? phases : SPEC_PHASES)
    .filter((p) => p && Number.isFinite(Number(p.phase)))
    .filter((p) => (Array.isArray(phases) ? true : Number(p.phase) >= from && Number(p.phase) <= to))
    .filter((p) => !excluded.has(String(p.id)));

  const checks = [];
  for (const phase of rows) {
    const sources = Array.isArray(phase.source) ? phase.source : [];
    const tests = Array.isArray(phase.tests) ? phase.tests : [];
    const requiredEvidence = Array.isArray(phase.requiredEvidence) ? phase.requiredEvidence : [];
    const base = {
      id: String(phase.id),
      /* One band for the whole block: these are read together, and 21 bands
         of one check each would scatter the same sentence. */
      band: '10-30',
      phase: Number(phase.phase),
      operational: false,
      live: false,
      launchAllowed: false
    };

    const problems = [];
    const repoTree = catalogue.runtimeHasRepoTree();
    if (!sources.length) problems.push({ code: 'NO_MODULE', detail: null });
    const primary = sources.length ? await inspect(sources[0]) : null;
    if (primary) {
      if (!primary.exists && !repoTree) problems.push({ code: 'NOT_SHIPPED', detail: primary.file, unverifiable: true });
      else if (!primary.exists) problems.push({ code: 'MODULE_MISSING', detail: primary.file });
      else if (primary.error) problems.push({ code: 'IMPORT_FAILED', detail: primary.error });
      else {
        if (primary.functions === 0) problems.push({ code: 'NO_ENTRY_POINT', detail: primary.file });
        if (primary.badSchemas.length) problems.push({ code: 'SCHEMA_NOT_NAMESPACED', detail: primary.badSchemas.join(', ') });
      }
    }
    const missingProbes = tests.filter((file) => {
      const abs = resolveInside(file);
      return !abs || !fs.existsSync(abs);
    });
    if (missingProbes.length) {
      problems.push(repoTree
        ? { code: 'PROBE_MISSING', detail: missingProbes.join(', ') }
        : { code: 'NOT_SHIPPED', detail: missingProbes.join(', '), unverifiable: true });
    }

    const detail = primary && primary.exists && !primary.error
      ? {
        functions: primary.functions,
        schemas: primary.schemas,
        verified: 'imported',
        evidenceRequired: requiredEvidence.length
      }
      : { evidenceRequired: requiredEvidence.length, verified: 'imported' };

    if (problems.length) {
      /* An unverifiable check is not a blocker; it is an absence of this
         runtime's ability to look. The reading counts it separately. */
      const unverifiable = problems.every((p) => p.unverifiable === true);
      checks.push({
        ...base, ok: false, code: problems[0].code, detail: problems[0].detail, problems, digest: detail,
        ...(unverifiable ? { unverifiable: true } : {})
      });
      continue;
    }
    if (requireEvidence && requiredEvidence.length) {
      /*
       * BEFORE CALLING IT SOMEBODY ELSE'S FACT, ASK WHO OWES IT (2026-12-02).
       *
       * Every row here used to be filed as `third-party` the moment it named a
       * piece of evidence, so a phase whose whole obligation was a drill we can
       * run in this process sat in the same bucket as one waiting on an
       * independent security review. `evidenceOwnership.js` splits the list: the
       * tokens outside this repository stay ours to prove, and the ones we can
       * measure are RUN, now. A row leaves `third-party` only when nothing
       * external is owed and every measurement passed — a half-measured control
       * is not a control, and an unclassified token keeps the row closed.
       */
      const closure = describeClosure(requiredEvidence);
      const measured = closure.closableByCode ? await measureEvidence(requiredEvidence, { now }) : null;
      if (measured && measured.ok) {
        checks.push({
          ...base,
          ok: true,
          code: 'CODE_PRESENT',
          detail: `measured here: ${measured.measured.join(', ')}`,
          evidenceMeasured: measured.results,
          digest: detail
        });
        continue;
      }
      checks.push({
        ...base,
        ok: false,
        thirdParty: true,
        code: 'EVIDENCE_REQUIRED',
        detail: requiredEvidence.slice(0, 4).join(', '),
        missingEvidence: requiredEvidence,
        closure: closure.closableByCode
          /* Closable in principle, but the measurement did not pass: say which. */
          ? { ...closure, failedMeasurement: measured?.results?.filter((r) => !r.ok) || [] }
          : closure,
        digest: detail
      });
      continue;
    }
    checks.push({ ...base, ok: true, code: 'CODE_PRESENT', digest: detail });
  }

  /* A filed document turns `third-party` into `attested` — never into `proven`,
     and never into authority. */
  return applyPhaseEvidence(checks, evidence || {});
}

/** How many phases of the spec this module is responsible for judging. */
export function specPhaseBand(from = 10, to = 30) {
  return SPEC_PHASES
    .filter((p) => Number(p.phase) >= from && Number(p.phase) <= to)
    .map((p) => ({ id: p.id, phase: Number(p.phase) }));
}

/**
 * THE REST OF THE BOARD, SURVEYED — not judged, and not counted as judged.
 *
 * Importing 180 modules to judge them properly costs ~600 ms and executes their
 * top-level work, which belongs on a cron, not on a request. So the phases
 * outside the deeply-checked band get a survey instead: the file is on disk, it
 * exports something, and the probe the spec declares exists.
 *
 * A survey is NOT a check and never enters the reading's counts — it enters
 * `coverage`, where a reader can see exactly how much of the board is measured
 * and how much is merely present. Turning "on disk" into "proven" is the
 * flattery this whole layer exists to prevent.
 */
export function surveySpecPhases({ phases = null, excludeIds = [] } = {}) {
  const excluded = new Set(Array.isArray(excludeIds) ? excludeIds : []);
  const rows = (Array.isArray(phases) ? phases : SPEC_PHASES)
    .filter((p) => p && Number.isFinite(Number(p.phase)))
    .filter((p) => !excluded.has(String(p.id)));

  const present = [];
  const missing = [];
  for (const phase of rows) {
    const sources = Array.isArray(phase.source) ? phase.source : [];
    const tests = Array.isArray(phase.tests) ? phase.tests : [];
    const structural = sources.length ? inspectStatic(sources[0]) : { exists: false, exportLines: 0 };
    const probeMissing = tests.filter((file) => {
      const abs = resolveInside(file);
      return !abs || !fs.existsSync(abs);
    });
    const row = { id: String(phase.id), phase: Number(phase.phase) };
    if (!structural.exists) missing.push({ ...row, code: 'MODULE_MISSING' });
    else if (!structural.exportLines) missing.push({ ...row, code: 'NO_EXPORTS' });
    else if (probeMissing.length) missing.push({ ...row, code: 'PROBE_MISSING', detail: probeMissing.slice(0, 2) });
    else present.push(row);
  }
  return { schema: 'fbt.spec-phase-survey.v1', total: rows.length, present, missing };
}
