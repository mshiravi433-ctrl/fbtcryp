import { useEffect, useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import PageTransition, { riseIn } from '../components/PageTransition';
import { IconChevronLeft, IconArrowUpRight } from '../components/Icons';
import { SmWalletGlyph } from '../components/smart-money/SmGlyphs';
import {
  fetchWallet, fmtUsd, shortAddr, timeAgo, CHAIN_OPTIONS
} from '../lib/smartMoneyClient';
import SmWhen from '../components/smart-money/SmWhen';
import { isTracked, trackWallet, untrackWallet } from '../lib/smartMoneyWatch';
import { snapshotWallet } from '../lib/walletTracking';
import { explorerTx } from '../lib/chains';
import { useTelegram } from '../context/TelegramContext';
import { openUrl } from '../lib/browser';
import CopyTradeButton from '../components/smart-money/CopyTradeButton';
import '../styles/smart-money.css';
import '../styles/smart-money-intelligence.css';

function ScoreRing({ value, color = '#7c7dff', label }) {
  const v = value ?? 0;
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <div className="sm-score">
      <div className="ring">
        <svg width="64" height="64">
          <circle cx="32" cy="32" r={r} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="6" />
          <circle
            cx="32" cy="32" r={r} fill="none" stroke={color} strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c - (c * v) / 100}
          />
        </svg>
        <div className="n">{value == null ? '—' : value}</div>
      </div>
      <div className="lab">{label}</div>
    </div>
  );
}

const RISK_COLORS = { LOW: '#818cf8', MEDIUM: '#fbbf24', HIGH: '#fb7185' };

