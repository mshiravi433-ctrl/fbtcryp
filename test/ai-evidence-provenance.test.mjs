import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { buildEvidenceCorpus, auditNumbers, extractNumbers } from '../server/aiEvidenceAudit.js';
import { observationProvenance, observedMarketPrices, eligibleWebSource } from '../server/aiEvidenceProvenance.js';
import { verifyClaims, buildSafeContextBlock, collaborativeAnswerCacheKey, runCollaborativeAnalysis } from '../server/aiCollaboration.js';
import { assessAnswerEvidence } from '../server/aiEvidenceFallback.js';
const now = 1_800_000_000_000;
const market = overrides => ({ dataStatus: 'live', source: 'fixture-quote-feed', at: now, priceMap: { BTC: 108000 }, ...overrides });
const context = overrides => ({ schema: 'fbt.ai-context.v1', market: market(), ...overrides });
const source = overrides => ({ title: 'Exchange listing report', snippet: 'The exchange denied the listing report today; the report is false.', url: 'https://example.test/news', tier: 2, ...overrides });
const originalNow = Date.now;
afterEach(() => { Date.now = originalNow; });

test('dialogue, summaries, memory, analyst output and arbitrary context metadata cannot source a number', () => {
  const corpus = buildEvidenceCorpus({ context: { ...context(),
    recentMessages: [{ role: 'assistant', content: 'Support 999001' }], conversationSummary: 'Support 999002',
    longTermMemory: { items: [{ text: 'Support 999003' }] }, metadata: { total: 999004 }, marketId: 999005,
  }, analyses: [{ ok: true, answer: 'Support 999006', claims: [{ claim: 'Support 999007' }] }] }, { now });
  const audit = auditNumbers('999001 999002 999003 999004 999005 999006 999007', corpus);
  assert.equal(audit.unsourced.length, 7); assert.equal(audit.factualAccuracyVerified, false);
  assert.equal(auditNumbers('BTC price 108000', corpus).clean, true);
  assert.equal(corpus.includes(String(now)), false, 'a timestamp must not become a financial value');
});
for (const [name, override] of [
  ['missing metadata', { at: null, source: null, dataStatus: null }],
  ['stale status', { dataStatus: 'stale' }], ['expired timestamp', { at: now - 900001 }],
  ['future timestamp', { at: now + 60001 }], ['boolean timestamp', { at: true }],
  ['missing source', { source: '' }], ['invalid price', { priceMap: { BTC: true } }],
]) test(`${name} does not count as a current price observation`, () => {
  const input = context({ market: market(override) });
  assert.equal(Object.keys(observedMarketPrices(input, { now })).length, 0);
  assert.equal(auditNumbers('108000', buildEvidenceCorpus({ context: input }, { now })).clean, false);
  Date.now = () => now;
  assert.equal(assessAnswerEvidence({ context: input, intentType: 'MARKET_ANALYSIS', freshness: 'LIVE' }).available, false);
});
test('valid zero is an observation, but null/boolean are not a zero-yield reading', () => {
  const input = context({ yields: [
    { dataStatus: 'live', source: 'fixture', at: now, apy: 0 },
    { dataStatus: 'live', source: 'fixture', at: now, apy: null },
    { dataStatus: 'live', source: 'fixture', at: now, apy: false },
  ] });
  assert.equal(auditNumbers('0%', buildEvidenceCorpus({ context: input }, { now })).clean, true);
});
for (const [answer, evidence, clean] of [
  ['۴٫۲٪', '4.2%', true], ['٤٫٢٪', '4.2%', true], ['-4.2%', '4.2%', false],
  ['−۴٫۲٪', '-4.2%', true], ['4.2%', 'price 4.2', false], ['4%', '4.2%', false],
  ['4%', '4%', true], ['100 200', '100200', false], ['1080009', '1080000', false],
]) test(`numeric identity keeps sign, decimals and percent units (${answer})`, () => {
  assert.equal(auditNumbers(answer, evidence).clean, clean);
});
test('small plain list indices stay out of the audit, but small percentages do not', () => {
  assert.equal(extractNumbers('1. first 2. second 3 scenarios').length, 0);
  assert.equal(extractNumbers('fees 1% ۲٪ 3%').length, 3);
});
test('only verified knowledge and attributable, nonsocial web snippets enter the corpus', () => {
  const corpus = buildEvidenceCorpus({ knowledge: [
    { id: 'kb.good', status: 'verified', body: 'Fee 0.25%' }, { id: 'kb.bad', status: 'draft', body: 'Fee 0.33%' },
  ], sources: [source({ snippet: 'A published flow figure is 640000.' }), source({ tier: 4, snippet: 'Rumor amount 999888.' }),
    source({ url: 'javascript:alert(1)', snippet: 'Amount 999777.' }), source({ status: 'stale', snippet: 'Amount 999666.' })] }, { now });
  assert.equal(auditNumbers('0.25% and 640000', corpus).clean, true);
  for (const figure of ['0.33%', '999888', '999777', '999666']) assert.equal(auditNumbers(figure, corpus).clean, false);
});
for (const bad of [source({ tier: true }), source({ tier: null }), source({ url: 'https://user:password@example.test' }), source({ tier: 4 })]) test('invalid attribution does not enter web evidence', () => {
  assert.equal(eligibleWebSource(bad), false);
});
for (const claim of ['BTC trades 108000', 'BTC price is $108,000 USD.', 'قیمت BTC ۱۰۸٬۰۰۰ دلار است']) test(`an exact, simple observed price can be matched (${claim})`, () => {
  const result = verifyClaims({ factualClaims: [{ claim }], context: context(), now });
  assert.equal(result.verified.length, 1);
  assert.equal(result.verified[0].verificationScope, 'observed-price-only');
  assert.equal(result.verified[0].observation.at, now);
  assert.equal(result.verified[0].factualAccuracyVerified, false);
});
for (const claim of [
  'BTC trades 1080009', 'BTC support is 108000', 'BTC will reach 108000', 'BTC is not 108000',
  'BTC trades 108000 and profit is guaranteed', 'ETH trades 108000', 'BTC trades 108000%', 'BTC trades -108000',
]) test(`a number or substring alone cannot verify a compound, conflicting or different claim (${claim})`, () => {
  const result = verifyClaims({ factualClaims: [{ claim }], context: context(), now });
  assert.equal(result.verified.length, 0); assert.equal(result.aiConsensusOnly.length, 1);
});
test('keyword overlap with a denying source is a retrieval candidate, never verification', () => {
  const result = verifyClaims({ factualClaims: [{ claim: 'The exchange listing report is confirmed today' }], sources: [source()], now });
  assert.equal(result.verified.length, 0); assert.equal(result.evidenceLinks.length, 1);
  assert.equal(result.evidenceLinks[0].kind, 'lexical-candidate-not-verification');
});
test('stale and social sources never become verified simply by agreeing with a claim', () => {
  const result = verifyClaims({ factualClaims: [{ claim: 'BTC trades 108000' }], context: context({ market: market({ dataStatus: 'stale' }) }),
    sources: [source({ tier: 4, snippet: 'BTC trades 108000 today according to a rumor' })], now });
  assert.equal(result.verified.length, 0); assert.equal(result.evidenceLinks.length, 0);
});
test('expired prices are omitted from the external prompt rather than labeled live', () => {
  Date.now = () => now;
  const block = buildSafeContextBlock({ context: context({ market: market({ at: now - 900001 }) }) });
  assert.match(block, /NOT CURRENTLY USABLE/); assert.equal(block.includes('108000'), false);
  assert.equal(block.includes('source of truth'), false);
});
test('an observation crossing its age limit invalidates collaboration cache without changing its payload', () => {
  const input = { message: 'What is BTC price?', owner: 'fixture-owner', context: context() };
  Date.now = () => now + 899999; const fresh = collaborativeAnswerCacheKey(input);
  Date.now = () => now + 900001; const expired = collaborativeAnswerCacheKey(input);
  assert.notEqual(fresh, expired);
});
test('numeric presence is not a general truth claim even for a clean report', () => {
  const report = auditNumbers('BTC 108000', 'BTC 108000');
  assert.equal(report.clean, true); assert.equal(report.scope, 'numeric-presence-only');
  assert.equal(report.factualAccuracyVerified, false);
});
test('a full collaboration audit cannot launder an invented number repeated by all analysts and history', async () => {
  const calls = [];
  const draft = 'The observed BTC price is 108000. Analysts claim support at 999999, but that level needs an actual source before it can be used.';
  const out = await runCollaborativeAnalysis({ message: 'Analyze the BTC market with sources', intelligence: 'max', locale: 'en',
    context: { market: { ...market(), at: Date.now() }, recentMessages: [{ role: 'assistant', content: 'Support is 999999' }] }, deadlineMs: 15000,
    deps: { selectProviders: () => ['fixture-a', 'fixture-b', 'fixture-c'], research: async () => ({ sources: [] }),
      execute: async (id, options) => {
        calls.push(options);
        return { provider: id, model: 'fixture', text: JSON.stringify({ answer: draft,
          claims: [{ claim: 'BTC support is 999999', type: 'factual', confidence: 95 }], uncertainty: 'Support unverified' }) };
      } },
  });
  assert.ok(calls.some(row => row.system.includes('adversarial self-reviewer') && row.user.includes('UNSOURCED NUMBERS')));
  assert.ok(out.numericAudit.unsourced.some(row => row.value === 999999));
  assert.equal(out.verifiedClaims.some(row => row.claim.includes('999999')), false);
  assert.equal(out.claimEvidence.factualAccuracyVerified, false);
});

