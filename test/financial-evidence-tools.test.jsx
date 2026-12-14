// @vitest-environment jsdom
import React from "react";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
} from "@testing-library/react";
import { it, expect, vi, beforeEach, afterEach } from "vitest";
const state = vi.hoisted(() => ({
  wallet: {},
  discover: vi.fn(),
  history: vi.fn(),
  delegation: vi.fn(),
  position: vi.fn(),
  verify: vi.fn(),
  save: vi.fn(),
}));
vi.mock("../src/context/WalletContext.jsx", () => ({
  useWallet: () => state.wallet,
}));
vi.mock("../src/lib/intent-ai/financialLpLifecycle.js", () => ({
  discoverV3Positions: state.discover,
  readV3Lifecycle: state.history,
  readAccountDelegation: state.delegation,
}));
vi.mock("../src/lib/intent-ai/financialOnchain.js", () => ({
  readV3Position: state.position,
}));
vi.mock("../src/lib/intent-ai/financialAuditVerifier.js", () => ({
  verifyFinancialAudit: state.verify,
}));
vi.mock("../src/lib/intent-ai/financialOperationsScope.js", () => ({
  saveOperationsScope: state.save,
}));
import Tools from "../src/components/FinancialEvidenceTools.jsx";
const owner = "0x" + "a".repeat(40),
  other = "0x" + "b".repeat(40);
beforeEach(() => {
  vi.clearAllMocks();
  state.wallet = {
    address: owner,
    chainId: 1,
    isConnected: true,
    getReadProvider: vi.fn(async () => ({})),
    ensureSigner: vi.fn(),
    getSigner: vi.fn(),
  };
});
afterEach(cleanup);
it("honestly blocks discovery without an attached account and never requests a signer", async () => {
  state.wallet = {};
  render(<Tools locale="en" />);
  fireEvent.click(
    screen.getByRole("button", {
      name: "Discover directly owned LP NFTs; no signature",
    }),
  );
  await screen.findByRole("alert");
  expect(state.discover).not.toHaveBeenCalled();
});
it("shows real discovery IDs and selects an ID without silently reading, signing or executing it", async () => {
  const select = vi.fn();
  state.discover.mockResolvedValue({
    owner,
    chainId: 1,
    total: 1,
    nextIndex: 1,
    tokenIds: ["42"],
  });
  render(<Tools locale="en" onSelectPosition={select} />);
  fireEvent.click(
    screen.getByRole("button", {
      name: "Discover directly owned LP NFTs; no signature",
    }),
  );
  const button = await screen.findByRole("button", {
    name: "Select position 42",
  });
  fireEvent.click(button);
  expect(select).toHaveBeenCalledWith("42");
  expect(state.position).not.toHaveBeenCalled();
  expect(state.wallet.ensureSigner).not.toHaveBeenCalled();
});
it("refreshes the owner-bound position before lifecycle reconciliation and saves only a read selection", async () => {
  const position = { owner, chainId: 1, tokenId: "42" },
    history = {
      owner,
      chainId: 1,
      tokenId: "42",
      status: "partial",
      range: { from: 1, to: 100 },
      tokens: [
        {
          address: other,
          lifetimePositionFeesRaw: null,
          lifetimeOwnerFeesRaw: null,
        },
      ],
      reasons: ["MINT_NOT_COVERED"],
    };
  state.position.mockResolvedValue(position);
  state.history.mockResolvedValue(history);
  render(<Tools locale="en" position={position} />);
  fireEvent.change(screen.getByLabelText("History from block"), {
    target: { value: "1" },
  });
  fireEvent.click(
    screen.getByRole("button", {
      name: "Refresh position and reconcile fee history",
    }),
  );
  await screen.findByTestId("financial-lp-lifetime");
  expect(screen.getByRole("alert").textContent).toContain("MINT_NOT_COVERED");
  expect(state.position).toHaveBeenCalledWith(
    expect.objectContaining({ tokenId: "42", owner }),
  );
  expect(state.save).toHaveBeenCalledWith({
    owner,
    chainId: 1,
    tokenId: "42",
    history: { tokenId: "42", from: 1, to: null },
  });
  expect(state.wallet.ensureSigner).not.toHaveBeenCalled();
});
it("processes audit JSON locally without an attached wallet or any signature request", async () => {
  state.wallet = {};
  state.verify.mockResolvedValue({
    status: "local-integrity-only",
    verifiedReceipts: 0,
    independentAuditorAttested: false,
  });
  render(<Tools locale="en" />);
  const input = screen.getByLabelText(
    "Audit JSON file; local, no server upload",
  );
  const file = {
    size: 40,
    text: async () =>
      JSON.stringify({ schema: "fbt.financial-action-audit.v1", events: [] }),
  };
  fireEvent.change(input, { target: { files: [file] } });
  await screen.findByTestId("financial-audit-verification");
  expect(state.verify).toHaveBeenCalledWith(
    expect.objectContaining({ providerForChain: null, expectedHead: null }),
  );
  expect(state.discover).not.toHaveBeenCalled();
});
