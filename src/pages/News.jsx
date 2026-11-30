import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import PageTransition, { riseIn, stagger } from '../components/PageTransition';
import AdBanner from '../components/AdBanner';
import RadioPanel from '../components/RadioPanel';
import FbtRadioBox from '../components/FbtRadioBox';
import { play as playFbtRadio } from '../lib/fbtRadioEngine';
import CalmPanel from '../components/CalmPanel';
import MarketInsightsPanel from '../components/MarketInsightsPanel';
import WhaleTrackingPanel from '../components/WhaleTrackingPanel';
import SegIndicator from '../components/SegIndicator';
import '../styles/whales.css';
import '../styles/news-modern.css';
import { useTelegram } from '../context/TelegramContext';
import { useMarkets } from '../hooks/useMarket';
import { getNews } from '../lib/news';
import { onSoftRefresh } from '../lib/refresh';
import { DESK_CATEGORIES, categorize, localizeDigits, matchesQuery, normalizeSearch, sourceName } from '../lib/newsCats';
import { IconChevronLeft, IconExternal, IconNews } from '../components/Icons';
import { AnimatedBell, AnimatedSearch, useStill } from '../components/AnimatedIcon';
import {
  getNotifySettings,
  requestNotificationPermission,
  registerPushAnywhere,
  setNotifySettings
} from '../lib/notify';

/**
 * NEWS
 * ---------------------------------------------------------------------------
 * Headlines refresh once every 24 hours (pull-to-refresh forces it sooner).
 * Sources are named on every card and every link opens externally — we do not
 * reframe someone else's reporting as ours, and a market app quoting an
 * unattributed headline is how rumours become "news".
 *
 * When no feed is reachable the screen shows an auto-generated movers digest,
 * clearly labelled as generated rather than reported.
 */

/*
 * Tabs.
 *
 * The first group is the desk-style categories, which come pre-tagged from
 * lib/news.js (it knows which feed each story came from, so a story from the
 * regulation desk is tagged 'policy' even if its headline never says
 * "regulation"). The second group is the old topic filters, which are pure
 * keyword matches over the text.
 *
 * Keeping both matters: 'policy' answers "what are governments doing", while
 * 'bitcoin' answers "what about this asset". They are different questions.
 */
const TOPIC_CATEGORIES = ['bitcoin', 'ethereum', 'defi'];
const CATEGORIES = [...DESK_CATEGORIES, ...TOPIC_CATEGORIES];

/*
 * The top-level tabs, in render order. Shared between the button row and
 * the ?tab= deep link so a URL like #/news?tab=calm cannot open a tab that
 * does not exist, and the row and the URL cannot drift apart.
 *
 * «هوش جهانی» is NOT one of them any more: it is its own page (More → «جهانی»,
 * route /global). «گفتگو» left too — the Farcaster channels now sit as filters
 * on the social timeline. A link that still says #/news?tab=global or
 * #/news?tab=community is forwarded by the wrapper below — see `News`.
 */
const NEWS_TABS = ['read', 'listen', 'insights', 'calm'];

const NEWS_TAB_PATHS = {
  read: <><path d="M5 4.5h14v15H5z" /><path d="M8 8h8M8 12h8M8 16h5" /></>,
  listen: <><path d="M9 17V6l10-2v11" /><circle cx="6" cy="17" r="3" /><circle cx="16" cy="15" r="3" /></>,
  insights: <><path d="M4 18V6M4 18h16" /><path d="m7 14 4-4 3 2 5-6" /></>,
  calm: <><path d="M20 15.5A8 8 0 0 1 8.5 4 8.5 8.5 0 1 0 20 15.5Z" /><path d="M16 4v4M14 6h4" /></>
};

function NewsTabIcon({ tab }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {NEWS_TAB_PATHS[tab]}
    </svg>
  );
}

const CATEGORY_TERMS = {
  bitcoin: ['bitcoin', 'btc', 'satoshi', 'halving'],
  ethereum: ['ethereum', 'eth', 'vitalik', 'layer 2', 'l2'],
  defi: ['defi', 'dex', 'liquidity', 'yield', 'swap', 'staking', 'uniswap', 'pancake']
};

/**
 * Relative age, in the reader's own words and numerals.
 *
 * `timeAgo` (lib/format) is the app-wide helper and answers `3h` in every
 * language — right in a dense price table, wrong on a Persian news card. Here
 * the unit is a translated word and the digits follow the locale, so the card
 * says «۳ ساعت پیش» rather than `3h`. Exported for the probe in
 * test/news-headlines-modern.test.jsx.
 */
