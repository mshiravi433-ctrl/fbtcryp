/**
 * LAB v2 — Financial Simulation Center.
 *
 * ─── WHAT THIS PAGE IS ─────────────────────────────────────────────────────
 * A single screen with three groups (Practice · Learn · Advanced) and nine
 * child screens behind them. The home view shows the user's level and
 * virtual balance, plus the card grid. Tapping a card drills into the
 * corresponding simulator.
 *
 * ─── WHY THREE GROUPS, NOT NINE TABS ──────────────────────────────────────
 * The previous version of this screen had only two tabs (Predict / Invest)
 * and the rest of the Lab content was buried elsewhere. The spec asks for
 * nine sections. On a phone, nine flat tabs is unusable: the labels truncate
 * and the strip scrolls horizontally. Three groups is the largest number
 * that still fits cleanly above the fold, and the cards under each group
 * are big enough to be readable.
 *
 * ─── WHY EACH CHILD IS ITS OWN URL ────────────────────────────────────────
 * The selected child is reflected in the URL via `?child=…` (the parent
 * group is the tab, e.g. `?tab=practice&child=predict`). This makes every
 * simulator deep-linkable from elsewhere in the app, and survives the
 * Android back button.
 *
 * ─── VIRTUAL EVERYTHING ───────────────────────────────────────────────────
 * The whole screen runs on `useLabStore`, a separate zustand store persisted
 * to `localStorage` under `fbt-lab-v1`. No balance or XP ever leaves the
 * device. The Lab persists independently of the main app wallet so resetting
 * one does not reset the other.
 *
 * ─── THE 2026 VISUAL PASS ─────────────────────────────────────────────────
 * Emoji are out, `LabIcons` SVGs are in; the tab strip is a segmented control
 * with a pill that slides between tabs (framer `layoutId`); the header is an
 * aurora hero with a level ring and spring-animated counters; cards cascade in
 * and carry a pointer spotlight. All of it collapses to a still, instant
 * render when reduced motion is on — see `useStill()`.
 */

