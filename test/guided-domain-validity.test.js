import { afterEach, expect, it, vi } from "vitest";
import {
  guidedSourceState,
  guidedTemporalState,
} from "../src/lib/intent-ai/guidedReadQuality.js";
import { readAutomaticOrderEvidence } from "../src/lib/intent-ai/guidedAutomaticOrders.js";
import {
  readGuidedSurface,
  solanaListedEvidence,
} from "../src/lib/intent-ai/guidedSurfaceData.js";
import {
  analyzeGuided,
  poolScenarioReport,
} from "../src/lib/intent-ai/guidedFinanceData.js";
import { runGuidedAnalysis } from "../src/lib/intent-ai/guidedAnalysisRuntime.js";
import { rankPools } from "../src/lib/intent-ai/guidedFinance.js";
import {
  summarizePublicRead,
  probePublicData,
  PUBLIC_READ_PATHS,
} from "../scripts/check-guided-public-data.mjs";
const now = Date.now();
const token = {
  key: "eth",
  symbol: "ETH",
  decimals: 18,
  coingeckoId: "ethereum",
};
const catalog = {
  tokens: [token],
  chains: [{ id: "1", name: "Ethereum" }],
  chainName: "Ethereum",
  yieldChain: "Ethereum",
};
const state = (category, action, values = {}) => ({
  category,
  action,
  values: { chain: "1", from: "eth", amount: "2", days: "365", ...values },
});
const pool = {
  id: "p",
  chain: "Ethereum",
  project: "real-feed-fixture",
  symbol: "ETH",
  apy: 10,
  tvlUsd: 1e8,
};
const gateway = vi.fn(async () => ({ ok: false, error: "OFFLINE" }));
const knowledge = async () => [];
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
it.each([
  { ok: true, data: { live: false, markets: [], status: "UNAVAILABLE" } },
  { ok: true, meta: { dataStatus: "stale" }, data: { markets: [] } },
  { source: "unavailable", sentiment: { score: 50 }, breadth: { total: 0 } },
  { ok: true, data: { data: { offline: true } } },
])("rejects misleading HTTP-200 payload %j", (payload) =>
  expect(guidedSourceState(payload)).toBe("unavailable"),
);
it.each([
  { quoteAt: now - 600000 },
  { quoteAt: now + 120000 },
  { expiresAt: now - 1 },
  { data: { updatedAt: now - 600000 } },
  { meta: { generatedAt: new Date(now - 600000).toISOString() } },
])("does not accept old, future or expired evidence %j", (payload) =>
  expect(guidedTemporalState(payload, 300000, now)).toBe("unavailable"),
);
it("quote time takes precedence over a fresh wrapper snapshot", () => {
  expect(
    guidedTemporalState({ at: now, quoteAt: now - 600000 }, 300000, now),
  ).toBe("unavailable");
});
it("does not display fallback signal scores when no source exists", async () => {
  const r = await readGuidedSurface(state("signals", "overview"), catalog, {
    loaders: {
      signals: async () => ({
        source: "unavailable",
        at: now,
        sentiment: { score: 50 },
        aiConfidence: 65,
        breadth: { total: 0 },
      }),
      "verified-product-knowledge": knowledge,
    },
  });
  expect(r.reads[0].status).toBe("unavailable");
  expect(r.metrics).toEqual([]);
  expect(r.presentation.blocks).toEqual([]);
});
it("rejects stale futures envelopes instead of showing a healthy empty market", async () => {
  const r = await readGuidedSurface(state("futures", "onchain"), catalog, {
    loaders: {
      futures: async () => ({
        ok: true,
        data: { live: false, status: "UNAVAILABLE", markets: [] },
        meta: { dataStatus: "stale" },
      }),
      "verified-product-knowledge": knowledge,
    },
  });
  expect(r.reads[0].status).toBe("unavailable");
  expect(r.metrics).toEqual([]);
});
it("empty successful futures lists are incomplete evidence", async () => {
  const r = await readGuidedSurface(state("futures", "onchain"), catalog, {
    loaders: {
      futures: async () => ({ ok: true, data: { markets: [] } }),
      "verified-product-knowledge": knowledge,
    },
  });
  expect(r.reads[0].status).toBe("partial");
});
it("drops explicitly stale/offline equity rows despite current top-level time", () => {
  const data = solanaListedEvidence(
    {
      at: now,
      equities: [
        { symbol: "BAD", liquidity: 100000, usdPrice: 500, offline: true },
        {
          symbol: "OLD",
          liquidity: 100000,
          usdPrice: 500,
          quoteAt: now - 600000,
        },
      ],
    },
    "equities",
  );
  expect(data.equities).toEqual([]);
  expect(data.dataStatus).toBe("insufficient-evidence");
});
it("reports sandbox insurance as sandbox, never real active coverage", async () => {
  const r = await readGuidedSurface(
    state("insurance", "marketplace"),
    catalog,
    {
      loaders: {
        insuranceProducts: async () => ({
          ok: true,
          data: {
            products: [
              { name: "Test", sandbox: true, providerStatus: "SANDBOX" },
            ],
          },
        }),
        "verified-product-knowledge": knowledge,
      },
    },
  );
  expect(r.warnings.join(" ")).toContain("sandbox products");
  expect(
    r.presentation.blocks.some((b) =>
      b.fields.some((f) => f.key === "sandbox"),
    ),
  ).toBe(true);
});
it("does not use nested stale loan rates or account health", async () => {
  const r = await analyzeGuided(state("loan", "borrow"), catalog, {
    loaders: {
      lending: async () => ({
        reserve: { ok: true, stale: true, borrowApyPct: 999 },
        account: { ok: true, offline: true, totalDebtUsd: 999 },
      }),
    },
  });
  expect(r.metrics.some((m) => m.value.includes("999"))).toBe(false);
  expect(r.charts).toEqual([]);
  expect(r.reads.find((r) => r.name === "lending-reserve").status).toBe(
    "unavailable",
  );
});
it("does not expose an expired swap output", async () => {
  const r = await analyzeGuided(state("swap", "swap", { to: "eth" }), catalog, {
    loaders: {
      quote: async () => ({ amountOut: 999, expiresAt: now - 10 }),
      markets: async () => [],
    },
  });
  expect(r.metrics.some((m) => m.value.includes("999"))).toBe(false);
});
it.each([
  { offline: true },
  { stale: true },
  { dataStatus: "unavailable" },
  { freshness: "stale" },
])("does not rank a bad pool %j", (flags) => {
  expect(rankPools([{ ...pool, ...flags }], {})).toEqual([]);
});
it("rebuilds selected pool evidence and never labels token amounts as USD gains", () => {
  const r = poolScenarioReport(
    {
      observedAt: Date.now(),
      inputUnit: "ETH",
      presentation: { title: "old" },
    },
    pool,
    { amount: "2", days: "365" },
  );
  expect(r.metrics.at(-1).label).not.toContain("(USD)");
  expect(Number(r.metrics.at(-1).value)).toBeCloseTo(0.2);
  expect(r.presentation.title).not.toBe("old");
});
it("prices capital by explicit reference identity before the dollar opportunity engine", async () => {
  const r = await runGuidedAnalysis(state("farm", "bestPools"), catalog, {
    gateway,
    loaders: {
      yields: async () => ({ at: now, pools: [pool] }),
      capitalMarket: async () => [
        {
          id: "ethereum",
          symbol: "ETH",
          price: 2000,
          dataProvenance: "live",
          lastUpdated: now,
        },
      ],
    },
  });
  expect(r.capitalUsd).toBe(4000);
  expect(
    r.reads.find((r) => r.name === "shared-opportunity-engine-v2").status,
  ).toBe("local");
});
it.each([
  {
    id: "same-symbol-imposter",
    symbol: "ETH",
    price: 2000,
    dataProvenance: "live",
    lastUpdated: now,
  },
  {
    id: "ethereum",
    price: 2000,
    dataProvenance: "live",
    lastUpdated: now - 600000,
  },
  { id: "ethereum", price: 2000, dataProvenance: "live" },
])(
  "does not infer dollar capital from bad or unidentified valuation %j",
  (observation) => {
    return runGuidedAnalysis(state("farm", "bestPools"), catalog, {
      gateway,
      loaders: {
        yields: async () => ({ at: now, pools: [pool] }),
        capitalMarket: async () => [observation],
      },
    }).then((r) => {
      expect(r.capitalUsd).toBeUndefined();
      expect(
        r.reads.find((r) => r.name === "shared-opportunity-engine-v2").status,
      ).toBe("not-consulted");
    });
  },
);
it("reads automatic order counts without writes, signing or declaring local records live", async () => {
  const setItem = vi.fn();
  const storage = {
    getItem: (key) =>
      JSON.stringify(
        key === "fbt-orders-v1"
          ? [
              {
                status: "active",
                amount: "SECRET-AMOUNT",
                wallet: "PRIVATE-ADDRESS",
              },
              { status: "active", keeper: { provider: "cow", state: "open" } },
            ]
          : key === "fbt-perp-orders-v1"
            ? [{ status: "active", venueState: "open", venueStateLive: true }]
            : [{ fromMint: "A", toMint: "B" }],
      ),
    setItem,
  };
  const r = readAutomaticOrderEvidence(storage);
  expect(r).toMatchObject({
    dataStatus: "partial",
    localWatchCount: 1,
    keeperRecordCount: 1,
    perpRecordCount: 1,
    handoffCount: 1,
    unknownStateCount: 2,
  });
  expect(JSON.stringify(r)).not.toMatch(/SECRET-AMOUNT|PRIVATE-ADDRESS/);
  expect(setItem).not.toHaveBeenCalled();
  const report = await readGuidedSurface(
    state("signals", "automatic"),
    catalog,
    {
      loaders: {
        automaticOrders: async () => r,
        "verified-product-knowledge": knowledge,
      },
    },
  );
  expect(
    report.presentation.blocks.some((b) =>
      b.fields.some((f) => f.key === "localWatchCount"),
    ),
  ).toBe(true);
  expect(report.warnings.join(" ")).toContain("No order, signature");
});
it("does not turn broken order storage into zero live orders", () => {
  expect(
    readAutomaticOrderEvidence({ getItem: () => "{broken" }),
  ).toMatchObject({ dataStatus: "unavailable" });
  expect(
    readAutomaticOrderEvidence({ getItem: () => "{broken" }).localWatchCount,
  ).toBeUndefined();
});
it("never passes automatic-order records to the external gateway", async () => {
  const send = vi.fn(async () => ({ ok: false }));
  await runGuidedAnalysis(state("signals", "automatic"), catalog, {
    gateway: send,
    loaders: {
      automaticOrders: async () => ({
        localWatchCount: 123456,
        description: "PRIVATE-LOCAL-RECORD",
      }),
      "verified-product-knowledge": knowledge,
    },
  });
  expect(JSON.stringify(send.mock.calls)).not.toMatch(
    /123456|PRIVATE-LOCAL-RECORD/,
  );
});
it("public operational probe uses GET only, fixed public paths, no private payload", async () => {
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ ok: true })));
  const results = await probePublicData("http://test.invalid", fetcher);
  expect(results).toHaveLength(PUBLIC_READ_PATHS.length);
  for (const [, init] of fetcher.mock.calls) {
    expect(init.method).toBe("GET");
    expect(init.body).toBeUndefined();
  }
  expect(results.every((r) => r.executionVerified === false)).toBe(true);
  expect(
    summarizePublicRead(
      "/api/signals/pulse",
      { source: "unavailable", breadth: { total: 0 } },
      200,
    ).quality,
  ).toBe("unavailable");
});

