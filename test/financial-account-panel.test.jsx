// @vitest-environment jsdom
import React from "react";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
} from "@testing-library/react";
import { it, expect, vi, afterEach } from "vitest";
import Panel from "../src/components/FinancialAccountPanel.jsx";
const controls = vi.hoisted(() => ({
  pause: vi.fn(),
  resume: vi.fn(),
  cancel: vi.fn(),
}));
vi.mock("../src/lib/intent-ai/os/monitorClient.js", () => ({
  pauseMonitor: controls.pause,
  resumeMonitor: controls.resume,
  cancelMonitor: controls.cancel,
}));
const report = {
  generatedAt: Date.now(),
  portfolio: { rows: [], ledger: { legacyUnscopedCount: 2, rejected: [] } },
  accounts: {
    positions: [],
    alerts: [],
    goals: [
      {
        id: "goal",
        name: "Trip",
        currency: "EUR",
        startingCapital: 1000,
        targetAmount: 2000,
        targetDate: Date.now() + 86400000,
        status: "DRAFT",
      },
    ],
    monitors: [
      {
        id: "real-monitor",
        label: "BTC price",
        status: "ACTIVE",
        intervalMinutes: 30,
      },
    ],
    transactions: [
      { id: "tx1", action: "BUY", status: "submitted", at: Date.now() },
    ],
    autonomy: {
      mode: "LIVE",
      running: true,
      pendingCount: 1,
      limits: { maxDailyLossPct: 5 },
    },
  },
  backtestSeries: [],
};
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it("displays observed account status and never turns empty unavailable positions into a zero-position claim", () => {
  render(<Panel report={report} locale="en" />);
  expect(
    screen.getByText(/Verified personal positions unavailable/),
  ).toBeTruthy();
  expect(screen.getByText(/not account-scoped/)).toBeTruthy();
  expect(screen.getAllByText(/submitted/).length).toBeGreaterThan(0);
  expect(
    screen.getByText(/whole portfolio has not been assigned/),
  ).toBeTruthy();
});
it("requires confirmation and a matching server id before changing monitor status", async () => {
  controls.pause.mockResolvedValue({
    ok: true,
    monitor: { id: "wrong-id", status: "PAUSED" },
  });
  render(<Panel report={report} locale="en" />);
  fireEvent.click(screen.getByText("Pause this monitor"));
  expect(controls.pause).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Confirm control"));
  await waitFor(() =>
    expect(controls.pause).toHaveBeenCalledWith("real-monitor"),
  );
  await screen.findByText("Result unconfirmed; success is not assumed.");
  expect(screen.getByText(/ACTIVE/)).toBeTruthy();
});
it("updates a monitor only from its acknowledged server response", async () => {
  controls.pause.mockResolvedValue({
    ok: true,
    monitor: {
      id: "real-monitor",
      label: "BTC price",
      status: "PAUSED",
      intervalMinutes: 30,
    },
  });
  render(<Panel report={report} locale="en" />);
  fireEvent.click(screen.getByText("Pause this monitor"));
  fireEvent.click(screen.getByText("Confirm control"));
  await screen.findByText("Server acknowledged this monitor change.");
  expect(screen.getByText(/PAUSED/)).toBeTruthy();
});
it("calls the real local kill switch only on confirmation and reports its exact limited scope", async () => {
  const halt = vi
    .fn()
    .mockResolvedValue({ ok: true, signed: false, fundsMoved: false });
  render(<Panel report={report} locale="en" onHaltControls={halt} />);
  fireEvent.click(screen.getByText("Emergency stop local controls"));
  expect(halt).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Confirm control"));
  await screen.findByText(
    "Local engine acknowledged stop; no signing or funds moved.",
  );
  expect(halt).toHaveBeenCalledTimes(1);
  expect(
    screen.getByText(/does not automatically cancel venue orders/),
  ).toBeTruthy();
});
it("does not run a backtest or infer LP profit without explicit inputs", () => {
  render(<Panel report={report} locale="en" />);
  expect(screen.queryByTestId("financial-evidence-backtest")).toBeNull();
  expect(screen.queryByTestId("financial-lp-model")).toBeNull();
  fireEvent.change(
    screen.getByLabelText("Hypothetical initial LP capital (USD)"),
    { target: { value: "1000" } },
  );
  fireEvent.change(
    screen.getByLabelText("Final / initial relative price ratio"),
    { target: { value: "4" } },
  );
  expect(screen.getByTestId("financial-lp-model").textContent).toContain(
    "-20%",
  );
  expect(screen.getByTestId("financial-lp-model").textContent).toContain(
    "Data unavailable",
  );
});

it('shows observed allowance warnings with explicit limited coverage and no revoke transaction control',()=>{
 render(<Panel report={{...report,accounts:{...report.accounts,approvals:[{id:'approvals:1',status:'observed',coverage:'known-spenders',observedAt:Date.now(),rows:[{id:'allowance',symbol:'TEST',spender:'0xspender',unlimited:true}]}],alerts:[{code:'UNLIMITED_APPROVAL',chainId:1,token:'TEST',spender:'0xspender'}]}}} locale="en"/>);
 expect(screen.getByText(/Observed unlimited allowance/)).toBeTruthy();
 expect(screen.getByText(/empty result does not prove no other allowances/)).toBeTruthy();
 expect(screen.getByText(/UNLIMITED/)).toBeTruthy();
 expect(screen.queryByRole('button',{name:/revoke/i})).toBeNull();
});
