import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { evaluateForecastHoldout } from '../lib/kronosLocal/forecastResearch.js';
import { fmtPrice } from '../lib/format';
import '../styles/kronos-research.css';

/** Shared coin/futures research view. This never submits an order or trains weights. */
export default function KronosResearchPanel({ research, predict }) {
  const { i18n } = useTranslation();
  const fa = i18n?.language?.startsWith('fa');
  const copy = (en, persian) => (fa ? persian : en);
  const [evaluation, setEvaluation] = useState(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const job = useRef(null);
  useEffect(() => () => job.current?.abort(), [research]);
  if (!research) return null;
  const { input, candles, bands } = research;
  const last = candles.at(-1);
  const interval = input.intervalMs / 60000;
  const cadence =
    interval < 60
      ? `${interval}m`
      : interval < 1440
        ? `${interval / 60}h`
        : `${interval / 1440}d`;
  const date = (t) =>
    new Date(t).toLocaleString(fa ? 'fa-IR' : 'en-GB', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  const values = [
    input.anchor.c,
    ...bands.flatMap((b) => [b.lower, b.upper]),
    ...candles.map((c) => c.c)
  ];
  const lo = Math.min(...values),
    span = Math.max(...values) - lo || Math.max(lo * 0.01, 1e-8);
  const x = (i) => 8 + (i / candles.length) * 304;
  const y = (p) => 84 - ((p - lo) / span) * 72;
  const path = (points) =>
    points.map(([px, py]) => `${px.toFixed(2)},${py.toFixed(2)}`).join(' ');
  const center = [
    [x(0), y(input.anchor.c)],
    ...candles.map((c, i) => [x(i + 1), y(c.c)])
  ];
  const area = [
    ...bands.map((b, i) => [x(i + 1), y(b.upper)]),
    ...[...bands].reverse().map((b, i) => [x(bands.length - i), y(b.lower)])
  ];

  const evaluate = async () => {
    const controller = new AbortController();
    job.current?.abort();
    job.current = controller;
    setBusy(true);
    setFailed(false);
    setEvaluation(null);
    try {
      const result = await evaluateForecastHoldout(input.candles, predict, {
        horizon: 8,
        signal: controller.signal
      });
      if (!controller.signal.aborted) setEvaluation(result);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (job.current === controller) {
        job.current = null;
        setBusy(false);
      }
    }
  };
  return (
    <section
      className="kronos-research"
      data-testid="kronos-research"
      dir={fa ? 'rtl' : 'ltr'}
    >
      <div className="kronos-research-meta">
        <b>
          {copy('Closed-candle scenario', 'سناریوی مبتنی بر کندل بسته‌شده')}
        </b>
        <span dir="ltr">
          {input.candles.length} bars · {cadence} · seed 42
        </span>
      </div>
      <div className="kronos-research-time">
        {copy('Anchor', 'مبدأ')}: {date(input.anchor.t)} ·{' '}
        {fmtPrice(input.anchor.c)}
        <br />
        {copy('Scenario end', 'پایان سناریو')}: {date(last.t)}
      </div>
      <svg
        viewBox="0 0 320 96"
        className="kronos-research-path"
        role="img"
        aria-label={copy(
          'Projected closes and historical-move envelope; not a confidence interval',
          'مسیر قیمت پایانی و پوشش نوسان تاریخی؛ نه فاصلهٔ اطمینان'
        )}
      >
        {bands.length > 0 && (
          <polygon points={path(area)} fill="currentColor" opacity="0.12" />
        )}
        <polyline
          points={path(center)}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        />
        <circle cx={x(0)} cy={y(input.anchor.c)} r="3" fill="currentColor" />
      </svg>
      <p>
        {copy(
          'Shading scales recent historical moves by horizon. It is not a calibrated confidence interval or a price guarantee.',
          'سایه با نوسان تاریخی و طول افق تغییر می‌کند؛ فاصلهٔ اطمینان آماری یا تضمین قیمت نیست.'
        )}
      </p>
      {input.stale && (
        <p className="kronos-research-warning" role="status">
          {copy(
            'History is stale: this is not a current-market forecast.',
            'تاریخچه قدیمی است؛ این پیش‌بینی وضعیت فعلی بازار نیست.'
          )}
        </p>
      )}
      {input.removedOpen > 0 && (
        <p>
          {copy(
            'Unclosed/future candles excluded:',
            'کندل‌های بسته‌نشده/آینده حذف شدند:'
          )}{' '}
          {input.removedOpen}
        </p>
      )}
      {input.gaps > 0 && (
        <p>
          {copy(
            'Only the contiguous history after the last gap was used.',
            'فقط تاریخچهٔ پیوستهٔ بعد از آخرین شکاف استفاده شد.'
          )}
        </p>
      )}
      {input.missingVolume > 0 && (
        <p className="kronos-research-warning">
          {copy(
            'Volume is unavailable for some bars; zero is used only as the model input placeholder.',
            'حجم بعضی کندل‌ها موجود نیست؛ صفر فقط برای ورودی مدل جایگزین می‌شود.'
          )}
        </p>
      )}
      <details>
        <summary>
          {copy(
            'Check against held-out history',
            'سنجش روی تاریخچهٔ کنارگذاشته‌شده'
          )}
        </summary>
        <p>
          {copy(
            'One fixed 8-bar holdout versus a last-close baseline. This runs the local model once more, without tuning on the answers. One window cannot establish live accuracy.',
            'یک پنجرهٔ ثابت ۸ کندلی در برابر مبنای ثابت‌ماندن آخرین قیمت؛ یک اجرای اضافهٔ مدل محلی، بدون تنظیم با جواب‌ها. یک پنجره دقت زنده را اثبات نمی‌کند.'
          )}
        </p>
        <button
          type="button"
          disabled={busy || input.candles.length < 48}
          onClick={evaluate}
          data-testid="kronos-evaluate"
        >
          {busy
            ? copy('Evaluating…', 'در حال سنجش…')
            : copy('Run local holdout check', 'اجرای سنجش محلی')}
        </button>
        {busy && (
          <button type="button" onClick={() => job.current?.abort()}>
            {copy('Cancel', 'لغو')}
          </button>
        )}
        <div aria-live="polite">
          {failed && (
            <p>
              {copy(
                'Evaluation unavailable. No accuracy score was produced.',
                'سنجش انجام نشد؛ هیچ امتیاز دقتی تولید نشده است.'
              )}
            </p>
          )}
          {evaluation && (
            <div data-testid="kronos-evaluation">
              <p dir="ltr">
                MAE: {fmtPrice(evaluation.mae)} · baseline:{' '}
                {fmtPrice(evaluation.baselineMae)} · MAPE:{' '}
                {evaluation.mapePct.toFixed(2)}%
              </p>
              <p>
                {evaluation.skill == null
                  ? copy(
                      'Skill undefined: the baseline error is zero.',
                      'مهارت تعریف‌نشده: خطای مبنا صفر است.'
                    )
                  : evaluation.skill > 0
                    ? copy(
                        'Lower error than baseline in this window only.',
                        'خطا فقط در این پنجره از مبنا کمتر بود.'
                      )
                    : copy(
                        'No improvement over baseline in this window.',
                        'در این پنجره بهتر از مبنا نبود.'
                      )}
              </p>
              <p>
                {date(evaluation.testStart)} — {date(evaluation.testEnd)} ·{' '}
                {evaluation.samples}{' '}
                {copy('test bars, one window', 'کندل آزمون، یک پنجره')}
              </p>
            </div>
          )}
        </div>
      </details>
    </section>
  );
}
