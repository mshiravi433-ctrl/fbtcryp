import { memo, useId } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { GlyphChevron } from './MarketGlyphs.jsx';

/** Compact futures invitation, styled to match the swap-page promotion. */
function SmartMoneyBanner() {
  const { t } = useTranslation();
  const titleId = `mx-futures-title-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const cta = t('marketFuturesAd.cta');

  return (
    <section
      className="mx-smart-banner mx-global-banner mx-futures-banner"
      aria-labelledby={titleId}
      data-testid="market-smart-money-banner"
      data-promo-type="futures"
    >
      <span className="mx-smart-sheen" aria-hidden="true" />
      <div className="mx-smart-main">
        <span className="mx-smart-mark mx-futures-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" focusable="false">
            <path d="M4 18.5h16M7 15V9m5 6V5m5 10v-4" />
            <path d="m5.5 7.5 5-3 5 2 4-3" />
            <circle cx="19.5" cy="3.5" r="1.5" />
          </svg>
        </span>
        <div className="mx-smart-copy">
          <span className="mx-global-eyebrow">{t('marketFuturesAd.eyebrow')}</span>
          <h2 id={titleId}>{t('marketFuturesAd.title')}</h2>
          <p>{t('marketFuturesAd.desc')}</p>
        </div>
      </div>

      <div className="mx-global-preview mx-futures-preview" aria-hidden="true">
        <span className="mx-global-preview-label">{t('marketFuturesAd.previewLabel')}</span>
        <svg viewBox="0 0 170 48" fill="none" focusable="false">
          <path className="mx-global-preview-grid" d="M1 12.5h168M1 25h168M1 37.5h168" />
          <path className="mx-futures-candle" d="M18 14v21m-4-15h8v8h-8zM48 9v24m-4-15h8v11h-8zM78 16v20m-4-12h8v7h-8zM108 8v23m-4-17h8v10h-8zM138 6v25m-4-18h8v11h-8zM158 12v22m-4-14h8v8h-8z" />
          <path className="mx-futures-trend" d="m3 35 18-7 14 4 15-11 15 6 17-8 15 4 16-12 18 5 16-7 20 3" />
        </svg>
        <span className="mx-global-preview-foot"><i aria-hidden="true" />{t('marketFuturesAd.previewFoot')}</span>
      </div>

      <Link className="mx-smart-cta" to="/perp" aria-label={cta} title={cta}>
        <span>{cta}</span>
        <GlyphChevron width={14} height={14} />
      </Link>
    </section>
  );
}

export default memo(SmartMoneyBanner);
