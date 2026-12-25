/** Only held, nonzero asset quotes determine the wallet's price coverage. */
export function portfolioPriceStatus(rows = [], hasMarkets = false) {
  const held = rows.filter(r => Number(r.amount) > 0);
  const live = r => ['live', 'live-bff'].includes(r.priceProvenance);
  return !held.length ? (hasMarkets ? 'live' : 'unavailable') : held.every(live) ? 'live' : held.some(live) ? 'partial' : 'unavailable';
}
