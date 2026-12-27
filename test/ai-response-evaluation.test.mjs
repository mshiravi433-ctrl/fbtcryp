import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluateResponseContract } from '../server/aiResponseContractEvaluation.js';
const corpus = () => JSON.parse(readFileSync(new URL('./fixtures/ai-response-contract-v1.json', import.meta.url), 'utf8'));
test('versioned response contract gold passes without claiming model intelligence or live accuracy', () => {
  const out = evaluateResponseContract(corpus());
  assert.equal(out.total, 20); assert.equal(out.passed, 20); assert.equal(out.gatePassed, true);
  assert.equal(out.liveModelQualityMeasured, false); assert.equal(out.factualAccuracyEstablished, false);
  assert.equal(out.generalIntelligenceEstablished, false);
});
test('a broken extractor cannot get a passing grade', () => {
  const out = evaluateResponseContract(corpus(), { extract: () => 'always the same answer' });
  assert.equal(out.gatePassed, false); assert.ok(out.failed > 0);
});
test('a changed gold answer fails instead of learning expectations from production output', () => {
  const input = corpus(); input.cases[0].expectText = 'different';
  assert.equal(evaluateResponseContract(input).gatePassed, false);
});
for (const mutate of [
  value => { value.cases.push(value.cases[0]); },
  value => { value.cases[0].expectError = 'ANY_ERROR'; },
  value => { value.cases[0].kind = 'unknown'; },
  value => { value.cases = []; },
]) test('invalid corpus cannot silently weaken the release gate', () => {
  const input = corpus(); mutate(input); assert.throws(() => evaluateResponseContract(input), /INVALID/);
});
