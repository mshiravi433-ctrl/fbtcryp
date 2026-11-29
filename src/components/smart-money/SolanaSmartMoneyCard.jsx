import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {
  readSolanaFlow,
  readSolanaHolders,
  invalidateSolanaSmartMoney
} from '../../lib/solanaSmartMoney';
import { SOLANA_MAJOR_MINTS } from '../../lib/solanaMajors';
import { IconRefresh, IconArrowUpRight, IconClock } from '../Icons';
import '../../styles/solana-smart-money.css';

/**
 * SOLANA SMART MONEY — the half of this tab that costs the deployment nothing.
 *
 * ─── WHY IT EXISTS ──────────────────────────────────────────────────────────
 * The Solana side of this page used to be two things: a server feed that parses
 * a Solana block per refresh (which in production returned
 * `available:false · UPSTREAM_UNAVAILABLE` while still occupying the 4h Fluid
 * Active CPU budget), and a wallet view. The owner's instruction was to fix
 * Solana «بدون گرفتن جایی برای active cpu 4h» — so this card reads its data in
 * the BROWSER, from sources that are keyless and CORS-open:
 *
 *   · DexScreener for 24h buy/sell participation and volume across the majors;
 *   · the PUBLIC Solana RPC pool for the largest holders of ONE token.
 *
 * Nothing on this path reaches `fbtswap.ir`, so nothing on it is billed as a
 * function invocation, and nothing on it competes with the AI seats or the
 * lending screen for active CPU.
 *
 * ─── WHAT IT REFUSES TO SAY ─────────────────────────────────────────────────
 * It never prints "smart money is buying" from buy/sell COUNTS: counts are
 * participation, and the card says participation. It never calls a token
 * account a wallet: the address printed is the token account's OWNER, which is
 * the wallet a user can actually open, and the row links to that wallet's page.
 * It never renders an outage as zero: each half carries its own status, and a
 * refused node prints the refusal (RATE_LIMITED / BLOCKED / TIMEOUT) instead of
 * an empty list.
 */

const FLOW_ROWS = 5;

/** Shorten a base58 address the way the rest of the page does: ends kept. */
const short = (addr) => {
  const s = String(addr || '');
  return s.length <= 10 ? s : `${s.slice(0, 4)}…${s.slice(-4)}`;
};

const compactUsd = (n) => {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '—';
  const v = Number(n);
  const sign = v < 0 ? '-' : '';
  const a = Math.abs(v);
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `${sign}$${(a / 1e3).toFixed(1)}K`;
  return `${sign}$${a.toFixed(0)}`;
};

