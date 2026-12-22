/** Native market reads: independent, disclosed rails with one shared deadline.
 * Coinbase is a single USD venue, NOT a replacement market-cap/volume aggregate.
 * Identity is a curated coin-id → product map, never an arbitrary ticker guess.
 */
export const COINBASE_SOURCE = 'Coinbase Exchange';
const BASE = 'https://api.exchange.coinbase.com';
const DAY = 86_400_000;
const PRODUCTS = Object.freeze({ bitcoin: 'BTC-USD', ethereum: 'ETH-USD', solana: 'SOL-USD',
  litecoin: 'LTC-USD', 'bitcoin-cash': 'BCH-USD', dogecoin: 'DOGE-USD', chainlink: 'LINK-USD',
  avalanche: 'AVAX-USD', 'avalanche-2': 'AVAX-USD', uniswap: 'UNI-USD', aave: 'AAVE-USD' });

export function safeMarketFailure(error, source) {
  const status = Number(error?.status);
  const networkCode = String(error?.cause?.code || error?.code || '');
  const code = status === 429 ? 'RATE_LIMITED' : [401, 403].includes(status) ? 'ACCESS_DENIED'
    : status === 404 ? 'NOT_LISTED' : status >= 500 ? 'UPSTREAM_ERROR'
    : ['AbortError', 'TimeoutError'].includes(error?.name) || /^(DATA_TIMEOUT|ETIMEDOUT|ESOCKETTIMEDOUT|UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT|UND_ERR_BODY_TIMEOUT)$/.test(networkCode) ? 'TIMEOUT'
    : networkCode === 'INVALID_RESPONSE' || error?.name === 'SyntaxError' ? 'INVALID_RESPONSE'
    : networkCode === 'UNSUPPORTED_ASSET' ? 'UNSUPPORTED_ASSET'
    : /ENOTFOUND|EAI_AGAIN/.test(networkCode) ? 'DNS_ERROR'
    : /ECONNRESET|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|UND_ERR/.test(networkCode) || error?.message === 'fetch failed' ? 'NETWORK_ERROR'
    : 'UNAVAILABLE';
  return { source, code, ...(status >= 400 && status <= 599 ? { status } : {}) };
}

function invalid() { return Object.assign(new Error('Invalid market response'), { code: 'INVALID_RESPONSE' }); }
const positive = value => value !== null && value !== '' && Number.isFinite(Number(value)) && Number(value) > 0;

async function json(path, timeoutMs, fetchImpl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1, timeoutMs));
  try {
    const res = await fetchImpl(`${BASE}${path}`, { signal: controller.signal,
      headers: { accept: 'application/json', 'user-agent': 'fbt-swap-app/1.0' } });
    if (!res.ok) throw Object.assign(new Error('Market provider HTTP error'), { status: res.status });
    return await res.json();
  } finally { clearTimeout(timer); }
}

async function fallbackQuote(id, { timeoutMs, fetchImpl, now }) {
  const product = Object.hasOwn(PRODUCTS, id) ? PRODUCTS[id] : null;
  if (!product) throw Object.assign(new Error('No curated product'), { code: 'UNSUPPORTED_ASSET' });
  const row = await json(`/products/${product}/stats`, timeoutMs, fetchImpl);
  if (!positive(row?.last)) throw invalid();
  const price = Number(row.last), open = positive(row.open) ? Number(row.open) : null;
  return { id, symbol: product.split('-')[0], price, change24h: open ? (price / open - 1) * 100 : null,
    high24h: positive(row.high) ? Number(row.high) : null, low24h: positive(row.low) ? Number(row.low) : null,
    // Coinbase reports base-asset volume, not global USD volume: leave it unread.
    volume: null, mcap: null, rank: null, supply: null, marketProvider: 'coinbase-exchange',
    source: COINBASE_SOURCE, sourceUrl: `${BASE}/products/${product}/stats`, quoteCurrency: 'USD',
    readAt: now(), venueOnly: true };
}

