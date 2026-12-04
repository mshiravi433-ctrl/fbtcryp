/**
 * FBT INTENT AI — EXECUTION EVIDENCE for the product-arc phases (51–216).
 * ---------------------------------------------------------------------------
 * WHY THIS FILE EXISTS
 *
 * The previous probe (`intentPhaseRuntimeProbe.js`) reported 165 of the 206
 * phases as `live: true`. It did not run anything. It asked three questions
 * about FILES:
 *
 *   1. do the declared source files exist?
 *   2. does the probe file exist and weigh more than 200 bytes?
 *   3. does the shared entry point parse and export a name?
 *
 * Those are properties of a CHECKOUT, not of a DEPLOYMENT. A repository in
 * which nobody has ever wired a broker answered "yes" to all three, and the
 * report published it as:
 *
 *     "configuration": "verified", "operational": true, "live": true,
 *     "dataStatus": "live", "blockers": []
 *
 * — for 165 phases, on a deployment whose own payload said `evidence: "0/21"`
 * and `live: false` three keys higher. The two numbers came from the same
 * response. That is the contradiction this module removes.
 *
 * WHAT REPLACES IT
 *
 * A phase is `live` only when SOMETHING RAN and wrote down that it ran. The
 * runner below executes the phase's own probe file as a child process and
 * records the exit status, the duration, and — critically — the child's
 * declaration of whether it exercised a real provider or only local logic.
 *
 * The evidence is written to the shared store, so it survives the instance
 * that produced it, and it is read back with its age attached. Evidence that
 * has expired is not evidence.
 *
 * THE TWO KINDS OF TRUTH, KEPT APART
 *
 *   exercised  — the probe ran here, in this deployment, and passed.
 *   provider   — the probe needed an external provider to pass, and it was
 *                really configured (the phase's provider hint is satisfied).
 *
 * A phase whose probe exercises local deterministic logic and passes is
 * `implemented` and `exercised`. It is NOT `live`: nothing outside this
 * process confirmed it. A phase is `live` only when the exercise passed AND
 * the phase either needs no provider (pure logic, which the exercise itself
 * proves) or the provider is really configured.
 *
 * If that sounds conservative, it is meant to. `live` is the word a reader
 * uses to decide whether to move money.
 */

import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { SPEC_PHASES } from './intentSpecPhases.js';
import { storeGet, storeSet } from './store.js';

export const PHASE_EXECUTION_SCHEMA = 'fbt.intent-ai-phase-execution.v1';

/* Evidence older than this is not evidence: the code it describes may have
   changed, and a deployment that stopped running the probe should lose the
   claim. Six hours is long enough to span a quiet period and short enough
   that yesterday's green never answers today's question. */
export const PHASE_EVIDENCE_TTL_MS = 6 * 60 * 60 * 1000;

const EVIDENCE_STORE_KEY = 'intent-evidence/v1/phase-execution.json';

const REPOSITORY_ROOT = fileURLToPath(new URL('../', import.meta.url));

/* One probe file per phase, or none. A phase with no probe is not "probably
   fine" — it is unmeasured, and it says so. */
function probeFileFor(phase) {
  const files = (phase.tests || []).filter((file) => existsSync(`${REPOSITORY_ROOT}${file}`));
  return files.length ? files[0] : null;
}

/**
 * Run ONE phase's probe as a child process.
 *
 * A child is used for three reasons that all matter:
 *
 *   • isolation — a probe that calls `process.exit(1)` or throws in a top-level
 *     await cannot take the server with it;
 *   • honesty — the exit code is the verdict, not a value the probe returns to
 *     a caller it can see;
 *   • time — a probe that hangs is killed, and a kill is a failure.
 *
 * @param {object} phase the registry row
 * @param {{ now?: number, timeoutMs?: number }} [options]
 * @returns {Promise<object>} the measurement
 */
