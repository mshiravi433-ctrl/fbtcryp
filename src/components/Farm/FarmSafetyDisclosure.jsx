import { useTranslation } from 'react-i18next';
import { IconShield } from '../Icons';
import { farmWorkspaceCopy } from '../../i18n/farmWorkspaceCopy';

/** General explanations only; action-specific transaction warnings stay in the panels. */
export default function FarmSafetyDisclosure({ t }) {
  const { i18n } = useTranslation();
  const c = farmWorkspaceCopy(i18n?.language);
  return <details className="farm-safety-disclosure" data-testid="farm-safety-disclosure">
    <summary><span className="farm-safety-icon" aria-hidden="true"><IconShield width={19} height={19} /></span>
      <span>{c.safety}</span><span className="farm-safety-chevron" aria-hidden="true">⌄</span></summary>
    <div className="farm-safety-body">
      <section><h3>{t('farm.riskDisclosureTitle')}</h3><p>{t('farm.riskDisclosure')}</p></section>
      <section id="farm-custody"><h3>{t('farm.custodyTitle')}</h3><p>{t('farm.nativeCustodyNotice')}</p></section>
    </div>
  </details>;
}
