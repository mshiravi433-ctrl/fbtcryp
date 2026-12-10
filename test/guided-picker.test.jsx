// @vitest-environment jsdom
import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Picker from "../src/components/GuidedAssetPicker.jsx";
import Card from "../src/components/GuidedFinanceCard.jsx";
import { createGuidedState } from "../src/lib/intent-ai/guidedFinance.js";
const options = [
  {
    value: "usdc",
    label: "USDC · USD Coin",
    symbol: "USDC",
    name: "USD Coin",
    chainId: "1",
  },
  {
    value: "eth",
    label: "ETH · Ethereum",
    symbol: "ETH",
    name: "Ethereum",
    chainId: "1",
  },
];
afterEach(cleanup);
it("opens a portaled popup with names, offline logos, search and no address input", () => {
  const change = vi.fn();
  render(
    <Picker
      id="token"
      label="Choose a token"
      options={options}
      value=""
      onChange={change}
    />,
  );
  fireEvent.click(screen.getByRole("combobox"));
  expect(screen.getByRole("dialog").parentElement.parentElement).toBe(
    document.body,
  );
  expect(screen.getAllByRole("option")).toHaveLength(2);
  expect(
    screen.getByRole("dialog").querySelectorAll("svg").length,
  ).toBeGreaterThan(0);
  fireEvent.change(screen.getByRole("searchbox"), {
    target: { value: "USD Coin" },
  });
  expect(screen.getAllByRole("option")).toHaveLength(1);
  fireEvent.click(screen.getByRole("option"));
  expect(change).toHaveBeenCalledWith("usdc");
  expect(screen.queryByRole("dialog")).toBeNull();
});
it("Escape restores focus and closes without changing selection", () => {
  const change = vi.fn();
  render(
    <Picker
      id="network"
      kind="chain"
      label="Network"
      options={[{ value: "1", label: "Ethereum", chainId: "1" }]}
      value=""
      onChange={change}
    />,
  );
  const trigger = screen.getByRole("combobox");
  trigger.focus();
  fireEvent.click(trigger);
  expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(change).not.toHaveBeenCalled();
});
it("explains an empty search and keeps a disabled historical picker closed", () => {
  const { rerender } = render(
    <Picker
      id="a"
      label="Token"
      options={options}
      value=""
      onChange={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("combobox"));
  fireEvent.change(screen.getByRole("searchbox"), {
    target: { value: "not-a-real-token" },
  });
  expect(screen.getByRole("status").textContent).toContain("No matches");
  rerender(
    <Picker
      id="a"
      label="Token"
      options={options}
      value=""
      onChange={vi.fn()}
      disabled
    />,
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("combobox").disabled).toBe(true);
});
it("clicking a new service option runs the reader automatically and exposes its source status", async () => {
  const analyze = vi.fn(async () => ({
    metrics: [{ label: "Observed points", value: "120" }],
    sources: [],
    lines: [],
    warnings: [],
    followups: [],
    charts: [],
    pools: [],
    reads: [
      { name: "rewards", status: "observed" },
      { name: "gateway", status: "unavailable", code: "RATE_LIMITED" },
    ],
  }));
  function Harness() {
    const [state, setState] = React.useState(createGuidedState("rewards"));
    return (
      <Card
        state={state}
        onChange={setState}
        services={{
          catalog: async () => ({ chains: [], tokens: [] }),
          analyze,
        }}
      />
    );
  }
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: /My points/ }));
  await screen.findByTestId("guided-readable-report");
  expect(screen.getByTestId("guided-readable-report").textContent).toContain(
    "120",
  );
  expect(analyze).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText("Sources & actual connection status"));
  expect(screen.getByText("RATE_LIMITED")).toBeTruthy();
  expect(screen.getByText("Response received")).toBeTruthy();
});
it("the same service can be run again after going back to its menu", async () => {
  const analyze = vi.fn(async () => ({
    metrics: [],
    sources: [],
    lines: [],
    warnings: [],
    followups: [],
    charts: [],
    pools: [],
  }));
  function Harness() {
    const [state, setState] = React.useState(createGuidedState("signals"));
    return (
      <Card
        state={state}
        onChange={setState}
        services={{
          catalog: async () => ({ chains: [], tokens: [] }),
          analyze,
        }}
      />
    );
  }
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: /Market signals/ }));
  await waitFor(() => expect(analyze).toHaveBeenCalledOnce());
  await waitFor(() =>
    expect(screen.getByTestId("guided-finance").dataset.phase).toBe("analysis"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Change inputs" }));
  fireEvent.click(screen.getByRole("button", { name: /Market signals/ }));
  await waitFor(() => expect(analyze).toHaveBeenCalledTimes(2));
});
