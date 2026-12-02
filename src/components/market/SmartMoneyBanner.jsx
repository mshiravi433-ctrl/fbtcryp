import { memo, useId, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { GlyphChevron, GlyphGlobe } from './MarketGlyphs.jsx';

const WORLD_DESKS = [
  { id: 'nyc', code: 'NYC', fa: 'نیویورک', ar: 'نيويورك', en: 'New York', openUtc: 13, closeUtc: 21 },
  { id: 'ldn', code: 'LDN', fa: 'لندن', ar: 'لندن', en: 'London', openUtc: 8, closeUtc: 16 },
  { id: 'tyo', code: 'TYO', fa: 'توکیو', ar: 'طوكيو', en: 'Tokyo', openUtc: 0, closeUtc: 6 },
  { id: 'syd', code: 'SYD', fa: 'سیدنی', ar: 'سيدني', en: 'Sydney', openUtc: 22, closeUtc: 6 }
];

function isDeskOpen(desk, utcHour, utcDay) {
  if (utcDay === 0 || utcDay === 6) return false;
  if (desk.openUtc < desk.closeUtc) {
    return utcHour >= desk.openUtc && utcHour < desk.closeUtc;
  }
  return utcHour >= desk.openUtc || utcHour < desk.closeUtc;
}

/**
 * Global Macro Console Portal Banner for the Market Overview tab.
 *
 * Preserves all accessibility and structural contracts while elevating the
 * surface into a Deep Sapphire & Polar Cyan World Console portal with live
 * international session status indicators and meridian vector geometry.
 */
function SmartMoneyBanner() {
  const { t, i18n } = useTranslation();
  const titleId = `mx-global-title-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const cta = t('marketGlobalAd.cta');
  const lang = String(i18n?.resolvedLanguage || i18n?.language || 'fa').split('-')[0];
  const locale = lang === 'fa' || lang === 'ar' ? lang : 'en';

  const desks = useMemo(() => {
    const now = new Date();
    const h = now.getUTCHours();
    const d = now.getUTCDay();
    return WORLD_DESKS.map((desk) => ({
      ...desk,
      label: desk[locale] || desk.en,
      active: isDeskOpen(desk, h, d)
    }));
  }, [locale]);

  return (
    <section
      className="mx-smart-banner mx-global-banner"
      aria-labelledby={titleId}
      data-testid="market-smart-money-banner"
    >
      <span className="mx-smart-sheen" aria-hidden="true" />
      <svg
        className="mx-global-meridian"
        viewBox="0 0 360 120"
        fill="none"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <circle cx="300" cy="60" r="84" stroke="currentColor" strokeOpacity="0.14" strokeWidth="1.2" />
        <circle cx="300" cy="60" r="56" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1.2" strokeDasharray="4 4" />
        <ellipse cx="300" cy="60" rx="32" ry="84" stroke="currentColor" strokeOpacity="0.14" strokeWidth="1.1" />
        <line x1="180" y1="60" x2="360" y2="60" stroke="currentColor" strokeOpacity="0.12" strokeWidth="1" />
      </svg>

      <div className="mx-smart-main">
        <span className="mx-smart-mark" aria-hidden="true">
          <GlyphGlobe width={20} height={20} />
          <i className="mx-smart-ring" />
          <i className="mx-smart-radar" />
          <i className="mx-global-pulse" />
        </span>

        <div className="mx-smart-copy">
          <div className="mx-global-head-row">
            <span className="mx-global-kicker mono" dir="ltr">WORLD MACRO CONSOLE</span>
            <h2 id={titleId}>{t('marketGlobalAd.title')}</h2>
          </div>
          <p>{t('marketGlobalAd.desc')}</p>

          <div className="mx-global-desks" aria-hidden="true">
            {desks.map((desk) => (
              <span
                key={desk.id}
                className="mx-global-desk-pill"
                data-open={desk.active ? 'true' : 'false'}
              >
                <i className="mx-global-desk-dot" />
                <b className="mono">{desk.code}</b>
                <span>{desk.label}</span>
              </span>
            ))}
          </div>
        </div>
      </div>

      <Link className="mx-smart-cta" to="/global" aria-label={cta} title={cta}>
        <span>{cta}</span>
        <GlyphChevron width={14} height={14} />
      </Link>
    </section>
  );
}

export default memo(SmartMoneyBanner);
