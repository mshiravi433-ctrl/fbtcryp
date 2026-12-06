/* Account reads and eth_call simulations only. No signer and no RPC URL supplied
 * by a user. One pinned block, owner/chain binding and a reorg check per read. */
export const V3_ETHEREUM = Object.freeze({
  chainId: 1,
  manager: "0xC36442b4a4522E871399CD717aBDD847Ab11FE88",
  factory: "0x1F98431c8aD98523631AE4a59f267346ea31F984",
});
export const PERMIT2 = "0x000000000022D473030F116dDEE9F6B43aC78BA3";
const UINT256 = 1n << 256n,
  Q128 = 1n << 128n;
export const MAX128 = (1n << 128n) - 1n;
export const isAddress = (v) => /^0x[\da-f]{40}$/i.test(String(v || ""));
export const eq = (a, b) =>
  isAddress(a) && isAddress(b) && a.toLowerCase() === b.toLowerCase();
export const uint = (v) => {
  if (!/^\d+$/.test(String(v ?? ""))) throw Error("INVALID_UINT");
  return BigInt(v);
};
const mod = (v) => ((v % UINT256) + UINT256) % UINT256;
export function accruedPositionFees({
  liquidity,
  global,
  lowerOutside,
  upperOutside,
  lastInside,
  tick,
  lower,
  upper,
}) {
  const below =
    tick >= lower ? uint(lowerOutside) : mod(uint(global) - uint(lowerOutside));
  const above =
    tick < upper ? uint(upperOutside) : mod(uint(global) - uint(upperOutside));
  const inside = mod(uint(global) - below - above);
  return (uint(liquidity) * mod(inside - uint(lastInside))) / Q128;
}
export const ABI = Object.freeze({
  ownerOf: "function ownerOf(uint256) view returns(address)",
  balanceOf: "function balanceOf(address) view returns(uint256)",
  tokenOfOwnerByIndex:
    "function tokenOfOwnerByIndex(address,uint256) view returns(uint256)",
  permit2Allowance:
    "function allowance(address,address,address) view returns(uint160 amount,uint48 expiration,uint48 nonce)",
  lockdown: "function lockdown((address token,address spender)[] approvals)",
  positions:
    "function positions(uint256) view returns(uint96 nonce,address operator,address token0,address token1,uint24 fee,int24 tickLower,int24 tickUpper,uint128 liquidity,uint256 feeGrowthInside0LastX128,uint256 feeGrowthInside1LastX128,uint128 tokensOwed0,uint128 tokensOwed1)",
  factory: "function factory() view returns(address)",
  getPool: "function getPool(address,address,uint24) view returns(address)",
  slot0:
    "function slot0() view returns(uint160,int24,uint16,uint16,uint16,uint8,bool)",
  ticks:
    "function ticks(int24) view returns(uint128,int128,uint256,uint256,int56,uint160,uint32,bool)",
  feeGrowthGlobal0X128: "function feeGrowthGlobal0X128() view returns(uint256)",
  feeGrowthGlobal1X128: "function feeGrowthGlobal1X128() view returns(uint256)",
  decimals: "function decimals() view returns(uint8)",
  decreaseLiquidity:
    "function decreaseLiquidity((uint256 tokenId,uint128 liquidity,uint256 amount0Min,uint256 amount1Min,uint256 deadline)) returns(uint256,uint256)",
  collect:
    "function collect((uint256 tokenId,address recipient,uint128 amount0Max,uint128 amount1Max)) payable returns(uint256,uint256)",
  allowance: "function allowance(address,address) view returns(uint256)",
  getApproved: "function getApproved(uint256) view returns(address)",
  isApprovedForAll:
    "function isApprovedForAll(address,address) view returns(bool)",
  approve: "function approve(address,uint256) returns(bool)",
  setApprovalForAll: "function setApprovalForAll(address,bool)",
});
export async function contractReader(provider) {
  const { Interface } = await import("ethers");
  const interfaces = new Map();
  return async (to, method, args, blockTag, from) => {
    let i = interfaces.get(method);
    if (!i) {
      i = new Interface([ABI[method]]);
      interfaces.set(method, i);
    }
    const functionName = i.fragments.find((f) => f.type === "function").name;
    const raw = await provider.call({
      to,
      data: i.encodeFunctionData(functionName, args),
      blockTag,
      ...(from ? { from } : {}),
    });
    const r = i.decodeFunctionResult(functionName, raw);
    return r.length === 1 ? r[0] : r;
  };
}
export async function pinnedAccount(provider, owner, chainId) {
  if (!isAddress(owner) || !provider)
    throw Error("ATTACHED_EVM_WALLET_REQUIRED");
  const n = await provider.getNetwork();
  if (Number(n.chainId) !== Number(chainId)) throw Error("CHAIN_MISMATCH");
  const b = await provider.getBlock("latest");
  if (
    !b?.hash ||
    !Number.isSafeInteger(b.number) ||
    !Number.isFinite(b.timestamp) ||
    Math.abs(Date.now() / 1000 - b.timestamp) > 300
  )
    throw Error("FRESH_BLOCK_REQUIRED");
  return { number: b.number, hash: b.hash, timestamp: b.timestamp };
}
export async function verifyBlock(provider, b) {
  const again = await provider.getBlock(b.number);
  if (again?.hash !== b.hash) throw Error("BLOCK_REORG_OR_UNVERIFIED");
}
export async function readV3Position({
  provider,
  owner,
  chainId = 1,
  tokenId,
  read = null,
}) {
  if (Number(chainId) !== 1) throw Error("LP_NETWORK_UNSUPPORTED");
  const id = uint(tokenId);
  if (id <= 0n || id >= UINT256) throw Error("INVALID_POSITION_ID");
  const block = await pinnedAccount(provider, owner, chainId);
  read ||= await contractReader(provider);
  const manager = V3_ETHEREUM.manager,
    at = block.number;
  const [holder, factory, p] = await Promise.all([
    read(manager, "ownerOf", [id], at),
    read(manager, "factory", [], at),
    read(manager, "positions", [id], at),
  ]);
  if (!eq(holder, owner)) throw Error("LP_OWNER_MISMATCH");
  if (!eq(factory, V3_ETHEREUM.factory)) throw Error("LP_FACTORY_MISMATCH");
  const token0 = p[2],
    token1 = p[3],
    fee = Number(p[4]),
    lower = Number(p[5]),
    upper = Number(p[6]),
    liquidity = uint(p[7]);
  if (
    !isAddress(token0) ||
    !isAddress(token1) ||
    eq(token0, token1) ||
    !Number.isInteger(lower) ||
    !Number.isInteger(upper) ||
    lower >= upper
  )
    throw Error("INVALID_POSITION");
  const pool = await read(factory, "getPool", [token0, token1, fee], at);
  if (!isAddress(pool) || /^0x0{40}$/i.test(pool))
    throw Error("LP_POOL_UNVERIFIED");
  const [slot, lo, hi, g0, g1, d0, d1] = await Promise.all([
    read(pool, "slot0", [], at),
    read(pool, "ticks", [lower], at),
    read(pool, "ticks", [upper], at),
    read(pool, "feeGrowthGlobal0X128", [], at),
    read(pool, "feeGrowthGlobal1X128", [], at),
    read(token0, "decimals", [], at),
    read(token1, "decimals", [], at),
  ]);
  const decimals = [Number(d0), Number(d1)];
  if (decimals.some((d) => !Number.isInteger(d) || d < 0 || d > 36))
    throw Error("INVALID_TOKEN_DECIMALS");
  const tick = Number(slot[1]);
  if (!Number.isInteger(tick)) throw Error("INVALID_POOL_TICK");
  const accrued = [g0, g1].map((global, i) =>
    accruedPositionFees({
      liquidity,
      global,
      lowerOutside: lo[2 + i],
      upperOutside: hi[2 + i],
      lastInside: p[8 + i],
      tick,
      lower,
      upper,
    }),
  );
  const principal =
    liquidity === 0n
      ? [0n, 0n]
      : await read(
          manager,
          "decreaseLiquidity",
          [[id, liquidity, 0n, 0n, BigInt(block.timestamp + 300)]],
          at,
          owner,
        );
  const collectable = await read(
    manager,
    "collect",
    [[id, owner, MAX128, MAX128]],
    at,
    owner,
  );
  const owed = [uint(p[10]), uint(p[11])];
  if (accrued.some((v, i) => v + owed[i] !== uint(collectable[i])))
    throw Error("LP_FEE_RECONCILIATION_FAILED");
  await verifyBlock(provider, block);
  return {
    schema: "fbt.lp-account.v1",
    status: "observed",
    owner,
    chainId: 1,
    manager,
    tokenId: id.toString(),
    pool,
    block,
    observedAt: block.timestamp * 1000,
    liquidity: liquidity.toString(),
    tickLower: lower,
    tickUpper: upper,
    currentTick: tick,
    inRange: tick >= lower && tick < upper,
    tokens: [token0, token1].map((address, i) => ({
      address,
      decimals: decimals[i],
      principalRaw: uint(principal[i]).toString(),
      accruedFeesSinceCheckpointRaw: accrued[i].toString(),
      owedMixedRaw: owed[i].toString(),
      collectableRaw: uint(collectable[i]).toString(),
    })),
    totalValueUsd: null,
    lifetimeFeesUsd: null,
    realizedPnlUsd: null,
    scope:
      "ethereum-uniswap-v3-explicit-owned-nft; pinned-eth-call-simulations",
    limits: [
      "owed-can-include-previously-decreased-principal",
      "accrued-fees-since-last-position-checkpoint-not-lifetime",
      "collectable-includes-mixed-owed",
      "no-price-or-exit-cost-assumption",
    ],
    canExecute: false,
  };
}
export async function scanWalletApprovals({
  provider,
  owner,
  chainId,
  fromBlock,
  toBlock,
  read = null,
}) {
  const block = await pinnedAccount(provider, owner, chainId);
  const from = Number(fromBlock),
    to = toBlock == null || toBlock === "" ? block.number : Number(toBlock);
  if (
    !Number.isSafeInteger(from) ||
    from < 0 ||
    !Number.isSafeInteger(to) ||
    to < from ||
    to > block.number ||
    to - from >= 10000
  )
    throw Error("EXPLICIT_RANGE_MAX_10000_BLOCKS");
  read ||= await contractReader(provider);
  const { id, zeroPadValue } = await import("ethers");
  const approval = id("Approval(address,address,uint256)"),
    all = id("ApprovalForAll(address,address,bool)"),
    permit2Approval = id("Approval(address,address,address,uint160,uint48)"),
    permit2Permit = id("Permit(address,address,address,uint160,uint48,uint48)");
  const candidates = new Map(),
    gaps = [];
  let nextBlock = from;
  for (let start = from; start <= to; start += 1000) {
    const end = Math.min(start + 999, to);
    try {
      const logs = await provider.getLogs({
        fromBlock: start,
        toBlock: end,
        topics: [
          [approval, all, permit2Approval, permit2Permit],
          zeroPadValue(owner, 32),
        ],
      });
      if (logs.length > 1000) throw Error("LOG_CAP_REACHED");
      for (const log of logs) {
        if (
          log.removed ||
          !isAddress(log.address) ||
          !Array.isArray(log.topics) ||
          String(log.topics[1]).toLowerCase() !==
            zeroPadValue(owner, 32).toLowerCase()
        )
          throw Error("INVALID_APPROVAL_LOG");
        if ([permit2Approval, permit2Permit].includes(log.topics[0])) {
          if (!eq(log.address, PERMIT2) || log.topics.length !== 4) continue;
          const token = "0x" + String(log.topics[2]).slice(-40),
            spender = "0x" + String(log.topics[3]).slice(-40);
          if (!isAddress(token) || !isAddress(spender))
            throw Error("INVALID_PERMIT2_LOG");
          const key = `permit2:${token.toLowerCase()}:${spender.toLowerCase()}`;
          candidates.set(key, {
            id: key,
            kind: "permit2",
            token,
            spender,
            permit2: PERMIT2,
          });
          continue;
        }
        if (![approval, all].includes(log.topics[0]))
          throw Error("INVALID_APPROVAL_LOG");
        const operator = "0x" + String(log.topics[2] || "").slice(-40);
        if (!isAddress(operator)) throw Error("INVALID_APPROVAL_LOG");
        const kind =
          log.topics[0] === all
            ? "operator"
            : log.topics.length === 4
              ? "erc721"
              : "erc20";
        const nft =
          kind === "erc721" ? uint(BigInt(log.topics[3])).toString() : null;
        const key = `${kind}:${log.address.toLowerCase()}:${kind === "erc721" ? nft : operator.toLowerCase()}`;
        candidates.set(key, {
          id: key,
          kind,
          token: log.address,
          spender: operator,
          tokenId: nft,
        });
      }
      nextBlock = end + 1;
    } catch {
      gaps.push({ from: start, to: end, reason: "LOG_READ_INCOMPLETE" });
      break;
    }
    if (candidates.size > 100) {
      nextBlock = start;
      gaps.push({ from: start, to: end, reason: "CANDIDATE_CAP_REACHED" });
      break;
    }
  }
  const rows = [];
  for (const c of [...candidates.values()].slice(0, 100))
    try {
      if (c.kind === "permit2") {
        const [amount, expiration, nonce] = await read(
          PERMIT2,
          "permit2Allowance",
          [owner, c.token, c.spender],
          block.number,
        );
        if (uint(amount) > 0n)
          rows.push({
            ...c,
            allowanceRaw: uint(amount).toString(),
            expiration: uint(expiration).toString(),
            nonce: uint(nonce).toString(),
            expired: uint(expiration) < BigInt(block.timestamp),
            unlimited:
              uint(amount) >= 1n << 159n &&
              uint(expiration) >= BigInt(block.timestamp),
          });
      } else if (c.kind === "erc20") {
        const value = uint(
          await read(c.token, "allowance", [owner, c.spender], block.number),
        );
        if (value > 0n)
          rows.push({
            ...c,
            allowanceRaw: value.toString(),
            unlimited: value >= 1n << 255n,
          });
      } else if (c.kind === "erc721") {
        // A transferred NFT's old Approval event no longer belongs to this owner.
        if (
          !eq(await read(c.token, "ownerOf", [c.tokenId], block.number), owner)
        )
          continue;
        const spender = await read(
          c.token,
          "getApproved",
          [c.tokenId],
          block.number,
        );
        if (isAddress(spender) && !/^0x0{40}$/i.test(spender))
          rows.push({ ...c, spender, unlimited: false });
      } else if (
        (await read(
          c.token,
          "isApprovedForAll",
          [owner, c.spender],
          block.number,
        )) === true
      )
        rows.push({ ...c, unlimited: true });
    } catch {
      gaps.push({ candidate: c.id, reason: "CURRENT_ALLOWANCE_UNVERIFIED" });
    }
  await verifyBlock(provider, block);
  return {
    schema: "fbt.wallet-approval-audit.v1",
    status: gaps.length ? "partial" : "observed",
    owner,
    chainId: Number(chainId),
    block,
    observedAt: block.timestamp * 1000,
    range: { from, to, nextBlock },
    coverage:
      from === 0 && to === block.number && !gaps.length
        ? "full-event-range-on-this-rpc"
        : "explicit-event-range-only",
    rows,
    gaps,
    completeWalletAudit: false,
    limits: [
      "nonstandard-without-events-not-discoverable",
      "no-other-chain-coverage",
      "rpc-log-completeness-not-independently-provable",
    ],
    canExecute: false,
  };
}
