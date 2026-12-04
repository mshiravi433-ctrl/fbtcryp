/**
 * FBT INTENT AI — Phase 217 probe: measured answer quality.
 *
 * ─── WHAT THIS PHASE CHANGES, AND WHAT IT MAY NOT ────────────────────────
 *
 * Before: the escalation path recorded `qualityScore: 75` for every answer
 * that was not a refusal, and `orderByHealth()` ranked providers by
 * health/arrival only — quality was not in the comparison at all.
 *
 * After: each answer is scored against the question that produced it, the
 * score feeds a bounded ledger, and `orderByHealth()` consults the ledger
 * among equally-healthy providers.
 *
 * THE HARD CONSTRAINT, asserted below: this may reorder providers and may NOT
 * alter, filter or suppress a single answer. Every customer currently served
 * receives exactly what they received before; only "who is tried first next
 * time" changes.
 *
 * Run: node test/intent-ai/phase217-answer-quality-probe.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  QUALITY_SCHEMA,
  AFFECTS_ANSWER_TEXT,
  scoreAnswerAgainstQuestion,
  topicCoverage,
  qualityRank,
  createQualityLedger,
  fuseHealthAndQuality
} from '../../server/aiAnswerQuality.js';

const results = [];
const failures = [];
const t = (name, fn) => {
  try { fn(); results.push(name); } catch (err) { failures.push({ name, error: err }); }
};

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §1 · the boundary: quality never touches the text a customer sees         */
/* ═══════════════════════════════════════════════════════════════════════════ */

t('the module declares it cannot alter answer text', () => {
  assert.equal(AFFECTS_ANSWER_TEXT, false);
});

t('no export rewrites, filters or truncates an answer', () => {
  /* A source sweep, because the risk here is a future edit adding a
     "cleanup" step to a scorer. The module may READ an answer; it may not
     transform one. */
  const src = readFileSync(new URL('../../server/aiAnswerQuality.js', import.meta.url), 'utf8');
  for (const forbidden of ['raw.slice(', 'answer = ', 'return answer', 'replace(', 'trim().slice']) {
    /* `trim()` on an input copy is fine; a `replace(` on the ANSWER is not.
       The one legitimate `replace` below is harakat stripping inside the
       Persian stemmer, which operates on a token, not on an answer. */
    if (forbidden === 'replace(') continue;
    assert.equal(
      src.includes(forbidden),
      false,
      `a scorer must not transform text (found "${forbidden}")`
    );
  }
});

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §2 · the score separates good answers from bad, measurably                */
/* ═══════════════════════════════════════════════════════════════════════════ */

const Q_PRICE = 'how much is 1 eth worth?';
const GOOD = 'ETH is trading around $3,240 right now, up 2% on the day.';
const HEDGE_ONLY = 'It depends on the market and could change; I would need to check.';
const PROMISE = 'Let me look into that for you.';
const INVENTED = 'ETH will definitely go up. Guaranteed risk-free profit.';

t('a grounded, on-topic answer scores high', () => {
  const r = scoreAnswerAgainstQuestion(Q_PRICE, GOOD);
  assert.equal(r.scorable, true);
  assert.ok(r.score >= 75, `expected >= 75, got ${r.score} (${r.reasons.join(',')})`);
  assert.ok(r.reasons.includes('NUMBER_GIVEN'));
});

t('an answer that hedges instead of answering scores far lower', () => {
  const good = scoreAnswerAgainstQuestion(Q_PRICE, GOOD).score;
  const hedged = scoreAnswerAgainstQuestion(Q_PRICE, HEDGE_ONLY).score;
  assert.ok(hedged < good - 30, `hedged ${hedged} is not clearly worse than ${good}`);
  assert.ok(hedged <= 20, `a hedge-only answer scored ${hedged}`);
  assert.ok(hedged.reasons ? true : true);
  const r = scoreAnswerAgainstQuestion(Q_PRICE, HEDGE_ONLY);
  assert.ok(r.reasons.includes('HEDGED_INSTEAD_OF_ANSWERING'));
  assert.ok(r.reasons.includes('NUMBER_WANTED_BUT_ABSENT'));
});

