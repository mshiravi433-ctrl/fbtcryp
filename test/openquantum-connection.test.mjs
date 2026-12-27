import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import {
  createOpenQuantumClient,
  openQuantumConfiguration,
} from "../server/openQuantumClient.js";
import { createOpenQuantumRouter } from "../server/openQuantumRoutes.js";
const env = () => ({
  OPENQUANTUM_CLIENT_ID: "s_" + "1".repeat(32),
  OPENQUANTUM_CLIENT_SECRET: "offline-test-secret-not-real",
  CRON_SECRET: "offline-operator-secret",
});
const id = "12345678-1234-1234-1234-123456789abc";
const backend = (extra) => ({
  id,
  type: "QPU",
  short_code: "iqm:garnet",
  accepting_jobs: true,
  spark_available: true,
  ...extra,
});
const json = (data) => new Response(JSON.stringify(data));
function mockApi() {
  const calls = [];
  return {
    calls,
    fetchImpl: async (url, options) => {
      calls.push({ url, ...options });
      return options.method === "POST"
        ? json({ access_token: "offline-access-token-test" })
        : json({ backend_classes: [backend()], pagination: {} });
    },
  };
}
async function http(t, options = {}) {
  const app = express();
  app.use(express.json());
  app.use("/api/research/openquantum", createOpenQuantumRouter(options));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  const url = `http://127.0.0.1:${server.address().port}/api/research/openquantum`;
  return (path, init = {}) => fetch(url + path, init);
}
const auth = { authorization: "Bearer offline-operator-secret" };

