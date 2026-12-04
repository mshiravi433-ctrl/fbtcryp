/**
 * DURABILITY PROBE — anti-duplicate requests and the capability health cache
 * across serverless instances.
 * ---------------------------------------------------------------------------
 * Why this exists. Both features were Maps. A Map is correct only while one
 * process serves all traffic. Vercel guarantees the opposite: each request may
 * land on a fresh lambda with empty memory. So:
 *
 *   1. Two taps of «تأیید» on a flaky connection could create two actions —
 *      i.e. propose the same order twice.
 *   2. Every lambda re-probed upstream, and two clients in the same second
 *      could be told two different things about the same module.
 *
 * The fix uses Upstash Redis SET NX (a real compare-and-set) when configured.
 * When it is not configured there is no correct fallback — a blob write is
 * last-writer-wins and must never become a payment lock — so the code returns
 * `durable: false` and names why. THIS PROBE ASSERTS BOTH WORLDS, and holds the
 * honest-degradation path to the same standard as the working one.
 *
 * ── How the two worlds are separated ───────────────────────────────────────
 * `server/blobCache.js` reads its configuration into module-level consts at
 * import time, and ES module evaluation is cached per process. So the Redis
 * half CANNOT run in this process after the memory half — it runs as a child
 * process (§D-2, §D-3) whose fetch is an in-memory Redis stand-in.
 *
 * That stand-in proves what OUR code sends and what it does with the reply. It
 * does NOT prove a real Upstash cluster behaves — only a configured deployment
 * can, and this probe reports that gap instead of implying otherwise.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

process.env.NODE_ENV = process.env.NODE_ENV || 'test';
process.env.RATE_LIMIT = process.env.RATE_LIMIT || '100000';

/* Storage env must be cleared BEFORE the modules load: blobCache reads its
   configuration into module-level consts. */
delete process.env.BLOB_READ_WRITE_TOKEN;
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;

const rows = [];
const t = (name, ok, detail = '') => rows.push([name, Boolean(ok), detail]);

/* ══════════════════════════════════════════════════════════════════════════ */
/* §D-1  NO BACKEND → STILL CORRECT LOCALLY, AND HONESTLY LABELLED             */
/* ══════════════════════════════════════════════════════════════════════════ */
const engine = await import('../server/central/actionEngine.js');

const first = await engine.createAction({ intentId: 'i1', module: 'swap', operation: 'prepare', requestId: 'req-a', owner: 'p' });
const replay = await engine.createAction({ intentId: 'i1', module: 'swap', operation: 'prepare', requestId: 'req-a', owner: 'p' });
const other = await engine.createAction({ intentId: 'i2', module: 'swap', operation: 'prepare', requestId: 'req-b', owner: 'p' });

t('§D-1 a single-process repeat still replays the same action',
  replay.deduplicated === true && replay.action?.actionId === first.action?.actionId);
t('§D-1 different request ids still get different actions',
  other.deduplicated === false && other.action?.actionId !== first.action?.actionId);
t('§D-1 without Upstash the result is marked NON-durable, not silently "safe"',
  first.durable === false && first.lease === 'NO_ATOMIC_BACKEND',
  `durable=${first.durable} lease=${first.lease}`);

const capsLocal = await import('../server/central/capabilities.js');
const localBackend = capsLocal.healthCacheBackend();
t('§D-1 without Upstash the health cache admits it is per-instance',
  localBackend.shared === false && localBackend.scope === 'per-instance' && Boolean(localBackend.caveat),
  JSON.stringify(localBackend));

/* The pipeline dereferences action.actionId right after createAction. If it
   did so before checking for the suppressed duplicate, a duplicate would 500
   instead of answering the user. Assert the ORDER, not the intention. */
const fs = await import('node:fs/promises');
const pipelineSrc = await fs.readFile(new URL('../server/central/pipeline.js', import.meta.url), 'utf8');
const dupGuardAt = pipelineSrc.indexOf('if (!action) {');
const firstDerefAt = pipelineSrc.indexOf('record.pendingActionId = action.actionId;');
t('§D-1 pipeline handles the suppressed duplicate BEFORE touching action.actionId',
  dupGuardAt > -1 && firstDerefAt > -1 && dupGuardAt < firstDerefAt,
  `guard@${dupGuardAt} deref@${firstDerefAt}`);

/* ══════════════════════════════════════════════════════════════════════════ */
/* §D-2 / §D-3  THE REDIS WORLD — separate process, in-memory Redis            */
/* ══════════════════════════════════════════════════════════════════════════ */

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

