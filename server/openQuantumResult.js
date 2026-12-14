import { SELECTED_OPENQUANTUM_JOB_ID } from "../src/lib/quantum/selectedJob.js";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { parseBellCounts } from "../src/lib/quantum/bellCounts.js";

// Explicitly published user artifact, NOT a live provider response or fallback.
// Fixed path: an HTTP request cannot choose a file, URL, job or provider account.
export function loadPublishedBellResult() {
  const text = readFileSync(
    new URL("../quantum/results/bell-smoke-counts.json", import.meta.url),
    "utf8",
  );
  return {
    ...parseBellCounts(text),
    sourceMode: "published-user-import",
    providerReportedByUser: "openquantum",
    circuitReportedByUser: "bell-smoke-h-cx-measure",
    providerMetadataVerified: false,
    jobIdReportedByUser: SELECTED_OPENQUANTUM_JOB_ID,
    rawCountsSha256: createHash("sha256").update(text).digest("hex"),
  };
}
