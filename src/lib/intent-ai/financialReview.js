/* Pure, read-only financial review. Unknowns stay null; display quantities are
 * never transaction units. Identity is chain + contract, never symbol alone. */
import { pearson } from "../intelligence/portfolioAnalysis.js";
export const FINANCIAL_REVIEW_SCHEMA = "fbt.unified-financial-review.v1";
export const finite = (v) =>
  v == null ||
  (typeof v === "string" && v.trim() === "") ||
  !["number", "string"].includes(typeof v) ||
  !Number.isFinite(Number(v))
    ? null
    : Number(v);
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const DAY = 86400000;
const timestamp = (v) =>
  typeof v === "string" && !/^\d+$/.test(v)
    ? Number.isFinite(Date.parse(v))
      ? Date.parse(v)
      : null
    : finite(v);
export function isFinancialReviewRequest(raw = "", { followup = false } = {}) {
  const s = String(raw)
    .normalize("NFKC")
    .replace(/[\u200c\u200f]/g, " ")
    .replace(/مرتفوی|پورتفوی|پورتفو/g, "پرتفوی")
    .toLowerCase()
    .trim();
  if (
    /^(?:لغو|توقف|تایید|تأیید|اجرا کن|بخر|بفروش|cancel|confirm|execute|buy|sell)\b/.test(
      s,
    )
  )
    return false;
  if (
    followup &&
    /(?:%|٪|درصد)/.test(s) &&
    /(?:اگر|what.if|انتقال|transfer|وزن هدف|target weights|rebalance to)/.test(
      s,
    )
  )
    return true;
  if (/^(?:پرتفوی|پرتفو|سبد من|portfolio|گزارش یکپارچه|بررسی جامع)$/.test(s))
    return true;
  return (
    /(?:پرتف[ووی]+|سبد|portfolio|my assets)/.test(s) &&
    /(?:تحلیل|بررسی|نقاط ضعف|چه می|اگر|متعادل|برنامه|review|analy|what.if|rebalance|weakness)/.test(
      s,
    )
  );
}
export function assetKey(row, index = 0) {
  const chain = String(row.chainId ?? row.chain ?? "unknown");
  const contract = String(row.address || row.mint || "");
  return `${chain}:${contract ? (["501", "900001", "solana"].includes(chain) ? contract : contract.toLowerCase()) : row.key || row.coingeckoId || `unidentified-${index}`}`;
}
export function normalizeFinancialPortfolio(
  snapshot = {},
  { now = Date.now(), maxAgeMs = 300000 } = {},
) {
  const at = timestamp(snapshot.fetchedAt ?? snapshot.balanceUpdatedAt);
  const fresh =
    !(snapshot.chains || []).some((c) => c.failed || c.stale) &&
    at != null &&
    now - at >= -60000 &&
    now - at <= maxAgeMs &&
    !snapshot.fromSnapshot &&
    !["stale", "unavailable", "error", "pending"].includes(
      String(snapshot.dataStatus).toLowerCase(),
    );
  const seen = new Set();
  let duplicates = 0;
  const rows = (Array.isArray(snapshot.holdings) ? snapshot.holdings : [])
    .map((r, i) => {
      const key = assetKey(r, i);
      if (seen.has(key)) {
        duplicates++;
        return null;
      }
      seen.add(key);
      const amount = finite(r.amount),
        price = finite(r.priceUsd ?? r.price),
        observed = finite(r.valueUsd ?? r.value);
      const quote = (snapshot.marketRows || []).find(
        (q) => r.coingeckoId && q.id === r.coingeckoId,
      );
      const quoteAt = timestamp(
        r.priceObservedAt ??
          quote?.lastUpdated ??
          quote?.last_updated ??
          quote?.updatedAt,
      );
      const priceFresh =
        quoteAt != null &&
        quoteAt <= now + 60000 &&
        now - quoteAt <= maxAgeMs &&
        (!quote || ["live", "live-bff"].includes(quote.dataProvenance));
      const chainRead = (snapshot.chains || []).find(c => String(c.chainId) === String(r.chainId ?? r.chain));
      const balanceAt = timestamp(r.balanceObservedAt ?? chainRead?.fetchedAt ?? at);
      const balanceFresh = !snapshot.fromSnapshot && !chainRead?.failed && !chainRead?.stale &&
        !['stale', 'error', 'unavailable'].includes(String(snapshot.dataStatus).toLowerCase()) &&
        balanceAt != null && balanceAt <= now + 60000 && now - balanceAt <= maxAgeMs && r.balanceFreshness === 'live';
      const valid =
        balanceFresh &&
        priceFresh &&
        ["live", "partial"].includes(snapshot.priceDataStatus) &&
        amount != null &&
        amount >= 0 &&
        (amount === 0 || price > 0) &&
        !r.unread &&
        r.balanceFreshness === "live" &&
        ["live", "live-bff"].includes(r.priceProvenance);
      const value =
        valid && observed != null && observed >= 0
          ? observed
          : amount === 0 && !r.unread && balanceFresh
            ? 0
            : null;
      const cost =
        r.costBasisVerified === true &&
        finite(r.costUsd) != null &&
        finite(r.costUsd) >= 0
          ? finite(r.costUsd)
          : null;
      return {
        key,
        symbol: String(r.symbol || "Unknown").slice(0, 24),
        name: String(r.name || r.symbol || "Unknown").slice(0, 80),
        chainId: r.chainId ?? r.chain ?? null,
        address: r.address || r.mint || null,
        coingeckoId: r.coingeckoId || null,
        amount,
        priceUsd: value != null && price > 0 ? price : null,
        valueUsd: value,
        priceObservedAt: quoteAt,
        costUsd: cost,
        costBasisVerified: cost != null,
        averageCostUsd: cost != null && amount > 0 ? cost / amount : null,
        pnlUsd: cost != null && value != null ? value - cost : null,
        pnlPct: cost > 0 && value != null ? (value / cost - 1) * 100 : null,
        locked: r.locked === true ? true : r.locked === false ? false : null,
      };
    })
    .filter(Boolean);
  const priced = rows.filter((r) => r.valueUsd != null),
    subtotal = priced.length
      ? sum(priced.map((r) => r.valueUsd))
      : snapshot.dataStatus === "empty" && fresh
        ? 0
        : null;
  const complete =
    ["live", "empty"].includes(snapshot.dataStatus) &&
    fresh &&
    !snapshot.partial &&
    !(snapshot.failedChains?.length || snapshot.staleChains?.length) &&
    rows.every((r) => r.valueUsd != null) &&
    !duplicates;
  const withCosts = priced.filter((r) => r.pnlUsd != null),
    costComplete =
      complete && priced.length > 0 && withCosts.length === priced.length;
  for (const r of rows)
    r.weightPct =
      subtotal > 0 && r.valueUsd != null ? (r.valueUsd / subtotal) * 100 : null;
  return {
    rows,
    pricedSubtotalUsd: subtotal,
    totalValueUsd: complete ? subtotal : null,
    complete,
    fresh,
    at,
    duplicates,
    unpriced: rows.filter((r) => r.valueUsd == null).map((r) => r.key),
    pnlUsd: costComplete ? sum(withCosts.map((r) => r.pnlUsd)) : null,
    knownPnlUsd: withCosts.length ? sum(withCosts.map((r) => r.pnlUsd)) : null,
    costCoverage: priced.length ? withCosts.length / priced.length : 0,
    realizedPnlUsd: null,
  };
}
export function portfolioShock(
  portfolio,
  {
    shocks = {},
    allPct = null,
    feeUsd = null,
    slippageUsd = null,
    taxUsd = null,
  } = {},
) {
  const broad = finite(allPct),
    valid = Object.values(shocks).every(
      (v) => finite(v) != null && finite(v) >= -100 && finite(v) <= 10000,
    );
  if (
    (broad == null && !Object.keys(shocks).length) ||
    Object.keys(shocks).some(
      (k) => !portfolio.rows.some((r) => r.key === k && r.valueUsd != null),
    ) ||
    !valid ||
    (broad != null && (broad < -100 || broad > 10000)) ||
    portfolio.pricedSubtotalUsd == null
  )
    return { ok: false, reason: "INVALID_OR_MISSING_INPUT" };
  const rows = portfolio.rows
    .filter((r) => r.valueUsd != null)
    .map((r) => {
      const pct = finite(shocks[r.key]) ?? broad ?? 0;
      return {
        key: r.key,
        symbol: r.symbol,
        beforeUsd: r.valueUsd,
        afterUsd: r.valueUsd * (1 + pct / 100),
        shockPct: pct,
      };
    });
  const before = sum(rows.map((r) => r.beforeUsd)),
    after = sum(rows.map((r) => r.afterUsd));
  const costs = [feeUsd, slippageUsd, taxUsd].map(finite),
    known = costs.every((c) => c != null && c >= 0);
  return {
    ok: true,
    scenario: true,
    notForecast: true,
    scope: portfolio.complete ? "portfolio" : "priced-subset",
    beforeUsd: before,
    grossAfterUsd: after,
    changeUsd: after - before,
    changePct: before > 0 ? (after / before - 1) * 100 : null,
    netAfterUsd: known ? after - sum(costs) : null,
    costsKnown: known,
    rows,
  };
}
export function transferScenario(
  portfolio,
  {
    fromKey,
    toKey,
    pct,
    feeUsd = null,
    slippageUsd = null,
    taxUsd = null,
  } = {},
) {
  const from = portfolio.rows.find((r) => r.key === fromKey),
    to = portfolio.rows.find((r) => r.key === toKey),
    n = finite(pct);
  if (
    !from ||
    !to ||
    fromKey === toKey ||
    from.valueUsd == null ||
    to.valueUsd == null ||
    n == null ||
    n <= 0 ||
    n > 100
  )
    return { ok: false, reason: "INVALID_TRANSFER" };
  const amountUsd = (from.valueUsd * n) / 100,
    rows = portfolio.rows.map((r) => ({
      ...r,
      valueUsd:
        r.key === fromKey
          ? r.valueUsd - amountUsd
          : r.key === toKey
            ? r.valueUsd + amountUsd
            : r.valueUsd,
    }));
  const costs = [feeUsd, slippageUsd, taxUsd].map(finite),
    known = costs.every((c) => c != null && c >= 0);
  return {
    ok: true,
    scenario: true,
    executable: false,
    amountUsd,
    netPortfolioUsd:
      known && portfolio.pricedSubtotalUsd != null
        ? portfolio.pricedSubtotalUsd - sum(costs)
        : null,
    rows: rows.map((r) => ({
      ...r,
      weightPct:
        portfolio.pricedSubtotalUsd > 0 && r.valueUsd != null
          ? (r.valueUsd / portfolio.pricedSubtotalUsd) * 100
          : null,
    })),
    costsKnown: known,
  };
}
export function rebalancePreview(
  portfolio,
  {
    targets = {},
    minDriftPct = 5,
    feeBps = null,
    gasUsd = null,
    slippageUsd = null,
    taxUsd = null,
  } = {},
) {
  const total = portfolio.totalValueUsd,
    threshold = finite(minDriftPct),
    keys = Object.keys(targets),
    rows = portfolio.rows.filter((r) => r.valueUsd != null);
  if (!portfolio.complete || !(total > 0))
    return {
      ok: false,
      reason: "COMPLETE_LIVE_PORTFOLIO_REQUIRED",
      trades: [],
    };
  if (
    threshold == null ||
    threshold < 0 ||
    threshold > 100 ||
    keys.length !== rows.length ||
    rows.some(
      (r) =>
        finite(targets[r.key]) == null ||
        finite(targets[r.key]) < 0 ||
        finite(targets[r.key]) > 100,
    ) ||
    keys.some((k) => !rows.some((r) => r.key === k)) ||
    Math.abs(sum(keys.map((k) => Number(targets[k]))) - 100) > 0.000001
  )
    return { ok: false, reason: "TARGETS_MUST_SUM_TO_100", trades: [] };
  const deltas = rows.map((r) => ({
    key: r.key,
    symbol: r.symbol,
    chainId: r.chainId,
    currentPct: r.weightPct,
    targetPct: Number(targets[r.key]),
    deltaUsd: (total * Number(targets[r.key])) / 100 - r.valueUsd,
  }));
  const trades = deltas.filter(
    (r) =>
      Math.abs(r.targetPct - r.currentPct) >= threshold &&
      Math.abs(r.deltaUsd) >= 1,
  );
  const volume = sum(trades.map((r) => Math.abs(r.deltaUsd))),
    fee = finite(feeBps);
  const platformFeeUsd =
    fee != null && fee >= 0 && fee <= 10000 ? (volume * fee) / 10000 : null;
  const other = [gasUsd, slippageUsd, taxUsd].map(finite),
    complete =
      platformFeeUsd != null && other.every((v) => v != null && v >= 0);
  return {
    ok: true,
    draftOnly: true,
    requiresConfirmation: true,
    canExecute: false,
    deltas,
    trades,
    turnoverUsd: volume,
    platformFeeUsd,
    allInCostUsd: complete ? platformFeeUsd + sum(other) : null,
    unmatchedCashDeltaUsd: sum(trades.map((t) => t.deltaUsd)),
    minDriftPct: threshold,
  };
}
export function alignedHistory(
  portfolio,
  seriesByKey = {},
  { days = 30, now = Date.now(), minSamples = 20 } = {},
) {
  const rows = portfolio.rows.filter(
    (r) => r.valueUsd > 0 && r.amount > 0 && Array.isArray(seriesByKey[r.key]),
  );
  const series = new Map();
  for (const r of rows) {
    const byDay = new Map();
    for (const p of [...seriesByKey[r.key]].sort((a, b) => a.t - b.t)) {
      if (p?.offline || ["stale", "offline"].includes(p?.dataProvenance))
        continue;
      const t = finite(p?.t),
        c = finite(p?.c);
      if (t != null && c > 0 && t <= now && now - t <= (days + 2) * DAY)
        byDay.set(Math.floor(t / DAY), { t: Math.floor(t / DAY) * DAY, c });
    }
    series.set(r.key, byDay);
  }
  const common = rows.length
    ? [...series.get(rows[0].key).keys()]
        .filter((t) => rows.every((r) => series.get(r.key).has(t)))
        .sort((a, b) => a - b)
    : [];
  const latest = common.at(-1),
    dates = common.filter((t) => latest - t <= days);
  const points = dates.map((day) => ({
    t: day * DAY,
    p: sum(rows.map((r) => r.amount * series.get(r.key).get(day).c)),
  }));
  const returns = [];
  for (let i = 1; i < points.length; i++) {
    if (points[i].t - points[i - 1].t !== DAY || points[i - 1].p <= 0) continue;
    returns.push((points[i].p / points[i - 1].p - 1) * 100);
  }
  const sufficient =
    returns.length >= minSamples &&
    latest != null &&
    now - latest * DAY <= 2 * DAY;
  const covered = sum(rows.map((r) => r.valueUsd)),
    pairs = [];
  for (let i = 0; i < rows.length; i++)
    for (let j = i + 1; j < rows.length; j++) {
      const a = [],
        b = [];
      for (let k = 1; k < dates.length; k++) {
        if (dates[k] - dates[k - 1] !== 1) continue;
        a.push(
          series.get(rows[i].key).get(dates[k]).c /
            series.get(rows[i].key).get(dates[k - 1]).c -
            1,
        );
        b.push(
          series.get(rows[j].key).get(dates[k]).c /
            series.get(rows[j].key).get(dates[k - 1]).c -
            1,
        );
      }
      const r = pearson(a, b, 10);
      if (r != null)
        pairs.push({ a: rows[i].key, b: rows[j].key, r, samples: a.length });
    }
  const avg = returns.length ? sum(returns) / returns.length : null,
    sd = sufficient
      ? Math.sqrt(
          sum(returns.map((r) => (r - avg) ** 2)) / (returns.length - 1),
        )
      : null;
  const losses = returns.map((r) => -r).sort((a, b) => a - b),
    q = losses[Math.max(0, Math.ceil(losses.length * 0.95) - 1)],
    tail = losses.filter((r) => r >= q);
  let peak = 0,
    maxDD = 0;
  for (const p of points) {
    peak = Math.max(peak, p.p);
    if (peak > 0) maxDD = Math.max(maxDD, ((peak - p.p) / peak) * 100);
  }
  return {
    method:
      "constant-current-units historical proxy; not actual account returns",
    scope:
      portfolio.complete &&
      rows.length === portfolio.rows.filter((r) => r.valueUsd > 0).length
        ? "priced-portfolio-proxy"
        : "priced-subset-proxy",
    coveragePct:
      portfolio.pricedSubtotalUsd > 0
        ? (covered / portfolio.pricedSubtotalUsd) * 100
        : 0,
    points,
    pairs,
    samples: returns.length,
    status: sufficient ? "observed" : "insufficient-data",
    annualizedVolatilityPct: sd == null ? null : sd * Math.sqrt(365),
    historicalVaR95Pct: sufficient ? Math.max(0, q) : null,
    historicalES95Pct:
      sufficient && tail.length ? Math.max(0, sum(tail) / tail.length) : null,
    maxDrawdownPct: sufficient ? maxDD : null,
    returnPct:
      points.length > 1 && points[0].p > 0
        ? (points.at(-1).p / points[0].p - 1) * 100
        : null,
    startAt: points[0]?.t ?? null,
    endAt: points.at(-1)?.t ?? null,
    assumptions: [
      "constant-current-units",
      "no-cash-flows",
      "historical-not-predictive",
      "fees-and-tax-not-included",
      "common-UTC-days-only",
    ],
  };
}
export function financialDecision({
  portfolio,
  risk,
  opportunities,
  sources,
  scenario,
} = {}) {
  const gaps = (sources || []).filter(
    (s) => !["observed", "local", "static", "empty"].includes(s.status),
  );
  const evidenceIds = (sources || [])
    .filter((s) => ["observed", "local", "static"].includes(s.status))
    .map((s) => s.id);
  const reasons = [];
  if (!portfolio.complete) reasons.push("INCOMPLETE_PORTFOLIO");
  if (risk?.score?.value == null) reasons.push("RISK_NOT_MEASURED");
  if (gaps.length) reasons.push("SOURCE_GAPS");
  if (scenario?.netAfterUsd == null) reasons.push("ALL_IN_COSTS_UNKNOWN");
  const top = financialExposures(portfolio).assets[0];
  if (top?.weightPct >= 40) reasons.push("CONCENTRATION_REVIEW");
  return {
    status: portfolio.complete ? "REVIEW_REQUIRED" : "DATA_REQUIRED",
    canExecute: false,
    requiresConfirmation: true,
    evidenceIds,
    reasons,
    topConcentration: top
      ? { key: top.id, symbol: top.symbol, weightPct: top.weightPct }
      : null,
    opportunityCount: opportunities?.opportunities?.length || 0,
    weeklyPlan: [
      { day: 0, task: "VERIFY_DATA_AND_COST_BASIS" },
      { day: 1, task: "COMPARE_RISK_AND_AFTER_COST_YIELD" },
      { day: 3, task: "REVIEW_TARGETS_AND_SIMULATE" },
      { day: 7, task: "REMEASURE_AND_COMPARE_OUTCOMES" },
    ],
  };
}

