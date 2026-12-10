import useSignalRevisionText from './useSignalRevisionText.js';
import { useTranslation } from 'react-i18next';
import { classKey } from '../lib/signalEngine.js';
import { readSignalQuality } from '../lib/signalQuality.js';

export default function SignalDecisionSummary({ signal, now }) {
  const { t } = useTranslation();
  const text = useSignalRevisionText();
  if (signal?.status !== 'READY') return null;
  const quality = readSignalQuality(signal, now);
  const state = quality.state !== 'fresh' ? 'wait' : signal.consensus?.conflict ? 'conflict'
    : ['WATCH', 'AVOID', 'HIGH_RISK'].includes(signal.classification) ? 'watch' : 'review';
  const direction = signal.tradeDirection ?? (signal.score > 0 ? 'up' : signal.score < 0 ? 'down' : 'flat');
  return (
    <details key={`${signal.coin?.id}:${signal.timeframe}:${direction}`} className="sic-decision sic-decision-disclosure" data-testid="signal-decision" data-decision={state}>
      <summary>
        <span className="sic-decision-badge">{t(classKey(signal.classification))}</span>
        <span className="sic-decision-caption">{t(`signals.finish.decision.${state}`)}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
      </summary>
      <div className="sic-decision-body"><p>{t(`signals.intel.direction.${direction}`)} · {t('signals.intel.card.timeframeLabel', { d: signal.timeframe })} · {t('signals.finish.evidenceScore')}: {signal.confidence}/100</p>
      <ol>{(signal.reasons || []).slice(0, 3).map((reason) => <li key={reason}>{t(`signals.intel.early.${reason}`)}</li>)}</ol>
      {signal.consensus?.conflict && <p className="sic-quality-warning">{t('signals.finish.conflictHint')}</p>}
      {Number.isFinite(signal.target) && Number.isFinite(signal.stop) ? <div className="sic-decision-levels">
        <span>{t('signals.intel.card.target')}: <b>{Number.isFinite(signal.target) ? `$${signal.target.toLocaleString(undefined, { maximumSignificantDigits: 7 })}` : '—'}</b></span>
        <span>{t('signals.intel.card.stop')}: <b>{Number.isFinite(signal.stop) ? `$${signal.stop.toLocaleString(undefined, { maximumSignificantDigits: 7 })}` : '—'}</b></span>
      </div> : <p role="note">{text('noLevels')}</p>}
      </div>
    </details>
  );
}