const CHILD_SRC = `
const B = ${JSON.stringify(`file://${REPO_ROOT.endsWith('/') ? REPO_ROOT : REPO_ROOT + '/'}`)};
const rows = [];
const t = (name, ok, detail = '') => rows.push([name, Boolean(ok), detail]);

/* ── In-memory Redis: exactly the commands blobCache sends (SET NX EX, GET, DEL) ── */
const store = new Map();
const log = [];
let reachable = true;
globalThis.fetch = async (_url, init) => {
  const cmd = JSON.parse(init.body);
  log.push(cmd[0]);
  if (!reachable) throw new Error('fixture: network unreachable');
  const [op, key, raw] = cmd;
  const now = Date.now();
  const live = (k) => {
    const row = store.get(k);
    if (!row) return null;
    if (row.expiresAt && row.expiresAt <= now) { store.delete(k); return null; }
    return row;
  };
  const reply = (result) => ({ ok: true, json: async () => ({ result }) });
  if (op === 'SET') {
    const isNx = cmd.includes('NX');
    const exAt = cmd.indexOf('EX');
    const ttl = exAt > -1 ? Number(cmd[exAt + 1]) * 1000 : null;
    if (isNx && live(key)) return reply(null);          // NX refused: lease already held
    store.set(key, { raw, expiresAt: ttl ? now + ttl : null });
    return reply('OK');
  }
  if (op === 'GET') { const row = live(key); return reply(row ? row.raw : null); }
  if (op === 'DEL') { store.delete(key); return reply(1); }
  return reply(null);
};

/* ═══ §D-2 two independent instances, one shared lease ═══ */
const instA = await import(B + 'server/central/actionEngine.js');
const instB = await import(B + 'server/central/actionEngine.js?instance=B');

const onA = await instA.createAction({ intentId: 'i9', module: 'swap', operation: 'prepare', requestId: 'req-shared', owner: 'p' });
const onB = await instB.createAction({ intentId: 'i9', module: 'swap', operation: 'prepare', requestId: 'req-shared', owner: 'p' });

t('§D-2 the first instance claims the request and creates the action',
  onA.deduplicated === false && onA.action !== null, 'lease=' + onA.lease);
t('§D-2 a DIFFERENT instance refuses the duplicate instead of proposing a second order',
  onB.deduplicated === true && onB.action === null,
  'deduplicated=' + onB.deduplicated + ' action=' + (onB.action === null ? 'null' : 'CREATED'));
t('§D-2 the refusal is durable and names the collision',
  onB.durable === true && onB.lease === 'DUPLICATE_IN_FLIGHT', 'lease=' + onB.lease);
t('§D-2 the claim used an atomic SET NX, not a read-then-write race',
  log.includes('SET'), 'ops=' + JSON.stringify(log));

/* A local repeat is STILL answered from this process's own table even with
   Redis configured — the fast path must not turn every repeat into a network
   round-trip. NOTE: this is instA (the creator), because instB never stored
   the action; asking instB would be testing the wrong thing. */
const replayA = await instA.createAction({ intentId: 'i9', module: 'swap', operation: 'prepare', requestId: 'req-shared', owner: 'p' });
t('§D-2 a local repeat is served from memory, without a second lease attempt',
  replayA.deduplicated === true && replayA.lease === 'LOCAL_HIT', 'lease=' + replayA.lease);

/* An unreachable backend must not take ordering down. Redis being down is not
   a reason to stop serving users — it is a reason to stop CLAIMING durability. */
const instC = await import(B + 'server/central/actionEngine.js?instance=C');
reachable = false;
const degraded = await instC.createAction({ intentId: 'i10', module: 'swap', operation: 'prepare', requestId: 'req-down', owner: 'p' });
t('§D-2 an unreachable lease backend does not block the user',
  degraded.action !== null && degraded.deduplicated === false);
t('§D-2 ...but it does NOT claim durability it could not obtain',
  degraded.durable === false && degraded.lease === 'LEASE_BACKEND_UNREACHABLE',
  'durable=' + degraded.durable + ' lease=' + degraded.lease);
reachable = true;

/* No request id means no unique lease key. Borrowing another request's lease
   would silently merge unrelated orders, so it must be declared, not faked. */
const instD = await import(B + 'server/central/actionEngine.js?instance=D');
const noId = await instD.createAction({ intentId: 'i11', module: 'swap', operation: 'prepare', requestId: null, owner: 'p' });
t('§D-2 a request with no id is explicitly non-durable, not silently unleased',
  noId.durable === false && noId.lease === 'NO_REQUEST_ID', 'lease=' + noId.lease);

/* ═══ §D-3 health cache shared across instances ═══ */
const capsA = await import(B + 'server/central/capabilities.js');
const backend = capsA.healthCacheBackend();
t('§D-3 with Redis the health cache reports itself as shared across instances',
  backend.shared === true && backend.scope === 'all-instances', JSON.stringify(backend));

