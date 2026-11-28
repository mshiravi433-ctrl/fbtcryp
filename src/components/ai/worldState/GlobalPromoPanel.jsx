import { useId } from 'react';
import { Link } from 'react-router-dom';
import './global-promo-panel.css';

/** A Global-only, first-party transition from macro context back to the market. */
export default function GlobalPromoPanel({ L, isPersian }) {
  const titleId = `global-promo-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const label = isPersian ? 'نمای کلی بازار' : 'Market overview';
  const cta = isPersian ? 'بازگشت به بازار' : 'Back to markets';

  return (
    <aside className="global-promo" aria-labelledby={titleId} data-testid="global-promo-panel">
      <div className="global-promo-art" aria-hidden="true">
        <span className="global-promo-orbit global-promo-orbit--one" />
        <span className="global-promo-orbit global-promo-orbit--two" />
        <span className="global-promo-globe"><i /><i /><i /><b /></span>
        <span className="global-promo-spark global-promo-spark--one" />
        <span className="global-promo-spark global-promo-spark--two" />
      </div>
      <div className="global-promo-copy">
        <span className="global-promo-eyebrow"><i />{label}</span>
        <h2 id={titleId}>{L('از تصویر کلان، به نبض بازار برس', 'From the macro picture to the market pulse')}</h2>
        <p>{L(
          'نمای جهانی را با قیمت‌ها و دارایی‌های زنده کنار هم ببین؛ بدون تبلیغ شخص ثالث و بدون عددسازی.',
          'Pair the global view with live prices and assets — with no third-party ads and no invented figures.'
        )}</p>
      </div>
      <Link className="global-promo-cta" to="/" aria-label={cta}>
        <span>{cta}</span>
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      </Link>
    </aside>
  );
}
