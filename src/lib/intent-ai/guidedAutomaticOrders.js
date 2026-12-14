import { apiBase } from "../apiBase.js";
import { guidedTemporalState, guidedTimestamp } from "./guidedReadQuality.js";
/* No signer imports or storage writes. Counts are device records; venue reads
 * are bounded, owner-matched GETs and never promote absence into a fill. */
function storedRows(storage, key, limit) {
  const raw = storage.getItem(key);
  if (raw == null) return { rows: [], truncated: false };
  if (raw.length > 1_000_000) throw Error("ORDER_STORAGE_TOO_LARGE");
  const rows = JSON.parse(raw);
  if (!Array.isArray(rows)) throw Error("ORDER_STORAGE_INVALID");
  return {
    rows: rows.slice(0, limit).filter((r) => r && typeof r === "object"),
    truncated: rows.length > limit,
  };
}
function snapshot(storage) {
  if (!storage?.getItem) throw Error("ORDER_STORAGE_UNAVAILABLE");
  const orders = storedRows(storage, "fbt-orders-v1", 50);
  const perps = storedRows(storage, "fbt-perp-orders-v1", 50);
  const handoffs = storedRows(storage, "fbt.solanaOrders.v1", 40);
  return {
    orders: orders.rows,
    perps: perps.rows,
    handoffs: handoffs.rows,
    truncated: orders.truncated || perps.truncated || handoffs.truncated,
  };
}
function summarize(s, locale) {
  const active = s.orders.filter((o) => o.status === "active");
  return {
    source: "device order records; venue evidence is reported separately",
    dataStatus: "partial",
    partial: true,
    localWatchCount: active.filter((o) => !o.keeper).length,
    keeperRecordCount: active.filter((o) => !!o.keeper).length,
    perpRecordCount: s.perps.filter((o) => o.status === "active").length,
    handoffCount: s.handoffs.length,
    unknownStateCount:
      active.filter((o) => o.keeper).length +
      s.perps.filter((o) => o.status === "active").length,
    truncated: s.truncated,
    description: locale.startsWith("fa")
      ? "شمارش‌ها سوابق همین دستگاه‌اند، نه دفتر حساب یا اثبات اجرا. پایش محلی تأیید کاربر می‌خواهد؛ جفت ذخیره‌شدهٔ سولانا سفارش فعال نیست. تطبیق ونوو فقط نمونهٔ محدودِ متعلق به کیف پول متصل را بررسی می‌کند؛ سایر موارد نامشخص می‌مانند. هیچ امضا، لغو یا همگام‌سازی انجام نشد."
      : "Counts describe this device, not an account ledger or execution proof. Local watchers require confirmation; saved Solana pairs are not active orders. Venue reconciliation covers a bounded sample owned by the attached wallet; other records stay unknown. No signing, cancellation or syncing occurred.",
  };
}
const unavailable = () => ({
  dataStatus: "unavailable",
  source: "device order storage",
  reason: "ORDER_STORAGE_UNREADABLE",
});
export function readAutomaticOrderEvidence(
  storage = globalThis.localStorage,
  locale = "en",
) {
  try {
    return summarize(snapshot(storage), locale);
  } catch {
    return unavailable();
  }
}
const EVM = /^0x[0-9a-f]{40}$/i;
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const UID = /^0x[0-9a-f]{112}$/i;
const CHAINS = new Set([1, 42161, 8453, 137, 56, 43114]);
async function get(path, fetcher) {
  const controller = new AbortController();
  let timer;
  try {
    return await Promise.race([
      (async () => {
        const response = await fetcher(`${apiBase()}${path}`, {
          method: "GET",
          headers: { accept: "application/json" },
          signal: controller.signal,
        });
        if (!response.ok) throw Error("VENUE_READ_UNAVAILABLE");
        const body = await response.json();
        if (guidedTemporalState(body) === "unavailable")
          throw Error("VENUE_READ_UNAVAILABLE");
        return body;
      })(),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(Error("VENUE_READ_TIMEOUT"));
        }, 6000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
export async function readAutomaticOrdersReport({
  storage = globalThis.localStorage,
  locale = "en",
  wallet = null,
  solanaAddress = null,
  fetcher = fetch,
  now = Date.now(),
} = {}) {
  let s;
  try {
    s = snapshot(storage);
  } catch {
    return unavailable();
  }
  const report = summarize(s, locale);
  const refs = s.orders
    .filter((o) => o.status === "active" && o.keeper)
    .map((o) => o.keeper);
  const evm = EVM.test(wallet?.address || "")
    ? wallet.address.toLowerCase()
    : null;
  const sol = B58.test(solanaAddress || "") ? solanaAddress : null;
  const seen = new Set();
  const cow = refs
    .filter((k) => {
      if (
        k.provider !== "cow" ||
        !UID.test(k.uid || "") ||
        !CHAINS.has(Number(k.chainId)) ||
        !evm ||
        `0x${k.uid.slice(66, 106)}`.toLowerCase() !== evm
      )
        return false;
      const id = `${k.chainId}:${k.uid.toLowerCase()}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .slice(0, 3);
  const jupiter = [
    ...new Map(
      refs
        .filter(
          (k) =>
            k.provider === "jupiter" &&
            sol &&
            k.maker === sol &&
            B58.test(k.orderKey || ""),
        )
        .map((k) => [k.orderKey, k]),
    ).values(),
  ].slice(0, 10);
  const reads = [];
  const evidence = {
    source: "owner-matched venue GET responses; not transaction accounting",
    retrievalAt: now,
    timeBasis: locale.startsWith("fa")
      ? "زمان دریافت درخواست، زمان رویداد ونوو نیست؛ ممکن است زمان منبع گزارش نشده باشد."
      : "Request retrieval time is not venue event time; venue timestamps may be absent.",
    checkedOrderCount: 0,
    venueOpenCount: 0,
    venueFulfilledCount: 0,
    venueClosedCount: 0,
    absentFromOpenListCount: 0,
  };
  let resolved = 0;
  await Promise.all([
    ...cow.map(async (k) => {
      try {
        const body = await get(
          `/orders/cow/${Number(k.chainId)}/${k.uid}`,
          fetcher,
        );
        if (
          String(body.uid).toLowerCase() !== k.uid.toLowerCase() ||
          (body.chainId != null &&
            Number(body.chainId) !== Number(k.chainId)) ||
          !["open", "fulfilled", "cancelled", "expired", "not_found"].includes(
            body.state,
          )
        )
          throw Error("VENUE_IDENTITY_OR_STATE_MISMATCH");
        if (
          body.state === "open" &&
          body.validTo != null &&
          (guidedTimestamp(body.validTo) == null ||
            guidedTimestamp(body.validTo) <= now)
        )
          throw Error("VENUE_EXPIRY_INCONSISTENT");
        evidence.checkedOrderCount++;
        if (body.state === "open") evidence.venueOpenCount++;
        else if (body.state === "fulfilled") evidence.venueFulfilledCount++;
        else if (body.state === "not_found") evidence.absentFromOpenListCount++;
        else evidence.venueClosedCount++;
        if (body.state !== "not_found") resolved++;
        reads.push({ name: "cow-keeper-status", status: "observed" });
      } catch {
        reads.push({
          name: "cow-keeper-status",
          status: "unavailable",
          code: "VENUE_READ_NOT_VERIFIED",
        });
      }
    }),
    ...(jupiter.length
      ? [
          (async () => {
            try {
              const body = await get(
                `/solana/orders/open?wallet=${encodeURIComponent(sol)}`,
                fetcher,
              );
              if (body.wallet !== sol || !Array.isArray(body.orders))
                throw Error("VENUE_IDENTITY_OR_STATE_MISMATCH");
              const open = new Set(
                body.orders
                  .filter(
                    (o) => B58.test(o?.orderKey || "") && o.status === "open",
                  )
                  .map((o) => o.orderKey),
              );
              for (const k of jupiter) {
                evidence.checkedOrderCount++;
                if (open.has(k.orderKey)) {
                  evidence.venueOpenCount++;
                  resolved++;
                } else evidence.absentFromOpenListCount++;
              }
              reads.push({
                name: "jupiter-open-order-sample",
                status: "observed",
              });
            } catch {
              reads.push({
                name: "jupiter-open-order-sample",
                status: "unavailable",
                code: "VENUE_READ_NOT_VERIFIED",
              });
            }
          })(),
        ]
      : []),
  ]);
  report.unknownStateCount = Math.max(0, report.unknownStateCount - resolved);
  if (evidence.checkedOrderCount > 0)
    report.venueEvidence = { ...evidence, dataStatus: "partial" };
  report.venueReads = reads.length
    ? reads
    : [
        {
          name: "keeper-venue-status",
          status: "not-consulted",
          code: "NO_SUPPORTED_OWNER_MATCHED_RECORDS",
        },
      ];
  return report;
}
