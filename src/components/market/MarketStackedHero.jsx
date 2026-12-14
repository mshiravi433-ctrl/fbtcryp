import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { fmtCompact, fmtPct } from '../../lib/format.js';
import MarketBannerArtwork, { BannerArrow } from './MarketBannerArtwork';
import { bannerCopy, useBannerMotion } from './useBannerMotion';

const AUTO_ADVANCE_MS = 5600;

/**
 * 5 Flagship Suites — Coinbase Wallet-inspired glassmorphic hero banner
 * with 5 icon-equipped filling progress mini-boxes and bespoke animated SVG art.
 */
const SUITES = [
  {
    id: 'ai',
    to: '/intent',
    accent: '#b18cfe',
    accent2: '#22e5f8',
    glow: 'rgba(177, 140, 254, 0.28)',
    copy: {
      fa: {
        badge: 'ترمینال هوش مصنوعی',
        kicker: 'AI INTENT ENGINE',
        title: 'معامله و تحلیل با فرمان صوتی و متنی',
        sub: 'مسیرهای بهینه سواپ، تحلیل آن‌چین و مدیریت ریسک خودکار با یک دستور',
        cta: 'ورود به هوش مصنوعی',
        shortTitle: 'هوش مصنوعی'
      },
      ar: {
        badge: 'محرك الذكاء الاصطناعي',
        kicker: 'AI INTENT ENGINE',
        title: 'التداول والتحليل بالأوامر الصوتية والنصية',
        sub: 'أفضل مسارات المبادلة والتحليل الفوري وإدارة المخاطر بأمر واحد',
        cta: 'فتح الذكاء الاصطناعي',
        shortTitle: 'الذكاء الاصطناعي'
      },
      en: {
        badge: 'AI Intent Terminal',
        kicker: 'AI INTENT ENGINE',
        title: 'Trade & Analyze by Natural Intent',
        sub: 'Optimal multi-chain routing, live on-chain alpha & automated risk checks',
        cta: 'Launch AI Terminal',
        shortTitle: 'AI Intent'
      }
    }
  },
  {
    id: 'whales',
    to: '/smart-money',
    accent: '#22e5f8',
    accent2: '#19ec9f',
    glow: 'rgba(34, 229, 248, 0.26)',
    copy: {
      fa: {
        badge: 'رادار پول هوشمند',
        kicker: 'WHALE FLOW RADAR',
        title: 'ردیابی لحظه‌ای نهنگ‌ها و کیف‌پول‌های برنده',
        sub: 'ورود و خروج سرمایه هوشمند در سولانا، اتریوم، بیس و آربیتروم',
        cta: 'مشاهده رادار نهنگ‌ها',
        shortTitle: 'رادار نهنگ‌ها'
      },
      ar: {
        badge: 'رادار الأموال الذكية',
        kicker: 'WHALE FLOW RADAR',
        title: 'تتبع لحظي للحيتان والمحافظ الرابحة',
        sub: 'تدفقات السيولة الذكية عبر سولانا وإيثريوم وبيس وأربيتروم',
        cta: 'فتح رادار الحيتان',
        shortTitle: 'رادار الحيتان'
      },
      en: {
        badge: 'Smart Money Radar',
        kicker: 'WHALE FLOW RADAR',
        title: 'Real-Time Whale & Smart Wallet Flows',
        sub: 'Track institutional accumulation across Solana, Ethereum, Base & Arbitrum',
        cta: 'Open Whale Radar',
        shortTitle: 'Whale Radar'
      }
    }
  },
  {
    id: 'farm',
    to: '/farm',
    accent: '#19ec9f',
    accent2: '#22e5f8',
    glow: 'rgba(25, 236, 159, 0.25)',
    copy: {
      fa: {
        badge: 'موتور سود و فارمینگ',
        kicker: 'DEFI YIELD ENGINE',
        title: 'کسب سود مرکب روی استخرهای معتبر دیفای',
        sub: 'مقایسه زنده APY در Kamino، Aave، Morpho و استخرهای نقدینگی برتر',
        cta: 'مشاهده استخرهای سود',
        shortTitle: 'فارمینگ و سود'
      },
      ar: {
        badge: 'محرك العوائد والزراعة',
        kicker: 'DEFI YIELD ENGINE',
        title: 'عوائد مركبة عبر مجمعات التمويل اللامركزي',
        sub: 'مقارنة حية للعوائد عبر Kamino وAave وMorpho وأفضل المجمعات',
        cta: 'استكشاف العوائد',
        shortTitle: 'زراعة العوائد'
      },
      en: {
        badge: 'DeFi Yield Engine',
        kicker: 'DEFI YIELD ENGINE',
        title: 'Compound Yield Across Verified Pools',
        sub: 'Live APY aggregation across Kamino, Aave, Morpho & deep liquidity vaults',
        cta: 'Explore Yield Pools',
        shortTitle: 'Yield Farm'
      }
    }
  },
  {
    id: 'loan',
    to: '/loan',
    accent: '#f5b651',
    accent2: '#b18cfe',
    glow: 'rgba(245, 182, 81, 0.25)',
    copy: {
      fa: {
        badge: 'اعتبار و وام دیفای',
        kicker: 'INSTANT DEFI CREDIT',
        title: 'دریافت نقدینگی فوری بدون فروش دارایی‌ها',
        sub: 'وثیقه‌گذاری هوشمند با پایش لحظه‌ای ضریب سلامت و نرخ بهره بهینه',
        cta: 'مدیریت وام و وثیقه',
        shortTitle: 'وام فوری'
      },
      ar: {
        badge: 'الائتمان والقروض الفورية',
        kicker: 'INSTANT DEFI CREDIT',
        title: 'سيولة فورية دون بيع أصولك الرقمية',
        sub: 'ضمانات ذكية مع مراقبة فورية لمعامل الصحة وأفضل أسعار الفائدة',
        cta: 'إدارة القروض',
        shortTitle: 'قروض فورية'
      },
      en: {
        badge: 'Instant DeFi Credit',
        kicker: 'INSTANT DEFI CREDIT',
        title: 'Unlock Liquidity Without Selling Assets',
        sub: 'Non-custodial borrowing with live health factor telemetry & optimal rates',
        cta: 'Open Credit Desk',
        shortTitle: 'DeFi Loan'
      }
    }
  },
  {
    id: 'global',
    to: '/global',
    accent: '#38bdf8',
    accent2: '#b18cfe',
    glow: 'rgba(56, 189, 248, 0.26)',
    copy: {
      fa: {
        badge: 'نبض اقتصاد جهانی',
        kicker: 'GLOBAL MACRO PULSE',
        title: 'رصد هم‌زمان بازارهای جهانی، طلا، نفت و فارکس',
        sub: 'ساعت زنده بورس‌های جهان، شاخص دلار و همبستگی کلان با رمزارزها',
        cta: 'ورود به کنسول جهانی',
        shortTitle: 'اقتصاد جهانی'
      },
      ar: {
        badge: 'نبض الاقتصاد العالمي',
        kicker: 'GLOBAL MACRO PULSE',
        title: 'رصد متزامن للأسواق العالمية والذهب والعملات',
        sub: 'ساعات البورصات العالمية ومؤشر الدولار والارتباط الكلي بالعملات الرقمية',
        cta: 'فتح المنصة العالمية',
        shortTitle: 'الاقتصاد العالمي'
      },
      en: {
        badge: 'Global Macro Pulse',
        kicker: 'GLOBAL MACRO PULSE',
        title: 'World Indices, Gold, FX & Crypto Macro',
        sub: 'Live international trading desks, DXY correlation & cross-asset flows',
        cta: 'Open World Console',
        shortTitle: 'Global Macro'
      }
    }
  }
];

