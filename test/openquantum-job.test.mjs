import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { createOpenQuantumClient } from "../server/openQuantumClient.js";
import { createOpenQuantumRouter } from "../server/openQuantumRoutes.js";
import { SELECTED_OPENQUANTUM_JOB_ID as id } from "../src/lib/quantum/selectedJob.js";
import { loadPublishedBellResult } from "../server/openQuantumResult.js";
const env = {
  OPENQUANTUM_CLIENT_ID: "s_" + "1".repeat(32),
  OPENQUANTUM_CLIENT_SECRET: "offline-secret-not-a-real-key",
  CRON_SECRET: "offline-operator",
};
const job = (extra) => ({
  id,
  status: "Completed",
  output_data_url: "https://private.example/result?token=secret",
  name: "private-job-name",
  message: "untrusted-error",
  ...extra,
});
function mock(data = job()) {
  const calls = [];
  return {
    calls,
    fetchImpl: async (url, options) => {
      calls.push({ url, ...options });
      return new Response(
        JSON.stringify(
          calls.length % 2 === 1
            ? { access_token: "offline-access-token-for-tests" }
            : data,
        ),
      );
    },
  };
}
test("supplied job ID is exact; public import association does not falsely verify counts", () => {
  assert.equal(id, "a6d465ef-b959-42e9-9f6c-467982c707c3");
  const r = loadPublishedBellResult();
  assert.equal(r.jobIdReportedByUser, id);
  assert.equal(r.jobId, null);
  assert.equal(r.providerMetadataVerified, false);
});
test("existing job read uses OAuth then only the fixed scheduler GET; no output URL follow or disclosure", async () => {
  const api = mock();
  const result = await createOpenQuantumClient({
    env,
    ...api,
  }).readSelectedJob();
  assert.equal(api.calls.length, 2);
  assert.equal(
    api.calls[0].url,
    "https://id.openquantum.com/realms/platform/protocol/openid-connect/token",
  );
  assert.equal(
    api.calls[1].url,
    `https://scheduler.openquantum.com/v1/jobs/${id}`,
  );
  assert.equal(api.calls[1].method, "GET");
  assert.equal(api.calls[1].redirect, "error");
  assert.equal(result.status, "Completed");
  assert.equal(result.providerMetadataVerified, true);
  assert.equal(result.outputAvailable, true);
  for (const key of [
    "qpuExecutionVerified",
    "countsMatched",
    "canExecute",
    "canSign",
    "canMoveFunds",
    "financialResearchConnected",
    "jobSubmissionEnabled",
  ])
    assert.equal(result[key], false);
  const text = JSON.stringify(result);
  for (const secret of [
    "private-job-name",
    "untrusted-error",
    "private.example",
    "access-token",
    env.OPENQUANTUM_CLIENT_SECRET,
    env.OPENQUANTUM_CLIENT_ID,
  ])
    assert.ok(!text.includes(secret));
});
for (const status of [
  "Pending",
  "Queued",
  "Running",
  "Completed",
  "Failed",
  "Canceled",
]) {
  test(`projects only known provider status ${status}`, async () => {
    const api = mock(job({ status }));
    assert.equal(
      (await createOpenQuantumClient({ env, ...api }).readSelectedJob()).status,
      status,
    );
  });
}
test("mismatched ID and arbitrary response fields fail closed", async () => {
  for (const data of [
    null,
    {},
    job({ id: "another-job" }),
    job({ status: "Completed<script>" }),
  ]) {
    const r = await createOpenQuantumClient({
      env,
      ...mock(data),
    }).readSelectedJob();
    assert.equal(r.providerMetadataVerified, false);
    assert.equal(r.code, "OPENQUANTUM_RESPONSE_INVALID");
  }
});
test("missing credentials do not read chat files, contact the network or return imported counts as live", async () => {
  const r = await createOpenQuantumClient({
    env: {},
    fetchImpl: () => assert.fail("no network"),
  }).readSelectedJob();
  assert.equal(r.code, "OPENQUANTUM_CREDENTIALS_MISSING");
  assert.equal(r.counts, undefined);
  assert.equal(r.providerMetadataVerified, false);
});
test("auth failures and timeouts expose no upstream messages", async () => {
  const r = await createOpenQuantumClient({
    env,
    fetchImpl: async () => new Response("private-message", { status: 403 }),
  }).readSelectedJob();
  assert.equal(r.code, "OPENQUANTUM_AUTH_REJECTED");
  const stalled = await createOpenQuantumClient({
    env,
    timeoutMs: 100,
    fetchImpl: async () => new Response(new ReadableStream({ start() {} })),
  }).readSelectedJob();
  assert.equal(stalled.code, "OPENQUANTUM_TIMEOUT");
});
test("operator route requires auth, ignores request job/URL, and cooldown is independent from metadata check", async (t) => {
  const api = mock();
  const app = express();
  app.use("/q", createOpenQuantumRouter({ env, ...api }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  const url = `http://127.0.0.1:${server.address().port}/q`;
  assert.equal(
    (await fetch(url + "/check-job", { method: "POST" })).status,
    401,
  );
  assert.equal(api.calls.length, 0);
  const headers = { authorization: "Bearer offline-operator" };
  const first = await fetch(
    url + "/check-job?job=another&url=http://127.0.0.1",
    { method: "POST", headers },
  );
  assert.equal((await first.json()).jobId, id);
  assert.equal(
    api.calls[1].url,
    `https://scheduler.openquantum.com/v1/jobs/${id}`,
  );
  assert.equal(
    (await fetch(url + "/check-job", { method: "POST", headers })).status,
    429,
  );
  assert.equal(api.calls.length, 2);
  // Different operation must not return the in-flight/cached job DTO.
  const check = await fetch(url + "/check", { method: "POST", headers });
  assert.notEqual((await check.json()).schema, "fbt.openquantum-job.v1");
});
