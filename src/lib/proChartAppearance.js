/** Paint options only. Never alters OHLC, timestamps, projection data or zoom. */
export function candleAppearance(colors, hollow = false) {
  return {
    upColor: hollow ? 'transparent' : colors.up,
    downColor: colors.down,
    wickUpColor: colors.up,
    wickDownColor: colors.down,
    borderUpColor: colors.up,
    borderDownColor: colors.down,
    borderVisible: true,
    wickVisible: true
  };
}
