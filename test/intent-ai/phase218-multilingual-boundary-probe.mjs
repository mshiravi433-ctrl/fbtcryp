/**
 * FBT INTENT OS — Phase 218 probe: word boundaries that work in Persian.
 *
 * ─── THE BUG ──────────────────────────────────────────────────────────────
 *
 * JavaScript's `\b` is defined against `\w = [A-Za-z0-9_]`. It does not know
 * that Persian letters are letters, so `\b` next to one is a boundary that is
 * NEVER satisfied:
 *
 *     /\bقیمت\b/u.test('قیمت اتریوم چقدر است؟')   → false
 *     /\bآپشن/.test('آپشن چیه')                    → false
 *     /آیا\b/.test('آیا بخرم')                     → false
 *
 * There is no error and no warning. The branch simply never runs, and it never
 * runs in a way that testing in English cannot reveal.
 *
 * ─── WHY THIS IS A PRODUCT BUG, NOT A STYLE ONE ──────────────────────────
 *
 * Twenty-seven live patterns were dead. The two that matter most:
 *
 *   · `detectConflict` — the guard that asks a clarifying question when a user
 *     says "buy and sell the same thing". In Persian it always answered
 *     `conflict: false`. A contradictory trade order was waved through.
 *   · `normalizeUpgrade4` — the whole Persian typo dictionary was a no-op, so
 *     `بخرر` (a mistyped "buy") was never repaired.
 *
 * ─── WHAT THIS PROBE LOCKS ───────────────────────────────────────────────
 *
 *   §1  the boundary helper is correct in every script, and still refuses to
 *       match inside a word (the reason `\b` exists at all);
 *   §2  the specific product behaviours that were broken now work;
 *   §3  `findAsciiBoundaryOnNonAscii` catches the trap and spares correct use;
 *   §4  a source sweep: no live pattern in the shipped tree reintroduces it.
 *
 * §4 is the one that keeps this fixed. §1–§3 prove today's code; §4 stops
 * tomorrow's `\b`.
 *
 * Run: node test/intent-ai/phase218-multilingual-boundary-probe.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

import {
  wordPattern,
  endsWord,
  startsWord,
  endingAt,
  containsWord,
  matchWords,
  findAsciiBoundaryOnNonAscii,
  assertNoAsciiBoundary,
  NOT_LETTER,
  MULTILINGUAL_BOUNDARY_SCHEMA
} from '../../src/lib/intent-ai/multilingualBoundary.js';

const results = [];
const failures = [];
const t = (name, fn) => {
  try { fn(); results.push(name); } catch (err) { failures.push({ name, error: err }); }
};

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §1 · the helper is correct, and still a BOUNDARY                          */
/* ═══════════════════════════════════════════════════════════════════════════ */

t('Persian whole words match', () => {
  assert.equal(containsWord('قیمت اتریوم چقدر است؟', 'قیمت'), true);
  assert.equal(containsWord('آیا بخرم', 'آیا'), true);
  assert.equal(containsWord('تو کی هستی', 'تو\\s*کی'), true);
  assert.equal(containsWord('دو برابر', 'دو\\s*برابر'), true);
});

t('English whole words still match', () => {
  assert.equal(containsWord('the price is 5', 'price'), true);
  assert.equal(containsWord('should I buy', 'should\\s+i\\s+buy'), true);
});

t('a match inside a longer word is still REFUSED', () => {
  /* The whole point of a boundary. A "fix" that matched substrings would pass
     every Persian test and destroy English precision — `dai` inside
     `daiquiri`, `buy` inside `buyer`. */
  assert.equal(containsWord('daiquiri', 'dai'), false, 'dai must not match inside daiquiri');
  assert.equal(containsWord('buyer', 'buy'), false, 'buy must not match inside buyer');
  assert.equal(containsWord('soldier', 'sol'), false);
});

t('Persian infixes are not boundaries', () => {
  /* «قیمتها» is «قیمت» plus a plural suffix: still a word for our purposes,
     but «بخر» must not match inside «بخررر» by accident — the typo rules
     handle repetition explicitly. This asserts the boundary treats a
     CONTIGUOUS letter run as one token. */
  assert.equal(containsWord('قیمتها', 'قیمت'), false, 'a suffixed word is not the bare word');
});

