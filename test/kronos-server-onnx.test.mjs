/**
 * KRONOS ON THE SERVER — the in-process ONNX provider, pinned.
 * ===========================================================
 *
 * The forecast API used to have two providers: a Python worker (never
 * configured on Vercel) and a drift-volatility baseline. `server/kronosOnnx.js`
 * inserts the real model between them — the same four ONNX graphs the browser
 * runs, loaded from `public/kronos-local/` and executed with onnxruntime-web's
 * Node engine.
 *
 * What this probe pins, in the order the failure would hurt:
 *
 *   1. THE LADDER — worker → onnx-local → baseline. A local success is
 *      `provider: "kronos"` with `modelSource: "onnx-local"`; a local failure
 *      still degrades to the LABELLED baseline with its own code, never a 500.
 *   2. THE LABEL — `baseline` never appears beside an ONNX projection, and a
 *      worker that is merely unconfigured is not counted as a model failure.
 *   3. THE READING — `readForecastReadiness` says "the model runs here"
 *      (verdict `local`) instead of inheriting the old `degraded`/`baseline`
 *      sentences, in all three shipped languages.
 *   4. THE BYTES — when the graphs are present, a real forecast is produced
 *      from them and validated against the same candle contract the worker
 *      must satisfy (timestamps continue after the last real bar). Skipped
 *      when the graphs are absent, exactly like test/kronos-local-model.
 *   5. THE SECRETS — the public status never leaks an absolute path or a token.
 *
 * Run: node --test --test-force-exit test/kronos-server-onnx.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createForecastService,
  seriesKey,
  seedFromKey,
  validateProjection,
  FORECAST_MIN_CANDLES
} from '../server/kronosForecast.js';
import {
  onnxStatus,
  inspectGraphs,
  onnxDir,
  forecastWithOnnx,
  KRONOS_ONNX_SCHEMA,
  __resetOnnxForTests
} from '../server/kronosOnnx.js';
import { readForecastReadiness } from '../server/ai/dataRead.js';

/* ── fixtures ─────────────────────────────────────────────────────────────── */

function makeCandles(count = 150, { start = 1_760_000_000_000, step = 300_000, base = 60_000 } = {}) {
  const rows = [];
  for (let i = 0; i < count; i += 1) {
    const drift = Math.sin(i / 9) * 0.004 + Math.cos(i / 23) * 0.002;
    const o = base * (1 + drift * (i / count));
    const c = o * (1 + Math.sin(i / 5) * 0.003);
    rows.push({
      t: start + i * step,
      o,
      h: Math.max(o, c) * 1.002,
      l: Math.min(o, c) * 0.998,
      c,
      v: 12 + (i % 7)
    });
  }
  return rows;
}

/** A projection that satisfies the candle contract without running a model. */
function fakeProjection(candles, predLen, { model = 'fake-local-kronos' } = {}) {
  const step = candles[1].t - candles[0].t;
  const last = candles[candles.length - 1];
  return {
    candles: Array.from({ length: predLen }, (_, i) => {
      const c = last.c * (1 + 0.001 * (i + 1));
      return { t: last.t + step * (i + 1), o: last.c, h: c * 1.001, l: last.c * 0.999, c, v: 3 };
    }),
    model,
    backend: 'wasm',
    loadMs: 700,
    inferMs: 380
  };
}

const graphsPresent = inspectGraphs(onnxDir()).available;

/* ── 1. the status is honest and pathless ─────────────────────────────────── */

test('the ONNX status reports availability without leaking the filesystem', () => {
  const status = onnxStatus();
  assert.equal(status.schema, KRONOS_ONNX_SCHEMA);
  assert.equal(status.graphs, 4);
  assert.equal(typeof status.available, 'boolean');
  assert.ok(Array.isArray(status.missing));
  assert.equal(status.enabled, process.env.KRONOS_ONNX_INFER !== '0');
  /* Nothing that would help a caller map the server's disk layout. */
  const wire = JSON.stringify(status);
  assert.ok(!wire.includes('/public/'), 'no public dir in status');
  assert.ok(!wire.includes(process.cwd()), 'no cwd in status');
  /* The model id appears only once the sessions are loaded. */
  if (!status.loaded) assert.equal(status.modelId, null);
});

test('a missing graph is named, not guessed', () => {
  const inspected = inspectGraphs('/nonexistent-kronos-dir');
  assert.equal(inspected.available, false);
  assert.deepEqual(inspected.missing.sort(), [
    'kronos-decode.onnx',
    'kronos-s2head.onnx',
    'model-manifest.json',
    'tokenizer-decode.onnx',
    'tokenizer-encode.onnx'
  ].sort());
});

