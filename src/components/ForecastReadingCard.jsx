import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiBase } from '../lib/apiBase';
import '../styles/forecast-reading.css';

const COPY = {
  fa: {
    title: 'خوانشِ پیش‌بینی مدل',
    sub: 'مخروطِ مدل + آنچه از آن می‌فهمیم؛ با یک درخواست، فقط وقتی بخواهید.',
    run: 'خوانشِ پیش‌بینی',
    running: 'در حال گرفتنِ پیش‌بینی…',
    again: 'دوباره بخوان',
    bias: { up: 'صعودی', down: 'نزولی', range: 'بدون‌روند' },
    confidence: 'اطمینان',
    band: 'پهنا',
    move: 'حرکت',
    falsifier: 'باطل‌کننده',
    model: 'مدل',
    baseline: 'مدلِ پایه — نه Kronos',
    kronos: 'Kronos',
    noReading: 'خوانش ساخته نشد — داده برای یک حکم کافی نبود.',
    dash: '—',
    failed: 'پیش‌بینی در دسترس نیست. دوباره تلاش کنید.',
    budget: 'هر خوانش یک استنتاج واقعی است؛ نتیجه ۱۰ دقیقه نگه داشته می‌شود.',
    notAdvice: 'این پیش‌بینیِ مدل است، نه هدف قیمتی و نه توصیهٔ مالی.'
  },
  ar: {
    title: 'قراءة تنبؤ النموذج',
    sub: 'مخروط النموذج وما نفهمه منه؛ بطلب واحد، فقط عندما تطلب.',
    run: 'اقرأ التنبؤ',
    running: 'جارٍ الحصول على التنبؤ…',
    again: 'أعد القراءة',
    bias: { up: 'صاعد', down: 'هابط', range: 'بلا اتجاه' },
    confidence: 'الثقة',
    band: 'العرض',
    move: 'الحركة',
    falsifier: 'المُبطل',
    model: 'النموذج',
    baseline: 'النموذج الأساسي — ليس Kronos',
    kronos: 'Kronos',
    noReading: 'لم تُبنَ قراءة — البيانات لا تكفي لحكم.',
    dash: '—',
    failed: 'التنبؤ غير متاح. أعد المحاولة.',
    budget: 'كل قراءة استنتاج حقيقي؛ تُحفظ النتيجة عشر دقائق.',
    notAdvice: 'هذا تنبؤ النموذج، وليس هدفاً سعرياً ولا نصيحة مالية.'
  },
  en: {
    title: 'Model forecast reading',
    sub: 'The model cone plus what it means — one request, only when you ask.',
    run: 'Read the forecast',
    running: 'Getting the forecast…',
    again: 'Read again',
    bias: { up: 'up', down: 'down', range: 'range-bound' },
    confidence: 'confidence',
    band: 'width',
    move: 'move',
    falsifier: 'falsifier',
    model: 'model',
    baseline: 'baseline — not Kronos',
    kronos: 'Kronos',
    noReading: 'No reading was built — the data was not enough for a verdict.',
    dash: '—',
    failed: 'Forecast unavailable. Try again.',
    budget: 'Each reading is a real inference; the result is kept for ten minutes.',
    notAdvice: 'This is the model projection, not a price target and not financial advice.'
  }
};

const CACHE_TTL_MS = 10 * 60_000;
const cacheKey = (coinId, lang) => `fbt-forecast-read:${coinId}:${lang}`;

function readCache(coinId, lang) {
  try {
    const raw = sessionStorage.getItem(cacheKey(coinId, lang));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Number.isFinite(Number(parsed?.at)) || Date.now() - Number(parsed.at) > CACHE_TTL_MS) return null;
    return parsed.data ?? null;
  } catch {
    return null;
  }
}

function writeCache(coinId, lang, data) {
  try {
    sessionStorage.setItem(cacheKey(coinId, lang), JSON.stringify({ at: Date.now(), data }));
  } catch { /* private mode — the in-memory state still holds for this visit */ }
}

