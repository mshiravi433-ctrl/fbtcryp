import { memo, useId } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import MarketBannerArtwork, { BannerArrow } from './MarketBannerArtwork';
import { bannerCopy, useBannerMotion } from './useBannerMotion';

/** Editorial portal, not a live exchange-hours or market-status indicator. */
function SmartMoneyBanner() {
  const { t, i18n } = useTranslation();
  const titleId = useId();
  const { ref, moving } = useBannerMotion();
  const c = bannerCopy(i18n?.language || i18n?.resolvedLanguage);
  return <section ref={ref} className="mx-smart-banner mb-banner mb-world" aria-labelledby={titleId}
    data-testid="market-smart-money-banner" data-motion={moving ? 'running' : 'still'}>
    <div className="mb-portal-top"><span className="mb-eyebrow"><i />{c.world}</span><span className="mb-folio mono" dir="ltr">FBT / WORLD ATLAS</span></div>
    <div className="mb-portal-stage">
      <div className="mb-portal-copy"><span className="mb-kicker" dir="ltr">A CONNECTED PERSPECTIVE</span>
        <h2 id={titleId}>{t('marketGlobalAd.title')}</h2><p>{t('marketGlobalAd.desc')}</p>
        <div className="mb-world-topics" dir="ltr">{['FX', 'GOLD', 'INDICES', 'DXY'].map(topic => <span key={topic}>{topic}</span>)}</div>
        <Link className="mb-primary" to="/global"><span>{t('marketGlobalAd.cta')}</span><span className="mb-arrow" aria-hidden="true"><BannerArrow /></span></Link>
      </div>
      <MarketBannerArtwork kind="global" />
    </div>
    <div className="mb-atlas-footer"><span className="mb-atlas-dots" aria-hidden="true"><i /><i /><i /><i /><i /></span><span>{t('marketGlobalAd.note')}</span><span className="mb-folio mono" dir="ltr">NYC / LDN / TYO</span></div>
  </section>;
}
export default memo(SmartMoneyBanner);
