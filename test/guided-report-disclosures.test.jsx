// @vitest-environment jsdom
import React from "react";
import { it, expect, afterEach, vi } from "vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  act,
} from "@testing-library/react";
import Readable from "../src/components/GuidedReadableReport.jsx";
import { analyzeClosedCandles } from "../src/lib/intent-ai/closedCandleAnalysis.js";
import { buildGuidedReportModel } from "../src/lib/intent-ai/guidedReportModel.js";
import { runGuidedAnalysis } from "../src/lib/intent-ai/guidedAnalysisRuntime.js";
import { createGuidedState } from "../src/lib/intent-ai/guidedFinance.js";
const intervalMs = 3600000,
  address = `0x${"1".repeat(40)}`;
const state = {
  ...createGuidedState("futures", "onchain"),
  values: { chain: "1", from: "selected" },
};
const catalog = {
  chainName: "Ethereum",
  tokens: [
    { key: "selected", symbol: "ETH", address, coingeckoId: "ethereum" },
  ],
};
function candles(now) {
  return {
    assetId: "ethereum",
    source: "observed-ohlc",
    quoteCurrency: "usd",
    intervalMs,
    candles: Array.from({ length: 40 }, (_, i) => ({
      t: now - (40 - i) * intervalMs,
      o: 200 + i,
      h: 202 + i,
      l: 198 + i,
      c: 201 + i,
    })),
  };
}
function model(now = Date.now(), locale = "en") {
  const r = buildGuidedReportModel(
    state,
    { reads: [{ name: "futures", status: "observed" }] },
    {
      now,
      locale,
      catalog,
      spec: {
        reader: "futures",
        en: "Selected futures review",
        fa: "بررسی فیوچرز انتخابی",
      },
      data: {
        markets: [
          {
            name: "ETH",
            source: "named-feed",
            chainId: 1,
            tokenAddress: address,
            at: now,
            priceUsd: 100,
          },
        ],
      },
    },
  );
  r.candleRequest = { assetId: "ethereum", scope: "selected-reference" };
  r.candles = analyzeClosedCandles(candles(now), { assetId: "ethereum", now });
  return r;
}
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
it.each(["en", "fa"])(
  "all six report groups start closed, can be independently opened, and keep a visible decision limit (%s)",
  (locale) => {
    const m = model(Date.now(), locale),
      { container } = render(<Readable model={m} locale={locale} />);
    const groups = [
      "guided-source-connections",
      "guided-evidence-integrity",
      "guided-closed-candles",
      "guided-source-observations",
      "guided-local-interpretation",
    ];
    const elements = groups.map((id) => screen.getByTestId(id));
    elements.push(container.querySelector('[data-section="method"]'));
    for (const element of elements) {
      expect(element.tagName).toBe("DETAILS");
      expect(element.open).toBe(false);
      expect(element.firstElementChild.tagName).toBe("SUMMARY");
      fireEvent.click(element.querySelector("summary"));
      expect(element.open).toBe(true);
      fireEvent.click(element.querySelector("summary"));
      expect(element.open).toBe(false);
    }
    expect(
      screen.getByTestId("guided-report-conclusion").closest("details"),
    ).toBeNull();
    expect(screen.getByTestId("guided-report-context").textContent).toContain(
      "ETH",
    );
    expect(screen.getByTestId("guided-report-context").textContent).toContain(
      "Ethereum",
    );
    expect(
      screen.getByTestId("guided-report-context").textContent,
    ).not.toContain(address);
  },
);
it("opening one group does not open others or initiate a request", () => {
  const network = vi.fn();
  vi.stubGlobal("fetch", network);
  render(<Readable model={model()} />);
  fireEvent.click(
    screen.getByTestId("guided-source-observations").querySelector("summary"),
  );
  expect(screen.getByTestId("guided-source-observations").open).toBe(true);
  expect(screen.getByTestId("guided-evidence-integrity").open).toBe(false);
  expect(network).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
it("new reports reset disclosure state but clock refreshes do not", () => {
  vi.useFakeTimers();
  const now = Date.now();
  vi.setSystemTime(now);
  const m = model(now),
    { rerender } = render(<Readable model={m} />);
  fireEvent.click(
    screen.getByTestId("guided-source-observations").querySelector("summary"),
  );
  act(() => vi.advanceTimersByTime(30000));
  expect(screen.getByTestId("guided-source-observations").open).toBe(true);
  rerender(<Readable model={{ ...m, generatedAt: now + 30001 }} />);
  expect(screen.getByTestId("guided-source-observations").open).toBe(false);
});
it("wrong-asset or legacy-unscoped candle output is withheld, not rendered with a convincing schema tag", () => {
  const m = model();
  m.candles.assetId = "bitcoin";
  const { rerender } = render(<Readable model={m} />);
  expect(screen.queryByTestId("guided-closed-candles")).toBeNull();
  const warning = screen.getByTestId("guided-candles-unavailable");
  expect(warning.open).toBe(false);
  expect(warning.textContent).toContain("could not be matched");
  delete m.candleRequest;
  rerender(<Readable model={{ ...m }} />);
  expect(screen.queryByTestId("guided-closed-candles")).toBeNull();
});
it("hides invalid or stale candle conclusions even while its group was open", () => {
  vi.useFakeTimers();
  const now = Date.now();
  vi.setSystemTime(now);
  const m = model(now);
  render(<Readable model={m} />);
  fireEvent.click(
    screen.getByTestId("guided-closed-candles").querySelector("summary"),
  );
  expect(screen.getByText("Observed rising alignment")).toBeTruthy();
  act(() => vi.advanceTimersByTime(2 * intervalMs + 30000));
  expect(screen.queryByText("Observed rising alignment")).toBeNull();
  expect(screen.queryByTestId("guided-closed-candles")).toBeNull();
  expect(
    screen.getByTestId("guided-candles-unavailable").textContent,
  ).toContain("stale");
  expect(screen.getByTestId("guided-report-conclusion").textContent).toContain(
    "not established",
  );
});
it("shows the selected reference, unit and historical window without calling it a derivative quote", () => {
  render(<Readable model={model()} />);
  const text = screen.getByTestId("guided-closed-candles").textContent;
  expect(text).toContain("ethereum");
  expect(text).toContain("observed-ohlc");
  expect(text).toContain("USD");
  expect(text).toContain("not a network token quote, derivative contract");
  expect(text).toContain("Window start");
});
it("global calculation commentary is also collapsed and cannot imply a passed directional gate", () => {
  const m = model();
  m.integrity.verdict = "ABSTAIN";
  m.sourceSummary = { text: "Observed cross-market synthesis", at: Date.now() };
  render(<Readable model={m} />);
  const text = screen.getByText("Observed cross-market synthesis");
  expect(text.closest("details").open).toBe(false);
  expect(text.closest("details").textContent).toContain("has not passed");
});
it("real runtime refreshes diagnostics after candle reads and model failure; the request context is retained", async () => {
  const now = Date.now();
  const report = await runGuidedAnalysis(state, catalog, {
    locale: "en",
    loaders: {
      futures: async () => ({
        markets: [
          {
            name: "ETH",
            source: "named-feed",
            chainId: 1,
            tokenAddress: address,
            at: now,
            priceUsd: 100,
          },
        ],
      }),
      closedCandles: async () => candles(now),
      "verified-product-knowledge": async () => [],
    },
    gateway: async () => ({ ok: false, error: "NO_EXTERNAL_MODEL" }),
  });
  expect(report.presentation.candleRequest).toEqual({
    assetId: "ethereum",
    symbol: "ETH",
    scope: "selected-reference",
  });
  expect(report.presentation.context).toMatchObject({
    category: "futures",
    action: "onchain",
    chain: "Ethereum",
  });
  expect(report.presentation.connections).toContainEqual({
    title: "Selected-reference candle analysis",
    status: "observed",
  });
  expect(report.presentation.connections).toContainEqual({
    title: "External model commentary",
    status: "unavailable",
  });
  expect(report.presentation.canExecute).toBe(false);
});
