import { boundedRead, observedChart } from "./guidedFinanceData.js";

/** Reference-series arithmetic only, not the P&L of a Solana mint or account.
 * Same chart adapter as the asset page. Unknown identities never get a chart. */
export function summarizeInstrumentHistory(rows, { now = Date.now() } = {}) {
  if (!Array.isArray(rows)) throw Error("HISTORY_ARRAY_REQUIRED");
  const points = observedChart(rows).filter((p) => p.t <= now + 60000);
  const unique = new Map();
  for (const p of points) {
    if (unique.has(p.t) && unique.get(p.t) !== p.p)
      throw Error("CONFLICTING_HISTORY_POINT");
    unique.set(p.t, p.p);
  }
  const series = [...unique].map(([t, p]) => ({ t, p }));
  const first = series[0],
    last = series.at(-1);
  if (
    series.length < 10 ||
    !first ||
    last.t - first.t < 7 * 86400000 ||
    now - last.t > 36 * 3600000
  )
    throw Error("INSUFFICIENT_OR_STALE_REFERENCE_HISTORY");
  let peak = first.p,
    drawdown = 0;
  for (const { p } of series) {
    peak = Math.max(peak, p);
    drawdown = Math.min(drawdown, (p / peak - 1) * 100);
  }
  return {
    periodChangePct: (last.p / first.p - 1) * 100,
    sampledDrawdownPct: drawdown,
    sampleCount: series.length,
    spanDays: (last.t - first.t) / 86400000,
    periodStart: first.t,
    periodEnd: last.t,
    at: last.t,
    points: series,
  };
}
export async function enrichGuidedInstrumentHistory(
  data,
  report,
  { reader, locale = "en", loaders = {}, now = Date.now() } = {},
) {
  if (!["equityGold", "equities"].includes(reader) || !data) return;
  const fa = locale.startsWith("fa"),
    bucket = reader === "equityGold" ? "commodities" : "equities";
  const assets = (Array.isArray(data[bucket]) ? data[bucket] : [])
    .filter(
      (a) =>
        typeof a.referenceId === "string" &&
        /^[a-z0-9-]{1,90}$/.test(a.referenceId),
    )
    .slice(0, 2);
  await Promise.all(
    assets.map(async (a) => {
      const name = `asset-reference-history:${a.symbol}`;
      try {
        const rows = await boundedRead(
          () =>
            loaders.assetHistory
              ? loaders.assetHistory({ id: a.referenceId, days: 30 })
              : import("../api.js").then((api) =>
                  api.getChart(a.referenceId, 30),
                ),
          7000,
        );
        const h = summarizeInstrumentHistory(rows, { now });
        const label = fa
          ? `${a.symbol} — تاریخچه مرجع ${a.referenceId}؛ نه بازده توکن این شبکه یا حساب شما`
          : `${a.symbol} — ${a.referenceId} reference history, not this chain token’s or your account’s return`;
        const { points, ...stats } = h;
        a.referenceHistory = {
          name: label,
          ...stats,
          source: `FBT /chart/${a.referenceId} (CoinGecko reference identity)`,
          note: fa
            ? "تغییر از اولین تا آخرین مشاهده همین بازه است، نه دقیقاً ۳۰ روز. افت اوج تا کف فقط از نمونه‌های موجود است و افت بین نمونه‌ها را نمی‌بیند. این تاریخچه ممکن است دارایی مرجع باشد، نه همان mint سولانا."
            : "Change is first-to-last over the displayed interval, not necessarily exactly 30 days. Drawdown uses sampled observations and misses between-sample moves. This may be the reference asset, not the exact Solana mint.",
        };
        report.charts.push({ label, reference: true, points });
        report.reads.push({ name, status: "observed" });
      } catch {
        report.reads.push({
          name,
          status: "unavailable",
          code: "REFERENCE_HISTORY_NOT_VERIFIED",
        });
      }
    }),
  );
  if (!assets.length)
    report.reads.push({
      name: "asset-reference-history",
      status: "not-consulted",
      code: "EXPLICIT_REFERENCE_ID_REQUIRED",
    });
}
