import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getDexPools } from '../../lib/api';
import { fetchLaunchRecords } from '../../lib/launch/api';
import { fmtCompact, fmtPct, fmtPrice } from '../../lib/format';
import { shortAddress } from '../../context/WalletContext';
import { IconExternal, IconRefresh, IconRocket, IconShield } from '../Icons';

const EXPLORER_NETWORKS = [
  { id: 'base', label: 'Base', chainId: 8453 },
  { id: 'solana', label: 'Solana', chainId: 'solana' },
  { id: 'bsc', label: 'BNB Chain', chainId: 56 },
  { id: 'eth', label: 'Ethereum', chainId: 1 },
  { id: 'arbitrum', label: 'Arbitrum', chainId: 42161 }
];

function quickBuyHref(networkId, chainId, tokenAddr) {
  if (!tokenAddr) return '/swap';
  if (networkId === 'solana' || chainId === 'solana') {
    return `/swap?chain=solana&toMint=${encodeURIComponent(tokenAddr)}`;
  }
  return `/swap?chain=${encodeURIComponent(String(chainId))}&toAddress=${encodeURIComponent(tokenAddr)}`;
}

function graduationProgress(liquidityUsd) {
  const liq = Number(liquidityUsd) || 0;
  // Standard bonding-curve / initial-liquidity graduation benchmark ($69,000)
  return Math.max(4, Math.min(100, Math.round((liq / 69_000) * 100)));
}

