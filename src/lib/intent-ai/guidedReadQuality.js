/* Transport success is not evidence completeness. Shared by read-only reports. */
export function guidedSourceState(value, depth = 0) {
  if (
    value == null ||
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
  if (value == null || value === "" || typeof value === "boolean") return null;
  const numeric = Number(value);
  const at = Number.isFinite(numeric)
    ? numeric < 1e11
      ? numeric * 1000
      : numeric
    : Date.parse(value);
  return Number.isFinite(at) && at > 946684800000 ? at : null;
}

/* Explicit quote time wins over snapshot time. Missing time is unknown, not now. */
export function guidedTemporalState(
  value,
  maxAgeMs = 300000,
  now = Date.now(),
) {
  const state = guidedSourceState(value);
  if (state === "unavailable") return state;
  const obj = value?.data && !Array.isArray(value.data) ? value.data : value;
  const expires = guidedTimestamp(obj?.expiresAt ?? obj?.validUntil);
  const at = guidedTimestamp(
    obj?.quoteAt ??
      obj?.quotedAt ??
      obj?.updatedAt ??
      obj?.lastUpdated ??
      obj?.at ??
      value?.meta?.updatedAt ??
      value?.meta?.generatedAt,
  );
  if (
    (expires != null && expires <= now) ||
    (at != null && (now - at > maxAgeMs || at > now + 60000))
  )
    return "unavailable";
  return state;
}
