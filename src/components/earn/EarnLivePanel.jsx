import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { riseIn } from '../PageTransition';
import { IconChevronRight, IconRefresh, IconShield, IconTrend } from '../Icons';
import { useTelegram } from '../../context/TelegramContext';
import { useFarmYields } from '../../hooks/useFarmYields';
import { fmtCompact, fmtPct } from '../../lib/format';
import {
  ageLabel,
  bestRate,
  earnRows,
  freshnessOf,
  projectFor,
  trustExplain
} from '../../lib/earn/opportunities.js';
import '../../styles/earn-live.css';

/**
 * EARN — LIVE OPPORTUNITY BOARD + YIELD PROJECTOR
 * ============================================================================
 * ─── THE QUESTION THIS ANSWERS ──────────────────────────────────────────────
 * «الان کجا بگذارم؟» The Earn screen could already say WHAT our products are.
 * It could not say what they pay today, which of them is the better risk, or
 * what a specific amount would actually earn — and those are the three things
 * somebody about to deposit money wants answered before they tap anything.
 *
 * ─── WHY THE DATA IS NOT FETCHED HERE ───────────────────────────────────────
 * `useFarmYields()` is the one client that reads `/api/yields`. It already
 * hydrates a last-good snapshot from localStorage, refreshes on return to the
 * app, aborts stale requests, and — the part that matters on a money screen —
 * marks a cached answer `STALE` instead of presenting it as current. A second
 * fetch path written for this screen would be a second set of those rules, and
 * the second set is always the one that ends up wrong.
 *
 * ─── WHY "TRUST FIRST" IS THE DEFAULT AND NOT A HIDDEN SETTING ──────────────
 * Sorting a yield list by APY is sorting by scam: the most dangerous row wins.
 * So the default order is the audited `farmScore` (base yield, liquidity, real
 * revenue share, 30-day stability) and the screen says so, in a control the
 * user can flip. "Rate first" is available because an adult is allowed to want
 * the highest number — it is just not what the app chooses for them.
 *
 * ─── WHAT IT DOES NOT CLAIM ─────────────────────────────────────────────────
 * No row carries a rate typed into this file. Every number on the board comes
 * from the payload, every unknown renders as "—" rather than 0, the projection
 * is labelled as an illustration, and a stale feed says so on every row
 * instead of in a banner somebody can scroll past.
 */
