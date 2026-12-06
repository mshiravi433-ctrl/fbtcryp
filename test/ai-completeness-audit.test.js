import { it, expect, vi } from "vitest";
import { createHash } from "node:crypto";
import { scanCapabilities } from "../src/lib/intent-ai/capabilityScanner.js";
import { evaluateSignerGuardianPlane } from "../src/lib/intent-ai/phase25SignerGuardianOps.js";
import { evaluateLaunchControlPlane } from "../src/lib/intent-ai/phase30LaunchControlPlane.js";
import {
  verifyAuditSnapshot,
  AUDIT_SCHEMA,
  auditVerify,
  auditAppend,
  AUDIT_LOG_KEY,
  AUDIT_STATE_KEY,
} from "../server/intentAuditLog.js";
import { financialCapabilityAudit } from "../src/lib/intent-ai/financialCapabilityAudit.js";
const store = vi.hoisted(() => ({ m: new Map(), configured: false }));
vi.mock("../server/blobCache.js", () => ({
  blobConfigured: () => store.configured,
}));
vi.mock("../server/store.js", () => ({
  storeGetFresh: async (k, fallback) =>
    store.m.has(k) ? store.m.get(k) : fallback,
  storeGet: async (k, fallback) => store.m.get(k) ?? fallback,
  storeSet: async (k, v) => {
    store.m.set(k, v);
    return v;
  },
}));
function fixture() {
  const event = {
    schema: AUDIT_SCHEMA,
    seq: 1,
    prevHash: "0x" + "0".repeat(64),
    timestamp: 1,
    action: "measured",
  };
  const rootHash = createHash("sha256")
    .update(event.prevHash + JSON.stringify(event))
    .digest("hex");
  return {
    event,
    raw: JSON.stringify(event) + "\n",
    state: { rootHash, entryCount: 1, lastEntry: event },
  };
}
it("does not call boolean or configuration-only capabilities operational", () => {
  for (const input of [
    true,
    { configured: true },
    { configured: true, operational: true },
    { configured: true, operational: true, evidence: [] },
  ]) {
    const r = scanCapabilities({ runtime: { swap: input } }).capabilities.find(
      (r) => r.id === "swap",
    );
    expect(r.operational).toBe(false);
    expect(r.status).not.toBe("available");
  }
  expect(
    scanCapabilities({
      runtime: {
        swap: {
          configured: true,
          operational: true,
          evidence: ["observed-boundary"],
        },
      },
    }).available.some((r) => r.id === "swap"),
  ).toBe(true);
});
it("a policy model cannot declare a real signer, Guardian or smart wallet operational from flags alone", () => {
  const env = {
    recipient: "0x1",
    calldata: "0x",
    chain: 1,
    amount: "1",
    fee: "1",
    slippage: "1",
  };
  const r = evaluateSignerGuardianPlane({
    wallet: { available: true, providerId: "test-wallet" },
    guardian: { independent: true, approved: true },
    userConfirmed: true,
    signer: { policyBound: true, kmsBound: true },
    envelope: env,
    authorized: env,
    fees: Object.fromEntries(
      [
        "network",
        "protocol",
        "bridge",
        "external-agent",
        "performance",
        "execution",
        "slippage",
        "other",
      ].map((k) => [k, 0]),
    ),
  });
  expect(r.policyChecksPass).toBe(true);
  expect(r.configured).toBe(true);
  expect(r.live).toBe(false);
  expect(r.operational).toBe(false);
  expect(r.ready).toBe(false);
  expect(r.blockers).toContain("PRODUCTION_SIGNER_NOT_EXERCISED");
});
it("honors explicit launch freeze and emergency exit and reports the actual safety state", () => {
  for (const input of [{ freeze: true }, { emergencyExit: true }]) {
    const r = evaluateLaunchControlPlane(input);
    expect(r.freeze).toBe(true);
    expect(r.launchAllowed).toBe(false);
    expect(r.live).toBe(false);
  }
  expect(evaluateLaunchControlPlane({ freeze: true }).blockers).toContain(
    "LAUNCH_FREEZE_ACTIVE",
  );
});
it("server audit validates actual links, canonical serialization, count and root instead of returning chainValid unconditionally", () => {
  const { raw, state, event } = fixture();
  expect(verifyAuditSnapshot(raw, state)).toMatchObject({
    ok: true,
    chainValid: true,
    immutable: false,
  });
  for (const [text, s] of [
    [JSON.stringify({ ...event, action: "tampered" }) + "\n", state],
    [raw, { ...state, rootHash: "0".repeat(64) }],
    [raw, { ...state, entryCount: 2 }],
    [JSON.stringify({ ...event, prevHash: "forged" }) + "\n", state],
    [raw, null],
    ["", state],
    ["{bad}", state],
  ])
    expect(verifyAuditSnapshot(text, s)).toMatchObject({
      ok: false,
      chainValid: false,
      tampered: true,
    });
  expect(verifyAuditSnapshot("", null)).toMatchObject({
    ok: true,
    entryCount: 0,
    immutable: false,
  });
});
it("server audit rejects corrupt stored state, serializes same-process writes, and never claims immutable storage", async () => {
  store.m.clear();
  store.configured = true;
  store.m.set(AUDIT_STATE_KEY, "invalid-json");
  expect((await auditVerify()).ok).toBe(false);
  expect((await auditAppend({ event: "must-not-reset-genesis" })).ok).toBe(
    false,
  );
  store.m.clear();
  const rows = await Promise.all([
    auditAppend({ event: "a" }),
    auditAppend({ event: "b" }),
  ]);
  expect(rows.every((r) => r.ok)).toBe(true);
  expect(rows[1]).toMatchObject({
    entryCount: 2,
    immutable: false,
    concurrency: "serialized-in-this-process-only",
  });
  expect((await auditVerify()).chainValid).toBe(true);
  const log = store.m.get(AUDIT_LOG_KEY);
  store.m.set(AUDIT_LOG_KEY, log.replace('"event":"a"', '"event":"forged"'));
  expect((await auditVerify()).ok).toBe(false);
  store.configured = false;
  expect((await auditAppend({ event: "x" })).code).toBe("BLOB_NOT_CONFIGURED");
});
it("runtime completeness is scoped, time-bound and cannot synthesize percentages, execution or external success", () => {
  const now = Date.now(),
    r = financialCapabilityAudit(
      {
        generatedAt: now,
        portfolio: { complete: true },
        advisory: { status: "fallback", external: false },
        accounts: {},
      },
      now,
    );
  expect(r.completionPercentage).toBe(null);
  expect(r.canExecute).toBe(false);
  expect(r.rows.find((x) => x.id === "external-language-model").status).toBe(
    "unavailable-or-internal",
  );
  expect(r.rows.find((x) => x.id === "unattended-strategies").status).toBe(
    "blocked",
  );
  expect(r.rows.every((x) => x.canExecute === false)).toBe(true);
  expect(
    financialCapabilityAudit({ generatedAt: 1 }, now).rows.every(
      (r) => r.status === "stale",
    ),
  ).toBe(true);
});
it("rolling application ledger keeps missing amount/fees null and exact decimal strings without claiming receipt verification", async () => {
  const { appendLedgerEvent, getLedger } =
    await import("../server/universalLedger.js");
  const r = await appendLedgerEvent("test", { type: "SWAP", amount: null });
  expect(r).toMatchObject({
    amount: null,
    fee: null,
    immutable: false,
    completeWalletLedger: false,
  });
  const exact = await appendLedgerEvent("test", {
    type: "FEE",
    amount: "12345678901234567890.123456789",
    fee: "0.000000000000000001",
  });
  expect(exact.amount).toBe("12345678901234567890.123456789");
  expect(exact.fee).toBe("0.000000000000000001");
  expect((await getLedger("test")).length).toBe(2);
});
it("offline AI fallback never fabricates market direction, confidence, technical/on-chain evidence or completed analysis", async () => {
  const { internalFallback } = await import("../server/aiInternalFallback.js");
  for (const user of [
    "why strong_buy BTC signal: measured evidence",
    "SELL bearish short",
    "فارسی علت خرید صعودی",
  ]) {
    const r = JSON.parse(internalFallback({ user, json: true }));
    expect(r).toMatchObject({
      ok: false,
      status: "unavailable",
      bias: null,
      confidence: null,
      onchain: null,
      technical: null,
      agree: null,
      disagree: null,
      range: null,
      canExecute: false,
    });
  }
  const text = internalFallback({
    user: "مفهوم تنوع‌بخشی و سناریوی فرضی را توضیح بده.",
  });
  expect(text).toContain("قاعده‌محور");
  expect(text).toContain("همبستگی");
  expect(text).not.toContain("تحلیل وضعیت انجام شد");
  const es = internalFallback({
    system: "RESPONSE LANGUAGE: Write the explanation in Spanish.",
    user: "Explain the concept of slippage.",
  });
  expect(es).toContain("No se ha verificado");
  expect(es).not.toMatch(/[\u0600-\u06ff]/);
});
