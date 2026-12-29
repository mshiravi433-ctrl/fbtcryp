/** Bounded browser pilot, not unattended/account-wide trading authority.
 * No private keys, model text, signing payloads or API credentials in storage.
 * A durable reservation BEFORE signing prevents a lost response/reload from
 * looking like a fresh attempt. Only exchange evidence can establish outcomes.
 */
import { tradeNetwork } from './network.js';
import { isConfirmedFill } from './exchangeOps.js';
import { fetchHyperliquidInfo, isValidHlAddress } from './readonly.js';

export const PILOT_STORAGE_KEY = 'fbt.hl-pilot.v1';
export const PILOT_TTL_MS = 30 * 60000;
export const PILOT_MAX_ATTEMPTS = 3;
const SCHEMA = 'fbt.hl-pilot.v1';
const positive = v => (typeof v === 'number' || typeof v === 'string') && String(v).trim() !== '' && Number.isFinite(Number(v)) && Number(v) > 0;
const blocked = code => ({ ok: false, code });

export function armPilot({ account, network, caps, rules, maxSubmittedUsd, maxAttempts, acknowledged, now = Date.now() } = {}) {
  if (!isValidHlAddress(account) || !['mainnet', 'testnet'].includes(network)) return blocked('PILOT_SCOPE_INVALID');
  if (acknowledged !== true) return blocked('PILOT_CONSENT_REQUIRED');
  if (!positive(maxSubmittedUsd) || !positive(maxAttempts) || !Number.isInteger(Number(maxAttempts)) || Number(maxAttempts) > PILOT_MAX_ATTEMPTS
      || !caps || caps.killSwitch || !positive(caps.maxOrderUsd) || Number(maxSubmittedUsd) < caps.maxOrderUsd
      || !positive(caps.dailyLossUsd) || !Array.isArray(caps.allowedCoins) || caps.allowedCoins.length === 0
      || !Number.isInteger(rules?.maxTradesPerDay) || rules.maxTradesPerDay < 1
      || !Number.isFinite(rules?.cooldownMinutes) || rules.cooldownMinutes < 0
      || !Number.isFinite(now) || now <= 0) return blocked('PILOT_LIMITS_INVALID');
  return { ok: true, scope: {
    schema: SCHEMA, account: account.toLowerCase(), network, caps: JSON.stringify(caps), rules: JSON.stringify(rules),
    maxSubmittedUsd: Number(maxSubmittedUsd), maxAttempts: Number(maxAttempts), armedAt: now, expiresAt: now + PILOT_TTL_MS,
  } };
}

/** No unknown agent/expired grants; a master wallet key is not an agent key. */
export async function readPilotAuthority({ account, agent, network, now = Date.now(), fetchImpl } = {}) {
  if (!isValidHlAddress(account) || !isValidHlAddress(agent) || account.toLowerCase() === agent.toLowerCase()) return blocked('PILOT_AGENT_INVALID');
  if (!['mainnet', 'testnet'].includes(network)) return blocked('PILOT_SCOPE_INVALID');
  const options = { isMainnet: tradeNetwork(network).isMainnet, ...(fetchImpl ? { fetchImpl } : {}) };
  const [agents, orders] = await Promise.all([
    fetchHyperliquidInfo('extraAgents', account, options),
    fetchHyperliquidInfo('openOrders', account, options),
  ]);
  if (!agents.ok || !orders.ok || !Array.isArray(agents.data) || !Array.isArray(orders.data)) return blocked('PILOT_AUTHORITY_UNAVAILABLE');
  const grant = agents.data.find(a => typeof a?.address === 'string' && a.address.toLowerCase() === agent.toLowerCase());
  // Require at least an approval window left; the exchange remains final authority.
  if (!grant || !positive(grant.validUntil) || Number(grant.validUntil) <= now + 60000) return blocked('PILOT_AGENT_NOT_AUTHORIZED');
  if (orders.data.some(o => !o || typeof o.coin !== 'string')) return blocked('PILOT_AUTHORITY_UNAVAILABLE');
  return { ok: true, at: now, validUntil: Number(grant.validUntil), openOrders: orders.data };
}

