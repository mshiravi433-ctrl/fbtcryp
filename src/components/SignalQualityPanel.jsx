import { useTranslation } from 'react-i18next';
import { readSignalQuality, signalLifecycle, sourceTimestamp } from '../lib/signalQuality.js';

const PROVIDERS = new Map([['coingecko', 'CoinGecko'], ['coinlore', 'CoinLore']]);

/** Quote/chart provenance, not a claim that all four evidence feeds are fresh. */
export default function SignalQualityPanel({ signal, now = Date.now() }) {
  const { t, i18n } = useTranslation();
  if (!signal || signal.status !== 'READY') return null;
  const quality = readSignalQuality(signal, now);
  const lifecycle = signalLifecycle(signal, { now });
  const time = (value) => {
    const stamp = sourceTimestamp(value);
    return stamp == null ? t('signals.quality.unknownTime') : new Date(stamp).toLocaleString(i18n.language);
  };
  const age = (source) => source.ageMs == null ? t('signals.quality.unknownTime')
    : t('signals.quality.ageMinutes', { n: Math.floor(source.ageMs / 60_000) });
  return (
    <aside className={`sic-quality sic-quality--${quality.state}`} data-testid="signal-quality" data-quality-state={quality.state} aria-label={t('signals.quality.title')}>
      <div className="sic-quality-head">
        <strong>{t('signals.quality.title')}</strong>
        <span>{t(`signals.quality.state.${quality.state}`)}</span>
      </div>
      <dl className="sic-quality-times">
        <div><dt>{t('signals.quality.provider')}</dt><dd>{PROVIDERS.get(signal.coin?.marketProvider) || t('signals.quality.unknownProvider')}</dd></div>
        <div><dt>{t('signals.quality.quote')}</dt><dd title={time(quality.quote.asOf)}>{age(quality.quote)} · {t(`signals.quality.state.${quality.quote.state}`)}</dd></div>
        <div><dt>{t('signals.quality.series')}</dt><dd title={time(quality.series.asOf)}>{age(quality.series)} · {t(`signals.quality.state.${quality.series.state}`)}</dd></div>
        <div><dt>{t('signals.quality.generated')}</dt><dd>{time(signal.at)}</dd></div>
        <div><dt>{t('signals.quality.lifecycle.title')}</dt><dd>{t(`signals.quality.lifecycle.${lifecycle.state}`)}</dd></div>
        {lifecycle.expiresAt != null && <div><dt>{t('signals.quality.expires')}</dt><dd>{time(lifecycle.expiresAt)}</dd></div>}
      </dl>
      {Number.isFinite(signal.consensus?.measured) && <p>{t('signals.quality.coverage', { n: signal.consensus.measured })}</p>}
      {(quality.state !== 'fresh' || ['expired', 'invalidated'].includes(lifecycle.state)) && <p className="sic-quality-warning">{t('signals.quality.alertsHeld')}</p>}
      <p>{t('signals.quality.hint')}</p>
    </aside>
  );
}
