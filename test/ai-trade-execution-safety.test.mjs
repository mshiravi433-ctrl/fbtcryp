import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { executeIntent, isConfirmedFill, parseOrderStatuses, HL_EXEC_CODES, makeNonceSource } from '../src/lib/hyperliquid/exchangeOps.js';
import { HL_CAP_DEFAULTS } from '../src/lib/hyperliquid/caps.js';
const vectors = JSON.parse(readFileSync(new URL('./fixtures/hyperliquid/signing-vectors.json', import.meta.url)));
const filled = (size = '0.3', price = '3000') => ({ filled: { totalSz: size, avgPx: price, oid: 12 } });
const response = status => ({ status: 'ok', response: { data: { statuses: [status] } } });
function harness({ entry = filled(), stopFails = false, close = filled(), onLeverage, onEntry } = {}) {
  const calls = [];
  return { calls, fetchImpl: async (_url, init) => {
    const action = JSON.parse(init.body).action;
    calls.push(action);
    let data;
    if (action.type === 'updateLeverage') { onLeverage?.(); data = { status: 'ok' }; }
    else if (action.orders[0].t.trigger) data = response(stopFails ? { error: 'rejected' } : { resting: { oid: 13 } });
    else if (action.orders[0].r) data = response(close);
    else { onEntry?.(); data = response(entry); }
    return { ok: true, status: 200, json: async () => data };
  }};
}
function args(h, overrides = {}) {
  return {
    privateKey: vectors.keyForVectors,
    intent: { coin: 'ETH', side: 'long', notionalUsd: 1000, leverage: 2, stopLossPct: 0.02 },
    market: { asset: 1, szDecimals: 4, maxLeverage: 25, dayNtlVlm: 800000000 },
    mid: 3000, caps: HL_CAP_DEFAULTS,
    state: { currentExposureUsd: 0, dailyRealisedPnlUsd: 0, dailyUnrealisedPnlUsd: 0 },
    nextNonce: makeNonceSource(() => 1000), fetchImpl: h.fetchImpl, ...overrides
  };
}

test('a rejected or resting entry is never a filled entry or an executed trade', async () => {
  for (const entry of [{ error: 'no liquidity' }, { resting: { oid: 14 } }]) {
    const h = harness({ entry }); const report = await executeIntent(args(h));
    assert.equal(report.code, entry.error ? HL_EXEC_CODES.NOT_FILLED : HL_EXEC_CODES.UNCERTAIN_ENTRY);
    assert.equal(report.entry, null);
    assert.equal(isConfirmedFill(report.entry), false);
    assert.equal(h.calls.length, 2);
  }
});

test('partial emergency close is not reported as fully closed', async () => {
  const h = harness({ stopFails: true, close: filled('0.1') });
  const report = await executeIntent(args(h));
  assert.equal(report.closed, false);
  assert.equal(report.code, HL_EXEC_CODES.STOP_FAILED_OPEN);
  assert.ok(report.remainingSize > 0.19);
});

test('a complete emergency close is distinguished from partial close', async () => {
  const h = harness({ stopFails: true }); const report = await executeIntent(args(h));
  assert.equal(report.closed, true);
  assert.equal(report.remainingSize, 0);
});

test('unknown fill prices or sizes are not success and require reconciliation', async () => {
  for (const entry of [filled('0.3', 'NaN'), filled('Infinity'), filled('0'), filled('0.3', null)]) {
    const h = harness({ entry }); const report = await executeIntent(args(h));
    assert.equal(report.entry, null);
    assert.equal(report.code, HL_EXEC_CODES.UNCERTAIN_ENTRY);
  }
});

test('cancelled authority sends no requests', async () => {
  const h = harness(); const report = await executeIntent(args(h, { canSubmit: () => false }));
  assert.equal(report.code, HL_EXEC_CODES.CANCELLED);
  assert.equal(h.calls.length, 0);
});

test('authority is rechecked after signing, before the first POST', async () => {
  const h = harness(); let checks = 0;
  const report = await executeIntent(args(h, { canSubmit: () => ++checks === 1 }));
  assert.equal(report.code, HL_EXEC_CODES.CANCELLED);
  assert.equal(h.calls.length, 0);
});

test('lock, account change, cap change or TTL expiry after leverage prevents entry', async () => {
  let authorized = true;
  const h = harness({ onLeverage: () => { authorized = false; } });
  const report = await executeIntent(args(h, { canSubmit: () => authorized }));
  assert.equal(report.code, HL_EXEC_CODES.CANCELLED);
  assert.equal(h.calls.length, 1);
});

test('revocation after a real fill must not suppress the protective stop', async () => {
  let authorized = true;
  const h = harness({ onEntry: () => { authorized = false; } });
  const report = await executeIntent(args(h, { canSubmit: () => authorized }));
  assert.equal(report.ok, true);
  assert.equal(h.calls[2].orders[0].t.trigger.tpsl, 'sl');
});

test('revocation after a fill must not suppress emergency reduce-only closing', async () => {
  let authorized = true;
  const h = harness({ stopFails: true, onEntry: () => { authorized = false; } });
  const report = await executeIntent(args(h, { canSubmit: () => authorized }));
  assert.equal(report.closed, true);
  assert.equal(h.calls[3].orders[0].r, true);
});

test('size at the worst entry price cannot exceed the approved dollar amount', async () => {
  const h = harness(); await executeIntent(args(h));
  const wire = h.calls[1].orders[0];
  assert.ok(Number(wire.s) * Number(wire.p) <= 1000);
});

test('malformed direction, market precision, mid and slippage fail without I/O', async () => {
  const cases = [
    { intent: { coin: 'ETH', side: 'typo', notionalUsd: 1000, leverage: 2, stopLossPct: 0.02 } },
    { mid: Infinity }, { slippage: NaN }, { slippage: -0.1 }, { slippage: 0.5 },
    { market: { asset: 1, szDecimals: 99, maxLeverage: 20 } }
  ];
  for (const changes of cases) {
    const h = harness(); const report = await executeIntent(args(h, changes));
    assert.equal(report.ok, false); assert.equal(h.calls.length, 0);
  }
});

test('status parser rejects impossible positive fill claims', () => {
  assert.equal(parseOrderStatuses(response(filled('0.3', 'Infinity')))[0].kind, 'unknown');
  assert.equal(isConfirmedFill({ kind: 'error' }), false);
});

test('missing status or order identifiers never prove an entry or a stop', () => {
  for (const data of [response({ filled: { totalSz: '0.3', avgPx: '3000' } }), response({ resting: {} }), { status: 'ok' }, response({})]) {
    assert.equal(parseOrderStatuses(data)[0].kind, 'unknown');
  }
});

test('a stop acknowledgement without a valid order id is not protection', async () => {
  const base = harness();
  const original = base.fetchImpl;
  base.fetchImpl = async (url, init) => {
    const action = JSON.parse(init.body).action;
    if (action.orders?.[0]?.t.trigger) return { ok: true, status: 200, json: async () => response({ resting: {} }) };
    return original(url, init);
  };
  const report = await executeIntent(args(base));
  assert.equal(report.ok, false);
  assert.equal(report.stop, null);
  assert.equal(report.closed, true);
});
