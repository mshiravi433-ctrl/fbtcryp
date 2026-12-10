import { describe, it, expect } from "vitest";
import {
  positionEvidence,
  lendingEvidence,
  contractEvidence,
  combineAccountEvidence,
  reconcileVerifiedLots,
  sameAccount,
} from "../src/lib/intent-ai/financialAccountEvidence.js";
import { normalizeFinancialPortfolio } from "../src/lib/intent-ai/financialReview.js";
import { runFinancialReview } from "../src/lib/intent-ai/financialReviewRuntime.js";
import {
  buildFinancialStress,
  evidenceBacktest,
  evaluateAllocationPolicy,
  explicitGoalProgress,
  financialAutonomySnapshot,
} from "../src/lib/intent-ai/financialReviewEngines.js";
import { lpSensitivity } from "../src/lib/intelligence/lpModel.js";
const now = Date.UTC(2026, 11, 4, 12),
  DAY = 86400000,
  account = "0x" + "a".repeat(40),
  other = "0x" + "b".repeat(40),
  token = "0x" + "1".repeat(40),
  stable = "0x" + "2".repeat(40);
const row = {
  symbol: "ETH",
  chainId: 1,
  address: token,
  coingeckoId: "ethereum",
  amount: 2,
  priceUsd: 3000,
  valueUsd: 6000,
  priceProvenance: "live",
  balanceFreshness: "live",
};
const snapshot = {
  holdings: [row],
  marketRows: [
    {
      id: "ethereum",
      symbol: "ETH",
      price: 3000,
      dataProvenance: "live",
      lastUpdated: now,
    },
  ],
  dataStatus: "live",
  priceDataStatus: "live",
  fetchedAt: now,
  partial: false,
};
const portfolio = () => normalizeFinancialPortfolio(snapshot, { now });
const position = {
  positionId: "p1",
  symbol: "ETH",
  side: "long",
  notionalUsd: 2000,
  collateralUsd: 500,
  entryPrice: 3000,
  markPrice: 2900,
  leverage: 4,
  health: { liquidationDistancePct: 5, liquidationPrice: 2755 },
  grossPnlUsd: null,
};
const envelope = (positions = [position], patch = {}) => ({
  ok: true,
  data: { provider: "ostium", wallet: account, positions },
  meta: {
    schema: "fbt.futures-positions.v1",
    dataStatus: "live",
    generatedAt: now,
  },
  ...patch,
});
const positionOpts = {
  id: "positions:ostium",
  provider: "ostium",
  account,
  now,
};
const lent = (patch = {}) => ({
  ok: true,
  wallet: account,
  chainId: 1,
  observedAt: now,
  dataStatus: "live",
  account: { totalDebtUsd: 100, totalCollateralUsd: 200, healthFactor: 1.1 },
  ...patch,
});
const lendingOpts = { id: "lending:1", account, chainId: 1, now };
const series = () =>
  Array.from({ length: 70 }, (_, i) => ({
    t: now - (70 - i) * DAY,
    c: 3000 + Math.sin(i / 4) * 400 + i * 3,
  }));