export default function EarnLivePanel() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { haptic } = useTelegram();
  const { data, error, loading, refreshing, refresh } = useFarmYields();

  const [sort, setSort] = useState('trust');
  const [selectedId, setSelectedId] = useState(null);
  const [amount, setAmount] = useState('1000');
  const [days, setDays] = useState(30);

  const freshness = useMemo(() => freshnessOf(data), [data]);
  const rows = useMemo(() => earnRows(data, { sort }), [data, sort]);
  const age = useMemo(() => ageLabel(freshness.ageMs), [freshness.ageMs]);

  const selected = useMemo(
    () => rows.find((row) => row.id === selectedId) ?? rows[0] ?? null,
    [rows, selectedId]
  );
  const best = useMemo(() => bestRate(rows), [rows]);
  const explain = useMemo(() => (selected ? trustExplain(selected.pool ?? selected) : null), [selected]);
  const projection = useMemo(
    () => (selected ? projectFor(selected, { amount, days }) : null),
    [selected, amount, days]
  );

  const pick = (row) => {
    haptic?.('select');
    setSelectedId(row.id);
  };

  const open = (row) => {
    haptic?.('light');
    navigate(row.route);
  };

  const whenLabel = (() => {
    if (freshness.state === 'unavailable' || !age) return null;
    if (age.unit === 'now') return t('earn.live.updatedNow');
    return t(`earn.live.age.${age.unit}`, { n: age.value });
  })();

  return (
    <section className="earn-live" aria-labelledby="earn-live-title">
      <header className="earn-live-head">
        <div className="earn-live-head-text">
          <h2 id="earn-live-title" className="earn-live-title">
            <IconTrend width={18} height={18} aria-hidden="true" />
            {t('earn.live.title')}
          </h2>
          <p className="faint earn-live-sub">{t('earn.live.subtitle')}</p>
        </div>
        <button
          type="button"
          className="earn-live-refresh"
          onClick={() => { haptic?.('light'); refresh(); }}
          aria-label={t('earn.live.refresh')}
          title={t('earn.live.refresh')}
        >
          <IconRefresh width={16} height={16} className={refreshing ? 'earn-live-spin' : undefined} />
        </button>
      </header>

      {/* ─── FRESHNESS, AS A SENTENCE, ABOVE THE NUMBERS ─────────────────── */}
      <div className={`earn-live-status is-${freshness.state}`} role="status">
        <span className="earn-live-dot" aria-hidden="true" />
        <span>
          {freshness.state === 'unavailable'
            ? t('earn.live.unavailable')
            : freshness.state === 'stale'
              ? `${t('earn.live.stale')}${whenLabel ? ` · ${whenLabel}` : ''}`
              : whenLabel ?? t('earn.live.unavailable')}
        </span>
      </div>

      {rows.length > 0 && (
        <>
          <div className="earn-live-sort" role="group" aria-label={t('earn.live.sortLabel')}>
            {['trust', 'rate'].map((key) => (
              <button
                key={key}
                type="button"
                className={`earn-live-sort-btn${sort === key ? ' active' : ''}`}
                aria-pressed={sort === key}
                onClick={() => { haptic?.('select'); setSort(key); }}
              >
                {t(`earn.live.sort.${key}`)}
              </button>
            ))}
          </div>

          <ul className="earn-live-list" data-testid="earn-live-list">
            {rows.map((row) => {
              const isSelected = selected?.id === row.id;
              return (
                <motion.li key={row.id} variants={riseIn} initial="hidden" animate="show">
                  <button
                    type="button"
                    className={`earn-live-row${isSelected ? ' is-selected' : ''}`}
                    onClick={() => pick(row)}
                    aria-pressed={isSelected}
                  >
                    <span className="earn-live-glyph" aria-hidden="true">
                      {row.symbol.slice(0, 2)}
                    </span>

                    <span className="earn-live-main">
                      <span className="earn-live-sym">{row.symbol}</span>
                      <span className="earn-live-meta">
                        {[row.chain, row.project].filter(Boolean).join(' · ') || '—'}
                      </span>
                      <span className="earn-live-tags">
                        {row.risk && (
                          <span className={`earn-live-tag risk-${row.risk}`}>{t(`invest.risk.${row.risk}`)}</span>
                        )}
                        {row.trend?.direction === 'above' && (
                          <span className="earn-live-tag warn">{t('earn.live.spike')}</span>
                        )}
                        {row.stale && <span className="earn-live-tag muted">{t('earn.live.stale')}</span>}
                      </span>
                    </span>

                    <span className="earn-live-numbers">
                      <span className="earn-live-apy">
                        {fmtPct(row.apy, 2)}
                        <small>{t('earn.live.apy')}</small>
                      </span>
                      <span className="earn-live-tvl">
                        {fmtCompact(row.tvlUsd)} <small>{t('earn.live.tvl')}</small>
                      </span>
                    </span>
                  </button>

                  {/*
                    THE SPLIT THAT NOBODY SHOWS.
                    `apyBase` is money borrowers and traders actually paid;
                    `apyReward` is tokens minted for the programme. A 24% rate
                    that is 22% emissions is a countdown with an end date, and
                    a row that hides the split is asking to be read as income.
                    Unknown split renders as "—" and never as "100% real".
                  */}
                  <div className="earn-live-split">
                    <span className="earn-live-split-bar" aria-hidden="true">
                      <span
                        className="earn-live-split-fill"
                        style={{ width: `${Math.round((row.realShare ?? 0) * 100)}%` }}
                      />
                    </span>
                    <span className="earn-live-split-label">
                      {row.realShare == null
                        ? t('earn.live.splitUnknown')
                        : t('earn.live.split', { real: Math.round(row.realShare * 100) })}
                    </span>
                    <button
                      type="button"
                      className="earn-live-open"
                      onClick={() => open(row)}
                    >
                      {t('earn.live.open')}
                      <IconChevronRight width={14} height={14} aria-hidden="true" />
                    </button>
                  </div>
                </motion.li>
              );
            })}
          </ul>
        </>
      )}

      {loading && !rows.length && (
        <div className="earn-live-skeleton" aria-hidden="true">
          <span /><span /><span />
        </div>
      )}

      {/* The status line above already says "unavailable" when the feed is
          down, so this paragraph only speaks for the feed that DID answer and
          still had nothing worth showing. Printing the same sentence twice was
          the first draft's bug and it read as two separate problems. */}
      {!loading && !rows.length && !error && (
        <p className="faint earn-live-empty">{t('earn.live.empty')}</p>
      )}

      {/* ─── WHY THIS RANK ──────────────────────────────────────────────────
          A score nobody can interrogate is a score nobody should trust. The
          four parts are the same four the ranking uses, shown as thin bars so
          "why is this first?" is answerable without leaving the screen. */}
      {selected && explain && (
        <div className="earn-live-why">
          <div className="earn-live-why-head">
            <IconShield width={15} height={15} aria-hidden="true" />
            <span>{t('earn.live.why')}</span>
            <strong>{explain.score}/100</strong>
          </div>
          <ul className="earn-live-why-parts">
            {explain.parts.map((part) => (
              <li key={part.key}>
                <span className="earn-live-why-label">{t(`earn.live.trust.${part.key}`)}</span>
                <span className="earn-live-why-bar" aria-hidden="true">
                  <span style={{ width: `${Math.round((part.points / part.weight) * 100)}%` }} />
                </span>
                <span className="earn-live-why-value">
                  {part.known ? Math.round(part.points) : t('earn.live.unknown')}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* ─── THE PROJECTOR ──────────────────────────────────────────────────
          "12.4% APY" means nothing to most people; "۱٬۰۰۰ دلار در ۳۰ روز حدود
          ۱۰ دلار" means something immediately. The conditional in the caveat is
          the honest half of the sentence — variable rates do not hold still and
          this is the number people quietly read as guaranteed. */}
      <div className="earn-live-project">
        <div className="earn-live-project-head">
          <span className="earn-live-project-title">{t('earn.project.title')}</span>
          <span className="faint earn-live-project-for">
            {selected ? `${selected.symbol} · ${fmtPct(selected.apy, 2)}` : t('earn.project.pick')}
          </span>
        </div>

        <div className="earn-live-project-controls">
          <label className="earn-live-amount">
            <span>{t('earn.project.amount')}</span>
            <input
              type="number"
              inputMode="decimal"
              min="1"
              step="10"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              aria-label={t('earn.project.amount')}
            />
          </label>
          <div className="earn-live-horizon" role="group" aria-label={t('earn.project.horizon')}>
            {[7, 30, 90].map((d) => (
              <button
                key={d}
                type="button"
                className={days === d ? 'active' : ''}
                aria-pressed={days === d}
                onClick={() => { haptic?.('select'); setDays(d); }}
              >
                {t('earn.project.days', { n: d })}
              </button>
            ))}
          </div>
        </div>

        {projection ? (
          <>
            <div className="earn-live-project-out">
              <div>
                <span className="faint">{t('earn.project.profit')}</span>
                <strong>{fmtCompact(projection.profit)}</strong>
                {projection.realProfit != null && (
                  <span className="earn-live-project-real">
                    {t('earn.project.real', { value: fmtCompact(projection.realProfit) })}
                  </span>
                )}
              </div>
              <div>
                <span className="faint">{t('earn.project.total')}</span>
                <strong>{fmtCompact(projection.total)}</strong>
              </div>
            </div>
            <p className="faint earn-live-caveat">{t('earn.project.caveat')}</p>
          </>
        ) : (
          <p className="faint earn-live-caveat">
            {selected ? t('earn.project.noRate') : t('earn.project.pick')}
          </p>
        )}
      </div>
    </section>
  );
}