test('a decision cannot be upgraded by bare maps, social links, duplicate hosts or model agreement alone', async () => {
  const { assessEvidence } = await import('../server/aiDecisionGate.js');
  Date.now = () => now;
  const weak = assessEvidence({ context: { market: { priceMap: { BTC: 108000 } } },
    sources: [source({ tier: 4 }), source({ url: 'javascript:alert(1)' })],
    knowledge: [{ id: 'unverified', status: 'draft' }], comparison: { agreement: '3/3' }, ledger: { verifiedCount: 10 } });
  assert.equal(weak.level, 'thin');
  assert.equal(weak.reasons.includes('live_market'), false);
  assert.equal(weak.reasons.includes('verified_claims'), false);
  const duplicates = assessEvidence({ sources: [source(), source(), source()] });
  assert.equal(duplicates.reasons.includes('multiple_sources'), false);
});

test('a different declared quote currency cannot match a USD sentence', () => {
  const result = verifyClaims({ factualClaims: [{ claim: 'BTC price is 108000 USD' }],
    context: context({ market: market({ currency: 'EUR' }) }), now });
  assert.equal(result.verified.length, 0);
});

test('plan-allocation repairs do not exempt observed fees/yields or a reused factual percentage', async () => {
  const { isPlanParameter } = await import('../server/aiStrategyPlanCheck.js');
  assert.equal(isPlanParameter('۳۰٪ سرمایه در BTC و ۲۰٪ در ETH', 30, 'percent'), true);
  assert.equal(isPlanParameter('۳۰٪ سرمایه در BTC و ۲۰٪ در ETH', 20, 'percent'), true);
  assert.equal(isPlanParameter('کارمزد ۲۰٪ است', 20, 'percent'), false);
  assert.equal(isPlanParameter('بازده ۲۰٪ در ETH است', 20, 'percent'), false);
  assert.equal(isPlanParameter('20% in ETH; observed yield 20%', 20, 'percent'), false);
});