export default function LaunchExplorer() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [network, setNetwork] = useState(EXPLORER_NETWORKS[0]);
  const [filter, setFilter] = useState('all'); // all | graduating | safe
  const [pools, setPools] = useState([]);
  const [fbtRecords, setFbtRecords] = useState([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [dexRows, recRes] = await Promise.all([
        getDexPools(network.id).catch(() => []),
        typeof network.chainId === 'number'
          ? fetchLaunchRecords(network.chainId).catch(() => null)
          : Promise.resolve(null)
      ]);
      setPools(Array.isArray(dexRows) ? dexRows : []);
      const recs = Array.isArray(recRes?.json?.records) ? recRes.json.records : [];
      setFbtRecords(recs);
    } finally {
      setLoading(false);
    }
  }, [network]);

  useEffect(() => {
    load();
  }, [load]);

  const filteredPools = pools.filter((p) => {
    const liq = Number(p.reserveUsd) || 0;
    if (filter === 'graduating') return liq >= 15_000 && liq <= 120_000;
    if (filter === 'safe') return liq >= 25_000 && Number(p.volume24h) >= 5_000;
    return true;
  }).slice(0, 12);

  return (
    <section className="launch-explorer" data-testid="launch-explorer">
      <div className="launch-section-head" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
        <div>
          <h2 className="launch-h2" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <IconRocket width={18} height={18} aria-hidden />
            {t('launch.explorer.title', { defaultValue: 'Live Launch & Bonding Curve Board' })}
          </h2>
          <p className="launch-hint" style={{ margin: '4px 0 0' }}>
            {t('launch.explorer.subtitle', { defaultValue: 'Discover newly launched on-chain pools, graduation progress, and 1-click non-custodial Swap.' })}
          </p>
        </div>

        <button type="button" className="btn btn-ghost btn-sm" onClick={load} disabled={loading}>
          <IconRefresh width={13} height={13} aria-hidden />
          {' '}{t('common.refresh', { defaultValue: 'Refresh' })}
        </button>
      </div>

      {/* Network & Filter Pills */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
        {EXPLORER_NETWORKS.map((net) => (
          <button
            key={net.id}
            type="button"
            className={`launch-pct${network.id === net.id ? ' active' : ''}`}
            onClick={() => setNetwork(net)}
          >
            {net.label}
          </button>
        ))}
        <span style={{ flex: 1 }} />
        {[
          ['all', t('launch.explorer.filterAll', { defaultValue: 'All New' })],
          ['graduating', t('launch.explorer.filterGraduating', { defaultValue: 'Graduating ($15K–$120K)' })],
          ['safe', t('launch.explorer.filterDeep', { defaultValue: 'Verified Depth ($25K+)' })]
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`launch-pct${filter === id ? ' active' : ''}`}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Verified FBT Community Launches on this chain */}
      {fbtRecords.length > 0 && (
        <div className="launch-review-card" style={{ marginBottom: 14 }}>
          <p className="launch-result-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <IconShield width={14} height={14} aria-hidden />
            {t('launch.explorer.fbtVerified', { defaultValue: 'FBT Launchpad Verified Deployments' })}
          </p>
          <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
            {fbtRecords.slice(0, 4).map((rec) => (
              <div key={rec.launchId || rec.tokenAddress} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <div>
                  <strong>{rec.tokenName || rec.symbol}</strong>{' '}
                  <span className="mono faint">({rec.symbol})</span>
                  {rec.tokenAddress && <span className="mono faint"> · {shortAddress(rec.tokenAddress, 4)}</span>}
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => navigate(quickBuyHref(network.id, network.chainId, rec.tokenAddress))}
                >
                  {t('launch.explorer.tradeNow', { defaultValue: 'Quick Buy' })}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Live On-Chain DEX / Curve Feed */}
      {loading && filteredPools.length === 0 ? (
        <div className="launch-review-card" style={{ textAlign: 'center', padding: 24 }}>
          <span className="spinner spinner-sm" />{' '}
          <span className="faint">{t('common.loading', { defaultValue: 'Loading live pools…' })}</span>
        </div>
      ) : filteredPools.length === 0 ? (
        <div className="launch-review-card" style={{ textAlign: 'center', padding: 20 }}>
          <p className="launch-hint" style={{ margin: 0 }}>
            {t('launch.explorer.empty', { defaultValue: 'No live pools matched this filter right now.' })}
          </p>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
          {filteredPools.map((pool) => {
            const baseSymbol = String(pool.name || '').split('/')[0]?.trim() || 'TOKEN';
            const progress = graduationProgress(pool.reserveUsd);
            const chg = Number(pool.change24h) || 0;
            const buyTarget = pool.baseTokenAddress || null;
            return (
              <article key={pool.address || pool.name} className="launch-review-card" style={{ display: 'flex', flexDirection: 'column', gap: 8, margin: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div>
                    <strong style={{ fontSize: 14 }}>{pool.name}</strong>
                    <div className="faint" style={{ fontSize: 11.5 }}>{pool.dex || network.label}</div>
                  </div>
                  <span className={`mono ${chg >= 0 ? 'up' : 'down'}`} style={{ fontSize: 12.5, fontWeight: 600 }}>
                    {chg >= 0 ? '+' : ''}{fmtPct(chg)}
                  </span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }} className="mono">
                  <span className="faint">{t('common.price', { defaultValue: 'Price' })}</span>
                  <span>{pool.priceUsd > 0 ? `$${fmtPrice(pool.priceUsd)}` : '—'}</span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }} className="mono">
                  <span className="faint">{t('launch.liq.tvl', { defaultValue: 'Liquidity' })}: {fmtCompact(pool.reserveUsd || 0)}</span>
                  <span className="faint">24h: {fmtCompact(pool.volume24h || 0)}</span>
                </div>

                {/* Bonding Curve / Liquidity Graduation Progress */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 3 }}>
                    <span className="faint">{t('launch.explorer.curveProgress', { defaultValue: 'Depth Curve' })}</span>
                    <span className="mono">{progress}%</span>
                  </div>
                  <div style={{ height: 5, borderRadius: 999, background: 'var(--bg-raised)', overflow: 'hidden' }}>
                    <div style={{ width: `${progress}%`, height: '100%', background: progress >= 100 ? 'var(--up)' : 'var(--rgb-1)' }} />
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8, marginTop: 'auto', paddingTop: 4 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    style={{ flex: 1 }}
                    onClick={() => navigate(buyTarget ? quickBuyHref(network.id, network.chainId, buyTarget) : `/swap?q=${encodeURIComponent(baseSymbol)}`)}
                  >
                    ⚡ {t('launch.explorer.quickBuy', { defaultValue: 'Quick Swap' })}
                  </button>
                  {pool.address && (
                    <a
                      className="btn btn-ghost btn-sm mono"
                      href={`https://dexscreener.com/${network.id === 'eth' ? 'ethereum' : network.id}/${pool.address}`}
                      target="_blank"
                      rel="noreferrer"
                      aria-label="Pool chart"
                    >
                      <IconExternal width={12} height={12} aria-hidden />
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
