import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Telegram } from 'telegraf';
import { buildBot, BOT_COMMANDS } from '../server/bot.js';
import {
  dashboardKeyboard,
  dashboardText,
  riskReply,
  aboutReply,
  RESEARCH_DESKS,
  resolveDeskText,
  researchReply,
  createToolThrottle
} from '../server/botTools.js';
import {
  discoveryTags,
  appendDiscovery,
  channelShareKeyboard
} from '../scripts/channel-discovery.mjs';
import { inspectBot } from '../scripts/telegram-bot-inspect.mjs';
const fixture = JSON.parse(
  await readFile(new URL('./channel-editorial.fixture.json', import.meta.url))
);
let calls = [],
  original;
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
function bot(load = async () => fixture.inputs) {
  const b = buildBot({
    token: 'TEST_ONLY',
    webAppUrl: 'https://fbtswap.ir',
    toolLoader: load
  });
  b.botInfo = {
    id: 123,
    is_bot: true,
    username: 'Fbtcryptobot',
    first_name: 'FBT'
  };
  return b;
}
let sequence = 0;
function message(text, { chatType = 'private', user = 1 } = {}) {
  const command = text.startsWith('/') ? text.split(' ')[0] : null;
  return {
    update_id: ++sequence,
    message: {
      message_id: sequence,
      date: 1,
      from: { id: user, first_name: 'Test <script>' },
      chat: { id: user, type: chatType },
      text,
      ...(command
        ? {
            entities: [
              { type: 'bot_command', offset: 0, length: command.length }
            ]
          }
        : {})
    }
  };
}
function callback(data, user = 1) {
  return {
    update_id: ++sequence,
    callback_query: {
      id: String(sequence),
      from: { id: user, first_name: 'Test' },
      chat_instance: 'test',
      data,
      message: { message_id: 1, date: 1, chat: { id: user, type: 'private' } }
    }
  };
}
const replies = () => calls.filter((c) => c.method === 'sendMessage');

