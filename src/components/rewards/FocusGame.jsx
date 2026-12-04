import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { useTelegram } from '../../context/TelegramContext';
import { completeFocus, focusAvailable, useRewardsHub } from '../../lib/rewards/wheel';
import { IconPlay, IconSparkle, IconRefresh } from '../Icons';

/**
 * NEURAL SEQUENCE MATRIX — modern 3x3 cyber memory & reflex challenge.
 * ---------------------------------------------------------------------------
 * Replaces the basic 4-rune reflex tapper with a 4-stage 3x3 neon matrix:
 *   · Stage 1..4 show sequences of length 2, 3, 4, 5 nodes.
 *   · Watch the cyber pulse pattern, then tap the nodes in exact order.
 *   · Clearing Stage 3+ (score >= 3/4) grants the daily device-local airdrop entry.
 *   · No points are minted; all timers clean up cleanly on unmount.
 */

const STAGES = [2, 3, 4, 5];
const TOTAL_STAGES = STAGES.length;
const WIN_THRESHOLD = 3;

const NODES = [
  { id: 0, glyph: '◈', color: '#38bdf8' },
  { id: 1, glyph: '✦', color: '#34d399' },
  { id: 2, glyph: '⬡', color: '#818cf8' },
  { id: 3, glyph: '⟡', color: '#fb7185' },
  { id: 4, glyph: '◎', color: '#22d3ee' },
  { id: 5, glyph: '⬢', color: '#a78bfa' },
  { id: 6, glyph: '✧', color: '#fbbf24' },
  { id: 7, glyph: '❖', color: '#2dd4bf' },
  { id: 8, glyph: '✹', color: '#60a5fa' }
];

const SHARDS = Array.from({ length: 6 }, (_, i) => ({
  x: Math.cos((i * Math.PI) / 3) * 44,
  y: Math.sin((i * Math.PI) / 3) * 44
}));

function makeSequence(len) {
  const seq = [];
  for (let i = 0; i < len; i += 1) {
    let next = Math.floor(Math.random() * NODES.length);
    if (i > 0 && next === seq[i - 1]) {
      next = (next + 1 + Math.floor(Math.random() * (NODES.length - 1))) % NODES.length;
    }
    seq.push(next);
  }
  return seq;
}