export function compareFinancialReviews(previous, current) {
  if (
    !previous ||
    !current ||
    !current.accountScope ||
    previous.accountScope !== current.accountScope
  )
    return null;
  if (
    !previous.portfolio.complete ||
    !current.portfolio.complete ||
    !(current.generatedAt > previous.generatedAt)
  )
    return null;
  const before = previous.portfolio.totalValueUsd,
    after = current.portfolio.totalValueUsd;
  if (before == null || after == null) return null;
  const beforeKeys = previous.portfolio.rows
      .map((r) => r.key)
      .sort()
      .join("|"),
    afterKeys = current.portfolio.rows
      .map((r) => r.key)
      .sort()
      .join("|");
  return {
    previousId: previous.id,
    currentId: current.id,
    from: previous.generatedAt,
    to: current.generatedAt,
    beforeUsd: before,
    afterUsd: after,
    valueChangeUsd: after - before,
    sameHoldingsUniverse: beforeKeys === afterKeys,
    basis:
      "observed-value-change-not-profit; cash flows and trades unreconciled",
    realizedPnlUsd: null,
    decisionAttribution: null,
  };
}

export function yieldScenario({
  capitalUsd,
  days,
  apyPct,
  entryCostUsd = null,
  exitCostUsd = null,
  slippageUsd = null,
  taxUsd = null,
} = {}) {
  const [capital, horizon, rate] = [capitalUsd, days, apyPct].map(finite);
  if (
    !(capital > 0) ||
    !(horizon > 0) ||
    horizon > 3650 ||
    rate == null ||
    rate <= -100 ||
    rate > 10000
  )
    return { ok: false, reason: "EXPLICIT_CAPITAL_HORIZON_AND_RATE_REQUIRED" };
  const grossYieldUsd = capital * (Math.pow(1 + rate / 100, horizon / 365) - 1),
    costs = [entryCostUsd, exitCostUsd, slippageUsd, taxUsd].map(finite),
    known = costs.every((c) => c != null && c >= 0);
  return {
    ok: true,
    scenario: true,
    notForecast: true,
    capitalUsd: capital,
    days: horizon,
    apyPct: rate,
    grossYieldUsd,
    netYieldUsd: known ? grossYieldUsd - sum(costs) : null,
    assumptions: [
      "quoted-APY-constant",
      "APY-already-includes-compounding",
      "no-depeg-or-principal-loss",
      "no-eligibility-or-redemption-guarantee",
    ],
    canExecute: false,
  };
}

