import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useFbtRadioStore } from '../store/useFbtRadioStore';
import { autoplayOnce, play, pause, seek } from '../lib/fbtRadioEngine';
import '../styles/fbt-radio.css';

const CHAPTERS = [
  { t: 9, label: 'معرفی رادیو FBT' },
  { t: 637.08, label: 'کریپتو چیست؟' },
  { t: 690.56, label: 'بیت‌کوین، پادشاه بازار' },
  { t: 740.36, label: 'اتریوم و آلت‌کوین‌ها' },
  { t: 1120.42, label: 'مصاحبه ویژه' },
  { t: 1223.98, label: 'رادار نهنگ‌ها' },
  { t: 2080.05, label: 'اخبار داغ کریپتو' },
  { t: 2132.05, label: 'آینده کریپتو' },
  { t: 2470.53, label: 'استیبل‌کوین و دیفای' },
  { t: 2528.17, label: 'ان‌اف‌تی و متاورس' },
  { t: 2584.85, label: 'آموزش ترید' },
  { t: 2640.17, label: 'امنیت کیف پول' }
];

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const faNum = (value) =>
  String(value).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);

/** 3725 → «۱:۰۲:۰۵» — hours only when there is one. */
export function faClock(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = (n) => faNum(String(n).padStart(2, '0'));
  return h > 0 ? `${faNum(h)}:${pad(m)}:${pad(r)}` : `${faNum(m)}:${pad(r)}`;
}

/** Compact control surface only. Playback remains in the shared engine and
 * survives route changes; this component never owns another audio element. */
export default function FbtRadioBox() {
  const { i18n } = useTranslation();
  const isFa = String(i18n.language || 'fa').toLowerCase().startsWith('fa');
  const playing = useFbtRadioStore(s => s.playing);
  const blocked = useFbtRadioStore(s => s.blocked);
  const started = useFbtRadioStore(s => s.started);
  const error = useFbtRadioStore(s => s.error);
  const time = useFbtRadioStore(s => s.time);
  const duration = useFbtRadioStore(s => s.duration);
  useEffect(() => {
    if (!isFa) return undefined;
    let cancel = () => {};
    const timer = window.setTimeout(() => { cancel = autoplayOnce() || (() => {}); }, 240);
    return () => { window.clearTimeout(timer); cancel(); };
  }, [isFa]);
  if (!isFa) return null;
  const total = Number.isFinite(duration) && duration > 0 ? duration : 7200;
  const elapsed = Math.max(0, Math.min(total, Number(time) || 0));
  const chapter = [...CHAPTERS].reverse().find(item => elapsed >= item.t);
  const status = error ? 'پخش در دسترس نیست؛ دوباره تلاش کنید.'
    : playing ? chapter?.label || 'در حال پخش…'
      : blocked && !started ? 'برای شروع، پخش را لمس کنید' : started ? 'پخش متوقف است' : 'برنامهٔ دو ساعتهٔ کریپتو';
  return (
    <section className={`fbr fbr--compact${playing ? ' is-live' : ''}`} dir="rtl" aria-label="رادیو اف‌بی‌تی">
      <div className="fbr-compact-row">
        <img className="fbr-compact-cover" src="/radio/fbt-radio-cover.jpg" alt="" loading="lazy" width="42" height="42" />
        <div className="fbr-compact-copy"><span className="fbr-compact-brand">FBT RADIO</span><h2>رادیو اف‌بی‌تی</h2><p role="status">{status}</p></div>
        <button type="button" className="fbr-compact-play" onClick={() => playing ? pause() : play()}
          aria-label={playing ? 'توقف پخش' : 'پخش رادیو'} aria-pressed={playing}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
            {playing ? <><rect x="6" y="5" width="4" height="14" rx="1.4" /><rect x="14" y="5" width="4" height="14" rx="1.4" /></> : <path d="m9 5 10 7-10 7z" />}
          </svg>
        </button>
      </div>
      <div className="fbr-compact-progress" dir="ltr"><span>{faClock(elapsed)}</span>
        <input type="range" aria-label="زمان پخش" min="0" max={total} step="1" value={elapsed}
          aria-valuetext={faClock(elapsed)} onChange={event => seek(Number(event.target.value))} />
        <span>{faClock(total)}</span>
      </div>
      <p className="fbr-compact-note">برنامهٔ آموزشی است؛ توصیهٔ مالی نیست.</p>
    </section>
  );
}