export default function SmartMoneyWallet({ embedded = false, onBack, chainProp, addressProp }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { haptic } = useTelegram();
  const params = useParams();
  const chain = chainProp || params.chain;
  const address = chain === 'solana' ? (addressProp || params.address || '')
    : (addressProp || params.address || '').toLowerCase();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [tracked, setTracked] = useState(isTracked(chain, address));
  const [chainId, setChainId] = useState(chain);

  const load = useCallback(async (c) => {
    setLoading(true);
    setError(null);
    try {
      const d = await fetchWallet(c === 'solana' ? 'solana' : Number(c) || 1, address);
      setData(d);
    } catch (e) {
      /*
       * The client surfaces `HTTP 502 {"error":"WALLET_INTEL_UNAVAILABLE",...}`.
       * Dumping that raw line on a Persian screen is neither readable nor
       * useful, so the status code is kept and the payload detail dropped
       * unless it says something a human could act on.
       */
      const msg = String(e?.message || '');
      const status = msg.match(/^HTTP\s(\d+)/)?.[1] || null;
      const detail = msg.match(/"detail"\s*:\s*"([^"]{3,120})"/)?.[1] || null;
      const err = new Error(detail || (status ? `HTTP ${status}` : msg) || 'SMART_MONEY_FAILED');
      err.status = e?.status ?? (status ? Number(status) : undefined);
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [address]);

  useEffect(() => { if (address) load(chainId); }, [address, chainId, load]);
  useEffect(() => { setTracked(isTracked(chainId, address)); }, [chainId, address]);

  const goBack = () => (onBack ? onBack() : navigate(-1));
  const chainMeta = CHAIN_OPTIONS.find((c) => String(c.id) === String(chainId));

  const toggleTrack = () => {
    haptic?.('light');
    if (tracked) { untrackWallet(chainId, address); setTracked(false); }
    else {
      trackWallet({
        chain: chainId,
        address,
        label: shortAddr(address, chainId === 'solana' ? 'solana' : 'evm'),
        /*
         * The figures ON SCREEN at the moment of tracking. Without them the
         * watchlist can only ever say «not comparable» — which is at least
         * honest, but useless: the whole question a watchlist answers is «what
         * changed since I started watching?», and that needs a starting point.
         * Null when this page has not loaded yet, and then the digest says so.
         */
        baseline: data ? snapshotWallet(data) : null
      });
      setTracked(true);
    }
  };

  const pnl = data?.pnl;
  const risk = data?.risk;
  /*
   * A score nobody measured must not render as a zero. The server reports
   * `coverage` precisely so this page can tell "low" from "unknown".
   */
  const shownScore = (s) => (s && s.coverage > 0 ? s.score : null);
  const src = data?.sources || {};
  const deadSources = Object.entries(src).filter(([, v]) => v !== 'live').map(([k]) => k);
  const historyLive = !Object.keys(src).length || src.history === 'live';
  const holdingsList = data?.holdings || [];
  const holdingsPriced = holdingsList.some((h) => h.valueUsd != null);
  const unverifiedTokens = holdingsList.filter((h) => h.symbol === '???').length;
  // Phase 3 rows arrive oldest-first from the server, like verified swaps.
  // The wallet page shows the latest observations first, but keeps them in a
  // separate, visibly non-voting section below rather than blending sides or
  // values into verified P&L/activity.
  const observedSwaps = [...(data?.observedSwaps || [])].reverse().slice(0, 20);
  const observedEvidence = data?.swapEvidence?.observedOnly || null;
  const nativeSample = data?.smartMoney?.sample || {};
  const solanaShadow = observedEvidence?.shadowLedger || null;
  const solanaFifo = observedEvidence?.shadowFifo || data?.swapEvidence?.verified?.balanceReconciliation || null;
  const solanaReplay = observedEvidence?.replayCorpus || data?.swapEvidence?.verified?.replayCorpus || null;
  const solanaPromotion = observedEvidence?.promotion || data?.swapEvidence?.verified?.promotion || null;
  const fmtAmount = (value) => {
    const n = Number(value);
    return Number.isFinite(n)
      ? new Intl.NumberFormat(i18n.language || undefined, { maximumSignificantDigits: 6 }).format(n)
      : '—';
  };
  const observedProofUrl = (hashValue) => {
    if (!hashValue) return null;
    if (data?.chainKind === 'solana' || data?.chain === 'solana') return `https://solscan.io/tx/${encodeURIComponent(hashValue)}`;
    try { return explorerTx(Number(data?.chain), hashValue); } catch { return null; }
  };

  return (
    <PageTransition>
      <div className="sm-page" style={embedded ? { padding: 0 } : undefined}>
        {/* The wallet header is the same language as the desk: a glyph tile,
            the address in mono, the chain as an eyebrow, and the network
            switch as a themed control instead of an inline-styled native box
            (which turned into a white-on-white rectangle in the light theme). */}
        <motion.header className="smx-wallethead" variants={riseIn} initial="hidden" animate="show">
          <button type="button" className="smx-pagehead-back" onClick={goBack} aria-label={t('common.back')}>
            <IconChevronLeft width={17} height={17} />
          </button>
          <span className="smx-wallethead-ico" aria-hidden="true"><SmWalletGlyph width={17} height={17} /></span>
          <div className="smx-wallethead-text">
            <span className="smx-pagehead-kicker">{chainMeta?.name || chainId}</span>
            <b className="mono">{shortAddr(address, chainId === 'solana' ? 'solana' : 'evm')}</b>
          </div>
          {chainId !== 'solana' && (
            <select
              className="smx-wallethead-chain"
              value={chainId}
              onChange={(e) => setChainId(e.target.value)}
              aria-label={t('sm.engine.chain')}
            >
              {CHAIN_OPTIONS.filter((c) => c.id !== 'solana').map((c) => (
                <option key={c.id} value={c.id}>{c.short}</option>
              ))}
            </select>
          )}
        </motion.header>

        {loading && (
          <div className="sm-section">
            {[...Array(6)].map((_, i) => <div key={i} className="sm-skel" style={{ width: `${80 - i * 8}%` }} />)}
          </div>
        )}

        {error && !loading && (
          <div className="sm-section sm-empty">
            {t('sm.errorWallet')}
            <br />
            <span className="faint">
              {/* 502 here means an upstream indexer was down, not that the
                  address is wrong — say so, it is the difference between
                  "try again in a second" and "this wallet is broken". */}
              {error.status === 429 ? t('sm.rateLimited')
                : error.status >= 500 || error.status == null ? t('sm.dataSourceOffline')
                : t('sm.errorWalletDetail')}
              {error.message ? ` (${error.message})` : ''}
            </span>
            <div style={{ marginTop: 12 }}><button className="sm-btn" onClick={() => load(chainId)}>{t('sm.retry')}</button></div>
          </div>
        )}

        {data && !loading && (
          <>
            {data.dataStatus !== 'live' && (
              <div className="sm-section sm-empty" style={{ padding: '12px 14px', textAlign: 'start' }}>
                {deadSources.length === Object.keys(src).length && Object.keys(src).length > 0
                  ? t('sm.dataSourceOffline')
                  : t('sm.noHistory')}
                {deadSources.length > 0 && (
                  <div className="faint" style={{ fontSize: 11, marginTop: 6 }}>
                    {t('sm.offlineSources', { list: deadSources.join(' · ') })}
                  </div>
                )}
                {/*
                  * Retry has to be reachable from the empty state too: the old
                  * page only offered it on a thrown error, so a wallet that
                  * answered 200-with-nothing looked permanent.
                  */}
                <div style={{ marginTop: 10 }}>
                  <button className="sm-btn" onClick={() => load(chainId)}>{t('sm.retry')}</button>
                </div>
              </div>
            )}

            <motion.div className="smx-wallet-body" variants={riseIn} initial="hidden" animate="show">
              <section className="sm-section smi-wallet-identity" aria-label={t('sm.engine.walletVerdict')}>
                <span className="smi-eyebrow">{t('sm.engine.verifiedBoard')}</span>
                <h3>{data.smartMoney?.qualified ? t('sm.engine.walletQualified') : t('sm.engine.walletUnqualified')}</h3>
                <p>{data.smartMoney?.qualified
                  ? t('sm.engine.walletQualifiedNote', { n: data.smartMoney.sample?.closedTrades ?? pnl?.closedTrades ?? 0 })
                  : t('sm.engine.walletUnqualifiedNote')}</p>
                {data.smartMoney?.coverage > 0 && <div className="smi-wallet-factors">
                  <span>{t('sm.engine.score')}: <b>{data.smartMoney.score ?? '—'}/100</b></span>
                  <span>{t('sm.engine.coverageShort')}: <b>{Math.round(data.smartMoney.coverage * 100)}%</b></span>
                  <span>{t('sm.engine.closes')}: <b>{data.smartMoney.sample?.closedTrades ?? pnl?.closedTrades ?? '—'}</b></span>
                </div>}
                {nativeSample.nativeQuoteCandidates > 0 && (
                  <div className="smi-wallet-factors">
                    <span className={nativeSample.nativeQuotePromoted ? 'smi-native-promoted' : 'smi-native-blocked'}>
                      {nativeSample.nativeQuotePromoted
                        ? t('sm.phase4.nativeIncluded', { n: nativeSample.nativeQuoteSwaps ?? 0 })
                        : t('sm.phase4.nativeBlocked', {
                          n: nativeSample.nativeQuoteCandidates,
                          unpriced: nativeSample.nativeQuoteUnpricedCandidates ?? 0
                        })}
                    </span>
                  </div>
                )}
                {data.identity && <div className="smi-wallet-label">
                  <span>{t('sm.engine.sourcedIdentity')}: <b>{data.identity.label} · {data.identity.kind}</b></span>
                  {data.identity.sourceUrl && <button type="button" onClick={() => openUrl(data.identity.sourceUrl)}>{t('sm.engine.source')} <IconArrowUpRight width={11} height={11} aria-hidden="true" /></button>}
                  <small>{t('sm.engine.identityNotScore')}</small>
                </div>}
              </section>
              {(data.chainKind === 'solana' || data.chain === 'solana') && solanaPromotion && (
                <section className={`sm-section smi-solana-promotion ${solanaPromotion.promoted ? 'is-promoted' : 'is-blocked'}`}
                  data-testid="sm-solana-promotion" aria-live="polite">
                  <div className="smi-observed-head">
                    <h3>{t('sm.phase5.promotionTitle')}</h3>
                    <span className="smi-observed-badge">
                      {solanaPromotion.promoted
                        ? t('sm.phase5.promotionEnabled')
                        : solanaPromotion.evidenceEligible
                          ? t('sm.phase5.promotionSwitchOff')
                          : t('sm.phase5.promotionBlocked', { n: solanaPromotion.blockers?.length ?? 0 })}
                    </span>
                  </div>
                  <p className="smi-observed-note">{t('sm.phase5.promotionBasis')}</p>
                  {solanaReplay && <small className="smi-promotion-coverage">
                    {t('sm.phase5.replayCoverage', {
                      passed: solanaReplay.passedFixtures ?? 0,
                      fixtures: solanaReplay.fixtureCount ?? 0,
                      checked: solanaReplay.corroboratedPrograms ?? 0,
                      balance: solanaReplay.balanceReplayPrograms ?? 0,
                      total: solanaReplay.supportedPrograms ?? 0
                    })}
                  </small>}
                </section>
              )}
              {data.tags?.length > 0 && (
                <div className="sm-tags">
                  {data.tags.map((tag) => (
                    <span key={tag} className={`sm-tag ${tag.includes('INSIDER') ? 'warn' : ''}`}>
                      {tag.replace(/_/g, ' ')}
                    </span>
                  ))}
                </div>
              )}

              <div className="sm-scores">
                <ScoreRing value={shownScore(data.smartMoney)} color="#7c7dff" label={t('sm.smartScore')} />
                <ScoreRing value={shownScore(data.reputation)} color="#00e5ff" label={t('sm.reputation')} />
                <ScoreRing
                  value={shownScore(risk)}
                  color={risk?.coverage > 0 ? (RISK_COLORS[risk?.band] || '#888') : '#888'}
                  label={t('sm.risk')}
                />
              </div>
              {risk?.band && risk?.coverage > 0 && (
                <div className="faint" style={{ fontSize: 11, textAlign: 'center', marginTop: -8, marginBottom: 10 }}>
                  <b className={`sm-risk-${risk.band}`}>{t(`sm.riskBand.${risk.band}`)}</b>
                  {' · '}{t('sm.coverage', { n: Math.round((risk.coverage || 0) * 100) })}
                </div>
              )}
              {/*
                * The evidence line: what this page could actually observe.
                * Age and transaction count come from the wallet route; an
                * unknown count says so instead of showing 0, which would read
                * as "this wallet has never transacted".
               */}
              <div className="faint" style={{ fontSize: 11, textAlign: 'center', marginTop: risk?.coverage > 0 ? -4 : 2, marginBottom: 10 }}>
                {t('sm.evidenceLine', {
                  txs: data.txCount != null ? data.txCount : t('sm.unknown'),
                  age: data.ageMs != null ? timeAgo(Date.now() - data.ageMs, i18n.language) : t('sm.unknown')
                })}
              </div>

              {/* Key stats */}
              <div className="sm-metrics">
                <div className="sm-metric">
                  <div className="lab">{t('sm.portfolio')}</div>
                  <div className="val">
                    {holdingsPriced ? fmtUsd(data.portfolioUsd) : t('sm.unknown')}
                  </div>
                </div>
                <div className="sm-metric">
                  <div className="lab">{t('sm.totalPnl')}</div>
                  <div className={`val ${pnl?.totalUsd > 0 ? 'sm-up' : pnl?.totalUsd < 0 ? 'sm-down' : ''}`}>
                    {pnl?.totalUsd != null ? fmtUsd(pnl.totalUsd) : '—'}
                  </div>
                </div>
                <div className="sm-metric">
                  <div className="lab">{t('sm.winRate')}</div>
                  <div className="val">{pnl?.winRate != null ? `${pnl.winRate}%` : '—'}</div>
                </div>
              </div>

              <div className="sm-section">
                <h3>{t('sm.pnlBreakdown')}</h3>
                <div className="sm-row" style={{ cursor: 'default' }}>
                  <div className="mid"><div className="name">{t('sm.realized')}</div></div>
                  <div className={`right usd ${pnl?.realizedUsd > 0 ? 'sm-up' : 'sm-down'}`}>{fmtUsd(pnl?.realizedUsd)}</div>
                </div>
                <div className="sm-row" style={{ cursor: 'default' }}>
                  <div className="mid"><div className="name">{t('sm.unrealized')}</div></div>
                  <div className={`right usd ${pnl?.unrealizedUsd > 0 ? 'sm-up' : 'sm-down'}`}>{fmtUsd(pnl?.unrealizedUsd)}</div>
                </div>
                {pnl?.closedTrades > 0 && (
                  <div className="sm-row" style={{ cursor: 'default' }}>
                    <div className="mid"><div className="name">{t('sm.closedTrades')}</div><div className="sub">{t('sm.closedTradesSub')}</div></div>
                    <div className="right"><div className="usd">{pnl.closedTrades}</div></div>
                  </div>
                )}
                {pnl?.best && (
                  <div className="sm-row" style={{ cursor: 'default' }}>
                    <div className="mid"><div className="name">{t('sm.bestTrade')}</div><div className="sub">{pnl.best.symbol}</div></div>
                    <div className="right usd sm-up">{fmtUsd(pnl.best.pnlUsd)}</div>
                  </div>
                )}
                {pnl?.worst && (
                  <div className="sm-row" style={{ cursor: 'default' }}>
                    <div className="mid"><div className="name">{t('sm.worstTrade')}</div><div className="sub">{pnl.worst.symbol}</div></div>
                    <div className="right usd sm-down">{fmtUsd(pnl.worst.pnlUsd)}</div>
                  </div>
                )}
                {/*
                  * Three honest states, not one: prices loaded but no round-trip
                  * closed inside the fetched window («partial») is a different
                  * sentence from the history source being dead.
                 */}
                {pnl?.dataStatus === 'partial' && (
                  <div className="sm-empty" style={{ padding: '8px 0' }}>{t('sm.pnlPartial')}</div>
                )}
                {pnl?.dataStatus === 'unavailable' && (
                  <div className="sm-empty" style={{ padding: '8px 0' }}>
                    {pnl.reason === 'NO_HISTORY' ? t('sm.pnlNoHistory') : t('sm.pnlUnavailable')}
                  </div>
                )}
              </div>

              {/* Risk reasons */}
              {risk?.reasons && (risk.reasons.plus.length > 0 || risk.reasons.minus.length > 0) && (
                <div className="sm-section">
                  <h3>{t('sm.whyRisk')}</h3>
                  <ul className="sm-factors">
                    {risk.reasons.plus.map((r, i) => <li key={`p${i}`} className="good">{r}</li>)}
                    {risk.reasons.minus.map((r, i) => <li key={`m${i}`} className="bad">{r}</li>)}
                  </ul>
                </div>
              )}

              {/* Holdings */}
              {data.holdings?.length > 0 && (
                <div className="sm-section">
                  <h3>{t('sm.holdings')}</h3>
                  <div className="sm-holdings">
                    {data.holdings.slice(0, 16).map((h, i) => (
                      <span key={i} className="sm-chip">
                        {h.symbol}
                        {h.valueUsd != null && <span className="faint" style={{ fontSize: 10.5 }}>{fmtUsd(h.valueUsd)}</span>}
                      </span>
                    ))}
                  </div>
                  {unverifiedTokens > 0 && (
                    <div className="faint" style={{ fontSize: 11, marginTop: 8 }}>
                      {t('sm.unverifiedTokens', { n: unverifiedTokens })}
                    </div>
                  )}
                </div>
              )}

              {/* Phase 3 observed swaps. Real paired effects, deliberately
                  separate from verified P&L and consensus until their samples
                  are complete enough to score. */}
              {observedSwaps.length > 0 && (
                <div className="sm-section smi-observed-swaps">
                  <div className="smi-observed-head">
                    <h3>{t('sm.phase3.title')}</h3>
                    <span className="smi-observed-badge">{t('sm.phase3.noVote')}</span>
                  </div>
                  <p className="smi-observed-note">
                    {t(data.chainKind === 'solana' || data.chain === 'solana' ? 'sm.phase3.solanaNote' : 'sm.phase3.nativeNote')}
                  </p>
                  {observedEvidence?.sampledSignatures > 0 && (
                    <div className="smi-observed-sample">
                      {observedEvidence.signatureRowsScanned != null ? (
                        <>
                          <div>
                            {t('sm.phase4.solanaCoverage', {
                              signatures: observedEvidence.signatureRowsScanned,
                              pages: observedEvidence.signaturePages ?? 0,
                              fetched: observedEvidence.decodedTransactions ?? 0,
                              attempted: observedEvidence.requestedTransactions ?? observedEvidence.attemptedTransactions ?? observedEvidence.sampledSignatures,
                              checked: observedEvidence.instructionCorroboratedSwaps ?? solanaShadow?.corroboratedSwaps ?? 0,
                              swaps: observedEvidence.count ?? observedSwaps.length
                            })}
                          </div>
                          <div>
                            {t(observedEvidence.signatureHistoryComplete
                              ? 'sm.phase4.signatureComplete'
                              : 'sm.phase4.signatureIncomplete')}
                            {' · '}
                            {observedEvidence.shadowEligible || solanaShadow?.shadowEligible
                              ? t('sm.phase4.shadowReady')
                              : t('sm.phase4.shadowBlocked', {
                                n: observedEvidence.shadowBlockers?.length ?? solanaShadow?.blockers?.length ?? 0
                              })}
                          </div>
                          {solanaFifo && (
                            <div>
                              {solanaFifo.reconciled
                                ? t('sm.phase5.fifoReconciled', {
                                  matched: solanaFifo.matchedMints ?? 0,
                                  total: solanaFifo.checkedMints ?? 0,
                                  closed: solanaFifo.closedTrades ?? 0
                                })
                                : t('sm.phase5.fifoBlocked', {
                                  n: solanaFifo.blockers?.length ?? observedEvidence.shadowFifoBlockers?.length ?? 0,
                                  unmatched: solanaFifo.unmatchedExits ?? 0
                                })}
                            </div>
                          )}
                          {solanaReplay && (
                            <div>
                              {t('sm.phase5.replayCoverage', {
                                passed: solanaReplay.passedFixtures ?? 0,
                                fixtures: solanaReplay.fixtureCount ?? 0,
                                checked: solanaReplay.corroboratedPrograms ?? 0,
                                balance: solanaReplay.balanceReplayPrograms ?? 0,
                                total: solanaReplay.supportedPrograms ?? 0
                              })}
                            </div>
                          )}
                          {solanaPromotion && (
                            <div>
                              {solanaPromotion.promoted
                                ? t('sm.phase5.promotionEnabled')
                                : solanaPromotion.evidenceEligible
                                  ? t('sm.phase5.promotionSwitchOff')
                                  : t('sm.phase5.promotionBlocked', {
                                    n: solanaPromotion.blockers?.length ?? 0
                                  })}
                            </div>
                          )}
                        </>
                      ) : t('sm.phase3.sample', {
                        decoded: observedEvidence.decodedTransactions ?? 0,
                        attempted: observedEvidence.attemptedTransactions ?? observedEvidence.sampledSignatures
                      })}
                    </div>
                  )}
                  <div className="smi-observed-list">
                    {observedSwaps.map((s) => {
                      const proof = observedProofUrl(s.hash);
                      const tokenLabel = s.symbol && s.symbol !== '???'
                        ? s.symbol
                        : shortAddr(s.token, data.chainKind === 'solana' || data.chain === 'solana' ? 'solana' : 'evm');
                      return (
                        <div key={s.id || `${s.hash}:${s.token}`} className="smi-observed-row">
                          <span className={`smi-side ${s.side === 'BUY' ? 'up' : 'down'}`}>
                            {s.side === 'BUY' ? t('sm.buying') : t('sm.selling')}
                          </span>
                          <div className="smi-observed-main">
                            <strong>{tokenLabel} <b>{fmtAmount(s.amount)}</b></strong>
                            <small>
                              {t('sm.phase3.quote')}: {fmtAmount(s.quoteAmount)} {s.quoteSymbol || ''}
                              {s.valueUsd != null ? ` · ${fmtUsd(s.valueUsd)}` : ` · ${t('sm.unknown')}`}
                              {s.timestamp ? <SmWhen at={s.timestamp} prefix=" · " /> : ''}
                            </small>
                            <small>
                              {s.dex
                                ? `${t('sm.phase3.dex', { name: s.dex })} · ${t(s.instructionCorroborated
                                  ? 'sm.phase4.instructionChecked'
                                  : 'sm.phase4.balanceOnly')}`
                                : s.quotePriceUsd != null
                                  ? t('sm.phase3.pricedAt', { price: `$${fmtAmount(s.quotePriceUsd)}` })
                                  : t('sm.phase3.unpriced')}
                            </small>
                          </div>
                          {/* The same token, one tap from this receipt to our
                              swap screen — «کپی تراکنش». */}
                          <CopyTradeButton
                            chain={data.chainKind === 'solana' || data.chain === 'solana' ? 'solana' : Number(data.chain)}
                            token={s.token}
                            side={s.side}
                            className="sm-copy--tight"
                          />
                          {proof && (
                            <button type="button" className="smi-observed-proof" onClick={() => openUrl(proof)}>
                              {t('sm.engine.proof')} <IconArrowUpRight width={11} height={11} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Recent activity */}
              <div className="sm-section">
                <h3>{t('sm.recentActivity')}</h3>
                {data.activity?.length === 0 && (
                  <div className="sm-empty">
                    {/*
                      * "No activity" and "we could not read any" are different
                      * sentences; saying the first when the indexer was down is
                      * how this page used to look confidently empty.
                     */}
                    {historyLive ? t('sm.noActivity') : t('sm.activityBlocked')}
                  </div>
                )}
                {data.activity?.slice(0, 20).map((a) => (
                  <div key={a.id} className="sm-row" onClick={() => a.hash && navigate(`/smart-money`)}>
                    <div className="mid">
                      <div className="name">{a.label}</div>
                      <div className="sub mono">{a.counterpartyLabel || shortAddr(a.counterparty)}</div>
                    </div>
                    <div className="right">
                      <div className={`usd ${a.type?.includes('SELL') || a.type?.includes('DEPOSIT') ? 'sm-down' : a.type?.includes('BUY') || a.type?.includes('WITHDRAWAL') ? 'sm-up' : ''}`}>
                        {fmtUsd(a.valueUsd)}
                      </div>
                      <SmWhen at={a.timestamp} className="sub faint" />
                    </div>
                  </div>
                ))}
              </div>

              <button className={`sm-btn ${tracked ? 'ghost' : ''}`} onClick={toggleTrack} style={{ marginBottom: 14 }}>
                {tracked ? `✓ ${t('sm.tracking')}` : `+ ${t('sm.trackWallet')}`}
              </button>

              <div className="sm-disclaimer">{t('sm.disclaimer')}</div>
            </motion.div>
          </>
        )}
      </div>
    </PageTransition>
  );
}
