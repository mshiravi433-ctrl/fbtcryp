// @vitest-environment jsdom
import React from "react";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
} from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import Card from "../src/components/FinancialReviewCard.jsx";
import { runFinancialReview } from "../src/lib/intent-ai/financialReviewRuntime.js";
import { parseFinancialReviewAssumptions } from "../src/lib/intent-ai/financialReviewRequest.js";
import {
  normalizeFinancialPortfolio,
  compareFinancialReviews,
} from "../src/lib/intent-ai/financialReview.js";
const create = vi.hoisted(() => vi.fn());
vi.mock("../src/lib/intent-ai/os/monitorClient.js", () => ({
  createMonitor: create,
  parseMonitorRequest: () => ({
    monitor: { type: "MARKET", metric: "PRICE", intervalMinutes: 30 },
  }),
}));
const now = Date.now(),
  holdings = [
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
const portfolio = {
  holdings,
  marketRows,
  dataStatus: "live",
  priceDataStatus: "live",
  fetchedAt: now,
  partial: false,
};
const make = () =>
  runFinancialReview({
    context: { wallet: { address: "account-a", chainId: 1 }, portfolio },
    services: {
      readers: {},
      history: async () => [],
      yields: async () => null,
      news: async () => null,
    },
    now,
    request:
      "پرتفوی من را بررسی کن؛ اگر ETH ۱۰ درصد افت کند و وزن هدف ETH ۵۰٪ USDC ۵۰٪",
  });
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it("parses explicit Persian shocks and target weights without inventing unsupported assumptions", () => {
  const p = normalizeFinancialPortfolio(portfolio, { now }),
    a = parseFinancialReviewAssumptions(
      "اگر ETH ۱۰ درصد افت کند، انتقال ۲۰ درصد از ETH به USDC، وزن هدف ETH ۵۰٪ USDC ۵۰٪",
      p,
    );
  expect(a.shocks[p.rows[0].key]).toBe(-10);
  expect(a.transferSpec.pct).toBe(20);
  expect(a.targets[p.rows[1].key]).toBe(50);
  expect(
    parseFinancialReviewAssumptions(
      "what if the market crashes and gold rallies",
      p,
    ).warnings,
  ).toContain("SCENARIO_NOT_PARSED_USE_EXPLICIT_CONTROLS");
});
it("refuses ambiguous ticker targets across chains", () => {
  const p = normalizeFinancialPortfolio(
    {
      ...portfolio,
      holdings: [
        ...holdings,
        {
          ...holdings[0],
          address: "0xZZZ",
          chainId: 8453,
          coingeckoId: "fake-ethereum",
        },
      ],
    },
    { now },
  );
  const a = parseFinancialReviewAssumptions(
    "if ETH 10% drop; target weights ETH 100%",
    p,
  );
  expect(a.hasShock).toBe(false);
  expect(a.targets).toEqual({});
  expect(a.warnings.join()).toContain("AMBIGUOUS");
});
it("renders unified results, requested scenario and read-only target comparison in Persian", async () => {
  const r = await make();
  render(<Card report={r} locale="fa" />);
  expect(
    screen.getByTestId("financial-requested-scenario").textContent,
  ).toContain("ETH -10%");
  expect(screen.getByTestId("financial-rebalance")).toBeTruthy();
  expect(screen.getByText(/هیچ کلید یا عبارت بازیابی/)).toBeTruthy();
  expect(screen.getByText(/تغییر قیمت دارایی‌های فعلی/)).toBeTruthy();
  expect(
    screen.getAllByText("داده در دسترس نیست", { exact: false }).length,
  ).toBeGreaterThan(0);
});
it("creates no monitor until separate explicit confirmation and never treats failure as success", async () => {
  create.mockResolvedValue({ ok: false });
  const r = await make();
  render(<Card report={r} locale="en" />);
  expect(create).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Preview monitor; no trading"));
  expect(create).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Confirm public market monitor"));
  await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
  await screen.findByText(
    "Connection unavailable or creation unconfirmed; monitor is not assumed active.",
  );
});
it("shows real server monitor id only after acknowledged creation", async () => {
  create.mockResolvedValue({ ok: true, monitor: { id: "real-monitor" } });
  render(<Card report={await make()} locale="en" />);
  fireEvent.click(screen.getByText("Preview monitor; no trading"));
  fireEvent.click(screen.getByText("Confirm public market monitor"));
  await screen.findByText("Monitor created; ID: real-monitor");
});
it("exposes loading and unavailable states without a fabricated report", () => {
  const { rerender } = render(<Card busy locale="en" />);
  expect(screen.getByRole("status").textContent).toContain("bounded sources");
  rerender(<Card error="FAILED" locale="en" />);
  expect(screen.getByRole("alert").textContent).toContain("Nothing executed");
});
it("compares only same-account complete reports, never labels observed value change as profit", async () => {
  const r = await make(),
    next = {
      ...r,
      id: "next",
      generatedAt: now + 1000,
      portfolio: { ...r.portfolio, totalValueUsd: 10500 },
    };
  expect(compareFinancialReviews(r, next).valueChangeUsd).toBe(500);
  expect(compareFinancialReviews(r, next).realizedPnlUsd).toBeNull();
  expect(
    compareFinancialReviews(r, { ...next, accountScope: "other-account" }),
  ).toBeNull();
  expect(
    compareFinancialReviews(r, {
      ...next,
      portfolio: { ...next.portfolio, complete: false },
    }),
  ).toBeNull();
});
it("distinguishes a current external response from gateway health and renders the verified language safely", async () => {
  const r = await runFinancialReview({
    context: {},
    services: { readers: {} },
    now,
  });
  r.gateway = {
    reachable: true,
    healthyExternalCount: 2,
    externalAnswered: false,
  };
  r.advisory = {
    status: "fallback",
    text: "Do not display this as a live external response",
    provider: "internal",
  };
  const first = render(<Card report={r} locale="en" />);
  expect(screen.getByTestId("financial-external-status").textContent).toContain(
    "Connection not verified",
  );
  expect(screen.queryByTestId("financial-research-commentary")).toBeNull();
  first.unmount();
  r.gateway.externalAnswered = true;
  r.advisory = {
    status: "observed",
    lang: "fa",
    text: "توضیح فارسی درباره ریسک و محدودیت داده",
    provider: "kilofree",
  };
  render(<Card report={r} locale="en" />);
  const commentary = screen.getByTestId("financial-research-commentary");
  expect(commentary.getAttribute("lang")).toBe("fa");
  expect(commentary.getAttribute("dir")).toBe("rtl");
  expect(commentary.textContent).toContain("توضیح فارسی");
  expect(screen.getByTestId("financial-external-status").textContent).toContain(
    "Received; no execution authority",
  );
});
