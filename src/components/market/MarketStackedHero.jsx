import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { fmtCompact, fmtPct } from '../../lib/format.js';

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

/**
 * Bespoke multi-layered animated SVG art per slide — real motion (synaptic packet
 * flow, sonar radar sweep & ripple, rising yield pillars, vault laser scan, and
 * macro orbital telemetry) instead of simple ring rotation.
 */
function HeroBespokeArt({ id, accent, accent2 }) {
  return (
    <svg
      className={`mx-cb-art-svg mx-cb-art-svg--${id}`}
      viewBox="0 0 240 160"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`cb-glow-${id}`} cx="50%" cy="50%" r="55%">
          <stop offset="0%" stopColor={accent} stopOpacity="0.46" />
          <stop offset="58%" stopColor={accent2} stopOpacity="0.16" />
          <stop offset="100%" stopColor={accent2} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`cb-stroke-${id}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={accent} />
          <stop offset="100%" stopColor={accent2} />
        </linearGradient>
        <linearGradient id={`cb-beam-${id}`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor={accent} stopOpacity="0" />
          <stop offset="50%" stopColor={accent2} stopOpacity="0.7" />
          <stop offset="100%" stopColor={accent} stopOpacity="0" />
        </linearGradient>
      </defs>

      <circle cx="136" cy="80" r="68" fill={`url(#cb-glow-${id})`} className="mx-art-aura" />

      {id === 'ai' && (
        <g>
          {/* Neural synaptic pathways with animated data packets */}
          <path
            d="M56 44 C92 44, 102 80, 136 80 C170 80, 180 42, 214 42"
            stroke={accent}
            strokeOpacity="0.28"
            strokeWidth="1.6"
          />
          <path
            d="M56 44 C92 44, 102 80, 136 80 C170 80, 180 42, 214 42"
            stroke={accent2}
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeDasharray="18 140"
            className="mx-art-packet-flow"
          />
          <path
            d="M58 118 C94 118, 104 80, 136 80 C168 80, 178 116, 214 116"
            stroke={accent2}
            strokeOpacity="0.28"
            strokeWidth="1.6"
          />
          <path
            d="M214 116 C178 116, 168 80, 136 80 C104 80, 94 118, 58 118"
            stroke={accent}
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeDasharray="18 140"
            className="mx-art-packet-flow mx-art-packet-flow--d2"
          />

          {/* Peripheral synaptic nodes */}
          <circle cx="56" cy="44" r="4.5" fill={accent} className="mx-art-node-blink" />
          <circle cx="214" cy="42" r="4.5" fill={accent2} className="mx-art-node-blink mx-art-node-blink--d2" />
          <circle cx="58" cy="118" r="4.5" fill={accent2} className="mx-art-node-blink mx-art-node-blink--d3" />
          <circle cx="214" cy="116" r="4.5" fill={accent} className="mx-art-node-blink" />

          {/* Central AI Octagon Prism & Voice Wave Equalizer */}
          <g className="mx-art-prism-breathe">
            <polygon
              points="136,34 176,56 176,104 136,126 96,104 96,56"
              fill={accent}
              fillOpacity="0.14"
              stroke={`url(#cb-stroke-${id})`}
              strokeWidth="2"
            />
            <polygon
              points="136,46 164,62 164,98 136,114 108,98 108,62"
              fill={accent2}
              fillOpacity="0.1"
              stroke={accent2}
              strokeOpacity="0.45"
              strokeWidth="1.3"
            />
          </g>

          {/* Animated Intent Voice/Signal Equalizer Bars */}
          <rect x="117" y="68" width="4" height="24" rx="2" fill="#ffffff" className="mx-art-eq-bar mx-art-eq-bar--1" />
          <rect x="125" y="60" width="4" height="40" rx="2" fill={accent2} className="mx-art-eq-bar mx-art-eq-bar--2" />
          <rect x="134" y="54" width="4" height="52" rx="2" fill="#ffffff" className="mx-art-eq-bar mx-art-eq-bar--3" />
          <rect x="143" y="62" width="4" height="36" rx="2" fill={accent} className="mx-art-eq-bar mx-art-eq-bar--4" />
          <rect x="151" y="70" width="4" height="20" rx="2" fill="#ffffff" className="mx-art-eq-bar mx-art-eq-bar--5" />
        </g>
      )}

      {id === 'whales' && (
        <g>
          {/* Sonar Radar Grid */}
          <circle cx="136" cy="80" r="56" stroke={accent} strokeOpacity="0.24" strokeWidth="1.4" />
          <circle cx="136" cy="80" r="38" stroke={accent} strokeOpacity="0.32" strokeWidth="1.3" strokeDasharray="4 4" />
          <circle cx="136" cy="80" r="20" stroke={accent2} strokeOpacity="0.4" strokeWidth="1.3" />
          <line x1="74" y1="80" x2="198" y2="80" stroke={accent} strokeOpacity="0.2" strokeWidth="1" />
          <line x1="136" y1="18" x2="136" y2="142" stroke={accent} strokeOpacity="0.2" strokeWidth="1" />

          {/* Expanding Sonar Ping Waves */}
          <circle cx="136" cy="80" r="18" stroke={accent2} strokeWidth="2" className="mx-art-sonar-ping" />
          <circle cx="136" cy="80" r="18" stroke={accent} strokeWidth="1.6" className="mx-art-sonar-ping mx-art-sonar-ping--d2" />

          {/* Sweeping Radar Sector */}
          <g className="mx-art-radar-sweep">
            <path
              d="M136 80 L182 46 A56 56 0 0 1 192 80 Z"
              fill={accent}
              fillOpacity="0.28"
            />
            <line x1="136" y1="80" x2="182" y2="46" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" />
          </g>

          {/* Pulsing Whale Target Blips */}
          <g className="mx-art-target-blip">
            <circle cx="168" cy="52" r="9" fill={accent2} fillOpacity="0.25" />
            <circle cx="168" cy="52" r="4.5" fill="#ffffff" stroke={accent2} strokeWidth="2" />
          </g>
          <g className="mx-art-target-blip mx-art-target-blip--d2">
            <circle cx="102" cy="62" r="7" fill={accent} fillOpacity="0.22" />
            <circle cx="102" cy="62" r="3.5" fill={accent} />
          </g>
          <g className="mx-art-target-blip mx-art-target-blip--d3">
            <circle cx="154" cy="108" r="8" fill={accent2} fillOpacity="0.22" />
            <circle cx="154" cy="108" r="4" fill={accent2} />
          </g>
          <circle cx="136" cy="80" r="5" fill="#ffffff" />
        </g>
      )}

      {id === 'farm' && (
        <g>
          {/* Base grid platform */}
          <line x1="68" y1="126" x2="206" y2="126" stroke={accent} strokeOpacity="0.38" strokeWidth="2" strokeLinecap="round" />

          {/* Animated Rising Yield Bars */}
          <rect x="82" y="92" width="16" height="34" rx="5" fill={accent} fillOpacity="0.25" stroke={accent} strokeWidth="1.5" className="mx-art-yield-bar mx-art-yield-bar--1" />
          <rect x="108" y="76" width="16" height="50" rx="5" fill={accent2} fillOpacity="0.28" stroke={accent2} strokeWidth="1.5" className="mx-art-yield-bar mx-art-yield-bar--2" />
          <rect x="134" y="58" width="16" height="68" rx="5" fill={accent} fillOpacity="0.34" stroke={accent} strokeWidth="1.6" className="mx-art-yield-bar mx-art-yield-bar--3" />
          <rect x="160" y="38" width="18" height="88" rx="5" fill={accent} fillOpacity="0.48" stroke="#ffffff" strokeWidth="1.8" className="mx-art-yield-bar mx-art-yield-bar--4" />

          {/* Compound Growth Curve & Flowing Yield Stream */}
          <path
            d="M72 112 C102 104, 124 82, 146 62 C164 46, 180 34, 198 24"
            stroke={`url(#cb-stroke-${id})`}
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path
            d="M72 112 C102 104, 124 82, 146 62 C164 46, 180 34, 198 24"
            stroke="#ffffff"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeDasharray="16 140"
            className="mx-art-packet-flow"
          />

          {/* Floating Yield Crystal Nodes */}
          <g className="mx-art-crystal-rise">
            <circle cx="198" cy="24" r="9" fill={accent} fillOpacity="0.3" />
            <circle cx="198" cy="24" r="4.8" fill="#ffffff" stroke={accent} strokeWidth="2" />
          </g>
          <circle cx="142" cy="64" r="4" fill="#ffffff" className="mx-art-node-blink" />
          <circle cx="116" cy="84" r="3.5" fill={accent2} className="mx-art-node-blink mx-art-node-blink--d2" />
        </g>
      )}

      {id === 'loan' && (
        <g>
          {/* Outer Collateral Health Gauge Arc */}
          <path
            d="M82 106 A60 60 0 1 1 190 106"
            stroke={accent}
            strokeOpacity="0.22"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <path
            d="M82 106 A60 60 0 1 1 190 106"
            stroke={`url(#cb-stroke-${id})`}
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray="135 200"
            className="mx-art-gauge-pulse"
          />

          {/* Armored Isometric Vault Shield */}
          <g className="mx-art-prism-breathe">
            <path
              d="M136 32 L98 48 V78 C98 105 114 122 136 131 C158 122 174 105 174 78 V48 L136 32 Z"
              fill={accent}
              fillOpacity="0.16"
              stroke={`url(#cb-stroke-${id})`}
              strokeWidth="2.2"
            />
            <path
              d="M136 42 L108 54 V77 C108 98 120 111 136 119 C152 111 164 98 164 77 V54 L136 42 Z"
              fill={accent2}
              fillOpacity="0.1"
              stroke={accent2}
              strokeOpacity="0.4"
              strokeWidth="1.2"
            />
            {/* Verified Check & Keyhole Core */}
            <path
              d="M123 80 L133 90 L151 69"
              stroke="#ffffff"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>

          {/* Animated Vertical Security Scan Beam */}
          <line
            x1="92"
            y1="52"
            x2="180"
            y2="52"
            stroke={`url(#cb-beam-${id})`}
            strokeWidth="3"
            strokeLinecap="round"
            className="mx-art-scanline"
          />

          <circle cx="82" cy="106" r="4" fill={accent} className="mx-art-node-blink" />
          <circle cx="190" cy="106" r="4.5" fill="#ffffff" stroke={accent} strokeWidth="2" className="mx-art-node-blink mx-art-node-blink--d2" />
        </g>
      )}

      {id === 'global' && (
        <g>
          {/* Tilted Macro Orbital Ring */}
          <ellipse
            cx="136"
            cy="80"
            rx="68"
            ry="22"
            transform="rotate(-18 136 80)"
            stroke={accent2}
            strokeOpacity="0.36"
            strokeWidth="1.5"
            strokeDasharray="6 4"
          />
          {/* Traveling Macro Liquidity Pulse on Orbit */}
          <ellipse
            cx="136"
            cy="80"
            rx="68"
            ry="22"
            transform="rotate(-18 136 80)"
            stroke="#ffffff"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeDasharray="18 190"
            className="mx-art-packet-flow"
          />

          {/* 3D Wireframe Globe */}
          <g className="mx-art-prism-breathe">
            <circle cx="136" cy="80" r="44" fill={accent} fillOpacity="0.12" stroke={`url(#cb-stroke-${id})`} strokeWidth="2" />
            <ellipse cx="136" cy="80" rx="22" ry="44" stroke={accent} strokeOpacity="0.55" strokeWidth="1.4" />
            <ellipse cx="136" cy="80" rx="44" ry="16" stroke={accent2} strokeOpacity="0.55" strokeWidth="1.4" />
            <line x1="136" y1="36" x2="136" y2="124" stroke={accent} strokeOpacity="0.4" strokeWidth="1.2" />
            <line x1="92" y1="80" x2="180" y2="80" stroke={accent} strokeOpacity="0.4" strokeWidth="1.2" />
          </g>

          {/* Live World Desk Beacons */}
          <g className="mx-art-target-blip">
            <circle cx="120" cy="64" r="7" fill={accent} fillOpacity="0.28" />
            <circle cx="120" cy="64" r="3.5" fill="#ffffff" />
          </g>
          <g className="mx-art-target-blip mx-art-target-blip--d2">
            <circle cx="156" cy="72" r="7" fill={accent2} fillOpacity="0.28" />
            <circle cx="156" cy="72" r="3.5" fill="#ffffff" />
          </g>
          <g className="mx-art-target-blip mx-art-target-blip--d3">
            <circle cx="142" cy="98" r="6.5" fill="#19ec9f" fillOpacity="0.28" />
            <circle cx="142" cy="98" r="3.2" fill="#19ec9f" />
          </g>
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
      <div
        className="mx-cb-hero-card"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
      >
        <span className="mx-cb-hero-sheen" aria-hidden="true" />
        <span className="mx-cb-hero-aurora" aria-hidden="true" />

        {/* 5 Filling Progress Mini-Boxes — each with its own modern slide icon */}
        <div className="mx-cb-progress" role="group" aria-label="FBT Suites">
          {SUITES.map((s, idx) => {
            const sCopy = s.copy[locale] || s.copy.en;
            const isSelected = idx === activeIdx;
            const isDone = idx < activeIdx;
            return (
              <button
                key={s.id}
                type="button"
                aria-pressed={isSelected}
                aria-label={sCopy.shortTitle}
                title={sCopy.shortTitle}
                className={`mx-cb-progress-seg${isSelected ? ' is-active' : isDone ? ' is-done' : ''}`}
                style={{
                  '--seg-acc': s.accent,
                  '--seg-acc-2': s.accent2
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveIdx(idx);
                }}
              >
                <span
                  className="mx-cb-progress-fill"
                  style={{ animationPlayState: paused ? 'paused' : 'running' }}
                  aria-hidden="true"
                />
                <span className="mx-cb-progress-content">
                  <span className="mx-cb-progress-ico" aria-hidden="true">
                    <SuiteGlyph id={s.id} />
                  </span>
                  <span className="mx-cb-progress-label">{sCopy.shortTitle}</span>
                </span>
              </button>
            );
          })}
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
            <HeroBespokeArt
              id={activeSuite.id}
              accent={activeSuite.accent}
              accent2={activeSuite.accent2}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

export default memo(MarketStackedHero);
