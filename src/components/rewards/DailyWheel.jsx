import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import TierTotem from './TierTotem';
import { useTelegram } from '../../context/TelegramContext';
import { useAppStore } from '../../store/useAppStore';
import { tierFor } from '../../lib/ranks';
import { WHEEL_POINT_VALUE } from '../../lib/rewards/economy';
import { openUrl } from '../../lib/browser';
import { copyText } from '../../lib/share';
import { PERK_OFFERS } from './perkOffers';
import {
  BONUS_SEGMENTS, DAILY_SEGMENTS, applySpin, drawSpin, useRewardsHub, wheelStatus
} from '../../lib/rewards/wheel';
import { IconArrowUpRight, IconCopy, IconSparkle } from '../Icons';

const CENTER = 120;
const RADIUS = 98;

const polar = (radius, degrees) => {
  const rad = ((degrees - 90) * Math.PI) / 180;
  return [CENTER + radius * Math.cos(rad), CENTER + radius * Math.sin(rad)];
};

function sectorPath(index, count) {
  const step = 360 / count;
  const start = index * step;
  const end = start + step;
  const [x1, y1] = polar(RADIUS, start);
  const [x2, y2] = polar(RADIUS, end);
  const large = step > 180 ? 1 : 0;
  return `M${CENTER} ${CENTER} L${x1.toFixed(2)} ${y1.toFixed(2)} A${RADIUS} ${RADIUS} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
}

const findPerk = (id) => PERK_OFFERS.find((p) => p.id === id) || null;

/**
 * DAILY FORTUNE WHEEL — real points + real partner link prizes.
 *
 * The sector is drawn BEFORE the animation and applied immediately, so closing
 * the tab mid-spin cannot lose a prize. Point credit goes through the store/server
 * (see lib/rewards/wheel.js); partner gift-card/service prizes unlock directly
 * with copyable coupon codes and safe in-app browser launch (`openUrl`).
 */
export default function DailyWheel() {
  const { t, i18n } = useTranslation();
  const { haptic } = useTelegram();
  const points = useAppStore((s) => s.points);
  const hub = useRewardsHub();
  const tier = tierFor(points);
  const isFa = !i18n.language || i18n.language.startsWith('fa') || i18n.language.startsWith('ar');

  const [now, setNow] = useState(() => Date.now());
  const [mode, setMode] = useState('daily');
  const [angle, setAngle] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [spinMode, setSpinMode] = useState(null);
  const [result, setResult] = useState(null);
  const [previewPerk, setPreviewPerk] = useState(null);
  const timer = useRef(null);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const id = setInterval(tick, 60_000);
    window.addEventListener('focus', tick);
    return () => { clearInterval(id); window.removeEventListener('focus', tick); };
  }, []);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const status = wheelStatus(now);
  const dailyReady = status.canSpin;
  const bonusReady = hub.bonusSpins > 0;

  useEffect(() => {
    if (spinning) return;
    if (!dailyReady && bonusReady) setMode('bonus');
    else if (dailyReady) setMode('daily');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dailyReady, bonusReady, spinning]);

  const activeMode = spinMode || mode;
  const pool = activeMode === 'bonus' ? BONUS_SEGMENTS : DAILY_SEGMENTS;
  const step = 360 / pool.length;
  const canSpin = spinning
    ? false
    : mode === 'bonus'
      ? bonusReady
      : dailyReady;

  const wheelPerks = useMemo(
    () => pool
      .filter((seg) => seg.kind === 'perk' && seg.perkId)
      .map((seg) => ({ seg, offer: findPerk(seg.perkId) }))
      .filter((row) => Boolean(row.offer)),
    [pool]
  );

  const unlockedList = useMemo(
    () => (hub.unlockedPerks || [])
      .map((u) => findPerk(u.id))
      .filter(Boolean),
    [hub.unlockedPerks]
  );

  const legend = useMemo(() => ([
    { id: 'points', glyph: '✦', tone: '#00ff9d', label: t('rewards.v2.wheel.legend.points', { n: WHEEL_POINT_VALUE }) },
    { id: 'perk', glyph: '🎁', tone: '#38bdf8', label: isFa ? 'جوایز لینک واقعی' : 'Real partner rewards' },
    { id: 'nft', glyph: '◈', tone: '#00e5ff', label: t('rewards.v2.wheel.legend.nft') },
    { id: 'bonus', glyph: '↻', tone: '#ffb300', label: t('rewards.v2.wheel.legend.bonus') }
  ]), [t, isFa]);

  const spin = () => {
    if (!canSpin) return;
    haptic?.('light');
    setPreviewPerk(null);
    const draw = drawSpin({ bonus: mode === 'bonus' });
    const applied = applySpin(draw, { tierId: tier.id });
    if (!applied) {
      setNow(Date.now());
      return;
    }

    const center = draw.index * step + step / 2;
    const jitter = (Math.random() - 0.5) * step * 0.52;
    const base = Math.ceil((angle + 1440) / 360) * 360;
    const desired = ((360 - center) % 360 + 360) % 360;
    let target = base + desired + jitter;
    if (target < angle + 1440) target += 360;

    setResult(null);
    setSpinMode(mode);
    setAngle(target);
    setSpinning(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setSpinning(false);
      setSpinMode(null);
      setResult(applied);
      haptic?.('success');
    }, 4300);
  };

  const copyCode = async (code) => {
    const ok = await copyText(code);
    useAppStore.getState().notify(ok ? 'linkCopied' : 'copyFailed', ok ? 'success' : 'error');
    haptic?.(ok ? 'success' : 'error');
  };

  const resultText = () => {
    if (!result) return null;
    const { segment } = result;
    if (segment.kind === 'perk') {
      const offer = result.perkOffer || findPerk(segment.perkId);
      return isFa
        ? `تبریک! جایزهٔ ${offer?.name || 'پیشنهاد ویژه'} (+۱ شانس ایردراپ) برنده شدی`
        : `Unlocked ${offer?.name || 'Partner Reward'} (+1 airdrop entry)!`;
    }
    if (segment.kind === 'points') {
      if (result.pointsCredited) {
        return t('rewards.v2.wheel.result.points', { n: segment.pts });
      }
      return t('rewards.v2.wheel.result.alreadyCredited');
    }
    if (segment.kind === 'nft') {
      if (result.nftAdded) {
        return t('rewards.v2.wheel.result.nft', { tier: t(`rank.tier.${result.nftTier}`) });
      }
      return t('rewards.v2.wheel.result.nftDup');
    }
    if (segment.kind === 'entries') {
      return result.entryAdded === 1
        ? t('rewards.v2.wheel.result.entryOne')
        : t('rewards.v2.wheel.result.entryMany', { n: result.entryAdded });
    }
    return t('rewards.v2.wheel.result.bonus');
  };

  const remainingLabel = spinning
    ? t('rewards.v2.wheel.spinning')
    : mode === 'bonus'
      ? t('rewards.v2.wheel.bonusLeft', { n: hub.bonusSpins })
      : dailyReady
        ? t('rewards.v2.wheel.onePerDay')
        : t('rewards.v2.wheel.comeBack', { h: status.hoursLeft });

  const wonPerk = result?.segment?.kind === 'perk'
    ? (result.perkOffer || findPerk(result.segment.perkId))
    : null;
  const activePerkCard = wonPerk || previewPerk;

  return (
    <section className="rwd-card rwd-wheel-card" id="rwd-wheel">
      <header className="rwd-sec-head">
        <div>
          <div className="rwd-kicker">{t('rewards.v2.wheel.kicker')}</div>
          <h3 className="rwd-sec-title">{t('rewards.v2.wheel.title')}</h3>
        </div>
        <span className="rwd-chip">
          <span className="rwd-chip-dot" style={{ background: tier.color }} />
          {t('rewards.v2.wheel.spinsToday', { n: dailyReady ? 1 : 0 })}
        </span>
      </header>

      <p className="rwd-prose rwd-wheel-sub">{t('rewards.v2.wheel.sub')}</p>

      <div className="rwd-wheel-stage rwd-wheel-stage--glass">
        <div className="rwd-wheel-glow" aria-hidden="true" style={{ '--tone': tier.color }} />
        <div className="rwd-wheel-pointer" aria-hidden="true">
          <svg viewBox="0 0 24 30" width="24" height="30">
            <defs>
              <linearGradient id="rwd-wheel-pin" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#ffe9a8" />
                <stop offset=".45" stopColor="var(--rgb-5)" />
                <stop offset="1" stopColor="#b26a00" />
              </linearGradient>
            </defs>
            <path d="M12 29 C12 29 21 15 21 8 A9 9 0 0 0 3 8 C3 15 12 29 12 29 Z" fill="url(#rwd-wheel-pin)" stroke="rgba(0,0,0,.35)" strokeWidth="1" />
            <circle cx="12" cy="8" r="3.4" fill="#0a0f16" opacity=".55" />
          </svg>
        </div>

        <motion.div
          className="rwd-wheel-disc"
          animate={{ rotate: angle }}
          transition={spinning
            ? { duration: 4.2, ease: [0.12, 0.78, 0.12, 1] }
            : { duration: 0 }}
          style={{ '--wheel-tone': tier.color }}
        >
          <svg viewBox="0 0 240 240" role="img" aria-label={t('rewards.v2.wheel.title')}>
            <defs>
              <radialGradient id="rwd-wheel-sheen" cx="50%" cy="32%" r="68%">
                <stop offset="0" stopColor="#fff" stopOpacity=".36" />
                <stop offset=".5" stopColor="#fff" stopOpacity=".06" />
                <stop offset="1" stopColor="#000" stopOpacity=".32" />
              </radialGradient>
              <linearGradient id="rwd-wheel-rim" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0" stopColor="#f8fafc" stopOpacity=".68" />
                <stop offset=".35" stopColor="#38bdf8" stopOpacity=".35" />
                <stop offset=".68" stopColor="#a855f7" stopOpacity=".3" />
                <stop offset="1" stopColor="#1e293b" stopOpacity=".6" />
              </linearGradient>
              <radialGradient id="rwd-wheel-plate" cx="50%" cy="36%" r="72%">
                <stop offset="0" stopColor="#172036" />
                <stop offset="1" stopColor="#050812" />
              </radialGradient>
            </defs>

            <circle cx="120" cy="120" r="117" fill="#000" opacity=".45" />
            <circle cx="120" cy="120" r="113" fill="url(#rwd-wheel-rim)" />
            <circle cx="120" cy="120" r="106" fill="url(#rwd-wheel-plate)" />

            {pool.map((segment, index) => {
              const mid = index * step + step / 2;
              const [gx, gy] = polar(78, mid);
              const [tx, ty] = polar(56, mid);
              const [ex, ey] = polar(98, mid);
              const label = isFa ? (segment.labelFa || '') : (segment.labelEn || '');
              return (
                <g key={`${segment.id}-${index}`}>
                  <path
                    d={sectorPath(index, pool.length)}
                    fill={segment.color}
                    fillOpacity={index % 2 === 0 ? 0.25 : 0.13}
                    stroke="rgba(255,255,255,.16)"
                    strokeWidth="1"
                  />
                  <line x1="120" y1="120" x2={ex} y2={ey} stroke={segment.color} strokeOpacity=".26" strokeWidth="1" />
                  <text
                    x={gx}
                    y={gy}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={segment.color}
                    fontSize="14.5"
                    style={{ filter: `drop-shadow(0 0 6px ${segment.color})` }}
                  >
                    {segment.glyph}
                  </text>
                  {label && (
                    <text
                      x={tx}
                      y={ty}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill="#f8fafc"
                      fontSize="7.4"
                      fontWeight="800"
                      transform={`rotate(${mid} ${tx.toFixed(1)} ${ty.toFixed(1)})`}
                      style={{ opacity: 0.92 }}
                    >
                      {label}
                    </text>
                  )}
                </g>
              );
            })}

            <circle cx="120" cy="120" r="98" fill="url(#rwd-wheel-sheen)" pointerEvents="none" />
            <circle cx="120" cy="120" r="99" fill="none" stroke={tier.color} strokeOpacity=".45" strokeWidth="1.6" />
            <circle cx="120" cy="120" r="103" fill="none" stroke="rgba(255,255,255,.1)" strokeWidth="1" />

            {Array.from({ length: 24 }).map((_, i) => {
              const [x, y] = polar(108, i * 15);
              return (
                <circle
                  key={i}
                  cx={x}
                  cy={y}
                  r={i % 2 ? 1.1 : 2}
                  fill={i % 2 ? 'rgba(255,255,255,.45)' : tier.color}
                  opacity={i % 2 ? 0.72 : 1}
                />
              );
            })}

            <circle cx="120" cy="120" r="37" fill="rgba(7,11,22,.94)" stroke={tier.color} strokeOpacity=".52" strokeWidth="1.5" />
            <circle cx="120" cy="120" r="42" fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="1" strokeDasharray="2 6" />
          </svg>
        </motion.div>

        <span className="rwd-wheel-core">
          <TierTotem tier={tier.id} size={56} idle={!spinning} interactive={!spinning} />
        </span>
      </div>

      <div className="rwd-wheel-actions">
        {hub.bonusSpins > 0 && (
          <div className="rwd-seg" role="group" aria-label={t('rewards.v2.wheel.mode')}>
            <button
              type="button"
              className={`rwd-seg-btn${mode === 'daily' ? ' active' : ''}`}
              onClick={() => { setMode('daily'); setResult(null); haptic?.('select'); }}
              disabled={spinning}
            >
              {t('rewards.v2.wheel.dailyMode')}
            </button>
            <button
              type="button"
              className={`rwd-seg-btn${mode === 'bonus' ? ' active' : ''}`}
              onClick={() => { setMode('bonus'); setResult(null); haptic?.('select'); }}
              disabled={spinning}
            >
              {t('rewards.v2.wheel.bonusMode', { n: hub.bonusSpins })}
            </button>
          </div>
        )}

        <button
          type="button"
          className="btn btn-primary rwd-spin-btn"
          onClick={spin}
          disabled={!canSpin}
        >
          <span className="rwd-spin-ico" aria-hidden="true">✦</span>
          {remainingLabel}
        </button>
      </div>

      {/* Win Result Banner */}
      <AnimatePresence>
        {result && !spinning && (
          <motion.div
            className={`rwd-wheel-result kind-${result.segment.kind}`}
            initial={{ opacity: 0, y: 10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ type: 'spring', stiffness: 320, damping: 26 }}
          >
            <span className="rwd-wheel-result-glyph" aria-hidden="true">{result.segment.glyph}</span>
            <div style={{ flex: 1 }}>
              <div className="rwd-wheel-result-title">{resultText()}</div>
              <div className="rwd-wheel-result-sub">
                {result.segment.kind === 'perk'
                  ? (isFa ? 'پیشنهاد واقعی شریک تجاری فعال شد — از کارت زیر کد را کپی و وارد لینک شوید.' : 'Real partner offer unlocked — copy your code or open the partner offer below.')
                  : result.fallbackEntry
                    ? t('rewards.v2.wheel.result.fallbackNote')
                    : result.segment.kind === 'nft' && !result.nftAdded
                      ? t('rewards.v2.wheel.result.dupNote')
                      : t('rewards.v2.wheel.result.note')}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Active Won or Selected Real Partner Prize Card */}
      {activePerkCard && !spinning && (
        <div
          className="rwd-wheel-perk-card"
          style={{ '--pk-1': activePerkCard.c1, '--pk-2': activePerkCard.c2 }}
        >
          <div className="rwd-wheel-perk-top">
            <div>
              <span className="rwd-wheel-perk-kicker">
                <IconSparkle width={12} height={12} />
                {wonPerk
                  ? (isFa ? 'جایزهٔ برنده شده در گردونه' : 'Won on Wheel')
                  : (isFa ? 'پیش‌نمایش جایزهٔ واقعی گردونه' : 'Wheel Prize Preview')}
              </span>
              <div className="rwd-wheel-perk-title">
                {activePerkCard.name} · {activePerkCard.countryFlag} {isFa ? activePerkCard.countryFa : activePerkCard.countryEn}
              </div>
            </div>
            {previewPerk && !wonPerk && (
              <button
                type="button"
                className="rwd-wheel-perk-close"
                onClick={() => setPreviewPerk(null)}
                aria-label={isFa ? 'بستن' : 'Close'}
              >
                ×
              </button>
            )}
          </div>
          <p className="rwd-wheel-perk-desc">{isFa ? activePerkCard.descFa : activePerkCard.descEn}</p>
          <div className="rwd-wheel-perk-actions">
            {activePerkCard.coupon && (
              <button
                type="button"
                className="rwd-wheel-perk-copy"
                onClick={() => copyCode(activePerkCard.coupon)}
              >
                <IconCopy width={13} height={13} />
                <span className="mono">{activePerkCard.coupon}</span>
              </button>
            )}
            <button
              type="button"
              className="rwd-wheel-perk-open"
              onClick={() => openUrl(activePerkCard.url)}
            >
              <span>{isFa ? 'دریافت جایزه و ورود به لینک' : 'Claim & Open Offer'}</span>
              <IconArrowUpRight width={14} height={14} />
            </button>
          </div>
        </div>
      )}

      {/* Real Partner Prizes Showcase Strip */}
      <div className="rwd-wheel-prizes-box">
        <div className="rwd-wheel-prizes-head">
          <span>{isFa ? 'جوایز واقعی داخل این گردونه' : 'Real partner rewards on this wheel'}</span>
          <span className="rwd-pill">{wheelPerks.length}</span>
        </div>
        <div className="rwd-wheel-prizes-rail">
          {wheelPerks.map(({ seg, offer }) => (
            <button
              key={seg.id}
              type="button"
              className={`rwd-wheel-prize-pill${previewPerk?.id === offer.id ? ' active' : ''}`}
              style={{ '--pk-1': offer.c1, '--pk-2': offer.c2 }}
              onClick={() => {
                setPreviewPerk((cur) => (cur?.id === offer.id ? null : offer));
                haptic?.('select');
              }}
            >
              <span>{offer.countryFlag}</span>
              <span className="rwd-wheel-prize-name">{offer.name}</span>
              {offer.coupon && <span className="rwd-wheel-prize-code mono">{offer.coupon}</span>}
            </button>
          ))}
        </div>

        {unlockedList.length > 0 && (
          <div className="rwd-wheel-unlocked">
            <span className="rwd-wheel-unlocked-lbl">
              {isFa ? `جوایز بازشدهٔ شما (${unlockedList.length}):` : `Your unlocked prizes (${unlockedList.length}):`}
            </span>
            <div className="rwd-wheel-unlocked-row">
              {unlockedList.map((offer) => (
                <button
                  key={offer.id}
                  type="button"
                  className="rwd-wheel-unlocked-chip"
                  onClick={() => openUrl(offer.url)}
                >
                  <span>{offer.countryFlag} {offer.name}</span>
                  <IconArrowUpRight width={12} height={12} />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="rwd-wheel-legend">
        {legend.map((row) => (
          <span key={row.id} className="rwd-wheel-legend-item">
            <span className="rwd-wheel-legend-glyph" style={{ color: row.tone }}>{row.glyph}</span>
            {row.label}
          </span>
        ))}
      </div>

      <p className="rwd-fine">{t('rewards.v2.wheel.note')}</p>
    </section>
  );
}
