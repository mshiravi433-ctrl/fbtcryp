import { useTranslation } from 'react-i18next';
import { timeAgo } from '../../lib/format';

/**
 * SMART MONEY — «۳ ساعت پیش», and a date the machine can read.
 * ---------------------------------------------------------------------------
 * Every age on this surface used to be `timeAgo(ts)` with no language, which
 * returns the app-wide COMPACT form: `3h`, `2d`, `now`. That string is right in
 * a price ticker and wrong on a Persian card — it is not a shorter Persian, it
 * is English. Ten call sites on the smart-money screens (alerts, the verified
 * wallet board, the engine status line, the receipt rows, the wallet page) all
 * did this, so a Persian reader was told `3h` next to a label that said
 * «آخرین اندازه‌گیری».
 *
 * Two things a bare text node also cannot do:
 *
 *   · `<time dateTime="2026-11-30T09:30:00Z">` gives assistive tech, search
 *     engines and the browser's own tooling the actual instant instead of the
 *     word «۳ ساعت پیش», which means something different every minute.
 *   · `title` shows the exact local date on hover, so "yesterday" can be
 *     checked without arithmetic.
 *
 * A missing timestamp renders «—». It must never render `NaNd`: `Number(null)`
 * is 0 and `Number(undefined)` is NaN, so an unread field used to look like a
 * measurement.
 */
export default function SmWhen({ at, className, prefix, suffix }) {
  const { i18n } = useTranslation();
  const lang = i18n?.language || 'en';
  const ms = typeof at === 'string' ? Date.parse(at) : Number(at);
  if (!Number.isFinite(ms) || ms <= 0) {
    return <span className={className} aria-hidden="true">—</span>;
  }
  const iso = new Date(ms).toISOString();
  let absolute = iso;
  try {
    absolute = new Date(ms).toLocaleString(lang);
  } catch { /* a locale the runtime rejects still gets the ISO form */ }
  return (
    <time className={className} dateTime={iso} title={absolute}>
      {prefix}{timeAgo(ms, lang)}{suffix}
    </time>
  );
}