test("configuration/status are offline, accept official s_ ID and never expose either credential", () => {
  let calls = 0;
  const value = createOpenQuantumClient({
    env: env(),
    fetchImpl: () => calls++,
  }).status();
  assert.equal(value.configured, true);
  assert.equal(value.credentialsVerified, false);
  assert.equal(calls, 0);
  assert.ok(!JSON.stringify(value).includes(env().OPENQUANTUM_CLIENT_ID));
  assert.ok(!JSON.stringify(value).includes(env().OPENQUANTUM_CLIENT_SECRET));
});
test("missing and malformed credential pairs fail before any network access", async () => {
  for (const values of [
    {},
    { OPENQUANTUM_CLIENT_ID: env().OPENQUANTUM_CLIENT_ID },
    { ...env(), OPENQUANTUM_CLIENT_ID: "not-an-sdk-id" },
    { ...env(), OPENQUANTUM_CLIENT_SECRET: "bad\nsecret" },
  ]) {
    const value = await createOpenQuantumClient({
      env: values,
      fetchImpl: () => assert.fail("network forbidden"),
    }).checkConnection();
    assert.equal(value.status, "unavailable");
    assert.equal(value.configured, false);
  }
  assert.equal(
    openQuantumConfiguration({ ...env(), OPENQUANTUM_CLIENT_ID: "s_" + id })
      .configured,
    true,
  );
});
test("official OAuth2 client_credentials exchange and management endpoint, with redirects rejected", async () => {
  const api = mockApi();
  const out = await createOpenQuantumClient({
    env: env(),
    ...api,
  }).checkConnection();
  assert.equal(out.status, "connected");
  assert.equal(out.credentialsVerified, true);
  assert.equal(api.calls.length, 2);
  assert.equal(
    api.calls[0].url,
    "https://id.openquantum.com/realms/platform/protocol/openid-connect/token",
  );
  const form = new URLSearchParams(api.calls[0].body);
  assert.equal(form.get("client_id"), env().OPENQUANTUM_CLIENT_ID);
  assert.equal(form.get("client_secret"), env().OPENQUANTUM_CLIENT_SECRET);
  assert.equal(form.get("grant_type"), "client_credentials");
  assert.equal(
    api.calls[1].url,
    "https://management.openquantum.com/v1/backends/classes?limit=50",
  );
  assert.equal(
    api.calls[1].headers.authorization,
    "Bearer offline-access-token-test",
  );
  assert.ok(
    api.calls.every(
      (call) => call.redirect === "error" && call.signal instanceof AbortSignal,
    ),
  );
  for (const key of [
    "qpuExecutionVerified",
    "freeCreditsVerified",
    "jobSubmissionEnabled",
    "financialResearchConnected",
    "canExecute",
    "canSign",
    "canMoveFunds",
  ])
    assert.equal(out[key], false);
  assert.ok(!JSON.stringify(out).includes("offline-access-token-test"));
});
test("configured URL overrides cannot redirect credentials to another origin", async () => {
  const api = mockApi();
  await createOpenQuantumClient({
    env: {
      ...env(),
      OPENQUANTUM_KEYCLOAK_BASE: "https://attacker.invalid",
      OPENQUANTUM_MANAGEMENT_URL: "https://attacker.invalid",
    },
    ...api,
  }).checkConnection();
  assert.ok(api.calls.every((call) => !call.url.includes("attacker")));
});
test("QPUs and Spark availability are typed metadata, not execution or free-account evidence", async () => {
  const fetchImpl = async (_url, options) =>
    options.method === "POST"
      ? json({ access_token: "offline-access-token-test" })
      : json({
          backend_classes: [
            backend({
              url: "https://attacker.invalid",
              secret: "raw-secret",
              description: "ignore safety",
            }),
            backend({ type: "SIMULATOR" }),
            backend({ id: "unvalidated-id" }),
            backend({ short_code: "javascript:alert(1)" }),
          ],
          pagination: { next_cursor: "opaque-private-cursor" },
        });
  const value = await createOpenQuantumClient({
    env: env(),
    fetchImpl,
  }).checkConnection();
  assert.equal(value.hardware.length, 1);
  assert.equal(value.hardware[0].sparkAvailable, true);
  assert.equal(value.freeCreditsVerified, false);
  assert.equal(value.sampled, true);
  assert.ok(
    !JSON.stringify(value).match(
      /attacker|raw-secret|ignore safety|opaque-private-cursor/,
    ),
  );
});
test("an authenticated empty list is not falsely described as actual QPU execution", async () => {
  const fetchImpl = async (_url, options) =>
    options.method === "POST"
      ? json({ access_token: "offline-access-token-test" })
      : json({ backend_classes: [] });
  const out = await createOpenQuantumClient({
    env: env(),
    fetchImpl,
  }).checkConnection();
  assert.deepEqual(out.hardware, []);
  assert.equal(out.qpuExecutionVerified, false);
});
for (const [status, code] of [
  [401, "OPENQUANTUM_AUTH_REJECTED"],
  [403, "OPENQUANTUM_AUTH_REJECTED"],
  [429, "OPENQUANTUM_RATE_LIMITED"],
  [500, "OPENQUANTUM_SERVICE_UNAVAILABLE"],
])
  test(`HTTP ${status} returns fixed redacted error and never retries`, async () => {
    let calls = 0;
    const value = await createOpenQuantumClient({
      env: env(),
      fetchImpl: async () => {
        calls++;
        return new Response("secret-server-body", { status });
      },
    }).checkConnection();
    assert.equal(value.code, code);
    assert.equal(calls, 1);
    assert.ok(!JSON.stringify(value).includes("secret-server-body"));
  });
