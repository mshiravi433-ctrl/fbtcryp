/**
 * KRONOS ON THE SERVER — the published ONNX graphs, run in-process.
 * =================================================================
 *
 * ─── THE HOLE THIS FILLS ────────────────────────────────────────────────────
 * `server/kronosForecast.js` had exactly two providers: a Python worker at
 * `KRONOS_WORKER_URL`, and a drift-volatility baseline. That worker needs a
 * durable container with torch and ~100 MB of weights, so on a Vercel-only
 * deployment it has NEVER been configured, and every API forecast — every
 * notification, every reading — has come from the baseline:
 *
 *     provider: "baseline"
 *     worker:   { configured: false, code: "WORKER_NOT_CONFIGURED" }
 *
 * The equivalent model was shipping all along, in the browser: `kronos-model`
 * publishes four ONNX graphs (33.4 MB, MIT, NeoQuasar/Kronos-mini) that the
 * build copies into `public/kronos-local/`, and `src/lib/kronosLocal/infer.js`
 * drives them through onnxruntime-web. Measured in Node on the deployed
 * graphs: ~0.75 s to open the four sessions, ~0.36 s for a 23-bar forecast on
 * a 180-bar window, 331 MB RSS. That fits a 60 s / 1 GB serverless function,
 * so the "we cannot run the model here" premise was about torch and the
 * Python worker — not about the model.
 *
 * So this module runs the SAME weights the browser runs, on the server.
 * Nothing is re-implemented: it imports `LocalKronos` from the client lib,
 * which is DOM-free on purpose (see its header) and already pinned against the
 * reference Torch run by test/kronos-local-model.test.mjs.
 *
 * ─── WHAT IT WILL NOT DO ────────────────────────────────────────────────────
 * · No silent substitution. If anything is missing or slow, it THROWS a coded
 *   error and `kronosForecast` falls back to the baseline, labelled
 *   `provider: "baseline"` exactly as before. The forecast route never 500s
 *   because the model is unavailable.
 * · No nondeterminism per request. Sampling is seeded from the series key, so
 *   the same window yields the same projection on every instance — which is
 *   what makes the existing 5-minute cache correct rather than lucky.
 * · No unbounded work. One inference at a time per instance (a serialised
 *   queue, like the Python worker's lock) and a wall-clock budget: a cold
 *   instance that needs 20 s must return the baseline, not hold the request.
 * · No absolute paths on the wire: `onnxStatus()` reports counts and the model
 *   id, never the server's filesystem layout.
 *
 * Environment:
 *   KRONOS_ONNX_INFER=0        disable the in-process path entirely
 *   KRONOS_ONNX_DIR=<dir>      where the graphs live (default <cwd>/public/kronos-local)
 *   KRONOS_ONNX_BUDGET_MS=20000  load + inference budget before the baseline wins
 */

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const KRONOS_ONNX_SCHEMA = 'fbt.kronos.onnx.v1';

/** Graph files, by session name. Kept identical to kronos.worker.js's
 *  `buildSessions` — a fifth graph would have to be added in both places. */
export const GRAPH_FILES = Object.freeze({
  encode: 'tokenizer-encode.onnx',
  decode: 'tokenizer-decode.onnx',
  transformer: 'kronos-decode.onnx',
  s2head: 'kronos-s2head.onnx'
});
export const MANIFEST_FILE = 'model-manifest.json';

const enabled = () => String(process.env.KRONOS_ONNX_INFER ?? '1').trim() !== '0';

export function onnxDir() {
  const fromEnv = String(process.env.KRONOS_ONNX_DIR || '').trim();
  return fromEnv ? resolve(fromEnv) : resolve(process.cwd(), 'public', 'kronos-local');
}

export function onnxBudgetMs() {
  const raw = Number(process.env.KRONOS_ONNX_BUDGET_MS);
  return Number.isFinite(raw) && raw >= 1000 ? Math.min(45000, raw) : 20000;
}

/**
 * Is the in-process path usable right now? Synchronous and filesystem-only, so
 * `/api/forecast/status` can answer without loading a single byte of weights.
 */
export function inspectGraphs(dir = onnxDir()) {
  const missing = [MANIFEST_FILE, ...Object.values(GRAPH_FILES)].filter((name) => !existsSync(join(dir, name)));
  return { available: missing.length === 0, missing, graphs: Object.keys(GRAPH_FILES).length };
}

/* ── the singleton: one set of sessions per instance ──────────────────────── */

let engine = null;
let engineMeta = null;
let loading = null;
/** One inference at a time. A second concurrent run queues behind the first. */
let queue = Promise.resolve();

