import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { FBT_TIERS, fbtFromPoints, fbtTier } from '../../lib/fbt';
import { fmtNum } from '../../lib/format';
import { copyText } from '../../lib/share';
import { openUrl } from '../../lib/browser';
import { useAppStore } from '../../store/useAppStore';
import { useTelegram } from '../../context/TelegramContext';
import Sheet from '../Sheet';
import {
  IconArrowUpRight,
  IconCheck,
  IconCopy,
  IconGlobe,
  IconLink,
  IconRefresh,
  IconShield,
  IconSparkle
} from '../Icons';
import { PERK_CATEGORIES, PERK_OFFERS } from './perkOffers';

/**
 * FBT LADDER + SHOP-STYLE GLASS PERK & GIFT-CARD SHOWCASE.
 *
 * Keeps the honest FBT_TIERS fee-discount ladder (`lib/fbt.js`), and upgrades
 * the "کارت‌های تخفیف اسکرچ FBT" section into a modern glassmorphic Shop-tile
 * grid of partner gift cards, hosting, AI, travel/eSIM, beauty/health & tech
 * offers with category filters, supported country badges, and a popup sheet
 * containing an interactive top scratch-off coupon box, description & link.
 */

const SCRATCH_STORAGE = 'fbt_scratch_cards_v2';

const FBT_NATIVE_PERKS = [
  {
    id: 'fbt-spark',
    name: 'Spark Fee Booster',
    monogram: 'S5',
    brand: 'FBT Swap',
    category: 'fbt',
    categoryFa: 'کارمزد FBT',
    categoryEn: 'FBT Fee',
    countryFlag: '⚡',
    countryFa: 'سراسر شبکه FBT',
    countryEn: 'All Networks',
    coupon: 'FBT-SPARK-5',
    c1: '#0ea5e9',
    c2: '#38bdf8',
    badgeFa: '−5 bps',
    badgeEn: '−5 bps',
    summaryFa: '۵ واحد پایه تخفیف فصلی روی کارمزد سواپ FBT',
    summaryEn: '5 bps seasonal fee rebate on FBT swaps',
    descFa: 'کارت تخفیف فصلی اسپارک ویژه کاربران فعال FBT؛ کد را اسکرچ و ذخیره کنید.',
    descEn: 'Seasonal Spark fee booster voucher for active FBT traders. Scratch to reveal and copy your code.',
    url: null
  },
  {
    id: 'fbt-pulse',
    name: 'Pulse Route Shield',
    monogram: 'P10',
    brand: 'FBT Bridge',
    category: 'fbt',
    categoryFa: 'کارمزد FBT',
    categoryEn: 'FBT Fee',
    countryFlag: '⚡',
    countryFa: 'مسیرهای بین‌زنجیره‌ای',
    countryEn: 'Cross-Chain',
    coupon: 'FBT-PULSE-10',
    c1: '#10b981',
    c2: '#34d399',
    badgeFa: '−10 bps',
    badgeEn: '−10 bps',
    summaryFa: '۱۰ واحد پایه بازگشت کارمزد مسیرهای بین‌زنجیره‌ای',
    summaryEn: '10 bps cross-chain routing fee shield',
    descFa: 'سپر بازگشت کارمزد پالس برای انتقال و سواپ‌های میان‌زنجیره‌ای در پلتفرم FBT.',
    descEn: 'Pulse route shield offering 10 bps fee rebate across supported cross-chain routes.',
    url: null
  },
  {
    id: 'fbt-prime',
    name: 'Prime VIP Pass',
    monogram: 'VIP',
    brand: 'FBT Prime',
    category: 'fbt',
    categoryFa: 'کارمزد FBT',
    categoryEn: 'FBT Fee',
    countryFlag: '⚡',
    countryFa: 'سطوح VIP شبکه FBT',
    countryEn: 'FBT VIP Tier',
    coupon: 'FBT-PRIME-15',
    c1: '#6366f1',
    c2: '#a855f7',
    badgeFa: '−15 bps',
    badgeEn: '−15 bps',
    summaryFa: '۱۵ واحد پایه امتیاز ویژه روی نردبان کارمزد FBT',
    summaryEn: '15 bps priority rebate on the FBT fee ladder',
    descFa: 'کارت طلایی پرایم VIP برای بهره‌مندی از حداکثر تخفیف فصلی نردبان امتیاز FBT.',
    descEn: 'Prime VIP voucher granting 15 bps priority rebate on the FBT fee tier ladder.',
    url: null
  }
];

