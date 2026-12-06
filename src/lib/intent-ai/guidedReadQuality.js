/* Transport success is not evidence completeness. Shared by read-only reports. */
export function guidedSourceState(value) {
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
    value.dataProvenance,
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
  if (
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
