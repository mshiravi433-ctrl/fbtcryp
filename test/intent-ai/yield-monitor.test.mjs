import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createMonitor, evaluateMonitor, evaluateAllMonitors, getMonitor } from '../../server/intentMonitoring.js';
import { yieldMonitorReading } from '../../server/yieldMonitorReading.js';
import { yieldMonitorReport } from '../../src/lib/intent-ai/os/yieldMonitorReport.js';

const NOW = Date.parse('2026-12-04T12:00:00Z');
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
const pool = { id: '11111111-1111-4111-8111-111111111111', apy: 12, project: 'aave-v3', symbol: 'USDC', chain: 'Base', risk: 'low', source: 'defillama', freshness: 'FRESH' };
const feed = (overrides = {}) => ({ pools: [pool], at: NOW, freshness: 'FRESH', dataStatus: 'live', ...overrides });
async function make(owner = `device:yield-${randomUUID()}`, overrides = {}) {
  const out = await createMonitor(owner, { metric: 'OPPORTUNITY', threshold: 10, operator: 'ABOVE', intervalMinutes: 30, label: 'سود ≥ 10٪', ...overrides }, { now: NOW });
  assert.ok(out.monitor);
  return out.monitor;
}

describe('yield monitor canonical feed execution', () => {
  it('uses pools rather than the nonexistent rows/yields aliases, persists source evidence and triggers on annual APY', async () => {
    const row = await make(); let budget;
    const out = await evaluateMonitor(row, { now: NOW, fetchYieldFeed: async options => { budget = options.timeoutMs; return feed(); } });
    assert.equal(out.evaluation.ok, true);
    assert.equal(out.triggered, true);
    assert.equal(out.evaluation.display, 12);
    assert.equal(out.monitor.threshold, 10);
    assert.equal(out.monitor.status, 'TRIGGERED');
    assert.equal(out.monitor.lastEvent.evidence.pool.id, pool.id);
    assert.equal(out.monitor.lastEvent.evidence.unit, 'APY_PERCENT_PER_YEAR');
    assert.equal(out.monitor.lastEvent.evidence.observedAt, NOW);
    assert.ok(budget < 10_000);
    assert.match(out.monitor.lastEvent.message, /سالانه/);
    assert.equal((await getMonitor(row.owner, row.id)).lastYieldReading.pool.id, pool.id);
    assert.equal(await getMonitor('device:another-owner', row.id), null);
  });

  it('does not trigger below the threshold, and never turns null/blank/bool APYs into observations', async () => {
    const row = await make();
    const out = await evaluateMonitor(row, { now: NOW, fetchYieldFeed: async () => feed({ pools: [{ ...pool, apy: 7 }, ...[null, '', false, NaN].map(apy => ({ ...pool, apy }))] }) });
    assert.equal(out.triggered, false);
    assert.equal(out.evaluation.display, 7);
    assert.equal(out.monitor.lastValue, 7);
    assert.equal(out.monitor.status, 'ACTIVE');
  });

  it('distinguishes an empty eligible set from an unreachable feed', async () => {
    const row = await make();
    const out = await evaluateMonitor(row, { now: NOW, fetchYieldFeed: async () => feed({ pools: [] }) });
    assert.equal(out.error, 'YIELDS_NO_ELIGIBLE_POOLS');
    assert.equal(out.monitor.status, 'ACTIVE');
    assert.equal(out.monitor.threshold, 10);
    assert.equal(out.triggered, false);
    assert.equal(out.monitor.eventCount, 0);
  });

  it('rejects stale, missing-time and future-time data even when its APY exceeds the threshold', async () => {
    for (const overrides of [{ freshness: 'STALE' }, { at: NOW - 3_600_001 }, { at: undefined }, { at: NOW + 300_001 }]) {
      const row = await make();
      const out = await evaluateMonitor(row, { now: NOW, fetchYieldFeed: async () => feed(overrides) });
      assert.equal(out.error, 'YIELDS_STALE');
      assert.equal(out.triggered, false);
      assert.equal(out.monitor.status, 'ACTIVE');
      assert.equal(out.monitor.threshold, 10);
    }
  });

  it('retains partial-coverage evidence without claiming full-market coverage', async () => {
    const out = await evaluateMonitor(await make(), { now: NOW, fetchYieldFeed: async () => feed({ dataStatus: 'partial', partial: true, truncated: true }) });
    assert.equal(out.triggered, true);
    assert.equal(out.evaluation.yieldEvidence.partial, true);
    assert.equal(out.evaluation.yieldEvidence.truncated, true);
    const en = yieldMonitorReport(out.monitor, out, { locale: 'en' });
    assert.match(en, /annual APY/);
    assert.match(en, /partial\/bounded/);
    assert.match(en, /not realised wallet profit/);
    assert.match(en, /aave-v3/);
  });

  it('handles the actual HTTP feed through fetchYields, filters unsafe outliers and evaluates the canonical pools', async () => {
    globalThis.fetch = async url => new Response(JSON.stringify(String(url).includes('yields.llama.fi') ? {
      status: 'success', data: [{ pool: pool.id, project: 'aave-v3', chain: 'Base', symbol: 'USDC', apy: 12,
        apyBase: 12, apyReward: 0, tvlUsd: 50e6, stablecoin: true, exposure: 'single', ilRisk: 'no' },
      { pool: 'unsafe', project: 'unverified', chain: 'Base', symbol: 'SCAM', apy: 9000, tvlUsd: 50e6 }]
    } : []), { headers: { 'content-type': 'application/json' } });
    const out = await evaluateMonitor(await make(), { now: Date.now() });
    assert.equal(out.error, undefined);
    assert.equal(out.triggered, true);
    assert.equal(out.evaluation.display, 12);
    assert.equal(out.evaluation.yieldEvidence.pool.id, pool.id);
  });

  it('records source-specific failures without echoing upstream messages or fabricating an alert', async () => {
    globalThis.fetch = async url => {
      if (String(url).includes('yields.llama.fi')) return new Response('do-not-echo-secret', { status: 429 });
      throw Object.assign(new Error('do-not-echo-secret'), { cause: { code: 'ECONNRESET' } });
    };
    const row = await make();
    const out = await evaluateMonitor(row, { now: NOW });
    assert.equal(out.error, 'YIELDS_UNAVAILABLE');
    assert.deepEqual(out.sourceFailures.map(f => f.code), ['RATE_LIMITED', 'NETWORK_ERROR']);
    assert.equal(out.triggered, false);
    assert.equal(out.monitor.threshold, 10);
    assert.equal(out.monitor.eventCount, 0);
    assert.doesNotMatch(JSON.stringify(out), /do-not-echo-secret/);
    const fa = yieldMonitorReport(row, out);
    assert.match(fa, /HTTPS/);
    assert.match(fa, /RATE_LIMITED/);
    assert.match(fa, /شرطت تغییر نکرد/);
  });

  it('shares one yield read per batch and does not let a price outage stop independent APY checks', async () => {
    const owner = `device:yield-batch-${randomUUID()}`;
    await make(owner); await make(owner, { threshold: 20 });
    await make(owner, { metric: 'PRICE', asset: { symbol: 'BTC' }, threshold: 100000 });
    let reads = 0;
    const out = await evaluateAllMonitors({ owner, now: NOW,
      fetchPrices: async () => { throw new Error('price offline'); },
      fetchYieldFeed: async () => { reads++; return feed(); } });
    assert.equal(reads, 1);
    assert.equal(out.checked, 3);
    assert.equal(out.triggered, 1);
    assert.equal(out.errored, 1);
    assert.ok(out.results.some(r => r.error === 'PRICES_UNAVAILABLE'));
    assert.equal(out.results.filter(r => r.evaluation?.yieldEvidence).length, 2);
  });

  it('does not reuse unsupported legacy shapes as a fresh verified feed', () => {
    assert.equal(yieldMonitorReading({ rows: [pool], at: NOW }, { now: NOW }).error, 'YIELDS_INVALID_RESPONSE');
    assert.equal(yieldMonitorReading({ pools: [{ ...pool, apy: null }], at: NOW }, { now: NOW }).error, 'YIELDS_NO_ELIGIBLE_POOLS');
  });

  it('renders bilingual empty/stale reports distinctly without inventing readings', () => {
    const mon = { label: 'سود ≥ 10٪', threshold: 10 };
    const empty = yieldMonitorReport(mon, { evaluation: { ok: false, reason: 'YIELDS_NO_ELIGIBLE_POOLS' } }, { locale: 'en' });
    assert.match(empty, /feed was read/);
    assert.doesNotMatch(empty, /hit Check again/);
    const stale = yieldMonitorReport(mon, { evaluation: { ok: false, reason: 'YIELDS_STALE' } });
    assert.match(stale, /قدیمی/);
    assert.doesNotMatch(stale, /12\.00/);
  });
});