export function financialExposures(portfolio) {
  const groups = new Map(),
    chains = new Map(),
    total = portfolio.pricedSubtotalUsd;
  for (const row of portfolio.rows) {
    if (!(row.valueUsd > 0)) continue;
    const id = row.coingeckoId || row.key;
    const g = groups.get(id) || {
      id,
      symbol: row.symbol,
      valueUsd: 0,
      keys: [],
    };
    g.valueUsd += row.valueUsd;
    g.keys.push(row.key);
    groups.set(id, g);
    if (row.chainId != null)
      chains.set(row.chainId, (chains.get(row.chainId) || 0) + row.valueUsd);
  }
  return {
    assets: [...groups.values()]
      .map((g) => ({
        ...g,
        weightPct: total > 0 ? (g.valueUsd / total) * 100 : null,
      }))
      .sort((a, b) => b.valueUsd - a.valueUsd),
    chains: [...chains.entries()].map(([chainId, value]) => ({
      chainId,
      value,
      weight: total > 0 ? (value / total) * 100 : null,
    })),
    liquidValueUsd:
      portfolio.complete && portfolio.rows.every((r) => r.locked != null)
        ? sum(
            portfolio.rows
              .filter((r) => r.locked === false)
              .map((r) => r.valueUsd),
          )
        : null,
  };
}