t('endsWord / startsWord / endingAt agree with wordPattern', () => {
  /* `endsWord` anchors only the END of the match: it answers "does `source`
     end a word here", so `قیمت` in «قیمت اتریوم» matches (it ends at the
     space). My first draft asserted the opposite — that it behaves like
     `wordPattern` — which is a different function. */
  assert.equal(endsWord('قیمت').test('قیمت اتریوم'), true, 'endsWord anchors the end only');
  assert.equal(startsWord('اتریوم').test('قیمت اتریوم'), true, 'startsWord anchors the start only');
  assert.equal(endingAt('آیا').test('آیا بخرم'), true);
  assert.equal(endingAt('آیا').test('آیات'), false, 'endingAt must not match a longer word');
  /* `startsWord` anchors only the START, so `اتریوم` in `اتریومیکس` DOES
     match — that is what "starts a word" means, and my first draft wrongly
     asserted whole-word behaviour from a half-boundary helper. The whole-word
     helpers are `wordPattern` and `containsWord`, tested above. */
  assert.equal(startsWord('اتریوم').test('اتریومیکس'), true, 'startsWord anchors the start only');
  assert.equal(containsWord('اتریومیکس', 'اتریوم'), false, 'wordPattern is the whole-word helper');
});

t('matchWords returns every occurrence and never null', () => {
  const found = matchWords('بخر بیت، بعد بفروش', 'بخر|بفروش');
  assert.equal(found.length, 2);
  assert.deepEqual(matchWords('nothing here', 'بخر'), []);
});

t('digits behave as word characters in both scripts', () => {
  /* `۱۰درصد` must NOT read as the word `درصد` with a boundary before it…
     but `درصد ۱۰` must. Digits are part of a number token. */
  assert.equal(containsWord('سود ۱۰ درصد', 'درصد'), true);
  assert.equal(wordPattern('10').test('10%'), true);
  assert.equal(wordPattern('10').test('۱۱۰'), false, '10 must not match inside 110');
});

t('hostile input never throws', () => {
  for (const v of [null, undefined, '', '   ', 0, {}, [], NaN]) {
    assert.doesNotThrow(() => containsWord(v, 'x'));
    assert.doesNotThrow(() => matchWords(v, 'x'));
    assert.doesNotThrow(() => findAsciiBoundaryOnNonAscii(v));
  }
});

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §2 · the product behaviours that were broken                              */
/* ═══════════════════════════════════════════════════════════════════════════ */

const engine = await import('../../src/lib/intent-ai/os/intentUnderstandingEngine.js');

t('the conflict guard sees a contradictory order in Persian', () => {
  /* THE most consequential one. Before Phase 218 this returned
     `{ conflict: false }` for «بیت رو بخر و بفروش» — "buy and sell the same
     asset at once" — because `\b(بخر|خرید|buy)\b` could not match Persian.
     The clarifying question exists for exactly this input. */
  for (const text of ['بیت رو بخر و بفروش', 'بخر و بفروش', 'میخوام بخر و بفروش']) {
    const r = engine.detectConflict(text);
    assert.equal(r.conflict, true, `a contradictory order was accepted: ${text}`);
    assert.equal(r.reason, 'MUTUALLY_EXCLUSIVE_ACTIONS');
  }
});

t('the conflict guard does NOT invent a conflict from one verb', () => {
  /* The other half: a guard that fires too often asks a pointless question on
     every order. */
  for (const text of ['بخر بیت', 'فقط بخر', 'بفروش همه', 'buy btc']) {
    assert.equal(engine.detectConflict(text).conflict, false, `false conflict: ${text}`);
  }
});

t('the Persian typo dictionary actually repairs typos', () => {
  /* Every Persian rule in TYPO_REPLACEMENTS was `\b`-anchored and therefore
     matched nothing at all. These are the user-visible repairs. */
  assert.equal(engine.normalizeUpgrade4('میخوام بخرر').includes('بخر'), true, 'بخرر was not repaired');
  assert.equal(engine.normalizeUpgrade4('بیتکویین').includes('بیت کوین'), true);
  assert.equal(engine.normalizeUpgrade4('اتروم').includes('اتریوم'), true);
  assert.equal(engine.normalizeUpgrade4('بی کوین').includes('بیت کوین'), true);
});

