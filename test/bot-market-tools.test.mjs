import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Telegram, Telegraf } from 'telegraf';
import {
  exactAssets,
  usableMarkets,
  priceCard,
  searchCard,
  compareCard,
  convertCard
} from '../server/botMarkets.js';
import { buildBot, startBot } from '../server/bot.js';
const now = Date.now();
const sample = [
  {
    id: 'bitcoin',
    symbol: 'BTC',
    name: 'Bitcoin',
    price: 100,
    change24h: 2,
    marketProvider: 'coingecko',
    lastUpdated: now
  },
  {
    id: 'ethereum',
    symbol: 'ETH',
    name: 'Ethereum',
    price: 20,
    marketProvider: 'coinlore',
    lastUpdated: null
  },
  {
    id: 'other-bitcoin',
    symbol: 'BTC',
    name: 'Other Bitcoin',
    price: 2,
    marketProvider: 'coingecko',
    lastUpdated: now
  }
];
let original,
  calls = [];
beforeEach(() => {
  calls = [];
  original = Telegram.prototype.callApi;
  Telegram.prototype.callApi = async (method, data) => {
    calls.push({ method, data });
    return { message_id: 1 };
  };
});
afterEach(() => {
  Telegram.prototype.callApi = original;
});
const update = (text, id = 1) => ({
  update_id: id,
  message: {
    message_id: id,
    date: 1,
    chat: { id, type: 'private' },
    from: { id, first_name: 'Test' },
    text,
    entities: [
      { type: 'bot_command', offset: 0, length: text.split(' ')[0].length }
    ]
  }
});
function bot(reader = async () => sample) {
  const b = buildBot({
    token: 'TEST_ONLY',
    webAppUrl: 'https://fbtswap.ir',
    marketReader: reader
  });
  b.botInfo = {
    id: 1,
    is_bot: true,
    username: 'Fbtcryptobot',
    first_name: 'FBT'
  };
  return b;
}
const last = () => calls.filter((c) => c.method === 'sendMessage').at(-1)?.data;

