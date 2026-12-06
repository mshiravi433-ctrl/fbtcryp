/* Read only. Local records are not proof of an open venue order or a fill.
 * Keys mirror orders.js, perpOrders.js and solanaOrders.js. No signing imports. */
function storedRows(storage, key, limit) {
  const raw = storage.getItem(key);
  if (raw == null) return [];
  if (raw.length > 1_000_000) throw Error("ORDER_STORAGE_TOO_LARGE");
  const rows = JSON.parse(raw);
  if (!Array.isArray(rows)) throw Error("ORDER_STORAGE_INVALID");
  return rows.slice(0, limit).filter((r) => r && typeof r === "object");
}
export function readAutomaticOrderEvidence(
  storage = globalThis.localStorage,
  locale = "en",
) {
  try {
    if (!storage?.getItem) throw Error("ORDER_STORAGE_UNAVAILABLE");
    const orders = storedRows(storage, "fbt-orders-v1", 50);
    const perps = storedRows(storage, "fbt-perp-orders-v1", 50);
    const handoffs = storedRows(storage, "fbt.solanaOrders.v1", 40);
    const active = orders.filter((o) => o.status === "active");
    return {
      source: "device order records; not live venue reconciliation",
      dataStatus: "partial",
      localWatchCount: active.filter((o) => !o.keeper).length,
      keeperRecordCount: active.filter((o) => !!o.keeper).length,
      perpRecordCount: perps.filter((o) => o.status === "active").length,
      handoffCount: handoffs.length,
      unknownStateCount:
        active.filter((o) => o.keeper).length +
        perps.filter((o) => o.status === "active").length,
      description: locale.startsWith("fa")
        ? "این شمارش سوابق همین دستگاه است، نه حساب تأییدشده. پایش محلی نیازمند تأیید کاربر است؛ سوابق keeper و پرپچوال باید با ونوو تطبیق تازه داده شوند. جفت ذخیره‌شدهٔ سولانا سفارش فعال نیست. هیچ سفارش، امضا، لغو یا همگام‌سازی انجام نشد."
        : "Local watchers require confirmation; keeper and perp records require fresh venue reconciliation. Solana handoffs only remember a pair. No order was created, signed, cancelled or synced. Counts are device-wide, not proof of account ownership, fills or signal validity.",
    };
  } catch {
    return {
      dataStatus: "unavailable",
      source: "device order storage",
      reason: "ORDER_STORAGE_UNREADABLE",
    };
  }
}
