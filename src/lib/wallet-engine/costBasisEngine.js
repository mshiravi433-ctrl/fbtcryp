/**
 * FBT WALLET ENGINE — COST BASIS + P&L ENGINE
 * ---------------------------------------------------------------------------
 * "How much did this position cost me, and what have I actually made?" The
 * answer is not the current price minus the first buy — it depends on WHICH
 * units were sold, which is why this engine keeps per-asset lots and matches
 * them FIFO (first-in, first-out) on every sale.
 *
 * Every movement is classified first, because a swap and a deposit change the
 * cost basis differently:
 *
 *   BUY          → open new lots at the buy price
 *   SELL         → reduce lots FIFO, realize P&L
 *   SWAP         → SELL the input (realize) + BUY the output (open lots)
 *   TRANSFER_IN  → open lots at the asset's price at arrival
 *   TRANSFER_OUT → reduce lots FIFO (no P&L — same owner, moved custody)
 *   DEPOSIT      → like TRANSFER_IN (external → self)
 *   WITHDRAWAL   → like TRANSFER_OUT (self → external)
 *
 * ─── HONESTY RULES ──────────────────────────────────────────────────────────
 * · Realized P&L is only ever produced by an actual sale/reduction. A holding
 *   that went up is unrealized — the engine never reports it as "made" until
 *   it is realized.
 * · A sale of more units than the lots hold is clamped and flagged
 *   (`overSold:true`), because inventing negative lots would fabricate P&L.
 * · Fees are added to cost on buys and subtracted from proceeds on sells.
 */

export const COST_BASIS_SCHEMA = 'fbt.cost-basis.v1';

export const TRADE_KINDS = Object.freeze(['BUY', 'SELL', 'SWAP', 'TRANSFER_IN', 'TRANSFER_OUT', 'DEPOSIT', 'WITHDRAWAL']);

const num = (v) => (v === null || v === undefined || v === '' || typeof v === 'boolean'
  ? null
  : (Number.isFinite(Number(v)) ? Number(v) : null));

/**
 * Classify a raw movement into one of the TRADE_KINDS.
 * Accepts explicit `kind`, or infers from `direction` + `self`-ness.
 */
export function classifyTrade(tx = {}) {
  /* ─── ORDER MATTERS, AND IT WAS WRONG ─────────────────────────────────────
   * `type: 'TRANSFER'` is not a TRADE_KINDS member, so the old first branch
   * never caught it — but the SECOND branch did, and it answered before the
   * external/self distinction was ever consulted. Result: a transfer INTO the
   * wallet from an exchange (`fromExternal: true`) was classified TRANSFER_IN
   * instead of DEPOSIT, and an outbound one to an exchange was TRANSFER_OUT
   * instead of WITHDRAWAL.
   *
   * That is not cosmetic. Both maps realize zero P&L, so the two are equally
   * silent — but DEPOSIT vs TRANSFER_IN is the difference between "new money
   * entered this portfolio" and "my own coins moved between my accounts", and a
   * portfolio that cannot tell them apart double-counts deposits in any total
   * that adds inflows. The TRANSFER case is therefore resolved FIRST.
   */
  const kind = String(tx.kind || tx.type || '').toUpperCase();
  if (kind === 'TRANSFER') {
    const dir = String(tx.direction || '').toLowerCase();
    if (dir === 'in') return tx.fromExternal === true ? 'DEPOSIT' : 'TRANSFER_IN';
    if (dir === 'out') return tx.toExternal === true ? 'WITHDRAWAL' : 'TRANSFER_OUT';
    /* No direction is not a coin flip: an unstated direction is unclassifiable,
       and guessing one would file money movement under the wrong heading. */
    return null;
  }
  if (TRADE_KINDS.includes(kind)) return kind;
  const dir = String(tx.direction || '').toLowerCase();
  if (dir === 'in' || tx.toSelf === true) return tx.fromExternal ? 'DEPOSIT' : 'TRANSFER_IN';
  if (dir === 'out' || tx.fromSelf === true) return tx.toExternal ? 'WITHDRAWAL' : 'TRANSFER_OUT';
  return null;
}

/** A lot: a chunk of an asset acquired at a price. */
export function makeLot({ asset, amount, priceUsd, feeUsd = 0, ts = Date.now() } = {}) {
  const qty = num(amount) ?? 0;
  const price = num(priceUsd) ?? 0;
  const fee = num(feeUsd) ?? 0;
  const costPerUnit = qty > 0 ? (qty * price + fee) / qty : 0;
  return {
    asset: String(asset || '').toUpperCase(),
    amount: qty,
    priceUsd: price,
    feeUsd: fee,
    costPerUnit,
    remaining: qty,
    ts
  };
}

