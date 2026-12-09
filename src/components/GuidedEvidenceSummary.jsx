import React from "react";
// This is measured/report-derived arithmetic, not generated investment advice.
export default function GuidedEvidenceSummary({
  analysis,
  providerHealth,
  locale = "en",
  expired = false,
}) {
  if (!analysis) return null;
  const fa = locale.startsWith("fa"),
    t = (a, b) => (fa ? a : b);
  const f = (n) =>
    Number.isFinite(n)
      ? n.toLocaleString(fa ? "fa-IR" : "en-US", {
          maximumSignificantDigits: 7,
        })
      : "—";
  const metricName = (key) =>
    ({
      priceUsd: t("قیمت دلاری", "USD price"),
      usdPrice: t("قیمت دلاری", "USD price"),
      price: t("قیمت با واحد منبع", "Price in source units"),
      oraclePrice: t("قیمت اوراکل؛ واحد جفت", "Oracle price; pair units"),
      markPrice: t("قیمت مارک؛ واحد جفت", "Mark price; pair units"),
      mid: t("قیمت میانی جفت", "Pair mid price"),
      change24h: t("تغییر ۲۴ساعته؛ درصد", "24-hour change; %"),
      change24hPct: t("تغییر ۲۴ساعته؛ درصد", "24-hour change; %"),
      priceChange24hPct: t("تغییر ۲۴ساعته؛ درصد", "24-hour change; %"),
      change1dPct: t("تغییر یک‌روزه؛ درصد", "1-day change; %"),
    })[key] || key;
  const observations = [...analysis.observations]
    .sort((a, b) => Number(b.eligible) - Number(a.eligible))
    .slice(0, 3);
  return (
    <section
      className="gfc-evidence-summary"
      data-testid="guided-evidence-summary"
    >
      <h4>
        {t(
          "جمع‌بندی همین درخواست از داده‌های خوانده‌شده",
          "This request: synthesis of returned observations",
        )}
      </h4>
      <p>
        {t(
          "پوشش شواهد پذیرفته‌شده؛ نه امتیاز سرمایه‌گذاری یا احتمال سود",
          "Accepted-evidence coverage, not an investment score or profit probability",
        )}
        :{" "}
        <bdi>
          {expired
            ? "—"
            : analysis.evidenceCoverageScore == null
              ? "—"
              : `${analysis.evidenceCoverageScore}/100`}
        </bdi>
      </p>
      <p>
        {t("روش محاسبه", "Calculation")}:{" "}
        <bdi>
          {analysis.counts.eligible} / {analysis.counts.checked} × 100
        </bdi>{" "}
        ·{" "}
        {t(
          "مشاهدات مالی کنارگذاشته‌شده",
          "Excluded financial observation blocks",
        )}
        : {analysis.counts.excluded}
      </p>
      {expired && (
        <p className="gfc-quality-stale">
          {t(
            "این جمع‌بندی متعلق به snapshot قبلی است؛ امتیاز فعلی ارائه نمی‌شود. منابع را دوباره بخوان.",
            "This synthesis belongs to an older snapshot; no current score is shown. Reread sources.",
          )}
        </p>
      )}
      {!analysis.counts.checked && (
        <p>
          {t(
            "هیچ مشاهدهٔ عددی مالی برای این درخواست برنگشت؛ امتیاز و تحلیل عددی ساخته نمی‌شود.",
            "No numeric financial observation returned for this request; no score or numerical analysis is fabricated.",
          )}
        </p>
      )}
      {analysis.reads.some((r) =>
        ["partial", "unavailable", "not-consulted"].includes(r.status),
      ) && (
        <p>
          {t(
            "خوانش‌های ناقص یا انجام‌نشده در این گزارش",
            "Incomplete or unperformed reads in this report",
          )}
          :{" "}
          {analysis.reads
            .filter((r) =>
              ["partial", "unavailable", "not-consulted"].includes(r.status),
            )
            .slice(0, 4)
            .map((r) => r.title)
            .join(" · ")}
        </p>
      )}
      {observations.length > 0 && (
        <ul>
          {observations.map((o) => (
            <li key={o.id}>
              <bdi>{o.id}</bdi> · <strong>{o.title}</strong> ·{" "}
              {o.source || t("منبع نامشخص", "Unspecified source")}
              {o.price && (
                <>
                  {" "}
                  · {metricName(o.price.key)}: <bdi>{f(o.price.value)}</bdi>
                </>
              )}
              {o.change && (
                <>
                  {" "}
                  · {metricName(o.change.key)}: <bdi>{f(o.change.value)}%</bdi>
                </>
              )}
              {!o.price && !o.change && (
                <>
                  {" "}
                  ·{" "}
                  {t(
                    "معیارهای عددی در بخش مشاهدات",
                    "Numeric metrics in observations",
                  )}
                  : {o.metrics.length}
                </>
              )}
              <br />
              <small>
                {o.eligible && !expired
                  ? t(
                      "پذیرفته برای بررسی محدود در زمان گزارش",
                      "Accepted for bounded review at report time",
                    )
                  : t(
                      "برای نتیجه‌گیری فعلی پذیرفته نیست",
                      "Not accepted for a current conclusion",
                    )}{" "}
                ·{" "}
                {o.at
                  ? new Date(o.at).toLocaleString(fa ? "fa-IR" : "en-US")
                  : t("زمان گزارش نشده", "Timestamp not reported")}
              </small>
            </li>
          ))}
        </ul>
      )}
      {analysis.observations.length > observations.length && (
        <p>
          {t(
            "نمایش خلاصه محدود است؛ سایر رکوردها در مشاهدات منبع‌اند.",
            "This synthesis is bounded; further records are in source observations.",
          )}
        </p>
      )}
      {analysis.sampleMoves.count > 0 && (
        <p>
          {t(
            "تغییر مثبت / منفی / صفر در نمونهٔ پذیرفته‌شده",
            "Positive / negative / zero changes in the accepted sample",
          )}
          :{" "}
          <bdi>
            {analysis.sampleMoves.advancing} / {analysis.sampleMoves.declining}{" "}
            / {analysis.sampleMoves.unchanged}
          </bdi>
          .{" "}
          {t(
            "این شمارش پیش‌بینی کل بازار یا میانگین بازده نیست.",
            "These counts are not a market-wide forecast or average return.",
          )}
        </p>
      )}
      {providerHealth && (
        <p data-testid="guided-model-providers">
          {providerHealth.status === "reported"
            ? `${t("مدل‌های خارجی سالم طبق آخرین وضعیت سرویس", "External models healthy in the last service snapshot")}: ${providerHealth.healthy.join(", ") || t("تأیید نشده", "not verified")} · ${t("پاسخ خارجی به همین گزارش", "External replies to this report")}: ${providerHealth.reportReplies}`
            : t(
                "وضعیت ناوگان مدل‌ها خوانده نشد؛ قطع همهٔ منابع بازار از آن نتیجه نمی‌شود.",
                "Model-fleet health was not read; this does not establish that market sources are disconnected.",
              )}
          .{" "}
          {t(
            "چند منبع داده یا چند مدل نصب‌شده، اجماع مستقل را ثابت نمی‌کند.",
            "Multiple data sources or installed models do not establish independent consensus.",
          )}
        </p>
      )}
    </section>
  );
}
