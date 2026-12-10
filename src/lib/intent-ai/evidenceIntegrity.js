// Shared, pure evidence contract. A healthy adapter is not a market finding;
// contract links identify an entity, never certify ownership, safety or profit.
const EVM = /^0x[0-9a-fA-F]{40}$/;
const SOL = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXPLORERS = Object.freeze({
  1: "https://etherscan.io",
  10: "https://optimistic.etherscan.io",
  56: "https://bscscan.com",
  137: "https://polygonscan.com",
  8453: "https://basescan.org",
  42161: "https://arbiscan.io",
  43114: "https://snowtrace.io",
});
const CHAINS = Object.freeze({
  ethereum: "1",
  optimism: "10",
  bsc: "56",
  bnb: "56",
  polygon: "137",
  base: "8453",
  arbitrum: "42161",
  avalanche: "43114",
  solana: "501",
});
const bounded = (value) =>
  typeof value === "string" ? value.slice(0, 100) : null;
export function evidenceChain(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const raw = String(value).trim().toLowerCase();
  // Internal Kamino/lending UI sentinel, not an EVM network.
  if (raw === "900001") return "501";
  return (
    (Object.hasOwn(CHAINS, raw) ? CHAINS[raw] : null) ||
    (/^[1-9]\d{0,9}$/.test(raw) ? raw : null)
  );
}
export function evidenceIdentity(row = {}, parentChain = null, context = {}) {
  const hasChain = row.chainId != null || row.chain != null;
  const chainId = evidenceChain(
    hasChain ? (row.chainId ?? row.chain) : parentChain,
  );
  const mint =
    typeof row.mint === "string" && SOL.test(row.mint) ? row.mint : null;
  const token =
    typeof row.tokenAddress === "string" ? row.tokenAddress : row.address;
  const address =
    typeof token === "string" && EVM.test(token) ? token.toLowerCase() : null;
  const poolId =
    typeof row.pool === "string" && UUID.test(row.pool)
      ? row.pool
      : typeof row.id === "string" && UUID.test(row.id)
        ? row.id
        : null;
  // A Solana mint and an EVM chain are contradictory, not interchangeable.
  const conflict =
    Boolean(mint && chainId && chainId !== "501") ||
    Boolean(address && chainId === "501") ||
    Boolean(
      row.chainId != null &&
        row.chain != null &&
        evidenceChain(row.chainId) !== evidenceChain(row.chain),
    );
  return {
    chainId,
    mint,
    address,
    poolId,
    conflict,
    native: row.native === true && !mint && !address,
    venue:
      typeof context.venue === "string" &&
      /^[a-z0-9_-]{1,40}$/i.test(context.venue)
        ? context.venue
        : null,
    reference:
      context.marketReader &&
      context.referenceProvider &&
      typeof row.id === "string" &&
      /^[a-z0-9-]{2,100}$/.test(row.id)
        ? { namespace: context.referenceProvider, id: row.id }
        : null,
    symbol: bounded(row.symbol || row.ticker),
    marketId: bounded(
      typeof row.marketId === "number" ? String(row.marketId) : row.marketId,
    ),
    kind: bounded(row.kind || row.assetKind),
    // `address` is ambiguous (wallet, spender, pool, contract). Only explicitly
    // typed token addresses get /token links. Generic addresses get /address.
    tokenTyped: Boolean(
      row.tokenAddress ||
        mint ||
        ["token", "erc20", "equity", "rwa", "lst"].includes(
          String(row.kind || row.assetKind || "").toLowerCase(),
        ),
    ),
  };
}
export function evidenceLinks(identity) {
  if (!identity || identity.conflict) return [];
  const links = [];
  const explorer = Object.hasOwn(EXPLORERS, identity.chainId)
    ? EXPLORERS[identity.chainId]
    : null;
  if (
    typeof identity.mint === "string" &&
    SOL.test(identity.mint) &&
    identity.chainId === "501"
  )
    links.push({
      kind: "mint",
      href: `https://solscan.io/token/${identity.mint}`,
    });
  if (
    typeof identity.address === "string" &&
    EVM.test(identity.address) &&
    explorer
  )
    links.push({
      kind: identity.tokenTyped ? "token" : "address",
      href: `${explorer}/${identity.tokenTyped ? "token" : "address"}/${identity.address}`,
    });
  // This is explicitly an analytics pool reference, not a deposit page.
  if (typeof identity.poolId === "string" && UUID.test(identity.poolId))
    links.push({
      kind: "pool-analytics",
      href: `https://defillama.com/yields/pool/${identity.poolId}`,
    });
  return links;
}
const METRIC_KEYS = new Set([
  "mid",
  "bid",
  "ask",
  "priceChange24hPct",
  "priceUsd",
  "usdPrice",
  "price",
  "oraclePrice",
  "markPrice",
  "liquidityUsd",
  "tvlUsd",
  "volume24hUsd",
  "change24h",
  "change24hPct",
  "change1dPct",
  "apy",
  "apyBase",
  "apyReward",
  "openInterestUsd",
  "fundingAprPct",
  "perUsd",
]);
export function evidenceObservations(row = {}) {
  return Object.entries(row)
    .filter(
      ([key, value]) =>
        METRIC_KEYS.has(key) &&
        typeof value === "number" &&
        Number.isFinite(value),
    )
    .slice(0, 16)
    .map(([key, value]) => ({ key, value }));
}
function expectedEntities(state, catalog) {
  const v = state?.values || {};
  return ["from", "to"].flatMap((key) => {
    const rows =
      key === "to" && state?.category === "bridge"
        ? catalog?.destinationTokens
        : catalog?.tokens;
    const token = rows?.find((row) => row.key === v[key]);
    if (!token) return [];
    return [
      evidenceIdentity({
        ...token,
        chainId:
          key === "to" && state?.category === "bridge" ? v.toChain : v.chain,
        tokenAddress: token.address,
      }),
    ];
  });
}
const entityKey = (identity) =>
  identity?.mint ||
  identity?.address ||
  identity?.poolId ||
  identity?.marketId ||
  (identity?.native ? "native" : null);
