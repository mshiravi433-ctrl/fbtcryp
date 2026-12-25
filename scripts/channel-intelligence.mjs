/** Read-only adapters for the channel. No wallet inference, signing, model calls,
 * identity attribution or fabricated performance. */
import { readBoardQuality } from '../src/lib/verifiedEvidence.js';

export const CHAINS = {
  1: ['Ethereum', 'https://etherscan.io'],
  56: ['BNB Chain', 'https://bscscan.com'],
  137: ['Polygon', 'https://polygonscan.com'],
  42161: ['Arbitrum', 'https://arbiscan.io'],
  8453: ['Base', 'https://basescan.org'],
  10: ['Optimism', 'https://optimistic.etherscan.io'],
  43114: ['Avalanche', 'https://snowtrace.io'],
  solana: ['Solana', 'https://solscan.io']
};
const HOUR = 3600000;
const finite = (x) => typeof x === 'number' && Number.isFinite(x);
const evm = /^0x[a-f0-9]{40}$/i;
const sol = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const tx = /^0x[a-f0-9]{64}$/i;
export function explorerLink(chain, id, type = 'address') {
  const config = CHAINS[chain];
  if (!config || !['address', 'tx'].includes(type)) return null;
  const valid =
    String(chain) === 'solana'
      ? (type === 'tx' ? /^[1-9A-HJ-NP-Za-km-z]{64,88}$/ : sol).test(id || '')
      : (type === 'tx' ? tx : evm).test(id || '');
  return valid
    ? `${config[1]}/${type === 'tx' ? 'tx' : 'address'}/${id}`
    : null;
}
export function readSmartMoney(payload, now) {
  const empty = { wallets: [], trades: [], at: null, indexedAt: null };
  if (
    payload?.schema !== 'fbt.smart-money-intelligence.v1' ||
    payload.window !== '24h' ||
    !finite(payload.at) ||
    now - payload.at > 15 * 60000 ||
    payload.at > now + 60000 ||
    !finite(payload.indexedAt) ||
    now - payload.indexedAt > 24 * HOUR ||
    payload.indexedAt > now + 60000
  )
    return empty;
  const candidates = (
    Array.isArray(payload.leaderboard) ? payload.leaderboard : []
  ).filter(
    (p) =>
      explorerLink(p.chain, p.address) &&
      p.qualified === true &&
      finite(p.score) &&
      p.score >= 70 &&
      p.score <= 100 &&
      finite(p.coverage) &&
      p.coverage >= 0.6 &&
      p.coverage <= 1 &&
      Number.isInteger(p.closedTrades) &&
      p.closedTrades >= 5 &&
      finite(p.realizedUsd) &&
      p.realizedUsd > 0 &&
      finite(p.winRate) &&
      p.winRate >= 55 &&
      p.winRate <= 100 &&
      finite(p.updatedAt) &&
      p.updatedAt <= now &&
      now - p.updatedAt <= 7 * 24 * HOUR
  );
  const seenWallets = new Set();
  const wallets = readBoardQuality({ wallets: candidates })
    .rows.filter((p) => {
      const key = `${p.chain}:${String(p.chain) === 'solana' ? p.address : p.address.toLowerCase()}`;
      if (seenWallets.has(key) || !finite(p.evidence.adjustedScore))
        return false;
      seenWallets.add(key);
      return true;
    })
    .slice(0, 3);
  const seenTrades = new Set();
  const trades = (
    Array.isArray(payload.observed?.windowSwaps)
      ? payload.observed.windowSwaps
      : []
  )
    .filter((s) => {
      const key =
        String(s.chain) === 'solana'
          ? `${s.chain}:${s.hash}:${s.wallet}:${s.token}:${s.side}`
          : `${s.chain}:${s.hash}:${s.wallet}:${s.token}:${s.side}`.toLowerCase();
      if (
        seenTrades.has(key) ||
        !explorerLink(s.chain, s.hash, 'tx') ||
        !explorerLink(s.chain, s.wallet) ||
        !explorerLink(s.chain, s.token) ||
        !['BUY', 'SELL'].includes(s.side) ||
        !finite(s.valueUsd) ||
        s.valueUsd <= 0 ||
        !finite(s.at) ||
        s.at > now ||
        now - s.at > 24 * HOUR
      )
        return false;
      seenTrades.add(key);
      return true;
    })
    .sort((a, b) => b.valueUsd - a.valueUsd)
    .slice(0, 3);
  return { wallets, trades, at: payload.at, indexedAt: payload.indexedAt };
}
export async function fetchChannelSmartMoney({
  appUrl = 'https://fbtswap.ir',
  fetchImpl = fetch
} = {}) {
  const origin = new URL(appUrl);
  if (origin.protocol !== 'https:' || origin.username || origin.password)
    throw new Error('INVALID_APP_URL');
  // Read the deployed index, not a new empty index in each Actions runner.
  const r = await fetchImpl(
    new URL('/api/v1/smart-money/intelligence?window=24h&prices=0', origin),
    {
      signal: AbortSignal.timeout(45000),
      headers: { accept: 'application/json' }
    }
  );
  if (!r.ok) throw new Error('SMART_MONEY_SOURCE_UNAVAILABLE');
  const data = await r.json();
  if (data?.schema !== 'fbt.smart-money-intelligence.v1')
    throw new Error('INVALID_SMART_MONEY_SOURCE');
  return data;
}
export const MACRO = {
  DXY: ['US Dollar Index', 'index points'],
  GOLD: ['Gold', 'USD/troy oz'],
  SILVER: ['Silver', 'USD/troy oz'],
  WTI: ['WTI crude', 'USD/barrel'],
  BRENT: ['Brent crude', 'USD/barrel'],
  COPPER: ['Copper', 'USD/lb'],
  SPX: ['S&P 500 E-mini futures', 'index points'],
  SPY: ['S&P 500 ETF', 'USD/share'],
  QQQ: ['Nasdaq-100 ETF', 'USD/share'],
  US10Y: ['US 10Y Treasury yield', '%'],
  US2Y: ['US 2Y Treasury yield', '%'],
  US30Y: ['US 30Y Treasury yield', '%'],
  US2S10S: ['US 2s10s yield spread', 'percentage points'],
  EFFR: ['Effective Fed funds rate', '%']
};
export function readMacro(payload, now) {
  const seen = new Set();
  return (Array.isArray(payload?.items) ? payload.items : [])
    .filter(
      (q) =>
        MACRO[q.symbol] &&
        finite(q.priceUsd) &&
        (q.priceUsd > 0 ||
          ['%', 'percentage points'].includes(MACRO[q.symbol][1])) &&
        finite(q.at) &&
        q.at <= now + 60000 &&
        now - q.at <= 5 * 24 * HOUR &&
        typeof q.source === 'string' &&
        /^[a-z0-9:^=._()/-]{1,80}$/i.test(q.source)
    )
    .filter((q) => {
      if (seen.has(q.symbol)) return false;
      seen.add(q.symbol);
      return true;
    })
    .sort(
      (a, b) =>
        Object.keys(MACRO).indexOf(a.symbol) -
        Object.keys(MACRO).indexOf(b.symbol)
    )
    .slice(0, 7);
}
export async function fetchChannelMacro() {
  const { fetchMacroQuotes } = await import('../server/macroData.js');
  return fetchMacroQuotes();
}
