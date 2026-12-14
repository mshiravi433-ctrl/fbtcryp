#!/usr/bin/env node
/** Reproducible synthetic rehearsal; never calls RPC, wallet or deployment DB. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { createMissionStore } from '../server/missionControl/store.js';
import { normalizeMission } from '../server/missionControl/core.js';
import { createFinancialSandbox, paperQuoteDigest } from '../server/missionControl/financialSandbox.js';
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--output')) throw new Error('Usage: node scripts/run-fbt-financial-rehearsal.mjs [--output path.json]');
const output = resolve(args[1] || '.scratch/financial-phase4/rehearsal-report.json');
let clock = Date.UTC(2026, 10, 1), simulations = 0;
const store = createMissionStore({ now: () => clock });
const address = n => `0x${String(n).repeat(40)}`;
const adapters = {
  quote: async intent => ({ ...intent, source: 'synthetic-fixture', synthetic: true,
    amountOut: '2000000', minOut: '1990000', notionalUsdCents: 10000, gasUsdCents: 20,
    observedAt: clock, expiresAt: clock + 30000, blockNumber: 123, blockHash: `0x${'a'.repeat(64)}` }),
  simulate: async q => { simulations++; return { synthetic: true, quoteDigest: paperQuoteDigest(q), blockHash: q.blockHash,
    observedAt: clock, expiresAt: clock + 30000, ok: true, balanceSufficient: true, allowanceSufficient: true }; }
};
const sandbox = createFinancialSandbox({ store, adapters, now: () => clock });
const checks = [];
const check = (id, passed) => checks.push({ id, passed: passed === true });
const rejects = async (id, fn, code) => { try { await fn(); check(id, false); } catch (e) { check(id, e.code === code); } };
async function ready(n) {
  const m = store.createMission(normalizeMission({ goal: 'Synthetic paper swap only', kind: 'trade_request', idempotencyKey: `rehearsal-mission-${n}` }, 'synthetic-owner')).mission;
  store.setMission(m.id, { status: 'Waiting Approval' });
  const p = await sandbox.prepare('synthetic-owner', { missionId: m.id, idempotencyKey: `rehearsal-proposal-${n}`,
    intent: { chainId: 8453, wallet: address(1), recipient: address(1), router: address(2), tokenIn: address(3), tokenOut: address(4), amountIn: '1000000000000000001' },
    limits: { maxNotionalUsdCents: 10000, maxGasUsdCents: 30, maxSlippageBps: 50, expiresAt: clock + 60000 } });
  const g = sandbox.consent('synthetic-owner', p.proposal.id, { termsDigest: p.termsDigest, confirm: 'PAPER_ONLY_NO_TRANSACTION' });
  return { p, g, body: { grantId: g.grantId, idempotencyKey: `rehearsal-run-${n}` } };
}
try {
  const a = await ready(1);
  const r = await sandbox.dryRun('synthetic-owner', a.p.proposal.id, a.body), count = simulations;
  check('paper-receipt-not-execution', r.receipt.status === 'PAPER_REHEARSED_NOT_EXECUTED' && r.transactionSubmitted === false && r.financialAuthority === false);
  const again = await sandbox.dryRun('synthetic-owner', a.p.proposal.id, a.body);
  check('retry-does-not-resimulate-or-consume-twice', again.replayed && again.receipt.id === r.receipt.id && count === simulations);
  await rejects('new-key-cannot-reuse-consent', () => sandbox.dryRun('synthetic-owner', a.p.proposal.id, { ...a.body, idempotencyKey: 'rehearsal-another-key' }), 'PAPER_GRANT_INACTIVE');
  const b = await ready(2); sandbox.revoke('synthetic-owner', b.g.grantId);
  await rejects('revoked-consent-is-inactive', () => sandbox.dryRun('synthetic-owner', b.p.proposal.id, b.body), 'PAPER_GRANT_INACTIVE');
  const c = await ready(3); clock += 30000;
  await rejects('expired-quote-is-refused', () => sandbox.dryRun('synthetic-owner', c.p.proposal.id, c.body), 'PAPER_QUOTE_EXPIRED');
  check('only-one-receipt-recorded', store.db.prepare('SELECT count(*) n FROM paper_runs').get().n === 1);
  const report = { schema: 'fbt.financial-rehearsal-report.v1', fixtureVersion: '1.0.0', mode: 'paper-only', synthetic: true,
    gatePassed: checks.every(c => c.passed), checks, proposals: store.db.prepare('SELECT count(*) n FROM paper_proposals').get().n, paperReceipts: store.db.prepare('SELECT count(*) n FROM paper_runs').get().n, financialAuthority: false,
    transactionSubmitted: false, walletSignatureVerified: false, liveChainSimulationMeasured: false,
    limitations: ['Hand-authored synthetic adapter, not eth_call or a fork', 'No wallet ownership or signature verification',
      'No chain receipt, live quote freshness, real reorg, profitability or exactly-once broadcast established'] };
  mkdirSync(dirname(output), { recursive: true }); writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2)); if (!report.gatePassed) process.exitCode = 1;
} finally { store.close(); }
