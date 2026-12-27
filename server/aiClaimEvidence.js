import { observedMarketPrices, observationProvenance, eligibleWebSource } from './aiEvidenceProvenance.js';
import { normalizeDigits } from './aiEvidenceAudit.js';

/** This is deliberately a tiny recognizer, not a semantic truth detector.
 * Only a complete, single spot-price statement can match a numeric quote.
 * Price targets, support, negation, compound claims and predictions fail closed.
 */
function simplePriceStatement(claim, symbol) {
  const text = normalizeDigits(claim).trim().replace(/[.!۔]$/, '').trim();
  const asset = symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const amount = "([+]?(?:\\d{1,3}(?:[,٬،'’\\u00a0]\\d{3})+|\\d+)(?:[.٫]\\d+)?)";
  const en = new RegExp(`^${asset}(?: price)?\\s*(?:(?:is|trades(?: (?:at|near))?)\\s+|[=:]\\s*)\\$?${amount}(?:\\s*(?:USD|dollars?))?$`, 'i');
  const fa = new RegExp(`^قیمت\\s+${asset}\\s*(?:برابر(?: با)?\\s+|[=:]\\s*)?${amount}\\s*(?:دلار)?\\s*(?:است)?$`, 'i');
  const match = text.match(en) || text.match(fa);
  if (!match) return null;
  const value = Number(match[1].replace(/[,٬،'’\u00a0]/g, '').replace('٫', '.'));
  return Number.isFinite(value) && value > 0 ? value : null;
}
export function verifyObservedClaims({ factualClaims = [], context = {}, sources = [], now = Date.now() } = {}) {
  // priceMap is the app's USD quote contract; do not match a declared
  // different quote currency to a USD sentence.
  const currency = String(context?.market?.quoteCurrency || context?.market?.currency || 'USD').toUpperCase();
  const prices = currency === 'USD' ? observedMarketPrices(context, { now }) : {};
  const provenance = observationProvenance(context?.market, { now });
  const verified = [], aiConsensusOnly = [], evidenceLinks = [];
  for (const [claimIndex, row] of (Array.isArray(factualClaims) ? factualClaims : []).slice(0, 64).entries()) {
    const claim = typeof row?.claim === 'string' ? row.claim.trim().slice(0, 4000) : '';
    let match = null;
    for (const [symbol, price] of Object.entries(prices)) {
      if (simplePriceStatement(claim, symbol) === price) {
        match = { symbol, value: price, source: provenance.source, at: provenance.at }; break;
      }
    }
    if (match) verified.push({ ...row, basis: 'tool-data', verificationScope: 'observed-price-only', observation: match, factualAccuracyVerified: false });
    else aiConsensusOnly.push({ ...row, note: 'Not verified against a fresh, exact, single-price observation. Model agreement or keyword overlap is not factual verification.' });
    // Lexical retrieval is useful for finding evidence to inspect, but it
    // cannot establish negation, subject binding, entailment or recency.
    const words = [...new Set(claim.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 3))];
    if (words.length < 2) continue;
    for (const [sourceIndex, source] of (Array.isArray(sources) ? sources : []).slice(0, 16).entries()) {
      if (!eligibleWebSource(source)) continue;
      const hay = `${source.title} ${source.snippet}`.toLowerCase();
      if (words.filter(word => hay.includes(word)).length / words.length >= 0.5) {
        evidenceLinks.push({ claimIndex, sourceIndex, url: String(source.url).slice(0, 400), kind: 'lexical-candidate-not-verification' });
      }
    }
  }
  return { schema: 'fbt.claim-evidence.v2', verified, aiConsensusOnly, evidenceLinks,
    scope: 'exact-observed-price-and-lexical-candidates', factualAccuracyVerified: false };
}
