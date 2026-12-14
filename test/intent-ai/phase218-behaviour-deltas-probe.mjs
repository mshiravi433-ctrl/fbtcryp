/**
 * FBT INTENT OS — Phase 218 behaviour deltas.
 *
 * ─── WHY A SECOND PROBE FOR THE SAME PHASE ────────────────────────────────
 *
 * `phase218-multilingual-boundary-probe.mjs` proves the boundary helper and
 * sweeps the tree. This one proves something different and narrower: the rows
 * of `docs/PHASE-218-WHAT-CHANGED.md` are true.
 *
 * That document exists because the PR for #878 said "the entire Persian typo
 * dictionary was a no-op" — and one of its twenty-three rules had no `\b` and
 * worked the whole time. The corrected claim is "twenty-two of twenty-three".
 * A wrong claim in a commit message cannot be edited without rewriting
 * history, so it is corrected in a file and ASSERTED here.
 *
 * The table has three kinds of row and all three matter:
 *
 *   · CHANGED     — the behaviour is different after 218. These are the fix.
 *   · ALREADY OK  — the behaviour was right before too. These bound the claim;
 *                   if one starts failing we have broken something, and if one
 *                   silently "starts passing differently" the doc is stale.
 *   · REDUNDANT   — the pattern was dead but the product answer was already
 *                   correct for another reason. Asserting this stops the doc
 *                   from claiming a behaviour fix that did not happen.
 *
 * Run: node test/intent-ai/phase218-behaviour-deltas-probe.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const results = [];
const failures = [];
const t = (name, fn) => {
  try { fn(); results.push(name); } catch (err) { failures.push({ name, error: err }); }
};

const engine = await import('../../src/lib/intent-ai/os/intentUnderstandingEngine.js');
const goal = await import('../../server/fios/goalReasoning.js');
const shape = await import('../../server/aiQuestionShape.js');

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §1 · CHANGED — these are the behaviours Phase 218 actually fixed           */
/* ═══════════════════════════════════════════════════════════════════════════ */

t('CHANGED · a contradictory Persian order is detected', () => {
  /* Before 218: `conflict: false`. `\b(بخر|خرید|buy)\b` cannot match Persian,
     so both halves were false and the guard never fired. */
  const r = engine.detectConflict('بیت رو بخر و بفروش');
  assert.equal(r.conflict, true);
  assert.equal(r.reason, 'MUTUALLY_EXCLUSIVE_ACTIONS');
});

t('CHANGED · «دو برابر» resolves to 100%', () => {
  /* Before 218: `null`. `\bدو\s*برابر\b` in a file that already documented
     the `\b` trap twelve lines above it. */
  assert.equal(goal.extractTargetReturnPct('دو برابر سود'), 100);
});

t('CHANGED · the typo rules that were dead now run', () => {
  /* These three were `\b`-anchored. See §2 for the one that was NOT. */
  assert.equal(engine.normalizeUpgrade4('بخرر'), 'بخر', 'بخرر');
  assert.equal(engine.normalizeUpgrade4('سواپ کنش').includes('سواپ کن این'), true, 'سواپ کنش');
  assert.equal(engine.normalizeUpgrade4('اتروم'), 'اتریوم', 'اتروم');
});

t('CHANGED · a Persian refusal is recognised in every spelling', () => {
  /* Not a `\b` bug. The pattern required «نمی» to be IMMEDIATELY followed by
     «تونم», so the ZWNJ spelling — how Persian is normally written — missed.
     A missed refusal is served to the user as if it were an answer. */
  const src = readFileSync(new URL('../../server/aiEscalation.js', import.meta.url), 'utf8');
  const line = src.split('\n').find((l) => l.includes('const NO_DATA_CLAIM'));
  assert.ok(line, 'the refusal pattern must exist');
  const re = new RegExp(line.slice(line.indexOf('/(') + 1, line.lastIndexOf('/iu')), 'iu');
  for (const phrase of ['نمی\u200cتونم', 'نمیتونم', 'نمی تونم', 'نمی\u200cدانم', 'ندارم', 'لا أستطيع']) {
    assert.equal(re.test(phrase), true, `not recognised: ${phrase}`);
  }
});

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §2 · ALREADY OK — the bounds of the claim                                  */
/* ═══════════════════════════════════════════════════════════════════════════ */

