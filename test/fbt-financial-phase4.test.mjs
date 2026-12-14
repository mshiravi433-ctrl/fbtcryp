import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMissionStore } from '../server/missionControl/store.js';
import { normalizeMission } from '../server/missionControl/core.js';
import { createFinancialSandbox, paperQuoteDigest } from '../server/missionControl/financialSandbox.js';
const addr = n => `0x${String(n).repeat(40)}`;
const intent = { chainId: 8453, wallet: addr(1), recipient: addr(1), router: addr(2), tokenIn: addr(3), tokenOut: addr(4), amountIn: '1000000000000000001' };
function fixture({ path, store: inputStore, clock: inputClock, quoteChange = q => q, simChange = s => s, adapters: custom } = {}) {
  const clock = inputClock || { at: Date.UTC(2026, 10, 1) };
  const store = inputStore || createMissionStore({ path, now: () => clock.at });
  const counts = { quote: 0, simulate: 0 };
  const adapters = custom || {
    quote: async i => { counts.quote++; return quoteChange({ ...i, synthetic: true, source: 'synthetic-fixture', amountOut: '2000000', minOut: '1990000', notionalUsdCents: 10000, gasUsdCents: 20, observedAt: clock.at, expiresAt: clock.at + 30000, blockNumber: 123, blockHash: `0x${'a'.repeat(64)}` }); },
    simulate: async q => { counts.simulate++; return simChange({ synthetic: true, quoteDigest: paperQuoteDigest(q), blockHash: q.blockHash, observedAt: clock.at, expiresAt: clock.at + 30000, ok: true, balanceSufficient: true, allowanceSufficient: true }); }
  };
  const api = createFinancialSandbox({ store, adapters, now: () => clock.at });
  function request(owner = 'alice', key = 'paper-request-01') {
    const m = store.createMission(normalizeMission({ goal: 'Review a paper swap', kind: 'trade_request', idempotencyKey: `mission-${key}` }, owner)).mission;
    store.setMission(m.id, { status: 'Waiting Approval' });
    return { missionId: m.id, idempotencyKey: key, intent: { ...intent }, limits: { maxNotionalUsdCents: 10000, maxGasUsdCents: 30, maxSlippageBps: 50, expiresAt: clock.at + 60000 } };
  }
  async function ready(owner = 'alice', key = 'paper-request-01') {
    const body = request(owner, key), p = await api.prepare(owner, body);
    const g = api.consent(owner, p.proposal.id, { termsDigest: p.termsDigest, confirm: 'PAPER_ONLY_NO_TRANSACTION' });
    return { body, p, g, run: { grantId: g.grantId, idempotencyKey: `run-${key}` } };
  }
  return { store, clock, api, counts, request, ready, adapters };
}

