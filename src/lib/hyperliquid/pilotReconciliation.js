/** Read-only recovery. Never signs, re-submits or opens/protects/closes a position.
 * A terminal matching entry AND a subsequently observed flat market with no
 * open orders can release the local uncertainty block. UnknownOid is NOT proof
 * of failure. External account changes remain outside this browser's control.
 */
import { fetchHyperliquidInfo, parseAccountSummary } from './readonly.js';
import { tradeNetwork } from './network.js';
import { readPilotJournal, writeReconciledPilotEntry } from './pilot.js';

export async function reconcilePilotAttempt({ storage, id, fetchImpl, now = Date.now() } = {}) {
  const journal = readPilotJournal(storage);
  if (!journal.ok) return journal;
  const item = journal.entries.find(e => e.id === id);
  if (!item) return { ok: false, code: 'PILOT_DUPLICATE_OR_INVALID' };
  const opts = { isMainnet: tradeNetwork(item.network).isMainnet, ...(fetchImpl ? { fetchImpl } : {}) };
  const entry = await fetchHyperliquidInfo('orderStatus', item.account, { ...opts, oid: item.cloid });
  const result = entry.data?.order;
  if (!entry.ok || entry.data?.status !== 'order' || result?.order?.coin !== item.coin || result?.order?.cloid !== item.cloid
      || !['filled', 'canceled', 'rejected', 'marginCanceled', 'reduceOnlyCanceled'].includes(result.status)) {
    return { ok: false, code: 'PILOT_RECONCILIATION_REQUIRED' };
  }
  const [orders, raw] = await Promise.all([
    fetchHyperliquidInfo('openOrders', item.account, opts),
    fetchHyperliquidInfo('clearinghouseState', item.account, opts),
  ]);
  const summary = raw.ok ? parseAccountSummary(raw.data) : null;
  if (!orders.ok || !Array.isArray(orders.data) || orders.data.some(o => !o || typeof o.coin !== 'string')
      || !summary?.ok || summary.positionsComplete !== true || summary.positions.some(p => !Number.isFinite(p.size))) {
    return { ok: false, code: 'PILOT_AUTHORITY_UNAVAILABLE' };
  }
  if (summary.positions.some(p => p.coin === item.coin && p.size !== 0) || orders.data.some(o => o.coin === item.coin)) {
    return { ok: false, code: 'PILOT_EXISTING_MARKET_RISK' };
  }
  return writeReconciledPilotEntry({ storage, id, cloid: item.cloid, now });
}
