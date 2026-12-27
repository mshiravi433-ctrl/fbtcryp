import test from 'node:test';
import assert from 'node:assert/strict';
import { extractRequest, chainFromText } from '../../server/agentHub/native/data.js';
import { runNativeAgent } from '../../server/agentHub/native/agents.js';
const noData = new Proxy({}, { get() { assert.fail('local draft must not access a provider'); } });

for (const [quantity, expected] of [
  ['۱٬۵۰۰', '1500'], ['١٬٥٠٠٫٢٥', '1500.25'], ['1,250.75', '1250.75'],
  ['٫۵', '0.5'], ['.5', '0.5'], ['०.५', '0.5'], ['০.৫', '0.5'],
  ['0.000000000000000001', '0.000000000000000001'],
]) test(`native draft preserves exact financial quantity: ${quantity}`, async () => {
  const out = await runNativeAgent('cross-chain-swap-assistant', { text: `Swap ${quantity} ETH from Base to Arbitrum` }, noData);
  assert.equal(out.dataStatus, 'intent');
  assert.deepEqual(out.data.chatAction, { type: 'cross_chain_swap', fromChain: 8453, toChain: 42161,
    fromToken: 'ETH', toToken: 'ETH', amount: expected, assumedDestinationToken: true });
});
for (const quantity of ['1/2', '1 / 2', '-100', '− 100', '+100', '1,5', '12,34', '0', '1e3', '1.2.3']) {
  test(`native draft asks rather than truncating unsupported quantity: ${quantity}`, async () => {
    const text = `Swap ${quantity} USDC from Base to Arbitrum`;
    assert.equal(extractRequest(text).amount, null);
    const out = await runNativeAgent('cross-chain-swap-assistant', { text }, noData);
    assert.equal(out.dataStatus, 'awaiting_input');
    assert.equal(out.data.chatAction, undefined);
  });
}
for (const [text, symbol] of [['analyse eth', 'ETH'], ['research btc', 'BTC'], ['تحلیل ۱٫۵ اتریوم', 'ETH']]) {
  test(`native reader understands known lower-case / Persian assets: ${text}`, () => {
    assert.equal(extractRequest(text).symbol, symbol);
  });
}
test('ordinary lower-case words are not speculative token selections', () => {
  for (const text of ['near the bridge', 'a link to the docs', 'analyse unknownword', 'render a chart', 'more details etc']) assert.equal(extractRequest(text).symbol, null);
});
for (const [text, chains] of [
  ['Swap 1 ETH from Base to Arbitrum', [8453, 42161]],
  ['Swap 1 ETH to Base from Arbitrum', [42161, 8453]],
  ['۱٫۵ اتریوم از بیس به آربیتروم', [8453, 42161]],
  ['۱ ETH به بیس از آربیتروم', [42161, 8453]],
  ['ETH on Ethereum', [1]],
]) test(`native route distinguishes asset from chain and respects direction: ${text}`, () => {
  assert.deepEqual(chainFromText(text), chains);
});
test('native Persian source token outranks the destination chain alias', async () => {
  const out = await runNativeAgent('cross-chain-swap-assistant', { text: '۱٫۵ اتریوم از بیس به آربیتروم' }, noData);
  assert.equal(out.data.chatAction.fromToken, 'ETH');
  assert.equal(out.data.chatAction.amount, '1.5');
});
for (const text of ['Swap 1 ETH into USDC from Base to Arbitrum', '۱ اتریوم به تتر از بیس به آربیتروم']) {
  test(`native route recognizes an explicit destination asset: ${text}`, async () => {
    const out = await runNativeAgent('cross-chain-swap-assistant', { text }, noData);
    assert.equal(out.data.chatAction.toToken, text.includes('USDC') ? 'USDC' : 'USDT');
    assert.equal(out.data.chatAction.assumedDestinationToken, false);
  });
}
for (const text of ['Swap 1 ETH to savings from Base to Arbitrum', 'Swap 1 ETH from Base to Arbitrum via Optimism']) {
  test(`native route requests clarification for ambiguous destinations: ${text}`, async () => {
    const out = await runNativeAgent('cross-chain-swap-assistant', { text }, noData);
    assert.equal(out.dataStatus, 'awaiting_input');
    assert.equal(out.data.chatAction, undefined);
  });
}
test('multiple alternative amounts cannot silently pick the first local draft', async () => {
  const out = await runNativeAgent('cross-chain-swap-assistant', {
    text: 'Swap 1 ETH or 100 USDC from Base to Arbitrum',
  }, noData);
  assert.equal(out.dataStatus, 'awaiting_input');
  assert.equal(out.data.chatAction, undefined);
});
