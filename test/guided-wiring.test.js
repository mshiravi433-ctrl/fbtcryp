import { afterEach, describe, expect, it, vi } from "vitest";
import {
  guidedSurfaces,
  surfaceFor,
  surfaceSteps,
} from "../src/lib/intent-ai/guidedSurfaces.js";
import {
  createGuidedState,
  guidedEntry,
  guidedMenus,
  handoffRoute,
  answerGuided,
} from "../src/lib/intent-ai/guidedFinance.js";
import { guidedCatalog } from "../src/lib/intent-ai/guidedFinanceCatalog.js";
import {
  evidenceRows,
  readGuidedSurface,
  sourceState,
} from "../src/lib/intent-ai/guidedSurfaceData.js";
import { runGuidedAnalysis } from "../src/lib/intent-ai/guidedAnalysisRuntime.js";
const catalog = {
  chains: [{ id: "1", name: "Ethereum" }],
  chainName: "Ethereum",
  tokens: [
    {
      key: "usdc",
      symbol: "USDC",
      address: "0x0000000000000000000000000000000000000001",
      decimals: 6,
    },
    { key: "eth", symbol: "ETH", decimals: 18 },
  ],
  destinationTokens: [],
  yieldChain: "Ethereum",
};
const gateway = () =>
  vi.fn(async () => ({
    ok: true,
    text: "Evidence-based commentary.",
    provider: "test-provider",
  }));
