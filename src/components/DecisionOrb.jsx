import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { isRtl } from '../i18n/languages';
import { marketDecision } from '../lib/marketDecision';
import { useSharedClock } from '../hooks/useSharedClock';
import { GlyphRisk, GlyphTrendUp, GlyphTrendDown, GlyphInfo } from './market/MarketGlyphs.jsx';
import '../styles/decision-orb.css';

/** Persistent market edge handle. Dismissal folds the rail, never its launcher. */
const PULSE_MARKS = { risk: GlyphRisk, buy: GlyphTrendUp, sell: GlyphTrendDown };
const AUTO_DISMISS_MS = 20_000;

export default function DecisionOrb({ coins = [], updatedAt = 0, unavailable = false, onOpenChange }) {
  const { t, i18n } = useTranslation();

  /* The document direction is the single source of truth (i18n/index.js sets
     it on <html>); reading the language is what makes this component re-render
     — and therefore re-mirror — the moment it changes. */
  const lang = String(i18n.resolvedLanguage || i18n.language || 'fa').split('-')[0];
  const rtl = isRtl(lang);

  const [open, setOpen] = useState(false);
  const toggleRef = useRef(null);

  const metrics = useMemo(() => marketDecision(coins), [coins]);

  // Freshness updates only while the readings are expanded.
  const freshnessNow = useSharedClock(15000, open);
  const stale = unavailable || !updatedAt || freshnessNow - updatedAt > 120000;

  /* Report the open state so the page can reserve room beside the rail. */
  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);

  const dismiss = useCallback(({ restoreFocus = false } = {}) => {
    setOpen(false);
    if (restoreFocus) toggleRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return undefined;

    /* ── the 20-second budget ───────────────────────────────────────────── */
    const budget = window.setTimeout(() => dismiss(), AUTO_DISMISS_MS);

    /* ── a tap anywhere else ───────────────────────────────────────────── */
    const onPointerDown = (event) => {
      const target = event.target;
      if (target instanceof Element && target.closest('.dor')) return;
      dismiss();
    };
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      dismiss({ restoreFocus: true });
    };

    /*
     * `capture` so the dismissal wins before the tapped row's own handler
     * navigates: the instrument goes away AND the tap still does what it
     * looked like it would do. Nothing is swallowed.
     */
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(budget);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, dismiss]);

  const onToggle = useCallback(() => setOpen(value => !value), []);

  if (typeof document === 'undefined') return null;

  const value = (metric) => (stale ? null : metric.value);

  return createPortal(
    <aside
      className={`dor${open ? ' is-open' : ''}`}
      data-side={rtl ? 'end' : 'start'}
      dir={rtl ? 'rtl' : 'ltr'}
      aria-label={t('market.pulse.title')}
    >
      <button
        ref={toggleRef}
        className="dor-toggle"
        type="button"
        aria-label={open ? t('market.pulse.close') : t('market.pulse.open')}
        aria-expanded={open}
        aria-controls="market-decision-rail"
        onClick={onToggle}
      >
        {/*
          The chevron is drawn, not typed: a text «‹/›» is at the mercy of the
          font's bidi mirroring, which flipped it twice in Farsi. One path,
          rotated by CSS for the open state and by direction for the side.
        */}
        <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" focusable="false">
          <path d="M9 5.5 15.5 12 9 18.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      <div id="market-decision-rail" className="dor-rail" hidden={!open}>
        <span className="dor-caption">{t('market.pulse.caption')}</span>
        {metrics.map((metric) => {
          const v = value(metric);
          const label = t(`market.pulse.metric.${metric.key}`);
          return (
            <div className="dor-metric" key={metric.key} title={t('market.pulse.metricTitle', { label, count: metric.count })}>
              <span
                className="dor-ring"
                style={{ '--ring-color': metric.color, '--ring-value': `${v === null ? 0 : Math.min(100, v)}%` }}
                aria-hidden="true"
              >
                {(() => {
                  const Mark = PULSE_MARKS[metric.key] || GlyphRisk;
                  return <Mark width={15} height={15} />;
                })()}
              </span>
              <strong dir="ltr">{v === null ? '—' : `${v.toFixed(1)}%`}</strong>
              <span className="dor-label">{label}</span>
            </div>
          );
        })}
        <span className="dor-status" role="status">{stale ? t('market.pulse.stale') : t('market.pulse.live')}</span>
        <details className="dor-info">
          <summary aria-label={t('market.pulse.method')}>
            <GlyphInfo width={13} height={13} />
          </summary>
          <p>{t('market.pulse.explanation', { moves: metrics[1].count, ranges: metrics[0].count })}</p>
        </details>
      </div>
    </aside>,
    document.body
  );
}
