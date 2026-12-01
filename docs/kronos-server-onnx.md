# Kronos on the server — the in-process ONNX provider

The forecast API has three providers. This note is about the middle one, which
is the only one that exists on a Vercel-only deployment.

| # | provider | where it runs | when it answers | label |
|---|----------|---------------|-----------------|-------|
| 1 | `worker` | Python container (`forecast/worker.py`, torch) | `KRONOS_WORKER_URL` is set and healthy | `modelSource: "worker"` |
| 2 | `onnx-local` | **the same Node function** | the four published ONNX graphs are on disk | `modelSource: "onnx-local"` |
| 3 | `baseline` | the function | both model paths failed | `provider: "baseline"` |

`provider` is `"kronos"` for rows 1 and 2, and `"baseline"` for row 3. Nothing
else ever appears in that field.

## Why it exists

Until this pass production answered every forecast — and therefore every
reading built on one — from the drift-volatility walk:

```json
{ "provider": "baseline", "worker": { "configured": false, "code": "WORKER_NOT_CONFIGURED" } }
```

The model itself was never missing. `kronos-model` (an orphan branch of this
repo) publishes four ONNX graphs — `tokenizer-encode`, `tokenizer-decode`,
`kronos-decode`, `kronos-s2head` — 33.4 MB, MIT, exported from
`NeoQuasar/Kronos-mini` + `NeoQuasar/Kronos-Tokenizer-2k`. The build
(`scripts/fetch-kronos-model.mjs --required`, wired into `vercel.json`) copies
them into `public/kronos-local/`, verifies each SHA-256, and the browser runs
them through `src/lib/kronosLocal/infer.js`.

That engine is DOM-free on purpose, so `server/kronosOnnx.js` imports the same
`LocalKronos` and drives it with onnxruntime-web's **Node** entry. No model code
is re-implemented here; only the plumbing around it.

Measured in this sandbox on the deployed graphs, 180-bar window, 23 bars out:

```
session load   753 ms
forecast       357 ms      (encode 63 · prefill 88 · generate 157 · per-bar 7 · decode 48)
peak RSS       331 MB
```

## Guarantees

- **Deterministic.** Sampling is seeded from `seriesKey(candles, predLen)`, so
  the same window yields the same bars on every instance. The 5-minute cache is
  sound because of it, not by luck.
- **Bounded.** One inference at a time per instance (serialised queue), and a
  wall-clock budget (`KRONOS_ONNX_BUDGET_MS`, default 20000) covering load +
  inference. Exceeding it is a coded failure, not a hung request.
- **Never a 500.** Every failure returns the labelled baseline with the code
  preserved (`LOCAL_GRAPHS_MISSING`, `LOCAL_LOAD_TIMEOUT`, `LOCAL_INFER_TIMEOUT`,
  `LOCAL_INFER_FAILED`, `LOCAL_BAD_OUTPUT`).
- **Contract-checked.** The output goes through the same `validateProjection`
  the worker's response must satisfy — including "the first predicted bar starts
  one interval after the last real bar".
- **Pathless.** `GET /api/forecast/status` reports counts and the model id,
  never an absolute path.

## Configuration

| env | default | meaning |
|-----|---------|---------|
| `KRONOS_ONNX_INFER` | `1` | `0` disables the in-process path entirely |
| `KRONOS_ONNX_DIR` | `<cwd>/public/kronos-local` | where the graphs live |
| `KRONOS_ONNX_BUDGET_MS` | `20000` | load + inference budget before the baseline wins |
| `KRONOS_WORKER_URL` | — | Python worker; when set and healthy it is tried first |

`vercel.json` pins `includeFiles` for `api/index.js` so the graphs and the ORT
wasm engine travel **inside** the function. Without that the build is green and
production falls back to the baseline — the failure mode is silent by design,
so the status endpoint's `local.available` is the thing to check after a deploy:

```bash
curl -s https://fbtswap.ir/api/forecast/status | jq '{provider, modelSource, local}'
```

## The reading

`readForecastReadiness` (`server/ai/dataRead.js`) has five verdicts now:

| verdict | when |
|---------|------|
| `ready` | the worker answered (`modelSource: "worker"`, verified) |
| `local` | the in-process model answered — the model ran, here |
| `degraded` | a worker was configured, answered before, and the breaker is open |
| `unverified` | configured but no successful inference yet |
| `baseline` | **no model path answered** — this is not Kronos |

`local` is not a synonym for `degraded`: a deployment that runs the real weights
in-process is serving the model, and saying otherwise would be as wrong as
calling the baseline "the model".

## Probes

```bash
npm run test:kronos-server     # 12 checks: ladder, labels, contract, readings, real bytes
npm run test:kronos-forecast   # 19 checks: worker ladder, breaker, cache, baseline
npm run test:kronos-local      # the browser engine against the reference Torch run
```

`test/kronos-server-onnx.test.mjs` skips its two real-inference cases when
`public/kronos-local/` is absent, exactly like `test/kronos-local-model.test.mjs`.
