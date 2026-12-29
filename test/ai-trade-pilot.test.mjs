import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { armPilot, validatePilotTicket, readPilotAuthority, reservePilotAttempt, finishPilotAttempt, readPilotJournal, withPilotLock, PILOT_STORAGE_KEY, PILOT_TTL_MS } from '../src/lib/hyperliquid/pilot.js';
import { reconcilePilotAttempt } from '../src/lib/hyperliquid/pilotReconciliation.js';
import { tradeNetwork } from '../src/lib/hyperliquid/network.js';
import { executeIntent, makeNonceSource, postL1Action, orderAction } from '../src/lib/hyperliquid/exchangeOps.js';
import { fetchMarkets, fetchCandles, fetchRealisedSince } from '../src/lib/hyperliquid/market.js';
import { readAccountSummary } from '../src/lib/hyperliquid/readonly.js';
import { HL_CAP_DEFAULTS } from '../src/lib/hyperliquid/caps.js';
import { buildPreview, createPending, approvePending } from '../src/lib/hyperliquid/engine.js';

// Published synthetic signing fixture only. No user's key and no live transport.
const key = JSON.parse(readFileSync(new URL('./fixtures/hyperliquid/signing-vectors.json', import.meta.url))).keyForVectors;
const account = '0x' + '1'.repeat(40), agent = '0x' + '2'.repeat(40);
const now = Date.UTC(2026, 11, 4, 12);
const cloid = '0x' + '3'.repeat(32);
const caps = { ...HL_CAP_DEFAULTS, maxOrderUsd: 100, totalExposureUsd: 100, dailyLossUsd: 10, maxLeverage: 2 };
const rules = { strategy: 'manual', maxTradesPerDay: 1, cooldownMinutes: 60 };
const intent = { coin: 'ETH', side: 'long', notionalUsd: 100, leverage: 2, stopLossPct: 0.02 };
const summary = { positionsComplete: true, positions: [], withdrawableUsd: 100 };
const authority = { ok: true, at: now, validUntil: now + 3600000, openOrders: [] };
const scope = armPilot({ account, network: 'testnet', caps, rules, maxSubmittedUsd: 100, maxAttempts: 1, acknowledged: true, now }).scope;
const memory = () => { const data = new Map(); return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) }; };
const reserve = (storage, extra = {}) => reservePilotAttempt({ storage, scope, account, network: 'testnet', caps, rules, intent, summary, authority, id: 'attempt-1', cloid, accountReadAt: now, now, ...extra });
const json = data => ({ ok: true, status: 200, json: async () => data });
const fill = { kind: 'filled', oid: 12, totalSz: 0.03, avgPx: 3000 };
const protectedReport = { ok: true, entry: fill, stop: { oid: 13 }, entryAttempted: true };

