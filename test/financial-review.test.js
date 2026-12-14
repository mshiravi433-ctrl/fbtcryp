import { describe, it, expect } from "vitest";
import {
  normalizeFinancialPortfolio,
  assetKey,
  portfolioShock,
  transferScenario,
  rebalancePreview,
  alignedHistory,
  isFinancialReviewRequest,
  yieldScenario,
  financialExposures,
} from "../src/lib/intent-ai/financialReview.js";
import {
  runFinancialReview,
  observedMarkets,
} from "../src/lib/intent-ai/financialReviewRuntime.js";
const now = Date.UTC(2026, 11, 4, 12),
  DAY = 86400000;
const holdings = [
  {
    symbol: "ETH",
    coingeckoId: "ethereum",
    chainId: 1,
    address: "0xAbc",
    amount: 2,
    priceUsd: 3000,
    valueUsd: 6000,
    priceProvenance: "live",
    balanceFreshness: "live",
  },
  {
    symbol: "USDC",
    coingeckoId: "usd-coin",
    chainId: 1,
    address: "0xDef",
    amount: 4000,
    priceUsd: 1,
    valueUsd: 4000,
    priceProvenance: "live",
    balanceFreshness: "live",
  },
];
const marketRows = holdings.map((r) => ({
  id: r.coingeckoId,
  symbol: r.symbol,
  price: r.priceUsd,
  lastUpdated: now,
  dataProvenance: "live",
  change24h: -2,
  volume: 1e9,
  mcap: 1e10,
}));
const snapshot = (patch = {}) => ({
  holdings,
  marketRows,
  dataStatus: "live",
  priceDataStatus: "live",
  fetchedAt: now,
  partial: false,
  ...patch,
});
const pf = (patch = {}) =>
  normalizeFinancialPortfolio(snapshot(patch), { now });