describe("account wiring evidence", () => {
  it("requires matching account, provider, schema and fresh observation", () => {
    expect(positionEvidence(envelope(), positionOpts).status).toBe("observed");
    for (const raw of [
      envelope([], {
        data: { wallet: other, provider: "ostium", positions: [] },
      }),
      envelope([], { meta: { dataStatus: "live", generatedAt: now } }),
      envelope([], {
        meta: {
          schema: "fbt.futures-positions.v1",
          dataStatus: "live",
          generatedAt: now - DAY,
        },
      }),
      { ok: false },
    ])
      expect(positionEvidence(raw, positionOpts).status).toBe("unavailable");
  });
  it("never turns missing PnL or funding into zero or entry price into mark", () => {
    const e = positionEvidence(
      envelope([{ ...position, markPrice: null, grossPnlUsd: null }]),
      positionOpts,
    );
    expect(e.rows[0].markPrice).toBeNull();
    expect(e.rows[0].pnlUsd).toBeNull();
    expect(e.rows[0].fundingUsd).toBeNull();
  });
  it("retains meaningful partial positions while refusing complete leverage scoring", () => {
    const e = positionEvidence(
      envelope([{ ...position, collateralUsd: null, notionalUsd: null }]),
      positionOpts,
    );
    expect(e.rows).toHaveLength(1);
    expect(e.status).toBe("partial");
    expect(
      combineAccountEvidence([e], { portfolio: portfolio() }).leverage.status,
    ).toBe("partial");
  });
  it("distinguishes observed empty positions from a failed venue read", () => {
    const empty = positionEvidence(envelope([]), positionOpts);
    expect(
      combineAccountEvidence([empty], { portfolio: portfolio() }).leverage,
    ).toMatchObject({ status: "read", positions: [] });
    const failed = positionEvidence({ ok: false }, positionOpts);
    expect(
      combineAccountEvidence([empty, failed], { portfolio: portfolio() })
        .leverage.status,
    ).toBe("partial");
  });
  it("requires explicit debt and collateral; missing debt is not debt-free", () => {
    expect(lendingEvidence(lent(), lendingOpts).riskInput.healthFactor).toBe(
      1.1,
    );
    expect(
      lendingEvidence(
        lent({ account: { totalDebtUsd: null, totalCollateralUsd: 200 } }),
        lendingOpts,
      ).status,
    ).toBe("unavailable");
    expect(lendingEvidence(lent({ wallet: other }), lendingOpts).status).toBe(
      "unavailable",
    );
  });
  it("routes account liquidation and loan alerts into combined evidence", () => {
    const a = combineAccountEvidence(
      [
        positionEvidence(envelope(), positionOpts),
        lendingEvidence(lent(), lendingOpts),
      ],
      { portfolio: portfolio() },
    );
    expect(a.alerts.map((v) => v.code)).toEqual([
      "NEAR_LIQUIDATION",
      "LOW_HEALTH_FACTOR",
    ]);
    expect(a.leverage.bookUsd).toBe(6000);
  });
  it("does not soften an unhealthy loan with a mean of healthy chains", () => {
    const a = lendingEvidence(lent(), lendingOpts),
      b = {
        ...a,
        id: "lending:8453",
        chainId: 8453,
        riskInput: { ...a.riskInput, healthFactor: 8 },
      };
    expect(
      combineAccountEvidence([a, b], { portfolio: portfolio() }).lending
        .healthFactor,
    ).toBe(1.1);
    expect(
      combineAccountEvidence([a, { ...b, status: "unavailable" }], {
        portfolio: portfolio(),
      }).lending,
    ).toBeNull();
  });
  it("promotes only matching non-unknown timestamped contract scans", () => {
    const raw = {
      address: token,
      chainId: 1,
      observedAt: now,
      verdict: { unknown: false, score: 85, level: "high", flags: ["mint"] },
    };
    expect(contractEvidence(raw, { row, now }).verdict.score).toBe(85);
    expect(
      contractEvidence({ ...raw, observedAt: now - DAY }, { row, now }).status,
    ).toBe("unavailable");
    expect(
      contractEvidence(
        { ...raw, verdict: { unknown: true, score: 0 } },
        { row, now },
      ).status,
    ).toBe("unavailable");
  });
  it("keeps Solana account case but normalizes EVM address case", () => {
    expect(
      sameAccount(account, account.toUpperCase().replace("0X", "0x")),
    ).toBe(true);
    expect(sameAccount("AbCd", "abcd")).toBe(false);
  });
});
describe("complete scoped ledger reconciliation", () => {
  const lot = (patch = {}) => ({
    id: "l1",
    account,
    chainId: 1,
    address: token,
    symbol: "ETH",
    coingeckoId: "ethereum",
    confirmed: true,
    valuationVerified: true,
    historyStartsAtZero: true,
    txHash: "0x" + "f".repeat(64),
    qty: 2,
    priceUsd: 2500,
    feeUsd: 10,
    side: "buy",
    at: now - DAY,
    ...patch,
  });
  it("reconciles a complete verified lot against the actual holding", () => {
    const p = reconcileVerifiedLots(portfolio(), [lot()], { account, now });
    expect(p.pnlUsd).toBe(990);
    expect(p.rows[0].averageCostUsd).toBe(2505);
    expect(p.realizedPnlUsd).toBe(0);
    expect(p.costCoverage).toBe(1);
  });
  it("never attributes legacy symbol-only lots to this wallet", () => {
    const p = reconcileVerifiedLots(
      portfolio(),
      [{ symbol: "ETH", qty: 2, priceUsd: 1 }],
      { account, now },
    );
    expect(p.pnlUsd).toBeNull();
    expect(p.ledger.legacyUnscopedCount).toBe(1);
  });
  it("rejects wrong owner, unconfirmed, quote-derived, missing-fee or mismatched quantities", () => {
    for (const patch of [
      { account: other },
      { confirmed: false },
      { valuationVerified: false },
      { feeUsd: null },
      { qty: 1 },
      { historyStartsAtZero: false },
      { at: now + DAY },
    ])
      expect(
        reconcileVerifiedLots(portfolio(), [lot(patch)], { account, now })
          .pnlUsd,
      ).toBeNull();
  });
  it("rejects duplicate lots and sells exceeding known inventory", () => {
    expect(
      reconcileVerifiedLots(portfolio(), [lot(), lot()], { account, now })
        .pnlUsd,
    ).toBeNull();
    expect(
      reconcileVerifiedLots(portfolio(), [lot({ side: "sell" })], {
        account,
        now,
      }).pnlUsd,
    ).toBeNull();
  });
  it("calculates average-cost realized PnL only with complete reconciled history", () => {
    const p0 = normalizeFinancialPortfolio(
      { ...snapshot, holdings: [{ ...row, amount: 1, valueUsd: 3000 }] },
      { now },
    );
    const p = reconcileVerifiedLots(
      p0,
      [
        lot(),
        lot({
          id: "sell",
          side: "sell",
          qty: 1,
          priceUsd: 2800,
          feeUsd: 5,
          at: now - 1000,
          historyStartsAtZero: false,
        }),
      ],
      { account, now },
    );
    expect(p.realizedPnlUsd).toBe(290);
    expect(p.rows[0].costUsd).toBe(2505);
  });
});
describe("shared engines consuming account data", () => {
  it("feeds real contract, loan and leverage evidence into the shared risk report and decision", async () => {
    const raw = envelope(),
      loan = lent(),
      scan = {
        address: token,
        chainId: 1,
        observedAt: now,
        verdict: { unknown: false, score: 85, level: "high", flags: ["mint"] },
      };
    const tasks = [
      {
        id: "positions:ostium",
        read: async () => raw,
        normalize: (r) => positionEvidence(r, positionOpts),
      },
      {
        id: "lending:1",
        read: async () => loan,
        normalize: (r) => lendingEvidence(r, lendingOpts),
      },
      {
        id: "contract:1",
        read: async () => scan,
        normalize: (r) => contractEvidence(r, { row, now }),
      },
    ];
    const r = await runFinancialReview({
      context: { wallet: { address: account }, portfolio: snapshot },
      services: { readers: {}, accounts: tasks },
      now,
    });
    expect(
      r.risk.families.find((f) => f.id === "leverage").score,
    ).not.toBeNull();
    expect(r.risk.families.find((f) => f.id === "defi").score).toBeGreaterThan(
      0,
    );
    expect(
      r.risk.families.find((f) => f.id === "smartContract").score,
    ).toBeGreaterThan(0);
    expect(r.decision.reasons).toContain("ACCOUNT_RISK_ALERT");
    expect(r.stress.positionShocks[0].liquidatedUnderAssumption).toBe(true);
    expect(r.portfolio.totalValueUsd).toBe(6000);
    expect(r.execution.canExecute).toBe(false);
  });
  it("isolates a timed-out account read from successfully measured accounts", async () => {
    const r = await runFinancialReview({
      context: { portfolio: snapshot },
      services: {
        readers: {},
        accounts: [
          {
            id: "positions:ostium",
            read: () => new Promise(() => {}),
            normalize: (r) => positionEvidence(r, positionOpts),
          },
          {
            id: "lending:1",
            read: async () => lent(),
            normalize: (r) => lendingEvidence(r, lendingOpts),
          },
        ],
      },
      timeoutMs: 10,
      now,
    });
    expect(r.accounts.sources[0].status).toBe("timeout");
    expect(r.accounts.lending.totalDebtUsd).toBe(100);
    expect(r.accounts.leverage.status).toBe("partial");
  });
  it("runs stress scenarios with explicit fixed assumptions and no invented history", () => {
    const s = buildFinancialStress({
      portfolio: portfolio(),
      history: {},
      accounts: { positions: [] },
    });
    expect(s.scenarios.length).toBe(4);
    expect(s.scenarios.every((s) => s.notAForecast)).toBe(true);
    expect(s.assumptions).toContain("fixed-bucket-betas-not-measured-betas");
  });
  it("backtests the actual shared strategy only with complete contiguous closes and explicit costs", () => {
    expect(
      evidenceBacktest({
        series: series(),
        capitalUsd: 1000,
        feeBps: null,
        slippageBps: 10,
        now,
      }).ok,
    ).toBe(false);
    const b = evidenceBacktest({
      series: series(),
      capitalUsd: 1000,
      feeBps: 10,
      slippageBps: 10,
      now,
    });
    expect(b.ok).toBe(true);
    expect(b.isSimulation).toBe(true);
    expect(b.timeframe).toBe("daily");
    expect(Number.isFinite(b.benchmark.finalUsd)).toBe(true);
    expect(b.canExecute).toBe(false);
  });
  it("does not fabricate or align by index a missing, gapped, stale or duplicate daily history", () => {
    for (const s of [
      [],
      series().filter((_, i) => i !== 40),
      series().map((p) => ({ ...p, t: p.t - 20 * DAY })),
      [...series(), series()[0]],
    ])
      expect(
        evidenceBacktest({
          series: s,
          capitalUsd: 1000,
          feeBps: 0,
          slippageBps: 0,
          now,
        }).ok,
      ).toBe(false);
  });
  it("checks cap on economic assets across chains and explicit reserve floor", () => {
    const p = normalizeFinancialPortfolio(
      {
        ...snapshot,
        holdings: [
          { ...row, valueUsd: 3000 },
          { ...row, chainId: 8453, valueUsd: 3000 },
          {
            ...row,
            symbol: "USDC",
            address: stable,
            coingeckoId: "usd-coin",
            valueUsd: 4000,
            amount: 4000,
            priceUsd: 1,
          },
        ],
        marketRows: [
          ...snapshot.marketRows,
          { id: "usd-coin", dataProvenance: "live", lastUpdated: now },
        ],
      },
      { now },
    );
    const targets = Object.fromEntries(
      p.rows.map((r, i) => [r.key, [30, 30, 40][i]]),
    );
    const policy = evaluateAllocationPolicy(p, targets, {
      maxAssetPct: 50,
      minReservePct: 50,
      reserveKeys: [p.rows[2].key],
    });
    expect(policy.compliant).toBe(false);
    expect(policy.violations.map((v) => v.code)).toEqual([
      "ASSET_CAP",
      "RESERVE_FLOOR",
    ]);
  });
  it("never automatically assigns portfolio capital to every device goal or converts FX", () => {
    const goal = {
      id: "g",
      targetAmount: 2000,
      startingCapital: 1000,
      currency: "EUR",
      targetDate: now + 30 * DAY,
    };
    expect(explicitGoalProgress(goal, { now }).ok).toBe(false);
    const p = explicitGoalProgress(goal, { allocatedValue: 1200, now });
    expect(p.targetProgressPct).toBe(60);
    expect(p.remainingAmount).toBe(800);
    expect(p.currency).toBe("EUR");
    expect(p.remainingUsd).toBeUndefined();
    expect(p.notProfit).toBe(true);
  });
  it("sanitizes local automation state without carrying executors, signers or arbitrary fields", () => {
    const state = financialAutonomySnapshot({
      snapshot: () => ({
        mode: "LIVE",
        running: true,
        signer: "DO_NOT_COPY",
        pendingRuns: [{}],
        automations: [
          {
            id: "a",
            strategyId: "ema-cross",
            asset: "ETH",
            stakeUsd: 20,
            active: true,
            secret: "DO_NOT_COPY",
          },
        ],
      }),
      rules: { maxDailyLossPct: 5 },
    });
    expect(JSON.stringify(state)).not.toContain("DO_NOT_COPY");
    expect(state.requiresWalletSignature).toBe(true);
    expect(state.canExecute).toBe(false);
  });
  it("computes LP sensitivity with the same 50/50 formula and keeps unknown costs unknown", () => {
    const p = lpSensitivity({ capitalUsd: 1000, relativePriceRatio: 4 });
    expect(p.ilPct).toBeCloseTo(-20);
    expect(p.holdValueUsd).toBe(2500);
    expect(p.lpValueUsd).toBe(2000);
    expect(p.netAfterCostsUsd).toBeNull();
    expect(p.canExecute).toBe(false);
    expect(lpSensitivity({ capitalUsd: 1000, relativePriceRatio: 0 }).ok).toBe(
      false,
    );
  });
});

