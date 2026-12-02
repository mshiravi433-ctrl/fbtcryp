import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { fmtCompact } from '../../lib/format.js';
import { positiveOrNull } from '../../lib/marketPresentation.js';

const HERO_SUITES = [
  {
    id: 'ai',
    to: '/intent',
    accent: '#b18cfe',
    accent2: '#22e5f8',
    surfaceTint: 'rgba(177, 140, 254, 0.14)',
    copy: {
      fa: {
        tag: 'دستیار هوشمند',
        kicker: 'NEURAL COPILOT',
        title: 'هوش مصنوعی FBT',
        sub: 'تحلیل چندلایه بازار، کشف موقعیت و اجرای مستقیم دستورات معاملاتی',
        cta: 'ورود به اتاق هوش',
        metricLabel: 'پوشش تحلیلی',
        metricFallback: '۲۴/۷ زنده'
      },
      ar: {
        tag: 'مساعد ذكي',
        kicker: 'NEURAL COPILOT',
        title: 'الذكاء الاصطناعي FBT',
        sub: 'تحليل متعدد الطبقات، اكتشاف الفرص وتنفيذ فوري للأوامر',
        cta: 'دخول غرفة الذكاء',
        metricLabel: 'التغطية الحية',
        metricFallback: '24/7 مباشر'
      },
      en: {
        tag: 'AI Copilot',
        kicker: 'NEURAL COPILOT',
        title: 'FBT Intelligence',
        sub: 'Multi-model market reasoning, opportunity discovery & direct execution',
        cta: 'Open AI Desk',
        metricLabel: 'Live Coverage',
        metricFallback: '24/7 Active'
      }
    }
  },
  {
    id: 'whales',
    to: '/smart-money',
    accent: '#22e5f8',
    accent2: '#3b82f6',
    surfaceTint: 'rgba(34, 229, 248, 0.14)',
    copy: {
      fa: {
        tag: 'پول هوشمند',
        kicker: 'WHALE RADAR',
        title: 'ردیابی نهنگ‌ها',
        sub: 'رصد لحظه‌ای ورود و خروج سرمایه‌های کلان و کیف‌پول‌های برنده آن‌چین',
        cta: 'رادار نهنگ‌ها',
        metricLabel: 'حجم ۲۴ ساعته بازار',
        metricFallback: 'رصد آن‌چین'
      },
      ar: {
        tag: 'الأموال الذكية',
        kicker: 'WHALE RADAR',
        title: 'تتبع الحيتان',
        sub: 'رصد فوري لتدفقات السيولة الكبرى والمحافظ الرابحة على السلسلة',
        cta: 'رادار الحيتان',
        metricLabel: 'حجم 24 ساعة',
        metricFallback: 'رصد مباشر'
      },
      en: {
        tag: 'Smart Money',
        kicker: 'WHALE RADAR',
        title: 'Whale Radar',
        sub: 'Real-time institutional inflows, smart wallet tracking & token flow',
        cta: 'Open Whale Radar',
        metricLabel: '24h Market Vol',
        metricFallback: 'On-Chain Live'
      }
    }
  },
  {
    id: 'farm',
    to: '/farm',
    accent: '#19ec9f',
    accent2: '#10b981',
    surfaceTint: 'rgba(25, 236, 159, 0.13)',
    copy: {
      fa: {
        tag: 'سود پایدار',
        kicker: 'DEFI YIELD HUB',
        title: 'فارم و استخرها',
        sub: 'دسترسی مستقیم به استخرهای معتبر Aave، Lido، Morpho و Kamino با مدیریت ریسک',
        cta: 'مشاهده استخرها',
        metricLabel: 'پروتکل‌های متصل',
        metricFallback: 'Aave · Lido · Morpho'
      },
      ar: {
        tag: 'عائد مستقر',
        kicker: 'DEFI YIELD HUB',
        title: 'الفارم والمجمعات',
        sub: 'عوائد مباشرة على السلسلة عبر Aave وLido وMorpho بإدارة مخاطر ذكية',
        cta: 'استكشاف المجمعات',
        metricLabel: 'البروتوكولات',
        metricFallback: 'Aave · Lido · Morpho'
      },
      en: {
        tag: 'Live Yield',
        kicker: 'DEFI YIELD HUB',
        title: 'Yield & Pools',
        sub: 'Curated on-chain yield across Aave, Lido, Morpho & Kamino with risk guards',
        cta: 'Explore Yield',
        metricLabel: 'Integrated Venues',
        metricFallback: 'Aave · Lido · Morpho'
      }
    }
  },
  {
    id: 'loan',
    to: '/loan',
    accent: '#f5b651',
    accent2: '#f59e0b',
    surfaceTint: 'rgba(245, 182, 81, 0.14)',
    copy: {
      fa: {
        tag: 'اعتبار آنی',
        kicker: 'INSTANT CREDIT',
        title: 'وام کریپتویی',
        sub: 'وثیقه‌گذاری غیرامانی با نرخ بهره شفاف، پایش سلامت وام و تسویه آنی',
        cta: 'دریافت اعتبار',
        metricLabel: 'مدل وثیقه',
        metricFallback: 'غیرامانی · آن‌چین'
      },
      ar: {
        tag: 'ائتمان فوري',
        kicker: 'INSTANT CREDIT',
        title: 'قروض الكريبتو',
        sub: 'ضمان غير وصائي بشروط شفافة ومراقبة فورية لمعامل الأمان',
        cta: 'فتح القروض',
        metricLabel: 'نموذج الضمان',
        metricFallback: 'غير وصائي'
      },
      en: {
        tag: 'Instant Credit',
        kicker: 'INSTANT CREDIT',
        title: 'Crypto Loans',
        sub: 'Non-custodial smart collateral with transparent rates & live health factor',
        cta: 'Open Credit Desk',
        metricLabel: 'Custody Model',
        metricFallback: 'Non-Custodial'
      }
    }
  },
  {
    id: 'global',
    to: '/global',
    accent: '#60a5fa',
    accent2: '#b18cfe',
    surfaceTint: 'rgba(96, 165, 250, 0.14)',
    copy: {
      fa: {
        tag: 'نقشه کلان',
        kicker: 'WORLD CONSOLE',
        title: 'هوش جهانی',
        sub: 'رصد هم‌زمان بازارهای جهانی، جریان نقدینگی کلان و سشن‌های مالی بین‌المللی',
        cta: 'کنسول جهانی',
        metricLabel: 'ارزش کل بازار',
        metricFallback: 'نبض اقتصاد کلان'
      },
      ar: {
        tag: 'نظرة شاملة',
        kicker: 'WORLD CONSOLE',
        title: 'الذكاء العالمي',
        sub: 'نبض الأسواق العالمية والسيولة الكلية في شاشة قيادة واحدة',
        cta: 'الكونسول العالمي',
        metricLabel: 'القيمة السوقية',
        metricFallback: 'نبض الاقتصاد الكلي'
      },
      en: {
        tag: 'Macro View',
        kicker: 'WORLD CONSOLE',
        title: 'Global Intel',
        sub: 'World markets pulse, macro liquidity regimes & international sessions',
        cta: 'Open World Console',
        metricLabel: 'Total Market Cap',
        metricFallback: 'Macro Telemetry'
      }
    }
  }
];

