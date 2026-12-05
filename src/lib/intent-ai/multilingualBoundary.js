/**
 * FBT INTENT OS — Phase 218: a word boundary that works in every language the
 * product ships in.
 *
 * ─── THE BUG THIS EXISTS TO REMOVE ────────────────────────────────────────
 *
 * JavaScript's `\b` is defined against `\w`, and `\w` is `[A-Za-z0-9_]`. It
 * has no idea that Persian letters are letters. Measured, on this repository:
 *
 *     /\bprice\b/i.test('the price is 5')                  → true
 *     /\bقیمت\b/u.test('قیمت اتریوم چقدر است؟')            → FALSE
 *     /\bآپشن/.test('آپشن چیه')                            → false
 *     /آیا\b/.test('آیا بخرم')                             → false
 *     /\bدو\s*برابر\b/.test('دو برابر')                    → false
 *
 * `\b` before a Persian letter is a boundary that is never satisfied, so a
 * pattern written that way does not degrade — it matches NOTHING, in either
 * direction, forever. There is no error and no warning; the branch simply
 * never runs.
 *
 * ─── HOW BAD IT ACTUALLY IS ───────────────────────────────────────────────
 *
 * A scan of the tree found 27 live `\b`-against-Persian patterns. They were
 * not cosmetic. Among them:
 *
 *   · `intentUnderstandingEngine.js` — 22 of the 23 Persian typo rules
 *     (`بخرر`→`بخر`, `سواپ کنش`→…, `اتروم`→`اتریوم`) were no-ops because they
 *     were `\b`-anchored. NOT all 23: `[/بیت\s*کویین/g, …]` has no `\b` and
 *     worked the whole time. The first draft of this header said "the ENTIRE
 *     dictionary", which was wrong — see docs/PHASE-218-WHAT-CHANGED.md for
 *     the measured row-by-row correction.
 *   · `goalReasoning.js` — `دو برابر` (double) never resolved.
 *   · `aiQuestionShape.js` — `\bآپشن` / `\bقرارداد باز` could not match. These
 *     were REDUNDANT in outcome: other Persian alternatives in the same list
 *     already classified those questions correctly, so no customer-visible
 *     answer changed. A correctness fix, not a behaviour fix.
 *   · `intentKinds.js` — `آیا` (whether) never marked a non-imperative
 *     question, which is exactly the guard that stops a question from being
 *     read as an order to trade.
 *   · `socialIntent.js` — `تو کی هستی` never recognised as small talk.
 *
 * ─── WHY A MODULE RATHER THAN A FIX IN EACH FILE ─────────────────────────
 *
 * `server/fios/goalReasoning.js` already contained the correct idea — a
 * `NOT_LETTER` lookahead with a comment explaining the `\b` trap — applied to
 * six of its patterns and not the seventh. One file knowing the rule is how it
 * stays a bug: the next author writes `\b` because that is what everyone
 * writes. This module is the rule in one place, plus `assertNoAsciiBoundary`
 * so a pattern that reintroduces the trap fails a test instead of going quiet.
 *
 * ─── WHAT IT IS NOT ───────────────────────────────────────────────────────
 *
 * Not a \b replacement for ASCII-only patterns. `/\bdai\b/` is correct and
 * must stay: it should not match "daiquiri". The helpers here are for text
 * that can be Persian, Arabic, English, or (usually) a mix of all three in one
 * sentence — which is what the product actually receives.
 */

/* A "letter" in the sense that matters: anything that can be part of a word in
   a language we serve. Digits are deliberately included so `۵` and `5` both
   end a word, and so `۱۰درصد` is still understood. */
/*
 * ─── DOUBLED BACKSLASH, ON PURPOSE ────────────────────────────────────────
 *
 * This string is interpolated into `new RegExp(...)`, so it must contain a
 * LITERAL backslash followed by `p` — i.e. the two characters `\` and `p`.
 * In a normal (non-raw) string literal that is written `\\p`.
 *
 * The first version of this file had `'\p{L}\p{N}'`. `\p` is not a valid
 * escape in a string literal, so it degrades to a plain `p` — the class became
 * `[p{L}p{N}]`, and every boundary check silently stopped working on Persian
 * while still passing on ASCII (where the alternatives happen to be bounded by
 * spaces anyway). Measured:
 *
 *     /(?:آیا)(?!\p{L})/u.test('آیات')   → false   correct
 *     new RegExp('(?:آیا)' + '(?!p{L})') → true    broken
 *
 * This is the same class of bug as the one the module exists to fix: a
 * regex-adjacent string that looks right and matches wrong. The probe now
 * asserts the boundary refuses to match inside a longer word, which is what
 * caught it.
 */
const LETTER_CLASS = '\\p{Alphabetic}\\p{Nd}';