test('market sample rejects bad provenance, prices, duplicate IDs and old/future source times', () => {
  assert.equal(usableMarkets(sample, now).length, 3);
  for (const extra of [
    { price: 0 },
    { price: NaN },
    { price: '100' },
    { marketProvider: 'mock' },
    { id: 'bad id' },
    { lastUpdated: now - 31 * 60000 },
    { lastUpdated: now + 120000 }
  ])
    assert.equal(usableMarkets([{ ...sample[0], ...extra }], now).length, 0);
  assert.equal(usableMarkets([sample[0], sample[0]], now).length, 1);
});
test('exact IDs beat ambiguous tickers; no prefix guesses', () => {
  assert.equal(exactAssets(sample, 'btc').length, 2);
  assert.equal(exactAssets(sample, 'bitcoin')[0].id, 'bitcoin');
  assert.equal(exactAssets(sample, 'bit').length, 0);
  assert.match(priceCard(sample, 'btc'), /shared ticker/);
  assert.match(priceCard(sample, 'bitcoin'), /Coin ID: <code>bitcoin/);
});
test('price cards show missing changes as gaps, provenance and escaped provider names', () => {
  const text = priceCard([{ ...sample[1], name: 'A&B<script>' }], 'ethereum');
  assert.match(text, /A&amp;B&lt;script&gt;/);
  assert.match(text, /1h —/);
  assert.match(text, /per-price update time unavailable/);
  assert.doesNotMatch(text, /NaN|undefined/);
});
test('search replies are bounded, callback-safe and contain exact IDs', () => {
  const found = searchCard(sample, 'btc');
  assert.equal(found.buttons.length, 2);
  assert.match(found.text, /other-bitcoin/);
  assert.ok(
    found.buttons.every((b) => Buffer.byteLength(b.callback_data) <= 64)
  );
  assert.equal(searchCard(sample, '<b>evil').buttons.length, 0);
  assert.equal(searchCard(sample, 'missing').buttons.length, 0);
});
test('comparison refuses ambiguity, duplicates and invalid counts', () => {
  assert.match(compareCard(sample, 'btc eth'), /Choose an exact/);
  assert.match(compareCard(sample, 'bitcoin ethereum'), /Side-by-side/);
  assert.match(compareCard(sample, 'bitcoin bitcoin'), /different assets/);
  assert.match(compareCard(sample, 'bitcoin'), /Usage/);
});
test('conversion arithmetic is indicative, bounded and never an order', () => {
  const text = convertCard(sample, '2 bitcoin ethereum');
  assert.match(text, /10 ETH/);
  assert.match(text, /\$200.00/);
  assert.match(text, /no order was created/);
  for (const input of [
    '-2 bitcoin ethereum',
    'Infinity bitcoin ethereum',
    '1000000000001 bitcoin ethereum',
    '1e3 bitcoin ethereum'
  ])
    assert.match(convertCard(sample, input), /Usage/);
  assert.match(convertCard(sample, '2 btc eth'), /Choose an exact/);
});
test('actual /search button resolves a selected asset without invoking a trade', async () => {
  const b = bot();
  await b.handleUpdate(update('/search btc'));
  const button = last()
    .reply_markup.inline_keyboard.flat()
    .find((x) => x.callback_data === 'asset:bitcoin');
  assert.ok(button);
  await b.handleUpdate({
    update_id: 2,
    callback_query: {
      id: '2',
      from: { id: 1, first_name: 'Test' },
      chat_instance: 'test',
      data: button.callback_data,
      message: { message_id: 1, date: 1, chat: { id: 1, type: 'private' } }
    }
  });
  assert.match(last().text, /Coin ID: <code>bitcoin/);
  assert.ok(
    calls.every((c) =>
      ['sendMessage', 'answerCallbackQuery'].includes(c.method)
    )
  );
});
test('actual /price rejects ambiguous symbols and /convert returns calculated value', async () => {
  const b = bot();
  await b.handleUpdate(update('/price btc'));
  assert.match(last().text, /Choose an exact/);
  await b.handleUpdate(update('/convert 2 bitcoin ethereum', 2));
  assert.match(last().text, /10 ETH/);
});
test('source failures and forged callbacks do not leak secrets or execute requests', async () => {
  let reads = 0;
  const b = bot(async () => {
    reads++;
    throw new Error('secret-url');
  });
  await b.handleUpdate({
    update_id: 2,
    callback_query: {
      id: '2',
      from: { id: 2 },
      chat_instance: 'test',
      data: 'asset:<script>',
      message: { message_id: 1, date: 1, chat: { id: 2, type: 'private' } }
    }
  });
  assert.equal(reads, 0);
  await b.handleUpdate(update('/search bitcoin'));
  assert.equal(reads, 1);
  assert.match(last().text, /temporarily unavailable/);
  assert.doesNotMatch(last().text, /secret-url/);
});
test('polling refuses an existing webhook without deleting it or publishing commands', async () => {
  Telegram.prototype.callApi = async (method) => {
    calls.push({ method });
    if (method === 'getMe') return { username: 'Fbtcryptobot' };
    if (method === 'getWebhookInfo')
      return { url: 'https://example.com/webhook' };
    throw new Error('Unexpected mutation');
  };
  await assert.rejects(
    startBot({ token: 'TEST', webAppUrl: 'https://fbtswap.ir' }),
    /WEBHOOK_PRESENT/
  );
  assert.deepEqual(calls.map((c) => c.method).sort(), [
    'getMe',
    'getWebhookInfo'
  ]);
});
test('polling verifies bot identity before changing configuration', async () => {
  Telegram.prototype.callApi = async (method) => {
    calls.push({ method });
    return method === 'getMe' ? { username: 'WrongBot' } : { url: '' };
  };
  await assert.rejects(startBot({ token: 'TEST' }), /BOT_IDENTITY_MISMATCH/);
  assert.ok(calls.every((c) => c.method !== 'setMyCommands'));
});
test('verified polling reuses handlers, publishes commands and never deletes a webhook or drops updates', async () => {
  const prior = Telegraf.prototype.startPolling;
  Telegram.prototype.callApi = async (method, data) => {
    calls.push({ method, data });
    if (method === 'getMe') return { username: 'Fbtcryptobot' };
    if (method === 'getWebhookInfo') return { url: '' };
    if (method === 'setMyCommands') return true;
    throw new Error('Unexpected method');
  };
  let types;
  Telegraf.prototype.startPolling = async (allowed) => {
    types = allowed;
  };
  try {
    await startBot({ token: 'TEST', webAppUrl: 'https://fbtswap.ir' });
  } finally {
    Telegraf.prototype.startPolling = prior;
  }
  assert.deepEqual(types, ['message', 'callback_query', 'inline_query']);
  assert.ok(calls.some((c) => c.method === 'setMyCommands'));
  assert.ok(!calls.some((c) => c.method === 'deleteWebhook'));
});
