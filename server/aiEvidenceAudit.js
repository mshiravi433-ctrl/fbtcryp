/**
 * FBT AI — NUMERIC EVIDENCE AUDIT (the "unsourced number" check)
 * ---------------------------------------------------------------------------
 * A model can be fluent, well-grounded in prose, and still invent the one
 * number that decides the answer: a support level, a yield, a fee, a price.
 * The collaboration engine already verifies STRUCTURED claims (`verifyClaims`),
 * but a number that never made it into the `claims` array was invisible.
 *
 * This module closes that gap deterministically — no model call, no guessing:
 *
 *   1. read every meaningful number in the draft answer (Persian/Arabic digits,
 *      thousands separators, decimals, percentages);
 *   2. build the corpus of numbers the draft was ALLOWED to use (tool context,
 *      fresh allowlisted observations, verified knowledge and attributed web snippets);
 *   3. report the ones that appear nowhere.
 *
 * The report is fed to the adversarial reviewer as a MUST-FIX list and is
 * published in the reply metadata. It does NOT rewrite the text: an automatic
 * mask would delete legitimate computed ratios (fees, P&L, differences), and a
 * wrong deletion is worse than a flagged number.
 *
 * Thresholds are deliberate: 1–2 digit integers without a percent sign are excluded because they are
 * almost always list indices, counts or prose ("2 scenarios"), and flagging
 * them would train the reviewer to ignore the report. From 100 upward, and for
 * any decimal/percentage, a number is expected to have a source.
 * Model analyses and conversation history are never evidence.
 */

import { collectNumericEvidence } from './aiEvidenceProvenance.js';

export const EVIDENCE_AUDIT_SCHEMA = 'fbt.ai-evidence-audit.v2';

const PERSIAN_DIGITS = /[\u06F0-\u06F9]/g;
const ARABIC_DIGITS = /[\u0660-\u0669]/g;

/** Convert Persian/Arabic-Indic digits to ASCII, leaving everything else. */
export function normalizeDigits(text) {
  return String(text ?? '')
    .replace(PERSIAN_DIGITS, (d) => String(d.charCodeAt(0) - 0x06F0))
    .replace(ARABIC_DIGITS, (d) => String(d.charCodeAt(0) - 0x0660));
}

/**
 * Meaningful numeric tokens in a piece of text.
 * Returns signed numeric values with percent-vs-number units.
 */
export function extractNumbers(text) {
  const normalized = normalizeDigits(text).replace(/−/g, '-');
  // No ordinary-space grouping: "100 200" may be two distinct readings.
  const re = /(?<![\p{L}\d.])([+-]?(?:\d{1,3}(?:[,\u066C\u060C'’\u00A0]\d{3})+|\d+)(?:[.\u066B]\d+)?)([ \t]*[%\u066A])?(?![\p{L}\d])/gu;
  const out = [], seen = new Set();
  let match;
  while ((match = re.exec(normalized)) !== null) {
    const cleaned = match[1].replace(/[,\u066C\u060C'’\u00A0]/g, '').replace(/\u066B/g, '.');
    const value = Number(cleaned), unit = match[2] ? 'percent' : 'number';
    if (!Number.isFinite(value)) continue;
    if (Math.abs(value) < 100 && !cleaned.includes('.') && unit !== 'percent') continue;
    const key = `${value}:${unit}`;
    if (seen.has(key)) continue;
    seen.add(key); out.push({ token: match[0].trim(), value, unit });
  }
  return out;
}

/** Numeric presence is NOT claim verification. Analyst prose, prior replies,
 * summaries and arbitrary context numbers must never source themselves. */
export function buildEvidenceCorpus(input = {}, options = {}) {
  return normalizeDigits(collectNumericEvidence(input, options).corpus);
}

/**
 * Audit one answer against a corpus.
 * @returns {{schema:string, checked:number, unsourced:Array<{token:string,value:number}>, sourced:number, clean:boolean}}
 */
export function auditNumbers(answer, corpus) {
  const numbers = extractNumbers(answer);
  const corpusNumbers = new Set(extractNumbers(corpus).map((n) => `${n.value}:${n.unit}`));
  const unsourced = numbers.filter((n) => !corpusNumbers.has(`${n.value}:${n.unit}`));
  return {
    schema: EVIDENCE_AUDIT_SCHEMA,
    checked: numbers.length,
    scope: 'numeric-presence-only',
    factualAccuracyVerified: false,
    sourced: numbers.length - unsourced.length,
    unsourced,
    clean: unsourced.length === 0
  };
}

/**
 * A reviewer-facing block. Empty string when there is nothing to fix, so the
 * review prompt is byte-identical to before on a clean draft.
 */
export function renderUnsourcedBlock(audit) {
  if (!audit || !Array.isArray(audit.unsourced) || !audit.unsourced.length) return '';
  const list = audit.unsourced.slice(0, 8).map((n) => n.token).join(' · ');
  return `UNSOURCED NUMBERS — these do not appear anywhere in the evidence. Remove them, recompute them from the evidence, or write that the figure is not readable. User-supplied inputs may be restated explicitly as user inputs, and derived quantities must state their calculation; neither is a live observation. This is a numeric-presence check, not factual verification:\n${list}`;
}
