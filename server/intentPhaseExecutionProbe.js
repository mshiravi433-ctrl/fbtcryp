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
import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { SPEC_PHASES } from './intentSpecPhases.js';
import { storeGet, storeSet } from './store.js';

export const PHASE_EXECUTION_SCHEMA = 'fbt.intent-ai-phase-execution.v1';

/* Evidence older than this is not evidence: the code it describes may have
   changed, and a deployment that stopped running the probe should lose the
   claim.
 *
 * ─── WHY 26 HOURS AND NOT 6 ─────────────────────────────────────────────
 *
 * The probe runs once a day, because that is the most often Vercel Hobby
 * allows a cron and 165 child processes are too much for a boot step. A
 * 6-hour window would therefore be DARK for 18 hours of every day — the
 * report would flip to `unmeasured` every afternoon and back every morning,
 * which is not a measurement, it is a schedule artefact.
 *
 * 26 hours is one day plus slack: a single missed run does not blank the
 * report, and two missed runs DO — so a deployment that stopped measuring
 * loses the claim within two days instead of keeping it forever.
 *
 * The alternative was to keep the window short and make the number look
 * fresher by re-stamping it on read. That would be the same lie in a new
 * place: the reading would say "measured now" about a measurement nobody
 * took. The age is published raw so a reader can judge it. */
export const PHASE_EVIDENCE_TTL_MS = 26 * 60 * 60 * 1000;

const EVIDENCE_STORE_KEY = 'intent-evidence/v1/phase-execution.json';

/*
 * ─── DOES THIS ARC NEED SOMETHING OUTSIDE THIS PROCESS? ──────────────────
 *
 * This is the difference between the two words the report publishes, and it
 * is decided from the phase's OWN source list — not from an env var, because
 * an env var here would be a name an operator could set to change a verdict
 * without changing reality. (That mistake already shipped once: twenty-three
 * phases were dark because `INTENT_VENUE_PROVIDERS` was unset, while their
 * adapters were imported and serving.)
 *
 * A phase whose modules carry one of these names MOVES MONEY OR TALKS TO THE
 * OUTSIDE. Its probe passing here proves the decision logic runs; it cannot
 * prove a provider answered, so it must not be called `live`.
 *
 * A phase with none of them is deterministic logic — pricing, planning,
 * accounting, policy evaluation. If its probe runs and passes here, nothing
 * external is needed for it to be true, and it may be `live`.
 */
const PROVIDER_NEED = [
  { pattern: /walletRuntime|walletAdapter|sessionKeys/i, blocker: 'WALLET_RUNTIME_REQUIRED' },
  { pattern: /venueHealth|multiVenue|dydx|perp|avantis|yields/i, blocker: 'VENUE_ADAPTER_REQUIRED' },
  { pattern: /bridgeExecution|crossChain/i, blocker: 'BRIDGE_PROVIDER_REQUIRED' },
  { pattern: /brokerAdapter/i, blocker: 'BROKER_PROVIDER_REQUIRED' },
  { pattern: /liveQuote|executionMonitor|broadcastAdapter|reconciliation/i, blocker: 'EXECUTION_FEED_REQUIRED' }
];

/**
 * What this phase needs from outside the process, if anything.
 *
 * @param {object} phase the registry row
 * @returns {{ needsProvider: boolean, providerBlocker: string|null }}
 */
export function providerNeedOf(phase) {
  const text = [...(phase.source || []), ...(phase.tests || [])].join(' ');
  const hit = PROVIDER_NEED.find((hint) => hint.pattern.test(text));
  return hit
    ? { needsProvider: true, providerBlocker: hit.blocker }
    : { needsProvider: false, providerBlocker: null };
}

const REPOSITORY_ROOT = fileURLToPath(new URL('../', import.meta.url));

