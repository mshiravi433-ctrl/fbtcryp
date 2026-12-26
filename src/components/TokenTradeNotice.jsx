import { useTranslation } from 'react-i18next';
import '../i18n/tokenDetail';

/** An in-flow safety brief, never an execution gate or a claimed risk verdict. */
export default function TokenTradeNotice() {
  const { t } = useTranslation();
  return (
    <aside className="coin-trade-notice" aria-labelledby="coin-safety-title" data-testid="token-trade-notice">
      <div className="coin-trade-notice-head">
        <span className="coin-trade-notice-icon" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="m12 3 9 16H3z" /><path d="M12 9v4m0 3h.01" /></svg></span>
        <div><span className="coin-studio-eyebrow">{t('tokenDetail:studio.safetyEyebrow')}</span><h3 id="coin-safety-title">{t('common.notAdviceTitle')}</h3></div>
      </div>
      <p className="coin-trade-notice-copy">{t('common.notAdvice')}</p>
      <details className="coin-trade-checklist">
        <summary>{t('tokenDetail:studio.beforeConfirm')}<span aria-hidden="true">＋</span></summary>
        <ul>{['contract', 'quote', 'finality'].map((item, index) => <li key={item}><span className="coin-trade-check-number" aria-hidden="true">0{index + 1}</span><span>{t(`tokenDetail:studio.checks.${item}`)}</span></li>)}</ul>
      </details>
    </aside>
  );
}
