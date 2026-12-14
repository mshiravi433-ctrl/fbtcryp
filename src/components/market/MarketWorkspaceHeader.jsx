import { memo } from 'react';
import { useTranslation } from 'react-i18next';

const COPY = {
  fa: { title: 'بازار', sub: 'نمای بزرگ‌تر بازار. جزئیات دقیق‌تر دارایی‌ها.', desk: 'فضای کشف و تحلیل' },
  ar: { title: 'السوق', sub: 'رؤية أوسع للسوق. تفاصيل أدق للأصول.', desk: 'مساحة الاكتشاف والتحليل' },
  en: { title: 'Market', sub: 'The bigger picture. A closer look at every asset.', desk: 'Discover & understand' }
};
function MarketWorkspaceHeader() {
  const { i18n } = useTranslation();
  const lang = String(i18n.resolvedLanguage || i18n.language || 'en').split('-')[0];
  const copy = COPY[lang] || COPY.en;
  return <header className="mw-heading" data-testid="market-workspace-heading">
    <div className="mw-heading-main"><span className="mw-emblem" aria-hidden="true"><svg viewBox="0 0 32 32" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"><path d="m5 22 7-8 5 4 10-12M20 6h7v7" /><path d="M5 9v18h22" opacity=".35" /><circle cx="12" cy="14" r="2" fill="currentColor" stroke="none" /></svg></span><div><span className="mw-overline">{copy.desk}</span><h1>{copy.title}<span className="mw-wordmark" dir="ltr" aria-hidden="true">/ FBT</span></h1></div></div>
    <p>{copy.sub}</p>
  </header>;
}
export default memo(MarketWorkspaceHeader);
