import { useTranslation } from 'react-i18next';
import { fmtUsd } from '../lib/format';
import { describePnlDisclosure, realizedFigure } from '../lib/wallet-engine/pnlDisclosure';

/**
 * P&L CARD — unrealized and realized, kept separate.
 * ---------------------------------------------------------------------------
 * Source: buildIntelligence() over the local lot ledger + live holdings.
 *
 * ─── NO FAKE ZEROS ──────────────────────────────────────────────────────────
 * `intel.unrealised` sums `pnl ?? 0`, which silently counts rows WITHOUT a
 * cost basis as zero — exactly the lie this app must not tell. This card
 * recomputes over rows that actually have a cost basis, and shows `—` +
 * `partial` when some rows are missing theirs. Realized P&L is `—` until the
 * ledger actually contains a recorded fill.
 *
 * ─── PHASE 3: THE CAVEATS NOW REACH THE SCREEN ──────────────────────────────
 * The engine learned to report `oversold[]`, unpriced sales and `incomplete`,
 * and this card ignored all of it — it printed `realised` whenever `lotCount`
 * was non-zero, so a sale with no recorded price rendered as `+$0` and an
 * oversell rendered as a profit. The disclosure module turns those fields into
 * sentences; this card renders them and refuses the figure when it cannot be
 * backed. A note that says "unknown" must never sit next to a number that
 * looks known.
 */
export default function WalletPnl({ intel = null, pnl = null }) {
  const { t } = useTranslation();

  const unreal = (intel?.rows || [])
    .filter((r) => r.pnl != null)
    .reduce((s, r) => s + r.pnl, 0);
  const withCost = (intel?.rows || []).filter((r) => r.cost != null).length;
  const totalRows = (intel?.rows || []).length;
  const hasAnyCost = withCost > 0;
  const realised = intel?.realised ?? null;
  const hasLots = (intel?.lotCount || 0) > 0;
  const partial = totalRows > withCost;
  /* The Phase-3 reading. `intel` is the legacy intelligence path and carries no
     engine flags, so it is passed through the same honest lens: any row without
     a cost basis becomes a named note rather than a silent zero. When a caller
     DOES have the engine result it can pass it as `pnl` and the real flags
     (oversold, unpriced sales) are used verbatim. */
  const disclosure = describePnlDisclosure(pnl ?? {
    positions: (intel?.rows || []).map((r) => ({ unrealizedPnl: r.cost != null ? (r.pnl ?? null) : null })),
    realizedTotal: realised
  });
  const realisedFig = realizedFigure({ realizedTotal: realised, positions: [] });

  const unrealBlock = !hasAnyCost
    ? <span className="faint">— <span style={{ fontSize: 10.5, fontWeight: 600 }}>{t('wallet.notIndexed')}</span></span>
    : (
      <span className={unreal >= 0 ? 'up' : 'down'} style={{ fontWeight: 900 }}>
        {unreal >= 0 ? '+' : ''}{fmtUsd(unreal)}
      </span>
    );
  /*
   * THREE DIFFERENT FACTS, three different renderings. They are not
   * interchangeable and the card used to conflate them:
   *   no lots at all      → "no recorded trades"  (we have no history)
   *   lots but a sale had no price → "unknown"    (we have history we cannot price)
   *   lots and every sale priced    → the number
   * Printing `+$0` for the middle case is the defect Phase 3 opened with,
   * reproduced one layer up.
   */
  const realisedBlock = !hasLots
    ? <span className="faint">— <span style={{ fontSize: 10.5, fontWeight: 600 }}>{t('wallet.noRecordedTrades')}</span></span>
    : !realisedFig.show
      ? (
        <span className="faint">
          — <span style={{ fontSize: 10.5, fontWeight: 600 }}>
            {realisedFig.reason === 'UNPRICED_SALE' ? t('wallet.pnl.unknownSalePrice') : t('wallet.noRecordedTrades')}
          </span>
        </span>
      )
      : (
        <span className={realisedFig.value >= 0 ? 'up' : 'down'} style={{ fontWeight: 900 }}>
          {realisedFig.value >= 0 ? '+' : ''}{fmtUsd(realisedFig.value)}
        </span>
      );

  return (
    <section className="wallet-pie-card" style={{ padding: 14, borderRadius: 18 }}>
      <div className="row-between" style={{ marginBottom: 10 }}>
        <span className="wallet-section-title">{t('wallet.pnl.title')}</span>
        {partial && <span className="wal-note">{t('wallet.partial')}</span>}
      </div>
      <div className="wallet-bento" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <div className="card card-tight" style={{ padding: 12, borderRadius: 12 }}>
          <div className="faint" style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: 0.4 }}>{t('wallet.pnl.unrealized')}</div>
          <div className="mono" style={{ fontSize: 15.5, marginTop: 5 }}>{unrealBlock}</div>
        </div>
        <div className="card card-tight" style={{ padding: 12, borderRadius: 12 }}>
          <div className="faint" style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: 0.4 }}>{t('wallet.pnl.realized')}</div>
          <div className="mono" style={{ fontSize: 15.5, marginTop: 5 }}>{realisedBlock}</div>
        </div>
      </div>
      {/*
        The notes come from the disclosure, so an oversell or an unpriced sale
        is stated in words next to the figures it qualifies — and the row is
        styled by SEVERITY, not by count: an INTEGRITY note (the books do not
        balance) must not look like a minor caveat about an unpriced token.
      */}
      {(disclosure?.notes || []).length > 0 && (
        <div
          className="wal-pnl-notes"
          style={{
            marginTop: 10,
            padding: '8px 10px',
            borderRadius: 10,
            background: disclosure.severity === 'INTEGRITY' ? 'rgba(220,60,60,0.10)' : 'rgba(255,180,60,0.10)',
            border: `1px solid ${disclosure.severity === 'INTEGRITY' ? 'rgba(220,60,60,0.35)' : 'rgba(255,180,60,0.30)'}`
          }}
        >
          {disclosure.notes.map((n) => (
            <p
              key={n.code}
              className="muted"
              style={{ fontSize: 11, margin: '0 0 4px', lineHeight: 1.7, color: n.severity === 'INTEGRITY' ? '#e05a5a' : undefined }}
            >
              {n.text}
            </p>
          ))}
        </div>
      )}
      {partial && (
        <p className="muted" style={{ fontSize: 11, margin: '10px 2px 0', lineHeight: 1.7 }}>
          {t('wallet.pnl.partialNote')}
        </p>
      )}
    </section>
  );
}
