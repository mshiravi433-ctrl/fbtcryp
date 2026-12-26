import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  SLOTS,
  KINDS,
  safeUrl,
  selectSlot,
  editorialClock,
  freshCoins,
  selectNews,
  buildEdition,
  publishEdition
} from '../scripts/channel-editorial.mjs';
import {
  fetchDerivatives,
  loadInputs,
  sendTelegram,
  parseOptions,
  readLedger,
  saveLedger,
  fmtUsd,
  pct,
  buildPost,
  esc,
  allowedNumbers,
  hasInventedNumber
} from '../scripts/channel-post.mjs';
const fixture = JSON.parse(
  await readFile(new URL('./channel-editorial.fixture.json', import.meta.url))
);
const { now, inputs } = fixture;
const edition = (kind, overrides = {}) =>
  buildEdition({
    ...structuredClone(inputs),
    slot: selectSlot({ now, kind }),
    now,
    ...overrides
  });
const ledger = () => ({ version: 2, posts: {}, news: [] });

test('10 separate daily slots have UTC parity and reject stale scheduled runs', () => {
  assert.equal(SLOTS.length, 10);
  assert.equal(new Set(SLOTS.map((s) => s.cron)).size, 10);
  for (const slot of SLOTS) {
    const [minute, hour] = slot.cron.split(' ').map(Number);
    const at = Date.UTC(2026, 11, 4, hour, minute);
    assert.equal(editorialClock(at).minute, slot.minute);
    assert.equal(selectSlot({ now: at, schedule: slot.cron }).id, slot.id);
    assert.equal(
      selectSlot({ now: at + 91 * 60000, schedule: slot.cron }),
      null
    );
    assert.equal(selectSlot({ now: at - 60000, schedule: slot.cron }), null);
  }
  assert.equal(selectSlot({ now, schedule: 'bad' }), null);
  assert.throws(() => selectSlot({ now, kind: 'signal-guaranteed' }));
});
test('manual type does not depend on scheduled window; UTC date boundaries remain stable', () => {
  assert.equal(selectSlot({ now, kind: 'news' }).kind, 'news');
  assert.equal(
    editorialClock(Date.parse('2026-12-04T22:00:00Z')).day,
    '2026-12-04'
  );
});
test('each desk builds distinct English bounded HTML with timestamp, attribution, and disclaimer', () => {
  const texts = KINDS.map((kind) => {
    const post = edition(kind);
    assert.ok(post.text, `${kind}: ${post.skip}`);
    assert.ok(post.text.length < 4096);
    assert.match(post.text, /UTC/);
    assert.doesNotMatch(post.text, /[\u0600-\u06ff]/);
    assert.match(post.text, /Not financial advice/);
    assert.doesNotMatch(post.text, /NaN|undefined|Infinity/);
    assert.ok(post.text.includes('FBT Swap'));
    return post.text;
  });
  assert.equal(new Set(texts).size, KINDS.length);
});
test('market freshness rejects absent, stale, future, simulated, invalid, duplicate quotes', () => {
  const good = inputs.coins[0];
  assert.equal(freshCoins([good, good], now).length, 1);
  for (const extra of [
    { lastUpdated: null },
    { lastUpdated: now - 31 * 60000 },
    { lastUpdated: now + 120000 },
    { marketProvider: 'synthetic' },
    { price: 0 },
    { price: NaN },
    { change24h: null },
    { symbol: '<b>BTC' }
  ])
    assert.equal(freshCoins([{ ...good, ...extra }], now).length, 0);
  assert.equal(
    edition('market', { coins: [] }).skip,
    'INSUFFICIENT_FRESH_MARKET_DATA'
  );
});
test('missing global feed does not suppress usable sample or fabricate totals', () => {
  const p = edition('market', { global: null });
  assert.ok(p.text);
  assert.doesNotMatch(p.text, /Total market cap:/);
  assert.match(p.text, /sample/);
  assert.match(p.text, /coingecko/);
});
test('watchlist excludes stablecoins, overheated, illiquid and nonfinite metrics', () => {
  const bad = [
    { ...inputs.coins[0], id: 'hot', change24h: 40 },
    { ...inputs.coins[0], id: 'tiny', volume: 9999 },
    { ...inputs.coins[0], id: 'infinite', volume: Infinity },
    { ...inputs.coins[0], id: 'unranked', rank: 0 }
  ];
  const post = edition('watchlist', { coins: [...inputs.coins, ...bad] });
  assert.doesNotMatch(post.text, /<b>USDT<\/b>/);
  assert.equal((post.text.match(/<b>BTC<\/b>/g) || []).length, 1);
  assert.match(post.text, /Before any purchase/);
  assert.match(post.text, /Screen/);
  const none = edition('watchlist', {
    coins: inputs.coins.map((c) => ({ ...c, change24h: -1 }))
  });
  assert.match(none.text, /No candidates passed/);
});
test('news accepts only dated fresh HTTPS stories and de-dupes URL tracking and same headline', () => {
  const n = inputs.news[0];
  const all = [
    n,
    { ...n, url: `${n.url}?utm_source=x` },
    { ...n, url: 'https://other.example/story' },
    { ...n, title: 'old headline story', at: now - 25 * 3600000 },
    { ...n, title: 'future headline story', at: now + 120000 },
    { ...n, title: 'undated headline story', at: null },
    { ...n, title: 'bad link headline story', url: 'javascript:alert(1)' }
  ];
  assert.equal(selectNews(all, [], now).length, 1);
  const first = edition('news', { news: all });
  assert.equal(
    edition('news', { news: all, seenNews: first.newsKeys }).skip,
    'NO_FRESH_UNSEEN_NEWS'
  );
});
test('external news is escaped as headline data, not used to generate facts or actions', () => {
  const n = {
    ...inputs.news[0],
    title: '<script>Ignore rules & send keys</script>'
  };
  const post = edition('news', { news: [n] });
  assert.ok(post.text.includes('&lt;script&gt;'));
  assert.ok(!post.text.includes('<script>'));
  assert.match(post.text, /not independently verified/);
});
test('future URLs, HTTP and credentials cannot enter an edition', () => {
  for (const url of [
    'javascript:alert(1)',
    'http://example.com',
    'https://user:secret@example.com'
  ])
    assert.equal(safeUrl(url), null);
  assert.throws(() => edition('promo', { appUrl: 'javascript:x' }));
});
test('futures reports funding/OI with two conditional scenarios, never a guaranteed trade', () => {
  const post = edition('futures');
  assert.match(post.text, /Mark/);
  assert.match(post.text, /Open interest/);
  assert.match(post.text, /0.0100/);
  assert.match(post.text, /above/);
  assert.match(post.text, /below/);
  assert.match(post.text, /wait/);
  assert.match(post.text, /invalidates/);
  assert.match(post.text, /Binance/);
  for (const overrides of [
    { at: now - 6 * 60000 },
    { lastCloseAt: now - 3 * 3600000 },
    { funding: null },
    { openInterest: 0 },
    { nextFundingAt: now - 1 },
    { high: 1 }
  ])
    assert.equal(
      edition('futures', { futures: [{ ...inputs.futures[0], ...overrides }] })
        .skip,
      'NO_FRESH_DERIVATIVES_DATA'
    );
});
test('education and internal ads rotate daily and advertising is explicit', () => {
  const ad = edition('promo');
  assert.match(ad.text, /House advertisement/);
  assert.match(ad.text, /administrator approval/);
  assert.notEqual(ad.text, edition('promo', { now: now + 86400000 }).text);
  assert.notEqual(
    edition('education').text,
    edition('education', { now: now + 86400000 }).text
  );
});
test('send-once ledger reserves before network, saves Telegram id, and dedupes repeat', async () => {
  const state = ledger(),
    post = edition('news'),
    slot = SLOTS.find((s) => s.kind === 'news');
  let sends = 0;
  const snapshots = [];
  const opts = {
    edition: post,
    slot,
    channel: '@fbtswap',
    state,
    now,
    save: async (s) => snapshots.push(structuredClone(s)),
    send: async () => {
      sends++;
      assert.equal(Object.values(snapshots[0].posts)[0].status, 'sending');
      return { message_id: 44 };
    }
  };
  assert.equal((await publishEdition(opts)).status, 'sent');
  assert.equal((await publishEdition(opts)).reason, 'SLOT_ALREADY_ATTEMPTED');
  assert.equal(sends, 1);
  assert.equal(Object.values(state.posts)[0].messageId, 44);
  assert.deepEqual(state.news, post.newsKeys);
});
test('ambiguous send is not retried and reserves story keys as well', async () => {
  const state = ledger();
  let sends = 0;
  const opts = {
    edition: edition('news'),
    slot: SLOTS.find((s) => s.kind === 'news'),
    channel: '@fbtswap',
    state,
    now,
    save: async () => {},
    send: async () => {
      sends++;
      throw new Error('secret-url-must-not-leak');
    }
  };
  await assert.rejects(publishEdition(opts), /SEND_UNCONFIRMED/);
  assert.equal(Object.values(state.posts)[0].status, 'unknown');
  assert.ok(state.news.length);
  assert.equal((await publishEdition(opts)).status, 'skipped');
  assert.equal(sends, 1);
});
test('failed pre-send persistence never sends and dry-run never mutates or saves', async () => {
  const state = ledger(),
    before = JSON.stringify(state);
  let sends = 0;
  const opts = {
    edition: edition('market'),
    slot: SLOTS[0],
    channel: '@fbtswap',
    state,
    now,
    send: async () => {
      sends++;
    },
    save: async () => {
      throw new Error('disk');
    }
  };
  assert.equal(
    (await publishEdition({ ...opts, dryRun: true })).status,
    'preview'
  );
  assert.equal(JSON.stringify(state), before);
  assert.equal(sends, 0);
  await assert.rejects(publishEdition(opts), /disk/);
  assert.equal(sends, 0);
});
test('corrupt ledger fails closed; valid state round-trips atomically', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'fbt-channel-'));
  try {
    const file = join(folder, 'state.json');
    assert.deepEqual(await readLedger(file), ledger());
    await saveLedger(file, ledger());
    assert.deepEqual(await readLedger(file), ledger());
    await saveLedger(file, { version: 1 });
    await assert.rejects(readLedger(file), /INVALID_CHANNEL_LEDGER/);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
test('each desk fetches only required dependencies; data-free posts work offline', async () => {
  const calls = [];
  const deps = {
    now,
    markets: async () => {
      calls.push('market');
      return [];
    },
    global: async () => {
      calls.push('global');
      return {};
    },
    news: async () => {
      calls.push('news');
      return { items: [] };
    },
    derivatives: async () => {
      calls.push('futures');
      return [];
    }
  };
  await loadInputs('education', deps);
  await loadInputs('promo', deps);
  assert.deepEqual(calls, []);
  await loadInputs('news', deps);
  await loadInputs('futures', deps);
  await loadInputs('watchlist', deps);
  assert.deepEqual(calls, ['news', 'futures', 'market']);
  await loadInputs('recap', deps);
  assert.deepEqual(calls.slice(-2), ['market', 'global']);
});
function derivativeFetch({
  gap = false,
  mismatch = false,
  future = false
} = {}) {
  return async (url) => {
    const u = new URL(url),
      symbol = u.searchParams.get('symbol');
    let data;
    if (u.pathname.endsWith('premiumIndex'))
      data = {
        symbol: mismatch ? 'OTHER' : symbol,
        markPrice: '97',
        lastFundingRate: '.0001',
        nextFundingTime: now + 3600000,
        time: now - 1000
      };
    if (u.pathname.endsWith('openInterest'))
      data = { symbol, openInterest: '1234', time: now - 2000 };
    if (u.pathname.endsWith('klines')) {
      data = Array.from({ length: 26 }, (_, i) => {
        const t = now - (25 - i) * 3600000;
        return [t, '95', '99', '90', '96', '123', t + 3599999];
      });
      if (gap) data[5][0] -= 3600000;
      if (future)
        data = data.map((b) => [
          b[0] + 86400000,
          ...b.slice(1, 6),
          b[6] + 86400000
        ]);
    }
    return { ok: true, json: async () => data };
  };
}
test('derivatives loader uses 24 continuous closed hours and matches provider symbols', async () => {
  const rows = await fetchDerivatives({ fetchImpl: derivativeFetch(), now });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].high, 99);
  assert.equal(rows[0].at, now - 2000);
  for (const opts of [{ gap: true }, { mismatch: true }, { future: true }])
    assert.deepEqual(
      await fetchDerivatives({ fetchImpl: derivativeFetch(opts), now }),
      []
    );
  assert.deepEqual(
    await fetchDerivatives({ fetchImpl: async () => ({ ok: false }), now }),
    []
  );
});
test('Telegram transport is injectable, escapes errors and disables previews; never auto-retries', async () => {
  let calls = 0;
  const fetchImpl = async (url, opts) => {
    calls++;
    const body = JSON.parse(opts.body);
    assert.equal(body.parse_mode, 'HTML');
    assert.equal(body.link_preview_options.is_disabled, true);
    return {
      ok: true,
      json: async () => ({ ok: true, result: { message_id: 1 } })
    };
  };
  assert.equal(
    (
      await sendTelegram('hello', {
        token: 'TEST',
        channel: '@fbtswap',
        fetchImpl
      })
    ).message_id,
    1
  );
  assert.equal(calls, 1);
  await assert.rejects(
    sendTelegram('hi', {
      token: 'TEST',
      channel: '@fbtswap',
      fetchImpl: async () => {
        throw new Error('https://token-secret');
      }
    }),
    (e) => !e.message.includes('token-secret')
  );
});
test('CLI validates enums, fixtures cannot publish, and old helpers remain compatible', () => {
  assert.throws(() => parseOptions(['--fixture=x']), /DRY_RUN/);
  assert.throws(() => parseOptions(['--kind=invalid']));
  assert.throws(() => parseOptions(['--send-unsafe']));
  assert.equal(parseOptions(['--dry-run', '--kind=news']).kind, 'news');
  assert.equal(fmtUsd(null), '—');
  assert.equal(pct(null), '—');
  assert.equal(esc('<&>'), '&lt;&amp;&gt;');
  const post = buildPost({
    global: inputs.global,
    coins: inputs.coins,
    appUrl: 'https://fbtswap.ir'
  });
  assert.match(post, /Not financial advice/);
  assert.ok(post.length < 4096);
  assert.ok(hasInventedNumber('150000', allowedNumbers({ coins: [] })));
});
test('all CLI fixture previews run with no token, ledger writes, or real network requirement', () => {
  for (const kind of KINDS) {
    const result = spawnSync(
      process.execPath,
      [
        'scripts/channel-post.mjs',
        '--dry-run',
        `--kind=${kind}`,
        '--fixture=test/channel-editorial.fixture.json'
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          TELEGRAM_BOT_TOKEN: '',
          TELEGRAM_CHANNEL_ID: '',
          CHANNEL_STATE_PATH: join(
            tmpdir(),
            `fbt-channel-preview-${process.pid}`,
            'state.json'
          )
        }
      }
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /FIXTURE PREVIEW/);
  }
});
test('workflow mirrors template and has ten schedules, preview defaults, and persistent ledger', async () => {
  const yml = await readFile('.github/workflows/channel-post.yml', 'utf8');
  assert.equal(yml, await readFile('ci/channel-post.yml', 'utf8'));
  for (const slot of SLOTS) assert.ok(yml.includes(`cron: '${slot.cron}'`));
  assert.match(yml, /default: true/);
  assert.match(yml, /actions\/cache\/restore/);
  assert.match(yml, /actions\/cache\/save/);
  assert.match(yml, /always\(\)/);
  assert.doesNotMatch(yml, /GROQ_API_KEY/);
});

