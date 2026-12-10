/* Bounded GET-only operational probe. Never reads wallet addresses or secrets.
 * Run on the host being checked: node scripts/check-guided-public-data.mjs
 * Output is intentionally metadata/counts, not upstream response bodies. */
import { pathToFileURL } from "node:url";
import {
  guidedTemporalState,
  guidedTimestamp,
} from "../src/lib/intent-ai/guidedReadQuality.js";
export const PUBLIC_READ_PATHS = [
  "/api/version",
  "/api/solana/assets",
  "/api/v1/futures/markets?provider=drift",
  "/api/v1/futures/markets?provider=ostium",
  "/api/signals/pulse",
  "/api/yields",
  "/api/insurance/capabilities",
  "/api/insurance/products",
];
export function summarizePublicRead(path, payload, http) {
  const data = payload?.data ?? payload;
  let quality =
    http >= 200 && http < 300
      ? guidedTemporalState(
          payload,
          path.includes("/yields") ? 2 * 3600000 : 300000,
        )
      : "unavailable";
  const counts = {};
  for (const key of [
    "equities",
    "commodities",
    "markets",
    "pools",
    "products",
  ]) {
    if (Array.isArray(data?.[key])) {
      counts[key] = data[key].length;
      if (!data[key].length && quality === "observed") quality = "partial";
    }
  }
  let readiness = "read-only-evidence";
  if (path.endsWith("/capabilities") && Array.isArray(data?.liveProviders)) {
    counts.configuredLiveProviders = data.liveProviders.length;
    readiness = data.liveProviders.length
      ? "live-providers-listed-not-coverage"
      : "no-live-provider-listed";
    if (!data.liveProviders.length && quality === "observed")
      quality = "partial";
  }
  if (Array.isArray(data?.products)) {
    counts.sandboxProducts = data.products.filter(
      (p) => p?.sandbox === true,
    ).length;
    counts.liveProducts = data.products.filter(
      (p) => p?.sandbox !== true && p?.providerStatus === "LIVE",
    ).length;
    readiness = counts.liveProducts
      ? "live-products-listed-not-coverage"
      : counts.sandboxProducts
        ? "sandbox-only"
        : "no-live-products";
    if (!counts.liveProducts && quality === "observed") quality = "partial";
  }
  if (path.includes("/signals/") && data?.breadth?.total === 0)
    quality = "unavailable";
  return {
    path,
    http,
    quality,
    counts,
    readiness,
    ...(path === "/api/version"
      ? {
          runtimeCommit: /^[0-9a-f]{40}$/i.test(data?.commit || "")
            ? data.commit
            : null,
        }
      : {}),
    sourceAt: guidedTimestamp(
      data?.at ?? payload?.meta?.generatedAt ?? payload?.timestamp,
    ),
    executionVerified: false,
  };
}
export async function probePublicData(
  base = "http://127.0.0.1:8787",
  fetcher = fetch,
) {
  return Promise.all(
    PUBLIC_READ_PATHS.map(async (path) => {
      const started = Date.now();
      try {
        const response = await fetcher(new URL(path, base), {
          method: "GET",
          signal: AbortSignal.timeout(22000),
          headers: { accept: "application/json" },
        });
        const result = summarizePublicRead(
          path,
          await response.json(),
          response.status,
        );
        return { ...result, durationMs: Date.now() - started };
      } catch {
        return {
          path,
          quality: "unavailable",
          code: "READ_FAILED_OR_TIMEOUT",
          executionVerified: false,
          durationMs: Date.now() - started,
        };
      }
    }),
  );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const expected = process.argv[3] || null;
  if (expected && !/^[0-9a-f]{7,40}$/i.test(expected))
    throw new Error("Expected commit must be a 7-40 digit Git hex revision.");
  const results = await probePublicData(process.argv[2]);
  const running = results.find((r) => r.path === "/api/version")?.runtimeCommit;
  const apiRevisionMatches = expected
    ? !!running && running.toLowerCase().startsWith(expected.toLowerCase())
    : null;
  console.log(
    JSON.stringify(
      {
        scope:
          "public GET readers only; not wallet, quote, signing or production deployment verification",
        at: new Date().toISOString(),
        results,
        deployment: {
          expectedCommit: expected,
          apiRevisionMatches,
          frontendVerified: false,
        },
      },
      null,
      2,
    ),
  );
  if (
    results.some((r) => r.quality !== "observed") ||
    apiRevisionMatches === false
  )
    process.exitCode = 1;
}
