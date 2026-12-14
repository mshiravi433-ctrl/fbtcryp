// Deterministic synthesis over the exact projected observations and their gate.
// Scores measure evidence coverage only, NEVER investment merit or profit odds.
export const GROUNDED_REPORT_LANGUAGES = Object.freeze({
  fa: "Persian",
  en: "English",
  ar: "Arabic",
  tr: "Turkish",
  ru: "Russian",
  zh: "Chinese",
  hi: "Hindi",
  ur: "Urdu",
  id: "Indonesian",
  es: "Spanish",
  pt: "Portuguese",
  fr: "French",
});
export const GROUNDED_REPORT_SCHEMA = "fbt.grounded-report.v1";
const finite = (v) => typeof v === "number" && Number.isFinite(v);
const clip = (v, max = 160) => String(v ?? "").slice(0, max);
const priceKeys = [
  "priceUsd",
  "usdPrice",
  "price",
  "oraclePrice",
  "markPrice",
  "mid",
];
export function guidedMetricUnit(key) {
  if (
    [
      "priceUsd",
      "usdPrice",
      "liquidityUsd",
      "tvlUsd",
      "volume24hUsd",
      "openInterestUsd",
    ].includes(key)
  )
    return "USD";
  if (
    ["change24hPct", "priceChange24hPct", "change24h", "change1dPct"].includes(
      key,
    )
  )
    return "percent";
  if (["apy", "apyBase", "apyReward", "fundingAprPct"].includes(key))
    return "percent-per-year";
  return "source-unit";
}
const changeKeys = [
  "change24hPct",
  "priceChange24hPct",
  "change24h",
  "change1dPct",
];
export function buildGuidedEvidenceAnalysis(model, { now = Date.now() } = {}) {
  const gate = model.integrity || {},
    blocks = model.blocks || [];
  const rows = (gate.rows || []).slice(0, 120);
  const observations = rows.map((row) => {
    const block = blocks[row.blockIndex] || {};
    const values = (block.observations || []).filter((m) => finite(m.value));
    const metric = (keys) => values.find((m) => keys.includes(m.key)) || null;
    return {
      id: `E${row.blockIndex + 1}`,
      title: clip(block.title),
      source: clip(block.source),
      at: finite(block.at) ? block.at : null,
      eligible: row.eligible === true,
      reasons: row.reasons || [],
      price: metric(priceKeys),
      change: metric(changeKeys),
      metrics: values.slice(0, 16),
    };
  });
  const eligible = observations.filter((o) => o.eligible),
    changes = eligible.filter((o) => o.change);
  const dimensions = {
    namedSource: rows.filter((r) => !r.reasons.includes("SOURCE_UNSPECIFIED"))
      .length,
    currentRowTime: rows.filter(
      (r) => !r.reasons.some((code) => /TIME_|SNAPSHOT_|EXPIR/.test(code)),
    ).length,
    exactIdentity: rows.filter(
      (r) => !r.reasons.some((code) => /ENTITY|IDENTITY/.test(code)),
    ).length,
    eligible: eligible.length,
  };
  const counts = {
    checked: rows.length,
    eligible: eligible.length,
    excluded: rows.length - eligible.length,
  };
  const reads = (model.connections || [])
    .map((r) => ({ title: clip(r.title), status: clip(r.status, 30) }))
    .slice(0, 20);
  return {
    schema: "fbt.guided-evidence-analysis.v1",
    at: now,
    context: model.context || null,
    verdict: gate.verdict || "ABSTAIN",
    reasons: gate.reasons || [],
    counts,
    dimensions,
    evidenceCoverageScore: rows.length
      ? Math.round((100 * eligible.length) / rows.length)
      : null,
    scoreFormula:
      "eligible financial observation blocks / checked financial observation blocks × 100",
    scoreScope: "bounded-evidence-coverage-not-investment-quality",
    observations,
    sampleMoves: {
      count: changes.length,
      advancing: changes.filter((o) => o.change.value > 0).length,
      declining: changes.filter((o) => o.change.value < 0).length,
      unchanged: changes.filter((o) => o.change.value === 0).length,
    },
    sources: [...new Set(eligible.map((o) => o.source).filter(Boolean))],
    independentSourcesVerified: false,
    reads,
    canExecute: false,
    canSign: false,
    canMoveFunds: false,
  };
}
export function summarizeProviderHealth(payload) {
  const providers = (
    Array.isArray(payload?.providers) ? payload.providers : []
  ).filter((p) => p.id !== "internal");
  return {
    status: payload?.ok === true ? "reported" : "unavailable",
    configured: providers.filter((p) => p.configured === true).length,
    healthy: providers
      .filter((p) => p.configured === true && p.verdict === "HEALTHY")
      .map((p) => clip(p.id, 40)),
    failing: providers
      .filter(
        (p) =>
          p.configured === true &&
          ["FAILING", "DEGRADED", "UNAVAILABLE"].includes(p.verdict),
      )
      .map((p) => clip(p.id, 40)),
    // A health snapshot is not a reply to this report or an independent vote.
    reportReplies: 0,
    consensusVerified: false,
  };
}
const redact = (v) =>
  clip(v)
    .replace(/0x[a-fA-F0-9]{40}\b/g, "[address omitted]")
    .replace(/\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/g, "[identifier omitted]");
