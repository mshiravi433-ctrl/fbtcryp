import { describe, it, expect } from "vitest";
import { guidedEvidenceBlocks } from "../src/lib/intent-ai/guidedReportModel.js";
import { assessReportEvidence } from "../src/lib/intent-ai/evidenceIntegrity.js";
import { readGuidedSurface } from "../src/lib/intent-ai/guidedSurfaceData.js";
import { runGuidedAnalysis } from "../src/lib/intent-ai/guidedAnalysisRuntime.js";
import { createGuidedState } from "../src/lib/intent-ai/guidedFinance.js";
const now = Date.now();
const address = `0x${"1".repeat(40)}`;
const selected = { category: "swap", values: { chain: "1", from: "selected" } };
const catalog = { tokens: [{ key: "selected", address, symbol: "ETH" }] };
const market = (extra) => ({
  id: "ethereum",
  symbol: "ETH",
  name: "Ethereum",
  price: 123,
  lastUpdated: new Date(now).toISOString(),
  marketProvider: "coingecko",
  ...extra,
});
const future = (extra) => ({
  marketId: 0,
  symbol: "SOL-PERP",
  oraclePrice: 123,
  priceAt: now,
  ...extra,
});
const envelope = (provider = "drift", extra = {}) => ({
  ok: true,
  data: {
    provider,
    live: true,
    stale: false,
    generatedAt: now,
    markets: [future()],
    ...extra,
  },
  meta: { generatedAt: now, dataStatus: "live" },
});
function inspect(data, reader, options = {}) {
  const blocks = guidedEvidenceBlocks(data, { reader, now }).blocks;
  return {
    blocks,
    result: assessReportEvidence(blocks, { reader, now, ...options }),
  };
}
describe("actual report source schemas, not synthetic chain/address metadata", () => {
  it("retains marketProvider/id/lastUpdated without inventing a token contract", () => {
    const { blocks, result } = inspect({ markets: [market()] }, "markets");
    const coin = blocks.find((b) => b.observations.length);
    expect(coin.source).toBe("coingecko");
    expect(coin.at).toBe(now);
    expect(coin.timeBasis).toBe("row");
    expect(coin.identity.reference).toEqual({
      namespace: "coingecko",
      id: "ethereum",
    });
    expect(coin.identity.chainId).toBeNull();
    expect(coin.identity.address).toBeNull();
    expect(result).toMatchObject({
      checked: 1,
      eligible: 1,
      verdict: "CONDITIONAL_REVIEW",
      canExecute: false,
    });
    expect(result.reasons).toEqual([]);
  });
  it.each(["markets", "rwaTokens"])(
    "a reference never satisfies a selected contract (%s)",
    (reader) => {
      const { result } = inspect([market()], reader, {
        state: selected,
        catalog,
      });
      expect(result.verdict).toBe("ABSTAIN");
      expect(result.reasons).toContain("REQUEST_ENTITY_NOT_MATCHED");
      expect(result.reasons).toContain("SELECTED_ENTITY_COVERAGE_INCOMPLETE");
    },
  );
  it("does not let an arbitrary reader turn any id into an instrument", () => {
    expect(inspect([market()], "knowledge").result.reasons).toContain(
      "EXACT_ENTITY_MISSING",
    );
  });
  it("does not infer a provider from adapter health or the reader name", () => {
    const { result } = inspect([market({ marketProvider: null })], "markets");
    expect(result.reasons).toContain("SOURCE_UNSPECIFIED");
    expect(result.reasons).toContain("EXACT_ENTITY_MISSING");
  });
  it("preserves quoteSource and quoteAt emitted by the stock reader", () => {
    const { result, blocks } = inspect(
      {
        tokens: [
          {
            name: "Stock",
            chainId: 1,
            tokenAddress: address,
            quoteSource: "stock-price-feed",
            quoteAt: now,
            priceUsd: 100,
          },
        ],
      },
      "robinhood",
    );
    expect(result.verdict).toBe("CONDITIONAL_REVIEW");
    expect(blocks.find((b) => b.observations.length).source).toBe(
      "stock-price-feed",
    );
  });
  it("inherits futures provider context, not response time, and preserves market zero", () => {
    const { result, blocks } = inspect(envelope(), "futures");
    const quote = blocks.find((b) => b.observations.length);
    expect(quote.identity).toMatchObject({
      marketId: "0",
      venue: "drift",
      chainId: null,
    });
    expect(quote.source).toBe("drift");
    expect(result).toMatchObject({
      checked: 1,
      eligible: 1,
      verdict: "CONDITIONAL_REVIEW",
    });
    expect(
      inspect(
        envelope("drift", { markets: [future({ priceAt: null })] }),
        "futures",
      ).result.reasons,
    ).toContain("SNAPSHOT_NOT_QUOTE_TIME");
  });
  it("does not merge equal venue IDs, even when both declare the same chain", () => {
    const data = {
      venues: [
        envelope("drift", {
          chainId: 501,
          markets: [future({ priceUsd: 100 })],
        }),
        envelope("ostium", {
          chainId: 501,
          markets: [future({ priceUsd: 200 })],
        }),
      ],
    };
    expect(inspect(data, "perpMarkets").result).toMatchObject({
      checked: 2,
      eligible: 2,
      conflict: false,
    });
    data.venues[1].data.provider = "drift";
    expect(inspect(data, "perpMarkets").result).toMatchObject({
      eligible: 0,
      conflict: true,
    });
  });
  it("does not merge reference IDs from different providers", () => {
    expect(
      inspect(
        [
          market({ priceUsd: 100 }),
          market({ marketProvider: "coinlore", priceUsd: 200 }),
        ],
        "markets",
      ).result.conflict,
    ).toBe(false);
    expect(
      inspect([market({ priceUsd: 100 }), market({ priceUsd: 200 })], "markets")
        .result.conflict,
    ).toBe(true);
  });
  it("still rejects an unscoped market ID even with a chain", () => {
    expect(
      inspect([future({ chainId: 501, source: "some-feed" })], "futures").result
        .reasons,
    ).toContain("EXACT_ENTITY_MISSING");
  });
  it.each([
    [{ priceAt: now - 400000 }, "SOURCE_TIME_STALE"],
    [{ priceAt: now + 120000 }, "SOURCE_TIME_FUTURE"],
    [{ oraclePrice: 0 }, "INVALID_PRICE"],
  ])("preserves quote safeguards: %j", (extra, reason) => {
    const { result } = inspect(
      envelope("drift", { markets: [future(extra)] }),
      "futures",
    );
    expect(result.verdict).toBe("ABSTAIN");
    expect(result.reasons).toContain(reason);
  });
  it("a fresh row cannot launder parent partial coverage", () => {
    const { result } = inspect(
      { dataStatus: "partial", venues: [envelope()] },
      "perpMarkets",
    );
    expect(result.verdict).toBe("ABSTAIN");
    expect(result.reasons).toContain("NON_CURRENT_OR_PARTIAL");
  });
  it("keeps wrappers visible but does not count them as rejected financial observations", () => {
    const { result } = inspect(
      {
        name: "Configured desk",
        configured: true,
        source: "feed",
        at: now,
        markets: [market()],
      },
      "markets",
    );
    expect(result).toMatchObject({ checked: 1, eligible: 1, metadataCount: 1 });
    expect(result.reasons).not.toContain("NO_NUMERIC_OBSERVATION");
  });
  it("static method is not applicable, never eligible market evidence", () => {
    const { result } = inspect(
      { name: "Guide", configured: true },
      "knowledge",
    );
    expect(result).toMatchObject({
      verdict: "NOT_APPLICABLE",
      checked: 0,
      eligible: 0,
      canExecute: false,
    });
    expect(result.reasons).toEqual([]);
    expect(
      inspect({ name: "Configured", configured: true }, "markets").result,
    ).toMatchObject({ verdict: "ABSTAIN", checked: 0, eligible: 0 });
  });
  it("real surface builder passes the selection catalog instead of always failing selected coverage", async () => {
    const state = {
      ...createGuidedState("futures", "onchain"),
      values: selected.values,
    };
    const report = await readGuidedSurface(state, catalog, {
      loaders: {
        futures: async () =>
          envelope("drift", {
            markets: [
              future({
                marketId: undefined,
                chainId: 1,
                tokenAddress: address,
              }),
            ],
          }),
      },
    });
    expect(report.presentation.integrity.verdict).toBe("CONDITIONAL_REVIEW");
  });
  it("actual runtime forwards corrected evidence to the gateway, no write authority", async () => {
    let payload;
    const report = await runGuidedAnalysis(
      { ...createGuidedState("futures", "onchain"), values: {} },
      { tokens: [] },
      {
        loaders: {
          futures: async () => envelope(),
          "verified-product-knowledge": async () => [],
        },
        gateway: async (value) => {
          payload = value;
          return { ok: false, error: "NO_EXTERNAL_MODEL" };
        },
      },
    );
    expect(report.evidenceDecision).toMatchObject({
      verdict: "CONDITIONAL_REVIEW",
      eligible: 1,
      canExecute: false,
    });
    expect(payload.user).toContain("CONDITIONAL_REVIEW");
  });
});
