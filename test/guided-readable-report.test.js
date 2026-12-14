import { it, expect, vi, afterEach } from "vitest";
import {
  guidedMenus,
  createGuidedState,
} from "../src/lib/intent-ai/guidedFinance.js";
import {
  guidedSurfaces,
  surfaceFor,
} from "../src/lib/intent-ai/guidedSurfaces.js";
import { guidedReportProfiles } from "../src/lib/intent-ai/guidedReportProfiles.js";
import {
  buildGuidedReportModel,
  guidedEvidenceBlocks,
  reportTime,
} from "../src/lib/intent-ai/guidedReportModel.js";
import {
  readGuidedSurface,
  solanaListedEvidence,
} from "../src/lib/intent-ai/guidedSurfaceData.js";
import { runGuidedAnalysis } from "../src/lib/intent-ai/guidedAnalysisRuntime.js";
import { summarizeInstrumentHistory } from "../src/lib/intent-ai/guidedInstrumentHistory.js";
const now = Date.now(),
  knowledge = async () => [],
  catalog = { tokens: [], chains: [] };
const state = (category, action) => ({
  ...createGuidedState(category, action),
  phase: "review",
  values: {},
});
const report = () => ({
  metrics: [],
  reads: [],
  sources: [],
  lines: [],
  warnings: [],
  readAt: now,
});
const samples = Array.from({ length: 31 }, (_, i) => ({
  t: now - (30 - i) * 86400000,
  p: i === 15 ? 90 : 100 + i,
  dataProvenance: "live",
}));
afterEach(() => vi.unstubAllGlobals());
it("has different domain-specific methods, risks, missing evidence and next checks for all 17 menus", () => {
  expect(Object.keys(guidedMenus)).toHaveLength(17);
  expect(Object.keys(guidedReportProfiles).sort()).toEqual(
    Object.keys(guidedMenus).sort(),
  );
  expect(
    new Set(Object.values(guidedReportProfiles).map((p) => p.method[0])).size,
  ).toBe(17);
});
it.each(
  Object.keys(guidedMenus).flatMap((category) =>
    ["fa", "en"].map((locale) => ({ category, locale })),
  ),
)(
  "$category/$locale never depends on an LLM to explain scope, risks and missing evidence",
  ({ category, locale }) => {
    const s = state(category, guidedMenus[category][0]),
      m = buildGuidedReportModel(s, report(), { locale, spec: surfaceFor(s) });
    expect(m.sections.map((s) => s.id)).toEqual([
      "method",
      "risks",
      "missing",
      "next",
    ]);
    expect(m.sections.every((s) => s.items[0].length > 65)).toBe(true);
    expect(m.canExecute).toBe(false);
    if (locale === "fa") expect(m.sections[0].items[0]).toMatch(/[پچژگکی]/);
  },
);
it.each(
  Object.entries(guidedSurfaces).flatMap(([category, actions]) =>
    Object.keys(actions).map((action) => ({ category, action })),
  ),
)(
  "$category/$action produces a readable presentation in its real registered reader",
  async ({ category, action }) => {
    const s = state(category, action),
      spec = surfaceFor(s);
    const r = await readGuidedSurface(s, catalog, {
      locale: "fa",
      wallet: { address: "0x" + "1".repeat(40) },
      solanaAddress: "1".repeat(32),
      loaders: {
        [spec.reader]: async () => ({
          name: "Observed item",
          priceUsd: 12.345678,
          source: "fixture",
          at: now,
        }),
        "verified-product-knowledge": knowledge,
      },
    });
    expect(r.presentation.schema).toBe("fbt.guided-readable-report.v1");
    expect(r.presentation.sections).toHaveLength(4);
    expect(r.presentation.canExecute).toBe(false);
    expect(
      r.presentation.blocks
        .flatMap((b) => b.fields)
        .every((f) => !f.label.includes(" · ")),
    ).toBe(true);
  },
);
it("projects deep global instrument values, not just the status envelope", () => {
  const data = {
    globalIntelligence: {
      at: now,
      domains: {
        stocks: {
          status: "OK",
          source: "brain:stocks",
          at: now,
          data: {
            instruments: [
              { symbol: "ABC", priceUsd: 125.6789, change24hPct: -2.5 },
            ],
          },
        },
      },
    },
  };
  const m = buildGuidedReportModel(state("global", "overview"), report(), {
    locale: "fa",
    data,
    spec: surfaceFor(state("global", "overview")),
    now,
  });
  const b = m.blocks.find((b) => b.symbol === "ABC");
  expect(b).toBeTruthy();
  expect(b.fields.find((f) => f.key === "priceUsd").value).toContain("USD");
  expect(b.source).toBe("brain:stocks");
  expect(b.timeBasis).toBe("snapshot");
  expect(m.interpretation.join(" ")).toContain("سلامت سرویس");
});
it("gives every global domain a bounded share instead of crowding later gold/FX out", () => {
  const names = [
    "smart_money",
    "whales",
    "onchain",
    "news",
    "macro",
    "stocks",
    "forex",
    "commodities",
    "rwa",
  ];
  const domains = Object.fromEntries(
    names.map((d, i) => [
      d,
      {
        status: "OK",
        at: now,
        source: `fixture:${d}`,
        data: {
          instruments: Array.from({ length: 40 }, (_, j) => ({
            symbol: `D${i}-${j}`,
            priceUsd: 100 + j,
          })),
        },
      },
    ]),
  );
  const m = buildGuidedReportModel(state("global", "overview"), report(), {
    data: { globalIntelligence: { domains } },
    spec: surfaceFor(state("global", "overview")),
    now,
  });
  for (let i = 0; i < names.length; i++)
    expect(m.blocks.some((b) => b.symbol === `D${i}-0`)).toBe(true);
  expect(m.blocks.length).toBeLessThanOrEqual(45);
  expect(m.truncated).toBe(true);
});
it("keeps gold tokens and ETF units distinct and carries identity, change, freeze and time", () => {
  const data = solanaListedEvidence(
    {
      at: now,
      commodities: [
        {
          name: "Gold (Tether)",
          symbol: "XAUt0",
          usdPrice: 3763.2572322712363,
          liquidity: 310777,
          unit: "ounce",
          change24h: -1.25,
          mint: "known-mint",
          freezeAuthority: "issuer",
          coingeckoId: "tether-gold",
        },
        {
          name: "Gold ETF (SPDR)",
          symbol: "GLDx",
          usdPrice: 348.25523205347963,
          liquidity: 489676,
          unit: "etf",
          change24h: null,
        },
      ],
    },
    "commodities",
  );
  const m = buildGuidedReportModel(state("stocks", "gold"), report(), {
    locale: "fa",
    data,
    spec: surfaceFor(state("stocks", "gold")),
    now,
  });
  const gold = m.blocks.find((b) => b.symbol === "XAUt0"),
    etf = m.blocks.find((b) => b.symbol === "GLDx");
  expect(gold.at).toBe(now);
  expect(gold.timeBasis).toBe("snapshot");
  expect(gold.fields.find((f) => f.key === "priceUsd").value).not.toContain(
    "2712363",
  );
  expect(gold.fields.find((f) => f.key === "mint").value).toBe("known-mint");
  expect(gold.notes.join(" ")).toContain("freeze");
  expect(etf.notes.join(" ")).toContain("مستقیماً");
  expect(etf.fields.find((f) => f.key === "change24h").value).toBe(
    "گزارش نشده",
  );
  expect(m.sections.find((s) => s.id === "missing").items[0]).toContain("عیار");
});
it("does not invent quote timestamps, 24h movement, a current price, or funding APR", () => {
  const { blocks } = guidedEvidenceBlocks(
    {
      markets: [
        {
          symbol: "SOL",
          priceUsd: 0,
          change24h: null,
          fundingRate: 0.0000007,
          fundingIntervalHours: null,
        },
      ],
    },
    { locale: "en", now },
  );
  const b = blocks[0];
  expect(b.at).toBeNull();
  expect(b.fields.find((f) => f.key === "priceUsd").value).toBe(
    "No valid price reported",
  );
  expect(b.fields.find((f) => f.key === "change24h").value).toBe(
    "Not reported",
  );
  expect(b.fields.find((f) => f.key === "fundingRate").value).not.toMatch(
    /%|APR/,
  );
  expect(b.notes.join(" ")).toContain("without its unit");
});
it("preserves tiny nonzero prices and exact integer identities without false zero or precision loss", () => {
  const mint = "1".repeat(32);
  const { blocks } = guidedEvidenceBlocks(
    {
      symbol: "MICRO",
      priceUsd: 1e-12,
      mint,
      allowance: "340282366920938463463374607431768211455",
    },
    { locale: "en" },
  );
  expect(blocks[0].fields.find((f) => f.key === "priceUsd").value).not.toBe(
    "0 USD",
  );
  expect(blocks[0].fields.find((f) => f.key === "mint").value).toBe(mint);
  expect(blocks[0].fields.find((f) => f.key === "allowance").value).toBe(
    "340282366920938463463374607431768211455",
  );
});
it("uses the instrument unit for macro yields, never calling a percentage a USD quote", () => {
  const { blocks } = guidedEvidenceBlocks(
    { symbol: "US10Y", priceUsd: 4.12, unit: "percent" },
    { locale: "en" },
  );
  expect(blocks[0].fields.find((f) => f.key === "priceUsd").value).toBe(
    "4.12 Percent",
  );
});
it.each([
  { stale: true },
  { meta: { freshness: "STALE" } },
  { status: "UNAVAILABLE" },
  { at: now - 900000 },
])(
  "keeps failed or stale parent evidence flagged in every nested quote: %j",
  (flags) => {
    const { blocks } = guidedEvidenceBlocks(
      {
        ...flags,
        data: {
          at: now,
          status: "OK",
          items: [{ symbol: "ABC", priceUsd: 125 }],
        },
      },
      { now },
    );
    expect(["stale", "unavailable"]).toContain(
      blocks.find((b) => b.symbol === "ABC").quality,
    );
  },
);
it("does not leak arbitrary nested secrets into readable evidence", () => {
  const { blocks } = guidedEvidenceBlocks({
    name: "Known",
    priceUsd: 10,
    raw: { name: "LEAK" },
    headers: { name: "LEAK" },
    credentials: { name: "LEAK" },
    privateKey: { name: "LEAK" },
    tokens: [{ name: "Safe token" }],
  });
  const s = JSON.stringify(blocks);
  expect(s).not.toContain("LEAK");
  expect(s).toContain("Safe token");
});
it("does not change primitive or invalid time into a made-up recent timestamp", () => {
  for (const v of [null, undefined, "", false, "oops", 0])
    expect(reportTime(v)).toBeNull();
  expect(reportTime(Math.floor(now / 1000))).toBe(
    Math.floor(now / 1000) * 1000,
  );
});
it("provides the domain-specific report even when the gateway is down", async () => {
  const r = await runGuidedAnalysis(state("stocks", "gold"), catalog, {
    locale: "fa",
    gateway: async () => ({ ok: false, error: "OFFLINE" }),
    loaders: {
      equityGold: async () => ({
        commodities: [
          {
            symbol: "GLDx",
            unit: "etf",
            priceUsd: 348.25523,
            liquidityUsd: 489676,
          },
        ],
        at: now,
      }),
      "verified-product-knowledge": knowledge,
    },
  });
  expect(r.advisory).toBeUndefined();
  expect(r.presentation.blocks.some((b) => b.symbol === "GLDx")).toBe(true);
  expect(r.presentation.sections[0].items[0]).toContain("فیزیکی");
  expect(r.warnings.join(" ")).not.toContain("APY");
});
it("keeps account and security evidence out of external model prompts", async () => {
  const send = vi.fn(async () => ({ ok: false, error: "OFFLINE" }));
  for (const [category, action, reader] of [
    ["security", "dashboard", "securityOverview"],
    ["insurance", "coverage", "insuranceCoverage"],
  ])
    await runGuidedAnalysis(state(category, action), catalog, {
      wallet: { address: "0x" + "1".repeat(40) },
      gateway: send,
      loaders: {
        [reader]: async () => ({
          name: "PRIVATE_NAME",
          address: "PRIVATE_ADDRESS",
          balance: 12345,
        }),
        "verified-product-knowledge": knowledge,
      },
    });
  for (const [request] of send.mock.calls) {
    expect(request.user).not.toMatch(/PRIVATE_NAME|PRIVATE_ADDRESS|12345/);
    expect(request.user).toContain("Private account data deliberately omitted");
  }
});
it("reads both real global desks and displays the existing deterministic narrative separately", async () => {
  const fetch = vi.fn(
    async (url) =>
      new Response(
        JSON.stringify(
          String(url).includes("/cross-asset")
            ? {
                ok: true,
                crossAsset: {
                  at: now,
                  narrative: {
                    fa: "جمع‌بندی محاسبات بر اساس داده‌های این snapshot.",
                  },
                  classes: { stocks: { status: "OK", avgChangePct: 1 } },
                },
              }
            : {
                ok: true,
                globalIntelligence: {
                  domains: {
                    stocks: {
                      status: "OK",
                      at: now,
                      data: { instruments: [{ symbol: "ABC", priceUsd: 10 }] },
                    },
                  },
                },
              },
        ),
        { status: 200 },
      ),
  );
  vi.stubGlobal("fetch", fetch);
  const r = await readGuidedSurface(state("global", "overview"), catalog, {
    locale: "fa",
    loaders: { "verified-product-knowledge": knowledge },
  });
  expect(
    fetch.mock.calls.some(([u]) => u.includes("/global/intelligence?lang=fa")),
  ).toBe(true);
  expect(
    fetch.mock.calls.some(([u]) => u.includes("/global/cross-asset?lang=fa")),
  ).toBe(true);
  expect(
    fetch.mock.calls.some(([u]) =>
      u.includes("/global/cross-asset?lang=fa&commentary=0"),
    ),
  ).toBe(true);
  expect(r.presentation.sourceSummary.text).toContain("snapshot");
  expect(r.presentation.blocks.some((b) => b.symbol === "ABC")).toBe(true);
});
it("retains evidence from a healthy desk when the other global desk fails", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) =>
      String(url).includes("/cross-asset")
        ? new Response("", { status: 503 })
        : new Response(
            JSON.stringify({
              ok: true,
              globalIntelligence: {
                domains: {
                  commodities: {
                    status: "OK",
                    data: { instruments: [{ symbol: "XAU", priceUsd: 2000 }] },
                  },
                },
              },
            }),
            { status: 200 },
          ),
    ),
  );
  const r = await readGuidedSurface(state("global", "overview"), catalog, {
    loaders: { "verified-product-knowledge": knowledge },
  });
  expect(r.presentation.blocks.some((b) => b.symbol === "XAU")).toBe(true);
  expect(r.reads.find((r) => r.name === "global-cross-asset").status).toBe(
    "unavailable",
  );
});
it("computes a bounded reference-history change and sampled drawdown without calling them account returns", () => {
  const h = summarizeInstrumentHistory(samples, { now });
  expect(h.periodChangePct).toBeCloseTo(30);
  expect(h.sampledDrawdownPct).toBeCloseTo((90 / 114 - 1) * 100);
  expect(h.spanDays).toBe(30);
  expect(h.sampleCount).toBe(31);
});
it.each([
  samples.map((p) => ({ ...p, offline: true })),
  samples.map((p) => ({ ...p, dataProvenance: "stale" })),
  samples.slice(0, 5),
  samples.map((p) => ({ ...p, t: p.t - 100 * 86400000 })),
])(
  "refuses missing/stale/short history instead of manufacturing a trend",
  (rows) => expect(() => summarizeInstrumentHistory(rows, { now })).toThrow(),
);
it("only loads history using an explicit reference ID, labels it separately and never ranks gold units by nominal price", async () => {
  const assetHistory = vi.fn(async () => samples);
  const r = await readGuidedSurface(state("stocks", "gold"), catalog, {
    locale: "en",
    loaders: {
      equityGold: async () => ({
        at: now,
        commodities: [
          {
            symbol: "XAUt0",
            priceUsd: 3000,
            referenceId: "tether-gold",
            unit: "ounce",
          },
        ],
      }),
      assetHistory,
      "verified-product-knowledge": knowledge,
    },
  });
  expect(assetHistory).toHaveBeenCalledWith({ id: "tether-gold", days: 30 });
  expect(
    r.presentation.blocks
      .flatMap((b) => b.fields)
      .find((f) => f.key === "sampledDrawdownPct").value,
  ).toBe("-21.05%");
  expect(r.charts[0].reference).toBe(true);
  expect(r.charts[0].label).toContain("not this chain token");
  expect(r.presentation.blocks.some((b) => b.quality === "historical")).toBe(
    true,
  );
});