function SuiteGlyph({ id }) {
  const common = {
    width: 15,
    height: 15,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true
  };
  switch (id) {
    case 'ai':
      return (
        <svg {...common}>
          <path d="M12 2.5 14.4 8l5.6 2.4-5.6 2.4L12 18.5 9.6 12.8 4 10.4 9.6 8 12 2.5Z" />
          <path d="M19 16.5 20 19l2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1 1-2.5Z" />
        </svg>
      );
    case 'whales':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <circle cx="12" cy="12" r="4" strokeOpacity="0.65" />
          <path d="M12 12 18 6" />
          <circle cx="16.5" cy="7.5" r="1.7" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'farm':
      return (
        <svg {...common}>
          <path d="M4 18.5 9.5 13l3.8 3.5L20 7.5" />
          <path d="M15.5 7.5H20V12" />
          <path d="M4 21h16" strokeOpacity="0.65" />
        </svg>
      );
    case 'loan':
      return (
        <svg {...common}>
          <path d="M12 3.2 4.8 6.6v5.2c0 4.5 3.1 7.4 7.2 8.9 4.1-1.5 7.2-4.4 7.2-8.9V6.6L12 3.2Z" />
          <path d="M9.2 12.2 11.1 14l3.8-4" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <ellipse cx="12" cy="12" rx="3.8" ry="8.5" />
          <path d="M4 9.5h16M4 14.5h16" />
        </svg>
      );
  }
}

