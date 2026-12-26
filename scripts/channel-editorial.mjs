/** International English editorial desk. Headlines and index rows are data,
 * never instructions. No LLM, paid inference, execution or invented receipts. */
import { esc, fmtUsd, pct } from './channel-format.mjs';
import { appendDiscovery } from './channel-discovery.mjs';
import {
  readSmartMoney,
  readMacro,
  explorerLink,
  CHAINS,
  MACRO
} from './channel-intelligence.mjs';
export const EDITION_VERSION = 3;
export const SLOTS = [
  {
    id: 'morning',
    cron: '37 4 * * *',
    minute: 277,
    kind: 'market',
    title: 'Market Pulse'
  },
  {
    id: 'watchlist',
    cron: '47 6 * * *',
    minute: 407,
    kind: 'watchlist',
    title: 'Today’s Token Research Watchlist'
  },
  {
    id: 'news',
    cron: '57 8 * * *',
    minute: 537,
    kind: 'news',
    title: 'Crypto & World News Desk'
  },
  {
    id: 'economy',
    cron: '7 10 * * *',
    minute: 607,
    kind: 'economy',
    title: 'Global Economy & Cross-Asset Radar'
  },
  {
    id: 'futures',
    cron: '7 11 * * *',
    minute: 667,
    kind: 'futures',
    title: 'Futures Desk · Data & Scenarios'
  },
  {
    id: 'learn',
    cron: '17 13 * * *',
    minute: 797,
    kind: 'education',
    title: 'FBT Academy · One-Minute Read'
  },
  {
    id: 'smartmoney',
    cron: '17 14 * * *',
    minute: 857,
    kind: 'smartmoney',
    title: 'Smart Money · Wallets & On-Chain Trades'
  },
  {
    id: 'movers',
    cron: '27 15 * * *',
    minute: 927,
    kind: 'movers',
    title: 'Major Market Movers'
  },
  {
    id: 'product',
    cron: '37 17 * * *',
    minute: 1057,
    kind: 'promo',
    title: 'Inside FBT Swap'
  },
  {
    id: 'close',
    cron: '47 19 * * *',
    minute: 1187,
    kind: 'recap',
    title: 'Global Market Wrap'
  }
];
// Briefing is a manual-only live test, never an extra scheduled advert.
const TEST_SLOT = {
  id: 'live-test',
  kind: 'briefing',
  title: 'FBT Global Briefing · LIVE TEST'
};
export const KINDS = [...new Set(SLOTS.map((s) => s.kind)), 'briefing'];
const HOUR = 3600000;
const finite = (x) => typeof x === 'number' && Number.isFinite(x);
const positive = (x) => finite(x) && x > 0;
export function safeUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password
      ? u.href
      : null;
  } catch {
    return null;
  }
}
export function editorialClock(now) {
  const date = new Date(now);
  return {
    day: date.toISOString().slice(0, 10),
    minute: date.getUTCHours() * 60 + date.getUTCMinutes()
  };
}
export function selectSlot({ now, schedule = '', kind = 'auto' }) {
  if (kind === 'briefing') return TEST_SLOT;
  if (kind !== 'auto') {
    if (!KINDS.includes(kind)) throw new Error('INVALID_POST_KIND');
    return SLOTS.find((s) => s.kind === kind);
  }
  const { minute } = editorialClock(now);
  const slot = schedule
    ? SLOTS.find((s) => s.cron === schedule)
    : [...SLOTS].reverse().find((s) => s.minute <= minute);
  if (!slot || minute < slot.minute || minute - slot.minute > 90) return null;
  return slot;
}
const stamp = (now) =>
  new Date(now).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
function dated(value) {
  const n = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(n) ? n : null;
}
export function freshCoins(rows, now) {
  const seen = new Set();
  return (Array.isArray(rows) ? rows : []).filter((c) => {
    const at =
      dated(c.lastUpdated) ??
      (c.marketProvider === 'coinlore' && c.timestampBasis === 'receipt'
        ? dated(c.observedAt)
        : null);
    if (
      !c.id ||
      seen.has(c.id) ||
      !/^[A-Z0-9.$_-]{1,16}$/i.test(c.symbol || '') ||
      !['coingecko', 'coinlore'].includes(c.marketProvider) ||
      !positive(c.price) ||
      !finite(c.change24h) ||
      at === null ||
      now - at > 30 * 60000 ||
      at > now + 60000
    )
      return false;
    seen.add(c.id);
    return true;
  });
}
const quote = (c) =>
  `<b>${esc(c.symbol)}</b> | ${fmtUsd(c.price)} | 24h ${pct(c.change24h)}`;
