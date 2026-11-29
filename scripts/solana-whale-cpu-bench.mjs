#!/usr/bin/env node
/**
 * WHAT A WHALE SAMPLE COSTS — the arithmetic behind turning it off.
 * ==========================================================================
 *   «در قسمت هوشمند مانی برای سولنا بدون گرفتن جایی برای active cpu 4h درستش کن»
 *
 * `server/solanaTrack.js` used to read one block per sampling window with
 * `transactionDetails: 'full'`. In production not one of the nine keyless
 * upstreams would serve it (`Transaction version (1) is not supported…`), so
 * the read never produced a movement — but the CASE it was built for is a
 * 5–24 MB JSON body parsed and walked on every refresh, and that case has to be
 * priced before it is allowed to come back.
 *
 * This script prices it, on synthetic blocks shaped like mainnet's (1 800
 * transactions, 22 accounts each, balance arrays, an error flag on every
 * seventh). It prints CPU milliseconds per sample for both detail levels, so
 * the next person who wants to re-enable sampling can see what they are asking
 * the deployment for:
 *
 *   node scripts/solana-whale-cpu-bench.mjs
 *
 * No network, no fixtures, no dependency on a live node: the numbers are the
 * parse and the walk, which are the two things Active CPU is actually billed
 * for on this path.
 */
import { performance } from 'node:perf_hooks';
import { whaleMovementsFromBlock } from '../server/solanaTrack.js';

const ACCOUNTS = 22;
const TX_COUNT = 1800;

function makeBlock(txCount, shape) {
  const txs = [];
  for (let i = 0; i < txCount; i += 1) {
    const keys = Array.from({ length: ACCOUNTS }, (_, k) => `Key${(i * 31 + k).toString(36).padStart(4, 'A')}${'x'.repeat(28)}`);
    const pre = Array.from({ length: ACCOUNTS }, () => 2_039_280);
    const post = pre.slice();
    post[i % ACCOUNTS] = 2_039_280 + 4_000_000_000;
    pre[(i + 1) % ACCOUNTS] = 50_000_000_000;
    post[(i + 1) % ACCOUNTS] = 46_000_000_000;
    const full = shape === 'full';
    txs.push({
      meta: {
        err: i % 7 === 0 ? { InstructionError: [0, 'Custom'] } : null,
        fee: 5000,
        preBalances: pre,
        postBalances: post,
        logMessages: full ? ['Program log: swap'] : undefined
      },
      transaction: full
        ? {
            signatures: ['s'.repeat(64)],
            message: {
              accountKeys: keys.map((pubkey) => ({ pubkey, signer: false, writable: true, source: 'transaction' })),
              recentBlockhash: 'h'.repeat(44),
              instructions: [{ programIdIndex: 0, accounts: [1, 2, 3], data: '', stackHeight: null }]
            }
          }
        : { signatures: ['s'.repeat(64)], accountKeys: keys, recentBlockhash: 'h'.repeat(44) }
    });
  }
  return { blockTime: 1_795_000_000, blockHeight: 300_000_000, transactions: txs };
}

function time(fn, runs = 5) {
  const cpu0 = process.cpuUsage();
  const t0 = performance.now();
  for (let i = 0; i < runs; i += 1) fn();
  const wallMs = (performance.now() - t0) / runs;
  const cpu = process.cpuUsage(cpu0);
  return { wallMs, cpuMs: (cpu.user + cpu.system) / 1000 / runs };
}

const rows = [];
for (const shape of ['full', 'accounts']) {
  const block = makeBlock(TX_COUNT, shape);
  const mb = Buffer.byteLength(JSON.stringify(block)) / 1048576;
  const text = JSON.stringify(block);
  const parse = time(() => JSON.parse(text));
  const walk = time(() => whaleMovementsFromBlock(block, { slot: 300_000_000 }));
  rows.push({
    detail: shape,
    mb: Number(mb.toFixed(2)),
    parseCpuMs: Number(parse.cpuMs.toFixed(1)),
    walkCpuMs: Number(walk.cpuMs.toFixed(1)),
    totalCpuMs: Number((parse.cpuMs + walk.cpuMs).toFixed(1))
  });
}

const [full, accounts] = rows;
console.log(JSON.stringify({
  transactions: TX_COUNT,
  accountsPerTx: ACCOUNTS,
  perSample: rows,
  saving: {
    mb: Number((full.mb - accounts.mb).toFixed(2)),
    mbPct: Math.round((1 - accounts.mb / full.mb) * 100),
    cpuMs: Number((full.totalCpuMs - accounts.totalCpuMs).toFixed(1)),
    cpuPct: Math.round((1 - accounts.totalCpuMs / full.totalCpuMs) * 100)
  },
  /* 4 h = 14 400 s of Fluid Active CPU per rolling 30 days. */
  samplesPerHourOfBudget: (3600 * 1000) / accounts.totalCpuMs
}, null, 2));
