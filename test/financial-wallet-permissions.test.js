import { it, expect } from "vitest";
import { walletPermissionEvidence } from "../src/lib/intent-ai/financialWalletPermissions.js";
const owner = "0x" + "a".repeat(40),
  other = "0x" + "b".repeat(40);
it("allowlists owner-bound session metadata without exposing provider, topic, key, vault or another wallet account", () => {
  const session = {
    topic: "secret-topic",
    expiry: 2000000000,
    namespaces: {
      eip155: {
        accounts: [`eip155:1:${owner}`, `eip155:1:${other}`],
        methods: ["eth_sendTransaction", "personal_sign"],
        events: ["accountsChanged"],
      },
    },
  };
  const p = walletPermissionEvidence({
    isConnected: true,
    address: owner,
    chainId: 1,
    mode: "wc",
    lease: { address: owner, expiresAt: 0 },
    localSession: { address: owner, expiresAt: 0, mnemonic: "never-read-this" },
    getEip1193Provider: () => ({ session, privateKey: "never-read-that" }),
  });
  expect(p.walletConnect.status).toBe("observed");
  expect(p.walletConnect.expiresAt).toBe(2000000000000);
  expect(p.connectionLease.neverExpires).toBe(true);
  expect(p.localUnlockSession.neverExpires).toBe(true);
  const raw = JSON.stringify(p);
  for (const secret of ["secret-topic", "privateKey", "never-read", other])
    expect(raw).not.toContain(secret);
  expect(p.complete).toBe(false);
  expect(p.canExecute).toBe(false);
  expect(p.walletConnect.namespaces[0].methods).toEqual([
    "eth_sendTransaction",
    "personal_sign",
  ]);
});
it("missing session is unknown and does not become assumed signing permission", () => {
  const p = walletPermissionEvidence({
    address: owner,
    chainId: 1,
    lease: { address: other, expiresAt: 1 },
  });
  expect(p.walletConnect).toEqual({ status: "unavailable", namespaces: [] });
  expect(p.connectionLease).toBe(null);
  expect(p.complete).toBe(false);
});