test('topic/ticker hashtags are relevant, unique and bounded; markup and spam symbols rejected', () => {
  const tags = discoveryTags('futures', [
    'BTC',
    'BTC',
    'ETH',
    '<b>EVIL',
    '1000PEPE',
    'A B'
  ]);
  assert.deepEqual(tags, [
    '#FBTSwap',
    '#CryptoFutures',
    '#RiskManagement',
    '#BTC',
    '#ETH'
  ]);
  assert.equal(new Set(discoveryTags('market', Array(20).fill('BTC'))).size, 4);
  assert.ok(
    discoveryTags(
      'news',
      Array.from({ length: 20 }, (_, i) => 'ABC' + i)
    ).length <= 7
  );
});
test('discovery never truncates HTML or exceeds Telegram budget and sharing is opt-in', () => {
  const full = appendDiscovery('<b>Hello</b>', 'news');
  assert.match(full, /#CryptoNews/);
  assert.match(full, /@Fbtcryptobot/);
  const long = '<b>' + 'x'.repeat(4089) + '</b>';
  assert.equal(appendDiscovery(long, 'news'), long);
  assert.ok(
    appendDiscovery('x'.repeat(4050), 'futures', ['BTC']).length <= 4096
  );
  const links = channelShareKeyboard().inline_keyboard.flat();
  assert.ok(links.some((b) => b.url.startsWith('https://t.me/share/url?')));
  assert.ok(links.every((b) => !b.callback_data));
});
test('menu has valid allowlisted callbacks and uses ordinary URLs outside private chats', () => {
  const keyboard = dashboardKeyboard(
    'https://fbtswap.ir',
    true
  ).reply_markup.inline_keyboard.flat();
  assert.ok(keyboard.some((b) => b.web_app));
  for (const b of keyboard.filter((b) => b.callback_data)) {
    assert.ok(Buffer.byteLength(b.callback_data) <= 64);
    assert.ok(
      b.callback_data === 'tools:risk' ||
        b.callback_data === 'help:security' ||
        RESEARCH_DESKS[b.callback_data.slice(5)]
    );
  }
  assert.ok(
    !dashboardKeyboard('https://fbtswap.ir', false)
      .reply_markup.inline_keyboard.flat()
      .some((b) => b.web_app)
  );
  assert.ok(
    !dashboardKeyboard('javascript:evil', true)
      .reply_markup.inline_keyboard.flat()
      .some((b) => b.web_app)
  );
  assert.equal(
    new Set(BOT_COMMANDS.map((c) => c.command)).size,
    BOT_COMMANDS.length
  );
  assert.ok(
    BOT_COMMANDS.every(
      (c) => /^[a-z0-9_]{1,32}$/.test(c.command) && c.description.length <= 256
    )
  );
});
test('risk calculator validates all inputs, computes exact notional and never promises execution', () => {
  const text = riskReply('1000 1 3 2');
  assert.match(text, /\$10.00/);
  assert.match(text, /\$333.33/);
  assert.match(text, /\$20.00/);
  assert.match(text, /No order was created/);
  for (const input of [
    '',
    '-1000 1 3 2',
    '1000 10 3 2',
    '1000 1 0 2',
    '1000 1 3 Infinity',
    '1e3 1 3 2',
    '1000 1 3 2 <b>'
  ])
    assert.match(riskReply(input), /Usage:/);
  assert.match(riskReply('1000 5 1 2'), /Notional exceeds capital/);
});
test('about explains actual sources/privacy and exact routing does not pretend to be open-ended AI', () => {
  assert.match(aboutReply('Fbtcryptobot'), /@Fbtcryptobot/);
  assert.doesNotMatch(aboutReply('<script>'), /<script>/);
  assert.match(dashboardText(), /recovery phrase/);
  assert.equal(resolveDeskText('smart money'), 'smartmoney');
  assert.equal(resolveDeskText('اخبار'), 'news');
  assert.equal(resolveDeskText('guarantee a profit'), null);
});
test('research tools reuse validated editions without channel hashtags or broadcasts', async () => {
  for (const command of Object.keys(RESEARCH_DESKS)) {
    let count = 0;
    const text = await researchReply(command, {
      webAppUrl: 'https://fbtswap.ir',
      now: fixture.now,
      load: async () => {
        count++;
        return fixture.inputs;
      }
    });
    assert.equal(count, 1);
    assert.ok(text.length <= 4096);
    assert.doesNotMatch(text, /#FBTSwap/);
    assert.match(text, /Not financial advice/);
  }
  const unavailable = await researchReply('news', {
    now: fixture.now,
    load: async () => ({ news: [] })
  });
  assert.match(unavailable, /No sufficiently recent/);
  await assert.rejects(
    researchReply('news', {
      load: async () => {
        throw new Error('secret-token-url');
      }
    }),
    (e) => e.message === 'RESEARCH_TEMPORARILY_UNAVAILABLE'
  );
});
test('bounded per-user cooldown prevents repeated expensive tool calls', () => {
  const allow = createToolThrottle({ intervalMs: 2500, maxEntries: 2 });
  assert.equal(allow('a', 10000), true);
  assert.equal(allow('a', 10001), false);
  assert.equal(allow('b', 10001), true);
  assert.equal(allow('a', 13000), true);
  assert.equal(allow('c', 13001), true);
  assert.equal(allow('b', 13002), true);
});
test('actual Telegraf /start preserves referral and opens the expanded menu safely', async () => {
  await bot().handleUpdate(message('/start FRIEND1'));
  const response = replies()[0].data;
  assert.match(response.text, /Test &lt;script&gt;/);
  assert.match(response.text, /\/menu/);
  assert.match(
    response.reply_markup.inline_keyboard.flat().find((b) => b.web_app).web_app
      .url,
    /ref=FRIEND1/
  );
});
test('actual Telegraf /menu and /risk create replies without getMe or any external I/O', async () => {
  const b = bot();
  await b.handleUpdate(message('/menu'));
  await b.handleUpdate(message('/risk 1000 1 3 2'));
  assert.equal(replies().length, 2);
  assert.match(replies()[0].data.text, /Research Dashboard/);
  assert.match(replies()[1].data.text, /\$333.33/);
  assert.ok(calls.every((c) => c.method === 'sendMessage'));
});
test('button callbacks acknowledge spinners, reject forged desks and fetch only allowed tools', async () => {
  let loads = 0;
  const b = bot(async () => {
    loads++;
    return { news: [] };
  });
  await b.handleUpdate(callback('desk:<script>'));
  assert.equal(loads, 0);
  assert.equal(replies().length, 0);
  assert.equal(calls[0].method, 'answerCallbackQuery');
  await b.handleUpdate(callback('desk:news', 2));
  assert.equal(loads, 1);
  assert.match(replies()[0].data.text, /No sufficiently recent/);
  await b.handleUpdate(callback('desk:news', 2));
  assert.equal(loads, 1);
  assert.match(replies().at(-1).data.text, /Please wait/);
});
test('typed desk aliases work privately; ordinary group conversation remains silent', async () => {
  const b = bot(async () => ({ news: [] }));
  await b.handleUpdate(message('news'));
  assert.match(replies()[0].data.text, /No sufficiently recent/);
  calls = [];
  await b.handleUpdate(message('news', { chatType: 'group' }));
  assert.equal(calls.length, 0);
  await b.handleUpdate(message('/menu', { chatType: 'group' }));
  assert.ok(
    replies()[0]
      .data.reply_markup.inline_keyboard.flat()
      .every((x) => !x.web_app)
  );
});
test('tool failures produce an actionable answer instead of silently failing or leaking URLs', async () => {
  await bot(async () => {
    throw new Error('https://secret-token');
  }).handleUpdate(message('/news'));
  assert.match(replies()[0].data.text, /temporarily unavailable/);
  assert.doesNotMatch(replies()[0].data.text, /secret-token/);
});
test('unknown commands have a recovery path and channel promotion makes no growth promises', async () => {
  const b = bot();
  await b.handleUpdate(message('/doesnotexist'));
  assert.match(replies()[0].data.text, /Unknown command/);
  await b.handleUpdate(message('/channel'));
  assert.match(replies().at(-1).data.text, /#FBTSwap/);
  assert.match(replies().at(-1).data.text, /no unsolicited invites/);
});
test('read-only identity inspection verifies requested bot without altering its settings or exposing secret URLs', async () => {
  const methods = [];
  const status = await inspectBot({
    token: 'TEST_SECRET',
    fetchImpl: async (url) => {
      const method = new URL(url).pathname.split('/').at(-1);
      methods.push(method);
      return {
        ok: true,
        json: async () => ({
          ok: true,
          result:
            method === 'getMe'
              ? {
                  id: 1,
                  username: 'Fbtcryptobot',
                  supports_inline_queries: true
                }
              : {
                  url: 'https://example.com/private-token?key=secret',
                  pending_update_count: 0,
                  allowed_updates: ['message']
                }
        })
      };
    }
  });
  assert.deepEqual(methods.sort(), ['getMe', 'getWebhookInfo']);
  assert.equal(status.identityMatches, true);
  assert.equal(status.webhookOrigin, 'https://example.com');
  assert.ok(!JSON.stringify(status).includes('private-token'));
  assert.ok(!JSON.stringify(status).includes('TEST_SECRET'));
  await assert.rejects(
    inspectBot({
      token: 'TEST',
      fetchImpl: async () => {
        throw new Error('https://token-secret');
      }
    }),
    (e) => !e.message.includes('token-secret')
  );
});