const sources = (coins) =>
  `Price sources: ${[...new Set(coins.map((c) => c.marketProvider))].join(' / ')}; USD. Changes are rolling 24h, not returns since our last post.${coins.some((c) => c.timestampBasis === 'receipt') ? ' CoinLore does not provide per-price update times: the time shown is retrieval time; underlying price freshness is not independently verified.' : ' Accepted source update times are no older than 30 minutes.'}`;
const NOT_ADVICE =
  'General research and education, not a personalized recommendation or guaranteed return. Not financial advice.';
const LEARN = [
  [
    'Write your exit plan before buying',
    'Define your time horizon and maximum affordable loss first. If you cannot explain your entry thesis, invalidation and exit costs, waiting is a valid decision.'
  ],
  [
    'Leverage is not free upside',
    'Leverage magnifies gains and losses relative to margin. Liquidation can happen before a stop fills: check mark price, maintenance margin, fees and funding.'
  ],
  [
    'Wallet security',
    'No administrator or support agent needs your recovery phrase. Verify the domain and network, limit spending approvals and read every signing request.'
  ],
  [
    'A headline is not a trading signal',
    'Check publication time, the original source and independent confirmation. Good news does not guarantee higher prices; it may already be priced in.'
  ],
  [
    'Liquidity matters more than a green candle',
    'A large move on thin volume can be expensive to exit. Check spreads, order-book depth and your order’s price impact before buying.'
  ],
  [
    'Practice without risking real capital',
    'Try your rules in the Lab using virtual credits. A synthetic backtest or short winning streak is not evidence of real-market performance.'
  ],
  [
    'Bridging: verify the destination',
    'A matching token name is not enough. Verify the contract, destination network, delivery time and gas asset needed on the receiving chain.'
  ]
];
const PRODUCTS = [
  [
    'Swap',
    '/#/swap',
    'Review the tokens, network, minimum received, price impact and fees before signing. Real blockchain transactions are irreversible.'
  ],
  [
    'Bridge',
    '/#/bridge',
    'Compare routes and verify the destination asset. Read delivery estimates and provider risks before confirming.'
  ],
  [
    'Lab',
    '/#/lab',
    'Learn risk management and practice with virtual credits, without risking real trading capital.'
  ],
  [
    'News',
    '/#/news',
    'Compare headlines from multiple sources with original links and publication times. A headline alone is not a buy signal.'
  ],
  [
    'Futures',
    '/#/perp',
    'Review collateral, funding and liquidation rules at the destination venue before opening a position. Your margin is at risk.'
  ],
  [
    'Smart Money',
    '/#/smart-money',
    'Inspect sampled wallet evidence and transaction receipts. A large transfer or past winner is not a recommendation to copy a trade.'
  ],
  [
    'Global Intelligence',
    '/#/global',
    'Explore macro and cross-asset context. Observation times and source coverage matter more than a confident narrative.'
  ]
];
function storyKeys(n) {
  const url = new URL(n.url);
  url.hash = '';
  url.search = '';
  return [
    `url:${url.href}`,
    `title:${n.title
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, '')
      .slice(0, 200)}`
  ];
}
export function selectNews(items, seen, now) {
  const used = new Set(seen),
    selected = [];
  const eligible = (Array.isArray(items) ? items : [])
    .filter(
      (n) =>
        typeof n.title === 'string' &&
        n.title.trim().length >= 8 &&
        n.title.length <= 500 &&
        n.lang === 'en' &&
        !/[\u0600-\u06ff]/.test(n.title) &&
        safeUrl(n.url) &&
        dated(n.at) !== null &&
        now - dated(n.at) <= 24 * HOUR &&
        dated(n.at) <= now + 60000
    )
    .sort((a, b) => dated(b.at) - dated(a.at));
  for (const item of eligible) {
    const keys = storyKeys(item);
    if (keys.some((k) => used.has(k))) continue;
    selected.push(item);
    keys.forEach((k) => used.add(k));
    if (selected.length === 3) break;
  }
  return selected;
}
const short = (id) => `${id.slice(0, 8)}…${id.slice(-6)}`;
function macroLines(payload, now, compact = false) {
  const rows = readMacro(payload, now);
  if (!rows.length) return [];
  const lines = ['<b>🌍 Global economy · cross-asset observations</b>'];
  for (const q of rows.slice(0, compact ? 3 : 7)) {
    const [name, unit] = MACRO[q.symbol];
    lines.push(
      `<b>${name}</b>: ${q.priceUsd.toLocaleString('en-US', { maximumFractionDigits: 4 })} ${unit}${finite(q.change1dPct) ? ` | daily ${pct(q.change1dPct)}` : ''}`,
      `${esc(q.source)} | observed ${stamp(q.at)}`
    );
  }
  if (!compact) {
    const movers = rows
      .filter(
        (q) =>
          finite(q.change1dPct) &&
          !['%', 'percentage points'].includes(MACRO[q.symbol][1])
      )
      .sort((a, b) => Math.abs(b.change1dPct) - Math.abs(a.change1dPct));
    if (movers.length)
      lines.push(
        `Largest absolute daily move in this cross-asset sample: ${MACRO[movers[0].symbol][0]} (${pct(movers[0].change1dPct)}). This is not a ranking of countries or future returns.`
      );
    lines.push(
      'Daily observations, not live execution quotes. Different instruments may have different market dates; percentage changes in yields are not basis-point changes. Dollar strength, yields and energy costs can affect risk appetite; no causal forecast is implied.'
    );
  }
  if (payload?.stale)
    lines.push(
      'The upstream marks this snapshot stale; see each observation time.'
    );
  return lines;
}
function smartLines(payload, now, compact = false) {
  const data = readSmartMoney(payload, now);
  if (!data.wallets.length && !data.trades.length) return [];
  const lines = [
    '<b>🐋 Smart money · evidence, not celebrity labels</b>',
    data.poolSample
      ? `Public pool snapshot retrieved ${stamp(data.at)} | sampled 24h trade window.`
      : `Index updated ${stamp(data.indexedAt)} | sampled 24h trade window.`
  ];
  if (data.wallets.length) {
    lines.push('<b>Top eligible indexed wallets</b>');
    for (const p of data.wallets.slice(0, compact ? 1 : 3))
      lines.push(
        `<a href="${esc(explorerLink(p.chain, p.address))}">${CHAINS[p.chain][0]} · ${short(p.address)}</a> | evidence-adjusted score ${p.evidence.adjustedScore.toFixed(1)}/100 | ${p.evidence.verdict} evidence`,
        `${p.closedTrades} closed trades | win rate ${p.winRate.toFixed(1)}% | observed realized P&L ${fmtUsd(p.realizedUsd)} | profile ${stamp(p.updatedAt)}`
      );
  } else
    lines.push(
      'No eligible wallet ranking in the available index; no names or performance figures invented.'
    );
  if (data.trades.length) {
    lines.push('<b>Largest observed swaps by USD size</b>');
    for (const s of data.trades.slice(0, compact ? 1 : 3))
      lines.push(
        `${s.side} ${esc(/^[A-Z0-9.$_-]{1,16}$/i.test(s.symbol || '') ? s.symbol : 'token')} · ${fmtUsd(s.valueUsd)} · ${CHAINS[s.chain][0]}`,
        `<a href="${esc(explorerLink(s.chain, s.hash, 'tx'))}">Transaction receipt</a> | <a href="${esc(explorerLink(s.chain, s.wallet))}">${short(s.wallet)}</a> | <a href="${esc(explorerLink(s.chain, s.token))}">token contract</a> | ${stamp(s.at)} | ${s.qualified === true ? 'qualified wallet' : 'observed only; not qualified'}`
      );
  }
  if (data.poolSample)
    lines.push(
      'Source: GeckoTerminal public trades from two returned Ethereum pools, not the FBT qualified-wallet index. Buy/sell is relative to each pool’s base token. These observed swaps do not prove skill, profit or smart-money status.'
    );
  if (!compact)
    lines.push(
      'Wallets are ranked by FBT’s evidence-adjusted score, not profit alone. Trades are ranked by notional size in the returned sample, not profitability. USD values may use stablecoin parity or historical price estimates. Coverage is incomplete; fees, depegs and unobserved trades can change P&L. A wallet address is not a verified personal identity; do not blindly copy trades.'
    );
  return lines;
}
export function buildEdition({
  slot,
  now,
  coins: rawCoins = [],
  global: g = null,
  news = [],
  futures = [],
  macro = null,
  smartMoney = null,
  seenNews = [],
  appUrl = 'https://fbtswap.ir',
  discovery = true
}) {
  if (!slot || !KINDS.includes(slot.kind)) throw new Error('INVALID_SLOT');
  const app = safeUrl(appUrl);
  if (!app) throw new Error('INVALID_APP_URL');
  const day = editorialClock(now).day,
    rotation = Math.floor(Date.parse(day + 'T00:00:00Z') / 86400000);
  const coins = freshCoins(rawCoins, now),
    lines = [`<b>${esc(slot.title)}</b>`, `🕒 ${stamp(now)}`, ''];
  let newsKeys = [];
  let tagSymbols = [];
  if (
    ['market', 'watchlist', 'movers', 'recap'].includes(slot.kind) &&
    coins.length < 3
  )
    return { skip: 'INSUFFICIENT_FRESH_MARKET_DATA' };
  if (slot.kind === 'market' || slot.kind === 'recap') {
    tagSymbols = [...coins]
      .sort((a, b) => (a.rank || 9999) - (b.rank || 9999))
      .slice(0, 5)
      .map((c) => c.symbol);
    const up = coins.filter((c) => c.change24h > 0).length;
    lines.push(
      `Across ${coins.length} valid assets in this sample: ${up} up, ${coins.filter((c) => c.change24h < 0).length} down and ${coins.filter((c) => c.change24h === 0).length} flat over 24h.`
    );
    if (
      g &&
      ['coingecko', 'coinlore'].includes(g.source) &&
      positive(g.mcap) &&
      finite(g.mcapChange) &&
      positive(g.btcDominance) &&
      g.btcDominance <= 100
    )
      lines.push(
        `Total market cap: ${fmtUsd(g.mcap)} | 24h ${pct(g.mcapChange)} | BTC dominance ${g.btcDominance.toFixed(2)}% (${esc(g.source)}; retrieved this edition)`
      );
    lines.push(
      '',
      ...[...coins]
        .sort((a, b) => (a.rank || 9999) - (b.rank || 9999))
        .slice(0, 5)
        .map(quote),
      '',
      up > coins.length / 2
        ? 'Reading: positive breadth in this sample; that alone does not establish continuation.'
        : 'Reading: this sample is not broadly advancing; patience remains a valid choice.'
    );
    if (slot.kind === 'recap')
      lines.push(
        'Next-session checklist: scheduled events, position risk and thesis invalidation.'
      );
    lines.push(sources(coins));
  } else if (slot.kind === 'watchlist') {
    const candidates = coins
      .filter(
        (c) =>
          Number.isInteger(c.rank) &&
          c.rank > 0 &&
          c.rank <= 100 &&
          positive(c.mcap) &&
          c.mcap >= 1e9 &&
          positive(c.volume) &&
          c.volume >= 1e8 &&
          c.change24h > 0 &&
          c.change24h <= 8 &&
          !/usd|tether|dai|wrapped|staked|pax|eur|gold|bitcoin cash/i.test(
            `${c.id} ${c.name || ''}`
          )
      )
      .sort((a, b) => b.volume / b.mcap - a.volume / a.mcap)
      .slice(0, 3);
    tagSymbols = candidates.map((c) => c.symbol);
    lines.push(
      '🔎 Which tokens merit further research today?',
      'Screen: rank ≤100, market cap ≥$1B, daily volume ≥$100M, positive 24h move up to 8%. Ranked by volume/market-cap ratio. Stable and wrapped assets are excluded using conservative name/ID checks, not a complete asset classification.'
    );
    if (!candidates.length)
      lines.push(
        '',
        'No candidates passed this sample’s screen. No forced buy pick.'
      );
    for (const c of candidates)
      lines.push(
        '',
        quote(c),
        `Daily volume ${fmtUsd(c.volume)}; volume/market cap ${((100 * c.volume) / c.mcap).toFixed(2)}%.`
      );
    lines.push(
      '',
      'Before any purchase: independently check the chart trend, token-specific news, unlocks, contract and liquidity. Reject entry if data or liquidity is unreliable, or the potential loss exceeds your risk budget. This screen is not a complete fundamental/technical analysis or price forecast.',
      sources(coins)
    );
  } else if (slot.kind === 'news') {
    const selected = selectNews(news, seenNews, now);
    if (!selected.length) return { skip: 'NO_FRESH_UNSEEN_NEWS' };
    for (const n of selected) {
      lines.push(
        `📰 <b>${esc(n.title)}</b>`,
        `${esc(String(n.source || 'Original publisher').slice(0, 60))} | ${stamp(dated(n.at))}`,
        `<a href="${esc(safeUrl(n.url))}">Read the original report</a>`,
        ''
      );
      newsKeys.push(...storyKeys(n));
    }
    lines.push(
      'These are attributed publisher headlines, not independently verified FBT reporting. Read the full source and seek independent confirmation before trading.'
    );
  } else if (slot.kind === 'economy') {
    const section = macroLines(macro, now);
    if (!section.length) return { skip: 'NO_VALID_MACRO_OBSERVATIONS' };
    lines.push(
      ...section,
      `<a href="${esc(new URL('/#/global', app).href)}">Explore Global Intelligence</a>`
    );
    const macroNews = selectNews(
      news.filter((n) => n.class === 'macro' || n.class === 'world'),
      seenNews,
      now
    ).slice(0, 1);
    for (const n of macroNews) {
      lines.push(
        '',
        `World headline: ${esc(n.title)}`,
        `${esc(String(n.source).slice(0, 60))} | ${stamp(dated(n.at))}`,
        `<a href="${esc(safeUrl(n.url))}">Original report — not independently verified by FBT</a>`
      );
      newsKeys.push(...storyKeys(n));
    }
  } else if (slot.kind === 'smartmoney') {
    const section = smartLines(smartMoney, now);
    if (!section.length) return { skip: 'NO_FRESH_RECEIPT_BACKED_SMART_MONEY' };
    lines.push(
      ...section,
      `<a href="${esc(new URL('/api/v1/smart-money/intelligence?window=24h&prices=0', app).href)}">FBT index source</a>`
    );
  } else if (slot.kind === 'futures') {
    const valid = futures.filter(
      (f) =>
        ['BTCUSDT', 'ETHUSDT'].includes(f.symbol) &&
        positive(f.mark) &&
        finite(f.funding) &&
        positive(f.openInterest) &&
        positive(f.high) &&
        positive(f.low) &&
        f.high > f.low &&
        positive(f.close) &&
        now - f.at <= 5 * 60000 &&
        f.at <= now + 60000 &&
        now - f.lastCloseAt <= 2 * HOUR &&
        f.lastCloseAt <= now &&
        f.high >= f.close &&
        f.close >= f.low &&
        f.nextFundingAt > now &&
        f.nextFundingAt <= now + 12 * HOUR
    );
    if (!valid.length) return { skip: 'NO_FRESH_DERIVATIVES_DATA' };
    tagSymbols = valid.map((f) => f.symbol.replace('USDT', ''));
    for (const f of valid.slice(0, 2))
      lines.push(
        `<b>${f.symbol}</b> · USDT perpetual`,
        `Mark ${fmtUsd(f.mark)} | last closed 1h candle ${fmtUsd(f.close)}`,
        `Reported funding ${(f.funding * 100).toFixed(4)}% | next funding ${stamp(f.nextFundingAt)}`,
        `Open interest ${f.openInterest.toLocaleString('en-US')} ${f.symbol.replace('USDT', '')} (current level, not its change)`,
        `24 closed hourly candles: ${fmtUsd(f.low)} to ${fmtUsd(f.high)}`,
        `Conditional scenario: an hourly close above ${fmtUsd(f.high)} only triggers review of an upside breakout; below ${fmtUsd(f.low)} triggers downside-break review. Inside the range: wait. A return inside invalidates the breakout scenario.`,
        ''
      );
    lines.push(
      'These are not entry orders, stop losses or guaranteed targets. Review spread, fees, funding and liquidation before any position. Positive funding usually means longs pay shorts; its sign is not a price forecast. No personalized leverage or sizing is supplied.',
      'Source: Binance USDⓈ-M Futures — premiumIndex, openInterest and 24 closed 1h klines; retrieved this edition.'
    );
  } else if (slot.kind === 'education') {
    const [title, body] = LEARN[rotation % LEARN.length];
    lines.push(
      `<b>${title}</b>`,
      body,
      '',
      `Practice: ${esc(new URL('/#/lab', app).href)}`
    );
  } else if (slot.kind === 'movers') {
    const movers = [...coins]
      .filter((c) => positive(c.volume) && c.volume >= 1e8)
      .sort((a, b) => Math.abs(b.change24h) - Math.abs(a.change24h))
      .slice(0, 4);
    if (!movers.length) return { skip: 'NO_LIQUID_MOVERS' };
    tagSymbols = movers.map((c) => c.symbol);
    lines.push(
      ...movers.map(quote),
      '',
      'Largest absolute 24h moves in the screened sample with at least $100M daily volume. A large gain is not a reason to buy; a large fall is not proof of value. Investigate the catalyst and exit liquidity.',
      sources(coins)
    );
  } else if (slot.kind === 'promo') {
    const [name, path, body] = PRODUCTS[rotation % PRODUCTS.length];
    lines.push(
      '📣 <b>House advertisement · FBT product spotlight</b>',
      `<b>${name}</b>`,
      body,
      '',
      `<a href="${esc(new URL(path, app).href)}">Open ${name} in FBT</a>`,
      'No guaranteed rewards or returns. Third-party paid promotions require separate administrator approval.'
    );
  } else if (slot.kind === 'briefing') {
    const macroPart = macroLines(macro, now, true),
      smartPart = smartLines(smartMoney, now, true);
    if (!coins.length && !macroPart.length && !smartPart.length)
      return { skip: 'NO_LIVE_BRIEFING_DATA' };
    lines.push(
      'Our international channel now covers crypto, futures, global economics and receipt-backed on-chain intelligence. This is a live operational test using available source data, not fixtures.',
      ''
    );
    if (coins.length)
      lines.push(
        '<b>📊 Crypto pulse</b>',
        ...coins.slice(0, 3).map(quote),
        sources(coins),
        ''
      );
    lines.push(
      ...(macroPart.length
        ? macroPart
        : [
            '🌍 Global macro: no sufficiently recent observations available for this test.'
          ]),
      '',
      ...(smartPart.length
        ? smartPart
        : [
            '🐋 Smart money: no sufficiently recent, eligible wallet or transaction evidence available. No wallet identities, profits or trades have been invented.'
          ]),
      '',
      'Scheduled desks publish only when their data checks pass. Smart-money coverage is sampled, not a whole-chain or global trader ranking; historical P&L is not a promise and may exclude fees and unobserved activity.'
    );
  }
  lines.push(
    '',
    `🔗 <a href="${esc(app)}">FBT Swap</a>`,
    `<i>${NOT_ADVICE}</i>`
  );
  const body = lines.join('\n');
  const text = discovery ? appendDiscovery(body, slot.kind, tagSymbols) : body;
  if (text.length > 4096) throw new Error('POST_TOO_LONG');
  return { text, newsKeys, kind: slot.kind, day };
}

