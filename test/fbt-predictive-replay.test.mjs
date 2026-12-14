import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runPredictiveReplay } from '../scripts/lib/predictiveReplay.mjs';
const corpus = JSON.parse(readFileSync(new URL('./fixtures/fbt-predictive-v1.json', import.meta.url), 'utf8'));
test('prequential replay uses actual production registration, expiry and scoring gates', () => {
  const r = runPredictiveReplay(corpus);
  assert.equal(r.gatePassed, true); assert.equal(r.cases.length, 11);
  assert.equal(r.predictive.evaluated, 5); assert.equal(r.predictive.expired, 4);
  // Hit rate is 60%, yet this overconfident method loses to the neutral baseline.
  assert.equal(r.predictive.metrics.accuracy, 0.6);
  assert.ok(r.predictive.metrics.brierSkillVsNeutral < 0);
  assert.equal(r.measuresMarketSkill, false); assert.equal(r.financialAuthority, false);
  const overlapping = r.cases.find(c => c.id === 'overlapping-miss');
  assert.equal(overlapping.priorSamples, 0); assert.equal(overlapping.priorProbability, 0.5);
});
test('a wrong gold score fails the replay gate rather than silently accepting the implementation', () => {
  const bad = structuredClone(corpus); bad.expected.accuracy = 1;
  assert.equal(runPredictiveReplay(bad).gatePassed, false);
});
test('empty, duplicate and future replay cases are refused', () => {
  assert.throws(() => runPredictiveReplay({ ...corpus, cases: [] }), /INVALID/);
  assert.throws(() => runPredictiveReplay({ ...corpus, cases: [corpus.cases[0], corpus.cases[0]] }), /INVALID/);
  const future = structuredClone(corpus); future.cases[0].issuedAt = Date.now() + 100000;
  assert.throws(() => runPredictiveReplay(future), /INVALID/);
});
test('repeated replay has deterministic scores and gates despite fresh receipt identifiers', () => {
  const a = runPredictiveReplay(corpus), b = runPredictiveReplay(corpus);
  assert.deepEqual(a.cases, b.cases);
  assert.deepEqual(a.numericChecks, b.numericChecks);
  assert.deepEqual(a.predictive.metrics, b.predictive.metrics);
});