/* ── 2. the ladder ────────────────────────────────────────────────────────── */

test('an unconfigured worker no longer means a baseline forecast', async () => {
  const svc = createForecastService({
    workerUrl: '',
    localInfer: true,
    localForecast: async ({ candles, predLen }) => fakeProjection(candles, predLen)
  });
  const candles = makeCandles(160);
  const out = await svc.forecast({ candles, predLen: 12 });
  assert.equal(out.provider, 'kronos');
  assert.equal(out.modelSource, 'onnx-local');
  assert.equal(out.model, 'fake-local-kronos');
  assert.equal(out.worker.ok, false);
  assert.equal(out.worker.configured, false);
  assert.equal(out.worker.code, 'WORKER_NOT_CONFIGURED');
  assert.equal(out.local.ok, true);
  assert.equal(out.local.used, true);
  assert.equal(out.local.backend, 'wasm');
  /* The contract the worker path must satisfy applies here too. */
  const norm = validateProjection(out.candles, candles, 12);
  assert.equal(norm.ok, true);
  assert.equal(out.candles[0].t - candles[candles.length - 1].t, 300_000);
});

test('a dying local model still degrades to a LABELLED baseline', async () => {
  const svc = createForecastService({
    workerUrl: '',
    localInfer: true,
    localForecast: async () => { throw Object.assign(new Error('boom'), { code: 'LOCAL_INFER_FAILED' }); }
  });
  const out = await svc.forecast({ candles: makeCandles(140), predLen: 9 });
  assert.equal(out.provider, 'baseline');
  assert.equal(out.modelSource, 'baseline');
  assert.equal(out.model, 'drift-volatility baseline');
  assert.equal(out.local.ok, false);
  assert.equal(out.local.code, 'LOCAL_INFER_FAILED');
  assert.equal(out.worker.code, 'WORKER_NOT_CONFIGURED');
  assert.equal(out.candles.length, 9);
  /* The baseline is a walk, not a model: it must never claim to be one. */
  assert.notEqual(out.provider, 'kronos');
});

test('a projection that breaks the candle contract is refused, not served', async () => {
  const svc = createForecastService({
    workerUrl: '',
    localInfer: true,
    /* Right length, wrong timestamps: the engine ran but the answer is wrong. */
    localForecast: async ({ candles, predLen }) => ({
      candles: Array.from({ length: predLen }, (_, i) => ({ t: 1 + i, o: 2, h: 3, l: 1, c: 2, v: 1 })),
      model: 'broken'
    })
  });
  const out = await svc.forecast({ candles: makeCandles(120), predLen: 6 });
  assert.equal(out.provider, 'baseline');
  assert.match(String(out.local.code), /LOCAL_/);
});