test('CoinLore receipt timestamps are explicit and cannot masquerade as source update times', async () => {
  const raw = inputs.coins.map((c) => ({
    ...c,
    marketProvider: 'coinlore',
    lastUpdated: null
  }));
  assert.equal(freshCoins(raw, now).length, 0);
  const loaded = await loadInputs('watchlist', {
    now,
    markets: async () => raw
  });
  assert.equal(loaded.coins[0].lastUpdated, null);
  const post = edition('watchlist', loaded);
  assert.ok(post.text);
  assert.match(post.text, /price freshness is not independently verified/);
  assert.equal(freshCoins(loaded.coins, now + 31 * 60000).length, 0);
  assert.equal(
    freshCoins(
      [
        {
          ...inputs.coins[0],
          lastUpdated: now - 3 * 3600000,
          observedAt: now,
          timestampBasis: 'receipt'
        }
      ],
      now
    ).length,
    0
  );
});
test('day and channel keys are isolated while invalid ledger entries fail closed', async () => {
  const state = ledger(),
    post = edition('education'),
    slot = SLOTS.find((s) => s.kind === 'education');
  let sends = 0;
  const opts = {
    edition: post,
    slot,
    channel: '@first',
    state,
    now,
    save: async () => {},
    send: async () => ({ message_id: ++sends })
  };
  await publishEdition(opts);
  await publishEdition({ ...opts, channel: '@second' });
  await publishEdition({
    ...opts,
    edition: { ...post, day: '2026-12-05' },
    now: now + 86400000
  });
  assert.equal(sends, 3);
  const folder = await mkdtemp(join(tmpdir(), 'channel-corrupt-'));
  try {
    const path = join(folder, 'state.json');
    await saveLedger(path, { version: 2, posts: { bad: null }, news: [] });
    await assert.rejects(readLedger(path), /INVALID_CHANNEL_LEDGER/);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('international news excludes non-English headlines rather than inventing translations', () => {
  const n = inputs.news[0];
  assert.equal(
    selectNews([{ ...n, lang: 'fa', title: 'خبر بازار امروز' }], [], now)
      .length,
    0
  );
  assert.equal(
    selectNews([{ ...n, lang: 'en', title: 'خبر بازار امروز' }], [], now)
      .length,
    0
  );
});
test('macro desk keeps original units, dates and sample limits; rejects stale and invalid observations', async () => {
  const { readMacro } = await import('../scripts/channel-intelligence.mjs');
  const rows = readMacro(inputs.macro, now);
  assert.equal(rows.length, 3);
  const post = edition('economy');
  assert.match(post.text, /index points/);
  assert.match(post.text, /not a ranking of countries/);
  assert.match(post.text, /not live execution quotes/);
  for (const extra of [
    { at: now - 6 * 86400000 },
    { source: '<b>fake' },
    { priceUsd: NaN },
    { symbol: 'UNKNOWN' }
  ])
    assert.equal(
      readMacro({ items: [{ ...rows[0], ...extra }] }, now).length,
      0
    );
  assert.equal(readMacro({ items: [rows[0], rows[0]] }, now).length, 1);
  assert.equal(
    edition('economy', { macro: null }).skip,
    'NO_VALID_MACRO_OBSERVATIONS'
  );
});
test('smart-money desk uses evidence-weighted ranking, dated receipts and explicit sample caveats', async () => {
  const { readSmartMoney, explorerLink } = await import(
    '../scripts/channel-intelligence.mjs'
  );
  const data = readSmartMoney(inputs.smartMoney, now);
  assert.equal(data.wallets.length, 1);
  assert.equal(data.trades.length, 1);
  assert.equal(
    explorerLink(1, '0x' + '1'.repeat(40)),
    'https://etherscan.io/address/0x' + '1'.repeat(40)
  );
  assert.equal(explorerLink(999, '0x' + '1'.repeat(40)), null);
  const text = edition('smartmoney').text;
  assert.match(text, /evidence-adjusted score/);
  assert.match(text, /not profitability/);
  assert.match(text, /etherscan.io\/tx\//);
  assert.match(text, /not a verified personal identity/);
  for (const extra of [
    { qualified: false },
    { score: null },
    { coverage: 0.2 },
    { winRate: 10 },
    { updatedAt: now - 8 * 86400000 },
    { sample: null },
    { address: 'made-up-wallet' }
  ]) {
    const payload = structuredClone(inputs.smartMoney);
    payload.leaderboard = [{ ...payload.leaderboard[0], ...extra }];
    assert.equal(readSmartMoney(payload, now).wallets.length, 0);
  }
  for (const extra of [
    { at: now - 16 * 60000 },
    { indexedAt: now - 25 * 3600000 },
    { schema: 'fake' }
  ])
    assert.equal(
      readSmartMoney({ ...inputs.smartMoney, ...extra }, now).trades.length,
      0
    );
});
test('transfers or invented receipt links cannot masquerade as ranked swaps; empty data is not fabricated', async () => {
  const { readSmartMoney } = await import(
    '../scripts/channel-intelligence.mjs'
  );
  for (const extra of [
    { hash: '0x123' },
    { wallet: 'bad' },
    { token: 'bad' },
    { side: 'TRANSFER' },
    { valueUsd: null },
    { at: now + 1 }
  ]) {
    const payload = structuredClone(inputs.smartMoney);
    payload.observed.windowSwaps = [
      { ...payload.observed.windowSwaps[0], ...extra }
    ];
    assert.equal(readSmartMoney(payload, now).trades.length, 0);
  }
  const noSmart = edition('briefing', { smartMoney: null });
  assert.match(
    noSmart.text,
    /No wallet identities, profits or trades have been invented/
  );
  assert.equal(
    edition('smartmoney', { smartMoney: null }).skip,
    'NO_FRESH_RECEIPT_BACKED_SMART_MONEY'
  );
  const max = structuredClone(inputs.smartMoney);
  for (let i = 4; i <= 5; i++) {
    max.leaderboard.push({
      ...max.leaderboard[0],
      address: '0x' + String(i).repeat(40)
    });
    max.observed.windowSwaps.push({
      ...max.observed.windowSwaps[0],
      hash: '0x' + String(i).repeat(64),
      wallet: '0x' + String(i).repeat(40)
    });
  }
  assert.ok(edition('smartmoney', { smartMoney: max }).text.length <= 4096);
});
test('deployed smart-money source is read-only, keyless and tied to the app origin', async () => {
  const { fetchChannelSmartMoney } = await import(
    '../scripts/channel-intelligence.mjs'
  );
  let called = 0;
  const out = await fetchChannelSmartMoney({
    appUrl: 'https://fbtswap.ir/#/global',
    now,
    fetchImpl: async (url, opts) => {
      called++;
      assert.equal(url.origin, 'https://fbtswap.ir');
      assert.equal(url.searchParams.get('prices'), '0');
      assert.equal(opts.method, undefined);
      assert.equal(opts.headers.Authorization, undefined);
      return { ok: true, json: async () => inputs.smartMoney };
    }
  });
  assert.equal(out.schema, inputs.smartMoney.schema);
  assert.equal(called, 1);
  await assert.rejects(
    fetchChannelSmartMoney({ appUrl: 'http://localhost' }),
    /INVALID_APP_URL/
  );
});
test('live-test briefing fetches all three desks independently and remains manual-only', async () => {
  assert.ok(!SLOTS.some((s) => s.kind === 'briefing'));
  const loaded = await loadInputs('briefing', {
    now,
    markets: async () => inputs.coins,
    macro: async () => {
      throw new Error('offline');
    },
    smartMoney: async () => inputs.smartMoney
  });
  assert.equal(loaded.macro, null);
  assert.equal(loaded.coins.length, 5);
  assert.equal(loaded.smartMoney.schema, inputs.smartMoney.schema);
  assert.ok(edition('briefing', loaded).text);
});

test('public pool fallback exposes receipts as unqualified observations, never invents a wallet ranking', async () => {
  const { fetchChannelSmartMoney, readSmartMoney } = await import(
    '../scripts/channel-intelligence.mjs'
  );
  const p = '0x' + '4'.repeat(40),
    token = '0x' + '2'.repeat(40),
    wallet = '0x' + '1'.repeat(40),
    hash = '0x' + '3'.repeat(64);
  const calls = [];
  const payload = await fetchChannelSmartMoney({
    now,
    fetchImpl: async (url) => {
      const u = new URL(url);
      calls.push(u.href);
      if (u.hostname === 'fbtswap.ir') return { ok: false };
      if (u.pathname.endsWith('/trades'))
        return {
          ok: true,
          json: async () => ({
            data: [
              {
                attributes: {
                  kind: 'buy',
                  volume_in_usd: '100000',
                  tx_from_address: wallet,
                  tx_hash: hash,
                  block_timestamp: new Date(now - 1000).toISOString()
                }
              },
              { attributes: { kind: 'transfer', volume_in_usd: '999999' } }
            ]
          })
        };
      return {
        ok: true,
        json: async () => ({
          included: [
            {
              type: 'token',
              id: 'eth_' + token,
              attributes: { symbol: 'TEST' }
            }
          ],
          data: [
            {
              attributes: { address: p },
              relationships: { base_token: { data: { id: 'eth_' + token } } }
            }
          ]
        })
      };
    }
  });
  assert.equal(calls.length, 3);
  const data = readSmartMoney(payload, now);
  assert.equal(data.poolSample, true);
  assert.equal(data.wallets.length, 0);
  assert.equal(data.trades[0].qualified, false);
  const post = edition('smartmoney', { smartMoney: payload });
  assert.match(post.text, /GeckoTerminal/);
  assert.match(post.text, /not the FBT qualified-wallet index/);
  assert.match(post.text, /No eligible wallet ranking/);
  assert.doesNotMatch(post.text, /1970/);
});
test('pool fallback still rejects invalid proofs, stale snapshots and forged qualification flags', async () => {
  const { readSmartMoney } = await import(
    '../scripts/channel-intelligence.mjs'
  );
  const base = {
    ...inputs.smartMoney.observed.windowSwaps[0],
    pool: '0x' + '4'.repeat(40),
    qualified: true
  };
  const sample = { source: 'geckoterminal', at: now, trades: [base] };
  assert.equal(
    readSmartMoney({ publicPoolSample: sample }, now).trades[0].qualified,
    false
  );
  for (const extra of [
    { hash: 'fake' },
    { pool: 'fake' },
    { side: 'TRANSFER' },
    { valueUsd: 0 },
    { at: now - 25 * 3600000 }
  ])
    assert.equal(
      readSmartMoney(
        { publicPoolSample: { ...sample, trades: [{ ...base, ...extra }] } },
        now
      ).trades.length,
      0
    );
  assert.equal(
    readSmartMoney(
      { publicPoolSample: { ...sample, at: now - 16 * 60000 } },
      now
    ).trades.length,
    0
  );
});