it("hands complete fresh wallet evidence to the existing trade-risk snapshot without granting execution", async () => {
  let payload = null;
  const r = await runFinancialReview({
    context: { wallet: { address: account }, portfolio: snapshot },
    services: {
      readers: {},
      persistRiskBook: async (data) => {
        payload = data;
        return true;
      },
    },
    now,
  });
  expect(payload.address).toBe(account);
  expect(payload.at).toBe(now);
  expect(payload.total).toBe(6000);
  expect(r.riskHandoff).toMatchObject({ written: true, canAuthorize: false });
});
it("never publishes a priced subtotal as the execution comparison capital", async () => {
  let called = false;
  const r = await runFinancialReview({
    context: {
      wallet: { address: account },
      portfolio: { ...snapshot, partial: true },
    },
    services: {
      readers: {},
      persistRiskBook: async () => {
        called = true;
      },
    },
    now,
  });
  expect(called).toBe(false);
  expect(r.riskHandoff.written).toBe(false);
});
it("promotes only verified paired-swap consensus and binds the held token by contract and chain", async () => {
  const raw = {
    dataStatus: "observed",
    indexedAt: now,
    consensus: [
      {
        chain: 1,
        token,
        symbol: "ETH",
        confidence: 90,
        swaps: 4,
        independentVotes: 3,
        independentSellers: 3,
        netFlowUsd: -1000,
        signal: "DISTRIBUTION",
        lastAt: now,
      },
    ],
  };
  const r = await runFinancialReview({
    context: { portfolio: snapshot },
    services: { readers: { smartMoney: async () => raw } },
    now,
  });
  expect(r.smartMoney.rows[0].holdingKeys).toEqual([r.portfolio.rows[0].key]);
  expect(r.sources.find((s) => s.id === "smartMoney").status).toBe("observed");
  expect(r.decision.reasons).toContain("VERIFIED_HELD_ASSET_DISTRIBUTION");
  expect(r.execution.canExecute).toBe(false);
});

