import { motion } from 'framer-motion';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { AnimatedSocial, useStill } from './AnimatedIcon';
import { IconBuilding, IconClock, IconTrend, IconSwap } from './Icons';
import { coinImage } from '../lib/coinImage';
import BrandMark from './BrandMark.jsx';
import { usePoints } from '../hooks/usePoints';
import { usePoll } from '../hooks/useMarket';
import { isMarketRoute, MARKET_PAGE_ROWS } from '../lib/marketRoute';
import { getMarkets } from '../lib/api';
import { useTelegram } from '../context/TelegramContext';
import { vsOf } from '../lib/currency';
import { fmtPct } from '../lib/format';
import { cachedHeadlines } from '../lib/news';
import { deriveMarketInsights, headerInsightItems } from '../lib/marketInsights';
import { useInsightEquities } from '../lib/insightSession';
import { useSettingsStore } from '../store/useSettingsStore';

const BRAND_MS = 2 * 60 * 1000;
const SPOTLIGHT_MS = 60 * 1000;

/* The brand coin lives in its own module now: the brand rail at the bottom of
   every screen draws the SAME mark, and a logo copied into two files is a logo
   that ends up subtly different in two places. Its own comment carries the
   history (it used to flip edge-on and vanish mid-cycle). */

function SpotlightMark({ spotlight }) {
  /* CoinGecko serves padded 250px "large" artwork; stretched into the 30px
     mark with `cover` that padding makes the coin look pushed down and
     cropped. Ask for the tight 50px variant and render it `contain`-ed and
     centered (CSS) so the whole coin is always visible. */
  const src = coinImage(spotlight?.item?.image, 'small') || spotlight?.item?.icon;
  const Fallback = spotlight?.kind === 'event' ? IconClock : spotlight?.kind === 'company' ? IconBuilding : IconTrend;
  return (
    <span className="header-spotlight-mark" aria-hidden="true">
      <Fallback width={17} height={17} />
      {src && (
        <img
          src={src}
          alt=""
          decoding="async"
          referrerPolicy="no-referrer"
          onError={(event) => { event.currentTarget.hidden = true; }}
        />
      )}
    </span>
  );
}

/**
 * Fixed-size header brand/market stage.
 *
 * The two layers are absolutely overlaid and only opacity/transform changes.
 * Neither content can participate in layout, so a long event title cannot
 * move the rank/settings controls or alter the header's width/height.
 */
