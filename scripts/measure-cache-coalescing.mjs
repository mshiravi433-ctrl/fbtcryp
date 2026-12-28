#!/usr/bin/env node
/** Offline synthetic work-count/CPU comparison; NOT a Vercel billing estimate. */
import { withPersistentCache, blobConfigured } from '../server/blobCache.js';
if (blobConfigured()) throw Error('Offline benchmark requires durable cache credentials unset.');
const callers = 20, runs = 15;
function producer(counter) {
  return async () => {
    counter.count++;
    let sum = 0;
    for (let i = 0; i < 150000; i++) sum += Math.sqrt(i);
    return { sum };
  };
}
async function measure(coalesced) {
  const samples = []; let generated = 0;
  for (let run = -2; run < runs; run++) {
    const counter = { count: 0 }, work = producer(counter), memo = new Map();
    const cpu = process.cpuUsage();
    const rows = await Promise.all(Array.from({ length: callers }, () => coalesced
      ? withPersistentCache(`offline:bench:${run}`, 60000, work, memo)
      : Promise.resolve().then(work))); // reference: a producer per simultaneous miss
    if (rows.length !== callers) throw Error('INCOMPLETE_BENCHMARK');
    const delta = process.cpuUsage(cpu);
    if (run >= 0) { samples.push((delta.user + delta.system) / 1000); generated += counter.count; }
  }
  samples.sort((a, b) => a - b);
  return { generatedPerBurst: generated / runs, medianCpuMs: Number(samples[Math.floor(runs / 2)].toFixed(3)) };
}
const reference = await measure(false), current = await measure(true);
console.log(JSON.stringify({ schema: 'fbt.cache-coalescing-benchmark.v1', mode: 'offline-synthetic', callers, runs,
  externalRequests: 0, reference: { ...reference, kind: 'uncoalesced-producer-reference' }, current,
  sameInstanceOnly: true, providerBillingMeasured: false,
  limitations: ['Synthetic producer, not production traffic.', 'Does not measure cold starts, multiple instances, CDN or the Vercel account quota.'] }, null, 2));
