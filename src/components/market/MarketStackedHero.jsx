import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useStill } from '../AnimatedIcon';

const STACK_CARDS = [
  {
    id: 'loan',
    to: '/loan',
    image: '/images/market-stack/loan.jpg',
    accent: '#f59e0b',
    copy: {
      fa: { tag: 'اعتبار آنی', title: 'وام کریپتویی', sub: 'وثیقه‌گذاری هوشمند با نرخ شفاف', cta: 'مشاهده وام‌ها' },
      ar: { tag: 'ائتمان فوري', title: 'قروض الكريبتو', sub: 'ضمان ذكي بشروط شفافة', cta: 'استكشف القروض' },
      en: { tag: 'Instant Credit', title: 'Crypto loans', sub: 'Smart collateral, transparent rates', cta: 'Explore loans' }
    }
  },
  {
    id: 'farm',
    to: '/farm',
    image: '/images/market-stack/farm.jpg',
    accent: '#10b981',
    copy: {
      fa: { tag: 'سود پایدار', title: 'فارم و استخرها', sub: 'بازدهی آن‌چین با مدیریت ریسک', cta: 'مشاهده فرصت‌ها' },
      ar: { tag: 'عائد مستقر', title: 'الفارم والمجمعات', sub: 'عوائد على السلسلة بإدارة ذكية', cta: 'اكتشف الفرص' },
      en: { tag: 'Live yield', title: 'Yield farming', sub: 'On-chain returns with curated risk', cta: 'Explore opportunities' }
    }
  },
  {
    id: 'whales',
    to: '/smart-money',
    image: '/images/market-stack/whales.jpg',
    accent: '#38bdf8',
    copy: {
      fa: { tag: 'پول هوشمند', title: 'ردیابی نهنگ‌ها', sub: 'جریان زنده ورود و خروج سرمایه بزرگ', cta: 'دیدن جریان‌ها' },
      ar: { tag: 'الأموال الذكية', title: 'تتبع الحيتان', sub: 'تدفقات السيولة الكبرى لحظياً', cta: 'شاهد التدفقات' },
      en: { tag: 'Smart money', title: 'Whale radar', sub: 'Live institutional inflows & moves', cta: 'View flows' }
    }
  },
  {
    id: 'global',
    to: '/global',
    image: '/images/market-stack/global.jpg',
    accent: '#fb923c',
    copy: {
      fa: { tag: 'نقشه کلان', title: 'هوش جهانی', sub: 'نبض بازارهای بین‌المللی در یک نگاه', cta: 'کاوش بازارهای جهان' },
      ar: { tag: 'نظرة شاملة', title: 'الذكاء العالمي', sub: 'نبض الأسواق العالمية في شاشة واحدة', cta: 'استكشف الأسواق' },
      en: { tag: 'Macro view', title: 'Global intelligence', sub: 'World markets pulse in one console', cta: 'Explore global markets' }
    }
  },
  {
    id: 'ai',
    to: '/intent',
    image: '/images/market-stack/ai.jpg',
    accent: '#c084fc',
    copy: {
      fa: { tag: 'دستیار هوشمند', title: 'هوش مصنوعی FBT', sub: 'تحلیل، تصمیم‌گیری و اجرای مستقیم', cta: 'آشنایی با دستیار' },
      ar: { tag: 'مساعد ذكي', title: 'ذكاء FBT الاصطناعي', sub: 'حلّل، قرّر ونفّذ مباشرة', cta: 'اكتشف المساعد' },
      en: { tag: 'AI copilot', title: 'FBT intelligence', sub: 'Analyze, decide & execute directly', cta: 'Meet your copilot' }
    }
  }
];