test('paper rehearsal binds exact units, wallet/route, ceilings, quote digest and block without submitting', async () => {
  const f = fixture(); try {
    const { p, run } = await f.ready(); const r = await f.api.dryRun('alice', p.proposal.id, run);
    assert.equal(p.proposal.intent.amountIn, '1000000000000000001');
    assert.equal(r.receipt.status, 'PAPER_REHEARSED_NOT_EXECUTED');
    for (const x of [p, r, r.receipt]) { assert.equal(x.financialAuthority, false); assert.equal(x.transactionSubmitted, false); assert.equal(x.canSign, false); }
    assert.equal(r.receipt.liveExecutionAvailable, false); assert.equal(r.receipt.walletSignatureRequiredForAnyRealAction, true);
    assert.equal(f.store.db.prepare('SELECT count(*) n FROM paper_runs').get().n, 1);
    assert.ok(f.store.events('alice').some(e => e.type === 'financial.paper.rehearsed'));
  } finally { f.store.close(); }
});
test('default adapter is unavailable, not a fake successful live simulation', async () => {
  const f = fixture({ adapters: {} }); try {
    assert.equal(f.api.status().configured, false);
    await assert.rejects(f.api.prepare('alice', f.request()), /PAPER_ADAPTER_UNAVAILABLE/);
  } finally { f.store.close(); }
});
for (const [name, change, code] of [
  ['imprecise amount number', b => { b.intent.amountIn = 100; }, 'INVALID_INTENT'],
  ['scientific base units', b => { b.intent.amountIn = '1e18'; }, 'INVALID_INTENT'],
  ['uint256 overflow', b => { b.intent.amountIn = (2n ** 256n).toString(); }, 'INVALID_INTENT'],
  ['ambiguous symbol', b => { b.intent.tokenIn = 'USDC'; }, 'INVALID_INTENT'],
  ['unknown network', b => { b.intent.chainId = 999; }, 'INVALID_INTENT'],
  ['external recipient', b => { b.intent.recipient = addr(5); }, 'UNSUPPORTED_SCOPE'],
  ['same token', b => { b.intent.tokenOut = b.intent.tokenIn; }, 'UNSUPPORTED_SCOPE'],
  ['excess slippage', b => { b.limits.maxSlippageBps = 501; }, 'INVALID_LIMITS'],
  ['fractional USD cents', b => { b.limits.maxNotionalUsdCents = 1.5; }, 'INVALID_LIMITS'],
  ['expired limits', b => { b.limits.expiresAt = 0; }, 'INVALID_EXPIRY'],
  ['browser simulation success', b => { b.simulation = { ok: true }; }, 'INVALID_FIELDS'],
  ['browser financial authority', b => { b.intent.canSign = true; }, 'INVALID_FIELDS']
]) test(`prepare refuses ${name}`, async () => {
  const f = fixture(); try {
    const body = f.request(); change(body);
    await assert.rejects(f.api.prepare('alice', body), new RegExp(`PAPER_${code}`));
    assert.equal(f.counts.quote, 0); assert.equal(f.store.db.prepare('SELECT count(*) n FROM paper_proposals').get().n, 0);
  } finally { f.store.close(); }
});
for (const [name, delta, code] of [
  ['non-synthetic feed', { synthetic: false }, 'NON_SYNTHETIC_SOURCE_FORBIDDEN'],
  ['stale quote', { observedAt: 0, expiresAt: 1 }, 'QUOTE_EXPIRED'],
  ['wrong router', { router: addr(9) }, 'QUOTE_SCOPE_MISMATCH'],
  ['wrong chain', { chainId: 1 }, 'QUOTE_SCOPE_MISMATCH'],
  ['excess gas', { gasUsdCents: 31 }, 'BUDGET_EXCEEDED'],
  ['excess notional', { notionalUsdCents: 10001 }, 'BUDGET_EXCEEDED'],
  ['poor minOut', { minOut: '1989999' }, 'SLIPPAGE_EXCEEDED'],
  ['missing block', { blockHash: null }, 'BLOCK_REQUIRED']
]) test(`adapter quote refuses ${name}`, async () => {
  const f = fixture({ quoteChange: q => ({ ...q, ...delta }) }); try {
    await assert.rejects(f.api.prepare('alice', f.request()), new RegExp(`PAPER_${code}`));
    assert.equal(f.store.db.prepare('SELECT count(*) n FROM paper_proposals').get().n, 0);
  } finally { f.store.close(); }
});
for (const delta of [{ ok: false }, { synthetic: false }, { balanceSufficient: false }, { allowanceSufficient: false }, { quoteDigest: 'wrong' }, { blockHash: `0x${'b'.repeat(64)}` }, { observedAt: 0, expiresAt: 1 }]) test(`failed, unbound or old simulation is rejected: ${JSON.stringify(delta)}`, async () => {
  const f = fixture({ simChange: s => ({ ...s, ...delta }) }); try {
    await assert.rejects(f.api.prepare('alice', f.request()), /PAPER_SIMULATION_REJECTED/);
    assert.equal(f.store.db.prepare('SELECT count(*) n FROM paper_proposals').get().n, 0);
  } finally { f.store.close(); }
});
test('consent is explicit, digest bound, owner isolated, revocable and cannot be revived', async () => {
  const f = fixture(); try {
    const body = f.request(), p = await f.api.prepare('alice', body), id = p.proposal.id;
    assert.throws(() => f.api.consent('alice', id, { termsDigest: p.termsDigest, confirm: true }), /EXPLICIT_CONSENT/);
    assert.throws(() => f.api.consent('alice', id, { termsDigest: 'wrong', confirm: 'PAPER_ONLY_NO_TRANSACTION' }), /DIGEST_MISMATCH/);
    assert.throws(() => f.api.get('bob', id), /NOT_FOUND/);
    const g = f.api.consent('alice', id, { termsDigest: p.termsDigest, confirm: 'PAPER_ONLY_NO_TRANSACTION' });
    assert.throws(() => f.api.revoke('bob', g.grantId), /NOT_FOUND/);
    f.api.revoke('alice', g.grantId);
    await assert.rejects(f.api.dryRun('alice', id, { grantId: g.grantId, idempotencyKey: 'run-revoked' }), /GRANT_INACTIVE/);
    assert.throws(() => f.api.consent('alice', id, { termsDigest: p.termsDigest, confirm: 'PAPER_ONLY_NO_TRANSACTION' }), /GRANT_INACTIVE/);
  } finally { f.store.close(); }
});
test('mission approval alone, absence of grant and wrong owner cannot authorize even paper consumption', async () => {
  const f = fixture(); try {
    const { p, run } = await f.ready();
    await assert.rejects(f.api.dryRun('bob', p.proposal.id, run), /NOT_FOUND/);
    await assert.rejects(f.api.dryRun('alice', p.proposal.id, { ...run, grantId: 'mission-approved' }), /GRANT_INACTIVE/);
    f.store.setMission(p.proposal.missionId, { status: 'Cancelled' });
    await assert.rejects(f.api.dryRun('alice', p.proposal.id, run), /MISSION_NOT_REVIEWABLE/);
  } finally { f.store.close(); }
});
test('retry returns immutable receipt; changed key/payload cannot rehearse a proposal twice', async () => {
  const f = fixture(); try {
    const { body, p, run } = await f.ready();
    const again = await f.api.prepare('alice', structuredClone(body));
    assert.equal(again.termsDigest, p.termsDigest); assert.equal(f.counts.quote, 1);
    await assert.rejects(f.api.prepare('alice', { ...body, intent: { ...body.intent, amountIn: '2' } }), /IDEMPOTENCY_CONFLICT/);
    const first = await f.api.dryRun('alice', p.proposal.id, run), sims = f.counts.simulate;
    const retry = await f.api.dryRun('alice', p.proposal.id, run);
    assert.deepEqual(retry.receipt, first.receipt); assert.equal(retry.replayed, true); assert.equal(f.counts.simulate, sims);
    await assert.rejects(f.api.dryRun('alice', p.proposal.id, { ...run, idempotencyKey: 'different-run' }), /GRANT_INACTIVE/);
    await assert.rejects(f.api.dryRun('alice', p.proposal.id, { ...run, grantId: 'different-grant' }), /IDEMPOTENCY_CONFLICT/);
  } finally { f.store.close(); }
});
test('expired quote does not consume a grant or create a receipt', async () => {
  const f = fixture(); try {
    const { p, run } = await f.ready(); f.clock.at += 30000;
    await assert.rejects(f.api.dryRun('alice', p.proposal.id, run), /QUOTE_EXPIRED/);
    assert.equal(f.store.db.prepare('SELECT consumed_at FROM paper_grants').get().consumed_at, null);
  } finally { f.store.close(); }
});
test('stop, revoke, expiry and block change during async resimulation are rechecked before commit', async () => {
  for (const action of ['stop', 'revoke', 'expire', 'block']) {
    const f = fixture(); try {
      const { p, run } = await f.ready(); const original = f.adapters.simulate;
      f.adapters.simulate = async q => {
        const sim = await original(q);
        if (action === 'stop') f.store.setState('emergency-stop:alice', true);
        if (action === 'revoke') f.api.revoke('alice', run.grantId);
        if (action === 'expire') f.clock.at += 30001;
        if (action === 'block') sim.blockHash = `0x${'b'.repeat(64)}`;
        return sim;
      };
      await assert.rejects(f.api.dryRun('alice', p.proposal.id, run), /EMERGENCY_STOP|GRANT_INACTIVE|QUOTE_EXPIRED|SIMULATION_REJECTED/);
      assert.equal(f.store.db.prepare('SELECT count(*) n FROM paper_runs').get().n, 0);
      assert.equal(f.store.db.prepare('SELECT consumed_at FROM paper_grants').get().consumed_at, null);
    } finally { f.store.close(); }
  }
});
test('concurrent consumers on two SQLite handles produce one durable receipt and survive reopen', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fbt-paper-')); const path = join(dir, 'missions.db');
  const f = fixture({ path }); let second;
  try {
    const { p, run } = await f.ready();
    second = createMissionStore({ path });
    const b = createFinancialSandbox({ store: second, adapters: f.adapters, now: () => f.clock.at });
    const [x, y] = await Promise.all([f.api.dryRun('alice', p.proposal.id, run), b.dryRun('alice', p.proposal.id, run)]);
    assert.deepEqual(x.receipt, y.receipt); assert.equal(second.db.prepare('SELECT count(*) n FROM paper_runs').get().n, 1);
    second.close(); second = null; f.store.close();
    second = createMissionStore({ path });
    const reopened = createFinancialSandbox({ store: second, now: () => f.clock.at });
    const replay = await reopened.dryRun('alice', p.proposal.id, run);
    assert.deepEqual(replay.receipt, x.receipt); assert.equal(replay.replayed, true);
  } finally { if (second) second.close(); try { f.store.close(); } catch {} rmSync(dir, { recursive: true, force: true }); }
});
test('paper terms, receipts and consumed/revoked grants cannot be edited to re-arm', async () => {
  const f = fixture(); try {
    const { p, run } = await f.ready(); await f.api.dryRun('alice', p.proposal.id, run);
    for (const sql of ['UPDATE paper_proposals SET terms=terms', 'DELETE FROM paper_proposals', 'UPDATE paper_runs SET receipt=receipt', 'DELETE FROM paper_runs', 'UPDATE paper_grants SET consumed_at=NULL', 'UPDATE paper_grants SET expires_at=expires_at+1000', 'DELETE FROM paper_grants']) assert.throws(() => f.store.db.exec(sql), /IMMUTABLE/);
    f.api.revoke('alice', run.grantId);
    assert.throws(() => f.store.db.exec('UPDATE paper_grants SET revoked_at=NULL'), /IMMUTABLE/);
  } finally { f.store.close(); }
});
test('revocation on stop is owner-scoped; release does not reactivate old consent', async () => {
  const f = fixture(); try {
    const a = await f.ready(), b = await f.ready('bob', 'paper-request-02');
    f.api.revokeAll('alice');
    await assert.rejects(f.api.dryRun('alice', a.p.proposal.id, a.run), /GRANT_INACTIVE/);
    assert.equal((await f.api.dryRun('bob', b.p.proposal.id, b.run)).receipt.status, 'PAPER_REHEARSED_NOT_EXECUTED');
  } finally { f.store.close(); }
});
test('a hung or failed adapter is bounded and cannot leave a partially prepared proposal', async () => {
  const f = fixture(); try {
    for (const quote of [async () => new Promise(() => {}), async () => { throw new Error('internal provider details'); }]) {
      const api = createFinancialSandbox({ store: f.store, now: () => f.clock.at, adapters: { ...f.adapters, quote }, adapterTimeoutMs: 10 });
      await assert.rejects(api.prepare('alice', f.request()), /PAPER_ADAPTER_TIMEOUT|PAPER_ADAPTER_FAILED/);
      assert.equal(f.store.db.prepare('SELECT count(*) n FROM paper_proposals').get().n, 0);
    }
  } finally { f.store.close(); }
});
test('future and overlong quote lifetimes are refused before persistence', async () => {
  for (const change of [q => ({ ...q, observedAt: q.observedAt + 1 }), q => ({ ...q, expiresAt: q.observedAt + 60001 })]) {
    const f = fixture({ quoteChange: change }); try {
      await assert.rejects(f.api.prepare('alice', f.request()), /QUOTE_EXPIRED/);
      assert.equal(f.store.db.prepare('SELECT count(*) n FROM paper_proposals').get().n, 0);
    } finally { f.store.close(); }
  }
});
test('stop during quote acquisition prevents preparation, even when the fixture returns success', async () => {
  const f = fixture(); try {
    const original = f.adapters.quote;
    f.adapters.quote = async i => { const q = await original(i); f.store.setState('emergency-stop', true); return q; };
    await assert.rejects(f.api.prepare('alice', f.request()), /EMERGENCY_STOP/);
    assert.equal(f.store.db.prepare('SELECT count(*) n FROM paper_proposals').get().n, 0);
  } finally { f.store.close(); }
});
test('a changed simulation on consumption cannot reuse the earlier successful preparation result', async () => {
  const f = fixture(); try {
    const { p, run } = await f.ready(); const original = f.adapters.simulate;
    f.adapters.simulate = async q => ({ ...await original(q), ok: false });
    await assert.rejects(f.api.dryRun('alice', p.proposal.id, run), /SIMULATION_REJECTED/);
    assert.equal(f.store.db.prepare('SELECT consumed_at FROM paper_grants').get().consumed_at, null);
  } finally { f.store.close(); }
});
test('synthetic rehearsal CLI returns explicit non-live gates and creates no transaction authority', async () => {
  const { execFileSync } = await import('node:child_process');
  const dir = mkdtempSync(join(tmpdir(), 'fbt-paper-cli-'));
  try {
    const text = execFileSync(process.execPath, ['scripts/run-fbt-financial-rehearsal.mjs', '--output', join(dir, 'report.json')], { encoding: 'utf8', timeout: 10000 });
    const report = JSON.parse(text);
    assert.equal(report.gatePassed, true); assert.equal(report.checks.length, 6);
    assert.equal(report.financialAuthority, false); assert.equal(report.liveChainSimulationMeasured, false);
    assert.equal(report.transactionSubmitted, false); assert.equal(report.walletSignatureVerified, false);
    assert.equal(report.proposals, 3); assert.equal(report.paperReceipts, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('an execution-guard stop blocks rehearsal even without a global stop', async () => {
  const f = fixture(); try {
    const { p, run } = await f.ready(); f.store.setState('agent-stop:alice:execution_guard', true);
    await assert.rejects(f.api.dryRun('alice', p.proposal.id, run), /EMERGENCY_STOP/);
    assert.equal(f.store.db.prepare('SELECT count(*) n FROM paper_runs').get().n, 0);
  } finally { f.store.close(); }
});
test('emergency-stop flag and revocation commit atomically, including on a forced SQL failure', async () => {
  const f = fixture(); try {
    const { run } = await f.ready();
    f.store.db.exec("CREATE TRIGGER forced_revoke_failure BEFORE UPDATE ON paper_grants BEGIN SELECT RAISE(ABORT,'TEST_DISK_FAILURE'); END;");
    assert.throws(() => f.api.revokeAll('alice', { stop: true }), /TEST_DISK_FAILURE/);
    assert.equal(f.store.getState('emergency-stop:alice', false), false);
    assert.equal(f.store.db.prepare('SELECT revoked_at FROM paper_grants WHERE id=?').get(run.grantId).revoked_at, null);
    f.store.db.exec('DROP TRIGGER forced_revoke_failure');
    f.api.revokeAll('alice', { stop: true });
    assert.equal(f.store.getState('emergency-stop:alice'), true);
    assert.notEqual(f.store.db.prepare('SELECT revoked_at FROM paper_grants WHERE id=?').get(run.grantId).revoked_at, null);
  } finally { f.store.close(); }
});