test('arming requires explicit consent and budget; network/limits are not silently defaulted', () => {
  assert.ok(scope);
  for (const extra of [{ acknowledged: false }, { maxSubmittedUsd: '' }, { maxAttempts: 4 }, { maxAttempts: 1.5 }, { network: 'staging' }, { maxSubmittedUsd: 99 }]) {
    assert.equal(armPilot({ account, network: 'testnet', caps, rules, maxSubmittedUsd: 100, maxAttempts: 1, acknowledged: true, now, ...extra }).ok, false);
  }
});
test('unarmed/changed/expired scopes cannot reserve', () => {
  for (const extra of [{ scope: null }, { account: agent }, { network: 'mainnet' }, { caps: { ...caps, maxLeverage: 3 } }, { rules: {} }, { now: now + PILOT_TTL_MS }, { now: now - 1 }]) {
    const storage = memory(); assert.equal(reserve(storage, extra).ok, false); assert.equal(readPilotJournal(storage).entries.length, 0);
  }
});
test('stale authority/account, expired grants, low or unknown margin and existing market risk block', () => {
  for (const extra of [
    { authority: { ...authority, at: now - 15001 } }, { accountReadAt: now - 30001 },
    { authority: { ...authority, validUntil: now } },
    { summary: { ...summary, withdrawableUsd: null } }, { summary: { ...summary, withdrawableUsd: 50 } },
    { summary: { ...summary, positionsComplete: false } },
    { summary: { ...summary, positions: [{ coin: 'ETH', size: 1 }] } },
    { summary: { ...summary, positions: [{ coin: 'ETH', size: null }] } },
    { authority: { ...authority, openOrders: [{ coin: 'ETH' }] } },
  ]) assert.equal(reserve(memory(), extra).ok, false);
});
test('durable reservation blocks duplicate/reload/rearm before any outcome is known', () => {
  const storage = memory(); assert.equal(reserve(storage).ok, true);
  assert.equal(reserve(storage, { id: 'other', cloid: '0x' + '4'.repeat(32) }).code, 'PILOT_RECONCILIATION_REQUIRED');
  assert.equal(readPilotJournal(storage).entries[0].status, 'reserved');
});
test('budget totals survive successful completion and new scope creation', () => {
  const storage = memory(); reserve(storage); finishPilotAttempt({ storage, id: 'attempt-1', report: protectedReport });
  assert.equal(reserve(storage, { id: 'other', cloid: '0x' + '4'.repeat(32) }).code, 'PILOT_BUDGET_REACHED');
});
test('cumulative notional is independent of the attempt count', () => {
  const storage = memory(); const r = { ...rules, maxTradesPerDay: 3 }; const wider = { ...scope, rules: JSON.stringify(r), maxAttempts: 3, maxSubmittedUsd: 150 };
  reserve(storage, { scope: wider, rules: r }); finishPilotAttempt({ storage, id: 'attempt-1', report: protectedReport });
  assert.equal(reserve(storage, { scope: wider, rules: r, id: 'other', cloid: '0x' + '4'.repeat(32) }).code, 'PILOT_BUDGET_REACHED');
});
for (const report of [{ code: 'HL_EXEC_NETWORK', entryAttempted: true }, { code: 'HL_EXEC_UNCERTAIN_ENTRY', entryAttempted: true }, { code: 'HL_EXEC_STOP_FAILED_OPEN', entry: fill, entryAttempted: true }, {}]) {
  test(`ambiguous result ${report.code || 'missing'} never releases uncertainty`, () => {
    const storage = memory(); reserve(storage);
    assert.equal(finishPilotAttempt({ storage, id: 'attempt-1', report }).entries[0].status, 'review-required');
    assert.equal(reserve(storage, { id: 'other' }).code, 'PILOT_RECONCILIATION_REQUIRED');
  });
}
test('known no-entry, confirmed protection and closed outcomes are distinct; no arbitrary report fields stored', () => {
  for (const [report, expected] of [[protectedReport, 'protected'], [{ closed: true }, 'closed'], [{ entryAttempted: false }, 'not-filled'], [{ code: 'HL_EXEC_NOT_FILLED' }, 'not-filled']]) {
    const storage = memory(); reserve(storage);
    const out = finishPilotAttempt({ storage, id: 'attempt-1', report: { ...report, privateKey: 'secret', rationale: 'private prompt' } });
    assert.equal(out.entries[0].status, expected);
    assert.doesNotMatch(storage.getItem(PILOT_STORAGE_KEY), /secret|private prompt|privateKey|rationale/);
  }
});
test('unavailable, corrupt or silently dropping persistent storage fails closed', () => {
  for (const storage of [{ getItem: () => null, setItem: () => {} }, { getItem: () => '{bad' }, { getItem() { throw Error(); } }]) assert.equal(reserve(storage).ok, false);
});
test('cross-tab lock has no unsafe tab-local fallback', async () => {
  let calls = 0;
  assert.equal((await withPilotLock(null, () => calls++)).code, 'PILOT_BROWSER_LOCK_UNAVAILABLE');
  assert.equal((await withPilotLock({ request: (_n, _o, f) => f(null) }, () => calls++)).code, 'PILOT_OTHER_TAB_BUSY');
  await withPilotLock({ request: (name, options, f) => { assert.equal(options.ifAvailable, true); return f({ name }); } }, () => calls++);
  assert.equal(calls, 1);
});
test('exchange agent grant is read on the selected network; owner key is refused without I/O', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => { const body = JSON.parse(init.body); calls.push([url, body]); return json(body.type === 'extraAgents' ? [{ address: agent.toUpperCase(), validUntil: now + 3600000 }] : []); };
  assert.equal((await readPilotAuthority({ account, agent: account, network: 'testnet', now, fetchImpl })).code, 'PILOT_AGENT_INVALID');
  assert.equal(calls.length, 0);
  assert.equal((await readPilotAuthority({ account, agent, network: 'testnet', now, fetchImpl })).ok, true);
  assert.equal(calls.length, 2); assert.ok(calls.every(([url]) => url === tradeNetwork('testnet').infoUrl));
  assert.ok(calls.every(([, body]) => body.user === account));
});
test('missing, expired or malformed extraAgents evidence cannot authorize execution', async () => {
  for (const agents of [[], null, { address: agent }, [{ address: agent, validUntil: now }], [{ address: agent, validUntil: null }]]) {
    const fetchImpl = async (_url, init) => json(JSON.parse(init.body).type === 'extraAgents' ? agents : []);
    assert.equal((await readPilotAuthority({ account, agent, network: 'mainnet', now, fetchImpl })).ok, false);
  }
});
test('all market/account/candle/PnL reads stay on testnet when selected', async () => {
  const urls = [];
  const fetchImpl = async (url, init) => { urls.push(url); const { type } = JSON.parse(init.body); return json(type === 'clearinghouseState' ? { marginSummary: {}, assetPositions: [] } : type === 'metaAndAssetCtxs' ? [{ universe: [] }, []] : []); };
  const options = { isMainnet: false, fetchImpl };
  await readAccountSummary(account, options); await fetchMarkets(options); await fetchCandles('ETH', { now }, options); await fetchRealisedSince(account, now, options);
  assert.equal(urls.length, 4); assert.ok(urls.every(url => url === tradeNetwork('testnet').infoUrl));
});
test('testnet signing destination cannot be overridden to mainnet or arbitrary hosts', async () => {
  let called = false;
  for (const url of [tradeNetwork('mainnet').exchangeUrl, 'https://example.invalid/exchange']) {
    const out = await postL1Action(key, {}, 1, { isMainnet: false, url, fetchImpl: async () => { called = true; } });
    assert.equal(out.ok, false);
  }
  assert.equal(called, false);
});
test('real engine → approval → reservation → executor → protection → journal on injected testnet exchange', async () => {
  const storage = memory(), calls = [];
  const state = { currentExposureUsd: 0, dailyRealisedPnlUsd: 0, dailyUnrealisedPnlUsd: 0 };
  const market = { asset: 1, szDecimals: 4, maxLeverage: 25, dayNtlVlm: 800000000 };
  const preview = buildPreview(intent, { mid: 3000, caps, state, rules, tradesToday: 0, lastTradeAtByCoin: {}, now, market });
  assert.equal(preview.canApprove, true);
  assert.equal(approvePending(createPending(intent, preview, { id: 'attempt-1', now }), { now }).ok, true);
  assert.equal(reserve(storage).ok, true);
  const fetchImpl = async (url, init) => {
    assert.equal(readPilotJournal(storage).entries[0].status, 'reserved');
    const body = JSON.parse(init.body); calls.push(body);
    assert.equal(url, tradeNetwork('testnet').exchangeUrl);
    if (body.action.type === 'updateLeverage') return json({ status: 'ok' });
    const order = body.action.orders[0];
    if (!order.r) { assert.equal(order.c, cloid); return json({ status: 'ok', response: { data: { statuses: [{ filled: { totalSz: order.s, avgPx: '3000', oid: 12 } }] } } }); }
    return json({ status: 'ok', response: { data: { statuses: [{ resting: { oid: 13 } }] } } });
  };
  const report = await executeIntent({ privateKey: key, intent, market, mid: 3000, caps, state, nextNonce: makeNonceSource(() => now), isMainnet: false, entryCloid: cloid, fetchImpl });
  assert.equal(report.ok, true); assert.equal(calls.length, 3);
  assert.equal(finishPilotAttempt({ storage, id: 'attempt-1', report }).entries[0].status, 'protected');
});
function recoveryFetch({ status = 'filled', positions = [], orders = [], unknown = false, wrongCloid = false } = {}) {
  return async (url, init) => {
    assert.equal(url, tradeNetwork('testnet').infoUrl);
    const body = JSON.parse(init.body);
    if (body.type === 'orderStatus') { assert.equal(body.oid, cloid); return json(unknown ? { status: 'unknownOid' } : { status: 'order', order: { status, order: { coin: 'ETH', cloid: wrongCloid ? 'bad' : cloid } } }); }
    if (body.type === 'openOrders') return json(orders);
    if (body.type === 'clearinghouseState') return json({ marginSummary: {}, assetPositions: positions });
    throw Error('unexpected I/O');
  };
}
test('read-only reconciliation releases uncertainty only for matching terminal order and flat market', async () => {
  const storage = memory(); reserve(storage);
  const out = await reconcilePilotAttempt({ storage, id: 'attempt-1', fetchImpl: recoveryFetch(), now: now + 1000 });
  assert.equal(out.ok, true); assert.equal(out.entries[0].status, 'closed');
});
for (const extra of [{ unknown: true }, { wrongCloid: true }, { status: 'open' }, { positions: [{ position: { coin: 'ETH', szi: '0.03' } }] }, { orders: [{ coin: 'ETH' }] }, { positions: [null] }]) {
  test(`recovery cannot clear unresolved risk: ${JSON.stringify(extra)}`, async () => {
    const storage = memory(); reserve(storage);
    assert.equal((await reconcilePilotAttempt({ storage, id: 'attempt-1', fetchImpl: recoveryFetch(extra), now: now + 1000 })).ok, false);
    assert.equal(readPilotJournal(storage).entries[0].status, 'reserved');
  });
}

