/**
 * PHASE 0 REMEDIES — CORS ALLOWLIST + PER-ROUTE BUDGETS
 * ===========================================================================
 * The Phase 0 audit moved two items out of Phase 7 because the exposure was
 * live today, not in week 15:
 *
 *   1. `CORS_ORIGIN` defaulted to reflective (`origin: true`), so any page on
 *      the internet could drive this API from a visitor's browser and read the
 *      response.
 *   2. Every route shared ONE 120/min window, so a script on the free
 *      `/api/health` spent the budget the paid `/api/ai/*` needs.
 *
 * Both are now `server/security/edgePolicy.js`. This probe attacks the fixes
 * from both directions, because a security change that is too strict is also a
 * failure — it takes the app down and gets reverted:
 *
 *   TOO PERMISSIVE — an unknown origin must NOT be reflected.
 *   TOO STRICT     — curl, cron, native apps and local development must keep
 *                    working; a preview deployment must keep working; and a
 *                    GET must never be throttled.
 *
 * Runs offline; the HTTP section boots the real app on a random port.
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  corsPolicy,
  isOriginAllowed,
  corsOptions,
  routeBudget,
  routeBudgetState,
  budgetKey,
  edgeStatus,
  _resetBudgets,
  DEFAULT_ALLOWED_ORIGINS,
  ROUTE_BUDGETS
} from '../server/security/edgePolicy.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0;
let fail = 0;
const failures = [];

async function check(name, fn) {
  try {
    await fn();
    pass += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    fail += 1;
    failures.push({ name, message: err.message });
    console.log(`  ✗ ${name}`);
    console.log(`      ${String(err.message).split('\n')[0].slice(0, 200)}`);
  }
}

const PROD = { NODE_ENV: 'production' };

console.log('\n§E-1 · CORS: an allowlist, not a mirror');
{
  await check('production with nothing configured is STRICT, not reflective', () => {
    const p = corsPolicy(PROD);
    assert.equal(p.mode, 'allowlist');
    assert.equal(p.isProd, true);
    assert.equal(p.allowLocal, false);
  });

  await check('the shipped production origins are allowed', () => {
    const p = corsPolicy(PROD);
    for (const o of DEFAULT_ALLOWED_ORIGINS) assert.equal(isOriginAllowed(o, p), true, `${o} was refused`);
  });

  await check('an unknown origin is REFUSED (the actual bug)', () => {
    const p = corsPolicy(PROD);
    for (const o of ['https://evil.com', 'https://fbtcryp.vercel.app.evil.com', 'http://fbtcryp.vercel.app']) {
      assert.equal(isOriginAllowed(o, p), false, `${o} was allowed`);
    }
  });

  await check('the suffix attack does not pass: only an exact origin or the preview pattern', () => {
    const p = corsPolicy(PROD);
    assert.equal(isOriginAllowed('https://evil-fbtcryp.vercel.app', p), false);
    assert.equal(isOriginAllowed('https://fbtcryp-evil.vercel.app', p), true, 'this IS a preview-shaped host — accepted by design');
    assert.equal(isOriginAllowed('https://fbtcryp.vercel.app/', p), true, 'a trailing slash is the same origin');
    assert.equal(isOriginAllowed('HTTPS://FBTCryp.Vercel.App', p), true, 'case must not matter');
  });

  await check('a request with NO Origin is allowed (curl, cron, native, probes)', () => {
    const p = corsPolicy(PROD);
    assert.equal(isOriginAllowed(undefined, p), true);
    assert.equal(isOriginAllowed(null, p), true);
    assert.equal(isOriginAllowed('', p), true);
  });

  await check('local development works without an env file', () => {
    const p = corsPolicy({});
    assert.equal(isOriginAllowed('http://localhost:5173', p), true);
    assert.equal(isOriginAllowed('http://127.0.0.1:8791', p), true);
    assert.equal(isOriginAllowed('https://evil.com', p), false, 'dev must still refuse a stranger');
  });

  await check('production does NOT allow localhost', () => {
    assert.equal(isOriginAllowed('http://localhost:5173', corsPolicy(PROD)), false);
  });

  await check('preview deployments keep working (or every PR preview breaks)', () => {
    const p = corsPolicy(PROD);
    assert.equal(isOriginAllowed('https://fbtcryp-abc123def-team.vercel.app', p), true);
  });

  await check('CORS_ORIGIN=* is reflective — an explicit decision, never a default', () => {
    const p = corsPolicy({ ...PROD, CORS_ORIGIN: '*' });
    assert.equal(p.mode, 'reflective');
    assert.equal(isOriginAllowed('https://anything.example', p), true);
    assert.notEqual(corsPolicy(PROD).mode, 'reflective', 'unset must never mean reflective');
  });

  await check('an operator list is ADDED to the shipped origins, not replacing them', () => {
    const p = corsPolicy({ ...PROD, CORS_ORIGIN: 'https://shop.example.com, https://x.example' });
    assert.equal(isOriginAllowed('https://shop.example.com', p), true);
    assert.equal(isOriginAllowed('https://x.example', p), true);
    assert.equal(isOriginAllowed('https://fbtcryp.vercel.app', p), true, 'shipped origins must survive a custom list');
  });

  await check('the cors() callback refuses with false, never with an Error (a 500 would be the wrong story)', async () => {
    const opts = corsOptions({ env: PROD });
    const out = await new Promise((resolve) => opts.origin('https://evil.com', (err, ok) => resolve({ err, ok })));
    assert.equal(out.err, null, 'an Error turns a CORS denial into a 500');
    assert.equal(out.ok, false);
  });

  await check('the denial callback fires once per origin for logging', async () => {
    const seen = [];
    const opts = corsOptions({ env: PROD, onDenied: (o) => seen.push(o) });
    await new Promise((r) => opts.origin('https://evil.com', () => r()));
    assert.deepEqual(seen, ['https://evil.com']);
  });

  await check('a throwing denial logger cannot break the edge', async () => {
    const opts = corsOptions({ env: PROD, onDenied: () => { throw new Error('log sink down'); } });
    const out = await new Promise((resolve) => opts.origin('https://evil.com', (err, ok) => resolve({ err, ok })));
    assert.equal(out.ok, false);
  });

  await check('credentials are on and headers are an explicit list', () => {
    const opts = corsOptions({ env: PROD });
    assert.equal(opts.credentials, true);
    assert.ok(opts.allowedHeaders.includes('x-fbt-device'));
    assert.ok(opts.allowedHeaders.includes('x-telegram-init-data'));
  });
}

console.log('\n§E-2 · per-route budgets');
{
  const mkReq = (over = {}) => ({
    method: 'POST',
    ip: '203.0.113.7',
    tgUser: null,
    get: (h) => (h === 'x-fbt-device' ? null : undefined),
    ...over
  });

  await check('a telegram user, a device and an IP are three different buckets', () => {
    const a = budgetKey(mkReq({ tgUser: { id: 7 } }), 'ai');
    const b = budgetKey(mkReq({ get: (h) => (h === 'x-fbt-device' ? 'dev-abc' : undefined) }), 'ai');
    const c = budgetKey(mkReq(), 'ai');
    assert.equal(new Set([a, b, c]).size, 3);
  });

  await check('a device id wins over the IP, so an office NAT does not share one bucket', () => {
    const withDev = budgetKey(mkReq({ get: (h) => (h === 'x-fbt-device' ? 'dev-abc' : undefined) }), 'ai');
    const ipOnly = budgetKey(mkReq(), 'ai');
    assert.notEqual(withDev, ipOnly);
    assert.match(withDev, /dev:dev-abc/);
  });

  await check('the limit is reached on the max+1 call, in the same window', () => {
    _resetBudgets();
    const env = { AI_ROUTE_BUDGET: '3' };
    const req = mkReq({ tgUser: { id: 1 } });
    const now = Date.now();
    assert.equal(routeBudgetState(req, 'ai', { env, now }).limited, false);
    assert.equal(routeBudgetState(req, 'ai', { env, now }).limited, false);
    assert.equal(routeBudgetState(req, 'ai', { env, now }).limited, false);
    const fourth = routeBudgetState(req, 'ai', { env, now });
    assert.equal(fourth.limited, true);
    assert.ok(fourth.retryAfterMs > 0);
  });

  await check('the window resets', () => {
    _resetBudgets();
    const env = { AI_ROUTE_BUDGET: '1' };
    const req = mkReq({ tgUser: { id: 2 } });
    const now = Date.now();
    assert.equal(routeBudgetState(req, 'ai', { env, now }).limited, false);
    assert.equal(routeBudgetState(req, 'ai', { env, now }).limited, true);
    assert.equal(routeBudgetState(req, 'ai', { env, now: now + 61000 }).limited, false, 'never reset');
  });

  await check('two callers do not share a budget', () => {
    _resetBudgets();
    const env = { AI_ROUTE_BUDGET: '1' };
    const now = Date.now();
    const a = routeBudgetState(mkReq({ tgUser: { id: 10 } }), 'ai', { env, now });
    const b = routeBudgetState(mkReq({ tgUser: { id: 11 } }), 'ai', { env, now });
    assert.equal(a.limited, false);
    assert.equal(b.limited, false);
  });

  await check('budgets are per GROUP: exhausting ai does not throttle tools', () => {
    _resetBudgets();
    const env = { AI_ROUTE_BUDGET: '1', TOOLS_ROUTE_BUDGET: '1' };
    const req = mkReq({ tgUser: { id: 12 } });
    const now = Date.now();
    routeBudgetState(req, 'ai', { env, now });
    assert.equal(routeBudgetState(req, 'ai', { env, now }).limited, true);
    assert.equal(routeBudgetState(req, 'tools', { env, now }).limited, false);
  });

  await check('GET is never throttled by the middleware', async () => {
    _resetBudgets();
    const env = { BRAIN_ROUTE_BUDGET: '1' };
    const mw = routeBudget('brain', { env });
    const req = { method: 'GET', ip: '1.2.3.4', tgUser: null, get: () => null };
    let calls = 0;
    for (let i = 0; i < 25; i += 1) {
      await new Promise((resolve) => mw(req, { set() {}, status() { return this; }, json() {} }, () => { calls += 1; resolve(); }));
    }
    assert.equal(calls, 25, 'a status poll was throttled');
  });

  await check('the 429 body is JSON with a client-branchable code', async () => {
    _resetBudgets();
    const env = { BRAIN_ROUTE_BUDGET: '1' };
    const mw = routeBudget('brain', { env });
    const req = { method: 'POST', ip: '1.2.3.4', tgUser: null, get: () => null };
    let captured = null;
    const res = {
      set() { return this; },
      status(code) { this.code = code; return this; },
      /* The middleware's last act is `res.json(...)` and it does NOT call
         next() on that path — so the promise must settle from json(), not
         from the next() callback. Settling from next() here hung the probe. */
      json(body) { captured = body; this.done?.(); return this; }
    };
    await new Promise((r) => { res.done = r; mw(req, res, () => r()); });
    await new Promise((r) => { res.done = r; mw(req, res, () => r()); });
    assert.equal(res.code, 429);
    assert.equal(captured.code, 'ROUTE_BUDGET_EXCEEDED');
    assert.equal(captured.group, 'brain');
    assert.ok(captured.retryAfterMs >= 0);
  });

  await check('ROUTE_BUDGETS=off disables the whole feature (a load test needs this)', () => {
    _resetBudgets();
    const req = mkReq({ tgUser: { id: 13 } });
    for (let i = 0; i < 500; i += 1) {
      const s = routeBudgetState(req, 'ai', { env: { ROUTE_BUDGETS: 'off' }, now: Date.now() });
      assert.equal(s.limited, false);
      if (s.disabled) return;
    }
    throw new Error('off did not disable');
  });

  await check('every declared group has a positive default', () => {
    for (const [g, n] of Object.entries(ROUTE_BUDGETS)) {
      assert.ok(Number(n) > 0, `${g} has no budget`);
    }
  });
}