const services = (patch = {}) => ({
  readers: { stocks: async () => [{ symbol: "AAPL", price: 200 }] },
  history: async (id) =>
    Array.from({ length: 31 }, (_, i) => ({
      t: now - (31 - i) * DAY,
      c: id === "ethereum" ? 2500 + i * 10 : 1,
    })),
  yields: async () => ({
    at: now,
    freshness: "FRESH",
    venues: [
      {
        id: "p1",
        venue: "Aave",
        symbol: "USDC",
        apy: 4.2,
        tvlUsd: 1e8,
        freshness: "FRESH",
      },
    ],
  }),
  news: async () => ({
    at: now,
    items: [
      {
        title: "ETH market update",
        url: "https://example.com/news",
        publishedAt: now,
      },
    ],
  }),
  ...patch,
});
describe("unified financial evidence", () => {
  it("routes compound Persian / English reviews before menus without return-goal gate", () => {
    for (const text of [
      "پرتفوی من را بررسی کن، ریسک و فرصت و برنامه هفتگی بده",
      "سبد من را تحلیل کن و اگر ETH افت کرد شبیه سازی کن",
      "portfolio review with risk, yield and rebalance",
      "پرتفوی",
    ])
      expect(isFinancialReviewRequest(text), text).toBe(true);
    for (const text of ["سواپ", "buy ETH", "cancel", "فیوچرز چیست؟"])
      expect(isFinancialReviewRequest(text)).toBe(false);
  });
  it("values complete observed holdings but never invents cost basis or realized PnL", () => {
    const p = pf();
    expect(p.totalValueUsd).toBe(10000);
    expect(p.pnlUsd).toBeNull();
    expect(p.knownPnlUsd).toBeNull();
    expect(p.realizedPnlUsd).toBeNull();
  });
  it("requires fresh prices independent of fresh balance fetch", () => {
    expect(
      pf({
        marketRows: marketRows.map((r) => ({
          ...r,
          lastUpdated: now - 3600000,
        })),
      }).totalValueUsd,
    ).toBeNull();
    expect(pf({ priceDataStatus: "stale" }).pricedSubtotalUsd).toBeNull();
  });
  it("rejects stale snapshots, future timestamps and failed chains", () => {
    for (const patch of [
      { fromSnapshot: true },
      { fetchedAt: now - 3600000 },
      { fetchedAt: now + 3600000 },
      { chains: [{ stale: true }] },
    ]) {
      expect(pf(patch).complete).toBe(false);
      expect(pf(patch).totalValueUsd).toBeNull();
    }
  });
  it("does not count missing/unread values as zero or complete capital", () => {
    const p = pf({
      holdings: [holdings[0], { ...holdings[1], unread: true, valueUsd: null }],
    });
    expect(p.totalValueUsd).toBeNull();
    expect(p.pricedSubtotalUsd).toBe(6000);
    expect(p.rows[1].valueUsd).toBeNull();
    expect(rebalancePreview(p, { targets: {} }).ok).toBe(false);
  });
  it("keeps case-sensitive Solana mint identities and chain-aware EVM identity", () => {
    expect(assetKey({ chainId: 501, address: "AbCd" })).not.toBe(
      assetKey({ chainId: 501, address: "abcd" }),
    );
    expect(assetKey({ chainId: 1, address: "0xAbC" })).toBe(
      assetKey({ chainId: 1, address: "0xabc" }),
    );
    expect(assetKey({ chainId: 1, address: "0xabc" })).not.toBe(
      assetKey({ chainId: 8453, address: "0xabc" }),
    );
  });
  it("prevents duplicate balances from creating extra capital", () => {
    const p = pf({ holdings: [...holdings, holdings[0]] });
    expect(p.pricedSubtotalUsd).toBe(10000);
    expect(p.totalValueUsd).toBeNull();
    expect(p.duplicates).toBe(1);
  });
  it("requires verified complete costs to report book PnL", () => {
    const partial = pf({
      holdings: holdings.map((r, i) => ({
        ...r,
        costBasisVerified: i === 0,
        costUsd: i === 0 ? 5000 : null,
      })),
    });
    expect(partial.pnlUsd).toBeNull();
    expect(partial.knownPnlUsd).toBe(1000);
    const full = pf({
      holdings: holdings.map((r, i) => ({
        ...r,
        costBasisVerified: true,
        costUsd: i === 0 ? 5000 : 4000,
      })),
    });
    expect(full.pnlUsd).toBe(1000);
    expect(full.rows[0].averageCostUsd).toBe(2500);
  });
  it("applies independent and whole-book shocks with explicit gross/net distinction", () => {
    const p = pf();
    const s = portfolioShock(p, { shocks: { [p.rows[0].key]: -10 } });
    expect(s.changeUsd).toBe(-600);
    expect(s.grossAfterUsd).toBe(9400);
    expect(s.netAfterUsd).toBeNull();
    expect(
      portfolioShock(p, { allPct: -20, feeUsd: 10, slippageUsd: 20, taxUsd: 0 })
        .netAfterUsd,
    ).toBe(7970);
    expect(portfolioShock(p, { allPct: -101 }).ok).toBe(false);
  });
  it("transfers 10% of source, not 10% of the book; never executes", () => {
    const p = pf(),
      s = transferScenario(p, {
        fromKey: p.rows[0].key,
        toKey: p.rows[1].key,
        pct: 10,
      });
    expect(s.amountUsd).toBe(600);
    expect(s.rows.map((r) => r.weightPct)).toEqual([54, 46]);
    expect(s.executable).toBe(false);
    expect(s.netPortfolioUsd).toBeNull();
  });
  it("rejects invalid targets and suppresses unnecessary trades", () => {
    const p = pf(),
      [a, b] = p.rows;
    expect(
      rebalancePreview(p, { targets: { [a.key]: 50, [b.key]: 40 } }).ok,
    ).toBe(false);
    const z = rebalancePreview(p, { targets: { [a.key]: 59, [b.key]: 41 } });
    expect(z.trades).toEqual([]);
    const r = rebalancePreview(p, {
      targets: { [a.key]: 50, [b.key]: 50 },
      feeBps: 10,
      gasUsd: 2,
      slippageUsd: 3,
      taxUsd: 0,
    });
    expect(r.trades.map((t) => t.deltaUsd)).toEqual([-1000, 1000]);
    expect(r.allInCostUsd).toBe(7);
    expect(r.canExecute).toBe(false);
  });
  it("aligns daily timestamps, not array indexes, and measures historical proxy", () => {
    const p = pf(),
      [a, b] = p.rows,
      series = Object.fromEntries(
        p.rows.map((r, j) => [
          r.key,
          Array.from({ length: 31 }, (_, i) => ({
            t: now - (31 - i) * DAY,
            c: j ? 1 : 2000 + i * 20,
          })),
        ]),
      );
    const h = alignedHistory(p, series, { now });
    expect(h.samples).toBe(30);
    expect(h.coveragePct).toBe(100);
    expect(h.status).toBe("observed");
    expect(h.annualizedVolatilityPct).toBeGreaterThan(0);
    expect(h.historicalVaR95Pct).toBe(0);
    expect(h.maxDrawdownPct).toBe(0);
    const g = alignedHistory(
      p,
      {
        [a.key]: series[a.key],
        [b.key]: series[b.key].filter((_, i) => i % 2 === 0),
      },
      { now },
    );
    expect(g.samples).toBe(0);
    expect(g.annualizedVolatilityPct).toBeNull();
  });
  it("never generates historical data when provider is missing", () => {
    const h = alignedHistory(pf(), {}, { now });
    expect(h.points).toEqual([]);
    expect(h.historicalES95Pct).toBeNull();
    expect(h.annualizedVolatilityPct).toBeNull();
  });
  it("only promotes current timestamped market observations", () => {
    expect(
      observedMarkets(
        [
          ...marketRows,
          { ...marketRows[0], dataProvenance: "offline" },
          { ...marketRows[0], lastUpdated: null },
          { ...marketRows[0], lastUpdated: now + 3600000 },
        ],
        now,
      ),
    ).toHaveLength(2);
  });
  it("combines engines with shared evidence but public markets are NOT account positions", async () => {
    const r = await runFinancialReview({
      context: { portfolio: snapshot() },
      services: services(),
      now,
    });
    expect(r.portfolio.totalValueUsd).toBe(10000);
    expect(r.risk.score.value).not.toBeNull();
    expect(r.history.samples).toBe(30);
    expect(r.sources.find((s) => s.id === "stocks").status).toBe("unverified");
    expect(r.yields[0].netYieldUsd).toBeNull();
    expect(r.news[0].affected).toEqual([r.portfolio.rows[0].key]);
    expect(r.decision.evidenceIds).toContain("shared-risk-engine");
    expect(r.decision.reasons).toContain("ALL_IN_COSTS_UNKNOWN");
    expect(r.execution.canSign).toBe(false);
    expect(r.decision.canExecute).toBe(false);
  });
  it("fails closed on provider timeout, stale news, stale yields and no wallet", async () => {
    const r = await runFinancialReview({
      context: {},
      services: services({
        readers: { futures: () => new Promise(() => {}) },
        news: async () => ({
          stale: true,
          at: now,
          items: [
            { title: "ETH", url: "https://example.com/", publishedAt: now },
          ],
        }),
        yields: async () => ({
          freshness: "STALE",
          at: now,
          venues: [{ apy: 10 }],
        }),
      }),
      timeoutMs: 10,
      now,
    });
    expect(r.sources.find((s) => s.id === "futures").status).toBe("timeout");
    expect(r.news).toEqual([]);
    expect(r.yields).toEqual([]);
    expect(r.portfolio.totalValueUsd).toBeNull();
    expect(r.decision.status).toBe("DATA_REQUIRED");
  });
  it("does not use stale daily history for risk stats", () => {
    const p = pf(),
      h = alignedHistory(
        p,
        {
          [p.rows[0].key]: Array.from({ length: 31 }, (_, i) => ({
            t: now - (70 - i) * DAY,
            c: 3000 + i,
          })),
        },
        { now },
      );
    expect(h.status).toBe("insufficient-data");
    expect(h.annualizedVolatilityPct).toBeNull();
  });
});