/**
 * Apply one trade to a lot list. Mutates nothing — returns the new lots,
 * the realized P&L for this trade, and an event record.
 *
 *   trades that increase a position: BUY, SWAP (output side), TRANSFER_IN, DEPOSIT
 *   trades that decrease a position: SELL, SWAP (input side), TRANSFER_OUT, WITHDRAWAL
 *   `realizedPnl` is null when the sale price is unknown — never 0, which
 *   would read as "sold at exactly cost".
 */
export function applyTrade(lots = [], trade = {}) {
  const kind = classifyTrade(trade);
  const asset = String(trade.asset || trade.symbol || '').toUpperCase();
  if (!kind || !asset) return { ok: false, code: 'UNCLASSIFIABLE', lots, realizedPnl: 0, event: null };

  const qty = num(trade.amount) ?? 0;
  const price = num(trade.priceUsd);
  const fee = num(trade.feeUsd) ?? 0;
  const ts = num(trade.ts) ?? Date.now();
  const list = (Array.isArray(lots) ? lots : []).map((l) => ({ ...l }));

  const increasing = ['BUY', 'TRANSFER_IN', 'DEPOSIT'].includes(kind);
  if (increasing) {
    if (qty <= 0 || price == null) return { ok: false, code: 'NEEDS_PRICE_AND_AMOUNT', lots: list, realizedPnl: 0, event: null };
    const lot = makeLot({ asset, amount: qty, priceUsd: price, feeUsd: fee, ts });
    list.push(lot);
    return {
      ok: true,
      lots: list,
      realizedPnl: 0,
      event: { schema: COST_BASIS_SCHEMA, kind: 'OPEN', asset, amount: qty, priceUsd: price, feeUsd: fee, ts, lot }
    };
  }

  /* ─── Decreasing: reduce FIFO, and never invent units ────────────────────
   * `fee` on this trade is a SALE fee: it reduces proceeds. The fee that was
   * paid when the lot was ACQUIRED is already inside `costPerUnit` (see
   * makeLot), so subtracting it again here would charge the same money twice.
   * The quantities are kept in separate variables for exactly that reason —
   * they were one variable before, and the double count was invisible.
   */
  const sellFee = fee;
  let toSell = qty;
  let soldQty = 0;
  let costOfSold = 0;
  let overSold = false;
  const assetLots = list.filter((l) => l.asset === asset);
  for (const lot of assetLots) {
    if (toSell <= 1e-12) break;
    const take = Math.min(lot.remaining, toSell);
    costOfSold += take * lot.costPerUnit;
    lot.remaining -= take;
    soldQty += take;
    toSell -= take;
  }
  if (toSell > 1e-12) overSold = true;
  /*
   * An oversell used to keep the WHOLE requested quantity in the proceeds
   * (`qty * price`) while only costing the units actually held, producing a
   * profit out of units that never existed — selling 5 SOL with 1 held
   * reported +900 instead of +100. Proceeds are now computed on `soldQty`,
   * the units matched to real lots, and the attempt is named in `oversoldBy`
   * so a caller can surface it instead of displaying a fabricated win.
   */
  const pricedQty = overSold ? soldQty : qty;
  let proceeds = 0;
  if (price != null && soldQty > 0) proceeds = pricedQty * price - sellFee;
  const realizedPnl = kind === 'TRANSFER_OUT' || kind === 'WITHDRAWAL'
    ? 0
    : (price != null ? proceeds - costOfSold : null);
  /* Keep other assets' lots untouched; return only the surviving units. */
  const other = list.filter((l) => l.asset !== asset);
  const updated = assetLots.map((l) => ({ ...l })).filter((l) => l.remaining > 1e-12);
  return {
    ok: true,
    lots: [...other, ...updated],
    realizedPnl,
    overSold,
    event: {
      schema: COST_BASIS_SCHEMA,
      kind,
      asset,
      amount: qty,
      priceUsd: price,
      feeUsd: fee,
      costOfSold,
      proceeds,
      realizedPnl,
      overSold,
      /* Units that were asked for and not held. Zero for an honest trade; a
         positive number means the caller's ledger and the chain disagree, and
         the CALLER should say so — the engine will not average it away. */
      oversoldBy: overSold ? Number(toSell.toFixed(12)) : 0,
      soldQty,
      requestedQty: qty,
      reauthorizeRequired: false,
      ts
    }
  };
}

