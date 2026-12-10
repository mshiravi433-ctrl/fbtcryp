import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { useStill } from './AnimatedIcon';
import { orderExperienceCopy } from '../i18n/orderExperienceCopy.js';

/**
 * Order workspace summary. Counts and bar distances come from stored orders,
 * not a claim that a venue or a background watcher is connected. The create
 * action only opens setup: it never signs or submits a transaction.
 * The beacon remains offline SVG with reduced-motion support in the CSS.
 */

/** A bar's height, in percent, from how far its order is from its target. */
function barHeight(distancePct) {
  if (!Number.isFinite(distancePct)) return 34;
  /* Close to the target → tall. 40% away or further → the floor. */
  const closeness = Math.max(0, Math.min(1, 1 - Math.abs(distancePct) / 40));
  return Math.round(18 + closeness * 74);
}

const OrdersHero = memo(function OrdersHero({
  watching = 0,
  ready = 0,
  queuedUsd = null,
  bars = [],
  onCreate
}) {
  const { t, i18n } = useTranslation();
  const c = orderExperienceCopy(i18n?.language);
  const still = useStill();

  const armed = ready > 0;
  /* One bar per order, at most 14: past that the strip stops reading as a
     count and starts reading as a texture. */
  const strip = Array.isArray(bars) ? bars.slice(0, 14) : [];
  const empty = strip.length === 0;

  return (
    <section
      className={`ordx-hero${armed ? ' is-armed' : ''}${still ? ' is-still' : ''}`}
      data-testid="orders-hero"
      data-armed={armed ? 'true' : 'false'}
      aria-label={c.title}
    >
      <span className="ordx-orb ordx-orb-a" aria-hidden="true" />
      <span className="ordx-orb ordx-orb-b" aria-hidden="true" />
      <span className="ordx-sheen" aria-hidden="true" />

      <div className="ordx-head">
        {/* ─── THE BEACON ───────────────────────────────────────────────────
            Inline SVG, ~1.6 KB, no request and no icon font — the same rule
            every other illustration in this app follows, and the reason the
            card cannot break when an icon CDN is unreachable (which, for a
            large part of this audience, it is). */}
        <span className="ordx-beacon" aria-hidden="true">
          <svg viewBox="0 0 72 72" fill="none" focusable="false">
            <defs>
              <linearGradient id="ordxCore" x1="0" y1="1" x2="1" y2="0">
                <stop offset="0%" stopColor="#00e5ff" />
                <stop offset="100%" stopColor="#7c4dff" />
              </linearGradient>
              <linearGradient id="ordxSweep" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#00ff9d" stopOpacity="0.85" />
                <stop offset="100%" stopColor="#00e5ff" stopOpacity="0.15" />
              </linearGradient>
              <radialGradient id="ordxHalo" cx="0.5" cy="0.5" r="0.5">
                <stop offset="0%" stopColor="#00e5ff" stopOpacity="0.34" />
                <stop offset="100%" stopColor="#00e5ff" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* the dish: a soft radial halo, drawn — never blurred */}
            <circle cx="36" cy="36" r="33" fill="url(#ordxHalo)" />
            {/* three range rings, the outer one dashed and turning */}
            <circle cx="36" cy="36" r="30" stroke="currentColor" strokeOpacity="0.12" strokeWidth="1" />
            <circle className="ordx-ring-dash" cx="36" cy="36" r="23" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1" strokeDasharray="2.5 6" strokeLinecap="round" />
            <circle cx="36" cy="36" r="16" stroke="currentColor" strokeOpacity="0.1" strokeWidth="1" />

            {/* the sweep — one arm, turning. `transform-origin` is set in CSS
                in user units so it rotates about the dish centre, not the
                SVG box (which is what silently offsets every rotating icon
                drawn this way). */}


            {/* the pulse: an expanding ring, opacity only */}
            <circle className="ordx-pulse" cx="36" cy="36" r="16" stroke="#00ff9d" strokeWidth="1.2" fill="none" />

            {/* the core. Hollow while nothing is armed, filled when one is. */}
            <circle className="ordx-core-halo" cx="36" cy="36" r="11" fill="#00ff9d" fillOpacity="0.12" />
            <circle
              className="ordx-core"
              cx="36" cy="36" r="7.4"
              fill={armed ? 'url(#ordxCore)' : 'none'}
              stroke="url(#ordxCore)"
              strokeWidth="1.8"
            />
            <circle className="ordx-core-dot" cx="36" cy="36" r="2.4" fill={armed ? '#04121a' : '#00ff9d'} />

            {/* the target crosshair, four ticks that never move: the levels the
                sweep is looking for */}
            <g stroke="currentColor" strokeOpacity="0.32" strokeWidth="1.4" strokeLinecap="round">
              <path d="M36 3.5v4" />
              <path d="M36 64.5v4" />
              <path d="M3.5 36h4" />
              <path d="M64.5 36h4" />
            </g>
          </svg>
          {/* Rotate a full-size HTML layer, not an asymmetric SVG bounding box.
              Its centre stays at 36,36 on Chromium, WebView and Safari. */}
          <span className="ordx-sweep">
            <svg viewBox="0 0 72 72" fill="none" focusable="false">
              <path d="M36 36 L36 6 A30 30 0 0 1 57.2 15.8 Z" fill="#42e8c4" opacity="0.18" />
              <path d="M36 36 L36 6" stroke="#42e8c4" strokeWidth="1.4" strokeLinecap="round" />
              <circle cx="36" cy="6" r="2" fill="#bcfff0" />
            </svg>
          </span>
        </span>

        <div className="ordx-copy">
          <span className="ordx-live">
            <span className="ordx-live-dot" aria-hidden="true" />
            {c.workspace}
          </span>
          <h2 className="ordx-title">{c.title}</h2>
          <p className="ordx-sub">{c.intro}</p>
        </div>
      </div>

      {onCreate && (
        <button type="button" className="ordx-create" onClick={onCreate} data-testid="orders-hero-create">
          <span aria-hidden="true">＋</span>{c.create}<span className="ordx-create-arrow" aria-hidden="true">↗</span>
        </button>
      )}

      <div className="ordx-stats">
        <div className="ordx-stat">
          <span className="ordx-stat-val" data-testid="orders-hero-watching">{watching}</span>
          <span className="ordx-stat-lbl">{t('orders.statWatching')}</span>
        </div>
        <div className={`ordx-stat${armed ? ' is-ready' : ''}`}>
          <span className="ordx-stat-val" data-testid="orders-hero-ready">{ready}</span>
          <span className="ordx-stat-lbl">{t('orders.statReady')}</span>
        </div>
        <div className="ordx-stat ordx-stat-wide">
          <span className="ordx-stat-val ordx-stat-usd" dir="ltr">
            {Number.isFinite(queuedUsd) && queuedUsd > 0 ? `$${queuedUsd.toFixed(2)}` : '—'}
          </span>
          <span className="ordx-stat-lbl">{t('orders.pipelineTitle')}</span>
        </div>
      </div>

      {/* ─── THE STRIP ───────────────────────────────────────────────────────
          One bar per live order. `height` animates on a 6px-wide element, so
          the repaint is a strip 90px tall and ~200px wide — not the card. */}
      <div className="ordx-strip" aria-hidden="true" data-empty={empty ? 'true' : 'false'}>
        {empty
          ? Array.from({ length: 14 }, (_, i) => (
            <span className="ordx-bar is-idle" key={`idle-${i}`} style={{ '--i': i }} />
          ))
          : strip.map((b, i) => (
            <span
              className={`ordx-bar${b?.ready ? ' is-ready' : ''}`}
              key={b?.id ?? `bar-${i}`}
              style={{ '--i': i, '--h': `${barHeight(b?.distancePct)}%` }}
            />
          ))}
      </div>
    </section>
  );
});

export default OrdersHero;
