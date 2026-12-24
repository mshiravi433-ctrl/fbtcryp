import GuidedStockReport from "./GuidedStockReport.jsx";
import GuidedPairReport from "./GuidedPairReport.jsx";
import { GuidedMiniChart } from "./GuidedMiniChart.jsx";
export { GuidedMiniChart } from "./GuidedMiniChart.jsx";
import {
  buildGuidedReportModel,
  legacyGuidedEvidence,
} from "../lib/intent-ai/guidedReportModel.js";
import GuidedReadableReport from "./GuidedReadableReport.jsx";
import {
  SPECULATION_ENABLED,
  PERP_TERMINAL_ENABLED,
  SPOT_TRADE_ENABLED,
} from "../lib/features.js";
import GuidedAssetPicker from "./GuidedAssetPicker.jsx";
import { surfaceFor } from "../lib/intent-ai/guidedSurfaces.js";
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from "react";
const GuidedDomainReport = lazy(() => import('./GuidedDomainReport.jsx'));
const GuidedFuturesReport = lazy(() => import('./GuidedFuturesReport.jsx'));
const GuidedLabWorkspace = lazy(() => import('./GuidedLabWorkspace.jsx'));
import {
  answerGuided,
  createGuidedState,
  guidedMenus,
  guidedSteps,
  handoffRoute,
} from "../lib/intent-ai/guidedFinance.js";
import { guidedCatalog } from "../lib/intent-ai/guidedFinanceCatalog.js";
import {
  boundedRead,
  poolScenarioReport,
} from "../lib/intent-ai/guidedFinanceData.js";
import { feePercentString } from "../lib/feeBps.js";
import { guidedText } from "./GuidedFinanceCopy.js";
import "./GuidedFinanceCard.css";