/** Lookbehind: start of string, or a character that cannot continue a word. */
export const BOUNDARY_OPEN = `(?<=^|[^${LETTER_CLASS}])`;

/** Lookahead: end of string, or a character that cannot continue a word. */
export const BOUNDARY_CLOSE = `(?=$|[^${LETTER_CLASS}])`;

/**
 * Wrap an alternation in Unicode-aware boundaries and return a RegExp.
 *
 * This is the function to reach for when a pattern must match a whole word in
 * text that may be Persian, Arabic, Cyrillic or Latin.
 *
 * @param {string} source  regex source, WITHOUT leading/trailing \b
 * @param {string} [flags] defaults to 'iu'
 */
export function wordPattern(source, flags = 'iu') {
  return new RegExp(`${BOUNDARY_OPEN}(?:${source})${BOUNDARY_CLOSE}`, flags);
}

/**
 * Only the CLOSING boundary: "…starts with X and X ends a word".
 *
 * Needed because a lookbehind at position 0 is not always what a caller wants
 * (a prefix pattern like `^آپشن` would double-anchor), and because Safari only
 * shipped lookbehind in 16.4 — the closing form is portable everywhere.
 */
export function endsWord(source, flags = 'iu') {
  return new RegExp(`(?:${source})${BOUNDARY_CLOSE}`, flags);
}

/** Only the OPENING boundary. */
export function startsWord(source, flags = 'iu') {
  return new RegExp(`${BOUNDARY_OPEN}(?:${source})`, flags);
}

/**
 * The Persian-aware "not followed by another letter" lookahead, as a string,
 * for callers that build patterns with `new RegExp` and template literals
 * (the shape `goalReasoning.js` already uses).
 *
 * Kept as a string export so `new RegExp(``...``)` composition keeps working;
 * `endingAt` is the RegExp equivalent.
 */
export const NOT_LETTER = `(?![${LETTER_CLASS}])`;

/** `source` followed by a word end — the portable, lookbehind-free form. */
export function endingAt(source, flags = 'iu') {
  return new RegExp(`(?:${source})${NOT_LETTER}`, flags);
}

/**
 * Does `text` contain `source` as a whole word, in any of our scripts?
 * A convenience so callers do not open-code the RegExp.
 */
export function containsWord(text, source, flags = 'iu') {
  return wordPattern(source, flags).test(String(text ?? ''));
}

/**
 * Find every whole-word match of `source`. Same contract as `String.matchAll`
 * but with the correct boundary. Returns an array (never null) so a caller can
 * iterate without a guard.
 */
export function matchWords(text, source, flags = 'giu') {
  return [...String(text ?? '').matchAll(wordPattern(source, flags))];
}

/* ── the guard ──────────────────────────────────────────────────────────── */

/**
 * Detect `\b` that is adjacent to a non-ASCII letter — the trap.
 *
 * Returns the offending fragments. Used by the probe, and usable by a lint
 * step: a pattern like `\bقیمت\b` is not a style issue, it is dead code that
 * looks alive.
 *
 * `\b` between two ASCII classes (`\bdai\b`) is CORRECT and is not reported.
 */
export function findAsciiBoundaryOnNonAscii(source) {
  const text = String(source ?? '');
  const out = [];
  /* `\b` immediately followed by a non-ASCII letter… */
  const open = /\\b(?=[^\x00-\x7F])/g;
  /* …or immediately preceded by one. */
  const close = /(?<=[^\x00-\x7F])\\b/g;
  for (const m of text.matchAll(open)) {
    out.push({ at: m.index, kind: 'open', excerpt: text.slice(Math.max(0, m.index - 12), m.index + 18) });
  }
  for (const m of text.matchAll(close)) {
    out.push({ at: m.index, kind: 'close', excerpt: text.slice(Math.max(0, m.index - 18), m.index + 12) });
  }
  return out;
}

/** Throws with a useful message when a pattern carries the trap. */
export function assertNoAsciiBoundary(pattern, label = 'pattern') {
  const found = findAsciiBoundaryOnNonAscii(pattern instanceof RegExp ? pattern.source : pattern);
  if (found.length) {
    const detail = found
      .map((f) => `  ${f.kind} \`\\b\` near: ${f.excerpt.replace(/\n/g, ' ')}`)
      .join('\n');
    throw new Error(
      `${label}: \\b is ASCII-only and can never match next to a non-ASCII letter.\n` +
      `Use wordPattern()/endsWord()/NOT_LETTER instead.\n${detail}`
    );
  }
  return true;
}

export const LANGUAGES_WITH_WORD_BOUNDARIES = Object.freeze([
  'en', 'fa', 'ar', 'ur', 'ru', 'es', 'fr', 'pt', 'tr', 'hi', 'id', 'zh'
]);

export const MULTILINGUAL_BOUNDARY_SCHEMA = 'fbt.multilingual-boundary.v1';
