import React, { useEffect, useState } from "react";
/* Render source observations separately from local interpretation/static method.
 * Text is React-escaped; responses never become HTML, routes or write actions. */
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
  const fa = locale.startsWith("fa"),
    t = (a, b) => (fa ? a : b);
  const expired = readAt && now - readAt > 300000;
  const displayQuality = (b) =>
    b.quality === "historical" || b.quality === "unavailable"
      ? b.quality
      : b.at && (now - b.at > 300000 || b.at > now + 60000)
        ? "stale"
        : b.quality;
  const date = (v) => new Date(v).toLocaleString(fa ? "fa-IR" : "en-US");
  return (
    <section
      className="gfc-readable"
      data-testid="guided-readable-report"
      aria-label={model.title}
    >
      <h3>{model.title}</h3>
      <p className="gfc-readable-overview">{model.overview}</p>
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
      {model.sections
        .filter((s) => s.id === "method")
        .map((s) => (
          <section key={s.id} data-section={s.id} className="gfc-method-brief">
            <h4>
              {t(
                "چگونه این گزارش را تفسیر کنی؟ — راهنمای ثابت",
                "How to interpret this report — static guidance",
              )}
            </h4>
            {s.items.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </section>
        ))}
      {model.sourceSummary && (
        <section className="gfc-cross-summary">
          <h4>
            {t(
              "جمع‌بندی محاسبات موتور بین‌بازارها؛ نه پاسخ مدل زبانی",
              "Cross-asset engine calculation summary — not an LLM response",
            )}
          </h4>
          <p>{model.sourceSummary.text}</p>
          <small>
            {t("زمان snapshot محاسبه", "Calculation snapshot time")}:{" "}
            {model.sourceSummary.at
              ? date(model.sourceSummary.at)
              : t("گزارش نشده", "Not reported")}
          </small>
        </section>
      )}
      {!!model.blocks.length && (
        <section aria-label={t("مشاهدات منبع", "Source observations")}>
          <h4>
            {t(
              "مشاهدات منبع؛ با واحد و دامنه مشخص",
              "Source observations — units & scope",
            )}
          </h4>
          {model.blocks.map((b, i) => (
            <article className="gfc-evidence-block" key={i}>
              <h5>
                <bdi>{b.title}</bdi>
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
        </section>
      )}
      <section className="gfc-local-interpretation">
        <h4>
          {t(
            "تفسیر محلی و راهنمای ثابت؛ نه پاسخ مدل خارجی",
            "Local interpretation & static guidance — not an external model answer",
          )}
        </h4>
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
      </section>
    </section>
  );
}