export function buildGroundedReportPayload(
  state,
  catalog,
  model,
  analysis,
  { locale = "en", privateTopic = false } = {},
) {
  const request = {
    category: clip(state.category, 32),
    action: clip(state.action, 48),
    subject: privateTopic ? clip(state.category) : redact(model.title),
    chain: privateTopic ? null : redact(catalog.chainName),
    destinationChain:
      !privateTopic && state.category === "bridge"
        ? redact(
            catalog.chains?.find(
              (c) => String(c.id) === String(state.values?.toChain),
            )?.name,
          )
        : null,
    assets: privateTopic
      ? []
      : (model.context?.assets || [])
          .map((a) => ({ role: a.role, symbol: redact(a.symbol) }))
          .slice(0, 2),
  };
  if (!privateTopic) {
    for (const key of ["amount", "days", "targetApy", "budget"]) {
      if (/^\d+(?:\.\d+)?$/.test(String(state.values?.[key] ?? "")))
        request[key] = String(state.values[key]).slice(0, 24);
    }
  }
  // Financial facts first, wrappers/static text do not crowd out observed rows.
  const candidates = privateTopic
    ? []
    : [...analysis.observations].sort(
        (a, b) => Number(b.eligible) - Number(a.eligible),
      );
  const facts = candidates.slice(0, 8).flatMap((o) =>
    o.metrics.slice(0, 4).map((m) => ({
      id: `${o.id}-${m.key}`,
      title: redact(o.title),
      source: redact(o.source),
      at: o.at,
      key: m.key,
      value: m.value,
      unit: guidedMetricUnit(m.key),
      eligible: o.eligible,
      reasons: o.reasons.slice(0, 5),
    })),
  );
  const packet = {
    schema: GROUNDED_REPORT_SCHEMA,
    locale: Object.hasOwn(GROUNDED_REPORT_LANGUAGES, locale.split("-")[0])
      ? locale.split("-")[0]
      : "en",
    request,
    evidenceGate: {
      verdict: analysis.verdict,
      reasons: analysis.reasons.slice(0, 12),
      canExecute: false,
    },
    provenance: "browser-adapter-observations-not-server-attested",
    privateTopic,
    reads: analysis.reads
      .slice(0, 12)
      .map((r) => ({ name: redact(r.title).slice(0, 80), status: r.status })),
    facts,
    truncated:
      analysis.observations.length > 8 ||
      candidates.some((o) => o.metrics.length > 4),
    score: privateTopic
      ? null
      : {
          value: analysis.evidenceCoverageScore,
          checked: analysis.counts.checked,
          eligible: analysis.counts.eligible,
          scope: analysis.scoreScope,
        },
  };
  // Remove whole facts, never slice a serialized JSON document mid-string.
  while (JSON.stringify(packet).length > 6000 && packet.facts.length) {
    packet.facts.pop();
    packet.truncated = true;
  }
  return packet;
}
