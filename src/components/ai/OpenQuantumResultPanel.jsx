import { SELECTED_OPENQUANTUM_JOB_ID } from "../../lib/quantum/selectedJob.js";
import { useEffect, useRef, useState } from "react";
import {
  MAX_COUNTS_BYTES,
  parseBellCounts,
} from "../../lib/quantum/bellCounts.js";
import { loadPublishedQuantumResult } from "../../lib/quantum/resultClient.js";

export default function OpenQuantumResultPanel({
  locale = "en",
  loadResult = loadPublishedQuantumResult,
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
  const importFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const id = ++generation.current;
    request.current?.abort();
    setBusy(true);
    setError("");
    try {
      if (file.size > MAX_COUNTS_BYTES) throw Error();
      const next = parseBellCounts(await file.text());
      if (id === generation.current)
        setResult({ ...next, sourceMode: "local-user-import" });
    } catch {
      if (id === generation.current) setError("invalid");
    } finally {
      if (id === generation.current) setBusy(false);
    }
  };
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
      className="card stack"
      style={{ padding: 12, gap: 10, overflowWrap: "anywhere" }}
      dir={fa ? "rtl" : "ltr"}
      data-testid="openquantum-result-panel"
    >
      <p>
        {t(
          "شناسهٔ job اعلام‌شده توسط شما؛ هنوز با API تطبیق داده نشده",
          "User-supplied job ID; not yet matched through the API",
        )}
        : <bdi>{SELECTED_OPENQUANTUM_JOB_ID}</bdi>
      </p>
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
        <label>
          {t(
            "ورود فایل Counts JSON؛ حداکثر ۳۲ کیلوبایت",
            "Import Counts JSON; maximum 32 KB",
          )}
          <input
            type="file"
            accept="application/json,.json"
            aria-label="Import quantum counts"
            onChange={importFile}
          />
        </label>
        {result && (
          <button type="button" onClick={download}>
            {t("دانلود شمارش‌ها", "Download counts")}
          </button>
        )}
      </div>
      {busy && <p role="status">{t("در حال خواندن…", "Reading…")}</p>}
      {error && (
        <p role="alert">
          {error === "invalid"
            ? t(
                "فایل پذیرفته نشد؛ فقط شمارش صحیحِ 00، 01، 10 و 11 مجاز است. کلید API وارد نکن. نتیجهٔ قبلی تغییر نکرد.",
                "File rejected; only integer counts for 00, 01, 10 and 11 are allowed. Do not import API keys. The previous result is unchanged.",
              )
            : t(
                "نتیجه از سرور خوانده نشد؛ این خطا، قطع اتصال ارائه‌دهنده را ثابت نمی‌کند. نتیجهٔ قبلی در صورت وجود حفظ شده و زنده نیست.",
                "The server result could not be read; this does not prove provider failure. Any previous result is retained and is not live.",
              )}
        </p>
      )}
      {result && (
        <>
          <p data-testid="quantum-source-mode">
            {result.sourceMode === "local-user-import"
              ? t(
                  "منبع: فایل واردشده فقط در همین صفحه؛ به سرور ارسال یا ذخیره نمی‌شود.",
                  "Source: file imported only in this page; not uploaded or persisted.",
                )
              : t(
                  "منبع: فایل شمارش ارسالی کاربر، منتشرشده همراه نسخهٔ نرم‌افزار؛ نه دریافت زنده از ارائه‌دهنده.",
                  "Source: user-supplied counts published with this app version; not a live provider read.",
                )}
          </p>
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
                    <bdi>{pct(result.probabilities[state])}</bdi>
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
      <small>
        {t(
          "ارسال job و مصرف اعتبار غیرفعال است. این نتیجه به رأی مالی، احتمال سود یا مجوز معامله تبدیل نمی‌شود. اتصال API زنده و اعتبارنامه‌ها از این صفحه بررسی نمی‌شوند.",
          "Job submission and credit spending are disabled. This result does not change financial votes, profit probabilities or trading authority. Live API connectivity and credentials are not checked by this panel.",
        )}
      </small>
    </section>
  );
}
