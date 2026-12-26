#!/usr/bin/env node
/** International English channel editor. Live publishing only when explicitly invoked without
 * --dry-run. No import-time I/O. Existing pure formatting exports stay compatible. */
import { readFile, writeFile, mkdir, rename, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fetchMarkets, fetchGlobal } from '../server/providers.js';
import { fetchNews } from '../server/news.js';
import { channelShareKeyboard } from './channel-discovery.mjs';
import {
  selectSlot,
  buildEdition,
  publishEdition,
  editorialClock,
  KINDS
} from './channel-editorial.mjs';
import {
  fetchChannelMacro,
  fetchChannelSmartMoney
} from './channel-intelligence.mjs';
export {
  fmtUsd,
  pct,
  esc,
  allowedNumbers,
  hasInventedNumber,
  buildPost
} from './channel-format.mjs';

export async function fetchDerivatives({
  fetchImpl = fetch,
  now = Date.now()
} = {}) {
  const get = async (path) => {
    const r = await fetchImpl(`https://fapi.binance.com/fapi/v1/${path}`, {
      signal: AbortSignal.timeout(10000)
    });
    if (!r.ok) throw new Error('DERIVATIVES_SOURCE_UNAVAILABLE');
    return r.json();
  };
  const settled = await Promise.allSettled(
    ['BTCUSDT', 'ETHUSDT'].map(async (symbol) => {
      const [premium, oi, raw] = await Promise.all([
        get(`premiumIndex?symbol=${symbol}`),
        get(`openInterest?symbol=${symbol}`),
        get(`klines?symbol=${symbol}&interval=1h&limit=26`)
      ]);
      if (
        premium.symbol !== symbol ||
        oi.symbol !== symbol ||
        !Array.isArray(raw)
      )
        throw new Error('INVALID_DERIVATIVES_PAYLOAD');
      const bars = raw
        .filter((b) => Array.isArray(b) && Number(b[6]) < now)
        .slice(-24);
      // Require continuous, closed hourly candles, not a 24-row gapped sample.
      if (
        bars.length !== 24 ||
        bars.some(
          (b, i) =>
            Number(b[6]) - Number(b[0]) !== 3599999 ||
            (i && Number(b[0]) - Number(bars[i - 1][0]) !== 3600000) ||
            ![b[2], b[3], b[4]].every(
              (v) => Number(v) > 0 && Number.isFinite(Number(v))
            ) ||
            Number(b[2]) < Number(b[3]) ||
            Number(b[4]) < Number(b[3]) ||
            Number(b[4]) > Number(b[2])
        )
      )
        throw new Error('INVALID_CLOSED_HISTORY');
      return {
        symbol,
        mark: Number(premium.markPrice),
        funding:
          premium.lastFundingRate == null
            ? NaN
            : Number(premium.lastFundingRate),
        nextFundingAt: Number(premium.nextFundingTime),
        openInterest: Number(oi.openInterest),
        high: Math.max(...bars.map((b) => Number(b[2]))),
        low: Math.min(...bars.map((b) => Number(b[3]))),
        close: Number(bars.at(-1)[4]),
        lastCloseAt: Number(bars.at(-1)[6]),
        at: Math.min(Number(premium.time), Number(oi.time))
      };
    })
  );
  return settled.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
}

function stampReceipts(rows, now) {
  return rows.map((c) =>
    c.marketProvider === 'coinlore' && c.lastUpdated == null
      ? { ...c, observedAt: now, timestampBasis: 'receipt' }
      : c
  );
}

/** Request only the desk's inputs. An outage skips that edition, never emits
 * a synthetic fallback disguised as market analysis. Providers are read-only. */
