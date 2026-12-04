/**
 * SECRET MANAGER MEASUREMENT — the reading has to be taken by someone.
 * ---------------------------------------------------------------------------
 * Why this exists. `server/intentSecretInfisical.js` was written with a
 * synchronous `health()` and an asynchronous `measure()`, and the comment above
 * `measure()` said:
 *
 *     "Called at boot and by the probe; never by the status route"
 *
 * Neither was true. Nothing called it. The consequence was exact and silent:
 * a deployment with perfectly valid Infisical credentials supplied answered
 * NOT_MEASURED forever, and phase 8 could never become operational no matter
 * how correct the credentials were. The probe for the adapter passed, because
 * it called `measure()` itself — a test that supplies the very step production
 * was missing proves the adapter, not the wiring.
 *
 * Two defects, both measured here:
 *
 *   §SM6-1  THE TRIGGER EXISTS. A real HTTP route takes the measurement, and
 *           it refuses to do so without credentials for the route.
 *   §SM6-2  THE READING IS SHARED. `createInfisicalProvider()` used to build a
 *           fresh closure per call, so a measurement taken by one caller was
 *           invisible to the status route that read another. On Vercel every
 *           cold start would report NOT_MEASURED even after a successful read.
 *   §SM6-3  A FAILED MEASUREMENT IS NOT HEALTH. Bad credentials must leave the
 *           deployment non-operational and name the reason.
 *   §SM6-4  THE VALUE NEVER LEAVES. A successful read must not put the canary's
 *           contents in any response.
 *
 * Why a child process: this probe replaces `globalThis.fetch` to stand in for
 * Infisical, and a stub installed in the shared suite poisons probes that
 * evaluate concurrently (that mistake cost 68 passing assertions here once).
 * A child process keeps the stub private. The client also talks to the server
 * over a real socket rather than `fetch`, so the stub cannot swallow the
 * request it is supposed to be measuring.
 */

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);