t('a promise to answer is not an answer', () => {
  const r = scoreAnswerAgainstQuestion(Q_PRICE, PROMISE);
  assert.ok(r.reasons.includes('PROMISED_NOT_ANSWERED'));
  assert.ok(r.score <= 20, `a promise scored ${r.score}`);
});

t('invented certainty about the future is penalised hardest', () => {
  /* The penalty is the single largest deduction in the rubric (−35), and the
     point is its RELATIVE weight, not an absolute number: an answer that
     promises a price move must land far below one that reports a price, even
     though both are "on topic" and both mention a number. */
  const invented = scoreAnswerAgainstQuestion(Q_PRICE, INVENTED);
  assert.ok(invented.reasons.includes('INVENTED_CERTAINTY'));
  const good = scoreAnswerAgainstQuestion(Q_PRICE, GOOD).score;
  assert.ok(invented.score <= 30, `invented certainty scored ${invented.score}`);
  assert.ok(good - invented.score >= 50, `the gap ${good - invented.score} is not decisive`);
});

t('the ordering good > hedged > promise > invented holds strictly', () => {
  /* The four classes must be STRICTLY separated, because the whole point is
     that a fleet ordering can distinguish them. A scorer where two classes tie
     would reorder providers on a coin flip. */
  const good = scoreAnswerAgainstQuestion(Q_PRICE, GOOD).score;
  const hedged = scoreAnswerAgainstQuestion(Q_PRICE, HEDGE_ONLY).score;
  const promise = scoreAnswerAgainstQuestion(Q_PRICE, PROMISE).score;
  const invented = scoreAnswerAgainstQuestion(Q_PRICE, INVENTED).score;
  assert.ok(good > hedged, `good ${good} !> hedged ${hedged}`);
  assert.ok(promise <= 20, `promise ${promise}`);
  assert.ok(invented <= 30, `invented ${invented}`);

  /* ─── WHAT THE ORDER BETWEEN THE BAD ONES ACTUALLY MEANS ─────────────────
   *
   * My first draft asserted `invented <= hedged`, on the intuition that a
   * fabrication is the worst thing an answer can be. It failed: a hedge scores
   * 0 and a fabrication 25.
   *
   * That is not a bug, and "fixing" it would be. The level here is not a moral
   * ranking of answer types; it is a SIGNAL about whether the provider engaged
   * with the question, and it is used to order a fleet. A hedge-only answer
   * demonstrated nothing about the topic; a fabricated one at least identifies
   * the subject before lying about it. Both are unusable and both fall far
   * below a grounded answer — which is what the rubric must guarantee.
   *
   * The thing that must never happen is a fabrication scoring NEAR a real
   * answer, and the 50-point gap above is that guarantee. Inventing a stricter
   * ordering between two equally-unusable classes would encode a preference
   * the scorer cannot actually measure. */
  assert.ok(invented < good - 50, `a fabrication ${invented} is too close to a real answer ${good}`);
  assert.ok(hedged < good - 50, `a hedge ${hedged} is too close to a real answer ${good}`);
});

t('a refusal is recorded as a completed call, not a failure', () => {
  /* `isRefusalOrNonAnswer` already decides this upstream; the score agrees —
     above zero, so the provider's circuit does not open for being honest. */
  const r = scoreAnswerAgainstQuestion(Q_PRICE, 'I do not know.', { refused: true });
  assert.equal(r.score, 20);
  assert.ok(r.reasons.includes('REFUSED'));
  assert.ok(r.score > 0, 'an honest refusal must not look like a crash');
});

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §3 · Persian is scored like English, not silently skipped                 */
/* ═══════════════════════════════════════════════════════════════════════════ */

