import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FEE_BPS } from '../lib/feeBps.js';
import { scenarioNumber, signalEconomics } from '../lib/signalEconomics.js';
import { calibrateSignals } from '../lib/signalCalibration.js';
import { evaluateSignalPath, selectSignalSnapshot } from '../lib/signalPath.js';
import { readCalibrationHistory } from '../lib/signalStore.js';
import english from '../i18n/signalsResearch.en.json';
import { DAY_MS } from '../lib/signalTime.js';

const number = (v, digits = 2) => Number.isFinite(v) ? v.toLocaleString(undefined, { maximumFractionDigits: digits }) : '—';

export default function SignalResearchTools({ signal, history = [], chart = [], intervalDays, now }) {
  const { t: translate } = useTranslation();
  // Route-local English fallbacks: no first-paint download for closed research.
  // Other locales keep their normal translations; partial locales use these
  // defaults through i18next, preserving interpolation and plural handling.
  const t = (key, options) => {
    const path = key.replace(/^signals\.finish\./, '').split('.');
    const fallback = path.reduce((value, part) => value?.[part], english);
    return translate(key, { ...options, defaultValue: fallback });
  };
  const [costs, setCosts] = useState({ platformBps: String(FEE_BPS), venueBps: '', slippageBps: '', spreadBps: '', impactBps: '', entryGasUsd: '', exitGasUsd: '', carryUsd: '', notionalUsd: '' });
  const [paperShort, setPaperShort] = useState(false);
  const direction = signal?.tradeDirection;
  const economics = useMemo(() => signalEconomics({ targetPct: signal?.targetPct, stopPct: signal?.stopPct, direction,
    mode: direction === 'up' ? 'spot-long' : paperShort ? 'paper-short' : 'direction-only', notionalUsd: costs.notionalUsd, costs }), [signal, direction, paperShort, costs]);
  // Archive is read only when this lazy component mounts / outcomes change.
  const archive = useMemo(() => readCalibrationHistory(), [history]);
  const calibration = useMemo(() => calibrateSignals([...archive, ...history.filter((r) => !archive.some((a) => a.id === r.id))], {
    coinId: signal?.coin?.id, horizon: signal?.timeframe, direction, score: signal?.confidence, modelVersion: signal?.modelVersion, now
  }), [archive, history, signal?.coin?.id, signal?.timeframe, direction, signal?.confidence, signal?.modelVersion, now]);
  const snapshot = useMemo(() => selectSignalSnapshot(history, {
    coinId: signal?.coin?.id, horizon: signal?.timeframe, direction, modelVersion: signal?.modelVersion, now
  }), [history, signal?.coin?.id, signal?.timeframe, direction, signal?.modelVersion, now]);
  const path = useMemo(() => evaluateSignalPath(snapshot, chart, { intervalMs: intervalDays * DAY_MS, now }), [snapshot, chart, intervalDays, now]);
  return (
    <div className="sic-research" data-testid="signal-research">
      <section>
        <h3>{t('signals.finish.costTitle')}</h3>
        <p>{t('signals.finish.costHint')}</p>
        <p>{t('signals.finish.feeHint', { bps: FEE_BPS })}</p>
        {direction === 'down' && <label className="sic-paper-short"><input type="checkbox" checked={paperShort} onChange={(e) => setPaperShort(e.target.checked)} />{t('signals.finish.paperShort')}</label>}
        <div className="sic-cost-inputs">{['notionalUsd', 'platformBps', 'venueBps', 'slippageBps', 'spreadBps', 'impactBps', 'entryGasUsd', 'exitGasUsd', ...(paperShort && direction === 'down' ? ['carryUsd'] : [])].map((key) => (
          <label key={key}>{t(`signals.finish.costField.${key}`)}<input type="number" min="0" step="any" value={costs[key]} aria-invalid={costs[key] !== '' && scenarioNumber(costs[key]) == null} onChange={(e) => setCosts((old) => ({ ...old, [key]: e.target.value }))} /></label>
        ))}</div>
        <p data-testid="cost-status">{t(`signals.finish.costStatus.${economics.status}`)}</p>
        <dl className="sic-quality-times">
          <div><dt>{t('signals.finish.grossRatio')}</dt><dd>{number(economics.grossRatio)}</dd></div>
          <div><dt>{t('signals.finish.targetCost')}</dt><dd>{number(economics.targetCostUsd)}</dd></div>
          <div><dt>{t('signals.finish.netReward')}</dt><dd>{number(economics.netRewardUsd)}</dd></div>
          <div><dt>{t('signals.finish.netRisk')}</dt><dd>{number(economics.netRiskUsd)}</dd></div>
          <div><dt>{t('signals.finish.netRatio')}</dt><dd data-testid="net-ratio">{number(economics.netRatio)}</dd></div>
          <div><dt>{t('signals.finish.breakEven')}</dt><dd>{number(economics.breakEvenWinRate)}{economics.breakEvenWinRate != null ? '%' : ''}</dd></div>
        </dl>
      </section>
      <section>
        <h3>{t('signals.finish.calibrationTitle')}</h3>
        <p>{t('signals.finish.calibrationHint')}</p>
        <p data-testid="calibration-status">{t(`signals.finish.calibrationStatus.${calibration.status}`)}</p>
        <p>{t('signals.finish.sampleCounts', { train: calibration.train, test: calibration.scored, independent: calibration.independent, flat: calibration.flat, purged: calibration.purged })}</p>
        <dl className="sic-quality-times">
          <div><dt>{t('signals.finish.calibrated')}</dt><dd>{number(calibration.probability)}{calibration.probability != null ? '%' : ''}</dd></div>
          <div><dt>{t('signals.finish.holdoutRate')}</dt><dd>{number(calibration.holdoutHitRate)}{calibration.holdoutHitRate != null ? '%' : ''}</dd></div>
          <div><dt>{t('signals.finish.interval')}</dt><dd>{calibration.interval ? `${number(calibration.interval.low)}–${number(calibration.interval.high)}%` : '—'}</dd></div>
          <div><dt>{t('signals.finish.brier')}</dt><dd>{number(calibration.brier, 4)} / {number(calibration.baselineBrier, 4)}</dd></div>
          <div><dt>{t('signals.finish.walk')}</dt><dd>{number(calibration.walkForward.brier, 4)} / {number(calibration.walkForward.baselineBrier, 4)} · n={calibration.walkForward.samples}</dd></div>
        </dl>
        {calibration.status === 'evaluated' && <table className="sic-table"><caption>{t('signals.finish.reliability')}</caption><thead><tr>{['band', 'predicted', 'observed', 'samples'].map((key) => <th key={key}>{t(`signals.finish.reliabilityField.${key}`)}</th>)}</tr></thead><tbody>{calibration.reliability.map((bin, i) => <tr key={i}><td>{['0–49', '50–64', '65–79', '80–100'][i]}</td><td>{number(bin.predicted)}</td><td>{number(bin.observed)}</td><td>{bin.test}</td></tr>)}</tbody></table>}
      </section>
      <section>
        <h3>{t('signals.finish.pathTitle')}</h3>
        <p>{t('signals.finish.pathHint')}</p>
        <p>{snapshot ? t('signals.finish.pathSnapshot', { symbol: snapshot.symbol, time: new Date(snapshot.ts).toLocaleString() }) : t('signals.finish.noSnapshot')}</p>
        <p data-testid="path-status">{t(`signals.finish.pathStatus.${path.status}`)}</p>
        {path.status === 'evaluated' && <p>{t(`signals.finish.exit.${path.exit}`)} · {number(path.grossDirectionalPct)}% · {new Date(path.exitAt).toLocaleString()}</p>}
        <p>{t('signals.finish.pathSamples', { n: path.samples, dd: number(path.observedMaxDrawdownPct) })}</p>
      </section>
    </div>
  );
}