export async function loadInputs(
  kind,
  {
    markets = fetchMarkets,
    global = fetchGlobal,
    news = fetchNews,
    derivatives = fetchDerivatives,
    macro = fetchChannelMacro,
    smartMoney = fetchChannelSmartMoney,
    appUrl = process.env.WEBAPP_URL || 'https://fbtswap.ir',
    now = Date.now()
  } = {}
) {
  if (kind === 'economy') {
    const [quotes, headlines] = await Promise.allSettled([
      macro(),
      news({ now })
    ]);
    if (quotes.status !== 'fulfilled')
      throw new Error('MACRO_SOURCE_UNAVAILABLE');
    return {
      macro: quotes.value,
      news: headlines.status === 'fulfilled' ? headlines.value.items : []
    };
  }
  if (kind === 'smartmoney')
    return { smartMoney: await smartMoney({ appUrl, now }) };
  if (kind === 'briefing') {
    const [market, quotes, smart] = await Promise.allSettled([
      markets({ perPage: 10 }),
      macro(),
      smartMoney({ appUrl, now })
    ]);
    return {
      coins:
        market.status === 'fulfilled' ? stampReceipts(market.value, now) : [],
      macro: quotes.status === 'fulfilled' ? quotes.value : null,
      smartMoney: smart.status === 'fulfilled' ? smart.value : null
    };
  }
  if (kind === 'news') return { news: (await news({ now })).items };
  if (kind === 'futures') return { futures: await derivatives({ now }) };
  if (['education', 'promo'].includes(kind)) return {};
  const received = await markets({ perPage: 100 });
  // CoinLore supplies no per-ticker update time. Preserve that uncertainty;
  // receipt time is labelled explicitly and never called a source timestamp.
  const coins = stampReceipts(received, now);
  const g = ['market', 'recap'].includes(kind)
    ? await global().catch(() => null)
    : null;
  return { coins, global: g };
}
export async function sendTelegram(
  text,
  { token, channel, fetchImpl = fetch }
) {
  if (!token || !channel || text.length > 4096)
    throw new Error('INVALID_TELEGRAM_CONFIGURATION');
  let response;
  try {
    response = await fetchImpl(
      `https://api.telegram.org/bot${token}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: channel,
          text,
          parse_mode: 'HTML',
          reply_markup: channelShareKeyboard(),
          link_preview_options: { is_disabled: true }
        }),
        signal: AbortSignal.timeout(20000)
      }
    );
  } catch {
    throw new Error('TELEGRAM_TRANSPORT_UNCONFIRMED');
  }
  const json = await response.json().catch(() => ({}));
  // Do not print Telegram descriptions or fetch errors: they can contain the
  // token-bearing request URL. No automatic retry after an ambiguous send.
  if (
    !response.ok ||
    !json.ok ||
    !Number.isSafeInteger(json.result?.message_id)
  )
    throw new Error(`TELEGRAM_REJECTED_${response.status}`);
  return json.result;
}
export function parseOptions(args) {
  const out = { dryRun: false, kind: 'auto', fixture: null };
  for (const arg of args) {
    if (arg === '--dry-run') out.dryRun = true;
    else if (arg.startsWith('--kind=')) out.kind = arg.slice(7);
    else if (arg.startsWith('--fixture=')) out.fixture = arg.slice(10);
    else throw new Error('UNKNOWN_ARGUMENT');
  }
  if (!['auto', ...KINDS].includes(out.kind))
    throw new Error('INVALID_POST_KIND');
  if (out.fixture && !out.dryRun) throw new Error('FIXTURES_REQUIRE_DRY_RUN');
  return out;
}
export async function readLedger(path) {
  try {
    const state = JSON.parse(await readFile(path, 'utf8'));
    if (
      state.version !== 2 ||
      !state.posts ||
      typeof state.posts !== 'object' ||
      Array.isArray(state.posts) ||
      !Object.values(state.posts).every(
        (p) =>
          p &&
          Number.isFinite(p.at) &&
          ['sending', 'sent', 'unknown'].includes(p.status)
      ) ||
      !Array.isArray(state.news) ||
      !state.news.every((k) => typeof k === 'string')
    )
      throw new Error('INVALID_CHANNEL_LEDGER');
    return state;
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 2, posts: {}, news: [] };
    throw new Error('INVALID_CHANNEL_LEDGER'); // Fail closed; don't erase dedupe.
  }
}
export async function saveLedger(path, state) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(`${path}.tmp`, JSON.stringify(state, null, 2), {
    mode: 0o600
  });
  await rename(`${path}.tmp`, path);
}
export function workflowNotice(title, message) {
  if (process.env.GITHUB_ACTIONS !== 'true') return;
  const encoded = String(message)
    .replace(/%/g, '%25')
    .replace(/\r/g, '%0D')
    .replace(/\n/g, '%0A');
  console.log(`::notice title=${title}::${encoded}`);
}
async function main() {
  const options = parseOptions(process.argv.slice(2));
  const now = Date.now();
  const fixture = options.fixture
    ? JSON.parse(await readFile(resolve(options.fixture), 'utf8'))
    : null;
  const clock = fixture?.now ?? now;
  const slot = selectSlot({
    now: clock,
    schedule: options.kind === 'auto' ? process.env.CHANNEL_SCHEDULE || '' : '',
    kind: options.kind
  });
  if (!slot) {
    console.log('SKIPPED: OUTSIDE_EDITORIAL_WINDOW');
    return;
  }
  const channel = String(process.env.TELEGRAM_CHANNEL_ID || '').trim();
  const token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (
    !options.dryRun &&
    (!token || !/^(@[A-Za-z][A-Za-z0-9_]{4,}|-100\d+)$/.test(channel))
  )
    throw new Error('TELEGRAM_CONFIGURATION_REQUIRED');
  const path = resolve(
    process.env.CHANNEL_STATE_PATH || '.channel-state/state.json'
  );
  const lock = `${path}.lock`;
  if (!options.dryRun) {
    await mkdir(dirname(path), { recursive: true });
    try {
      await mkdir(lock);
    } catch {
      throw new Error('CHANNEL_LOCKED: verify previous process has stopped');
    }
  }
  try {
    const state = await readLedger(path);
    const key = `${channel}|${editorialClock(clock).day}|${slot.id}`;
    if (!options.dryRun && state.posts[key]) {
      console.log('SKIPPED: SLOT_ALREADY_ATTEMPTED');
      return;
    }
    let inputs;
    try {
      inputs = fixture?.inputs || (await loadInputs(slot.kind, { now: clock }));
    } catch {
      throw new Error(
        `${slot.kind.toUpperCase()}_SOURCE_UNAVAILABLE: no post sent`
      );
    }
    const edition = buildEdition({
      ...inputs,
      slot,
      now: clock,
      seenNews: state.news,
      appUrl: process.env.WEBAPP_URL || 'https://fbtswap.ir'
    });
    if (edition.skip && edition.skip !== 'NO_FRESH_UNSEEN_NEWS')
      throw new Error(`${edition.skip}: no post sent`);
    if (fixture && edition.text)
      edition.text = `🧪 FIXTURE PREVIEW — NOT FOR PUBLICATION\n\n${edition.text}`;
    const result = await publishEdition({
      edition,
      slot,
      channel,
      state,
      now: clock,
      dryRun: options.dryRun,
      save: (s) => saveLedger(path, s),
      send: (text) => sendTelegram(text, { token, channel })
    });
    if (result.status === 'preview') {
      console.log(result.text);
      workflowNotice('Channel preview', result.text);
    } else {
      if (result.status === 'sent') {
        result.channel = channel;
        result.messageUrl = channel.startsWith('@')
          ? `https://t.me/${channel.slice(1)}/${result.messageId}`
          : null;
      }
      console.log(JSON.stringify(result));
      workflowNotice('Channel publication', JSON.stringify(result));
    }
  } finally {
    if (!options.dryRun) await rm(lock, { recursive: true, force: true });
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