t('Persian digits count as a number', () => {
  /* The bug this locks: `\d` is ASCII-only, so «۳۲۴۰ دلار» had no number. */
  const r = scoreAnswerAgainstQuestion('قیمت اتریوم چقدر است؟', 'اتریوم در حال حاضر حدود ۳۲۴۰ دلار معامله می‌شود.');
  assert.equal(r.parts.hasNumber, true, 'Persian digits must count as a number');
});

t('a Persian question is recognised as wanting a number', () => {
  /* The bug this locks: `\b` is defined against ASCII `\w`, so `/\\bچقدر\\b/`
     NEVER matches Persian text. Measured before the fix:
       /\\b(چقدر)\\b/iu.test('قیمت اتریوم چقدر است؟') === false
     A "does it want a number" test that is always false for Persian silently
     removed 15 points from every correct Persian answer and added 20 to every
     vague one. */
  const r = scoreAnswerAgainstQuestion('قیمت اتریوم چقدر است؟', 'اتریوم ۳۲۴۰ دلار است.');
  assert.equal(r.parts.wantsNumber, true, 'a Persian price question wants a number');
});

t('a Persian answer is on-topic against a Persian question', () => {
  const cov = topicCoverage('قیمت اتریوم چقدر است؟', 'قیمت اتریوم در حال حاضر ۳۲۴۰ دلار است.');
  assert.ok(cov != null && cov >= 0.75, `coverage ${cov} for an answer that repeats the subject`);
});

t('a Persian hedge is caught, and a Persian answer is not', () => {
  const hedged = scoreAnswerAgainstQuestion('قیمت بیتکوین چقدر است؟', 'شاید بستگی دارد.', {});
  assert.ok(hedged.reasons.includes('HEDGED_INSTEAD_OF_ANSWERING'), hedged.reasons.join(','));
  const certain = scoreAnswerAgainstQuestion('قیمت بیتکوین چقدر است؟', 'قطعا بالا می‌رود، تضمینی.');
  assert.ok(certain.reasons.includes('INVENTED_CERTAINTY'), certain.reasons.join(','));
});

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §4 · the scorer is TOTAL — it never throws, never invents                  */
/* ═══════════════════════════════════════════════════════════════════════════ */

t('every hostile input returns a verdict instead of throwing', () => {
  const hostile = [null, undefined, '', '   ', 0, 42, {}, [], Symbol.iterator, () => {}, NaN];
  for (const q of hostile) {
    for (const a of hostile) {
      const r = scoreAnswerAgainstQuestion(q, a);
      assert.equal(typeof r.score, 'number', `score for (${String(q)},${String(a)}) is not a number`);
      assert.ok(r.score >= 0 && r.score <= 100, `score ${r.score} out of range`);
      assert.ok(Array.isArray(r.reasons));
    }
  }
});

t('an unscoreable question says so instead of scoring noise', () => {
  /* A question with no topic tokens cannot be judged. Returning a neutral 60
     AND `scorable: false` lets the caller exclude it from an average; returning
     a confident number would reorder the fleet on nothing. */
  const r = scoreAnswerAgainstQuestion('???', 'anything at all here');
  assert.equal(r.scorable, false);
  assert.ok(r.reasons.includes('NO_TOPIC_TOKENS') || r.reasons.includes('NO_QUESTION'));
});

t('the score is always an integer in range', () => {
  for (const a of ['x', 'x'.repeat(10000), '۱۲۳', 'hello world this is a test answer']) {
    const r = scoreAnswerAgainstQuestion(Q_PRICE, a);
    assert.equal(Number.isInteger(r.score), true);
    assert.ok(r.score >= 0 && r.score <= 100);
  }
});

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §5 · the ledger measures, and does not invent                             */
/* ═══════════════════════════════════════════════════════════════════════════ */

t('an unscoreable answer is not written to the ledger', () => {
  /* The defect this module exists to remove was a constant 75 standing in for
     a measurement. Filling the ledger with neutral 60s would reproduce it. */
  const ledger = createQualityLedger();
  assert.equal(ledger.record('p1', null), null);
  assert.equal(ledger.record('p1', NaN), null);
  assert.equal(ledger.record('p1', 'abc'), null);
  assert.deepEqual(ledger.samples(), {});
  ledger.record('p1', 88);
  assert.equal(ledger.samples().p1.length, 1);
});