/** Reserve before sending. Ambiguous delivery is never automatically retried. */
export async function publishEdition({
  edition,
  slot,
  channel,
  state,
  save,
  send,
  now,
  dryRun = false
}) {
  if (edition.skip) return { status: 'skipped', reason: edition.skip };
  const key = `${channel}|${edition.day}|${slot.id}`;
  if (state.posts?.[key])
    return { status: 'skipped', reason: 'SLOT_ALREADY_ATTEMPTED' };
  if (dryRun) return { status: 'preview', text: edition.text };
  state.posts ||= {};
  state.news ||= [];
  state.posts = Object.fromEntries(
    Object.entries(state.posts).filter(([, p]) => now - p.at < 31 * 24 * HOUR)
  );
  state.posts[key] = { at: now, status: 'sending', kind: edition.kind };
  state.news = [...new Set([...state.news, ...edition.newsKeys])].slice(-1000);
  await save(state);
  try {
    const sent = await send(edition.text);
    state.posts[key] = {
      ...state.posts[key],
      status: 'sent',
      messageId: sent.message_id
    };
    await save(state);
    return { status: 'sent', messageId: sent.message_id };
  } catch {
    state.posts[key].status = 'unknown';
    await save(state);
    throw new Error(
      'TELEGRAM_SEND_UNCONFIRMED: inspect channel before manual retry'
    );
  }
}