t('ALREADY OK · «بیتکویین» was repaired before Phase 218 too', () => {
  /*
   * THIS IS THE CORRECTION. `[/بیت\s*کویین/g, 'بیت کوین']` has no `\b` on
   * either side, so it worked at 23a4b89f. The PR said the whole dictionary
   * was a no-op; it was twenty-two of twenty-three rules.
   *
   * Asserted as a POSITIVE fact about the rule (it has no `\b`) rather than
   * about history, because history cannot be re-run in a test.
   */
  const src = readFileSync(
    new URL('../../src/lib/intent-ai/os/intentUnderstandingEngine.js', import.meta.url), 'utf8'
  );
  const rule = src.split('\n').find((l) => l.includes('بیت') && l.includes('کویین') && l.includes('replace') === false && l.trim().startsWith('['));
  assert.ok(rule, 'the rule must still exist');
  /* Either it is written without any boundary, or it uses wordPattern — both
     mean "it works". What must never be true is a raw `\b` beside Persian. */
  const hasAsciiBoundary = /\\b(?=[^\x00-\x7F])/.test(rule);
  assert.equal(hasAsciiBoundary, false, `the rule must not use an ASCII boundary: ${rule.trim()}`);
  assert.equal(engine.normalizeUpgrade4('بیتکویین').includes('بیت کوین'), true);
});

t('ALREADY OK · the ASCII transliteration half still works', () => {
  assert.equal(engine.normalizeUpgrade4('bekhar').includes('buy'), true);
  assert.equal(engine.normalizeUpgrade4('mojoodi').includes('balance'), true);
  assert.equal(engine.normalizeUpgrade4('swap').includes('swap'), true);
});

t('ALREADY OK · English conflict detection is unaffected', () => {
  assert.equal(engine.detectConflict('buy and sell btc').conflict, true);
  assert.equal(engine.detectConflict('buy btc').conflict, false);
});

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §3 · REDUNDANT — dead patterns whose product answer was already right      */
/* ═══════════════════════════════════════════════════════════════════════════ */

t('REDUNDANT · the Persian question words were dead patterns but the answer was right', () => {
  /*
   * `\bآپشن`, `\bقرارداد باز`, `\bپوزیشن من` could not match. But other
   * Persian alternatives in the SAME list already classified these as
   * conceptual questions, so no customer-visible outcome changed.
   *
   * The PR described this as a behaviour fix. It was a correctness fix. This
   * assertion records the difference: the answer is `conceptual: true`, and it
   * was `true` before too — so if that ever becomes `false`, it is a NEW
   * regression, not a return to 218's state.
   */
  const f = shape.classifyQuestionShape;
  for (const q of ['آپشن چیه؟', 'قرارداد باز یعنی چی؟', 'پوزیشن من چیه؟']) {
    assert.equal(f(q).signals.conceptual, true, `${q} must classify as conceptual`);
  }
});

t('REDUNDANT · a formal state question is not conceptual', () => {
  /* The other side: turning the patterns on must not make everything
     conceptual. A live-price question is a state question.
   *
   * ─── MEASURED, AND NARROWED DELIBERATELY ──────────────────────────────
   *
   * My first draft asserted this for `قیمت اتریوم چیه؟` (the colloquial
   * "what's the price of ETH?"). It FAILED — that input is classified
   * conceptual. I checked at 23a4b89f and it was classified conceptual there
   * TOO, so it is a pre-existing bug and not something Phase 218 caused:
   *
   *     'قیمت اتریوم چیه؟'        → conceptual: true    (both before and after)
   *     'قیمت اتریوم چقدر است؟'   → conceptual: false   (correct, both)
   *
   * `چیه` is an interrogative that reads as "what IS X" (definitional) while
   * `چقدر است` reads as "how much". So a price question asked colloquially is
   * treated as conceptual — which on the live path means the model answers
   * from knowledge instead of live data.
   *
   * THAT IS A REAL BUG AND IT IS NOT THIS PHASE'S. I am not fixing it inside
   * a phase whose diff is nine files of ``; a fix that arrives in the wrong
   * commit is a fix nobody can find later. It is recorded in
   * docs/PHASE-218-WHAT-CHANGED.md under "found but not fixed" so it is not
   * lost, and this assertion is narrowed to the case that actually holds.
   */
  assert.equal(shape.classifyQuestionShape('قیمت اتریوم چقدر است؟').signals.conceptual, false);
  /* And the known-wrong case is pinned as KNOWN-WRONG, so that the day
     someone fixes it this test tells them the doc is now stale. */
  assert.equal(
    shape.classifyQuestionShape('قیمت اتریوم چیه؟').signals.conceptual,
    true,
    'KNOWN BUG (pre-218) has been fixed — update docs/PHASE-218-WHAT-CHANGED.md'
  );
});

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §4 · the document and the code agree                                       */
/* ═══════════════════════════════════════════════════════════════════════════ */

t('the correction document exists and states the corrected number', () => {
  const doc = readFileSync(new URL('../../docs/PHASE-218-WHAT-CHANGED.md', import.meta.url), 'utf8');
  assert.ok(/twenty-two of twenty-three|22 of 23/i.test(doc), 'the doc must state the corrected count');
  assert.ok(/بیتکویین/.test(doc), 'the doc must name the rule that already worked');
  assert.ok(/too strong/i.test(doc), 'the doc must say the original claim was too strong');
});

/* ═══════════════════════════════════════════════════════════════════════════ */
console.log(JSON.stringify({
  probe: 'phase218-behaviour-deltas',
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