/* One probe file per phase, or none. A phase with no probe is not "probably
   fine" — it is unmeasured, and it says so.
 *
 * ─── WHY THE ORDER MATTERS ──────────────────────────────────────────────
 *
 * Some phases list more than one probe, and one of them may be a `.jsx`
 * component test. Node cannot execute a `.jsx` file (it is not JavaScript
 * until a build step transforms it), so a runner that took the first entry
 * would report a real, passing UI probe as `PROBE_EXIT_1` purely because of
 * the file extension.
 *
 * A `.mjs`/`.js` probe is preferred because it can be executed directly and
 * its exit status is a real verdict. A `.jsx` probe is only run when it is
 * the phase's ONLY probe, and then it is BUILT first (see `runPhaseProbe`) —
 * never spawned raw, because a spawn of a `.jsx` file measures Node's module
 * loader, not the phase.
 */
/* ── what this host can actually run ───────────────────────────────────── */
/*
 * ─── WHY THIS EXISTS ────────────────────────────────────────────────────
 *
 * Most probes are plain `.mjs`: Node runs them, exit 0 or not. Three are
 * `.jsx` (201, 209, 211) and need a Vite build plus a DOM — `spawn('npx',
 * ['vite', …])` and jsdom.
 *
 * That works in a checkout and cannot work in a Vercel function:
 *   · the build shells out to `npx vite`, and devDependencies are not
 *     guaranteed to be installed in the runtime;
 *   · even if they were, a 316-line mounted-component probe does not belong
 *     on a 60-second serverless invocation;
 *   · `includeFiles` in vercel.json ships the Kronos model and onnxruntime,
 *     not the whole `test/` tree — so the `.jsx` source may not even be there.
 *
 * Two of the three are fine either way: phases 201 and 211 ALSO have `.mjs`
 * probes, and `probeFilesFor()` prefers those. Phase 209 is the only
 * `.jsx`-only arc in the registry.
 *
 * So this answers one question before the run: can this host build a JSX
 * probe? If it cannot, a `.jsx`-only phase is reported as NOT RUN HERE — a
 * fact about the host — and stays `unmeasured` rather than becoming a
 * permanent red that looks like a broken phase. Reporting it as a failure
 * would be as wrong as reporting it as live: both blame the phase for
 * something the deployment did not attempt.
 */
export const hostCanBuildJsx = () => {
  /* A serverless function has no devDependencies and no reason to; a
     checkout run by CI or a developer does. `VERCEL` is set by the platform
     and cannot be mistaken for a local `vite build`. */
  if (process.env.VERCEL) return false;
  return existsSync(`${REPOSITORY_ROOT}node_modules/vite/package.json`);
};

function probeFilesFor(phase) {
  const present = (phase.tests || []).filter((file) => existsSync(`${REPOSITORY_ROOT}${file}`));
  const runnable = present.filter((file) => !file.endsWith('.jsx'));
  /* A host without a JSX build must not be handed a `.jsx` and told to try.
     Returning it anyway would produce JSX_BUILD_SPAWN_FAILED, which reads as
     the phase's fault. Answer "nothing runnable here" and let the caller say
     that, which is the truth. */
  if (!runnable.length && !hostCanBuildJsx()) return [];
  return runnable.length ? runnable : present;
}

/**
 * Build a `.jsx` probe into runnable JavaScript, and answer where it landed.
 *
 * A `.jsx` file is not JavaScript; it is JSX that a transform must turn into
 * JavaScript before Node can execute it. There are two honest options and
 * only one of them is honest here:
 *
 *   · spawn it raw     → Node throws ERR_UNKNOWN_FILE_EXTENSION, and the
 *                        phase is reported `PROBE_EXIT_1`. That is a verdict
 *                        about the file's extension, not about the phase.
 *   · build it first   → the probe really runs, and its exit status is about
 *                        the phase.
 *
 * The build goes through the repository's own per-probe Vite config when one
 * exists (`test/vite.<name>.mjs`, which is how every other JSX probe in this
 * repo is run), and falls back to a generic SSR build otherwise.
 *
 * @param {string} file repository-relative probe path
 * @param {{ timeoutMs?: number }} [options]
 * @returns {Promise<{ ok: boolean, entry: string|null, reason: string|null }>}
 */
