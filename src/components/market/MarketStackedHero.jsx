import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { fmtCompact, fmtPct } from '../../lib/format.js';

const AUTO_ADVANCE_MS = 5600;

/**
 * 5 Flagship Suites — Coinbase Wallet-inspired glassmorphic hero cards
 * plus 5 animated glass sub-boxes underneath.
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
        shortTitle: 'هوش مصنوعی',
        shortSub: 'فرمان هوشمند'
      },
      ar: {
        badge: 'محرك الذكاء الاصطناعي',
        kicker: 'AI INTENT ENGINE',
        title: 'التداول والتحليل بالأوامر الصوتية والنصية',
        sub: 'أفضل مسارات المبادلة والتحليل الفوري وإدارة المخاطر بأمر واحد',
        cta: 'فتح الذكاء الاصطناعي',
        shortTitle: 'الذكاء الاصطناعي',
        shortSub: 'أوامر ذكية'
      },
      en: {
        badge: 'AI Intent Terminal',
        kicker: 'AI INTENT ENGINE',
        title: 'Trade & Analyze by Natural Intent',
        sub: 'Optimal multi-chain routing, live on-chain alpha & automated risk checks',
        cta: 'Launch AI Terminal',
        shortTitle: 'AI Intent',
        shortSub: 'Smart Routing'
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
        shortTitle: 'رادار نهنگ‌ها',
        shortSub: 'پول هوشمند'
      },
      ar: {
        badge: 'رادار الأموال الذكية',
        kicker: 'WHALE FLOW RADAR',
        title: 'تتبع لحظي للحيتان والمحافظ الرابحة',
        sub: 'تدفقات السيولة الذكية عبر سولانا وإيثريوم وبيس وأربيتروم',
        cta: 'فتح رادار الحيتان',
        shortTitle: 'رادار الحيتان',
        shortSub: 'سيولة ذكية'
      },
      en: {
        badge: 'Smart Money Radar',
        kicker: 'WHALE FLOW RADAR',
        title: 'Real-Time Whale & Smart Wallet Flows',
        sub: 'Track institutional accumulation across Solana, Ethereum, Base & Arbitrum',
        cta: 'Open Whale Radar',
        shortTitle: 'Whale Radar',
        shortSub: 'Smart Flows'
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
        shortTitle: 'فارمینگ و سود',
        shortSub: 'بازده دیفای'
      },
      ar: {
        badge: 'محرك العوائد والزراعة',
        kicker: 'DEFI YIELD ENGINE',
        title: 'عوائد مركبة عبر مجمعات التمويل اللامركزي',
        sub: 'مقارنة حية للعوائد عبر Kamino وAave وMorpho وأفضل المجمعات',
        cta: 'استكشاف العوائد',
        shortTitle: 'زراعة العوائد',
        shortSub: 'عوائد مركبة'
      },
      en: {
        badge: 'DeFi Yield Engine',
        kicker: 'DEFI YIELD ENGINE',
        title: 'Compound Yield Across Verified Pools',
        sub: 'Live APY aggregation across Kamino, Aave, Morpho & deep liquidity vaults',
        cta: 'Explore Yield Pools',
        shortTitle: 'Yield Farm',
        shortSub: 'Live APY'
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
        shortTitle: 'وام فوری',
        shortSub: 'وثیقه هوشمند'
      },
      ar: {
        badge: 'الائتمان والقروض الفورية',
        kicker: 'INSTANT DEFI CREDIT',
        title: 'سيولة فورية دون بيع أصولك الرقمية',
        sub: 'ضمانات ذكية مع مراقبة فورية لمعامل الصحة وأفضل أسعار الفائدة',
        cta: 'إدارة القروض',
        shortTitle: 'قروض فورية',
        shortSub: 'ائتمان لامركزي'
      },
      en: {
        badge: 'Instant DeFi Credit',
        kicker: 'INSTANT DEFI CREDIT',
        title: 'Unlock Liquidity Without Selling Assets',
        sub: 'Non-custodial borrowing with live health factor telemetry & optimal rates',
        cta: 'Open Credit Desk',
        shortTitle: 'DeFi Loan',
        shortSub: 'Instant Credit'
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
        shortTitle: 'اقتصاد جهانی',
        shortSub: 'بورس و طلا'
      },
      ar: {
        badge: 'نبض الاقتصاد العالمي',
        kicker: 'GLOBAL MACRO PULSE',
        title: 'رصد متزامن للأسواق العالمية والذهب والعملات',
        sub: 'ساعات البورصات العالمية ومؤشر الدولار والارتباط الكلي بالعملات الرقمية',
        cta: 'فتح المنصة العالمية',
        shortTitle: 'الاقتصاد العالمي',
        shortSub: 'الذهب والمؤشرات'
      },
      en: {
        badge: 'Global Macro Pulse',
        kicker: 'GLOBAL MACRO PULSE',
        title: 'World Indices, Gold, FX & Crypto Macro',
        sub: 'Live international trading desks, DXY correlation & cross-asset flows',
        cta: 'Open World Console',
        shortTitle: 'Global Macro',
        shortSub: 'FX & Indices'
      }
    }
  }
];

function SuiteGlyph({ id }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.9,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true
  };
  switch (id) {
    case 'ai':
      return (
        <svg {...common}>
          <path d="M12 3v3m0 12v3M3 12h3m12 0h3" />
          <circle cx="12" cy="12" r="4.2" />
          <path d="m6.3 6.3 2.2 2.2m7 7 2.2 2.2m0-11.4-2.2 2.2m-7 7-2.2 2.2" />
        </svg>
      );
    case 'whales':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <circle cx="12" cy="12" r="4" />
          <path d="M12 12 18 6" />
          <circle cx="16.5" cy="7.5" r="1.5" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'farm':
      return (
        <svg {...common}>
          <path d="M4 18.5 9.5 13l3.8 3.5L20 8" />
          <path d="M15.5 8H20v4.5" />
          <path d="M4 21h16" />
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

function HeroGlassOrbArt({ id, accent, accent2 }) {
  return (
    <svg
      className="mx-cb-art-svg"
      viewBox="0 0 240 160"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`cb-glow-${id}`} cx="50%" cy="50%" r="55%">
          <stop offset="0%" stopColor={accent} stopOpacity="0.48" />
          <stop offset="55%" stopColor={accent2} stopOpacity="0.18" />
          <stop offset="100%" stopColor={accent2} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`cb-stroke-${id}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={accent} />
          <stop offset="100%" stopColor={accent2} />
        </linearGradient>
      </defs>

      <circle cx="140" cy="80" r="68" fill={`url(#cb-glow-${id})`} className="mx-cb-art-pulse" />
      <circle cx="140" cy="80" r="54" stroke={`url(#cb-stroke-${id})`} strokeOpacity="0.32" strokeWidth="1.2" strokeDasharray="5 5" className="mx-cb-art-ring-a" />
      <circle cx="140" cy="80" r="38" stroke={`url(#cb-stroke-${id})`} strokeOpacity="0.5" strokeWidth="1.5" className="mx-cb-art-ring-b" />

      {id === 'ai' && (
        <g className="mx-cb-art-float">
          <path d="M68 82 C98 44, 182 44, 210 82 C182 120, 98 120, 68 82 Z" stroke={`url(#cb-stroke-${id})`} strokeWidth="1.8" strokeOpacity="0.78" />
          <circle cx="140" cy="80" r="14" fill={accent} fillOpacity="0.24" stroke={accent} strokeWidth="2" />
          <circle cx="140" cy="80" r="5" fill="#ffffff" />
          <circle cx="96" cy="64" r="4" fill={accent2} />
          <circle cx="184" cy="96" r="4" fill={accent} />
        </g>
      )}

      {id === 'whales' && (
        <g className="mx-cb-art-float">
          <path d="M140 80 L186 42" stroke={accent} strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="186" cy="42" r="5.5" fill={accent2} />
          <circle cx="112" cy="98" r="4.5" fill={accent} />
          <circle cx="164" cy="102" r="3.8" fill={accent2} />
          <circle cx="140" cy="80" r="7" fill="#ffffff" />
        </g>
      )}

      {id === 'farm' && (
        <g className="mx-cb-art-float">
          <path d="M64 114 C96 110, 114 82, 140 74 C166 66, 184 40, 208 32" stroke={`url(#cb-stroke-${id})`} strokeWidth="3" strokeLinecap="round" />
          <circle cx="140" cy="74" r="5.5" fill={accent} />
          <circle cx="208" cy="32" r="6.5" fill="#ffffff" stroke={accent} strokeWidth="2.2" />
        </g>
      )}

      {id === 'loan' && (
        <g className="mx-cb-art-float">
          <path d="M140 34 L104 50 V80 C104 106 119 122 140 130 C161 122 176 106 176 80 V50 L140 34 Z" fill={accent} fillOpacity="0.16" stroke={`url(#cb-stroke-${id})`} strokeWidth="2.2" />
          <path d="M126 82 L136 92 L156 70" stroke="#ffffff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}

      {id === 'global' && (
        <g className="mx-cb-art-float">
          <ellipse cx="140" cy="80" rx="24" ry="52" stroke={`url(#cb-stroke-${id})`} strokeWidth="1.7" strokeOpacity="0.82" />
          <ellipse cx="140" cy="80" rx="52" ry="22" stroke={`url(#cb-stroke-${id})`} strokeWidth="1.7" strokeOpacity="0.82" />
          <circle cx="140" cy="80" r="6" fill="#ffffff" />
          <circle cx="188" cy="72" r="4.5" fill={accent} />
          <circle cx="92" cy="88" r="4.5" fill={accent2} />
        </g>
      )}
    </svg>
  );
}

function MarketStackedHero({ coins = [], global = null }) {
  const navigate = useNavigate();
  const { i18n } = useTranslation();
  const [activeIdx, setActiveIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const dragStartX = useRef(null);

  const lang = String(i18n?.resolvedLanguage || i18n?.language || 'fa').split('-')[0];
  const locale = lang === 'fa' || lang === 'ar' ? lang : 'en';

  const telemetry = useMemo(() => {
    const mcap = global?.mcap > 0 ? `$${fmtCompact(global.mcap)}` : '$3.28T';
    const vol = global?.volume > 0 ? `$${fmtCompact(global.volume)}` : '$142B';
    const btcDom = global?.btcDominance > 0 ? `${Number(global.btcDominance).toFixed(1)}%` : '56.4%';
    const activeCoins = Array.isArray(coins) && coins.length > 0 ? coins : [];
    const avgMove = activeCoins.length
      ? activeCoins.reduce((acc, c) => acc + (Number(c?.change24h) || 0), 0) / activeCoins.length
      : (Number(global?.mcapChange) || 1.84);
    const moveText = fmtPct(avgMove, 2);
    const marketsCount = global?.markets > 0 ? `${global.markets}` : '1,180+';

    return {
      ai: { label: locale === 'fa' ? 'نوسان ۲۴ساعته' : locale === 'ar' ? 'تغير ٢٤س' : '24h Pulse', value: moveText },
      whales: { label: locale === 'fa' ? 'حجم کل ۲۴س' : locale === 'ar' ? 'حجم ٢٤س' : '24h Volume', value: vol },
      farm: { label: locale === 'fa' ? 'بازارهای فعال' : locale === 'ar' ? 'الأسواق النشطة' : 'Active Venues', value: marketsCount },
      loan: { label: locale === 'fa' ? 'سلطه وثیقه BTC' : locale === 'ar' ? 'هيمنة BTC' : 'BTC Collateral', value: btcDom },
      global: { label: locale === 'fa' ? 'ارزش کل بازار' : locale === 'ar' ? 'القيمة السوقية' : 'Global Cap', value: mcap }
    };
  }, [coins, global, locale]);

  useEffect(() => {
    if (paused) return undefined;
    const timer = setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % SUITES.length);
    }, AUTO_ADVANCE_MS);
    return () => clearInterval(timer);
  }, [paused]);

  const activeSuite = SUITES[activeIdx] || SUITES[0];
  const activeCopy = activeSuite.copy[locale] || activeSuite.copy.en;
  const activeStat = telemetry[activeSuite.id];

  const handleOpen = useCallback((to) => {
    navigate(to);
  }, [navigate]);

  const onPointerDown = (e) => {
    dragStartX.current = e.clientX;
    setPaused(true);
  };

  const onPointerUp = (e) => {
    if (dragStartX.current != null) {
      const dx = e.clientX - dragStartX.current;
      if (Math.abs(dx) > 42) {
        const rtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
        const dir = (dx < 0 ? 1 : -1) * (rtl ? -1 : 1);
        setActiveIdx((prev) => (prev + dir + SUITES.length) % SUITES.length);
      }
    }
    dragStartX.current = null;
    setPaused(false);
  };

  return (
    <section
      className="mx-stack-hero mx-command-hero mx-cb-showcase"
      aria-label={activeCopy.badge}
      style={{
        '--hero-acc': activeSuite.accent,
        '--hero-acc-2': activeSuite.accent2,
        '--hero-glow': activeSuite.glow
      }}
    >
      {/* 1. Coinbase Wallet-Style Animated Glass Hero Card */}
      <div
        className="mx-cb-hero-card"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
      >
        <span className="mx-cb-hero-sheen" aria-hidden="true" />
        <span className="mx-cb-hero-aurora" aria-hidden="true" />

        {/* Coinbase Wallet Story Progress Rail */}
        <div className="mx-cb-progress" aria-hidden="true">
          {SUITES.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              tabIndex={-1}
              className={`mx-cb-progress-seg${idx === activeIdx ? ' is-active' : idx < activeIdx ? ' is-done' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                setActiveIdx(idx);
              }}
            >
              <span
                className="mx-cb-progress-fill"
                style={{ animationPlayState: paused ? 'paused' : 'running' }}
              />
            </button>
          ))}
        </div>

        <div className="mx-cb-hero-stage" key={activeSuite.id}>
          <div className="mx-cb-hero-copy">
            <div className="mx-cb-badge-row">
              <span className="mx-cb-live-pill">
                <i className="mx-cb-live-dot" aria-hidden="true" />
                <span>{activeCopy.badge}</span>
              </span>
              <span className="mx-cb-kicker mono" dir="ltr">{activeCopy.kicker}</span>
            </div>

            <h2 className="mx-cb-title">{activeCopy.title}</h2>
            <p className="mx-cb-sub">{activeCopy.sub}</p>

            <div className="mx-cb-actions-row">
              <button
                type="button"
                className="mx-cb-cta"
                onClick={() => handleOpen(activeSuite.to)}
              >
                <span>{activeCopy.cta}</span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M7 17 17 7M7 7h10v10" />
                </svg>
              </button>

              {activeStat && (
                <div className="mx-cb-stat-pill">
                  <span className="mx-cb-stat-label">{activeStat.label}</span>
                  <strong className="mx-cb-stat-val mono" dir="ltr">{activeStat.value}</strong>
                </div>
              )}
            </div>
          </div>

          <div className="mx-cb-hero-art" aria-hidden="true">
            <HeroGlassOrbArt
              id={activeSuite.id}
              accent={activeSuite.accent}
              accent2={activeSuite.accent2}
            />
          </div>
        </div>
      </div>

      {/* 2. The 5 Animated Glassmorphic Sub-Boxes Underneath */}
      <div className="mx-cb-subrail" role="group" aria-label="FBT Suites">
        {SUITES.map((suite, idx) => {
          const isSelected = idx === activeIdx;
          const copy = suite.copy[locale] || suite.copy.en;
          const stat = telemetry[suite.id];
          return (
            <div
              key={suite.id}
              className={`mx-cb-subbox${isSelected ? ' is-active' : ''}`}
              style={{
                '--sub-acc': suite.accent,
                '--sub-acc-2': suite.accent2,
                '--sub-glow': suite.glow
              }}
            >
              <button
                type="button"
                className="mx-cb-subbox-main"
                aria-pressed={isSelected}
                onClick={() => {
                  if (isSelected) {
                    handleOpen(suite.to);
                  } else {
                    setActiveIdx(idx);
                  }
                }}
              >
                <span className="mx-cb-subbox-head">
                  <span className="mx-cb-subbox-orb" aria-hidden="true">
                    <SuiteGlyph id={suite.id} />
                  </span>
                  <span className="mx-cb-subbox-stat mono" dir="ltr">
                    {stat?.value}
                  </span>
                </span>

                <span className="mx-cb-subbox-body">
                  <strong className="mx-cb-subbox-title">{copy.shortTitle}</strong>
                  <small className="mx-cb-subbox-sub">{copy.shortSub}</small>
                </span>
              </button>

              <button
                type="button"
                className="mx-cb-subbox-go"
                aria-label={copy.cta}
                title={copy.cta}
                onClick={() => handleOpen(suite.to)}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M7 17 17 7M7 7h10v10" />
                </svg>
              </button>
              <span className="mx-cb-subbox-bar" aria-hidden="true" />
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default memo(MarketStackedHero);