/** Five destination gallery with user-controlled, visibility-aware rotation. */
function MarketStackedHero({ coins = [], global = null }) {
  const navigate = useNavigate();
  const { i18n } = useTranslation();
  const { ref, moving } = useBannerMotion();
  const [activeIdx, setActiveIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const dragStartX = useRef(null);
  const lang = String(i18n?.language || i18n?.resolvedLanguage || 'fa').split('-')[0];
  const locale = lang === 'fa' || lang === 'ar' ? lang : 'en';
  const c = bannerCopy(locale);
  const rotating = moving && !paused && !hovered && !focused;
  const telemetry = useMemo(() => {
    const finite = v => v != null && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v));
    const number = v => finite(v) ? Number(v) : null;
    const cap = number(global?.mcap), volume = number(global?.volume), dominance = number(global?.btcDominance), markets = number(global?.markets);
    const changes = (Array.isArray(coins) ? coins : []).map(coin => number(coin?.change24h)).filter(v => v != null);
    const mean = changes.length ? changes.reduce((a, b) => a + b, 0) / changes.length : null;
    const labels = locale === 'fa'
      ? ['میانگین فهرست · ۲۴س', 'حجم بازار · ۲۴س', 'بازارهای ردیابی‌شده', 'سلطهٔ بیت‌کوین', 'ارزش کل بازار کریپتو']
      : locale === 'ar' ? ['متوسط القائمة · ٢٤س', 'حجم السوق · ٢٤س', 'الأسواق المتتبعة', 'هيمنة بيتكوين', 'قيمة سوق الكريبتو']
      : ['List average · 24h', 'Market volume · 24h', 'Markets tracked', 'Bitcoin dominance', 'Crypto market cap'];
    const values = [mean == null ? '—' : fmtPct(mean, 2), volume == null || volume < 0 ? '—' : fmtCompact(volume), markets == null || markets < 0 ? '—' : String(Math.round(markets)), dominance == null || dominance < 0 || dominance > 100 ? '—' : `${dominance.toFixed(1)}%`, cap == null || cap < 0 ? '—' : fmtCompact(cap)];
    return Object.fromEntries(SUITES.map((item, i) => [item.id, { label: labels[i], value: values[i] }]));
  }, [coins, global, locale]);
  useEffect(() => {
    if (!rotating) return;
    const timer = setTimeout(() => setActiveIdx(prev => (prev + 1) % SUITES.length), AUTO_ADVANCE_MS);
    return () => clearTimeout(timer);
  }, [rotating, activeIdx]);
  const activeSuite = SUITES[activeIdx];
  const activeCopy = activeSuite.copy[locale] || activeSuite.copy.en;
  const activeStat = telemetry[activeSuite.id];
  const select = useCallback(idx => setActiveIdx((idx + SUITES.length) % SUITES.length), []);
  const onPointerUp = e => {
    if (dragStartX.current != null) {
      const dx = e.clientX - dragStartX.current;
      if (Math.abs(dx) > 42) select(activeIdx + (dx < 0 ? 1 : -1) * (['fa', 'ar'].includes(locale) ? -1 : 1));
    }
    dragStartX.current = null;
  };
  return <section ref={ref} className="mx-stack-hero mb-banner mb-hero"
    data-testid="market-banner-hero" data-motion={moving ? 'running' : 'still'} data-rotating={rotating ? 'true' : 'false'}
    aria-label={c.chapter}
    style={{ '--mb-accent': activeSuite.accent, '--mb-second': activeSuite.accent2, '--hero-acc': activeSuite.accent, '--hero-acc-2': activeSuite.accent2 }}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocusCapture={() => setFocused(true)} onBlurCapture={e => { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false); }}>
    <div className="mb-hero-topline"><span className="mb-eyebrow"><i />{c.explore}</span><span className="mb-folio mono" dir="ltr">FBT / {String(activeIdx + 1).padStart(2, '0')}—05</span>
      <button className="mb-rotation" type="button" aria-label={paused ? c.resume : c.pause} aria-pressed={paused} onClick={() => setPaused(value => !value)}>
        <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">{paused ? <path d="M7 4l8 6-8 6z" /> : <path d="M7 4v12M13 4v12" />}</svg>
      </button>
    </div>
    <div className="mb-hero-stage" onPointerDown={e => { dragStartX.current = e.clientX; }} onPointerUp={onPointerUp} onPointerCancel={() => { dragStartX.current = null; }}>
      <div className="mb-hero-copy" key={activeSuite.id}>
        <span className="mb-kicker" dir="ltr">{activeCopy.kicker}</span>
        <h2>{activeCopy.title}</h2><p>{activeCopy.sub}</p>
        <div className="mb-hero-actions"><button className="mb-primary" type="button" onClick={() => navigate(activeSuite.to)}><span>{activeCopy.cta}</span><span className="mb-arrow" aria-hidden="true"><BannerArrow /></span></button></div>
        <div className="mb-telemetry"><span>{activeStat.label}</span><strong className="mono" dir="ltr">{activeStat.value}</strong></div>
      </div>
      <MarketBannerArtwork kind={activeSuite.id} />
    </div>
    <div className="mb-suite-nav" role="group" aria-label={c.sections}>
      {SUITES.map((suite, idx) => <button key={suite.id} type="button" className={`mb-suite${idx === activeIdx ? ' is-selected' : ''}`} aria-pressed={idx === activeIdx}
        onClick={() => select(idx)} aria-label={suite.copy[locale].shortTitle} style={{ '--suite-accent': suite.accent }}>
        <span className="mb-suite-number mono" aria-hidden="true">0{idx + 1}</span><span className="mb-suite-icon" aria-hidden="true"><SuiteGlyph id={suite.id} /></span>
        <span>{suite.copy[locale].shortTitle}</span><span className="mb-suite-progress" key={`${idx}-${idx === activeIdx}-${rotating}`} style={{ animationPlayState: rotating ? 'running' : 'paused' }} aria-hidden="true" />
      </button>)}
    </div>
  </section>;
}
export default memo(MarketStackedHero);
