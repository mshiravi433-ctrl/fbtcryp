import { expect, it } from "vitest";
import {
  approvalEvidence,
  combineAccountEvidence,
} from "../src/lib/intent-ai/financialAccountEvidence.js";
const now = Date.now(),
  account = "0x" + "a".repeat(40),
  token = "0x" + "b".repeat(40),
  spender = "0x" + "c".repeat(40);
const opts = { account, chainId: 1, now };
const raw = {
  data: {
    wallet: account,
    chainId: 1,
    coverage: "known-spenders",
    approvals: [
      {
        token,
        symbol: "TEST",
        approvals: [
          {
            spender,
            allowanceRaw: String(2n ** 256n - 1n),
            unlimited: true,
            lastUsedAt: now - 1e12,
          },
        ],
      },
    ],
  },
  dataStatus: "live",
  meta: {
    cachedAt: new Date(now).toISOString(),
    freshness: "FRESH_CACHED",
    source: "mixed:goplus+rpc",
  },
};
it("preserves owner/chain/time/coverage and never invents exposure, last use or execution authority", () => {
  const e = approvalEvidence(raw, opts);
  expect(e).toMatchObject({
    status: "observed",
    complete: false,
    coverage: "known-spenders",
    canExecute: false,
  });
  expect(e.rows[0]).toMatchObject({
    unlimited: true,
    lastUsedAt: null,
    exposureUsd: null,
    observedAt: now,
  });
  const accounts = combineAccountEvidence([e], {});
  expect(accounts.alerts[0]).toMatchObject({
    code: "UNLIMITED_APPROVAL",
    token,
    spender,
  });
});
it("rejects mismatched, stale, missing-time or unrecognized source observations", () => {
  for (const patch of [
    { data: { ...raw.data, wallet: spender } },
    { data: { ...raw.data, chainId: 10 } },
    { meta: { ...raw.meta, freshness: "STALE" } },
    { meta: { ...raw.meta, cachedAt: null } },
    { meta: { ...raw.meta, cachedAt: new Date(now - 600000).toISOString() } },
    { meta: { ...raw.meta, source: "unknown" } },
  ])
    expect(approvalEvidence({ ...raw, ...patch }, opts).status).toBe(
      "unavailable",
    );
});
it("never calls an empty partial scan clean or converts missing raw allowances into zero", () => {
  const empty = approvalEvidence(
    { ...raw, data: { ...raw.data, approvals: [] }, dataStatus: "partial" },
    opts,
  );
  expect(empty).toMatchObject({ status: "partial", complete: false, rows: [] });
  const bad = structuredClone(raw);
  bad.data.approvals[0].approvals[0].allowanceRaw = null;
  expect(approvalEvidence(bad, opts)).toMatchObject({
    status: "partial",
    rows: [],
  });
});
it("bounds and deduplicates untrusted approval rows", () => {
  const r = structuredClone(raw);
  r.data.approvals = Array.from({ length: 200 }, () => r.data.approvals[0]);
  const e = approvalEvidence(r, opts);
  expect(e.status).toBe("partial");
  expect(e.rows).toHaveLength(1);
});
