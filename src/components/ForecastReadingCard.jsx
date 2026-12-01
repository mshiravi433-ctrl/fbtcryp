/**
 * THE FORECAST READING — the one thing the projection was missing.
 * ---------------------------------------------------------------------------
 * `POST /api/forecast` has existed for a long time and returned a cone of
 * predicted candles. Nothing in the app ever called it: `postTokenForecast` was
 * exported from `lib/api.js` and imported by no screen, so a model that ran on
 * a worker, cost seconds of CPU per call and carried a documented provider
 * honesty rule ("baseline is NOT the model, say so") was reachable only by
 * someone typing a POST by hand.
 *
 * Then the server learned to READ its own cone (`server/ai/dataRead.js`):
 * bias, a confidence, and the price at which the reading is wrong. This card is
 * where that reading finally meets a person.
 *
 * ─── WHY IT IS A BUTTON AND NOT A PANEL THAT LOADS ──────────────────────────
 * A projection costs a real inference — an autoregressive model on CPU, seconds
 * per call, cached server-side per new bar. A coin page opens far more often
 * than anyone needs a projection, and on this deployment Active CPU is the
 * scarcest resource there is (4 h/month). So nothing happens until the user
 * asks, and then exactly one request is made, kept in sessionStorage for ten
 * minutes per coin and language.
 *
 * ─── WHAT IT REFUSES TO DO ──────────────────────────────────────────────────
 * · It never prints a number the server did not send. When the reading is
 *   absent (`reading: null` because the cone had no anchor price or too few
 *   steps) the card shows «—» and says the data was not enough.
 * · It never calls the baseline "the model". `provider: 'baseline'` renders a
 *   visibly different badge with its own sentence, because a drift-volatility
 *   extrapolation presented as a Kronos projection is a lie about evidence.
 * · It never calls the output a target. The falsifier and the "not a price
 *   target" line travel with every reading, in the reader's language.
 */
import { useCallback, useMemo, useState } from 'react';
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

export default function ForecastReadingCard({ coinId, symbol }) {
  const { i18n } = useTranslation();
  const lang = String(i18n?.language || 'fa').slice(0, 2);
  const L = COPY[lang] || COPY.en;

  const [phase, setPhase] = useState('idle'); // idle | loading | done | error
  const [result, setResult] = useState(null);

  const run = useCallback(async () => {
    if (!coinId || phase === 'loading') return;
    const cached = readCache(coinId, lang);
    if (cached) {
      setResult(cached);
      setPhase('done');
      return;
    }
    setPhase('loading');
    try {
      /* GET, not POST: the server already knows how to fetch this coin's OHLC,
         so the browser does not have to ship the candles it is drawing just to
         get a reading about them.
         `days=30` is measured, not guessed: on the live deployment this window
         returns 180 four-hour candles and a complete reading, while `days=90`
         failed to answer — a wider window is a heavier upstream read for a
         projection that is already the model's weakest claim. */
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 40_000);
      const res = await fetch(`${apiBase()}/forecast/${encodeURIComponent(coinId)}?days=30&lang=${lang}`, {
        signal: ctrl.signal,
        headers: { accept: 'application/json' }
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP_${res.status}`);
      const body = await res.json();
      if (!body?.ok) throw new Error(body?.error || 'FORECAST_NOT_OK');
      setResult(body);
      writeCache(coinId, lang, body);
      setPhase('done');
    } catch {
      setResult(null);
      setPhase('error');
    }
  }, [coinId, lang, phase]);

  /* Everything below is derived from the payload, never invented. A missing
     field renders «—», which is the product's dash for "this read did not
     happen". */
  const view = useMemo(() => {
    const reading = result?.reading || null;
    const provider = result?.provider || null;
    const conf = Number(reading?.confidence);
    return {
      reading,
      provider,
      isBaseline: provider === 'baseline',
      modelLabel: provider === 'baseline' ? L.baseline : (result?.model || L.kronos),
      bias: reading?.bias ? L.bias[reading.bias] : L.dash,
      confidence: Number.isFinite(conf) ? `${Math.round(conf * 100)}%` : L.dash,
      band: Number.isFinite(Number(reading?.bandPct)) ? `${Number(reading.bandPct).toFixed(2)}%` : L.dash,
      move: Number.isFinite(Number(reading?.netPct)) ? `${Number(reading.netPct) >= 0 ? '+' : ''}${Number(reading.netPct).toFixed(2)}%` : L.dash,
      falsifier: Array.isArray(reading?.falsifiers) && reading.falsifiers.length ? reading.falsifiers[0] : L.dash,
      summary: reading?.summary || null
    };
  }, [result, L]);

  return (
    <section className="card fbt-forecast-read" data-testid="forecast-reading" aria-live="polite">
      <header className="fbt-fr-head">
        <div>
          <h3 className="fbt-fr-title">{symbol ? `${L.title} · ${String(symbol).toUpperCase()}` : L.title}</h3>
          <p className="fbt-fr-sub">{L.sub}</p>
        </div>
        <button
          type="button"
          className="btn btn-ghost fbt-fr-run"
          onClick={run}
          disabled={phase === 'loading'}
          data-testid="forecast-read-run"
        >
          {phase === 'loading' ? L.running : phase === 'done' ? L.again : L.run}
        </button>
      </header>

      {phase === 'error' && (
        <p className="fbt-fr-error" role="alert">{L.failed}</p>
      )}

      {phase === 'done' && result && (
        <div className="fbt-fr-body">
          <div className="fbt-fr-chips">
            <span className={`fbt-fr-chip fbt-fr-bias-${view.reading?.bias || 'none'}`} data-testid="forecast-read-bias">
              {view.bias}
            </span>
            <span className="fbt-fr-chip" title={L.confidence}>{L.confidence}: {view.confidence}</span>
            <span className="fbt-fr-chip" title={L.band}>{L.band}: {view.band}</span>
            <span className="fbt-fr-chip" title={L.move}>{L.move}: {view.move}</span>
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
    </section>
  );
}
