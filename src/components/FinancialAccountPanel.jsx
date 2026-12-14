import { lpSensitivity } from "../lib/intelligence/lpModel.js";
import { lazy, Suspense, useMemo, useState } from "react";
const FinancialOperationsPanel = lazy(
  () => import("./FinancialOperationsPanel.jsx"),
);
import { finite } from "../lib/intent-ai/financialReview.js";
import {
  evidenceBacktest,
  evaluateAllocationPolicy,
  explicitGoalProgress,
} from "../lib/intent-ai/financialReviewEngines.js";
import {
  pauseMonitor,
  resumeMonitor,
  cancelMonitor,
} from "../lib/intent-ai/os/monitorClient.js";
export default function FinancialAccountPanel({
  report: r,
  targets = {},
  locale = "fa",
  onHaltControls,
}) {
  const fa = locale.startsWith("fa"),
    t = (a, b) => (fa ? a : b),
    missing = t("داده در دسترس نیست", "Data unavailable");
  const fmt = (v, s = "") =>
      finite(v) == null
        ? missing
        : `${Number(v).toLocaleString(fa ? "fa-IR" : "en-US", { maximumFractionDigits: 2 })}${s}`,
    money = (v) => fmt(v, " USD");
  const date = (v) =>
    finite(v) == null
      ? missing
      : new Date(Number(v)).toLocaleString(fa ? "fa-IR" : "en-US");
  const [operationsOpen, setOperationsOpen] = useState(false);
  const [goalValues, setGoalValues] = useState({}),
    [monitorState, setMonitorState] = useState({}),
    [control, setControl] = useState(null),
    [busy, setBusy] = useState(false),
    [controlResult, setControlResult] = useState(null);
  const [backtestAsset, setBacktestAsset] = useState(""),
    [strategy, setStrategy] = useState("ema-cross"),
    [capital, setCapital] = useState(""),
    [fees, setFees] = useState(""),
    [slip, setSlip] = useState("");
  const [lpCapital, setLpCapital] = useState(""),
    [ratio, setRatio] = useState("");
  const lp = lpSensitivity({
    capitalUsd: lpCapital,
    relativePriceRatio: ratio,
  });
  const [cap, setCap] = useState(""),
    [floor, setFloor] = useState(""),
    [reserve, setReserve] = useState("");
  const accounts = r.accounts || {
    sources: [],
    positions: [],
    goals: [],
    monitors: [],
    transactions: [],
    alerts: [],
  };
  const bt = useMemo(
    () =>
      evidenceBacktest({
        series:
          r.backtestSeries?.find((s) => s.key === backtestAsset)?.series || [],
        strategyId: strategy,
        capitalUsd: capital,
        feeBps: fees,
        slippageBps: slip,
        now: r.generatedAt,
      }),
    [r, backtestAsset, strategy, capital, fees, slip],
  );
  const policy = useMemo(
    () =>
      evaluateAllocationPolicy(r.portfolio, targets, {
        maxAssetPct: cap,
        minReservePct: floor,
        reserveKeys: reserve ? [reserve] : [],
      }),
    [r.portfolio, targets, cap, floor, reserve],
  );
  const runControl = async () => {
    if (!control) return;
    setBusy(true);
    setControlResult(null);
    try {
      if (control.action === "halt") {
        const result = await onHaltControls?.();
        setControlResult(
          result?.ok && result.signed === false && result.fundsMoved === false
            ? { ok: true, kind: "halt" }
            : { ok: false },
        );
      } else {
        const action = {
          pause: pauseMonitor,
          resume: resumeMonitor,
          cancel: cancelMonitor,
        }[control.action];
        const result = await action(control.id);
        if (result?.ok && String(result.monitor?.id) === String(control.id)) {
          setMonitorState((prev) => ({
            ...prev,
            [control.id]: result.monitor,
          }));
          setControlResult({ ok: true, kind: "monitor" });
        } else setControlResult({ ok: false });
      }
    } catch {
      setControlResult({ ok: false });
    } finally {
      setBusy(false);
      setControl(null);
    }
  };
  return (
    <div data-testid="financial-account-panel">
      {r.capabilityAudit && (
        <details data-testid="financial-capability-audit">
          <summary>
            {t(
              "چه چیزی در این هوش مالی کامل یا عملیاتی نیست؟",
              "What is incomplete or not operational in this financial AI?",
            )}
          </summary>
          <p>
            {t(
              "وجود فایل، تست موفق یا تنظیمات، گواهی اجرای زنده نیست. این وضعیت فقط به شواهد همین گزارش مربوط است؛ درصد تکمیل یا اجازه معامله تولید نمی‌شود.",
              "Source files, passing fixtures and configuration are not live execution evidence. Status refers only to this report; no completion percentage or trade permission is inferred.",
            )}
          </p>
          <ul>
            {r.capabilityAudit.rows.map((c) => (
              <li key={c.id}>
                <strong>
                  {c.id}: {c.status}
                </strong>
                <p>{c.scope}</p>
                <ul>
                  {c.missing.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </details>
      )}

      <details onToggle={(e) => setOperationsOpen(e.currentTarget.open)}>
        <summary>
          {t(
            "حساب LP واقعی، ممیزی جامع بازه‌ای و عملیات محدود",
            "Actual LP, range-scoped approval audit and bounded operations",
          )}
        </summary>
        {operationsOpen && (
          <Suspense fallback={<p>…</p>}>
            <FinancialOperationsPanel locale={locale} />
          </Suspense>
        )}
      </details>
      <h4>
        {t(
          "حساب‌ها، وام، قرارداد و تراکنش — شواهد مشترک",
          "Accounts, lending, contracts and transactions — shared evidence",
        )}
      </h4>
      <p>
        {t(
          "داده شخصی حساب با فهرست عمومی بازار فرق دارد. وثیقه فیوچرز و سپرده وام به ارزش کیف پول اضافه نمی‌شوند؛ جمع سرمایه جهانی یا دوباره‌شماری ساخته نمی‌شود.",
          "Account evidence is distinct from public market lists. Futures margin and lending collateral are not added to wallet value; no global capital total or double counting is manufactured.",
        )}
      </p>
      {accounts.alerts?.length > 0 && (
        <ul role="alert">
          {accounts.alerts.map((a, i) => (
            <li key={i}>
              {a.code === "UNLIMITED_APPROVAL"
                ? `${t("مجوز خرج نامحدود مشاهده شد", "Observed unlimited allowance")}: ${a.chainId} · ${a.token} → ${a.spender}`
                : a.code === "LP_OUT_OF_RANGE"
                  ? `${t("پوزیشن LP خارج از بازه است؛ کارمزد جاری تضمین نمی‌شود", "LP position out of range; ongoing fees are not guaranteed")}: ${a.chainId} · NFT ${a.tokenId}`
                  : a.code === "NEAR_LIQUIDATION"
                    ? `${t("فاصله کم تا لیکوییدیشن", "Near liquidation")}: ${a.positionId} · ${fmt(a.distancePct, "%")}`
                    : `${t("سلامت پایین وام", "Low lending health factor")}: ${a.chainId} · ${fmt(a.healthFactor)}`}
            </li>
          ))}
        </ul>
      )}
      {accounts.lpPositions?.length > 0 && (
        <details>
          <summary>
            {t(
              "پوزیشن‌های LP بازخوانی‌شده در همین گزارش",
              "LP positions freshly re-read in this report",
            )}
          </summary>
          {accounts.lpPositions.map((p) => (
            <div key={p.tokenId}>
              <p>
                Uniswap v3 · Ethereum · NFT {p.tokenId} · block {p.block.number}{" "}
                · {date(p.observedAt)}
              </p>
              {p.tokens.map((x) => (
                <p key={x.address}>
                  {x.address} · {t("اصل خام", "Raw principal")}:{" "}
                  {x.principalRaw} ·{" "}
                  {t(
                    "کارمزد جدید خام از checkpoint",
                    "Raw new fees since checkpoint",
                  )}
                  : {x.accruedFeesSinceCheckpointRaw} ·{" "}
                  {t("قابل جمع‌آوری ترکیبی", "Mixed collectable")}:{" "}
                  {x.collectableRaw}
                </p>
              ))}
              {p.history && (
                <p>
                  {t(
                    "تطبیق تاریخچه طول عمر",
                    "Lifetime history reconciliation",
                  )}
                  : {p.history.status} ·{" "}
                  {p.history.reason ||
                    p.history.reasons?.join(" / ") ||
                    p.history.tokens
                      ?.map(
                        (x) =>
                          `${x.address}: ${x.lifetimePositionFeesRaw ?? "unavailable"}`,
                      )
                      .join(" · ")}
                </p>
              )}
              <p>
                {t(
                  "ارزش دلاری و سود تحقق‌یافته: داده در دسترس نیست؛ کارمزد خام طول عمر فقط با تاریخچه کامل قابل گزارش است. این پوزیشن‌ها به ارزش کیف پول اضافه نشده‌اند.",
                  "Dollar value and realized profit: unavailable; raw lifetime fees require complete history. These positions have not been added to wallet valuation.",
                )}
              </p>
            </div>
          ))}
        </details>
      )}
      {accounts.actionAccounting && (
        <p>
          {t(
            "دفتر عملیات محدود همین دستگاه؛ نه ممیزی مستقل",
            "Bounded-action ledger on this device; not an independent audit",
          )}
          : {accounts.actionAccounting.status} ·{" "}
          {accounts.actionAccounting.rows?.length || 0}
        </p>
      )}
      <div className="frc-table">
        <table>
          <caption>
            {t(
              "پوزیشن‌های واقعاً خوانده‌شده؛ پوشش فقط حساب‌ها/ونیوهای درخواست‌شده",
              "Observed positions; coverage only for requested accounts/venues",
            )}
          </caption>
          <thead>
            <tr>
              <th>{t("ونیو / دارایی / جهت", "Venue / asset / side")}</th>
              <th>{t("ارزش اسمی / وثیقه", "Notional / collateral")}</th>
              <th>{t("ورود / مارک", "Entry / mark")}</th>
              <th>{t("لیکوییدیشن / فاصله", "Liquidation / distance")}</th>
              <th>{t("سود باز / فاندینگ", "Open P&L / funding")}</th>
              <th>SL / TP</th>
            </tr>
          </thead>
          <tbody>
            {accounts.positions.map((p) => (
              <tr key={p.id}>
                <th>
                  {p.provider} · {p.symbol} · {p.side}
                </th>
                <td>
                  {money(p.notionalUsd)} / {money(p.collateralUsd)}
                </td>
                <td>
                  {money(p.entryPrice)} / {money(p.markPrice)}
                </td>
                <td>
                  {money(p.liquidationPrice)} /{" "}
                  {fmt(p.liquidationDistancePct, "%")}
                </td>
                <td>
                  {money(p.pnlUsd)} / {money(p.fundingUsd)}
                </td>
                <td>
                  {money(p.stopLoss)} / {money(p.takeProfit)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!accounts.positions.length && (
        <p>
          {accounts.leverage?.status === "read"
            ? t(
                "در حساب‌ها و ونیوهای پاسخ‌داده‌شده، پوزیشن باز گزارش نشد؛ درباره سایر ونیوها نتیجه‌گیری نمی‌شود.",
                "No open positions reported by the successfully read requested venues; no conclusion about other venues.",
              )
            : t(
                "پوزیشن شخصی تأییدپذیر در دسترس نیست؛ این به معنی نداشتن پوزیشن نیست.",
                "Verified personal positions unavailable; this does not mean there are no positions.",
              )}
        </p>
      )}
      <dl>
        <dt>
          {t(
            "بدهی / وثیقه وام خوانده‌شده",
            "Observed lending debt / collateral",
          )}
        </dt>
        <dd>
          {money(accounts.lending?.totalDebtUsd)} /{" "}
          {money(accounts.lending?.totalCollateralUsd)}
        </dd>
        <dt>
          {t(
            "کمترین ضریب سلامت اندازه‌گیری‌شده",
            "Lowest measured health factor",
          )}
        </dt>
        <dd>{fmt(accounts.lending?.healthFactor)}</dd>
        <dt>{t("قراردادهای اسکن‌شده", "Scanned contracts")}</dt>
        <dd>{fmt(Object.keys(accounts.scans || {}).length)}</dd>
      </dl>
      <p>
        {t(
          "خوانش وام فقط روی شبکه صریحِ حساب انجام می‌شود. اسکن توکن، ممیزی approval کیف پول یا تضمین امن بودن پروتکل نیست. فاصله لیکوییدیشن در صورت وجود، مدل همان ونیو است؛ قیمت ورود جای مارک گذاشته نمی‌شود.",
          "Lending is read only on the explicit account chain. Token scanning is not a wallet approval audit or protocol safety guarantee. Liquidation distance, when available, is the venue model; entry price never substitutes for mark.",
        )}
      </p>
      <details>
        <summary>
          {t(
            "دفتر خرید و پوشش واقعی سود",
            "Purchase ledger and actual P&L coverage",
          )}
        </summary>
        <p>
          {t(
            "تنها دفتر کاملِ حساب/قرارداد/شبکه مشخص، با تأیید تراکنش، ارزش‌گذاری معتبر و موجودی تطبیق‌یافته، بهای خرید تولید می‌کند. رکوردهای قدیمیِ فقط نماددار به حساب فعلی نسبت داده نمی‌شوند.",
            "Only a complete account/contract/chain-bound ledger with confirmed transactions, verified valuation and reconciled quantities produces cost basis. Legacy symbol-only records are not attributed to the current account.",
          )}
        </p>
        <dl>
          <dt>
            {t(
              "رکورد محلی فاقد هویت حساب/قرارداد",
              "Local records missing account/contract identity",
            )}
          </dt>
          <dd>{fmt(r.portfolio.ledger?.legacyUnscopedCount)}</dd>
          <dt>
            {t(
              "موقعیت با دفتر نامعتبر یا نامنطبق",
              "Positions with invalid or unreconciled ledger",
            )}
          </dt>
          <dd>{fmt(r.portfolio.ledger?.rejected?.length)}</dd>
        </dl>
      </details>
      <details>
        <summary>
          {t(
            "رسیدهای دستگاه؛ نه کل تاریخچه کیف پول",
            "Device receipts, not complete wallet history",
          )}
        </summary>
        <p>
          {t(
            "وضعیت زیر همان وضعیت ثبت‌شده است؛ submitted، queued و حتی برچسب محلی completed، بدون بررسی زنجیره اثبات تسویه جدید نیست. این تاریخچه قدیمی به یک حساب خاص محدود نشده و منبع سود/بهای خرید نیست.",
            "Statuses below are recorded receipt states; submitted, queued and even a local completed label are not a new on-chain settlement verification. This legacy device history is not account-scoped and is not a P&L or cost-basis source.",
          )}
        </p>
        {accounts.transactions.length ? (
          <ul>
            {accounts.transactions.slice(0, 15).map((tx, i) => (
              <li key={tx.id || i}>
                {tx.action} · {tx.fromSymbol} → {tx.toSymbol} · {tx.status} ·{" "}
                {date(tx.at)} ·{" "}
                {tx.txHash
                  ? `${tx.txHash.slice(0, 8)}…${tx.txHash.slice(-6)}`
                  : missing}
              </li>
            ))}
          </ul>
        ) : (
          <p>
            {t(
              "رسید محلی در این دستگاه در دسترس نیست.",
              "No local device receipts available.",
            )}
          </p>
        )}
      </details>
      <p>
        {r.riskHandoff?.written
          ? t(
              "تصویر کامل و تازه تخصیص کیف پول به ورودی مقایسه ریسکِ مسیر معامله وصل شد؛ این ذخیره محلی مجوز معامله نیست و پوزیشن مشتقه را به سرمایه کیف پول اضافه نمی‌کند.",
              "The complete fresh wallet allocation was shared with the trade-risk comparison input. This local snapshot is not trading permission and does not add derivative margin to wallet capital.",
            )
          : t(
              "تصویر قابل اتکایی برای تحویل به مقایسه ریسک معامله ذخیره نشد؛ مجوز اجرایی ایجاد نشده است.",
              "No reliable trade-risk comparison snapshot was stored; no execution permission was created.",
            )}
      </p>
      <h4>
        {t(
          "مجوزهای خرج مشاهده‌شده؛ نه گواهی امنیت",
          "Observed allowances, not a safety certificate",
        )}
      </h4>
      <p>
        {t(
          "پوشش فقط شبکه انتخابی و قراردادهای واقعاً خوانده‌شده است. نتیجه خالی، فقدان مجوزهای دیگر را اثبات نمی‌کند. زمان استفاده واقعی و مبلغ دلاری در دسترس نیست؛ گزارش هیچ revoke یا امضایی اجرا نمی‌کند.",
          "Coverage is limited to the selected chain and actually observed contracts. An empty result does not prove no other allowances. Actual last-use time and dollar exposure are unavailable; this report performs no revoke or signing.",
        )}
      </p>
      {(accounts.approvals || []).length ? (
        (accounts.approvals || []).map((s) => (
          <div key={s.id}>
            <p>
              {s.id} · {s.status} · {s.coverage || missing} ·{" "}
              {date(s.observedAt)}
            </p>
            <ul>
              {(s.rows || []).map((a) => (
                <li key={a.id}>
                  {a.symbol || a.token} → {a.spender} ·{" "}
                  {a.unlimited
                    ? t("نامحدود", "UNLIMITED")
                    : t("مقدار خام", "raw allowance")}{" "}
                  {a.unlimited ? "" : a.allowanceRaw}
                </li>
              ))}
            </ul>
          </div>
        ))
      ) : (
        <p>
          {t(
            "داده مجوزهای خرج در دسترس نیست",
            "Allowance evidence unavailable",
          )}
        </p>
      )}
      <h4>
        {t(
          "سیاست تخصیص صریح و کنترل وزن هدف",
          "Explicit allocation policy and target checks",
        )}
      </h4>
      <div className="frc-controls">
        <label>
          {t("سقف هر دارایی اقتصادی ٪", "Economic-asset cap %")}
          <input
            type="number"
            min="1"
            max="100"
            value={cap}
            onChange={(e) => setCap(e.target.value)}
          />
        </label>
        <label>
          {t("کف ذخیره انتخابی ٪", "Chosen reserve floor %")}
          <input
            type="number"
            min="0"
            max="100"
            value={floor}
            onChange={(e) => setFloor(e.target.value)}
          />
        </label>
        <label>
          {t(
            "ردیف ذخیره به انتخاب شما؛ نه فرض وجه نقد",
            "Your reserve holding, not assumed cash",
          )}
          <select value={reserve} onChange={(e) => setReserve(e.target.value)}>
            <option value="">—</option>
            {r.portfolio.rows.map((row) => (
              <option key={row.key} value={row.key}>
                {row.symbol} · {row.chainId}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p data-testid="financial-policy">
        {policy.ok
          ? policy.compliant
            ? t(
                "وزن هدف با همین سیاست صریح سازگار است؛ هنوز مجوز اجرا نیست.",
                "Targets meet this explicit policy; still not execution permission.",
              )
            : t(
                "وزن هدف سقف دارایی یا کف ذخیره را نقض می‌کند.",
                "Targets violate the asset cap or reserve floor.",
              )
          : t(
              "برای ارزیابی، سیاست و وزن‌های هدف معتبر را صریح وارد کنید.",
              "Enter explicit valid policy and target weights to evaluate.",
            )}
      </p>
      {policy.ok && policy.violations.length > 0 && (
        <ul>
          {policy.violations.map((v, i) => (
            <li key={i}>
              {v.code}: {fmt(v.actualPct, "%")} / {fmt(v.limitPct, "%")}
            </li>
          ))}
        </ul>
      )}
      <h4>
        {t(
          "تست تنش مشترک؛ مدل شرطی نه پیش‌بینی",
          "Shared stress testing; conditional model, not forecast",
        )}
      </h4>
      <p>
        {t(
          "بتای طبقه دارایی ثابت و فرضی است. شوک دی‌پگ ۳٪ و haircut نقدشوندگی ۴۰۰bps فرض سناریو هستند، نه احتمال وقوع یا هزینه قطعی خروج.",
          "Asset-bucket betas are fixed assumptions. A 3% depeg and 400bps liquidity haircut are scenario assumptions, not probabilities or executable exit costs.",
        )}
      </p>
      {r.stress?.scenarios?.map((s) => (
        <details key={s.id}>
          <summary>
            {fa ? s.titleFa : s.titleEn}: {money(s.deltaUsd)} ·{" "}
            {fmt(s.deltaPct, "%")}
          </summary>
          <p>{fa ? s.descriptionFa : s.descriptionEn}</p>
          <ul>
            {s.assumptions.map((a, i) => (
              <li key={i}>{fa ? a.fa : a.en}</li>
            ))}
          </ul>
        </details>
      ))}
      {!r.stress?.scenarios?.length && <p>{missing}</p>}
      {r.stress?.positionShocks?.length > 0 && (
        <p>
          {t(
            "شوک مستقل ۱۰٪ خلاف جهت هر پوزیشن؛ بدون جمع وثیقه مشترک",
            "Independent 10% adverse move per position; no shared collateral aggregation",
          )}
          :{" "}
          {r.stress.positionShocks
            .map(
              (p) =>
                `${p.symbol}: ${p.liquidatedUnderAssumption == null ? missing : p.liquidatedUnderAssumption ? t("در مدل به لیکوییدیشن می‌رسد", "Model reaches liquidation") : t("از آستانه گزارش‌شده عبور نمی‌کند؛ تضمین نیست", "Does not cross reported threshold; not a guarantee")}`,
            )
            .join(" / ")}
        </p>
      )}
      <h4>
        {t(
          "بک‌تست همان موتور استراتژی اتوماسیون",
          "Backtest using the same automation strategy engine",
        )}
      </h4>
      <p>
        {t(
          "حداقل ۳۵ close روزانه واقعی، پیوسته و تازه لازم است. نسخه روزانه EMA/RSI با نسخه ساعتی اجرای زنده یکسان فرض نمی‌شود. سرمایه و هزینه‌ها فرض صریح شما هستند؛ داده آزمایشی ساخته نمی‌شود.",
          "Requires at least 35 fresh contiguous observed daily closes. Daily EMA/RSI is not assumed equivalent to the hourly live variant. Capital and costs are your explicit assumptions; no synthetic history is generated.",
        )}
      </p>
      <div className="frc-controls">
        <label>
          {t("دارایی با تاریخچه واقعی", "Asset with observed history")}
          <select
            value={backtestAsset}
            onChange={(e) => setBacktestAsset(e.target.value)}
          >
            <option value="">—</option>
            {(r.backtestSeries || []).map((s) => (
              <option key={s.key} value={s.key}>
                {s.symbol} · {s.chainId}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("استراتژی روزانه", "Daily strategy")}
          <select
            value={strategy}
            onChange={(e) => setStrategy(e.target.value)}
          >
            <option value="ema-cross">EMA 9/21</option>
            <option value="rsi-reversion">RSI 14</option>
          </select>
        </label>
        <label>
          {t("سرمایه فرضی USD", "Hypothetical capital USD")}
          <input
            type="number"
            min="1"
            value={capital}
            onChange={(e) => setCapital(e.target.value)}
          />
        </label>
        <label>
          {t("کارمزد فرضی هر سمت bps", "Assumed fee per side bps")}
          <input
            type="number"
            min="0"
            max="1000"
            value={fees}
            onChange={(e) => setFees(e.target.value)}
          />
        </label>
        <label>
          {t("لغزش فرضی هر سمت bps", "Assumed slippage per side bps")}
          <input
            type="number"
            min="0"
            max="1000"
            value={slip}
            onChange={(e) => setSlip(e.target.value)}
          />
        </label>
      </div>
      {bt.ok ? (
        <div data-testid="financial-evidence-backtest">
          <p>
            {t(
              "بازده استراتژی / معیار خرید و نگهداری همان پنجره",
              "Strategy / same-window buy-and-hold return",
            )}
            : {fmt(bt.result.returnPct, "%")} /{" "}
            {fmt(bt.benchmark.returnPct, "%")} ·{" "}
            {t("افت بیشینه", "Max drawdown")}:{" "}
            {fmt(bt.result.maxDrawdownPct, "%")} ·{" "}
            {t("معاملات بسته‌شده", "Closed trades")}: {fmt(bt.result.trades)}
          </p>
          <p>
            {date(bt.startAt)} — {date(bt.endAt)} ·{" "}
            {t(
              "خروج نهایی، گس و مالیات لحاظ نشده؛ سود قابل برداشت نیست.",
              "Final exit costs, gas and tax excluded; not withdrawable profit.",
            )}
          </p>
        </div>
      ) : (
        <p>
          {t(
            "بک‌تست اجرا نشد: سرمایه/هزینه صریح و حداقل ۳۵ روز تاریخچه معتبر لازم است.",
            "Backtest not run: explicit capital/costs and at least 35 valid daily closes are required.",
          )}
        </p>
      )}
      <h4>
        {t(
          "حساسیت LP با مدل مشترک بازده",
          "LP sensitivity using the shared yield model",
        )}
      </h4>
      <p>
        {t(
          "مدل فرضی constant-product با وزن ۵۰/۵۰ و قیمت ثابت توکن دوم؛ برای concentrated liquidity یا ارزش‌گذاری پوزیشن واقعی معتبر نیست. کارمزد کسب‌شده و هزینه خروج نامعلوم، صفر فرض نمی‌شوند.",
          "Hypothetical full-range constant-product 50/50 model with token B price fixed; not valid for concentrated liquidity or actual position valuation. Unknown earned fees and exit costs are not assumed zero.",
        )}
      </p>
      <div className="frc-controls">
        <label>
          {t(
            "سرمایه اولیه فرضی LP (USD)",
            "Hypothetical initial LP capital (USD)",
          )}
          <input
            type="number"
            min="0"
            value={lpCapital}
            onChange={(e) => setLpCapital(e.target.value)}
          />
        </label>
        <label>
          {t(
            "نسبت قیمت نسبی نهایی به اولیه",
            "Final / initial relative price ratio",
          )}
          <input
            type="number"
            min="0"
            value={ratio}
            onChange={(e) => setRatio(e.target.value)}
          />
        </label>
      </div>
      {lp.ok ? (
        <p data-testid="financial-lp-model">
          IL: {fmt(lp.ilPct, "%")} ·{" "}
          {t("ارزش LP / نگهداری ساده", "LP / buy-and-hold value")}:{" "}
          {money(lp.lpValueUsd)} / {money(lp.holdValueUsd)} ·{" "}
          {t("خالص پس از هزینه", "After-cost net value")}: {missing}
        </p>
      ) : (
        <p>
          {t(
            "برای حساسیت LP سرمایه و نسبت قیمت معتبر لازم است؛ پوزیشن LP واقعی در دسترس نیست.",
            "Enter valid capital and price ratio for LP sensitivity; actual LP positions unavailable.",
          )}
        </p>
      )}
      <h4>{t("جریان تأییدشده پول هوشمند", "Verified smart-money flow")}</h4>
      {r.smartMoney?.rows?.length ? (
        <ul>
          {r.smartMoney.rows.map((flow, i) => (
            <li key={i}>
              {flow.chain} · {flow.token.slice(0, 7)}… · {flow.signal} ·{" "}
              {money(flow.netFlowUsd)} ·{" "}
              {t(
                "قدرت شواهد؛ نه احتمال سود",
                "Evidence strength, not profit probability",
              )}
              : {fmt(flow.confidence, "%")} ·{" "}
              {t("تطبیق قرارداد با سبد", "Contract match to holdings")}:{" "}
              {fmt(flow.holdingKeys.length)}
            </li>
          ))}
        </ul>
      ) : (
        <p>
          {t(
            "اجماع swap تأییدشده و تازه در دسترس نیست؛ انتقال نهنگ یا جریان صرافی جای سیگنال خرید/فروش گذاشته نمی‌شود.",
            "No fresh verified swap consensus available; whale transfers or exchange flows are not promoted to buy/sell signals.",
          )}
        </p>
      )}
      <h4>
        {t(
          "اهداف واقعی دستگاه؛ بدون تخصیص خیالی سرمایه",
          "Actual device goals; no invented capital allocation",
        )}
      </h4>
      {accounts.goals.length ? (
        accounts.goals.map((g) => {
          const progress = explicitGoalProgress(g, {
            allocatedValue: goalValues[g.id],
            now: r.generatedAt,
          });
          return (
            <div key={g.id} className="frc-notice">
              <strong>{g.name}</strong> · {g.status} · {t("هدف", "Target")}:{" "}
              {fmt(g.targetAmount, ` ${g.currency || "?"}`)} ·{" "}
              {date(g.targetDate)}
              <label>
                {t(
                  "ارزش فعلیِ صریحاً اختصاص‌یافته به همین هدف (واحد ارز هدف)",
                  "Current value explicitly allocated to this goal (goal currency)",
                )}
                <input
                  type="number"
                  min="0"
                  value={goalValues[g.id] ?? ""}
                  onChange={(e) =>
                    setGoalValues((prev) => ({
                      ...prev,
                      [g.id]: e.target.value,
                    }))
                  }
                />
              </label>
              {progress.ok ? (
                <p>
                  {t(
                    "پیشرفت مبلغ هدف؛ نه سود",
                    "Target funding progress, not profit",
                  )}
                  : {fmt(progress.targetProgressPct, "%")} ·{" "}
                  {t("باقی‌مانده", "Remaining")}:{" "}
                  {fmt(progress.remainingAmount, ` ${progress.currency}`)}
                </p>
              ) : (
                <p>
                  {t(
                    "کل پرتفوی به این هدف نسبت داده نشده است.",
                    "The whole portfolio has not been assigned to this goal.",
                  )}
                </p>
              )}
            </div>
          );
        })
      ) : (
        <p>
          {t(
            "هدف خوانده‌شده‌ای موجود نیست؛ وضعیت اتصال در منابع گزارش شده است.",
            "No goals were read; connection status is listed under sources.",
          )}
        </p>
      )}
      <h4>{t("ارزش شفاف پاداش", "Transparent reward value")}</h4>
      <p>
        {t("امتیاز وفاداری مشاهده‌شده", "Observed loyalty points")}:{" "}
        {fmt(accounts.rewards?.points)} ·{" "}
        {t("ارزش نقدی / مبلغ قابل برداشت", "Cash value / withdrawable value")}:{" "}
        {money(accounts.rewards?.cashValueUsd)} /{" "}
        {money(accounts.rewards?.withdrawableValueUsd)}
      </p>
      <p>
        {t(
          "امتیازهای دفتر وفاداری، موجودی توکن یا پول نیستند و به سرمایه، سود یا وثیقه شما اضافه نمی‌شوند. گزارش هیچ claim یا برداشت پاداشی اجرا نمی‌کند.",
          "Loyalty-ledger points are not token balances or money and are not added to capital, profit or collateral. This report executes no reward claim or withdrawal.",
        )}
      </p>
      <h4>
        {t(
          "پایش متصل و وضعیت واقعی اتوماسیون",
          "Connected monitoring and actual automation state",
        )}
      </h4>
      {accounts.monitors.length ? (
        <ul>
          {accounts.monitors.map((original) => {
            const m = monitorState[original.id] || original;
            return (
              <li key={m.id}>
                {m.label || m.asset?.symbol || m.type} · {m.status} ·{" "}
                {fmt(m.intervalMinutes)} {t("دقیقه", "minutes")}
                <div className="frc-actions">
                  <button
                    disabled={busy}
                    onClick={() => setControl({ action: "pause", id: m.id })}
                  >
                    {t("توقف این پایش", "Pause this monitor")}
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => setControl({ action: "resume", id: m.id })}
                  >
                    {t("ازسرگیری این پایش", "Resume this monitor")}
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => setControl({ action: "cancel", id: m.id })}
                  >
                    {t("لغو این پایش", "Cancel this monitor")}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p>
          {t(
            "پایش ثبت‌شده‌ای از سرور خوانده نشد.",
            "No registered server monitor was read.",
          )}
        </p>
      )}
      {accounts.autonomy ? (
        <div>
          <p>
            {t("موتور محلی همین مرورگر", "This browser local engine")}:{" "}
            {accounts.autonomy.mode} ·{" "}
            {accounts.autonomy.running
              ? t("روشن", "Running")
              : t("متوقف", "Stopped")}{" "}
            · {t("درخواست منتظر", "Pending runs")}:{" "}
            {fmt(accounts.autonomy.pendingCount)}
          </p>
          <p>
            {t(
              "سقف زیان روزانه / افت / سهم هر موقعیت",
              "Daily-loss / drawdown / position-share caps",
            )}
            : {fmt(accounts.autonomy.limits?.maxDailyLossPct, "%")} /{" "}
            {fmt(accounts.autonomy.limits?.maxDrawdownPct, "%")} /{" "}
            {fmt(accounts.autonomy.limits?.maxPositionSharePct, "%")}
          </p>
          {onHaltControls && (
            <button onClick={() => setControl({ action: "halt" })}>
              {t(
                "توقف اضطراری کنترل‌های محلی",
                "Emergency stop local controls",
              )}
            </button>
          )}
        </div>
      ) : (
        <p>
          {t(
            "وضعیت موتور محلی در دسترس نیست؛ فعال بودن یا داشتن مجوز معامله فرض نمی‌شود.",
            "Local engine state unavailable; activity or trading authorization is not assumed.",
          )}
        </p>
      )}
      <p>
        {t(
          "هیچ mandate خودمختار یا اجازه خرج با این گزارش ساخته نمی‌شود. LIVE در موتور موجود نیز به امضای امن کیف پول در مسیر اجرا نیاز دارد. توقف محلی سفارش‌های ثبت‌شده در ونیو یا پایش‌های سرور را خودکار لغو نمی‌کند و پوزیشن را نمی‌بندد.",
          "This report creates no autonomous mandate or spending authorization. Existing LIVE mode still requires secure wallet signing in its execution path. A local stop does not automatically cancel venue orders or server monitors, and does not close positions.",
        )}
      </p>
      {control && (
        <div className="frc-notice">
          <p>
            {control.action === "halt"
              ? t(
                  "کنترل‌های محلی و درخواست‌های امضانشده متوقف شوند؟ هیچ پوزیشن یا سفارش خارجی بسته نمی‌شود.",
                  "Stop local controls and unsigned pending requests? No external position or order will be closed.",
                )
              : t(
                  "تغییر همین پایشِ دستگاه در سرور تأیید شود؟ این اقدام معامله ایجاد نمی‌کند.",
                  "Confirm this device monitor change on the server? No trade is created.",
                )}
          </p>
          <button disabled={busy} onClick={runControl}>
            {t("تأیید کنترل", "Confirm control")}
          </button>
          <button disabled={busy} onClick={() => setControl(null)}>
            {t("انصراف", "Cancel")}
          </button>
        </div>
      )}
      {controlResult && (
        <p role="status">
          {controlResult.ok
            ? controlResult.kind === "halt"
              ? t(
                  "موتور محلی توقف را تأیید کرد؛ هیچ امضا یا انتقال وجه انجام نشد.",
                  "Local engine acknowledged stop; no signing or funds moved.",
                )
              : t(
                  "سرور تغییر همین پایش را تأیید کرد.",
                  "Server acknowledged this monitor change.",
                )
            : t(
                "نتیجه تأیید نشد؛ وضعیت موفق فرض نمی‌شود.",
                "Result unconfirmed; success is not assumed.",
              )}
        </p>
      )}
    </div>
  );
}