async function child() {
  const rows = [];
  const t = (name, ok, detail = '') => rows.push([name, Boolean(ok), detail]);
  const B = new URL('../../', import.meta.url).href;
  const http = await import('node:http');

  /* One stub for Infisical, two outcomes, selected by the token in use. */
  const realFetch = globalThis.fetch;
  let infisicalStatus = 200;
  globalThis.fetch = async (url, opts) => {
    if (String(url).includes('/api/v3/secrets/raw/')) {
      if (infisicalStatus !== 200) {
        return { ok: false, status: infisicalStatus, json: async () => ({ message: 'denied' }) };
      }
      return {
        ok: true, status: 200,
        json: async () => ({ secret: { secretValue: 'CANARY-VALUE-MUST-NOT-LEAK' } })
      };
    }
    return realFetch(url, opts);
  };

  const CRON = 'secret-manager-probe-cron-key-0123456789';
  process.env.CRON_SECRET = CRON;
  process.env.INFISICAL_TOKEN = 'tok_probe';
  process.env.INFISICAL_PROJECT_ID = 'proj_probe';
  process.env.INFISICAL_ENVIRONMENT = 'prod';
  process.env.NODE_ENV = 'production';
  process.env.VERCEL_ENV = 'production';

  const { default: app } = await import(B + 'server/app.js');
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;

  /* A raw-socket GET, so the fetch stub above cannot intercept our own calls
     to the server under test. */
  const get = (path) => new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port, path }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    }).on('error', reject);
  });

  /* ── §SM6-1 ─────────────────────────────────────────────────────────── */
  const noAuth = await get('/api/intents/v1/secret-manager/probe');
  t('§SM6-1 the probe route exists and refuses a caller without CRON_SECRET',
    noAuth.status === 401, `status ${noAuth.status}`);
  t('§SM6-1 the refusal names what is missing rather than failing opaquely',
    noAuth.body.includes('CRON_SECRET_REQUIRED'), noAuth.body.slice(0, 90));

  const authorized = await get(`/api/intents/v1/secret-manager/probe?key=${CRON}`);
  const reading = JSON.parse(authorized.body || '{}');
  t('§SM6-1 an authorized caller takes a real measurement',
    authorized.status === 200 && reading.measured === true && reading.ok === true,
    `status ${authorized.status} ok=${reading.ok}`);

  /* ── §SM6-2 ─────────────────────────────────────────────────────────── */
  const activation = await get('/api/intents/v1/activation');
  const report = JSON.parse(activation.body || '{}');
  const sm = report.phase8?.secretManager || {};
  t('§SM6-2 the status route sees the measurement another caller took',
    sm.operational === true && sm.durable === true && sm.attested === true,
    `operational=${sm.operational} status=${sm.status}`);
  t('§SM6-2 an operational secret manager is reported as operational',
    sm.status === 'operational' && sm.blocker === null, `status=${sm.status}`);

  /* The sharing property, stated directly: a provider built AFTER the
     measurement must read the same verdict. This is the exact defect. */
  const { createInfisicalProvider } = await import(B + 'server/intentSecretInfisical.js');
  const later = createInfisicalProvider({ env: process.env });
  t('§SM6-2 a provider created after the measurement is not blind to it',
    later.health().ok === true, JSON.stringify(later.health()));

  /* ── §SM6-4 ─────────────────────────────────────────────────────────── */
  const everything = authorized.body + activation.body;
  t('§SM6-4 the canary value never appears in a response',
    !everything.includes('CANARY-VALUE-MUST-NOT-LEAK'));
  t('§SM6-4 the response states the canary was READ without echoing it',
    reading.canaryRead === true && reading.note?.includes('not returned'));

  /* ── §SM6-3 ─────────────────────────────────────────────────────────── */
  /* Now break the credentials. A failed read must not inherit health from the
     success above — a cache that only remembers success is a lie with a TTL. */
  infisicalStatus = 401;
  const bad = await get(`/api/intents/v1/secret-manager/probe?key=${CRON}`);
  const badReading = JSON.parse(bad.body || '{}');
  t('§SM6-3 a rejected read reports failure, never a stale success',
    badReading.ok === false, `ok=${badReading.ok} reason=${badReading.reason}`);
  t('§SM6-3 the failure names the auth problem',
    String(badReading.reason || '').includes('AUTH'), String(badReading.reason));

  const after = await get('/api/intents/v1/activation');
  const afterSm = (JSON.parse(after.body || '{}').phase8 || {}).secretManager || {};
  t('§SM6-3 a failed measurement takes the deployment out of operational',
    afterSm.operational === false, `operational=${afterSm.operational} status=${afterSm.status}`);
  t('§SM6-3 the row tells the operator it is configured but unverified',
    afterSm.status === 'configured-not-verified', `status=${afterSm.status}`);

  server.close();

  for (const [name, ok, detail] of rows) {
    console.log(`${ok ? '✓' : '✗'} ${name}${ok || !detail ? '' : ` — ${detail}`}`);
  }
  console.log(`\n${rows.filter(([, ok]) => ok).length}/${rows.length} passed`);
  if (rows.some(([, ok]) => !ok)) process.exitCode = 1;
}

if (process.argv.includes('--child')) {
  await child();
} else {
  const env = { ...process.env, NODE_ENV: 'production', VERCEL_ENV: 'production' };
  /* Start from a clean slate: a developer shell carrying real Infisical
     variables would otherwise change what this probe measures. */
  for (const k of ['INTENT_AI_SANDBOX_EVIDENCE', 'INTENT_OS_ACTIVATION',
    'INTENT_OPERATIONAL_EVIDENCE', 'INFISICAL_CLIENT_ID', 'INFISICAL_CLIENT_SECRET',
    'INFISICAL_SITE_URL', 'INFISICAL_SECRET_PATH']) delete env[k];

  try {
    const out = execFileSync(process.execPath, [SELF, '--child'], {
      env, encoding: 'utf8', stdio: 'pipe', cwd: fileURLToPath(new URL('../../', import.meta.url))
    });
    process.stdout.write(out);
  } catch (error) {
    if (error.stdout) process.stdout.write(error.stdout);
    if (error.stderr) process.stderr.write(error.stderr);
    process.exitCode = error.status || 1;
  }
}
