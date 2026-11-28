import { memo, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

const SLIDES = {
  fa: [
    { id: 'swap', route: '/swap', label: 'سواپ چندشبکه‌ای', title: 'سواپ سریع، ساده و مستقیم', subtitle: 'دارایی‌هایت را با مسیریابی هوشمند و از کیف‌پول خودت مبادله کن.', action: 'شروع سواپ', caption: 'مسیریابی هوشمند' },
    { id: 'whales', route: '/smart-money', label: 'رادار نهنگ‌ها', title: 'ردپای پول هوشمند را دنبال کن', subtitle: 'جریان کیف‌پول‌های بزرگ و حرکت سرمایه روی زنجیره را ببین.', action: 'مشاهدهٔ نهنگ‌ها', caption: 'جریان روی زنجیره' },
    { id: 'lending', route: '/loan', label: 'وام و اعتبار', title: 'دارایی‌ات را به کار بگیر', subtitle: 'بازارهای وام‌دهی و گزینه‌های تأمین وام را در یک جا بررسی کن.', action: 'ورود به وام', caption: 'بازارهای وام‌دهی' },
    { id: 'farm', route: '/farm', label: 'فارم و کسب بازده', title: 'فرصت‌های فارم را کاوش کن', subtitle: 'استخرها و فرصت‌های کشت سود را با کنترل کامل کیف‌پولت ببین.', action: 'مشاهدهٔ فارم', caption: 'استخرهای بازده' }
  ],
  en: [
    { id: 'swap', route: '/swap', label: 'MULTI-CHAIN SWAP', title: 'Swap fast, simply, directly.', subtitle: 'Exchange assets through smart routing, straight from your wallet.', action: 'Start swapping', caption: 'SMART ROUTING' },
    { id: 'whales', route: '/smart-money', label: 'WHALE RADAR', title: 'Follow smart-money moves.', subtitle: 'Explore large-wallet flows and on-chain capital movements.', action: 'Track whale flows', caption: 'ON-CHAIN FLOW' },
    { id: 'lending', route: '/loan', label: 'LENDING & CREDIT', title: 'Put your assets to work.', subtitle: 'Explore lending markets and supply or borrow options in one place.', action: 'Explore lending', caption: 'LENDING MARKETS' },
    { id: 'farm', route: '/farm', label: 'FARM & EARN', title: 'Explore farming opportunities.', subtitle: 'Discover pools and yield opportunities while staying in control of your wallet.', action: 'Explore farms', caption: 'YIELD POOLS' }
  ],
  ar: [
    { id: 'swap', route: '/swap', label: 'مبادلة متعددة الشبكات', title: 'مبادلة سريعة وبسيطة ومباشرة', subtitle: 'بدّل الأصول عبر توجيه ذكي ومن محفظتك مباشرة.', action: 'ابدأ المبادلة', caption: 'توجيه ذكي' },
    { id: 'whales', route: '/smart-money', label: 'رادار الحيتان', title: 'تابع تحركات الأموال الذكية', subtitle: 'استكشف تدفقات المحافظ الكبيرة وحركة رأس المال على السلسلة.', action: 'راقب تدفقات الحيتان', caption: 'تدفقات على السلسلة' },
    { id: 'lending', route: '/loan', label: 'الإقراض والائتمان', title: 'اجعل أصولك تعمل', subtitle: 'استكشف أسواق الإقراض وخيارات التوريد والاقتراض في مكان واحد.', action: 'استكشف الإقراض', caption: 'أسواق الإقراض' },
    { id: 'farm', route: '/farm', label: 'الزراعة والعوائد', title: 'اكتشف فرص الزراعة', subtitle: 'تعرّف على المجمعات وفرص العائد مع الاحتفاظ بالتحكم في محفظتك.', action: 'استكشف المزارع', caption: 'مجمعات العائد' }
  ]
};

function FeatureGlyph({ type }) {
  return (
    <svg viewBox="0 0 48 48" fill="none" focusable="false">
      {type === 'swap' && <path d="M9 16h25l-6-6m11 22H14l6 6" />}
      {type === 'whales' && <><path d="M8 27c2-8 10-13 19-11 5 1 9 5 10 10l4 4-7 1c-3 4-8 6-14 5-7-1-12-4-12-9z" /><path d="M15 23h.1M8 27l-4-3m4 7-4 2m20-8c2 1 4 1 6 0" /></>}
      {type === 'lending' && <><path d="M8 36h32M12 32V20m8 12V14m8 18V24m8 8V11" /><path d="m10 16 10-7 8 4 10-8m-7 0h7v7" /></>}
      {type === 'farm' && <><path d="M24 39V18m0 11c-9 0-14-5-14-13 9 0 14 4 14 13zm0-7c0-9 5-14 14-14 0 9-5 14-14 14zM14 39h20" /></>}
    </svg>
  );
}

function MarketStackedHero() {
  const { i18n } = useTranslation();
  const locale = String(i18n.resolvedLanguage || i18n.language || 'fa').split('-')[0];
  const lang = SLIDES[locale] ? locale : 'en';
  const slides = SLIDES[lang];
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const slide = slides[active];

  useEffect(() => {
    if (paused || (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return undefined;
    const timer = window.setInterval(() => setActive((index) => (index + 1) % slides.length), 6500);
    return () => window.clearInterval(timer);
  }, [paused, slides.length]);

  const label = lang === 'fa' ? 'خدمات بازار' : lang === 'ar' ? 'خدمات السوق' : 'Market features';

  return (
    <section
      className="mx-market-feature-carousel"
      aria-label={label}
      data-testid="market-feature-carousel"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false); }}
    >
      <Link className="mx-market-service-slide" to={slide.route} aria-label={`${slide.title}. ${slide.action}`} data-slide={slide.id}>
        <span className="mx-market-service-copy" key={slide.id}>
          <span className="mx-market-service-label"><i aria-hidden="true" />{slide.label}</span>
          <span className="mx-market-service-title">{slide.title}</span>
          <span className="mx-market-service-subtitle">{slide.subtitle}</span>
          <span className="mx-market-service-action">
            {slide.action}
            <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M4 10h11M10 5l5 5-5 5" /></svg>
          </span>
        </span>
        <span className={`mx-service-art mx-service-art--${slide.id}`} aria-hidden="true">
          <span className="mx-service-art-orbit" />
          <span className="mx-service-art-mark"><FeatureGlyph type={slide.id} /></span>
          <span className="mx-service-art-line" />
          <span className="mx-service-art-caption">{slide.caption}</span>
        </span>
      </Link>
    </section>
  );
}

export default memo(MarketStackedHero);