test('reviewed account/network/caps/rules and price cannot be silently changed at approval', () => {
  const item = { createdAt: now, expiresAt: now + 60000, pilotTicket: { account, network: 'testnet', caps: JSON.stringify(caps), rules: JSON.stringify(rules), reviewedMid: 3000 } };
  const args = { item, account, network: 'testnet', caps, rules, mid: 3000, now };
  assert.equal(validatePilotTicket(args).ok, true);
  for (const extra of [{ account: agent }, { network: 'mainnet' }, { caps: {} }, { rules: {} }, { now: now + 60000 }, { mid: 3030 }, { mid: 2970 }, { mid: null }]) {
    assert.equal(validatePilotTicket({ ...args, ...extra }).ok, false);
  }
});

test('journal rejects malformed/extra fields instead of rendering or re-saving untrusted payloads', () => {
  const storage = memory(); reserve(storage);
  const data = JSON.parse(storage.getItem(PILOT_STORAGE_KEY)); data.entries[0].privateKey = 'must-not-be-stored';
  storage.setItem(PILOT_STORAGE_KEY, JSON.stringify(data));
  assert.equal(readPilotJournal(storage).code, 'PILOT_JOURNAL_INVALID');
});
test('daily rule and per-coin cooldown survive a new scope and page reload', () => {
  const storage = memory(); const r = { ...rules, maxTradesPerDay: 3 };
  const s = { ...scope, rules: JSON.stringify(r), maxSubmittedUsd: 300, maxAttempts: 3 };
  assert.equal(reserve(storage, { rules: r, scope: s }).ok, true);
  finishPilotAttempt({ storage, id: 'attempt-1', report: { entryAttempted: false } });
  assert.equal(reserve(storage, { rules: r, scope: s, id: 'other', cloid: '0x' + '4'.repeat(32) }).code, 'PILOT_COOLDOWN');
});
test('open risk on a different market also blocks the single-position pilot', () => {
  assert.equal(reserve(memory(), { authority: { ...authority, openOrders: [{ coin: 'BTC' }] } }).code, 'PILOT_EXISTING_MARKET_RISK');
  assert.equal(reserve(memory(), { summary: { ...summary, positions: [{ coin: 'BTC', size: -1 }] } }).code, 'PILOT_EXISTING_MARKET_RISK');
});
test('a truncated exchange fill window cannot be used as a complete loss snapshot', async () => {
  const out = await fetchRealisedSince(account, now, { fetchImpl: async () => json(Array.from({ length: 2000 }, () => ({ closedPnl: '0', fee: '0' }))) });
  assert.equal(out.ok, false);
});

test('optional client order id follows the established wire field order', () => {
  const action = orderAction({ asset: 1, isBuy: true, px: 3000, sz: 0.03, cloid });
  assert.deepEqual(Object.keys(action.orders[0]), ['a', 'b', 'p', 's', 'r', 't', 'c']);
});
