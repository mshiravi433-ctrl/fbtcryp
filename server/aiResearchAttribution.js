import { normalizeDigits } from './aiEvidenceAudit.js';
import { evidenceNumber, eligibleWebSource } from './aiEvidenceProvenance.js';

/** Check reference integrity only. A valid citation does NOT establish that
 * the cited source entails the sentence or that an event actually happened. */
export function validateResearchAttribution(parsed, sources = []) {
  const fail = reason => ({ valid: false, reason, numbers: [], factualAccuracyVerified: false });
  if (!parsed || typeof parsed.answer !== 'string' || !parsed.answer.trim() || !Array.isArray(parsed.usedSources)) return fail('MISSING_ATTRIBUTION');
  const numbers = [];
  for (const raw of parsed.usedSources) {
    const number = evidenceNumber(raw);
    if (!Number.isInteger(number) || number < 1 || number > sources.length) return fail('INVALID_SOURCE_NUMBER');
    numbers.push(number);
  }
  const citations = [];
  for (const match of normalizeDigits(parsed.answer).matchAll(/\[([^\]\n]{1,40})\]/g)) {
    if (!/\d/.test(match[1])) continue;
    if (!/^\d+$/.test(match[1])) return fail('UNSUPPORTED_CITATION_FORMAT');
    const number = Number(match[1]);
    if (!Number.isSafeInteger(number) || number < 1 || number > sources.length) return fail('INVALID_INLINE_CITATION');
    citations.push(number);
  }
  const declared = new Set(numbers), inline = new Set(citations);
  if (!inline.size || inline.size !== declared.size || [...inline].some(number => !declared.has(number))) return fail('CITATION_LIST_MISMATCH');
  for (const number of inline) {
    const source = sources[number - 1];
    // Social leads can be attributed, never marked factually verified.
    const tier = evidenceNumber(source?.tier);
    if (![1, 2, 3, 4].includes(tier) || !eligibleWebSource({ ...source, tier: 3 })) return fail('INVALID_CITED_SOURCE');
  }
  return { valid: true, reason: 'REFERENCES_RESOLVE_ONLY', numbers: [...inline], factualAccuracyVerified: false };
}
