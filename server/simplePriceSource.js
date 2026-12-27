import { readAiProviderResponse } from './aiProviderTransport.js';
import { evidenceNumber } from './aiEvidenceProvenance.js';
import { recordExternalRead, externalErrorCode } from './aiExternalConnections.js';

// Explicit provider identity, never symbol-only matching or a stock/share proxy.
const BACKUP = Object.freeze({
  bitcoin: { id: '90', symbol: 'BTC', nameid: 'bitcoin' },
  ethereum: { id: '80', symbol: 'ETH', nameid: 'ethereum' },
  solana: { id: '48543', symbol: 'SOL', nameid: 'solana' },
  binancecoin: { id: '2710', symbol: 'BNB', nameid: 'binance-coin' },
});
const fail = code => Object.assign(new Error(code), { code });
async function read(url, { timeoutMs, signal, fetchImpl }) {
  const response = await readAiProviderResponse(url, { headers: { accept: 'application/json', 'user-agent': 'fbt-swap-app/1.0' } }, { timeoutMs, signal, fetchImpl });
  if (!response.ok) throw Object.assign(new Error(`Upstream ${response.status}`), { status: response.status });
  return response.value;
}
export function normalizePriceIds(ids) {
  return [...new Set((Array.isArray(ids) ? ids : []).slice(0, 1000).filter(id => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,99}$/.test(id)))].slice(0, 250);
}
export async function readSimplePriceSnapshot({ ids, vs = 'usd', primaryUrl, timeoutMs = 12000, signal = null, fetchImpl = globalThis.fetch, retry = false } = {}) {
  const requested = normalizePriceIds(ids);
  const currency = String(vs).toLowerCase();
  if (!/^[a-z]{3,8}$/.test(currency)) throw fail('INVALID_QUOTE_CURRENCY');
  if (signal?.aborted) throw fail('ABORTED');
  const budget = Number.isFinite(timeoutMs) ? Math.min(30000, Math.max(1, timeoutMs)) : 12000;
  const hasBackup = currency === 'usd' && requested.some(id => Object.hasOwn(BACKUP, id));
  const deadline = Date.now() + budget, primaryDeadline = Date.now() + Math.max(1, Math.floor(budget * (hasBackup ? 0.6 : 1)));
  const prices = {}, providers = {}, times = [], attempts = [];
  if (!requested.length) return { prices, source: null, providers, observedAt: null, missingIds: [], dataStatus: 'unavailable', attempts };
  let lastError;
  const primaryAttempts = retry === true ? 2 : 1;
  for (let attempt = 0; attempt < primaryAttempts; attempt++) {
    try {
      const remaining = primaryDeadline - Date.now();
      if (remaining <= 0) throw fail('AI_PROVIDER_TIMEOUT');
      const raw = await read(primaryUrl, { timeoutMs: Math.max(1, Math.floor(remaining / (primaryAttempts - attempt))), signal, fetchImpl });
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw fail('INVALID_PRICE_RESPONSE');
      for (const id of requested) {
        const row = raw[id], price = evidenceNumber(row?.[currency]);
        if (price === null || price <= 0) continue;
        const declared = row?.last_updated_at;
        const parsedTime = declared == null ? null : evidenceNumber(declared);
        if (declared != null && parsedTime === null) continue;
        const timestamp = declared == null ? Date.now() : parsedTime * 1000;
        if (!Number.isFinite(timestamp) || Date.now() - timestamp > 900000 || timestamp - Date.now() > 60000) continue;
        prices[id] = { [currency]: price, [`${currency}_24h_change`]: evidenceNumber(row?.[`${currency}_24h_change`]) };
        providers[id] = 'coingecko'; times.push(timestamp);
      }
      const count = Object.keys(prices).length;
      recordExternalRead('coingecko-prices', { ok: count > 0, count, partial: count < requested.length, code: count ? (count < requested.length ? 'PARTIAL_DATA' : 'OK') : 'NO_USABLE_DATA' });
      attempts.push({ provider: 'coingecko', ok: count > 0 });
      break;
    } catch (error) {
      lastError = error; const code = externalErrorCode(error);
      recordExternalRead('coingecko-prices', { code }); attempts.push({ provider: 'coingecko', ok: false, code });
      if (signal?.aborted || error.code === 'ABORTED') throw fail('ABORTED');
      if (!(error.status === 429 || error.status >= 500 || code === 'NETWORK')) break;
    }
  }
  const missingBackup = requested.filter(id => !prices[id] && Object.hasOwn(BACKUP, id));
  if (currency === 'usd' && missingBackup.length && Date.now() < deadline) {
    try {
      const raw = await read(`https://api.coinlore.net/api/ticker/?id=${missingBackup.map(id => BACKUP[id].id).join(',')}`, { timeoutMs: Math.max(1, deadline - Date.now()), signal, fetchImpl });
      if (!Array.isArray(raw)) throw fail('INVALID_PRICE_RESPONSE');
      let count = 0;
      for (const id of missingBackup) {
        const identity = BACKUP[id];
        const candidates = raw.filter(row => String(row?.id) === identity.id && row.symbol === identity.symbol && row.nameid === identity.nameid);
        if (candidates.length !== 1) continue;
        const price = evidenceNumber(candidates[0].price_usd);
        if (price === null || price <= 0) continue;
        prices[id] = { usd: price, usd_24h_change: evidenceNumber(candidates[0].percent_change_24h) };
        providers[id] = 'coinlore'; times.push(Date.now()); count++;
      }
      recordExternalRead('coinlore-prices', { ok: count > 0, count, partial: count < missingBackup.length, code: count ? (count < missingBackup.length ? 'PARTIAL_DATA' : 'OK') : 'NO_USABLE_DATA' });
      attempts.push({ provider: 'coinlore', ok: count > 0 });
    } catch (error) {
      lastError = error; const code = externalErrorCode(error);
      recordExternalRead('coinlore-prices', { code }); attempts.push({ provider: 'coinlore', ok: false, code });
      if (signal?.aborted || error.code === 'ABORTED') throw fail('ABORTED');
    }
  }
  const missingIds = requested.filter(id => !prices[id]);
  if (!Object.keys(prices).length) throw Object.assign(fail('PRICE_DATA_UNAVAILABLE'), { causeCode: externalErrorCode(lastError) });
  const sources = [...new Set(Object.values(providers))];
  return { prices, providers, source: sources.length === 1 ? sources[0] : 'mixed', observedAt: Math.min(...times),
    missingIds, dataStatus: missingIds.length ? 'partial' : 'live', attempts };
}