const compactAmount = (n) => {
  if (!Number.isFinite(Number(n))) return '—';
  const a = Math.abs(Number(n));
  if (a >= 1e9) return `${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${(a / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `${(a / 1e3).toFixed(1)}K`;
  return a < 1 ? a.toFixed(4) : a.toFixed(2);
};

/**
 * Which token gets the holders half.
 *
 * NOT SOL. `getTokenLargestAccounts` on the native mint returns the largest
 * holders of WRAPPED SOL — accounts that hold a receipt, not the people who hold
 * SOL. Printing those as "who holds SOL" would be a chart of a different token,
 * so the native/wrapped mint is skipped and the deepest non-SOL flow decides.
 */
const holderCandidate = (rows = []) => rows.find((row) => row.symbol !== 'SOL' && row.symbol !== 'WSOL') || null;

export default function SolanaSmartMoneyCard({ compact = false }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [flow, setFlow] = useState(null);
  const [holders, setHolders] = useState(null);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);

  const load = useCallback(async ({ force = false } = {}) => {
    if (force) invalidateSolanaSmartMoney();
    setBusy(true);
    const next = await readSolanaFlow({ cache: !force });
    if (!alive.current) return;
    setFlow(next);
    /* Holders are read for ONE mint. Doing it for all seven would be 21 RPC
       calls per view for a card that shows five rows — that is how a "free"
       read stops being free. */
    const target = next?.ok ? holderCandidate(next.rows) : null;
    if (!target) {
      setHolders(null);
      setBusy(false);
      return;
    }
    const board = await readSolanaHolders({ mint: target.mint, cache: !force });
    if (!alive.current) return;
    setHolders(board);
    setBusy(false);
  }, []);

  useEffect(() => {
    alive.current = true;
    load();
    return () => { alive.current = false; };
  }, [load]);

  const rows = useMemo(() => (flow?.ok ? flow.rows.slice(0, FLOW_ROWS) : []), [flow]);
  const measured = flow?.ok === true;

  /* The failure sentence. One per reason, because "we could not reach the DEX
     API" and "the DEX API answered, but no major has pairs" are different facts
     and only one of them is worth pressing refresh for. */
  const flowErrorKey = (() => {
    if (!flow || flow.ok) return null;
    switch (flow.code) {
      case 'RATE_LIMITED': return 'solSmart.error.rateLimited';
      case 'TIMEOUT': return 'solSmart.error.timeout';
      case 'NETWORK': return 'solSmart.error.network';
      case 'NO_PAIRS': return 'solSmart.error.noPairs';
      default: return 'solSmart.error.upstream';
    }
  })();

  return (
    <section className="smm-sol" data-testid="sm-solana-smart-money">
      <header className="smm-sol__head">
        <div>
          <h3 className="smm-sol__title">{t('solSmart.title')}</h3>
          <p className="smm-sol__sub">{t('solSmart.subtitle')}</p>
        </div>
        <button
          type="button"
          className="smm-sol__refresh"
          onClick={() => load({ force: true })}
          disabled={busy}
          aria-label={t('solSmart.refresh')}
          data-testid="sm-solana-smart-money-refresh"
        >
          <IconRefresh size={15} />
        </button>
      </header>

      {/* ── Flow ─────────────────────────────────────────────────────────── */}
      {flowErrorKey ? (
        <p className="smm-sol__empty" data-testid="sm-solana-smart-money-flow-error">
          {t(flowErrorKey)}
        </p>
      ) : measured ? (
        <>
          <p className="smm-sol__line" data-testid="sm-solana-smart-money-summary">
            {t('solSmart.summary', {
              buying: flow.summary.buying,
              measured: flow.summary.measured,
              volume: compactUsd(flow.summary.volumeUsd)
            })}
          </p>
          <ul className="smm-sol__flow" data-testid="sm-solana-smart-money-flow">
            {rows.map((row) => {
              const up = (row.netBuys ?? 0) > 0;
              const flat = (row.netBuys ?? 0) === 0;
              return (
                <li key={row.mint} className="smm-sol__flowrow" data-testid={`sm-solana-flow-${row.symbol}`}>
                  <span className="smm-sol__sym">{row.symbol}</span>
                  <span className={`smm-sol__net ${up ? 'is-up' : flat ? 'is-flat' : 'is-down'}`}>
                    {up ? '+' : ''}{row.netBuys}
                  </span>
                  <span
                    className="smm-sol__bar"
                    role="img"
                    aria-label={t('solSmart.pressure', { pct: row.buyPressurePct })}
                  >
                    <span className="smm-sol__bar-fill" style={{ width: `${row.buyPressurePct ?? 50}%` }} />
                  </span>
                  <span className="smm-sol__vol">{compactUsd(row.volumeUsd)}</span>
                  <span className={`smm-sol__chg ${(row.priceChange24hPct ?? 0) >= 0 ? 'is-up' : 'is-down'}`}>
                    {row.priceChange24hPct === null ? '—' : `${row.priceChange24hPct >= 0 ? '+' : ''}${row.priceChange24hPct.toFixed(1)}%`}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="smm-sol__note">{t('solSmart.participationNote')}</p>
        </>
      ) : (
        <p className="smm-sol__empty">{t('solSmart.loading')}</p>
      )}

      {/* ── Holders ──────────────────────────────────────────────────────── */}
      {!compact && holders && (
        <div className="smm-sol__holders" data-testid="sm-solana-smart-money-holders">
          <h4 className="smm-sol__h4">
            {t('solSmart.holdersTitle', { symbol: holders.symbol })}
          </h4>
          {holders.ok && holders.holders.length ? (
            <>
              <ul className="smm-sol__hlist">
                {holders.holders.map((h) => (
                  <li key={h.owner}>
                    <button
                      type="button"
                      className="smm-sol__hrow"
                      onClick={() => navigate(`/smart-money/wallet/solana/${h.owner}`)}
                      title={h.owner}
                      data-testid={`sm-solana-holder-${short(h.owner)}`}
                    >
                      <span className="smm-sol__owner">{short(h.owner)}</span>
                      <span className="smm-sol__amount">{compactAmount(h.amount)}</span>
                      <span className="smm-sol__share">
                        {h.sharePct === null ? '—' : `${h.sharePct < 0.01 ? '<0.01' : h.sharePct.toFixed(2)}%`}
                      </span>
                      <IconArrowUpRight size={13} />
                    </button>
                  </li>
                ))}
              </ul>
              <p className="smm-sol__note">
                {holders.top10SharePct === null
                  ? t('solSmart.top10Unknown')
                  : t('solSmart.top10', { pct: holders.top10SharePct.toFixed(2) })}
              </p>
            </>
          ) : (
            <p className="smm-sol__empty" data-testid="sm-solana-smart-money-holders-error">
              {holders.code === 'RPC_REFUSED'
                ? t('solSmart.holdersRefused')
                : t('solSmart.holdersEmpty')}
            </p>
          )}
        </div>
      )}

      <footer className="smm-sol__foot">
        <IconClock size={12} />
        <span>{t('solSmart.source')}</span>
      </footer>
    </section>
  );
}

/** Export the majors so a caller can render a legend without importing two files. */
export { SOLANA_MAJOR_MINTS };
