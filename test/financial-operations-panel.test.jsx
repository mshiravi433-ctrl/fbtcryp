// @vitest-environment jsdom
import React from "react";
import { it, expect, vi, afterEach, beforeEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
const state = vi.hoisted(() => ({
  wallet: {},
  lp: vi.fn(),
  scan: vi.fn(),
  prepare: vi.fn(),
  execute: vi.fn(),
  audit: vi.fn(),
  scope: vi.fn(),
}));
vi.mock("../src/context/WalletContext.jsx", () => ({
  useWallet: () => state.wallet,
}));
vi.mock("../src/lib/intent-ai/financialOnchain.js", () => ({
  readV3Position: state.lp,
  scanWalletApprovals: state.scan,
}));
vi.mock("../src/lib/intent-ai/financialBoundedExecution.js", () => ({
  prepareFinancialAction: state.prepare,
  executeFinancialAction: state.execute,
  readActionAudit: state.audit,
  haltFinancialActions: vi.fn(),
  enableFinancialActions: vi.fn(() => true),
}));
vi.mock("../src/lib/intent-ai/financialOperationsScope.js", () => ({
  saveOperationsScope: state.scope,
}));
import Panel from "../src/components/FinancialOperationsPanel.jsx";
const owner = "0x" + "a".repeat(40),
  token = "0x" + "b".repeat(40),
  spender = "0x" + "c".repeat(40);
const lp = {
  owner,
  chainId: 1,
  tokenId: "42",
  pool: token,
  block: { number: 123 },
  liquidity: "4000",
  tokens: [
    {
      address: token,
      decimals: 18,
      principalRaw: "100",
      accruedFeesSinceCheckpointRaw: "12",
      collectableRaw: "37",
    },
  ],
};
beforeEach(() => {
  vi.clearAllMocks();
  state.wallet = {
    isConnected: true,
    address: owner,
    chainId: 1,
    getReadProvider: vi.fn(async () => ({})),
    ensureSigner: vi.fn(async () => ({ id: "signer" })),
  };
  state.audit.mockResolvedValue([]);
  state.lp.mockResolvedValue(lp);
  state.prepare.mockResolvedValue({ owner, chainId: 1, kind: "collect-v3" });
  state.execute.mockResolvedValue({ ok: false, status: "UNCERTAIN" });
});
afterEach(cleanup);
const click = (label) =>
  fireEvent.click(screen.getByRole("button", { name: label }));
it("no-wallet reads fail honestly and never prepare or execute anything", async () => {
  state.wallet = {};
  render(<Panel locale="en" />);
  click("Read actual LP without signing");
  await screen.findByRole("alert");
  expect(screen.getByRole("alert").textContent).toContain(
    "ATTACHED_UNLOCKED_EVM_WALLET_REQUIRED",
  );
  expect(state.lp).not.toHaveBeenCalled();
  expect(state.execute).not.toHaveBeenCalled();
});
it("reads real LP, labels mixed owed correctly, saves only selection scope and refuses preparation without explicit bounds", async () => {
  render(<Panel locale="en" />);
  fireEvent.change(screen.getByLabelText(/position NFT ID/), {
    target: { value: "42" },
  });
  click("Read actual LP without signing");
  await screen.findByTestId("financial-real-lp");
  expect(state.lp).toHaveBeenCalledWith(
    expect.objectContaining({ owner, chainId: 1, tokenId: "42" }),
  );
  expect(state.scope).toHaveBeenCalledWith({
    owner,
    chainId: 1,
    tokenId: "42",
  });
  expect(
    screen.getByText(/collectable total is not lifetime fees/),
  ).toBeTruthy();
  click("Prepare collect to this owner");
  await screen.findByRole("alert");
  expect(state.prepare).not.toHaveBeenCalled();
  expect(state.wallet.ensureSigner).not.toHaveBeenCalled();
});
it("requires explicit gas terms, visible review, checked consent and then wallet signer; does not promote uncertain result to success", async () => {
  render(<Panel locale="en" />);
  click("Read actual LP without signing");
  await screen.findByTestId("financial-real-lp");
  fireEvent.change(screen.getByLabelText("Maximum gasLimit"), {
    target: { value: "60000" },
  });
  fireEvent.change(
    screen.getByLabelText("Total gas-fee cap; native coin units"),
    { target: { value: "0.001" } },
  );
  fireEvent.change(
    screen.getByLabelText("Permit expiry; minutes, maximum 15"),
    { target: { value: "5" } },
  );
  click("Prepare collect to this owner");
  await screen.findByTestId("financial-bounded-review");
  expect(state.prepare).toHaveBeenCalledWith(
    expect.objectContaining({
      gasLimit: "60000",
      maxGasFeeWei: "1000000000000000",
      owner,
      kind: "collect-v3",
    }),
  );
  const execute = screen.getByRole("button", {
    name: "Sign one-use mandate and confirm transaction in wallet",
  });
  expect(execute.disabled).toBe(true);
  expect(state.wallet.ensureSigner).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox"));
  expect(execute.disabled).toBe(false);
  fireEvent.click(execute);
  await waitFor(() => expect(state.execute).toHaveBeenCalledTimes(1));
  await waitFor(() =>
    expect(screen.getByRole("status").textContent).toContain("UNCERTAIN"),
  );
  expect(state.wallet.ensureSigner).toHaveBeenCalledTimes(1);
});
it("does not display or execute account evidence after wallet identity changes", async () => {
  const view = render(<Panel locale="en" />);
  click("Read actual LP without signing");
  await screen.findByTestId("financial-real-lp");
  state.wallet = { ...state.wallet, address: spender };
  view.rerender(<Panel locale="en" />);
  expect(screen.queryByTestId("financial-real-lp")).toBe(null);
});
it("shows range-scoped audit gaps instead of a false clean-wallet declaration", async () => {
  state.scan.mockResolvedValue({
    owner,
    chainId: 1,
    status: "partial",
    coverage: "explicit-event-range-only",
    range: { from: 100, to: 200, nextBlock: 100 },
    gaps: [{ reason: "LOG_READ_INCOMPLETE" }],
    rows: [],
  });
  render(<Panel locale="en" />);
  fireEvent.change(screen.getByLabelText("From block; explicit"), {
    target: { value: "100" },
  });
  fireEvent.change(screen.getByLabelText("To block; blank means latest"), {
    target: { value: "200" },
  });
  click("Read-only ERC20 / NFT / operator audit");
  await screen.findByTestId("financial-approval-audit");
  expect(screen.getByRole("alert").textContent).toContain("Data gaps");
  expect(
    screen.getByText(/no proof that other allowances are absent/),
  ).toBeTruthy();
  expect(state.execute).not.toHaveBeenCalled();
});
