/**
 * THE NIGHTLY RUNS — the reading that had a server endpoint and no page.
 * ======================================================================
 *
 * `/api/cron/status` has published `runs` (a bounded ring of what each nightly
 * job saw) and `history` (those rows read as one sentence) since the cron-run
 * reading shipped — and **no screen in the app rendered either**. A verdict that
 * exists only in an HTTP response is a verdict nobody reads: the operator who
 * opens the app the next morning has nothing to compare the silence against,
 * and the person who never opens `curl` never learns whether the jobs got
 * quieter or stopped seeing.
 *
 * Three rules, the same ones every reading on this platform follows:
 *
 *   1. ONE cached read. The nightly jobs run once a day, so polling this would
 *      buy nothing and cost a function invocation every minute. The payload is
 *      cached in sessionStorage for five minutes and in module memory for the
 *      life of the tab — no interval, no second endpoint.
 *   2. AN EMPTY HISTORY IS NOT HEALTH. `verdict: "never"` renders as
 *      «خوانده‌نشده» — never as a green tick — because a cron that has not fired
 *      yet and a log that did not exist look exactly the same.
 *   3. GAPS ARE DASHES. A run with no `at`, no steps, or no verdict prints «—»
 *      for that field instead of a 0 that reads like a measurement.
 *
 * The sentence itself comes from the server (`history.summary`), in the reader's
 * language, so the panel cannot drift away from the verdict it is describing.
 */
import { useEffect, useState } from 'react';
import { apiBase } from '../../lib/apiBase.js';

const COPY = {
  fa: {
    title: 'اجراهای شبانه',
    subtitle: 'چه دیدند، و آیا هنوز اجرا می‌شوند',
    never: 'هنوز چیزی ثبت نشده',
    current: 'سالم',
    partial: 'ناقص',
    degraded: 'تاریک',
    unstated: 'بی‌گزارش',
    unknown: 'ناشناخته',
    stale: 'قدیمی',
    runs: 'اجراهای ثبت‌شده',
    window: 'در پنجرهٔ نمایش',
    last: 'آخرین اجرا',
    verdicts: 'حکم‌ها',
    complete: 'کامل',
    unmeasured: 'اندازه‌گیری‌نشده',
    dark: 'تاریک',
    steps: 'گام',
    failed: 'شکسته',
    skipped: 'اجرا‌نشده',
    none: '—',
    unknownField: 'سرور این بخش را نفرستاد',
    loadFailed: 'وضعیت اجراها خوانده نشد — «ناموفق» یعنی چیزی نرسید، نه اینکه اجراها شکست خوردند.'
  },
  ar: {
    title: 'التشغيلات الليلية',
    subtitle: 'ماذا رأت، وهل ما زالت تعمل',
    never: 'لم يُسجَّل شيء بعد',
    current: 'سليم',
    partial: 'جزئي',
    degraded: 'مظلم',
    unstated: 'بلا إبلاغ',
    unknown: 'مجهول',
    stale: 'قديم',
    runs: 'تشغيلات مسجّلة',
    window: 'في نافذة العرض',
    last: 'آخر تشغيل',
    verdicts: 'الأحكام',
    complete: 'كامل',
    unmeasured: 'غير مقيس',
    dark: 'مظلم',
    steps: 'خطوة',
    failed: 'متعثرة',
    skipped: 'لم تُنفَّذ',
    none: '—',
    unknownField: 'لم يرسل الخادم هذا الجزء',
    loadFailed: 'تعذّرت قراءة حالة التشغيلات — «تعذّر» تعني أن شيئاً لم يصل، لا أن التشغيلات فشلت.'
  },
  en: {
    title: 'Nightly runs',
    subtitle: 'what they saw, and whether they still run',
    never: 'nothing recorded yet',
    current: 'healthy',
    partial: 'partial',
    degraded: 'dark',
    unstated: 'unstated',
    unknown: 'unknown',
    stale: 'stale',
    runs: 'recorded runs',
    window: 'in the window',
    last: 'last run',
    verdicts: 'verdicts',
    complete: 'complete',
    unmeasured: 'unmeasured',
    dark: 'dark',
    steps: 'steps',
    failed: 'broken',
    skipped: 'not attempted',
    none: '—',
    unknownField: 'the server did not send this part',
    loadFailed: 'The run status could not be read — "unavailable" means nothing arrived, not that the runs failed.'
  }
};

const CACHE_KEY = 'fbt-cron-status-v1';
const CACHE_TTL_MS = 5 * 60_000;
let memory = null;

