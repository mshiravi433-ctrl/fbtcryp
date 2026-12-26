/** Indicative market tools only: exact asset resolution, never executable quotes. */
import { esc, fmtUsd, pct } from '../scripts/channel-format.mjs';
import { withCache } from './cache.js';
import { fetchMarkets } from './providers.js';
const positive = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0;
const QUERY = /^[a-z0-9][a-z0-9 ._-]{0,63}$/i;
export async function readBotMarkets() {
  const result = await withCache('bot:market-tools:usd:250', 45000, () =>
    fetchMarkets({ perPage: 250 })
  );
  if (result.stale) throw new Error('MARKET_SNAPSHOT_STALE');
  return usableMarkets(result.value);
}
export function usableMarkets(rows, now = Date.now()) {
  const seen = new Set();
  return (Array.isArray(rows) ? rows : []).filter((c) => {
    const at =
      c &&
      (typeof c.lastUpdated === 'number'
        ? c.lastUpdated
        : Date.parse(c.lastUpdated));
    if (
      !c ||
      !/^[a-z0-9][a-z0-9._-]{0,57}$/i.test(c.id || '') ||
      (c.lastUpdated != null &&
        (!Number.isFinite(at) || now - at > 30 * 60000 || at > now + 60000)) ||
      !/^[a-z0-9][a-z0-9._-]{0,15}$/i.test(c.symbol || '') ||
      !positive(c.price) ||
      seen.has(c.id) ||
      !['coingecko', 'coinlore'].includes(c.marketProvider)
    )
      return false;
    seen.add(c.id);
    return true;
  });
}
export function exactAssets(rows, query) {
  const q = String(query || '')
    .trim()
    .toLowerCase();
  if (!QUERY.test(q)) return [];
  const id = rows.filter((c) => c.id.toLowerCase() === q);
  if (id.length) return id;
  const names = rows.filter((c) => String(c.name || '').toLowerCase() === q);
  if (names.length) return names;
  return rows.filter((c) => c.symbol.toLowerCase() === q);
}
function choices(rows) {
  return (
    '<b>Choose an exact asset</b>\n\n' +
    rows
      .slice(0, 6)
      .map(
        (c) =>
          `${esc(c.name || c.id)} (${esc(c.symbol)}) · <code>/price ${esc(c.id)}</code>`
      )
      .join('\n') +
    '\n\nA shared ticker does not identify a unique token.'
  );
}
function source(c) {
  const at =
    typeof c.lastUpdated === 'number'
      ? c.lastUpdated
      : Date.parse(c.lastUpdated);
  return `Source: ${c.marketProvider}${Number.isFinite(at) ? ` | source update ${new Date(at).toISOString().replace('T', ' ').slice(0, 16)} UTC` : ' | per-price update time unavailable'}.`;
}
export function priceCard(rows, query) {
  const matches = exactAssets(rows, query);
  if (!matches.length)
    return 'No exact asset matched in this market sample. Try /search bitcoin. Small-cap and unlisted tokens may be absent.';
  if (matches.length > 1) return choices(matches);
  const c = matches[0];
  return `<b>${esc(c.name || c.id)} (${esc(c.symbol)})</b>\nCoin ID: <code>${esc(c.id)}</code>\n\nPrice: <b>${fmtUsd(c.price)}</b>\n1h ${pct(c.change1h)} | 24h ${pct(c.change24h)} | 7d ${pct(c.change7d)}\nMarket cap ${fmtUsd(c.mcap)} | daily volume ${fmtUsd(c.volume)}\n\n${source(c)}\nIndicative data, not a trade quote. Not financial advice.\n/search · /compare · /convert · /menu`;
}
export function searchCard(rows, query) {
  const q = String(query || '')
    .trim()
    .toLowerCase();
  if (!QUERY.test(q))
    return {
      text: 'Usage: /search bitcoin — search by name, symbol or coin ID (up to 64 characters).',
      buttons: []
    };
  const found = rows
    .filter((c) =>
      `${c.id} ${c.symbol} ${c.name || ''}`.toLowerCase().includes(q)
    )
    .slice(0, 6);
  if (!found.length)
    return {
      text: 'No match in this market sample. Try a full name or coin ID. This is not a full-chain token search.',
      buttons: []
    };
  return {
    text:
      '<b>Asset search · sampled market list</b>\n\n' +
      found
        .map(
          (c) =>
            `<b>${esc(c.symbol)}</b> — ${esc(c.name || c.id)}\n${fmtUsd(c.price)} | 24h ${pct(c.change24h)}\n<code>/price ${esc(c.id)}</code>`
        )
        .join('\n\n') +
      '\n\nSelect a result below. Verify the exact asset before trading.',
    buttons: found
      .filter((c) => Buffer.byteLength(`asset:${c.id}`) <= 64)
      .map((c) => ({
        text: `${c.symbol} · ${c.id}`,
        callback_data: `asset:${c.id}`
      }))
  };
}
export function compareCard(rows, args) {
  const keys = String(args || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (keys.length < 2 || keys.length > 4)
    return 'Usage: /compare bitcoin ethereum solana — compare 2 to 4 exact coin IDs or unambiguous tickers.';
  const selected = [];
  for (const key of keys) {
    const m = exactAssets(rows, key);
    if (!m.length)
      return 'One asset was not found. Use /search and then its exact coin ID.';
    if (m.length > 1) return choices(m);
    if (!selected.some((c) => c.id === m[0].id)) selected.push(m[0]);
  }
  if (selected.length < 2)
    return 'Choose at least two different assets for comparison.';
  return (
    '<b>Side-by-side market comparison · USD</b>\n\n' +
    selected
      .map(
        (c) =>
          `<b>${esc(c.name || c.id)} (${esc(c.symbol)})</b>\n${fmtUsd(c.price)} | 24h ${pct(c.change24h)} | 7d ${pct(c.change7d)}\nCap ${fmtUsd(c.mcap)} | volume ${fmtUsd(c.volume)}\n${source(c)}`
      )
      .join('\n\n') +
    '\n\nPrices per unit are not a measure of value. This is not a buy/sell ranking or executable quote.\n/menu'
  );
}
export function convertCard(rows, args) {
  const parts = String(args || '')
    .trim()
    .split(/\s+/);
  const usage =
    'Usage: /convert 2 bitcoin ethereum — indicative conversion only, not a swap.';
  if (parts.length !== 3 || !/^\d+(?:\.\d+)?$/.test(parts[0])) return usage;
  const amount = Number(parts[0]);
  if (!positive(amount) || amount > 1e12) return usage;
  const from = exactAssets(rows, parts[1]),
    to = exactAssets(rows, parts[2]);
  if (from.length > 1) return choices(from);
  if (to.length > 1) return choices(to);
  if (!from.length || !to.length)
    return 'An asset was not found. Use /search and specify its exact coin ID.';
  const value = (amount * from[0].price) / to[0].price;
  if (!positive(value)) return 'The conversion could not be calculated safely.';
  return `<b>Indicative conversion · no transaction</b>\n\n${amount} ${esc(from[0].symbol)} ≈ <b>${Number(value.toPrecision(10))} ${esc(to[0].symbol)}</b>\nUSD equivalent: ${fmtUsd(amount * from[0].price)}\n\n${source(from[0])}\n${source(to[0])}\nExcludes fees, spreads, price impact, funding and network costs. No quote was reserved and no order was created.\n/menu`;
}
