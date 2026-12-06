import { SPECULATION_ENABLED } from "../features.js";
/* Browser-only bindings to the SAME endpoints/modules used by the account
 * pages. Only read methods are imported; this module never loads a signer. */
import { assetKey } from "./financialReview.js";
import {
  approvalEvidence,
  rewardEvidence,
  positionEvidence,
  lendingEvidence,
  contractEvidence,
  deviceCollectionEvidence,
} from "./financialAccountEvidence.js";
export async function createFinancialAccountTasks(
  context = {},
  { runtimeState = null, now = () => Date.now() } = {},
) {
  const { apiBase } = await import("../apiBase.js");
  const get = async (path) => {
    const response = await fetch(`${apiBase()}${path}`, {
      signal: AbortSignal.timeout(6000),
      cache: "no-store",
      headers: { accept: "application/json" },
    });
    if (!response.ok || response.headers.get("x-data-stale") === "1")
      throw Error(`ACCOUNT_HTTP_${response.status}`);
    return response.json();
  };
  const tasks = [];
  tasks.push({
    id: "device-local",
    read: async () => {
      const [{ loadLots }, { loadIntentTxHistory }] = await Promise.all([
        import("../portfolioIntel.js"),
        import("./txHistory.js"),
      ]);
      return {
        ok: true,
        lots: loadLots()
          .slice(0, 500)
          .map((l) =>
            Object.fromEntries(
              [
                "id",
                "account",
                "chainId",
                "address",
                "symbol",
                "coingeckoId",
                "confirmed",
                "valuationVerified",
                "historyStartsAtZero",
                "txHash",
                "qty",
                "priceUsd",
                "feeUsd",
                "side",
                "at",
              ].map((k) => [k, l[k]]),
            ),
          ),
        transactions: loadIntentTxHistory(),
        autonomy: runtimeState?.autonomy || null,
      };
    },
    normalize: (raw) => ({
      id: "device-local",
      status: raw?.ok === true ? "local" : "unavailable",
      scope: "current-device; not wallet-reconciled",
      observedAt: now(),
      readAt: now(),
      complete: false,
      rows: [],
      lots: Array.isArray(raw?.lots) ? raw.lots : [],
      transactions: Array.isArray(raw?.transactions) ? raw.transactions : [],
      autonomy: raw?.autonomy || null,
    }),
  });
  tasks.push({
    id: "device-rewards",
    read: async () => {
      const { rewardsSummary } = await import("../rewards/rewardsApi.js");
      return rewardsSummary({ signal: AbortSignal.timeout(4000) });
    },
    normalize: (raw) => rewardEvidence(raw, { now: now() }),
  });
  tasks.push({
    id: "device-goals",
    read: async () => {
      const { listGoals } = await import("../financialGoals.js");
      const r = await listGoals();
      return { ...r, goals: r.data?.goals ?? r.data };
    },
    normalize: (raw) =>
      deviceCollectionEvidence(raw, {
        id: "device-goals",
        field: "goals",
        now: now(),
      }),
  });
  tasks.push({
    id: "device-monitors",
    read: async () => {
      const { listMonitors } = await import("./os/monitorClient.js");
      return listMonitors();
    },
    normalize: (raw) =>
      deviceCollectionEvidence(raw, {
        id: "device-monitors",
        field: "monitors",
        now: now(),
      }),
  });
  const attached =
    context.wallet?.connected === true ||
    context.wallet?.isConnected === true ||
    context.wallet?.attached === true;
  const evm =
    attached &&
    (context.wallet?.evmAddresses?.find((a) => /^0x[a-fA-F0-9]{40}$/.test(a)) ||
      (/^0x[a-fA-F0-9]{40}$/.test(context.wallet?.address || "")
        ? context.wallet.address
        : null));
  const sol =
    attached &&
    (context.wallet?.solanaAddresses?.find((a) =>
      /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a),
    ) ||
      null);
  for (const [provider, account] of [
    ["ostium", evm],
    ["drift", sol],
  ])
    if (SPECULATION_ENABLED && account) {
      const id = `positions:${provider}`;
      tasks.push({
        id,
        read: async () => {
          const { getFuturesPositions } = await import("../futuresClient.js");
          return getFuturesPositions(account, provider);
        },
        normalize: (raw) =>
          positionEvidence(raw, { id, provider, account, now: now() }),
      });
    }
  const chainId = Number(context.wallet?.chainId);
  if (
    evm &&
    [1, 10, 56, 137, 8453, 42161, 43114, 59144, 146].includes(chainId)
  ) {
    const id = `lending:${chainId}`;
    tasks.push({
      id,
      read: async () => {
        const raw = await get(
          `/lending/positions/${encodeURIComponent(evm)}?network=${chainId}`,
        );
        if (raw.meta?.schema !== "fbt.lending-position.v1")
          throw Error("BAD_LENDING_SCHEMA");
        return {
          ok: true,
          wallet: raw.wallet,
          chainId: raw.network,
          observedAt: raw.meta.observedAt ?? null,
          dataStatus: raw.meta.dataStatus,
          account: raw,
        };
      },
      normalize: (raw) =>
        lendingEvidence(raw, { id, account: evm, chainId, now: now() }),
    });
  }
  if (evm && Number.isInteger(chainId) && chainId > 0) {
    tasks.push({
      id: `approvals:${chainId}`,
      read: () =>
        get(
          `/v1/security/approvals/${encodeURIComponent(evm)}?chain=${chainId}`,
        ),
      normalize: (raw) =>
        approvalEvidence(raw, { account: evm, chainId, now: now() }),
    });
  }
  // A dYdX account is a separate, explicitly attached session. No derivation or
  // onboarding signature is triggered by a report. Empty session => no request.
  const dydx = await import("../dydx.js");
  const dydxAccount = dydx.dydxSessionAddress();
  if (SPECULATION_ENABLED && dydxAccount) {
    const id = "positions:dydx";
    tasks.push({
      id,
      read: async () => {
        const response = await dydx.getDydxSubaccount(dydxAccount);
        const sub = response.account?.subaccount;
        if (
          !response.live ||
          !sub ||
          sub.address !== dydxAccount ||
          !sub.openPerpetualPositions
        )
          throw Error("DYDX_ACCOUNT_UNAVAILABLE");
        const rows = Array.isArray(sub.openPerpetualPositions)
          ? sub.openPerpetualPositions
          : Object.values(sub.openPerpetualPositions);
        return {
          ok: true,
          data: {
            provider: "dydx",
            wallet: dydxAccount,
            positions: rows
              .filter((p) => Number(p.size) !== 0)
              .map((p) => ({
                positionId: p.market,
                symbol: p.market,
                side:
                  p.side === "SHORT" || Number(p.size) < 0 ? "short" : "long",
                entryPrice: p.entryPrice,
                notionalUsd: p.notionalValue,
                collateralUsd: null,
                unrealizedPnlUsd: p.unrealizedPnl,
                fundingUsd: p.netFunding,
              })),
          },
          meta: {
            schema: "fbt.futures-positions.v1",
            dataStatus: "live",
            generatedAt: now(),
          },
        };
      },
      normalize: (raw) =>
        positionEvidence(raw, {
          id,
          provider: "dydx",
          account: dydxAccount,
          now: now(),
        }),
    });
  }
  const seen = new Set();
  const contracts = (context.portfolio?.holdings || [])
    .filter(
      (r) =>
        /^0x[a-fA-F0-9]{40}$/.test(r.address || "") &&
        Number(r.valueUsd) > 0 &&
        r.chainId != null,
    )
    .sort((a, b) => Number(b.valueUsd) - Number(a.valueUsd))
    .filter((r) => {
      const key = assetKey(r);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 2);
  for (const row of contracts) {
    const id = `contract:${assetKey(row)}`;
    tasks.push({
      id,
      read: async () => {
        const { fetchTokenRisk } = await import("../tokenRisk.js");
        const verdict = await fetchTokenRisk({
          chainId: row.chainId,
          address: row.address,
        });
        return {
          address: row.address,
          chainId: row.chainId,
          observedAt: verdict.observedAt,
          verdict,
        };
      },
      normalize: (raw) => contractEvidence(raw, { row, now: now() }),
    });
  }
  if (
    evm &&
    runtimeState?.walletPermissions?.owner?.toLowerCase() ===
      evm.toLowerCase() &&
    Number(runtimeState.walletPermissions.chainId) === chainId
  ) {
    tasks.push({
      id: "permissions:attached-wallet",
      read: async () => runtimeState.walletPermissions,
      normalize: (raw) => ({
        id: "permissions:attached-wallet",
        status: "local",
        rows: [raw],
        complete: false,
        scope: raw.scope,
        observedAt: raw.observedAt,
        readAt: now(),
        canExecute: false,
      }),
    });
  }
  if (evm && typeof runtimeState?.getReadProvider === "function") {
    const { financialOperationsTasks } =
      await import("./financialOperationsTasks.js");
    tasks.push(
      ...(await financialOperationsTasks({
        owner: evm,
        chainId,
        getReadProvider: runtimeState.getReadProvider,
        now,
      })),
    );
  }
  return tasks.slice(0, 16);
}