test('the worker still wins when it is configured and healthy', async () => {
  const svc = createForecastService({
    workerUrl: 'https://kronos.example.test',
    localInfer: true,
    localForecast: async () => { throw new Error('local must not be called'); },
    fetchImpl: undefined
  });
  const realFetch = globalThis.fetch;
  const candles = makeCandles(130);
  globalThis.fetch = async () => new Response(JSON.stringify({
    ok: true, provider: 'kronos', model: 'NeoQuasar/Kronos-small',
    generatedAt: Date.now(), candles: fakeProjection(candles, 8).candles
  }), { status: 200, headers: { 'content-type': 'application/json' } });
  try {
    const out = await svc.forecast({ candles, predLen: 8 });
    assert.equal(out.provider, 'kronos');
    assert.equal(out.modelSource, 'worker');
    assert.equal(out.worker.ok, true);
    assert.equal(out.local.used, false);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('local inference can be switched off entirely', async () => {
  const svc = createForecastService({ workerUrl: '', localInfer: false });
  const out = await svc.forecast({ candles: makeCandles(120), predLen: 5 });
  assert.equal(out.provider, 'baseline');
  assert.equal(out.local.ok, false);
  assert.equal(out.local.code, 'LOCAL_INFER_DISABLED');
  const status = svc.status();
  assert.equal(status.provider, 'baseline');
  assert.equal(status.modelSource, 'baseline');
});

/* ── 3. the reading ───────────────────────────────────────────────────────── */

test('the reading says the model runs here, in three languages', () => {
  const status = {
    configured: false,
    verified: true,
    provider: 'kronos',
    modelSource: 'onnx-local',
    breakerOpen: false,
    local: { available: true, graphs: 4, modelId: 'NeoQuasar/Kronos-mini' }
  };
  for (const locale of ['fa', 'ar', 'en']) {
    const read = readForecastReadiness({ status, locale });
    assert.equal(read.verdict, 'local', locale);
    assert.equal(read.source, 'onnx-local');
    assert.equal(read.model, 'NeoQuasar/Kronos-mini');
    assert.equal(read.graphs, 4);
    assert.ok(read.summary.length > 20, `${locale} summary is a sentence`);
    /* One falsifier: the graphs themselves. A ready verdict would carry none. */
    assert.equal(read.falsifiers.length, 1);
  }
  assert.notEqual(
    readForecastReadiness({ status, locale: 'en' }).summary,
    readForecastReadiness({ status: { ...status, modelSource: 'worker' }, locale: 'en' }).summary,
    'local and worker do not share a sentence'
  );
});

test('the old verdicts are unchanged for a worker and for a baseline', () => {
  assert.equal(readForecastReadiness({
    status: { configured: true, verified: true, provider: 'kronos', modelSource: 'worker' }, locale: 'en'
  }).verdict, 'ready');
  assert.equal(readForecastReadiness({
    status: { configured: true, verified: true, breakerOpen: true }, locale: 'en'
  }).verdict, 'degraded');
  const baseline = readForecastReadiness({
    status: { configured: false, verified: false, provider: 'baseline', modelSource: 'baseline' }, locale: 'en'
  });
  assert.equal(baseline.verdict, 'baseline');
  assert.match(baseline.summary, /baseline/);
  assert.match(baseline.summary, /not Kronos/);
});

/* ── 4. the real bytes ────────────────────────────────────────────────────── */

test('seedFromKey is stable for a window and differs between windows', () => {
  const a = makeCandles(60);
  const b = makeCandles(60, { start: 1_770_000_000_000 });
  const keyA = seriesKey(a, 12);
  assert.equal(seedFromKey(keyA), seedFromKey(seriesKey(a, 12)));
  assert.notEqual(seedFromKey(keyA), seedFromKey(seriesKey(b, 12)));
  assert.ok(Number.isInteger(seedFromKey(keyA)) && seedFromKey(keyA) > 0);
});

test('the published graphs produce a real forecast on the server', { skip: graphsPresent ? false : 'ONNX graphs are not present (build artifact)' }, async () => {
  __resetOnnxForTests();
  const candles = makeCandles(FORECAST_MIN_CANDLES + 140);
  const out = await forecastWithOnnx({ candles, predLen: 16, seed: 7 });
  assert.equal(out.schema, KRONOS_ONNX_SCHEMA);
  assert.equal(out.candles.length, 16);
  assert.equal(out.backend, 'wasm');
  assert.match(out.model, /ONNX/);
  assert.equal(out.meta.graphs, 4);
  assert.ok(out.inferMs > 0 && out.inferMs < 60_000, `inference took ${out.inferMs} ms`);
  const norm = validateProjection(out.candles, candles, 16);
  assert.equal(norm.ok, true, norm.error || '');
  for (const bar of out.candles) {
    assert.ok(Number.isFinite(bar.c) && bar.c > 0, 'a predicted close is a positive number');
    assert.ok(bar.h >= Math.max(bar.o, bar.c) - 1e-6, 'high covers the bar');
    assert.ok(bar.l <= Math.min(bar.o, bar.c) + 1e-6, 'low covers the bar');
  }
  /* Same window, same seed ⇒ same bars. This is what makes the cache sound. */
  const again = await forecastWithOnnx({ candles, predLen: 16, seed: 7 });
  assert.deepEqual(again.candles.map((b) => Number(b.c.toFixed(6))), out.candles.map((b) => Number(b.c.toFixed(6))));
});

test('a service answers from the real model and caches it', { skip: graphsPresent ? false : 'ONNX graphs are not present (build artifact)' }, async () => {
  __resetOnnxForTests();
  const svc = createForecastService({ workerUrl: '', localInfer: true });
  const candles = makeCandles(FORECAST_MIN_CANDLES + 60, { base: 2_400 });
  const first = await svc.forecast({ candles, predLen: 10 });
  assert.equal(first.provider, 'kronos');
  assert.equal(first.modelSource, 'onnx-local');
  assert.equal(first.local.ok, true);
  assert.ok(first.local.loadMs === null || first.local.loadMs >= 0);
  const second = await svc.forecast({ candles, predLen: 10 });
  assert.equal(second.cached, true);
  assert.deepEqual(second.candles, first.candles);
  const status = svc.status();
  assert.equal(status.verified, true);
  assert.equal(status.provider, 'kronos');
  assert.equal(status.local.used, true);
  assert.equal(status.local.available, true);
  /* An unconfigured worker must not fake a broken breaker any more. */
  assert.equal(status.breakerOpen, false);
});
