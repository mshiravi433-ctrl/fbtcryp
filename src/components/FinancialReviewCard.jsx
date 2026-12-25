import PortfolioResearchSummary from './PortfolioResearchSummary.jsx';
import FinancialAccountPanel from "./FinancialAccountPanel.jsx";
import { useMemo, useState } from "react";
import {
  finite,
  portfolioShock,
  transferScenario,
  rebalancePreview,
  yieldScenario,
  financialExposures,
} from "../lib/intent-ai/financialReview.js";
import { buildRiskReport } from "../lib/risk/riskEngine.js";
import {
  createMonitor,
  parseMonitorRequest,
} from "../lib/intent-ai/os/monitorClient.js";
import "./FinancialReviewCard.css";

function Chart({ points = [], label }) {
  const valid = points.filter(
    (p) => finite(p.p) != null && finite(p.t) != null,
  );
  if (valid.length < 2) return null;
  const min = Math.min(...valid.map((p) => p.p)),
    max = Math.max(...valid.map((p) => p.p)),
    range = max - min || 1;
  return (
    <figure>
      <figcaption>{label}</figcaption>
      <svg viewBox="0 0 320 88" role="img" aria-label={label}>
        <polyline
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          points={valid
            .map(
              (p, i) =>
                `${4 + (i / (valid.length - 1)) * 312},${80 - ((p.p - min) / range) * 72}`,
            )
            .join(" ")}
        />
      </svg>
    </figure>
  );
}
export default function FinancialReviewCard({
  report: r,
  busy = false,
  error = null,
  locale = "fa",
  onOpenRoute,
  onRefresh,
  onHaltControls,
}) {
  const fa = locale.startsWith("fa"),
    t = (a, b) => (fa ? a : b);
  const [shock, setShock] = useState("-10"),
    [asset, setAsset] = useState("all"),
    [targets, setTargets] = useState(r?.assumptions?.targets || {}),
    [drift, setDrift] = useState("5");
  const [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [move, setMove] = useState("10"),
    [interval, setInterval] = useState("30");
  const [yieldCapital, setYieldCapital] = useState(""),
    [yieldDays, setYieldDays] = useState("30");
  const [monitor, setMonitor] = useState(null),
    [monitorBusy, setMonitorBusy] = useState(false),
    [monitorConfirm, setMonitorConfirm] = useState(false);
  const missing = t("داده در دسترس نیست", "Data unavailable");
  const n = (v, suffix = "") =>
    finite(v) == null
      ? missing
      : `${Number(v).toLocaleString(fa ? "fa-IR" : "en-US", { maximumFractionDigits: 2 })}${suffix}`;
  const money = (v) => n(v, " USD");
  const date = (v) =>
    finite(v) != null
      ? new Date(Number(v)).toLocaleString(fa ? "fa-IR" : "en-US")
      : missing;
  const p = r?.portfolio;
  const scenario = useMemo(
    () =>
      p
        ? portfolioShock(
            p,
            asset === "all"
              ? { allPct: finite(shock) }
              : { shocks: { [asset]: shock } },
          )
        : null,
    [p, asset, shock],
  );
  const transfer = useMemo(
    () =>
      p ? transferScenario(p, { fromKey: from, toKey: to, pct: move }) : null,
    [p, from, to, move],
  );
  const preview = useMemo(
    () => (p ? rebalancePreview(p, { targets, minDriftPct: drift }) : null),
    [p, targets, drift],
  );
  const afterRisk = useMemo(() => {
    if (!preview?.ok) return null;
    const next = {
      ...p,
      rows: p.rows.map((row) => ({
        ...row,
        valueUsd: (p.totalValueUsd * Number(targets[row.key])) / 100,
      })),
    };
    const exposures = financialExposures(next);
    const holdings = next.rows.map((row) => ({ ...row, value: row.valueUsd }));
    return buildRiskReport({
      holdings,
      intel: {
        total: p.totalValueUsd,
        topShare: exposures.assets[0]?.weightPct ?? null,
        rows: holdings,
        chainAllocation: exposures.chains,
      },
      now: r.generatedAt,
    });
  }, [preview, p, targets, r?.generatedAt]);
  if (busy)
    return (
      <section className="frc" data-testid="financial-review" aria-busy="true">
        <h3>{t("گزارش یکپارچه مالی", "Unified financial review")}</h3>
        <p role="status">
          {t(
            "خواندن منابع با سقف هم‌زمانی و زمان انتظار؛ ترکیب پرتفوی، ریسک، فرصت و سناریو…",
            "Reading bounded sources; combining portfolio, risk, opportunities and scenarios…",
          )}
        </p>
        <p>
          {t(
            "هیچ سفارش، امضا یا اتوماسیونی ایجاد نمی‌شود.",
            "No order, signature or automation is being created.",
          )}
        </p>
      </section>
    );
  if (error || !r)
    return (
      <section className="frc" data-testid="financial-review">
        <p role="alert">
          {error === 'PORTFOLIO_ACCOUNT_CHANGED' ? t('حساب کیف پول هنگام خواندن تغییر کرد؛ برای حساب فعلی دوباره تحلیل بگیر. هیچ اقدامی اجرا نشد.', 'The wallet account changed during the read. Review the current account again; nothing executed.') : t('گزارش تکمیل نشد؛ برای خواندن دوباره تلاش کن. این خطا به معنی صفر بودن موجودی نیست و هیچ اقدامی اجرا نشده است.', 'The review did not complete. Retry the read; this does not mean zero balances. Nothing executed.')}
        </p>
        <button onClick={onRefresh}>{t("تلاش مجدد", "Retry")}</button>
      </section>
    );
  const sourceNames = {
    "ai-gateway": t(
      "درگاه هوش مصنوعی؛ فقط سلامت اتصال",
      "AI gateway; health only",
    ),
    "wallet-portfolio": t("کیف پول و موجودی", "Wallet balances"),
    "market-quotes": t("قیمت بازار", "Market quotes"),
    "yield-feed": t("بازده پروتکل‌ها", "Protocol yields"),
    "shared-risk-engine": t("موتور مشترک ریسک", "Shared risk engine"),
    "shared-opportunity-engine": t(
      "موتور مشترک فرصت",
      "Shared opportunity engine",
    ),
    stocks: t("بازار سهام / مشتقات", "Stocks / derivatives"),
    forex: t("ارز جهانی", "Forex"),
    commodities: t("کالاها", "Commodities"),
    futures: t(
      "بازار فیوچرز؛ نه پوزیشن شما",
      "Futures markets, not your positions",
    ),
    dydx: "dYdX",
    smartMoney: t("پول هوشمند", "Smart money"),
    whales: t("نهنگ‌ها", "Whales"),
    macro: t("کلان", "Macro"),
    news: t("خبر", "News"),
  };
  const status = (s) =>
    ({
      observed: t("مشاهده‌شده", "Observed"),
      local: t("محاسبه محلی", "Local calculation"),
      unverified: t(
        "پاسخ دریافت شد؛ اعتبار/تازگی تأیید نشده",
        "Response received; freshness/validity unverified",
      ),
      empty: missing,
      unavailable: missing,
      skipped: t("اتصال برقرار نیست", "Not connected"),
      timeout: t("پایان زمان انتظار", "Timed out"),
      error: t("خطای اتصال", "Connection error"),
    })[s] || missing;
  const reasons = {
    VERIFIED_HELD_ASSET_DISTRIBUTION: t(
      "فروش خالص تأییدشده در یک قرارداد موجود در سبد دیده شده؛ فقط هشدار بررسی است، نه دستور فروش.",
      "Verified net distribution observed for a held contract; review alert, not a sell instruction.",
    ),
    ACCOUNT_RISK_ALERT: t(
      "هشدار حساب درباره لیکوییدیشن یا سلامت وام نیازمند بررسی فوری است.",
      "Account liquidation or lending-health alert requires immediate review.",
    ),
    INCOMPLETE_PORTFOLIO: t(
      "موجودی/قیمت کامل و تازه نیست؛ سرمایه کل قابل اتکا نیست.",
      "Portfolio/quotes incomplete; total capital is not reliable.",
    ),
    RISK_NOT_MEASURED: t(
      "ریسک قابل اندازه‌گیری نیست.",
      "Risk could not be measured.",
    ),
    SOURCE_GAPS: t(
      "بخشی از منابع قطع یا تأییدنشده است.",
      "Some sources are disconnected or unverified.",
    ),
    ALL_IN_COSTS_UNKNOWN: t(
      "کارمزد، گس، لغزش یا مالیات کامل نیست؛ سود خالص محاسبه نشده.",
      "All-in fees, gas, slippage or tax unknown; no net profit computed.",
    ),
    CONCENTRATION_REVIEW: t(
      "بیش از ۴۰٪ بخش قیمت‌دار در یک دارایی است؛ تنوع را بررسی کن.",
      "Over 40% of the priced subset is in one asset; review diversification.",
    ),
  };
  const tasks = {
    VERIFY_DATA_AND_COST_BASIS: t(
      "تکمیل اتصال‌ها و ثبت بهای خرید معتبر",
      "Verify connections and cost basis",
    ),
    COMPARE_RISK_AND_AFTER_COST_YIELD: t(
      "بررسی خانواده‌های ریسک و هزینه خروج از بازده",
      "Review risk families and yield exit costs",
    ),
    REVIEW_TARGETS_AND_SIMULATE: t(
      "تعیین وزن هدف توسط شما و شبیه‌سازی قبل از معامله",
      "Set your target weights and simulate before trading",
    ),
    REMEASURE_AND_COMPARE_OUTCOMES: t(
      "اندازه‌گیری مجدد و مقایسه با گزارش فعلی؛ نه سود فرضی",
      "Remeasure against this report, not assumed profit",
    ),
  };
  const options = p.rows.map((row) => (
    <option key={row.key} value={row.key}>
      {row.symbol} · {row.chainId ?? "?"} ·{" "}
      {row.address
        ? `${row.address.slice(0, 5)}…${row.address.slice(-4)}`
        : row.name}
    </option>
  ));
  const monitorMarket = async () => {
    setMonitorBusy(true);
    setMonitor(null);
    try {
      const draft = parseMonitorRequest("watch market", {
        intervalMinutes: Number(interval),
        locale,
      });
      const result = await createMonitor(draft.monitor);
      setMonitor(
        result.ok && result.monitor?.id
          ? { ok: true, id: result.monitor.id }
          : result.ok && result.data?.id
            ? { ok: true, id: result.data.id }
            : { ok: false },
      );
    } catch {
      setMonitor({ ok: false });
    } finally {
      setMonitorBusy(false);
      setMonitorConfirm(false);
    }
  };
  return (
    <section
      className="frc"
      data-testid="financial-review"
      dir={fa ? "rtl" : "ltr"}
    >
      <header>
        <h3>
          {t(
            "FBT AI · گزارش یکپارچه مالی",
            "FBT AI · Unified financial review",
          )}
        </h3>
        <time>{date(r.generatedAt)}</time>
        <button onClick={onRefresh}>
          {t("خواندن دوباره", "Refresh evidence")}
        </button>
      </header>
      <p className="frc-notice">
        {t(
          "دامنه: موجودی مشاهده‌شده کیف پول متصل، نه تمام حساب‌ها. این گزارش فقط خواندنی است؛ هیچ معامله‌ای اجرا یا امضا نشده.",
          "Scope: observed connected-wallet balances, not every financial account. Read-only: no trade executed or signed.",
        )}
      </p>
      <PortfolioResearchSummary key={r.id} report={r} locale={locale} />
      <details className="frc-advanced"><summary>{t('گزارش پیشرفته، حساب‌ها، سناریوها و وضعیت منابع', 'Full evidence, accounts, scenarios and source diagnostics')}</summary>
      <h4>{t("۱ · سرمایه و کیفیت داده", "1 · Capital and data quality")}</h4>
      <dl>
        <dt>{t("ارزش کل تأییدپذیر", "Verified total")}</dt>
        <dd>{money(p.totalValueUsd)}</dd>
        <dt>
          {t(
            "جمع بخش قیمت‌دار؛ نه الزاماً کل سرمایه",
            "Priced subtotal; not necessarily all capital",
          )}
        </dt>
        <dd>{money(p.pricedSubtotalUsd)}</dd>
        <dt>
          {t(
            "ارزش نقدشونده با وضعیت قفل معلوم",
            "Liquid value with verified lock status",
          )}
        </dt>
        <dd>{money(r.exposures?.liquidValueUsd)}</dd>
        <dt>{t("خوانش موجودی", "Balance observation")}</dt>
        <dd>{date(p.at)}</dd>
        <dt>{t("دارایی فاقد ارزش‌گذاری معتبر", "Unvalued holdings")}</dt>
        <dd>{n(p.unpriced.length)}</dd>
        <dt>
          {t(
            "سود/زیان باز با بهای خرید کامل",
            "Unrealized P&L with full cost coverage",
          )}
        </dt>
        <dd>{money(p.pnlUsd)}</dd>
        <dt>{t("پوشش بهای خرید معتبر", "Verified cost-basis coverage")}</dt>
        <dd>{n(p.costCoverage * 100, "%")}</dd>
        <dt>{t("سود محقق‌شده", "Realized P&L")}</dt>
        <dd>{money(p.realizedPnlUsd)}</dd>
      </dl>
      <div className="frc-table">
        <table>
          <caption>
            {t(
              "تخصیص موجود؛ وزن‌ها نسبت به بخش قیمت‌دار",
              "Current allocation; weights within priced subset",
            )}
          </caption>
          <thead>
            <tr>
              {[
                t("دارایی / شبکه", "Asset / chain"),
                t("مقدار", "Quantity"),
                t("قیمت", "Price"),
                t("ارزش / وزن", "Value / weight"),
                t("میانگین خرید / سود", "Average cost / P&L"),
              ].map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {p.rows.map((row) => (
              <tr key={row.key}>
                <th>
                  {row.symbol} · {row.chainId ?? "?"}
                  <small title={row.key}>
                    {row.address
                      ? `${row.address.slice(0, 6)}…${row.address.slice(-4)}`
                      : row.name}
                  </small>
                  <meter
                    min="0"
                    max="100"
                    value={row.weightPct ?? 0}
                    aria-label={`${row.symbol} ${t("سهم بخش قیمت‌دار", "share of priced subset")}`}
                  />
                </th>
                <td>{n(row.amount)}</td>
                <td>{money(row.priceUsd)}</td>
                <td>
                  {money(row.valueUsd)} / {n(row.weightPct, "%")}
                </td>
                <td>
                  {money(row.averageCostUsd)} / {money(row.pnlUsd)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!p.rows.length && (
        <p>
          {t(
            "موجودی مشاهده‌شده‌ای برای تحلیل نداریم؛ کیف پول و اتصال شبکه را بررسی کن.",
            "No observed holdings to analyze; check wallet and network connection.",
          )}
        </p>
      )}
      <h4>
        {t("۲ · ریسک، نقاط قوت و ضعف", "2 · Risk, strengths and weaknesses")}
      </h4>
      <p>
        {t(
          "امتیاز ریسک بخش اندازه‌گیری‌شده (بالاتر = پرریسک‌تر)",
          "Measured-subset risk score (higher = riskier)",
        )}
        : <strong>{n(r.risk.score.value, " / 100")}</strong> ·{" "}
        {t("پوشش مدل", "Model coverage")}: {n(r.risk.score.coverage * 100, "%")}
      </p>
      <p>
        {p.complete
          ? t(
              "نقطه قوت داده: موجودی ارائه‌شده کامل و تازه است؛ این به معنی امن بودن سرمایه نیست.",
              "Data strength: supplied balances are complete and fresh, not proof of investment safety.",
            )
          : t(
              "ضعف داده: تحلیل فقط روی زیرمجموعه قابل قیمت‌گذاری معتبر است.",
              "Data weakness: analysis only covers the reliably valued subset.",
            )}
      </p>
      <ul>
        {r.decision.reasons.map((code) => (
          <li key={code}>{reasons[code] || code}</li>
        ))}
      </ul>
      {r.exposures && (
        <details>
          <summary>
            {t(
              "تجمیع ریسک یک دارایی در چند شبکه",
              "Same-asset exposure across networks",
            )}
          </summary>
          <ul>
            {r.exposures.assets.map((a) => (
              <li key={a.id}>
                {a.symbol}: {n(a.weightPct, "%")} · {n(a.keys.length)}{" "}
                {t("موقعیت مشاهده‌شده", "observed holdings")}
              </li>
            ))}
          </ul>
        </details>
      )}
      <details>
        <summary>
          {t("۱۰ خانواده ریسک و پوشش", "10 risk families and coverage")}
        </summary>
        <ul>
          {r.risk.families.map((f) => (
            <li key={f.id}>
              {fa ? f.labelFa : f.labelEn}: {n(f.score, " / 100")} ·{" "}
              {n(f.coverage * 100, "%")} ·{" "}
              {f.unavailable.length
                ? t("بخش‌هایی فاقد داده", "Some inputs unavailable")
                : t("بر اساس ورودی موجود", "Based on supplied inputs")}
            </li>
          ))}
        </ul>
      </details>
      <FinancialAccountPanel
        report={r}
        targets={targets}
        locale={locale}
        onHaltControls={onHaltControls}
      />
      <h4>
        {t(
          "۳ · تاریخچه مشترک، همبستگی و نمودار",
          "3 · Aligned history, correlation and chart",
        )}
      </h4>
      <p>
        {t(
          "۳۰ روز · بازسازی با تعداد فعلی دارایی‌ها؛ نه سود واقعی حساب. روزهای UTC مشترک، بدون جریان نقدی، هزینه و مالیات.",
          "30 days · reconstructed with current quantities, not actual account P&L. Common UTC days; no cash flows, fees or tax.",
        )}
      </p>
      <p>
        {t("پوشش ارزش / نمونه روزانه", "Value coverage / daily samples")}:{" "}
        {n(r.history.coveragePct, "%")} / {n(r.history.samples)} ·{" "}
        {date(r.history.startAt)} — {date(r.history.endAt)}
      </p>
      <Chart
        points={r.history.points}
        label={t(
          "ارزش تاریخی تعداد فعلی دارایی‌های دارای تاریخچه (USD)",
          "Historical value of current units with available history (USD)",
        )}
      />
      <dl>
        <dt>{t("نوسان سالانه تاریخی", "Historical annualized volatility")}</dt>
        <dd>{n(r.history.annualizedVolatilityPct, "%")}</dd>
        <dt>{t("افت بیشینه این بازه", "Window max drawdown")}</dt>
        <dd>{n(r.history.maxDrawdownPct, "%")}</dd>
        <dt>
          {t(
            "VaR / ES تاریخی ۹۵٪ روزانه؛ نه پیش‌بینی",
            "Daily historical 95% VaR / ES, not a forecast",
          )}
        </dt>
        <dd>
          {n(r.history.historicalVaR95Pct, "%")} /{" "}
          {n(r.history.historicalES95Pct, "%")}
        </dd>
      </dl>
      {r.history.pairs.length ? (
        <ul>
          {r.history.pairs.map((pair) => (
            <li key={pair.a + pair.b}>
              {p.rows.find((row) => row.key === pair.a)?.symbol} /{" "}
              {p.rows.find((row) => row.key === pair.b)?.symbol}: {n(pair.r)} (
              {n(pair.samples)})
            </li>
          ))}
        </ul>
      ) : (
        <p>
          {t(
            "همبستگی: داده روزانه مشترک کافی در دسترس نیست.",
            "Correlation: insufficient aligned daily observations.",
          )}
        </p>
      )}
      <p>
        {t(
          "تغییر قیمت دارایی‌های فعلی در ۲۴ ساعت / ۷ روز؛ نه سود شما",
          "Current-holdings price change over 24h / 7d, not your P&L",
        )}
        : {n(r.performance.returns.d1, "%")} /{" "}
        {n(r.performance.returns.d7, "%")} · {t("پوشش ارزش", "Value coverage")}:{" "}
        {n(r.performance.coverage.coveredSharePct, "%")}
      </p>
      <h4>
        {t("۴ · What If و انتقال وزن", "4 · What If and weight transfer")}
      </h4>
      <p>
        {t(
          "شوک هم‌زمان فرضی است؛ همبستگی تخمینی یا پیش‌بینی بازار نیست. صفر بودن شوکِ سایر دارایی‌ها فقط فرض سناریو است.",
          "A hypothetical simultaneous shock, not an estimated correlation or forecast. Unshocked assets are assumed unchanged.",
        )}
      </p>
      <div className="frc-controls">
        <label>
          {t("دارایی", "Asset")}
          <select value={asset} onChange={(e) => setAsset(e.target.value)}>
            <option value="all">
              {t("همه دارایی‌های قیمت‌دار", "All priced holdings")}
            </option>
            {options}
          </select>
        </label>
        <label>
          {t("تغییر فرضی ٪", "Hypothetical change %")}
          <input
            type="number"
            min="-100"
            max="10000"
            value={shock}
            onChange={(e) => setShock(e.target.value)}
          />
        </label>
      </div>
      {r.requestedScenario && (
        <p data-testid="financial-requested-scenario">
          {t(
            "سناریوی تفسیرشده از پیام شما؛ ناخالص",
            "Scenario parsed from your message; gross",
          )}
          :{" "}
          {r.assumptions.recognized
            .map((a) => `${a.symbol} ${a.pct}%`)
            .join(" / ")}{" "}
          {r.assumptions.allPct != null ? `${r.assumptions.allPct}%` : ""} ·{" "}
          {r.requestedScenario.ok
            ? `${money(r.requestedScenario.beforeUsd)} → ${money(r.requestedScenario.grossAfterUsd)} (${money(r.requestedScenario.changeUsd)})`
            : missing}
        </p>
      )}
      {r.requestedTransfer?.ok && (
        <p>
          {t(
            "انتقال فرضی از پیام؛ نه سفارش",
            "Hypothetical transfer parsed from message, not an order",
          )}
          : {money(r.requestedTransfer.amountUsd)}
        </p>
      )}
      {r.assumptions.warnings.length > 0 && (
        <p role="note">
          {t(
            "بخشی از فرض‌های پیام قابل تفسیر قطعی نبود؛ از کنترل صریح دارایی/درصد استفاده کنید.",
            "Some message assumptions could not be parsed unambiguously; use explicit asset/percent controls.",
          )}
        </p>
      )}
      <p data-testid="financial-shock">
        {scenario?.ok
          ? `${t("قبل / پس از شوک / تغییر ناخالص", "Before / after shock / gross change")}: ${money(scenario.beforeUsd)} / ${money(scenario.grossAfterUsd)} / ${money(scenario.changeUsd)}`
          : t(
              "درصد معتبر و ارزش‌گذاری لازم است.",
              "Valid percentage and valuation required.",
            )}
      </p>
      <p>
        {t("ارزش پس از تمام هزینه‌ها", "Value after all costs")}: {missing}
      </p>
      <div className="frc-controls">
        <label>
          {t("انتقال از", "Transfer from")}
          <select value={from} onChange={(e) => setFrom(e.target.value)}>
            <option value="">—</option>
            {options}
          </select>
        </label>
        <label>
          {t("به", "To")}
          <select value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">—</option>
            {options}
          </select>
        </label>
        <label>
          {t("درصد دارایی مبدأ", "Percent of source holding")}
          <input
            type="number"
            min="0"
            max="100"
            value={move}
            onChange={(e) => setMove(e.target.value)}
          />
        </label>
      </div>
      {transfer?.ok && (
        <p>
          {t("انتقال فرضی بدون سفارش", "Hypothetical transfer, no order")}:{" "}
          {money(transfer.amountUsd)} ·{" "}
          {transfer.rows
            .map((row) => `${row.symbol}: ${n(row.weightPct, "%")}`)
            .join(" / ")}{" "}
          · {t("خالص پس از هزینه نامشخص", "After-cost value unknown")}
        </p>
      )}
      <details>
        <summary>
          {t(
            "سناریوهای استاندارد فرضی؛ نه درخواست تفسیرشده شما",
            "Standard illustrative shocks, not parsed user assumptions",
          )}
        </summary>
        {r.scenarios.map((s) => (
          <p key={s.label}>
            {s.label}: {s.ok ? money(s.changeUsd) : missing}
          </p>
        ))}
      </details>
      <h4>
        {t("۵ · تصمیم و پیش‌نویس بالانس", "5 · Decision and rebalance draft")}
      </h4>
      <p>
        {t(
          "تصمیم فعلی: تکمیل داده و بازبینی؛ اجازه معامله صادر نشده. وزن‌های هدف را خودتان مشخص کنید؛ پروفایل و بازده دلخواه حدس زده نمی‌شود.",
          "Current decision: verify data and review; no trading permission. Specify target weights yourself; risk profile and return goals are not guessed.",
        )}
      </p>
      <div className="frc-controls">
        {p.rows.map((row) => (
          <label key={row.key}>
            {row.symbol} · {row.chainId ?? "?"} {t("وزن هدف ٪", "target %")}
            <input
              type="number"
              min="0"
              max="100"
              value={targets[row.key] ?? ""}
              onChange={(e) =>
                setTargets((prev) => ({ ...prev, [row.key]: e.target.value }))
              }
            />
          </label>
        ))}
        <label>
          {t("حداقل انحراف ٪", "Minimum drift %")}
          <input
            type="number"
            min="0"
            max="100"
            value={drift}
            onChange={(e) => setDrift(e.target.value)}
          />
        </label>
      </div>
      {preview?.ok ? (
        <div data-testid="financial-rebalance">
          <p>
            {t(
              "پیش‌نویس فقط؛ تعداد تغییر / گردش ناخالص",
              "Draft only; changes / gross turnover",
            )}
            : {n(preview.trades.length)} / {money(preview.turnoverUsd)}
          </p>
          <ul>
            {preview.trades.map((tr) => (
              <li key={tr.key}>
                {tr.symbol} · {tr.chainId}: {money(tr.deltaUsd)} ·{" "}
                {n(tr.currentPct, "%")} → {n(tr.targetPct, "%")}
              </li>
            ))}
          </ul>
          <p>
            {t(
              "ریسک تمرکز پس از وزن هدف، فقط با داده تخصیص؛ قابل مقایسه با امتیاز چندخانواده‌ای بالا نیست",
              "Target concentration risk from allocation only; not comparable to the multifamily score above",
            )}
            :{" "}
            {n(
              afterRisk?.families.find((f) => f.id === "portfolio")?.score,
              " / 100",
            )}
          </p>
          <p>
            {t(
              "گس، مالیات، لغزش، نقدشوندگی، موجودی قابل خرج، قفل و تأمین مالی باید پیش از هر معامله مجدداً تأیید شوند. معاملات جداگانه ممکن است بالانس نباشند؛ این فهرست اجرایی نیست.",
              "Gas, tax, slippage, liquidity, spendable balances, locks and funding must be rechecked before any trade. Individual changes may not balance; this is not an executable order list.",
            )}
          </p>
        </div>
      ) : (
        <p>
          {!p.complete
            ? t(
                "بالانس تا تکمیل داده تازه مسدود است.",
                "Rebalance blocked until fresh data is complete.",
              )
            : t(
                "وزن تمام دارایی‌ها لازم است و جمع باید دقیقاً ۱۰۰٪ باشد. تغییرهای کوچک زیر آستانه پیشنهاد نمی‌شوند.",
                "All target weights are required and must total 100%. Changes below the drift threshold are omitted.",
              )}
        </p>
      )}
      <h4>
        {t(
          "۶ · فرصت، بازده و اخبار مرتبط",
          "6 · Opportunities, yields and relevant news",
        )}
      </h4>
      <p>
        {t(
          "فرصت‌ها کاندید بررسی‌اند؛ امتیاز شواهد احتمال سود نیست. سرمایه اجرایی تخصیص داده نشده است.",
          "Opportunities are research candidates; evidence confidence is not profit probability. No executable capital has been allocated.",
        )}
      </p>
      {r.opportunities.opportunities.length ? (
        <ul>
          {r.opportunities.opportunities.map((o, i) => (
            <li key={i}>
              {o.coin?.symbol || o.symbol} · {o.kind} ·{" "}
              {t("قدرت شواهد", "Evidence confidence")}: {n(o.confidence, "%")}
            </li>
          ))}
        </ul>
      ) : (
        <p>
          {t(
            "کاندید واجد شرایط از قیمت‌های تازه فعلی پیدا نشد؛ به معنی نبود فرصت در بازار نیست.",
            "No qualifying candidate in the current fresh quotes; not proof that the market has no opportunities.",
          )}
        </p>
      )}
      <div className="frc-controls">
        <label>
          {t(
            "سرمایه فرضی برای مقایسه بازده (USD)",
            "Hypothetical yield capital (USD)",
          )}
          <input
            type="number"
            min="0"
            value={yieldCapital}
            onChange={(e) => setYieldCapital(e.target.value)}
          />
        </label>
        <label>
          {t("افق فرضی (روز)", "Hypothetical horizon (days)")}
          <input
            type="number"
            min="1"
            max="3650"
            value={yieldDays}
            onChange={(e) => setYieldDays(e.target.value)}
          />
        </label>
      </div>
      <p>
        {t(
          "سناریوی بازده فقط با APY ثابت و بدون زیان اصل سرمایه؛ APY خودش مرکب است و دوباره مرکب‌سازی نمی‌شود.",
          "Yield scenario assumes constant APY and no principal loss; APY already compounds and is not compounded twice.",
        )}
      </p>
      {r.yields.length ? (
        <div className="frc-table">
          <table>
            <caption>
              {t(
                "مقایسه بازده ناخالص متغیر؛ رتبه‌بندی صرفاً با APY انجام نمی‌شود",
                "Variable gross yield comparison; not ranked by APY alone",
              )}
            </caption>
            <thead>
              <tr>
                <th>{t("پروتکل / دارایی", "Protocol / asset")}</th>
                <th>APY</th>
                <th>TVL</th>
                <th>{t("بازده ناخالص فرضی", "Hypothetical gross yield")}</th>
                <th>{t("قفل / خالص / خروج", "Lock / net / exit")}</th>
              </tr>
            </thead>
            <tbody>
              {r.yields.map((y) => (
                <tr key={y.id}>
                  <td>
                    {y.venue} · {y.symbol} · {y.chainId}
                  </td>
                  <td>{n(y.apyPct, "%")}</td>
                  <td>{money(y.tvlUsd)}</td>
                  <td>
                    {money(
                      yieldScenario({
                        capitalUsd: yieldCapital,
                        days: yieldDays,
                        apyPct: y.apyPct,
                      }).grossYieldUsd,
                    )}
                  </td>
                  <td>
                    {n(y.lockDays)} / {money(y.netYieldUsd)} /{" "}
                    {money(y.exitCostUsd)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>
          {t(
            "بازده تازه و زمان‌دار: داده در دسترس نیست.",
            "Fresh timestamped yield: data unavailable.",
          )}
        </p>
      )}
      <p>
        {t(
          "بدون اسکن قرارداد، قفل/برداشت، IL و هزینه خالص، بهترین پروتکل یا سود تضمینی اعلام نمی‌شود. توکن و مشتق، مالکیت واقعی سهام یا ETF نیست.",
          "No best protocol or guaranteed yield without contract, lock/redemption, IL and net-cost evidence. A token or derivative is not direct stock or ETF ownership.",
        )}
      </p>
      {r.news.length ? (
        <ul>
          {r.news.map((item) => (
            <li key={item.url}>
              <a href={item.url} target="_blank" rel="noopener noreferrer">
                {item.title}
              </a>{" "}
              · {date(item.publishedAt)} ·{" "}
              {t(
                "ارتباط عنوان با دارایی‌ها؛ نه اثر تأییدشده",
                "Title match to holdings, not a verified causal effect",
              )}
              :{" "}
              {item.affected
                .map((key) => p.rows.find((row) => row.key === key)?.symbol)
                .join(", ") || t("نامشخص", "Unknown")}
            </li>
          ))}
        </ul>
      ) : (
        <p>
          {t(
            "خبر تازه با منبع و تاریخ معتبر در دسترس نیست.",
            "No fresh timestamped sourced news available.",
          )}
        </p>
      )}
      <h4>{t("۷ · برنامه هفتگی و پایش", "7 · Weekly plan and monitoring")}</h4>
      <ol>
        {r.decision.weeklyPlan.map((item) => (
          <li key={item.day}>
            {t("روز", "Day")} {n(item.day)}: {tasks[item.task]}
          </li>
        ))}
      </ol>
      <p>
        {t(
          "پایش زیر فقط بازار عمومی را بررسی می‌کند؛ ارزیابی خودکار کل سبد یا هشدار تضمینیِ گوشی خاموش نیست.",
          "The monitor below watches the public market only; not automatic whole-book review or guaranteed closed-app notification.",
        )}
      </p>
      <div className="frc-controls">
        <label>
          {t("فاصله پایش عمومی", "Public market interval")}
          <select
            value={interval}
            onChange={(e) => {
              setInterval(e.target.value);
              setMonitorConfirm(false);
            }}
          >
            {[15, 30, 60, 360, 1440].map((v) => (
              <option value={v} key={v}>
                {v} {t("دقیقه", "minutes")}
              </option>
            ))}
          </select>
        </label>
        <button
          disabled={monitorBusy || monitor?.ok}
          onClick={() => setMonitorConfirm(true)}
        >
          {t("پیشنمایش پایش؛ بدون معامله", "Preview monitor; no trading")}
        </button>
      </div>
      {monitorConfirm && (
        <div className="frc-notice">
          <p>
            {t(
              "ثبت پایش عمومی سمت سرور، بدون اختیار خرید/فروش؛ همین حالا ثبت شود؟",
              "Create a server-side public market monitor with no buy/sell permission?",
            )}
          </p>
          <button disabled={monitorBusy} onClick={monitorMarket}>
            {t("تأیید ثبت پایش عمومی", "Confirm public market monitor")}
          </button>
          <button onClick={() => setMonitorConfirm(false)}>
            {t("انصراف", "Cancel")}
          </button>
        </div>
      )}
      {monitor && (
        <p role="status">
          {monitor.ok
            ? `${t("پایش ثبت شد؛ شناسه", "Monitor created; ID")}: ${monitor.id}`
            : t(
                "اتصال برقرار نیست یا ثبت تأیید نشد؛ پایش فعال فرض نمی‌شود.",
                "Connection unavailable or creation unconfirmed; monitor is not assumed active.",
              )}
        </p>
      )}
      {r.comparison && (
        <p data-testid="financial-comparison">
          {t(
            "مقایسه با گزارش قبلی: تغییر ارزش مشاهده‌شده؛ نه سود و نه نتیجه منتسب به تصمیم",
            "Compared with prior report: observed value change, not profit or decision attribution",
          )}
          : {money(r.comparison.valueChangeUsd)} · {date(r.comparison.from)} →{" "}
          {date(r.comparison.to)}
        </p>
      )}
      <h4>
        {t(
          "۸ · منابع و محدودیت‌های واقعی",
          "8 · Sources and actual limitations",
        )}
      </h4>
      <details>
        <summary>
          {t(
            "وضعیت هر منبع و زمان مشاهده / خواندن",
            "Per-source observation / fetch timestamps",
          )}
        </summary>
        <ul>
          {r.sources.map((s) => (
            <li key={s.id}>
              <strong>{sourceNames[s.id] || s.id}</strong>: {status(s.status)} ·{" "}
              {t("مشاهده", "Observed")}: {date(s.observedAt)} ·{" "}
              {t("خواندن", "Fetched")}: {date(s.readAt)}
              {s.reason && <small>{s.reason}</small>}
            </li>
          ))}
        </ul>
      </details>
      <h4>
        {t(
          "اتصال واقعی Cortex و تحلیل توضیحی",
          "Cortex and research commentary connections",
        )}
      </h4>
      <p>
        {t(
          "کورتکس حسگر عددی شکل بازار است، نه مدل زبانی یا منبع قیمت. زبان توضیح بر اساس پیام شما انتخاب می‌شود. تحلیل توضیحی فقط روش‌ها و محدودیت‌ها را بیان می‌کند؛ جای گزارش شخصی محلی را نمی‌گیرد.",
          "Cortex is a numeric market-shape sensor, not a language model or price source. Commentary language follows your message. Commentary discusses methods and limitations only; it does not replace your local account report.",
        )}
      </p>
      <p data-testid="financial-cortex-status">
        {t("کورتکس دستگاه", "Device Cortex")}:{" "}
        {r.cortex?.status === "observed"
          ? t("خوانده شد؛ فرضیه داخلی", "Read; internal hypothesis")
          : t("خوانش معتبر دریافت نشد / متوقف", "No valid read / paused")}{" "}
        · {r.cortex?.reason}
      </p>
      {r.cortex?.status === "observed" && (
        <p>
          {t(
            "جهت / نوسان مدل / ناهنجاری",
            "Direction / modeled volatility / anomaly",
          )}
          : {n(r.cortex.readout.directionalDrive)} /{" "}
          {n(r.cortex.readout.volatilityForecast)} /{" "}
          {n(r.cortex.readout.anomalySurprise)}
        </p>
      )}
      <p>
        {t(
          "Cortex سرور در وضعیت درگاه؛ مستقل از دستگاه",
          "Server Cortex in gateway status; independent of device",
        )}
        :{" "}
        {r.gateway?.serverCortex === true
          ? t("در آزمون داخلی قابل استفاده", "Usable in internal probe")
          : missing}
      </p>
      {!!r.gateway?.providerFailures?.length && (
        <ul>
          {r.gateway.providerFailures.map((p) => (
            <li key={p.provider}>
              {p.provider}: {p.code}
            </li>
          ))}
        </ul>
      )}
      <p data-testid="financial-external-status">
        {t("پاسخ خارجی برای همین گزارش", "External response for this report")}:{" "}
        {r.gateway?.externalAnswered
          ? t(
              "دریافت شد؛ اختیار اجرا ندارد",
              "Received; no execution authority",
            )
          : t("اتصال تأیید نشد", "Connection not verified")}{" "}
        · {r.advisory?.provider || ""} · {r.advisory?.reason || ""}
      </p>
      {r.advisory?.status === "observed" && (
        <div
          lang={r.advisory.lang}
          dir={["fa", "ar", "ur"].includes(r.advisory.lang) ? "rtl" : "ltr"}
          data-testid="financial-research-commentary"
        >
          <p style={{ whiteSpace: "pre-wrap" }}>{r.advisory.text}</p>
          <small>
            {t(
              "فقط اطلاعات عمومی؛ موجودی، آدرس، تراکنش و هدف شما به این تحلیل ارسال نشد.",
              "Public context only; your balances, addresses, transactions and goals were not sent to this commentary.",
            )}
          </small>
        </div>
      )}
      <p>
        {t(
          "سلامت درگاه اثبات پاسخ مدل نیست؛ پاسخ همین درخواست جداگانه کنترل می‌شود.",
          "Gateway health does not prove a model response; this turn is checked separately.",
        )}{" "}
        · {t("سلامت درگاه", "Gateway health")}:{" "}
        {r.gateway?.reachable ? t("دریافت شد", "Received") : missing} ·{" "}
        {t("مدل خارجی سالم در آخرین وضعیت", "External healthy in last status")}:{" "}
        {n(r.gateway?.healthyExternalCount)}
      </p>
      <p>
        {t(
          "زمان خواندن، زمان قیمت نیست. نبود اتصال یا پوزیشن خوانده‌شده به معنی صفر بودن موجودی/ریسک نیست. ثبت پایش، اجرای معامله و نتیجه واقعی سه وضعیت مستقل‌اند.",
          "Fetch time is not quote time. Missing connection or account-position data does not mean zero balances/risk. Monitor creation, trade execution and actual outcomes are distinct states.",
        )}
      </p>
      <ul>
        {(fa
          ? [
              "خوانش حساب فیوچرز/وام و اسکن قرارداد فقط در محدوده منابع پاسخ‌داده‌شده معتبر است؛ داده ناموجود کامل فرض نمی‌شود.",
              "دفتر خرید نیازمند تطبیق حساب و موجودی است؛ هزینه کامل، مجوز خرج، LP و برداشت‌پذیری پاداش بدون شواهد کافی نامعلوم‌اند.",
              "اهداف، اختیار اتوماسیون محدود و نتیجه واقعی تصمیم‌های قبلی خودکار فرض نمی‌شود.",
            ]
          : r.missingCapabilities
        ).map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
      <div className="frc-actions">
        <button onClick={() => onOpenRoute?.("/wallet")}>
          {t(
            "بررسی کیف پول و امضا در مسیر امن",
            "Review wallet in secure flow",
          )}
        </button>
        <button onClick={() => onOpenRoute?.("/farm")}>
          {t(
            "بررسی پروتکل و پیش‌پرواز؛ نه اجرای خودکار",
            "Protocol review and preflight, not auto execution",
          )}
        </button>
      </div>
      <p className="frc-notice">
        {t(
          "هیچ کلید یا عبارت بازیابی به تحلیل‌گر داده نمی‌شود. این گزارش اختیار امضا ندارد. تأییدهای بالا فقط برای پایش است؛ معامله نیازمند پیش‌پرواز تازه و تأیید جداگانه کیف پول است. توصیه یا تضمین بازده نیست.",
          "No key or seed is supplied to the analyzer. This report cannot sign. Confirmation above creates only a monitor; trades need fresh preflight and separate wallet approval. Not advice or a return guarantee.",
        )}
      </p>
      </details>
    </section>
  );
}
