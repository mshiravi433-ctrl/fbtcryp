import { afterEach, expect, it, vi } from "vitest";
import { readAutomaticOrdersReport } from "../src/lib/intent-ai/guidedAutomaticOrders.js";
import {
  guidedTemporalState,
  guidedTimestamp,
  guidedSourceState,
} from "../src/lib/intent-ai/guidedReadQuality.js";
import { poolScenarioReport } from "../src/lib/intent-ai/guidedFinanceData.js";
import { readGuidedSurface } from "../src/lib/intent-ai/guidedSurfaceData.js";
import { summarizePublicRead } from "../scripts/check-guided-public-data.mjs";
const now = Date.now();
const owner = "0x" + "ab".repeat(20);
const sol = "So11111111111111111111111111111111111111112";
const key = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const uid = "0x" + "12".repeat(32) + owner.slice(2) + "ffffffff";
const keeper = { provider: "cow", chainId: 1, uid };
function store(orders = [], perps = [], handoffs = []) {
  return {
    getItem: vi.fn((k) =>
      JSON.stringify(
        k === "fbt-orders-v1"
          ? orders
          : k === "fbt-perp-orders-v1"
            ? perps
            : handoffs,
      ),
    ),
    setItem: vi.fn(),
  };
}
const row = (k) => ({ status: "active", keeper: k, secretAmount: 123456 });
const response = (body) => new Response(JSON.stringify(body));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it.each([
  { expiresAt: now - 1, data: { at: now } },
  { at: now - 600000, data: { at: now } },
  { at: now, data: { quoteAt: now - 600000 } },
  { at: "broken-time", data: { at: now } },
  { expiresAt: "not-a-time", data: { at: now } },
  {
    meta: { generatedAt: new Date(now - 600000).toISOString() },
    data: { at: now },
  },
])("does not let envelope nesting erase bad time or expiry %j", (payload) => {
  expect(guidedTemporalState(payload, 300000, now)).toBe("unavailable");
});
it.each([true, false, {}, [], [now], Infinity, 1e30, "99999999999999999999"])(
  "rejects invalid timestamp %j",
  (value) => expect(guidedTimestamp(value)).toBeNull(),
);
it.each([true, 0, "live"])(
  "does not call scalar API payload %j observed",
  (payload) => expect(guidedSourceState(payload)).toBe("unavailable"),
);
it("keeps a genuinely current envelope valid", () =>
  expect(
    guidedTemporalState(
      { at: now, expiresAt: now + 60000, data: { quoteAt: now } },
      300000,
      now,
    ),
  ).toBe("observed"));
