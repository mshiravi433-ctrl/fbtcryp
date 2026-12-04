import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { FBT_TIERS, fbtFromPoints, fbtTier } from '../../lib/fbt';
import { fmtNum } from '../../lib/format';
import { copyText } from '../../lib/share';
import { useAppStore } from '../../store/useAppStore';
import { useTelegram } from '../../context/TelegramContext';
import { IconCopy, IconRefresh, IconShield, IconSparkle } from '../Icons';

/**
 * FBT LADDER + 3 INTERACTIVE SCRATCH-OFF DISCOUNT CARDS.
 *
 * Keeps the honest FBT_TIERS fee-discount ladder (`lib/fbt.js`), and replaces
 * the old external venue referral boxes (GMX / Avantis / UTEX) with three
 * interactive holographic FBT scratch-off rebate cards.
 */

const SCRATCH_STORAGE = 'fbt_scratch_cards_v1';

const SCRATCH_CARDS = [
  {
    id: 'spark',
    badge: '−5 bps',
    code: 'FBT-SPARK-5',
    titleKey: 'rewards.v2.scratch.spark.title',
    titleFallback: 'کارت تخفیف اسپارک',
    descKey: 'rewards.v2.scratch.spark.desc',
    descFallback: '۵ واحد پایه تخفیف فصلی روی کارمزد سواپ FBT',
    c1: '#0ea5e9',
    c2: '#38bdf8'
  },
  {
    id: 'pulse',
    badge: '−10 bps',
    code: 'FBT-PULSE-10',
    titleKey: 'rewards.v2.scratch.pulse.title',
    titleFallback: 'سپر کارمزد پالس',
    descKey: 'rewards.v2.scratch.pulse.desc',
    descFallback: '۱۰ واحد پایه بازگشت کارمزد مسیرهای بین‌زنجیره‌ای',
    c1: '#10b981',
    c2: '#34d399'
  },
  {
    id: 'prime',
    badge: '−15 bps',
    code: 'FBT-PRIME-15',
    titleKey: 'rewards.v2.scratch.prime.title',
    titleFallback: 'کارت طلایی پرایم VIP',
    descKey: 'rewards.v2.scratch.prime.desc',
    descFallback: '۱۵ واحد پایه امتیاز ویژه روی نردبان کارمزد FBT',
    c1: '#6366f1',
    c2: '#a855f7'
  }
];