async function fallbackCandles(id, days, { timeoutMs, fetchImpl, now }) {
  const product = Object.hasOwn(PRODUCTS, id) ? PRODUCTS[id] : null;
  if (!product) throw Object.assign(new Error('No curated product'), { code: 'UNSUPPORTED_ASSET' });
  const today = Math.floor(now() / DAY) * DAY;
  const start = today - Math.max(1, Math.min(365, Number(days) || 180)) * DAY;
  const deadline = now() + timeoutMs;
  const bars = new Map();
  // Coinbase caps one response at 300 candles. At most two sequential requests.
  for (let from = start; from < today; from += 299 * DAY) {
    const end = Math.min(today, from + 299 * DAY);
    const remaining = deadline - now();
    if (remaining < 1) throw Object.assign(new Error('Market deadline'), { name: 'TimeoutError' });
    const params = new URLSearchParams({ granularity: '86400', start: new Date(from).toISOString(), end: new Date(end).toISOString() });
    const rows = await json(`/products/${product}/candles?${params}`, remaining, fetchImpl);
    if (!Array.isArray(rows)) throw invalid();
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 5 || ![row[0], ...row.slice(1, 5)].every(Number.isFinite)) continue;
      const [seconds, l, h, o, c] = row, t = seconds * 1000;
      if (t < from || t >= end || t >= today || t % DAY || Math.min(l, h, o, c) <= 0 || h < Math.max(l, o, c) || l > Math.min(o, c)) continue;
      bars.set(t, { t, o, h, l, c, source: COINBASE_SOURCE,
        sourceUrl: `${BASE}/products/${product}/candles`, quoteCurrency: 'USD' });
    }
  }
  const sorted = [...bars.values()].sort((a, b) => a.t - b.t);
  if (!sorted.length) throw invalid();
  // Daily indicators must not silently count missing days as adjacent days.
  if (sorted.at(-1).t !== today - DAY || sorted.some((b, i) => i && b.t - sorted[i - 1].t !== DAY)) throw invalid();
  return sorted;
}

async function read({ primary, fallback, id, timeoutMs, fetchImpl, now, valid }) {
  const budget = Math.max(250, Math.min(14_000, Number(timeoutMs) || 14_000));
  const deadline = now() + budget;
  const attempts = [];
  try {
    const value = await primary(Math.min(4_000, Math.floor(budget / 2)));
    if (!valid(value)) throw invalid();
    return value;
  } catch (error) { attempts.push(safeMarketFailure(error, 'CoinGecko')); }
  try {
    const remaining = deadline - now();
    if (remaining < 250) throw Object.assign(new Error('Market deadline'), { name: 'TimeoutError' });
    return await fallback(id, { timeoutMs: remaining, fetchImpl, now });
  } catch (error) { attempts.push(safeMarketFailure(error, COINBASE_SOURCE)); }
  throw Object.assign(new Error('Named market sources unavailable'), { code: 'MARKET_DATA_UNAVAILABLE', attempts });
}

export function readMarketQuote(id, { providers, timeoutMs = 9_000, fetchImpl = (...args) => fetch(...args), now = Date.now } = {}) {
  return read({ id, timeoutMs, fetchImpl, now, fallback: fallbackQuote,
    primary: ms => providers.fetchCoinDetail(id, 'usd', { timeoutMs: ms, retry: false, allowCoinLoreFallback: false }),
    valid: value => positive(value?.price) });
}

export function readMarketCandles(id, days, { providers, timeoutMs = 14_000, fetchImpl = (...args) => fetch(...args), now = Date.now } = {}) {
  const windowDays = Math.max(1, Math.min(365, Math.floor(Number(days) || 180)));
  return read({ id, timeoutMs, fetchImpl, now, fallback: (asset, options) => fallbackCandles(asset, windowDays, options),
    // Use actual DAILY closes. CoinGecko OHLC >31 days has four-day granularity.
    primary: async ms => {
      const raw = await providers.fetchDailyCloses(id, windowDays, 'usd', { timeoutMs: ms });
      const today = Math.floor(now() / DAY) * DAY;
      const byTime = new Map();
      for (const b of Array.isArray(raw) ? raw : []) {
        if (Number.isFinite(b?.t) && b.t % DAY === 0 && Number.isFinite(b.c) && b.c > 0
          && b.t >= today - windowDays * DAY && b.t < today) byTime.set(b.t, { t: b.t, c: b.c });
      }
      const bars = [...byTime.values()].sort((a, b) => a.t - b.t);
      if (!bars.length || bars.at(-1).t !== today - DAY || bars.some((b, i) => i && b.t - bars[i - 1].t !== DAY)) throw invalid();
      return bars;
    },
    valid: value => Array.isArray(value) && value.length > 0 });
}