// A public market reference and a venue instrument are not token contracts.
// They can support an observed-data review without inventing a chain/address.
const comparisonKey = (id) => {
  const key = entityKey(id);
  if (id?.marketId && !id.mint && !id.address && !id.poolId)
    return id.venue ? `venue:${id.venue}:${id.marketId}` : null;
  if (key && id?.chainId) return `${id.chainId}:${key}`;
  if (!key && id?.reference?.namespace)
    return `reference:${id.reference.namespace}:${id.reference.id}`;
  return null;
};
const METHOD_READERS = new Set([
  "knowledge",
  "docs",
  "videos",
  "providerHealth",
  "tools",
  "capabilities",
  "insuranceCapabilities",
  "insuranceProviders",
  "lab",
]);
export function assessReportEvidence(
  blocks = [],
  {
    state = {},
    catalog = {},
    reads = [],
    reader = null,
    now = Date.now(),
  } = {},
) {
  const expected = expectedEntities(state, catalog);
  const seen = new Map();
  const sample = blocks.slice(0, 120);
  const financial = sample.filter(
    (block) => (block.observations || []).length > 0,
  );
  const metadataCount = sample.length - financial.length;
  const rows = financial.map((block) => {
    const id = block.identity || {};
    const reasons = [];
    if (typeof block.source !== "string" || !block.source.trim())
      reasons.push("SOURCE_UNSPECIFIED");
    if (block.invalidExpiry === true) reasons.push("SOURCE_EXPIRY_INVALID");
    if (Number.isFinite(block.expiresAt) && block.expiresAt <= now)
      reasons.push("SOURCE_EXPIRED");
    if (!Number.isFinite(block.at) || block.at <= 0)
      reasons.push("SOURCE_TIME_MISSING");
    else if (block.at > now + 60000) reasons.push("SOURCE_TIME_FUTURE");
    else if (now - block.at > 300000) reasons.push("SOURCE_TIME_STALE");
    if (
      ["stale", "unavailable", "historical", "partial"].includes(block.quality)
    )
      reasons.push("NON_CURRENT_OR_PARTIAL");
    if (id.conflict) reasons.push("IDENTITY_CONFLICT");
    if (block.timeBasis !== "row") reasons.push("SNAPSHOT_NOT_QUOTE_TIME");
    const key = entityKey(id);
    const comparable = comparisonKey(id);
    if (!comparable) reasons.push("EXACT_ENTITY_MISSING");
    if (
      expected.length &&
      !expected.some(
        (wanted) =>
          (wanted.mint || wanted.address || wanted.native) &&
          wanted.chainId === id.chainId &&
          entityKey(wanted) &&
          entityKey(wanted) === key,
      )
    )
      reasons.push("REQUEST_ENTITY_NOT_MATCHED");
    const observations = (block.observations || []).filter(
      (o) =>
        METRIC_KEYS.has(o.key) &&
        typeof o.value === "number" &&
        Number.isFinite(o.value),
    );
    if (!observations.length) reasons.push("NO_NUMERIC_OBSERVATION");
    if (
      observations.some(
        (o) =>
          [
            "price",
            "priceUsd",
            "usdPrice",
            "oraclePrice",
            "markPrice",
            "mid",
            "bid",
            "ask",
          ].includes(o.key) && o.value <= 0,
      )
    )
      reasons.push("INVALID_PRICE");
    if (comparable) {
      const bucket = comparable;
      for (const metric of observations.filter((o) =>
        ["priceUsd", "usdPrice"].includes(o.key),
      )) {
        if (!(metric.value > 0)) {
          reasons.push("INVALID_PRICE");
          continue;
        }
        const before = seen.get(bucket) || [];
        if (
          before.some(
            (previous) =>
              Math.abs(metric.value - previous.price) /
                Math.max(metric.value, previous.price) >
                0.02 && Math.abs((block.at || 0) - previous.at) <= 60000,
          )
        )
          reasons.push("CONTEMPORANEOUS_PRICE_CONFLICT");
        before.push({ price: metric.value, at: block.at || 0 });
        seen.set(bucket, before);
      }
    }
    return {
      blockIndex: sample.indexOf(block),
      reasons: [...new Set(reasons)],
      eligible: reasons.length === 0,
      entity: comparable,
      at: block.at,
      expiresAt: block.expiresAt,
    };
  });
  // A conflict excludes the whole comparison, including the first of two rows.
  const conflict = rows.some(
    (row) =>
      row.reasons.includes("CONTEMPORANEOUS_PRICE_CONFLICT") ||
      row.reasons.includes("IDENTITY_CONFLICT"),
  );
  const optional = new Set([
    "device-cortex",
    "evidence-gated-ai-gateway",
    "verified-product-knowledge",
    "shared-opportunity-engine-v2",
    "shared-ten-family-risk-engine",
    "closed-candle-analysis",
    "ai-provider-health",
  ]);
  const degraded = reads.some(
    (read) =>
      !optional.has(read.name) &&
      ["unavailable", "partial", "not-consulted"].includes(read.status),
  );
  const eligibleRows = conflict ? [] : rows.filter((row) => row.eligible);
  const eligible = eligibleRows.length;
  const selectedCount = ["from", "to"].filter(
    (key) => state.values?.[key],
  ).length;
  const missingSelection =
    expected.length < selectedCount ||
    expected.some(
      (identity) =>
        !eligibleRows.some(
          (row) => row.entity === `${identity.chainId}:${entityKey(identity)}`,
        ),
    );
  const validUntil = eligibleRows.length
    ? Math.min(
        ...eligibleRows.map((row) =>
          Math.min(
            row.at + 300000,
            Number.isFinite(row.expiresAt) ? row.expiresAt : Infinity,
          ),
        ),
      )
    : null;
  return {
    schema: "fbt.report-integrity.v1",
    at: now,
    validUntil,
    checked: rows.length,
    rows: rows.map(row => ({ ...row, eligible: !conflict && row.eligible })),
    metadataCount,
    scope:
      METHOD_READERS.has(reader) && !financial.length
        ? "method-or-service"
        : "financial-observations",
    eligible,
    excluded: rows.length - eligible,
    conflict,
    degraded,
    verdict:
      METHOD_READERS.has(reader) && !financial.length
        ? "NOT_APPLICABLE"
        : eligible > 0 && !conflict && !degraded && !missingSelection
          ? "CONDITIONAL_REVIEW"
          : "ABSTAIN",
    reasons: [
      ...new Set(
        rows
          .flatMap((row) => row.reasons)
          .concat(
            !financial.length && !METHOD_READERS.has(reader)
              ? ["NO_NUMERIC_OBSERVATION"]
              : [],
            missingSelection ? ["SELECTED_ENTITY_COVERAGE_INCOMPLETE"] : [],
            degraded ? ["INCOMPLETE_READER_COVERAGE"] : [],
            blocks.length > 120 ? ["BOUNDED_SAMPLE"] : [],
          ),
      ),
    ],
    executionVerified: false,
    causalClaimVerified: false,
    independentSourcesVerified: false,
    canExecute: false,
    canSign: false,
    canMoveFunds: false,
    rankingScope: "observed-sample-not-most-profitable",
    sourceCount: new Set(blocks.map((block) => block.source).filter(Boolean))
      .size,
  };
}