function loadScratched() {
  try {
    const raw = localStorage.getItem(SCRATCH_STORAGE);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveScratched(map) {
  try {
    localStorage.setItem(SCRATCH_STORAGE, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

function ScratchCard({ card, revealed, onReveal, onCopy, t }) {
  const canvasRef = useRef(null);
  const drawingRef = useRef(false);
  const strokesRef = useRef(0);

  const paintFoil = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, w, h);

    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#1e293b');
    grad.addColorStop(0.5, '#334155');
    grad.addColorStop(1, '#0f172a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Metallic diagonal sheen stripes
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 8;
    for (let x = -h; x < w + h; x += 22) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + h, h);
      ctx.stroke();
    }

    // Subtle holographic center emblem
    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(t('rewards.v2.scratch.rubHere', { defaultValue: '✦ بخراش یا لمس کن ✦' }), w / 2, h / 2);
    strokesRef.current = 0;
  }, [t]);

  useEffect(() => {
    if (!revealed) paintFoil();
  }, [revealed, paintFoil]);

  const scratchAt = (clientX, clientY) => {
    if (revealed) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const x = ((clientX - rect.left) / rect.width) * canvas.width;
    const y = ((clientY - rect.top) / rect.height) * canvas.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(x, y, 22, 0, Math.PI * 2);
    ctx.fill();

    strokesRef.current += 1;
    if (strokesRef.current >= 14) {
      onReveal(card.id);
    }
  };

  return (
    <div
      className={`rwd-scratch-card${revealed ? ' is-revealed' : ''}`}
      style={{ '--sc-1': card.c1, '--sc-2': card.c2 }}
    >
      <div className="rwd-scratch-under">
        <div className="rwd-scratch-top">
          <span className="rwd-scratch-badge mono">{card.badge}</span>
          <IconSparkle width={15} height={15} style={{ color: card.c2 }} />
        </div>
        <div className="rwd-scratch-title">{t(card.titleKey, { defaultValue: card.titleFallback })}</div>
        <div className="rwd-scratch-desc">{t(card.descKey, { defaultValue: card.descFallback })}</div>
        <div className="rwd-scratch-foot">
          <span className="rwd-scratch-code mono">{card.code}</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm rwd-scratch-copy"
            onClick={() => onCopy(card.code)}
          >
            <IconCopy width={12} height={12} /> {t('rewards.v2.scratch.copy', { defaultValue: 'کپی کد' })}
          </button>
        </div>
      </div>

      {!revealed && (
        <div className="rwd-scratch-foil-wrap">
          <canvas
            ref={canvasRef}
            width={320}
            height={168}
            className="rwd-scratch-canvas"
            onPointerDown={(e) => {
              drawingRef.current = true;
              e.currentTarget.setPointerCapture?.(e.pointerId);
              scratchAt(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (!drawingRef.current) return;
              scratchAt(e.clientX, e.clientY);
            }}
            onPointerUp={() => { drawingRef.current = false; }}
            onPointerCancel={() => { drawingRef.current = false; }}
          />
          <button
            type="button"
            className="rwd-scratch-tap"
            onClick={() => onReveal(card.id)}
          >
            {t('rewards.v2.scratch.revealBtn', { defaultValue: 'باز کردن' })}
          </button>
        </div>
      )}
    </div>
  );
}

export default function RebateLadder({ points }) {
  const { t } = useTranslation();
  const { haptic } = useTelegram();
  const [revealedMap, setRevealedMap] = useState(loadScratched);

  const fbt = fbtFromPoints(points);
  const balance = useMemo(() => fbtTier(fbt), [fbt]);
  const currentId = balance.tier.id;

  const revealCard = (id) => {
    setRevealedMap((prev) => {
      if (prev[id]) return prev;
      const next = { ...prev, [id]: true };
      saveScratched(next);
      return next;
    });
    haptic?.('success');
  };

  const resetCards = () => {
    setRevealedMap({});
    saveScratched({});
    haptic?.('select');
  };

  const copy = async (code) => {
    const ok = await copyText(code);
    useAppStore.getState().notify(ok ? 'linkCopied' : 'copyFailed', ok ? 'success' : 'error');
    haptic?.(ok ? 'success' : 'error');
  };

  const revealedCount = SCRATCH_CARDS.filter((c) => revealedMap[c.id]).length;

  return (
    <section className="rwd-card rwd-rebate-card" id="rwd-perks">
      <header className="rwd-sec-head">
        <div>
          <div className="rwd-kicker">{t('rewards.v2.rebate.kicker')}</div>
          <h3 className="rwd-sec-title">
            <IconShield width={17} height={17} style={{ color: 'var(--rgb-2)' }} />
            {t('rewards.v2.rebate.title')}
          </h3>
        </div>
        <span className="rwd-chip">{t('rewards.v2.rebate.levelChip', { tier: t(`fbt.tier.${currentId}`) })}</span>
      </header>

      <p className="rwd-prose">{t('rewards.v2.rebate.sub')}</p>

      <div className="rwd-ladder">
        {FBT_TIERS.map((row) => {
          const active = row.id === currentId;
          const reached = fbt >= row.min;
          return (
            <div key={row.id} className={`rwd-ladder-row${active ? ' active' : ''}${reached ? ' reached' : ''}`}>
              <span className="rwd-ladder-dot" />
              <div className="rwd-ladder-tier">
                <span className="rwd-ladder-name">{t(`fbt.tier.${row.id}`)}</span>
                <span className="rwd-ladder-min">{fmtNum(row.min, 0)} FBT</span>
              </div>
              <span className="rwd-ladder-bps">−{row.feeBps} bps</span>
              {active && <span className="rwd-ladder-now">{t('rewards.v2.rebate.youAreHere')}</span>}
            </div>
          );
        })}
      </div>

      {balance.next && (
        <div className="rwd-ladder-progress">
          <div className="rwd-referral-progress-head">
            <span>{t('rewards.v2.rebate.toNext', { n: fmtNum(balance.toNext, 0), tier: t(`fbt.tier.${balance.next.id}`) })}</span>
            <span className="mono">{Math.round(balance.progress * 100)}%</span>
          </div>
          <div className="rwd-bar">
            <motion.span
              className="rwd-bar-fill"
              initial={{ width: 0 }}
              animate={{ width: `${Math.round(balance.progress * 100)}%` }}
              transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
            />
          </div>
        </div>
      )}

      <p className="rwd-fine">{t('rewards.v2.rebate.planned')}</p>

      <div className="rwd-perks-head">
        <h4>{t('rewards.v2.scratch.heading', { defaultValue: 'کارت‌های تخفیف اسکرچ FBT' })}</h4>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span className="rwd-pill">{revealedCount}/{SCRATCH_CARDS.length}</span>
          {revealedCount > 0 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={resetCards} aria-label={t('rewards.v2.scratch.reset', { defaultValue: 'اسکرچ مجدد' })}>
              <IconRefresh width={12} height={12} />
            </button>
          )}
        </div>
      </div>
      <p className="rwd-prose">{t('rewards.v2.rebate.perksSub')}</p>

      <div className="rwd-scratch-grid">
        {SCRATCH_CARDS.map((card) => (
          <ScratchCard
            key={card.id}
            card={card}
            revealed={Boolean(revealedMap[card.id])}
            onReveal={revealCard}
            onCopy={copy}
            t={t}
          />
        ))}
      </div>

      <p className="rwd-fine">{t('rewards.v2.rebate.perksNote')}</p>
    </section>
  );
}