function SuiteGlyph({ id, size = 18 }) {
  switch (id) {
    case 'ai':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 3v3m0 12v3M3 12h3m12 0h3" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
          <circle cx="12" cy="12" r="4.5" stroke="currentColor" strokeWidth="1.75" />
          <circle cx="12" cy="12" r="1.5" fill="currentColor" />
          <path d="M6.3 6.3l2.1 2.1m7.2 7.2l2.1 2.1m0-11.4l-2.1 2.1m-7.2 7.2l-2.1 2.1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity="0.7" />
        </svg>
      );
    case 'whales':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.6" strokeDasharray="3 2.5" />
          <circle cx="12" cy="12" r="4.5" stroke="currentColor" strokeWidth="1.6" opacity="0.75" />
          <path d="M12 12L17.5 6.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="17.5" cy="6.5" r="2" fill="currentColor" />
        </svg>
      );
    case 'farm':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4 17.5L9.2 12.3L13.2 15.3L20 7.5" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M15.5 7.5H20V12" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M4 20.5h16" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity="0.55" />
        </svg>
      );
    case 'loan':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 3L4.5 6.5V11.8C4.5 16.5 7.7 20.6 12 22C16.3 20.6 19.5 16.5 19.5 11.8V6.5L12 3Z" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" />
          <path d="M9.5 12.2L11.3 14L14.8 10.2" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'global':
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.7" />
          <ellipse cx="12" cy="12" rx="4.2" ry="8.5" stroke="currentColor" strokeWidth="1.5" opacity="0.8" />
          <path d="M4 9.5h16M4 14.5h16" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity="0.75" />
        </svg>
      );
  }
}

