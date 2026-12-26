/** On-demand, read-only bot tools. Never places orders or stores a portfolio. */
import { calcPositionSize } from '../src/lib/lab/engine.js';
import { esc, fmtUsd, pct } from '../scripts/channel-format.mjs';
export const RESEARCH_DESKS = {
  watchlist: ['🔎 Token watchlist', 'watchlist'],
  news: ['📰 Latest news', 'news'],
  futures: ['📈 Futures scenarios', 'futures'],
  economy: ['🌍 Global economy', 'economy'],
  smartmoney: ['🐋 Smart money', 'smartmoney'],
  movers: ['⚡ Market movers', 'movers'],
  learn: ['🎓 Learn & practice', 'education']
};
export const TOOL_COMMANDS = [
  { command: 'menu', description: 'Open the interactive research dashboard' },
  ...Object.entries(RESEARCH_DESKS).map(([command, [label]]) => ({
    command,
    description: label.replace(/^\S+\s*/, '')
  })),
  {
    command: 'risk',
    description: 'Position sizing: /risk 1000 1 3 2 (no orders)'
  },
  {
    command: 'channel',
    description: 'Browse or share the official research channel'
  },
  {
    command: 'about',
    description: 'Capabilities, sources, limitations and privacy'
  }
];
export function dashboardKeyboard(webAppUrl, privateChat = true) {
  let app = null;
  try {
    const u = new URL(webAppUrl);
    if (u.protocol === 'https:' && !u.username && !u.password) app = u.href;
  } catch {}
  const buttons = Object.entries(RESEARCH_DESKS).map(([id, [label]]) => ({
    text: label,
    callback_data: `desk:${id}`
  }));
  const rows = [];
  if (app)
    rows.push([
      {
        text: '🚀 Open FBT Swap',
        ...(privateChat ? { web_app: { url: app } } : { url: app })
      }
    ]);
  for (let i = 0; i < buttons.length; i += 2)
    rows.push(buttons.slice(i, i + 2));
  rows.push([
    { text: '🧮 Risk calculator', callback_data: 'tools:risk' },
    { text: '🛡 Safety & help', callback_data: 'help:security' }
  ]);
  rows.push([
    { text: '📣 FBT channel', url: 'https://t.me/fbtswap' },
    {
      text: '↗ Share bot',
      url: 'https://t.me/share/url?url=https%3A%2F%2Ft.me%2FFbtcryptobot'
    }
  ]);
  return { reply_markup: { inline_keyboard: rows } };
}
export function dashboardText() {
  return '<b>FBT Swap · Research Dashboard</b>\n\nChoose a desk below for source-linked research, or use /search bitcoin, /price btc, /compare btc eth, /convert 2 btc eth, /top and /global.\n\nNews, futures, global economics and on-chain observations are read-only. Data can be delayed, sampled or unavailable. A watchlist is not a buy instruction.\n\n🧮 /risk 1000 1 3 2 — capital, risk %, stop distance %, reward/risk.\n\n🛡 Never send a recovery phrase, private key or deposit to this bot. Real trades require your wallet’s own approval in the app.\n\n/help · /about · /channel';
}
export function riskReply(args) {
  const values = String(args || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const usage =
    '<b>Risk calculator · hypothetical, no orders</b>\n\nUsage: <code>/risk 1000 1 3 2</code>\nCapital (USD), risk %, stop distance %, reward/risk.\n\nLimits: capital above zero up to $1T; risk above zero up to 5%; stop distance above zero up to 100%; reward/risk above zero up to 10. Do not include wallet secrets or account details.';
  if (values.length !== 4 || values.some((v) => !/^\d+(?:\.\d+)?$/.test(v)))
    return usage;
  const [capital, riskPct, stopLossPct, rr] = values.map(Number);
  if (
    ![capital, riskPct, stopLossPct, rr].every(Number.isFinite) ||
    capital <= 0 ||
    capital > 1e12 ||
    riskPct <= 0 ||
    riskPct > 5 ||
    stopLossPct <= 0 ||
    stopLossPct > 100 ||
    rr <= 0 ||
    rr > 10
  )
    return usage;
  const p = calcPositionSize({
    capital,
    riskPct,
    stopLossPct,
    takeProfitPct: stopLossPct * rr,
    entryPrice: 1
  });
  return `<b>🧮 Hypothetical risk plan</b>\n\nCapital: ${fmtUsd(capital)}\nPlanned loss budget: ${fmtUsd((capital * riskPct) / 100)} (${pct(riskPct)})\nStop distance: ${stopLossPct}%\nNotional position: ${fmtUsd(p.positionValue)}\nReward/risk: ${rr}:1\nTheoretical reward: ${fmtUsd(((capital * riskPct) / 100) * rr)}\n${p.positionValue > capital ? '⚠️ Notional exceeds capital; this is not a recommendation to borrow or use leverage.\n' : ''}\nExcludes fees, slippage, gaps, funding and liquidation. Stops do not guarantee an exit price. No order was created. Not financial advice.\n/menu`;
}
export function aboutReply(username = 'Fbtcryptobot') {
  const name = /^[A-Za-z0-9_]{5,32}$/.test(username)
    ? `@${username}`
    : 'this bot';
  return `<b>About FBT Swap Research</b>\n\nYou are chatting with ${esc(name)}.\n\n• Market data: CoinGecko / CoinLore, with source-time limits.\n• Headlines: attributed publisher feeds; not independently verified reporting.\n• Futures: public exchange data and conditional scenarios, not orders.\n• Economy: dated daily cross-asset observations, not live execution quotes.\n• Smart money: evidence-qualified indexed wallets or explicitly unqualified public pool observations.\n\nThe bot does not hold funds, sign transactions, place orders or promise returns. The risk calculator does not save a portfolio. Telegram and the hosting service process messages; do not share private financial information or secrets.\n\n/channel · /privacy · /support · /menu`;
}
export function resolveDeskText(text) {
  const key = String(text || '')
    .trim()
    .toLowerCase();
  const aliases = {
    news: 'news',
    'latest news': 'news',
    futures: 'futures',
    economy: 'economy',
    'global economy': 'economy',
    'smart money': 'smartmoney',
    smartmoney: 'smartmoney',
    watchlist: 'watchlist',
    movers: 'movers',
    learn: 'learn',
    menu: 'menu',
    اخبار: 'news',
    فیوچرز: 'futures',
    'اسمارت مانی': 'smartmoney',
    اقتصاد: 'economy'
  };
  return aliases[key] || null;
}
const snapshots = new Map();
export async function researchReply(
  command,
  { webAppUrl, now = Date.now(), load = null } = {}
) {
  const desk = RESEARCH_DESKS[command];
  if (!desk) throw new Error('UNKNOWN_DESK');
  const key = `${webAppUrl}|${command}`;
  const hit = snapshots.get(key);
  if (!load && hit && now - hit.at < 90000) return hit.promise;
  const promise = (async () => {
    const [{ selectSlot, buildEdition }, loader] = await Promise.all([
      import('../scripts/channel-editorial.mjs'),
      load ? Promise.resolve(null) : import('../scripts/channel-post.mjs')
    ]);
    const inputs = await (load || loader.loadInputs)(desk[1], {
      now,
      appUrl: webAppUrl
    });
    const out = buildEdition({
      ...inputs,
      slot: selectSlot({ now, kind: desk[1] }),
      now,
      appUrl: webAppUrl || 'https://fbtswap.ir',
      discovery: false
    });
    if (out.skip)
      return `<b>${esc(desk[0])}</b>\n\nNo sufficiently recent or eligible data is available for this desk right now. No signal, wallet performance or price has been invented. Please try again later.\n\n/menu`;
    return out.text;
  })();
  if (!load) {
    snapshots.set(key, { at: now, promise });
    if (snapshots.size > 100) snapshots.delete(snapshots.keys().next().value);
  }
  try {
    return await promise;
  } catch {
    if (!load && snapshots.get(key)?.promise === promise) snapshots.delete(key);
    throw new Error('RESEARCH_TEMPORARILY_UNAVAILABLE');
  }
}
export function createToolThrottle({
  intervalMs = 2500,
  maxEntries = 2000
} = {}) {
  const hits = new Map();
  return (key, now = Date.now()) => {
    const last = hits.get(key);
    if (last !== undefined && now - last < intervalMs) return false;
    hits.delete(key);
    hits.set(key, now);
    if (hits.size > maxEntries) hits.delete(hits.keys().next().value);
    return true;
  };
}
