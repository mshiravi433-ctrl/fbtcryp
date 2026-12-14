import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconShield, IconSwap, IconWallet } from './Icons';
import { useTelegram } from '../context/TelegramContext';

/** One disclosure for all bridge modes. Transaction-blocking errors stay by
 * their action; general guidance is collected here, never discarded. */
export default function BridgeSafetyCenter() {
  const { t } = useTranslation();
  const { haptic } = useTelegram();
  const [open, setOpen] = useState(false);
  const contentId = useId();
  const items = [
    { key: 'what', Icon: IconSwap },
    { key: 'risk', Icon: IconShield },
    { key: 'trust', Icon: IconWallet }
  ];
  return (
    <section className={`brg-safety-center${open ? ' is-open' : ''}`} aria-label={t('bridge.safetyCenter.title')}>
      <button type="button" className="brg-safety-toggle" aria-expanded={open} aria-controls={contentId}
        onClick={() => { haptic?.('select'); setOpen(value => !value); }}>
        <span className="brg-safety-emblem" aria-hidden="true"><IconShield width={23} height={23} /></span>
        <span className="brg-safety-copy">
          <span className="brg-safety-kicker">{t('bridge.safetyCenter.title')}</span>
          <strong>{t('bridge.trustTitle')}</strong>
          <span className="brg-safety-caption">{t('bridge.safetyCenter.caption')}</span>
        </span>
        <span className="brg-safety-plus" aria-hidden="true">{open ? '−' : '+'}</span>
      </button>
      <div id={contentId} hidden={!open} className="brg-safety-content">
        {open && items.map(({ key, Icon }, index) => (
          <article className={`brg-safety-item brg-safety-item--${key}`} key={key}>
            <span className="brg-safety-item-icon" aria-hidden="true"><Icon width={18} height={18} /></span>
            <div><h3>{t(`bridge.${key}Title`)}</h3><p>{t(`bridge.${key}Body`)}</p></div>
            <span className="brg-safety-number" aria-hidden="true">0{index + 1}</span>
          </article>
        ))}
      </div>
      <div className="brg-safety-footer"><span aria-hidden="true">↳</span>{t('bridge.safetyCenter.footnote')}</div>
    </section>
  );
}
