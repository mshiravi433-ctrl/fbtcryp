// @vitest-environment jsdom
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import GuidedEvidenceSummary from "../src/components/GuidedEvidenceSummary.jsx";
import GuidedFinanceCard from "../src/components/GuidedFinanceCard.jsx";
import { createGuidedState } from "../src/lib/intent-ai/guidedFinance.js";
const now = Date.now();
const base = {
  evidenceCoverageScore: 50,
  counts: { eligible: 1, checked: 2, excluded: 1 },
  reads: [],
  observations: [
    {
      id: "E1",
      title: "SOL-PERP",
      source: "Drift",
      at: now,
      eligible: true,
      price: { key: "price", value: 150 },
      change: { key: "change24hPct", value: -2 },
      metrics: [],
    },
    {
      id: "E2",
      title: "Unverified ETH",
      source: null,
      at: null,
      eligible: false,
      metrics: [],
    },
  ],
  sampleMoves: { count: 1, advancing: 0, declining: 1, unchanged: 0 },
};
afterEach(cleanup);
it("renders report-specific prices, coverage arithmetic, quote times and source names", () => {
  render(
    <GuidedEvidenceSummary
      analysis={base}
      providerHealth={{
        status: "reported",
        healthy: ["kilofree"],
        reportReplies: 1,
      }}
    />,
  );
  const text = screen.getByTestId("guided-evidence-summary").textContent;
  expect(text).toContain("50/100");
  expect(text).toContain("1 / 2 × 100");
  expect(text).toContain("SOL-PERP");
  expect(text).toContain("150");
  expect(text).toContain("-2%");
  expect(text).toContain("Drift");
  expect(text).toContain("not an investment score");
  expect(text).toContain("not a market-wide forecast");
  expect(screen.getByTestId("guided-model-providers").textContent).toContain(
    "kilofree",
  );
  expect(screen.getByTestId("guided-model-providers").textContent).toContain(
    "do not establish independent consensus",
  );
});
it("withholds an aged score and never labels aged evidence current", () => {
  render(<GuidedEvidenceSummary analysis={base} expired />);
  expect(
    screen.getByTestId("guided-evidence-summary").textContent,
  ).not.toContain("50/100");
  expect(screen.getByText(/no current score is shown/)).toBeTruthy();
  expect(screen.queryByText(/Accepted for bounded review/)).toBeNull();
});
it("does not invent a numeric score when no measured evidence exists", () => {
  render(
    <GuidedEvidenceSummary
      analysis={{
        ...base,
        evidenceCoverageScore: null,
        counts: { eligible: 0, checked: 0, excluded: 0 },
        observations: [],
        sampleMoves: { count: 0 },
      }}
      locale="fa"
    />,
  );
  expect(screen.getByTestId("guided-evidence-summary").textContent).toContain(
    "هیچ مشاهدهٔ عددی مالی",
  );
  expect(
    screen.getByTestId("guided-evidence-summary").textContent,
  ).not.toContain("0/100");
});
it("does not conflate unavailable model health with every market source being down", () => {
  render(
    <GuidedEvidenceSummary
      analysis={base}
      providerHealth={{ status: "unavailable" }}
    />,
  );
  expect(screen.getByTestId("guided-model-providers").textContent).toContain(
    "does not establish that market sources are disconnected",
  );
});
it("does not render repeated internal fallback text as a successful model conclusion", async () => {
  const state = {
    ...createGuidedState("farm", "compare"),
    phase: "analysis",
    values: { chain: "1", from: "eth", amount: "100", days: "30" },
    report: {
      readAt: now,
      metrics: [],
      lines: [],
      warnings: [],
      sources: [],
      reads: [],
      advisory: {
        text: "REPEATED INTERNAL BOILERPLATE",
        external: false,
        degraded: true,
        provider: "internal",
      },
    },
  };
  render(
    <GuidedFinanceCard
      state={state}
      onChange={vi.fn()}
      locale="en"
      services={{
        catalog: async () => ({
          chains: [{ id: "1", name: "Ethereum" }],
          chainName: "Ethereum",
          tokens: [{ key: "eth", symbol: "ETH" }],
        }),
      }}
    />,
  );
  expect(
    await screen.findByText(/No verified external model reply/),
  ).toBeTruthy();
  expect(screen.queryByText("REPEATED INTERNAL BOILERPLATE")).toBeNull();
});
