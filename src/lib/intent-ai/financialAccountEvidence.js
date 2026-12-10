/* Pure account-evidence adapters. Data is never promoted from a market list,
 * unscoped store, or success-looking HTTP envelope to personal account truth. */
import { finite, assetKey } from "./financialReview.js";
export const ACCOUNT_EVIDENCE_SCHEMA = "fbt.financial-account-evidence.v1";
export const evidenceTime = (v) =>
  typeof v === "string" && !/^\d+$/.test(v)
    ? Number.isFinite(Date.parse(v))
      ? Date.parse(v)
      : null
    : finite(v);
const current = (at, now, maxAge = 300000) =>
  at != null && at <= now + 60000 && now - at <= maxAge;
const evm = (s) => /^0x[a-fA-F0-9]{40}$/.test(String(s || ""));
export const sameAccount = (a, b) =>
  Boolean(a && b) &&
  (evm(a) && evm(b) ? a.toLowerCase() === b.toLowerCase() : a === b);
const gap = (id, reason, readAt = null) => ({
  id,
  status: "unavailable",
  reason,
  readAt,
  observedAt: null,
  rows: [],
  complete: false,
});
export function positionEvidence(
  envelope,
  { id, account, provider, now = Date.now() } = {},
) {
  if (!envelope || envelope.ok !== true)
    return gap(id, envelope?.error?.code || "ACCOUNT_READ_FAILED", now);
  const data = envelope.data,
    meta = envelope.meta || {},
    at = evidenceTime(meta.observedAt ?? meta.generatedAt);
  if (!sameAccount(data?.wallet, account) || data?.provider !== provider)
    return gap(id, "ACCOUNT_OR_PROVIDER_MISMATCH", now);
  if (
    meta.schema !== "fbt.futures-positions.v1" ||
    meta.dataStatus !== "live" ||
    meta.stale === true ||
    !current(at, now) ||
    !Array.isArray(data.positions)
  )
    return gap(id, "STALE_OR_INVALID_POSITION_READ", now);
  const rows = [];
  let invalid = data.positions.length > 60 ? 1 : 0;
  for (const raw of data.positions.slice(0, 60)) {
    const positionId = raw.positionId ?? raw.id;
    const side = String(raw.side || "").toLowerCase(),
      notional = finite(raw.notionalUsd),
      collateral = finite(raw.collateralUsd),
      mark = finite(raw.markPrice),
      entry = finite(raw.entryPrice),
      leverage = finite(raw.leverage);
    if (positionId == null || !["long", "short"].includes(side)) {
      invalid++;
      continue;
    }
    if (!(notional > 0) || collateral == null || collateral < 0) invalid++;
    const liquidation = finite(
      raw.liquidationPrice ?? raw.health?.liquidationPrice,
    );
    const distance = finite(
      raw.liquidationDistancePct ?? raw.health?.liquidationDistancePct,
    );
    rows.push({
      id: `${provider}:${positionId}`,
      positionId: String(positionId),
      provider,
      symbol: String(raw.symbol || raw.market || "Unknown"),
      side,
      notionalUsd: notional > 0 ? notional : null,
      collateralUsd: collateral != null && collateral >= 0 ? collateral : null,
      entryPrice: entry > 0 ? entry : null,
      markPrice: mark > 0 ? mark : null,
      leverage: leverage > 0 ? leverage : null,
      liquidationPrice: liquidation > 0 ? liquidation : null,
      liquidationDistancePct:
        distance != null && distance >= 0 ? distance : null,
      pnlUsd: finite(raw.grossPnlUsd ?? raw.unrealizedPnlUsd),
      fundingUsd: finite(raw.fundingUsd),
      stopLoss: finite(raw.stopLoss),
      takeProfit: finite(raw.takeProfit),
      observedAt: at,
    });
  }
  const ids = new Set(rows.map((p) => p.id));
  if (ids.size !== rows.length) invalid++;
  return {
    id,
    status: invalid ? "partial" : "observed",
    reason: invalid ? "INVALID_OR_DUPLICATE_POSITION_ROWS" : null,
    readAt: now,
    observedAt: at,
    rows: [...new Map(rows.map((p) => [p.id, p])).values()],
    complete: invalid === 0,
    account,
    provider,
    scope: "specified-venue-account-only",
  };
}
export function lendingEvidence(
  envelope,
  { id, account, chainId, now = Date.now() } = {},
) {
  if (envelope?.ok !== true)
    return gap(id, envelope?.reason || "LENDING_READ_FAILED", now);
  if (
    !sameAccount(envelope.wallet, account) ||
    Number(envelope.chainId) !== Number(chainId)
  )
    return gap(id, "ACCOUNT_OR_CHAIN_MISMATCH", now);
  const at = evidenceTime(envelope.observedAt),
    a = envelope.account || {};
  const debt = finite(a.totalDebtUsd),
    collateral = finite(a.totalCollateralUsd),
    hf = finite(a.healthFactor);
  if (
    !current(at, now) ||
    envelope.dataStatus !== "live" ||
    debt == null ||
    debt < 0 ||
    collateral == null ||
    collateral < 0
  )
    return gap(id, "INCOMPLETE_LENDING_ACCOUNT", now);
  return {
    id,
    status: "observed",
    readAt: now,
    observedAt: at,
    complete: true,
    rows: [],
    account,
    chainId: Number(chainId),
    riskInput: {
      status: "read",
      healthFactor: hf,
      totalDebtUsd: debt,
      totalCollateralUsd: collateral,
      ltvPct: finite(a.ltvPct),
      liquidationThresholdPct: finite(a.liquidationThresholdPct),
      source: "lending-bff",
    },
    scope: "specified-chain-aave-account-only",
  };
}
export function contractEvidence(raw, { row, now = Date.now() } = {}) {
  const id = `contract:${assetKey(row)}`;
  const at = evidenceTime(raw?.observedAt),
    v = raw?.verdict;
  if (
    !sameAccount(raw?.address, row.address) ||
    Number(raw?.chainId) !== Number(row.chainId) ||
    !current(at, now) ||
    raw?.stale === true ||
    v?.unknown !== false ||
    finite(v.score) == null ||
    v.score < 0 ||
    v.score > 100
  )
    return gap(id, "CONTRACT_SCAN_UNAVAILABLE", now);
  return {
    id,
    status: "observed",
    readAt: now,
    observedAt: at,
    complete: true,
    rows: [],
    key: `${row.chainId}:${row.address.toLowerCase()}`,
    verdict: {
      score: Number(v.score),
      unknown: false,
      level: v.level,
      flags: Array.isArray(v.flags) ? v.flags.slice(0, 20) : [],
    },
    scope: "token-contract-scan-not-wallet-approval-audit",
  };
}
export function deviceCollectionEvidence(
  raw,
  { id, field, now = Date.now() } = {},
) {
  if (raw?.ok !== true)
    return gap(id, raw?.code || raw?.error || "DEVICE_READ_FAILED", now);
  const collection = raw[field] ?? raw.data?.[field];
  if (!Array.isArray(collection))
    return gap(id, "INVALID_COLLECTION_SHAPE", now);
  return {
    id,
    status: "observed",
    readAt: now,
    observedAt: evidenceTime(raw.observedAt) ?? now,
    complete: collection.length <= 50,
    rows: collection.slice(0, 50),
    scope: "current-device-not-wallet-ownership",
  };
}
/** Observed allowances only. Partial scans are never a clean-wallet certificate. */
export function approvalEvidence(
  raw,
  { account, chainId, now = Date.now() } = {},
) {
  const id = `approvals:${chainId}`,
    data = raw?.data,
    meta = raw?.meta;
  const at = evidenceTime(meta?.cachedAt ?? raw?.cachedAt);
  if (
    !sameAccount(data?.wallet, account) ||
    Number(data?.chainId) !== Number(chainId)
  )
    return gap(id, "ACCOUNT_OR_CHAIN_MISMATCH", now);
  if (
    !current(at, now, 180000) ||
    !["FRESH", "FRESH_CACHED"].includes(meta?.freshness) ||
    meta?.source !== "mixed:goplus+rpc" ||
    !["live", "partial"].includes(raw?.dataStatus) ||
    !["known-spenders", "indexed-feed"].includes(data.coverage) ||
    !Array.isArray(data.approvals)
  )
    return gap(id, "APPROVAL_EVIDENCE_UNAVAILABLE", now);
  const rows = [],
    seen = new Set();
  let invalid = data.approvals.length > 100;
  for (const token of data.approvals.slice(0, 100)) {
    if (!evm(token?.token) || !Array.isArray(token.approvals)) {
      invalid = true;
      continue;
    }
    for (const a of token.approvals.slice(0, 50)) {
      const key = `${token.token.toLowerCase()}:${String(a?.spender).toLowerCase()}`;
      const amount = String(a?.allowanceRaw ?? "");
      if (!evm(a?.spender) || !/^\d{1,78}$/.test(amount) || seen.has(key)) {
        invalid = true;
        continue;
      }
      if (BigInt(amount) > 2n ** 256n - 1n) {
        invalid = true;
        continue;
      }
      seen.add(key);
      if (rows.length >= 100) {
        invalid = true;
        break;
      }
      rows.push({
        id: key,
        chainId: Number(chainId),
        token: token.token,
        symbol: String(token.symbol || "").slice(0, 32),
        spender: a.spender,
        allowanceRaw: amount,
        unlimited: a.unlimited === true || BigInt(amount) >= 2n ** 255n,
        lastUsedAt: null,
        exposureUsd: null,
        observedAt: at,
      });
    }
    if (token.approvals.length > 50) invalid = true;
  }
  return {
    id,
    status: invalid || raw.dataStatus === "partial" ? "partial" : "observed",
    reason: "SCOPED_ALLOWANCES_NOT_COMPLETE_WALLET_AUDIT",
    readAt: now,
    observedAt: at,
    rows,
    complete: false,
    scope: "specified-chain-observed-allowances-only",
    coverage: data.coverage,
    canExecute: false,
  };
}
export function combineAccountEvidence(sources, { portfolio } = {}) {
  const venueSources = sources.filter((s) => s.id.startsWith("positions:"));
  const positions = venueSources.flatMap((s) => s.rows || []);
  // All requested venues must answer before 'no open leverage' can be stated.
  // Even then it refers to these requested venues, never every possible venue.
  const leverage =
    venueSources.length &&
    venueSources.every((s) => s.complete && s.status === "observed") &&
    (!positions.length ||
      portfolio?.totalValueUsd > 0 ||
      positions.every((p) => p.liquidationDistancePct != null))
      ? {
          status: "read",
          positions,
          bookUsd: portfolio?.totalValueUsd ?? null,
          liquidationModel:
            "provider-reported; missing distances remain unknown",
        }
      : { status: "partial", positions };
  const scans = Object.fromEntries(
    sources
      .filter((s) => s.id.startsWith("contract:") && s.status === "observed")
      .map((s) => [s.key, s.verdict]),
  );
  const lendingSources = sources.filter((s) => s.id.startsWith("lending:"));
  // Risk engine expects a single health factor. Use the worst measured one,
  // not an average that can hide an unhealthy loan. Missing chains stay gaps.
  const valid = lendingSources.filter(
    (s) => s.riskInput && s.status === "observed",
  );
  let lending = null;
  if (valid.length === lendingSources.length && valid.length) {
    const hfs = valid
      .map((s) => s.riskInput.healthFactor)
      .filter((v) => v != null);
    lending = {
      status: "read",
      totalDebtUsd: valid.reduce((s, v) => s + v.riskInput.totalDebtUsd, 0),
      totalCollateralUsd: valid.reduce(
        (s, v) => s + v.riskInput.totalCollateralUsd,
        0,
      ),
      healthFactor: hfs.length ? Math.min(...hfs) : null,
      source: "worst-measured-chain-health-factor",
    };
  }
  const approvals = sources.filter((s) => s.id.startsWith("approvals:"));
  const near = positions
    .filter((p) => p.liquidationDistancePct != null)
    .sort((a, b) => a.liquidationDistancePct - b.liquidationDistancePct)[0];
  return {
    schema: ACCOUNT_EVIDENCE_SCHEMA,
    sources,
    positions,
    walletPermissions:
      sources.find((s) => s.id === "permissions:attached-wallet") || null,
    lpPositions: sources
      .filter((s) => s.id.startsWith("lp:"))
      .flatMap((s) => s.rows || []),
    actionAccounting:
      sources.find((s) => s.id === "accounting:bounded-actions") || null,
    approvals,
    scans,
    lending,
    leverage,
    goals: sources.find((s) => s.id === "device-goals")?.rows || [],
    monitors: sources.find((s) => s.id === "device-monitors")?.rows || [],
    transactions:
      sources.find((s) => s.id === "device-local")?.transactions || [],
    lots: sources.find((s) => s.id === "device-local")?.lots || [],
    alerts: [
      ...sources
        .filter((s) => s.id.startsWith("lp:"))
        .flatMap((s) =>
          (s.rows || [])
            .filter((p) => !p.inRange)
            .map((p) => ({
              code: "LP_OUT_OF_RANGE",
              chainId: p.chainId,
              tokenId: p.tokenId,
            })),
        ),
      ...approvals.flatMap((s) =>
        (s.rows || [])
          .filter((a) => a.unlimited)
          .map((a) => ({
            code: "UNLIMITED_APPROVAL",
            chainId: a.chainId,
            token: a.token,
            spender: a.spender,
          })),
      ),
      ...(near && near.liquidationDistancePct <= 10
        ? [
            {
              code: "NEAR_LIQUIDATION",
              positionId: near.id,
              distancePct: near.liquidationDistancePct,
            },
          ]
        : []),
      ...valid
        .filter(
          (s) =>
            s.riskInput.totalDebtUsd > 0 &&
            s.riskInput.healthFactor != null &&
            s.riskInput.healthFactor < 1.3,
        )
        .map((s) => ({
          code: "LOW_HEALTH_FACTOR",
          chainId: s.chainId,
          healthFactor: s.riskInput.healthFactor,
        })),
    ],
    rewards: sources.find((s) => s.id === "device-rewards") || null,
    autonomy: sources.find((s) => s.id === "device-local")?.autonomy || null,
    coverage: {
      requested: sources.length,
      observed: sources.filter((s) => s.status === "observed").length,
      failed: sources.filter((s) => s.status !== "observed").length,
    },
    canExecute: false,
  };
}