it("keeps explicitly partial balance state out of complete capital even if a partial flag is missing", () => {
  expect(
    normalizeFinancialPortfolio(
      { ...snapshot, dataStatus: "partial", partial: undefined },
      { now },
    ).totalValueUsd,
  ).toBeNull();
});
it("never grades missing liquidation distance and unknown total capital as zero leverage risk", () => {
  const e = positionEvidence(
    envelope([{ ...position, health: undefined }]),
    positionOpts,
  );
  const accounts = combineAccountEvidence([e], {
    portfolio: { totalValueUsd: null },
  });
  expect(accounts.leverage.status).toBe("partial");
});
it("recognizes a successfully read empty device-goal collection instead of claiming a connection failure", async () => {
  const { deviceCollectionEvidence } =
    await import("../src/lib/intent-ai/financialAccountEvidence.js");
  const r = await runFinancialReview({
    context: { portfolio: snapshot },
    services: {
      readers: {},
      accounts: [
        {
          id: "device-goals",
          read: async () => ({ ok: true, data: [], goals: [] }),
          normalize: (raw) =>
            deviceCollectionEvidence(raw, {
              id: "device-goals",
              field: "goals",
              now,
            }),
        },
      ],
    },
    now,
  });
  expect(r.accounts.sources[0].status).toBe("observed");
  expect(r.accounts.goals).toEqual([]);
});
it("never converts loyalty points into wallet capital or a withdrawable token balance", async () => {
  const { rewardEvidence } =
    await import("../src/lib/intent-ai/financialAccountEvidence.js");
  const evidence = rewardEvidence(
    {
      ok: true,
      data: { points: 1000, fbt: { balance: 1000, tokenLaunched: false } },
      meta: { schema: "fbt.rewards.v1" },
    },
    { now },
  );
  expect(evidence.points).toBe(1000);
  expect(evidence.cashValueUsd).toBeNull();
  expect(evidence.withdrawableValueUsd).toBeNull();
  expect(evidence.tokenLaunched).toBe(false);
});
