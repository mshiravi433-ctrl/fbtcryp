import { it, expect, vi } from "vitest";
import { financialOperationsTasks } from "../src/lib/intent-ai/financialOperationsTasks.js";
import {
  saveOperationsScope,
  readOperationsScope,
  OPERATIONS_SCOPE_KEY,
} from "../src/lib/intent-ai/financialOperationsScope.js";
import { combineAccountEvidence } from "../src/lib/intent-ai/financialAccountEvidence.js";
const owner = "0x" + "a".repeat(40),
  other = "0x" + "b".repeat(40);
const store = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) || null, setItem: (k, v) => m.set(k, v) };
};
it("stores only explicit read selections, bounds NFT count and prevents other-wallet/chain leakage", () => {
  const storage = store();
  for (const id of ["1", "2", "3"])
    saveOperationsScope({ owner, chainId: 1, tokenId: id }, storage);
  expect(readOperationsScope(owner, 1, storage).tokenIds).toEqual(["3", "2"]);
  expect(readOperationsScope(other, 1, storage)).toBe(null);
  expect(readOperationsScope(owner, 8453, storage)).toBe(null);
  const raw = storage.getItem(OPERATIONS_SCOPE_KEY);
  expect(raw).not.toContain("signature");
  expect(raw).not.toContain("balance");
});
it("never invents positions or scans a wallet when no selection was made", async () => {
  const provider = vi.fn(),
    tasks = await financialOperationsTasks({
      owner,
      chainId: 1,
      getReadProvider: provider,
      storage: store(),
    });
  expect(tasks.map((t) => t.id)).toEqual(["accounting:bounded-actions"]);
  const r = await tasks[0].read();
  expect(r.events).toEqual([]);
  expect(provider).not.toHaveBeenCalled();
  expect(tasks[0].normalize(r)).toMatchObject({
    status: "local",
    complete: false,
  });
});
it("registers fresh chain reads instead of trusting saved position/approval payloads", async () => {
  const storage = store();
  saveOperationsScope(
    { owner, chainId: 1, tokenId: "42", range: { from: 1, to: 500 } },
    storage,
  );
  const provider = vi.fn(async () => {
    throw Error("READ_PROVIDER_CALLED");
  });
  const tasks = await financialOperationsTasks({
    owner,
    chainId: 1,
    getReadProvider: provider,
    storage,
  });
  expect(tasks.map((t) => t.id)).toEqual([
    "lp:uniswap-v3:42",
    "approvals:event-range:1",
    "accounting:bounded-actions",
  ]);
  for (const t of tasks.slice(0, 2))
    await expect(t.read()).rejects.toThrow("READ_PROVIDER_CALLED");
  const raw = {
    owner,
    chainId: 1,
    block: { hash: "x" },
    observedAt: Date.now(),
    status: "observed",
    tokenId: "42",
    inRange: false,
  };
  const evidence = tasks[0].normalize(raw);
  expect(evidence.complete).toBe(false);
  const combined = combineAccountEvidence([evidence]);
  expect(combined.lpPositions).toEqual([raw]);
  expect(combined.alerts).toContainEqual({
    code: "LP_OUT_OF_RANGE",
    chainId: 1,
    tokenId: "42",
  });
  expect(combined.canExecute).toBe(false);
  expect(() => tasks[0].normalize({ ...raw, owner: other })).toThrow("SCOPE");
  expect(() => tasks[0].normalize({ ...raw, observedAt: 1 })).toThrow(
    "FRESHNESS",
  );
});
it("keeps the default reader cap but allows a bounded unified review to retain histories and gateway after adding accounts", async () => {
  const { createEcosystemReader } =
    await import("../src/lib/strategyBrain/ecosystemState.js");
  const readers = Object.fromEntries(
    Array.from({ length: 40 }, (_, i) => [
      `domain-${i}`,
      async () => ({ observed: true }),
    ]),
  );
  const defaults = await createEcosystemReader({ readers }).read({
    only: Object.keys(readers),
  });
  expect(Object.keys(defaults.domains)).toHaveLength(24);
  const expanded = await createEcosystemReader({
    readers,
    maxDomains: 32,
  }).read({ only: Object.keys(readers) });
  expect(Object.keys(expanded.domains)).toHaveLength(32);
  const capped = await createEcosystemReader({ readers, maxDomains: 999 }).read(
    { only: Object.keys(readers) },
  );
  expect(Object.keys(capped.domains)).toHaveLength(32);
});
