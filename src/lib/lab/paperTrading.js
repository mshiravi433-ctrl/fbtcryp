/** Virtual isolated-margin ticket checks. Never sends an order anywhere. */
export function validatePaperTicket(ticket, balance, trades = []) {
  if (trades.some((t) => !t.closed))
    return { ok: false, code: 'OPEN_POSITION' };
  const { qty, entry, side, symbol } = ticket || {};
  const leverage = ticket?.leverage ?? 1;
  if (
    !['buy', 'sell'].includes(side) ||
    typeof symbol !== 'string' ||
    !symbol ||
    ![qty, entry, leverage, balance].every(Number.isFinite) ||
    qty <= 0 ||
    entry <= 0 ||
    leverage < 1 ||
    leverage > 50
  )
    return { ok: false, code: 'INVALID_TICKET' };
  const margin = +((qty * entry) / leverage).toFixed(2);
  if (!Number.isFinite(margin) || margin < 0.01 || margin > balance)
    return { ok: false, code: 'INSUFFICIENT_BALANCE' };
  for (const [key, isStop] of [
    ['stop', true],
    ['tp', false]
  ]) {
    const price = ticket[key];
    if (price == null) continue;
    if (
      !Number.isFinite(price) ||
      price <= 0 ||
      (side === 'buy'
        ? isStop
          ? price >= entry
          : price <= entry
        : isStop
          ? price <= entry
          : price >= entry)
    )
      return { ok: false, code: 'INVALID_LEVELS' };
  }
  const liquidation = virtualLiquidation(entry, leverage, side);
  if (
    liquidation &&
    ticket.stop != null &&
    (side === 'buy' ? ticket.stop <= liquidation : ticket.stop >= liquidation)
  )
    return { ok: false, code: 'STOP_AFTER_LIQUIDATION' };
  return { ok: true, margin, leverage };
}

export function virtualLiquidation(entry, leverage, side) {
  return leverage > 1
    ? entry * (side === 'buy' ? 1 - 0.9 / leverage : 1 + 0.9 / leverage)
    : null;
}
