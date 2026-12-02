import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  IconRefresh,
  IconSearch,
  IconSparkles,
  IconExternal,
  IconCheck,
  IconTrendingUp,
  IconChevronDown,
  IconFilter,
  IconArrowRight,
} from '../Icons.jsx';
import TokenIcon from '../../lib/tokenIcon.jsx';

const NETWORKS = [
  { id: 'all', label: 'All Networks', labelFa: 'همه شبکه‌ها', query: 'pump OR moonshot OR virtual OR clanker', dot: '#38bdf8' },
  { id: 'solana', label: 'Solana', labelFa: 'سولانا · Pump / Raydium', query: 'solana pump', chainId: 'solana', dot: '#14f195' },
  { id: 'base', label: 'Base', labelFa: 'بیس · Clanker / Aero', query: 'base WETH', chainId: 'base', dot: '#3b82f6' },
  { id: 'bsc', label: 'BNB Chain', labelFa: 'بی‌ان‌بی · Four.meme', query: 'bsc WBNB', chainId: 'bsc', dot: '#f59e0b' },
  { id: 'ethereum', label: 'Ethereum', labelFa: 'اتریوم · Uniswap', query: 'ethereum WETH', chainId: 'ethereum', dot: '#818cf8' },
  { id: 'arbitrum', label: 'Arbitrum', labelFa: 'آربیتروم', query: 'arbitrum WETH', chainId: 'arbitrum', dot: '#38bdf8' },
  { id: 'polygon', label: 'Polygon', labelFa: 'پالیگان', query: 'polygon WMATIC', chainId: 'polygon', dot: '#a855f7' },
];

const SORTS = [
  { id: 'trending', labelEn: 'Trending', labelFa: 'داغ‌ترین' },
  { id: 'liquidity', labelEn: 'Top Liquidity', labelFa: 'بیشترین نقدینگی' },
  { id: 'volume', labelEn: '24h Volume', labelFa: 'حجم ۲۴ ساعته' },
  { id: 'newest', labelEn: 'Newest Launches', labelFa: 'تازه‌ترین عرضه' },
];

const STAGES = [
  { id: 'all', labelEn: 'All Stages', labelFa: 'همه مراحل' },
  { id: 'bonding', labelEn: 'Active Curve (<$69K)', labelFa: 'منحنی فعال' },
  { id: 'heating', labelEn: 'Near Graduation (≥50%)', labelFa: 'نزدیک فارغ‌التحصیلی' },
  { id: 'graduated', labelEn: 'Graduated · DEX', labelFa: 'فارغ‌التحصیل DEX' },
];

const CHAIN_BADGE = {
  solana: { label: 'Solana', color: '#14f195' },
  base: { label: 'Base', color: '#3b82f6' },
  bsc: { label: 'BNB', color: '#f59e0b' },
  ethereum: { label: 'Ethereum', color: '#818cf8' },
  arbitrum: { label: 'Arbitrum', color: '#38bdf8' },
  polygon: { label: 'Polygon', color: '#a855f7' },
};

function fmtUsd(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return '$0';
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  if (v >= 1) return `$${v.toFixed(2)}`;
  if (v >= 0.0001) return `$${v.toFixed(5)}`;
  return `$${v.toExponential(2)}`;
}

function fmtAge(createdAtMs, isFa) {
  const ts = Number(createdAtMs);
  if (!Number.isFinite(ts) || ts <= 0) return isFa ? 'تازه' : 'New';
  const diffMin = Math.max(1, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 60) return isFa ? `${diffMin} دقیقه پیش` : `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return isFa ? `${diffHr} ساعت پیش` : `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return isFa ? `${diffDay} روز پیش` : `${diffDay}d ago`;
}

/**
 * Compute bonding curve graduation progress (standard $69,000 market cap / $12,000 liquidity graduation target)
 */
function computeCurveProgress(pair) {
  const mcap = Number(pair.marketCap || pair.fdv || 0);
  const liq = Number(pair.liquidity?.usd || 0);
  const dex = String(pair.dexId || '').toLowerCase();
  const isGraduated =
    (dex.includes('raydium') || dex.includes('uniswap') || dex.includes('pancakeswap') || dex.includes('aerodrome')) &&
    liq >= 12000;
  if (isGraduated) return { pct: 100, graduated: true };
  const byMcap = mcap > 0 ? Math.min(99, (mcap / 69000) * 100) : 0;
  const byLiq = liq > 0 ? Math.min(99, (liq / 12000) * 100) : 0;
  const pct = Math.max(8, Math.round(Math.max(byMcap, byLiq)));
  return { pct: Math.min(100, pct), graduated: pct >= 100 };
}