function serialise(task) {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

function fail(code, detail = '') {
  const err = new Error(detail || code);
  err.code = code;
  return err;
}

async function build({ dir, ort } = {}) {
  const startedAt = Date.now();
  const where = dir || onnxDir();
  const inspected = inspectGraphs(where);
  if (!inspected.available) throw fail('LOCAL_GRAPHS_MISSING', inspected.missing.join(','));

  const manifest = JSON.parse(readFileSync(join(where, MANIFEST_FILE), 'utf8'));
  const runtime = ort || await import('onnxruntime-web');
  const options = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
  const read = (name) => new Uint8Array(readFileSync(join(where, name)));
  const [encode, decode, transformer, s2head] = await Promise.all([
    runtime.InferenceSession.create(read(GRAPH_FILES.encode), options),
    runtime.InferenceSession.create(read(GRAPH_FILES.decode), options),
    runtime.InferenceSession.create(read(GRAPH_FILES.transformer), options),
    runtime.InferenceSession.create(read(GRAPH_FILES.s2head), options)
  ]);
  const sessions = { encode, decode, transformer, s2head, backend: 'wasm' };

  const { LocalKronos } = await import('../src/lib/kronosLocal/infer.js');
  const built = new LocalKronos(runtime, sessions, manifest);
  const bytes = Object.values(GRAPH_FILES).reduce((sum, name) => {
    try { return sum + readFileSync(join(where, name)).byteLength; } catch { return sum; }
  }, 0);

  engine = built;
  engineMeta = {
    modelId: manifest?.model?.id || 'NeoQuasar/Kronos-mini',
    params: manifest?.model?.params || null,
    contextLimit: Math.min(manifest?.browserMaxContext || 512, manifest?.model?.contextLimit || 2048),
    backend: 'wasm',
    graphs: Object.keys(GRAPH_FILES).length,
    bytes,
    loadMs: Date.now() - startedAt,
    loadedAt: new Date().toISOString()
  };
  return { engine, meta: engineMeta };
}

/** Load (once per instance) and return the engine. Concurrent callers share it. */
export async function loadOnnxEngine({ dir, ort } = {}) {
  if (engine) return { engine, meta: engineMeta };
  if (loading) return loading;
  loading = build({ dir, ort }).finally(() => { loading = null; });
  return loading;
}

/** Deterministic PRNG: same series ⇒ same projection on every instance. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function withBudget(promise, ms, code) {
  let timer;
  const guard = new Promise((_, reject) => {
    timer = setTimeout(() => reject(fail(code, `${ms} ms`)), ms);
    if (typeof timer?.unref === 'function') timer.unref();
  });
  return Promise.race([promise, guard]).finally(() => clearTimeout(timer));
}

/**
 * Run one forecast on the server-side model.
 *
 * @param {object} args
 * @param {Array} args.candles validated OHLCV window (≥ 40 bars)
 * @param {number} args.predLen bars to generate
 * @param {number} [args.seed] deterministic sampling seed
 * @param {string} [args.dir] graphs directory (tests)
 * @param {number} [args.budgetMs] wall-clock budget for load + inference
 * @param {object} [args.ort] injected runtime (tests)
 * @returns {Promise<{candles: Array, model: string, backend: string, loadMs: number, inferMs: number, meta: object}>}
 */
export async function forecastWithOnnx({ candles, predLen, seed = 1, dir, budgetMs, ort } = {}) {
  if (!enabled()) throw fail('LOCAL_INFER_DISABLED');
  const budget = Number.isFinite(budgetMs) ? budgetMs : onnxBudgetMs();
  const where = dir || onnxDir();
  const inspected = inspectGraphs(where);
  if (!inspected.available) throw fail('LOCAL_GRAPHS_MISSING', inspected.missing.join(','));

  return serialise(async () => {
    const startedAt = Date.now();
    let loaded;
    try {
      loaded = await withBudget(loadOnnxEngine({ dir: where, ort }), Math.max(1000, Math.floor(budget * 0.6)), 'LOCAL_LOAD_TIMEOUT');
    } catch (error) {
      /* A failed load must not be retried on every request in a hot instance:
         the caller falls back to the baseline, and the code says why. */
      throw error?.code ? error : fail('LOCAL_LOAD_FAILED', String(error?.message || error).slice(0, 160));
    }
    const remaining = Math.max(1000, budget - (Date.now() - startedAt));
    let out;
    try {
      out = await withBudget(
        loaded.engine.forecast(candles, {
          horizon: predLen,
          temperature: 1.0,
          topP: 0.9,
          random: mulberry32(seed)
        }),
        remaining,
        'LOCAL_INFER_TIMEOUT'
      );
    } catch (error) {
      if (error?.code) throw error;
      throw fail('LOCAL_INFER_FAILED', String(error?.message || error).slice(0, 160));
    }
    const rows = Array.isArray(out?.candles) ? out.candles : null;
    if (!rows || rows.length !== predLen) throw fail('LOCAL_BAD_OUTPUT', `got ${rows ? rows.length : 'none'} of ${predLen}`);
    const meta = loaded.meta;
    return {
      schema: KRONOS_ONNX_SCHEMA,
      candles: rows,
      model: `${meta.modelId} (ONNX fp32)`,
      backend: meta.backend,
      loadMs: meta.loadMs,
      inferMs: Date.now() - startedAt,
      meta
    };
  });
}

/** Public, pathless view for `/api/forecast/status` and the readings. */
export function onnxStatus() {
  const inspected = inspectGraphs();
  return {
    schema: KRONOS_ONNX_SCHEMA,
    enabled: enabled(),
    available: inspected.available,
    graphs: inspected.graphs,
    missing: inspected.missing,
    loaded: Boolean(engine),
    modelId: engine ? engineMeta.modelId : null,
    backend: engine ? engineMeta.backend : null,
    loadMs: engine ? engineMeta.loadMs : null,
    budgetMs: onnxBudgetMs()
  };
}

/** Test seam: drop the loaded sessions so a fixture directory can be re-read. */
export function __resetOnnxForTests() {
  engine = null;
  engineMeta = null;
  loading = null;
  queue = Promise.resolve();
}