function validEntry(e) {
  const allowed = ['id', 'cloid', 'account', 'network', 'coin', 'notionalUsd', 'at', 'status', 'entryOid', 'stopOid', 'reconciledAt'];
  return e && Object.keys(e).every(k => allowed.includes(k))
    && [e.entryOid, e.stopOid].every(v => v === undefined || v === '' || (typeof v === 'string' && /^[1-9][0-9]{0,29}$/.test(v)))
    && (e.reconciledAt === undefined || (positive(e.reconciledAt) && e.reconciledAt >= e.at))
    && typeof e.id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(e.id)
    && isValidHlAddress(e.account) && ['mainnet', 'testnet'].includes(e.network)
    && typeof e.coin === 'string' && /^[A-Za-z0-9]{1,16}$/.test(e.coin)
    && positive(e.notionalUsd) && positive(e.at) && /^0x[0-9a-f]{32}$/.test(e.cloid)
    && ['reserved', 'protected', 'closed', 'not-filled', 'review-required'].includes(e.status);
}
export function readPilotJournal(storage) {
  try {
    const raw = storage.getItem(PILOT_STORAGE_KEY);
    if (raw === null) return { ok: true, entries: [] };
    if (raw.length > 200000) return blocked('PILOT_JOURNAL_INVALID');
    const data = JSON.parse(raw);
    if (data?.schema !== SCHEMA || !Array.isArray(data.entries) || data.entries.length > 200 || !data.entries.every(validEntry)
        || new Set(data.entries.map(e => e.id)).size !== data.entries.length) return blocked('PILOT_JOURNAL_INVALID');
    return { ok: true, entries: data.entries };
  } catch { return blocked('PILOT_STORAGE_UNAVAILABLE'); }
}
function saveJournal(storage, entries) {
  try {
    if (entries.length > 200) return blocked('PILOT_JOURNAL_FULL');
    const raw = JSON.stringify({ schema: SCHEMA, entries });
    storage.setItem(PILOT_STORAGE_KEY, raw);
    if (storage.getItem(PILOT_STORAGE_KEY) !== raw) return blocked('PILOT_STORAGE_UNAVAILABLE');
    return { ok: true, entries };
  } catch { return blocked('PILOT_STORAGE_UNAVAILABLE'); }
}

/** Call only under the browser-wide Web Lock, immediately before execution. */
export function reservePilotAttempt({ storage, scope, account, network, caps, rules, intent, authority, summary, id, cloid, accountReadAt, now = Date.now() } = {}) {
  if (!scope || scope.schema !== SCHEMA || scope.account !== account?.toLowerCase() || scope.network !== network
      || scope.caps !== JSON.stringify(caps) || scope.rules !== JSON.stringify(rules)) return blocked('PILOT_REARM_REQUIRED');
  if (!Number.isFinite(now) || now < scope.armedAt || now >= scope.expiresAt) return blocked('PILOT_EXPIRED');
  if (!authority?.ok || !Number.isFinite(authority.at) || now < authority.at || now - authority.at > 15000
      || authority.validUntil <= now + 60000 || !Array.isArray(authority.openOrders)) return blocked('PILOT_AUTHORITY_UNAVAILABLE');
  if (!Number.isFinite(accountReadAt) || now < accountReadAt || now - accountReadAt > 30000) return blocked('PILOT_ACCOUNT_STALE');
  if (summary?.positionsComplete !== true || !intent || !positive(intent.notionalUsd) || !positive(intent.leverage) || !Array.isArray(summary?.positions) || summary.positions.some(p => typeof p?.coin !== 'string' || !Number.isFinite(p.size))
      || !positive(summary.withdrawableUsd) || summary.withdrawableUsd < intent.notionalUsd / intent.leverage * 1.02) return blocked('PILOT_COLLATERAL_UNKNOWN_OR_LOW');
  // Pilot opens a new isolated decision, never silently nets into an old position.
  if (summary.positions.some(p => p.size !== 0)
      || authority.openOrders.length > 0) return blocked('PILOT_EXISTING_MARKET_RISK');
  const journal = readPilotJournal(storage);
  if (!journal.ok) return journal;
  const mine = journal.entries.filter(e => e.account.toLowerCase() === scope.account && e.network === network);
  if (mine.some(e => e.at > now || e.status === 'reserved' || e.status === 'review-required')) return blocked('PILOT_RECONCILIATION_REQUIRED');
  // UTC daily totals survive lock/rearm/reload; never reset by a new AI proposal.
  const day = Math.floor(now / 86400000);
  const today = mine.filter(e => Math.floor(e.at / 86400000) === day);
  if (today.length >= Math.min(scope.maxAttempts, rules.maxTradesPerDay) || today.reduce((sum, e) => sum + Number(e.notionalUsd), 0) + Number(intent.notionalUsd) > scope.maxSubmittedUsd) return blocked('PILOT_BUDGET_REACHED');
  if (mine.some(e => e.coin === intent.coin && now - e.at < rules.cooldownMinutes * 60000)) return blocked('PILOT_COOLDOWN');
  const entry = { id, cloid, account: scope.account, network, coin: intent.coin, notionalUsd: Number(intent.notionalUsd), at: now, status: 'reserved' };
  if (!validEntry(entry) || journal.entries.some(e => e.id === id || e.cloid === cloid)) return blocked('PILOT_DUPLICATE_OR_INVALID');
  return saveJournal(storage, [...journal.entries, entry]);
}

