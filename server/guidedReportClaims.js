// Bounded numerical/citation consistency, not a semantic truth detector.
// Each numeric claim must stand on its OWN cited facts; one good sentence
// cannot launder an invented forecast or another asset's value elsewhere.
const normalize = value => String(value)
  .replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 1776))
  .replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 1632))
  .replace(/[٬,]/g, '').replace(/٫/g, '.').replace(/[−–]/g, '-');
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const close = (raw, value) => {
  const n = Number(raw);
  if (!Number.isFinite(n)) return false;
  if (n === value) return true;
  const mantissa = raw.split(/e/i)[0], exponent = Number(raw.split(/e/i)[1] || 0);
  const digits = (mantissa.split('.')[1] || '').length;
  const rounding = 0.500001 * 10 ** (exponent - digits);
  // Accept display rounding, not an arbitrary relative interval. Tiny prices
  // cannot be rounded to zero or a materially different investment claim.
  return n !== 0 && Math.abs(n - value) <= Math.min(rounding, Math.max(1e-12, Math.abs(value) * 0.005));
};
function numericalText(raw, packet, facts) {
  let value = normalize(raw).replace(/\[E\d{1,3}-[a-zA-Z0-9]+(?:[, ]+E\d{1,3}-[a-zA-Z0-9]+)*\]/g, '');
  for (const asset of packet.request.assets || []) {
    const symbol = normalize(asset.symbol);
    if (/^[A-Za-z0-9][A-Za-z0-9._/-]{0,29}$/.test(symbol) && /[a-z]/i.test(symbol)) {
      value = value.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${escape(symbol)}(?![\\p{L}\\p{N}_])`, 'gu'), '');
    }
  }
  for (const fact of facts) {
    if (!Number.isFinite(fact.at)) continue;
    const iso = new Date(fact.at).toISOString();
    value = value.split(iso).join('').split(iso.slice(0, 10)).join('');
  }
  // A metric's named window is metadata, NOT a free pass for 24% or 7 USD.
  return value
    .replace(/\b(?:24|7|1)[ -]?(?:hours?|days?|weeks?|h|d)\b/gi, '')
    .replace(/(?:24|7|1)\s*(?:ساعته|ساعت|روزه|روز|هفته)(?![\p{L}\p{N}])/gu, '');
}
export function validateNumericalClaims(reply, packet) {
  const byId = new Map(packet.facts.map(f => [f.id, f]));
  let measured = false;
  for (const claim of [reply.conclusion, ...reply.findings]) {
    const facts = claim.evidenceIds.map(id => byId.get(id)).filter(Boolean);
    const text = numericalText(claim.text, packet, facts);
    for (const token of text.matchAll(/[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/gi)) {
      const matches = facts.filter(f => close(token[0], f.value));
      if (!matches.length) throw Error('REPORT_REPLY_UNSUPPORTED_NUMBER');
      const before = text.slice(0, token.index), after = text.slice(token.index + token[0].length);
      const percent = /^\s*(?:%|٪|درصد|percent\b)/i.test(after) || /(?:%|٪|درصد|\bpercent)\s*$/i.test(before);
      const usd = /(?:\$|\bUSD|\bdollars?|دلار)\s*$/i.test(before) || /^\s*(?:USD\b|dollars?\b|دلار)/i.test(after);
      if ((percent && !matches.some(f => ['percent', 'percent-per-year'].includes(f.unit))) || (usd && !matches.some(f => f.unit === 'USD'))) throw Error('REPORT_REPLY_UNIT_MISMATCH');
      measured = true;
    }
  }
  // Limitations have no citation field. Do not let a fabricated percentage or
  // price hide there after the cited findings passed validation.
  if (reply.limitations.some(line => /\d/.test(numericalText(line, packet, [])))) throw Error('REPORT_REPLY_UNSUPPORTED_NUMBER');
  if (packet.facts.length && !measured) throw Error('REPORT_REPLY_UNGROUNDED');
}