const knowledge = async () => [];
const review = (category, action, values = {}) => ({
  ...createGuidedState(category, action),
  phase: "review",
  values,
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it.each([
  ["امنیت", "security"],
  ["بیمه", "insurance"],
  ["محافظت", "protection"],
  ["یادگیری", "learn"],
  ["ازمایشگاه", "lab"],
  ["امتیاز", "rewards"],
  ["توسع دهنده", "developers"],
  ["جهانی", "global"],
  ["سیگنال", "signals"],
  ["فیوچرز", "futures"],
  ["سهام", "stocks"],
])("wires the %s entry into its in-chat service", (text, category) => {
  expect(guidedEntry(text).category).toBe(category);
  expect(guidedMenus[category].length).toBeGreaterThan(0);
});
const cases = Object.entries(guidedSurfaces).flatMap(([category, actions]) =>
  Object.entries(actions).map(([action, spec]) => ({ category, action, spec })),
);
it.each(cases)(
  "$category/$action calls its registered reader and keeps real tab handoff",
  async ({ category, action, spec }) => {
    if (category === 'stocks') {
      const { loadStockResearchCatalog } = await import('../src/lib/intent-ai/guidedStockResearch.js');
      const stockCatalog = vi.fn(async () => [{ id: 'test-instrument', referenceId: 'test-instrument', symbol: 'TEST', chainId: 'reference', instrumentType: 'protocol-token' }]);
      const selectedCatalog = await loadStockResearchCatalog({ category, action }, { loaders: { stockCatalog } });
      const state = review(category, action, { from: selectedCatalog.tokens[0].key });
      const report = await readGuidedSurface(state, selectedCatalog, { loaders: { stockCatalog, stockHistory: async () => null, stockQuote: async () => null } });
      expect(report.stockAnalysis.instrument.symbol).toBe('TEST');
      expect(stockCatalog).toHaveBeenCalledTimes(2);
      expect(report.reads[0].name).toBe('selected-stock-identity');
      expect(handoffRoute(state, selectedCatalog)).toBe(spec.route);
      return;
    }
    if (category === 'futures' && !['positions', 'spot'].includes(action)) {
      const { loadFuturesResearchCatalog } = await import('../src/lib/intent-ai/guidedFuturesResearch.js');
      const futuresCatalog = vi.fn(async () => ({ markets: [{ marketId: '7', symbol: 'TEST/USD', mid: 23, maxLeverage: 10, priceAt: Date.now(), isMarketOpen: true }] }));
      const selectedCatalog = await loadFuturesResearchCatalog({ category, action }, { loaders: { futuresCatalog } });
      const state = review(category, action, { from: selectedCatalog.tokens[0].key, budget: '100', leverage: '2' });
      const report = await readGuidedSurface(state, selectedCatalog, { loaders: { futuresCatalog, futuresHistory: async () => null } });
      expect(report.futuresAnalysis.instrument.symbol).toBe('TEST/USD');
      expect(report.futuresAnalysis.instrument.price).toBe(23);
      expect(new URL(handoffRoute(state, selectedCatalog), 'https://app.invalid').pathname).toBe('/perp');
      return;
    }
    if (['news', 'shop'].includes(category)) {
      const read = vi.fn(async () => category === 'news'
        ? { items: [{ title: 'Bitcoin sourced headline', source: 'test-desk', at: Date.now(), url: 'https://example.com/report', cats: [action] }] }
        : action === 'readiness' ? { whitelabelConfigured: true } : { live: true, rows: [{ family: 'TEST', name: 'TEST', country: 'NL' }] });
      const selectedCatalog = { ...catalog, countries: [{ id: 'NL', name: 'Netherlands' }], tokens: [{ key: `${action}:NL:TEST`, family: 'TEST', symbol: 'TEST' }] };
      const state = review(category, action, { country: 'NL', from: selectedCatalog.tokens[0].key });
      const report = await readGuidedSurface(state, selectedCatalog, { loaders: { [spec.reader]: read } });
      expect(read).toHaveBeenCalledOnce();
      expect(report.domainResearch.sections[0].entries.length).toBeGreaterThan(0);
      const route = new URL(handoffRoute(state, selectedCatalog), 'https://app.invalid');
      expect(route.pathname).toBe(category === 'shop' ? '/shop' : '/news');
      return;
    }
    const read = vi.fn(async () => ({
      status: "ACTIVE",
      name: spec.en,
      priceUsd: 23,
    }));
    const state = review(category, action, { chain: "1", from: "usdc" });
    const report = await readGuidedSurface(state, catalog, {
      wallet: { address: "0x" + "1".repeat(40) },
      solanaAddress: "1".repeat(32),
      loaders: { [spec.reader]: read, "verified-product-knowledge": knowledge },
    });
    expect(read).toHaveBeenCalledOnce();
    expect(report.reads.find((r) => r.name === spec.reader).status).not.toBe(
      "unavailable",
    );
    expect(report.metrics.some((m) => m.value === "23")).toBe(true);
    const route = new URL(handoffRoute(state, catalog), "https://app.invalid");
    const expected = new URL(spec.route, "https://app.invalid");
    expect(route.pathname).toBe(expected.pathname);
    for (const [key, value] of expected.searchParams)
      expect(route.searchParams.get(key)).toBe(value);
  },
);
it("keeps static dictionaries distinct from observed prices", async () => {
  const report = await readGuidedSurface(review("learn", "docs"), catalog, {
    loaders: { "verified-product-knowledge": knowledge },
  });
  expect(report.reads.find((r) => r.name === "docs").status).toBe("static");
  expect(report.metrics.some((r) => r.label.includes("title"))).toBe(true);
});
it("actually reads the FAQ answer schema, not nonexistent q/a fields", async () => {
  const report = await readGuidedSurface(review("learn", "help"), catalog, {
    loaders: { "verified-product-knowledge": knowledge },
  });
  expect(
    report.metrics.some(
      (r) => r.label.includes("answer") && r.value.length > 30,
    ),
  ).toBe(true);
});
it("does not hide asset-token arrays as if they were secret access tokens", () => {
  expect(
    evidenceRows({ tokens: [{ symbol: "USDC", price: 1 }] }).map(
      (r) => r.value,
    ),
  ).toEqual(["USDC", "1"]);
  expect(
    evidenceRows({
      privateKey: { value: "SECRET" },
      accessToken: "SECRET",
      headers: { value: "SECRET" },
      name: "safe",
    }),
  ).toEqual([{ label: "name", value: "safe" }]);
});
it.each([
  { ok: false },
  { live: false },
  { meta: { stale: true } },
  { dataStatus: "stale" },
  { dataProvenance: "offline" },
  { freshness: "STALE" },
])("rejects unavailable/stale envelopes: %j", (payload) =>
  expect(sourceState(payload)).toBe("unavailable"),
);
it("does not call personal reads without the matching wallet", async () => {
  const reader = vi.fn();
  const r = await readGuidedSurface(review("insurance", "coverage"), catalog, {
    loaders: {
      insuranceCoverage: reader,
      "verified-product-knowledge": knowledge,
    },
  });
  expect(reader).not.toHaveBeenCalled();
  expect(r.warnings.join(" ")).toContain("wallet");
});
it("uses security token chain query matching the real page client contract", async () => {
  const fetch = vi.fn(
    async () =>
      new Response(
        JSON.stringify({
          ok: true,
          data: { subject: { symbol: "USDC" }, score: 47 },
          meta: { freshness: "LIVE" },
        }),
        { status: 200 },
      ),
  );
  vi.stubGlobal("fetch", fetch);
  const r = await readGuidedSurface(
    review("security", "tokens", { chain: "1", from: "usdc" }),
    catalog,
    { loaders: { "verified-product-knowledge": knowledge } },
  );
  expect(fetch.mock.calls[0][0]).toContain(
    "/security/token/0x0000000000000000000000000000000000000001?chain=1",
  );
  expect(r.metrics.some((m) => m.value === "47")).toBe(true);
});
it("limits security pickers to real EVM contract assets without asking for pasted addresses", async () => {
  const c = await guidedCatalog(review("security", "tokens", { chain: "1" }));
  expect(c.chains.some((c) => c.id === "solana")).toBe(false);
  expect(c.tokens.length).toBeGreaterThan(0);
  expect(
    c.tokens.every((t) => !t.native && /^0x[0-9a-f]{40}$/i.test(t.address)),
  ).toBe(true);
});
it("reads the real futures market client and renders its data envelope", async () => {
  const fetch = vi.fn(
    async () =>
      new Response(
        JSON.stringify({
          ok: true,
          data: {
            markets: [{ symbol: "SOL", markPrice: 145, fundingRate: 0.001 }],
          },
          meta: { freshness: "LIVE" },
        }),
        { status: 200 },
      ),
  );
  vi.stubGlobal("fetch", fetch);
  const r = await readGuidedSurface(review("futures", "onchain"), catalog, {
    loaders: { "verified-product-knowledge": knowledge },
  });
  expect(fetch.mock.calls[0][0]).toContain(
    "/v1/futures/markets?provider=drift",
  );
  expect(r.metrics.some((m) => m.value === "145")).toBe(true);
});
it("reads the actual global console endpoint, not crypto dominance as a national economy", async () => {
  const fetch = vi.fn(
    async () =>
      new Response(
        JSON.stringify({ ok: true, summary: "Observed global context." }),
        { status: 200 },
      ),
  );
  vi.stubGlobal("fetch", fetch);
  const r = await readGuidedSurface(review("global", "macro"), catalog, {
    loaders: { "verified-product-knowledge": knowledge },
  });
  expect(fetch.mock.calls.some(([url]) => url.includes("/ai/global/cross-asset?lang=en"))).toBe(true);
  expect(fetch.mock.calls.some(([url]) => url.includes("/ai/global/intelligence?lang=en"))).toBe(true);
  expect(r.metrics[0].value).toContain("Observed global");
});
it("keeps measured data when the external gateway fails and exposes the failure", async () => {
  const r = await runGuidedAnalysis(review("signals", "overview"), catalog, {
    gateway: async () => ({ ok: false, error: "RATE_LIMITED" }),
    loaders: {
      signals: async () => ({ score: 42 }),
      "verified-product-knowledge": knowledge,
    },
  });
  expect(r.metrics.some((m) => m.value === "42")).toBe(true);
  expect(
    r.reads.find((r) => r.name === "evidence-gated-ai-gateway"),
  ).toMatchObject({ status: "unavailable", code: "RATE_LIMITED" });
  expect(r.advisory).toBeUndefined();
});
it("connects the Cortex to verified live data only and records the provider that really answered", async () => {
  const cortexTick = vi.fn(async () => ({
      ok: true,
      readout: { dominantRegime: "risk-on", directionalDrive: 0.2 },
    })),
    send = gateway();
  const live = {
    id: "bitcoin",
    price: 65000,
    symbol: "BTC",
    change24h: 2,
    dataProvenance: "live",
    lastUpdated: Date.now(),
  };
  const r = await runGuidedAnalysis(review("whales", "topCoin"), catalog, {
    cortexTick,
    gateway: send,
    loaders: {
      markets: async () => [live, live, live, { ...live, offline: true }],
      chart: async () => [],
    },
  });
  expect(cortexTick).toHaveBeenCalledWith({ markets: [live, live, live] });
  expect(r.cortex.readout.dominantRegime).toBe("risk-on");
  expect(r.advisory.provider).toBe("test-provider");
  expect(send.mock.calls[0][0].user).toContain("risk-on");
});
it("does not wake a paused Cortex or invent a readout from stale markets", async () => {
  const cortexTick = vi.fn();
  const r = await runGuidedAnalysis(review("whales", "topCoin"), catalog, {
    cortexTick,
    gateway: gateway(),
    loaders: { markets: async () => [{ price: 5, dataProvenance: "offline" }] },
  });
  expect(cortexTick).not.toHaveBeenCalled();
  expect(r.cortex).toBeUndefined();
  expect(r.reads.find((r) => r.name === "device-cortex").status).toBe(
    "unavailable",
  );
});
it("does not silently pass token quantities as dollars to the opportunity engine", async () => {
  const r = await runGuidedAnalysis(
    review("farm", "bestPools", {
      chain: "1",
      from: "usdc",
      amount: "1000",
      days: "90",
    }),
    catalog,
    {
      gateway: gateway(),
      loaders: {
        yields: async () => ({
          at: Date.now(),
          pools: [
            {
              id: "p",
              symbol: "USDC",
              project: "aave",
              chain: "Ethereum",
              apy: 6,
              tvlUsd: 1e8,
            },
          ],
        }),
      },
    },
  );
  expect(
    r.reads.find((r) => r.name === "shared-opportunity-engine-v2").status,
  ).toBe("not-consulted");
  expect(r.engineFindings).toBeUndefined();
  expect(r.warnings.join(" ")).toContain("Input amount is in token units");
});
it("never sends personal balances, addresses or local lab state to the provider", async () => {
  const send = gateway(),
    address = "0x" + "1".repeat(40);
  const r = await runGuidedAnalysis(
    review("wallet", "analysis", { chain: "1", address: "connected" }),
    catalog,
    {
      gateway: send,
      wallet: { address },
      portfolio: {
        updatedAt: Date.now(),
        rows: [{ chainId: 1, symbol: "ETH", value: 123456.78 }],
      },
      loaders: { walletIntelligence: async () => null },
    },
  );
  const request = JSON.stringify(send.mock.calls[0][0]);
  expect(request).not.toContain(address);
  expect(request).not.toContain("123456");
  expect(r.reads.some((r) => r.name === "shared-ten-family-risk-engine")).toBe(
    true,
  );
});
it("carries read failures from the original six flows instead of swallowing them", async () => {
  const r = await runGuidedAnalysis(
    review("swap", "swap", {
      chain: "1",
      from: "usdc",
      to: "eth",
      amount: "10",
    }),
    catalog,
    {
      gateway: gateway(),
      loaders: {
        quote: async () => {
          throw new Error("RPC_DENIED");
        },
        markets: async () => [],
      },
    },
  );
  expect(r.reads.find((r) => r.name === "quote")).toMatchObject({
    status: "unavailable",
    code: "RPC_DENIED",
  });
});

it("security handoff retains selected network and the registry contract without asking for an address", () => {
  const route = handoffRoute(
    review("security", "tokens", { chain: "1", from: "usdc" }),
    catalog,
  );
  expect(route).toBe(
    "/security?tab=tokens&chain=1&addr=0x0000000000000000000000000000000000000001",
  );
  expect(handoffRoute(review("security", "tokens"), catalog)).toBeNull();
});
