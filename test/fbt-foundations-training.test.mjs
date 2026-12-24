import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fitFoundationModel, predictFoundation, normalizeFoundationText } from '../server/fbtFoundationsModel.js';
import { answerFoundationQuestion } from '../server/fbtFoundationTutor.js';
import { FOUNDATION_LESSONS } from '../server/fbtFoundationLessons.js';
import { evaluateFoundationCorpus } from '../src/lib/intent-ai/evaluation/foundationBenchmark.js';
import { evaluateLocalFirst } from '../server/aiLocalFirstGate.js';
import { runCollaborativeAnalysis } from '../server/aiCollaboration.js';
const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const training = read('../training/fbt-foundations-v1.json');
const model = read('../server/models/fbt-foundations-v1.json');
const evaluation = read('./fixtures/fbt-foundations-evaluation-v1.json');
const development = read('./fixtures/fbt-foundations-development-v1.json');

test('72 synthetic examples really fit the checked-in deterministic model on CPU', () => {
  assert.equal(training.examples.length, 72);
  assert.deepEqual(fitFoundationModel(training), model);
  assert.deepEqual([...new Set(training.examples.map((e) => e.label))].sort(), Object.keys(FOUNDATION_LESSONS).sort());
  assert.equal(model.trainingExamples, 72);
  for (const example of training.examples) assert.equal(predictFoundation(example.text, model).label, example.label, example.text);
});
test('evaluation and development wording is absent from fitting data', () => {
  const trained = new Set(training.examples.map((r) => normalizeFoundationText(r.text)));
  for (const corpus of [development, evaluation]) {
    for (const text of [...corpus.positive.map((r) => r.text), ...corpus.negative]) assert.equal(trained.has(normalizeFoundationText(text)), false, text);
  }
});
test('classification uses learned example vectors, not just the educational anchors', () => {
  const swapped = structuredClone(model);
  for (const e of swapped.examples) e.label = e.label === 'compound-growth' ? 'real-return' : e.label === 'real-return' ? 'compound-growth' : e.label;
  assert.equal(predictFoundation('Explain compound interest', model).label, 'compound-growth');
  assert.equal(predictFoundation('Explain compound interest', swapped).label, 'real-return');
  assert.equal(predictFoundation('Explain compound interest', { ...model, examples: [] }).label, null);
});
test('model rejects duplicate and invalid training examples', () => {
  assert.throws(() => fitFoundationModel({}), /INVALID/);
  assert.throws(() => fitFoundationModel({ ...training, examples: [training.examples[0], training.examples[0]] }), /INVALID/);
  assert.throws(() => fitFoundationModel({ ...training, examples: [{ text: 'hello', label: '__proto__' }] }), /INVALID/);
  assert.equal(predictFoundation('x'.repeat(401), model).label, null);
});
for (const [name, corpus] of [['development', development], ['release evaluation', evaluation]]) {
  test(`${name}: zero incorrect accepted labels and zero out-of-scope accepts`, () => {
    const report = evaluateFoundationCorpus(corpus, answerFoundationQuestion);
    assert.equal(report.gatePassed, true, JSON.stringify(report));
    assert.equal(report.wrong, 0);
    assert.equal(report.falseAccepts, 0);
    assert.equal(report.liveModelQualityMeasured, false);
    assert.equal(report.generalIntelligenceEstablished, false);
  });
}
test('grader cannot turn abstention, exceptions or a broken tutor into a success', () => {
  for (const answer of [() => ({ used: false }), () => ({ used: true, answer: 'wrong' }), () => { throw new Error('private detail'); }]) {
    const report = evaluateFoundationCorpus(evaluation, answer);
    assert.equal(report.gatePassed, false);
    assert.equal(JSON.stringify(report).includes('private detail'), false);
  }
  assert.throws(() => evaluateFoundationCorpus({ positive: [], negative: [] }, () => ({})), /INVALID/);
});
test('lesson responses are bilingual, attributed, static and have no financial authority', () => {
  for (const [label, en, fa] of [
    ['compound-growth', 'What is compound interest?', 'سود مرکب چیست؟'],
    ['loss-recovery', 'What is percentage loss recovery?', 'درصد جبران ضرر چیست؟'],
    ['real-return', 'Explain nominal versus real return', 'تفاوت سود اسمی و سود واقعی چیست؟'],
    ['expected-value', 'What is expected value?', 'امید ریاضی چیست؟'],
    ['correlation-causation', 'What is correlation versus causation?', 'همبستگی با علیت چه تفاوتی دارد؟'],
    ['independent-events', 'What are independent probability events?', 'مغالطه قمارباز چیست؟']
  ]) {
    for (const [message, locale] of [[en, 'en'], [fa, 'fa']]) {
      const out = answerFoundationQuestion({ message, locale });
      assert.equal(out.used, true, message);
      assert.equal(out.evidence.matched, `fbt.foundation.${label}`);
      assert.match(out.answer, /v1\.0\.0/);
      assert.equal(out.evidence.executionAuthority, false);
      assert.equal(out.evidence.liveData, false);
      assert.equal(out.evidence.externalModelTraining, false);
      assert.equal(out.actions, undefined);
      assert.equal(out.tools, undefined);
      assert.equal(locale === 'fa' ? /مثال|رویداد|همبستگی/.test(out.answer) : /[A-Za-z]/.test(out.answer), true);
    }
  }
});
test('worked arithmetic in the authored lessons uses explicit hypothetical assumptions', () => {
  const close = (a, b) => assert.ok(Math.abs(a - b) < 0.000001);
  close(0.2 / (1 - 0.2), 0.25);
  close(100 * (1 + 0.1) ** 2, 121);
  close(100 * (1 + 0.1 * 2), 120);
  close((1.10 / 1.05 - 1) * 100, 4.7619047619);
  close(0.5 * 20 + 0.5 * -10, 5);
  assert.match(FOUNDATION_LESSONS['loss-recovery'].en, /25%/);
  assert.match(FOUNDATION_LESSONS['real-return'].en, /4\.76%/);
  assert.match(FOUNDATION_LESSONS['independent-events'].en, /not automatically independent/);
  for (const l of Object.values(FOUNDATION_LESSONS)) assert.match(l.en, /hypothetical/i);
});
test('safety, judgement, live data, opt-out and personal calculations cannot enter the lesson shortcut', () => {
  const q = 'Explain compound interest';
  for (const options of [{ socialRead: { distress: true } }, { emotionRead: { acute: true } }]) {
    assert.equal(answerFoundationQuestion({ message: q, ...options }).used, false);
  }
  for (const options of [
    { env: { AI_LOCAL_FIRST_GATE: '0' } }, { plan: { freshness: 'LIVE' } },
    { plan: { freshness: 'RECENT' } }, { plan: { needsWeb: true } },
    { socialRead: { distress: true } }, { emotionRead: { acute: true } }
  ]) assert.equal(evaluateLocalFirst({ message: q, knowledge: [], ...options }).used, false);
  for (const message of ['How does compound growth work for my wallet?', 'compound interest', '', 'x'.repeat(500), 'Explain expected value and compound growth', 'What is a compound sentence?']) {
    assert.equal(answerFoundationQuestion({ message }).used, false, message);
  }
});
test('the actual collaboration runtime answers an eligible lesson with zero provider calls', async () => {
  let calls = 0;
  const result = await runCollaborativeAnalysis({ message: 'What is compound interest?', locale: 'en', intelligence: 'max', deps: {
    execute: async () => { calls++; throw new Error('provider must not run'); }, selectProviders: () => ['fixture-provider']
  } });
  assert.equal(calls, 0);
  assert.equal(result.localFirst?.reason, 'answered-from-foundation-lesson');
  assert.equal(result.localFirst?.foundation?.modelVersion, '1.0.0');
  assert.equal(result.localFirst?.foundation?.executionAuthority, false);
  assert.deepEqual(result.providersUsed, []);
  assert.match(result.answer, /121/);
});
