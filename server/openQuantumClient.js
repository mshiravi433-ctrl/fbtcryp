// Server-only metadata adapter, following openquantum-sdk 1.2.3 contracts.
// No scheduler, job submission, billing, saved accounts or configurable origins.
const TOKEN_URL =
  "https://id.openquantum.com/realms/platform/protocol/openid-connect/token";
const BACKENDS_URL =
  "https://management.openquantum.com/v1/backends/classes?limit=50";
const ID = /^s_(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const SHORT_CODE = /^[a-z0-9_-]{1,40}:[a-z0-9_-]{1,80}$/i;
export function openQuantumConfiguration(env = process.env) {
  if (!env.OPENQUANTUM_CLIENT_ID || !env.OPENQUANTUM_CLIENT_SECRET)
    return { configured: false, code: "OPENQUANTUM_CREDENTIALS_MISSING" };
  if (
    !ID.test(env.OPENQUANTUM_CLIENT_ID) ||
    !/^[\x21-\x7e]{16,512}$/.test(env.OPENQUANTUM_CLIENT_SECRET)
  )
    return { configured: false, code: "OPENQUANTUM_CREDENTIALS_INVALID" };
  return { configured: true, code: "OPENQUANTUM_NOT_CHECKED" };
}
export function openQuantumStatus(env = process.env) {
  return {
    schema: "fbt.openquantum-connection.v1",
    provider: "openquantum",
    ...openQuantumConfiguration(env),
    status: "not-checked",
    credentialsVerified: false,
    qpuExecutionVerified: false,
    freeCreditsVerified: false,
    jobSubmissionEnabled: false,
    financialResearchConnected: false,
    canExecute: false,
    canSign: false,
    canMoveFunds: false,
  };
}
async function boundedJson(fetchImpl, url, options, timeoutMs) {
  const controller = new AbortController();
  let timer;
  let reader;
  const run = async () => {
    const response = await fetchImpl(url, {
      ...options,
      redirect: "error",
      signal: controller.signal,
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      throw new Error(
        response.status === 401 || response.status === 403
          ? "OPENQUANTUM_AUTH_REJECTED"
          : response.status === 429
            ? "OPENQUANTUM_RATE_LIMITED"
            : "OPENQUANTUM_SERVICE_UNAVAILABLE",
      );
    }
    if (Number(response.headers.get("content-length")) > 262144)
      throw new Error("OPENQUANTUM_RESPONSE_INVALID");
    reader = response.body?.getReader();
    if (!reader) throw new Error("OPENQUANTUM_RESPONSE_INVALID");
    const chunks = [];
    let size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 262144) throw new Error("OPENQUANTUM_RESPONSE_INVALID");
      chunks.push(value);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      throw new Error("OPENQUANTUM_RESPONSE_INVALID");
    }
  };
  try {
    return await Promise.race([
      run(),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error("OPENQUANTUM_TIMEOUT"));
        }, timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    controller.abort();
    if (reader) void reader.cancel().catch(() => {});
  }
}
// Exported for trusted server callers and offline contract tests, not browsers.
export function createOpenQuantumClient({
  env = process.env,
  fetchImpl = globalThis.fetch,
  timeoutMs = 4000,
} = {}) {
  const deadline = Number.isFinite(timeoutMs)
    ? Math.max(100, Math.min(5000, timeoutMs))
    : 4000;
  return {
    status: () => openQuantumStatus(env),
    async checkConnection() {
      const base = openQuantumStatus(env);
      if (!base.configured) return { ...base, status: "unavailable" };
      // Capture the pair once; a concurrent rotation cannot mix two identities.
      const clientId = env.OPENQUANTUM_CLIENT_ID;
      const secret = env.OPENQUANTUM_CLIENT_SECRET;
      try {
        const auth = await boundedJson(
          fetchImpl,
          TOKEN_URL,
          {
            method: "POST",
            headers: {
              "content-type": "application/x-www-form-urlencoded",
              accept: "application/json",
            },
            body: new URLSearchParams({
              grant_type: "client_credentials",
              client_id: clientId,
              client_secret: secret,
            }).toString(),
          },
          deadline,
        );
        if (
          typeof auth?.access_token !== "string" ||
          auth.access_token.length < 16 ||
          auth.access_token.length > 16384 ||
          /\s/.test(auth.access_token)
        )
          throw new Error("OPENQUANTUM_RESPONSE_INVALID");
        const data = await boundedJson(
          fetchImpl,
          BACKENDS_URL,
          {
            method: "GET",
            headers: {
              authorization: `Bearer ${auth.access_token}`,
              accept: "application/json",
            },
          },
          deadline,
        );
        if (!Array.isArray(data?.backend_classes))
          throw new Error("OPENQUANTUM_RESPONSE_INVALID");
        // Project exact identifiers and typed metadata only. Never return a raw
        // provider description, URL, credential, token, org balance or DTO.
        const hardware = data.backend_classes
          .slice(0, 50)
          .filter(
            (row) =>
              row &&
              row.type === "QPU" &&
              UUID.test(row.id || "") &&
              SHORT_CODE.test(row.short_code || ""),
          )
          .map((row) => ({
            id: row.id,
            shortCode: row.short_code,
            acceptingJobs:
              typeof row.accepting_jobs === "boolean"
                ? row.accepting_jobs
                : null,
            sparkAvailable:
              typeof row.spark_available === "boolean"
                ? row.spark_available
                : null,
          }));
        return {
          ...base,
          status: "connected",
          code: "OPENQUANTUM_METADATA_VERIFIED_NO_JOB_SUBMITTED",
          credentialsVerified: true,
          at: Date.now(),
          hardware,
          sampled:
            data.backend_classes.length > 50 ||
            Boolean(data.pagination?.next_cursor),
        };
      } catch (error) {
        const codes = new Set([
          "OPENQUANTUM_AUTH_REJECTED",
          "OPENQUANTUM_RATE_LIMITED",
          "OPENQUANTUM_SERVICE_UNAVAILABLE",
          "OPENQUANTUM_RESPONSE_INVALID",
          "OPENQUANTUM_TIMEOUT",
        ]);
        return {
          ...base,
          status: "unavailable",
          code: codes.has(error?.message)
            ? error.message
            : "OPENQUANTUM_CONNECTION_FAILED",
        };
      }
    },
  };
}
