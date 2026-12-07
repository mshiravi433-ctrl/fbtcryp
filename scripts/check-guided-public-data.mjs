/* Bounded GET-only operational probe. Never reads wallet addresses or secrets.
 * Run on the host being checked: node scripts/check-guided-public-data.mjs
 * Output is intentionally metadata/counts, not upstream response bodies. */
import { pathToFileURL } from "node:url";
import {
  guidedTemporalState,
  guidedTimestamp,
} from "../src/lib/intent-ai/guidedReadQuality.js";
export const PUBLIC_READ_PATHS = [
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
  if (Array.isArray(data?.products))
    counts.sandboxProducts = data.products.filter(
      (p) => p?.sandbox === true,
    ).length;
  if (path.includes("/signals/") && data?.breadth?.total === 0)
    quality = "unavailable";
  return {
    path,
    http,
    quality,
    counts,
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
  const results = await probePublicData(process.argv[2]);
  console.log(
    JSON.stringify(
      {
        scope:
          "public GET readers only; not wallet, quote, signing or production deployment verification",
        at: new Date().toISOString(),
        results,
      },
      null,
      2,
    ),
  );
  if (results.some((r) => r.quality === "unavailable")) process.exitCode = 1;
}