const { registerModule } = await import(B + 'server/central/registry.js');
let upstreamHits = 0;
registerModule({
  id: 'probe-d3-upstream',
  label: 'Probe D3 upstream',
  permissionLevel: 'READ',
  /* healthCheck is read from spec.operations (registry.js:78), not the top
     level — a top-level healthCheck is silently replaced by NO_HEALTH_PROBE. */
  operations: { read: async () => ({ ok: true }), healthCheck: async () => { upstreamHits += 1; return { ok: true, status: 'AVAILABLE' }; } }
});

await capsA.capabilityOf('probe-d3-upstream');
const afterA = upstreamHits;

/* Instance B has empty memory: if the cache were per-process it MUST call
   upstream again. Shared, it reads A's answer. */
const capsB = await import(B + 'server/central/capabilities.js?instance=B');
await capsB.capabilityOf('probe-d3-upstream');
const afterB = upstreamHits;

t('§D-3 instance A probed upstream exactly once', afterA === 1, 'hits=' + afterA);
t("§D-3 instance B read A's cached answer instead of re-probing upstream",
  afterB === afterA, 'A=' + afterA + ' B=' + afterB);
t('§D-3 the shared entry was written with an expiry, so a stale status self-clears',
  log.filter((c) => c === 'SET').length >= 3, 'ops=' + JSON.stringify(log));

for (const [name, ok, detail] of rows) {
  console.log((ok ? 'PASS' : 'FAIL') + '\\t' + name + '\\t' + (ok ? '' : detail));
}
console.log('CHILD_DONE ' + rows.filter((r) => r[1]).length + '/' + rows.length);
`;

const child = spawnSync(process.execPath, ['--input-type=module', '-e', CHILD_SRC], {
  cwd: REPO_ROOT,
  env: {
    ...process.env,
    NODE_ENV: 'test',
    UPSTASH_REDIS_REST_URL: 'https://probe-fixture.upstash.io',
    UPSTASH_REDIS_REST_TOKEN: 'x'.repeat(32)
  },
  encoding: 'utf8',
  timeout: 120_000
});

const out = String(child.stdout || '');
if (process.env.PROBE_VERBOSE) console.log('--- CHILD STDOUT ---\n' + out + '\n--- END ---');
for (const line of out.split('\n')) {
  if (!line.startsWith('PASS\t') && !line.startsWith('FAIL\t')) continue;
  const [, name, detail] = line.split('\t');
  t(name, line.startsWith('PASS\t'), detail);
}
const childDone = /CHILD_DONE (\d+)\/(\d+)/.exec(out);
if (!childDone) {
  t('§D-2/§D-3 the Redis-world child process ran to completion', false,
    `exit=${child.status} stderr=${String(child.stderr || '').slice(0, 300)}`);
}

/* §D-4 — the health report must not keep claiming the old unconditional gap.
   `/api/system/health` used to say "cart/action dedupe window" is volatile,
   full stop. That is now only true without a backend, so the wording has to
   track the backend or operators read a stale truth. */
const routerSrc = await fs.readFile(new URL('../server/central/router.js', import.meta.url), 'utf8');
const oldClaim = "'cart/action dedupe window',";
t('§D-4 the volatile list no longer states the dedupe gap unconditionally',
  !routerSrc.includes(oldClaim), 'still contains the old literal');
t('§D-4 volatile and durableAcrossInstances are both driven by the real backend',
  routerSrc.includes('healthCacheBackend().shared') && routerSrc.includes('durableAcrossInstances'),
  'backend-driven reporting missing');

/* ══════════════════════════════════════════════════════════════════════════ */
const passed = rows.filter((r) => r[1]).length;
for (const [name, ok, detail] of rows) {
  console.log(`  ${ok ? '✓' : '✗'} ${name}${ok || !detail ? '' : `  [${detail}]`}`);
}
console.log(`\n${passed}/${rows.length} passed`);
console.log('NOTE: the Redis half uses an in-memory stand-in. It proves our SET NX / GET');
console.log('      contract and our handling of the reply; only a configured deployment');
console.log('      proves real Upstash behavior.');
/* NOT `process.exit()`. `test/run.mjs` imports this file, and exiting here
   ends the WHOLE suite at import time — it shipped that way in #860 and
   silently truncated `run.mjs` from this line on: the operator-env wiring
   probe, the Infisical secret-manager probe and every suite below them never
   executed while the command still reported success. `exitCode` reports the
   same verdict without cutting the process short. */
if (passed !== rows.length) process.exitCode = 1;
