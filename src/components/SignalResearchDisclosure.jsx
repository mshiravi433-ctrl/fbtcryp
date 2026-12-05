import { lazy, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import SectionGuard from './SectionGuard.jsx';
const Tools = lazy(() => import('./SignalResearchTools.jsx'));

/** Closed by default: no calibration, archive parsing or path walk until open. */
export default function SignalResearchDisclosure(props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const key = `${props.signal?.coin?.id}:${props.signal?.timeframe}:${props.signal?.tradeDirection}`;
  return <details className="sic-research-toggle" onToggle={(e) => setOpen(e.currentTarget.open)}>
    <summary>{t('signals.finish.toolsTitle')}</summary>
    {open && <SectionGuard resetKey={key}><Suspense fallback={<p>{t('common.loading')}</p>}><Tools key={key} {...props} /></Suspense></SectionGuard>}
  </details>;
}