/**
 * A tiny program that installs the same browser environment the repository's
 * own suite installs, then runs the built bundle.
 *
 * It is deliberately small and dependency-light: jsdom, the handful of globals
 * a mounted component touches, and nothing about the phase. If a probe needs
 * more than this, it fails with the probe's own error — which is honest.
 *
 * @param {string} entry repository-relative built bundle
 * @returns {string} the program source
 */
function domHarnessFor(entry) {
  return `
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!doctype html><html><body><div id="r"></div></body></html>', { url: 'https://localhost/', pretendToBeVisual: true });
const w = dom.window;
globalThis.window = w;
globalThis.document = w.document;
if (!w.Element.prototype.scrollIntoView) w.Element.prototype.scrollIntoView = function () {};
for (const k of ['HTMLElement','Element','localStorage','CustomEvent','Node','SVGElement','Event','MutationObserver','MouseEvent','KeyboardEvent','PointerEvent']) if (w[k]) globalThis[k] = w[k];
for (const k of ['requestAnimationFrame','cancelAnimationFrame','getComputedStyle']) if (w[k]) globalThis[k] = w[k].bind(w);
globalThis.matchMedia = w.matchMedia ? w.matchMedia.bind(w) : () => ({ matches: false, addEventListener(){}, removeEventListener(){}, addListener(){}, removeListener(){} });
Object.defineProperty(globalThis, 'navigator', { value: w.navigator, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
await import(${JSON.stringify(`file://${REPOSITORY_ROOT}${entry}`)});
`;
}

/* ── the store scope ───────────────────────────────────────────────────── */
/*
 * Each probe process gets a scope nonce. Writes it makes land in a namespace
 * that expires in an hour instead of in the product's own keys.
 *
 * Measured reason: five probes (`fios-api`, `fios-autonomy`, `fios-core`,
 * `fios-intelligence`, `upgrade5-collaborative-intelligence`) write rows and
 * then assert on the resulting counts, against keys that never expire. On a
 * clean store they pass; on every rerun they fail, because the previous run's
 * rows are still there. A daily cron would therefore report those five red
 * from the second day onward — a permanently wrong report, which is the same
 * defect as a permanently green one.
 */
function probeScopeEnv(phase) {
  const nonce = createHash('sha1')
    .update(`${phase.phase}:${process.pid}:${Date.now()}:${Math.random()}`)
    .digest('hex')
    .slice(0, 16);
  return { PRODUCT_ARC_PROBE_SCOPE: nonce };
}

async function buildJsxProbe(file, { timeoutMs = 120_000 } = {}) {
  const base = String(file).split('/').pop() || '';
  const stem = base.replace(/\.jsx$/, '');
  /* The per-probe config is named after the probe's own stem, with the
     `-probe` suffix dropped: phase209-command-deck-probe → vite.phase209…?
     No — the repo names them by SUITE, so try the exact stem first and then
     the suite prefixes that exist. */
  const candidates = [
    `test/vite.${stem}.mjs`,
    `test/vite.${stem.replace(/-probe$/, '')}.mjs`
  ];
  const config = candidates.find((c) => existsSync(`${REPOSITORY_ROOT}${c}`)) || null;

  const outDir = `test/.out/phase-exec/${stem}`;
  const args = config
    ? ['vite', 'build', '-c', config, '--logLevel', 'error']
    : ['vite', 'build', '--ssr', file, '--outDir', outDir, '--logLevel', 'error'];

  const result = await new Promise((resolve) => {
    let settled = false;
    const finish = (value) => { if (!settled) { settled = true; resolve(value); } };
    let child;
    try {
      child = spawn('npx', args, {
        cwd: REPOSITORY_ROOT,
        env: { ...process.env, NODE_ENV: 'development' },
        stdio: ['ignore', 'pipe', 'pipe']
      });
    } catch (err) {
      finish({ code: null, spawnError: String(err?.message || err) });
      return;
    }
    let output = '';
    child.stdout.on('data', (d) => { output += d; });
    child.stderr.on('data', (d) => { output += d; });
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } }, timeoutMs);
    child.on('error', (err) => { clearTimeout(timer); finish({ code: null, spawnError: String(err?.message || err) }); });
    child.on('close', (code) => { clearTimeout(timer); finish({ code, spawnError: null, output }); });
  });

  if (result.spawnError) return { ok: false, entry: null, reason: 'JSX_BUILD_SPAWN_FAILED' };
  if (result.code !== 0) return { ok: false, entry: null, reason: 'JSX_BUILD_FAILED' };

  /* The built entry keeps the probe's stem. Verify it exists before claiming
     the build produced something — a green exit code is not a file. */
  const built = `${outDir}/${stem}.js`;
  if (!existsSync(`${REPOSITORY_ROOT}${built}`)) {
    return { ok: false, entry: null, reason: 'JSX_BUILD_NO_OUTPUT' };
  }
  return { ok: true, entry: built, reason: null };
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
  const candidates = probeFilesFor(phase);
  const file = candidates[0] || null;
  const need = providerNeedOf(phase);
  if (!file) {
    /* Two different facts wear the same silence:
     *
     *   · the registry names a probe and it is not on disk  → NO_PROBE_FILE,
     *     a defect worth fixing;
     *   · the only probe is a `.jsx` and this host cannot build one (a Vercel
     *     function) → the phase was never attempted here. Saying
     *     NO_PROBE_FILE would report the phase as broken when nothing is
     *     wrong with it, and `passed: false` would turn every daily run red
     *     for a phase that cannot fail. */
    const declared = (phase.tests || []).filter((f) => existsSync(`${REPOSITORY_ROOT}${f}`));
    const jsxOnly = declared.length > 0 && declared.every((f) => f.endsWith('.jsx'));
    return {
      phase: phase.phase,
      id: phase.id,
      exercised: false,
      passed: false,
      blockReason: jsxOnly ? 'PROBE_NEEDS_JSX_BUILD' : 'NO_PROBE_FILE',
      file: jsxOnly ? declared[0] : null,
      needsProvider: need.needsProvider,
      providerBlocker: need.providerBlocker,
      durationMs: 0,
      at: new Date(now).toISOString()
    };
  }

  /*
   * A `.jsx` probe cannot be executed by Node, so it is BUILT first — and
   * then run INSIDE A DOM.
   *
   * The build alone is not enough, and the reason is worth writing down: the
   * first attempt to run phase 209's built bundle died with
   *
   *     ReferenceError: window is not defined
   *
   * which is a fact about the probe (it mounts React components) and not a
   * fact about the phase. A component probe needs a document to mount into;
   * the repository's own suite installs jsdom before mounting anything
   * (`installDom()` in test/run.mjs). So the runner generates a two-line
   * harness that installs the same environment and then imports the bundle.
   *
   * Spawning the raw bundle would have reported `PROBE_EXIT_1` for a probe
   * that might be perfectly green — a verdict about the runner, not the
   * phase, which is the exact class of lie this module was written to stop.
   */
  let entry = file;
  let rebuiltEntry = null;
  if (String(file).endsWith('.jsx')) {
    const built = await buildJsxProbe(file, { timeoutMs: Math.max(timeoutMs, 120_000) });
    if (!built.ok) {
      return {
        phase: phase.phase,
        id: phase.id,
        exercised: false,
        passed: false,
        blockReason: built.reason,
        file,
        needsProvider: need.needsProvider,
        providerBlocker: need.providerBlocker,
        durationMs: 0,
        at: new Date(now).toISOString()
      };
    }
    entry = built.entry;
    rebuiltEntry = built.entry;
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
      /* A built JSX bundle needs a DOM before its imports run. A plain
         `.mjs`/`.js` probe is already a complete program — spawn it as-is. */
      const args = rebuiltEntry
        ? ['--input-type=module', '-e', domHarnessFor(rebuiltEntry)]
        : [entry];
      child = spawn(process.execPath, args, {
        cwd: REPOSITORY_ROOT,
        env: { ...process.env, NODE_ENV: 'test', ...probeScopeEnv(phase) },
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
    /* The verdict `live` will depend on this, so it is measured here, beside
       the exit status, rather than re-derived later by a reader. */
    needsProvider: need.needsProvider,
    providerBlocker: need.providerBlocker,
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