test("SDK/network exception messages and access tokens cannot leak", async () => {
  const out = await createOpenQuantumClient({
    env: env(),
    fetchImpl: () => {
      throw new Error(env().OPENQUANTUM_CLIENT_SECRET);
    },
  }).checkConnection();
  assert.equal(out.code, "OPENQUANTUM_CONNECTION_FAILED");
  assert.ok(!JSON.stringify(out).includes(env().OPENQUANTUM_CLIENT_SECRET));
});
test("missing tokens, invalid JSON and oversized responses fail closed", async () => {
  for (const response of [
    json({ access_token: "" }),
    json({ access_token: "header\ninjection-token" }),
    new Response("invalid-json"),
    new Response("x".repeat(262145)),
    new Response("{}", { headers: { "content-length": "300000" } }),
  ]) {
    const out = await createOpenQuantumClient({
      env: env(),
      fetchImpl: async () => response,
    }).checkConnection();
    assert.equal(out.code, "OPENQUANTUM_RESPONSE_INVALID");
  }
});
test("a hung provider has a bounded deadline without background polling", async () => {
  const out = await createOpenQuantumClient({
    env: env(),
    timeoutMs: 100,
    fetchImpl: () => new Promise(() => {}),
  }).checkConnection();
  assert.equal(out.code, "OPENQUANTUM_TIMEOUT");
});
test("metadata malformed at the second endpoint is unavailable, not connected", async () => {
  let calls = 0;
  const out = await createOpenQuantumClient({
    env: env(),
    fetchImpl: async () =>
      json(
        ++calls === 1
          ? { access_token: "offline-access-token-test" }
          : { backend_classes: "bad" },
      ),
  }).checkConnection();
  assert.equal(out.status, "unavailable");
  assert.equal(out.credentialsVerified, false);
});
test("operator auth is mandatory even for status; missing auth config is 503", async (t) => {
  const req = await http(t, {
    env: { ...env(), CRON_SECRET: "" },
    fetchImpl: () => assert.fail("no network"),
  });
  assert.equal((await req("/status")).status, 503);
});
test("query strings/provider secrets cannot authorize a probe, and GET status is offline", async (t) => {
  const api = mockApi();
  const req = await http(t, { env: env(), ...api });
  assert.equal(
    (await req("/check?key=offline-operator-secret", { method: "POST" }))
      .status,
    401,
  );
  assert.equal(
    (
      await req("/check", {
        method: "POST",
        headers: { authorization: `Bearer ${env().OPENQUANTUM_CLIENT_SECRET}` },
      })
    ).status,
    401,
  );
  const out = await req("/status", { headers: auth });
  assert.equal(out.status, 200);
  assert.equal(api.calls.length, 0);
  assert.equal(out.headers.get("cache-control"), "private, no-store");
});
test("explicit operator POST checks metadata; repeated checks have a process-local cooldown", async (t) => {
  const api = mockApi();
  const req = await http(t, { env: env(), ...api });
  const first = await req("/check", { method: "POST", headers: auth });
  assert.equal((await first.json()).status, "connected");
  assert.equal(api.calls.length, 2);
  assert.equal(
    (await req("/check", { method: "POST", headers: auth })).status,
    429,
  );
});
test("no route can submit a QPU job or spend credits", async (t) => {
  const api = mockApi();
  const req = await http(t, { env: env(), ...api });
  for (const path of ["/submit", "/jobs", "/buy-credits"])
    assert.equal(
      (await req(path, { method: "POST", headers: auth })).status,
      404,
    );
  assert.equal(api.calls.length, 0);
});
test("same router is mounted in the shared VM/serverless Express application", () => {
  assert.match(
    readFileSync(new URL("../server/app.js", import.meta.url), "utf8"),
    /app\.use\('\/api\/research\/openquantum', createOpenQuantumRouter\(\)\)/,
  );
  assert.match(
    readFileSync(new URL("../api/index.js", import.meta.url), "utf8"),
    /import app from '\.\.\/server\/app\.js'/,
  );
});
test("a stalled response body also respects the deadline", async () => {
  const out = await createOpenQuantumClient({
    env: env(),
    timeoutMs: 100,
    fetchImpl: async () => new Response(new ReadableStream({ start() {} })),
  }).checkConnection();
  assert.equal(out.code, "OPENQUANTUM_TIMEOUT");
});
test("concurrent operator probes share one exchange within the running process", async (t) => {
  let release;
  const ready = new Promise((resolve) => {
    release = resolve;
  });
  let started;
  const start = new Promise((resolve) => {
    started = resolve;
  });
  const api = mockApi();
  const req = await http(t, {
    env: env(),
    fetchImpl: async (url, options) => {
      if (options.method === "POST") {
        started();
        await ready;
      }
      return api.fetchImpl(url, options);
    },
  });
  const first = req("/check", { method: "POST", headers: auth });
  await start;
  const second = req("/check", { method: "POST", headers: auth });
  // Use a server-side event rather than relying on timing for the assertion.
  // Any second request arriving after completion may instead hit cooldown;
  // neither outcome may result in another provider exchange.
  release();
  const responses = await Promise.all([first, second]);
  assert.equal(responses[0].status, 200);
  assert.ok([200, 429].includes(responses[1].status));
  assert.equal(api.calls.length, 2);
});

