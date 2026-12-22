/** Real readers/agents/broker, fixture only at the upstream HTTP boundary. */
import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readMarketQuote, readMarketCandles, safeMarketFailure } from '../../server/agentHub/native/market.js';
import { createDataAccess } from '../../server/agentHub/native/data.js';
import { runNativeAgent } from '../../server/agentHub/native/agents.js';
import { createAgentHub } from '../../server/agentHub/index.js';

const original = globalThis.fetch;
afterEach(() => { globalThis.fetch = original; });
const DAY = 86400000, TODAY = Math.floor(Date.now() / DAY) * DAY;
const http = (body, status = 200) => ({ ok: status < 400, status, headers: { get: () => null },
  json: async () => body, text: async () => JSON.stringify(body) });
const unavailable = Object.assign(new Error('fixture connection failure; do-not-echo-secret'), { cause: { code: 'ECONNRESET' } });
const primaryDown = { fetchCoinDetail: async () => { throw unavailable; }, fetchDailyCloses: async () => { throw unavailable; } };
const stats = { last: '2500', open: '2400', high: '2600', low: '2300', volume: '30000' };
function candles(url) {
  const from = Date.parse(url.searchParams.get('start')), end = Date.parse(url.searchParams.get('end'));
  const rows = [];
  for (let t = from; t < end; t += DAY) {
    const c = 2000 + (t - TODAY) / DAY + Math.sin((t - TODAY) / DAY) * 15;
    rows.unshift([t / 1000, c - 10, c + 10, c - 2, c, 100]);
  }
  return rows;
}
function upstream() {
  const calls = [];
  globalThis.fetch = async (raw, init = {}) => {
    const url = new URL(raw);
    calls.push({ url, init });
    if (url.hostname === 'api.coingecko.com' || url.hostname === 'pro-api.coingecko.com') return http({ error: 'fixture quota exceeded' }, 429);
    assert.equal(url.hostname, 'api.exchange.coinbase.com');
    if (url.pathname.endsWith('/stats')) return http(stats);
    assert.equal(url.searchParams.get('granularity'), '86400');
    return http(candles(url));
  };
  return calls;
}

