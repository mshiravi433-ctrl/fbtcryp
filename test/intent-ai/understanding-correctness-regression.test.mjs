import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeUpgrade4, extractEntitiesUpgrade4, resolveReferences, parseSlangAndUnits } from '../../src/lib/intent-ai/os/intentUnderstandingEngine.js';
import { understandIntent } from '../../src/lib/intent-ai/os/intentUnderstanding.js';
import { classifyRequest } from '../../src/lib/intent-ai/orchestrator/centralBrain.js';

for (const [text, expected] of [
  ['۱,۰۰۰ دلار بیت کوین بخر', '1000'],
  ['۱٬۵۰۰ دلار برای بیت کوین', '1500'],
  ['١٬٥٠٠٫٢٥ دلار', '1500.25'],
  ['۰٫۵ ETH بخر', '0.5'],
  ['٫۵ ETH بخر', '0.5'],
  ['0.000000000000000001 ETH', '0.000000000000000001'],
  ['1,250.75 USDC', '1250.75'],
]) test(`exact financial quantity is preserved: ${text}`, () => {
  assert.equal(extractEntitiesUpgrade4(text).amount, expected);
});
for (const text of ['1/2 ETH', '1 / 2 ETH', '1,5 ETH', '12,34 USDC', '-100 USD']) {
  test(`unsupported or signed numeric forms never become a positive suffix: ${text}`, () => {
    const e = extractEntitiesUpgrade4(text);
    assert.equal(e.amount, null); assert.equal(e.amountUsd, null);
  });
}
test('a USD valuation does not relabel the explicit ETH quantity', () => {
  const e = extractEntitiesUpgrade4('0.5 ETH worth $1000');
  assert.equal(e.amount, '0.5'); assert.equal(e.amountUnit, 'ETH'); assert.equal(e.amountUsd, '1000');
});
for (const text of ['convert BTC into savings', 'BTC به savings', 'BTC به ETHEREUMISH']) {
  test(`ordinary destination words are not invented token symbols: ${text}`, () => {
    assert.equal(extractEntitiesUpgrade4(text).toToken, null);
  });
}
test('known swap destinations and chain disambiguation remain supported', () => {
  const e = extractEntitiesUpgrade4('convert 0.5 ETH into USDC');
  assert.equal(e.fromToken, 'ETH'); assert.equal(e.toToken, 'USDC');
  assert.equal(extractEntitiesUpgrade4('bridge 100 USDC from Ethereum to Arbitrum').toToken, null);
});
for (const text of ['پلاتر چیست', 'ریسک بالاتر چقدر است؟', 'اطلاعات چیست', 'گلدان چیست', 'متترجم چیست', 'linkage explanation', 'dogeared book']) {
  test(`asset substrings do not activate a market plan: ${text}`, () => {
    assert.deepEqual(classifyRequest(text).entities.assets, []);
  });
}
test('real Persian asset names, suffixes and Arabic spelling still resolve', () => {
  for (const text of ['قیمت اتر', 'اتریوم', 'اتریومم', 'بیت‌کوینمو بفروشم؟', 'بيت كوين']) {
    assert.equal(classifyRequest(text).entities.assets.length, 1, text);
  }
});
for (const text of ['۱٬۵۰۰ دلار بیت کوین', '١٬٥٠٠ دلار بیت کوین']) {
  test(`Brain and Intent OS agree on USD grouping: ${text}`, () => {
    assert.equal(classifyRequest(text).entities.amountUsd, 1500);
    assert.equal(extractEntitiesUpgrade4(text).amountUsd, '1500');
  });
}
test('pronouns do not arbitrarily choose one member of the latest comparison', () => {
  const r = resolveReferences('همون رو بفروش', [{ role: 'user', content: 'BTC یا ETH؟' }]);
  assert.equal(r.resolvedAsset, null);
});
test('assistant suggestions are not treated as a user-selected asset', () => {
  const r = resolveReferences('همون رو بررسی کن', [
    { role: 'user', content: 'درباره ETH بگو' },
    { role: 'assistant', content: 'BTC را هم می‌توان بررسی کرد.' },
  ]);
  assert.equal(r.resolvedAsset, 'ETH');
});
test('colloquial pronouns and punctuation recover the actual previous user asset', () => {
  const r = resolveReferences('همونو بررسی کن', [{ role: 'user', content: 'اتریوم؟' }]);
  assert.equal(r.hasPronoun, true); assert.equal(r.resolvedAsset, 'ETH');
});
test('normalization remains idempotent and does not decimalize fractions', () => {
  const t = normalizeUpgrade4('۱٬۵۰۰٫۲۵ دلار و 1/2 ETH');
  assert.equal(normalizeUpgrade4(t), t); assert.match(t, /1\/2/);
});


for (const text of ['1/2 ETH بخر', '1,5 ETH بخر', '-100 USD بخر']) {
  test(`production Intent OS does not reintroduce a rejected quantity: ${text}`, () => {
    const out = understandIntent(text);
    assert.equal(out.entities.amount, null); assert.equal(out.entities.amountUsd, null);
    assert.ok(out.missingInformation.includes('amount'));
  });
}
test('production Intent OS does not invent a destination or re-add a network as a token', () => {
  const out = understandIntent('BTC به savings تبدیل کن');
  assert.equal(out.entities.toToken, null);
  const bridge = understandIntent('bridge 100 USDC from ETH to ARB');
  assert.deepEqual(bridge.entities.tokens, ['USDC']);
});
test('production Intent OS leaves a two-asset pronoun unresolved for clarification', () => {
  const out = understandIntent('همون رو بفروش', { conversation: [{ role: 'user', content: 'BTC یا ETH؟' }] });
  assert.equal(out.entities.token, null); assert.ok(out.missingInformation.includes('asset'));
});


for (const text of ['150%', '1000%', '250%', '-25%', '1/2%', '− 100%']) {
  test(`invalid percentage is never truncated into an allowed relative amount: ${text}`, () => {
    assert.equal(extractEntitiesUpgrade4(`${text} از موجودیم بخر`).amountPct, null);
    assert.equal(parseSlangAndUnits(text).relativePercentage, null);
  });
}
for (const [text, pct] of [['50%', 50], ['100%', 100], ['25%', 25], ['۱۲٫۵ درصد', 12.5]]) {
  test(`valid percentages remain precise: ${text}`, () => {
    assert.equal(extractEntitiesUpgrade4(text).amountPct, pct);
  });
}
test('Unicode negative signs cannot become a positive order; leading decimals stay exact', () => {
  for (const text of ['−100 USD', '- 100 USD']) {
    assert.equal(understandIntent(`buy ${text} ETH`).entities.amount, null);
  }
  assert.equal(extractEntitiesUpgrade4('.5 ETH').amount, '0.5');
});
