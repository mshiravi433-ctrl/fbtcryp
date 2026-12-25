import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLabStore } from '../../store/useLabStore';
import { LAB_CHILDREN } from '../../lib/lab/navigation';
import { LabIcon } from './LabIcons';
import '../../styles/lab-upgrade.css';

export function SimulationNotice({ children }) {
  const { i18n } = useTranslation();
  const fa = (i18n.resolvedLanguage || i18n.language || '').startsWith('fa');
  return (
    <aside className="lab-upgrade-notice" data-testid="lab-simulation-notice">
      <LabIcon name="shield" width={18} height={18} />
      <span>
        {children ||
          (fa
            ? 'محیط آموزشی با اعتبار مجازی؛ قیمت‌ها و نتایج ممکن است شبیه‌سازی‌شده باشند. سود یا رتبه، پول واقعی و تضمین بازده نیست.'
            : 'Training with virtual credits. Prices and results may be simulated. Returns and ranks are not real money or a promise of performance.')}
      </span>
    </aside>
  );
}

export default function LabOverview({ onOpen }) {
  const { t, i18n } = useTranslation();
  const fa = (i18n.resolvedLanguage || i18n.language || '').startsWith('fa');
  const text = (en, persian) => (fa ? persian : en);
  const state = useLabStore();
  const [query, setQuery] = useState('');
  const settled = state.predictions.filter((p) => p.settled);
  const correct = settled.filter((p) => p.correct).length;
  const closed = state.paperTrades.filter((p) => p.closed);
  const open = state.paperTrades.filter((p) => !p.closed);
  const next = open.length
    ? {
        tab: 'practice',
        child: 'paper',
        title: text(
          'Review your open virtual position',
          'بررسی موقعیت مجازی باز'
        )
      }
    : !state.lessons.completed.length
      ? {
          tab: 'learn',
          child: 'lessons',
          title: text('Start with a short lesson', 'شروع با یک درس کوتاه')
        }
      : !closed.length
        ? {
            tab: 'learn',
            child: 'risk',
            title: text(
              'Plan risk before your first trade',
              'تمرین مدیریت ریسک پیش از معامله'
            )
          }
        : {
            tab: 'advanced',
            child: 'strategy',
            title: text(
              'Test a strategy and compare its costs',
              'آزمون استراتژی و مقایسهٔ هزینه‌ها'
            )
          };
  const needle = query.trim().toLocaleLowerCase();
  const catalog = Object.entries(LAB_CHILDREN).flatMap(([tab, children]) =>
    children.map((child) => ({
      tab,
      child,
      title: t(`lab2.cards.${child}.title`),
      sub: t(`lab2.cards.${child}.sub`)
    }))
  );
  const results = needle
    ? catalog.filter((c) =>
        `${c.child} ${c.title} ${c.sub}`.toLocaleLowerCase().includes(needle)
      )
    : [];
  return (
    <section
      className="lab-overview"
      data-testid="lab-overview"
      aria-label={text('Your learning dashboard', 'داشبورد یادگیری شما')}
    >
      <SimulationNotice />
      <div className="lab-overview-stats">
        <div>
          <strong>{state.lessons.completed.length}</strong>
          <span>{text('Lessons completed', 'درس تکمیل‌شده')}</span>
        </div>
        <div>
          <strong>{closed.length}</strong>
          <span>{text('Closed virtual trades', 'معاملهٔ مجازی بسته‌شده')}</span>
        </div>
        <div>
          <strong>
            {settled.length
              ? `${Math.round((correct / settled.length) * 100)}%`
              : '—'}
          </strong>
          <span>
            {text(
              'Settled prediction accuracy',
              'درستی پیش‌بینی‌های تسویه‌شده'
            )}
          </span>
        </div>
      </div>
      <div className="lab-overview-cash">
        <span>
          {text('Available virtual credits', 'اعتبار مجازی آزاد')}:{' '}
          {state.balance.toLocaleString()}
        </span>
        <span>
          {text('Reserved margin', 'مارجین رزروشده')}:{' '}
          {open
            .reduce((sum, t) => sum + (t.reservedMargin || 0), 0)
            .toLocaleString()}
        </span>
      </div>
      <button
        type="button"
        className="lab-overview-next"
        onClick={() => onOpen(next.tab, next.child)}
        data-testid="lab-next-step"
      >
        <span>
          <small>{text('Suggested next step', 'قدم بعدی پیشنهادی')}</small>
          <b>{next.title}</b>
        </span>
        <LabIcon name="next" width={18} height={18} />
      </button>
      <label className="lab-overview-search">
        <span>{text('Find a learning tool', 'پیدا کردن ابزار آموزشی')}</span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={text(
            'Search lessons, risk, strategy…',
            'جست‌وجوی درس، ریسک، استراتژی…'
          )}
        />
      </label>
      {needle && (
        <div className="lab-overview-results" aria-live="polite">
          {!results.length && (
            <p>
              {text(
                'No matching tool. Try another term.',
                'ابزاری پیدا نشد؛ عبارت دیگری امتحان کنید.'
              )}
            </p>
          )}
          {results.map((c) => (
            <button
              key={c.child}
              type="button"
              onClick={() => onOpen(c.tab, c.child)}
            >
              <b>{c.title}</b>
              <small>{c.sub}</small>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export function AllocationNotice({ total }) {
  const { i18n } = useTranslation();
  const fa = (i18n.resolvedLanguage || i18n.language || '').startsWith('fa');
  if (Math.abs(total - 100) < 0.00001) return null;
  const message =
    total > 100
      ? fa
        ? 'مجموع وزن‌ها بیش از ۱۰۰٪ است؛ ابتدا وزن‌ها را اصلاح یا نرمال کنید.'
        : 'Weights exceed 100%. Adjust or normalize the allocation before running.'
      : total <= 0
        ? fa
          ? 'دست‌کم یک وزن مثبت وارد کنید.'
          : 'Enter at least one positive allocation.'
        : fa
          ? `${(100 - total).toFixed(1)}٪ تخصیص‌نیافته به‌صورت وجه نقد بدون سود نگه داشته می‌شود.`
          : `${(100 - total).toFixed(1)}% unallocated weight stays in cash with no return.`;
  return (
    <div className="lab-upgrade-notice" role="status">
      {message}
    </div>
  );
}