describe('independent native market rail', () => {
  it('runs the Persian analyst through real provider wiring when CoinGecko returns 429', async () => {
    const calls = upstream();
    const out = await runNativeAgent('ai-trading-analyst', { text: 'اتریوم را تحلیل کن' }, createDataAccess());
    assert.equal(out.ok, true);
    assert.equal(out.dataStatus, 'live');
    assert.equal(out.data.marketReads.length, 2);
    assert.ok(out.data.marketReads.every(row => row.source === 'Coinbase Exchange' && row.status === 'live'));
    assert.match(out.text, /Coinbase Exchange/);
    assert.match(out.text, /SMA20/);
    assert.match(out.text, /RSI/);
    assert.ok(out.citations.every(url => url.startsWith('https://api.exchange.coinbase.com/products/ETH-USD/')));
    assert.ok(calls.some(c => c.url.hostname.includes('coingecko')));
    assert.equal(calls.filter(c => c.url.hostname === 'api.exchange.coinbase.com').length, 2);
    for (const { url, init } of calls) {
      assert.ok(!decodeURIComponent(url.href).includes('تحلیل'));
      assert.equal(init.body, undefined);
    }
  });

  it('backtests actual daily backup candles and attributes them to the correct venue', async () => {
    const calls = upstream();
    const out = await runNativeAgent('strategy-backtesting-agent', { text: 'Backtest SMA 20/50 on BTC' }, createDataAccess());
    assert.equal(out.ok, true);
    assert.equal(out.dataStatus, 'live');
    assert.match(out.text, /daily closes from Coinbase Exchange/);
    assert.equal(out.data.marketReads[0].source, 'Coinbase Exchange');
    assert.equal(calls.filter(c => c.url.pathname.endsWith('/candles')).length, 2);
  });

  it('requires NEW exact-source consent before the broker can use the fallback, and stores real computed output', async () => {
    const calls = upstream();
    const owner = `device:market-${randomUUID()}`;
    const hub = createAgentHub({ env: { AGENT_HUB_ENABLED: 'true', NODE_ENV: 'test' } });
    const agentId = 'fbt-native:ai-trading-analyst';
    const { agent } = await hub.broker.getAgent({ owner, agentId });
    assert.deepEqual(agent.dataSources, ['CoinGecko', 'Coinbase Exchange']);
    assert.deepEqual(agent.dataDisclosure.map(row => row.source), agent.dataSources);
    const input = { owner, agentId, idempotencyKey: randomUUID(), body: { taskText: 'Analyse ETH',
      consent: { approved: true, categories: ['task_text'], nativeDataApproved: true, nativeDataSources: ['CoinGecko'] } } };
    assert.equal((await hub.broker.createTask(input)).code, 'NATIVE_DATA_CONSENT_REQUIRED');
    assert.equal(calls.length, 0);
    input.body.consent.nativeDataSources = agent.dataSources;
    const out = await hub.broker.createTask(input);
    assert.equal(out.task.state, 'completed');
    assert.equal(out.task.result.data.dataStatus, 'live');
    assert.equal(out.task.result.data.marketReads[0].source, 'Coinbase Exchange');
    const saved = await hub.broker.getTask({ owner, taskId: out.task.id });
    assert.deepEqual(saved.task.result, out.task.result);
    const count = calls.length;
    assert.equal((await hub.broker.createTask(input)).replay, true);
    assert.equal(calls.length, count);
  });

  it('does not invent global market cap or quote volume from single-venue base volume', async () => {
    const row = await readMarketQuote('ethereum', { providers: primaryDown, fetchImpl: async () => http(stats) });
    assert.equal(row.price, 2500);
    assert.equal(row.mcap, null);
    assert.equal(row.volume, null);
    assert.equal(row.rank, null);
    assert.equal(row.venueOnly, true);
    assert.equal(row.quoteCurrency, 'USD');
  });

  it('reads 365 completed DAILY candles with at most two <=300-point requests, not four-day OHLC', async () => {
    const calls = [];
    const bars = await readMarketCandles('bitcoin', 365, { providers: primaryDown, fetchImpl: async raw => {
      const url = new URL(raw); calls.push(url);
      return http([...candles(url), [TODAY / 1000, 1, 10, 5, 9, 1]]); // must exclude open candle
    } });
    assert.equal(calls.length, 2);
    assert.equal(bars.length, 365);
    assert.equal(bars.at(-1).t, TODAY - DAY);
    assert.ok(bars.every((b, i) => !i || b.t - bars[i - 1].t === DAY));
    for (const url of calls) {
      assert.equal(url.searchParams.get('granularity'), '86400');
      assert.ok((Date.parse(url.searchParams.get('end')) - Date.parse(url.searchParams.get('start'))) / DAY < 300);
    }
  });

  it('does not use the fallback if CoinGecko returns valid prices and completed daily closes', async () => {
    let calls = 0;
    const providers = { fetchCoinDetail: async () => ({ price: 123 }),
      fetchDailyCloses: async () => [{ t: TODAY, c: 999 }, { t: TODAY - DAY, c: 123 }, { t: TODAY - 2 * DAY, c: 120 }] };
    const fetchImpl = async () => { calls++; throw new Error('unexpected fallback'); };
    assert.equal((await readMarketQuote('bitcoin', { providers, fetchImpl })).price, 123);
    const bars = await readMarketCandles('bitcoin', 180, { providers, fetchImpl });
    assert.equal(bars.length, 2);
    assert.equal(bars.at(-1).c, 123);
    assert.equal(calls, 0);
  });

  it('rejects stale/discontinuous or malformed history rather than inventing missing candles', async () => {
    await assert.rejects(readMarketCandles('ethereum', 180, { providers: primaryDown, fetchImpl: async raw => {
      const rows = candles(new URL(raw)); rows.splice(20, 1); return http(rows);
    } }), err => err.attempts[1].code === 'INVALID_RESPONSE');
    await assert.rejects(readMarketQuote('ethereum', { providers: primaryDown, fetchImpl: async () => http({ last: 0 }) }),
      err => err.attempts[1].code === 'INVALID_RESPONSE');
  });

  it('never guesses a product from an unsupported or prototype coin ID', async () => {
    let calls = 0;
    for (const id of ['some-unknown-coin', '__proto__', 'constructor', 'toString']) {
      await assert.rejects(readMarketQuote(id, { providers: primaryDown, fetchImpl: async () => { calls++; } }),
        err => err.attempts[1].code === 'UNSUPPORTED_ASSET');
    }
    assert.equal(calls, 0);
  });

  it('records source-specific network/access failure codes without exposing raw URLs, response bodies or keys', async () => {
    globalThis.fetch = async raw => {
      if (new URL(raw).hostname.includes('coingecko')) throw unavailable;
      return http({ error: 'do-not-echo-secret' }, 403);
    };
    const out = await runNativeAgent('ai-trading-analyst', { text: 'اتریوم را تحلیل کن' }, createDataAccess());
    assert.equal(out.dataStatus, 'unavailable');
    assert.ok(out.data.marketReads.some(row => row.source === 'CoinGecko' && row.code === 'NETWORK_ERROR'));
    assert.ok(out.data.marketReads.some(row => row.source === 'Coinbase Exchange' && row.code === 'ACCESS_DENIED' && row.httpStatus === 403));
    assert.match(out.text, /HTTPS/);
    assert.doesNotMatch(JSON.stringify(out), /do-not-echo-secret/);
  });

  it('aborts a hung fallback inside the same shared read budget', async () => {
    let aborted = false;
    const before = performance.now();
    await assert.rejects(readMarketQuote('ethereum', { providers: primaryDown, timeoutMs: 500,
      fetchImpl: (_url, { signal }) => new Promise((_, reject) => {
        signal.addEventListener('abort', () => { aborted = true; reject(Object.assign(new Error('abort'), { name: 'AbortError' })); }, { once: true });
      }) }), err => err.attempts[1].code === 'TIMEOUT');
    assert.equal(aborted, true);
    assert.ok(performance.now() - before < 1500);
  });

  it('does not quietly enable the new source for consumers without the explicit reader option', async () => {
    let calls = 0;
    const data = createDataAccess({}, { providerLoader: async () => primaryDown });
    globalThis.fetch = async () => { calls++; throw new Error('not approved'); };
    await assert.rejects(data.coinDetail('ethereum'));
    assert.equal(calls, 0);
  });

  it('classifies DNS, quota, timeout and access separately without echoing error strings', () => {
    assert.equal(safeMarketFailure({ status: 429 }, 'CoinGecko').code, 'RATE_LIMITED');
    assert.equal(safeMarketFailure({ status: 401 }, 'CoinGecko').code, 'ACCESS_DENIED');
    assert.equal(safeMarketFailure({ name: 'AbortError' }, 'CoinGecko').code, 'TIMEOUT');
    assert.equal(safeMarketFailure({ cause: { code: 'ENOTFOUND' } }, 'CoinGecko').code, 'DNS_ERROR');
  });
});
