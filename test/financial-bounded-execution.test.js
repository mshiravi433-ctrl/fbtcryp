import { it, expect, vi } from "vitest";
import { Wallet, Interface } from "ethers";
import {
  prepareFinancialAction,
  executeFinancialAction,
  readActionAudit,
  haltFinancialActions,
  AUDIT_KEY,
  auditDigest,
} from "../src/lib/intent-ai/financialBoundedExecution.js";
import { ABI, V3_ETHEREUM } from "../src/lib/intent-ai/financialOnchain.js";
const local = Wallet.createRandom(),
  owner = local.address,
  token = "0x" + "a".repeat(40),
  spender = "0x" + "b".repeat(40),
  token1 = "0x" + "c".repeat(40),
  hash = "0x" + "1".repeat(64);
const block = {
  number: 123,
  hash: "0x" + "2".repeat(64),
  timestamp: Math.floor(Date.now() / 1000),
};
function storage() {
  const m = new Map();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => m.set(k, String(v)),
  };
}
const locks = { request: async (_key, _options, fn) => fn() };
async function fixture(kind = "revoke-erc20") {
  const row = {
    id: "x",
    kind:
      kind === "revoke-erc20"
        ? "erc20"
        : kind === "revoke-operator"
          ? "operator"
          : "erc721",
    token,
    spender,
    tokenId: "42",
  };
  const evidence =
    kind === "collect-v3"
      ? {
          schema: "fbt.lp-account.v1",
          manager: V3_ETHEREUM.manager,
          tokenId: "42",
          tokens: [{ address: token }, { address: token1 }],
        }
      : { schema: "fbt.wallet-approval-audit.v1", rows: [row] };
  Object.assign(evidence, { owner, chainId: 1, block, observedAt: Date.now() });
  const provider = {
    getNetwork: vi.fn(async () => ({ chainId: 1n })),
    getBlock: vi.fn(async () => block),
    call: vi.fn(async () => "0x"),
    estimateGas: vi.fn(async () => 50000n),
    getBalance: vi.fn(async () => 10000000n),
    getFeeData: vi.fn(async () => ({
      maxFeePerGas: 2n,
      maxPriorityFeePerGas: 1n,
    })),
    getTransactionCount: vi.fn(async () => 7),
    waitForTransaction: vi.fn(async () => ({
      hash,
      status: 1,
      gasUsed: 40000n,
      gasPrice: 2n,
      blockNumber: block.number,
      blockHash: block.hash,
      logs: [],
    })),
  };
  const read = vi.fn(async (a, m) =>
    m === "ownerOf"
      ? owner
      : m === "getApproved"
        ? "0x" + "0".repeat(40)
        : m === "isApprovedForAll"
          ? false
          : 0n,
  );
  const operation = await prepareFinancialAction({
    provider,
    owner,
    chainId: 1,
    kind,
    evidence,
    row: kind === "collect-v3" ? null : row,
    maxGasFeeWei: "200000",
    gasLimit: "60000",
    expiresAt: Date.now() + 60000,
    read,
  });
  provider.getTransaction = vi.fn(async () => ({
    ...operation.tx,
    hash,
    blockHash: block.hash,
    blockNumber: block.number,
    from: owner,
    gasLimit: 60000n,
    maxFeePerGas: 2n,
    maxPriorityFeePerGas: 1n,
  }));
  const signer = {
    getAddress: vi.fn(async () => owner),
    provider,
    signTypedData: vi.fn((...args) => local.signTypedData(...args)),
    sendTransaction: vi.fn(async () => ({ hash })),
  };
  return {
    operation,
    provider,
    signer,
    storage: storage(),
    locks,
    read,
    evidence,
    row,
  };
}
it("signs an exact one-use limited mandate, verifies receipt and postcondition and accounts actual gas without fake P&L", async () => {
  const f = await fixture(),
    r = await executeFinancialAction(f);
  expect(r).toMatchObject({
    ok: true,
    status: "CONFIRMED",
    accounting: {
      gasPaidWei: "80000",
      nativeValueWei: "0",
      realizedPnlUsd: null,
    },
  });
  expect(f.signer.sendTransaction).toHaveBeenCalledWith(f.operation.tx);
  const rows = await readActionAudit(f.storage);
  expect(rows.map((e) => e.status)).toEqual([
    "RESERVED",
    "AUTHORIZED",
    "SUBMITTED",
    "CONFIRMED",
  ]);
  expect(rows[1].signature).toMatch(/^0x/);
  expect(rows[3].receipt.gasUsed).toBe("40000");
  await expect(executeFinancialAction(f)).rejects.toThrow("ALREADY_RESERVED");
  expect(f.signer.sendTransaction).toHaveBeenCalledTimes(1);
});
it.each(["revoke-erc20", "revoke-erc721", "revoke-operator"])(
  "only encodes zero/revoke authority for %s",
  async (kind) => {
    const f = await fixture(kind),
      method = kind === "revoke-operator" ? "setApprovalForAll" : "approve",
      i = new Interface([ABI[method]]),
      decoded = i.decodeFunctionData(method, f.operation.tx.data);
    expect(decoded[1]).toBe(
      kind === "revoke-operator" ? false : kind === "revoke-erc721" ? 42n : 0n,
    );
    expect((await executeFinancialAction(f)).ok).toBe(true);
  },
);
it("does not sign without cross-tab lock, on halt, expiry, wrong owner, changed chain or nonce", async () => {
  const noLocks = await fixture();
  await expect(
    executeFinancialAction({ ...noLocks, locks: null }),
  ).rejects.toThrow("CROSS_TAB");
  const halted = await fixture();
  haltFinancialActions(halted.storage);
  await expect(executeFinancialAction(halted)).rejects.toThrow("HALTED");
  const wrong = await fixture();
  wrong.signer.getAddress.mockResolvedValue(spender);
  await expect(executeFinancialAction(wrong)).rejects.toThrow("SIGNER_OWNER");
  const expired = await fixture();
  expired.operation.expiresAt = Date.now() - 1;
  const { digest, ...rest } = expired.operation;
  expired.operation.digest = await auditDigest(JSON.stringify(rest));
  await expect(executeFinancialAction(expired)).rejects.toThrow("EXPIRED");
  const nonce = await fixture();
  nonce.provider.getTransactionCount.mockResolvedValue(8);
  expect(await executeFinancialAction(nonce)).toMatchObject({
    ok: false,
    status: "REJECTED",
    reason: "NONCE_CHANGED",
  });
  expect(nonce.signer.sendTransaction).not.toHaveBeenCalled();
});
it("detects calldata or scope tampering even with a recomputed digest", async () => {
  for (const recalculate of [false, true]) {
    const f = await fixture();
    f.operation.tx.data = new Interface([ABI.approve]).encodeFunctionData(
      "approve",
      [spender, 99n],
    );
    if (recalculate) {
      const { digest, ...body } = f.operation;
      f.operation.digest = await auditDigest(JSON.stringify(body));
    }
    await expect(executeFinancialAction(f)).rejects.toThrow(
      recalculate ? "ACTION_SCOPE_INVALID" : "PREPARED_ACTION_CHANGED",
    );
    expect(f.signer.signTypedData).not.toHaveBeenCalled();
  }
});
it("cannot exceed mandate gas cost or raise an allowance", async () => {
  const f = await fixture();
  f.operation.maxGasFeeWei = "1";
  const { digest, ...body } = f.operation;
  f.operation.digest = await auditDigest(JSON.stringify(body));
  await expect(executeFinancialAction(f)).rejects.toThrow("MANDATE_LIMITS");
  expect(f.signer.sendTransaction).not.toHaveBeenCalled();
});
it("persists rejection and consumes permit if user rejects the authority signature", async () => {
  const f = await fixture();
  f.signer.signTypedData.mockRejectedValue(Error("USER_REJECTED"));
  expect(await executeFinancialAction(f)).toMatchObject({
    ok: false,
    status: "REJECTED",
    mayHaveBroadcast: false,
  });
  await expect(executeFinancialAction(f)).rejects.toThrow("ALREADY_RESERVED");
  expect(f.signer.sendTransaction).not.toHaveBeenCalled();
});
it("stops again after signature if kill switch is set while wallet is open", async () => {
  const f = await fixture();
  f.signer.signTypedData.mockImplementation(async (...args) => {
    haltFinancialActions(f.storage);
    return local.signTypedData(...args);
  });
  expect(await executeFinancialAction(f)).toMatchObject({
    ok: false,
    status: "REJECTED",
    reason: "CONTROLS_HALTED",
  });
  expect(f.signer.sendTransaction).not.toHaveBeenCalled();
});
it("fails closed before wallet authorization when durable accounting is unavailable or corrupted", async () => {
  const f = await fixture();
  f.storage.setItem = () => {
    throw Error("QUOTA_EXCEEDED");
  };
  await expect(executeFinancialAction(f)).rejects.toThrow("QUOTA");
  expect(f.signer.signTypedData).not.toHaveBeenCalled();
  const good = await fixture();
  await executeFinancialAction(good);
  const rows = JSON.parse(good.storage.getItem(AUDIT_KEY));
  rows[0].operation.tx.to = spender;
  good.storage.setItem(AUDIT_KEY, JSON.stringify(rows));
  await expect(readActionAudit(good.storage)).rejects.toThrow(
    "AUDIT_INTEGRITY",
  );
});
it("never reports success for no receipt, reverted receipt, wrong transaction, gas over cap or noncanonical block", async () => {
  for (const mode of ["pending", "reverted", "wrong-tx", "fee", "reorg"]) {
    const f = await fixture();
    if (mode === "pending")
      f.provider.waitForTransaction.mockResolvedValue(null);
    if (mode === "reverted")
      f.provider.waitForTransaction.mockResolvedValue({
        hash,
        status: 0,
        gasUsed: 40000n,
        gasPrice: 2n,
        blockNumber: block.number,
        blockHash: block.hash,
        logs: [],
      });
    if (mode === "wrong-tx")
      f.provider.getTransaction.mockResolvedValue({
        ...f.operation.tx,
        from: spender,
        gasLimit: 60000n,
        maxFeePerGas: 2n,
      });
    if (mode === "fee")
      f.provider.waitForTransaction.mockResolvedValue({
        hash,
        status: 1,
        gasUsed: 999999n,
        gasPrice: 2n,
        blockNumber: block.number,
        blockHash: block.hash,
        logs: [],
      });
    if (mode === "reorg")
      f.provider.getBlock
        .mockResolvedValueOnce(block)
        .mockResolvedValueOnce({ ...block, hash: "reorg" });
    const r = await executeFinancialAction(f);
    expect(r.ok).toBe(false);
    expect(r.status).toBe(mode === "reverted" ? "REVERTED" : "UNCERTAIN");
    await expect(executeFinancialAction(f)).rejects.toThrow("ALREADY_RESERVED");
  }
});
it("requires revoked allowance to be observed after a successful receipt", async () => {
  const f = await fixture();
  f.read.mockResolvedValue(1n);
  expect(await executeFinancialAction(f)).toMatchObject({
    ok: false,
    status: "CONFIRMED_OUTCOME_UNVERIFIED",
  });
});
it("collects only to the owner and requires matching manager Collect event plus token transfer accounting", async () => {
  const f = await fixture("collect-v3"),
    i = new Interface([ABI.collect]),
    args = i.decodeFunctionData("collect", f.operation.tx.data);
  expect(args[0].recipient).toBe(owner);
  expect(f.operation.tx.to).toBe(V3_ETHEREUM.manager);
  const c = new Interface([
      "event Collect(uint256 indexed tokenId,address recipient,uint256 amount0,uint256 amount1)",
    ]),
    tr = new Interface([
      "event Transfer(address indexed from,address indexed to,uint256 value)",
    ]);
  const logs = [
    {
      address: V3_ETHEREUM.manager,
      ...c.encodeEventLog(c.getEvent("Collect"), [42n, owner, 100n, 50n]),
    },
    {
      address: token,
      ...tr.encodeEventLog(tr.getEvent("Transfer"), [spender, owner, 100n]),
    },
    {
      address: token1,
      ...tr.encodeEventLog(tr.getEvent("Transfer"), [spender, owner, 50n]),
    },
  ];
  f.provider.waitForTransaction.mockResolvedValue({
    hash,
    status: 1,
    gasUsed: 40000n,
    gasPrice: 2n,
    blockNumber: block.number,
    blockHash: block.hash,
    logs,
  });
  expect(await executeFinancialAction(f)).toMatchObject({
    ok: true,
    status: "CONFIRMED",
    accounting: {
      tokenDeltas: { [token]: "100", [token1]: "50" },
      collection: { amount0Raw: "100", amount1Raw: "50" },
      lifetimeFeesUsd: null,
    },
  });
  const absent = await fixture("collect-v3");
  expect(await executeFinancialAction(absent)).toMatchObject({
    ok: false,
    status: "CONFIRMED_OUTCOME_UNVERIFIED",
  });
});
it("does not prepare unsupported actions or stale/unowned evidence", async () => {
  const f = await fixture();
  const base = {
    provider: f.provider,
    owner,
    chainId: 1,
    kind: "revoke-erc20",
    evidence: f.evidence,
    row: f.row,
    maxGasFeeWei: "200000",
    gasLimit: "60000",
    expiresAt: Date.now() + 60000,
    read: f.read,
  };
  await expect(
    prepareFinancialAction({ ...base, kind: "swap" }),
  ).rejects.toThrow("ACTION_NOT_ALLOWED");
  await expect(
    prepareFinancialAction({
      ...base,
      evidence: { ...f.evidence, owner: spender },
    }),
  ).rejects.toThrow("EVIDENCE");
  await expect(
    prepareFinancialAction({ ...base, expiresAt: Date.now() + 9999999 }),
  ).rejects.toThrow("EXPIRY");
  await expect(
    prepareFinancialAction({ ...base, maxGasFeeWei: "0" }),
  ).rejects.toThrow("BUDGET");
});
it("serializes competing tabs and reserves before requesting either signature", async () => {
  const f = await fixture();
  let queue = Promise.resolve();
  f.locks = {
    request: (_name, _options, fn) => {
      const next = queue.then(fn);
      queue = next.catch(() => {});
      return next;
    },
  };
  const outcomes = await Promise.allSettled([
    executeFinancialAction(f),
    executeFinancialAction(f),
  ]);
  expect(
    outcomes.filter((r) => r.status === "fulfilled" && r.value.ok),
  ).toHaveLength(1);
  expect(
    outcomes.filter(
      (r) =>
        r.status === "rejected" &&
        r.reason.message === "MANDATE_ALREADY_RESERVED",
    ),
  ).toHaveLength(1);
  expect(f.signer.signTypedData).toHaveBeenCalledTimes(1);
  expect(f.signer.sendTransaction).toHaveBeenCalledTimes(1);
});
it("rejects an authority signature from a different key and a changed pre-broadcast gas estimate", async () => {
  const wrong = await fixture(),
    other = Wallet.createRandom();
  wrong.signer.signTypedData.mockImplementation((...args) =>
    other.signTypedData(...args),
  );
  expect(await executeFinancialAction(wrong)).toMatchObject({
    ok: false,
    status: "REJECTED",
    reason: "MANDATE_SIGNATURE_INVALID",
  });
  expect(wrong.signer.sendTransaction).not.toHaveBeenCalled();
  const gas = await fixture();
  gas.provider.estimateGas.mockResolvedValue(100000n);
  expect(await executeFinancialAction(gas)).toMatchObject({
    ok: false,
    status: "REJECTED",
    reason: "GAS_ESTIMATE_CHANGED",
  });
  expect(gas.signer.sendTransaction).not.toHaveBeenCalled();
});
it("refuses live networks with unaudited additional fee components", async () => {
  const f = await fixture();
  await expect(
    prepareFinancialAction({
      provider: f.provider,
      owner,
      chainId: 8453,
      kind: "revoke-erc20",
      evidence: { ...f.evidence, chainId: 8453 },
      row: f.row,
      maxGasFeeWei: "200000",
      gasLimit: "60000",
      expiresAt: Date.now() + 60000,
      read: f.read,
    }),
  ).rejects.toThrow("LIVE_NETWORK_ACCOUNTING_UNSUPPORTED");
});
it("prepares and executes only canonical Permit2 lockdown, never increasing an allowance or revoking unseen pairs", async () => {
  const { PERMIT2 } = await import("../src/lib/intent-ai/financialOnchain.js");
  const f = await fixture();
  const row = {
    id: "permit2-pair",
    kind: "permit2",
    token,
    spender,
    permit2: PERMIT2,
    allowanceRaw: "100",
    expiration: "2000000000",
    nonce: "7",
  };
  const op = await prepareFinancialAction({
    provider: f.provider,
    owner,
    chainId: 1,
    kind: "revoke-permit2",
    evidence: { ...f.evidence, rows: [row] },
    row,
    gasLimit: "60000",
    maxGasFeeWei: "200000",
    expiresAt: Date.now() + 60000,
    read: f.read,
  });
  const iface = new Interface([ABI.lockdown]),
    decoded = iface.decodeFunctionData("lockdown", op.tx.data);
  expect(op.tx.to).toBe(PERMIT2);
  expect(decoded[0]).toHaveLength(1);
  expect(decoded[0][0].token.toLowerCase()).toBe(token);
  expect(decoded[0][0].spender.toLowerCase()).toBe(spender);
  f.operation = op;
  f.provider.getTransaction.mockResolvedValue({
    ...op.tx,
    hash,
    from: owner,
    gasLimit: 60000n,
    maxFeePerGas: 2n,
    maxPriorityFeePerGas: 1n,
    blockNumber: block.number,
    blockHash: block.hash,
  });
  f.read.mockResolvedValue([0n, 0n, 7n]);
  expect((await executeFinancialAction(f)).status).toBe("CONFIRMED");
  await expect(
    prepareFinancialAction({
      provider: f.provider,
      owner,
      chainId: 1,
      kind: "revoke-permit2",
      evidence: { ...f.evidence, rows: [row] },
      row: { ...row, spender: token },
      gasLimit: "60000",
      maxGasFeeWei: "200000",
      expiresAt: Date.now() + 60000,
      read: f.read,
    }),
  ).rejects.toThrow("OBSERVED_APPROVAL");
});
it("verifies exported authorization signatures and canonical receipts with a separately retained head, without any signer call", async () => {
  const { verifyFinancialAudit } =
    await import("../src/lib/intent-ai/financialAuditVerifier.js");
  const f = await fixture();
  await executeFinancialAction(f);
  const events = await readActionAudit(f.storage),
    head = events.at(-1).hash,
    document = { schema: "fbt.financial-action-audit.v1", events };
  f.provider.getTransactionReceipt = async () =>
    f.provider.waitForTransaction();
  f.provider.call = async () =>
    new Interface([ABI.allowance]).encodeFunctionResult("allowance", [0n]);
  f.signer.sendTransaction.mockClear();
  f.signer.signTypedData.mockClear();
  const verified = await verifyFinancialAudit({
    document,
    expectedHead: head,
    providerForChain: async () => f.provider,
  });
  expect(verified).toMatchObject({
    hashChainVerified: true,
    externallyAnchored: true,
    verifiedReceipts: 1,
    unverifiedReceipts: 0,
    independentAuditorAttested: false,
  });
  expect(f.signer.sendTransaction).not.toHaveBeenCalled();
  expect(f.signer.signTypedData).not.toHaveBeenCalled();
  await expect(
    verifyFinancialAudit({
      document: { ...document, events: [] },
      expectedHead: head,
    }),
  ).rejects.toThrow("ANCHOR_MISMATCH");
  const offline = await verifyFinancialAudit({ document });
  expect(offline.verifiedReceipts).toBe(0);
  expect(offline.uncheckedReceipts).toBe(1);
  f.provider.getBlock.mockResolvedValue({
    ...block,
    hash: "0x" + "f".repeat(64),
  });
  const reorg = await verifyFinancialAudit({
    document,
    providerForChain: async () => f.provider,
  });
  expect(reorg.unverifiedReceipts).toBe(1);
});
it("rejects forged export signatures even when the attacker recomputes every local hash", async () => {
  const { verifyFinancialAudit } =
    await import("../src/lib/intent-ai/financialAuditVerifier.js");
  const f = await fixture();
  await executeFinancialAction(f);
  const events = await readActionAudit(f.storage);
  events[1].signature = "0x" + "0".repeat(130);
  let prev = "GENESIS";
  for (const event of events) {
    event.previous = prev;
    const { hash, ...body } = event;
    event.hash = await auditDigest(JSON.stringify(body));
    prev = event.hash;
  }
  await expect(
    verifyFinancialAudit({
      document: { schema: "fbt.financial-action-audit.v1", events },
    }),
  ).rejects.toThrow();
});
