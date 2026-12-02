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
 * Ultra-Modern Glassmorphic Global Intelligence Portal Banner («جهان را متصل ببین؛ هوشمندانه تصمیم بگیر»).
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
      className="mx-smart-banner mx-global-banner mx-global-flagship"
      aria-labelledby={titleId}
      data-testid="market-smart-money-banner"
    >
      <span className="mx-smart-sheen" aria-hidden="true" />
      <span className="mx-global-aurora" aria-hidden="true" />

      <svg
        className="mx-global-meridian"
        viewBox="0 0 380 180"
        fill="none"
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
      >
        <circle cx="285" cy="90" r="68" stroke="currentColor" strokeOpacity="0.14" strokeWidth="1.2" />
        <circle cx="285" cy="90" r="50" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1.3" strokeDasharray="5 5" className="mx-global-meridian-spin" />
        <circle cx="285" cy="90" r="32" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1.3" />
        <ellipse cx="285" cy="90" rx="26" ry="68" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1.2" />
        <ellipse cx="285" cy="90" rx="68" ry="26" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1.2" />
        <circle cx="235" cy="90" r="3.8" fill="#22e5f8" />
        <circle cx="285" cy="40" r="3.5" fill="#b18cfe" />
        <circle cx="317" cy="90" r="3.5" fill="#19ec9f" />
      </svg>

      <div className="mx-smart-main">
        <span className="mx-smart-mark" aria-hidden="true">
          <GlyphGlobe width={22} height={22} />
          <i className="mx-smart-ring" />
          <i className="mx-smart-radar" />
          <i className="mx-global-pulse" />
        </span>

        <div className="mx-smart-copy">
          <div className="mx-global-head-row">
            <span className="mx-global-live-badge">
              <i className="mx-global-live-dot" aria-hidden="true" />
              <span className="mono" dir="ltr">WORLD MACRO TERMINAL</span>
            </span>
            <span className="mx-global-pillars mono" dir="ltr">FX · GOLD · INDICES · DXY</span>
          </div>

          <h2 id={titleId}>{t('marketGlobalAd.title')}</h2>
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
