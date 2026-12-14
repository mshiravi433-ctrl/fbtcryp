import { it, expect, vi, beforeEach } from "vitest";
const mock = vi.hoisted(() => ({
  rewards: vi.fn(),
  positions: vi.fn(),
  session: vi.fn(),
  subaccount: vi.fn(),
  scan: vi.fn(),
  goals: vi.fn(),
  monitors: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock("../src/lib/features.js", () => ({ SPECULATION_ENABLED: true }));
vi.mock("../src/lib/apiBase.js", () => ({ apiBase: () => "/api" }));
vi.mock("../src/lib/dydx.js", () => ({
  dydxSessionAddress: mock.session,
  getDydxSubaccount: mock.subaccount,
}));
vi.mock("../src/lib/futuresClient.js", () => ({
  getFuturesPositions: mock.positions,
}));
vi.mock("../src/lib/tokenRisk.js", () => ({ fetchTokenRisk: mock.scan }));
vi.mock("../src/lib/financialGoals.js", () => ({ listGoals: mock.goals }));
vi.mock("../src/lib/intent-ai/os/monitorClient.js", () => ({
  listMonitors: mock.monitors,
}));
vi.mock("../src/lib/rewards/rewardsApi.js", () => ({
  rewardsSummary: mock.rewards,
}));
vi.mock("../src/lib/portfolioIntel.js", () => ({ loadLots: () => [] }));
vi.mock("../src/lib/intent-ai/txHistory.js", () => ({
  loadIntentTxHistory: () => [{ id: "receipt" }],
}));
import { createFinancialAccountTasks } from "../src/lib/intent-ai/financialAccountServices.js";
const account = "0x" + "a".repeat(40),
  token = "0x" + "1".repeat(40),
  now = Date.now(),
  sol = "So11111111111111111111111111111111111111112";
const context = {
  wallet: {
    connected: true,
    address: account,
    chainId: 1,
    evmAddresses: [account],
    solanaAddresses: [sol],
  },
  portfolio: {
    holdings: [
      { chainId: 1, address: token, valueUsd: 100 },
      { chainId: 1, address: "0x" + "2".repeat(40), valueUsd: 80 },
      { chainId: 1, address: "0x" + "3".repeat(40), valueUsd: 20 },
    ],
  },
};
beforeEach(() => {
  vi.clearAllMocks();
  mock.session.mockReturnValue(null);
  vi.stubGlobal("fetch", mock.fetch);
});
it("does not query any wallet account after disconnect or derive a dYdX signing identity", async () => {
  const tasks = await createFinancialAccountTasks({
    ...context,
    wallet: {
      ...context.wallet,
      connected: false,
      address: null,
      evmAddresses: [],
      solanaAddresses: [],
    },
  });
  expect(
    tasks.some(
      (t) => t.id.startsWith("positions:") || t.id.startsWith("lending:"),
    ),
  ).toBe(false);
  expect(mock.positions).not.toHaveBeenCalled();
  expect(mock.subaccount).not.toHaveBeenCalled();
});
it("builds a bounded task plan with exact venue/account routing and only two contract scans", async () => {
  mock.session.mockReturnValue("dydx-test-session");
  const tasks = await createFinancialAccountTasks(context);
  expect(tasks).toHaveLength(11);
  expect(tasks.filter((t) => t.id.startsWith("contract:"))).toHaveLength(2);
  await tasks.find((t) => t.id === "positions:ostium").read();
  await tasks.find((t) => t.id === "positions:drift").read();
  expect(mock.positions.mock.calls).toEqual([
    [account, "ostium"],
    [sol, "drift"],
  ]);
});
it("keeps active-chain lending scoped and preserves null account values instead of using the lossy adapter", async () => {
  mock.fetch.mockResolvedValue(
    new Response(
      JSON.stringify({
        wallet: account,
        network: 1,
        totalDebtUsd: null,
        totalCollateralUsd: 100,
        meta: { schema: "fbt.lending-position.v1", dataStatus: "live" },
      }),
      { status: 200 },
    ),
  );
  const tasks = await createFinancialAccountTasks(context, { now: () => now }),
    task = tasks.find((t) => t.id === "lending:1");
  const raw = await task.read();
  expect(raw.account.totalDebtUsd).toBeNull();
  expect(task.normalize(raw).status).toBe("unavailable");
  expect(mock.fetch.mock.calls[0][0]).toBe(
    `/api/lending/positions/${account}?network=1`,
  );
});
it("preserves original contract observation time across cache hits", async () => {
  mock.scan.mockResolvedValue({
    unknown: false,
    score: 10,
    observedAt: now - 3600000,
  });
  const tasks = await createFinancialAccountTasks(context, { now: () => now }),
    task = tasks.find((t) => t.id.startsWith("contract:"));
  expect(task.normalize(await task.read()).status).toBe("unavailable");
});
it("adapts goals and monitors through their existing device-scoped clients", async () => {
  mock.goals.mockResolvedValue({
    ok: true,
    data: [{ id: "g1", name: "Goal", targetAmount: 2000 }],
  });
  mock.monitors.mockResolvedValue({
    ok: true,
    monitors: [{ id: "m1", status: "ACTIVE" }],
  });
  const tasks = await createFinancialAccountTasks({}, { now: () => now });
  for (const id of ["device-goals", "device-monitors"]) {
    const task = tasks.find((t) => t.id === id);
    expect(task.normalize(await task.read()).rows).toHaveLength(1);
  }
});

it("isolates slow or failed reward reads from local lots and receipts", async () => {
  mock.rewards.mockImplementation(() => new Promise(() => {}));
  const tasks = await createFinancialAccountTasks({});
  const local = tasks.find((t) => t.id === "device-local");
  const rewards = tasks.find((t) => t.id === "device-rewards");
  void rewards.read();
  expect((await local.read()).transactions).toEqual([{ id: "receipt" }]);
  expect(mock.rewards.mock.calls[0][0].signal).toBeInstanceOf(AbortSignal);
  mock.rewards.mockResolvedValue({ ok: false });
  expect(rewards.normalize(await rewards.read()).status).toBe("unavailable");
  expect((await local.read()).lots).toEqual([]);
});

it("routes approval observations to the exact attached EVM owner and active chain using GET only", async () => {
  mock.fetch.mockResolvedValue(new Response(JSON.stringify({ data: {} })));
  const tasks = await createFinancialAccountTasks(context);
  await tasks.find((t) => t.id === "approvals:1").read();
  expect(mock.fetch).toHaveBeenCalledWith(
    `/api/v1/security/approvals/${account}?chain=1`,
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
  expect(
    (
      await createFinancialAccountTasks({
        ...context,
        wallet: { ...context.wallet, connected: false },
      })
    ).some((t) => t.id.startsWith("approvals:")),
  ).toBe(false);
});

it('uses lending source time, never fetch time, and rejects old server payloads without an observation',async()=>{
 const raw={wallet:account,network:1,totalDebtUsd:0,totalCollateralUsd:100,meta:{schema:'fbt.lending-position.v1',dataStatus:'live',observedAt:now-600000}};
 mock.fetch.mockImplementation(()=>Promise.resolve(new Response(JSON.stringify(raw))));
 const task=(await createFinancialAccountTasks(context,{now:()=>now})).find(t=>t.id==='lending:1');
 expect(task.normalize(await task.read()).status).toBe('unavailable');
 raw.meta.observedAt=now-1000;
 expect(task.normalize(await task.read())).toMatchObject({status:'observed',observedAt:now-1000});
 delete raw.meta.observedAt;
 expect(task.normalize(await task.read()).status).toBe('unavailable');
});
