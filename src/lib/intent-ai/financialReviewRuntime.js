import { observePortfolioValue, buildPortfolioActions } from './portfolioResearch.js';
import { financialCapabilityAudit } from "./financialCapabilityAudit.js";
import { runFinancialIntelligence } from "./financialIntelligenceBridge.js";
import { verifiedSignals } from "../smartMoneyEvidence.js";
import { sameAccount } from "./financialAccountEvidence.js";
import {
  buildFinancialStress,
  financialAutonomySnapshot,
} from "./financialReviewEngines.js";
export { financialAutonomySnapshot };
import {
  combineAccountEvidence,
  reconcileVerifiedLots,
} from "./financialAccountEvidence.js";
import { parseFinancialReviewAssumptions } from "./financialReviewRequest.js";
import {
  FINANCIAL_REVIEW_SCHEMA,
  finite,
  normalizeFinancialPortfolio,
  portfolioShock,
  alignedHistory,
  financialDecision,
  transferScenario,
  rebalancePreview,
  compareFinancialReviews,
  financialExposures,
} from "./financialReview.js";
import { createEcosystemReader } from "../strategyBrain/ecosystemState.js";
import { buildRiskReport } from "../risk/riskEngine.js";
import { buildPerformance } from "../intelligence/performance.js";
import { scanOpportunities } from "../intelligence/opportunities.js";

const rowsOf = (d) =>
  Array.isArray(d)
    ? d
    : Array.isArray(d?.rows)
      ? d.rows
      : Array.isArray(d?.items)
        ? d.items
        : [];
