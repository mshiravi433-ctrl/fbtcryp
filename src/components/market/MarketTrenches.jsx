import { memo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IconRocket } from '../Icons.jsx';
import { BannerArrow } from './MarketBannerArtwork';
import LaunchStudioArtwork from './LaunchStudioArtwork';
import '../../styles/market-launch-forge.css';
import { bannerCopy, useBannerMotion } from './useBannerMotion';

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
    title: 'ساخت، عرضه و کشف؛ از ایده تا توکن',
    sub: 'شبکه را انتخاب کن، تنظیمات عرضه را بساز و پیش از امضا جزئیات ساخت توکن را بررسی کن.',
    createCta: 'ساخت و لانچ توکن',
    discoverCta: 'کشف لانچ‌های جدید',
    featBurn: 'بررسی تنظیمات عرضه',
    featNoCode: 'دیپلوی بدون کدنویسی',
    featInstant: 'کشف توکن‌های جدید'
  },
  ar: {
    badge: 'استوديو إطلاق العملات',
    kicker: 'FBT LAUNCHPAD STUDIO',
    title: 'حوّل فكرتك إلى توكن',
    sub: 'اختر الشبكة واضبط العرض وراجع تفاصيل إنشاء التوكن قبل التوقيع.',
    createCta: 'إنشاء وإطلاق توكن',
    discoverCta: 'استكشاف الإطلاقات',
    featBurn: 'مراجعة إعدادات العرض',
    featNoCode: 'نشر بدون كود',
    featInstant: 'اكتشاف توكنات جديدة'
  },
  en: {
    badge: 'Multi-Chain Launchpad Studio',
    kicker: 'FBT LAUNCHPAD STUDIO',
    title: 'Give your next idea a token.',
    sub: 'Choose a network, shape the supply and review token creation details before you sign.',
    createCta: 'Create & Launch Token',
    discoverCta: 'Discover Launches',
    featBurn: 'Review supply settings',
    featNoCode: 'Zero-Code Studio',
    featInstant: 'Discover new tokens'
  }
};

/**
 * MarketTrenches — Glassmorphic Multi-Chain Token Launchpad Showcase.
 * Mounted inside the «توکن» (`tokens`) tab of `Market.jsx`.
 */
function MarketTrenches() {
  const { i18n } = useTranslation();
  const navigate = useNavigate();
  const { ref, moving } = useBannerMotion();
  const lang = String(i18n?.language || i18n?.resolvedLanguage || 'fa').split('-')[0];
  const locale = lang === 'fa' || lang === 'ar' ? lang : 'en';
  const copy = LAUNCH_COPY[locale];
  const c = bannerCopy(locale);
  return <section ref={ref} className="mx-trenches mb-banner mb-launch mb-launch-forge" data-testid="market-trenches" data-motion={moving ? 'running' : 'still'} aria-label={copy.badge}>
    <div className="mb-portal-top"><span className="mb-eyebrow"><i />{c.launch}</span><span className="mb-folio mono" dir="ltr">FBT / LAUNCH STUDIO</span></div>
    <div className="forge-marquee" aria-hidden="true"><span>CREATE</span><i /><span>LAUNCH</span><i /><span>DISCOVER</span><span className="forge-marquee-index">01 / ∞</span></div>
    <div className="mb-portal-stage">
      <div className="mb-portal-copy"><span className="mb-kicker" dir="ltr">THE NEXT WAVE STARTS WITH YOU</span><h3>{copy.title}</h3><p>{copy.sub}</p>
        <div className="mb-chains" aria-label={copy.badge}>{LAUNCH_NETWORKS.map(network => <span key={network.id} title={network.label} className="mb-chain"><i style={{ background: network.accent }} /><span dir="ltr">{network.short}</span></span>)}</div>
        <div className="mb-portal-actions"><button type="button" className="mb-primary" data-testid="market-trenches-launch-link" onClick={() => navigate('/launch')}><IconRocket width={16} height={16} aria-hidden="true" /><span>{copy.createCta}</span><span className="mb-arrow" aria-hidden="true"><BannerArrow /></span></button>
          <button type="button" className="mb-secondary" data-testid="market-trenches-toggle" onClick={() => navigate('/launch?tab=discover')}>{copy.discoverCta}<span aria-hidden="true"><BannerArrow /></span></button></div>
      </div>
      <LaunchStudioArtwork />
    </div>
    <div className="mb-portal-bottom">{[copy.featNoCode, copy.featBurn, copy.featInstant].map((label, i) => <span key={label}><b className="mono" aria-hidden="true">0{i + 1}</b>{label}</span>)}</div>
  </section>;
}
export default memo(MarketTrenches);