it("reports only an owner-matched CoW status, without exporting identifiers or writing storage", async () => {
  const storage = store([row(keeper)]);
  const fetcher = vi.fn(async () =>
    response({ uid, chainId: 1, state: "open" }),
  );
  const r = await readAutomaticOrdersReport({
    storage,
    wallet: { address: owner.toUpperCase().replace("0X", "0x") },
    fetcher,
    now,
  });
  expect(r.venueEvidence).toMatchObject({
    checkedOrderCount: 1,
    venueOpenCount: 1,
    venueFulfilledCount: 0,
  });
  expect(r.unknownStateCount).toBe(0);
  expect(r.dataStatus).toBe("partial");
  expect(fetcher.mock.calls[0][1].method).toBe("GET");
  expect(fetcher.mock.calls[0][1].body).toBeUndefined();
  expect(storage.setItem).not.toHaveBeenCalled();
  expect(JSON.stringify(r)).not.toMatch(
    new RegExp(`${uid}|${owner}|secretAmount`),
  );
});
it("does not query another owner's UID or unsupported chains", async () => {
  const fetcher = vi.fn();
  const r = await readAutomaticOrdersReport({
    storage: store([row(keeper), row({ ...keeper, chainId: 999 })]),
    wallet: { address: "0x" + "cd".repeat(20) },
    fetcher,
  });
  expect(fetcher).not.toHaveBeenCalled();
  expect(r.unknownStateCount).toBe(2);
  expect(r.venueReads[0].status).toBe("not-consulted");
});
it.each([
  { uid, chainId: 56, state: "open" },
  { uid: "wrong", state: "open" },
  { uid, state: "unknown" },
  { uid, state: "open", validTo: 1 },
  { uid, state: "open", stale: true },
])("rejects mismatched or unverifiable venue reply %j", (body) => {
  return readAutomaticOrdersReport({
    storage: store([row(keeper)]),
    wallet: { address: owner },
    fetcher: async () => response(body),
    now,
  }).then((r) => {
    expect(r.unknownStateCount).toBe(1);
    expect(r.venueEvidence).toBeUndefined();
    expect(r.venueReads[0].status).toBe("unavailable");
  });
});
it("does not treat CoW not_found as fulfilled", async () => {
  const r = await readAutomaticOrdersReport({
    storage: store([row(keeper)]),
    wallet: { address: owner },
    fetcher: async () => response({ uid, state: "not_found" }),
  });
  expect(r.unknownStateCount).toBe(1);
  expect(r.venueEvidence).toMatchObject({
    absentFromOpenListCount: 1,
    venueFulfilledCount: 0,
  });
});
it("records fulfilled as venue-reported only, not profit or a receipt", async () => {
  const r = await readAutomaticOrdersReport({
    storage: store([row(keeper)]),
    wallet: { address: owner },
    fetcher: async () =>
      response({
        uid,
        state: "fulfilled",
        executedBuyAmount: "PRIVATE-NUMBER",
      }),
  });
  expect(r.venueEvidence.venueFulfilledCount).toBe(1);
  expect(JSON.stringify(r)).not.toContain("PRIVATE-NUMBER");
});
it("deduplicates CoW refs and caps reads at three while retaining unresolved coverage", async () => {
  const rows = Array.from({ length: 7 }, (_, i) =>
    row({
      ...keeper,
      uid: "0x" + String(i).repeat(64) + owner.slice(2) + "ffffffff",
    }),
  );
  const fetcher = vi.fn(async (url) =>
    response({ uid: String(url).split("/").at(-1), state: "open" }),
  );
  const r = await readAutomaticOrdersReport({
    storage: store([rows[0], ...rows]),
    wallet: { address: owner },
    fetcher,
  });
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(r.unknownStateCount).toBe(5);
});
it("Jupiter absence from its sampled open list is not evidence of a fill", async () => {
  const fetcher = vi.fn(async () => response({ wallet: sol, orders: [] }));
  const r = await readAutomaticOrdersReport({
    storage: store([row({ provider: "jupiter", maker: sol, orderKey: key })]),
    solanaAddress: sol,
    fetcher,
  });
  expect(r.venueEvidence).toMatchObject({
    venueFulfilledCount: 0,
    absentFromOpenListCount: 1,
  });
  expect(r.unknownStateCount).toBe(1);
  expect(fetcher.mock.calls[0][0]).toContain("/solana/orders/open?wallet=");
});
it("recognizes a matching Jupiter open order but never case-folds Solana owners", async () => {
  const storage = store([
    row({ provider: "jupiter", maker: sol, orderKey: key }),
  ]);
  const fetcher = vi.fn(async () =>
    response({ wallet: sol, orders: [{ orderKey: key, status: "open" }] }),
  );
  const r = await readAutomaticOrdersReport({
    storage,
    solanaAddress: sol,
    fetcher,
  });
  expect(r.venueEvidence.venueOpenCount).toBe(1);
  await readAutomaticOrdersReport({
    storage,
    solanaAddress: sol.toLowerCase(),
    fetcher,
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("checks the wallet echoed by Jupiter and preserves failure coverage", async () => {
  const r = await readAutomaticOrdersReport({
    storage: store([row({ provider: "jupiter", maker: sol, orderKey: key })]),
    solanaAddress: sol,
    fetcher: async () =>
      response({
        wallet: sol.toLowerCase(),
        orders: [{ orderKey: key, status: "open" }],
      }),
  });
  expect(r.venueEvidence).toBeUndefined();
  expect(r.unknownStateCount).toBe(1);
});
it("aborts an unresponsive venue read after six seconds", async () => {
  vi.useFakeTimers();
  let signal;
  const promise = readAutomaticOrdersReport({
    storage: store([row(keeper)]),
    wallet: { address: owner },
    fetcher: (_url, init) => {
      signal = init.signal;
      return new Promise(() => {});
    },
  });
  await vi.advanceTimersByTimeAsync(6001);
  const r = await promise;
  expect(signal.aborted).toBe(true);
  expect(r.venueReads[0].status).toBe("unavailable");
  expect(vi.getTimerCount()).toBe(0);
});
it("discloses local storage truncation rather than claiming complete coverage", async () => {
  const r = await readAutomaticOrdersReport({
    storage: store(Array.from({ length: 52 }, () => row(keeper))),
  });
  expect(r.truncated).toBe(true);
  expect(r.keeperRecordCount).toBe(50);
});
it.each([null, now - 3 * 3600000, now + 120000])(
  "does not model a selected pool with bad source time %j",
  (observedAt) => {
    const r = poolScenarioReport(
      { observedAt },
      { id: "p", symbol: "ETH", project: "test", apy: 10, tvlUsd: 100 },
      { amount: "2", days: "365" },
    );
    expect(r.charts).toEqual([]);
    expect(r.metrics.some((m) => m.label.includes("scenario gain"))).toBe(
      false,
    );
    expect(r.warnings.join(" ")).toContain("source time");
  },
);
it("the public probe applies time validity rather than only HTTP success", () => {
  expect(
    summarizePublicRead(
      "/api/solana/assets",
      { at: now - 600000, equities: [{ symbol: "A" }] },
      200,
    ).quality,
  ).toBe("unavailable");
});
it("integrates venue diagnostics into the readable report without private identifiers", async () => {
  const r = await readGuidedSurface(
    { category: "signals", action: "automatic", values: {} },
    { tokens: [] },
    {
      loaders: {
        automaticOrders: async () => ({
          dataStatus: "partial",
          venueReads: [{ name: "cow-keeper-status", status: "observed" }],
          venueEvidence: { checkedOrderCount: 1, venueOpenCount: 1 },
        }),
        "verified-product-knowledge": async () => [],
      },
    },
  );
  expect(
    r.presentation.blocks.some((b) => /keeper-status|venueReads/.test(b.title)),
  ).toBe(false);
  expect(r.reads).toContainEqual({
    name: "cow-keeper-status",
    status: "observed",
  });
  expect(
    r.presentation.blocks.some((b) =>
      b.fields.some((f) => f.key === "venueOpenCount"),
    ),
  ).toBe(true);
});