/** Open lots from a SWAP's output side (the bought asset). */
export function applySwapOutput(lots = [], { asset = null, amount = null, priceUsd = null, feeUsd = 0, ts = Date.now() } = {}) {
  return applyTrade(lots, { kind: 'BUY', asset, amount, priceUsd, feeUsd, ts });
}

/**
 * Compute realized + unrealized P&L for every asset with lots.
 * `priceMap` is `{ [ASSET]: currentPriceUsd }`.
 */
export function computePnl(lots = [], priceMap = {}, realized = []) {
  /*
   * ─── REALIZED P&L CANNOT BE DERIVED FROM THE SURVIVING LOTS ───────────────
   * This function used to take only `(lots, priceMap)` and hardcode
   * `realizedTotal = 0`. That is not a rounding error — it is the engine
   * forgetting every sale it ever processed. A user who bought BTC at 100 and
   * sold at 150 was told they had made 0, because the lot that carried the
   * profit no longer exists once it is sold. `applyTrade()` returns the
   * realized figure on each sale; this argument is where those get summed.
   *
   * A sale of `qty` at `priceUsd` against a cost of `costOfSold` produces
   * exactly `proceeds - costOfSold`; not netting fees twice, not marking to
   * market. `priceUsd: null` (an unknown sale price) contributes 0 and is
   * NAMED in `unpricedRealizations`, because a missing number is not a zero.
   */
  const realizations = Array.isArray(realized) ? realized.filter(Boolean) : (realized ? [realized] : []);
  const byAsset = new Map();
  for (const l of Array.isArray(lots) ? lots : []) {
    if (!byAsset.has(l.asset)) byAsset.set(l.asset, []);
    byAsset.get(l.asset).push(l);
  }
  const positions = [];
  let realizedTotal = 0;
  let realizedPriced = 0;
  const unpricedRealizations = [];
  const realizedByAsset = {};
  for (const r of realizations) {
    const pnl = num(r.realizedPnl);
    const asset = String(r.asset || '').toUpperCase();
    if (pnl == null) {
      unpricedRealizations.push({ asset: asset || null, at: r.ts ?? null, reason: 'NO_SALE_PRICE' });
      continue;
    }
    realizedTotal += pnl;
    realizedPriced += 1;
    if (asset) realizedByAsset[asset] = (realizedByAsset[asset] || 0) + pnl;
  }
  let unrealizedTotal = 0;
  for (const [asset, assetLots] of byAsset.entries()) {
    const amount = assetLots.reduce((s, l) => s + l.remaining, 0);
    const costBasis = assetLots.reduce((s, l) => s + l.remaining * l.costPerUnit, 0);
    const price = num(priceMap?.[asset]);
    const marketValue = amount > 0 && price != null ? amount * price : null;
    const unrealized = marketValue != null ? marketValue - costBasis : null;
    if (unrealized != null) unrealizedTotal += unrealized;
    positions.push({
      asset,
      amount,
      costBasis,
      marketValue,
      unrealizedPnl: unrealized,
      avgCostPerUnit: amount > 0 ? costBasis / amount : 0,
      lots: assetLots.length
    });
  }
  const oversold = realizations.filter((r) => r.overSold === true).map((r) => ({ asset: String(r.asset || '').toUpperCase(), at: r.ts ?? null, amount: num(r.amount) }));
  const fullyUnrealized = positions.every((p) => p.unrealizedPnl != null);
  return {
    schema: 'fbt.pnl.v1',
    positions: positions.sort((a, b) => (b.marketValue ?? 0) - (a.marketValue ?? 0)),
    /* Realized is the sum of what was actually sold. It is a NUMBER whenever
       every sale carried a price, and null when one did not — a partial total
       printed as a total is the same lie as a missing number printed as zero. */
    realizedTotal: unpricedRealizations.length ? null : realizedTotal,
    realizedPriced: unpricedRealizations.length ? realizedTotal : null,
    realizedByAsset,
    unpricedRealizations,
    realizedCount: realizedPriced,
    unrealizedTotal: fullyUnrealized ? unrealizedTotal : null,
    /* What the position is worth if it were closed now — realized (banked) plus
       unrealized (on paper). Only stated when both halves are known. */
    netTotal: (unpricedRealizations.length === 0 && fullyUnrealized)
      ? realizedTotal + unrealizedTotal
      : null,
    oversold,
    /* `partial` keeps its original meaning (some positions priced, some not)
       and `incomplete` is the stronger statement: ANY unknown input. */
    partial: positions.some((p) => p.unrealizedPnl != null) && positions.some((p) => p.unrealizedPnl == null),
    incomplete: !fullyUnrealized || unpricedRealizations.length > 0 || oversold.length > 0
  };
}
