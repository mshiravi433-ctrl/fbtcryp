import { it, expect, vi } from "vitest";
import { Interface } from "ethers";
import {
  discoverV3Positions,
  reconcileV3Lifecycle,
  readV3Lifecycle,
  readAccountDelegation,
  V3_LIFECYCLE_ABI,
} from "../src/lib/intent-ai/financialLpLifecycle.js";
import { V3_ETHEREUM } from "../src/lib/intent-ai/financialOnchain.js";
const owner = "0x" + "a".repeat(40),
  other = "0x" + "b".repeat(40),
  token = "0x" + "c".repeat(40),
  zero = "0x" + "0".repeat(40),
  hash = "0x" + "1".repeat(64),
  bh = "0x" + "2".repeat(64);
const block = {
    number: 100,
    hash: bh,
    timestamp: Math.floor(Date.now() / 1000),
  },
  p = () => ({
    getNetwork: async () => ({ chainId: 1n }),
    getBlock: vi.fn(async () => block),
  });
const position = () => ({
  owner,
  chainId: 1,
  manager: V3_ETHEREUM.manager,
  block,
  tokenId: "42",
  liquidity: "80",
  tokens: [
    { address: token, decimals: 18, collectableRaw: "25" },
    { address: other, decimals: 6, collectableRaw: "12" },
  ],
});
const ev = (kind, index, extra) => ({
  kind,
  index,
  tokenId: "42",
  blockNumber: 100,
  blockHash: bh,
  transactionHash: hash,
  ...extra,
});
const history = () => [
  ev("Transfer", 0, { from: zero, to: owner }),
  ev("IncreaseLiquidity", 1, {
    liquidity: "100",
    amount0: "1000",
    amount1: "500",
  }),
  ev("DecreaseLiquidity", 2, {
    liquidity: "20",
    amount0: "200",
    amount1: "100",
  }),
  ev("Collect", 3, { recipient: owner, amount0: "220", amount1: "110" }),
];
it("reconciles lifetime position fees as collected plus current collectable minus all decreased principal, not gross collects", () => {
  const r = reconcileV3Lifecycle(position(), {
    events: history(),
    from: 0,
    to: 100,
    block,
  });
  expect(r).toMatchObject({
    status: "reconciled",
    coverageComplete: true,
    consistent: true,
    ownedSinceMint: true,
    lifetimeFeesUsd: null,
  });
  expect(r.tokens[0]).toMatchObject({
    grossCollectedRaw: "220",
    decreasedPrincipalRaw: "200",
    lifetimePositionFeesRaw: "45",
    lifetimeOwnerFeesRaw: "45",
  });
  expect(r.tokens[1].lifetimePositionFeesRaw).toBe("22");
});
it.each([
  "missing-mint",
  "not-through-snapshot",
  "gap",
  "wrong-liquidity",
  "negative-fees",
])("withholds lifetime fees for %s", (mode) => {
  const pos = position(),
    events = history();
  let to = 100,
    gaps = [];
  if (mode === "missing-mint") events.shift();
  if (mode === "not-through-snapshot") {
    to = 99;
    for (const e of events) e.blockNumber = 99;
  }
  if (mode === "gap") gaps = [{ reason: "RPC_FAILED" }];
  if (mode === "wrong-liquidity") pos.liquidity = "99";
  if (mode === "negative-fees") events[3].amount0 = "0";
  const r = reconcileV3Lifecycle(pos, { events, from: 0, to, gaps, block });
  expect(r.status).toBe("partial");
  expect(r.tokens[0].lifetimePositionFeesRaw).toBe(null);
});
it("does not attribute previous-owner fees to a buyer of the NFT", () => {
  const events = history();
  events[0].to = other;
  events.push(ev("Transfer", 4, { from: other, to: owner }));
  const r = reconcileV3Lifecycle(position(), {
    events,
    from: 0,
    to: 100,
    block,
  });
  expect(r.status).toBe("reconciled");
  expect(r.tokens[0].lifetimePositionFeesRaw).toBe("45");
  expect(r.tokens[0].lifetimeOwnerFeesRaw).toBe(null);
});
it("rejects duplicate events, position mismatches and snapshot mixing", () => {
  expect(() =>
    reconcileV3Lifecycle(position(), {
      events: [...history(), history()[0]],
      from: 0,
      to: 100,
      block,
    }),
  ).toThrow("DUPLICATE");
  expect(() =>
    reconcileV3Lifecycle(position(), {
      events: [{ ...history()[0], tokenId: "43" }],
      from: 0,
      to: 100,
      block,
    }),
  ).toThrow("EVENT_INVALID");
  expect(() =>
    reconcileV3Lifecycle(position(), {
      events: history(),
      from: 0,
      to: 100,
      block: { ...block, hash: "wrong" },
    }),
  ).toThrow("SNAPSHOT");
});
it("discovers canonical manager NFTs with an explicit bounded page and pinned ownership rechecks", async () => {
  const provider = p(),
    read = vi.fn(async (a, m, args) =>
      m === "balanceOf"
        ? 3n
        : m === "tokenOfOwnerByIndex"
          ? BigInt(42 + args[1])
          : owner,
    );
  const r = await discoverV3Positions({
    provider,
    owner,
    startIndex: 0,
    limit: 2,
    read,
  });
  expect(r.tokenIds).toEqual(["42", "43"]);
  expect(r.nextIndex).toBe(2);
  expect(r.completeForManager).toBe(false);
  expect(read.mock.calls.every((c) => c[3] === 100)).toBe(true);
  await expect(
    discoverV3Positions({ provider, owner, limit: 21, read }),
  ).rejects.toThrow("MAX_20");
  await expect(
    discoverV3Positions({
      provider,
      owner,
      read: async (a, m) =>
        m === "balanceOf" ? 1n : m === "ownerOf" ? other : 42n,
    }),
  ).rejects.toThrow("OWNER");
});
it("reads and decodes real manager event ABI at pinned blocks without a signer", async () => {
  const provider = p(),
    iface = new Interface(V3_LIFECYCLE_ABI);
  const logs = history().map((e) => ({
    address: V3_ETHEREUM.manager,
    blockNumber: e.blockNumber,
    blockHash: e.blockHash,
    transactionHash: e.transactionHash,
    index: e.index,
    ...iface.encodeEventLog(
      iface.getEvent(e.kind),
      e.kind === "Transfer"
        ? [e.from, e.to, 42n]
        : e.kind === "Collect"
          ? [42n, e.recipient, e.amount0, e.amount1]
          : [42n, e.liquidity, e.amount0, e.amount1],
    ),
  }));
  provider.getLogs = vi.fn(async (filter) =>
    filter.topics.length === 4
      ? logs.filter((l) => l.index === 0)
      : logs.filter((l) => l.index !== 0),
  );
  const r = await readV3Lifecycle({
    provider,
    position: position(),
    fromBlock: 0,
  });
  expect(r.status).toBe("reconciled");
  expect(r.tokens[0].lifetimePositionFeesRaw).toBe("45");
  expect(provider.getLogs).toHaveBeenCalledTimes(2);
  expect(
    provider.getLogs.mock.calls.every(
      (c) => c[0].address === V3_ETHEREUM.manager,
    ),
  ).toBe(true);
});
it("marks failed historical RPC as a gap and rejects reorged event blocks", async () => {
  const provider = p();
  provider.getLogs = async () => {
    throw Error("pruned");
  };
  const r = await readV3Lifecycle({
    provider,
    position: position(),
    fromBlock: 0,
  });
  expect(r.status).toBe("partial");
  expect(r.gaps).toHaveLength(1);
  const iface = new Interface(V3_LIFECYCLE_ABI),
    mint = {
      address: V3_ETHEREUM.manager,
      blockNumber: 100,
      blockHash: "0x" + "f".repeat(64),
      transactionHash: hash,
      index: 0,
      ...iface.encodeEventLog(iface.getEvent("Transfer"), [zero, owner, 42n]),
    };
  provider.getLogs = async (filter) =>
    filter.topics.length === 4 ? [mint] : [];
  await expect(
    readV3Lifecycle({ provider, position: position(), fromBlock: 0 }),
  ).rejects.toThrow("REORG");
  await expect(
    readV3Lifecycle({ provider, position: position(), fromBlock: "" }),
  ).rejects.toThrow("EXPLICIT");
});
it("distinguishes EIP-7702 delegation from an ordinary EOA or contract without inferring role safety", async () => {
  const provider = p();
  for (const [code, kind] of [
    ["0xef0100" + other.slice(2), "eip7702-delegation"],
    ["0x", "no-deployed-code"],
    ["0x60006000", "smart-contract-account"],
  ]) {
    provider.getCode = vi.fn(async () => code);
    const r = await readAccountDelegation({ provider, owner, chainId: 1 });
    expect(r.kind).toBe(kind);
    expect(r.rolesVerified).toBe(false);
    expect(r.canExecute).toBe(false);
    if (kind === "eip7702-delegation") expect(r.delegate).toBe(other);
  }
});
it("stops launching history RPC calls after its explicit read deadline", async () => {
  const provider = p();
  provider.getLogs = vi.fn(() => new Promise(() => {}));
  await expect(
    readV3Lifecycle({
      provider,
      position: position(),
      fromBlock: 0,
      readTimeoutMs: 15,
    }),
  ).rejects.toThrow("DEADLINE");
  expect(provider.getLogs).toHaveBeenCalledTimes(1);
});
