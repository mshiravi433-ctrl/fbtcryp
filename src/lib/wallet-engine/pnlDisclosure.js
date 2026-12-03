/**
 * P&L DISCLOSURE — what the number does NOT include
 * ===========================================================================
 * Phase 3 fixed the arithmetic (`costBasisEngine.js`) and then stopped. The
 * engine can now say `incomplete: true`, name an `oversold[]` sale, and return
 * `realizedTotal: null` when a sale had no price — and NO SCREEN READ ANY OF
 * IT. A correct engine whose caveats are dropped on the way to the UI is still
 * a screen telling the user a confident number, which is the exact defect
 * Phase 3 was opened to close.
 *
 * This module is the missing middle: it takes the engine's output and produces
 * the sentences, counts and severities a surface needs, in one place, so every
 * screen discloses the same facts instead of each one inventing its own.
 *
 * ─── WHY THIS IS NOT A COMPONENT ────────────────────────────────────────────
 * The wallet card, the AI chat and any future surface render differently. What
 * must NOT differ is what they say is missing. So the reading is computed here
 * as plain data (`notes[]` with a stable `code`) and the surface only chooses
 * markup. That also makes it testable without a DOM — see
 * `test/phase3-pnl-disclosure-probe.mjs`.
 *
 * ─── THE RULE ───────────────────────────────────────────────────────────────
 * A caveat is only emitted when the underlying fact is known to be missing.
 * This function never guesses that something is missing, and never stays silent
 * about a missing value it can actually see. `complete: true` is therefore a
 * positive claim — every input was present — not the default.
 */

export const PNL_DISCLOSURE_SCHEMA = 'fbt.pnl-disclosure.v1';

/** Severity ordering, worst last. Used to pick the badge colour. */
export const DISCLOSURE_SEVERITY = Object.freeze({
  NONE: 'NONE',
  PARTIAL: 'PARTIAL',
  INCOMPLETE: 'INCOMPLETE',
  INTEGRITY: 'INTEGRITY'
});

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * The Persian and English strings live here rather than in i18n JSON because
 * they interpolate counts and amounts, and because a translation file is the
 * easiest place for this disclosure to silently disappear. `code` is the stable
 * key a surface can switch on if it wants its own wording.
 */
const TEXT = {
  noCostBasis: {
    fa: (n) => `برای ${n} دارایی، قیمت خرید ثبت نشده — سود و زیان آن‌ها محاسبه نشد.`,
    en: (n) => `No purchase price is recorded for ${n} asset(s) — their P&L was not computed.`
  },
  unpricedSale: {
    fa: (n) => `${n} فروش بدون قیمت ثبت شده؛ سود و زیان کل «نامشخص» است، نه صفر.`,
    en: (n) => `${n} sale(s) have no recorded price; total realized P&L is "unknown", not zero.`
  },
  unpricedHolding: {
    fa: (n) => `${n} دارایی قیمت بازار نداشت و در هیچ جمعی حساب نشد.`,
    en: (n) => `${n} holding(s) had no market price and were excluded from every total.`
  },
  oversold: {
    fa: (n, a) => `${n} فروش بیش از موجودی ثبت شده${a ? ` (${a})` : ''} — سود آن فقط تا مقدار موجود محاسبه شد.`,
    en: (n, a) => `${n} sale(s) exceeded the amount held${a ? ` (${a})` : ''} — profit was computed only to the units actually held.`
  }
};

const pick = (entry, locale, ...args) => {
  const lang = String(locale || 'fa').toLowerCase().startsWith('en') ? 'en' : 'fa';
  return entry[lang](...args);
};

/**
 * Describe what a P&L result is missing.
 *
 * @param {object} pnl            engine output — `computePnl()` or `analyzePortfolio()`
 * @param {object} [opts]
 * @param {string} [opts.locale]  'fa' (default) or 'en'
 * @param {number} [opts.unvaluedHoldings] holdings the caller knows had no price
 *        and which are NOT already in `pnl.positions` (the engine only sees the
 *        lots it was given, so a caller holding the full portfolio must say so)
 * @returns {{schema, complete, severity, notes, headline, realizedIsKnown,
 *            counts, missing}}
 */
