import { memo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IconRocket } from '../Icons.jsx';

const LAUNCH_NETWORKS = [
  { id: 'solana', label: 'Solana', short: 'SOL', accent: '#19ec9f' },
  { id: 'base', label: 'Base', short: 'BASE', accent: '#38bdf8' },
  { id: 'bsc', label: 'BNB Chain', short: 'BNB', accent: '#f5b651' },
  { id: 'eth', label: 'Ethereum', short: 'ETH', accent: '#b18cfe' },
  { id: 'arbitrum', label: 'Arbitrum', short: 'ARB', accent: '#22e5f8' }
];

const LAUNCH_COPY = {
  fa: {
    badge: 'استودیو لانچ‌پد مولتی‌چین',
    kicker: 'FBT LAUNCHPAD STUDIO',
    title: 'ساخت، عرضه و کشف توکن‌های جدید در چند ثانیه',
    sub: 'دیپلوی هوشمند بدون کدنویسی، سوزاندن خودکار نقدینگی (LP Burn) و معامله آنی روی ۵ شبکه اصلی',
    createCta: 'ساخت و لانچ توکن',
    discoverCta: 'کشف لانچ‌های جدید',
    featBurn: 'سوزاندن خودکار LP',
    featNoCode: 'دیپلوی بدون کدنویسی',
    featInstant: 'معامله آنی در DEX'
  },
  ar: {
    badge: 'استوديو إطلاق العملات',
    kicker: 'FBT LAUNCHPAD STUDIO',
    title: 'إنشاء وإطلاق واستكشاف التوكنات الجديدة في ثوانٍ',
    sub: 'نشر ذكي بدون برمجة، حرق تلقائي للسيولة وتداول فوري عبر 5 شبكات رئيسية',
    createCta: 'إنشاء وإطلاق توكن',
    discoverCta: 'استكشاف الإطلاقات',
    featBurn: 'حرق تلقائي للسيولة',
    featNoCode: 'نشر بدون كود',
    featInstant: 'تداول فوري DEX'
  },
  en: {
    badge: 'Multi-Chain Launchpad Studio',
    kicker: 'FBT LAUNCHPAD STUDIO',
    title: 'Deploy, Launch & Discover New Tokens in Seconds',
    sub: 'Zero-code smart contract deployment, automated LP burn & instant DEX routing across 5 networks',
    createCta: 'Create & Launch Token',
    discoverCta: 'Discover Launches',
    featBurn: 'Auto LP Burn',
    featNoCode: 'Zero-Code Studio',
    featInstant: 'Instant DEX Trade'
  }
};

/**
 * MarketTrenches — Glassmorphic Multi-Chain Token Launchpad Showcase.
 * Mounted inside the «توکن» (`tokens`) tab of `Market.jsx`.
 */
function MarketTrenches() {
  const { i18n } = useTranslation();
  const navigate = useNavigate();

  const lang = String(i18n?.resolvedLanguage || i18n?.language || 'fa').split('-')[0];
  const locale = lang === 'fa' || lang === 'ar' ? lang : 'en';
  const copy = LAUNCH_COPY[locale] || LAUNCH_COPY.en;

  return (
    <section
      className="mx-trenches mx-launch-hub mx-launch-glass"
      data-testid="market-trenches"
    >
      <span className="mx-launch-sheen" aria-hidden="true" />
      <span className="mx-launch-aurora" aria-hidden="true" />

      <svg
        className="mx-launch-vector"
        viewBox="0 0 420 180"
        fill="none"
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
      >
        <circle cx="315" cy="90" r="62" stroke="#19ec9f" strokeOpacity="0.14" strokeWidth="1.2" />
        <circle cx="315" cy="90" r="42" stroke="#b18cfe" strokeOpacity="0.22" strokeWidth="1.3" strokeDasharray="5 5" className="mx-launch-orbit-spin" />
        <path d="M235 142 C272 104, 310 68, 368 38" stroke="#19ec9f" strokeOpacity="0.32" strokeWidth="2" strokeLinecap="round" />
        <path d="M222 152 C264 118, 308 88, 376 58" stroke="#b18cfe" strokeOpacity="0.2" strokeWidth="1.5" strokeDasharray="4 4" />
        <circle cx="315" cy="48" r="4.5" fill="#19ec9f" />
        <circle cx="282" cy="98" r="3.8" fill="#b18cfe" />
        <circle cx="352" cy="48" r="3.8" fill="#22e5f8" />
      </svg>

      <div className="mx-launch-top">
        <div className="mx-launch-identity">
          <span className="mx-launch-emblem" aria-hidden="true">
            <IconRocket width={21} height={21} />
            <i className="mx-launch-emblem-ring" />
            <i className="mx-launch-emblem-glow" />
          </span>

          <div className="mx-launch-copy">
            <div className="mx-launch-kicker-row">
              <span className="mx-launch-badge-pill">
                <i className="mx-launch-badge-dot" aria-hidden="true" />
                <span>{copy.badge}</span>
              </span>
              <span className="mx-launch-kicker mono" dir="ltr">{copy.kicker}</span>
            </div>

            <h3 className="mx-launch-title">{copy.title}</h3>
            <p className="mx-launch-sub">{copy.sub}</p>

            <div className="mx-launch-meta-row" aria-hidden="true">
              <div className="mx-launch-features">
                <span className="mx-launch-feat-chip">
                  <i className="mx-launch-feat-dot is-mint" />
                  {copy.featBurn}
                </span>
                <span className="mx-launch-feat-chip">
                  <i className="mx-launch-feat-dot is-violet" />
                  {copy.featNoCode}
                </span>
                <span className="mx-launch-feat-chip">
                  <i className="mx-launch-feat-dot is-cyan" />
                  {copy.featInstant}
                </span>
              </div>

              <div className="mx-launch-chains-rail">
                {LAUNCH_NETWORKS.map((n) => (
                  <span key={n.id} className="mx-launch-chain-tag mono" dir="ltr">
                    <i style={{ background: n.accent }} />
                    {n.short}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="mx-launch-actions">
          <button
            type="button"
            className="mx-launch-primary-btn"
            data-testid="market-trenches-launch-link"
            onClick={() => navigate('/launch')}
          >
            <IconRocket width={15} height={15} aria-hidden="true" />
            <span>{copy.createCta}</span>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M7 17 17 7M7 7h10v10" />
            </svg>
          </button>

          <button
            type="button"
            className="mx-launch-scan-btn"
            data-testid="market-trenches-toggle"
            onClick={() => navigate('/launch?tab=discover')}
          >
            <span className="mx-launch-scan-dot" aria-hidden="true" />
            <span>{copy.discoverCta}</span>
          </button>
        </div>
      </div>
    </section>
  );
}

export default memo(MarketTrenches);
