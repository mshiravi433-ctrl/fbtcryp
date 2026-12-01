/**
 * WHAT THE AI CAN SEE — said on the surface, not in a deploy log.
 * ---------------------------------------------------------------------------
 * Three facts about this deployment lived only in JSON that nobody opens:
 *
 *   1. `coverage` — of 206 registered phases, 56 reach a reasoning module; of
 *      20 AI-serving routes, 13 do. The rest is the work still worth doing.
 *   2. `fleet` — how many provider seats are configured, how many actually
 *      answered last time, and which engine is answering in practice. On the
 *      live deployment that is "0 healthy, answering from internal-rules", and
 *      a panel that hides it is the reason the fleet once looked green while
 *      it was not.
 *   3. `cortexBridge` — whether the 2050 / deep-layer surface is backed by a
 *      trained bridge or by nothing at all.
 *
 * This panel prints all three, with the measurement date attached, because a
 * number without its date drifts into a claim.
 *
 * ─── COST ───────────────────────────────────────────────────────────────────
 * One call to `aiStatus()`, which is already the app's cached status reader:
 * 60s at the CDN, 5 minutes in sessionStorage, no interval, no polling, no
 * second endpoint. A missing field renders «—» — the panel never fills a gap
 * with a plausible figure.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { aiStatus } from '../../lib/aiClient';
import '../../styles/ai-readings.css';

const COPY = {
  fa: {
    title: 'خوانشِ سیستم',
    compact: 'خوانش',
    coverage: 'پوششِ استدلال',
    phases: 'فاز',
    routes: 'مسیرِ AI',
    unwired: 'مسیرِ پاسخ‌ده بدونِ خوانش',
    actuators: 'محرکِ cron (عمداً وصل‌نشده)',
    fleet: 'ناوگانِ بیرونی',
    configured: 'پیکربندی‌شده',
    healthy: 'سالم',
    serving: 'پاسخ از',
    internal: 'موتورِ داخلی (بدونِ مدلِ بیرونی)',
    cortex: 'پلِ کورتکس ۲۰۵۰',
    cortexOn: 'فعال و آموزش‌دیده',
    cortexOff: 'در دسترس نیست',
    episodes: 'اپیزود',
    discrimination: 'تمایز',
    measured: 'اندازه‌گیری',
    daysAgo: '{n} روز پیش',
    today: 'امروز',
    none: '—',
    unknown: 'سرور این بخش را نفرستاد'
  },
  ar: {
    title: 'قراءة النظام',
    compact: 'قراءة',
    coverage: 'تغطية الاستدلال',
    phases: 'مرحلة',
    routes: 'مسار AI',
    unwired: 'مسارات تُجيب بلا قراءة',
    actuators: 'محركات cron (غير موصولة عن قصد)',
    fleet: 'الأسطول الخارجي',
    configured: 'مُهيّأ',
    healthy: 'سليم',
    serving: 'الإجابة من',
    internal: 'المحرك الداخلي (بلا نموذج خارجي)',
    cortex: 'جسر Cortex 2050',
    cortexOn: 'فعّال ومُدرَّب',
    cortexOff: 'غير متاح',
    episodes: 'حلقة',
    discrimination: 'التمييز',
    measured: 'القياس',
    daysAgo: 'قبل {n} يوماً',
    today: 'اليوم',
    none: '—',
    unknown: 'لم يرسل الخادم هذا الجزء'
  },
  en: {
    title: 'System reading',
    compact: 'Reading',
    coverage: 'Reasoning coverage',
    phases: 'phases',
    routes: 'AI routes',
    unwired: 'answer routes with no reading',
    actuators: 'cron actuators (deliberately unwired)',
    fleet: 'External fleet',
    configured: 'configured',
    healthy: 'healthy',
    serving: 'answering from',
    internal: 'internal engine (no external model)',
    cortex: 'Cortex 2050 bridge',
    cortexOn: 'live and trained',
    cortexOff: 'unavailable',
    episodes: 'episodes',
    discrimination: 'discrimination',
    measured: 'measured',
    daysAgo: '{n} days ago',
    today: 'today',
    none: '—',
    unknown: 'the server did not send this part'
  }
};

const dash = (L, value) => (value == null || value === '' ? L.none : value);

export default function AiReadingsPanel({ compact = false }) {
  const { i18n } = useTranslation();
  const lang = String(i18n?.language || 'fa').slice(0, 2);
  const L = COPY[lang] || COPY.en;
  const [status, setStatus] = useState(null);
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    let cancelled = false;
    aiStatus()
      .then((s) => { if (!cancelled) { setStatus(s || null); setSettled(true); } })
      .catch(() => { if (!cancelled) { setStatus(null); setSettled(true); } });
    return () => { cancelled = true; };
  }, []);

  const nf = (n) => (Number.isFinite(Number(n)) ? Number(n).toLocaleString(lang === 'fa' ? 'fa-IR' : lang === 'ar' ? 'ar-EG' : 'en-US') : L.none);

  const coverage = status?.coverage || null;
  const counts = coverage?.counts || null;
  const routes = coverage?.aiRoutes || null;
  const fleet = status?.fleet || null;
  const bridge = fleet?.cortexBridge || null;

  const measuredAt = Date.parse(coverage?.measuredAt);
  const ageDays = Number.isFinite(measuredAt) ? Math.max(0, Math.floor((Date.now() - measuredAt) / 86_400_000)) : null;

  const share = counts?.phases ? Math.round((counts.reachingReasoning / counts.phases) * 100) : null;

  /* Nothing has been read yet: say nothing. A skeleton that later turns into a
     dash is worse than a dash that arrives once. */
  if (!settled) return null;

  if (compact) {
    return (
      <div className="air-strip" data-testid="ai-readings-strip" aria-live="polite">
        <span className="air-chip">
          {L.coverage}: <b>{counts ? `${nf(counts.reachingReasoning)}/${nf(counts.phases)}` : L.none}</b>
        </span>
        <span className="air-chip">
          {L.routes}: <b>{routes ? `${nf(routes.reachingReasoning)}/${nf(routes.total)}` : L.none}</b>
        </span>
        <span className="air-chip">
          {L.healthy}: <b>{fleet ? `${nf(fleet.healthy)}/${nf(fleet.configured)}` : L.none}</b>
        </span>
        <span className={`air-chip ${bridge?.trained ? 'is-ok' : 'is-warn'}`}>
          {L.cortex}: <b>{bridge ? (bridge.trained ? L.cortexOn : L.cortexOff) : L.none}</b>
        </span>
      </div>
    );
  }

  return (
    <section className="air-panel" data-testid="ai-readings-panel" aria-live="polite">
      <header className="air-head">
        <h3 className="air-title">{L.title}</h3>
        <span className="air-date">
          {L.measured}: {coverage ? (ageDays === 0 ? L.today : L.daysAgo.replace('{n}', nf(ageDays))) : L.none}
        </span>
      </header>

      <div className="air-grid">
        <div className="air-card" data-testid="ai-readings-coverage">
          <div className="air-label">{L.coverage}</div>
          <div className="air-value">
            {counts ? `${nf(counts.reachingReasoning)} / ${nf(counts.phases)} ${L.phases}` : L.none}
          </div>
          {share != null && (
            <div className="air-bar" role="img" aria-label={`${share}%`}>
              <span style={{ width: `${Math.min(100, Math.max(0, share))}%` }} />
            </div>
          )}
          <div className="air-sub">
            {routes ? `${nf(routes.reachingReasoning)} / ${nf(routes.total)} ${L.routes}` : L.none}
            {coverage?.unwiredAiRoutes?.length
              ? ` · ${nf(coverage.unwiredAiRoutes.length)} ${L.unwired}`
              : ''}
            {coverage?.actuatorAiRoutes?.length
              ? ` · ${nf(coverage.actuatorAiRoutes.length)} ${L.actuators}`
              : ''}
          </div>
        </div>

        <div className="air-card" data-testid="ai-readings-fleet">
          <div className="air-label">{L.fleet}</div>
          <div className="air-value">
            {fleet ? `${nf(fleet.configured)} ${L.configured} · ${nf(fleet.healthy)} ${L.healthy}` : L.none}
          </div>
          <div className="air-sub">
            {fleet
              ? `${L.serving}: ${(fleet.servingFrom || []).join(', ') || L.none}${Number(fleet.healthy) === 0 ? ` — ${L.internal}` : ''}`
              : L.unknown}
          </div>
        </div>

        <div className="air-card" data-testid="ai-readings-cortex">
          <div className="air-label">{L.cortex}</div>
          <div className={`air-value ${bridge?.trained ? 'is-ok' : 'is-warn'}`}>
            {bridge ? (bridge.trained ? L.cortexOn : L.cortexOff) : L.none}
          </div>
          <div className="air-sub">
            {bridge
              ? `${nf(bridge.episodes)} ${L.episodes} · ${L.discrimination} ${Number.isFinite(Number(bridge.discrimination)) ? Number(bridge.discrimination).toFixed(3) : L.none}`
              : L.unknown}
          </div>
        </div>
      </div>

      <p className="air-foot">{dash(L, coverage ? L.measured : null)} · {coverage ? coverage.measuredBy : L.unknown}</p>
    </section>
  );
}