function cached(lang) {
  if (memory && memory.lang === lang && Date.now() - memory.at < CACHE_TTL_MS) return memory.data;
  try {
    const raw = sessionStorage.getItem(`${CACHE_KEY}:${lang}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Number.isFinite(Number(parsed.at))) return null;
    if (Date.now() - Number(parsed.at) > CACHE_TTL_MS) return null;
    return parsed.data ?? null;
  } catch {
    return null;
  }
}

function store(lang, data) {
  memory = { lang, at: Date.now(), data };
  try {
    sessionStorage.setItem(`${CACHE_KEY}:${lang}`, JSON.stringify({ at: Date.now(), data }));
  } catch {
    /* private mode: the module copy still holds for this tab */
  }
}

const VERDICT_TONE = {
  current: 'is-ok',
  partial: 'is-warn',
  degraded: 'is-bad',
  stale: 'is-warn',
  unstated: 'is-warn',
  unknown: 'is-warn',
  never: 'is-unknown'
};

/**
 * Fetch the cron status ONCE per tab per language. Exported so a screen that
 * already holds the payload (or a test) can share it instead of re-reading.
 */
export async function cronStatus(lang = 'fa', force = false) {
  if (!force) {
    const hit = cached(lang);
    if (hit) return hit;
  }
  const res = await fetch(`${apiBase()}/cron/status?lang=${encodeURIComponent(lang || 'fa')}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  store(lang, data);
  return data;
}

export default function CronRunsPanel({ lang = 'fa' }) {
  const L = COPY[lang] || COPY.en;
  const [status, setStatus] = useState(null);
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    let cancelled = false;
    cronStatus(lang)
      .then((s) => { if (!cancelled) { setStatus(s || null); setSettled(true); } })
      .catch(() => { if (!cancelled) { setStatus(null); setSettled(true); } });
    return () => { cancelled = true; };
    /* `lang` only — the nightly jobs change once a day, so a timer here would be
       a poll that can never learn anything new. */
  }, [lang]);

  if (!settled) return null;

  const runs = status?.runs && typeof status.runs === 'object' ? status.runs : null;
  const history = status?.history && typeof status.history === 'object' ? status.history : null;
  const verdict = history?.verdict || null;
  const recent = Array.isArray(runs?.recent) ? runs.recent.slice(-6).reverse() : [];
  const nf = (n) => (Number.isFinite(Number(n)) ? Number(n).toLocaleString(lang === 'fa' ? 'fa-IR' : lang === 'ar' ? 'ar-EG' : 'en-US') : L.none);
  const when = (iso) => {
    const ts = Date.parse(String(iso || ''));
    if (!Number.isFinite(ts)) return L.none;
    try {
      return new Date(ts).toLocaleString(lang === 'fa' ? 'fa-IR' : lang === 'ar' ? 'ar-EG' : 'en-US', {
        month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
      });
    } catch {
      return L.none;
    }
  };
  const verdictLabel = (v) => (v && (L[v] || L.unknown)) || L.none;
  const tone = VERDICT_TONE[verdict] || 'is-unknown';

  return (
    <section className="crp" data-testid="cron-runs" data-verdict={verdict || 'none'} dir={lang === 'en' ? 'ltr' : 'rtl'}>
      <style>{STYLES}</style>
      <header className="crp-head">
        <div>
          <h3 className="crp-title" data-testid="cron-runs-title">{L.title}</h3>
          <p className="crp-sub">{L.subtitle}</p>
        </div>
        <span className={`crp-badge ${tone}`} data-testid="cron-runs-verdict">
          {verdict ? verdictLabel(verdict) : L.none}
        </span>
      </header>

      {!status ? (
        <p className="crp-note" data-testid="cron-runs-unreadable">{L.loadFailed}</p>
      ) : (
        <>
          <div className="crp-chips">
            <span className="crp-chip">
              {L.runs}: <b>{runs ? nf(runs.total) : L.none}</b>
            </span>
            <span className="crp-chip">
              {L.window}: <b>{runs ? nf((runs.recent || []).length) : L.none}</b>
            </span>
            <span className="crp-chip">
              {L.last}: <b>{history?.lastRunAt ? when(history.lastRunAt) : L.none}</b>
            </span>
            <span className="crp-chip">
              {L.verdicts}: <b>{history
                ? `${nf(history.runs?.complete)} · ${nf(history.runs?.partial)} · ${nf(history.runs?.dark)}`
                : L.none}</b>
            </span>
          </div>

          {history?.summary ? (
            <p className="crp-summary" data-testid="cron-runs-summary">{history.summary}</p>
          ) : (
            <p className="crp-note">{L.unknownField}</p>
          )}

          {recent.length > 0 ? (
            <ul className="crp-list">
              {recent.map((row, i) => {
                const steps = row.steps && typeof row.steps === 'object' ? row.steps : null;
                const failed = Array.isArray(steps?.failed) ? steps.failed : [];
                const skipped = Array.isArray(steps?.skipped) ? steps.skipped : [];
                return (
                  <li key={`${row.job || 'run'}-${row.at || i}`} className="crp-row" data-testid="cron-runs-row">
                    <span className={`crp-dot ${VERDICT_TONE[row.verdict] || 'is-unknown'}`} aria-hidden="true" />
                    <span className="crp-row-body">
                      <b>{row.job || L.none}</b>
                      <small>
                        {when(row.at)} · {verdictLabel(row.verdict)}
                        {steps ? ` · ${nf(steps.total)} ${L.steps}` : ''}
                        {failed.length ? ` · ${L.failed}: ${failed.join(', ')}` : ''}
                        {skipped.length ? ` · ${L.skipped}: ${skipped.join(', ')}` : ''}
                      </small>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="crp-note" data-testid="cron-runs-empty">
              {/* The empty ring is the state this whole panel exists for: it says
                  "unread", and it does not say "all good". */}
              {history?.summary || L.never}
            </p>
          )}

          {history?.storage ? <p className="crp-foot" data-testid="cron-runs-storage">{history.storage}</p> : null}
          {history?.falsifiers?.[0] ? <p className="crp-foot crp-falsifier">{history.falsifiers[0]}</p> : null}
          {history?.caveat ? <p className="crp-foot">{history.caveat}</p> : null}
        </>
      )}
    </section>
  );
}

const STYLES = `
  .crp {
    background: rgba(255, 255, 255, 0.03);
    border: 1px solid rgba(255, 255, 255, 0.07);
    border-radius: 14px;
    padding: 14px 16px;
    margin-bottom: 14px;
    color: #cbd5e1;
  }
  .crp-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
  .crp-title { margin: 0; font-size: 14px; font-weight: 700; color: #e2e8f0; }
  .crp-sub { margin: 2px 0 0; font-size: 11px; color: #7c8b9a; }
  .crp-badge { font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: 999px; white-space: nowrap; }
  .crp-badge.is-ok { background: rgba(34, 197, 94, 0.16); color: #4ade80; }
  .crp-badge.is-warn { background: rgba(234, 179, 8, 0.16); color: #facc15; }
  .crp-badge.is-bad { background: rgba(239, 68, 68, 0.16); color: #f87171; }
  .crp-badge.is-unknown { background: rgba(148, 163, 184, 0.16); color: #94a3b8; }
  .crp-chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0 8px; }
  .crp-chip { font-size: 11px; color: #94a3b8; background: rgba(255, 255, 255, 0.04); border-radius: 999px; padding: 3px 9px; }
  .crp-chip b { color: #e2e8f0; font-weight: 700; }
  .crp-summary { font-size: 12.4px; line-height: 1.8; color: #cbd5e1; margin: 6px 0; }
  .crp-note { font-size: 12px; line-height: 1.8; color: #94a3b8; margin: 6px 0; }
  .crp-list { list-style: none; margin: 8px 0; padding: 0; display: grid; gap: 6px; }
  .crp-row { display: flex; gap: 8px; align-items: flex-start; font-size: 12px; }
  .crp-dot { width: 7px; height: 7px; border-radius: 50%; margin-top: 6px; flex: 0 0 auto; background: #94a3b8; }
  .crp-dot.is-ok { background: #4ade80; }
  .crp-dot.is-warn { background: #facc15; }
  .crp-dot.is-bad { background: #f87171; }
  .crp-row-body { display: flex; flex-direction: column; gap: 1px; }
  .crp-row-body b { color: #e2e8f0; font-weight: 600; }
  .crp-row-body small { color: #7c8b9a; font-size: 11px; }
  .crp-foot { font-size: 11px; line-height: 1.7; color: #7c8b9a; margin: 4px 0 0; }
  .crp-falsifier { color: #a9bccb; border-inline-start: 2px solid rgba(148, 163, 184, 0.35); padding-inline-start: 7px; }
  :root[data-theme="light"] .crp { background: #ffffff; border-color: rgba(90, 120, 145, 0.25); color: #21323f; }
  :root[data-theme="light"] .crp-title { color: #0f1b24; }
  :root[data-theme="light"] .crp-sub,
  :root[data-theme="light"] .crp-foot,
  :root[data-theme="light"] .crp-chip,
  :root[data-theme="light"] .crp-row-body small { color: #5a6b78; }
  :root[data-theme="light"] .crp-chip b,
  :root[data-theme="light"] .crp-row-body b { color: #0f1b24; }
  :root[data-theme="light"] .crp-summary,
  :root[data-theme="light"] .crp-note { color: #33475a; }
`;
