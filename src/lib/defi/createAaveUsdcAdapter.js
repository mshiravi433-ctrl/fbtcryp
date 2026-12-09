/** Fixed-market USDC Aave engine for the Ethereum and Optimism expansion.
 * Derived from the existing Base adapter. No arbitrary caller-supplied pool
 * address or discovery address is ever used by the registered adapters.
 * Each instance owns its verification cache and reuses the established decoder.
 */
import { ERC20_ABI } from '../chains';
import { NATIVE_GAS_FLOOR } from '../swap';
import { decodeRevertReason } from '../preSignSimulation';
import { assertProviderChain, assertSuccessfulReceipt, parseReceiptLogs, ExecutionGuardError, sameAddress } from './executionGuards';
import { verifyRoutedDeposit } from './splitRouter.js';
import { decodeReserveData, decodeReserveConfiguration, AaveAdapterError, explainRevert } from './aaveV3Base';
const loadEthers = () => import('ethers');
const isAddr = v => typeof v === 'string' && /^0x[a-fA-F0-9]{40}$/.test(v);
const ZERO_ADDRESS = '0x' + '0'.repeat(40);
const RAY = 10n ** 27n;
const POOL_ADDRESSES_PROVIDER_ABI = [
  'function getPool() view returns (address)',
  'function getPriceOracle() view returns (address)'
];

const POOL_ABI = [
  // The two write actions. These signatures are stable across Aave v3.
  'function supply(address asset, uint256 amount, address onBehalfOf, uint16 referralCode)',
  'function withdraw(address asset, uint256 amount, address to) returns (uint256)',
  // Reserve bitmap: LTV / liq threshold / decimals / active / frozen / paused /
  // supply cap. The layout below is pinned to ReserveConfiguration.sol.
  'function getConfiguration(address asset) view returns (uint256)',
  // Single-value getters used for the position and health factor.
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)'
];

const ATOKEN_ABI = [
  'function balanceOf(address) view returns (uint256)',
  'function totalSupply() view returns (uint256)',
  // Independent, layout-free confirmation of the aToken↔underlying↔pool link.
  'function UNDERLYING_ASSET_ADDRESS() view returns (address)',
  'function POOL() view returns (address)'
];

const ORACLE_ABI = ['function getAssetPrice(address asset) view returns (uint256)'];

/* Events are part of the post-transaction proof, not UI decoration. */
const AAVE_EVENT_ABI = [
  // IPool declares `user` in data and `referralCode` in topics. Indexed
  // modifiers do not alter topic0, so the inverse layout can appear to parse
  // while silently shifting onBehalfOf/amount into the wrong ABI fields.
  'event Supply(address indexed reserve, address user, address indexed onBehalfOf, uint256 amount, uint16 indexed referralCode)',
  'event Withdraw(address indexed reserve, address indexed user, address indexed to, uint256 amount)',
  'event Approval(address indexed owner, address indexed spender, uint256 value)',
  'event Transfer(address indexed from, address indexed to, uint256 value)'
];


