/** Legacy formatter exports retained for existing consumers; new posts use channel-editorial. */
export const fmtUsd = (v) => {
  const n = v === null || v === undefined || v === '' ? NaN : Number(v);
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  if (abs >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (abs >= 1) return `$${n.toFixed(2)}`;
  return `$${n.toPrecision(4)}`;
};

export const pct = (v) => {
  const n = v === null || v === undefined || v === '' ? NaN : Number(v);
  if (!Number.isFinite(n)) return '—';
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
};

const arrow = (v) => (Number(v) >= 0 ? '🟢' : '🔴');

/**
 * Telegram HTML parse mode understands only a handful of tags, and an
 * unescaped `&` or `<` in a coin name makes the whole sendMessage fail with
 * 400 — the post silently never appears. Coin names come from a third-party
 * API, so they are not ours to trust.
 */
export const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

export function allowedNumbers(facts) {
  const out = new Set();
  const add = (v) => {
    if (v === null || v === undefined) return;
    const s = String(v);
    // Digit runs, so "3.42" contributes "3" and "42" as well as "3.42" —
    // the model may legitimately reformat a figure it was given.
    for (const m of s.matchAll(/\d+/g)) out.add(m[0]);
  };
  add(facts.mcapChange?.toFixed?.(2));
  add(facts.btcDominance?.toFixed?.(2));
  for (const c of facts.coins ?? []) {
    add(c.change24h?.toFixed?.(2));
    add(c.price);
    add(Math.round(c.price ?? 0));
  }
  return out;
}

/**
 * Does this sentence contain a number we never supplied?
 *
 * Deliberately strict. The cost of rejecting a good sentence is a plainer
 * post; the cost of publishing an invented price is a channel nobody trusts.
 */
export function hasInventedNumber(text, allowed) {
  for (const m of String(text).matchAll(/\d+/g)) {
    if (!allowed.has(m[0])) return true;
  }
  return false;
}

export function buildPost({ global: g, coins, comment, appUrl }) {
  const lines = [];

  lines.push('<b>📊 Market update</b>');
  lines.push('');
  lines.push(
    `Total cap: <b>${fmtUsd(g.mcap)}</b> ${arrow(g.mcapChange)} ${pct(g.mcapChange)}`
  );
  lines.push(`BTC dominance: <b>${g.btcDominance?.toFixed(2)}%</b>`);
  lines.push('');

  for (const c of coins.slice(0, 5)) {
    lines.push(
      `${arrow(c.change24h)} <b>${esc(c.symbol)}</b>  ${fmtUsd(c.price)}  ${pct(c.change24h)}`
    );
  }

  if (comment) {
    lines.push('');
    lines.push(`<i>${esc(comment)}</i>`);
  }

  lines.push('');
  lines.push(`🔄 Swap on 17 networks — you keep your keys: ${esc(appUrl)}`);
  lines.push('');
  lines.push('<i>Market data only. Not financial advice.</i>');

  return lines.join('\n');
}
