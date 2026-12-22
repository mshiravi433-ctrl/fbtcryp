#!/usr/bin/env node
/** Run INSIDE the deployment/container to diagnose its actual outbound network.
 * Never prints credentials, request URLs, raw provider bodies or wallet data.
 * --read opts into two public read-only market queries (with disclosed backup).
 */
import 'dotenv/config';
import { createDataAccess, withDeadline } from '../server/agentHub/native/data.js';
import { marketEvidence } from '../server/agentHub/native/market.js';

const args = process.argv.slice(2);
const read = args.includes('--read');
const assetArg = args.find(arg => arg.startsWith('--asset='));
const asset = assetArg ? assetArg.slice('--asset='.length) : 'ethereum';
if (!['bitcoin', 'ethereum', 'solana'].includes(asset) || args.some(arg => arg !== '--read' && arg !== assetArg)) {
  console.error('Usage: node scripts/check-native-market-data.mjs [--read] [--asset=bitcoin|ethereum|solana]');
  process.exit(2);
}
const result = {
  schema: 'fbt.native-market-diagnostic.v1', asset, networkChecked: read,
  serverReportedClockUtc: new Date().toISOString(),
  configuration: {
    coinGeckoKeyPresent: Boolean(process.env.COINGECKO_API_KEY),
    coinGeckoPlan: process.env.COINGECKO_PLAN === 'pro' ? 'pro' : 'public/demo',
    customCoinGeckoBase: Boolean(process.env.COINGECKO_BASE),
    fallback: 'Coinbase Exchange public USD market data; no key required'
  },
  sources: [],
  note: 'Run --read inside the target deployment. This local result does not establish production connectivity.'
};
if (read) {
  const data = createDataAccess();
  const [quote, history] = await Promise.all([
    withDeadline(data.coinDetail(asset, { allowCoinbaseFallback: true })),
    withDeadline(data.candles(asset, 180, { allowCoinbaseFallback: true }))
  ]);
  result.sources = [...marketEvidence(quote, 'quote'), ...marketEvidence(history, 'daily_closes')];
  result.marketReadsAvailable = result.sources.some(row => row.status === 'live');
  result.fullMarketReadsAvailable = result.sources.filter(row => row.status === 'live').length === 2;
  if (!result.fullMarketReadsAvailable) process.exitCode = 1;
}
console.log(JSON.stringify(result, null, 2));
