import { useEffect, useId, useRef, useState } from "react";
import {
  answerGuided,
  createGuidedState,
  guidedMenus,
  guidedSteps,
  handoffRoute,
} from "../lib/intent-ai/guidedFinance.js";
import { guidedCatalog } from "../lib/intent-ai/guidedFinanceCatalog.js";
import {
  analyzeGuided,
  boundedRead,
  poolScenarioReport,
} from "../lib/intent-ai/guidedFinanceData.js";
import { feePercentString } from "../lib/feeBps.js";
import { guidedText } from "./GuidedFinanceCopy.js";
import "./GuidedFinanceCard.css";

export function GuidedMiniChart({ chart, label }) {
  const id = useId().replace(/:/g, "");
  const all = (chart.points || []).filter(
    (p) => Number.isFinite(p.t) && Number.isFinite(p.p),
  );
  if (all.length < 2) return null;
  const rows =
    all.length > 96
      ? Array.from(
          { length: 96 },
          (_, i) => all[Math.round((i * (all.length - 1)) / 95)],
        )
      : all;
  const min = Math.min(...all.map((p) => p.p)),
    max = Math.max(...all.map((p) => p.p)),
    range = Math.max(max - min, Math.abs(max) * 0.001, 1e-9);
  const t0 = rows[0].t,
    span = Math.max(rows.at(-1).t - t0, 1e-9);
  const points = rows
    .map(
      (p) =>
        `${8 + ((p.t - t0) / span) * 304},${77 - ((p.p - min) / range) * 64}`,
    )
    .join(" ");
  return (
    <figure className="gfc-chart">
      <figcaption>
        {chart.label} · {label}
      </figcaption>
      <svg viewBox="0 0 320 88" role="img" aria-label={chart.label}>
        <defs>
          <linearGradient id={id}>
            <stop stopColor="#62dcca" />
            <stop offset="1" stopColor="#af8dec" />
          </linearGradient>
        </defs>
        <polyline
          points={points}
          fill="none"
          stroke={`url(#${id})`}
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div dir="ltr">
        <span>{min.toLocaleString("en-US", { maximumFractionDigits: 6 })}</span>
        <span>{max.toLocaleString("en-US", { maximumFractionDigits: 6 })}</span>
      </div>
    </figure>
  );
}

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
}) {
  const text = guidedText(locale),
    id = useId(),
    fa = locale.startsWith("fa");
  const [catalog, setCatalog] = useState(null),
    [solanaMarket, setSolanaMarket] = useState(null),
    [value, setValue] = useState(""),
    [invalid, setInvalid] = useState(false),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(false),
    [retry, setRetry] = useState(0);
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
                return lending.readSolanaLendingMarket({ wallet: null });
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
    state.values.chain,
    state.values.toChain,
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
        () =>
          (services.analyze || analyzeGuided)(state, catalog, {
            locale,
            wallet,
            portfolio,
            solanaMarket,
          }),
        45000,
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
  const report = state.report,
    route = catalog && handoffRoute(state, catalog);
  let options = null;
  if (field === "chain" || field === "toChain")
    options = (catalog?.chains || [])
      .filter((c) => field !== "toChain" || String(c.id) !== state.values.chain)
      .map((c) => ({ value: String(c.id), label: c.name }));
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
        label: `${t.symbol}${t.name && t.name !== t.symbol ? ` · ${t.name}` : ""} · ${String(t.address || t.mint || "native").slice(0, 8)}`,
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
              <span aria-hidden="true">↗</span>
            </button>
          ))}
        </div>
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
              {text(field === "address" ? "addressQuestion" : field)}
            </label>
          </div>
          {options ? (
            <select
              id={id}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setInvalid(false);
              }}
              disabled={disabled || !catalog}
              required
            >
              <option value="">
                {catalog ? text(field) : text("loading")}
              </option>
              {options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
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
          <dl>
            {report.metrics?.map((row, i) => (
              <div key={i}>
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
          {report.lines?.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
          {report.charts?.map((chart, i) => (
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
          <details open className="gfc-risk">
            <summary>{text("limits")}</summary>
            {report.warnings?.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
            <p>{text("noGuarantee")}</p>
          </details>
          {report.sources?.length > 0 && (
            <small>
              {report.sources.join(" · ")} ·{" "}
              {new Date(report.readAt).toLocaleString(locale)}
            </small>
          )}
          {route && !report.executionBlocked && (
            <>
              <button
                className="gfc-primary"
                type="button"
                disabled={disabled || loading}
                onClick={() => {
                  if (!disabled) onOpenRoute?.(route);
                }}
              >
                {text("open")} ↗
              </button>
              <p className="gfc-note">{text("returnHint")}</p>
            </>
          )}
          {report.followups?.map((prompt, i) => (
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
