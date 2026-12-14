import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconShield, IconCheck, IconWallet } from './Icons';
import { useTelegram } from '../context/TelegramContext';

const SCAMS = ['reversal', 'thirdParty', 'offPlatform', 'overpay'];

/** General education is one disclosure. Address errors, provider failures,
 * stale quotes and irreversible-action warnings remain next to their action. */
export default function P2PSafetyCenter({ mode = 'market' }) {
  const { t } = useTranslation();
  const { haptic } = useTelegram();
  const [open, setOpen] = useState(false);
  const id = useId();
  const market = mode === 'market';
  return (
    <section className={`p2p-safety-hub${open ? ' is-open' : ''}`} aria-label={t('p2p.safetyHeading')}>
      <button className="p2p-safety-trigger" type="button" aria-expanded={open} aria-controls={id}
        onClick={() => { haptic?.('select'); setOpen(value => !value); }}>
        <span className="p2p-safety-seal" aria-hidden="true"><IconShield width={22} height={22} /></span>
        <span className="p2p-safety-label"><span>{t('p2p.studio.safetyKicker')}</span><strong>{t('p2p.safetyHeading')}</strong><small>{t(market ? 'p2p.escrowBadge' : 'p2p.otcBadge')}</small></span>
        <span className="p2p-safety-expand" aria-hidden="true">{open ? '−' : '+'}</span>
      </button>
      <div className="p2p-safety-body" id={id} hidden={!open}>
        {open && (market ? <>
          <article className="p2p-disclosure"><IconWallet width={18} height={18} aria-hidden="true" /><div><h3>{t('p2p.escrowTitle')}</h3><p>{t('p2p.escrowBody')}</p></div></article>
          <article className="p2p-disclosure"><IconShield width={18} height={18} aria-hidden="true" /><div><h3>{t('p2p.scamsTitle')}</h3><p>{t('p2p.scamsIntro')}</p>
            <ol className="p2p-scam-guide">{SCAMS.map(key => <li key={key}><h4>{t(`p2p.scam.${key}.title`)}</h4><p>{t(`p2p.scam.${key}.body`)}</p></li>)}</ol>
          </div></article>
          <article className="p2p-disclosure"><IconCheck width={18} height={18} aria-hidden="true" /><div><h3>{t('p2p.cashTitle')}</h3><p>{t('p2p.cashBody')}</p></div></article>
          <article className="p2p-disclosure p2p-disclosure--custody"><IconShield width={18} height={18} aria-hidden="true" /><div><h3>{t('p2p.noticeTitle')}</h3><p>{t('p2p.notice')}</p></div></article>
        </> : <article className="p2p-disclosure"><IconCheck width={18} height={18} aria-hidden="true" /><div><h3>{t('p2p.stepsTitle')}</h3><p>{t('p2p.stepsHint')}</p><ol className="p2p-transfer-guide">{['s1', 's2', 's3', 's4', 's5'].map(key => <li key={key}>{t(`p2p.step.${key}`)}</li>)}</ol></div></article>)}
      </div>
      <p className="p2p-safety-baseline"><IconShield width={12} height={12} aria-hidden="true" />{t(market ? 'p2p.studio.marketBoundary' : 'p2p.otcFact.escrow')}</p>
    </section>
  );
}
