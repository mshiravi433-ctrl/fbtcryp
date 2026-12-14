// @vitest-environment jsdom
import React from "react";
import {
  render,
  screen,
  cleanup,
  waitFor,
  act,
  fireEvent,
} from "@testing-library/react";
import { it, expect, afterEach, vi } from "vitest";
import Card from "../src/components/GuidedFinanceCard.jsx";
import Readable from "../src/components/GuidedReadableReport.jsx";
import {
  buildGuidedReportModel,
  legacyGuidedEvidence,
} from "../src/lib/intent-ai/guidedReportModel.js";
import { surfaceFor } from "../src/lib/intent-ai/guidedSurfaces.js";
import { createGuidedState } from "../src/lib/intent-ai/guidedFinance.js";
const s = {
  ...createGuidedState("stocks", "gold"),
  phase: "analysis",
  values: {},
};
const raw = [
  { label: "commodities · 1. name", value: "Gold (Tether)" },
  { label: "commodities · 1. symbol", value: "XAUt0" },
  { label: "commodities · 1. priceUsd", value: "3763.2572322712363" },
  { label: "commodities · 1. liquidityUsd", value: "310777" },
  { label: "commodities · 2. name", value: "Gold ETF (SPDR)" },
  { label: "commodities · 2. symbol", value: "GLDx" },
  { label: "commodities · 2. priceUsd", value: "348.25523205347963" },
];
const report = {
  metrics: raw,
  reads: [{ name: "equityGold", status: "observed" }],
  readAt: Date.now(),
  lines: [],
  warnings: [],
  sources: [],
  followups: [],
};
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
it("upgrades already-saved raw gold cards without pretending to have fetched new data", async () => {
  render(
    <Card
      state={{ ...s, report }}
      locale="fa"
      services={{ catalog: async () => ({ chains: [], tokens: [] }) }}
    />,
  );
  await waitFor(() =>
    expect(screen.getByTestId("guided-readable-report")).toBeTruthy(),
  );
  expect(screen.getByText(/این پاسخ قبلاً ذخیره شده/)).toBeTruthy();
  expect(screen.getByText(/حقوق یکسانی ندارند/)).toBeTruthy();
  expect(screen.getAllByText("قیمت هر واحد")).toHaveLength(2);
  expect(screen.queryByText("commodities · 1. priceUsd")).toBeNull();
  expect(
    screen.getByTestId("guided-readable-report").textContent,
  ).not.toContain("commodities ·");
  expect(
    screen.getByTestId("guided-readable-report").textContent,
  ).not.toContain("3763.2572322712363");
  expect(screen.queryByText(/APY بالا ممکن است/)).toBeNull();
});
it("does not reconstruct omitted units or source timestamps from legacy gold tickers", () => {
  const model = buildGuidedReportModel(s, report, {
    locale: "en",
    spec: surfaceFor(s),
    data: legacyGuidedEvidence(raw),
  });
  render(<Readable model={model} locale="en" readAt={report.readAt} />);
  expect(screen.getAllByText("Not reported").length).toBeGreaterThan(0);
  expect(model.blocks.every((b) => b.at === null)).toBe(true);
  expect(
    model.blocks.every((b) => !b.fields.some((f) => f.key === "unit")),
  ).toBe(true);
  expect(
    screen.getByText(/Iranian gram prices additionally need FX/),
  ).toBeTruthy();
});
it("keeps source observations and deterministic cross-market narrative separately labelled from an LLM", () => {
  const state = { ...createGuidedState("global", "macro"), values: {} };
  const model = buildGuidedReportModel(state, report, {
    locale: "fa",
    spec: surfaceFor(state),
    data: {
      crossAsset: {
        at: Date.now(),
        narrative: { fa: "جمع‌بندی عددی نمونه؛ منبع مستقل نیست." },
        classes: { commodities: { avgChangePct: -2.2 } },
      },
    },
  });
  render(<Readable model={model} locale="fa" />);
  expect(screen.getByText(/جمع‌بندی محاسبات موتور بین‌بازارها/)).toBeTruthy();
  expect(
    screen.getByText("جمع‌بندی عددی نمونه؛ منبع مستقل نیست."),
  ).toBeTruthy();
  expect(screen.getByText(/تفسیر محلی و راهنمای ثابت/)).toBeTruthy();
  expect(screen.getByText("چه چیزهایی هنوز معلوم نیست؟")).toBeTruthy();
});
it("a saved formerly-current quote becomes visibly stale when redisplayed later", () => {
  const at = Date.now() - 900000;
  const model = {
    title: "Test",
    overview: "Saved source",
    blocks: [
      {
        title: "ABC",
        quality: "reported",
        at,
        timeBasis: "row",
        source: "fixture",
        fields: [],
        notes: [],
      },
    ],
    interpretation: [],
    sections: [],
    truncated: false,
  };
  render(<Readable model={model} locale="en" readAt={at} />);
  expect(
    screen.getByText("Stale/inconsistent timestamp, not a current quote"),
  ).toBeTruthy();
  expect(screen.getByText(/saved report is over five minutes/)).toBeTruthy();
});
it("renders hostile source text literally and creates no executable HTML", () => {
  const model = {
    title: "Test",
    overview: "No HTML",
    blocks: [
      {
        title: "<img src=x onerror=alert(1)>",
        quality: "reported",
        at: null,
        timeBasis: "snapshot",
        source: null,
        fields: [{ label: "Source note", value: "<script>alert(1)</script>" }],
        notes: [],
      },
    ],
    interpretation: [],
    sections: [],
    truncated: false,
  };
  const { container } = render(<Readable model={model} />);
  expect(container.querySelector("script")).toBeNull();
  expect(container.querySelector("img")).toBeNull();
  expect(screen.getByText("<script>alert(1)</script>")).toBeTruthy();
});

