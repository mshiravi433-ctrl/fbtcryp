/** Identity of already-fetched observations, not a market request or score. */
export function observationIdentity({ candles, markets, pulse, symbol } = {}) {
  if (Array.isArray(candles) && candles.length >= 3) {
    // Time, wick and volume changes matter even when the final close is equal.
    return JSON.stringify(['candles', symbol || null, candles.slice(-32).map(c => [c.time ?? c.t, c.open ?? c.o, c.high ?? c.h, c.low ?? c.l, c.close ?? c.c, c.volume ?? c.v])]);
  }
  if ((Array.isArray(markets) && markets.length >= 3) || pulse?.breadth?.counted >= 3) {
    return JSON.stringify(['market', (markets || []).map(m => [m.id ?? m.symbol, m.current_price ?? m.price, m.price_change_percentage_24h ?? m.change24h, m.price_change_percentage_7d_in_currency ?? m.change7d, m.market_cap ?? m.marketCap ?? m.mcap, m.total_volume ?? m.volume24h ?? m.volume]), pulse?.breadth || null, pulse?.medianChange24h]);
  }
  return null;
}
