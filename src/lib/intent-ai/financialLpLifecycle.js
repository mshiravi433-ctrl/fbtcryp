import {
  V3_ETHEREUM,
  contractReader,
  pinnedAccount,
  verifyBlock,
  eq,
  uint,
} from "./financialOnchain.js";
export const V3_LIFECYCLE_ABI = [
  "event IncreaseLiquidity(uint256 indexed tokenId,uint128 liquidity,uint256 amount0,uint256 amount1)",
  "event DecreaseLiquidity(uint256 indexed tokenId,uint128 liquidity,uint256 amount0,uint256 amount1)",
  "event Collect(uint256 indexed tokenId,address recipient,uint256 amount0,uint256 amount1)",
  "event Transfer(address indexed from,address indexed to,uint256 indexed tokenId)",
];
const ZERO = "0x" + "0".repeat(40);
export async function discoverV3Positions({
  provider,
  owner,
  chainId = 1,
  startIndex = 0,
  limit = 20,
  read = null,
}) {
  if (Number(chainId) !== 1) throw Error("LP_NETWORK_UNSUPPORTED");
  if (
    !Number.isSafeInteger(startIndex) ||
    startIndex < 0 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 20
  )
    throw Error("DISCOVERY_PAGE_MAX_20");
  const block = await pinnedAccount(provider, owner, chainId);
  read ||= await contractReader(provider);
  const total = uint(
    await read(V3_ETHEREUM.manager, "balanceOf", [owner], block.number),
  );
  if (total > BigInt(Number.MAX_SAFE_INTEGER))
    throw Error("POSITION_COUNT_UNSUPPORTED");
  const tokenIds = [];
  for (
    let index = startIndex;
    index < Math.min(Number(total), startIndex + limit);
    index++
  ) {
    const id = uint(
      await read(
        V3_ETHEREUM.manager,
        "tokenOfOwnerByIndex",
        [owner, index],
        block.number,
      ),
    ).toString();
    if (
      !eq(
        await read(V3_ETHEREUM.manager, "ownerOf", [id], block.number),
        owner,
      ) ||
      tokenIds.includes(id)
    )
      throw Error("DISCOVERY_OWNER_OR_ENUMERATION_INVALID");
    tokenIds.push(id);
  }
  await verifyBlock(provider, block);
  return {
    schema: "fbt.v3-position-discovery.v1",
    owner,
    chainId: 1,
    block,
    observedAt: block.timestamp * 1000,
    tokenIds,
    total: Number(total),
    nextIndex: startIndex + tokenIds.length,
    completeForManager: startIndex === 0 && tokenIds.length === Number(total),
    scope: "directly-owned-ethereum-uniswap-v3-only",
    canExecute: false,
  };
}
export function reconcileV3Lifecycle(
  position,
  { events = [], from, to, gaps = [], block } = {},
) {
  const tokenId = uint(position.tokenId).toString();
  if (
    block?.hash !== position.block.hash ||
    block.number !== position.block.number
  )
    throw Error("LIFECYCLE_SNAPSHOT_MISMATCH");
  const ordered = [...events].sort(
      (a, b) => a.blockNumber - b.blockNumber || a.index - b.index,
    ),
    seen = new Set();
  for (const e of ordered) {
    if (
      e.tokenId !== tokenId ||
      !Number.isSafeInteger(e.blockNumber) ||
      e.blockNumber < from ||
      e.blockNumber > to ||
      !Number.isSafeInteger(e.index) ||
      !/^0x[0-9a-f]{64}$/i.test(e.transactionHash) ||
      !/^0x[0-9a-f]{64}$/i.test(e.blockHash)
    )
      throw Error("LIFECYCLE_EVENT_INVALID");
    const key = `${e.blockNumber}:${e.index}`;
    if (seen.has(key)) throw Error("LIFECYCLE_DUPLICATE_EVENT");
    seen.add(key);
  }
  const mints = ordered.filter(
    (e) => e.kind === "Transfer" && eq(e.from, ZERO),
  );
  const mint = mints.length === 1 ? mints[0] : null;
  const coverageComplete =
    !!mint &&
    from <= mint.blockNumber &&
    to === position.block.number &&
    gaps.length === 0;
  const flows = {
    increased: [0n, 0n],
    decreased: [0n, 0n],
    collected: [0n, 0n],
  };
  let liquidity = 0n,
    currentOwner = null,
    ownershipConsistent = true;
  for (const e of ordered) {
    if (e.kind === "Transfer") {
      if (currentOwner != null && !eq(e.from, currentOwner))
        ownershipConsistent = false;
      currentOwner = e.to;
    } else {
      const key = {
        IncreaseLiquidity: "increased",
        DecreaseLiquidity: "decreased",
        Collect: "collected",
      }[e.kind];
      if (!key) throw Error("LIFECYCLE_EVENT_KIND_INVALID");
      for (let i = 0; i < 2; i++) flows[key][i] += uint(e[`amount${i}`]);
      if (e.kind === "IncreaseLiquidity") liquidity += uint(e.liquidity);
      if (e.kind === "DecreaseLiquidity") liquidity -= uint(e.liquidity);
    }
  }
  const consistent =
    coverageComplete &&
    ownershipConsistent &&
    eq(currentOwner, position.owner) &&
    liquidity === uint(position.liquidity);
  const earned = [0, 1].map(
    (i) =>
      flows.collected[i] +
      uint(position.tokens[i].collectableRaw) -
      flows.decreased[i],
  );
  const valid = consistent && earned.every((v) => v >= 0n);
  const ownedSinceMint =
    valid &&
    eq(mint.to, position.owner) &&
    ordered
      .filter((e) => e.kind === "Transfer")
      .every((e) => eq(e.to, position.owner));
  const reasons = [
    ...(gaps.length ? ["RPC_LOG_GAPS"] : []),
    ...(!mint ? ["MINT_NOT_COVERED"] : []),
    ...(to !== position.block.number ? ["HISTORY_NOT_THROUGH_SNAPSHOT"] : []),
    ...(coverageComplete && !consistent
      ? ["LIQUIDITY_OR_OWNERSHIP_RECONCILIATION_FAILED"]
      : []),
    ...(earned.some((v) => v < 0n) ? ["NEGATIVE_FEE_RECONCILIATION"] : []),
  ];
  return {
    schema: "fbt.v3-lifecycle.v1",
    owner: position.owner,
    chainId: 1,
    tokenId,
    block,
    range: { from, to },
    status: valid ? "reconciled" : "partial",
    coverageComplete,
    consistent: valid,
    ownedSinceMint,
    tokens: position.tokens.map((t, i) => ({
      address: t.address,
      decimals: t.decimals,
      depositedPrincipalRaw: flows.increased[i].toString(),
      decreasedPrincipalRaw: flows.decreased[i].toString(),
      grossCollectedRaw: flows.collected[i].toString(),
      lifetimePositionFeesRaw: valid ? earned[i].toString() : null,
      lifetimeOwnerFeesRaw: ownedSinceMint ? earned[i].toString() : null,
    })),
    events: ordered,
    gaps,
    reasons,
    lifetimeFeesUsd: null,
    realizedPnlUsd: null,
    basis:
      "manager-events-plus-pinned-collectable-minus-all-decreased-principal; rpc-log-completeness-not-independently-proven",
    canExecute: false,
  };
}
export async function readV3Lifecycle({
  provider,
  position,
  fromBlock,
  toBlock,
  readTimeoutMs = 5000,
}) {
  if (position?.chainId !== 1 || !eq(position.manager, V3_ETHEREUM.manager))
    throw Error("SUPPORTED_POSITION_REQUIRED");
  const from = Number(fromBlock),
    to =
      toBlock == null || toBlock === ""
        ? position.block.number
        : Number(toBlock);
  if (
    fromBlock == null ||
    fromBlock === "" ||
    !Number.isSafeInteger(from) ||
    from < 0 ||
    !Number.isSafeInteger(to) ||
    to < from ||
    to > position.block.number ||
    to - from >= 10000
  )
    throw Error("EXPLICIT_HISTORY_RANGE_MAX_10000_BLOCKS");
  if (
    !Number.isSafeInteger(readTimeoutMs) ||
    readTimeoutMs < 10 ||
    readTimeoutMs > 10000
  )
    throw Error("HISTORY_TIMEOUT_INVALID");
  const deadline = Date.now() + readTimeoutMs,
    sourceProvider = provider;
  const budgeted = async (fn) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw Error("HISTORY_READ_DEADLINE");
    let timer;
    try {
      return await Promise.race([
        Promise.resolve().then(fn),
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(Error("HISTORY_READ_DEADLINE")),
            remaining,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };
  // Ethers cannot cancel an already-issued RPC here. Stop this reader after
  // the deadline so no subsequent log pages or block checks are launched.
  provider = {
    getBlock: (...args) => budgeted(() => sourceProvider.getBlock(...args)),
    getLogs: (...args) => budgeted(() => sourceProvider.getLogs(...args)),
  };
  await verifyBlock(provider, position.block);
  const { Interface, zeroPadValue, toBeHex } = await import("ethers"),
    iface = new Interface(V3_LIFECYCLE_ABI),
    topic = zeroPadValue(toBeHex(uint(position.tokenId)), 32);
  const names = ["IncreaseLiquidity", "DecreaseLiquidity", "Collect"],
    events = [],
    gaps = [];
  const accept = (log) => {
    if (
      log.removed ||
      !eq(log.address, V3_ETHEREUM.manager) ||
      !Number.isSafeInteger(log.blockNumber) ||
      log.blockNumber < from ||
      log.blockNumber > to
    )
      throw Error("INVALID_LIFECYCLE_LOG");
    const p = iface.parseLog(log);
    if (!p || uint(p.args.tokenId) !== uint(position.tokenId))
      throw Error("POSITION_LOG_MISMATCH");
    const common = {
      kind: p.name,
      tokenId: uint(p.args.tokenId).toString(),
      blockNumber: log.blockNumber,
      blockHash: log.blockHash,
      transactionHash: log.transactionHash,
      index: log.index ?? log.logIndex,
    };
    events.push(
      p.name === "Transfer"
        ? { ...common, from: p.args.from, to: p.args.to }
        : {
            ...common,
            amount0: p.args.amount0.toString(),
            amount1: p.args.amount1.toString(),
            ...(p.name === "Collect"
              ? { recipient: p.args.recipient }
              : { liquidity: p.args.liquidity.toString() }),
          },
    );
  };
  for (let start = from; start <= to; start += 1000) {
    const end = Math.min(to, start + 999);
    try {
      const logs = await provider.getLogs({
        address: V3_ETHEREUM.manager,
        fromBlock: start,
        toBlock: end,
        topics: [names.map((n) => iface.getEvent(n).topicHash), topic],
      });
      const transfers = await provider.getLogs({
        address: V3_ETHEREUM.manager,
        fromBlock: start,
        toBlock: end,
        topics: [iface.getEvent("Transfer").topicHash, null, null, topic],
      });
      if (
        logs.length + transfers.length > 1000 ||
        events.length + logs.length + transfers.length > 2000
      )
        throw Error("LIFECYCLE_LOG_CAP");
      for (const log of [...logs, ...transfers]) accept(log);
    } catch {
      gaps.push({
        from: start,
        to: end,
        reason: "LIFECYCLE_LOG_READ_INCOMPLETE",
      });
      break;
    }
  }
  // Check every block used by a sparse history to reject stale/reorged logs.
  const numbers = [...new Set(events.map((e) => e.blockNumber))];
  if (numbers.length > 100) throw Error("HISTORY_BLOCK_VERIFICATION_CAP_100");
  for (const number of numbers) {
    const b = await provider.getBlock(number);
    if (events.some((e) => e.blockNumber === number && e.blockHash !== b?.hash))
      throw Error("HISTORICAL_LOG_REORG");
  }
  await verifyBlock(provider, position.block);
  return reconcileV3Lifecycle(position, {
    events,
    from,
    to,
    gaps,
    block: position.block,
  });
}
export async function readAccountDelegation({ provider, owner, chainId }) {
  const block = await pinnedAccount(provider, owner, chainId);
  const code = await provider.getCode(owner, block.number);
  if (typeof code !== "string" || !/^0x([0-9a-f]{2})*$/i.test(code))
    throw Error("ACCOUNT_CODE_UNVERIFIED");
  const delegate = /^0xef0100[0-9a-f]{40}$/i.test(code)
    ? "0x" + code.slice(8)
    : null;
  await verifyBlock(provider, block);
  return {
    schema: "fbt.account-delegation.v1",
    owner,
    chainId: Number(chainId),
    block,
    observedAt: block.timestamp * 1000,
    kind: delegate
      ? "eip7702-delegation"
      : code === "0x"
        ? "no-deployed-code"
        : "smart-contract-account",
    delegate,
    rolesVerified: false,
    limits: [
      "code-presence-is-not-contract-role-audit",
      "other-chain-delegations-not-covered",
      "offchain-signed-authorizations-not-enumerable",
    ],
    canExecute: false,
  };
}
