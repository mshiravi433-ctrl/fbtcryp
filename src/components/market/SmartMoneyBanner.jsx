import { memo, useId } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { GlyphChevron } from './MarketGlyphs.jsx';

/** Small futures promotion, tuned to the swap-page ad's compact visual scale. */
function FuturesPromoBanner() {
  const { t } = useTranslation();
  const titleId = `market-futures-promo-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const cta = t('marketFuturesAd.cta');

  return (
    <section className="mx-futures-promo" aria-labelledby={titleId} data-testid="market-futures-banner" data-promo-type="futures">
      <span className="mx-futures-promo-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" fill="none" focusable="false">
          <path d="M5 25h22M9 21V14m7 7V8m7 13v-5" />
          <path d="m7 12 8-5 7 3 5-4" />
        </svg>
      </span>
      <div className="mx-futures-promo-copy">
        <span className="mx-futures-promo-eyebrow">{t('marketFuturesAd.eyebrow')}</span>
        <h2 id={titleId}>{t('marketFuturesAd.title')}</h2>
        <p>{t('marketFuturesAd.desc')}</p>
      </div>
      <svg className="mx-futures-promo-chart" viewBox="0 0 124 38" fill="none" aria-hidden="true" focusable="false">
        <path className="mx-futures-promo-grid" d="M1 9.5h122M1 19h122M1 28.5h122" />
        <path className="mx-futures-promo-candles" d="M14 10v20m-3-14h6v7h-6zM38 6v24m-3-17h6v9h-6zM62 12v18m-3-12h6v6h-6zM86 5v25m-3-18h6v11h-6zM109 9v21m-3-15h6v8h-6z" />
        <path className="mx-futures-promo-trend" d="m3 28 14-6 10 2 13-12 11 5 13-3 12 2 13-11 11 4 11-3" />
      </svg>
      <Link className="mx-futures-promo-cta" to="/perp" aria-label={cta}>
        <span>{cta}</span>
        <GlyphChevron width={14} height={14} />
      </Link>
    </section>
  );
}

export default memo(FuturesPromoBanner);
