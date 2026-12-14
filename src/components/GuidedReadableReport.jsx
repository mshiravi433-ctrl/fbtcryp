import GuidedEvidenceSummary from "./GuidedEvidenceSummary.jsx";
import React, { useEffect, useState } from "react";
import { checkClosedCandleReport } from "../lib/intent-ai/closedCandleAnalysis.js";
import { evidenceLinks } from "../lib/intent-ai/evidenceIntegrity.js";
/* Render source observations separately from local interpretation/static method.
 * Text is React-escaped; responses never become HTML, routes or write actions. */
function ReportDisclosure({ title, children, className = "", ...props }) {
  return (
    <details className={`gfc-report-disclosure ${className}`} {...props}>
      <summary>{title}</summary>
      <div className="gfc-report-disclosure-body">{children}</div>
    </details>
  );
}
export default function GuidedReadableReport({ model, locale = "en", readAt }) {
  // Age the displayed evidence without refetching, signing or waiting for another chat turn.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const timer = setInterval(refresh, 30000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const evidenceDeadline = model.integrity?.validUntil;
  useEffect(() => {
    if (!Number.isFinite(evidenceDeadline)) return;
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.min(2147483647, Math.max(0, evidenceDeadline - Date.now() + 1)),
    );
    return () => clearTimeout(timer);
  }, [evidenceDeadline]);
  const fa = locale.startsWith("fa"),
    t = (a, b) => (fa ? a : b);
  const expired = readAt && now - readAt > 300000;
  const displayQuality = (b) =>
    b.quality === "historical" || b.quality === "unavailable"
      ? b.quality
      : b.invalidExpiry ||
          (Number.isFinite(b.expiresAt) && b.expiresAt <= now) ||
          (b.at && (now - b.at > 300000 || b.at > now + 60000))
        ? "stale"
        : b.quality;
  const fmt = (value) =>
    Number.isFinite(value)
      ? value.toLocaleString("en-US", { maximumSignificantDigits: 7 })
      : "—";
  const candleCheck = model.candles
    ? checkClosedCandleReport(model.candles, model.candleRequest, { now })
    : null;
  const validCandles = candleCheck?.valid === true;
  const integrity = model.integrity;
  const integrityExpired =
    integrity &&
    (!Number.isFinite(integrity.at) ||
      now - integrity.at > 300000 ||
      integrity.at > now + 60000 ||
      (Number.isFinite(integrity.validUntil) && now > integrity.validUntil));
  const methodOnly = integrity?.scope === "method-or-service";
  const integrityText = methodOnly
    ? t(
        "این بخش راهنما یا وضعیت سرویس است؛ ارزیابی قیمت و جهت بازار برای آن کاربرد ندارد.",
        "This section is guidance or service status; price and market-direction checks do not apply.",
      )
    : integrity?.verdict === "CONDITIONAL_REVIEW" && !integrityExpired
      ? t(
          "فقط بررسی شرطی؛ نه مجوز یا توصیهٔ معامله",
          "Conditional review only, not trade authority or a recommendation",
        )
      : t(
          "خودداری از تصمیم جهت‌دار؛ شواهد کافی و همگام نیست",
          "Abstain from directional decisions; insufficient synchronized evidence",
        );
  const reasonText = {
    SOURCE_EXPIRED: t(
      "اعتبار اعلام‌شدهٔ داده منقضی شده",
      "Declared evidence validity has expired",
    ),
    SOURCE_EXPIRY_INVALID: t(
      "زمان انقضای منبع معتبر نیست",
      "Source expiry timestamp is invalid",
    ),
    SOURCE_UNSPECIFIED: t("منبع مشخص نیست", "Source unspecified"),
    SOURCE_TIME_MISSING: t("زمان منبع موجود نیست", "Source timestamp missing"),
    SOURCE_TIME_FUTURE: t(
      "زمان منبع در آینده است",
      "Source timestamp is in the future",
    ),
    SOURCE_TIME_STALE: t("زمان منبع قدیمی است", "Source timestamp is stale"),
    NON_CURRENT_OR_PARTIAL: t(
      "داده تاریخی، ناقص یا ناموجود است",
      "Historical, partial or unavailable evidence",
    ),
    SNAPSHOT_NOT_QUOTE_TIME: t(
      "زمان snapshot، زمان قیمت را ثابت نمی‌کند",
      "Snapshot time does not establish quote time",
    ),
    SELECTED_ENTITY_COVERAGE_INCOMPLETE: t(
      "شواهد تازه برای همهٔ دارایی‌های انتخاب‌شده کامل نیست",
      "Fresh evidence does not cover all selected assets",
    ),
    EXACT_ENTITY_MISSING: t(
      "شبکه و هویت دقیق ابزار کامل نیست",
      "Exact instrument/network identity missing",
    ),
    REQUEST_ENTITY_NOT_MATCHED: t(
      "هویت با دارایی درخواست‌شده منطبق نیست",
      "Identity does not match the requested asset",
    ),
    NO_NUMERIC_OBSERVATION: t(
      "مشاهده عددی مالی وجود ندارد",
      "No numeric financial observation",
    ),
    IDENTITY_CONFLICT: t(
      "شبکه و قرارداد ناسازگارند",
      "Network/contract identity conflict",
    ),
    INVALID_PRICE: t("قیمت معتبر نیست", "Invalid price"),
    CONTEMPORANEOUS_PRICE_CONFLICT: t(
      "قیمت‌های هم‌زمان بیش از حد متفاوت‌اند",
      "Contemporaneous prices conflict",
    ),
    INCOMPLETE_READER_COVERAGE: t(
      "یک یا چند خوانش لازم ناقص یا قطع است",
      "One or more required readers are unavailable or partial",
    ),
    BOUNDED_SAMPLE: t(
      "ارزیابی محدود به نمونه است",
      "Assessment is sample-bounded",
    ),
  };
  const date = (v) => new Date(v).toLocaleString(fa ? "fa-IR" : "en-US");
  return (
    <section
      key={model.generatedAt || readAt || model.title}
      className="gfc-readable"
      data-testid="guided-readable-report"
      aria-label={model.title}
    >
      <h3>{model.title}</h3>
      <p className="gfc-readable-overview">{model.overview}</p>
      {model.context && (
        <p className="gfc-report-context" data-testid="guided-report-context">
          {t("دامنهٔ همین درخواست", "Scope of this request")}:{" "}
          {model.context.subject}
          {model.context.assets?.length > 0 && (
            <>
              {" "}
              ·{" "}
              {model.context.assets
                .map((asset) => asset.symbol || asset.name || asset.referenceId)
                .filter(Boolean)
                .join(" → ")}
            </>
          )}
          {model.context.chain && <> · {model.context.chain}</>}
        </p>
      )}
      {integrity && (
        <p
          className="gfc-report-verdict"
          data-testid="guided-report-conclusion"
          role="status"
        >
          {methodOnly
            ? t(
                "خلاصه: راهنما یا وضعیت سرویس؛ نه تحلیل جهت بازار.",
                "Summary: guidance or service status, not market direction.",
              )
            : integrity?.verdict === "CONDITIONAL_REVIEW" && !integrityExpired
              ? t(
                  "خلاصه: بخشی از شواهد برای بررسی محدود پذیرفته شد؛ توصیهٔ معامله یا تضمین نتیجه نیست.",
                  "Summary: evidence supports limited review, not a trade recommendation or a guaranteed outcome.",
                )
              : t(
                  "خلاصه: شواهد کافی و همگام برای تصمیم جهت‌دار تأیید نشد؛ جزئیات محدودیت‌ها را باز کن.",
                  "Summary: sufficient synchronized evidence for a directional decision was not established; expand the checks for limitations.",
                )}
        </p>
      )}
      {readAt && (
        <p className="gfc-readable-time">
          {t(
            "زمان دریافت گزارش؛ نه لزوماً زمان قیمت",
            "Report retrieval time, not necessarily quote time",
          )}
          : <bdi>{date(readAt)}</bdi>
        </p>
      )}
      {expired && (
        <p className="gfc-quality-stale" role="note">
          {t(
            "این گزارش ذخیره‌شده بیش از پنج دقیقه قدمت دارد؛ برای وضعیت فعلی دوباره داده بخوان.",
            "This saved report is over five minutes old; reread sources for current conditions.",
          )}
        </p>
      )}
      <GuidedEvidenceSummary
        analysis={model.analysis}
        providerHealth={model.providerHealth}
        locale={locale}
        expired={!!integrityExpired}
      />
      {model.connections?.length > 0 && (
        <ReportDisclosure
          data-testid="guided-source-connections"
          title={t("وضعیت خواندن منابع", "Source read status")}
        >
          <ul>
            {model.connections.map((connection, index) => (
              <li key={index}>
                {connection.title}:{" "}
                {{
                  observed: t(
                    "پاسخ دریافت شد؛ اعتبار عدد جداگانه بررسی می‌شود",
                    "Response received; numerical validity checked separately",
                  ),
                  partial: t("پاسخ ناقص", "Partial response"),
                  local: t(
                    "محاسبهٔ محلی؛ نه منبع مستقل",
                    "Local computation, not an independent source",
                  ),
                  fallback: t(
                    "پاسخ تأییدشدهٔ مدل خارجی دریافت نشد",
                    "No verified external model reply",
                  ),
                  unavailable: t(
                    "پاسخ قابل استفاده دریافت نشد",
                    "No usable response",
                  ),
                  "not-consulted": t("خوانده نشد", "Not consulted"),
                  static: t(
                    "راهنمای ثابت؛ بدون قیمت زنده",
                    "Static guidance; no live quote",
                  ),
                }[connection.status] || t("وضعیت غیرقیمتی", "Non-price status")}
              </li>
            ))}
          </ul>
        </ReportDisclosure>
      )}
      {integrity && (
        <ReportDisclosure
          title={t(
            "کنترل منبع، هویت و زمان",
            "Source, identity and time checks",
          )}
          data-testid="guided-evidence-integrity"
          aria-label={t(
            "همگام‌سازی شواهد و تصمیم",
            "Evidence synchronization and decision",
          )}
        >
          <p>{integrityText}</p>
          {!methodOnly && (
            <p>
              {t(
                "مشاهدات مالی بررسی‌شده / واجد شرایط / کنارگذاشته‌شده",
                "Financial observations checked / eligible / excluded",
              )}
              :{" "}
              <bdi>
                {integrity.checked} /{" "}
                {integrityExpired ? 0 : integrity.eligible} /{" "}
                {integrityExpired ? integrity.checked : integrity.excluded}
              </bdi>
            </p>
          )}
          {integrity.metadataCount > 0 && (
            <p>
              {t(
                "بخش‌های راهنما و وضعیت سرویس، خارج از شمارش شواهد مالی",
                "Guidance and service-status sections, excluded from financial counts",
              )}
              : {integrity.metadataCount}
            </p>
          )}
          <ul>
            {(integrity.reasons || []).map((reason) => (
              <li key={reason}>
                {reasonText[reason] ||
                  t(
                    "نیاز به بررسی بیشتر شواهد",
                    "Further evidence review required",
                  )}
              </li>
            ))}
          </ul>
          {!methodOnly && (
            <p>
              {["global", "whales"].includes(model.context?.category)
                ? t(
                    "هم‌زمانی یا انتقال نهنگ، علت حرکت یا خریدوفروش را ثابت نمی‌کند. رتبه‌بندی فقط در نمونه و با معیار همسان معنا دارد؛ نام‌های متفاوت منبع استقلال داده را ثابت نمی‌کنند.",
                    "Co-movement or whale transfers do not prove causation or trading intent. Rankings require a comparable metric within the observed sample; different source names do not establish independence.",
                  )
                : t(
                    "پذیرش مشاهدهٔ منبع، قیمت قابل اجرای سفارش، بازده یا ایمنی دارایی را تضمین نمی‌کند. نام‌های متفاوت منبع نیز استقلال داده را ثابت نمی‌کنند.",
                    "Accepting a source observation does not guarantee an executable order price, return or asset safety. Different source names do not establish data independence.",
                  )}
            </p>
          )}
        </ReportDisclosure>
      )}
      {model.candles && !validCandles && (
        <ReportDisclosure
          data-testid="guided-candles-unavailable"
          title={t("تحلیل شمعی ارائه نشد", "Candle analysis unavailable")}
        >
          <p>
            {
              {
                CANDLE_REQUEST_MISMATCH: t(
                  "دارایی شمع‌ها با درخواست حاضر تطبیق داده نشد؛ محاسبات نمایش داده نمی‌شود.",
                  "Candle identity could not be matched to this request; calculations are withheld.",
                ),
                CANDLE_HISTORY_STALE: t(
                  "پنجرهٔ شمعی دیگر تازه نیست یا زمان آن معتبر نیست؛ دوباره داده بخوان.",
                  "The candle window is stale or its clock is invalid; reread the source.",
                ),
                CANDLE_REPORT_INVALID: t(
                  "ساختار یا اعداد تحلیل شمعی معتبر نیست؛ نتیجه نمایش داده نمی‌شود.",
                  "The candle report structure or numbers are invalid; conclusions are withheld.",
                ),
              }[model.candles.status === "observed" ? candleCheck?.code : null]
            }
          </p>
          <p>
            {t(
              "برای همین دارایی، OHLC تازه و پیوسته با زمان، منبع و تعداد کافی تأیید نشد. از نمودار خطی، شمع یا حجم ساخته نشده و جهت روند حدس زده نمی‌شود.",
              "Fresh, continuous OHLC with sufficient history, timing and source was not established for this asset. No candles or volume were synthesized from a line chart and no trend direction is guessed.",
            )}
          </p>
        </ReportDisclosure>
      )}
      {validCandles && model.candles.status === "observed" && (
        <ReportDisclosure
          data-testid="guided-closed-candles"
          title={t(
            "تحلیل شمع‌های بسته؛ نه پیش‌بینی",
            "Closed-candle analysis, not a forecast",
          )}
        >
          <p>
            <bdi>{model.candles.assetId}</bdi> ·{" "}
            <bdi>{model.candles.source}</bdi> · {t("تعداد شمع", "Bars")}:{" "}
            {model.candles.bars} · {t("بازه به دقیقه", "Interval in minutes")}:{" "}
            {model.candles.intervalMs / 60000}
          </p>
          <p>
            {t(
              "این شمع‌ها برای دارایی مرجع انتخاب‌شده‌اند؛ نه تضمین قیمت توکن همان شبکه، قرارداد مشتقه یا قیمت اجرای سفارش.",
              "These candles describe the selected reference asset, not a network token quote, derivative contract or executable order price.",
            )}
          </p>
          <p>
            {t("واحد قیمت", "Price unit")}:{" "}
            <bdi>
              {model.candles.quoteCurrency || t("گزارش نشده", "Not reported")}
            </bdi>{" "}
            · {t("شروع پنجره", "Window start")}: {date(model.candles.from)}
          </p>
          <p>
            {
              {
                RISING_OBSERVED: t(
                  "چیدمان صعودی مشاهده‌شده",
                  "Observed rising alignment",
                ),
                FALLING_OBSERVED: t(
                  "چیدمان نزولی مشاهده‌شده",
                  "Observed falling alignment",
                ),
                MIXED: t("چیدمان مختلط", "Mixed alignment"),
              }[model.candles.direction]
            }
          </p>
          <p>
            {
              {
                BULLISH_ENGULFING_OBSERVED: t(
                  "الگوی پوشای صعودی مشاهده شد؛ نه سیگنال خرید مستقل",
                  "Bullish engulfing observed, not a standalone buy signal",
                ),
                BEARISH_ENGULFING_OBSERVED: t(
                  "الگوی پوشای نزولی مشاهده شد؛ نه سیگنال فروش مستقل",
                  "Bearish engulfing observed, not a standalone sell signal",
                ),
                NO_ENGULFING_PATTERN: t(
                  "الگوی پوشای دوشمعی مشاهده نشد",
                  "No two-bar engulfing pattern observed",
                ),
              }[model.candles.pattern]
            }
          </p>
          <p>
            EMA9 / EMA21:{" "}
            <bdi>
              {fmt(model.candles.metrics.ema9)} /{" "}
              {fmt(model.candles.metrics.ema21)}
            </bdi>{" "}
            · ATR14: <bdi>{fmt(model.candles.metrics.atr14)}</bdi>
          </p>
          <p>
            {t(
              "تغییر میانگین بازده هر شمع نسبت به پنجره قبل؛ واحد درصد",
              "Change in mean per-bar return versus the previous window; percentage points",
            )}
            : <bdi>{fmt(model.candles.metrics.accelerationPpPerBar)}</bdi>
          </p>
          <p>
            {model.candles.metrics.volumeRatio == null
              ? t(
                  "تأیید حجم موجود نیست؛ حجم از قیمت ساخته نشده است.",
                  "Volume confirmation missing; volume was not synthesized from price.",
                )
              : `${t("نسبت حجم به میانگین ۲۰ شمع قبل", "Volume versus previous 20-bar mean")}: ${fmt(model.candles.metrics.volumeRatio)}`}
          </p>
          {(model.candles.scenarios || []).map((scenario) => (
            <p key={scenario.condition}>
              {scenario.condition ===
              "CLOSE_ABOVE_PRIOR_20_BAR_HIGH_WITH_VOLUME"
                ? t(
                    "سناریوی شرطی: بسته‌شدن بالای سقف ۲۰ شمع قبلی همراه تأیید حجم؛ نه پیش‌بینی",
                    "Conditional scenario: close above the prior 20-bar high with volume confirmation, not a forecast",
                  )
                : t(
                    "سناریوی مخالف: بسته‌شدن زیر کف ۲۰ شمع قبلی؛ نه سفارش حد ضرر",
                    "Opposing scenario: close below the prior 20-bar low, not a stop order",
                  )}
              : <bdi>{fmt(scenario.level)}</bdi>
            </p>
          ))}
          <p>
            {t(
              "زمان واجد شرایط‌شدن آخرین شمع با تأخیر محافظه‌کارانه؛ نه زمان قیمت فعلی",
              "Last bar eligibility time with conservative delay, not the current quote time",
            )}
            : {date(model.candles.through)}
          </p>
        </ReportDisclosure>
      )}
      {model.sections
        .filter((s) => s.id === "method")
        .map((s) => (
          <ReportDisclosure
            key={s.id}
            data-section={s.id}
            className="gfc-method-brief"
            title={t(
              "چگونه این گزارش را تفسیر کنی؟ — راهنمای ثابت",
              "How to interpret this report — static guidance",
            )}
          >
            {model.context?.subject && (
              <p>
                {t(
                  "راهنمای ثابت برای همین بخش",
                  "Static guidance for this section",
                )}
                : {model.context.subject}
              </p>
            )}
            {s.items.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </ReportDisclosure>
        ))}
      {model.sourceSummary && (
        <ReportDisclosure
          className="gfc-cross-summary"
          title={t(
            "جمع‌بندی محاسبات موتور بین‌بازارها؛ نه پاسخ مدل زبانی",
            "Cross-asset engine calculation summary — not an LLM response",
          )}
        >
          <p>{model.sourceSummary.text}</p>
          {(integrity?.verdict !== "CONDITIONAL_REVIEW" ||
            integrityExpired) && (
            <p className="gfc-quality-stale">
              {t(
                "این جمع‌بندیِ گزارش‌شده از کنترل کامل شواهد برای تصمیم جهت‌دار عبور نکرده است.",
                "This reported synthesis has not passed the full evidence checks for a directional decision.",
              )}
            </p>
          )}
          <small>
            {t("زمان snapshot محاسبه", "Calculation snapshot time")}:{" "}
            {model.sourceSummary.at
              ? date(model.sourceSummary.at)
              : t("گزارش نشده", "Not reported")}
          </small>
        </ReportDisclosure>
      )}
      {!!model.blocks.length && (
        <ReportDisclosure
          data-testid="guided-source-observations"
          aria-label={t("مشاهدات منبع", "Source observations")}
          title={t(
            "مشاهدات منبع؛ با واحد و دامنه مشخص",
            "Source observations — units & scope",
          )}
        >
          {model.blocks.map((b, i) => (
            <article className="gfc-evidence-block" key={i}>
              <h5>
                <bdi>E{i + 1} · {b.title}</bdi>
              </h5>
              <small
                className={`gfc-evidence-quality gfc-quality-${displayQuality(b)}`}
              >
                {{
                  historical: t(
                    "آمار تاریخچه مرجع؛ نه قیمت لحظه‌ای یا بازده حساب",
                    "Reference-history statistics, not a current quote or account return",
                  ),
                  reported: t(
                    "گزارش منبع؛ اعتبارسنجی مستقل نیست",
                    "Source-reported, not independently audited",
                  ),
                  partial: t("پوشش ناقص", "Partial coverage"),
                  stale: t(
                    "قدیمی یا زمان ناسازگار؛ نه قیمت لحظه‌ای",
                    "Stale/inconsistent timestamp, not a current quote",
                  ),
                  unavailable: t(
                    "منبع این بخش در دسترس نیست",
                    "This section is unavailable",
                  ),
                }[displayQuality(b)] || t("وضعیت نامشخص", "Unknown status")}
              </small>
              <dl>
                {b.fields.map((f, j) => (
                  <div key={j}>
                    <dt>{f.label}</dt>
                    <dd>
                      <bdi>{f.value}</bdi>
                    </dd>
                  </div>
                ))}
              </dl>
              {b.identity?.reference &&
                !b.identity.address &&
                !b.identity.mint && (
                  <p>
                    {t(
                      "مرجع بازار؛ نه تأیید قرارداد توکن",
                      "Market reference, not token-contract verification",
                    )}
                    :{" "}
                    <bdi>
                      {b.identity.reference.namespace}:{b.identity.reference.id}
                    </bdi>
                  </p>
                )}
              {b.identity?.venue && b.identity.marketId != null && (
                <p>
                  {t(
                    "شناسه بازار فقط در همین ارائه‌دهنده معتبر است",
                    "Market ID is scoped to this venue",
                  )}
                  :{" "}
                  <bdi>
                    {b.identity.venue}:{b.identity.marketId}
                  </bdi>
                </p>
              )}
              <footer>
                <p>
                  {t("منبع", "Source")}:{" "}
                  <bdi>
                    {b.source ||
                      t("در پاسخ مشخص نشده", "Not specified in response")}
                  </bdi>
                </p>
                <p>
                  {b.timeBasis === "row"
                    ? t(
                        "زمان گزارش‌شده برای این رکورد",
                        "Reported record timestamp",
                      )
                    : t(
                        "زمان snapshot منبع؛ نه الزاماً زمان معامله/قیمت",
                        "Source snapshot time, not necessarily trade/quote time",
                      )}
                  :{" "}
                  <bdi>
                    {b.at ? date(b.at) : t("گزارش نشده", "Not reported")}
                  </bdi>
                </p>
              </footer>
              {evidenceLinks(b.identity).map((link) => (
                <p key={link.href}>
                  <a href={link.href} target="_blank" rel="noopener noreferrer">
                    {link.kind === "pool-analytics"
                      ? t(
                          "دادهٔ همان استخر در DefiLlama؛ نه صفحه واریز",
                          "Same-pool analytics on DefiLlama, not a deposit page",
                        )
                      : t(
                          "بررسی آدرس روی اکسپلورر همان شبکه؛ نه تأیید ایمنی",
                          "Inspect address on its network explorer, not a safety endorsement",
                        )}
                  </a>
                </p>
              ))}
              {b.notes.map((note, j) => (
                <p className="gfc-evidence-note" key={j}>
                  {note}
                </p>
              ))}
            </article>
          ))}
          {model.truncated && (
            <p role="note">
              {t(
                "نمایش به نمونه‌ای محدود شده است؛ این فهرست پوشش همه دارایی‌ها و رویدادها نیست.",
                "Display is a bounded sample, not coverage of every asset or event.",
              )}
            </p>
          )}
        </ReportDisclosure>
      )}
      <ReportDisclosure
        data-testid="guided-local-interpretation"
        className="gfc-local-interpretation"
        title={t(
          "تفسیر محلی و راهنمای ثابت؛ نه پاسخ مدل خارجی",
          "Local interpretation & static guidance — not an external model answer",
        )}
      >
        {model.interpretation.map((line, i) => (
          <p key={i}>{line}</p>
        ))}
        {model.sections
          .filter((s) => s.id !== "method")
          .map((s) => (
            <section key={s.id} data-section={s.id}>
              <h5>{s.title}</h5>
              {s.items.map((line, i) => (
                <p key={i}>{line}</p>
              ))}
            </section>
          ))}
      </ReportDisclosure>
    </section>
  );
}
