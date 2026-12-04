import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { riseIn, stagger } from './PageTransition';
import InfoBox from './InfoBox';
import { useRadioStore } from '../store/useRadioStore';
import { timeAgo } from '../lib/format';
import { getAudio, fmtDuration } from '../lib/audio';
import { openUrl } from '../lib/browser';
import { IconExternal } from './Icons';

/**
 * CRYPTO RADIO — the news you can listen to.
 * ---------------------------------------------------------------------------
 * ─── WHAT CHANGED, AND WHY ──────────────────────────────────────────────────
 *   «در اخبار قسمت رادیو هم دیر میاد و mp player نداره تا بشه کنترلش کرد
 *    میخام mp player بسیار زیبا و مدرن باشد، سرعت اومدن زیاد شود و در دو تم
 *    هم پویا باشد»
 *
 * Three separate complaints, three separate fixes, in three separate places:
 *
 *   SLOW — was two problems compounding. The server re-fetched four RSS
 *     documents on every cold start (memory-only cache) and waited for the
 *     SLOWEST of them with a 12-second timeout. Fixed in `server/app.js`
 *     (persistent Blob cache) and `server/audio.js` (6-second timeout). Also
 *     fixed here: the list is fetched the moment the component mounts, and
 *     the skeleton has the SHAPE of the real rows rather than being one grey
 *     block, so the wait reads as loading rather than as emptiness.
 *
 *   NO CONTROLS — the whole of `AudioPlayer.jsx`. There was a play/pause
 *     button per row and nothing else: no seek, no elapsed time, no next, no
 *     speed, and the control scrolled off screen so stopping a 40-minute
 *     episode meant hunting for the row again.
 *
 *   BOTH THEMES — the player is styled entirely with `var(--…)` tokens, so it
 *     follows the theme instead of having a dark version and a light bug.
 *
 * ─── STATE LIVES HERE, PLAYBACK LIVES THERE ─────────────────────────────────
 * This component owns "which episode is selected"; `AudioPlayer` owns the
 * `<audio>` element and everything about it. That split is what makes
 * auto-advance and the next/previous buttons possible at all — the player
 * needs the QUEUE, not just one URL, and the queue is a property of the list.
 */