/** Reconcile only explicit, identity/account-bound, complete confirmed ledgers.
 * Legacy symbol-only lots can be shown but never create a cost basis. */
export function reconcileVerifiedLots(
  portfolio,
  lots,
  { account, now = Date.now() } = {},
) {
  const rejected = [],
    rows = portfolio.rows.map((row) => ({ ...row }));
  for (const row of rows) {
    const entries = (lots || [])
      .filter((l) => sameAccount(l.account, account) && assetKey(l) === row.key)
      .sort((a, b) => a.at - b.at);
    if (!entries.length) continue;
    let qty = 0,
      cost = 0,
      realized = 0,
      ok = entries[0].historyStartsAtZero === true;
    const seen = new Set();
    for (const l of entries) {
      const q = finite(l.qty),
        price = finite(l.priceUsd),
        fee = finite(l.feeUsd),
        at = evidenceTime(l.at);
      if (
        !l.id ||
        seen.has(l.id) ||
        l.confirmed !== true ||
        l.valuationVerified !== true ||
        !/^0x[a-f0-9]{64}$/i.test(l.txHash || "") ||
        !current(at, now, 100 * 365 * 86400000) ||
        !(q > 0) ||
        price == null ||
        price < 0 ||
        fee == null ||
        fee < 0 ||
        !["buy", "sell"].includes(l.side)
      ) {
        ok = false;
        break;
      }
      seen.add(l.id);
      if (l.side === "buy") {
        qty += q;
        cost += q * price + fee;
      } else {
        if (q > qty + 1e-9) {
          ok = false;
          break;
        }
        const avg = qty > 0 ? cost / qty : 0;
        realized += q * (price - avg) - fee;
        qty -= q;
        cost = Math.max(0, cost - q * avg);
      }
    }
    if (
      !ok ||
      row.amount == null ||
      Math.abs(qty - row.amount) > Math.max(1e-9, row.amount * 1e-6)
    ) {
      rejected.push({
        key: row.key,
        reason: "LEDGER_INCOMPLETE_UNVERIFIED_OR_BALANCE_MISMATCH",
      });
      continue;
    }
    row.costUsd = cost;
    row.costBasisVerified = true;
    row.averageCostUsd = qty > 0 ? cost / qty : null;
    row.pnlUsd = row.valueUsd != null ? row.valueUsd - cost : null;
    row.pnlPct =
      cost > 0 && row.valueUsd != null ? (row.valueUsd / cost - 1) * 100 : null;
    row.ledgerRealizedPnlUsd = realized;
  }
  const priced = rows.filter((r) => r.valueUsd != null),
    known = priced.filter(
      (r) => r.costBasisVerified === true && r.pnlUsd != null,
    );
  const complete =
    portfolio.complete && priced.length > 0 && known.length === priced.length;
  return {
    ...portfolio,
    rows,
    costCoverage: priced.length ? known.length / priced.length : 0,
    pnlUsd: complete ? known.reduce((s, r) => s + r.pnlUsd, 0) : null,
    knownPnlUsd: known.length ? known.reduce((s, r) => s + r.pnlUsd, 0) : null,
    realizedPnlUsd:
      complete && known.every((r) => r.ledgerRealizedPnlUsd != null)
        ? known.reduce((s, r) => s + r.ledgerRealizedPnlUsd, 0)
        : null,
    ledger: {
      rejected,
      legacyUnscopedCount: (lots || []).filter((l) => !l.account || !l.address)
        .length,
      scope: "reconciled-recorded-ledger; not independently-audited-tax-record",
    },
  };
}

export function rewardEvidence(raw, { now = Date.now() } = {}) {
  const points = finite(raw?.data?.points);
  if (
    raw?.ok !== true ||
    raw.meta?.schema !== "fbt.rewards.v1" ||
    points == null ||
    points < 0
  )
    return {
      id: "device-rewards",
      status: "unavailable",
      reason: "REWARD_SUMMARY_UNAVAILABLE",
      rows: [],
      complete: false,
      readAt: now,
      observedAt: null,
      points: null,
      cashValueUsd: null,
      withdrawableValueUsd: null,
    };
  return {
    id: "device-rewards",
    status: "observed",
    rows: [],
    complete: true,
    readAt: now,
    observedAt: now,
    points,
    tokenLaunched: raw.data.fbt?.tokenLaunched === true,
    cashValueUsd: null,
    withdrawableValueUsd: null,
    scope: "device-loyalty-points-not-money",
    reason: "POINTS_NOT_WITHDRAWABLE_MONEY",
  };
}
