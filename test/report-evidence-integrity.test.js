import { it, expect } from "vitest";
import {
  evidenceIdentity,
  evidenceLinks,
  evidenceObservations,
  assessReportEvidence,
} from "../src/lib/intent-ai/evidenceIntegrity.js";
import {
  guidedEvidenceBlocks,
  buildGuidedReportModel,
} from "../src/lib/intent-ai/guidedReportModel.js";
import {
  guidedMenus,
  createGuidedState,
} from "../src/lib/intent-ai/guidedFinance.js";
import { runGuidedAnalysis } from "../src/lib/intent-ai/guidedAnalysisRuntime.js";
const now = Date.now();
const ADDRESS = "0x" + "1".repeat(40),
  OTHER = "0x" + "2".repeat(40);
const row = (extra) => ({
  name: "ETH",
  symbol: "ETH",
  chainId: 1,
  tokenAddress: ADDRESS,
  source: "named-feed",
  at: now,
  priceUsd: 100,
  ...extra,
});
const blocks = (rows) => guidedEvidenceBlocks(rows, { now }).blocks;
const assess = (rows, options = {}) =>
  assessReportEvidence(blocks(rows), { now, ...options });

it("fresh exact-entity observations allow conditional research only, never execution", () => {
  const result = assess(row());
  expect(result.verdict).toBe("CONDITIONAL_REVIEW");
  expect(result.eligible).toBe(1);
  expect(result.canExecute).toBe(false);
  expect(result.canSign).toBe(false);
  expect(result.canMoveFunds).toBe(false);
  expect(result.causalClaimVerified).toBe(false);
  expect(result.independentSourcesVerified).toBe(false);
});
it.each([
  [{ source: null }, "SOURCE_UNSPECIFIED"],
  [{ at: null }, "SOURCE_TIME_MISSING"],
  [{ at: now + 120000 }, "SOURCE_TIME_FUTURE"],
  [{ at: now - 400000 }, "SOURCE_TIME_STALE"],
  [{ dataStatus: "partial" }, "NON_CURRENT_OR_PARTIAL"],
  [{ dataStatus: "degraded" }, "NON_CURRENT_OR_PARTIAL"],
  [{ priceUsd: 0 }, "INVALID_PRICE"],
  [{ tokenAddress: null, address: null }, "EXACT_ENTITY_MISSING"],
])("excludes invalid evidence %j", (extra, code) => {
  const result = assess(row(extra));
  expect(result.verdict).toBe("ABSTAIN");
  expect(result.reasons).toContain(code);
});
it("a successful provider/configuration is not a price observation", () => {
  const result = assess({
    name: "configured",
    configured: true,
    supported: true,
    source: "adapter",
    at: now,
  });
  expect(result.verdict).toBe("ABSTAIN");
  expect(result.reasons).toContain("NO_NUMERIC_OBSERVATION");
});
it("does not substitute a response snapshot for a row quote timestamp", () => {
  const result = assess({
    at: now,
    source: "feed",
    items: [{ name: "coin", priceUsd: 2, chainId: 1, tokenAddress: ADDRESS }],
  });
  expect(result.reasons).toContain("SNAPSHOT_NOT_QUOTE_TIME");
});
it("the same ticker with a different address cannot satisfy a selected token", () => {
  const state = { category: "swap", values: { chain: "1", from: "eth-token" } };
  const catalog = {
    tokens: [{ key: "eth-token", address: ADDRESS, symbol: "ETH" }],
  };
  expect(
    assess(row({ tokenAddress: OTHER }), { state, catalog }).reasons,
  ).toContain("REQUEST_ENTITY_NOT_MATCHED");
  expect(assess(row(), { state, catalog }).verdict).toBe("CONDITIONAL_REVIEW");
});
it("a cross-chain bridge checks each token against its own chain", () => {
  const state = {
    category: "bridge",
    values: { chain: "1", toChain: "8453", from: "a", to: "b" },
  };
  const catalog = {
    tokens: [{ key: "a", address: ADDRESS }],
    destinationTokens: [{ key: "b", address: OTHER }],
  };
  const result = assess([row(), row({ chainId: 8453, tokenAddress: OTHER })], {
    state,
    catalog,
  });
  expect(result.eligible).toBe(2);
});
it("disagreement on contemporaneous USD prices excludes both sides, not only the second", () => {
  const result = assess([row(), row({ source: "other-name", priceUsd: 130 })]);
  expect(result.conflict).toBe(true);
  expect(result.eligible).toBe(0);
  expect(result.reasons).toContain("CONTEMPORANEOUS_PRICE_CONFLICT");
});
it("does not compare different contracts, networks or distant timestamps as a price conflict", () => {
  expect(assess([row(), row({ chainId: 8453, priceUsd: 130 })]).conflict).toBe(
    false,
  );
  expect(
    assess([row(), row({ tokenAddress: OTHER, priceUsd: 130 })]).conflict,
  ).toBe(false);
  expect(
    assess([row(), row({ at: now - 90000, priceUsd: 130 })]).conflict,
  ).toBe(false);
});
it("a fresh sibling cannot launder a network/mint contradiction", () => {
  const result = assess([
    row(),
    row({ mint: "So11111111111111111111111111111111111111112" }),
  ]);
  expect(result.verdict).toBe("ABSTAIN");
  expect(result.reasons).toContain("IDENTITY_CONFLICT");
});
it("primary provider failure blocks review, while an optional Cortex/LLM failure does not invent or poison observations", () => {
  expect(
    assess(row(), { reads: [{ name: "futures", status: "unavailable" }] })
      .verdict,
  ).toBe("ABSTAIN");
  expect(
    assess(row(), {
      reads: [
        { name: "device-cortex", status: "not-consulted" },
        { name: "evidence-gated-ai-gateway", status: "unavailable" },
      ],
    }).verdict,
  ).toBe("CONDITIONAL_REVIEW");
});
it("only typed numeric observations are projected; boolean/missing/string prices are not zero", () => {
  expect(
    evidenceObservations({
      priceUsd: null,
      apy: true,
      volume24hUsd: "100",
      apiKey: 42,
    }),
  ).toEqual([]);
});
it("generates network-bound links instead of trusting a row URL", () => {
  const identity = evidenceIdentity(
    row({ url: "https://evil.invalid/steal", chainId: 8453 }),
  );
  expect(evidenceLinks(identity)).toEqual([
    { kind: "token", href: `https://basescan.org/token/${ADDRESS}` },
  ]);
  expect(
    evidenceLinks(evidenceIdentity({ address: ADDRESS, chain: "Ethereum" }))[0]
      .href,
  ).toBe(`https://etherscan.io/address/${ADDRESS}`);
});
it("never guesses a chain from an address or a missing Solana chain", () => {
  expect(evidenceLinks(evidenceIdentity({ address: ADDRESS }))).toEqual([]);
  expect(
    evidenceLinks(
      evidenceIdentity({ mint: "So11111111111111111111111111111111111111112" }),
    ),
  ).toEqual([]);
});
it("uses the exact pool UUID for analytics, never implies a deposit link", () => {
  const pool = "12345678-1234-1234-1234-123456789abc";
  expect(evidenceLinks(evidenceIdentity({ id: pool, chain: "Base" }))).toEqual([
    {
      kind: "pool-analytics",
      href: `https://defillama.com/yields/pool/${pool}`,
    },
  ]);
});
it.each([
  "javascript:alert(1)",
  "https://evil.invalid",
  ADDRESS + "?token=secret",
  "data:text/html,x",
])("refuses forged identity links %s", (value) => {
  expect(
    evidenceLinks({ chainId: "1", address: value, poolId: value, mint: value }),
  ).toEqual([]);
});
it.each(Object.keys(guidedMenus))(
  "adds the same integrity contract to the actual %s report model",
  (category) => {
    const state = createGuidedState(category, guidedMenus[category][0]);
    const model = buildGuidedReportModel(
      state,
      { reads: [], metrics: [] },
      { data: row(), now },
    );
    expect(model.integrity.schema).toBe("fbt.report-integrity.v1");
    expect(model.integrity.canExecute).toBe(false);
    expect(model.integrity.rankingScope).toBe(
      "observed-sample-not-most-profitable",
    );
  },
);
it("real runtime passes the integrity verdict to the gateway, without invoking a write or treating source failure as a signal", async () => {
  let payload;
  const state = { ...createGuidedState("futures", "onchain"), values: {} };
  const report = await runGuidedAnalysis(
    state,
    { tokens: [] },
    {
      locale: "en",
      loaders: {
        futures: async () => ({ ...row(), markets: [] }),
        "verified-product-knowledge": async () => [],
      },
      gateway: async (value) => {
        payload = value;
        return { ok: false, error: "NO_EXTERNAL_MODEL" };
      },
    },
  );
  expect(report.evidenceDecision.verdict).toBe("ABSTAIN");
  expect(payload).toBeTruthy();
  expect(payload.system).toContain("ABSTAIN");
  expect(payload.user).toContain("evidenceGate");
  expect(payload.user).toContain("ABSTAIN");
  expect(report.evidenceDecision.canExecute).toBe(false);
});
it("requires evidence for both selected assets, not only the first match", () => {
  const state = {
    category: "swap",
    values: { chain: "1", from: "a", to: "b" },
  };
  const catalog = {
    tokens: [
      { key: "a", address: ADDRESS },
      { key: "b", address: OTHER },
    ],
  };
  const result = assess(row(), { state, catalog });
  expect(result.verdict).toBe("ABSTAIN");
  expect(result.reasons).toContain("SELECTED_ENTITY_COVERAGE_INCOMPLETE");
});
it("missing catalog identity cannot silently disable selection matching", () => {
  expect(
    assess(row(), {
      state: { values: { from: "unknown-key" } },
      catalog: { tokens: [] },
    }).verdict,
  ).toBe("ABSTAIN");
});
it("native-token identity is explicit and chain-scoped, never guessed from ticker", () => {
  const state = { values: { chain: "1", from: "eth" } },
    catalog = { tokens: [{ key: "eth", native: true }] };
  expect(
    assess(row({ tokenAddress: null, native: true }), { state, catalog })
      .verdict,
  ).toBe("CONDITIONAL_REVIEW");
  expect(
    assess(row({ tokenAddress: null, native: true, chainId: 8453 }), {
      state,
      catalog,
    }).verdict,
  ).toBe("ABSTAIN");
});
it("does not renew quote validity when the report is generated", () => {
  expect(assess(row({ at: now - 240000 })).validUntil).toBe(now + 60000);
});
it("an expired quote cannot use a newer report time or a longer generic five-minute TTL", () => {
  expect(assess(row({ expiresAt: now - 1 })).reasons).toContain(
    "SOURCE_EXPIRED",
  );
  expect(assess(row({ expiresAt: "invalid-date" })).verdict).toBe("ABSTAIN");
  expect(assess(row({ expiresAt: now + 10000 })).validUntil).toBe(now + 10000);
});
it("wires actual selected-asset closed candles into the report and gateway, not a separate panel", async () => {
  const time = Date.now(),
    intervalMs = 3600000;
  const state = {
    ...createGuidedState("futures", "onchain"),
    values: { chain: "1", from: "selected" },
  };
  let payload;
  const report = await runGuidedAnalysis(
    state,
    {
      tokens: [{ key: "selected", address: ADDRESS, coingeckoId: "ethereum" }],
    },
    {
      locale: "en",
      loaders: {
        futures: async () => ({ markets: [row({ at: time })] }),
        "verified-product-knowledge": async () => [],
        closedCandles: async () => ({
          assetId: "ethereum",
          source: "injected-observed-ohlc",
          intervalMs,
          candles: Array.from({ length: 40 }, (_, i) => ({
            t: time - (40 - i) * intervalMs,
            o: 200 + i,
            h: 202 + i,
            l: 198 + i,
            c: 201 + i,
          })),
        }),
      },
      gateway: async (request) => {
        payload = request;
        return { ok: false, error: "NO_EXTERNAL_MODEL" };
      },
    },
  );
  expect(report.candleAnalysis.status).toBe("observed");
  expect(report.presentation.candles).toBe(report.candleAnalysis);
  expect(report.candleAnalysis.assetId).toBe("ethereum");
  expect(payload.user).toContain("RISING_OBSERVED");
  expect(payload.user).toContain("injected-observed-ohlc");
  expect(payload.user).not.toContain("privateKey");
});
it("normalizes only the documented internal Solana lending sentinel, not an arbitrary EVM chain", () => {
  const mint = "So11111111111111111111111111111111111111112";
  expect(
    evidenceLinks(evidenceIdentity({ mint, chainId: 900001 }))[0].href,
  ).toBe(`https://solscan.io/token/${mint}`);
  expect(evidenceIdentity({ chainId: 1, chain: "Solana" }).conflict).toBe(true);
});
it("an intervening distant quote cannot hide a concurrent price discrepancy", () => {
  expect(
    assess([row(), row({ at: now - 120000 }), row({ priceUsd: 130 })]).conflict,
  ).toBe(true);
});
