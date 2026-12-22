#!/usr/bin/env node
/** Diagnose public yield connectivity INSIDE the deployment; no wallet/signing/model. */
import 'dotenv/config';
import { fetchYields } from '../server/yields.js';
import { yieldMonitorReading } from '../server/yieldMonitorReading.js';
const args = process.argv.slice(2);
if (args.some(arg => arg !== '--read')) { console.error('Usage: node scripts/check-native-yields.mjs [--read]'); process.exit(2); }
const report = { schema: 'fbt.native-yields-diagnostic.v1', networkChecked: args.includes('--read'),
  serverReportedClockUtc: new Date().toISOString(), requiredHttpsHosts: ['yields.llama.fi', 'api.kamino.finance'],
  unit: 'APY_PERCENT_PER_YEAR', keyRequired: false,
  note: 'Run --read inside the actual deployment. This result does not verify another host.' };
if (report.networkChecked) {
  try {
    const feed = await fetchYields({ timeoutMs: 7_000 });
    const reading = yieldMonitorReading(feed);
    report.feedRead = true;
    report.eligiblePools = feed.pools.length;
    report.partial = feed.partial === true;
    report.upstreamCoverage = feed.upstreamCoverage;
    report.readingAvailable = !reading.error;
    if (reading.error) { report.code = reading.error; process.exitCode = 1; }
  } catch (error) {
    report.feedRead = false; report.readingAvailable = false; report.code = 'YIELDS_UNAVAILABLE';
    report.sourceFailures = Array.isArray(error?.sourceFailures) ? error.sourceFailures : [];
    process.exitCode = 1;
  }
}
console.log(JSON.stringify(report, null, 2));
