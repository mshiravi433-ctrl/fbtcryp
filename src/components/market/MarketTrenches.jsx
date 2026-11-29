import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getDexPools } from '../../lib/api.js';
import { fmtCompact, fmtPct, fmtPrice } from '../../lib/format.js';
import { IconRefresh, IconRocket } from '../Icons.jsx';

const TRENCH_NETWORKS = [
  { id: 'solana', label: 'Solana', chainId: 'solana' },
  { id: 'base', label: 'Base', chainId: 8453 },
  { id: 'bsc', label: 'BNB Chain', chainId: 56 },
  { id: 'eth', label: 'Ethereum', chainId: 1 },
  { id: 'arbitrum', label: 'Arbitrum', chainId: 42161 }
];

function quickSwapUrl(net, addr) {
  if (!addr) return '/swap';
  if (net.id === 'solana' || net.chainId === 'solana') {
    return `/swap?chain=solana&toMint=${encodeURIComponent(addr)}`;
  }
  return `/swap?chain=${encodeURIComponent(String(net.chainId))}&toAddress=${encodeURIComponent(addr)}`;
}

/**
 * MarketTrenches — Live On-Chain New Pairs & Liquidity Trenches Scanner.
 * Mounted lazily inside the «توکن» (`tokens`) tab of `Market.jsx`.
 * Zero `setInterval`, zero `backdrop-filter`, zero CSS `@keyframes`.
 */
export default function MarketTrenches() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [net, setNet] = useState(TRENCH_NETWORKS[0]);
  const [pools, setPools] = useState([]);
  const [loading, setLoading] = useState(false);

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
      className="mx-trenches"
      data-testid="market-trenches"
      style={{
        marginTop: 12,
        marginBottom: 12,
        padding: '12px 14px',
        borderRadius: 'var(--mx-r-section, 18px)',
        border: '1px solid var(--mx-line, var(--line))',
        background: 'var(--mx-panel, var(--card))'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <IconRocket width={16} height={16} aria-hidden="true" />
          <div>
            <strong style={{ fontSize: 13.5 }}>
              {t('market.trenches.title', { defaultValue: 'On-Chain Trenches & New Pairs' })}
            </strong>
            <div className="faint" style={{ fontSize: 11.5 }}>
              {t('market.trenches.subtitle', { defaultValue: 'Live DEX pools across Solana, Base, BNB, Ethereum & Arbitrum with 1-click Swap' })}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            data-testid="market-trenches-launch-link"
            onClick={() => navigate('/launch?tab=discover')}
          >
            {t('market.trenches.launchpad', { defaultValue: 'Launchpad' })}
          </button>
          <button
            type="button"
            className={`btn btn-sm ${open ? 'btn-ghost' : 'btn-primary'}`}
            data-testid="market-trenches-toggle"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            {open
              ? t('common.close', { defaultValue: 'Hide' })
              : t('market.trenches.open', { defaultValue: 'Scan Live Pools' })}
          </button>
        </div>
      </div>

      {open && (
        <div style={{ marginTop: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {TRENCH_NETWORKS.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  className={`btn btn-sm ${net.id === n.id ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => setNet(n)}
                >
                  {n.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={fetchPools}
              disabled={loading}
              aria-label={t('market.refresh')}
            >
              <IconRefresh width={13} height={13} aria-hidden="true" />
            </button>
          </div>

          {loading && !pools.length ? (
            <p className="faint" style={{ fontSize: 12, margin: '8px 0' }}>
              {t('common.loading', { defaultValue: 'Scanning on-chain pools…' })}
            </p>
          ) : pools.length === 0 ? (
            <p className="faint" style={{ fontSize: 12, margin: '8px 0' }}>
              {t('market.trenches.empty', { defaultValue: 'No live pools returned for this network right now.' })}
            </p>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8 }}>
              {pools.map((pool) => {
                const sym = String(pool.name || '').split('/')[0]?.trim() || 'TOKEN';
                const chg = Number(pool.change24h);
                const hasChg = Number.isFinite(chg);
                return (
                  <div
                    key={pool.address || pool.name}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 12,
                      border: '1px solid var(--mx-line, var(--line))',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6
                    }}
                  >
                    <div className="row-between">
                      <strong style={{ fontSize: 12.5 }}>{pool.name || sym}</strong>
                      {hasChg && (
                        <span
                          className="mono"
                          style={{ fontSize: 11.5, color: chg >= 0 ? 'var(--up)' : 'var(--down)', fontWeight: 700 }}
                        >
                          {fmtPct(chg)}
                        </span>
                      )}
                    </div>
                    <div className="row-between faint" style={{ fontSize: 11 }}>
                      <span>{pool.dex || net.label}</span>
                      <span className="mono">{pool.priceUsd ? fmtPrice(Number(pool.priceUsd)) : '—'}</span>
                    </div>
                    <div className="row-between faint" style={{ fontSize: 11 }}>
                      <span>Liq {pool.reserveUsd ? `$${fmtCompact(Number(pool.reserveUsd))}` : '—'}</span>
                      <span>Vol {pool.volume24h ? `$${fmtCompact(Number(pool.volume24h))}` : '—'}</span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      style={{ width: '100%', marginTop: 2 }}
                      onClick={() => navigate(quickSwapUrl(net, pool.baseTokenAddress || pool.tokenAddress || ''))}
                    >
                      {t('market.trenches.quickSwap', { defaultValue: 'Quick Swap' })}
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