export default function FocusGame() {
  const { t } = useTranslation();
  const { haptic } = useTelegram();
  useRewardsHub();

  const [phase, setPhase] = useState('idle'); // idle | watch | recall | clear | fail | done
  const [stage, setStage] = useState(0);
  const [sequence, setSequence] = useState([]);
  const [litNode, setLitNode] = useState(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [cleared, setCleared] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [wrongNode, setWrongNode] = useState(null);
  const [burstNode, setBurstNode] = useState(null);
  const [result, setResult] = useState(null);

  const timers = useRef([]);
  const clearedRef = useRef(0);
  const comboRef = useRef(0);

  const clearTimers = useCallback(() => {
    for (const id of timers.current) clearTimeout(id);
    timers.current = [];
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  const playStage = useCallback((stageIndex) => {
    clearTimers();
    const len = STAGES[stageIndex];
    const seq = makeSequence(len);
    setStage(stageIndex);
    setSequence(seq);
    setStepIdx(0);
    setWrongNode(null);
    setLitNode(null);
    setPhase('watch');

    let cursor = 260;
    seq.forEach((nodeId) => {
      timers.current.push(setTimeout(() => {
        setLitNode(nodeId);
      }, cursor));
      cursor += 390;
      timers.current.push(setTimeout(() => {
        setLitNode(null);
      }, cursor));
      cursor += 140;
    });

    timers.current.push(setTimeout(() => {
      setLitNode(null);
      setPhase('recall');
    }, cursor + 60));
  }, [clearTimers]);

  const finishGame = useCallback((finalCleared, finalBestCombo) => {
    clearTimers();
    setPhase('done');
    const won = finalCleared >= WIN_THRESHOLD;
    const entry = won ? completeFocus() : false;
    setResult({ hits: finalCleared, combo: finalBestCombo, won, entry });
    if (won) haptic?.('success');
  }, [clearTimers, haptic]);

  const start = () => {
    clearTimers();
    clearedRef.current = 0;
    comboRef.current = 0;
    setCleared(0);
    setCombo(0);
    setBestCombo(0);
    setResult(null);
    haptic?.('light');
    playStage(0);
  };

  const tapNode = (nodeId) => {
    if (phase !== 'recall') return;
    const expected = sequence[stepIdx];
    if (nodeId === expected) {
      setBurstNode({ id: nodeId, k: `${stage}-${stepIdx}` });
      setLitNode(nodeId);
      timers.current.push(setTimeout(() => setLitNode((cur) => (cur === nodeId ? null : cur)), 200));

      const nextCombo = comboRef.current + 1;
      comboRef.current = nextCombo;
      setCombo(nextCombo);
      setBestCombo((b) => Math.max(b, nextCombo));
      haptic?.('select');

      const nextStep = stepIdx + 1;
      if (nextStep >= sequence.length) {
        const nextCleared = clearedRef.current + 1;
        clearedRef.current = nextCleared;
        setCleared(nextCleared);
        setPhase('clear');
        const nextStage = stage + 1;
        timers.current.push(setTimeout(() => {
          if (nextStage >= TOTAL_STAGES) {
            finishGame(nextCleared, Math.max(bestCombo, nextCombo));
          } else {
            playStage(nextStage);
          }
        }, 520));
      } else {
        setStepIdx(nextStep);
      }
    } else {
      setWrongNode(nodeId);
      comboRef.current = 0;
      setCombo(0);
      setPhase('fail');
      haptic?.('error');
      const nextStage = stage + 1;
      timers.current.push(setTimeout(() => {
        if (nextStage >= TOTAL_STAGES) {
          finishGame(clearedRef.current, bestCombo);
        } else {
          playStage(nextStage);
        }
      }, 600));
    }
  };

  const available = focusAvailable();
  const progress = phase === 'idle' ? 0 : Math.min((stage + (phase === 'done' ? 1 : 0)) / TOTAL_STAGES, 1);

  return (
    <section className="rwd-card rwd-focus-card rwd-matrix-card" id="rwd-focus">
      <header className="rwd-sec-head">
        <div>
          <div className="rwd-kicker">{t('rewards.v2.focus.kicker')}</div>
          <h3 className="rwd-sec-title">
            <IconSparkle width={17} height={17} style={{ color: 'var(--rgb-1)' }} />
            {t('rewards.v2.focus.title')}
          </h3>
        </div>
        <span className={`rwd-chip${available ? '' : ' up'}`}>
          {available ? t('rewards.v2.focus.available') : t('rewards.v2.focus.doneToday')}
        </span>
      </header>

      <p className="rwd-prose">{t('rewards.v2.focus.sub')}</p>

      <div className="rwd-focus-stage rwd-matrix-stage">
        <div className="rwd-matrix-status-bar">
          <span className={`rwd-matrix-badge is-${phase}`}>
            {phase === 'watch'
              ? t('rewards.v2.focus.watch', { defaultValue: 'الگو را ببین...' })
              : phase === 'recall'
                ? t('rewards.v2.focus.prompt')
                : phase === 'clear'
                  ? t('rewards.v2.focus.stageClear', { defaultValue: 'عالی! مرحله بعد' })
                  : phase === 'fail'
                    ? t('rewards.v2.focus.stageMiss', { defaultValue: 'تلاش بعدی' })
                    : t('rewards.v2.focus.ready', { defaultValue: 'آماده شروع' })}
          </span>
          <span className="rwd-matrix-seq mono">
            {phase === 'recall' || phase === 'clear'
              ? `${stepIdx}/${sequence.length}`
              : phase === 'watch'
                ? `${sequence.length}×`
                : `${TOTAL_STAGES}×`}
          </span>
        </div>

        <div className="rwd-matrix-grid">
          {NODES.map((node) => {
            const isLit = litNode === node.id;
            const isWrong = wrongNode === node.id;
            const isBurst = burstNode?.id === node.id;
            return (
              <button
                key={node.id}
                type="button"
                className={`rwd-matrix-node${isLit ? ' is-lit' : ''}${isWrong ? ' is-wrong' : ''}${phase === 'recall' ? ' is-interactive' : ''}`}
                style={{ '--node-color': node.color }}
                onClick={() => tapNode(node.id)}
                disabled={phase !== 'recall'}
                aria-label={t('rewards.v2.focus.rune', { n: node.id + 1 })}
              >
                <span className="rwd-matrix-node-core">
                  <span className="rwd-matrix-glyph" aria-hidden="true">{node.glyph}</span>
                </span>
                {isBurst && (
                  <span className="rwd-rune-burst" key={burstNode.k} aria-hidden="true">
                    {SHARDS.map((s, idx) => (
                      <motion.i
                        key={idx}
                        initial={{ x: 0, y: 0, opacity: 0.95, scale: 1 }}
                        animate={{ x: s.x, y: s.y, opacity: 0, scale: 0.2 }}
                        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                      />
                    ))}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="rwd-focus-hud">
          <div className="rwd-focus-hud-item">
            <span className="rwd-focus-hud-val">{phase === 'idle' ? '—' : `${Math.min(stage + 1, TOTAL_STAGES)}/${TOTAL_STAGES}`}</span>
            <span className="rwd-focus-hud-key">{t('rewards.v2.focus.round')}</span>
          </div>
          <div className="rwd-focus-hud-item">
            <span className="rwd-focus-hud-val">{cleared}</span>
            <span className="rwd-focus-hud-key">{t('rewards.v2.focus.hits')}</span>
          </div>
          <div className="rwd-focus-hud-item">
            <span className="rwd-focus-hud-val">×{combo}</span>
            <span className="rwd-focus-hud-key">{t('rewards.v2.focus.combo')}</span>
          </div>
        </div>

        <div className="rwd-focus-track" aria-hidden="true">
          {STAGES.map((_, index) => (
            <i key={index} className={index < stage ? 'done' : index === stage && phase !== 'idle' ? 'active' : ''} />
          ))}
        </div>

        <span className="rwd-focus-progress" style={{ '--p': progress }} aria-hidden="true" />
      </div>

      <AnimatePresence mode="wait">
        {phase === 'idle' && (
          <motion.button
            key="start"
            type="button"
            className="btn btn-primary rwd-focus-start"
            onClick={start}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
          >
            <IconPlay width={14} height={14} /> {t('rewards.v2.focus.start')}
          </motion.button>
        )}

        {phase === 'done' && result && (
          <motion.div
            key="done"
            className={`rwd-focus-result${result.won ? ' won' : ''}`}
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
          >
            <div className="rwd-focus-score">
              <span className="rwd-focus-score-val">{result.hits}</span>
              <span className="rwd-focus-score-key">/{TOTAL_STAGES}</span>
            </div>
            <div className="rwd-focus-result-title">
              {result.won ? t('rewards.v2.focus.won', { n: result.hits }) : t('rewards.v2.focus.lost', { n: result.hits })}
            </div>
            <p className="rwd-prose">
              {result.entry
                ? t('rewards.v2.focus.earnedEntry')
                : result.won
                  ? t('rewards.v2.focus.alreadyEarned')
                  : t('rewards.v2.focus.tryAgain')}
            </p>
            <div className="rwd-focus-result-foot">
              <span className="rwd-pill">{t('rewards.v2.focus.combo')}: ×{result.combo}</span>
              <span className="rwd-pill">{t('rewards.v2.focus.bestCombo')}: ×{Math.max(result.combo, bestCombo)}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={start}>
                <IconRefresh width={13} height={13} /> {t('rewards.v2.focus.again')}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <p className="rwd-fine">{t('rewards.v2.focus.note')}</p>
    </section>
  );
}
