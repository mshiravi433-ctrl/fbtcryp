import { Router } from "express";
import { createHash, timingSafeEqual } from "node:crypto";
import { createOpenQuantumClient } from "./openQuantumClient.js";
import { openQuantumSummary } from "./openQuantumSummary.js";
import { loadPublishedBellResult } from "./openQuantumResult.js";

// Connection endpoints are operator-only. A browser visit or AI request never sends
// credentials to a provider; only an explicit authenticated POST checks metadata.
export function createOpenQuantumRouter({
  env = process.env,
  fetchImpl = globalThis.fetch,
  timeoutMs,
  cooldownMs = 30000,
  resultLoader = loadPublishedBellResult,
  now = Date.now,
} = {}) {
  const router = Router();
  const snapshots = { connection: null, job: null };
  // Browser reads cannot trigger OAuth, polling, job submission or spend.
  router.get('/connection-summary', (_req, res) => {
    res.set('cache-control', 'no-store');
    return res.json({ ok: true, summary: openQuantumSummary({ ...snapshots, now: now() }) });
  });
  // Public diagnostic read: no provider call, credentials, polling or submission.
  router.get("/result", (_req, res) => {
    res.set("cache-control", "no-store");
    try {
      return res.json({ ok: true, result: resultLoader() });
    } catch {
      return res
        .status(503)
        .json({ ok: false, code: "QUANTUM_RESULT_UNAVAILABLE" });
    }
  });
  const client = createOpenQuantumClient({ env, fetchImpl, timeoutMs });
  const checks = new Map();
  router.use((req, res, next) => {
    res.set("cache-control", "private, no-store");
    if (!env.CRON_SECRET)
      return res
        .status(503)
        .json({ ok: false, code: "OPERATOR_AUTH_NOT_CONFIGURED" });
    const supplied = req.get("authorization") || "";
    if (supplied.length > 1024 || !/^Bearer\s+\S+$/i.test(supplied))
      return res
        .status(401)
        .json({ ok: false, code: "OPERATOR_AUTH_REQUIRED" });
    const digest = (value) => createHash("sha256").update(value).digest();
    if (
      !timingSafeEqual(
        digest(supplied.replace(/^Bearer\s+/i, "")),
        digest(env.CRON_SECRET),
      )
    )
      return res
        .status(401)
        .json({ ok: false, code: "OPERATOR_AUTH_REQUIRED" });
    next();
  });
  router.get("/status", (_req, res) => res.json(client.status()));
  router.post(["/check", "/check-job"], async (req, res) => {
    const operation =
      req.path === "/check-job" ? "readSelectedJob" : "checkConnection";
    if (!checks.has(operation))
      checks.set(operation, { inFlight: null, nextCheckAt: 0 });
    const slot = checks.get(operation);
    try {
      if (!slot.inFlight && now() < slot.nextCheckAt)
        return res
          .status(429)
          .json({ ok: false, code: "OPERATOR_CHECK_COOLDOWN" });
      if (!slot.inFlight) {
        slot.nextCheckAt =
          now() +
          Math.max(30000, Number.isFinite(cooldownMs) ? cooldownMs : 30000);
        slot.inFlight = client[operation]().then(value => {
          snapshots[operation === 'readSelectedJob' ? 'job' : 'connection'] = { value, checkedAt: now() };
          return value;
        }).finally(() => {
          slot.inFlight = null;
        });
      }
      return res.json(await slot.inFlight);
    } catch {
      return res
        .status(503)
        .json({ ok: false, code: "OPENQUANTUM_CONNECTION_FAILED" });
    }
  });
  return router;
}
