/** Topic navigation and opt-in sharing, not a promise of search ranking/growth. */
const TOPICS = {
  market: ['CryptoMarket', 'MarketUpdate'],
  watchlist: ['CryptoWatchlist', 'TokenResearch'],
  news: ['CryptoNews', 'WorldNews'],
  economy: ['GlobalEconomy', 'Macro'],
  futures: ['CryptoFutures', 'RiskManagement'],
  smartmoney: ['SmartMoney', 'OnChain'],
  education: ['CryptoEducation', 'LearnCrypto'],
  movers: ['CryptoMovers', 'MarketResearch'],
  promo: ['DeFi', 'FBTTools'],
  recap: ['MarketWrap', 'CryptoMarket'],
  briefing: ['GlobalMarkets', 'OnChain']
};
export function discoveryTags(kind, symbols = []) {
  const clean = symbols
    .map((s) => String(s || '').toUpperCase())
    .filter((s) => /^[A-Z][A-Z0-9]{1,11}$/.test(s));
  return [
    ...new Set(['FBTSwap', ...(TOPICS[kind] || ['CryptoResearch']), ...clean])
  ]
    .slice(0, 7)
    .map((s) => `#${s}`);
}
export function appendDiscovery(text, kind, symbols = [], limit = 4096) {
  let result = text;
  const tags = discoveryTags(kind, symbols);
  while (tags.length && result.length + tags.join(' ').length + 2 > limit)
    tags.pop();
  if (tags.length) result += `\n\n${tags.join(' ')}`;
  const cta =
    '\n\nExplore the topics above. Follow @fbtswap for source-linked research, or open @Fbtcryptobot for on-demand tools. Share with someone who would find it useful.';
  if (result.length + cta.length <= limit) result += cta;
  return result;
}
export function channelShareKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: '🤖 Open research bot', url: 'https://t.me/Fbtcryptobot' },
        {
          text: '↗ Share channel',
          url: 'https://t.me/share/url?url=https%3A%2F%2Ft.me%2Ffbtswap&text=FBT%20Swap%20%E2%80%94%20source-linked%20crypto%20and%20global%20market%20research'
        }
      ]
    ]
  };
}