function MarketStackedHero() {
  const { i18n } = useTranslation();
  const navigate = useNavigate();
  const still = useStill();
  const [index, setIndex] = useState(0);
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [paused, setPaused] = useState(false);
  const startXRef = useRef(0);
  const movedRef = useRef(false);

  const lang = String(i18n.resolvedLanguage || i18n.language || 'fa').split('-')[0];
  const locale = lang === 'fa' || lang === 'ar' ? lang : 'en';
  const rtl = locale === 'fa' || locale === 'ar';
  const total = STACK_CARDS.length;
  const next = useCallback(() => setIndex((i) => (i + 1) % total), [total]);
  const prev = useCallback(() => setIndex((i) => (i - 1 + total) % total), [total]);

  useEffect(() => {
    if (still || paused || dragging || total < 2) return undefined;
    const id = window.setInterval(() => {
      if (!document.hidden) setIndex((i) => (i + 1) % total);
    }, 5800);
    return () => window.clearInterval(id);
  }, [dragging, paused, still, total]);

  const onPointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    startXRef.current = e.clientX;
    movedRef.current = false;
    setDragging(true);
    setDragX(0);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e) => {
    if (!dragging) return;
    const dx = e.clientX - startXRef.current;
    if (Math.abs(dx) > 6) movedRef.current = true;
    setDragX(dx);
  };

  const onPointerEnd = () => {
    if (!dragging) return;
    setDragging(false);
    const advances = rtl ? dragX > 42 : dragX < -42;
    const goesBack = rtl ? dragX < -42 : dragX > 42;
    if (advances) next();
    else if (goesBack) prev();
    setDragX(0);
  };

  const resumeIfLeaving = (event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false);
  };

  // A restrained side-peek hints at the deck without competing with the active photo.
  const peekDir = rtl ? -1 : 1;
  const visibleLayers = [2, 1, 0].map((offset) => ({
    card: STACK_CARDS[(index + offset) % total],
    offset
  }));
  const number = String(index + 1).padStart(2, '0');
  const count = String(total).padStart(2, '0');

  return (
    <section
      className="mx-stack-hero"
      aria-label={locale === 'fa' ? 'ویژه‌های بازار' : locale === 'ar' ? 'مختارات السوق' : 'Featured market products'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={resumeIfLeaving}
    >
      <div
        className={`mx-stack-deck${dragging ? ' is-dragging' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        role="group"
        aria-roledescription={locale === 'fa' ? 'اسلاید' : 'slide'}
        aria-label={`${number} / ${count}`}
      >
        {visibleLayers.map(({ card, offset }) => {
          const text = card.copy[locale] || card.copy.en;
          const isFront = offset === 0;
          const style = isFront
            ? {
                '--stack-accent': card.accent,
                transform: `translate3d(${dragX}px, 0, 0) rotate(${dragX * 0.018}deg)`,
                zIndex: 3
              }
            : {
                '--stack-accent': card.accent,
                transform: `translate3d(${peekDir * offset * 9}px, ${offset * 6}px, 0) scale(${1 - offset * 0.035})`,
                opacity: offset === 1 ? 0.78 : 0.48,
                zIndex: 3 - offset
              };

          return (
            <div
              key={card.id}
              className={`mx-stack-card${isFront ? ' is-front' : ''}`}
              style={style}
              role={isFront ? 'button' : undefined}
              tabIndex={isFront ? 0 : -1}
              aria-hidden={!isFront}
              aria-label={isFront ? `${text.title}. ${text.sub}` : undefined}
              onClick={() => {
                if (isFront && !movedRef.current) navigate(card.to);
              }}
              onKeyDown={(e) => {
                if (isFront && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  navigate(card.to);
                }
              }}
            >
              <img
                className="mx-stack-img"
                src={card.image}
                alt=""
                loading={isFront ? 'eager' : 'lazy'}
                decoding="async"
                draggable="false"
              />
              <span className="mx-stack-scrim" aria-hidden="true" />
              <span className="mx-stack-grain" aria-hidden="true" />
              {isFront && <span className="mx-stack-sheen" aria-hidden="true" />}

              <div className="mx-stack-content">
                <span className="mx-stack-tag"><i aria-hidden="true" />{text.tag}</span>
                <span className="mx-stack-copy">
                  <span className="mx-stack-kicker">{locale === 'fa' ? 'نگاهی تازه به بازار' : locale === 'ar' ? 'نظرة جديدة إلى السوق' : 'A clearer view of crypto'}</span>
                  <h2 className="mx-stack-title">{text.title}</h2>
                  <p className="mx-stack-sub">{text.sub}</p>
                </span>
                <span className="mx-stack-cta">
                  <span>{text.cta}</span>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </span>
              </div>
              <span className="mx-stack-index" aria-hidden="true">{number}<i />{count}</span>
            </div>
          );
        })}
      </div>

      <div className="mx-stack-controls" aria-label={locale === 'fa' ? 'کنترل اسلایدها' : 'Slide controls'}>
        <button type="button" className="mx-stack-arrow" aria-label={locale === 'fa' ? 'اسلاید قبلی' : 'Previous slide'} onClick={prev}>
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
        </button>
        <div className="mx-stack-pagination" role="group" aria-label={locale === 'fa' ? 'انتخاب اسلاید' : 'Choose a slide'}>
          {STACK_CARDS.map((card, i) => (
            <button
              key={card.id}
              type="button"
              className={`mx-stack-dot${i === index ? ' is-active' : ''}`}
              style={{ '--stack-accent': card.accent }}
              aria-label={`${locale === 'fa' ? 'اسلاید' : 'Slide'} ${String(i + 1).padStart(2, '0')}: ${card.copy[locale]?.title || card.copy.en.title}`}
              aria-current={i === index ? 'true' : undefined}
              onClick={() => setIndex(i)}
            />
          ))}
        </div>
        <button type="button" className="mx-stack-arrow" aria-label={locale === 'fa' ? 'اسلاید بعدی' : 'Next slide'} onClick={next}>
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
        </button>
        <span className="mx-stack-count" aria-live="polite"><b>{number}</b><i>/</i>{count}</span>
      </div>
    </section>
  );
}

export default memo(MarketStackedHero);
