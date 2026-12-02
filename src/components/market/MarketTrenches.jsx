import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getDexPools } from '../../lib/api.js';
import { fmtCompact, fmtPct, fmtPrice } from '../../lib/format.js';
import { IconRefresh, IconRocket } from '../Icons.jsx';
import { GlyphTrendDown, GlyphTrendUp } from './MarketGlyphs.jsx';

const TRENCH_NETWORKS = [
  { id: 'solana', label: 'Solana', short: 'SOL', chainId: 'solana', accent: '#19ec9f' },
  { id: 'base', label: 'Base', short: 'BASE', chainId: 8453, accent: '#3b82f6' },
  { id: 'bsc', label: 'BNB Chain', short: 'BNB', chainId: 56, accent: '#f5b651' },
  { id: 'eth', label: 'Ethereum', short: 'ETH', chainId: 1, accent: '#b18cfe' },
  { id: 'arbitrum', label: 'Arbitrum', short: 'ARB', chainId: 42161, accent: '#22e5f8' }
];

const LAUNCH_COPY = {
  fa: {
    kicker: 'LAUNCHPAD · ON-CHAIN TRENCHES',
    title: 'لانچ‌پد توکن و شکارچی استخرهای زنده',
    sub: 'ساخت و عرضه توکن بدون کدنویسی، قفل خودکار نقدینگی و رصد لحظه‌ای جفت‌ارزهای جدید DEX',
    createCta: 'ساخت و لانچ توکن',
    discoverCta: 'کشف لانچ‌ها',
    scanOpen: 'رادار استخرهای زنده',
    scanClose: 'بستن رادار',
    featBurn: 'سوزاندن خودکار LP',
    featNoCode: 'دیپلوی بدون کدنویسی',
    featMulti: '۵ شبکه اصلی'
  },
  ar: {
    kicker: 'LAUNCHPAD · ON-CHAIN TRENCHES',
    title: 'منصة إطلاق العملات ورادار السيولة الحية',
    sub: 'إنشاء وإطلاق التوكن بدون برمجة، حرق السيولة تلقائياً ورصد أزواج DEX الجديدة لحظياً',
    createCta: 'إنشاء وإطلاق توكن',
    discoverCta: 'استكشاف الإطلاقات',
    scanOpen: 'رادار المجمعات الحية',
    scanClose: 'إغلاق الرادار',
    featBurn: 'حرق تلقائي للسيولة',
    featNoCode: 'إطلاق بدون كود',
    featMulti: '5 شبكات رئيسية'
  },
  en: {
    kicker: 'LAUNCHPAD · ON-CHAIN TRENCHES',
    title: 'Token Launchpad & Live DEX Trenches',
    sub: 'Deploy tokens with zero code, automated LP burn & real-time new pair liquidity scanner',
    createCta: 'Launch a Token',
    discoverCta: 'Explore Launches',
    scanOpen: 'Scan Live Pools',
    scanClose: 'Hide Scanner',
    featBurn: 'Auto LP Burn',
    featNoCode: 'Zero-Code Studio',
    featMulti: '5 Core Networks'
  }
};

function quickSwapUrl(net, addr) {
  if (!addr) return '/swap';
  if (net.id === 'solana' || net.chainId === 'solana') {
    return `/swap?chain=solana&toMint=${encodeURIComponent(addr)}`;
  }
  return `/swap?chain=${encodeURIComponent(String(net.chainId))}&toAddress=${encodeURIComponent(addr)}`;
}

/**
 * MarketTrenches — Token Launchpad Showcase & Live On-Chain DEX Liquidity Scanner.
 * Mounted inside the «توکن» (`tokens`) tab of `Market.jsx`.
 * Zero `setInterval`, zero `backdrop-filter`, zero CSS `@keyframes`.
 */
