import { useEffect, useState } from 'react';
/** Read-only observations already fetched by the parent, never a paid probe. */
export default function AiExternalConnections({ report, locale = 'en', now: suppliedNow }) {
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const now = suppliedNow ?? clock;
  const language = String(locale).split('-')[0];
  const labels = language === 'fa' ? {
    title: 'اتصال داده‌های خارجی', unknown: 'بررسی‌نشده', expired: 'شاهد منقضی', unavailable: 'در دسترس نیست',
    degraded: 'دادهٔ ناقص', working: 'دریافت موفق اخیر', missing: 'کلید تنظیم نشده',
    note: 'بر پایهٔ دریافت‌های اخیر همین سرور؛ وجود کلید یا پاسخ فوری، اثبات خبر زنده یا هوش مدل نیست.',
  } : language === 'ar' ? {
    title: 'اتصالات البيانات الخارجية', unknown: 'لم يُفحص', expired: 'دليل منتهي', unavailable: 'غير متاح',
    degraded: 'بيانات جزئية', working: 'استلام ناجح مؤخراً', missing: 'المفتاح غير مضبوط',
    note: 'من قراءات هذه النسخة من الخادم؛ وجود المفتاح أو الإجابة الفورية لا يثبت الأخبار الحية أو جودة النموذج.',
  } : {
    title: 'External data connections', unknown: 'Not observed', expired: 'Evidence expired', unavailable: 'Unavailable',
    degraded: 'Partial data', working: 'Recent successful read', missing: 'Key not configured',
    note: 'Recent reads in this server instance only. Keys or instant answers do not prove live news or model quality.',
  };
  const rows = Array.isArray(report?.connections) ? report.connections.slice(0, 8) : [];
  const ttl = Number.isFinite(report?.expiresAfterMs) ? Math.min(300000, report.expiresAfterMs) : 300000;
  return <section aria-label={labels.title} data-testid="ai-external-connections">
    <h3>{labels.title}</h3>
    {!rows.length ? <p>{labels.unknown}</p> : <div className="iaos-status-grid">
      {rows.map(row => {
        const fresh = typeof row.at === 'number' && now >= row.at && now - row.at <= ttl && row.observationFresh === true;
        const ok = row.configured !== false && fresh && row.status === 'observed-working' && row.reachable === true;
        const label = row.configured === false ? labels.missing : !fresh ? (row.at ? labels.expired : labels.unknown)
          : ok ? labels.working : row.status === 'degraded' ? labels.degraded : labels.unavailable;
        return <div className="iaos-status-cell" key={row.id}>
          <span>{row.name}</span><strong data-ok={String(ok)}>{label}</strong>
        </div>;
      })}
    </div>}
    <p className="iaos-panel-note">{labels.note}</p>
  </section>;
}