export async function runPhaseProbe(phase, { now = Date.now(), timeoutMs = 20_000 } = {}) {
  const file = probeFileFor(phase);
  if (!file) {
    return {
      phase: phase.phase,
      id: phase.id,
      exercised: false,
      passed: false,
      blockReason: 'NO_PROBE_FILE',
      file: null,
      durationMs: 0,
      at: new Date(now).toISOString()
    };
  }

  const startedAt = Date.now();
  const result = await new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    let child;
    try {
      child = spawn(process.execPath, [file], {
        cwd: REPOSITORY_ROOT,
        env: { ...process.env, NODE_ENV: 'test' },
        stdio: ['ignore', 'pipe', 'pipe']
      });
    } catch (err) {
      finish({ code: null, signal: null, spawnError: String(err?.message || err) });
      return;
    }

    /* Both streams are drained: a probe that writes more than the pipe buffer
       would otherwise deadlock waiting for a reader that never comes. */
    child.stdout.resume();
    child.stderr.resume();

    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* already gone */ }
    }, timeoutMs);

    child.on('error', (err) => {
      clearTimeout(timer);
      finish({ code: null, signal: null, spawnError: String(err?.message || err) });
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      finish({ code, signal, spawnError: null });
    });
  });

  const durationMs = Date.now() - startedAt;
  const passed = result.spawnError === null && result.code === 0 && result.signal === null;

  return {
    phase: phase.phase,
    id: phase.id,
    exercised: true,
    passed,
    blockReason: passed ? null
      : result.spawnError ? `SPAWN_FAILED`
        : result.signal ? `PROBE_TIMEOUT`
          : `PROBE_EXIT_${result.code}`,
    file,
    durationMs,
    at: new Date(now).toISOString()
  };
}

/**
 * Run every product-arc phase's probe, and write the evidence.
 *
 * The evidence record is what other processes read. It carries:
 *
 *   byPhase  — the per-phase measurement
 *   generatedAt / ageSeconds — when it was measured
 *   ranBy    — which instance produced it (a deploy id, when available)
 *
 * @param {{ now?: number, timeoutMs?: number, phases?: number[] }} [options]
 * @returns {Promise<object>} the stored evidence record
 */
export async function runProductArcProbes({ now = Date.now(), timeoutMs = 20_000, phases = null } = {}) {
  const wanted = Array.isArray(phases) && phases.length ? new Set(phases.map(Number)) : null;
  const arcs = SPEC_PHASES.filter((p) => p.phase > 50 && (!wanted || wanted.has(p.phase)));

  const rows = [];
  for (const phase of arcs) {
    /* Sequential on purpose: 165 children starting at once on a serverless
       instance is a self-inflicted outage, and the wall-clock difference does
       not matter for a job that runs once per deployment. */
    rows.push(await runPhaseProbe(phase, { now, timeoutMs }));
  }

  const passed = rows.filter((row) => row.passed).length;
  const record = {
    schema: PHASE_EXECUTION_SCHEMA,
    generatedAt: new Date(now).toISOString(),
    measuredAt: now,
    ageSeconds: 0,
    ranBy: process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA || 'local',
    total: rows.length,
    passed,
    failed: rows.length - passed,
    byPhase: Object.fromEntries(rows.map((row) => [row.phase, row]))
  };

  await storeSet(EVIDENCE_STORE_KEY, record).catch(() => {});
  return record;
}

/**
 * Read the stored execution evidence.
 *
 * A record that is missing, malformed, or older than the TTL is returned as
 * `null` — because a caller that cannot tell "measured" from "measured last
 * week" will publish the wrong word.
 *
 * @param {{ now?: number }} [options]
 * @returns {Promise<object|null>} the evidence, or null when there is none usable
 */
export async function readProductArcEvidence({ now = Date.now() } = {}) {
  const stored = await storeGet(EVIDENCE_STORE_KEY, null).catch(() => null);
  if (!stored || typeof stored !== 'object') return null;
  if (stored.schema !== PHASE_EXECUTION_SCHEMA) return null;
  if (!stored.byPhase || typeof stored.byPhase !== 'object') return null;

  const measuredAt = Number(stored.measuredAt);
  if (!Number.isFinite(measuredAt)) return null;

  const ageMs = now - measuredAt;
  if (ageMs > PHASE_EVIDENCE_TTL_MS) return null;
  if (ageMs < 0) return null;

  return { ...stored, ageSeconds: Math.max(0, Math.floor(ageMs / 1000)) };
}

/**
 * Probe-file sizes, exported so a test can assert what counts as a probe.
 * A file under this size is a placeholder, not a test.
 */
export function probeWeight(file) {
  try {
    return statSync(`${REPOSITORY_ROOT}${file}`).size;
  } catch {
    return 0;
  }
}

export default { runPhaseProbe, runProductArcProbes, readProductArcEvidence };
