// @vitest-environment jsdom
import React, { useState } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Card, { GuidedMiniChart } from "../src/components/GuidedFinanceCard.jsx";
import { createGuidedState } from "../src/lib/intent-ai/guidedFinance.js";
const catalog = {
  chains: [
    { id: "1", name: "Ethereum" },
    { id: "42161", name: "Arbitrum" },
  ],
  tokens: [
    { key: "usdc", symbol: "USDC", name: "USD Coin" },
    { key: "eth", symbol: "ETH", name: "Ether" },
  ],
  destinationTokens: [{ key: "dest", symbol: "USDC" }],
};
const report = {
  metrics: [{ label: "Observed rate", value: "5%" }],
  lines: ["Measured inputs only"],
  warnings: ["Variable rates"],
  charts: [],
  pools: [],
  followups: [],
  sources: ["test data"],
  readAt: Date.now(),
};
const services = { catalog: async () => catalog, analyze: async () => report };
function Harness({
  initial = createGuidedState("swap"),
  onOpenRoute = vi.fn(),
  onPrompt = vi.fn(),
  service = services,
  disabled = false,
  locale = "en",
}) {
  const [state, setState] = useState(initial);
  return (
    <Card
      state={state}
      onChange={setState}
      onOpenRoute={onOpenRoute}
      onPrompt={onPrompt}
      services={service}
      disabled={disabled}
      locale={locale}
    />
  );
}
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
async function choose(value) {
  await waitFor(() =>
    expect(screen.getByRole("combobox").disabled).toBe(false),
  );
  fireEvent.click(screen.getByRole("combobox"));
  fireEvent.click(
    screen.getAllByRole("option").find((o) => o.dataset.value === value),
  );
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
}
const reviewedSwap = () => ({
  ...createGuidedState("swap", "swap"),
  phase: "review",
  step: 4,
  values: { chain: "1", from: "usdc", to: "eth", amount: "10" },
});
it("shows a service menu first, not an execution button", () => {
  render(<Harness />);
  expect(screen.getByRole("button", { name: /What is it/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: /Swap/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /execution page/ })).toBeNull();
});
it("explains swap with configured fees and actual supported-chain names", async () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: /What is it/ }));
  await waitFor(() =>
    expect(screen.getByText(/Ethereum · Arbitrum/)).toBeTruthy(),
  );
  expect(screen.getByText(/Network gas, pool\/provider fees/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Analyze here" })).toBeNull();
});
it("walks a swap questionnaire, analyzes in chat, then hands off filled values only on an explicit tap", async () => {
  const open = vi.fn(),
    analyze = vi.fn(async () => report);
  render(<Harness onOpenRoute={open} service={{ ...services, analyze }} />);
  fireEvent.click(screen.getByRole("button", { name: "Swap" }));
  await choose("1");
  await choose("usdc");
  await choose("eth");
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "10" } });
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(open).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Analyze here" }));
  await screen.findByText("Measured inputs only");
  expect(analyze).toHaveBeenCalledTimes(1);
  expect(open).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole("button", { name: /Review on the execution page/ }),
  );
  expect(open).toHaveBeenCalledWith(
    expect.stringContaining("/swap?chain=1&from=USDC&to=ETH&amount=10"),
  );
});
it("does not allow the same swap token as output", async () => {
  render(
    <Harness
      initial={{
        ...createGuidedState("swap", "swap"),
        step: 2,
        values: { chain: "1", from: "usdc" },
      }}
    />,
  );
  await waitFor(() =>
    expect(screen.getByRole("combobox").disabled).toBe(false),
  );
  fireEvent.click(screen.getByRole("combobox"));
  expect(
    screen.getAllByRole("option").some((o) => o.dataset.value === "usdc"),
  ).toBe(false);
});
it("back/edit removes dependent values when revising the network", async () => {
  render(<Harness initial={reviewedSwap()} />);
  fireEvent.click(screen.getByRole("button", { name: "Back / edit" }));
  expect(screen.getByRole("textbox").value).toBe("");
  for (let i = 0; i < 3; i++)
    fireEvent.click(screen.getByRole("button", { name: "Back / edit" }));
  await waitFor(() => expect(screen.getByRole("combobox")).toBeTruthy());
  expect(screen.getByTestId("guided-finance").textContent).not.toContain("10");
});
it("an unavailable network asset list has retry, never fake token options", async () => {
  render(
    <Harness
      initial={{
        ...createGuidedState("loan", "borrow"),
        step: 1,
        values: { chain: "1" },
      }}
      service={{
        ...services,
        catalog: async () => ({ ...catalog, tokens: [] }),
      }}
    />,
  );
  await screen.findByText(/live asset list is unavailable/);
  expect(screen.getByRole("button", { name: "Next" }).disabled).toBe(true);
  expect(screen.getByRole("button", { name: "Retry data" })).toBeTruthy();
});
it("freezes old cards and blocks all old choices after a new message", () => {
  render(<Harness disabled />);
  for (const button of screen.getAllByRole("button"))
    expect(button.disabled).toBe(true);
});
it("can cancel an unresolved analysis and ignores its late result", async () => {
  let resolve;
  const analyze = () =>
    new Promise((r) => {
      resolve = r;
    });
  render(
    <Harness initial={reviewedSwap()} service={{ ...services, analyze }} />,
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Analyze here" }).disabled).toBe(
      false,
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Analyze here" }));
  await screen.findByText("Reading available sources…");
  fireEvent.click(screen.getByRole("button", { name: "Close this path" }));
  await act(async () => resolve(report));
  expect(screen.queryByText("Measured inputs only")).toBeNull();
  expect(screen.getByText(/This path was closed/)).toBeTruthy();
});
it("failed analysis provides an honest retry and never fabricates success", async () => {
  render(
    <Harness
      initial={reviewedSwap()}
      service={{
        ...services,
        analyze: async () => {
          throw new Error("offline");
        },
      }}
    />,
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Analyze here" }).disabled).toBe(
      false,
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Analyze here" }));
  await screen.findByRole("alert");
  expect(screen.queryByRole("button", { name: /execution page/ })).toBeNull();
});
it("pool selection exposes a rate scenario, required tokens and a pool-specific handoff", async () => {
  const open = vi.fn();
  const state = {
    ...createGuidedState("farm", "bestPools"),
    phase: "analysis",
    values: { chain: "1", from: "usdc", amount: "100", days: "365" },
    report: {
      ...report,
      observedAt: Date.now(),
      pools: [
        {
          id: "real-pool",
          symbol: "USDC",
          project: "aave",
          chain: "Ethereum",
          apy: 10,
          tvlUsd: 1000000,
          apyBase: 10,
          apyReward: 0,
        },
      ],
    },
  };
  render(<Harness initial={state} onOpenRoute={open} />);
  await screen.findByRole("button", { name: /aave · USDC/ });
  fireEvent.click(screen.getByRole("button", { name: /aave · USDC/ }));
  await screen.findByText("10");
  expect(screen.getByText(/Token exposure: USDC/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /execution page/ }));
  expect(open).toHaveBeenCalledWith("/farm?pool=real-pool&amount=100");
});
it("keeps deeper analysis inside the chat via a contextual follow-up", async () => {
  const prompt = vi.fn();
  render(
    <Harness
      initial={{
        ...reviewedSwap(),
        phase: "analysis",
        report: {
          ...report,
          followups: ["Analyze the fee-adjusted swap risk"],
        },
      }}
      onPrompt={prompt}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: /Analyze the fee-adjusted/ }),
  );
  expect(prompt).toHaveBeenCalledWith("Analyze the fee-adjusted swap risk");
});
it("Persian menu is RTL, including all four loan actions", () => {
  render(<Harness initial={createGuidedState("loan")} locale="fa" />);
  expect(screen.getByTestId("guided-finance").dir).toBe("rtl");
  expect(screen.getByRole("button", { name: /وام گرفتن/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: /وام دادن/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: /بازپرداخت/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: /تحلیل موقعیت/ })).toBeTruthy();
});
it("uses safe, distinct chart definitions and preserves timestamp spacing", () => {
  const chart = {
    label: "History",
    points: [
      { t: 1, p: 100 },
      { t: 2, p: 90 },
      { t: 20, p: 120 },
    ],
  };
  const { container } = render(
    <>
      <GuidedMiniChart chart={chart} label="Observed" />
      <GuidedMiniChart chart={chart} label="Observed" />
    </>,
  );
  const ids = [...container.querySelectorAll("linearGradient")].map(
    (n) => n.id,
  );
  expect(new Set(ids).size).toBe(2);
  expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
  expect(container.querySelector("polyline").getAttribute("points")).toMatch(
    /^8,.*24,/,
  );
});
it("does not re-read the Kamino market for frozen historical cards", async () => {
  const solanaMarket = vi.fn(async () => ({ assets: [] }));
  render(
    <Harness
      initial={{
        ...createGuidedState("loan", "borrow"),
        step: 1,
        values: { chain: "900001" },
      }}
      service={{ ...services, solanaMarket }}
      disabled
    />,
  );
  await waitFor(() => expect(screen.getByRole("combobox")).toBeTruthy());
  expect(solanaMarket).not.toHaveBeenCalled();
});
it("hides execution handoff when the protocol reports an unavailable action", async () => {
  render(
    <Harness
      initial={reviewedSwap()}
      service={{
        ...services,
        analyze: async () => ({ ...report, executionBlocked: true }),
      }}
    />,
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Analyze here" }).disabled).toBe(
      false,
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Analyze here" }));
  await waitFor(() => expect(screen.getByText("Observed rate")).toBeTruthy());
  expect(screen.queryByRole("button", { name: /execution page/ })).toBeNull();
});
