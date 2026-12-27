import { useEffect, useRef, useState } from 'react';
import { loadQuantumConnectionSummary } from '../../lib/quantum/resultClient.js';

// Independent from the published counts. Reading this view can never check a
// credential or submit work to a provider; only explicit server operators can.
export default function QuantumConnectionStatus({ locale = 'en', loadSummary = loadQuantumConnectionSummary }) {
  const fa = String(locale).startsWith('fa');
  const t = (a, b) => fa ? a : b;
  const [summary, setSummary] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const request = useRef(null), generation = useRef(0);
  const reload = async () => {
    const id = ++generation.current;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setError(false); setSummary(null);
    try {
      const next = await loadSummary({ signal: controller.signal });
      if (id === generation.current) setSummary(next);
    } catch {
      if (id === generation.current) setError(true);
    } finally {
      if (id === generation.current) setBusy(false);
    }
  };
  useEffect(() => {
    void reload();
    return () => { ++generation.current; request.current?.abort(); };
  }, [loadSummary]);
  useEffect(() => {
    const times = [summary?.connection, summary?.job]
      .filter(entry => entry?.status === 'metadata-verified')
      .map(entry => entry.checkedAt + 300000 - Date.now());
    if (!times.length) return;
    const timer = setTimeout(() => setSummary(current => current && ({
      ...current,
      ...Object.fromEntries(['connection', 'job'].map(key => [key,
        current[key]?.status === 'metadata-verified' && Date.now() - current[key].checkedAt >= 300000
          ? { ...current[key], status: 'stale', providerState: null } : current[key]])),
    })), Math.max(1, Math.min(...times)));
    return () => clearTimeout(timer);
  }, [summary]);
  const label = (entry) => ({
    'not-checked': t('هنوز توسط اپراتور بررسی نشده', 'Not yet checked by an operator'),
    'metadata-verified': t('فقط فراداده تأیید شده؛ نه اجرای QPU', 'Metadata verified only; not QPU execution'),
    stale: t('بررسی قدیمی است؛ تأیید فعلی نیست', 'Check expired; not current verification'),
    unavailable: t('بررسی اپراتور تأیید نشد', 'Operator check did not verify connectivity'),
  }[entry?.status] || t('در دسترس نیست', 'Unavailable'));
  const jobLabel = (value) => fa ? ({ Pending: 'در انتظار', Queued: 'در صف', Running: 'در حال اجرا', Completed: 'تکمیل‌شده', Failed: 'ناموفق', Canceled: 'لغوشده' }[value] || value) : value;
  return <div className="oq-connection-status" data-testid="quantum-connection-status" aria-busy={busy}>
    <strong>{t('وضعیت اتصال · جدا از آرشیو', 'Connection status · separate from archive')}</strong>
    <p>{t('این نمایش فقط آخرین بررسی مجاز اپراتور را می‌خواند؛ دریافت از ارائه‌دهنده یا مصرف اعتبار انجام نمی‌دهد.', 'This view reads only the last authorized operator check; it does not contact the provider or spend credits.')}</p>
    <button type="button" disabled={busy} onClick={reload}>{t('تازه‌سازی وضعیت', 'Refresh connection status')}</button>
    {busy && <p role="status">{t('در حال خواندن وضعیت…', 'Reading connection status…')}</p>}
    {error && <p role="status">{t('وضعیت خوانده نشد؛ اتصال تأیید نشده است.', 'Status could not be read; connectivity is unverified.')}</p>}
    {summary && <dl>
      {['connection', 'job'].map(key => <div key={key}>
        <dt>{key === 'job' ? t('فرادادهٔ job انتخاب‌شده', 'Selected job metadata') : t('اتصال ارائه‌دهنده', 'Provider connectivity')}</dt>
        <dd>{label(summary[key])}{summary[key].providerState ? <> · <bdi>{jobLabel(summary[key].providerState)}</bdi></> : null}
          {summary[key].checkedAt && <><br /><time dateTime={new Date(summary[key].checkedAt).toISOString()}>{new Date(summary[key].checkedAt).toLocaleString(fa ? 'fa-IR' : 'en-GB')}</time></>}
        </dd>
      </div>)}
    </dl>}
    <small>{t('تکمیل job به معنی تطبیق counts یا اجرای سخت‌افزار نیست. بررسی‌ها فقط در همین نمونهٔ سرور نگه‌داری می‌شوند و با راه‌اندازی مجدد پاک می‌شوند. بررسی جدید به مسیر احراز هویت‌شدهٔ اپراتور نیاز دارد.', 'A completed job does not prove a counts match or hardware execution. Checks are cached in this server instance only and reset on restart. A new check requires the authenticated server operator path.')}</small>
  </div>;
}