it("ages a report while it stays open and cleans up its clock without network reads", () => {
  vi.useFakeTimers();
  const now = Date.now();
  vi.setSystemTime(now);
  const model = buildGuidedReportModel(
    s,
    { ...report, readAt: now },
    {
      locale: "en",
      spec: surfaceFor(s),
      data: { at: now, commodities: [{ symbol: "GOLD", priceUsd: 3000 }] },
    },
  );
  const { unmount } = render(
    <Readable model={model} locale="en" readAt={now} />,
  );
  expect(screen.queryByText(/saved report is over five minutes/)).toBeNull();
  act(() => {
    vi.advanceTimersByTime(330000);
  });
  expect(screen.getByText(/saved report is over five minutes/)).toBeTruthy();
  expect(
    screen.getAllByText(/Stale\/inconsistent timestamp/).length,
  ).toBeGreaterThan(0);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
it("renders safe network links and visible abstention instead of trusting a source URL", () => {
  const model = buildGuidedReportModel(s, report, {
    locale: "en",
    data: {
      name: "Token",
      priceUsd: 1,
      tokenAddress: "0x" + "1".repeat(40),
      chainId: 8453,
      url: "javascript:alert(1)",
    },
  });
  render(<Readable model={model} locale="en" />);
  expect(screen.getByTestId("guided-evidence-integrity").textContent).toContain(
    "Abstain",
  );
  fireEvent.click(
    screen.getByTestId("guided-source-observations").querySelector("summary"),
  );
  const link = screen.getByRole("link");
  expect(link.getAttribute("href")).toBe(
    "https://basescan.org/token/0x" + "1".repeat(40),
  );
  expect(link.getAttribute("rel")).toContain("noopener");
});
it("ages conditional evidence back to abstention without a parent rerender", () => {
  vi.useFakeTimers();
  const now = Date.now();
  vi.setSystemTime(now);
  const model = buildGuidedReportModel(s, report, {
    locale: "en",
    now,
    data: {
      name: "Token",
      source: "named-feed",
      at: now,
      priceUsd: 1,
      chainId: 8453,
      tokenAddress: "0x" + "1".repeat(40),
    },
  });
  render(<Readable model={model} locale="en" />);
  expect(screen.getByTestId("guided-evidence-integrity").textContent).toContain(
    "Conditional review only",
  );
  act(() => {
    vi.advanceTimersByTime(330000);
  });
  expect(screen.getByTestId("guided-evidence-integrity").textContent).toContain(
    "Abstain",
  );
});
it("expires review at the source deadline, not five minutes after generation", () => {
  vi.useFakeTimers();
  const now = Date.now();
  vi.setSystemTime(now);
  const model = buildGuidedReportModel(s, report, {
    locale: "en",
    now,
    data: {
      name: "Token",
      source: "named-feed",
      at: now,
      expiresAt: now + 10000,
      priceUsd: 1,
      chainId: 8453,
      tokenAddress: "0x" + "1".repeat(40),
    },
  });
  render(<Readable model={model} locale="en" />);
  expect(screen.getByTestId("guided-evidence-integrity").textContent).toContain(
    "Conditional review only",
  );
  act(() => {
    vi.advanceTimersByTime(30000);
  });
  expect(screen.getByTestId("guided-evidence-integrity").textContent).toContain(
    "Abstain",
  );
});
it("shows source response separately from quote validity and static guidance", () => {
  const model = buildGuidedReportModel(
    s,
    { reads: [{ name: "knowledge", status: "static" }] },
    {
      locale: "en",
      spec: { reader: "knowledge", en: "Safety guide", fa: "راهنما" },
      data: { name: "Guide", configured: true },
    },
  );
  render(<Readable model={model} locale="en" />);
  expect(screen.getByTestId("guided-source-connections").textContent).toContain(
    "Static guidance; no live quote",
  );
  const gate = screen.getByTestId("guided-evidence-integrity").textContent;
  expect(gate).toContain("checks do not apply");
  expect(gate).not.toContain("Abstain");
  expect(gate).not.toContain("Source unspecified");
});
it("reports incomplete connection without hiding the missing financial observation", () => {
  const model = buildGuidedReportModel(
    s,
    { reads: [{ name: "equityGold", status: "unavailable" }] },
    {
      locale: "en",
      spec: surfaceFor(s),
      data: null,
    },
  );
  render(<Readable model={model} locale="en" />);
  expect(screen.getByTestId("guided-source-connections").textContent).toContain(
    "No usable response",
  );
  expect(screen.getByTestId("guided-evidence-integrity").textContent).toContain(
    "No numeric financial observation",
  );
});
it("labels a provider market reference as distinct from a token contract", () => {
  const model = buildGuidedReportModel(
    s,
    { reads: [{ name: "markets", status: "observed" }] },
    {
      locale: "en",
      spec: { reader: "markets" },
      data: {
        markets: [
          {
            id: "bitcoin",
            symbol: "BTC",
            price: 100,
            marketProvider: "coingecko",
            lastUpdated: Date.now(),
          },
        ],
      },
    },
  );
  render(<Readable model={model} locale="en" />);
  expect(
    screen.getByText(/Market reference, not token-contract verification/),
  ).toBeTruthy();
  expect(screen.getByText("coingecko:bitcoin")).toBeTruthy();
  expect(screen.getByTestId("guided-source-connections").textContent).toContain(
    "Response received; numerical validity checked separately",
  );
});
