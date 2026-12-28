#!/usr/bin/env node
/** Isolated local CPU/import comparison. No provider billing claims or credentials.
 * Fresh subprocesses get an allowlisted environment and cannot use the network.
 * Run with Node >=22.15 (registerHooks is used only for the isolation pass).
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const marker = 'FBT_ENTRY_RESULT ';
const forbidden = ['server/app.js', 'server/aiGateway.js', 'server/kronosForecast.js',
  'server/intentPhaseExecutionProbe.js', 'server/intentSandboxOps.js'];
const child = process.argv.indexOf('--child');
if (child !== -1) {
  // Block native transports as well as fetch, before importing the target graph.
  const { Socket } = await import('node:net');
  const { default: tls } = await import('node:tls');
  let attempts = 0;
  const blocked = () => { attempts++; throw Error('OFFLINE_AUDIT_NETWORK_BLOCKED'); };
  globalThis.fetch = blocked; Socket.prototype.connect = blocked; tls.connect = blocked;
  const loaded = new Set();
  if (process.argv.includes('--graph')) {
    const { registerHooks } = await import('node:module');
    registerHooks({ load(url, context, next) { loaded.add(url); return next(url, context); } });
  }
  const cpu = process.cpuUsage(), wall = performance.now();
  await import(new URL(process.argv[child + 1], `file://${root}`));
  const delta = process.cpuUsage(cpu);
  const paths = [...loaded].filter(url => url.startsWith(`file://${root}`)).map(url => url.slice(`file://${root}`.length));
  console.log(marker + JSON.stringify({ cpuMs: (delta.user + delta.system) / 1000,
    wallMs: performance.now() - wall, rssMb: process.memoryUsage().rss / 1048576,
    externalAttempts: attempts, projectModules: paths.filter(path => /^(server|src)\//.test(path)).length,
    forbiddenLoaded: forbidden.filter(path => paths.includes(path)), modules: paths }));
  process.exit(attempts ? 1 : 0);
}

const env = { PATH: process.env.PATH, HOME: process.env.HOME, DOTENV_CONFIG_PATH: '/dev/null',
  VERCEL: '1', VERCEL_ENV: 'production', NODE_ENV: 'production', SKIP_CRON_BOOT: '1',
  INTENT_BOOT_PROBES: '0' };
function sample(entry, graph = false) {
  const args = [fileURLToPath(import.meta.url), '--child', entry, ...(graph ? ['--graph'] : [])];
  const result = spawnSync(process.execPath, args, { cwd: root, env, encoding: 'utf8', timeout: 15000, maxBuffer: 1024 * 1024 });
  if (result.error || result.status !== 0) throw Error(`OFFLINE_ENTRY_MEASUREMENT_FAILED: ${entry}: ${result.error?.message || result.stderr || result.stdout}`);
  const line = result.stdout.split('\n').find(line => line.startsWith(marker));
  if (!line) throw Error(`MISSING_ENTRY_MEASUREMENT: ${entry}`);
  return JSON.parse(line.slice(marker.length));
}
const runs = 7, reference = [], market = [];
for (let i = -1; i < runs; i++) {
  // Alternate order to avoid consistently giving one target the warm disk cache.
  const pair = i % 2 ? [['api/market.js', market], ['api/index.js', reference]] : [['api/index.js', reference], ['api/market.js', market]];
  for (const [entry, rows] of pair) { const row = sample(entry); if (i >= 0) rows.push(row); }
}
const median = values => values.slice().sort((a, b) => a - b)[Math.floor(values.length / 2)];
const summarize = rows => Object.fromEntries(['cpuMs', 'wallMs', 'rssMb'].map(key => [`median${key[0].toUpperCase()}${key.slice(1)}`, Number(median(rows.map(row => row[key])).toFixed(3))]));
const fullGraph = sample('api/index.js', true), marketGraph = sample('api/market.js', true);
if (marketGraph.forbiddenLoaded.length) throw Error(`MARKET_GRAPH_REGRESSION: ${marketGraph.forbiddenLoaded.join(', ')}`);
if (!fullGraph.forbiddenLoaded.includes('server/app.js')) throw Error('REFERENCE_GRAPH_NOT_LOADED');
console.log(JSON.stringify({ schema: 'fbt.market-entry-cpu.v1', mode: 'offline-fresh-process', node: process.version, runs,
  reference: { entry: 'api/index.js', ...summarize(reference), projectModules: fullGraph.projectModules },
  market: { entry: 'api/market.js', ...summarize(market), projectModules: marketGraph.projectModules, forbiddenLoaded: marketGraph.forbiddenLoaded },
  externalAttempts: 0, providerBillingMeasured: false,
  limitations: ['Imports only; does not measure upstream work, traffic share, CDN HIT rate or provider billing.',
    'The reference is the current full API entry; both entries share identical canonical market handlers.',
    'Module inventory is collected separately so loader instrumentation is not included in CPU samples.',
    'Separating functions also separates their per-instance caches and rate-limit tables.'] }, null, 2));