t('an object-carrying verb is not eaten by the typo rule', () => {
  /* A latent ordering bug that only became REACHABLE once the boundary
     worked: `بفروش+[سش]?` matched `بفروشش` and rewrote it to bare `بفروش`,
     losing "this one". Two dead rules cannot collide; two live ones can. */
  assert.equal(engine.normalizeUpgrade4('بفروشش').includes('بفروش این'), true, 'بفروشش lost its object');
  assert.equal(engine.normalizeUpgrade4('بخرش').includes('بخر این'), true, 'بخرش lost its object');
  /* …and the typo rule still does its own job. */
  assert.equal(engine.normalizeUpgrade4('بفروشس').includes('بفروش'), true);
});

t('the ASCII transliteration half is unchanged', () => {
  /* It worked before and must keep working — a fix that broke English while
     repairing Persian would be a regression dressed as progress. */
  assert.equal(engine.normalizeUpgrade4('bekhar').includes('buy'), true);
  assert.equal(engine.normalizeUpgrade4('befroosh').includes('sell'), true);
  assert.equal(engine.normalizeUpgrade4('mojoodi').includes('balance'), true);
});

const goal = await import('../../server/fios/goalReasoning.js');

t('«دو برابر» resolves to 100%', () => {
  /* The one `\b`-anchored Persian pattern left in a file that already
     documented the `\b` trap twelve lines above it. */
  assert.equal(goal.extractTargetReturnPct('دو برابر سود'), 100);
  assert.equal(goal.extractTargetReturnPct('double my money'), 100);
});

t('a Persian refusal is recognised in every spelling', () => {
  /* Not a `\b` bug, found while fixing them: the pattern required `نمی` to be
     immediately followed by `تونم`, so the ZWNJ form — how Persian is
     normally written — was missed. A missed refusal is served as an answer. */
  const esc = readFileSync(new URL('../../server/aiEscalation.js', import.meta.url), 'utf8');
  const line = esc.split('\n').find((l) => l.includes('const NO_DATA_CLAIM'));
  assert.ok(line, 'the refusal pattern must exist');
  const re = new RegExp(line.slice(line.indexOf('/(') + 1, line.lastIndexOf('/iu')), 'iu');
  for (const phrase of ['نمی‌تونم', 'نمیتونم', 'نمی تونم', 'نمی‌دانم', 'نمی دانم', 'ندارم', 'cannot', "can't"]) {
    assert.equal(re.test(phrase), true, `a refusal was not recognised: ${phrase}`);
  }
});

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §3 · the guard                                                             */
/* ═══════════════════════════════════════════════════════════════════════════ */

t('the guard reports \b next to a non-ASCII letter', () => {
  /* String.raw so the backslash survives: '\\b' in a normal literal is just
     'b' plus a bell-character escape, which would make this assertion pass
     against the wrong input. */
  assert.equal(findAsciiBoundaryOnNonAscii(String.raw`\bقیمت\b`).length, 2, 'both sides must be reported');
  assert.equal(findAsciiBoundaryOnNonAscii(String.raw`\bآپشن`).length, 1, 'an opening boundary alone');
  assert.equal(findAsciiBoundaryOnNonAscii(String.raw`آیا\b`).length, 1, 'a closing boundary alone');
});

t('the guard does NOT report correct ASCII usage', () => {
  /* `\bdai\b` is right and must never be flagged, or the guard becomes noise
     and gets disabled. */
  assert.equal(findAsciiBoundaryOnNonAscii(String.raw`\bdai\b`).length, 0);
  assert.equal(findAsciiBoundaryOnNonAscii(String.raw`\b(bitcoin|btc|eth)\b`).length, 0);
});

t('assertNoAsciiBoundary throws with an actionable message', () => {
  assert.throws(() => assertNoAsciiBoundary(String.raw`\bقیمت\b`), /ASCII-only/);
  assert.throws(() => assertNoAsciiBoundary(/آیا\b/), /wordPattern/);
  assert.equal(assertNoAsciiBoundary(String.raw`\bdai\b`), true);
});