import { useState, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import { useTelegram } from '../context/TelegramContext';
import { useStill } from '../components/AnimatedIcon';
import PageTransition from '../components/PageTransition';
import { IconChevronLeft, IconFlask, LabIcon } from '../components/Lab/LabIcons';
import { LAB_EASE, LabCard, LabHeader } from '../components/Lab/Shared';
import LabOverview from '../components/Lab/LabOverview';
import { resolveLabView, labViewParams } from '../lib/lab/navigation';
import PracticeGroup from '../components/Lab/PracticeGroup';
import LearnGroup from '../components/Lab/LearnGroup';
import AdvancedGroup from '../components/Lab/AdvancedGroup';
import ComparePortfolios from '../components/Lab/ComparePortfolios';
import LevelSystem from '../components/Lab/LevelSystem';
import Leaderboard from '../components/Lab/Leaderboard';
import '../styles/lab-v2.css';
import '../styles/lab-modern.css'; // re-use the older glass / aurora styles that already exist
import '../styles/lab-polish.css';
import { IconArrowDown } from '../components/Icons';

/* `icon` is a name in the LabIcons registry, `accent` an .acc-* utility.
   Both are data, not markup — that is what keeps the three group files
   identical apart from their card tables. */
const GROUPS = [
  { id: 'practice', Group: PracticeGroup, icon: 'bolt', accent: 'cyan' },
  { id: 'learn', Group: LearnGroup, icon: 'cap', accent: 'amber' },
  { id: 'advanced', Group: AdvancedGroup, icon: 'rocket', accent: 'magenta' }
];

const MORE_TOOLS = [
  { id: 'compare', icon: 'scale', accent: 'cyan' },
  { id: 'level', icon: 'trophy', accent: 'amber' },
  { id: 'leaderboard', icon: 'medal', accent: 'magenta' }
];

const TAB_SPRING = { type: 'spring', stiffness: 480, damping: 38, mass: 0.75 };

export default function Lab() {
  const { t, i18n } = useTranslation();
  const { haptic } = useTelegram();
  const navigate = useNavigate();
  const still = useStill();
  const [params, setParams] = useSearchParams();

  // URL is the only view state. Browser Back/Forward restores child/tool too.
  const { tab, child, tool } = resolveLabView(params);
  const [moreOpen, setMoreOpen] = useState(false);
  const tabRefs = useRef({});
  const openView = (nextTab, nextChild = null, nextTool = null) => {
    haptic?.('select');
    setParams(labViewParams(nextTab, nextChild, nextTool));
  };
  const selectTab = id => { if (id !== tab || child || tool) openView(id); };
  const selectChild = id => openView(tab, id);
  const selectTool = id => openView(tab, null, id);
  const moveTab = event => {
    const rtl = (i18n.resolvedLanguage || i18n.language || '').startsWith('fa');
    let index = GROUPS.findIndex(g => g.id === tab);
    if (event.key === 'Home') index = 0;
    else if (event.key === 'End') index = GROUPS.length - 1;
    else if (event.key === 'ArrowRight') index += rtl ? -1 : 1;
    else if (event.key === 'ArrowLeft') index += rtl ? 1 : -1;
    else return;
    event.preventDefault();
    const next = GROUPS[(index + GROUPS.length) % GROUPS.length].id;
    selectTab(next); tabRefs.current[next]?.focus();
  };

  const ActiveGroup = GROUPS.find((g) => g.id === tab)?.Group;
  const activeAccent = GROUPS.find((g) => g.id === tab)?.accent ?? 'cyan';

  return (
    <PageTransition>
      <div className="lab2">
        {/* Ambient wash behind the whole screen. First child, z-index 0; every
            sibling is lifted above it by `.lab2 > *`. */}
        <div className="lab2-bg" aria-hidden="true">
          <span className="lab2-bg-grid" />
        </div>

        <div className="lab2-topbar">
          <button
            className="lab2-icon-btn"
            type="button"
            onClick={() => navigate(-1)}
            aria-label={t('common.back', 'Back')}
          >
            <span className="lab2-back-glyph" style={{ display: 'inline-flex' }}>
              <IconChevronLeft width={19} height={19} />
            </span>
          </button>
          <div className="lab2-topbar-text">
            <div className="lab2-topbar-title">
              <span className="lab2-grad-text">{t('lab2.title')}</span>
            </div>
            <div className="lab2-topbar-sub">{t('lab2.subtitle')}</div>
          </div>
          <div className="lab2-screen-badge acc-violet" aria-hidden="true">
            <IconFlask width={23} height={23} />
          </div>
        </div>

        <LabHeader />
        {!tool && !child && <LabOverview onOpen={openView} />}

        {/* Main tabs: Practice / Learn / Advanced — a segmented control whose
            active pill physically travels between tabs. */}
        <div className={`lab2-tabs acc-${activeAccent}`} role="tablist" aria-label={t('lab2.title')}>
          {GROUPS.map((g) => {
            const active = tab === g.id && !tool;
            return (
              <button
                key={g.id}
                type="button"
                role="tab"
                id={`lab-tab-${g.id}`}
                aria-controls="lab-active-panel"
                tabIndex={tab === g.id ? 0 : -1}
                ref={node => { tabRefs.current[g.id] = node; }}
                onKeyDown={moveTab}
                aria-selected={active}
                className={`lab2-tab acc-${g.accent} ${active ? 'active' : ''}`}
                onClick={() => selectTab(g.id)}
              >
                {active && !still && (
                  <motion.span className="lab2-tab-pill" layoutId="lab2-tab-pill" transition={TAB_SPRING} />
                )}
                <span className="lab2-tab-icon" aria-hidden="true">
                  <LabIcon name={g.icon} width={16} height={16} />
                </span>
                <span>{t(`lab2.${g.id}`)}</span>
              </button>
            );
          })}
        </div>

        <div id="lab-active-panel" role={tool ? 'region' : 'tabpanel'} aria-labelledby={tool ? undefined : `lab-tab-${tab}`} aria-label={tool ? t(`lab2.screens.${tool}.title`) : undefined}>
        <AnimatePresence mode="wait">
          {tool === 'compare' && (
            <motion.div
              key="tool-compare"
              initial={still ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={still ? undefined : { opacity: 0, y: -8 }}
              transition={{ duration: 0.3, ease: LAB_EASE }}
            >
              <ComparePortfolios onBack={() => selectTool(null)} />
            </motion.div>
          )}
          {tool === 'level' && (
            <motion.div
              key="tool-level"
              initial={still ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={still ? undefined : { opacity: 0, y: -8 }}
              transition={{ duration: 0.3, ease: LAB_EASE }}
            >
              <LevelSystem onBack={() => selectTool(null)} />
            </motion.div>
          )}
          {tool === 'leaderboard' && (
            <motion.div
              key="tool-lb"
              initial={still ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={still ? undefined : { opacity: 0, y: -8 }}
              transition={{ duration: 0.3, ease: LAB_EASE }}
            >
              <Leaderboard onBack={() => selectTool(null)} />
            </motion.div>
          )}

          {!tool && ActiveGroup && (
            <motion.div
              key={`group-${tab}`}
              initial={still ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={still ? undefined : { opacity: 0, y: -8 }}
              transition={{ duration: 0.3, ease: LAB_EASE }}
            >
              <ActiveGroup activeChild={child} onSelectChild={selectChild} />
            </motion.div>
          )}
        </AnimatePresence>
        </div>

        {/* More tools row — wrapped in a collapsible box so the three extra
            tools don't claim the same visual weight as the three primary tabs
            above. Default closed: nobody needs every tool on first visit, and
            an always-open grid pulls the active group off the fold. */}
        {!tool && !child && (
          <motion.section
            className="lab2-more-box"
            initial={still ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: LAB_EASE, delay: still ? 0 : 0.18 }}
            aria-labelledby="lab2-more-title"
          >
            <button
              type="button"
              className="lab2-more-trigger"
              aria-expanded={moreOpen}
              aria-controls="lab2-more-panel"
              onClick={() => {
                haptic?.('select');
                setMoreOpen((v) => !v);
              }}
            >
              <div className="lab2-more-head">
                <span className="lab2-more-head-icon" aria-hidden="true">
                  <LabIcon name="toolbox" width={15} height={15} />
                </span>
                <span className="lab2-more-head-text">
                  <span id="lab2-more-title" className="lab2-more-head-title">
                    {t('lab2.more')}
                  </span>
                  <span className="lab2-more-head-sub">{t('lab2.moreHint')}</span>
                </span>
              </div>
              <span
                className={`lab2-more-chev ${moreOpen ? 'is-open' : ''}`}
                aria-hidden="true"
              >
                <IconArrowDown width={16} height={16} />
              </span>
            </button>

            <AnimatePresence initial={false}>
              {moreOpen && (
                <motion.div
                  id="lab2-more-panel"
                  className="lab2-more-panel"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.28, ease: LAB_EASE }}
                  style={{ overflow: 'hidden' }}
                >
                  <div className="lab2-grid" style={{ paddingTop: 14 }}>
                    {/*
                      ─── THE PERSIAN VIDEO ACADEMY ─────────────────────────
                      «دکمه فیلم‌های آموزشی را از منو بیشتر ببر و بزار داخل
                      صفحه آزمایشگاه، بخش امکانات بیشتر، و اینکه فقط با زبان
                      فارسی که انتخاب می‌شه این گزینه بیاد.»

                      Gated on the RESOLVED language, not the requested one:
                      `i18n.language` can still read `fa-IR` or fall back to a
                      detector value while the UI is rendering English, and a
                      tile that appears in an English app and opens six Farsi
                      videos is the exact mismatch the gate exists to prevent.

                      It is its own card rather than a fourth `LabCard` because
                      it is not the same kind of thing: the three tools beside
                      it are simulators inside the Lab, this is a doorway out to
                      a video library. Same grid, different weight, so it spans
                      the full row and carries the film-strip art.
                    */}
                    {(i18n.resolvedLanguage || i18n.language || '').split('-')[0] === 'fa' && (
                      <motion.button
                        type="button"
                        className="lab2-academy-card acc-magenta"
                        data-testid="lab-academy-card"
                        onClick={() => {
                          haptic?.('select');
                          navigate('/aparat');
                        }}
                        initial={still ? false : { opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.4, ease: LAB_EASE, delay: still ? 0 : 0.06 }}
                      >
                        <span className="lab2-academy-glow" aria-hidden="true" />
                        <span className="lab2-academy-media" aria-hidden="true">
                          <LabIcon name="film" width={26} height={26} />
                          <span className="lab2-academy-play">
                            <LabIcon name="play" width={12} height={12} />
                          </span>
                          <span className="lab2-academy-strip">
                            <i /><i /><i /><i /><i />
                          </span>
                        </span>
                        <span className="lab2-academy-copy">
                          <span className="lab2-academy-kicker">
                            <span className="lab2-academy-badge">{t('lab2.cards.aparat.badge')}</span>
                            <span>{t('lab2.cards.aparat.kicker')}</span>
                          </span>
                          <span className="lab2-academy-title">{t('lab2.cards.aparat.title')}</span>
                          <span className="lab2-academy-sub">{t('lab2.cards.aparat.sub')}</span>
                        </span>
                        <span className="lab2-academy-arrow" aria-hidden="true">
                          <LabIcon name="next" width={14} height={14} />
                        </span>
                      </motion.button>
                    )}
                    {MORE_TOOLS.map((m, i) => (
                      <LabCard
                        key={m.id}
                        icon={m.icon}
                        accent={m.accent}
                        index={i}
                        title={t(`lab2.cards.${m.id}.title`)}
                        sub={t(`lab2.cards.${m.id}.sub`)}
                        onClick={() => selectTool(m.id)}
                      />
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.section>
        )}
      </div>
    </PageTransition>
  );
}