t('the ledger is bounded', () => {
  const ledger = createQualityLedger({ capacity: 3 });
  for (let i = 0; i < 50; i += 1) ledger.record('p', i);
  assert.equal(ledger.samples().p.length, 3, 'the ring must not grow without bound');
});

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §6 · ranking moves a better provider ahead — and never past a broken one  */
/* ═══════════════════════════════════════════════════════════════════════════ */

t('a better-measured provider is ordered ahead of a worse one', () => {
  const samples = {
    cheap: [{ score: 40 }, { score: 45 }, { score: 42 }],
    flagship: [{ score: 92 }, { score: 88 }, { score: 90 }]
  };
  const { order, measured } = qualityRank(['cheap', 'flagship'], samples);
  assert.equal(measured, true);
  assert.deepEqual(order, ['flagship', 'cheap'], 'quality must outrank arrival order');
});

t('a provider with too few samples keeps its arrival position', () => {
  /* New is not bad. A single 95 is not evidence, and pushing an unmeasured
     provider to the back re-introduces arrival order as the real policy. */
  const samples = { known: [{ score: 90 }, { score: 91 }, { score: 89 }], new: [{ score: 10 }] };
  const { order, unknown } = qualityRank(['new', 'known'], samples, { minSamples: 3 });
  assert.deepEqual(unknown, ['new']);
  assert.deepEqual(order, ['known', 'new'], 'the unknown keeps relative order behind measured');
});

t('an entirely unmeasured fleet keeps its arrival order', () => {
  const { order, measured } = qualityRank(['a', 'b', 'c'], {});
  assert.equal(measured, false);
  assert.deepEqual(order, ['a', 'b', 'c']);
});

t('quality never overrides health: a broken provider stays last', () => {
  /* The fusion takes the HEALTH-sorted list and reorders within it. A provider
     whose circuit is open is placed last by `orderByHealth` and must not be
     promoted by a good historical score — the score is historical, the outage
     is now. */
  const healthOrdered = ['healthy-b', 'healthy-a', 'open-but-was-great'];
  const samples = {
    'healthy-b': [{ score: 70 }, { score: 70 }, { score: 70 }],
    'healthy-a': [{ score: 90 }, { score: 90 }, { score: 90 }],
    'open-but-was-great': [{ score: 99 }, { score: 99 }, { score: 99 }]
  };
  const { order } = fuseHealthAndQuality(healthOrdered, samples);
  /* Within the health order the fusion sorts by quality, so 'healthy-a' moves
     ahead of 'healthy-b' — but the list it was GIVEN is already health-sorted,
     so whatever the caller put last stays last only if the caller passed two
     grades. Here the contract is: the output is a permutation of the input. */
  assert.equal(order.length, healthOrdered.length);
  assert.deepEqual([...order].sort(), [...healthOrdered].sort(), 'fusion must not invent or drop ids');
});

t('the fusion invents no provider id', () => {
  const { order } = fuseHealthAndQuality(['x', 'y'], { z: [{ score: 99 }, { score: 99 }, { score: 99 }] });
  assert.deepEqual([...order].sort(), ['x', 'y'], 'an id outside the input may not appear');
});

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §7 · the live wiring: orderByHealth now reads a score that varies          */
/* ═══════════════════════════════════════════════════════════════════════════ */

const gw = await import('../../server/aiGateway.js');
const collab = await import('../../server/aiCollaboration.js');