const stamp = (v) => {
  if (typeof v === "string" && !/^\d+$/.test(v)) {
    const n = Date.parse(v);
    return Number.isFinite(n) ? n : null;
  }
  return finite(v);
};
const fresh = (t, now, age) => t != null && t <= now + 60000 && now - t <= age;
export function observedMarkets(rows, now = Date.now()) {
  return rows.filter(
    (r) =>
      ["live", "live-bff"].includes(r.dataProvenance) &&
      fresh(
        stamp(r.lastUpdated ?? r.updatedAt ?? r.last_updated),
        now,
        300000,
      ) &&
      finite(r.price ?? r.current_price) > 0,
  );
}
function source(id, status, at, quoteAt = null, reason = null, count = 0) {
  return { id, status, readAt: at, observedAt: quoteAt, reason, count };
}
async function defaultServices(context, runtimeState) {
  const { createChatEcosystemReaders } =
    await import("../strategyBrain/chatBridge.js");
  const readers = createChatEcosystemReaders({ context });
  readers.smartMoney = async () => {
    const { fetchIntelligence } = await import("../smartMoneyClient.js");
    return fetchIntelligence("24h", AbortSignal.timeout(6000), {
      includePrices: false,
    });
  };
  const { apiBase } = await import("../apiBase.js");
  return {
    readers,
    research: {
      markets: async () =>
        (await import("../api.js")).getMarkets({ perPage: 40 }),
      advisory: async (input) =>
        (await import("../aiGatewayClient.js")).executeAiGatewayChat(input),
    },
    persistRiskBook: async (data) =>
      (await import("../risk/bookSnapshot.js")).writeBookSnapshot(data),
    accounts: await (
      await import("./financialAccountServices.js")
    ).createFinancialAccountTasks(context, { runtimeState }),
    gateway: async () => {
      const res = await fetch(`${apiBase()}/v1/ai/gateway/health`, {
        signal: AbortSignal.timeout(6500),
      });
      if (!res.ok) throw Error("GATEWAY_HEALTH_UNAVAILABLE");
      return res.json();
    },
    history: async (id) => {
      const res = await fetch(
        `${apiBase()}/scenario/daily/${encodeURIComponent(id)}?reading=1`,
        { signal: AbortSignal.timeout(6500) },
      );
      if (!res.ok || res.headers.get("x-data-stale") === "1")
        throw Error("HISTORY_UNAVAILABLE_OR_STALE");
      const d = await res.json();
      return Array.isArray(d.series) ? d.series.slice(-90) : [];
    },
    yields: async () => {
      const { getYields } = await import("../yields.js");
      return getYields({ timeout: 6500 });
    },
    news: async () => {
      const { getNews } = await import("../news.js");
      return getNews({
        coins: (context.portfolio?.holdings || [])
          .map((r) => r.coingeckoId)
          .filter(Boolean),
      });
    },
  };
}
export async function runFinancialReview({
  context = {},
  services = null,
  now = Date.now(),
  timeoutMs = 6500,
  request = "",
  previous = null,
  runtimeState = null,
  locale = "en",
  cortexTick = null,
} = {}) {
  const wallStart = Date.now();
  const readClock = () => now + Date.now() - wallStart;
  let portfolio = normalizeFinancialPortfolio(context.portfolio || {}, {
    now,
  });
  const sources = [
    source(
      "wallet-portfolio",
      portfolio.complete ? "observed" : portfolio.rows.some(r => r.valueUsd != null) ? "unverified" : "unavailable",
      now,
      portfolio.at,
      portfolio.complete ? null : "INCOMPLETE_OR_UNPRICED",
      portfolio.rows.length,
    ),
  ];
  const markets = observedMarkets(context.portfolio?.marketRows || [], now);
  sources.push(
    source(
      "market-quotes",
      markets.length ? "observed" : "unavailable",
      now,
      markets.length
        ? Math.min(
            ...markets.map((m) =>
              stamp(m.lastUpdated ?? m.updatedAt ?? m.last_updated),
            ),
          )
        : null,
      "QUOTE_TIME_NOT_FETCH_TIME",
      markets.length,
    ),
  );
  const svc = services || (await defaultServices(context, runtimeState));
  // Public market readers are discovery only. Their nonempty result is NOT
  // promoted to current wallet positions, executable quotes or fresh evidence.
  const publicDomains = [
    "stocks",
    "forex",
    "commodities",
    "futures",
    "dydx",
    "smartMoney",
    "whales",
    "macro",
  ];
  const readers = Object.fromEntries(
    publicDomains
      .filter((k) => svc.readers?.[k])
      .map((k) => [k, svc.readers[k]]),
  );
  if (svc.gateway) readers["ai-gateway"] = svc.gateway;
  readers.lending = svc.yields || (() => null);
  readers.news = svc.news || (() => null);
  // History requests are limited to the four largest identified assets. No
  // symbol guessing or generated candles when identity/history is absent.
  const historyRows = [...portfolio.rows]
    .filter(
      (r) => r.valueUsd > 0 && /^[a-z0-9-]{2,80}$/.test(r.coingeckoId || ""),
    )
    .sort((a, b) => b.valueUsd - a.valueUsd)
    .slice(0, 4);
  const histIds = [...new Set(historyRows.map((r) => r.coingeckoId))];
  for (const id of histIds)
    readers[`history-${id}`] = () => (svc.history ? svc.history(id) : null);
  const accountTasks = (svc.accounts || []).slice(0, 16);
  for (const task of accountTasks) readers[task.id] = task.read;
  const only = [
    ...accountTasks.map((t) => t.id),
    ...publicDomains,
    "ai-gateway",
    "lending",
    "news",
    ...histIds.map((id) => `history-${id}`),
  ];
  const state = await createEcosystemReader({
    readers,
    timeoutMs,
    concurrency: 4,
    maxRows: 120,
    // 16 account tasks + 8 public domains + gateway/yield/news + 4 histories.
    // Keep the same concurrency/timeouts; do not silently drop price history
    // or gateway attribution after adding explicitly selected chain readers.
    maxDomains: 32,
    cacheTtlMs: 0,
    now: readClock,
  }).read({ only });
  const accountSources = accountTasks.map((task) => {
    const result = state.domains[task.id];
    if (!["live", "empty"].includes(result?.status))
      return {
        id: task.id,
        status:
          result?.status === "empty"
            ? "unavailable"
            : result?.status || "unavailable",
        reason: result?.reason || "ACCOUNT_EVIDENCE_MISSING",
        rows: [],
        complete: false,
        readAt: result?.fetchedAt || readClock(),
        observedAt: null,
      };
    try {
      return task.normalize(result.data);
    } catch {
      return {
        id: task.id,
        status: "unavailable",
        reason: "INVALID_ACCOUNT_EVIDENCE",
        rows: [],
        complete: false,
        observedAt: null,
      };
    }
  });
  const accounts = combineAccountEvidence(accountSources, { portfolio });
  portfolio = reconcileVerifiedLots(portfolio, accounts.lots, {
    account: context.wallet?.address,
    now,
  });
  sources.push(
    ...accountSources.map((s) =>
      source(
        s.id,
        s.status,
        s.readAt,
        s.observedAt,
        s.reason || s.scope,
        s.rows?.length || 0,
      ),
    ),
  );
  const gatewayRaw = state.domains["ai-gateway"]?.data;
  const gateway = {
    reachable: gatewayRaw?.ok === true,
    healthyExternalCount: finite(gatewayRaw?.summary?.healthy),
    untestedCount: finite(gatewayRaw?.summary?.untested),
    servingFrom: (gatewayRaw?.summary?.servingFrom || [])
      .filter((s) => typeof s === "string")
      .slice(0, 8),
    inferenceRequested: false,
    providerFailures: (gatewayRaw?.providers || [])
      .filter((p) => p.reasonCode)
      .slice(0, 8)
      .map((p) => ({ provider: p.id, code: p.reasonCode })),
    serverCortex: gatewayRaw?.summary?.cortexBridge?.available === true,
  };
  sources.push(
    source(
      "ai-gateway",
      gateway.reachable ? "local" : "unavailable",
      now,
      null,
      gateway.reachable
        ? "HEALTH_ONLY_NOT_AN_INFERENCE_TEST"
        : "GATEWAY_HEALTH_NOT_AVAILABLE",
    ),
  );
  const byKey = {};
  for (const r of historyRows) {
    const d = state.domains[`history-${r.coingeckoId}`];
    if (d?.status === "live") byKey[r.key] = rowsOf(d.data);
  }
  const history = alignedHistory(portfolio, byKey, { now });
  for (const id of histIds) {
    const d = state.domains[`history-${id}`],
      rows = rowsOf(d?.data),
      last = rows
        .map((p) => stamp(p.t))
        .filter((t) => t != null)
        .sort((a, b) => b - a)[0];
    sources.push(
      source(
        `history-${id}`,
        d?.status === "live" && fresh(last, now, 2 * 86400000)
          ? "observed"
          : d?.status === "live"
            ? "unverified"
            : d?.status || "unavailable",
        now,
        last,
        d?.reason || null,
        rows.length,
      ),
    );
  }
  const flowRead = state.domains.smartMoney;
  const flowVerified = verifiedSignals(flowRead?.data, { now });
  const smartMoney = {
    status: flowVerified.dataStatus,
    rows: flowVerified.rows.slice(0, 30).map((row) => ({
      chain: row.chain,
      token: row.token,
      signal: row.signal,
      netFlowUsd: row.netFlowUsd,
      confidence: row.confidence,
      lastAt: row.lastAt,
      holdingKeys: portfolio.rows
        .filter(
          (h) =>
            String(h.chainId) ===
              (String(row.chain) === "solana" ? "501" : String(row.chain)) &&
            sameAccount(h.address, row.token),
        )
        .map((h) => h.key),
    })),
    scope: "verified-paired-swaps-only; not-all-whales-or-exchange-transfers",
  };
  for (const id of publicDomains) {
    const d = state.domains[id];
    sources.push(
      source(
        id,
        d?.status === "live"
          ? "unverified"
          : d?.status === "empty"
            ? "unavailable"
            : d?.status || "unavailable",
        now,
        null,
        d?.reason ||
          (d?.status === "live"
            ? "PUBLIC_DISCOVERY_NOT_ACCOUNT_OR_VALIDATED_QUOTE"
            : "NO_VALIDATED_DATA"),
        d?.rowCount || 0,
      ),
    );
  }
  if (smartMoney.rows.length) {
    const flowSource = sources.find((s) => s.id === "smartMoney");
    flowSource.status = "observed";
    flowSource.observedAt =
      flowRead.data?.verified?.indexedAt ?? flowRead.data?.indexedAt ?? null;
    flowSource.reason = "VERIFIED_PAIRED_SWAPS_NOT_TRADING_AUTHORITY";
    flowSource.count = smartMoney.rows.length;
  }
  const yd = state.domains.lending,
    feed = yd?.data;
  const yieldFresh =
    feed?.freshness === "FRESH" &&
    fresh(stamp(feed?.at ?? feed?.updatedAt ?? feed?.fetchedAt), now, 3600000);
  const pools = yieldFresh
    ? (feed.venues || feed.pools || [])
        .filter(
          (p) => p.freshness === "FRESH" && finite(p.apy ?? p.apyBase) != null,
        )
        .slice(0, 15)
        .map((p) => ({
          id: String(p.id || p.pool || p.venue),
          symbol: String(p.symbol || ""),
          venue: String(p.venue || p.project || ""),
          apyPct: finite(p.apy ?? p.apyBase),
          tvlUsd: finite(p.tvlUsd),
          chainId: p.chainId ?? p.chain ?? null,
          lockDays: finite(p.lockDays),
          netYieldUsd: null,
          exitCostUsd: null,
          executable: false,
        }))
    : [];
  sources.push(
    source(
      "yield-feed",
      pools.length ? "observed" : "unavailable",
      now,
      stamp(feed?.at ?? feed?.updatedAt ?? feed?.fetchedAt),
      pools.length
        ? "VARIABLE_GROSS_APY_NOT_NET_RETURN"
        : "FRESH_TIMESTAMPED_FEED_REQUIRED",
      pools.length,
    ),
  );
  const newsData = state.domains.news?.data,
    newsAt = stamp(newsData?.at);
  const dedup = new Set(),
    news = [];
  if (newsData?.stale !== true && fresh(newsAt, now, 86400000))
    for (const n of newsData.items || []) {
      const url = String(n.url || n.link || "");
      if (!/^https:\/\//.test(url) || dedup.has(url)) continue;
      const published = stamp(
        n.publishedAt ?? n.pubDate ?? n.date ?? n.ts ?? n.at,
      );
      if (!fresh(published, now, 2 * 86400000)) continue;
      dedup.add(url);
      const text = String(n.title || "").slice(0, 240);
      const affected = portfolio.rows
        .filter(
          (r) =>
            r.symbol.length >= 3 &&
            new RegExp(
              `(?:^|[^a-z])${r.symbol.replace(/[^a-z0-9]/gi, "")}(?:[^a-z]|$)`,
              "i",
            ).test(text),
        )
        .map((r) => r.key);
      news.push({
        title: text,
        url,
        publishedAt: published,
        affected,
        verification: "source-reported; not independently corroborated",
        impact: "unknown",
      });
      if (news.length >= 6) break;
    }
  sources.push(
    source(
      "news",
      news.length ? "observed" : "unavailable",
      now,
      newsAt,
      news.length
        ? "HEADLINES_NOT_VERIFIED_CAUSAL_EFFECTS"
        : "NO_CURRENT_TIMESTAMPED_HEADLINES",
      news.length,
    ),
  );
  const holdings = portfolio.rows
    .filter((r) => r.valueUsd != null)
    .map((r) => ({
      ...r,
      value: r.valueUsd,
      weight: r.weightPct,
      price: r.priceUsd,
    }));
  // Shared risk uses symbol-based market lookup internally. Exclude ambiguous
  // symbols and require exact provider id before handing history/quotes to it.
  const symbols = new Map();
  for (const r of holdings)
    symbols.set(r.symbol, (symbols.get(r.symbol) || 0) + 1);
  const riskMarkets = markets.filter((m) =>
    holdings.some((r) => r.coingeckoId === m.id && symbols.get(r.symbol) === 1),
  );
  const performance = buildPerformance({
    rows: holdings,
    markets,
    // The same identified asset on several chains is not a ticker collision.
    // Match each holding by provider ID; never fall back to another same-symbol asset.
    exactIdsOnly: true,
  });
  const correlation = history.pairs.length
    ? {
        pairs: history.pairs,
        average:
          history.pairs.reduce((a, p) => a + p.r, 0) / history.pairs.length,
        sufficient: historyRows.map((r) => r.key),
      }
    : null;
  const exposures = financialExposures(portfolio);
  const intel = holdings.length
    ? {
        total: portfolio.pricedSubtotalUsd,
        topShare: exposures.assets[0]?.weightPct ?? null,
        rows: holdings,
        chainAllocation: exposures.chains,
        partial: !portfolio.complete,
      }
    : null;
  const risk = buildRiskReport({
    holdings,
    intel,
    markets: riskMarkets,
    correlation,
    scans: accounts.scans,
    lending: accounts.lending,
    leverage: accounts.leverage,
    chainReads: context.portfolio?.chains || [],
    now,
  });
  sources.push(
    source(
      "shared-risk-engine",
      "local",
      now,
      portfolio.at,
      "MEASURED_FAMILIES_ONLY",
      risk.score.measured || 0,
    ),
  );
  const opportunities = scanOpportunities({ markets, now, limit: 6 });
  sources.push(
    source(
      "shared-opportunity-engine",
      "local",
      now,
      null,
      "DISCOVERY_NOT_TRADE_SIGNAL",
      opportunities.opportunities.length,
    ),
  );
  let riskHandoff = {
    written: false,
    canAuthorize: false,
    scope: "wallet-allocation-comparison-only",
  };
  if (
    portfolio.complete &&
    /^0x[a-fA-F0-9]{40}$/.test(context.wallet?.address || "") &&
    svc.persistRiskBook
  ) {
    try {
      riskHandoff.written =
        (await svc.persistRiskBook({
          address: context.wallet.address,
          rows: holdings,
          markets: riskMarkets,
          total: portfolio.totalValueUsd,
          at: portfolio.at,
        })) === true;
    } catch {
      /* persistence never grants authority or breaks the report */
    }
  }
  const stress = buildFinancialStress({
    portfolio,
    markets: riskMarkets,
    history,
    accounts,
  });
  const backtestSeries = historyRows.slice(0, 2).map((row) => ({
    key: row.key,
    symbol: row.symbol,
    chainId: row.chainId,
    series: (byKey[row.key] || []).slice(-90).map((p) => ({ t: p.t, c: p.c })),
  }));
  const scenarios = [-20, -10, 10].map((allPct) => ({
    label: `${allPct}%`,
    ...portfolioShock(portfolio, { allPct }),
  }));
  const assumptions = parseFinancialReviewAssumptions(request, portfolio);
  const requestedScenario = assumptions.hasShock
    ? portfolioShock(portfolio, {
        shocks: assumptions.shocks,
        allPct: assumptions.allPct,
      })
    : null;
  const requestedTransfer = assumptions.transferSpec
    ? transferScenario(portfolio, assumptions.transferSpec)
    : null;
  const requestedRebalance = Object.keys(assumptions.targets).length
    ? rebalancePreview(portfolio, { targets: assumptions.targets })
    : null;
  const decision = financialDecision({
    portfolio,
    risk,
    opportunities,
    sources,
    scenario: scenarios[0],
  });
  decision.accountAlerts = accounts.alerts;
  if (
    smartMoney.rows.some(
      (row) => row.holdingKeys.length && row.signal === "DISTRIBUTION",
    )
  )
    decision.reasons.push("VERIFIED_HELD_ASSET_DISTRIBUTION");
  if (accounts.alerts.length) decision.reasons.push("ACCOUNT_RISK_ALERT");
  const missingCapabilities = [
    "account futures positions / liquidation / funding",
    "wallet transaction ledger and verified average cost",
    "contract / bridge / approval scan",
    "LP impermanent loss and redeemability",
    "all-in fees / gas / slippage / tax",
    "personal risk policy and target allocation",
    "benchmarks and actual account return history",
    "broker stock / ETF ownership (not token or derivative)",
    "reward withdrawability and cash value",
    "signed limited automation mandate and kill-switch validation",
  ];
  const intelligence = await runFinancialIntelligence({
    request,
    locale,
    cortexTick,
    markets: svc.research?.markets,
    send: svc.research?.advisory,
    now: readClock(),
  });
  gateway.inferenceRequested = intelligence.inferenceRequested;
  gateway.externalAnswered =
    intelligence.advisory.status === "observed" &&
    intelligence.advisory.external;
  for (const [id, row] of [
    ["device-cortex", intelligence.cortex],
    ["external-research", intelligence.advisory],
  ])
    sources.push(
      source(
        id,
        row.status,
        readClock(),
        row.observedAt || null,
        row.reason || row.scope || null,
      ),
    );
  const completedAt = readClock();
  for (const entry of sources) {
    const domain = entry.id === "yield-feed" ? "lending" : entry.id;
    entry.readStartedAt = now;
    entry.readAt =
      state.domains[domain]?.fetchedAt ??
      (entry.status === "local" ? completedAt : now);
  }
  const report = {
    schema: FINANCIAL_REVIEW_SCHEMA,
    id: `review-${now}`,
    accountScope: context.wallet?.address
      ? `${context.wallet.chainId ?? ""}:${context.wallet.address}`
      : null,
    generatedAt: now,
    completedAt,
    gateway,
    language: intelligence.language,
    cortex: intelligence.cortex,
    advisory: intelligence.advisory,
    assumptions,
    requestedScenario,
    requestedTransfer,
    requestedRebalance,
    portfolio,
    accounts,
    exposures,
    history,
    performance,
    risk,
    opportunities,
    smartMoney,
    yields: pools,
    news,
    scenarios,
    stress,
    riskHandoff,
    backtestSeries,
    decision,
    sources,
    missingCapabilities,
    execution: {
      canExecute: false,
      canSign: false,
      autoExecute: false,
      status: "NOT_REQUESTED",
    },
    pipeline: [
      "data",
      "portfolio",
      "risk",
      "opportunity",
      "simulation",
      "decision",
      "secure-handoff",
      "monitoring-plan",
    ],
    scope: "connected wallet observed balances; not all financial accounts",
    expiresAt: now + 300000,
  };
  report.observedValues = observePortfolioValue({ account: report.accountScope, portfolio, now: completedAt });
  report.localActions = buildPortfolioActions(report);
  report.capabilityAudit = financialCapabilityAudit(report, completedAt);
  report.comparison = compareFinancialReviews(previous, report);
  return report;
}