export default function LaunchExplorer() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const isFa = String(i18n.language || '').startsWith('fa');

  const [network, setNetwork] = useState('all');
  const [sortBy, setSortBy] = useState('trending');
  const [stage, setStage] = useState('all');
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [search, setSearch] = useState('');
  const [pairs, setPairs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchLiveLaunches = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const selectedNet = NETWORKS.find((n) => n.id === network) || NETWORKS[0];
      const q = search.trim() || selectedNet.query;

      const urls = [
        `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(q)}`,
      ];
      if (!search.trim() && network === 'all') {
        urls.push('https://api.dexscreener.com/token-boosts/top/v1');
      }

      const responses = await Promise.allSettled(
        urls.map((u) => fetch(u, { headers: { Accept: 'application/json' } }).then((r) => r.json()))
      );

      let rawPairs = [];
      if (responses[0]?.status === 'fulfilled' && Array.isArray(responses[0].value?.pairs)) {
        rawPairs = responses[0].value.pairs;
      }

      const seen = new Set();
      const cleaned = [];
      for (const p of rawPairs) {
        if (!p || !p.baseToken?.address || !p.baseToken?.symbol) continue;
        if (selectedNet.chainId && p.chainId !== selectedNet.chainId) continue;
        if (!CHAIN_BADGE[p.chainId]) continue;
        const key = `${p.chainId}:${p.baseToken.address.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const liq = Number(p.liquidity?.usd || 0);
        const vol = Number(p.volume?.h24 || 0);
        if (liq < 250 && vol < 250) continue;
        cleaned.push(p);
        if (cleaned.length >= 36) break;
      }

      setPairs(cleaned);
    } catch (err) {
      setError(err?.message || 'Failed to load live token launches');
    } finally {
      setLoading(false);
    }
  }, [network, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchLiveLaunches();
    }, 180);
    return () => clearTimeout(timer);
  }, [fetchLiveLaunches]);

  const sortedPairs = useMemo(() => {
    const list = pairs.filter((p) => {
      if (stage === 'all') return true;
      const curve = computeCurveProgress(p);
      if (stage === 'graduated') return curve.graduated;
      if (stage === 'heating') return !curve.graduated && curve.pct >= 50;
      if (stage === 'bonding') return !curve.graduated;
      return true;
    });
    if (sortBy === 'liquidity') {
      list.sort((a, b) => Number(b.liquidity?.usd || 0) - Number(a.liquidity?.usd || 0));
    } else if (sortBy === 'volume') {
      list.sort((a, b) => Number(b.volume?.h24 || 0) - Number(a.volume?.h24 || 0));
    } else if (sortBy === 'newest') {
      list.sort((a, b) => Number(b.pairCreatedAt || 0) - Number(a.pairCreatedAt || 0));
    } else {
      list.sort((a, b) => {
        const scoreA = Number(a.volume?.h24 || 0) * 0.6 + Number(a.liquidity?.usd || 0) * 0.4;
        const scoreB = Number(b.volume?.h24 || 0) * 0.6 + Number(b.liquidity?.usd || 0) * 0.4;
        return scoreB - scoreA;
      });
    }
    return list;
  }, [pairs, sortBy, stage]);

  const handleTradeToken = (pair) => {
    const addr = pair?.baseToken?.address || '';
    const sym = pair?.baseToken?.symbol || '';
    const chain = pair?.chainId || '';
    if (chain === 'solana') {
      navigate(`/solana?mint=${encodeURIComponent(addr)}&symbol=${encodeURIComponent(sym)}`);
    } else {
      navigate(`/swap?buy=${encodeURIComponent(addr)}&symbol=${encodeURIComponent(sym)}&chain=${encodeURIComponent(chain)}`);
    }
  };

  const activeNetObj = NETWORKS.find((n) => n.id === network) || NETWORKS[0];
  const activeSortObj = SORTS.find((s) => s.id === sortBy) || SORTS[0];
  const activeStageObj = STAGES.find((st) => st.id === stage) || STAGES[0];

  return (
    <div className="lex-shell" data-testid="launch-explorer">
      {/* Top Search + Collapsible Filter Trigger + Redesigned Refresh Button */}
      <div className="lex-toolbar">
        <div className="lex-search-wrap">
          <IconSearch width={15} height={15} className="lex-search-ico" aria-hidden />
          <input
            type="text"
            className="lex-search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              isFa
                ? 'جستجوی نماد، نام توکن یا آدرس قرارداد...'
                : 'Search token symbol, name, or contract address...'
            }
            aria-label={t('launch.explorer.search', { defaultValue: 'Search tokens' })}
          />
          {search && (
            <button
              type="button"
              className="lex-search-clear"
              onClick={() => setSearch('')}
              aria-label={isFa ? 'پاک کردن جستجو' : 'Clear search'}
            >
              ×
            </button>
          )}
        </div>

        <button
          type="button"
          className={`lex-filter-toggle${filtersOpen ? ' is-open' : ''}`}
          onClick={() => setFiltersOpen((v) => !v)}
          aria-expanded={filtersOpen}
          data-testid="lex-filter-toggle"
        >
          <IconFilter width={14} height={14} aria-hidden />
          <span>{isFa ? 'فیلترها' : 'Filters'}</span>
          <span className="lex-filter-count" aria-hidden>
            {(network !== 'all' ? 1 : 0) + (stage !== 'all' ? 1 : 0) + 1}
          </span>
          <span className={`lex-filter-caret${filtersOpen ? ' is-open' : ''}`} aria-hidden>
            <IconChevronDown width={13} height={13} />
          </span>
        </button>

        <button
          type="button"
          className={`lex-refresh-btn${loading ? ' is-spinning' : ''}`}
          onClick={fetchLiveLaunches}
          disabled={loading}
          title={isFa ? 'بروزرسانی زنده' : 'Live Refresh'}
          aria-label={isFa ? 'بروزرسانی زنده' : 'Live Refresh'}
          data-testid="lex-refresh-btn"
        >
          <svg
            className="lex-refresh-svg"
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M20 11a8.1 8.1 0 0 0-15.5-2m-.5-4v4h4"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>

      {/* Active filter summary strip when collapsed */}
      {!filtersOpen && (
        <div className="lex-collapsed-summary">
          <span className="lex-summary-pill">
            <i style={{ background: activeNetObj.dot }} aria-hidden />
            {isFa ? activeNetObj.labelFa : activeNetObj.label}
          </span>
          <span className="lex-summary-pill">
            {isFa ? activeSortObj.labelFa : activeSortObj.labelEn}
          </span>
          {stage !== 'all' && (
            <span className="lex-summary-pill">
              {isFa ? activeStageObj.labelFa : activeStageObj.labelEn}
            </span>
          )}
        </div>
      )}

      {/* Collapsible Horizontal Filter & Sub-Filter Panel */}
      {filtersOpen && (
        <div className="lex-filter-drawer" data-testid="lex-filter-drawer">
          {/* Row 1: Primary Network Filter (Horizontal Rail) */}
          <div className="lex-filter-row">
            <span className="lex-filter-label">
              {isFa ? 'شبکه' : 'Network'}
            </span>
            <div className="lex-rail" role="tablist" aria-label={isFa ? 'فیلتر شبکه' : 'Network filter'}>
              {NETWORKS.map((n) => {
                const active = network === n.id;
                return (
                  <button
                    key={n.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`lex-pill${active ? ' is-active' : ''}`}
                    onClick={() => setNetwork(n.id)}
                  >
                    <i className="lex-pill-dot" style={{ background: n.dot }} aria-hidden />
                    <span>{isFa ? n.labelFa : n.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Row 2: Sort & Bonding Curve Stage Sub-Filters (Horizontal Rail) */}
          <div className="lex-filter-row">
            <span className="lex-filter-label">
              {isFa ? 'چینش و مرحله' : 'Sort & Stage'}
            </span>
            <div className="lex-rail">
              {SORTS.map((s) => {
                const active = sortBy === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={`lex-subpill${active ? ' is-active' : ''}`}
                    onClick={() => setSortBy(s.id)}
                  >
                    {isFa ? s.labelFa : s.labelEn}
                  </button>
                );
              })}
              <span className="lex-rail-sep" aria-hidden />
              {STAGES.map((st) => {
                const active = stage === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    className={`lex-subpill lex-subpill--stage${active ? ' is-active' : ''}`}
                    onClick={() => setStage(st.id)}
                  >
                    {isFa ? st.labelFa : st.labelEn}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="launch-alert error" role="alert">
          <span>{error}</span>
        </div>
      )}

      {loading && pairs.length === 0 ? (
        <div className="lex-empty-card">
          <span className="spinner spinner-sm" />
          <p>
            {isFa
              ? 'در حال اسکن استخرهای نقدینگی و منحنی‌های باندینگ زنده...'
              : 'Scanning live bonding curves & DEX liquidity pools...'}
          </p>
        </div>
      ) : sortedPairs.length === 0 ? (
        <div className="lex-empty-card">
          <p>
            {isFa
              ? 'توکنی با این فیلتر یافت نشد. شبکه یا عبارت جستجو را تغییر دهید.'
              : 'No live launches matched your filter. Try switching network or search query.'}
          </p>
        </div>
      ) : (
        <div className="lex-grid">
          {sortedPairs.map((pair) => {
            const base = pair.baseToken || {};
            const chain = CHAIN_BADGE[pair.chainId] || { label: pair.chainId, color: '#38bdf8' };
            const priceChange24h = Number(pair.priceChange?.h24 || 0);
            const liqUsd = Number(pair.liquidity?.usd || 0);
            const vol24h = Number(pair.volume?.h24 || 0);
            const mcap = Number(pair.marketCap || pair.fdv || 0);
            const curve = computeCurveProgress(pair);
            const logo = pair.info?.imageUrl || null;
            const isUp = priceChange24h >= 0;

            return (
              <article
                key={`${pair.chainId}:${pair.pairAddress || base.address}`}
                className={`lex-card${curve.graduated ? ' is-graduated' : ''}`}
                style={{ '--lex-accent': chain.color }}
              >
                {/* Header: Avatar + Symbol/Name + Chain/Age + Price/Change */}
                <div className="lex-card-head">
                  <div className="lex-card-ident">
                    <div className="lex-avatar-ring">
                      <TokenIcon
                        token={{ symbol: base.symbol, name: base.name, logoURI: logo, address: base.address }}
                        chainId={pair.chainId}
                        size={40}
                      />
                    </div>
                    <div className="lex-ident-copy">
                      <div className="lex-symbol-row">
                        <strong className="lex-symbol">{base.symbol}</strong>
                        <span className="lex-chain-tag" style={{ '--chain-c': chain.color }}>
                          <i style={{ background: chain.color }} aria-hidden />
                          {chain.label}
                        </span>
                      </div>
                      <div className="lex-name-row">
                        <span className="lex-name">{base.name}</span>
                        <span className="lex-age">{fmtAge(pair.pairCreatedAt, isFa)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="lex-price-col">
                    <strong className="lex-price mono">{fmtUsd(pair.priceUsd)}</strong>
                    <span className={`lex-delta mono ${isUp ? 'is-up' : 'is-down'}`}>
                      {isUp ? '+' : ''}
                      {priceChange24h.toFixed(1)}%
                    </span>
                  </div>
                </div>

                {/* Bonding Curve / DEX Graduation Progress Box */}
                <div className="lex-curve-box">
                  <div className="lex-curve-meta">
                    <span className="lex-curve-title">
                      {curve.graduated ? (
                        <>
                          <IconCheck width={12} height={12} aria-hidden />
                          <span>
                            {isFa
                              ? `فارغ‌التحصیل در ${String(pair.dexId || 'DEX').toUpperCase()}`
                              : `Graduated · ${String(pair.dexId || 'DEX').toUpperCase()}`}
                          </span>
                        </>
                      ) : (
                        <>
                          <IconSparkles width={12} height={12} aria-hidden />
                          <span>
                            {isFa
                              ? 'پیشرفت منحنی باندینگ (هدف ۶۹ هزار دلار)'
                              : 'Bonding Curve Progress ($69K Target)'}
                          </span>
                        </>
                      )}
                    </span>
                    <strong className={`lex-curve-pct mono${curve.graduated ? ' is-grad' : ''}`}>
                      {curve.pct}%
                    </strong>
                  </div>
                  <div className="lex-curve-track">
                    <div
                      className={`lex-curve-fill${curve.graduated ? ' is-grad' : ''}`}
                      style={{ width: `${curve.pct}%` }}
                    />
                  </div>
                </div>

                {/* 3-Column Metrics */}
                <div className="lex-metrics">
                  <div className="lex-metric">
                    <small>{isFa ? 'نقدینگی استخر' : 'Liquidity'}</small>
                    <strong className="mono">{fmtUsd(liqUsd)}</strong>
                  </div>
                  <div className="lex-metric">
                    <small>{isFa ? 'حجم ۲۴ ساعته' : '24h Volume'}</small>
                    <strong className="mono">{fmtUsd(vol24h)}</strong>
                  </div>
                  <div className="lex-metric">
                    <small>{isFa ? 'ارزش بازار' : 'Market Cap'}</small>
                    <strong className="mono">{fmtUsd(mcap)}</strong>
                  </div>
                </div>

                {/* Footer Actions: Modern Swap Button + Explorer Link */}
                <div className="lex-card-foot">
                  <button
                    type="button"
                    className="lex-swap-btn"
                    onClick={() => handleTradeToken(pair)}
                  >
                    <IconTrendingUp width={14} height={14} aria-hidden />
                    <span>{isFa ? `معامله و سواپ ${base.symbol}` : `Swap ${base.symbol}`}</span>
                    <IconArrowRight width={13} height={13} className="lex-swap-arrow" aria-hidden />
                  </button>

                  {pair.url && (
                    <a
                      href={pair.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="lex-explorer-btn"
                      title="DexScreener"
                    >
                      <IconExternal width={13} height={13} aria-hidden />
                      <span>{isFa ? 'نمودار' : 'Chart'}</span>
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