/** Conservative outcome: a transport failure is NOT evidence of no entry. */
export function finishPilotAttempt({ storage, id, report } = {}) {
  const journal = readPilotJournal(storage);
  if (!journal.ok) return journal;
  const item = journal.entries.find(e => e.id === id);
  if (!item || item.status !== 'reserved') return blocked('PILOT_DUPLICATE_OR_INVALID');
  const status = report?.ok === true && isConfirmedFill(report?.entry) && /^[1-9][0-9]*$/.test(String(report?.stop?.oid)) ? 'protected'
    : report?.closed === true ? 'closed'
      : report?.entryAttempted === false || ['HL_EXEC_NOT_FILLED', 'HL_EXEC_CANCELLED', 'HL_EXEC_REJECTED'].includes(report?.code) ? 'not-filled' : 'review-required';
  return saveJournal(storage, journal.entries.map(e => e.id !== id ? e : {
    ...e, status,
    // Strict allowlist: never store arbitrary report contents or sensitive payloads.
    entryOid: String(report?.entry?.oid ?? '').replace(/[^0-9]/g, '').slice(0, 30),
    stopOid: String(report?.stop?.oid ?? '').replace(/[^0-9]/g, '').slice(0, 30),
  }));
}

/** No fall-back mutex: a tab-local flag cannot protect two browser tabs. */
export async function withPilotLock(locks, task) {
  if (typeof locks?.request !== 'function') return blocked('PILOT_BROWSER_LOCK_UNAVAILABLE');
  return locks.request('fbt-hl-pilot-execution', { mode: 'exclusive', ifAvailable: true }, lock => lock ? task() : blocked('PILOT_OTHER_TAB_BUSY'));
}

// Internal to read-only recovery; call under the same browser-wide lock.
export function writeReconciledPilotEntry({ storage, id, cloid, now }) {
  const journal = readPilotJournal(storage);
  if (!journal.ok) return journal;
  const item = journal.entries.find(e => e.id === id && e.cloid === cloid);
  if (!item || !Number.isFinite(now) || now < item.at) return blocked('PILOT_RECONCILIATION_REQUIRED');
  return saveJournal(storage, journal.entries.map(e => e.id === id ? { ...e, status: 'closed', reconciledAt: now } : e));
}

/** Approval binds the reviewed account/network/limits and price, not just coin. */
export function validatePilotTicket({ item, account, network, caps, rules, mid, now = Date.now() } = {}) {
  const t = item?.pilotTicket;
  if (!t || t.account !== account?.toLowerCase() || t.network !== network || t.caps !== JSON.stringify(caps)
      || t.rules !== JSON.stringify(rules)) return blocked('PILOT_TICKET_CHANGED');
  if (!Number.isFinite(now) || now >= item.expiresAt || now < item.createdAt) return blocked('PILOT_EXPIRED');
  if (!positive(t.reviewedMid) || !positive(mid) || Math.abs(mid / t.reviewedMid - 1) > 0.005) return blocked('PILOT_PRICE_MOVED');
  return { ok: true, reviewedMid: t.reviewedMid };
}