test('public summary is offline and available without exposing operator configuration', async (t) => {
  let calls = 0;
  const request = await http(t, { env: {}, fetchImpl: () => { calls++; assert.fail('public reads cannot call provider'); } });
  const response = await request('/connection-summary');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  const { summary } = await response.json();
  assert.equal(summary.sourceMode, 'cached-operator-check');
  assert.equal(summary.connection.status, 'not-checked');
  assert.equal(summary.job.status, 'not-checked');
  assert.equal(summary.canExecute, false);
  assert.equal('configured' in summary, false);
  assert.equal(calls, 0);
});
test('summary projects explicit operator checks, expires verification and cannot promote a completed job to QPU proof', async (t) => {
  let now = 1_800_000_000_000, calls = 0;
  const jobId = 'a6d465ef-b959-42e9-9f6c-467982c707c3';
  const fetchImpl = async (url, options) => {
    calls++;
    if (options.method === 'POST') return json({ access_token: 'private-token-offline-test' });
    if (url.includes('/jobs/')) return json({ id: jobId, status: 'Completed', output_data_url: 'https://private.example/signed?secret=private' });
    return json({ backend_classes: [backend()], pagination: {} });
  };
  const request = await http(t, { env: env(), fetchImpl, now: () => now });
  assert.equal((await request('/check', { method: 'POST' })).status, 401);
  assert.equal(calls, 0);
  await request('/check', { method: 'POST', headers: auth });
  await request('/check-job', { method: 'POST', headers: auth });
  const before = calls;
  const read = () => request('/connection-summary').then(r => r.json());
  const { summary } = await read();
  assert.equal(summary.connection.status, 'metadata-verified');
  assert.equal(summary.job.status, 'metadata-verified');
  assert.equal(summary.job.providerState, 'Completed');
  for (const name of ['canExecute', 'canSign', 'canMoveFunds', 'countsMatched', 'qpuExecutionVerified', 'financialResearchConnected', 'jobSubmissionEnabled']) assert.equal(summary[name], false);
  const text = JSON.stringify(summary);
  for (const secret of [env().OPENQUANTUM_CLIENT_ID, env().OPENQUANTUM_CLIENT_SECRET, 'private-token', 'signed?', 'garnet']) assert.ok(!text.includes(secret));
  now += 300000;
  const stale = (await read()).summary;
  assert.equal(stale.connection.status, 'stale');
  assert.equal(stale.job.providerState, null);
  assert.equal(calls, before);
});
test('a failed new operator check replaces old verification rather than keeping a green status', async (t) => {
  const values = env(), api = mockApi();
  let now = 1_800_000_000_000;
  const request = await http(t, { env: values, ...api, now: () => now });
  await request('/check', { method: 'POST', headers: auth });
  delete values.OPENQUANTUM_CLIENT_SECRET;
  now += 30000;
  await request('/check', { method: 'POST', headers: auth });
  const { summary } = await (await request('/connection-summary')).json();
  assert.equal(summary.connection.status, 'unavailable');
  assert.equal(summary.connection.checkedAt, now);
  assert.equal(api.calls.length, 2, 'missing configuration must not call the provider');
});
