import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  analyzeBellCounts,
  parseBellCounts,
} from "../src/lib/quantum/bellCounts.js";
import { loadPublishedBellResult } from "../server/openQuantumResult.js";
import { createOpenQuantumRouter } from "../server/openQuantumRoutes.js";
import { readQuantumResearch } from "../server/researchSensorRuntime.js";
const counts = { "00": 66, "01": 8, 10: 2, 11: 52 };

test("published user counts are the original 128 shots, not generated evidence", () => {
  const result = loadPublishedBellResult();
  assert.deepEqual(result.counts, counts);
  assert.equal(result.shots, 128);
  assert.equal(result.equalBitFraction, 118 / 128);
  assert.equal(result.unequalBitFraction, 10 / 128);
  assert.equal(result.uniqueStates, 4);
  assert.ok(result.entropyBits > 1.35 && result.entropyBits < 1.37);
  assert.equal(result.sourceMode, "published-user-import");
  assert.equal(
    result.rawCountsSha256,
    createHash("sha256")
      .update(
        readFileSync(
          new URL("../quantum/results/bell-smoke-counts.json", import.meta.url),
        ),
      )
      .digest("hex"),
  );
});
test("counts never verify credentials, job provenance, entanglement, a financial vote or execution", () => {
  const r = loadPublishedBellResult();
  for (const key of [
    "qpuExecutionVerified",
    "entanglementVerified",
    "quantumAdvantageClaimed",
    "financialResearchConnected",
    "changesCouncilVerdict",
    "jobSubmissionEnabled",
    "canExecute",
    "canSign",
    "canMoveFunds",
    "providerMetadataVerified",
  ])
    assert.equal(r[key], false);
  assert.equal(r.jobId, null);
  assert.equal(r.backend, null);
  assert.equal(r.executedAt, null);
  assert.equal(r.probability, undefined);
  assert.equal(r.direction, undefined);
});
test("missing outcomes are zero counts, never missing shots; single-state imports remain descriptive", () => {
  const result = analyzeBellCounts({ "00": 1 });
  assert.deepEqual(result.counts, { "00": 1, "01": 0, 10: 0, 11: 0 });
  assert.equal(result.equalBitFraction, 1);
  assert.equal(result.entanglementVerified, false);
});
test("rejects credentials, extra fields, other bit widths, strings, fractions, negatives, zero shots and unsafe totals", () => {
  for (const raw of [
    null,
    [],
    {},
    { apikey: "do-not-display-or-publish" },
    { ...counts, apikey: "do-not-display" },
    { counts },
    { "000": 10 },
    { "00": "128" },
    { "00": true },
    { "00": null },
    { "00": 1.5 },
    { "00": -1 },
    { "00": 0 },
    { "00": NaN },
    { "00": Infinity },
    { "00": 1000001 },
    { "00": 600000, 11: 600000 },
  ]) {
    assert.throws(() => analyzeBellCounts(raw), /^Error: COUNTS_INVALID$/);
  }
  assert.throws(() => parseBellCounts("{invalid"), /^Error: COUNTS_INVALID$/);
  assert.throws(
    () => parseBellCounts(" ".repeat(32769)),
    /^Error: COUNTS_INVALID$/,
  );
  assert.throws(
    () => parseBellCounts('{"__proto__": 1}'),
    /^Error: COUNTS_INVALID$/,
  );
});
async function http(t, options = {}) {
  const app = express();
  app.use(
    "/api/research/openquantum",
    createOpenQuantumRouter({
      env: {},
      fetchImpl: () => assert.fail("Public result must not contact a provider"),
      ...options,
    }),
  );
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  return (path, init) =>
    fetch(
      `http://127.0.0.1:${server.address().port}/api/research/openquantum${path}`,
      init,
    );
}
test("shared application router exposes the diagnostic without operator or provider credentials", async (t) => {
  const req = await http(t);
  const response = await req("/result");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.result.shots, 128);
  assert.equal(body.result.qpuExecutionVerified, false);
  assert.equal((await req("/status")).status, 503);
});
test("public result ignores arbitrary job, file and URL query parameters", async (t) => {
  const req = await http(t);
  const response = await req(
    "/result?path=/etc/passwd&url=http://127.0.0.1&job=anything",
  );
  assert.equal((await response.json()).result.shots, 128);
});
test("failed artifact load fails closed without leaking an error or a fabricated result", async (t) => {
  const req = await http(t, {
    resultLoader: () => {
      throw Error("private-path-secret");
    },
  });
  const response = await req("/result");
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    ok: false,
    code: "QUANTUM_RESULT_UNAVAILABLE",
  });
});
test("public result cannot submit, upload, synchronize a provider job, or spend credits", async (t) => {
  const req = await http(t);
  for (const path of ["/result", "/submit", "/sync", "/jobs", "/buy-credits"]) {
    const response = await req(path, { method: "POST" });
    assert.notEqual(response.status, 200);
  }
});
test("the financial sensor refuses Bell counts even if trusted code attempts to supply them", async () => {
  const result = await readQuantumResearch(
    { assets: ["BTC"] },
    { source: async () => loadPublishedBellResult() },
  );
  assert.equal(result.status, "unavailable");
  assert.equal(result.canExecute, false);
  assert.equal(result.code, "QUANTUM_PATCH_INVALID_OR_SOURCE_FAILED");
});