function newsAge(ts, t, lang) {
  const mins = Math.max(0, Math.round((Date.now() - Number(ts)) / 60000));
  if (!Number.isFinite(mins) || mins < 1) return t('news.time.now');
  if (mins < 60) return t('news.time.minutes', { n: localizeDigits(mins, lang) });
  const hours = Math.round(mins / 60);
  if (hours < 24) return t('news.time.hours', { n: localizeDigits(hours, lang) });
  return t('news.time.days', { n: localizeDigits(Math.round(hours / 24), lang) });
}

/**
 * A thumbnail only when the desk actually published one, and only until it
 * fails to load.
 *
 * Seven of the sixteen desks ship `<media:content>`/`<enclosure>` images and
 * the card had no slot for them — the data was in the payload and the design
 * dropped it. The failure path matters more than the happy one: several of
 * these CDNs are slow or blocked from Iran, and a broken-image glyph in a news
 * card looks like the app is broken. On error the slot disappears, layout
 * intact.
 */
function NewsThumb({ src }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return null;
  return (
    <div className="news-story-media">
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    </div>
  );
}

/**
 * The route component. It only decides whether this page should render at all:
 * an old link, a bookmark or a refreshed WebView that still says
 * #/news?tab=global belongs to the Global page now, and #/news?tab=community
 * belongs on Social (the Farcaster channels are timeline filters there).
 * Deciding here — before any of the page's hooks run — means the redirect
 * costs no news or market request.
 */
export default function News() {
  const [params] = useSearchParams();
  const tab = params.get('tab');
  if (tab === 'global') return <Navigate to="/global" replace />;
  if (tab === 'community') return <Navigate to="/social?topic=fcCrypto" replace />;
  return <NewsPage />;
}

function NewsPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { haptic, tg } = useTelegram();
  const { data: coins, loading: marketsLoading, updatedAt: marketsUpdatedAt } = useMarkets(60);

  const [feed, setFeed] = useState({ items: [], at: 0 });
  const [loading, setLoading] = useState(true);
  const [cat, setCat] = useState('all');
  const [query, setQuery] = useState('');
  /*
   * ─── TWO TABS: HEADLINES AND RADIO ──────────────────────────────────────
   * Requested: «دو تب اخبار و رادیو بزار داخل صفحه اخبار».
   *
   * The radio was previously a section at the FOOT of this page, below the
   * headline list, the ad slot and the disclaimer. On a phone that is several
   * screens of scrolling, so in practice it did not exist — a feature nobody
   * reaches is the same as a feature nobody has.
   *
   * A tab makes it one tap and, more usefully, makes it discoverable: the
   * label is visible before any scrolling happens.
   */
  /*
   * The active tab is mirrored into the URL search (?tab=calm) so a refresh —
   * including the hard WebView reload the Android app can be given — returns
   * the user to the tab they were reading, and so a shared link to the radio
   * or the calm music lands there instead of on headlines.
   *
   * HashRouter keeps this query inside the hash (#/news?tab=calm), which is
   * exactly what survives a reload intact.
   */
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTabState] = useState(() => {
    const fromUrl = searchParams.get('tab');
    return NEWS_TABS.includes(fromUrl) ? fromUrl : 'read';
  });
  const setTab = useCallback(
    (next) => {
      if (!NEWS_TABS.includes(next)) return;
      setTabState(next);
      /*
       * Start the live station INSIDE the click handler, not in an effect.
       *
       * Chrome allows a deferred play() after a tap, but iOS Safari only
       * counts an audio call made synchronously inside the gesture — a
       * play() from useEffect a frame later is refused there and the box
       * would show its start button on every iPhone. Calling it here makes
       * «پخش خودکار» true on the platform where it is hardest to get.
       * Persian-only, like the box itself.
       */
      if (next === 'listen' && String(i18n.language || 'fa').toLowerCase().startsWith('fa')) {
        playFbtRadio();
      }
      setSearchParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          if (next === 'read') p.delete('tab');
          else p.set('tab', next);
          return p;
        },
        { replace: true }
      );
    },
    [setSearchParams, i18n.language]
  );
  const [notifyOn, setNotifyOn] = useState(() => getNotifySettings().news);
  // Bumped on each toggle so the bell re-rings, confirming the tap.
  const [ring, setRing] = useState(0);
  const still = useStill();

  /*
   * THE RAIL KEEPS THE ACTIVE TAB IN VIEW.
   *
   * The rail is a real horizontal scroller (it has to be: four translated
   * labels do not always fit a 320px phone). A tab can therefore become
   * selected while it is partly or wholly off-screen — the swipe gesture
   * moves the selection without moving the rail, and a deep link can open on
   * «آرامش» at the far end. The pill would then be correct but invisible,
   * which reads as «حالت ریلی درست نیست».
   *
   * Centring is computed from rects rather than `scrollIntoView`, so the page
   * itself never jumps vertically and the scroll stays inside the rail.
   */
  const railRef = useRef(null);
  useEffect(() => {
    const rail = railRef.current;
    const active = rail?.querySelector('[aria-selected="true"]');
    if (!rail || !active) return;
    const railRect = rail.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    const delta = (activeRect.left + activeRect.width / 2) - (railRect.left + railRect.width / 2);
    if (Math.abs(delta) < 1) return;
    rail.scrollTo({ left: rail.scrollLeft + delta, behavior: still ? 'auto' : 'smooth' });
  }, [tab, still]);

  const load = useCallback(
    async (force = false) => {
      setLoading(true);
      try {
        setFeed(await getNews({ force, coins: coins ?? [], lang: i18n.language }));
      } finally {
        setLoading(false);
      }
    },
    [coins, i18n.language]
  );

  useEffect(() => {
    load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i18n.language]);

  /*
   * Soft refresh. The header Refresh button re-runs the headline fetch with
   * the cache forced off — no reload, no remount, and the active tab (and
   * any playing audio, owned by RadioDock above the router) is untouched.
   * `load` closes over the current coins/language, so the subscription reads
   * a stable ref rather than re-subscribing on every render.
   */
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => onSoftRefresh(() => loadRef.current(true)), []);

  const items = useMemo(() => {
    let out = feed.items ?? [];
    if (cat !== 'all') {
      if (DESK_CATEGORIES.includes(cat)) {
        /*
         * Tags come from the server now (`server/news.js` runs the same
         * `categorize` once per cached sweep), so a "Policy" story is one the
         * regulation desk or the headline actually earns — not one that happens
         * to contain the word. An item written to the local cache by an older
         * client has no `cats`; those are tagged on the spot rather than
         * excluded, so an upgrade never empties a tab for 24 h.
         */
        out = out.filter((i) => (Array.isArray(i.cats) ? i.cats : categorize(i)).includes(cat));
      } else {
        const terms = CATEGORY_TERMS[cat] ?? [];
        out = out.filter((i) => {
          const hay = normalizeSearch(`${i.title} ${i.summary}`);
          return terms.some((term) => hay.includes(term));
        });
      }
    }
    if (query.trim()) {
      /* Folded on both sides: «بیتکوین» must find «بیت‌کوین», «40%» must find
       * «۴۰٪», and a space or a ZWNJ must not decide whether a headline is
       * found. A raw `includes` treats all of those as different strings. */
      out = out.filter((i) => matchesQuery(`${i.title} ${i.summary}`, query));
    }
    return out;
  }, [feed, cat, query]);

  const open = (url) => {
    if (!url) return;
    haptic?.('light');
    if (tg?.openLink) tg.openLink(url);
    else window.open(url, '_blank', 'noopener,noreferrer');
  };

  const toggleNotify = async () => {
    haptic?.('select');
    if (!notifyOn) {
      const perm = await requestNotificationPermission();
      if (perm !== 'granted') return;
    }
    const next = !notifyOn;
    setNotifySettings({ news: next });
    setNotifyOn(next);
    if (next) {
      setRing((n) => n + 1);
      registerPushAnywhere().catch(() => {});
    }
  };

  return (
    <PageTransition className="page news-page">
      <motion.div className="row-between news-header" variants={riseIn} initial="hidden" animate="show">
        <div className="news-header-main">
          <button className="icon-btn news-header-back" onClick={() => navigate(-1)} aria-label={t('common.back')}>
            <IconChevronLeft width={18} height={18} />
          </button>
          <div className="news-header-copy">
            <div className="news-title-line">
              <h1 className="h1 news-title">{t('news.title')}</h1>
              <span className="news-live-badge"><i aria-hidden="true" />{t('news.live', { defaultValue: 'زنده' })}</span>
            </div>
            <p className="prose-sm news-subtitle">{t('news.subtitle')}</p>
          </div>
        </div>
        <button
          className={`icon-btn news-notify${notifyOn ? ' is-on' : ''}`}
          onClick={toggleNotify}
          aria-label={t('news.notifyToggle')}
          style={{ color: notifyOn ? 'var(--rgb-1)' : undefined }}
        >
          <AnimatedBell key={ring} active={notifyOn} still={still} width={18} height={18} />
        </button>
      </motion.div>

      <div ref={railRef} className="segmented news-mode-tabs" role="tablist" aria-label={t('news.title')}>
        {/* Calm stays last because it is about the reader rather than the
            market. (Global Intelligence is its own page. Conversation left
            for Social — see NEWS_TABS.) */}
        {NEWS_TABS.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            className={tab === k ? 'active' : ''}
            onClick={() => setTab(k)}
            title={t(`news.tab.${k}`)}
            style={{ isolation: 'isolate' }}
          >
            {tab === k && <SegIndicator id="newstab" />}
            <span className="news-tab-icon"><NewsTabIcon tab={k} /></span>
            <span className="news-tab-label">{t(`news.tab.${k}`)}</span>
          </button>
        ))}
      </div>

      {tab === 'calm' ? (
        <CalmPanel />
      ) : tab === 'listen' ? (
        <>
          {/*
            ─── FBT LIVE RADIO, FIRST ────────────────────────────────────────
            Asked for directly: «در صفحه اخبار، تب رادیو یک باکس خیلی مدرن
            ایجاد کن و رادیو پخش خودکار باشد … و تنها در زبان فارسی بیاد».

            It is the station this project actually owns — two hours, recorded
            in Persian and built for this app — so it sits above the podcast
            list rather than being one row inside it. The component renders
            nothing at all outside the Persian interface, and it starts itself
            as soon as the tab is opened.

            ─── AND WHY THE PODCAST LIST BELOW IS STILL AUDIO, NOT VIDEO ─────
            Asked again for TV. It is still not buildable honestly: a video tab
            means an embedded YouTube player, and youtube.com does not resolve
            on most Iranian networks — the whole tab would be a grey box for
            the audience this app is built for. That is the dead-button failure
            the Aparat links were removed for.

            Podcast audio is plain MP3 over HTTPS from reachable CDNs, needs no
            iframe or SDK, survives a slow connection, and keeps playing with
            the screen off. It is the honest version of the same request.
          */}
          <FbtRadioBox />
          <RadioPanel />
        </>
      ) : tab === 'insights' ? (
        <MarketInsightsPanel
          markets={coins ?? []}
          newsItems={feed.items ?? []}
          marketsLoading={marketsLoading}
          marketsUpdatedAt={marketsUpdatedAt}
          newsUpdatedAt={feed.at}
        />
      ) : (
        <>
      <motion.section className="news-desk" variants={riseIn} initial="hidden" animate="show">
        <div className="news-desk-status">
          <span className="news-desk-updated" role="status">
            <i aria-hidden="true" />
            {feed.at ? t('news.updated', { ago: newsAge(feed.at, t, i18n.language) }) : t('news.loading')}
          </span>
          <button className={`news-refresh${loading ? ' is-loading' : ''}`} onClick={() => load(true)} disabled={loading} aria-label={t('news.refresh')}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2 5.5" /><path d="M20 4v7h-7" /></svg>
            <span>{loading ? t('news.loading') : t('news.refresh')}</span>
          </button>
        </div>

        <label className="news-search">
          <span className="news-search-icon" aria-hidden="true">
            <AnimatedSearch active={Boolean(query)} still={still} width={17} height={17} />
          </span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('news.search')}
            aria-label={t('news.search')}
          />
          {query && <button type="button" className="news-search-clear" onClick={() => setQuery('')} aria-label={t('common.clear')}>×</button>}
        </label>

        <div className="tag-scroll news-categories" aria-label={t('news.categories', { defaultValue: 'دسته‌بندی خبرها' })}>
          {CATEGORIES.map((c) => (
            <button key={c} className={`tag ${cat === c ? 'active' : ''}`} onClick={() => setCat(c)} aria-pressed={cat === c}>
              {t(`news.cat.${c}`)}
            </button>
          ))}
        </div>
      </motion.section>

      {feed.generated && <p className="notice news-generated">{t('news.generatedNotice')}</p>}
      {/*
        A THIN LIST SAYS WHY IT IS THIN.
        The server now reports how many of the 21 desks answered in this sweep
        (server/news.js `coverage`). Without printing it, four dead desks and a
        quiet news day look identical on screen — the same failure the whale
        board was fixed for: an outage must never render as "nothing happened".
        Hidden when the whole wire answered, and hidden when there is nothing to
        show at all (the generated notice owns that case).
      */}
      {!feed.generated
        && feed.coverage
        && Number.isFinite(feed.coverage.answered)
        && Number.isFinite(feed.coverage.feeds)
        && feed.coverage.answered < feed.coverage.feeds
        && items.length > 0 && (
          <p className="notice news-coverage" role="status" data-testid="news-coverage">
            {t('news.coverage', { answered: feed.coverage.answered, feeds: feed.coverage.feeds })}
          </p>
        )}

      {loading && !items.length ? (
        <div className="stack news-loading-list">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="skel news-story-skel" />
          ))}
        </div>
      ) : !items.length ? (
        <div className="empty news-empty">
          <span className="empty-icon"><IconNews width={26} height={26} /></span>
          <strong>{t('news.empty')}</strong>
          {(query || cat !== 'all') && <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setQuery(''); setCat('all'); }}>{t('news.clearFilters', { defaultValue: 'پاک کردن فیلترها' })}</button>}
        </div>
      ) : (
        <motion.div className="stack news-story-list" variants={stagger} initial="hidden" animate="show">
          {items.map((n, index) => (
            <motion.article
              key={n.id}
              className={`docs-card news-story${index === 0 ? ' is-lead' : ''}`}
              data-open="false"
              variants={riseIn}
              whileTap={n.url ? { scale: 0.988 } : undefined}
              onClick={() => open(n.url)}
              onKeyDown={(event) => {
                if (n.url && (event.key === 'Enter' || event.key === ' ')) {
                  event.preventDefault();
                  open(n.url);
                }
              }}
              role={n.url ? 'link' : undefined}
              tabIndex={n.url ? 0 : undefined}
              style={{ cursor: n.url ? 'pointer' : 'default', '--card-hue': 'var(--rgb-1)' }}
            >
              {index === 0 && <span className="news-lead-label"><i aria-hidden="true" />{t('news.topStory', { defaultValue: 'تیتر نخست' })}</span>}
              <div className="news-story-top">
                <div className="news-source">
                  <span className="news-source-mark" aria-hidden="true">{n.digest ? 'AI' : String(sourceName(n.source) || 'N').trim().charAt(0).toUpperCase()}</span>
                  {/* The desk id is a slug (`bbc-world`, `marketwatch-top`). It
                      was printed as-is next to the headline; a reader should
                      see the outlet's name, not our internal key. */}
                  <span className="news-source-name">{n.digest ? t('news.digest') : sourceName(n.source)}</span>
                </div>
                {/* No clock for an undated item: `timeAgo(null)` reads
                    "20000d", which is worse than saying nothing. The source
                    mark and name still identify where it came from.
                    `dateTime` is the machine-readable twin — without it the
                    element is decoration to a screen reader and to search. */}
                {n.at != null && Number.isFinite(Number(n.at)) && (
                  <time className="news-story-time mono" dateTime={new Date(Number(n.at)).toISOString()}>
                    {newsAge(n.at, t, i18n.language)}
                  </time>
                )}
              </div>
              <NewsThumb src={n.image} />
              <h2 className="news-story-title">{n.title}</h2>
              {n.summary && <p className="news-story-summary">{n.summary}</p>}
              <div className="news-story-foot">
                <span className="news-story-badges">
                  {n.lang && n.lang !== i18n.language && <span className="news-language">{n.lang}</span>}
                </span>
                {n.url && (
                  <span className="news-read-link">
                    <span>{t('news.readAt', { source: sourceName(n.source) })}</span>
                    <IconExternal width={13} height={13} />
                  </span>
                )}
              </div>
            </motion.article>
          ))}
        </motion.div>
      )}

      <AdBanner slot="signals" />
        </>
      )}

      <p className="prose-sm news-disclaimer">{t('news.disclaimer')}</p>
    </PageTransition>
  );
}
