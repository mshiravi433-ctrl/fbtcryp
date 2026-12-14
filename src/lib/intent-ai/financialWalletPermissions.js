/* Explicit metadata allowlist. In particular do not spread a vault/session,
 * expose a WalletConnect topic, or serialize a provider into an AI report. */
import { eq } from "./financialOnchain.js";
export function walletPermissionEvidence(wallet, now = Date.now()) {
  const owner = wallet?.address || null,
    chainId = Number(wallet?.chainId) || null;
  let session = null;
  try {
    session = wallet?.getEip1193Provider?.()?.session || null;
  } catch {
    /* unknown */
  }
  const namespaces = [];
  for (const [name, ns] of Object.entries(session?.namespaces || {}).slice(
    0,
    10,
  )) {
    const accounts = (Array.isArray(ns.accounts) ? ns.accounts : []).filter(
      (a) =>
        typeof a === "string" && eq(a.split(":").slice(2).join(":"), owner),
    );
    if (!accounts.length) continue;
    namespaces.push({
      namespace: name,
      accounts: accounts.slice(0, 20),
      methods: (Array.isArray(ns.methods) ? ns.methods : [])
        .filter((x) => typeof x === "string")
        .slice(0, 50),
      events: (Array.isArray(ns.events) ? ns.events : [])
        .filter((x) => typeof x === "string")
        .slice(0, 20),
    });
  }
  const lease = eq(wallet?.lease?.address, owner) ? wallet.lease : null;
  const local = eq(wallet?.localSession?.address, owner)
    ? wallet.localSession
    : null;
  const expiry = (v) =>
    Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null;
  return {
    schema: "fbt.wallet-permission-evidence.v1",
    scope: "attached-wallet-and-this-origin-only",
    observedAt: now,
    owner,
    chainId,
    connected: wallet?.isConnected === true,
    locked: wallet?.locked === true,
    mode: ["local", "wc", "injected"].includes(wallet?.mode)
      ? wallet.mode
      : "unknown",
    connectionLease: lease
      ? {
          expiresAt: expiry(lease.expiresAt),
          neverExpires: lease.expiresAt === 0,
        }
      : null,
    localUnlockSession: local
      ? {
          expiresAt: expiry(local.expiresAt),
          neverExpires: local.expiresAt === 0,
        }
      : null,
    walletConnect: namespaces.length
      ? {
          status: "observed",
          expiresAt: expiry(session.expiry)
            ? Number(session.expiry) * 1000
            : null,
          namespaces,
        }
      : { status: "unavailable", namespaces: [] },
    gaps: [
      "other-wallet-origins-and-sessions-not-visible",
      "offchain-permit-signatures-not-enumerable",
      "permit2-suballowances-require-explicit-event-range;unused-signatures-not-enumerable",
      "smart-account-roles-unverified;eip7702-code-read-available-separately",
      "other-chain-and-solana-btc-ton-permissions-not-covered",
    ],
    complete: false,
    canExecute: false,
  };
}