describe("additional safety invariants", () => {
  it("aggregates the same economic asset across chains without conflating lookalike symbols", () => {
    const p = pf({
      holdings: [
        { ...holdings[0], valueUsd: 3000 },
        { ...holdings[0], chainId: 8453, address: "0xOther", valueUsd: 3000 },
        holdings[1],
      ],
    });
    const e = financialExposures(p);
    expect(e.assets[0].weightPct).toBe(60);
    expect(e.assets[0].keys).toHaveLength(2);
    expect(e.liquidValueUsd).toBeNull();
  });
  it("treats hypothetical yield as variable gross APY with unknown costs, not guaranteed net profit", () => {
    const y = yieldScenario({ capitalUsd: 1000, days: 365, apyPct: 5 });
    expect(y.grossYieldUsd).toBeCloseTo(50);
    expect(y.netYieldUsd).toBeNull();
    expect(y.canExecute).toBe(false);
    expect(
      yieldScenario({
        capitalUsd: 1000,
        days: 365,
        apyPct: 5,
        entryCostUsd: 5,
        exitCostUsd: 3,
        slippageUsd: 2,
        taxUsd: 0,
      }).netYieldUsd,
    ).toBeCloseTo(40);
    expect(yieldScenario({ capitalUsd: null, days: 30, apyPct: 50 }).ok).toBe(
      false,
    );
  });
  it("does not turn a blank or unpriced shock into a zero-impact answer", () => {
    const p = pf();
    expect(portfolioShock(p, { allPct: null }).ok).toBe(false);
    expect(portfolioShock(p, { shocks: { unknown: -10 } }).ok).toBe(false);
  });
  it("routes percent follow-ups only in an existing financial-review context", () => {
    expect(
      isFinancialReviewRequest("اگر ETH ۱۰ درصد افت کند", { followup: true }),
    ).toBe(true);
    expect(
      isFinancialReviewRequest("اگر ETH به ۳۰۰۰ رسید بخر", { followup: true }),
    ).toBe(false);
    expect(isFinancialReviewRequest("اگر ETH ۱۰ درصد افت کند")).toBe(false);
  });
  it("does not regard an unread zero-balance placeholder as observed zero", () => {
    const p = pf({
      holdings: [{ ...holdings[0], amount: 0, unread: true, valueUsd: null }],
    });
    expect(p.rows[0].valueUsd).toBeNull();
    expect(p.complete).toBe(false);
  });
  it("does not claim an untested configured external model is answering this report", async () => {
    const r = await runFinancialReview({
      context: { portfolio: snapshot() },
      services: services({
        gateway: async () => ({
          ok: true,
          summary: { healthy: 0, untested: 1, servingFrom: ["internal-rules"] },
        }),
      }),
      now,
    });
    expect(r.gateway.healthyExternalCount).toBe(0);
    expect(r.gateway.untestedCount).toBe(1);
    expect(r.gateway.inferenceRequested).toBe(false);
  });
});
it("retains gateway and aligned history alongside the maximum explicit account task plan", async () => {
  const calls = [];
  const accounts = Array.from({ length: 16 }, (_, i) => ({
    id: `account:fixture-${i}`,
    read: async () => ({ value: true }),
    normalize: () => ({
      id: `account:fixture-${i}`,
      status: "observed",
      rows: [],
      complete: false,
    }),
  }));
  const readers = Object.fromEntries(
    [
      "stocks",
      "forex",
      "commodities",
      "futures",
      "dydx",
      "smartMoney",
      "whales",
      "macro",
    ].map((id) => [
      id,
      async () => {
        calls.push(id);
        return { rows: [] };
      },
    ]),
  );
  await runFinancialReview({
    context: { portfolio: snapshot() },
    now,
    services: {
      accounts,
      readers,
      gateway: async () => {
        calls.push("gateway");
        return {};
      },
      history: async (id) => {
        calls.push(`history:${id}`);
        return Array.from({ length: 31 }, (_, i) => ({
          t: now - (31 - i) * 86400000,
          c: i + 1,
        }));
      },
      news: async () => null,
      yields: async () => null,
    },
  });
  expect(calls).toContain("gateway");
  for (const id of [...new Set(holdings.map((r) => r.coingeckoId))])
    expect(calls).toContain(`history:${id}`);
});