export default function RadioPanel() {
  const { t, i18n } = useTranslation();

  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);

  /*
   * ─── THE SELECTION LIVES IN A STORE, NOT IN THIS COMPONENT ──────────────
   * It used to be `useState` here, and the transport was rendered here too.
   * Both are inside a route, and every route in this app is unmounted by
   * <AnimatePresence> on navigation — so leaving the News screen destroyed
   * the <audio> element and playback stopped. That was the component tree
   * working exactly as written, which is why it could not be fixed from
   * inside this file.
   *
   * The transport now lives in `RadioDock`, mounted above the router in
   * App.jsx. This screen only chooses what plays.
   */
  const current = useRadioStore((s) => s.track);
  const toggleTrack = useRadioStore((s) => s.toggleTrack);
  /* `null` = every station. A station id filters the list to one show. */
  const [station, setStation] = useState(null);

  useEffect(() => {
    let alive = true;
    getAudio()
      .then((d) => alive && setData(d))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  const items = useMemo(() => {
    const all = data?.items ?? [];
    return station ? all.filter((it) => it.station === station) : all;
  }, [data, station]);

  /*
   * The queue the player advances through is the FILTERED list, not the whole
   * feed. If you have narrowed to one show, "next" meaning "next episode of a
   * different show" would be a surprise, and undoing it means finding your
   * place again.
   */
  const queue = items;

  /* Upstream unreachable: say nothing rather than render an empty stage. */
  if (failed) return null;

  if (!data) {
    return (
      <section className="radio-podcast-shell" style={{ marginTop: 4 }}>
        <p className="section-label">{t('radio.title')}</p>
        <div className="radio-ep-list">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="skel radio-ep-skel" />
          ))}
        </div>
      </section>
    );
  }

  if (!items.length && !station) return null;

  const stations = data.stations ?? [];

  return (
    <section className="radio-podcast-shell" style={{ marginTop: 4 }}>
      <div className="radio-podcast-head">
        <p className="section-label" style={{ margin: 0 }}>{t('radio.title')}</p>
        <span className="radio-count-pill">{items.length}</span>
      </div>

      <InfoBox title={t('radio.aboutTitle')} tone="info" id="radio-about">
        <p>{t('radio.intro')}</p>
        <p>{t('radio.credit')}</p>
      </InfoBox>

      {data.stationsOk < data.stationsTotal && (
        <p className="faint" style={{ fontSize: 11.4, margin: '9px 0', lineHeight: 1.75 }}>
          {t('radio.partial', { ok: data.stationsOk, total: data.stationsTotal })}
        </p>
      )}

      {stations.length > 1 && (
        <div className="radio-station-rail" role="tablist" aria-label={t('radio.allStations')}>
          <button
            type="button"
            className={`radio-station-chip ${station == null ? 'is-active' : ''}`}
            onClick={() => setStation(null)}
          >
            {t('radio.allStations')}
          </button>
          {stations.map((s) => (
            <button
              type="button"
              key={s.id}
              className={`radio-station-chip ${station === s.id ? 'is-active' : ''}`}
              onClick={() => setStation(station === s.id ? null : s.id)}
            >
              {s.name}
            </button>
          ))}
        </div>
      )}

      {!items.length ? (
        <div className="empty">{t('radio.emptyStation')}</div>
      ) : (
        <motion.div className="radio-ep-list" variants={stagger} initial="hidden" animate="show">
          {items.slice(0, 12).map((item, idx) => {
            const isCurrent = current?.id === item.id;
            const dur = fmtDuration(item.durationSec);
            return (
              <motion.article
                key={item.id}
                className={`radio-ep-card${isCurrent ? ' is-playing' : ''}`}
                variants={riseIn}
              >
                <div className="radio-ep-row">
                  <button
                    type="button"
                    className={`radio-ep-play${isCurrent ? ' is-playing' : ''}`}
                    onClick={() => toggleTrack(item, queue)}
                    aria-label={isCurrent ? t('radio.stop') : t('radio.play')}
                  >
                    {isCurrent ? (
                      <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor">
                        <rect x="3" y="3" width="10" height="10" rx="2" />
                      </svg>
                    ) : (
                      <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                        <path d="M4 2.6v10.8a.8.8 0 0 0 1.22.68l8.6-5.4a.8.8 0 0 0 0-1.36l-8.6-5.4A.8.8 0 0 0 4 2.6Z" />
                      </svg>
                    )}
                  </button>

                  <div className="radio-ep-body">
                    <div className="radio-ep-meta">
                      <span className="radio-ep-index mono">{String(idx + 1).padStart(2, '0')}</span>
                      <span className="radio-ep-station">{item.stationName}</span>
                      {dur && <span className="radio-ep-dur mono">{dur}</span>}
                      <span className="radio-ep-time mono">{timeAgo(item.at, i18n.language)}</span>
                      {isCurrent && (
                        <span className="radio-ep-eq" aria-hidden="true">
                          <i /><i /><i />
                        </span>
                      )}
                    </div>
                    <h3 className="radio-ep-title">{item.title}</h3>
                    {item.summary && (
                      <p className="radio-ep-summary">{item.summary}</p>
                    )}
                    {item.pageUrl && (
                      <button
                        type="button"
                        className="radio-ep-link"
                        onClick={() => openUrl(item.pageUrl)}
                      >
                        <IconExternal width={12} height={12} />
                        <span>{t('radio.openShow', { name: item.stationName })}</span>
                      </button>
                    )}
                  </div>
                </div>
              </motion.article>
            );
          })}
        </motion.div>
      )}
    </section>
  );
}
