import { expect, it, vi } from "vitest";
import { id, zeroPadValue, toBeHex } from "ethers";
import {
  accruedPositionFees,
  readV3Position,
  scanWalletApprovals,
  V3_ETHEREUM,
} from "../src/lib/intent-ai/financialOnchain.js";
const owner = "0x" + "a".repeat(40),
  t0 = "0x" + "b".repeat(40),
  t1 = "0x" + "c".repeat(40),
  pool = "0x" + "d".repeat(40),
  spender = "0x" + "e".repeat(40),
  Q = 1n << 128n;
const block = {
  number: 10000,
  hash: "0x" + "1".repeat(64),
  timestamp: Math.floor(Date.now() / 1000),
};
function provider() {
  return {
    getNetwork: vi.fn(async () => ({ chainId: 1n })),
    getBlock: vi.fn(async () => block),
  };
}
function reader() {
  return vi.fn(async (_address, method, args) => {
    const map = {
      ownerOf: owner,
      factory: V3_ETHEREUM.factory,
      positions: [0n, spender, t0, t1, 3000n, -10n, 10n, 1000n, 0n, 0n, 7n, 9n],
      getPool: pool,
      slot0: [1n << 96n, 0n],
      ticks: [0n, 0n, 0n, 0n],
      feeGrowthGlobal0X128: 2n * Q,
      feeGrowthGlobal1X128: Q,
      decimals: 18n,
      decreaseLiquidity: [5000n, 6000n],
      collect: [2007n, 1009n],
    };
    return map[method];
  });
}
it("reads actual owner-bound V3 balances and newly accrued fees at one block without signing or fabricating USD", async () => {
  const read = reader(),
    r = await readV3Position({
      provider: provider(),
      owner,
      tokenId: "123",
      read,
    });
  expect(r).toMatchObject({
    status: "observed",
    tokenId: "123",
    inRange: true,
    lifetimeFeesUsd: null,
    totalValueUsd: null,
    canExecute: false,
  });
  expect(r.tokens[0]).toMatchObject({
    principalRaw: "5000",
    accruedFeesSinceCheckpointRaw: "2000",
    owedMixedRaw: "7",
    collectableRaw: "2007",
  });
  expect(read.mock.calls.every((c) => c[3] === 10000)).toBe(true);
  expect(read.mock.calls.find((c) => c[1] === "collect")[4]).toBe(owner);
  expect(r.limits).toContain("owed-can-include-previously-decreased-principal");
});
it("handles below, inside and above-range fee growth and uint256 wrap exactly as integers", () => {
  const base = {
    liquidity: Q,
    global: 100n,
    lowerOutside: 20n,
    upperOutside: 30n,
    lastInside: 0n,
    lower: -10,
    upper: 10,
  };
  expect(accruedPositionFees({ ...base, tick: 0 })).toBe(50n);
  expect(
    accruedPositionFees({ ...base, tick: -11, lastInside: (1n << 256n) - 15n }),
  ).toBe(5n);
  expect(accruedPositionFees({ ...base, tick: 11 })).toBe(10n);
});
it("rejects wrong owner, wrong chain, mismatched factory, unreconciled collectable and reorgs", async () => {
  for (const bad of ["ownerOf", "factory", "collect"]) {
    const good = reader(),
      read = async (a, m, args, b, f) =>
        m === bad
          ? m === "collect"
            ? [0n, 0n]
            : spender
          : good(a, m, args, b, f);
    await expect(
      readV3Position({ provider: provider(), owner, tokenId: "123", read }),
    ).rejects.toThrow();
  }
  const p = provider();
  p.getBlock
    .mockResolvedValueOnce(block)
    .mockResolvedValueOnce({ ...block, hash: "changed" });
  await expect(
    readV3Position({ provider: p, owner, tokenId: "123", read: reader() }),
  ).rejects.toThrow("BLOCK_REORG");
  await expect(
    readV3Position({
      provider: provider(),
      owner,
      chainId: 8453,
      tokenId: "123",
      read: reader(),
    }),
  ).rejects.toThrow("UNSUPPORTED");
});
function logs() {
  return [
    {
      address: t0,
      topics: [
        id("Approval(address,address,uint256)"),
        zeroPadValue(owner, 32),
        zeroPadValue(spender, 32),
      ],
      data: toBeHex(99, 32),
    },
    {
      address: t1,
      topics: [
        id("Approval(address,address,uint256)"),
        zeroPadValue(owner, 32),
        zeroPadValue(spender, 32),
        toBeHex(123, 32),
      ],
      data: "0x",
    },
    {
      address: pool,
      topics: [
        id("ApprovalForAll(address,address,bool)"),
        zeroPadValue(owner, 32),
        zeroPadValue(spender, 32),
      ],
      data: toBeHex(1, 32),
    },
  ];
}
it("discovers and revalidates ERC20, NFT and operator allowances, not merely known routers", async () => {
  const p = provider();
  p.getLogs = vi.fn(async () => logs());
  const read = vi.fn(
    async (a, m) =>
      ({
        allowance: 1n << 255n,
        ownerOf: owner,
        getApproved: spender,
        isApprovedForAll: true,
      })[m],
  );
  const r = await scanWalletApprovals({
    provider: p,
    owner,
    chainId: 1,
    fromBlock: 9001,
    toBlock: 10000,
    read,
  });
  expect(r.status).toBe("observed");
  expect(r.rows.map((x) => x.kind)).toEqual(["erc20", "erc721", "operator"]);
  expect(r.completeWalletAudit).toBe(false);
  expect(r.coverage).toBe("explicit-event-range-only");
  expect(read.mock.calls.every((c) => c[3] === block.number)).toBe(true);
  expect(p.getLogs.mock.calls[0][0].topics[1]).toBe(zeroPadValue(owner, 32));
});
it("does not claim clean when logs or current allowances fail and bounds RPC work", async () => {
  const p = provider();
  p.getLogs = vi.fn(async () => {
    throw Error("pruned RPC");
  });
  const r = await scanWalletApprovals({
    provider: p,
    owner,
    chainId: 1,
    fromBlock: 1,
    toBlock: 1000,
    read: reader(),
  });
  expect(r).toMatchObject({
    status: "partial",
    rows: [],
    completeWalletAudit: false,
    range: { nextBlock: 1 },
  });
  expect(r.gaps.length).toBe(1);
  await expect(
    scanWalletApprovals({
      provider: p,
      owner,
      chainId: 1,
      fromBlock: 0,
      toBlock: 10000,
      read: reader(),
    }),
  ).rejects.toThrow("10000");
});
it("does not attribute transferred NFTs to the historical owner or report revoked approvals active", async () => {
  const p = provider();
  p.getLogs = async () => logs();
  const r = await scanWalletApprovals({
    provider: p,
    owner,
    chainId: 1,
    fromBlock: 10000,
    read: async (a, m) =>
      ({ allowance: 0n, ownerOf: spender, isApprovedForAll: false })[m],
  });
  expect(r.rows).toEqual([]);
  expect(r.completeWalletAudit).toBe(false);
});
it("refuses a stale block instead of refreshing its timestamp locally", async () => {
  const p = provider();
  p.getBlock = async () => ({ ...block, timestamp: 1 });
  await expect(
    readV3Position({ provider: p, owner, tokenId: 123, read: reader() }),
  ).rejects.toThrow("FRESH_BLOCK");
});
it("exercises the actual ethers ABI/eth_call adapter including both LP simulations at the pinned block", async () => {
  const { Interface } = await import("ethers");
  const { ABI } = await import("../src/lib/intent-ai/financialOnchain.js");
  const interfaces = Object.entries(ABI).map(([method, abi]) => ({
    method,
    i: new Interface([abi]),
  }));
  const p = provider();
  p.call = vi.fn(async (tx) => {
    expect(tx.blockTag).toBe(10000);
    const entry = interfaces.find(
      (e) =>
        e.i.fragments.find((f) => f.type === "function").selector ===
        tx.data.slice(0, 10),
    );
    if (!entry) throw Error("UNKNOWN_SELECTOR");
    const { method, i } = entry;
    const values = {
      ownerOf: [owner],
      factory: [V3_ETHEREUM.factory],
      positions: [0n, spender, t0, t1, 3000, -10, 10, 1000n, 0n, 0n, 7n, 9n],
      getPool: [pool],
      slot0: [1n << 96n, 0, 0, 0, 0, 0, true],
      ticks: [1n, 0n, 0n, 0n, 0n, 0n, 0, true],
      feeGrowthGlobal0X128: [Q * 2n],
      feeGrowthGlobal1X128: [Q],
      decimals: [18],
      decreaseLiquidity: [5000n, 6000n],
      collect: [2007n, 1009n],
    };
    if (method === "collect" || method === "decreaseLiquidity")
      expect(tx.from).toBe(owner);
    return i.encodeFunctionResult(method, values[method]);
  });
  const r = await readV3Position({ provider: p, owner, tokenId: 123 });
  expect(r.tokens[0].accruedFeesSinceCheckpointRaw).toBe("2000");
  expect(p.call).toHaveBeenCalledTimes(13);
});
it("discovers canonical Permit2 suballowances, nonce and expiry, not forged lookalike contracts", async () => {
  const { PERMIT2 } = await import("../src/lib/intent-ai/financialOnchain.js");
  const provider = providerForPermit();
  function providerForPermit() {
    const p = providerBase();
    return p;
  }
  function providerBase() {
    return {
      getNetwork: async () => ({ chainId: 1n }),
      getBlock: async () => block,
      getLogs: async () => [
        {
          address: PERMIT2,
          topics: [
            id("Permit(address,address,address,uint160,uint48,uint48)"),
            zeroPadValue(owner, 32),
            zeroPadValue(t0, 32),
            zeroPadValue(spender, 32),
          ],
          data: "0x",
        },
        {
          address: pool,
          topics: [
            id("Approval(address,address,address,uint160,uint48)"),
            zeroPadValue(owner, 32),
            zeroPadValue(t1, 32),
            zeroPadValue(spender, 32),
          ],
          data: "0x",
        },
      ],
    };
  }
  const read = vi.fn(async (a, m) => {
    expect(a).toBe(PERMIT2);
    expect(m).toBe("permit2Allowance");
    return [123n, BigInt(block.timestamp + 60), 7n];
  });
  const r = await scanWalletApprovals({
    provider,
    owner,
    chainId: 1,
    fromBlock: 10000,
    read,
  });
  expect(r.rows).toHaveLength(1);
  expect(r.rows[0]).toMatchObject({
    kind: "permit2",
    token: t0,
    spender,
    allowanceRaw: "123",
    nonce: "7",
    expired: false,
  });
  expect(read).toHaveBeenCalledTimes(1);
  expect(r.completeWalletAudit).toBe(false);
});
