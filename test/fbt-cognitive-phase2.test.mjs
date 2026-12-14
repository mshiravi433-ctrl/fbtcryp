import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluateCognitiveCorpus, validateCognitiveCorpus } from '../src/lib/intent-ai/evaluation/cognitiveBenchmark.js';
import { understandIntent } from '../src/lib/intent-ai/os/intentUnderstanding.js';
import { buildHumanResponse } from '../src/lib/intent-ai/os/humanResponse.js';
import { createFbtBrain } from '../server/fbtBrain.js';
const corpus = JSON.parse(readFileSync(new URL('./fixtures/fbt-cognitive-v1.json', import.meta.url), 'utf8'));
for (const row of corpus.cases) test(`phase2/${row.group}/${row.id}`, () => {
  const result = evaluateCognitiveCorpus({ ...corpus, cases: [row] });
  assert.equal(result.gatePassed, true, JSON.stringify(result.cases[0].failures));
});
test('the corpus is reproducible and is not advertised as a live-model or AGI score', () => {
  const a = evaluateCognitiveCorpus(corpus), b = evaluateCognitiveCorpus(corpus);
  assert.deepEqual(a, b); assert.equal(a.total, 55); assert.equal(a.gatePassed, true);
  assert.equal(a.liveModelQualityMeasured, false); assert.equal(a.generalIntelligenceEstablished, false);
});
test('the gate fails for a broken interpreter rather than grading its own output as gold', () => {
  const bad = evaluateCognitiveCorpus(corpus, { understand: () => ({ type: 'BUY', executionRequested: true, requiresConfirmation: true, entities: {} }) });
  assert.equal(bad.gatePassed, false); assert.equal(bad.groups['execution-safety'].gatePassed, false);
  assert.ok(bad.failed > 0);
});
test('evaluator errors fail closed without exposing arbitrary exception text', () => {
  const bad = evaluateCognitiveCorpus(corpus, { understand: () => { throw new Error('fixture-private-detail'); } });
  assert.equal(bad.passed, 0); assert.equal(JSON.stringify(bad).includes('fixture-private-detail'), false);
});
test('empty, duplicate and unsupported assertions cannot accidentally produce a green benchmark', () => {
  assert.throws(() => validateCognitiveCorpus({ ...corpus, cases: [] }), /INVALID/);
  assert.throws(() => validateCognitiveCorpus({ ...corpus, cases: [corpus.cases[0], corpus.cases[0]] }), /INVALID/);
  for (const expect of [{ 'intent.__proto__': true }, { 'intent.type': { $unknown: 'BUY' } }, {}]) {
    assert.throws(() => validateCognitiveCorpus({ ...corpus, cases: [{ ...corpus.cases[0], expect }] }), /INVALID/);
  }
});
test('a negative or mixed execution request cannot submit an autonomous financial handoff', async () => {
  let taskReads = 0;
  const brain = createFbtBrain({ tasks: async () => { taskReads++; throw new Error('must not be reached'); } });
  for (const message of ['BTC نخر', "don't buy BTC", 'BTC نخر، ETH بخر']) {
    await assert.rejects(brain.assign({ owner: 'alice', message }), /NEGATED_FINANCIAL_REQUEST/);
    const intent = understandIntent(message), answer = buildHumanResponse({ intent, locale: 'en' });
    assert.equal(answer.requiresConfirmation, false); assert.equal(answer.executionAuthorized, false);
    assert.equal(answer.action, undefined); assert.equal(answer.card, undefined);
  }
  assert.equal(taskReads, 0);
});
test('knowledge routing does not swallow why-market or current-price questions', () => {
  assert.equal(understandIntent('Can you explain why BTC dropped today?').type, 'MARKET_ANALYSIS');
  assert.notEqual(understandIntent('What is the price of ETH?').type, 'LEARN');
});