it("rejects fallback pulse scores at the shared client used by the Signals page", async () => {
  const { getSignalPulse } = await import("../src/lib/signalApi.js");
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            source: "unavailable",
            breadth: { total: 0 },
            sentiment: { score: 50 },
          }),
        ),
    ),
  );
  expect(await getSignalPulse()).toBeNull();
});
it("does not apply connected EVM risk to a Solana request or a cached snapshot", async () => {
  for (const [chain, fromSnapshot] of [
    ["solana", false],
    ["1", true],
  ]) {
    const r = await runGuidedAnalysis(
      state("wallet", "analysis", { chain, address: "connected" }),
      catalog,
      {
        gateway,
        wallet: { address: "0x" + "1".repeat(40) },
        portfolio: {
          fromSnapshot,
          updatedAt: Date.now(),
          rows: [{ chainId: 1, symbol: "ETH", value: 9999 }],
        },
        loaders: { walletIntelligence: async () => null },
      },
    );
    expect(
      r.reads.some((r) => r.name === "shared-ten-family-risk-engine"),
    ).toBe(false);
  }
});
it("does not use an expired bridge quote even if its raw output is positive", async () => {
  const c = {
    ...catalog,
    destinationTokens: [{ key: "dest", symbol: "USDC", decimals: 6 }],
  };
  const r = await analyzeGuided(
    state("bridge", "bridge", { to: "dest", toChain: "56" }),
    c,
    {
      loaders: {
        quote: async () => ({
          toAmount: "123456789",
          expiresAt: Date.now() - 1,
        }),
        markets: async () => [],
      },
    },
  );
  expect(
    r.metrics.some((m) => m.label === "Indicative output, not execution"),
  ).toBe(false);
  expect(r.reads.find((r) => r.name === "quote").status).toBe("unavailable");
});

it("does not round a positive tiny indicative token output to zero", async () => {
  const r = await analyzeGuided(state("swap", "swap", { to: "eth" }), catalog, {
    loaders: {
      quote: async () => ({ amountOut: 1e-12 }),
      markets: async () => [],
    },
  });
  const output = r.metrics.find(
    (m) => m.label === "Indicative output, not execution",
  );
  expect(output.value).not.toBe("0 ETH");
  expect(Number(output.value.split(" ")[0])).toBeGreaterThan(0);
});
