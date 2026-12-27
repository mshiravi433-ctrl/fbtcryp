import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { validateResearchAttribution } from '../server/aiResearchAttribution.js';
import { analyzeWithSources } from '../server/aiWebResearch.js';
import { resetProviderHealth } from '../server/aiGateway.js';
const sources = [{ title: 'Exchange report', snippet: 'A supplied excerpt for attributed analysis.', url: 'https://example.test/report', tier: 2 }];
const originalFetch = globalThis.fetch, originalEnv = { ...process.env };
afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
  Object.assign(process.env, originalEnv); resetProviderHealth();
});
for (const parsed of [
  { answer: 'Invented source [99]', usedSources: [1] }, { answer: 'Valid [1]', usedSources: [true] },
  { answer: 'No inline reference', usedSources: [1] }, { answer: 'A [1]', usedSources: [] },
  { answer: 'A [1-9]', usedSources: [1] }, { answer: 'A [1]' },
]) test('invalid or missing citation attribution fails closed', () => {
  assert.equal(validateResearchAttribution(parsed, sources).valid, false);
});
test('valid Persian citation indices resolve without claiming source entailment', () => {
  const result = validateResearchAttribution({ answer: 'بر اساس منبع [۱]', usedSources: [1] }, sources);
  assert.equal(result.valid, true); assert.deepEqual(result.numbers, [1]); assert.equal(result.factualAccuracyVerified, false);
});
function model(answer) {
  Object.assign(process.env, { FBT_AI_PROVIDERS: 'groq', GROQ_API_KEY: 'fixture-research-only', GROQ_MODEL: 'unit-model' });
  globalThis.fetch = async (_url, options) => {
    const request = JSON.parse(options.body);
    assert.equal(request.messages.some(row => String(row.content).includes('999999')), false, 'stale quote must not become authoritative context');
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }));
  };
}
test('real research path rejects a fabricated inline citation instead of merely filtering its source array', async () => {
  model({ answer: 'The listing is confirmed [99]', usedSources: [1] });
  const result = await analyzeWithSources({ question: 'Explain the supplied listing report', sources, locale: 'en',
    context: { market: { source: 'fixture', at: Date.now() - 900001, dataStatus: 'live', priceMap: { BTC: 999999 } } } });
  assert.equal(result.ok, false); assert.equal(result.reason, 'ATTRIBUTION_INVALID');
  assert.equal(result.answer.includes('[99]'), false); assert.equal(result.verified, false);
});
test('real research path returns valid references as attribution only, not verified truth', async () => {
  model({ answer: 'The supplied excerpt describes this report [1]', usedSources: [1], gaps: ['No independent confirmation'] });
  const result = await analyzeWithSources({ question: 'Explain this report', sources, locale: 'en' });
  assert.equal(result.ok, true); assert.equal(result.verified, false);
  assert.equal(result.attribution.valid, true); assert.equal(result.attribution.factualAccuracyVerified, false);
  assert.deepEqual(result.usedSourceNumbers, [1]);
});
