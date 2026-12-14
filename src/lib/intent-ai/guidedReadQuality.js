/* Transport success is not evidence completeness. Shared by read-only reports. */
export function guidedSourceState(value, depth = 0) {
  if (
    value == null ||
    typeof value !== "object" ||
    value.ok === false ||
    !!value.error ||
    value.offline === true ||
    value.stale === true ||
    value.meta?.stale === true ||
    value.live === false ||
    value.unavailable === true
  )
    return "unavailable";
  const statuses = [
    value.dataStatus,
    value.status,
    typeof value.source === "string" &&
    /^(unavailable|offline|unconfigured)$/i.test(value.source)
      ? value.source
      : null,
    value.dataProvenance,
    value.meta?.dataStatus,
    value.meta?.freshness,
    value.freshness?.status,
    typeof value.freshness === "string" ? value.freshness : null,
  ];
  if (
    statuses.some((s) =>
      /stale|offline|unavailable|error|unconfigured/i.test(String(s || "")),
    )
  )
    return "unavailable";
  const nested =
    depth < 3 &&
    value.data &&
    typeof value.data === "object" &&
    !Array.isArray(value.data)
      ? guidedSourceState(value.data, depth + 1)
      : "observed";
  if (nested === "unavailable") return nested;
  if (
    nested === "partial" ||
    value.partial === true ||
    statuses.some((s) =>
      /partial|insufficient|scanning|pending/i.test(String(s || "")),
    )
  )
    return "partial";
  return "observed";
}
export function guidedTimestamp(value) {
  if (
    !["string", "number"].includes(typeof value) ||
    String(value).trim() === ""
  )
    return null;
  const numeric = Number(value);
  const at = Number.isFinite(numeric)
    ? numeric < 1e11
      ? numeric * 1000
      : numeric
    : Date.parse(value);
  return Number.isFinite(at) && at > 946684800000 && at < 8640000000000000
    ? at
    : null;
}

/* Check every envelope layer. A fresh child cannot erase outer expiry/staleness.
 * Missing time remains unknown; a supplied but malformed timestamp fails closed. */
export function guidedTemporalState(
  value,
  maxAgeMs = 300000,
  now = Date.now(),
) {
  const state = guidedSourceState(value);
  if (state === "unavailable") return state;
  let obj = value;
  for (let depth = 0; depth <= 3 && obj && typeof obj === "object"; depth++) {
    for (const key of ["expiresAt", "validUntil"]) {
      if (obj[key] == null || obj[key] === "") continue;
      const expires = guidedTimestamp(obj[key]);
      if (expires == null || expires <= now) return "unavailable";
    }
    // Check both quote and snapshot time when provided, never substitute now.
    for (const owner of [obj, obj.meta]) {
      for (const key of [
        "quoteAt",
        "quotedAt",
        "updatedAt",
        "lastUpdated",
        "asOf",
        "at",
        "timestamp",
        "generatedAt",
      ]) {
        if (owner?.[key] == null || owner[key] === "") continue;
        const at = guidedTimestamp(owner[key]);
        if (at == null || now - at > maxAgeMs || at > now + 60000)
          return "unavailable";
      }
    }
    obj = !Array.isArray(obj.data) ? obj.data : null;
  }
  return state;
}