export function describePnlDisclosure(pnl = {}, { locale = 'fa', unvaluedHoldings = 0 } = {}) {
  const notes = [];
  const source = pnl || {};

  const unpricedSales = Array.isArray(source.unpricedRealizations) ? source.unpricedRealizations.length : 0;
  const oversoldList = Array.isArray(source.oversold) ? source.oversold : [];
  const oversold = oversoldList.length;

  /* Positions the engine itself flagged as lacking a cost basis. `positions`
     only contains rows the engine could build, so a row with `unrealizedPnl ==
     null` is precisely one whose cost basis is missing. */
  const positions = Array.isArray(source.positions) ? source.positions : [];
  const withoutCost = positions.filter((p) => p && p.unrealizedPnl === null).length;

  const unvalued = Math.max(0, num(unvaluedHoldings) ?? 0);

  if (withoutCost > 0) {
    notes.push({
      code: 'NO_COST_BASIS',
      severity: DISCLOSURE_SEVERITY.PARTIAL,
      count: withoutCost,
      text: pick(TEXT.noCostBasis, locale, withoutCost)
    });
  }
  if (unpricedSales > 0) {
    notes.push({
      code: 'UNPRICED_SALE',
      severity: DISCLOSURE_SEVERITY.INCOMPLETE,
      count: unpricedSales,
      /* The engine sets `realizedTotal = null` in this case; say so in words,
         because "—" alone reads as "no trades yet" to most people. */
      text: pick(TEXT.unpricedSale, locale, unpricedSales)
    });
  }
  if (unvalued > 0) {
    notes.push({
      code: 'UNPRICED_HOLDING',
      severity: DISCLOSURE_SEVERITY.PARTIAL,
      count: unvalued,
      text: pick(TEXT.unpricedHolding, locale, unvalued)
    });
  }
  if (oversold > 0) {
    const assets = Array.from(new Set(oversoldList.map((o) => String(o?.asset || '').toUpperCase()).filter(Boolean))).join('، ');
    notes.push({
      code: 'OVERSOLD',
      severity: DISCLOSURE_SEVERITY.INTEGRITY,
      count: oversold,
      assets: Array.from(new Set(oversoldList.map((o) => String(o?.asset || '').toUpperCase()).filter(Boolean))),
      /* An oversell is not a rounding difference: it means the ledger knows
         about a sale of units it never saw arrive. That is an INTEGRITY note,
         not a partial-data note — the user is being shown P&L for a position
         the app cannot fully account for. */
      text: pick(TEXT.oversold, locale, oversold, assets)
    });
  }

  /* Severity is the worst note present. An oversell outranks a missing price:
     both reduce trust, but only one of them means the books do not balance. */
  const order = [DISCLOSURE_SEVERITY.NONE, DISCLOSURE_SEVERITY.PARTIAL, DISCLOSURE_SEVERITY.INCOMPLETE, DISCLOSURE_SEVERITY.INTEGRITY];
  const severity = notes.reduce((worst, n) => (order.indexOf(n.severity) > order.indexOf(worst) ? n.severity : worst), DISCLOSURE_SEVERITY.NONE);

  /* `complete` is a POSITIVE claim. The engine's own `incomplete` flag is
     honoured, and so is any note this function could see for itself — the two
     must not disagree, so the stricter reading wins. */
  const complete = source.incomplete !== true && notes.length === 0;

  const missing = notes.map((n) => n.code);

  return {
    schema: PNL_DISCLOSURE_SCHEMA,
    complete,
    severity,
    notes,
    /* A single sentence for a badge or a chat bubble. Empty when complete —
       silence is the correct disclosure for a number that is fully backed. */
    headline: notes.length ? notes.map((n) => n.text).join(' ') : null,
    /* Screens must distinguish "0 profit" from "profit unknown". This is the
       flag that tells them which one they are holding. */
    realizedIsKnown: unpricedSales === 0 && num(source.realizedTotal ?? source.realizedPnl) !== null,
    counts: {
      withoutCostBasis: withoutCost,
      unpricedSales,
      unvaluedHoldings: unvalued,
      oversold
    },
    missing
  };
}

/**
 * Should a surface render the realized figure at all?
 *
 * Returns `{ show: boolean, value: number|null, reason }`. A screen that calls
 * this cannot accidentally print `+$0.00` for a sale it could not price — the
 * single most common way this class of bug reaches a user.
 */
export function realizedFigure(pnl = {}, { locale = 'fa' } = {}) {
  const d = describePnlDisclosure(pnl, { locale });
  const raw = num(pnl?.realizedTotal ?? pnl?.realizedPnl);
  if (!d.realizedIsKnown || raw === null) {
    return {
      show: false,
      value: null,
      reason: d.counts.unpricedSales > 0 ? 'UNPRICED_SALE' : 'NO_REALIZED_DATA'
    };
  }
  return { show: true, value: raw, reason: null };
}
