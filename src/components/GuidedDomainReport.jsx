import './GuidedDomainReport.css';
import { GuidedMiniChart } from './GuidedMiniChart.jsx';
const safeLink = value => { try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null; } catch { return null; } };
export default function GuidedDomainReport({ domain, locale = 'en' }) {
  const fa = locale.startsWith('fa');
  const names = { news: ['Source-based news desk', 'میز خبر منبع‌محور'], shop: ['Country-specific shopping research', 'بررسی خرید متناسب با کشور'], whales: ['Whales & smart-money research', 'پژوهش نهنگ‌ها و اسمارت‌مانی'], global: ['Global multi-asset research', 'پژوهش جهانی چنددارایی'], security: ['Security findings', 'یافته‌های امنیتی'], protection: ['Protection findings', 'یافته‌های محافظت'] };
  return <div data-testid="guided-domain-report" data-domain={domain.category}>
    <h3>{names[domain.category]?.[fa ? 1 : 0] || domain.category}</h3>
    {(domain.sections || []).map((s, index) => <section className="gfc-engine" key={`${s.title}-${index}`}>
      <h4>{s.title}</h4>
      {s.entries.length ? s.entries.map((r, i) => <article key={i}>
        <strong>{r.title}</strong><p style={{ whiteSpace: 'pre-wrap' }}>{r.detail}</p>
        {(r.source || r.at) && <small>{r.source} · {r.at ? new Date(r.at).toLocaleString(locale) : (fa ? 'زمان منبع نامشخص' : 'Source time unknown')}</small>}
        {safeLink(r.url) && <p><a href={safeLink(r.url)} target="_blank" rel="noopener noreferrer">{fa ? 'خواندن منبع اصلی' : 'Read original source'}</a></p>}
      </article>) : <p>{fa ? 'دادهٔ منطبق این بخش برنگشت؛ دادهٔ ساختگی جایگزین نیست.' : 'No matching data returned for this section; no fabricated substitute.'}</p>}
      {s.note && <small>{s.note}</small>}
    </section>)}
    {(domain.charts || []).map((chart, i) => <GuidedMiniChart key={i} chart={chart} label={chart.label} />)}
    <section className="gfc-engine"><h4>{fa ? 'نتیجهٔ داخلی متناسب با همین بخش' : 'Domain-specific local conclusion'}</h4><p>{domain.conclusion}</p>
      <ul>{(domain.missing || []).map((line, i) => <li key={i}>{line}</li>)}</ul>
      <small>{fa ? 'خواندنی؛ نه اجرای عملیات، تضمین سود، اجماع مستقل یا گواهی امنیت.' : 'Read-only; not execution, a profit guarantee, independent consensus or a safety certificate.'}</small>
    </section>
  </div>;
}