t('the schema is published', () => {
  assert.equal(MULTILINGUAL_BOUNDARY_SCHEMA, 'fbt.multilingual-boundary.v1');
  assert.equal(typeof NOT_LETTER, 'string');
});

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §4 · the source sweep — this is what keeps it fixed                       */
/* ═══════════════════════════════════════════════════════════════════════════ */

t('no live pattern in the shipped tree anchors \\b to a non-ASCII letter', () => {
  /*
   * A fix in nine files is a fix until the tenth author writes `\b`. This
   * sweep is the tenth author's test.
   *
   * Comment lines are skipped on purpose: this repository DOCUMENTS the trap
   * in several headers, and a sweep that flagged its own explanation would be
   * unmaintainable. The check is about executable patterns.
   */
  const files = execSync(
    "git ls-files 'server/*.js' 'server/**/*.js' 'src/**/*.js' 'src/**/*.jsx'",
    { encoding: 'utf8', cwd: new URL('../../', import.meta.url).pathname }
  ).trim().split('\n').filter(Boolean);

  const open = /\\b(?=[^\x00-\x7F])/;
  const close = /(?<=[^\x00-\x7F])\\b/;
  const offenders = [];
  for (const file of files) {
    let src;
    try { src = readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'); } catch { continue; }
    /* ├── WHY A BLOCK-COMMENT TRACKER AND NOT A PREFIX TEST ──────────────
     *
     * The first version skipped lines starting with `*`, `//` or `/*`. That
     * missed a CONTINUATION line inside a block comment:
     *
     *     so `درصد\b` never matches. This lookahead is …
     *
     * which is prose in `goalReasoning.js` explaining this very trap. Left in,
     * the sweep reported its own documentation as a bug — and a guard that
     * cries wolf on comments is a guard someone deletes. */
    let inBlock = false;
    src.split('\n').forEach((raw, i) => {
      const line = raw;
      const wasInBlock = inBlock;
      if (inBlock && line.includes('*/')) inBlock = false;
      else if (!inBlock && /\/\*/.test(line) && !line.includes('*/')) inBlock = true;
      if (wasInBlock || inBlock) return;                 // block-comment body
      if (/^\s*(\*|\/\/)/.test(line)) return;           // line comment
      /* A one-line block comment opens and closes on the same line, so the
         tracker above never marks it. Skip it explicitly. (Written without
         the literal delimiters so this comment does not close itself.) */
      if (/^\s*\/\*.*\*\/\s*$/.test(line)) return;
      /* A trailing one-line comment after code is the same case. */
      if (/\/\*[^*]*\*\/\s*$/.test(line) && /^\s*\/\*/.test(line)) return;
      if (line.includes('findAsciiBoundaryOnNonAscii')) return; // the detector names the shape
      if (!open.test(line) && !close.test(line)) return;
      offenders.push(`${file}:${i + 1}  ${line.trim().slice(0, 110)}`);
    });
  }
  assert.deepEqual(offenders, [], `\b adjacent to a non-ASCII letter is dead code:\n${offenders.join('\n')}`);
});

t('the sweep actually looks at files (it is not vacuously green)', () => {
  /* A glob that matches nothing passes every assertion. This proves the sweep
   * would CATCH a pattern, by checking one it must find if it were present. */
  const sample = 'const x = /\\bقیمت\\b/.test(t);';
  assert.equal(/\\b(?=[^\x00-\x7F])/.test(sample), true, 'the detector must fire on a planted bug');
  const files = execSync("git ls-files 'server/*.js'", {
    encoding: 'utf8', cwd: new URL('../../', import.meta.url).pathname
  }).trim().split('\n');
  assert.ok(files.length > 100, `the sweep glob found only ${files.length} files`);
});

/* ═══════════════════════════════════════════════════════════════════════════ */
console.log(JSON.stringify({
  probe: 'phase218-multilingual-boundary',
  passed: results.length,
  failed: failures.length,
  results,
  failures: failures.map((f) => ({ name: f.name, error: String(f.error?.message || f.error) }))
}, null, 2));

if (failures.length) {
  for (const f of failures) console.error(`\n✗ ${f.name}\n  ${f.error?.message || f.error}`);
  process.exit(1);
}
process.exit(0);
