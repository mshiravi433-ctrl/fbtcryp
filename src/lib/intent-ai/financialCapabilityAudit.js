/* Runtime coverage, not code-presence scoring. No capability percentage or
 * execution permission can be manufactured from green configuration flags. */
export function financialCapabilityAudit(report, now = Date.now()) {
  const current =
    Number.isFinite(report.completedAt ?? report.generatedAt) &&
    now - (report.completedAt ?? report.generatedAt) <= 300000 &&
    (report.completedAt ?? report.generatedAt) <= now + 60000;
  const accounts = report.accounts || {},
    sources = report.sources || [];
  const source = (id) => sources.find((s) => s.id === id);
  const observed = (id) => current && source(id)?.status === "observed";
  const rows = [];
  const add = (id, status, scope, missing) =>
    rows.push({
      id,
      status: current ? status : "stale",
      scope,
      missing,
      canExecute: false,
    });
  add(
    "wallet-portfolio",
    report.portfolio?.complete && current ? "observed-within-scope" : "partial",
    "attached-wallet-observed-assets",
    ["other-accounts-not-inferred", "cost-basis-requires-confirmed-history"],
  );
  add(
    "lp-positions",
    accounts.lpPositions?.length
      ? "observed-within-scope"
      : "not-selected-or-unavailable",
    "selected-directly-owned-ethereum-v3-nfts",
    ["not-all-protocols", "staked-nfts-not-directly-owned"],
  );
  const histories = (accounts.lpPositions || []).map((p) => p.history);
  add(
    "lp-lifetime-fees",
    histories.length && histories.every((h) => h?.status === "reconciled")
      ? "reconciled-within-scope"
      : "partial",
    "mint-to-pinned-snapshot-manager-history",
    [
      "incomplete-history-produces-null",
      "position-fees-not-always-current-owner-fees",
      "no-usd-tax-or-net-profit-assumption",
    ],
  );
  const ranges = (accounts.approvals || []).filter((s) =>
    s.id.startsWith("approvals:event-range:"),
  );
  add(
    "approval-audit",
    ranges.length && ranges.every((s) => s.status === "observed")
      ? "observed-within-scope"
      : "partial",
    "explicit-erc20-nft-operator-permit2-event-range",
    [
      "offchain-signatures-not-enumerable",
      "other-origins-and-chains-not-covered",
      "rpc-log-completeness-not-independently-proven",
    ],
  );
  add(
    "external-language-model",
    current &&
      report.advisory?.external === true &&
      report.advisory?.status === "observed"
      ? "response-observed"
      : "unavailable-or-internal",
    "this-response-not-provider-config",
    [
      "configured-provider-is-not-successful-inference",
      "no-personal-account-data-to-public-research",
    ],
  );
  add(
    "device-cortex",
    current && report.cortex?.status === "observed"
      ? "numeric-hypothesis-observed"
      : "not-observed",
    "public-market-shape-hypothesis",
    ["not-financial-fact-or-forecast"],
  );
  add(
    "global-market-evidence",
    sources.some(
      (s) =>
        ["stocks", "forex", "commodities"].includes(s.id) &&
        s.status === "observed",
    )
      ? "partial-evidence"
      : "unavailable",
    "public-market-observations-not-asset-ownership",
    [
      "each-domain-must-have-fresh-sources",
      "synthetic-exposure-is-not-share-ownership",
    ],
  );
  add(
    "futures-account",
    accounts.positions?.length ? "observed-within-scope" : "not-observed",
    "requested-attached-venues-only",
    [
      "empty-partial-read-does-not-prove-no-leverage",
      "funding-liquidation-and-exits-need-venue-evidence",
    ],
  );
  add(
    "yield-research",
    observed("yield-feed") ? "research-only" : "unavailable",
    "timestamped-opportunities-not-earned-yield",
    ["withdrawal-fees-and-actual-account-return-not-inferred"],
  );
  add(
    "audited-actions",
    accounts.actionAccounting?.rows?.length
      ? "local-evidence-only"
      : "no-local-action-evidence",
    "hash-chained-device-ledger-plus-portable-verifier",
    [
      "independent-rpc-and-retained-head-required",
      "mutable-blob-is-not-worm-audit",
      "not-complete-wallet-or-tax-accounting",
    ],
  );
  add(
    "bounded-live",
    "review-and-wallet-required",
    "ethereum-owner-collect-and-zero-allowance-only",
    [
      "fresh-preflight-one-use-mandate-gas-cap-final-signature",
      "report-itself-never-authorizes",
    ],
  );
  add("unattended-strategies", "blocked", "general-strategy-live", [
    "bounded-strategy-mandate-and-audited-venue-exit-runtime-required",
  ]);
  add("fiat-sell-offramp", "adapter-required", "approved-offramp", [
    "regulated-provider-settlement-and-jurisdiction-evidence-required",
  ]);
  return {
    schema: "fbt.financial-capability-audit.v1",
    observedAt: now,
    current,
    rows,
    canExecute: false,
    completionPercentage: null,
    scope: "this-report-evidence-not-global-production-certification",
  };
}
