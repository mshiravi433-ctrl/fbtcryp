import { describe, it, expect, vi, afterEach } from "vitest";
import {
  createGuidedState,
  guidedMenus,
  guidedSteps,
} from "../src/lib/intent-ai/guidedFinance.js";
import { analyzeGuided } from "../src/lib/intent-ai/guidedFinanceData.js";
import {
  readGuidedSurface,
  sourceState,
} from "../src/lib/intent-ai/guidedSurfaceData.js";
import { surfaceFor } from "../src/lib/intent-ai/guidedSurfaces.js";
import { guidedTimestamp } from "../src/lib/intent-ai/guidedReadQuality.js";
import { guidedLabEvidence } from "../src/lib/intent-ai/guidedLabEvidence.js";
const address = "0x0000000000000000000000000000000000000001";
const solana = "So11111111111111111111111111111111111111112";
const catalog = {
  chains: [{ id: "1", name: "Ethereum" }],
  tokens: [{ key: "usdc", symbol: "USDC", address, decimals: 6 }],
  destinationTokens: [],
};
const state = (category, action, values = {}) => ({
  ...createGuidedState(category, action),
  values,
});
afterEach(() => vi.unstubAllGlobals());
it.each(["unconfigured", "offline", "stale", "unavailable", "error"])(
  "rejects %s nested alongside live provenance",
  (status) => {
    expect(sourceState({ dataProvenance: "live", freshness: { status } })).toBe(
      "unavailable",
    );
  },
);
it.each(["partial", "insufficient-evidence", "scanning"])(
  "does not call %s complete observed data",
  (dataStatus) => {
    expect(sourceState({ ok: true, dataStatus })).toBe("partial");
  },
);
it("accepts epoch milliseconds, seconds and ISO index times consistently", () => {
  const now = Date.now();
  expect(guidedTimestamp(now)).toBe(now);
  expect(guidedTimestamp(new Date(now).toISOString())).toBe(now);
  expect(guidedTimestamp(Math.floor(now / 1000))).toBe(
    Math.floor(now / 1000) * 1000,
  );
  expect(guidedTimestamp(null)).toBeNull();
});
it("reads the connected Solana receive address rather than substituting EVM", async () => {
  const r = await analyzeGuided(
    state("wallet", "deposit", { chain: "solana" }),
    catalog,
    { wallet: { address }, solanaAddress: solana },
  );
  expect(r.metrics).toContainEqual(expect.objectContaining({ value: solana }));
  expect(JSON.stringify(r.metrics)).not.toContain(address);
});
it("asks for the network before an address-specific history read", () => {
  expect(guidedSteps("wallet", "intelligence")).toEqual(["chain", "address"]);
});
it("reads address-specific history and separates observed swaps without inferring profit", async () => {
  const r = await analyzeGuided(
    state("wallet", "intelligence", { chain: "solana", address: solana }),
    catalog,
    {
      loaders: {
        walletIntelligence: async () => ({
          chain: "solana",
          address: solana,
          dataStatus: "live",
          txCount: 7,
          sources: { history: "partial", balances: "unavailable" },
          verifiedSwaps: [],
          observedSwaps: [{ privateRow: true }],
        }),
      },
    },
  );
  expect(r.reads).toContainEqual(
    expect.objectContaining({ name: "wallet-history", status: "partial" }),
  );
  expect(r.reads).toContainEqual(
    expect.objectContaining({ name: "wallet-balances", status: "unavailable" }),
  );
  expect(r.metrics).toContainEqual(expect.objectContaining({ value: "7" }));
  expect(r.warnings.join(" ")).toContain("not a complete account ledger");
  expect(JSON.stringify(r)).not.toContain("privateRow");
});
it("does not case-fold Solana identities", async () => {
  const r = await analyzeGuided(
    state("wallet", "analysis", { chain: "solana", address: solana }),
    catalog,
    {
      loaders: {
        walletIntelligence: async () => ({
          dataStatus: "live",
          chain: "solana",
          address: solana.toLowerCase(),
          txCount: 999,
        }),
      },
    },
  );
  expect(r.metrics.some((m) => m.value === "999")).toBe(false);
  expect(r.warnings.join(" ")).toContain("did not match");
});
it("does not value the selected network using other-chain balances or call cache fresh", async () => {
  const r = await analyzeGuided(
    state("wallet", "analysis", { chain: "1", address: "connected" }),
    catalog,
    {
      wallet: { address },
      portfolio: {
        fromSnapshot: true,
        updatedAt: Date.now(),
        rows: [
          { chainId: 56, symbol: "OTHER", value: 12345 },
          { chainId: 1, symbol: "USDC", value: 10 },
        ],
      },
      loaders: { walletIntelligence: async () => null },
    },
  );
  expect(r.metrics[0].value).toBe("10");
  expect(r.reads).toContainEqual(
    expect.objectContaining({
      name: "connected-wallet-balances",
      status: "unavailable",
    }),
  );
});
it("passes the actual chain to security approvals GET", async () => {
  const fetch = vi.fn(
    async () => new Response(JSON.stringify({ ok: true, data: { count: 0 } })),
  );
  vi.stubGlobal("fetch", fetch);
  await readGuidedSurface(
    state("security", "approvals", { chain: "56" }),
    catalog,
    {
      wallet: { address },
      loaders: { "verified-product-knowledge": async () => [] },
    },
  );
  expect(fetch.mock.calls[0][0]).toContain(
    `/security/approvals/${address}?chain=56`,
  );
});
it.each([
  ["marketplace", "products"],
  ["providers", "providers"],
  ["coverage", "coverage"],
  ["claims", "claims"],
])(
  "preserves stale insurance %s envelopes rather than turning them into live arrays",
  async (action, key) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ok: true,
              freshness: { status: "stale" },
              data: { [key]: [{ name: "must-not-display" }] },
            }),
          ),
      ),
    );
    const r = await readGuidedSurface(state("insurance", action), catalog, {
      wallet: { address },
      loaders: { "verified-product-knowledge": async () => [] },
    });
    expect(r.reads[0].status).toBe("unavailable");
    expect(JSON.stringify(r.metrics)).not.toContain("must-not-display");
  },
);
it("projects the selected lab exercise and never reports practice NPCs as real ranks", () => {
  const s = {
    xp: 12,
    lessonsDone: 8,
    lessons: { completed: [1, 2] },
    paperTrades: [{ closed: true }],
    predictions: [{ settled: false }, { settled: true }],
    leaderboard: [{ name: "NPC", xp: 99999 }],
  };
  expect(guidedLabEvidence(s, "predict")).toMatchObject({ count: 2, done: 1 });
  expect(guidedLabEvidence(s, "paper")).toMatchObject({
    paperTrades: 1,
    done: 1,
  });
  expect(guidedLabEvidence(s, "level")).toMatchObject({ lessonsDone: 2 });
  expect(JSON.stringify(guidedLabEvidence(s, "leaderboard"))).not.toContain(
    "99999",
  );
});
it("rejects offline original-workflow payloads even if they contain tempting numbers", async () => {
  const r = await analyzeGuided(state("whales", "macro"), catalog, {
    loaders: {
      global: async () => ({
        offline: true,
        dataProvenance: "live",
        mcap: 12345,
      }),
    },
  });
  expect(r.metrics).toEqual([]);
  expect(r.reads[0].status).toBe("unavailable");
});
it("labels macro values with their actual units", async () => {
  const r = await analyzeGuided(state("whales", "macro"), catalog, {
    loaders: {
      global: async () => ({
        dataProvenance: "live",
        mcap: 12345,
        btcDominance: 56,
      }),
    },
  });
  expect(r.metrics).toContainEqual({
    label: "Crypto market capitalization",
    value: "12,345 USD",
  });
  expect(r.metrics).toContainEqual({
    label: "Bitcoin market share",
    value: "56 %",
  });
});
it("supports numeric verified index timestamps", async () => {
  const r = await analyzeGuided(
    state("whales", "topWallet", { chain: "1" }),
    catalog,
    {
      loaders: {
        whales: async () => ({
          dataStatus: "live",
          indexedAt: Date.now(),
          wallets: [{ chain: 1, label: "measured", score: 80 }],
        }),
      },
    },
  );
  expect(r.metrics.some((m) => m.label === "measured")).toBe(true);
});
describe("all registered options fail closed without data or wallet", () => {
  const cases = Object.entries(guidedMenus).flatMap(([c, actions]) =>
    actions.map((a) => [c, a]),
  );
  it.each(cases)("%s/%s", async (category, action) => {
    const fetch = vi.fn(() => {
      throw new Error("Unexpected network");
    });
    vi.stubGlobal("fetch", fetch);
    const s = state(category, action, {
      chain: "1",
      from: "usdc",
      to: "usdc",
      amount: "100",
      days: "30",
      budget: "100",
      targetApy: "5",
      monthlyReturn: "10",
    });
    const loaders = new Proxy({}, { get: () => async () => null });
    const r = await (surfaceFor(s) ? readGuidedSurface : analyzeGuided)(
      s,
      catalog,
      { loaders },
    );
    expect(Array.isArray(r.warnings)).toBe(true);
    expect(r.reads.some((r) => r.status === "observed")).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(r.canExecute).not.toBe(true);
  });
});
