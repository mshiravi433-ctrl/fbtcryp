import { readOperationsScope } from "./financialOperationsScope.js";
import { eq, readV3Position, scanWalletApprovals } from "./financialOnchain.js";
import { readV3Lifecycle } from "./financialLpLifecycle.js";
import { readActionAudit } from "./financialBoundedExecution.js";
export async function financialOperationsTasks({
  owner,
  chainId,
  getReadProvider,
  now = () => Date.now(),
  storage = globalThis.localStorage,
}) {
  const scope = readOperationsScope(owner, chainId, storage),
    tasks = [];
  const normalize = (raw, id) => {
    if (
      !eq(raw?.owner, owner) ||
      raw.chainId !== chainId ||
      !raw.block?.hash ||
      !Number.isFinite(raw.observedAt) ||
      Math.abs(now() - raw.observedAt) > 300000
    )
      throw Error("ONCHAIN_EVIDENCE_SCOPE_OR_FRESHNESS");
    return {
      id,
      status: raw.status,
      observedAt: raw.observedAt,
      readAt: now(),
      complete: false,
      scope: raw.scope || raw.coverage,
      rows: id.startsWith("lp:")
        ? [raw]
        : (raw.rows || []).map((r) => ({ ...r, chainId })),
      gaps: raw.gaps || [],
      block: raw.block,
      canExecute: false,
    };
  };
  if (scope) {
    for (const tokenId of (scope.tokenIds || [])
      .filter((id) => /^\d+$/.test(id))
      .slice(0, 2)) {
      if (chainId !== 1) break;
      const id = `lp:uniswap-v3:${tokenId}`;
      tasks.push({
        id,
        read: async () => {
          const provider = await getReadProvider(chainId);
          const position = await readV3Position({
            provider,
            owner,
            chainId,
            tokenId,
          });
          if (scope.histories?.[tokenId]) {
            try {
              position.history = await readV3Lifecycle({
                provider,
                position,
                readTimeoutMs: 2000,
                fromBlock: scope.histories[tokenId].from,
                toBlock: scope.histories[tokenId].to,
              });
            } catch (error) {
              position.history = {
                status: "unavailable",
                reason: String(error.message).slice(0, 120),
                canExecute: false,
              };
            }
          }
          return position;
        },
        normalize: (raw) => normalize(raw, id),
      });
    }
    if (
      Number.isSafeInteger(scope.range?.from) &&
      Number.isSafeInteger(scope.range?.to)
    ) {
      const id = `approvals:event-range:${chainId}`;
      tasks.push({
        id,
        read: async () =>
          scanWalletApprovals({
            provider: await getReadProvider(chainId),
            owner,
            chainId,
            fromBlock: scope.range.from,
            toBlock: scope.range.to,
          }),
        normalize: (raw) => normalize(raw, id),
      });
    }
  }
  tasks.push({
    id: "accounting:bounded-actions",
    read: async () => {
      const events = await readActionAudit(storage),
        mandates = new Set(
          events
            .filter(
              (e) =>
                e.status === "RESERVED" &&
                eq(e.operation?.owner, owner) &&
                e.operation?.chainId === chainId,
            )
            .map((e) => e.mandate),
        );
      return {
        owner,
        chainId,
        events: events.filter((e) => mandates.has(e.mandate)),
        integrity: "local-hash-chain-verified-not-server-attested",
      };
    },
    normalize: (raw) => ({
      id: "accounting:bounded-actions",
      status: "local",
      scope: "this-browser-audit-not-independent-financial-audit",
      readAt: now(),
      observedAt: now(),
      rows: raw.events,
      complete: false,
      integrity: raw.integrity,
      canExecute: false,
      realizedPnlUsd: null,
    }),
  });
  return tasks;
}