function HeroArchitecturalGraphic({ id }) {
  return (
    <div className="mx-hero-visual" data-suite={id} aria-hidden="true">
      <svg className="mx-hero-vector" viewBox="0 0 260 140" fill="none" preserveAspectRatio="xMidYMid meet">
        <defs>
          <linearGradient id={`mx-hg-${id}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="var(--hero-acc)" stopOpacity="0.42" />
            <stop offset="100%" stopColor="var(--hero-acc-2)" stopOpacity="0.06" />
          </linearGradient>
          <linearGradient id={`mx-hl-${id}`} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="var(--hero-acc)" stopOpacity="0.15" />
            <stop offset="50%" stopColor="var(--hero-acc)" stopOpacity="0.95" />
            <stop offset="100%" stopColor="var(--hero-acc-2)" stopOpacity="0.35" />
          </linearGradient>
        </defs>

        {/* Precision architectural coordinate grid */}
        <g stroke="currentColor" strokeOpacity="0.08" strokeWidth="1">
          <line x1="20" y1="28" x2="240" y2="28" />
          <line x1="20" y1="70" x2="240" y2="70" />
          <line x1="20" y1="112" x2="240" y2="112" />
          <line x1="65" y1="14" x2="65" y2="126" />
          <line x1="130" y1="14" x2="130" y2="126" />
          <line x1="195" y1="14" x2="195" y2="126" />
        </g>

        {id === 'ai' && (
          <g>
            <path d="M24 98 C65 92, 85 44, 130 56 C172 67, 192 26, 236 32" stroke={`url(#mx-hl-${id})`} strokeWidth="2.4" strokeLinecap="round" />
            <path d="M24 98 C65 92, 85 44, 130 56 C172 67, 192 26, 236 32 L236 118 L24 118 Z" fill={`url(#mx-hg-${id})`} />
            <circle cx="82" cy="64" r="4" fill="var(--hero-acc)" />
            <circle cx="130" cy="56" r="5" fill="var(--hero-acc)" />
            <circle cx="188" cy="39" r="4.5" fill="var(--hero-acc-2)" />
            <circle cx="236" cy="32" r="5.5" fill="var(--hero-acc)" />
            <rect x="102" y="20" width="56" height="22" rx="6" fill="rgba(8, 11, 18, 0.78)" stroke="var(--hero-acc)" strokeOpacity="0.45" />
            <line x1="112" y1="31" x2="148" y2="31" stroke="var(--hero-acc)" strokeWidth="2" strokeLinecap="round" />
          </g>
        )}

        {id === 'whales' && (
          <g>
            <circle cx="156" cy="70" r="48" stroke="var(--hero-acc)" strokeOpacity="0.22" strokeWidth="1.4" strokeDasharray="4 4" />
            <circle cx="156" cy="70" r="30" stroke="var(--hero-acc)" strokeOpacity="0.38" strokeWidth="1.5" />
            <circle cx="156" cy="70" r="12" fill={`url(#mx-hg-${id})`} stroke="var(--hero-acc)" strokeWidth="1.8" />
            <path d="M156 70 L194 40" stroke="var(--hero-acc)" strokeWidth="2.2" strokeLinecap="round" />
            <circle cx="194" cy="40" r="5" fill="var(--hero-acc)" />
            <rect x="30" y="78" width="12" height="34" rx="4" fill="var(--hero-acc)" fillOpacity="0.32" />
            <rect x="48" y="60" width="12" height="52" rx="4" fill="var(--hero-acc)" fillOpacity="0.54" />
            <rect x="66" y="42" width="12" height="70" rx="4" fill="var(--hero-acc)" fillOpacity="0.88" />
            <rect x="84" y="54" width="12" height="58" rx="4" fill="var(--hero-acc-2)" fillOpacity="0.64" />
          </g>
        )}

        {id === 'farm' && (
          <g>
            <path d="M26 106 C72 102, 98 78, 136 64 C174 50, 202 34, 236 24 L236 116 L26 116 Z" fill={`url(#mx-hg-${id})`} />
            <path d="M26 106 C72 102, 98 78, 136 64 C174 50, 202 34, 236 24" stroke={`url(#mx-hl-${id})`} strokeWidth="2.6" strokeLinecap="round" />
            <circle cx="136" cy="64" r="4.5" fill="var(--hero-acc)" />
            <circle cx="192" cy="39" r="4.5" fill="var(--hero-acc)" />
            <circle cx="236" cy="24" r="5.5" fill="var(--hero-acc)" />
            <rect x="38" y="30" width="74" height="32" rx="8" fill="rgba(8, 11, 18, 0.76)" stroke="var(--hero-acc)" strokeOpacity="0.4" />
            <path d="M50 49 L62 40 L74 45 L96 36" stroke="var(--hero-acc)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        )}

        {id === 'loan' && (
          <g>
            <path d="M62 98 A68 68 0 0 1 198 98" stroke="currentColor" strokeOpacity="0.16" strokeWidth="10" strokeLinecap="round" />
            <path d="M62 98 A68 68 0 0 1 176 48" stroke={`url(#mx-hl-${id})`} strokeWidth="10" strokeLinecap="round" />
            <circle cx="176" cy="48" r="6" fill="var(--hero-acc)" />
            <path d="M130 52 L108 62 V80 C108 95 117 107 130 112 C143 107 152 95 152 80 V62 L130 52 Z" fill={`url(#mx-hg-${id})`} stroke="var(--hero-acc)" strokeWidth="1.8" />
            <path d="M121 81 L127 87 L140 74" stroke="var(--hero-acc)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        )}

        {id === 'global' && (
          <g>
            <circle cx="130" cy="70" r="48" fill={`url(#mx-hg-${id})`} stroke="var(--hero-acc)" strokeOpacity="0.5" strokeWidth="1.6" />
            <ellipse cx="130" cy="70" rx="24" ry="48" stroke="var(--hero-acc)" strokeOpacity="0.36" strokeWidth="1.3" />
            <ellipse cx="130" cy="70" rx="48" ry="20" stroke="var(--hero-acc)" strokeOpacity="0.36" strokeWidth="1.3" />
            <circle cx="106" cy="56" r="4" fill="var(--hero-acc)" />
            <circle cx="158" cy="64" r="4.5" fill="var(--hero-acc-2)" />
            <circle cx="134" cy="88" r="3.5" fill="var(--hero-acc)" />
            <path d="M106 56 Q134 38 158 64" stroke="var(--hero-acc)" strokeWidth="1.6" strokeLinecap="round" />
          </g>
        )}
      </svg>
    </div>
  );
}

function MarketStackedHero({ coins = [], global = null }) {
  const { i18n } = useTranslation();
  const navigate = useNavigate();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const startXRef = useRef(0);
  const movedRef = useRef(false);

  const lang = String(i18n.resolvedLanguage || i18n.language || 'fa').split('-')[0];
  const locale = lang === 'fa' || lang === 'ar' ? lang : 'en';
  const total = HERO_SUITES.length;

  const next = useCallback(() => setIndex((i) => (i + 1) % total), [total]);
  const prev = useCallback(() => setIndex((i) => (i - 1 + total) % total), [total]);

  useEffect(() => {
    if (paused) return undefined;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return undefined;
    const id = window.setInterval(() => {
      if (!document.hidden) setIndex((i) => (i + 1) % total);
    }, 6200);
    return () => window.clearInterval(id);
  }, [paused, total]);

  const liveMetricFor = (suiteId, copyText) => {
    const mcap = positiveOrNull(global?.mcap);
    const vol = positiveOrNull(global?.volume);
    const trackedCount = Array.isArray(coins) && coins.length > 0 ? coins.length : null;
    if (suiteId === 'global' && mcap != null) return fmtCompact(mcap);
    if (suiteId === 'whales' && vol != null) return fmtCompact(vol);
    if (suiteId === 'ai' && trackedCount != null) {
      return locale === 'fa' ? `${trackedCount} دارایی زنده` : `${trackedCount} Live Assets`;
    }
    return copyText.metricFallback;
  };

  const activeSuite = HERO_SUITES[index] || HERO_SUITES[0];
  const activeCopy = activeSuite.copy[locale] || activeSuite.copy.en;
  const activeMetric = liveMetricFor(activeSuite.id, activeCopy);

  const onPointerDown = (e) => {
    startXRef.current = e.clientX;
    movedRef.current = false;
  };

  const onPointerMove = (e) => {
    if (!startXRef.current) return;
    const dx = e.clientX - startXRef.current;
    if (Math.abs(dx) > 10) movedRef.current = true;
  };

  const onPointerUp = (e) => {
    if (!startXRef.current) return;
    const dx = e.clientX - startXRef.current;
    startXRef.current = 0;
    if (dx < -42) next();
    else if (dx > 42) prev();
  };

  return (
    <section
      className="mx-stack-hero mx-command-hero"
      aria-label={locale === 'fa' ? 'ویترین فرماندهی بازار' : 'Market Command Showcase'}
      data-testid="market-command-hero"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      style={{
        '--hero-acc': activeSuite.accent,
        '--hero-acc-2': activeSuite.accent2,
        '--hero-tint': activeSuite.surfaceTint
      }}
    >
      <div className="mx-hero-grid">
        {/* ── 1 · ACTIVE SPOTLIGHT STAGE ─────────────────────────────────── */}
        <div
          className="mx-hero-spotlight"
          data-suite={activeSuite.id}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
        >
          <div className="mx-hero-spotlight-body">
            <div className="mx-hero-top-row">
              <span className="mx-hero-badge">
                <i className="mx-hero-badge-dot" aria-hidden="true" />
                <span>{activeCopy.tag}</span>
              </span>
              <span className="mx-hero-kicker mono" dir="ltr">
                {activeCopy.kicker}
              </span>
            </div>

            <div className="mx-hero-main-copy">
              <h2 className="mx-hero-title">{activeCopy.title}</h2>
              <p className="mx-hero-sub">{activeCopy.sub}</p>
            </div>

            <div className="mx-hero-bottom-row">
              <button
                type="button"
                className="mx-hero-cta-btn"
                onClick={() => {
                  if (!movedRef.current) navigate(activeSuite.to);
                }}
              >
                <span>{activeCopy.cta}</span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M7 17 17 7M7 7h10v10" />
                </svg>
              </button>

              <div className="mx-hero-telemetry-chip">
                <span className="mx-hero-telemetry-label">{activeCopy.metricLabel}</span>
                <strong className="mx-hero-telemetry-val mono">{activeMetric}</strong>
              </div>
            </div>
          </div>

          <HeroArchitecturalGraphic id={activeSuite.id} />
        </div>

        {/* ── 2 · FIVE-SUITE INTERACTIVE COMMAND DOCK ────────────────────── */}
        <div
          className="mx-hero-dock"
          role="group"
          aria-label={locale === 'fa' ? 'اتاق‌های ویژه FBT' : 'FBT Featured Rooms'}
        >
          {HERO_SUITES.map((suite, i) => {
            const copy = suite.copy[locale] || suite.copy.en;
            const isSelected = i === index;
            return (
              <div
                key={suite.id}
                className={`mx-hero-pod${isSelected ? ' is-active' : ''}`}
                data-suite={suite.id}
                style={{
                  '--pod-acc': suite.accent,
                  '--pod-tint': suite.surfaceTint
                }}
              >
                <button
                  type="button"
                  className="mx-hero-pod-select"
                  aria-pressed={isSelected}
                  onClick={() => setIndex(i)}
                >
                  <span className="mx-hero-pod-icon">
                    <SuiteGlyph id={suite.id} size={16} />
                  </span>
                  <span className="mx-hero-pod-text">
                    <strong className="mx-hero-pod-title">{copy.title}</strong>
                    <small className="mx-hero-pod-tag">{copy.tag}</small>
                  </span>
                </button>
                <button
                  type="button"
                  className="mx-hero-pod-go"
                  aria-label={`${copy.title} — ${copy.cta}`}
                  title={copy.cta}
                  onClick={() => navigate(suite.to)}
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M7 17 17 7M7 7h10v10" />
                  </svg>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export default memo(MarketStackedHero);