export function marketEvidence(read, kind) {
  const value = read?.value;
  const usable = read?.ok && (kind === 'quote' ? positive(value?.price) : Array.isArray(value) && value.length > 0);
  if (usable) return [{ kind, source: (kind === 'quote' ? value.source : value[0]?.source) || 'CoinGecko', status: 'live' }];
  const attempts = read?.attempts?.length ? read.attempts : [{ source: 'CoinGecko', code: read?.failure?.code || (read?.code === 'DATA_TIMEOUT' ? 'TIMEOUT' : 'INVALID_RESPONSE') }];
  return attempts.map(row => ({ kind, source: row.source === COINBASE_SOURCE ? COINBASE_SOURCE : 'CoinGecko', status: 'unavailable', code: row.code,
    ...(Number.isInteger(row.status) ? { httpStatus: row.status } : {}) }));
}

const REASONS = {
  RATE_LIMITED: ['محدودیت تعداد درخواست؛ سهمیه یا نرخ درخواست سرور بررسی شود.', 'Rate limited; check the server request quota/rate.'],
  ACCESS_DENIED: ['دسترسی رد شد؛ کلید، نوع پلن و محدودیت IP سرور بررسی شود.', 'Access denied; check the server API key, plan and IP restrictions.'],
  NETWORK_ERROR: ['اتصال شبکه قطع شد؛ دسترسی خروجی HTTPS سرور به این منبع بررسی شود.', 'Network connection failed; check server HTTPS egress to this source.'],
  DNS_ERROR: ['نام میزبان حل نشد؛ DNS سرور بررسی شود.', 'Hostname lookup failed; check server DNS.'],
  TIMEOUT: ['مهلت اتصال تمام شد؛ شبکه و پاسخ‌گویی منبع بررسی شود.', 'Read timed out; check connectivity and upstream availability.'],
  NOT_LISTED: ['این دارایی در منبع فهرست نشده است.', 'This asset is not listed by the source.'],
  UNSUPPORTED_ASSET: ['برای این شناسه، جفت USD معتبر در منبع جایگزین تعریف نشده است.', 'No curated USD product is configured for this asset on the backup venue.'],
  INVALID_RESPONSE: ['پاسخ خالی، نامعتبر یا تاریخچهٔ روزانه ناقص بود.', 'The response was empty, invalid, or lacked continuous daily history.'],
  UPSTREAM_ERROR: ['خود سرویس منبع خطای سرور برگرداند.', 'The upstream returned a server error.'],
  UNAVAILABLE: ['منبع قابل خواندن نبود؛ اتصال و تنظیمات سرور بررسی شود.', 'The source could not be read; check server connectivity/configuration.']
};
export function marketFailureLines(reads, fa) {
  return reads.filter(row => row.status !== 'live').map(row => {
    const reason = row.code === 'ACCESS_DENIED' && row.source === COINBASE_SOURCE
      ? (fa ? 'دسترسی منبع عمومی رد شد؛ محدودیت IP/منطقه و میزبانی بررسی شود. کلید Coinbase لازم نیست.' : 'Public endpoint access denied; check hosting IP/region restrictions. No Coinbase API key is required.')
      : (REASONS[row.code] || REASONS.UNAVAILABLE)[fa ? 0 : 1];
    return `- ${row.source} · ${row.kind}: ${row.code || 'UNAVAILABLE'}${row.httpStatus ? ` (HTTP ${row.httpStatus})` : ''} — ${reason}`;
  });
}

export function marketCitations(coinId, ...reads) {
  const urls = [];
  for (const read of reads) {
    if (!read?.ok) continue;
    const value = Array.isArray(read.value) ? read.value[0] : read.value;
    if (value?.source === COINBASE_SOURCE && value.sourceUrl?.startsWith(`${BASE}/products/`)) urls.push(value.sourceUrl);
    else if (value) urls.push(`https://www.coingecko.com/en/coins/${encodeURIComponent(coinId)}`);
  }
  return [...new Set(urls)];
}