const ALL_PERKS = [...PERK_OFFERS, ...FBT_NATIVE_PERKS];

const ALL_CATEGORIES = [
  ...PERK_CATEGORIES,
  { id: 'fbt', labelFa: 'کارت FBT', labelEn: 'FBT Vouchers' }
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

function safeHost(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Crisp category emblem rendered inside each Shop-style glass poster stage. */
function PerkArtwork({ category }) {
  if (category === 'hosting') {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="rwd-perk-svg" aria-hidden="true">
        <rect x="8" y="10" width="32" height="11" rx="3.5" stroke="currentColor" strokeWidth="2" />
        <rect x="8" y="27" width="32" height="11" rx="3.5" stroke="currentColor" strokeWidth="2" />
        <circle cx="14.5" cy="15.5" r="1.8" fill="currentColor" />
        <circle cx="14.5" cy="32.5" r="1.8" fill="currentColor" />
        <path d="M21 15.5h13M21 32.5h13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  if (category === 'ai') {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="rwd-perk-svg" aria-hidden="true">
        <path d="M24 7l3.6 9.4L37 20l-9.4 3.6L24 33l-3.6-9.4L11 20l9.4-3.6L24 7z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        <path d="M36 30l1.8 4.2L42 36l-4.2 1.8L36 42l-1.8-4.2L30 36l4.2-1.8L36 30z" fill="currentColor" opacity="0.85" />
      </svg>
    );
  }
  if (category === 'travel') {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="rwd-perk-svg" aria-hidden="true">
        <circle cx="24" cy="24" r="15" stroke="currentColor" strokeWidth="2" />
        <ellipse cx="24" cy="24" rx="6.5" ry="15" stroke="currentColor" strokeWidth="1.8" />
        <path d="M9.5 24h29M12.5 16h23M12.5 32h23" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (category === 'wellness') {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="rwd-perk-svg" aria-hidden="true">
        <path d="M37 11C23 11 13 19 13 33c10 0 24-6 24-22z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        <path d="M13 36c4-6 10-12 18-17" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  if (category === 'techGift') {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="rwd-perk-svg" aria-hidden="true">
        <rect x="8" y="15" width="32" height="22" rx="4" stroke="currentColor" strokeWidth="2" />
        <path d="M8 22h32M24 15v22" stroke="currentColor" strokeWidth="2" />
        <path d="M24 15c-2.8 0-5.5-1.7-5.5-4.2 0-1.6 1.2-2.8 2.7-2.8 2 0 2.8 2.4 2.8 7zm0 0c2.8 0 5.5-1.7 5.5-4.2 0-1.6-1.2-2.8-2.7-2.8-2 0-2.8 2.4-2.8 7z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 48 48" fill="none" className="rwd-perk-svg" aria-hidden="true">
      <path d="M26 7L12 26h11l-2 15 15-19H25l1-15z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

/** Interactive top scratch-off coupon box inside the detail popup. */
function PopupScratchBox({ item, revealed, onReveal, onReset, onCopy, isFa }) {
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
    grad.addColorStop(0.35, '#475569');
    grad.addColorStop(0.7, '#334155');
    grad.addColorStop(1, '#0f172a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(226, 232, 240, 0.16)';
    ctx.lineWidth = 10;
    for (let x = -h; x < w + h; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + h, h);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
    ctx.font = 'bold 15px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      isFa ? '✦ برای نمایش کوپن بخراش یا لمس کن ✦' : '✦ SCRATCH OR TAP FOR COUPON ✦',
      w / 2,
      h / 2
    );
    strokesRef.current = 0;
  }, [isFa]);

  useEffect(() => {
    if (!revealed) paintFoil();
  }, [revealed, paintFoil, item?.id]);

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
    ctx.arc(x, y, 26, 0, Math.PI * 2);
    ctx.fill();

    strokesRef.current += 1;
    if (strokesRef.current >= 12) {
      onReveal(item.id);
    }
  };

  return (
    <div
      className={`rwd-perk-scratch${revealed ? ' is-revealed' : ''}`}
      style={{ '--pk-1': item.c1, '--pk-2': item.c2 }}
    >
      <div className="rwd-perk-scratch-inner">
        <div className="rwd-perk-scratch-head">
          <span className="rwd-perk-scratch-kicker">
            <IconSparkle width={13} height={13} />
            {isFa ? 'باکس کوپن و اسکرچ اختصاصی' : 'Scratch Coupon Box'}
          </span>
          {revealed && (
            <button
              type="button"
              className="rwd-perk-scratch-reset"
              onClick={() => onReset(item.id)}
              title={isFa ? 'اسکرچ مجدد' : 'Reset foil'}
              aria-label={isFa ? 'اسکرچ مجدد' : 'Reset foil'}
            >
              <IconRefresh width={12} height={12} />
            </button>
          )}
        </div>

        {item.coupon ? (
          <div className="rwd-perk-code-row">
            <div className="rwd-perk-code-box">
              <span className="rwd-perk-code-label">{isFa ? 'کد تخفیف / معرف' : 'Coupon Code'}</span>
              <span className="rwd-perk-code-val mono">{item.coupon}</span>
            </div>
            <button
              type="button"
              className="rwd-perk-copy-btn"
              onClick={() => onCopy(item.coupon)}
            >
              <IconCopy width={14} height={14} />
              <span>{isFa ? 'کپی کد' : 'Copy'}</span>
            </button>
          </div>
        ) : (
          <div className="rwd-perk-auto-row">
            <span className="rwd-perk-auto-check">
              <IconCheck width={14} height={14} />
            </span>
            <div>
              <div className="rwd-perk-auto-title">
                {isFa ? 'تخفیف خودکار روی لینک فعال شد' : 'Partner Deal Auto-Applied via Link'}
              </div>
              <div className="rwd-perk-auto-sub">
                {isFa ? 'نیازی به کد دستی نیست — با دکمه زیر مستقیم وارد پیشنهاد شوید.' : 'No manual code needed — tap the offer button below to redeem.'}
              </div>
            </div>
          </div>
        )}
      </div>

      {!revealed && (
        <div className="rwd-perk-foil-wrap">
          <canvas
            ref={canvasRef}
            width={440}
            height={144}
            className="rwd-perk-canvas"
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
            className="rwd-perk-reveal-btn"
            onClick={() => onReveal(item.id)}
          >
            {isFa ? 'اسکرچ و نمایش' : 'Reveal'}
          </button>
        </div>
      )}
    </div>
  );
}

export default function RebateLadder({ points }) {
  const { t, i18n } = useTranslation();
  const { haptic } = useTelegram();
  const [revealedMap, setRevealedMap] = useState(loadScratched);
  const [category, setCategory] = useState('all');
  const [selected, setSelected] = useState(null);

  const isFa = !i18n.language || i18n.language.startsWith('fa') || i18n.language.startsWith('ar');
  const fbt = fbtFromPoints(points);
  const balance = useMemo(() => fbtTier(fbt), [fbt]);
  const currentId = balance.tier.id;

  const filteredOffers = useMemo(() => {
    if (category === 'all') return ALL_PERKS;
    return ALL_PERKS.filter((item) => item.category === category);
  }, [category]);

  const revealCard = (id) => {
    setRevealedMap((prev) => {
      if (prev[id]) return prev;
      const next = { ...prev, [id]: true };
      saveScratched(next);
      return next;
    });
    haptic?.('success');
  };

  const resetOne = (id) => {
    setRevealedMap((prev) => {
      const next = { ...prev };
      delete next[id];
      saveScratched(next);
      return next;
    });
    haptic?.('select');
  };

  const resetAll = () => {
    setRevealedMap({});
    saveScratched({});
    haptic?.('select');
  };

  const copy = async (code) => {
    const ok = await copyText(code);
    useAppStore.getState().notify(ok ? 'linkCopied' : 'copyFailed', ok ? 'success' : 'error');
    haptic?.(ok ? 'success' : 'error');
  };

  const revealedCount = ALL_PERKS.filter((c) => revealedMap[c.id]).length;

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
        <div className="rwd-perks-head-actions">
          <span className="rwd-pill">{revealedCount}/{ALL_PERKS.length}</span>
          {revealedCount > 0 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={resetAll}
              aria-label={t('rewards.v2.scratch.reset', { defaultValue: 'اسکرچ مجدد' })}
            >
              <IconRefresh width={12} height={12} />
            </button>
          )}
        </div>
      </div>
      <p className="rwd-prose">
        {isFa
          ? 'روی هر کارت بزنید تا پاپ‌آپ اختصاصی با باکس اسکرچ کد کوپن در بالا، توضیحات کامل، کشور پشتیبانی‌کننده و لینک مستقیم باز شود.'
          : 'Tap any glass perk card to open its popup with an interactive top scratch-off coupon box, supported countries, category details & direct link.'}
      </p>

      {/* Category Filter Pills */}
      <div className="rwd-perk-cats" role="tablist" aria-label={isFa ? 'دسته‌بندی مزایا' : 'Perk categories'}>
        {ALL_CATEGORIES.map((cat) => {
          const count = cat.id === 'all' ? ALL_PERKS.length : ALL_PERKS.filter((p) => p.category === cat.id).length;
          const active = category === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`rwd-perk-cat${active ? ' active' : ''}`}
              onClick={() => {
                setCategory(cat.id);
                haptic?.('select');
              }}
            >
              <span>{isFa ? cat.labelFa : cat.labelEn}</span>
              <span className="rwd-perk-cat-count mono">{count}</span>
            </button>
          );
        })}
      </div>

      {/* Shop-style Glassmorphic Grid */}
      <div className="rwd-perk-grid">
        {filteredOffers.map((item) => {
          const isScratched = Boolean(revealedMap[item.id]);
          return (
            <button
              key={item.id}
              type="button"
              className={`rwd-perk-tile${isScratched ? ' is-scratched' : ''}`}
              style={{ '--pk-1': item.c1, '--pk-2': item.c2 }}
              onClick={() => {
                setSelected(item);
                haptic?.('select');
              }}
            >
              <div className="rwd-perk-stage">
                <span className="rwd-perk-watermark" aria-hidden="true">{item.monogram}</span>

                <div className="rwd-perk-stage-top">
                  <span className="rwd-perk-country-pill">
                    <span>{item.countryFlag}</span>
                    <span>{isFa ? item.countryFa : item.countryEn}</span>
                  </span>
                  <span className={`rwd-perk-status-pill${isScratched ? ' is-open' : ''}`}>
                    {isScratched ? (isFa ? 'باز شده ✓' : 'Open ✓') : (isFa ? 'اسکرچ ✦' : 'Scratch ✦')}
                  </span>
                </div>

                <div className="rwd-perk-emblem">
                  <PerkArtwork category={item.category} />
                </div>

                <span className="rwd-perk-brand-chip">{item.brand}</span>
                <span className="rwd-perk-shine" aria-hidden="true" />
              </div>

              <div className="rwd-perk-body">
                <div className="rwd-perk-kicker">
                  <span>{isFa ? item.categoryFa : item.categoryEn}</span>
                  <span className="rwd-perk-badge-pill">{isFa ? item.badgeFa : item.badgeEn}</span>
                </div>
                <div className="rwd-perk-title">{item.name}</div>
                <div className="rwd-perk-summary">{isFa ? item.summaryFa : item.summaryEn}</div>
                <div className="rwd-perk-foot">
                  <span className="rwd-perk-coupon-hint">
                    {item.coupon
                      ? (isFa ? 'دارای کد اسکرچ' : 'Scratch code')
                      : (isFa ? 'لینک تخفیف مستقیم' : 'Direct link')}
                  </span>
                  <span className="rwd-perk-open-arrow">
                    {isFa ? 'مشاهده' : 'Open'}
                    <IconArrowUpRight width={13} height={13} />
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <p className="rwd-fine">
        {isFa
          ? 'تمام لینک‌ها و کدهای کوپن از شرکای معرفی‌شده متصل هستند. برای مشاهده کد، باکس بالای پاپ‌آپ را اسکرچ کنید.'
          : 'All partner links and referral codes open directly in your secure browser. Scratch the top coupon box inside each card to reveal.'}
      </p>

      {/* Glassmorphic Detail Popup with Top Scratch Coupon Box */}
      <Sheet
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? selected.name : ''}
        size="md"
        className="rwd-perk-sheet"
      >
        {selected && (
          <div className="rwd-perk-modal" style={{ '--pk-1': selected.c1, '--pk-2': selected.c2 }}>
            {/* 1. TOP SCRATCH-OFF COUPON BOX */}
            <PopupScratchBox
              item={selected}
              revealed={Boolean(revealedMap[selected.id])}
              onReveal={revealCard}
              onReset={resetOne}
              onCopy={copy}
              isFa={isFa}
            />

            {/* 2. CATEGORY & SUPPORTED COUNTRY GLASS PILLS */}
            <div className="rwd-perk-meta-grid">
              <div className="rwd-perk-meta-card">
                <span className="rwd-perk-meta-label">{isFa ? 'کتگوری' : 'Category'}</span>
                <span className="rwd-perk-meta-val">{isFa ? selected.categoryFa : selected.categoryEn}</span>
              </div>
              <div className="rwd-perk-meta-card">
                <span className="rwd-perk-meta-label">
                  <IconGlobe width={12} height={12} /> {isFa ? 'کشور پشتیبانی‌کننده' : 'Supported Region'}
                </span>
                <span className="rwd-perk-meta-val">
                  {selected.countryFlag} {isFa ? selected.countryFa : selected.countryEn}
                </span>
              </div>
            </div>

            {/* 3. DESCRIPTION GLASS PANEL */}
            <div className="rwd-perk-desc-box">
              <div className="rwd-perk-desc-head">
                <span className="rwd-perk-brand-tag">{selected.brand}</span>
                <span className="rwd-perk-badge-pill">{isFa ? selected.badgeFa : selected.badgeEn}</span>
              </div>
              <p className="rwd-perk-desc-text">{isFa ? selected.descFa : selected.descEn}</p>
              {selected.url && (
                <div className="rwd-perk-domain-row">
                  <IconLink width={12} height={12} />
                  <span className="mono">{safeHost(selected.url)}</span>
                </div>
              )}
            </div>

            {/* 4. DIRECT SCRATCH LINK / ACTION CTA */}
            <div className="rwd-perk-modal-actions">
              {selected.url ? (
                <button
                  type="button"
                  className="rwd-perk-cta-btn"
                  onClick={() => {
                    revealCard(selected.id);
                    openUrl(selected.url);
                  }}
                >
                  <span>{isFa ? 'باز کردن لینک تخفیف و خرید' : 'Open Partner Offer'}</span>
                  <IconArrowUpRight width={16} height={16} />
                </button>
              ) : (
                <button
                  type="button"
                  className="rwd-perk-cta-btn"
                  onClick={() => {
                    revealCard(selected.id);
                    copy(selected.coupon);
                  }}
                >
                  <IconCopy width={15} height={15} />
                  <span>{isFa ? 'اسکرچ و کپی کد FBT' : 'Reveal & Copy FBT Code'}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </Sheet>
    </section>
  );
}