export default function GuidedFinanceCard({
  state,
  locale = "en",
  onChange,
  onOpenRoute,
  onPrompt,
  onCatalog,
  wallet,
  portfolio,
  disabled = false,
  services = {},
  cortexTick = null,
  solanaAddress = null,
}) {
  const text = guidedText(locale, state.category),
    id = useId(),
    fa = locale.startsWith("fa");
  const [catalog, setCatalog] = useState(null),
    [solanaMarket, setSolanaMarket] = useState(null),
    [value, setValue] = useState(""),
    [invalid, setInvalid] = useState(false),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(false),
    [retry, setRetry] = useState(0),
    [technicalOpen, setTechnicalOpen] = useState(false);
  const sequence = useRef(0),
    lock = useRef(false),
    stateRef = useRef(state);
  stateRef.current = state;
  useEffect(() => {
    let alive = true;
    setCatalog(null);
    setError(false);
    (async () => {
      let market = null;
      if (
        !disabled &&
        state.category === "loan" &&
        String(state.values.chain) === "900001"
      ) {
        try {
          market = await boundedRead(
            services.solanaMarket ||
              (async () => {
                const lending = await import("../lib/solanaLending.js");
                return lending.readSolanaLendingMarket({
                  wallet: solanaAddress,
                });
              }),
          );
        } catch {
          /* honest empty selector */
        }
      }
      const next = await (services.catalog || guidedCatalog)(state, {
        solanaMarket: market,
      });
      if (alive) {
        setCatalog(next);
        setSolanaMarket(market);
        onCatalog?.(next);
      }
    })().catch(() => {
      if (alive) setError(true);
    });
    return () => {
      alive = false;
    };
  }, [
    state.category,
    state.action,
    solanaAddress,
    state.values.chain,
    state.values.toChain,
    state.values.country,
    retry,
    disabled,
  ]);
  useEffect(() => {
    sequence.current++;
    lock.current = false;
    setLoading(false);
    setValue("");
    setInvalid(false);
  }, [state.action, state.step, state.phase, disabled]);
  useEffect(
    () => () => {
      sequence.current++;
    },
    [],
  );
  const steps = guidedSteps(state.category, state.action),
    field = steps[state.step];
  const change = (next) => {
    if (!disabled) onChange?.(next);
  };
  const choose = (action) => change(createGuidedState(state.category, action));
  const answer = (event) => {
    event?.preventDefault();
    if (!catalog || disabled) return;
    const next = answerGuided(state, value, catalog);
    setInvalid(!next);
    if (next) change(next);
  };
  const back = () => {
    if (!steps.length) {
      change(createGuidedState(state.category));
      return;
    }
    const step = Math.max(
      0,
      state.phase === "form" ? state.step - 1 : steps.length - 1,
    );
    const values = Object.fromEntries(
      Object.entries(state.values).filter(([key]) => steps.indexOf(key) < step),
    );
    change({ ...state, values, step, phase: "form", report: null });
  };
  const analyze = async () => {
    if (disabled || lock.current || !catalog) return;
    lock.current = true;
    const seq = ++sequence.current;
    setLoading(true);
    setError(false);
    try {
      const report = await boundedRead(
        async () =>
          (
            services.analyze ||
            (await import("../lib/intent-ai/guidedAnalysisRuntime.js"))
              .runGuidedAnalysis
          )(state, catalog, {
            locale,
            wallet,
            portfolio,
            solanaMarket,
            cortexTick,
            solanaAddress,
          }),
        120000,
      );
      if (sequence.current === seq && stateRef.current === state)
        change({ ...state, phase: "analysis", report });
    } catch {
      if (sequence.current === seq) setError(true);
    } finally {
      if (sequence.current === seq) {
        lock.current = false;
        setLoading(false);
      }
    }
  };
  const autoRead = useRef(null);
  useEffect(() => {
    if (state.phase === "menu") autoRead.current = null;
    if (!surfaceFor(state) || state.phase !== "review" || !catalog || disabled)
      return;
    const key = `${state.category}/${state.action}/${JSON.stringify(state.values)}`;
    if (autoRead.current === key) return;
    autoRead.current = key;
    void analyze();
  }, [state.phase, state.action, state.category, catalog, disabled]);
  const report = useMemo(() => {
    if (!state.report || state.report.presentation || !surfaceFor(state))
      return state.report;
    const presentation = buildGuidedReportModel(state, state.report, {
      locale,
      spec: surfaceFor(state),
      data: legacyGuidedEvidence(state.report.metrics),
    });
    presentation.overview =
      (fa
        ? "این پاسخ قبلاً ذخیره شده است؛ قالب آن خواناتر شده اما داده تازه خوانده نشده. برای داده جدید «دوباره تلاش کن» را بزن. "
        : "This is a saved response: its display was upgraded, but no data was reread. Retry for a fresh report. ") +
      presentation.overview;
    return { ...state.report, presentation };
  }, [state.report, state.category, state.action, locale]);
  const route = catalog && handoffRoute(state, catalog);
  const venueEnabled =
    !(state.category === "lab" && !SPECULATION_ENABLED) &&
    !(
      state.category === "futures" &&
      (state.action === "spot" ? !SPOT_TRADE_ENABLED : !SPECULATION_ENABLED)
    ) &&
    !(
      state.category === "futures" &&
      state.action === "terminal" &&
      !PERP_TERMINAL_ENABLED
    ) &&
    !(
      state.category === "stocks" &&
      ["ostium", "derivatives"].includes(state.action) &&
      !SPECULATION_ENABLED
    );
  let options = null;
  if (field === "chain" || field === "toChain")
    options = (catalog?.chains || [])
      .filter((c) => field !== "toChain" || String(c.id) !== state.values.chain)
      .map((c) => ({
        value: String(c.id),
        label: c.name,
        name: c.name,
        chainId: String(c.id),
      }));
  if (field === 'country') options = (catalog?.countries || []).map(c => ({ value: c.id, label: `${c.name} · ${c.id}`, name: c.name }));
  if (["from", "to", "collateral"].includes(field))
    options = (
      field === "to" && state.category === "bridge"
        ? catalog?.destinationTokens
        : catalog?.tokens || []
    )
      ?.filter(
        (t) =>
          field !== "to" ||
          state.category !== "swap" ||
          t.key !== state.values.from,
      )
      .map((t) => ({
        value: t.key,
        label: `${t.symbol}${t.name && t.name !== t.symbol ? ` · ${t.name}` : ""}${state.category === "stocks" ? ` · ${(t.address || t.mint || t.instrumentId || t.referenceId || "").replace(/^(.{8}).*(.{6})$/, "$1…$2")}` : ""}`,
        name: t.name,
        symbol: t.symbol,
        chainId: t.chainId || state.values.chain,
      }));
  const displayValue = (key, v) => {
    if (state.labels?.[key]) return state.labels[key];
    if (["chain", "toChain"].includes(key))
      return catalog?.chains.find((c) => String(c.id) === v)?.name || v;
    if (["from", "to", "collateral"].includes(key))
      return (
        (key === "to" && state.category === "bridge"
          ? catalog?.destinationTokens
          : catalog?.tokens
        )?.find((t) => t.key === v)?.symbol || v
      );
    return v === "connected" ? text("connected") : v;
  };
  const fieldLabel = field === 'leverage' ? (fa ? 'اهرم فرضی پژوهش (۱ تا سقف بازار)' : 'Hypothetical research leverage (1 to venue maximum)') : state.category === 'shop' && field === 'from' ? (fa ? 'خانوادهٔ کدام محصول را بررسی کنم؟' : 'Which product family should I review?') : field === 'country' ? (fa ? 'کشور مصرف محصول را انتخاب کن' : 'Choose the product redemption country') : state.category === 'futures' && field === 'budget' ? (fa ? 'مارجین فرضی سناریو (دلار)؛ نه سفارش واقعی' : 'Hypothetical scenario margin (USD); not an order') : ['stocks', 'futures', 'shop'].includes(state.category) && field === 'from' ? (fa ? 'کدام توکن یا ابزار را تحلیل کنم؟' : 'Which token or instrument should I analyze?') : text(field === "address" ? "addressQuestion" : field);
  return (
    <section
      className="gfc"
      data-testid="guided-finance"
      data-category={state.category}
      data-phase={state.phase}
      aria-label={text(state.category)}
      dir={fa ? "rtl" : "ltr"}
    >
      <header>
        <span className="gfc-emblem" aria-hidden="true">
          ✦
        </span>
        <div>
          <strong>{text(state.category)}</strong>
          <small>{state.action ? text(state.action) : text("intro")}</small>
        </div>
      </header>
      {state.phase === "menu" && (
        <div className="gfc-options">
          {guidedMenus[state.category].map((action) => (
            <button
              type="button"
              key={action}
              disabled={disabled}
              onClick={() => choose(action)}
            >
              {text(action)}
              <span aria-hidden="true">›</span>
            </button>
          ))}
        </div>
      )}
      {state.phase === "menu" && (
        <details className="gfc-directory">
          <summary>
            {fa ? "همهٔ بخش‌ها و ابزارها" : "All services & tools"}
          </summary>
          <div className="gfc-options">
            {Object.keys(guidedMenus)
              .filter((k) => k !== state.category)
              .map((k) => (
                <button
                  type="button"
                  key={k}
                  disabled={disabled}
                  onClick={() =>
                    onPrompt?.(
                      {
                        loan: "وام",
                        farm: "فارم",
                        wallet: "کیف پول",
                        whales: "نهنگ ها",
                        swap: "سواپ",
                        bridge: "بریج",
                        protection: "محافظت",
                        insurance: "بیمه",
                        security: "امنیت",
                        learn: "یادگیری",
                        lab: "آزمایشگاه",
                        rewards: "امتیاز",
                        developers: "توسعه دهنده",
                        global: "جهانی",
                        signals: "سیگنال",
                        futures: "فیوچرز",
                        stocks: "سهام",
                        news: "اخبار",
                        shop: "فروشگاه",
                      }[k],
                    )
                  }
                >
                  {guidedText(locale, k)(k)}
                </button>
              ))}
          </div>
        </details>
      )}
      {state.action === "explain" && (
        <div className="gfc-report">
          <p>
            {text(state.category === "swap" ? "explainSwap" : "explainBridge")}
          </p>
          <p>
            {text("fee")}: <b>{feePercentString()}%</b> · {text("readOnly")}
          </p>
          <details>
            <summary>{text("networks")}</summary>
            <p>
              {catalog?.chains.map((c) => c.name).join(" · ") ||
                text("loading")}
            </p>
          </details>
          <button
            type="button"
            disabled={disabled}
            onClick={() => choose(state.category)}
          >
            {text(state.category)}
          </button>
        </div>
      )}
      {state.phase === "form" && state.action !== "explain" && (
        <form onSubmit={answer}>
          <div className="gfc-step">
            <span>
              {state.step + 1} / {steps.length}
            </span>
            <label htmlFor={id}>
              {fieldLabel}
            </label>
          </div>
          {options ? (
            <GuidedAssetPicker
              id={id}
              label={fieldLabel}
              options={options}
              value={value}
              disabled={disabled || !catalog}
              locale={locale}
              kind={["chain", "toChain"].includes(field) ? "chain" : "token"}
              onChange={(next) => {
                setValue(next);
                setInvalid(false);
              }}
            />
          ) : (
            <input
              id={id}
              type="text"
              inputMode={field === "address" ? "text" : "decimal"}
              autoComplete="off"
              value={value}
              maxLength={field === "address" ? 64 : 32}
              onChange={(e) => {
                setValue(e.target.value);
                setInvalid(false);
              }}
              disabled={disabled}
              placeholder={state.action === "hundred" ? "100" : undefined}
              required
            />
          )}
          {field === "address" && wallet?.address && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => change(answerGuided(state, "connected", catalog))}
            >
              {text("connected")}
            </button>
          )}
          {options && catalog && !options.length && (
            <p role="status">{text("noTokens")}</p>
          )}
          {invalid && <p role="alert">{text("invalid")}</p>}
          <div className="gfc-actions">
            {state.step > 0 && (
              <button type="button" disabled={disabled} onClick={back}>
                {text("back")}
              </button>
            )}
            <button
              type="submit"
              className="gfc-primary"
              disabled={
                disabled ||
                !catalog ||
                !value ||
                Boolean(options && !options.length)
              }
            >
              {text("next")}
            </button>
          </div>
        </form>
      )}
      {Object.keys(state.values).length > 0 && (
        <details className="gfc-inputs">
          <summary>{text("review")}</summary>
          <dl>
            {Object.entries(state.values).map(([key, v]) => (
              <div key={key}>
                <dt>{text(key)}</dt>
                <dd>{displayValue(key, v)}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      {state.phase === "review" && (
        <div className="gfc-actions">
          <button type="button" disabled={disabled || loading} onClick={back}>
            {text("back")}
          </button>
          <button
            type="button"
            className="gfc-primary"
            disabled={disabled || loading || !catalog}
            onClick={analyze}
          >
            {text("analyze")}
          </button>
        </div>
      )}
      {loading && (
        <p role="status" className="gfc-loading">
          {text("loading")}
        </p>
      )}
      {error && <p role="alert">{text("unavailable")}</p>}
      {(error || Boolean(options && catalog && !options.length)) && (
        <button
          type="button"
          disabled={disabled || loading}
          onClick={() => {
            setRetry((r) => r + 1);
            if (state.phase === "review" || state.phase === "analysis")
              void analyze();
          }}
        >
          {text("retry")}
        </button>
      )}
      {state.phase === "analysis" && report && (
        <div className="gfc-report">
          {report.observedAt && (
            <small>
              {text("fresh")}:{" "}
              {new Date(report.observedAt).toLocaleString(locale)}
            </small>
          )}
          {report.stockAnalysis ? <GuidedStockReport stock={report.stockAnalysis} report={report} locale={locale} /> : state.category === 'stocks' ? <p>{fa ? 'گزارش قدیمی است؛ برای نمودار و تحلیل اختصاصی، دارایی را دوباره انتخاب کن.' : 'This is an old report. Select an instrument again for its chart and focused analysis.'}</p> : report.pairAnalysis ? <GuidedPairReport pair={report.pairAnalysis} report={report} catalog={catalog} locale={locale} /> : <>
          {report.futuresAnalysis && <Suspense fallback={<p>{text('loading')}</p>}><GuidedFuturesReport report={report} locale={locale} /></Suspense>}
          {report.domainResearch && <Suspense fallback={<p>{text('loading')}</p>}><GuidedDomainReport domain={report.domainResearch} report={report} locale={locale} /></Suspense>}
          {state.category === 'lab' && venueEnabled && <Suspense fallback={<p>{text('loading')}</p>}><GuidedLabWorkspace action={state.action} locale={locale} disabled={disabled} /></Suspense>}
          {report.presentation && !report.domainResearch && !report.futuresAnalysis && (
            <GuidedReadableReport
              model={report.presentation}
              locale={locale}
              readAt={report.readAt}
            />
          )}
          {!report.domainResearch && !report.futuresAnalysis && (!report.presentation || !surfaceFor(state)) && (
            <dl>
              {report.metrics?.map((row, i) => (
                <div key={i}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {!report.domainResearch && !report.futuresAnalysis && report.lines?.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
          {!report.domainResearch && !report.futuresAnalysis && report.charts?.map((chart, i) => (
            <GuidedMiniChart
              key={i}
              chart={chart}
              label={text(chart.scenario ? "scenario" : "chart")}
            />
          ))}
          {report.pools?.length > 0 && (
            <div className="gfc-pools">
              {report.pools.map((pool) => (
                <button
                  key={pool.id}
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    change({
                      ...state,
                      report: poolScenarioReport(
                        report,
                        pool,
                        state.values,
                        locale,
                      ),
                    })
                  }
                >
                  <b>
                    {pool.project} · {pool.symbol}
                  </b>
                  <span>
                    APY {pool.apy.toFixed(2)}% · TVL $
                    {pool.tvlUsd.toLocaleString("en-US")}
                  </span>
                  <small>{text("selectPool")}</small>
                </button>
              ))}
            </div>
          )}
          <details className="gfc-risk">
            <summary>{text("limits")}</summary>
            {report.warnings?.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
            <p>
              {report.presentation
                ? fa
                  ? "این گزارش خواندنی است؛ نه سفارش اجرا شده، نه تضمین سود یا تأیید مستقل امنیت."
                  : "Read-only research: not an executed order, return guarantee or independent safety attestation."
                : text("noGuarantee")}
            </p>
          </details>
          {report.sources?.length > 0 && (
            <small>
              {report.sources.join(" · ")} ·{" "}
              {new Date(report.readAt).toLocaleString(locale)}
            </small>
          )}
          {!!report.engineFindings?.length && (
            <div className="gfc-engine">
              <h4>
                {fa
                  ? "مدل موتور فرصت؛ نه بازده قطعی"
                  : "Opportunity-engine model — not a return promise"}
              </h4>
              {report.engineFindings.map((row, i) => (
                <p key={i}>
                  <strong>{row.title}</strong>
                  {row.evidenceEligible === false && (
                    <small>
                      <br />
                      {fa
                        ? "برای تصمیم کنار گذاشته شد: هویت، تازگی یا پوشش شواهد کامل نیست؛ فقط خروجی مدل."
                        : "Excluded from decisions: identity, freshness or coverage is incomplete; model output only."}
                    </small>
                  )}
                  <br />
                  {fa
                    ? "خالص تخمینی پس از هزینه"
                    : "Modeled net after costs"}:{" "}
                  {row.netProfitUsd == null ? "—" : `$${row.netProfitUsd}`} ·{" "}
                  {row.risk}
                  {!!row.reasons.length && (
                    <small>
                      <br />
                      {row.reasons.join(" · ")}
                    </small>
                  )}
                </p>
              ))}
            </div>
          )}
          {report.cortex && (
            <details className="gfc-engine">
              <summary>
                {fa
                  ? "جزئیات فنی فرضیه کورتکس دستگاه؛ نه قیمت یا تضمین"
                  : "Technical device Cortex hypothesis — not a quote or guarantee"}
              </summary>
              {Object.entries(report.cortex.readout).map(([key, v]) => (
                <p key={key} dir="ltr">
                  {key}: {String(v)}
                </p>
              ))}
            </details>
          )}
          {report.advisory?.external === true &&
            report.advisory.degraded !== true && (
              <div className="gfc-engine">
                <h4>
                  {fa
                    ? "جمع‌بندی مدل خارجی از شواهد همین درخواست"
                    : "External model synthesis of this request’s evidence"}
                </h4>
                <small>
                  {report.advisory.provider}
                  {report.advisory.degraded ? " · fallback" : ""}
                </small>
                <p style={{ whiteSpace: "pre-wrap" }}>{report.advisory.text}</p>
                <small>
                  {fa
                    ? "تفسیر یک مدل؛ نه منبع مستقل، تضمین صحت یا اجماع چند ارائه‌دهنده."
                    : "One model’s interpretation, not an independent source, correctness guarantee or multi-provider consensus."}
                </small>
              </div>
            )}
          {!venueEnabled && (
            <p className="gfc-note">
              {fa
                ? "این تب در تنظیمات این نسخه فعال نیست؛ تحلیل خواندنی است و لینک صفحهٔ غیرفعال نمایش داده نمی‌شود."
                : "This venue tab is disabled by this build’s feature flags. Research is read-only; an unavailable page link is not offered."}
            </p>
          )}
          {report.advisory?.degraded === true && (
            <p className="gfc-note">
              {fa
                ? "مدل خارجی پاسخ تأییدشده نداد؛ متن جایگزین تکراری به‌عنوان تحلیل نمایش داده نمی‌شود. جمع‌بندی عددی بالا فقط از داده‌های همین گزارش است."
                : "No verified external model reply; repetitive fallback prose is not shown as analysis. The numerical synthesis above uses only this report’s observations."}
            </p>
          )}
          {!!report.reads?.length && (
            <details className="gfc-diagnostics">
              <summary>
                {fa
                  ? "منابع و وضعیت واقعی اتصال"
                  : "Sources & actual connection status"}
              </summary>
              {report.presentation && surfaceFor(state) && (
                <details
                  onToggle={(event) =>
                    setTechnicalOpen(event.currentTarget.open)
                  }
                >
                  <summary>
                    {fa
                      ? "فیلدهای فنی محدود منبع؛ برای عیب‌یابی"
                      : "Bounded technical source fields — diagnostics"}
                  </summary>
                  {technicalOpen && (
                    <dl>
                      {report.metrics?.map((row, i) => (
                        <div key={i}>
                          <dt>{row.label}</dt>
                          <dd>{row.value}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </details>
              )}
              {report.reads.map((r, i) => (
                <div key={`${r.name}-${i}`} className="gfc-source">
                  <strong>{r.name}</strong>
                  <span data-status={r.status}>
                    {{
                      observed: fa ? "پاسخ دریافت شد" : "Response received",
                      partial: fa ? "دادهٔ ناقص" : "Partial coverage",
                      local: fa ? "محاسبهٔ داخلی" : "Local engine",
                      static: fa ? "دانش ثابت" : "Static knowledge",
                      unavailable: fa ? "در دسترس نیست" : "Unavailable",
                      fallback: fa ? "پاسخ جایگزین" : "Fallback",
                      "not-consulted": fa ? "فراخوانی نشد" : "Not consulted",
                    }[r.status] || r.status}
                  </span>
                  {r.provider && <small>{r.provider}</small>}
                  {r.code && <small dir="ltr">{r.code}</small>}
                </div>
              ))}
            </details>
          )}
          </>}
          {route && !report.executionBlocked && venueEnabled && (
            <>
              <button
                className="gfc-primary"
                type="button"
                disabled={disabled || loading}
                onClick={() => {
                  if (!disabled) onOpenRoute?.(route);
                }}
              >
                {report.stockAnalysis
                  ? (fa ? "مشاهدهٔ همین بخش سهام" : "Open this stocks section")
                  : report.pairAnalysis
                  ? (state.category === "bridge" ? (fa ? "ادامه در صفحهٔ پل" : "Continue to bridge") : (fa ? "ادامه در صفحهٔ سواپ" : "Continue to swap"))
                  : surfaceFor(state)
                  ? fa
                    ? "مشاهدهٔ همین تب در صفحه"
                    : "Open this page tab"
                  : text("open")}{" "}
                ↗
              </button>
              <p className="gfc-note">{text("returnHint")}</p>
            </>
          )}
          {state.category !== "stocks" && report.followups?.map((prompt, i) => (
            <button
              className="gfc-followup"
              type="button"
              key={i}
              disabled={disabled}
              onClick={() => onPrompt?.(prompt)}
            >
              {text("more")} · {prompt}
            </button>
          ))}
          <button type="button" disabled={disabled || loading} onClick={back}>
            {text("edit")}
          </button>
          <button
            type="button"
            disabled={disabled || loading}
            onClick={analyze}
          >
            {text("retry")}
          </button>
        </div>
      )}
      {state.phase === "cancelled" ? (
        <p>{text("cancelled")}</p>
      ) : (
        <footer>
          <small>{text("readOnly")}</small>
          <button
            type="button"
            disabled={disabled}
            onClick={() => change({ ...state, phase: "cancelled" })}
          >
            {text("cancel")}
          </button>
        </footer>
      )}
    </section>
  );
}
