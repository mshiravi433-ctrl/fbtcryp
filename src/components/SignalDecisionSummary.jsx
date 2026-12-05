import { useTranslation } from 'react-i18next';
import { classKey } from '../lib/signalEngine.js';
import { readSignalQuality } from '../lib/signalQuality.js';

export default function SignalDecisionSummary({ signal, now }) {
  const { t } = useTranslation();
  if (signal?.status !== 'READY') return null;
  const quality = readSignalQuality(signal, now);
  const state = quality.state !== 'fresh' ? 'wait' : signal.consensus?.conflict ? 'conflict'
    : ['WATCH', 'AVOID', 'HIGH_RISK'].includes(signal.classification) ? 'watch' : 'review';
  const direction = signal.tradeDirection ?? (signal.score > 0 ? 'up' : signal.score < 0 ? 'down' : 'flat');
  return (
    <section className="sic-decision" data-testid="signal-decision" data-decision={state}>
      <div className="sic-quality-head"><strong>{t(classKey(signal.classification))}</strong><span>{t(`signals.finish.decision.${state}`)}</span></div>
      <p>{t(`signals.intel.direction.${direction}`)} · {t('signals.intel.card.timeframeLabel', { d: signal.timeframe })} · {t('signals.finish.evidenceScore')}: {signal.confidence}/100</p>
      <ol>{(signal.reasons || []).slice(0, 3).map((reason) => <li key={reason}>{t(`signals.intel.early.${reason}`)}</li>)}</ol>
      {signal.consensus?.conflict && <p className="sic-quality-warning">{t('signals.finish.conflictHint')}</p>}
      <div className="sic-decision-levels">
        <span>{t('signals.intel.card.target')}: <b>{Number.isFinite(signal.target) ? `$${signal.target.toLocaleString(undefined, { maximumSignificantDigits: 7 })}` : '—'}</b></span>
        <span>{t('signals.intel.card.stop')}: <b>{Number.isFinite(signal.stop) ? `$${signal.stop.toLocaleString(undefined, { maximumSignificantDigits: 7 })}` : '—'}</b></span>
      </div>
    </section>
  );
}