export default function Header({ onOpenMore, moreOpen, chromeHidden = false } = {}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const still = useStill();
  /* Renamed from cogSpin when the header mark became the social button. */
  const [socialPulse, setSocialPulse] = useState(false);
  /* When the page is at the very top the header disappears INTO the page
     background (fully transparent). Once the user scrolls down it becomes
     the themed glass plate — black in the dark theme, white in light —
     exactly like the surface it had before. */
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    if (typeof window !== 'undefined') {
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
    }
    return () => {
      if (typeof window !== 'undefined') window.removeEventListener('scroll', onScroll);
    };
  }, []);
  const [news, setNews] = useState(() => cachedHeadlines());
  const [showSpotlight, setShowSpotlight] = useState(false);
  const [spotlightIndex, setSpotlightIndex] = useState(0);
  const { tier } = usePoints();

  /*
   * ─── THE REFRESH BUTTON IS GONE ─────────────────────────────────────────
   * It used to live here as an icon-button running `requestSoftRefresh()`.
   * That CONTRACT (lib/refresh.js: no reload, no remount, no new SignClient,
   * guard-respecting, single-flight) is unchanged and still exactly what
   * runs — only the trigger moved. `PullToRefresh.jsx` now wraps the routed
   * content and calls the identical `requestSoftRefresh()` on a downward
   * drag inside the packaged app/PWA, where there is no other way to
   * refresh. The web keeps its own browser pull-to-refresh / F5 and never
   * mounts that listener at all — see that file's header for why.
   */

  const currency = useSettingsStore((state) => state.currency);
  const vs = vsOf(currency);
  /*
   * ─── ONE LIST, NOT TWO (2026-11-12) ────────────────────────────────────────
   * The header polls the market list on EVERY route, for the one-minute
   * spotlight. It asked for 60 rows, and `getMarkets` keys its memo on the row
   * count — so on `/market`, where the page itself polls 250 rows, the two
   * calls were never the same cache entry. Every 30 s the page fetched 250
   * rows and every 180 s the header fetched 60 more that it could have read
   * for free, on the route where market data is most definitely already on
   * screen.
   *
   * On the market route the header now asks for the SAME size the page does,
   * so `markets:usd:1:250` is already warm and the header costs no request at
   * all. Elsewhere the three-minute, 60-row poll is unchanged: those routes
   * have no other copy of this list and a 250-row payload for a single
   * spotlight would be the wasteful choice.
   *
   * `deriveMarketInsights` picks leaders by scanning for a maximum, so a
   * larger list can only find a better leader — never a worse one.
   */
  /* React-router is the source of truth for the route: reading the global
     `location` would miss a client-side navigation entirely. */
  const onMarketRoute = isMarketRoute(useLocation().pathname);
  const headerPerPage = onMarketRoute ? MARKET_PAGE_ROWS : 60;
  // Header data changes on the scale of minutes, not seconds. A three-minute
  // poll is enough for the one-minute spotlight while avoiding a global
  // 30-second request on every route.
  const { data: markets } = usePoll(
    () => getMarkets({ perPage: headerPerPage, vs }),
    [vs, headerPerPage],
    3 * 60 * 1000
  );
  const equities = useInsightEquities();

  // App.jsx already refreshes this cache in the background. Re-read it rather
  // than launching another news request from the global header.
  useEffect(() => {
    const sync = () => setNews(cachedHeadlines());
    const soon = setTimeout(sync, 4500);
    const timer = setInterval(sync, 60 * 1000);
    return () => {
      clearTimeout(soon);
      clearInterval(timer);
    };
  }, []);

  const spotlights = useMemo(
    () => headerInsightItems(deriveMarketInsights({ markets: markets ?? [], equities, news })),
    [markets, equities, news]
  );
  const spotlight = spotlights.length ? spotlights[spotlightIndex % spotlights.length] : null;
  const visibleSpotlight = Boolean(!still && showSpotlight && spotlight);

  // The brand gets two minutes, one insight gets one minute, then the brand
  // returns before the next insight. Reduced-motion users keep the static
  // brand: no periodic peripheral-motion surprise and no transition at all.
  useEffect(() => {
    if (still || !spotlights.length) {
      setShowSpotlight(false);
      return undefined;
    }
    const timer = setTimeout(() => {
      if (showSpotlight) {
        setShowSpotlight(false);
        setSpotlightIndex((index) => (index + 1) % spotlights.length);
      } else {
        setShowSpotlight(true);
      }
    }, showSpotlight ? SPOTLIGHT_MS : BRAND_MS);
    return () => clearTimeout(timer);
  }, [showSpotlight, spotlightIndex, spotlights.length, still]);

  const spotlightLabel = spotlight ? t(`insights.header.${spotlight.kind}`) : '';
  const spotlightTitle = spotlight?.item?.title || spotlight?.item?.name || '';

  return (
    <header className={`top-bar${scrolled ? ' is-scrolled' : ''}${chromeHidden ? ' is-chrome-hidden' : ''}`}>
      <motion.div
        className="header-brand-stage"
        initial={{ opacity: 0, x: -14 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: still ? 0 : 0.45 }}
        data-spotlight={visibleSpotlight ? 'true' : 'false'}
      >
        <div className="brand header-brand-layer" aria-hidden={visibleSpotlight}>
          <BrandMark />
          <div className="brand-text">
            <span className="brand-name gradient-text">FBT Swap</span>
            <span className="brand-sub">decentralized exchange</span>
          </div>
        </div>

        <button
          type="button"
          className="header-spotlight-layer"
          tabIndex={visibleSpotlight ? 0 : -1}
          aria-hidden={!visibleSpotlight}
          aria-label={`${spotlightLabel}: ${spotlightTitle}`}
          title={spotlightTitle}
          onClick={() => navigate('/news?tab=insights')}
        >
          {spotlight && <SpotlightMark spotlight={spotlight} />}
          <span className="header-spotlight-copy">
            <small>{spotlightLabel}</small>
            <strong>{spotlightTitle}</strong>
          </span>
          {spotlight?.change24h != null && (
            <span className={spotlight.change24h >= 0 ? 'up header-spotlight-change' : 'down header-spotlight-change'}>
              {fmtPct(spotlight.change24h, 1)}
            </span>
          )}
        </button>
      </motion.div>

      <div className="row header-actions" style={{ gap: 7, alignItems: 'center' }}>
        {/* Market gets a direct Swap shortcut; every other screen keeps Rewards. */}
        <motion.button
          type="button"
          className={onMarketRoute ? 'rank-chip header-swap-link' : 'rank-chip'}
          onClick={() => navigate(onMarketRoute ? '/swap' : '/rewards')}
          whileTap={{ scale: 0.9 }}
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          aria-label={onMarketRoute ? t('nav.swap') : t(`rank.tier.${tier.id}`)}
          title={onMarketRoute ? t('nav.swap') : t(`rank.tier.${tier.id}`)}
          style={onMarketRoute ? undefined : { '--rank-glow': tier.glow, borderColor: tier.color }}
        >
          {onMarketRoute ? <IconSwap width={18} height={18} aria-hidden="true" /> : <span aria-hidden="true">{tier.icon}</span>}
        </motion.button>

        {/*
          ─── THIS BUTTON USED TO BE THE COG ─────────────────────────────────
          Requested: «در هیدر بجای ایکون تنظیمات یک ایکون دیگر باشد که وقتی
          میزنی روش صفحه اجتماعی باز شود». Settings is not lost — it is in
          the More sheet, in Quick Access, and on the social screen's own
          action row — so replacing the header mark costs no route.
        */}
        <motion.button
          type="button"
          className="icon-btn"
          aria-expanded={onOpenMore ? moreOpen : undefined}
          aria-haspopup={onOpenMore ? "dialog" : undefined}
          onClick={() => {
            if (onOpenMore) { onOpenMore(); return; }
            setSocialPulse(true);
            navigate('/social');
          }}
          onHoverStart={() => setSocialPulse(true)}
          onHoverEnd={() => setSocialPulse(false)}
          whileTap={{ scale: 0.9 }}
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.14 }}
          aria-label={t(onOpenMore ? 'nav.more' : 'nav.social')}
          title={t(onOpenMore ? 'nav.more' : 'nav.social')}
        >
          {onOpenMore ? <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg> : <AnimatedSocial active={socialPulse} still={still} width={16} height={16} />}
        </motion.button>
      </div>
    </header>
  );
}