export function createAaveUsdcAdapter(market) {
async function contracts(provider) {
  const { Contract } = await loadEthers();
  return {
    Contract,
    provider,
    addressesProvider: new Contract(market.addressesProvider, POOL_ADDRESSES_PROVIDER_ABI, provider),
    pool: new Contract(market.pool, POOL_ABI, provider),
    aUsdc: new Contract(market.aUsdc, [...ATOKEN_ABI, ...ERC20_ABI], provider),
    usdc: new Contract(market.usdc, ERC20_ABI, provider)
  };
}

/** Raw eth_call for getReserveData, so the struct shape stays ours to validate. */
async function readReserveData(provider) {
  const { Interface } = await loadEthers();
  const iface = new Interface(['function getReserveData(address asset) view returns (uint256[15])']);
  const data = iface.encodeFunctionData('getReserveData', [market.usdc]);
  const out = await provider.call({ to: market.pool, data });
  return decodeReserveData(out, { expectedDecimals: market.usdcDecimals });
}

/* -------------------------------------------------------------------------- */
/* 1. Deployment verification                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Per-session verification cache, keyed by the PROVIDER OBJECT (WeakMap), so a
 * new RPC — which in this app always means a new provider instance from
 * WalletContext.getReadProvider — invalidates it automatically. Nothing is
 * cached on failure: a failed verification must be retried, not remembered.
 */
const verifiedByProvider = new WeakMap();

/**
 * Prove we are talking to the Aave deployment we pinned, and nothing else.
 *
 * Two independent checks, both required:
 *   1. `PoolAddressesProvider.getPool()` === pinned Pool. This is the check
 *      Aave's own docs recommend ("Whenever the Pool contract is needed, we
 *      recommended you fetch the correct address from this
 *      PoolAddressesProvider").
 *   2. the USDC reserve's aToken === pinned aToken, read from
 *      `Pool.getReserveData(USDC)`.
 *
 * Check 2 depends on the ReserveData struct layout, which Aave has changed
 * between releases (see decodeReserveData). If no declared layout validates,
 * we fall back to the aToken asking about itself — `aToken.POOL()` and
 * `aToken.UNDERLYING_ASSET_ADDRESS()` — which are single-value getters with
 * no struct involved. The evidence object reports WHICH path passed, so a
 * reviewer can see that the primary check did not run.
 *
 * Resolves with an evidence object; throws AaveAdapterError on any mismatch.
 */
async function verifyDeployment(provider, { force = false } = {}) {
  if (!provider) throw new AaveAdapterError('AAVE_NO_PROVIDER');
  try {
    await assertProviderChain(provider, market.chainId);
  } catch (err) {
    if (err?.code === 'EXECUTION_WRONG_CHAIN') {
      throw new AaveAdapterError('AAVE_WRONG_CHAIN', err.detail);
    }
    if (err instanceof ExecutionGuardError) {
      throw new AaveAdapterError('AAVE_NETWORK_UNREADABLE', err.detail);
    }
    throw err;
  }
  if (!force && verifiedByProvider.has(provider)) return verifiedByProvider.get(provider);

  const promise = (async () => {
    const c = await contracts(provider);

    // 1. The registry must point at the Pool we pinned.
    let livePool;
    try {
      livePool = await c.addressesProvider.getPool();
    } catch (err) {
      throw new AaveAdapterError('AAVE_ADDRESSES_PROVIDER_UNREADABLE', { reason: decodeRevertReason(err) });
    }
    if (String(livePool).toLowerCase() !== market.pool.toLowerCase()) {
      throw new AaveAdapterError('AAVE_POOL_MISMATCH', { expected: market.pool, found: livePool });
    }

    // 2a. Primary: the Pool's own USDC reserve data names the aToken.
    let verifiedVia = 'pool.getReserveData';
    let reserve;
    try {
      reserve = await readReserveData(provider);
      if (String(reserve.aTokenAddress).toLowerCase() !== market.aUsdc.toLowerCase()) {
        throw new AaveAdapterError('AAVE_ATOKEN_MISMATCH', {
          expected: market.aUsdc,
          found: reserve.aTokenAddress
        });
      }
    } catch (err) {
      if (err instanceof AaveAdapterError && err.code === 'AAVE_ATOKEN_MISMATCH') throw err;
      // 2b. Fallback: the aToken describes itself. Layout-free.
      let selfPool;
      let selfUnderlying;
      try {
        [selfPool, selfUnderlying] = await Promise.all([
          c.aUsdc.POOL(),
          c.aUsdc.UNDERLYING_ASSET_ADDRESS()
        ]);
      } catch (inner) {
        throw new AaveAdapterError('AAVE_DEPLOYMENT_UNVERIFIABLE', {
          reason: decodeRevertReason(inner) ?? decodeRevertReason(err)
        });
      }
      if (
        String(selfPool).toLowerCase() !== market.pool.toLowerCase() ||
        String(selfUnderlying).toLowerCase() !== market.usdc.toLowerCase()
      ) {
        throw new AaveAdapterError('AAVE_ATOKEN_MISMATCH', {
          expected: market.aUsdc,
          found: `${String(selfPool)}/${String(selfUnderlying)}`
        });
      }
      verifiedVia = 'atoken.self-report';
      reserve = null;
    }

    // The RPC network must still be the pinned market's chain.
    let chainId = null;
    try {
      const net = await provider.getNetwork();
      chainId = Number(net?.chainId ?? net?.id ?? 0) || null;
    } catch {
      chainId = null;
    }
    if (chainId != null && chainId !== market.chainId) {
      throw new AaveAdapterError('AAVE_WRONG_CHAIN', { expected: market.chainId, found: chainId });
    }

    return Object.freeze({
      schema: `fbt.${market.id}.verification.v1`,
      ok: true,
      pool: market.pool,
      addressesProvider: market.addressesProvider,
      aUsdc: market.aUsdc,
      usdc: market.usdc,
      verifiedVia,
      reserveDataShape: reserve?.shape ?? null,
      chainId,
      verifiedAt: Date.now()
    });
  })();

  // Cache only a SUCCESSFUL verification.
  const settled = await promise;
  verifiedByProvider.set(provider, settled);
  return settled;
}

/* -------------------------------------------------------------------------- */
/* 2. Reserve status                                                           */
/* -------------------------------------------------------------------------- */

/** Ray rate → percent, rounded to 4 dp. Aave's `currentLiquidityRate` IS the
 *  supply APY expressed in ray (DataTypes.sol: "the current supply rate.
 *  Expressed in ray"), which is the figure Aave's own UI labels "Deposit APY". */
function rayToApyPct(rateRay) {
  const r = typeof rateRay === 'bigint' ? rateRay : BigInt(String(rateRay ?? 0));
  return Number((r * 1000000n) / RAY) / 10000;
}

const toUsdcWei = (amountUsdc) => {
  const s = String(amountUsdc ?? '').trim();
  if (!/^(?:\d+|\d*\.\d{1,6})$/.test(s)) throw new AaveAdapterError('AAVE_BAD_AMOUNT', { amountUsdc });
  return toUnits(s, market.usdcDecimals);
};

/** parseUnits without a hard ethers dependency at import time. */
function toUnits(value, decimals) {
  const [whole = '0', fracRaw = ''] = String(value).split('.');
  const frac = (fracRaw + '0'.repeat(decimals)).slice(0, decimals);
  const w = whole.replace(/^0+(?=\d)/, '') || '0';
  return BigInt(w + frac);
}

/** Format a 6-dp integer as a plain decimal string (no exponent, no rounding). */
function fromUsdcWei(wei, decimals = market.usdcDecimals) {
  const v = typeof wei === 'bigint' ? wei : BigInt(String(wei));
  const neg = v < 0n;
  const abs = (neg ? -v : v).toString().padStart(decimals + 1, '0');
  const out = `${abs.slice(0, abs.length - decimals)}.${abs.slice(abs.length - decimals)}`;
  return (neg ? '-' : '') + out;
}

/**
 * Live reserve state, used to refuse a supply the protocol would reject.
 * `supplyCapUsdc`/`currentSuppliedUsdc` are 6-dp integers; a cap of 0n means
 * Aave has set NO supply cap for the reserve (per ReserveConfiguration.sol).
 */
async function getReserveStatus(provider) {
  const deployment = await verifyDeployment(provider);
  const c = await contracts(provider);

  /* Throws AAVE_RESERVE_DATA_UNDECODABLE if no declared struct layout
     validates — fail closed rather than guess at a rate or a cap. */
  const reserve = await readReserveData(provider);
  const cfg = reserve.configuration;

  let totalSupply = null;
  try {
    totalSupply = await c.aUsdc.totalSupply();
  } catch {
    totalSupply = null; // honest null beats a fabricated 0
  }

  return {
    active: cfg.active,
    frozen: cfg.frozen,
    paused: cfg.paused,
    /** 6-dp bigint, or null when Aave has set no supply cap. */
    supplyCapUsdc: cfg.supplyCapWhole === 0n
      ? null
      : cfg.supplyCapWhole * 10n ** BigInt(market.usdcDecimals),
    currentSuppliedUsdc: totalSupply,
    supplyApyPct: rayToApyPct(reserve.currentLiquidityRate),
    ltvBps: cfg.ltvBps,
    liquidationThresholdBps: cfg.liquidationThresholdBps,
    decimals: cfg.decimals,
    lastUpdateTimestamp: reserve.lastUpdateTimestamp,
    reserveDataShape: reserve.shape,
    verifiedVia: deployment.verifiedVia,
    readAt: Date.now()
  };
}

/* -------------------------------------------------------------------------- */
/* 3. Position                                                                 */
/* -------------------------------------------------------------------------- */

/** USD price of the asset with 8 decimals, per Aave's oracle. null if unknown. */
async function assetPriceUsd8(c) {
  try {
    const oracle = await c.addressesProvider.getPriceOracle();
    if (!isAddr(oracle) || oracle.toLowerCase() === ZERO_ADDRESS) return null;
    const { Contract } = await loadEthers();
    const price = await new Contract(oracle, ORACLE_ABI, c.provider).getAssetPrice(market.usdc);
    return typeof price === 'bigint' ? price : BigInt(String(price));
  } catch {
    return null;
  }
}

/**
 * The connected wallet's Aave USDC position.
 *
 * `accruedSinceUsdc` is explicitly best-effort: it is derived from the LOCAL
 * supply/withdraw records (see aaveV3History.js), not from the chain, because
 * the liquidity index at the moment of each past supply is not stored. When
 * the local records cannot account for the position — a position opened on
 * another device, or records cleared — it returns null and the UI renders "—".
 * It is never estimated from the APY.
 */
async function getPosition(provider, owner, { history = null } = {}) {
  if (!isAddr(owner)) throw new AaveAdapterError('AAVE_BAD_OWNER', { owner });
  await verifyDeployment(provider);
  const c = await contracts(provider);

  const [aTokenBalance, accountData, priceUsd8] = await Promise.all([
    c.aUsdc.balanceOf(owner),
    c.pool.getUserAccountData(owner).catch(() => null),
    assetPriceUsd8(c)
  ]);

  const suppliedUsdc = typeof aTokenBalance === 'bigint' ? aTokenBalance : BigInt(String(aTokenBalance ?? 0));
  const totalDebtBase = accountData ? BigInt(String(accountData.totalDebtBase)) : 0n;
  const rawHealthFactor = accountData ? BigInt(String(accountData.healthFactor)) : null;

  /* Aave reports healthFactor as type(uint256).max when the user has no debt.
     Per spec, and honestly: no debt means no health factor to show. */
  const hasDebt = accountData != null && totalDebtBase > 0n;
  const healthFactor = hasDebt && rawHealthFactor != null && rawHealthFactor < 2n ** 128n
    ? Number(rawHealthFactor * 100n / RAY) / 100
    : null;

  return {
    suppliedUsdc,
    suppliedUsd: priceUsd8 == null ? null : Number(suppliedUsdc * priceUsd8) / 1e6 / 1e8,
    aTokenBalance: suppliedUsdc,
    healthFactor,
    hasDebt,
    accruedSinceUsdc: accruedSince(history, owner, suppliedUsdc),
    readAt: Date.now()
  };
}

/**
 * supplied − net principal from local records. Returns null (not 0) whenever
 * the records cannot fully account for the position.
 */
function accruedSince(history, owner, suppliedUsdc) {
  const rows = Array.isArray(history) ? history : [];
  if (rows.length === 0) return null;
  const mine = rows.filter(
    (r) => r?.status === 'confirmed' && String(r?.owner ?? '').toLowerCase() === String(owner).toLowerCase()
  );
  if (mine.length === 0) return null;
  let principal = 0n;
  for (const r of mine) {
    const amt = BigInt(String(r.amountUsdcWei ?? 0));
    if (r.action === 'supply') principal += amt;
    else if (r.action === 'withdraw') principal -= amt;
  }
  if (principal <= 0n) return null;
  // If the chain shows less than our records claim, the records are wrong —
  // report nothing rather than a negative "accrual".
  if (suppliedUsdc < principal) return null;
  return suppliedUsdc - principal;
}

/* -------------------------------------------------------------------------- */
/* 4. Supply plan                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Ordered unsigned steps for a supply, plus the checks that produced them.
 *
 * Steps are `{ kind, to, data, value: 0n, description }` and are meant to be
 * handed to lib/preSignSimulation.js one at a time. This function NEVER signs
 * and NEVER returns a step whose checks failed — a failed check yields
 * `{ steps: [], checks }` so the caller cannot accidentally sign a plan that
 * was refused.
 */
async function buildSupplyPlan({ provider, owner, amountUsdc, history = null, nativeBalance = null }) {
  if (!isAddr(owner)) throw new AaveAdapterError('AAVE_BAD_OWNER', { owner });
  const deployment = await verifyDeployment(provider);
  const c = await contracts(provider);
  const { Interface } = await loadEthers();

  const checks = {
    schema: `fbt.${market.id}.supply-checks.v1`,
    deploymentVerified: Boolean(deployment?.ok),
    reserveActive: null,
    reserveNotPaused: null,
    reserveNotFrozen: null,
    supplyCapHeadroomOk: null,
    balanceSufficient: null,
    nativeGasFloorOk: null,
    blocked: [],
    amountUsdc: null,
    amountWei: null,
    balanceUsdc: null,
    allowanceWei: null,
    needsApproval: null,
    supplyCapUsdc: null
  };
  const block = (code) => { if (!checks.blocked.includes(code)) checks.blocked.push(code); };

  /* ── amount ─────────────────────────────────────────────────────────────── */
  let amountWei;
  try {
    amountWei = toUsdcWei(amountUsdc);
  } catch {
    amountWei = 0n;
  }
  checks.amountWei = amountWei;
  if (amountWei <= 0n) {
    block('AAVE_INVALID_AMOUNT');
    return { steps: [], checks };
  }
  checks.amountUsdc = Number(amountWei) / 10 ** market.usdcDecimals;

  /* ── reserve state: active / paused / frozen / supply cap headroom ──────── */
  try {
    const status = await getReserveStatus(provider);
    checks.reserveActive = status.active;
    checks.reserveNotPaused = !status.paused;
    checks.reserveNotFrozen = !status.frozen;
    checks.supplyCapUsdc = status.supplyCapUsdc;
    if (!status.active) block('AAVE_RESERVE_INACTIVE');
    if (status.paused) block('AAVE_RESERVE_PAUSED');
    if (status.frozen) block('AAVE_RESERVE_FROZEN');
    if (status.supplyCapUsdc != null) {
      const supplied = status.currentSuppliedUsdc;
      if (supplied == null) {
        checks.supplyCapHeadroomOk = null;
        block('AAVE_SUPPLY_CAP_UNKNOWN');
      } else {
        checks.supplyCapHeadroomOk = supplied + amountWei <= status.supplyCapUsdc;
        if (!checks.supplyCapHeadroomOk) block('AAVE_SUPPLY_CAP_EXCEEDED');
      }
    } else {
      // No cap configured by Aave for this reserve: headroom is not a limit.
      checks.supplyCapHeadroomOk = true;
    }
  } catch {
    checks.reserveActive = null;
    checks.reserveNotPaused = null;
    checks.reserveNotFrozen = null;
    checks.supplyCapHeadroomOk = null;
    block('AAVE_RESERVE_UNREADABLE');
  }

  /* ── wallet balance ─────────────────────────────────────────────────────── */
  try {
    const bal = BigInt(String(await c.usdc.balanceOf(owner) ?? 0n));
    checks.balanceSufficient = bal >= amountWei;
    checks.balanceUsdc = bal;
    if (!checks.balanceSufficient) block('AAVE_INSUFFICIENT_BALANCE');
  } catch {
    checks.balanceSufficient = null;
    block('AAVE_BALANCE_UNREADABLE');
  }

  /* ── native gas floor (reused from the swap engine) ─────────────────────── */
  const floor = NATIVE_GAS_FLOOR[market.chainId];
  if (floor == null) {
    checks.nativeGasFloorOk = null;
    block('AAVE_GAS_FLOOR_UNKNOWN');
  } else if (nativeBalance == null) {
    checks.nativeGasFloorOk = null;
    block('AAVE_NATIVE_BALANCE_UNKNOWN');
  } else {
    const { parseUnits } = await loadEthers();
    const floorWei = parseUnits(String(floor), 18);
    const native = typeof nativeBalance === 'bigint' ? nativeBalance : BigInt(String(nativeBalance));
    checks.nativeGasFloorOk = native >= floorWei;
    if (!checks.nativeGasFloorOk) block('AAVE_NATIVE_GAS_FLOOR');
  }

  if (checks.blocked.length > 0) return { steps: [], checks };

  /* ── allowance: approve EXACTLY amountWei, or skip if already sufficient ── */
  const allowance = await c.usdc.allowance(owner, market.pool);
  checks.allowanceWei = typeof allowance === 'bigint' ? allowance : BigInt(String(allowance));
  checks.needsApproval = checks.allowanceWei < amountWei;

  const steps = [];
  const erc20 = new Interface(ERC20_ABI);
  const pool = new Interface(POOL_ABI);

  if (checks.needsApproval) {
    steps.push({
      kind: 'approve',
      to: market.usdc,
      data: erc20.encodeFunctionData('approve', [market.pool, amountWei]),
      value: 0n,
      description: { key: 'farm.aave.step.approve', amount: fromUsdcWei(amountWei) }
    });
  }

  steps.push({
    kind: 'supply',
    to: market.pool,
    // onBehalfOf is the connected owner — there is no other possible value.
    data: pool.encodeFunctionData('supply', [
      market.usdc,
      amountWei,
      owner,
      market.referralCode
    ]),
    value: 0n,
    description: { key: 'farm.aave.step.supply', amount: fromUsdcWei(amountWei) }
  });

  return { steps, checks };
}

/* -------------------------------------------------------------------------- */
/* 5. Withdraw plan                                                            */
/* -------------------------------------------------------------------------- */

/**
 * A single-step withdraw. `amountUsdc` may be `'max'`, which Aave expresses as
 * MaxUint256 — the Pool then withdraws the caller's whole aToken balance.
 *
 * Deliberately NOT gated by the supply caps or the allowlist: a user who
 * supplied while the flag was on must always be able to get out. Gating exits
 * is how a safety feature becomes a trap.
 */
async function buildWithdrawPlan({ provider, owner, amountUsdc }) {
  if (!isAddr(owner)) throw new AaveAdapterError('AAVE_BAD_OWNER', { owner });
  await verifyDeployment(provider);
  const { Interface, MaxUint256 } = await loadEthers();

  const isMax = String(amountUsdc).toLowerCase() === 'max';
  let amountWei;
  if (isMax) {
    amountWei = MaxUint256;
  } else {
    amountWei = toUsdcWei(amountUsdc);
    if (amountWei <= 0n) throw new AaveAdapterError('AAVE_INVALID_AMOUNT', { amountUsdc });
  }

  const pool = new Interface(POOL_ABI);
  const step = {
    kind: 'withdraw',
    to: market.pool,
    data: pool.encodeFunctionData('withdraw', [market.usdc, amountWei, owner]),
    value: 0n,
    description: { key: isMax ? 'farm.aave.step.withdrawMax' : 'farm.aave.step.withdraw', amount: isMax ? null : fromUsdcWei(amountWei) }
  };

  return {
    steps: [step],
    checks: {
      schema: `fbt.${market.id}.withdraw-checks.v1`,
      deploymentVerified: true,
      isMax,
      amountWei,
      amountUsdc: isMax ? null : Number(amountWei) / 10 ** market.usdcDecimals,
      blocked: []
    }
  };
}

/**
 * Revoke: `approve(pool, 0)`. Used by the partial-state sheet when an approve
 * confirmed but the supply did not, so the standing allowance is never left
 * sitting on the Pool.
 */
async function buildRevokePlan({ provider, owner, spender = null } = {}) {
  if (!isAddr(owner)) throw new AaveAdapterError('AAVE_BAD_OWNER', { owner });
  await verifyDeployment(provider);
  const { Interface } = await loadEthers();
  const erc20 = new Interface(ERC20_ABI);
  return {
    steps: [{
      kind: 'approve',
      to: market.usdc,
      data: erc20.encodeFunctionData('approve', [spender ?? market.pool, 0n]),
      value: 0n,
      description: { key: 'farm.aave.step.revoke' }
    }],
    checks: { schema: `fbt.${market.id}.revoke-checks.v1`, blocked: [] }
  };
}

/**
 * Verify a mined Aave receipt and the resulting aToken position. A successful
 * JSON-RPC receipt alone is insufficient: the expected protocol event and the
 * user's post-state must both agree with the signed action.
 */
async function verifyAaveReceipt({
  provider, receipt, owner, action, amountWei, beforePositionWei = null, splitRouter = null,
  expectedSpender = null
} = {}) {
  assertSuccessfulReceipt(receipt);
  if (!isAddr(owner)) throw new AaveAdapterError('AAVE_BAD_OWNER', { owner });
  const { Interface } = await loadEthers();
  const iface = new Interface(AAVE_EVENT_ABI);
  const amount = amountWei == null ? null : BigInt(String(amountWei));
  const events = action === 'approve' || action === 'revoke'
    ? parseReceiptLogs(receipt, iface, market.usdc, 'Approval')
    : parseReceiptLogs(receipt, iface, market.pool, action === 'supply' ? 'Supply' : 'Withdraw');

  if (events.length === 0) {
    throw new AaveAdapterError('AAVE_EXPECTED_EVENT_MISSING', { action, hash: receipt.hash ?? null });
  }
  const args = events[0].parsed.args;
  if (action === 'approve' || action === 'revoke') {
    if (!sameAddress(String(args.owner), owner)
      || !sameAddress(
        String(args.spender),
        expectedSpender ?? (splitRouter ? splitRouter.address : market.pool)
      )) {
      throw new AaveAdapterError('AAVE_APPROVAL_EVENT_MISMATCH', { action });
    }
    if (action === 'approve' && amount != null && BigInt(String(args.value)) !== amount) {
      throw new AaveAdapterError('AAVE_APPROVAL_AMOUNT_MISMATCH', { expected: amount, found: args.value });
    }
    if (action === 'revoke' && BigInt(String(args.value)) !== 0n) {
      throw new AaveAdapterError('AAVE_REVOKE_AMOUNT_MISMATCH');
    }
    return Object.freeze({ ok: true, action, event: action === 'approve' ? 'Approval' : 'Approval', position: null });
  }

  if (splitRouter && action === 'supply') {
    /*
     * Routed through the split router. TWO proofs, not one:
     *   · the router's Routed event pins the split — user, the one pool this
     *     deployment routes to, gross amount, quoted fee, net amount;
     *   · the pool's own Supply event must still credit the OWNER with the
     *     NET amount — the router is never the beneficiary.
     * A receipt that satisfies neither shape is not accepted.
     */
    const { routed } = await verifyRoutedDeposit({
      receipt,
      routerAddress: splitRouter.address,
      owner,
      target: market.pool,
      asset: market.usdc,
      amountIn: amount,
      feeTaken: splitRouter.feeAmount,
      netAmount: splitRouter.netAmount
    });
    const supplies = parseReceiptLogs(receipt, iface, market.pool, 'Supply');
    const credited = supplies.some(({ parsed }) =>
      sameAddress(String(parsed.args.onBehalfOf), owner)
      && BigInt(String(parsed.args.amount)) === routed.netAmount);
    if (!credited) {
      throw new AaveAdapterError('AAVE_PROTOCOL_EVENT_MISMATCH', {
        action, eventAmount: routed.netAmount, expected: routed.netAmount,
        reason: 'ROUTED_SUPPLY_NOT_CREDITED_TO_OWNER'
      });
    }
    const after = await getPosition(provider, owner);
    const before = beforePositionWei == null ? null : BigInt(String(beforePositionWei));
    if (before != null && !(after.aTokenBalance > before)) {
      throw new AaveAdapterError('AAVE_POSITION_UNCHANGED', { action, before, after: after.aTokenBalance });
    }
    return Object.freeze({ ok: true, action, event: 'Supply', position: after, routed });
  }

  const eventAmount = BigInt(String(args.amount));
  const eventOwner = action === 'supply' ? args.onBehalfOf : args.to;
  if (!sameAddress(String(eventOwner), owner) || (amount !== ((1n << 256n) - 1n) && amount != null && eventAmount !== amount)) {
    throw new AaveAdapterError('AAVE_PROTOCOL_EVENT_MISMATCH', { action, eventAmount, expected: amount });
  }
  const after = await getPosition(provider, owner);
  const before = beforePositionWei == null ? null : BigInt(String(beforePositionWei));
  if (before != null) {
    // aToken balance units are scaled by Aave's liquidity index and can round
    // one or more base units below the Supply event amount. The protocol event
    // proves the exact input; post-state independently proves direction.
    const changed = action === 'supply' ? after.aTokenBalance > before : after.aTokenBalance < before;
    if (!changed) throw new AaveAdapterError('AAVE_POSITION_UNCHANGED', { action, before, after: after.aTokenBalance });
  }
  return Object.freeze({ ok: true, action, event: action === 'supply' ? 'Supply' : 'Withdraw', position: after });
}

return Object.freeze({ config: market, verifyDeployment, getReserveStatus, getPosition,
  buildSupplyPlan, buildWithdrawPlan, buildRevokePlan, verifyAaveReceipt,
  fromUsdcWei, rayToApyPct, explainRevert });
}