export default function ForecastReadingCard({ coinId, symbol, workspace = false }) {
  const { i18n } = useTranslation();
  const lang = String(i18n?.language || 'fa').slice(0, 2);
  const L = COPY[lang] || COPY.en;

  const [phase, setPhase] = useState('idle'); // idle | loading | done | error
  const [result, setResult] = useState(null);
  const [expandedState, setExpanded] = useState(false);
  const expanded = workspace || expandedState;
  const Head = workspace ? 'div' : 'button';
  const request = useRef(null);
  useEffect(() => {
    setResult(null);
    setPhase('idle');
    setExpanded(false);
    return () => { request.current?.abort(); request.current = null; };
  }, [coinId, lang]);

  const run = useCallback(async () => {
    if (!coinId || phase === 'loading' || request.current) return;
    setExpanded(true);
    const cached = readCache(coinId, lang);
    if (cached) {
      setResult(cached);
      setPhase('done');
      return;
    }
    setPhase('loading');
    const ctrl = new AbortController();
    request.current = ctrl;
    const timer = setTimeout(() => ctrl.abort(), 40_000);
    try {
      const res = await fetch(`${apiBase()}/forecast/${encodeURIComponent(coinId)}?days=30&lang=${lang}`, {
        signal: ctrl.signal,
        headers: { accept: 'application/json' }
      });
      if (!res.ok) throw new Error(`HTTP_${res.status}`);
      const body = await res.json();
      if (request.current !== ctrl) return;
      if (ctrl.signal.aborted) throw new Error('FORECAST_ABORTED');
      if (!body?.ok) throw new Error(body?.error || 'FORECAST_NOT_OK');
      setResult(body);
      writeCache(coinId, lang, body);
      setPhase('done');
    } catch {
      if (request.current !== ctrl) {
        // An unmounted workspace must not paint a late response.
        return;
      }
      setResult(null);
      setPhase('error');
    } finally {
      clearTimeout(timer);
      if (request.current === ctrl) request.current = null;
    }
  }, [coinId, lang, phase]);

  const view = useMemo(() => {
    const reading = result?.reading || null;
    const provider = result?.provider || null;
    const conf = reading?.confidence == null ? NaN : Number(reading.confidence);
    return {
      reading,
      provider,
      isBaseline: provider === 'baseline',
      modelLabel: provider === 'baseline' ? L.baseline : (result?.model || L.kronos),
      bias: reading?.bias ? L.bias[reading.bias] : L.dash,
      confidence: Number.isFinite(conf) ? `${Math.round(conf * 100)}%` : L.dash,
      band: reading?.bandPct != null && Number.isFinite(Number(reading.bandPct)) ? `${Number(reading.bandPct).toFixed(2)}%` : L.dash,
      move: reading?.netPct != null && Number.isFinite(Number(reading.netPct)) ? `${Number(reading.netPct) >= 0 ? '+' : ''}${Number(reading.netPct).toFixed(2)}%` : L.dash,
      falsifier: Array.isArray(reading?.falsifiers) && reading.falsifiers.length ? reading.falsifiers[0] : L.dash,
      summary: reading?.summary || null
    };
  }, [result, L]);

  const actionLabel = phase === 'loading' ? L.running : phase === 'done' ? L.again : L.run;

  return (
    <section
      className={`card fbt-forecast-read${expanded ? ' is-open' : ''}${workspace ? ' is-workspace' : ''}`}
      data-testid="forecast-reading"
      data-open={expanded ? 'true' : 'false'}
      aria-live="polite"
    >
      <header className="fbt-fr-head">
        <Head
          type={workspace ? undefined : 'button'}
          className="fbt-fr-toggle"
          aria-expanded={workspace ? undefined : expanded}
          onClick={workspace ? undefined : () => setExpanded((v) => !v)}
        >
          <span className="fbt-fr-mark" aria-hidden="true">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3v3m0 12v3M3 12h3m12 0h3" />
              <circle cx="12" cy="12" r="4" />
              <path d="m6.3 6.3 2.2 2.2m7 7 2.2 2.2m0-11.4-2.2 2.2m-7 7-2.2 2.2" />
            </svg>
          </span>

          <span className="fbt-fr-head-copy">
            <span className="fbt-fr-title-row">
              <span className="fbt-fr-title">{symbol ? `${L.title} · ${String(symbol).toUpperCase()}` : L.title}</span>
              {phase === 'done' && view.reading?.bias && (
                <span className={`fbt-fr-mini-bias fbt-fr-bias-${view.reading.bias}`}>
                  {view.bias}
                </span>
              )}
            </span>
            <span className="fbt-fr-sub">{L.sub}</span>
          </span>

          {!workspace && <span className={`fbt-fr-chev${expanded ? ' is-open' : ''}`} aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </span>}
        </Head>

        <button
          type="button"
          className={`fbt-fr-run fbt-fr-icon-btn${phase === 'loading' ? ' is-loading' : ''}`}
          onClick={run}
          disabled={phase === 'loading'}
          aria-label={actionLabel}
          title={actionLabel}
          data-testid="forecast-read-run"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 12a9 9 0 0 0-15.5-6.36L3 8" />
            <path d="M3 3v5h5" />
            <path d="M3 12a9 9 0 0 0 15.5 6.36L21 16" />
            <path d="M16 16h5v5" />
          </svg>
          <span className={workspace ? undefined : 'fbt-fr-sr'}>{actionLabel}</span>
        </button>
      </header>

      {expanded && (
        <div className="fbt-fr-collapse">
          {phase === 'error' && (
            <p className="fbt-fr-error" role="alert">{L.failed}</p>
          )}

          {phase === 'done' && result && (
            <div className="fbt-fr-body">
              <div className="fbt-fr-chips">
                <span className={`fbt-fr-chip fbt-fr-bias-${view.reading?.bias || 'none'}`} data-testid="forecast-read-bias">
                  {view.bias}
                </span>
                <span className="fbt-fr-chip" title={L.confidence}>{L.confidence}: <b className="mono">{view.confidence}</b></span>
                <span className="fbt-fr-chip" title={L.band}>{L.band}: <b className="mono">{view.band}</b></span>
                <span className="fbt-fr-chip" title={L.move}>{L.move}: <b className="mono">{view.move}</b></span>
                <span className={`fbt-fr-chip fbt-fr-provider ${view.isBaseline ? 'is-baseline' : 'is-model'}`} data-testid="forecast-read-provider">
                  {L.model}: {view.modelLabel}
                </span>
              </div>

              {view.summary ? (
                <p className="fbt-fr-summary" data-testid="forecast-read-summary">{view.summary}</p>
              ) : (
                <p className="fbt-fr-summary is-dash" data-testid="forecast-read-summary">{L.noReading}</p>
              )}

              <p className="fbt-fr-falsifier">
                <b>{L.falsifier}:</b> {view.falsifier}
              </p>
              <p className="fbt-fr-foot">{L.notAdvice} · {L.budget}</p>
            </div>
          )}

          {phase !== 'done' && phase !== 'error' && (
            <p className="fbt-fr-foot">{L.budget}</p>
          )}
        </div>
      )}
    </section>
  );
}
