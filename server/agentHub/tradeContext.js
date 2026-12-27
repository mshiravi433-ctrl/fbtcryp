/** Proposal-only data boundary. Browser snapshots are NOT server attestations.
 * No signer, wallet agent key, custom endpoint or caller system prompt is accepted.
 */
const TOP = new Set(['strategy', 'userNotes', 'maxProposals', 'limits', 'riskBudget', 'account', 'mids', 'candles1h', 'historyRequirement', 'marketAnalysis', 'marketConstraints', 'firstPartyResearch']);
const ACCOUNT = new Set(['accountValueUsd', 'exposureUsd', 'dailyRealisedPnlUsd', 'dailyUnrealisedPnlUsd', 'positions']);
export function tradeAnalysisContext(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  let encoded;
  try { encoded = JSON.stringify(input); } catch { return null; }
  if (!encoded || encoded.length > 64000 || Object.keys(input).some(k => !TOP.has(k))) return null;
  const coins = input.limits?.allowedCoins;
  if (!Array.isArray(coins) || !coins.length || coins.length > 40 || coins.some(c => typeof c !== 'string' || !/^[A-Za-z0-9]{1,16}$/.test(c))) return null;
  if (!input.account || typeof input.account !== 'object' || Object.keys(input.account).some(k => !ACCOUNT.has(k))) return null;
  // Reject credentials nested anywhere, including a mistakenly supplied session.
  const secretFields = /^(?:.*(?:privatekey|apikey|agentkey|secret|password)|authorization|endpoint|messages|system|tools|tool_choice)$/i;
  let nodes = 0;
  function safe(value, depth = 0) {
    if (++nodes > 18000 || depth > 12) return false;
    if (value === null || typeof value === 'boolean' || typeof value === 'number') return true;
    if (typeof value === 'string') return value.length <= 2400;
    if (Array.isArray(value)) return value.length <= 500 && value.every(v => safe(v, depth + 1));
    if (typeof value !== 'object') return false;
    return Object.entries(value).every(([key, v]) => !secretFields.test(key) && !['__proto__', 'constructor', 'prototype'].includes(key) && safe(v, depth + 1));
  }
  if (!safe(input)) return null;
  // Client claims about agent research never become first-party evidence here.
  const { firstPartyResearch: ignored, ...context } = input;
  return JSON.stringify({ ...context, snapshotProvenance: 'user-browser-supplied; not server-verified; proposals only' });
}