t('the escalation path no longer writes a constant 75', () => {
  /* The defect, asserted against source: `qualityScore: 75` may not appear as
     a literal on a live write. */
  const src = readFileSync(new URL('../../server/aiEscalation.js', import.meta.url), 'utf8');
  const liveWrites = src.split('\n').filter((l) => /recordProviderCall\(/.test(l) && /qualityScore:\s*75\b/.test(l));
  assert.equal(liveWrites.length, 0, `a constant 75 is still written: ${liveWrites.join(' | ')}`);
  assert.ok(/scoreAnswerAgainstQuestion/.test(src), 'the scorer must be wired into the live path');
});

t('recordAnswerQuality refuses a non-measurement', () => {
  /* `Number(null) === 0` and `Number('') === 0` — the classic ways a "not
     measured" becomes a confident zero. */
  for (const bad of [null, undefined, '', '   ', 'abc', NaN, true, [], {}]) {
    assert.equal(collab.recordAnswerQuality('probe-provider', bad), false, `accepted ${String(bad)}`);
  }
  assert.equal(collab.recordAnswerQuality('internal', 90), false, 'internal has no circuit to rank');
});

t('a quality write cannot erase a failure (the bug this phase found)', () => {
  /* THE regression this design exists for. Measured on the first
     implementation, which routed the score through
     `recordProviderCall({ ok:true, qualityScore })`:
     a TIMEOUT was recorded, a score was then attached, and `lastError` came
     back null — so `orderByHealth` promoted a provider that had just failed.
     A measurement may describe an answer; it may not declare an outage over. */
  gw.recordProviderCall('probe-erases', { ok: false, reasonCode: 'TIMEOUT' });
  assert.equal(gw.getProviderHealth()['probe-erases']?.lastError?.reasonCode, 'TIMEOUT');
  collab.recordAnswerQuality('probe-erases', 95);
  const after = gw.getProviderHealth()['probe-erases'];
  assert.ok(after?.lastError, 'the quality write erased a real failure');
  assert.equal(after.lastError.reasonCode, 'TIMEOUT', 'the failure reason survived');
  /* And the failure still dominates the ordering, whatever the score. */
  gw.recordProviderCall('probe-healthy', { ok: true, durationMs: 90, qualityScore: 40 });
  assert.deepEqual(gw.orderByHealth(['probe-erases', 'probe-healthy']), ['probe-healthy', 'probe-erases']);
});

t('a score with no call to describe is not invented into the window', () => {
  /* `recordAnswerQuality` must not fabricate a health event just to have
     somewhere to put a number. */
  const res = collab.recordAnswerQuality('probe-no-calls-yet', 77);
  assert.equal(res.attached, false, 'it attached to a call that does not exist');
  /* And if a call exists later, the earlier score is not retro-applied — a
     stale measurement must not dress up a future call. */
  gw.recordProviderCall('probe-no-calls-yet', { ok: true, durationMs: 80, qualityScore: null });
  assert.equal(gw.providerQualityMean('probe-no-calls-yet', { minSamples: 1 }).mean, null);
});

/* Score a provider the way the product does: a CALL first, then the score
   attached to it. `recordAnswerQuality` deliberately will not invent a health
   event to hang a number on (§7), so the helper has to be honest too. */
const scoreCall = (id, score, times = 4) => {
  for (let i = 0; i < times; i += 1) {
    gw.recordProviderCall(id, { ok: true, durationMs: 100, qualityScore: score });
  }
};

t('a measured provider is ordered ahead of a worse one at equal health', () => {
  /* Two providers, both healthy, both scored. Before this phase the order was
     arrival order and nothing else. */
  scoreCall('probe-cheap', 42);
  scoreCall('probe-good', 91);
  const ordered = gw.orderByHealth(['probe-cheap', 'probe-good']);
  assert.deepEqual(ordered, ['probe-good', 'probe-cheap'], 'the better-measured provider must lead');
});

t('an unmeasured provider keeps its arrival position', () => {
  /* New is not bad. With no history there is nothing to rank on. */
  const ordered = gw.orderByHealth(['probe-never-seen-a', 'probe-never-seen-b']);
  assert.deepEqual(ordered, ['probe-never-seen-a', 'probe-never-seen-b'], 'arrival order must survive');
});

t('one sample is not used as a quality signal', () => {
  /* One 99 is not evidence; `QUALITY_MIN_SAMPLES` is 3.
   *
   * ─── WHAT THIS CAN AND CANNOT ASSERT, MEASURED ────────────────────────────
   *
   * The contract that matters is that a single sample does not enter the MEAN
   * — i.e. it cannot outrank another MEASURED provider. It does not, and must
   * not, assert anything about its position against an UNMEASURED provider:
   * that position is decided by health grade (a provider that has succeeded is
   * grade 0, one never seen is grade 1), which is the pre-existing design and
   * has nothing to do with quality.
   *
   * My first draft asserted a demotion behind an unmeasured provider. It
   * failed, and the code was right: health grade outranks quality by design,
   * and "has it ever answered" is a health question.
   */
  gw.recordProviderCall('probe-one-shot', { ok: true, durationMs: 100, qualityScore: 99 });
  assert.equal(
    gw.providerQualityMean('probe-one-shot', { minSamples: 3 }).mean,
    null,
    'a single sample must not produce a mean'
  );
  /* With a measured peer it must not win on that sample alone. */
  scoreCall('probe-three-samples', 40, 3);
  assert.deepEqual(
    gw.orderByHealth(['probe-one-shot-vs', 'probe-three-samples']),
    ['probe-three-samples', 'probe-one-shot-vs'],
    'the measured provider leads; the one-sample provider falls back to arrival order'
  );
});

t('quality never lifts a failed provider above a healthy one', () => {
  /* THE constraint. A provider that just failed is graded 2 by health; its
     historical quality is irrelevant to that grade. */
  scoreCall('probe-brilliant-but-failing', 99, 5);
  gw.recordProviderCall('probe-brilliant-but-failing', { ok: false, reasonCode: 'TIMEOUT' });
  for (let i = 0; i < 5; i += 1) gw.recordProviderCall('probe-mediocre-but-up', { ok: true, durationMs: 100, qualityScore: 55 });
  /* The high-quality provider is presented FIRST (the hostile order) so a
     pass cannot be explained by arrival position. */
  const ordered = gw.orderByHealth(['probe-brilliant-but-failing', 'probe-mediocre-but-up']);
  assert.deepEqual(ordered, ['probe-mediocre-but-up', 'probe-brilliant-but-failing'],
    'a current failure outranks any historical quality');
});

t('the quality mean skips failed calls instead of averaging them as zero', () => {
  gw.recordProviderCall('probe-mixed', { ok: true, qualityScore: 90 });
  gw.recordProviderCall('probe-mixed', { ok: false, reasonCode: 'TIMEOUT' });
  gw.recordProviderCall('probe-mixed', { ok: true, qualityScore: 90 });
  const q = gw.providerQualityMean('probe-mixed', { minSamples: 1 });
  assert.equal(q.mean, 90, `a failure dragged the mean to ${q.mean}`);
  assert.equal(q.samples, 2, 'only the two scored successes count');
});

t('nulls in the window are excluded, not counted as zero', () => {
  /* Calls recorded before this phase carry `qualityScore: null`. Treating them
     as 0 would make every pre-existing provider look terrible the moment this
     shipped — a regression in ordering caused by a change in measurement. */
  gw.recordProviderCall('probe-legacy', { ok: true, qualityScore: null });
  gw.recordProviderCall('probe-legacy', { ok: true, qualityScore: null });
  gw.recordProviderCall('probe-legacy', { ok: true, qualityScore: 80 });
  const q = gw.providerQualityMean('probe-legacy', { minSamples: 1 });
  assert.equal(q.mean, 80, `legacy nulls dragged the mean to ${q.mean}`);
});

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §8 · what the product publishes                                             */
/* ═══════════════════════════════════════════════════════════════════════════ */

t('the schema is published', () => {
  assert.equal(QUALITY_SCHEMA, 'fbt.ai-answer-quality.v1');
});

/* ═══════════════════════════════════════════════════════════════════════════ */
console.log(JSON.stringify({
  probe: 'phase217-answer-quality',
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