export default function MarketTrenches() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [net, setNet] = useState(TRENCH_NETWORKS[0]);
  const [pools, setPools] = useState([]);
  const [loading, setLoading] = useState(false);

  const lang = String(i18n?.resolvedLanguage || i18n?.language || 'fa').split('-')[0];
  const locale = lang === 'fa' || lang === 'ar' ? lang : 'en';
  const copy = LAUNCH_COPY[locale] || LAUNCH_COPY.en;

  const fetchPools = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await getDexPools(net.id);
      setPools(Array.isArray(rows) ? rows.slice(0, 8) : []);
    } catch {
      setPools([]);
    } finally {
      setLoading(false);
    }
  }, [net]);

  useEffect(() => {
    if (open) fetchPools();
  }, [open, fetchPools]);

  return (
    <section
      className="mx-trenches mx-launch-hub"
      data-testid="market-trenches"
      data-open={open ? 'true' : 'false'}
    >
      <svg
        className="mx-launch-vector"
        viewBox="0 0 420 140"
        fill="none"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <path d="M290 120 C320 78, 355 42, 405 18" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M260 130 C305 94, 348 64, 412 42" stroke="currentColor" strokeOpacity="0.14" strokeWidth="1.4" strokeDasharray="4 4" />
        <circle cx="368" cy="38" r="36" stroke="currentColor" strokeOpacity="0.14" strokeWidth="1.2" />
        <circle cx="368" cy="38" r="4" fill="currentColor" fillOpacity="0.45" />
      </svg>

      <div className="mx-launch-top">
        <div className="mx-launch-identity">
          <span className="mx-launch-emblem" aria-hidden="true">
            <IconRocket width={19} height={19} />
            <i className="mx-launch-emblem-ring" />
          </span>

          <div className="mx-launch-copy">
            <div className="mx-launch-kicker-row">
              <span className="mx-launch-kicker mono" dir="ltr">{copy.kicker}</span>
              <span className="mx-launch-chains-pill" aria-hidden="true">
                {TRENCH_NETWORKS.map((n) => (
                  <i
                    key={n.id}
                    className="mx-launch-chain-dot"
                    style={{ '--chain-c': n.accent }}
                    title={n.label}
                  />
                ))}
                <small className="mono">SOL · BASE · EVM</small>
              </span>
            </div>

            <h3 className="mx-launch-title">{copy.title}</h3>
            <p className="mx-launch-sub">{copy.sub}</p>

            <div className="mx-launch-features" aria-hidden="true">
              <span className="mx-launch-feat-chip">
                <i className="mx-launch-feat-dot is-mint" />
                {copy.featBurn}
              </span>
              <span className="mx-launch-feat-chip">
                <i className="mx-launch-feat-dot is-violet" />
                {copy.featNoCode}
              </span>
              <span className="mx-launch-feat-chip">
                <i className="mx-launch-feat-dot is-cyan" />
                {copy.featMulti}
              </span>
            </div>
          </div>
        </div>

        <div className="mx-launch-actions">
          <button
            type="button"
            className="mx-launch-primary-btn"
            data-testid="market-trenches-launch-link"
            onClick={() => navigate('/launch?tab=discover')}
          >
            <IconRocket width={14} height={14} aria-hidden="true" />
            <span>{copy.createCta}</span>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M7 17 17 7M7 7h10v10" />
            </svg>
          </button>

          <button
            type="button"
            className={`mx-launch-scan-btn${open ? ' is-open' : ''}`}
            data-testid="market-trenches-toggle"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            <span className="mx-launch-scan-dot" aria-hidden="true" />
            <span>{open ? copy.scanClose : copy.scanOpen}</span>
          </button>
        </div>
      </div>

      {open && (
        <div className="mx-trenches-drawer">
          <div className="mx-trenches-toolbar">
            <div className="mx-trenches-nets" role="group" aria-label="DEX Networks">
              {TRENCH_NETWORKS.map((n) => {
                const active = net.id === n.id;
                return (
                  <button
                    key={n.id}
                    type="button"
                    className={`mx-trenches-net-btn${active ? ' is-active' : ''}`}
                    aria-pressed={active}
                    onClick={() => setNet(n)}
                  >
                    <i className="mx-trenches-net-dot" style={{ background: n.accent }} aria-hidden="true" />
                    <span>{n.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className="mx-trenches-refresh-btn"
              onClick={fetchPools}
              disabled={loading}
              aria-label={t('market.refresh')}
            >
              <IconRefresh width={14} height={14} aria-hidden="true" />
            </button>
          </div>

          {loading && !pools.length ? (
            <div className="mx-trenches-status">
              {t('common.loading', { defaultValue: 'Scanning on-chain pools…' })}
            </div>
          ) : pools.length === 0 ? (
            <div className="mx-trenches-status">
              {t('market.trenches.empty', { defaultValue: 'No live pools returned for this network right now.' })}
            </div>
          ) : (
            <div className="mx-trenches-grid">
              {pools.map((pool) => {
                const sym = String(pool.name || '').split('/')[0]?.trim() || 'TOKEN';
                const chg = Number(pool.change24h);
                const hasChg = Number.isFinite(chg);
                const up = hasChg && chg >= 0;
                const Arrow = up ? GlyphTrendUp : GlyphTrendDown;
                return (
                  <div
                    key={pool.address || pool.name}
                    className="mx-trench-card"
                  >
                    <div className="mx-trench-head">
                      <strong className="mx-trench-pair">{pool.name || sym}</strong>
                      {hasChg && (
                        <span
                          className="mx-trench-change mono"
                          data-dir={up ? 'up' : 'down'}
                        >
                          <Arrow width={10} height={10} aria-hidden="true" />
                          {fmtPct(chg)}
                        </span>
                      )}
                    </div>

                    <div className="mx-trench-meta">
                      <span className="mx-trench-venue">{pool.dex || net.label}</span>
                      <span className="mx-trench-price mono">
                        {pool.priceUsd ? fmtPrice(Number(pool.priceUsd)) : '—'}
                      </span>
                    </div>

                    <div className="mx-trench-stats mono">
                      <span>Liq <b>{pool.reserveUsd ? `$${fmtCompact(Number(pool.reserveUsd))}` : '—'}</b></span>
                      <span>Vol <b>{pool.volume24h ? `$${fmtCompact(Number(pool.volume24h))}` : '—'}</b></span>
                    </div>

                    <button
                      type="button"
                      className="mx-trench-swap-btn"
                      onClick={() => navigate(quickSwapUrl(net, pool.baseTokenAddress || pool.tokenAddress || ''))}
                    >
                      <span>{t('market.trenches.quickSwap', { defaultValue: 'Quick Swap' })}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
