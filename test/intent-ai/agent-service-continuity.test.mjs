import test from 'node:test';
import assert from 'node:assert/strict';
import { createIntentOS } from '../../src/lib/intent-ai/os/index.js';

const fixtures = [
  ['wallet-agent', 'getBalances', 'walletService', 'getBalances', {}],
  ['portfolio-agent', 'analyze', 'portfolioService', 'analyze', { holdings: [{ symbol: 'ETH', valueUsd: 100 }] }],
  ['market-agent', 'getOverview', 'marketService', 'getOverview', {}],
  ['market-agent', 'getSignals', 'signalsService', 'list', {}],
  ['market-agent', 'getSmartMoney', 'smartMoneyService', 'overview', { token: 'ETH' }],
  ['market-agent', 'getWhaleActivity', 'whaleService', 'track', { token: 'ETH' }],
  ['trading-agent', 'quoteSwap', 'swapService', 'getQuote', { fromSymbol: 'ETH', toSymbol: 'USDC', amount: '1' }],
  ['trading-agent', 'quoteBridge', 'bridgeService', 'getQuote', { fromChain: 8453, toChain: 42161, token: 'USDC', amount: '100' }],
  ['yield-agent', 'getFarms', 'farmService', 'list', {}],
  ['yield-agent', 'getLendingMarkets', 'lendingService', 'getMarkets', { asset: 'USDC' }],
  ['risk-agent', 'analyze', 'riskService', 'analyze', {}],
  ['research-agent', 'marketResearch', 'marketService', 'getResearch', { topic: 'ETH' }],
];
for (const [id, method, service, read, input] of fixtures) test(`late attachment/replacement reaches ${id}.${method}`, async () => {
  const os = createIntentOS();
  let calls = 0;
  os.setServices({ [service]: { async [read](args) { calls++; return { marker: 'attached', args }; } } });
  assert.equal((await os.agents[id][method](input)).marker, 'attached');
  os.setServices({ [service]: { async [read](args) { calls++; return { marker: 'replaced', args }; } } });
  const out = await os.agents[id][method](input);
  assert.equal(out.marker, 'replaced');
  for (const [key, value] of Object.entries(input)) if (key in out.args) assert.deepEqual(out.args[key], value);
  os.setServices({ [service]: null });
  assert.notEqual((await os.agents[id][method](input)).marker, 'replaced');
  assert.equal(calls, 2);
});
test('per-turn research readers are isolated under overlapping calls and never overwrite the host bundle', async () => {
  const os = createIntentOS();
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const intent = { type: 'NEWS_SEARCH', raw: 'BTC' };
  const a = os.agents['research-agent'].handleIntent(intent, { services: { newsService: { search: () => pending } } });
  const b = await os.agents['research-agent'].handleIntent(intent, { services: { newsService: { search: async () => ({ news: [{ title: 'BTC second turn' }] }) } } });
  finish({ news: [{ title: 'BTC first turn' }] });
  assert.equal((await a).news.news[0].title, 'BTC first turn');
  assert.equal(b.news.news[0].title, 'BTC second turn');
  assert.equal((await os.agents['research-agent'].handleIntent(intent)).news.dataStatus, 'unavailable');
  assert.equal(os.getServices().newsService, undefined);
});
test('an in-flight reader is not replaced partway through a call', async () => {
  let finish;
  const os = createIntentOS({ services: { marketService: { getOverview: () => new Promise(resolve => { finish = resolve; }) } } });
  const first = os.agents['market-agent'].getOverview();
  os.setServices({ marketService: { getOverview: async () => ({ marker: 'new-reader' }) } });
  assert.equal((await os.agents['market-agent'].getOverview()).marker, 'new-reader');
  finish({ marker: 'original-reader' });
  assert.equal((await first).marker, 'original-reader');
});
test('strategy observed yield follows the attached module without invented returns', async () => {
  const os = createIntentOS();
  let reads = 0;
  os.setServices({ yieldService: { discover: async () => { reads++; return { opportunities: [] }; } } });
  const out = await os.agents['strategy-agent'].generateStrategies();
  assert.ok(reads > 0);
  assert.equal(out.executes, false);
});
test('per-turn yield list-only readers work, not only discover() adapters', async () => {
  const os = createIntentOS();
  const out = await os.agents['yield-agent'].handleIntent({ type: 'YIELD_DISCOVERY', entities: { token: 'USDC' } }, {
    services: { yieldService: { list: async ({ asset }) => [{ symbol: asset, apy: 3, risk: 'low' }] } },
  });
  assert.equal(out.yieldOpportunities.opportunities[0].symbol, 'USDC');
});
test('actual Intent OS turns keep each conversation asset without granting a missing-amount trade', async () => {
  const { clearIntentSession } = await import('../../src/lib/intent-ai/os/intentSession.js');
  const { resetSharedState } = await import('../../src/lib/intent-ai/os/sharedState.js');
  const os = createIntentOS({ locale: 'en', services: {
    swapService: { execute() { assert.fail('no execution permission'); } },
    bridgeService: { execute() { assert.fail('no execution permission'); } },
  } });
  const original = globalThis.fetch;
  globalThis.fetch = () => { throw Error('network forbidden in offline evaluation'); };
  resetSharedState();
  try {
    await os.process({ message: 'analyse ETH', conversationId: 'process-a' });
    await os.process({ message: 'analyse BTC', conversationId: 'process-b' });
    const out = await os.process({ message: 'sell it', conversationId: 'process-a' });
    assert.equal(out.ok, true);
    assert.equal(out.intent.entities.token, 'ETH');
    assert.equal(out.intent.entities.amount, null);
    assert.ok(out.intent.missingInformation.includes('amount'));
    assert.notEqual(out.execution?.canExecute, true);
    const isolated = await os.process({ message: 'sell it', conversationId: 'process-new' });
    assert.equal(isolated.intent.entities.token, null);
    assert.ok(isolated.intent.missingInformation.includes('asset'));
  } finally {
    globalThis.fetch = original;
    for (const id of ['process-a', 'process-b', 'process-new']) clearIntentSession(id);
    resetSharedState();
  }
});
