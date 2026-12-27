import QuantumConnectionStatus from "./QuantumConnectionStatus.jsx";
import { SELECTED_OPENQUANTUM_JOB_ID } from "../../lib/quantum/selectedJob.js";
import { useEffect, useRef, useState } from "react";
import "./openquantum-result.css";
import { loadPublishedQuantumResult } from "../../lib/quantum/resultClient.js";

export default function OpenQuantumResultPanel({
  locale = "en",
  loadResult = loadPublishedQuantumResult,
  loadConnectionSummary,
}) {
  const fa = String(locale).startsWith("fa"),
    t = (a, b) => (fa ? a : b);
  const [result, setResult] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const generation = useRef(0),
    request = useRef(null);
  const reload = async () => {
    const id = ++generation.current;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const next = await loadResult({ signal: controller.signal });
      if (id === generation.current) setResult(next);
    } catch {
      if (id === generation.current) setError("unavailable");
    } finally {
      if (id === generation.current) setBusy(false);
    }
  };
  useEffect(() => {
    void reload();
    return () => {
      ++generation.current;
      request.current?.abort();
    };
  }, [loadResult]);
  const download = () => {
    if (!result) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(result.counts, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "quantum-counts.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const pct = (value) => `${(100 * value).toFixed(2)}%`;
  return (
    <section
      className="card oq-result"
      aria-busy={busy}
      dir={fa ? "rtl" : "ltr"}
      data-testid="openquantum-result-panel"
    >
      <header className="oq-result-head"><span aria-hidden="true" className="oq-result-mark">⚛</span><div><small>FBT · QUANTUM LAB</small><span className="oq-result-badge">{t('آرشیو آزمایش · نه QPU زنده', 'Experiment archive · not live QPU')}</span></div></header>
      <h4>
        {t("نتیجهٔ آزمایش Open Quantum", "Open Quantum experiment result")}
      </h4>
      <p>
        {t(
          "این بخش شمارش اندازه‌گیری آزمایش را به نرم‌افزار متصل می‌کند؛ منبع قیمت یا پیش‌بینی مالی نیست.",
          "This connects experiment measurement counts to the app; it is not a price source or financial forecast.",
        )}
      </p>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <button type="button" disabled={busy} onClick={reload}>
          {t("خواندن نتیجهٔ منتشرشده", "Read published result")}
        </button>
        {result && (
          <button type="button" onClick={download}>
            {t("دانلود شمارش‌ها", "Download counts")}
          </button>
        )}
      </div>
      {busy && <p role="status">{t("در حال خواندن…", "Reading…")}</p>}
      {error && (
        <p role="alert">
          {t(
            "نتیجه از سرور خوانده نشد؛ این خطا، قطع اتصال ارائه‌دهنده را ثابت نمی‌کند. نتیجهٔ قبلی در صورت وجود حفظ شده و زنده نیست.",
            "The server result could not be read; this does not prove provider failure. Any previous result is retained and is not live.",
          )}
        </p>
      )}
      {result && (
        <>
          <p data-testid="quantum-source-mode">
            {t(
              "منبع: فایل شمارش ارسالی کاربر، منتشرشده همراه نسخهٔ نرم‌افزار؛ نه دریافت زنده از ارائه‌دهنده.",
              "Source: user-supplied counts published with this app version; not a live provider read.",
            )}
          </p>
          <div className="oq-result-metrics"><div><small>{t('تعداد اندازه‌گیری', 'Measurement shots')}</small><strong>{result.shots}</strong></div><div><small>{t('خروجی‌های یکسان · نه fidelity', 'Equal-bit outcomes · not fidelity')}</small><strong>{pct(result.equalBitFraction)}</strong></div></div>
          <table>
            <caption>{t("شمارش مشاهده‌شده", "Observed counts")}</caption>
            <thead>
              <tr>
                <th>{t("خروجی", "State")}</th>
                <th>{t("تعداد", "Count")}</th>
                <th>{t("سهم", "Fraction")}</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(result.counts).map(([state, count]) => (
                <tr key={state}>
                  <td>
                    <bdi>{state}</bdi>
                  </td>
                  <td>{count}</td>
                  <td>
                    <bdi>{pct(result.probabilities[state])}</bdi><span className="oq-result-bar" aria-hidden="true"><i style={{ width: pct(result.probabilities[state]) }} /></span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            {t("تعداد اجراهای اندازه‌گیری", "Measurement shots")}:{" "}
            {result.shots} ·{" "}
            {t("خروجی‌های یکسان 00 و 11", "Equal-bit outcomes 00 and 11")}:{" "}
            <bdi>{pct(result.equalBitFraction)}</bdi>
          </p>
          <p>
            {t(
              "اگر مدار H و CNOT باشد، انتظار ایده‌آل 00 و 11 با سهم برابر است. این درصد، fidelity یا اثبات درهم‌تنیدگی نیست.",
              "For an H and CNOT circuit, ideal outcomes are equally likely 00 and 11. This fraction is not fidelity or proof of entanglement.",
            )}
          </p>
          <p>
            {t(
              "شناسهٔ job، دستگاه و زمان اجرا در فایل counts موجود نیست؛ اجرای سخت‌افزاری مستقلاً تأیید نشده است.",
              "The counts file has no job ID, device or execution time; hardware execution is not independently verified.",
            )}
          </p>
          {result.rawCountsSha256 && (
            <details>
              <summary>
                {t(
                  "اثر انگشت فایل؛ نه گواهی ارائه‌دهنده",
                  "File fingerprint, not provider attestation",
                )}
              </summary>
              <code>{result.rawCountsSha256}</code>
            </details>
          )}
        </>
      )}
      <QuantumConnectionStatus locale={locale} loadSummary={loadConnectionSummary} />
      <details className="oq-result-provenance"><summary>{t("منشأ و محدودیت اتصال", "Provenance & connection limits")}</summary>
      <p>
        {t(
          "شناسهٔ job اعلام‌شده توسط شما؛ تطبیق فایل شمارش با API تأیید نشده",
          "User-supplied job ID; counts not yet matched through the API",
        )}
        : <bdi>{SELECTED_OPENQUANTUM_JOB_ID}</bdi>
      </p>
      <small>
        {t(
          "ارسال job و مصرف اعتبار غیرفعال است. این نتیجه به رأی مالی، احتمال سود یا مجوز معامله تبدیل نمی‌شود. وضعیت بالا فقط آخرین بررسی اپراتور را نمایش می‌دهد؛ اعتبارنامه‌ها از این صفحه بررسی نمی‌شوند.",
          "Job submission and credit spending are disabled. This result does not change financial votes, profit probabilities or trading authority. The status above only shows the last operator check; this panel does not check credentials.",
        )}
      </small></details>
      <small>{t("ورود فایل و آپلود از این پنل حذف شده است؛ اعتبارنامه وارد نکنید.", "File import and upload are removed from this panel; never enter credentials.")}</small>
    </section>
  );
}
