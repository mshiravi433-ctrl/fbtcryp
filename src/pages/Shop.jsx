import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
/* The shop is a lazy route; keep its visual layer out of the first paint. */
import '../styles/shop-modern.css';
import { AnimatePresence, motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import PageTransition, { riseIn, stagger } from '../components/PageTransition';
import InfoBox from '../components/InfoBox';
import Sheet from '../components/Sheet';
import ShopCountrySheet from '../components/ShopCountrySheet';
import ShopTile from '../components/ShopTile';
import ShopPromo from '../components/ShopPromo';
import ShopWeb3IdCard from '../components/ShopWeb3IdCard';
import ShareSheet from '../components/ShareSheet';
import HardwareWalletCard from '../components/HardwareWalletCard';
import { useStill } from '../components/AnimatedIcon';

const PayGatewayPanel = lazy(() => import('../components/PayGatewayPanel'));
/*
 * The in-store counter (TapToPay) rides the PAY tab, where the merchant's
 * whole payment story lives. Lazy like the gateway: it pulls QrScanner and
 * the NFC helpers, none of which belong in the eager graph.
 */
const TapToPay = lazy(() => import('../components/TapToPay'));
import { useTelegram } from '../context/TelegramContext';
import { useWallet } from '../context/WalletContext';
import { useSolanaWallet } from '../hooks/useSolanaWallet';
import { useAppStore } from '../store/useAppStore';
import { useShare } from '../hooks/useShare';
import { siteShareUrl } from '../lib/referral';
import { IconChevronLeft, IconQr, IconSearch } from '../components/Icons';
import { TOKENS } from '../lib/chains';
import { getBalances } from '../lib/swap';
import { readPortfolioSnapshot } from '../lib/portfolioSnapshot';
import { readSolanaPortfolio } from '../lib/solana/portfolio';
import {
  SHOP_PRICING_COINS,
  fetchShopCatalogue,
  fetchShopCountries,
  fetchShopProducts,
  fetchShopReadiness,
  fetchShopTrending,
  getShopCountry,
  normalizeShopCoin,
  reportShopInterest,
  setShopCountry
} from '../lib/shop';
import {
  orderRowsByTrending,
  pushRecentView,
  getRecentViews,
  resolveRecentViews,
  trendingHasHeat
} from '../lib/shopHub';
import {
  brandSlug,
  brandUrl,
  countryUrl,
  esimUrl,
  flightUrl,
  shopEarns,
  stayCityUrl,
  topUpUrl
} from '../lib/shopLinks';
import {
  IconArrowUpRight,
  IconBed,
  IconBolt,
  IconCard,
  IconChart,
  IconChevronDown,
  IconFlame,
  IconGamepad,
  IconGlobe,
  IconMail,
  IconMoney,
  IconPay,
  IconPlane,
  IconPlay,
  IconRecent,
  IconShare,
  IconShieldCheck,
  IconSim,
  IconSpark,
  IconStar,
  IconStore,
  IconSwap,
  IconTopUp
} from '../components/ShopIcons';
import { openUrl } from '../lib/browser';
import { FLIGHT_ROUTES, STAY_CITIES, flagOf } from '../lib/shopDestinations';
import { LANGUAGES } from '../i18n/languages';
import en from '../i18n/locales/en.json';
import { PROMO_IMAGES, PROMO_SLIDES } from '../lib/shopImages';
import {
  BUDGET_TIERS,
  QUICK_REGIONS,
  SHOP_USE_CASES,
  brandFavoriteKey,
  buildSwapShortfallPlan,
  filterByBudget,
  filterByUseCase,
  getShopFavorites,
  pickFavoriteBrands,
  pickFeaturedBrands,
  sortShopBrands,
  toggleShopFavorite
} from '../lib/shopCatalogTools';

/**
 * SHOP — Luxury Crypto Commerce Hub (`/shop`)
 * ---------------------------------------------------------------------------
 * Six verticals under one glass storefront:
 *   1. `cards`   — Gift cards + Use-Case Hub + budget chips + best-sellers + pins
 *   2. `money`   — Prepaid Visa / Mastercard / PayPal vouchers
 *   3. `topup`   — Mobile credit in 140+ countries + global travel eSIM
 *   4. `flights` — Verified destination routes + travel eSIM/card cross-sell
 *   5. `stays`   — Verified hotel cities + travel eSIM/card cross-sell
 *   6. `pay`     — FBT Pay non-custodial merchant invoice & QR gateway
 *                  + the in-store counter (TapToPay) + whitelabel readiness
 *
 * THE MODERN SHELF, ON TOP OF THE ORIGINAL SIX VERTICALS:
 *   · A single-line tab rail (`cards` → `pay`) that scrolls sideways instead
 *     of stacking into a two-row block: every destination stays one thumb
 *     away on a phone and one row on a desktop.
 *   · A recently-viewed rail (this device's localStorage) and a regional
 *     trend re-rank (anonymous server counter × provider margin × stock).
 *   · Web3 security & identity — `.eth` / `.sol` shape checks with the
 *     published .eth price ladder, plus the hardware-wallet comparison and
 *     seal checklist — folded into ONE collapsible panel that lives only on
 *     the payment-gateway tab, where a merchant is actually settling money.
 *   · Swap & Pay on the customer landing (PayLanding) and the optional
 *     invoice note on every gateway link (v:1-compatible, fee split intact).
 *
 * DELIBERATELY ABSENT:
 *   · There is no "send this card as a gift" link and no gift-theme picker.
 *     A share link is not a paid voucher; pretending otherwise cheapened
 *     the shelf, so the only share left is the honest "here is the card"
 *     referral link.
 *   · There is no rank/loyalty chip in the shop. Rank lives on /rewards;
 *     the storefront sells things.
 */

const TABS = [
  { id: 'cards', Icon: IconCard },
  { id: 'money', Icon: IconMoney },
  { id: 'topup', Icon: IconTopUp },
  { id: 'flights', Icon: IconPlane },
  { id: 'stays', Icon: IconBed },
  { id: 'pay', Icon: IconPay }
];

const USE_CASE_ICONS = {
  ai: IconSpark,
  trading: IconChart,
  gaming: IconGamepad,
  appstore: IconStore,
  streaming: IconPlay,
  virtualcard: IconMoney
};

const PRIORITY = ['e-money', 'e-commerce', 'games', 'streaming', 'food', 'groceries', 'retail', 'entertainment'];

/** How many brands a category shows before "see all". */
const PREVIEW = 4;

function catLabel(t, id) {
  const key = `shop.cat.${id}`;
  const s = t(key);
  return s === key ? String(id).replace(/[_-]/g, ' ') : s;
}

function destKey(raw) {
  return String(raw ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function langLabel(code) {
  const meta = LANGUAGES.find((l) => l.code === code);
  if (!meta) return String(code ?? '').toUpperCase();
  return (
    <span lang={meta.code} dir={meta.dir}>{meta.endonym}</span>
  );
}

function snapshotStableBalances(address, chainId) {
  if (!address) return null;
  try {
    const snap = readPortfolioSnapshot(address);
    if (!snap || !Array.isArray(snap.rows)) return null;
    const out = { USDC: 0, USDT: 0 };
    let found = false;
    for (const r of snap.rows) {
      const sym = String(r?.symbol ?? '').toUpperCase();
      if (sym !== 'USDC' && sym !== 'USDT') continue;
      if (chainId && Number(r?.chainId) !== Number(chainId)) continue;
      const n = Number(r?.balance);
      if (Number.isFinite(n) && n >= 0) {
        out[sym] += n;
        found = true;
      }
    }
    return found ? out : null;
  } catch {
    return null;
  }
}

function fmtAmount(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function LimitsBox() {
  const { t } = useTranslation();
  return (
    <InfoBox title={t('shop.limits.title')} tone="info" id="shop-limits">
      <ul className="shop-limits">
        {['l1', 'l2', 'l3', 'l4', 'l5'].map((k) => (
          <li key={k}>{t(`shop.limits.${k}`)}</li>
        ))}
      </ul>
    </InfoBox>
  );
}

/**
 * WEB3 SECURITY & IDENTITY — ONE FOLDED PANEL, ONLY ON THE PAY TAB.
 * ---------------------------------------------------------------------------
 * The owner's brief was precise: «امنیت و هویت وب۳ … در باکس بازشونده و فقط
 * در تب درگاه پرداخت باشد». Two consequences, both intentional:
 *
 *   1. The panel is CLOSED by default. It is a drawer of serious tools
 *      (registries, hardware wallets, a tamper checklist) sitting under a
 *      merchant's settlement screen, not a wall of prose above the catalogue.
 *   2. It renders on `pay` and nowhere else. On the card/payment tabs the
 *      customer is buying a voucher; here they are wiring money to their own
 *      wallet, which is exactly where key custody becomes the question.
 *
 * The summary row stays a real <button> with aria-expanded / aria-controls so
 * the fold works with a keyboard and a screen reader, and the body is a
 * motion.div whose height animates — instantly when `useStill()` says this
 * device asked for less motion.
 */
function ShopTrustHub() {
  const { t } = useTranslation();
  const still = useStill();
  const [open, setOpen] = useState(false);

  return (
    <section
      className="shop-trust-hub"
      data-open={open ? 'true' : 'false'}
      data-testid="shop-trust-hub"
      aria-label={t('shop.trustHub.title')}
    >
      <button
        type="button"
        className="shop-trust-hub-heading"
        aria-expanded={open}
        aria-controls="shop-trust-hub-body"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="shop-trust-hub-icon" aria-hidden="true">
          <IconShieldCheck width={20} height={20} />
        </span>
        <span className="shop-trust-hub-copy">
          <span className="shop-trust-hub-title">{t('shop.trustHub.title')}</span>
          <span className="shop-trust-hub-sub">{t('shop.trustHub.subtitle')}</span>
        </span>
        <span className="shop-trust-hub-badge">{t('shop.trustHub.badge')}</span>
        <span className="shop-trust-hub-chevron" aria-hidden="true">
          <IconChevronDown width={16} height={16} />
        </span>
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="trust-hub-body"
            id="shop-trust-hub-body"
            className="shop-trust-hub-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: still ? 0 : 0.34, ease: [0.22, 0.61, 0.36, 1] }}
          >
            <div className="shop-trust-hub-grid">
              <ShopWeb3IdCard />
              <HardwareWalletCard />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

function RegionQuickBar({ country, countries, onPickCountry, onOpenAll, t }) {
  const knownMap = useMemo(() => {
    const m = new Map();
    for (const c of countries) m.set(c.code, c.name);
    return m;
  }, [countries]);

  return (
    <div className="shop-region-bar" role="group" aria-label={t('shop.quickRegion.label')}>
      <span className="shop-region-bar-label">
        <IconGlobe width={14} height={14} />
        <span>{t('shop.quickRegion.label')}</span>
      </span>
      <div className="shop-region-pills">
        {QUICK_REGIONS.map((cc) => {
          const active = country === cc;
          const localizedName = t(`shop.quickRegion.names.${cc}`, {
            defaultValue: knownMap.get(cc) || cc
          });
          return (
            <button
              key={cc}
              type="button"
              className="shop-region-pill"
              data-on={active ? 'true' : 'false'}
              data-cc={cc}
              aria-pressed={active}
              onClick={() => onPickCountry(cc)}
            >
              <span className="shop-region-flag" aria-hidden="true">{flagOf(cc)}</span>
              <span className="shop-region-name">{localizedName}</span>
              <span className="shop-region-code">{cc}</span>
            </button>
          );
        })}
        <button
          type="button"
          className="shop-region-pill shop-region-pill--all"
          onClick={onOpenAll}
        >
          <IconGlobe width={13} height={13} />
          <span>{t('shop.quickRegion.allCountries')}</span>
        </button>
      </div>
    </div>
  );
}

/**
 * THE TRAVEL COMPANION — a bento of two real things a traveller needs BEFORE
 * the flight: data on arrival, and a card the taxi will accept.
 *
 * The old box was a heading and two grey rows with full-width buttons. This
 * one is built as a poster: an aurora wash, a dashed flight path in SVG, an
 * accent orb per offer, small factual tags instead of another paragraph, and
 * a CTA that looks like a door rather than a form submit. No dates, no
 * search fields — the flights/stays tabs still hand those to the provider.
 */
function TravelCompanionCard({ t, open, onOpenCards }) {
  return (
    <section className="shop-travel-cross" aria-label={t('shop.travelCross.title')}>
      <svg
        className="shop-travel-cross-path"
        viewBox="0 0 460 170"
        fill="none"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M14 148C96 104 154 126 214 82S344 22 448 48" strokeDasharray="3 9" />
        <circle cx="214" cy="82" r="3.5" />
        <circle cx="448" cy="48" r="3.5" />
      </svg>

      <div className="shop-travel-cross-head">
        <span className="shop-travel-cross-kicker">
          <IconPlane width={13} height={13} />
          <span>{t('shop.travelCross.kicker')}</span>
        </span>
        <h2 className="shop-travel-cross-title">{t('shop.travelCross.title')}</h2>
        <p className="shop-travel-cross-sub">{t('shop.travelCross.sub')}</p>
      </div>

      <div className="shop-travel-cross-grid">
        <article className="shop-travel-cross-item" data-accent="cyan">
          <span className="shop-travel-cross-icon" aria-hidden="true">
            <IconSim width={20} height={20} />
          </span>
          <div className="shop-travel-cross-copy">
            <div className="shop-travel-cross-name">{t('shop.travelCross.esimTitle')}</div>
            <div className="shop-travel-cross-desc">{t('shop.travelCross.esimBody')}</div>
            <div className="shop-travel-cross-tags">
              <span className="shop-travel-cross-tag">{t('shop.travelCross.esimTag')}</span>
              <span className="shop-travel-cross-tag">{t('shop.travelCross.instant')}</span>
            </div>
          </div>
          <button
            type="button"
            className="shop-travel-cross-btn"
            data-tone="primary"
            onClick={() => open(esimUrl())}
          >
            <span>{t('shop.travelCross.esimCta')}</span>
            <IconArrowUpRight width={15} height={15} />
          </button>
        </article>

        <article className="shop-travel-cross-item" data-accent="violet">
          <span className="shop-travel-cross-icon" aria-hidden="true">
            <IconMoney width={20} height={20} />
          </span>
          <div className="shop-travel-cross-copy">
            <div className="shop-travel-cross-name">{t('shop.travelCross.cardTitle')}</div>
            <div className="shop-travel-cross-desc">{t('shop.travelCross.cardBody')}</div>
            <div className="shop-travel-cross-tags">
              <span className="shop-travel-cross-tag">{t('shop.travelCross.cardTag')}</span>
              <span className="shop-travel-cross-tag">{t('shop.travelCross.secure')}</span>
            </div>
          </div>
          <button type="button" className="shop-travel-cross-btn" data-tone="quiet" onClick={onOpenCards}>
            <span>{t('shop.travelCross.cardCta')}</span>
            <IconArrowUpRight width={15} height={15} />
          </button>
        </article>
      </div>
    </section>
  );
}

export default function Shop() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { haptic, tg, user } = useTelegram();
  const wallet = useWallet();
  const solWallet = useSolanaWallet();

  /*
   * Deep links (`#/shop?c=TR&b=steam` or `#/shop?tab=pay`) are read without
   * rewriting the URL so browser back navigation stays predictable.
   */
  const [searchParams] = useSearchParams();
  const linkedTab = useMemo(() => {
    const q = String(searchParams.get('tab') ?? '').trim().toLowerCase();
    return TABS.some((x) => x.id === q) ? q : null;
  }, [searchParams]);
  const linkedCountry = useMemo(() => {
    const cc = String(searchParams.get('c') ?? '').trim().toUpperCase();
    return /^[A-Z]{2}$/.test(cc) ? cc : null;
  }, [searchParams]);
  const linkedBrand = useMemo(() => brandSlug(searchParams.get('b')) || null, [searchParams]);
  const deepLinkDone = useRef('');

  const [share, shareSheet] = useShare();
  const ensureRefCode = useAppStore((s) => s.ensureRefCode);
  const refCode = useMemo(
    () => (typeof ensureRefCode === 'function' ? ensureRefCode(user?.id) : ''),
    [ensureRefCode, user?.id]
  );

  const [tab, setTab] = useState(() => linkedTab ?? 'cards');
  const [country, setCountry] = useState(() => linkedCountry ?? getShopCountry());
  const [countries, setCountries] = useState([]);
  const [pickerOpen, setPickerOpen] = useState(false);

  const [openCat, setOpenCat] = useState(null);
  const [query, setQuery] = useState('');
  const [activeUseCase, setActiveUseCase] = useState(null);
  const [budget, setBudget] = useState('all');
  const [favKeys, setFavKeys] = useState(() => getShopFavorites());

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);

  const [openBrand, setOpenBrand] = useState(null);
  const [pricingCoin, setPricingCoin] = useState('USDC');
  const [selectedDenomId, setSelectedDenomId] = useState(null);
  const [products, setProducts] = useState(null);
  const [productsLoading, setProductsLoading] = useState(false);

  const [evmBalances, setEvmBalances] = useState(null);
  const [solBalances, setSolBalances] = useState(null);
  const [balanceLoading, setBalanceLoading] = useState(false);

  /*
   * PHASE 2/3 HUB STATE — all three are additive reads of the same cached
   * data the page already fetches, and all three stay silent when the
   * server has nothing: an empty trending list re-renders the old rail, a
   * null readiness renders no card, and an empty recent list renders no bar.
   */
  const [recent, setRecent] = useState(() => getRecentViews());
  const [trending, setTrending] = useState([]);
  const [readiness, setReadiness] = useState(null);
  const [counterOpen, setCounterOpen] = useState(false);

  /* Deep links also work when the router stays mounted (browser back/forward
     or a second Intent AI navigation). Initial state alone only handled the
     cold-load case. These effects key off the URL values, not the user's local
     state, so manual tab/country changes are never forced back. */
  useEffect(() => {
    if (!linkedTab) return;
    setTab(linkedTab);
    setOpenCat(null);
    setOpenBrand(null);
  }, [linkedTab]);

  useEffect(() => {
    if (!linkedCountry) return;
    setCountry((current) => (current === linkedCountry ? current : linkedCountry));
    setShopCountry(linkedCountry);
  }, [linkedCountry]);

  /* Opening a brand is both the shop's "view" (recently-viewed rail, this
     device's localStorage only) and its anonymous popularity tick (country +
     brand id over the wire, nothing else). See lib/shopHub and
     server/shop.js for the two privacy properties that make that legal. */
  const openedRef = useRef(null);
  useEffect(() => {
    const brand = openBrand;
    if (!brand || !country) return;
    /* A brand can exist in several regional catalogues. Count the opening in
       EACH selected region, while still collapsing a close/re-open in one. */
    const viewKey = `${country}:${brand.id}`;
    if (openedRef.current === viewKey) return;
    openedRef.current = viewKey;
    setRecent(pushRecentView(brand));
    void reportShopInterest(country, brand.id);
  }, [openBrand, country]);

  useEffect(() => {
    if (!country) {
      setTrending([]);
      return undefined;
    }
    let alive = true;
    fetchShopTrending(country)
      .then((d) => { if (alive) setTrending(d?.rows ?? []); })
      .catch(() => { if (alive) setTrending([]); });
    return () => { alive = false; };
  }, [country]);

  useEffect(() => {
    let alive = true;
    fetchShopReadiness()
      .then((d) => { if (alive) setReadiness(d); })
      .catch(() => { /* absence is the correct render — see lib/shop.js */ });
    return () => { alive = false; };
  }, []);

  const open = useCallback(
    (url) => {
      if (!url) return;
      haptic?.('light');
      if (tg?.openLink) tg.openLink(url);
      else openUrl(url);
    },
    [haptic, tg]
  );

  useEffect(() => {
    let alive = true;
    fetchShopCountries().then((d) => alive && setCountries(d.rows));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!country) return undefined;
    let alive = true;
    setLoading(true);
    setOpenCat(null);
    fetchShopCatalogue(country)
      .then((d) => alive && setData(d))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [country]);

  const uiLang = String(i18n?.resolvedLanguage || i18n?.language || 'en').toLowerCase().slice(0, 2);

  useEffect(() => {
    if (!openBrand || !country) return undefined;
    let alive = true;
    setProducts(null);
    setProductsLoading(true);
    const opts = pricingCoin === 'USDC'
      ? { lang: uiLang }
      : { lang: uiLang, coin: normalizeShopCoin(pricingCoin) };
    fetchShopProducts(country, openBrand.family, opts)
      .then((d) => alive && setProducts(d))
      .finally(() => alive && setProductsLoading(false));
    return () => {
      alive = false;
    };
  }, [openBrand, country, uiLang, pricingCoin]);

  useEffect(() => {
    setSelectedDenomId(null);
  }, [openBrand?.id]);

  useEffect(() => {
    const list = products?.rows;
    if (!Array.isArray(list) || list.length === 0) return;
    setSelectedDenomId((prev) => {
      if (prev && list.some((p) => p.id === prev)) return prev;
      const best = typeof products?.bestSpreadPct === 'number'
        ? list.find((p) => p.spreadPct === products.bestSpreadPct)
        : null;
      return (best || list[0])?.id ?? null;
    });
  }, [products]);

  /* Connected EVM / Solana stablecoin balance reader (non-custodial, zero RPC when disconnected). */
  const evmConnected = Boolean(wallet?.isConnected && wallet?.address);
  const evmAddress = wallet?.address || null;
  const evmChainId = wallet?.chainId || null;
  const solConnected = Boolean(solWallet?.address);
  const solAddress = solWallet?.address || null;

  useEffect(() => {
    if (!evmConnected || !evmAddress) {
      setEvmBalances(null);
      return undefined;
    }
    const cached = snapshotStableBalances(evmAddress, evmChainId);
    if (cached) setEvmBalances(cached);
    if (!openBrand || typeof wallet?.getReadProvider !== 'function') return undefined;

    const chainTokens = Array.isArray(TOKENS?.[evmChainId]) ? TOKENS[evmChainId] : [];
    const stables = chainTokens.filter((tk) => tk.symbol === 'USDC' || tk.symbol === 'USDT');
    if (stables.length === 0) return undefined;

    let alive = true;
    setBalanceLoading(true);
    Promise.resolve()
      .then(() => {
        const provider = wallet.getReadProvider(evmChainId);
        return getBalances(provider, evmAddress, stables);
      })
      .then((res) => {
        if (!alive || !res) return;
        const next = { USDC: 0, USDT: 0 };
        for (const tk of stables) {
          const n = Number(res[tk.symbol]);
          if (Number.isFinite(n) && n >= 0) next[tk.symbol] = n;
        }
        setEvmBalances(next);
      })
      .catch(() => { /* keep snapshot or graceful null */ })
      .finally(() => {
        if (alive) setBalanceLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [openBrand, evmConnected, evmAddress, evmChainId, wallet]);

  useEffect(() => {
    if (!solConnected || !solAddress) {
      setSolBalances(null);
      return undefined;
    }
    if (!openBrand) return undefined;
    let alive = true;
    readSolanaPortfolio(solAddress)
      .then((snap) => {
        if (!alive || !Array.isArray(snap?.rows)) return;
        const next = { USDC: 0, USDT: 0 };
        for (const r of snap.rows) {
          const sym = String(r?.symbol ?? '').toUpperCase();
          if (sym === 'USDC' || sym === 'USDT') {
            const n = Number(r?.balance);
            if (Number.isFinite(n) && n >= 0) next[sym] += n;
          }
        }
        setSolBalances(next);
      })
      .catch(() => { /* keep graceful null */ });
    return () => {
      alive = false;
    };
  }, [openBrand, solConnected, solAddress]);

  useEffect(() => {
    if (!linkedBrand || !country || !data?.rows?.length) return;
    const linkKey = `${country}:${linkedBrand}`;
    if (deepLinkDone.current === linkKey) return;
    const hit = data.rows.find((r) => brandSlug(r.family) === linkedBrand);
    if (hit) {
      deepLinkDone.current = linkKey;
      setOpenBrand(hit);
    }
  }, [data, linkedBrand, country]);

  const shareBrand = useCallback(() => {
    if (!openBrand || !country) return;
    haptic?.('light');
    const url = siteShareUrl(
      `/shop?c=${encodeURIComponent(country)}&b=${encodeURIComponent(brandSlug(openBrand.family))}`,
      refCode
    );
    void share({ url, text: t('shop.shareText', { brand: openBrand.name }) });
  }, [openBrand, country, refCode, share, haptic, t]);

  const handleTogglePin = useCallback((brand) => {
    if (!brand) return;
    haptic?.('light');
    setFavKeys((prev) => toggleShopFavorite(brand, prev));
  }, [haptic]);

  const favSet = useMemo(() => new Set(favKeys), [favKeys]);

  const allRows = data?.rows ?? [];
  const rows = useMemo(
    () => (tab === 'money'
      ? sortShopBrands(
        allRows.filter((r) => r.category === 'e-money' || (Array.isArray(r.tags) && r.tags.includes('e-money'))),
        favKeys
      )
      : sortShopBrands(allRows, favKeys)),
    [allRows, tab, favKeys]
  );

  const favoriteBrands = useMemo(() => pickFavoriteBrands(rows, favKeys), [rows, favKeys]);

  /*
   * THE TREND OPTIMISATION, IN ONE LINE — popularity + proven margin +
   * stock, weighted server-side over the catalogue that is already cached
   * (see `rankTrendingBrands` in server/shop.js); the client only RE-ORDERS
   * the flagship rail it already had. An empty or cold answer returns the
   * old order untouched, and `trendingHasHeat` keeps the flame badge from
   * claiming heat the counter has not actually seen — a rail labelled
   * "hottest in the region" on a server that heard zero clicks would be the
   * lie this repo keeps engineering against, not the feature.
   */
  const featuredBrands = useMemo(() => {
    const base = pickFeaturedBrands(allRows, 12);
    return orderRowsByTrending(base, trending, { limit: 12 });
  }, [allRows, trending]);
  const trendingHot = useMemo(() => trendingHasHeat(trending), [trending]);

  /* Recently viewed — joined onto the LIVE catalogue; brands the current
     country no longer carries (or that went out of stock) drop out. */
  const recentRows = useMemo(
    () => resolveRecentViews(recent, allRows),
    [recent, allRows]
  );

  const categories = useMemo(() => {
    const cs = data?.categories ?? [];
    const first = PRIORITY.map((id) => cs.find((c) => c.id === id)).filter(Boolean);
    return [...first, ...cs.filter((c) => !PRIORITY.includes(c.id))];
  }, [data]);

  const availableBrandCount = useMemo(
    () => rows.filter((r) => !r.outOfStock).length,
    [rows]
  );
  const visibleCategoryCount = useMemo(() => {
    const ids = new Set();
    for (const row of rows) {
      if (row.category) ids.add(row.category);
      for (const tag of (row.tags || [])) ids.add(tag);
    }
    return ids.size;
  }, [rows]);

  const inCat = useCallback(
    (r, id) => r.category === id || (Array.isArray(r.tags) && r.tags.includes(id)),
    []
  );

  const hasActiveFilter = Boolean(query.trim() || (tab === 'cards' && activeUseCase) || budget !== 'all');

  const filteredRows = useMemo(() => {
    if (!hasActiveFilter) return null;
    let base = tab === 'cards' && activeUseCase
      ? filterByUseCase(rows, activeUseCase, favKeys)
      : rows;
    base = filterByBudget(base, budget);
    const q = query.trim().toLowerCase();
    if (q) {
      base = base.filter((r) =>
        `${r.name} ${r.category} ${(r.tags ?? []).join(' ')}`.toLowerCase().includes(q)
      );
    }
    return base;
  }, [hasActiveFilter, tab, activeUseCase, rows, favKeys, budget, query]);

  const catRows = useMemo(
    () => (openCat ? filterByBudget(rows.filter((r) => inCat(r, openCat)), budget) : []),
    [rows, openCat, inCat, budget]
  );

  const resetFilters = useCallback(() => {
    haptic?.('light');
    setQuery('');
    setActiveUseCase(null);
    setBudget('all');
  }, [haptic]);

  const pickCountry = (cc) => {
    haptic?.('select');
    setShopCountry(cc);
    setCountry(cc);
    setOpenBrand(null);
    setQuery('');
    setPickerOpen(false);
  };

  const countryName = countries.find((c) => c.code === country)?.name ?? country;
  const displayCountryName = useMemo(() => {
    if (!country) return '';
    const key = `shop.quickRegion.names.${country}`;
    if (i18n?.exists?.(key)) return t(key);
    try {
      if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
        const dn = new Intl.DisplayNames([uiLang || 'en'], { type: 'region' });
        const localized = dn.of(String(country).toUpperCase());
        if (localized && localized !== String(country).toUpperCase()) return localized;
      }
    } catch {
      // Older WebViews without Intl.DisplayNames fall back to countryName below.
    }
    return countryName;
  }, [country, countryName, i18n, t, uiLang]);

  const proseLocale = products?.contentLocale ?? null;
  const proseLocalized = Boolean(proseLocale && proseLocale === uiLang);
  const ownStepsTranslated = t('shop.redeemSteps.s1') !== en?.shop?.redeemSteps?.s1;
  const showOwnSteps = Boolean(products) && !proseLocalized && ownStepsTranslated;

  const selectedDenom = useMemo(() => {
    const list = products?.rows;
    if (!Array.isArray(list) || list.length === 0) return null;
    return list.find((p) => p.id === selectedDenomId) || list[0];
  }, [products, selectedDenomId]);

  const swapPlan = useMemo(
    () => buildSwapShortfallPlan({
      denom: selectedDenom,
      pricingCoin,
      evmConnected,
      evmChainId,
      evmBalances,
      solConnected,
      solBalances
    }),
    [selectedDenom, pricingCoin, evmConnected, evmChainId, evmBalances, solConnected, solBalances]
  );

  const openBrandPinned = openBrand ? favSet.has(brandFavoriteKey(openBrand)) : false;

  const noteOriginHeader = !proseLocalized ? (
    <p className="faint" style={{ fontSize: 11, margin: '0 0 5px' }}>
      {t('shop.providerNote')}
      {proseLocale && <> ({langLabel(proseLocale)})</>}
    </p>
  ) : null;

  const howToOriginHeader = !proseLocalized ? (
    <p className="faint" style={{ fontSize: 11, margin: showOwnSteps ? '12px 0 5px' : '0 0 5px' }}>
      {t('shop.providerHowTo', { brand: openBrand?.name ?? '' })}
      {proseLocale && <> ({langLabel(proseLocale)})</>}
    </p>
  ) : null;

  const header = (
    <motion.div className="row-between shop-header" variants={riseIn} initial="hidden" animate="show">
      <div className="shop-header-main">
        <button
          type="button"
          className="icon-btn shop-header-back"
          onClick={() => {
            if (openCat) setOpenCat(null);
            else navigate(-1);
          }}
          aria-label={t('common.back')}
        >
          <IconChevronLeft width={18} height={18} />
        </button>
        <div className="shop-header-copy">
          <span className="shop-header-eyebrow">
            <IconStore width={12} height={12} />
            <span>{t('shop.headerEyebrow')}</span>
          </span>
          <h1 className="h1 shop-header-title">
            {openCat ? catLabel(t, openCat) : t('shop.title')}
          </h1>
          <p className="shop-header-subtitle">
            {openCat
              ? displayCountryName
              : tab === 'pay'
                ? t('shop.pay.subtitle')
                : t('shop.subtitle')}
          </p>
        </div>
      </div>
      <button
        type="button"
        className="chip shop-country-btn"
        data-empty={country ? 'false' : 'true'}
        onClick={() => setPickerOpen(true)}
      >
        {country ? (
          <>
            <span className="shop-country-flag" aria-hidden="true">{flagOf(country)}</span>
            <span className="shop-country-code" dir="ltr">{country}</span>
          </>
        ) : (
          <>
            <IconGlobe width={15} height={15} />
            <span>{t('shop.chooseOne')}</span>
          </>
        )}
        <IconChevronDown width={13} height={13} className="shop-country-chevron" />
      </button>
    </motion.div>
  );

  const brandSheet = (
    <Sheet open={Boolean(openBrand)} onClose={() => setOpenBrand(null)} title={openBrand?.name ?? ''}>
      {openBrand && (
        <div className="shop-sheet-toolbar">
          <div className="shop-coin-switch" role="group" aria-label={t('shop.checkout.coinLabel')}>
            <span className="shop-coin-switch-label">{t('shop.checkout.coinLabel')}</span>
            <div className="shop-coin-pills">
              {SHOP_PRICING_COINS.map((c) => {
                const active = normalizeShopCoin(pricingCoin) === c;
                return (
                  <button
                    key={c}
                    type="button"
                    className="shop-coin-pill"
                    data-on={active ? 'true' : 'false'}
                    aria-pressed={active}
                    onClick={() => {
                      haptic?.('select');
                      setPricingCoin(c);
                    }}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
          </div>
          <button
            type="button"
            className="shop-sheet-pin"
            data-pinned={openBrandPinned ? 'true' : 'false'}
            aria-pressed={openBrandPinned}
            onClick={() => handleTogglePin(openBrand)}
          >
            <IconStar width={14} height={14} filled={openBrandPinned} />
            <span>{t(openBrandPinned ? 'shop.fav.pinned' : 'shop.fav.pinAction')}</span>
          </button>
        </div>
      )}

      {productsLoading ? (
        <div className="stack" style={{ gap: 8 }}>
          {[0, 1, 2].map((i) => (
            <div key={i} className="skel" style={{ height: 44 }} />
          ))}
        </div>
      ) : !products?.rows?.length ? (
        <p className="faint">{t('shop.noDenoms')}</p>
      ) : (
        <>
          <p className="section-label">{t('shop.amounts')}</p>
          <div className="shop-denoms">
            {products.rows.map((p) => {
              const hasSpread = typeof p.spreadPct === 'number';
              const best =
                hasSpread &&
                typeof products.bestSpreadPct === 'number' &&
                p.spreadPct === products.bestSpreadPct;
              const isSelected = selectedDenom?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  className="shop-denom"
                  data-best={best ? 'true' : 'false'}
                  data-selected={isSelected ? 'true' : 'false'}
                  aria-pressed={isSelected}
                  onClick={() => {
                    haptic?.('light');
                    setSelectedDenomId(p.id);
                  }}
                >
                  <div className="shop-denom-face">{p.label}</div>
                  <div className="shop-denom-coin" dir="ltr">
                    {p.coinAmount ? `${p.coinAmount} ${p.coin}` : '—'}
                  </div>
                  {hasSpread && (
                    <div className="shop-denom-spread" data-best={best ? 'true' : 'false'}>
                      {t('shop.spread', { pct: p.spreadPct })}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
          {products.rows.some((p) => typeof p.spreadPct === 'number') && (
            <p className="faint" style={{ fontSize: 11.5, lineHeight: 1.7, marginTop: 8 }}>
              {t('shop.spreadWhy')}
            </p>
          )}

          {selectedDenom && (
            <div className="shop-checkout-box">
              <div className="shop-checkout-grid">
                <div className="shop-checkout-row">
                  <span className="shop-checkout-k">{t('shop.checkout.payable')}</span>
                  <span className="shop-checkout-v" dir="ltr">
                    {swapPlan.requiredAmount != null
                      ? `${fmtAmount(swapPlan.requiredAmount)} ${swapPlan.coin}`
                      : selectedDenom.label}
                  </span>
                </div>
                {swapPlan.spreadPct !== null && (
                  <div className="shop-checkout-row">
                    <span className="shop-checkout-k">{t('shop.checkout.margin')}</span>
                    <span className="shop-checkout-v" dir="ltr">
                      {`${swapPlan.spreadPct >= 0 ? '+' : ''}${swapPlan.spreadPct}%`}
                    </span>
                  </div>
                )}
                <div className="shop-checkout-row">
                  <span className="shop-checkout-k">{t('shop.checkout.walletStatus')}</span>
                  <span
                    className="shop-checkout-status"
                    data-tone={
                      !swapPlan.anyConnected
                        ? 'neutral'
                        : swapPlan.walletBalance === null
                          ? 'neutral'
                          : swapPlan.hasEnough
                            ? 'ok'
                            : 'warn'
                    }
                  >
                    {!swapPlan.anyConnected
                      ? t('shop.checkout.walletDisconnected')
                      : balanceLoading && swapPlan.walletBalance === null
                        ? t('common.loading')
                        : swapPlan.walletBalance === null
                          ? t('shop.checkout.balanceUnavailable', { coin: swapPlan.coin })
                          : swapPlan.hasEnough
                            ? t('shop.checkout.balanceSufficient', {
                              balance: fmtAmount(swapPlan.walletBalance),
                              coin: swapPlan.coin
                            })
                            : t('shop.checkout.balanceDeficit', {
                              deficit: fmtAmount(swapPlan.deficitAmount),
                              coin: swapPlan.coin,
                              balance: fmtAmount(swapPlan.walletBalance)
                            })}
                  </span>
                </div>
              </div>

              <div className="shop-swap-callout">
                <button
                  type="button"
                  className="btn shop-swap-cta"
                  onClick={() => {
                    haptic?.('medium');
                    setOpenBrand(null);
                    navigate(swapPlan.primarySwapRoute);
                  }}
                >
                  <IconSwap width={16} height={16} />
                  <span>
                    {swapPlan.anyConnected && !swapPlan.hasEnough && swapPlan.deficitAmount
                      ? t('shop.checkout.swapDeficitCta', {
                        amount: fmtAmount(swapPlan.deficitAmount),
                        coin: swapPlan.coin
                      })
                      : t('shop.checkout.swapQuickCta', { coin: swapPlan.coin })}
                  </span>
                </button>
                <div className="shop-swap-subrow">
                  <span className="shop-swap-hint">{t('shop.checkout.swapHint')}</span>
                  <button
                    type="button"
                    className="shop-swap-alt-link"
                    onClick={() => {
                      haptic?.('light');
                      setOpenBrand(null);
                      navigate(
                        swapPlan.activeNetwork === 'solana'
                          ? swapPlan.evmSwapRoute
                          : swapPlan.solanaSwapRoute
                      );
                    }}
                  >
                    {swapPlan.activeNetwork === 'solana'
                      ? t('shop.checkout.swapOnEvm')
                      : t('shop.checkout.swapOnSolana')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {products?.note && (
        <div style={{ marginTop: 12 }}>
          {noteOriginHeader}
          <p
            className="notice"
            style={{ margin: 0, whiteSpace: 'pre-line' }}
            dir={proseLocalized ? undefined : 'ltr'}
          >
            {products.note}
          </p>
        </div>
      )}

      {(products?.howTo || showOwnSteps) && (
        <div style={{ marginTop: 10 }}>
          <InfoBox title={t('shop.howTo')} tone="info" id="shop-howto">
            {showOwnSteps && (
              <ol className="shop-steps">
                {['s1', 's2', 's3', 's4', 's5'].map((k) => (
                  <li key={k}>
                    {t(`shop.redeemSteps.${k}`, { brand: openBrand?.name ?? '', country: displayCountryName })}
                  </li>
                ))}
              </ol>
            )}
            {products?.howTo && (
              <div>
                {howToOriginHeader}
                <p
                  className={proseLocalized ? undefined : 'faint'}
                  style={{ whiteSpace: 'pre-line', fontSize: proseLocalized ? undefined : 12 }}
                  dir={proseLocalized ? undefined : 'ltr'}
                >
                  {products.howTo}
                </p>
              </div>
            )}
          </InfoBox>
        </div>
      )}

      {openBrand && (
        <div className="shop-sheet-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => open(brandUrl(country, openBrand.family))}
          >
            {t('shop.buyAt', { brand: openBrand.name })}
          </button>
          <button type="button" className="btn btn-ghost" onClick={shareBrand}>
            <IconShare width={15} height={15} />
            {t('shop.share')}
          </button>
        </div>
      )}
    </Sheet>
  );

  /* ── No country yet (unless the user opened the global FBT Pay gateway tab) ── */
  if (!country && tab !== 'pay') {
    return (
      <PageTransition className="shop-shell">
        {header}
        <motion.section className="shop-welcome-card" variants={riseIn} initial="hidden" animate="show">
          <span className="shop-welcome-orb" aria-hidden="true">
            <IconGlobe width={26} height={26} />
          </span>
          <h2 className="shop-welcome-title">{t('shop.pickCountry')}</h2>
          <p className="shop-welcome-why">{t('shop.pickCountryWhy')}</p>

          <RegionQuickBar
            country={country}
            countries={countries}
            onPickCountry={pickCountry}
            onOpenAll={() => setPickerOpen(true)}
            t={t}
          />

          <div className="shop-welcome-actions">
            <button type="button" className="btn btn-primary" onClick={() => setPickerOpen(true)}>
              <IconGlobe width={16} height={16} />
              <span>{t('shop.chooseOne')}</span>
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                haptic?.('select');
                setTab('pay');
              }}
            >
              <IconPay width={16} height={16} />
              <span>{t('shop.pay.openCta')}</span>
            </button>
          </div>
        </motion.section>

        <div className="shop-alt">
          <button type="button" className="btn btn-ghost" onClick={() => navigate('/swap')}>
            {t('shop.alt.swap')}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => navigate('/earn')}>
            {t('shop.alt.earn')}
          </button>
        </div>

        <ShopCountrySheet
          open={pickerOpen}
          onClose={() => setPickerOpen(false)}
          countries={countries}
          value={country}
          onPick={pickCountry}
        />
        <LimitsBox />
      </PageTransition>
    );
  }

  /* ── Single category full page ── */
  if (openCat) {
    return (
      <PageTransition className="shop-shell">
        {header}
        <div className="shop-budget-bar" role="group" aria-label={t('shop.budget.label')}>
          <span className="shop-budget-label">{t('shop.budget.label')}</span>
          <div className="shop-budget-pills">
            {BUDGET_TIERS.map((tier) => (
              <button
                key={tier.id}
                type="button"
                className="shop-budget-pill"
                data-on={budget === tier.id ? 'true' : 'false'}
                aria-pressed={budget === tier.id}
                onClick={() => { haptic?.('select'); setBudget(tier.id); }}
              >
                {t(`shop.budget.tier_${tier.id}`)}
              </button>
            ))}
          </div>
        </div>
        <p className="faint" style={{ fontSize: 11.5 }}>
          {t('shop.count', { n: catRows.length, country: displayCountryName })}
        </p>
        <motion.div className="shop-grid" variants={stagger} initial="hidden" animate="show">
          {catRows.map((b) => (
            <ShopTile
              key={b.id}
              brand={b}
              open={openBrand?.id === b.id}
              pinned={favSet.has(brandFavoriteKey(b))}
              onTogglePin={handleTogglePin}
              onClick={() => setOpenBrand(b)}
            />
          ))}
        </motion.div>
        {brandSheet}
        <ShareSheet {...shareSheet} />
      </PageTransition>
    );
  }

  return (
    <PageTransition className="shop-shell">
      {header}

      <div className="shop-tabs" role="tablist" aria-label={t('shop.title')}>
        {TABS.map(({ id, Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className="shop-tab"
            data-on={tab === id ? 'true' : 'false'}
            data-tab={id}
            aria-label={t(`shop.tab.${id}`)}
            onClick={() => {
              if (id !== 'pay' && !country) {
                setPickerOpen(true);
                return;
              }
              haptic?.('select');
              setTab(id);
              setOpenBrand(null);
              setOpenCat(null);
            }}
          >
            <span className="shop-tab-icon" aria-hidden="true"><Icon width={16} height={16} /></span>
            <span className="shop-tab-label">{t(`shop.tab.${id}`)}</span>
          </button>
        ))}
      </div>

      {(tab === 'cards' || tab === 'money' || tab === 'topup') && (
        <RegionQuickBar
          country={country}
          countries={countries}
          onPickCountry={pickCountry}
          onOpenAll={() => setPickerOpen(true)}
          t={t}
        />
      )}

      {tab === 'cards' || tab === 'money' ? (
        <>
          <motion.section className="shop-hero shop-hero--catalogue" variants={riseIn} initial="hidden" animate="show">
            <span className="shop-hero-aurora" aria-hidden="true" />
            <div className="shop-hero-content">
              <span className="shop-hero-kicker">
                <IconSpark width={12} height={12} />
                <span>{t('shop.heroKicker')}</span>
              </span>
              <h2 className="shop-hero-title">{t('shop.heroTitle', { country: displayCountryName })}</h2>
              <p className="shop-hero-sub">{t('shop.heroSub')}</p>

              <div className="shop-trust-row">
                <span className="shop-trust-pill" data-tone="cyan">
                  <IconBolt width={13} height={13} />
                  <span>{t('shop.trust.fast')}</span>
                </span>
                <span className="shop-trust-pill" data-tone="violet">
                  <IconShieldCheck width={13} height={13} />
                  <span>{t('shop.trust.crypto')}</span>
                </span>
                <span className="shop-trust-pill" data-tone="mint">
                  <IconMail width={13} height={13} />
                  <span>{t('shop.trust.email')}</span>
                </span>
              </div>

              <div className="shop-quick">
                <button type="button" onClick={() => open(countryUrl(country))}>
                  <IconCard width={17} height={17} />
                  <span>{t('shop.quickAll')}</span>
                  <IconArrowUpRight width={14} height={14} className="shop-quick-arrow" />
                </button>
                <button type="button" onClick={() => open(topUpUrl(country))}>
                  <IconTopUp width={17} height={17} />
                  <span>{t('shop.quickTopUp')}</span>
                  <IconArrowUpRight width={14} height={14} className="shop-quick-arrow" />
                </button>
              </div>

              <div className="shop-hero-metrics" aria-label={t('shop.hero.metricsLabel')}>
                <div className="shop-hero-metric" data-tone="cyan">
                  <span className="shop-hero-metric-icon" aria-hidden="true"><IconStore width={14} height={14} /></span>
                  <strong>{availableBrandCount}</strong>
                  <span>{t('shop.hero.availableBrands')}</span>
                </div>
                <div className="shop-hero-metric" data-tone="violet">
                  <span className="shop-hero-metric-icon" aria-hidden="true"><IconChart width={14} height={14} /></span>
                  <strong>{visibleCategoryCount}</strong>
                  <span>{t('shop.hero.categories')}</span>
                </div>
                <div className="shop-hero-metric" data-tone="mint">
                  <span className="shop-hero-metric-icon" aria-hidden="true"><IconGlobe width={14} height={14} /></span>
                  <strong dir="ltr">{country}</strong>
                  <span>{t('shop.hero.region')}</span>
                </div>
              </div>
            </div>
            <div className="shop-hero-visual" aria-hidden="true">
              <span className="shop-hero-orbit" />
              <span className="shop-hero-orbit shop-hero-orbit--inner" />
              <span className="shop-hero-float shop-hero-float--one"><IconStar width={21} height={21} /></span>
              <span className="shop-hero-float shop-hero-float--two"><IconCard width={21} height={21} /></span>
              <span className="shop-hero-float shop-hero-float--three"><IconSwap width={20} height={20} /></span>
              <span className="shop-hero-visual-core"><IconSpark width={30} height={30} /></span>
            </div>
          </motion.section>

          <ShopPromo slides={PROMO_SLIDES} onSlide={(sl) => setTab(sl.go)} />

          {/*
            RECENTLY VIEWED — this device's short memory of the catalogue.
            Chips rather than tiles: the job is one-tap return to something
            you ALREADY chose, which a strip of names does in less height than
            a grid of artwork does, and the grid keeps its room for discovery.
          */}
          {recentRows.length > 0 && (
            <section className="shop-recent-bar" aria-label={t('shop.recent.title')} data-testid="shop-recent-bar">
              <span className="shop-recent-label">
                <IconRecent width={14} height={14} />
                <span>{t('shop.recent.title')}</span>
              </span>
              <div className="shop-recent-pills">
                {recentRows.slice(0, 8).map((b) => (
                  <button
                    key={`recent-${b.id}`}
                    type="button"
                    className="shop-recent-pill"
                    onClick={() => { haptic?.('light'); setOpenBrand(b); }}
                  >
                    {b.name}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Pinned / Favorite Brands Bar (`localStorage`) */}
          {favoriteBrands.length > 0 && (
            <section className="shop-fav-section" aria-label={t('shop.fav.sectionTitle')}>
              <div className="shop-cat-row shop-cat-row--tight">
                <h2 className="shop-cat-title shop-cat-title--fav">
                  <IconStar width={16} height={16} filled />
                  <span>{t('shop.fav.sectionTitle')}</span>
                  <span className="shop-cat-count">{favoriteBrands.length}</span>
                </h2>
              </div>
              <motion.div className="shop-rail" variants={stagger} initial="hidden" animate="show">
                {favoriteBrands.map((b) => (
                  <ShopTile
                    key={`fav-${b.id}`}
                    brand={b}
                    open={openBrand?.id === b.id}
                    pinned
                    onTogglePin={handleTogglePin}
                    onClick={() => setOpenBrand(b)}
                  />
                ))}
              </motion.div>
            </section>
          )}

          {/* Use-Case Hub — 6 interactive cards for global AI, Trading, Gaming, Stores, Streaming & Virtual Cards */}
          {tab === 'cards' && data?.live && rows.length > 0 && (
            <section className="shop-usecase-hub" aria-label={t('shop.useCase.title')}>
              <div className="shop-section-title-row">
                <span className="shop-section-mark" aria-hidden="true">
                  <IconSpark width={17} height={17} />
                </span>
                <div className="shop-section-title-copy">
                  <h2 className="shop-section-heading">{t('shop.useCase.title')}</h2>
                  <p className="shop-section-sub">{t('shop.useCase.subtitle')}</p>
                </div>
                {activeUseCase && (
                  <button
                    type="button"
                    className="shop-more"
                    onClick={() => { haptic?.('light'); setActiveUseCase(null); }}
                  >
                    {t('shop.useCase.clear')}
                  </button>
                )}
              </div>
              <div className="shop-usecase-grid">
                {SHOP_USE_CASES.map((uc) => {
                  const UcIcon = USE_CASE_ICONS[uc.id] || IconCard;
                  const isOn = activeUseCase === uc.id;
                  return (
                    <button
                      key={uc.id}
                      type="button"
                      className="shop-usecase-card"
                      data-on={isOn ? 'true' : 'false'}
                      aria-pressed={isOn}
                      onClick={() => {
                        haptic?.('select');
                        setActiveUseCase((prev) => (prev === uc.id ? null : uc.id));
                      }}
                    >
                      <span className="shop-usecase-icon">
                        <UcIcon width={18} height={18} />
                      </span>
                      <span className="shop-usecase-copy">
                        <span className="shop-usecase-name">{t(`shop.useCase.${uc.id}.title`)}</span>
                        <span className="shop-usecase-tags">{t(`shop.useCase.${uc.id}.brands`)}</span>
                      </span>
                      <span className="shop-usecase-arrow" aria-hidden="true">
                        <IconArrowUpRight width={13} height={13} />
                      </span>
                    </button>
                  );
                })}
              </div>
              {activeUseCase && (
                <div className="shop-usecase-guide">
                  <div className="shop-usecase-guide-body">
                    <strong>{t(`shop.useCase.${activeUseCase}.title`)}: </strong>
                    <span>{t(`shop.useCase.${activeUseCase}.guide`)}</span>
                  </div>
                  <button
                    type="button"
                    className="shop-usecase-guide-reset"
                    onClick={() => { haptic?.('light'); setActiveUseCase(null); }}
                  >
                    {t('shop.useCase.clear')}
                  </button>
                </div>
              )}
            </section>
          )}

          {/* Search + Quick Budget Chips */}
          <div className="shop-filter-toolbar">
            <label className="shop-search">
              <IconSearch width={18} height={18} />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('shop.search', { country: displayCountryName })}
              />
              {query && (
                <button type="button" onClick={() => setQuery('')} aria-label={t('shop.clear')}>×</button>
              )}
            </label>

            <div className="shop-budget-bar" role="group" aria-label={t('shop.budget.label')}>
              <span className="shop-budget-label">{t('shop.budget.label')}</span>
              <div className="shop-budget-pills">
                {BUDGET_TIERS.map((tier) => {
                  const active = budget === tier.id;
                  return (
                    <button
                      key={tier.id}
                      type="button"
                      className="shop-budget-pill"
                      data-on={active ? 'true' : 'false'}
                      aria-pressed={active}
                      onClick={() => {
                        haptic?.('select');
                        setBudget(tier.id);
                      }}
                    >
                      {t(`shop.budget.tier_${tier.id}`)}
                    </button>
                  );
                })}
              </div>
              {hasActiveFilter && (
                <button
                  type="button"
                  className="shop-budget-reset"
                  onClick={resetFilters}
                >
                  {t('shop.budget.reset')}
                </button>
              )}
            </div>
          </div>

          {loading && !data ? (
            <div className="stack" style={{ gap: 12 }}>
              {[0, 1, 2].map((i) => (
                <div key={i} className="shop-sk">
                  <div className="shop-sk-shot" />
                  <div className="shop-sk-line" style={{ width: '52%' }} />
                  <div className="shop-sk-line" style={{ width: '30%', height: 9 }} />
                </div>
              ))}
            </div>
          ) : !data?.live ? (
            <p className="notice">{t('shop.unavailable')}</p>
          ) : filteredRows ? (
            !filteredRows.length ? (
              <div className="empty">
                <span className="empty-icon shop-empty-icon" aria-hidden="true"><IconStore width={24} height={24} /></span>
                <div>{query.trim() && !activeUseCase && budget === 'all' ? t('shop.noMatch') : t('shop.filterNoMatch')}</div>
                {hasActiveFilter && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ marginTop: 10 }}
                    onClick={resetFilters}
                  >
                    {t('shop.budget.reset')}
                  </button>
                )}
              </div>
            ) : (
              <motion.div className="shop-grid" variants={stagger} initial="hidden" animate="show">
                {filteredRows.map((b) => (
                  <ShopTile
                    key={b.id}
                    brand={b}
                    open={openBrand?.id === b.id}
                    pinned={favSet.has(brandFavoriteKey(b))}
                    onTogglePin={handleTogglePin}
                    onClick={() => setOpenBrand(b)}
                  />
                ))}
              </motion.div>
            )
          ) : !rows.length ? (
            <div className="empty">
              <span className="empty-icon shop-empty-icon" aria-hidden="true"><IconStore width={24} height={24} /></span>
              {t('shop.noneHere', { country: displayCountryName })}
              <div className="shop-alt">
                <button type="button" className="btn btn-ghost" onClick={() => navigate('/swap')}>
                  {t('shop.alt.swap')}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => navigate('/earn')}>
                  {t('shop.alt.earn')}
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Best-Sellers / Most Popular Brands Rail (shown when 2+ flagship brands exist in catalogue).
                  When the anonymous regional counter has real heat, the SAME rail is
                  re-ranked and re-labelled as «داغ‌ترین‌های این ریجن» — one rail, one
                  mechanism, no second grid competing with the first. */}
              {tab === 'cards' && featuredBrands.length >= 2 && (
                <section className="shop-featured-section" aria-label={t(trendingHot ? 'shop.trending.title' : 'shop.featured.title')}>
                  <div className="shop-cat-row shop-cat-row--tight">
                    <h2 className="shop-cat-title">
                      {trendingHot && <IconFlame width={15} height={15} className="shop-cat-flame" />}
                      {t(trendingHot ? 'shop.trending.title' : 'shop.featured.title')}
                      <span className="shop-cat-badge" data-hot={trendingHot ? 'true' : 'false'}>
                        {t(trendingHot ? 'shop.trending.badge' : 'shop.featured.badge')}
                      </span>
                    </h2>
                  </div>
                  <motion.div className="shop-rail" variants={stagger} initial="hidden" animate="show">
                    {featuredBrands.map((b) => (
                      <ShopTile
                        key={`feat-${b.id}`}
                        brand={b}
                        open={openBrand?.id === b.id}
                        pinned={favSet.has(brandFavoriteKey(b))}
                        onTogglePin={handleTogglePin}
                        onClick={() => setOpenBrand(b)}
                      />
                    ))}
                  </motion.div>
                </section>
              )}

              {/* Category Previews */}
              {categories.map((c) => {
                const list = rows.filter((r) => inCat(r, c.id));
                if (!list.length) return null;
                return (
                  <section key={c.id}>
                    <div className="shop-cat-row">
                      <h2 className="shop-cat-title">
                        {catLabel(t, c.id)}
                        <span className="shop-cat-count">{list.length}</span>
                      </h2>
                      {list.length > PREVIEW && (
                        <button type="button" className="shop-more" onClick={() => setOpenCat(c.id)}>
                          {t('shop.seeAll', { n: list.length })} <span aria-hidden="true">›</span>
                        </button>
                      )}
                    </div>
                    <motion.div className="shop-rail" variants={stagger} initial="hidden" animate="show">
                      {list.slice(0, PREVIEW).map((b) => (
                        <ShopTile
                          key={b.id}
                          brand={b}
                          open={openBrand?.id === b.id}
                          pinned={favSet.has(brandFavoriteKey(b))}
                          onTogglePin={handleTogglePin}
                          onClick={() => setOpenBrand(b)}
                        />
                      ))}
                    </motion.div>
                  </section>
                );
              })}
            </>
          )}
        </>
      ) : tab === 'topup' ? (
        <>
          <motion.section className="shop-hero shop-hero--aurora" variants={riseIn} initial="hidden" animate="show">
            <span className="shop-hero-aurora" aria-hidden="true" />
            <div className="shop-hero-content">
              <span className="shop-hero-kicker">
                <IconTopUp width={12} height={12} />
                <span>{t('shop.tab.topup')}</span>
              </span>
              <h2 className="shop-hero-title">{t('shop.topup.title')}</h2>
              <p className="shop-hero-sub">{t('shop.topup.body')}</p>
              <div className="shop-quick">
                <button type="button" onClick={() => open(topUpUrl(country))}>
                  <IconTopUp width={17} height={17} />
                  <span>{t('shop.topup.go')}</span>
                  <IconArrowUpRight width={14} height={14} className="shop-quick-arrow" />
                </button>
                <button type="button" onClick={() => open(esimUrl())}>
                  <IconSim width={17} height={17} />
                  <span>{t('shop.esim.name')}</span>
                  <IconArrowUpRight width={14} height={14} className="shop-quick-arrow" />
                </button>
              </div>
            </div>
          </motion.section>

          {(() => {
            const tel = allRows.filter((r) => r.kind === 'mobile_recharge');
            if (!tel.length) return null;
            return (
              <section>
                <div className="shop-cat-row">
                  <h2 className="shop-cat-title">
                    {t('shop.cat.mobile_credits')}
                    <span className="shop-cat-count">{tel.length}</span>
                  </h2>
                </div>
                <motion.div className="shop-grid" variants={stagger} initial="hidden" animate="show">
                  {tel.map((b) => (
                    <ShopTile
                      key={b.id}
                      brand={b}
                      open={openBrand?.id === b.id}
                      pinned={favSet.has(brandFavoriteKey(b))}
                      onTogglePin={handleTogglePin}
                      onClick={() => setOpenBrand(b)}
                    />
                  ))}
                </motion.div>
              </section>
            );
          })()}

          <motion.button
            type="button"
            className="shop-promo shop-glow"
            variants={riseIn}
            initial="hidden"
            animate="show"
            onClick={() => open(esimUrl())}
          >
            <img src={PROMO_IMAGES.persepolis.src} alt="" loading="lazy" />
            <span className="shop-promo-txt">
              <span className="shop-promo-kicker">{t('shop.promo.kicker')}</span>
              <span className="shop-promo-title">{t('shop.esim.desc')}</span>
            </span>
            <span className="shop-promo-credit">
              © {PROMO_IMAGES.persepolis.credit} · {PROMO_IMAGES.persepolis.licence}
            </span>
          </motion.button>
        </>
      ) : tab === 'flights' ? (
        <>
          <motion.section className="shop-info-ribbon" variants={riseIn} initial="hidden" animate="show">
            <span className="shop-info-ribbon-icon" aria-hidden="true"><IconPlane width={18} height={18} /></span>
            <div>
              <h2 className="shop-info-ribbon-title">{t('shop.flight.title')}</h2>
              <p className="shop-info-ribbon-body">{t('shop.flight.body')}</p>
            </div>
          </motion.section>

          <TravelCompanionCard
            t={t}
            open={open}
            onOpenCards={() => {
              haptic?.('select');
              if (country) setTab('money');
              else setPickerOpen(true);
            }}
          />

          <p className="section-label">{t('shop.flight.popular')}</p>
          <motion.div
            className="shop-dest-grid"
            variants={stagger}
            initial="hidden"
            animate="show"
          >
            {FLIGHT_ROUTES.map((r) => (
              <motion.button
                key={r.id}
                type="button"
                className="shop-dest"
                variants={riseIn}
                onClick={() => open(flightUrl(r.slug))}
              >
                <img src={r.img} alt="" loading="lazy" />
                <span className="shop-dest-veil" />
                <span className="shop-dest-txt">
                  <span className="shop-dest-city">
                    {t(`shop.dest.city.${destKey(r.city)}`, { defaultValue: r.city })}
                  </span>
                  <span className="shop-dest-country">
                    {t(`shop.dest.country.${destKey(r.country)}`, { defaultValue: r.country })}
                  </span>
                  <span className="shop-dest-route" dir="ltr">
                    {r.from} <span aria-hidden="true">→</span> {r.to}
                  </span>
                </span>
              </motion.button>
            ))}
          </motion.div>

          <button type="button" className="btn btn-ghost" onClick={() => open(flightUrl(null))}>
            {t('shop.flight.other')}
          </button>
        </>
      ) : tab === 'stays' ? (
        <>
          <motion.section className="shop-info-ribbon" variants={riseIn} initial="hidden" animate="show">
            <span className="shop-info-ribbon-icon" aria-hidden="true"><IconBed width={18} height={18} /></span>
            <div>
              <h2 className="shop-info-ribbon-title">{t('shop.stay.title')}</h2>
              <p className="shop-info-ribbon-body">{t('shop.stay.body')}</p>
            </div>
          </motion.section>

          <TravelCompanionCard
            t={t}
            open={open}
            onOpenCards={() => {
              haptic?.('select');
              if (country) setTab('money');
              else setPickerOpen(true);
            }}
          />

          <p className="section-label">{t('shop.stay.popular')}</p>
          <motion.div
            className="shop-dest-grid"
            variants={stagger}
            initial="hidden"
            animate="show"
          >
            {STAY_CITIES.map((c) => (
              <motion.button
                key={c.id}
                type="button"
                className="shop-dest"
                variants={riseIn}
                onClick={() => open(stayCityUrl(c.cc, c.slug))}
              >
                <img src={c.img} alt="" loading="lazy" />
                <span className="shop-dest-veil" />
                <span className="shop-dest-txt">
                  <span className="shop-dest-city">
                    {t(`shop.dest.city.${destKey(c.city)}`, { defaultValue: c.city })}
                  </span>
                  <span className="shop-dest-country">
                    {t(`shop.dest.country.${destKey(c.country)}`, { defaultValue: c.country })}
                  </span>
                </span>
              </motion.button>
            ))}
          </motion.div>

          <button type="button" className="btn btn-ghost" onClick={() => open(stayCityUrl(null, null))}>
            {t('shop.stay.other')}
          </button>

          <motion.button
            type="button"
            className="shop-promo shop-glow"
            variants={riseIn}
            initial="hidden"
            animate="show"
            onClick={() => open(esimUrl())}
          >
            <img src={PROMO_IMAGES.persepolis.src} alt="" loading="lazy" />
            <span className="shop-promo-txt">
              <span className="shop-promo-kicker">{t('shop.promo.kicker')}</span>
              <span className="shop-promo-title">{t('shop.esim.name')}</span>
            </span>
            <span className="shop-promo-credit">
              © {PROMO_IMAGES.persepolis.credit} · {PROMO_IMAGES.persepolis.licence}
            </span>
          </motion.button>
        </>
      ) : (
        /* ── TAB 6: FBT Pay Merchant Payment Gateway ── */
        <div className="shop-pay-wrap">
          <motion.section className="shop-hero shop-pay-hero" variants={riseIn} initial="hidden" animate="show">
            <span className="shop-hero-aurora" aria-hidden="true" />
            <span className="shop-pay-scan" aria-hidden="true" />
            <span className="shop-hero-kicker">
              <IconPay width={12} height={12} />
              <span>{t('shop.pay.kicker')}</span>
            </span>
            <h2 className="shop-hero-title">{t('shop.pay.heroTitle')}</h2>
            <p className="shop-hero-sub">{t('shop.pay.heroSub')}</p>
            <div className="shop-trust-row">
              <span className="shop-trust-pill" data-tone="cyan">
                <IconShieldCheck width={13} height={13} />
                <span>{t('shop.pay.badgeDirect')}</span>
              </span>
              <span className="shop-trust-pill" data-tone="violet">
                <IconQr width={13} height={13} />
                <span>{t('shop.pay.badgeQr')}</span>
              </span>
              <span className="shop-trust-pill" data-tone="amber">
                <IconBolt width={13} height={13} />
                <span>{t('shop.pay.badgeMultiChain')}</span>
              </span>
              <span className="shop-trust-pill" data-tone="mint">
                <IconSwap width={13} height={13} />
                <span>{t('shop.pay.badgeSwapPay')}</span>
              </span>
            </div>
          </motion.section>

          {/*
            ─── IN-PERSON: THE COUNTER MODE, ONE TAP AWAY ────────────────────
            The invoice link answers "a customer is paying me REMOTELY". The
            shop with a customer standing in front of it needs the other half:
            a code on the counter and the payer's own camera. TapToPay is the
            only component in the app whose QR decodability is pinned by a
            rasterised real-decoder test, it already carries the EIP-681
            amount logic and the arrival watcher, so the gateway's job here is
            the DOOR, not a second invention of the same room.
          */}
          <div className="shop-pay-counter">
            <div className="shop-pay-counter-copy">
              <strong>{t('shop.pay.counterTitle')}</strong>
              <p>{t('shop.pay.counterBody')}</p>
            </div>
            <button
              type="button"
              className="btn btn-primary shop-pay-counter-btn"
              onClick={() => { haptic?.('select'); setCounterOpen(true); }}
            >
              <IconQr width={16} height={16} />
              <span>{t('shop.pay.counterCta')}</span>
            </button>
          </div>

          <Suspense fallback={null}>
            <Sheet open={counterOpen} onClose={() => setCounterOpen(false)} title={t('shop.pay.counterTitle')}>
              <TapToPay />
            </Sheet>
          </Suspense>

          {/*
            WHITELABEL READINESS — renders ONLY when the server says the
            in-app order path is actually configured. Until then this is
            literally nothing on screen (not a disabled button, not a
            "coming soon" strip): every sale goes through the partner link
            with our id, which works TODAY. The moment the key is set, this
            sentence appears with no redeploy, because the endpoint is the
            switch.
          */}
          {readiness?.whitelabelConfigured === true && (
            <p className="shop-pay-ready" data-testid="shop-whitelabel-ready">
                <IconShieldCheck width={14} height={14} aria-hidden="true" />
                <span>{t('shop.pay.wlReady')}</span>
              </p>
          )}

          <div className="shop-pay-panel-host">
            <Suspense fallback={<div className="skel" style={{ height: 220, borderRadius: 20 }} />}>
              <PayGatewayPanel />
            </Suspense>
          </div>

          {/*
            ─── THE ONLY PLACE THE WEB3 SECURITY DRAWER LIVES ────────────────
            It is folded shut until asked for, and it exists on `pay` alone:
            this is the tab where the merchant hands the app a wallet address,
            which is the moment key custody stops being an abstraction.
          */}
          <ShopTrustHub />
        </div>
      )}

      {brandSheet}

      <ShareSheet {...shareSheet} />

      <ShopCountrySheet
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        countries={countries}
        value={country}
        onPick={pickCountry}
      />

      <LimitsBox />

      <p className="faint" style={{ marginTop: 4, lineHeight: 1.75 }}>
        {shopEarns() ? t('shop.earning') : t('shop.noEarn')}
      </p>
    </PageTransition>
  );
}
