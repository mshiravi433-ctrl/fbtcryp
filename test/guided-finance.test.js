import { describe, it, expect, vi, afterEach } from "vitest";
import {
  guidedEntry,
  guidedMenus,
  guidedSteps,
  createGuidedState,
  answerGuided,
  guidedReplyValue,
  validateGuidedField,
  handoffRoute,
  numeric,
  yieldScenario,
  stressHealth,
  rankPools,
} from "../src/lib/intent-ai/guidedFinance.js";
import { guidedCatalog } from "../src/lib/intent-ai/guidedFinanceCatalog.js";
import {
  analyzeGuided,
  observedChart,
  marketCandidates,
  poolScenarioReport,
  boundedRead,
} from "../src/lib/intent-ai/guidedFinanceData.js";
const catalog = {
  chains: [
    { id: "1", name: "Ethereum" },
    { id: "42161", name: "Arbitrum" },
    { id: "solana", name: "Solana" },
  ],
  tokens: [
    {
      key: "usdc",
      symbol: "USDC",
      address: "0x0000000000000000000000000000000000000001",
    },
    { key: "eth", symbol: "ETH", native: true },
  ],
  destinationTokens: [{ key: "dest", symbol: "USDC" }],
  yieldChain: "Ethereum",
};
const swap = () => ({
  ...createGuidedState("swap", "swap"),
  phase: "review",
  step: 4,
  values: { chain: "1", from: "usdc", to: "eth", amount: "10" },
});
afterEach(() => vi.useRealTimers());
it.each([
  ["سواپ", "swap"],
  ["بریج", "bridge"],
  ["وام", "loan"],
  ["فارم", "farm"],
  ["کیف پول", "wallet"],
  ["نهنگ‌ها", "whales"],
  ["swap", "swap"],
  ["سواپ میخواهم بزنم", "swap"],
])("routes a bare %s to its service menu", (raw, category) =>
  expect(guidedEntry(raw)?.category).toBe(category),
);
it.each([
  "swap 100 USDC to ETH on Base",
  "Explain my bridge transaction failure",
  "نرخ سود وام اتریوم چقدر است؟",
  "لطفا سواپ را لغو کن",
  "hello",
])("does not steal detailed requests: %s", (raw) =>
  expect(guidedEntry(raw)).toBeNull(),
);
it("covers every requested action family", () => {
  expect(guidedMenus.loan).toEqual(["borrow", "supply", "repay", "position"]);
  expect(guidedMenus.farm).toContain("tokenNeeds");
  expect(guidedMenus.wallet).toContain("counterfactual");
  expect(guidedMenus.whales).toHaveLength(10);
  expect(guidedMenus.whales).toContain("topTrades");
});
it.each(["۰٫۲۵", "٠٫٢٥", "0.25"])("accepts exact decimal input %s", (v) =>
  expect(numeric(v)).toBe(0.25),
);
it.each(["", "-1", "Infinity", "1e9", "1,000", "NaN", "0x10", "12 apples"])(
  "rejects ambiguous or invalid numeric input %s",
  (v) => expect(numeric(v)).toBeNull(),
);
it("walks the swap chain/token/token/amount steps without executing anything", () => {
  let state = createGuidedState("swap", "swap");
  for (const value of ["1", "usdc", "eth", "۱۰"])
    state = answerGuided(state, value, catalog);
  expect(state.phase).toBe("review");
  expect(state.values.amount).toBe("10");
  expect(state.report).toBeNull();
});
it("refuses same-token swaps and same-chain bridges", () => {
  const state = { ...swap(), step: 2, phase: "form" };
  expect(answerGuided(state, "usdc", catalog)).toBeNull();
  const bridge = {
    ...createGuidedState("bridge", "bridge"),
    step: 1,
    values: { chain: "1" },
  };
  expect(answerGuided(bridge, "1", catalog)).toBeNull();
});
it("binds only unambiguous short chain/token replies, including Persian aliases", () => {
  expect(
    guidedReplyValue(createGuidedState("swap", "swap"), "اتریوم", catalog),
  ).toBe("1");
  expect(
    guidedReplyValue({ ...swap(), phase: "form", step: 1 }, "USDC", catalog),
  ).toBe("usdc");
  expect(
    guidedReplyValue(
      { ...swap(), phase: "form", step: 1 },
      "please analyze my portfolio",
      catalog,
    ),
  ).toBeNull();
  expect(
    guidedReplyValue({ ...swap(), phase: "form", step: 1 }, "USDC", {
      ...catalog,
      tokens: [...catalog.tokens, { key: "fake", symbol: "USDC" }],
    }),
  ).toBeNull();
});
it("safely prefills a swap review and rejects invalid handoffs", () => {
  const route = handoffRoute(swap(), catalog);
  const u = new URL(route, "https://app.invalid");
  expect(u.pathname).toBe("/swap");
  expect(u.searchParams.get("amount")).toBe("10");
  expect(u.searchParams.get("fromAddress")).toMatch(/^0x/);
  expect(
    handoffRoute(
      { ...swap(), values: { ...swap().values, amount: "-20" } },
      catalog,
    ),
  ).toBeNull();
});
it("prefills both Solana mints instead of sending EVM address parameters", () => {
  const cat = {
    ...catalog,
    tokens: [
      { key: "sol", symbol: "SOL", mint: "mint-sol" },
      { key: "usdc", symbol: "USDC", mint: "mint-usdc" },
    ],
  };
  const route = handoffRoute(
    {
      ...swap(),
      values: { chain: "solana", from: "sol", to: "usdc", amount: "1" },
    },
    cat,
  );
  expect(route).toContain("fromMint=mint-sol");
  expect(route).toContain("toMint=mint-usdc");
  expect(route).not.toContain("fromAddress");
});
it("bridge handoff preserves destination token and chain", () => {
  const state = {
    ...createGuidedState("bridge", "bridge"),
    values: {
      chain: "1",
      toChain: "42161",
      from: "usdc",
      to: "dest",
      amount: "25",
    },
  };
  expect(handoffRoute(state, catalog)).toContain("toToken=USDC");
  expect(handoffRoute(state, catalog)).toContain("toChain=42161");
});
it("lending networks/tokens come from the actual supported registry", async () => {
  const cat = await guidedCatalog({
    ...createGuidedState("loan", "borrow"),
    values: { chain: "42161" },
  });
  expect(cat.chains.some((c) => c.id === "900001")).toBe(true);
  expect(cat.chains.some((c) => c.id === "324")).toBe(false);
  expect(
    cat.tokens.every((t) => t.address && t.decimals != null && !t.native),
  ).toBe(true);
});
it("repayment lands on existing positions, not a supply or short action", () => {
  const state = {
    ...createGuidedState("loan", "repay"),
    values: { chain: "1", from: "usdc", amount: "3", days: "30" },
  };
  expect(handoffRoute(state, catalog)).toContain("tab=positions");
  expect(handoffRoute(state, catalog)).toContain("amount=3");
});
it("no-input research actions are review steps, explanations need no analysis request", () => {
  expect(createGuidedState("whales", "macro").phase).toBe("review");
  expect(createGuidedState("swap", "explain").phase).toBe("explain");
  expect(guidedSteps("whales", "topCoin")).toEqual([]);
});
it("computes constant-rate yield with time units, including zero APY", () => {
  expect(yieldScenario("100", "10", "365").gain).toBeCloseTo(10);
  expect(yieldScenario("100", 0, "30").gain).toBe(0);
  expect(yieldScenario("100", null, "30")).toBeNull();
});
it("stress-tests existing loan health and never invents missing liquidation data", () => {
  expect(
    stressHealth(
      {
        ok: true,
        totalCollateralUsd: 1000,
        totalDebtUsd: 400,
        liquidationThresholdPct: 80,
      },
      20,
    ),
  ).toBe(1.6);
  expect(
    stressHealth(
      {
        ok: true,
        totalCollateralUsd: 1000,
        totalDebtUsd: 0,
        liquidationThresholdPct: 80,
      },
      20,
    ),
  ).toBeNull();
  expect(stressHealth({ ok: false }, 10)).toBeNull();
});
it("filters stale pools and matches token boundaries, not substrings", () => {
  const base = { chain: "Ethereum", apy: 5, tvlUsd: 1e7 };
  expect(
    rankPools(
      [
        { ...base, id: "ok", symbol: "USDC-ETH" },
        { ...base, id: "wrong", symbol: "fakeUSDC" },
        { ...base, id: "stale", symbol: "USDC", freshness: "STALE" },
      ],
      { symbol: "USDC", chainName: "Ethereum" },
    ).map((p) => p.id),
  ).toEqual(["ok"]);
});
it("does not use offline/stale markets as fresh ranking evidence", () => {
  const base = { price: 2, change24h: 3, lastUpdated: Date.now() };
  expect(
    marketCandidates(
      [
        { ...base, id: "live", dataProvenance: "live" },
        { ...base, id: "offline", dataProvenance: "offline" },
        { ...base, id: "stale", dataProvenance: "stale" },
      ],
      "topCoin",
    ).map((r) => r.id),
  ).toEqual(["live"]);
  expect(
    observedChart([
      { t: 1, p: 2, offline: true },
      { t: 2, p: 3, dataProvenance: "stale" },
      { t: 3, p: 4 },
    ]),
  ).toEqual([{ t: 3, p: 4 }]);
});
it("does not present missing live rates as zero profit", async () => {
  const state = {
    ...createGuidedState("loan", "supply"),
    values: { chain: "1", from: "usdc", amount: "100", days: "30" },
  };
  const report = await analyzeGuided(state, catalog, {
    loaders: { lending: async () => null },
  });
  expect(report.metrics.some((m) => m.label.includes("APY"))).toBe(false);
  expect(report.warnings.join(" ")).toContain("unavailable");
});
it("loan interest is in token units, not falsely in dollars", async () => {
  const state = {
    ...createGuidedState("loan", "supply"),
    values: { chain: "1", from: "eth", amount: "2", days: "365" },
  };
  const report = await analyzeGuided(state, catalog, {
    loaders: {
      lending: async () => ({ reserve: { ok: true, supplyApyPct: 10 } }),
    },
  });
  expect(
    report.metrics.find((m) => m.label.includes("interest")).value,
  ).toContain("0.2 ETH");
});
it("rejects expired yield snapshots and provides no fabricated pool", async () => {
  const state = {
    ...createGuidedState("farm", "bestPools"),
    values: { chain: "1", from: "usdc", amount: "100", days: "30" },
  };
  const r = await analyzeGuided(state, catalog, {
    loaders: {
      yields: async () => ({
        at: Date.now() - 3 * 3600000,
        pools: [
          {
            id: "old",
            chain: "Ethereum",
            symbol: "USDC",
            apy: 400,
            tvlUsd: 1e8,
          },
        ],
      }),
    },
  });
  expect(r.pools).toEqual([]);
  expect(r.warnings.join(" ")).toContain("unavailable");
});
it("pool details use actual APY and disclose requirements and a read-only handoff", () => {
  const pool = {
    id: "pool-id",
    chain: "Ethereum",
    project: "aave",
    symbol: "USDC",
    apy: 10,
    tvlUsd: 10000,
    apyBase: 10,
    apyReward: 0,
  };
  const report = poolScenarioReport(
    { observedAt: Date.now(), pools: [pool], lines: [] },
    pool,
    {
      amount: "100",
      days: "365",
    },
  );
  expect(report.selectedPool).toBe("pool-id");
  expect(report.metrics.at(-1).value).toBe("10");
  expect(report.followups).toHaveLength(1);
});
it("wallet month scenarios are explicit user shocks, not forecast profit", async () => {
  const state = {
    ...createGuidedState("wallet", "month"),
    values: { budget: "100", monthlyReturn: "20" },
  };
  const r = await analyzeGuided(state, catalog);
  expect(r.metrics.map((m) => m.value)).toEqual(["$80", "$100", "$120"]);
  expect(r.warnings.join(" ")).toContain("not probability-weighted forecasts");
});
it("does not infer another wallet balance from the connected wallet", async () => {
  const state = {
    ...createGuidedState("wallet", "analysis"),
    values: { address: "0x" + "2".repeat(40) },
  };
  const r = await analyzeGuided(state, catalog, {
    wallet: { address: "0x" + "1".repeat(40) },
    portfolio: { rows: [{ symbol: "ETH", value: 100000 }] },
  });
  expect(r.metrics).toEqual([]);
  expect(r.warnings.join(" ")).toContain("no balance is guessed");
});
it("times out unresolved reads and clears its timer when a read completes", async () => {
  vi.useFakeTimers();
  const pending = boundedRead(() => new Promise(() => {}), 100);
  const assertion = expect(pending).rejects.toThrow("READ_TIMEOUT");
  await vi.advanceTimersByTimeAsync(100);
  await assertion;
  expect(await boundedRead(() => 1, 100)).toBe(1);
  expect(vi.getTimerCount()).toBe(0);
});
it("keeps tiny token amounts in exact decimal notation across handoff", () => {
  const state = { ...swap(), phase: "form", step: 3 };
  const next = answerGuided(state, "۰٫۰۰۰۰۰۰۱", catalog);
  expect(next.values.amount).toBe("0.0000001");
  expect(handoffRoute(next, catalog)).toContain("amount=0.0000001");
});
it("refuses amounts more precise than the selected token supports", () => {
  const cat = {
    ...catalog,
    tokens: catalog.tokens.map((t) => ({ ...t, decimals: 6 })),
  };
  expect(
    answerGuided({ ...swap(), phase: "form", step: 3 }, "0.0000001", cat),
  ).toBeNull();
});
it("never signs or broadcasts from the read-only analyzer source", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync("src/lib/intent-ai/guidedFinanceData.js", "utf8");
  expect(source).not.toMatch(
    /executeSwap|signTransaction|sendTransaction|approveToken|runLendingPlan|crossChainService\.execute/,
  );
});
it.each(["frozen", "paused", "inactive"])(
  "does not offer new lending into a %s reserve",
  async (status) => {
    const state = {
      ...createGuidedState("loan", "supply"),
      values: { chain: "1", from: "usdc", amount: "100", days: "30" },
    };
    const r = await analyzeGuided(state, catalog, {
      loaders: {
        lending: async () => ({
          reserve: { ok: true, status, supplyApyPct: 10 },
        }),
      },
    });
    expect(r.executionBlocked).toBe(true);
    expect(r.charts).toHaveLength(0);
    expect(r.warnings.join(" ")).toContain("disabled");
  },
);
it("still permits reviewing repayment on a frozen reserve", async () => {
  const state = {
    ...createGuidedState("loan", "repay"),
    values: { chain: "1", from: "usdc", amount: "100", days: "30" },
  };
  const r = await analyzeGuided(state, catalog, {
    loaders: {
      lending: async () => ({
        reserve: { ok: true, status: "frozen", borrowApyPct: 5 },
      }),
    },
  });
  expect(r.executionBlocked).not.toBe(true);
});
it("persists human-readable labels without needing a historical live catalog", async () => {
  const { withGuidedLabels, guidedContextText } = await import(
    "../src/lib/intent-ai/guidedFinance.js"
  );
  const state = withGuidedLabels(swap(), catalog);
  expect(state.labels).toMatchObject({
    chain: "Ethereum",
    from: "USDC",
    to: "ETH",
  });
  expect(withGuidedLabels(state, null).labels).toEqual(state.labels);
  expect(
    guidedContextText({
      ...state,
      report: {
        metrics: [{ label: "Observed output", value: "0.1 ETH" }],
        warnings: ["Not execution"],
      },
    }),
  ).toContain("Not execution");
});
it.each(["bridge", "swap"])(
  "reads %s base-unit quotes without broadcasting",
  async (category) => {
    const state =
      category === "bridge"
        ? {
            ...createGuidedState("bridge", "bridge"),
            values: {
              chain: "1",
              toChain: "42161",
              from: "usdc",
              to: "dest",
              amount: "10",
            },
          }
        : {
            ...swap(),
            values: { chain: "solana", from: "usdc", to: "eth", amount: "10" },
          };
    const cat = {
      ...catalog,
      tokens: catalog.tokens.map((t) => ({ ...t, decimals: 6 })),
      destinationTokens: catalog.destinationTokens.map((t) => ({
        ...t,
        decimals: 6,
      })),
    };
    const quote = vi.fn(async () => ({
      toAmount: "1234567",
      totalCostUsd: 0.3,
      tool: "test route",
    }));
    const r = await analyzeGuided(state, cat, {
      loaders: { quote, markets: async () => [] },
    });
    expect(quote).toHaveBeenCalledOnce();
    expect(
      r.metrics.find((m) => m.label.includes("Indicative output")).value,
    ).toContain("1.234567");
    expect(r.sources).toContain("test route");
  },
);
it("starts constant-APY charts at the exact principal", async () => {
  const state = {
    ...createGuidedState("loan", "supply"),
    values: { chain: "1", from: "eth", amount: "2", days: "365" },
  };
  const r = await analyzeGuided(state, catalog, {
    loaders: {
      lending: async () => ({ reserve: { ok: true, supplyApyPct: 10 } }),
    },
  });
  expect(r.charts[0].points[0]).toEqual({ t: 0, p: 2 });
  expect(r.charts[0].points.at(-1).p).toBeCloseTo(2.2);
});
it('requires an actual fresh quote time for sample market rankings', () => {
  const now = Date.now(), row = { id: 'coin', price: 1, change24h: 8, dataProvenance: 'live' };
  expect(marketCandidates([row], 'topCoin', now)).toEqual([]);
  expect(marketCandidates([{ ...row, lastUpdated: now - 300001 }], 'topCoin', now)).toEqual([]);
  expect(marketCandidates([{ ...row, lastUpdated: now + 60001 }], 'topCoin', now)).toEqual([]);
  expect(marketCandidates([{ ...row, lastUpdated: now }], 'topCoin', now)).toHaveLength(1);
});