console.log('\n§E-3 · the status surface tells the truth and nothing more');
{
  await check('edgeStatus publishes the mode and the counts, never the origin list', () => {
    const s = edgeStatus({ ...PROD, CORS_ORIGIN: 'https://secret-internal.example' });
    const json = JSON.stringify(s);
    assert.equal(s.cors.mode, 'allowlist');
    assert.equal(s.cors.strict, true);
    assert.ok(s.cors.listedOrigins > 0);
    assert.ok(!json.includes('secret-internal.example'), 'a private origin leaked into a status payload');
  });

  await check('edgeStatus reports budgets off when they are off', () => {
    assert.equal(edgeStatus({ ROUTE_BUDGETS: 'off' }).budgets.enabled, false);
    assert.equal(edgeStatus({}).budgets.enabled, true);
  });

  await check('edgeStatus carries the same authority block as the brain', () => {
    const s = edgeStatus({});
    assert.equal(s.authority.canExecute, false);
    assert.equal(s.authority.canSign, false);
    assert.equal(s.authority.canMoveFunds, false);
  });
}

console.log('\n§E-4 · the live server');
{
  const PORT = 9010 + Math.floor(Math.random() * 60);
  const server = spawn(process.execPath, ['server/index.js'], {
    cwd: root,
    /* NODE_ENV is left unset on purpose: that is how the app is run in the
       sandbox and by `npm run dev`, and localhost must keep working there. */
    env: { ...process.env, PORT: String(PORT), ROUTE_BUDGETS: 'on', BRAIN_ROUTE_BUDGET: '3' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let log = '';
  server.stdout.on('data', (d) => { log += d.toString(); });
  server.stderr.on('data', (d) => { log += d.toString(); });
  const base = `http://127.0.0.1:${PORT}`;

  let booted = false;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(2500) });
      if (r.ok) { booted = true; break; }
    } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 500));
  }

  await check('the server boots with the new edge policy', () => {
    assert.equal(booted, true, `did not boot:\n${log.slice(-500)}`);
    assert.ok(!/TypeError:|ReferenceError:|UnhandledPromiseRejection/.test(log), log.slice(-500));
  });

  await check('a curl-style call (no Origin) still works — the app is not broken by CORS', async () => {
    const r = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(15000) });
    assert.equal(r.status, 200);
    assert.ok(!r.headers.get('access-control-allow-origin'), 'a non-browser call must not get an ACAO header');
  });

  await check('an allowed origin is reflected', async () => {
    const r = await fetch(`${base}/api/health`, {
      headers: { origin: 'https://fbtcryp.vercel.app' },
      signal: AbortSignal.timeout(15000)
    });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('access-control-allow-origin'), 'https://fbtcryp.vercel.app');
  });

  await check('a stranger origin is NOT reflected (and is not a 500)', async () => {
    const r = await fetch(`${base}/api/health`, {
      headers: { origin: 'https://evil.example' },
      signal: AbortSignal.timeout(15000)
    });
    assert.equal(r.status, 200, 'a denied origin must still get its answer; the browser withholds it');
    assert.equal(r.headers.get('access-control-allow-origin'), null, 'a stranger origin was reflected');
  });

  await check('localhost still works in a dev run', async () => {
    const r = await fetch(`${base}/api/health`, {
      headers: { origin: 'http://localhost:5173' },
      signal: AbortSignal.timeout(15000)
    });
    assert.equal(r.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  });

  await check('a browser preflight from a stranger origin is refused, from an allowed one is granted', async () => {
    const bad = await fetch(`${base}/api/brain/intent`, {
      method: 'OPTIONS',
      headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' },
      signal: AbortSignal.timeout(15000)
    });
    assert.equal(bad.headers.get('access-control-allow-origin'), null);
    const good = await fetch(`${base}/api/brain/intent`, {
      method: 'OPTIONS',
      headers: { origin: 'https://fbtcryp.vercel.app', 'access-control-request-method': 'POST' },
      signal: AbortSignal.timeout(15000)
    });
    assert.equal(good.headers.get('access-control-allow-origin'), 'https://fbtcryp.vercel.app');
  });

  await check('GETs are never budgeted on the live server', async () => {
    for (let i = 0; i < 8; i += 1) {
      const r = await fetch(`${base}/api/brain/system/brain-capabilities`, { signal: AbortSignal.timeout(20000) });
      assert.equal(r.status, 200, `GET #${i + 1} was throttled`);
    }
  });

  await check('POST /api/brain is budgeted at the configured 3/min', async () => {
    const device = `probe-${Date.now()}`;
    const codes = [];
    for (let i = 0; i < 5; i += 1) {
      const r = await fetch(`${base}/api/brain/intent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-fbt-device': device },
        body: JSON.stringify({ message: '', locale: 'en' }),
        signal: AbortSignal.timeout(20000)
      });
      codes.push(r.status);
      if (r.status === 429) {
        const body = await r.json();
        assert.equal(body.code === 'ROUTE_BUDGET_EXCEEDED' || body.code === 'BRAIN_RATE_LIMITED', true, JSON.stringify(body));
        assert.ok(r.headers.get('retry-after'));
      }
    }
    assert.ok(codes.includes(429), `never throttled: ${codes.join(',')}`);
    assert.equal(codes[0] === 429, false, 'the FIRST call was throttled — the budget is too tight');
  });

  await check('a 429 is JSON, never HTML (the chat must be able to render it)', async () => {
    const device = `probe-html-${Date.now()}`;
    let body = null;
    for (let i = 0; i < 6; i += 1) {
      const r = await fetch(`${base}/api/brain/intent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-fbt-device': device },
        body: JSON.stringify({ message: '' }),
        signal: AbortSignal.timeout(20000)
      });
      if (r.status === 429) { body = await r.json(); break; }
    }
    assert.ok(body, 'never reached a 429');
    assert.equal(typeof body.code, 'string');
  });

  await check('GET /api/edge/status reports the live policy without leaking origins', async () => {
    const r = await fetch(`${base}/api/edge/status`, { signal: AbortSignal.timeout(15000) });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.cors.mode, 'allowlist');
    assert.equal(j.budgets.enabled, true);
    assert.equal(j.budgets.groups.brain, 3, 'the env override was not applied');
    assert.equal(JSON.stringify(j).includes('fbtcryp.com'), false, 'the origin list leaked');
  });

  await check('the existing routes still answer (no regression)', async () => {
    for (const u of ['/api/version', '/api/system/health', '/api/brain/system/health', '/api/ai/status']) {
      const r = await fetch(`${base}${u}`, { signal: AbortSignal.timeout(20000) });
      assert.equal(r.status, 200, `${u} → ${r.status}`);
    }
  });

  await check('the log is clean of unhandled errors', () => {
    assert.ok(!/TypeError:|ReferenceError:|UnhandledPromiseRejection/.test(log), log.slice(-800));
  });

  try { server.kill('SIGKILL'); } catch { /* gone */ }
}

console.log(`\n${pass}/${pass + fail} passed`);
if (fail) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  · ${f.name}: ${f.message.split('\n')[0]}`);
  process.exit(1);
}
