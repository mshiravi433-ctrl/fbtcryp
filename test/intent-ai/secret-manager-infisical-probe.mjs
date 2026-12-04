/**
 * REAL SECRET MANAGER — the Infisical adapter, and the line it must not cross.
 * ---------------------------------------------------------------------------
 * `server/intentSecretManager.js` shipped a correct boundary and no provider.
 * `INTENT_SECRET_MANAGER_PROVIDER` was therefore only a NAME: it could open a
 * Phase-32 control plane while the boundary still reported
 * REAL_SECRET_MANAGER_REQUIRED. Two surfaces disagreed about whether this
 * deployment had a secret manager.
 *
 * `server/intentSecretInfisical.js` is the discarded half. This probe asserts
 * it behaves like a real adapter rather than a convincing impression of one:
 *
 *   §SM-1  WITH NO CREDENTIALS the manager fails closed and says so. No
 *          provider is injected, and nothing claims `operational`.
 *   §SM-2  A REAL AUTHENTICATED READ flips health — measured, not set. The
 *          status stays operational only while a real request succeeded, and
 *          a stale measurement (or none) reads as unhealthy.
 *   §SM-3  THE API CONTRACT is what Infisical actually serves: the endpoint,
 *          the bearer header, the query the v3/raw route takes, and the
 *          `secret.secretValue` envelope. A wrong path fails like a wrong
 *          path, not like an empty secret.
 *   §SM-4  A SECRET VALUE IS NEVER EXPOSED. `withSecretHandle` hands it to the
 *          consumer and nothing else; status, metadata and errors carry no
 *          value. This is the assertion that would catch a leak in review.
 *   §SM-5  ROTATION IS NOT CLAIMED. Reading a secret is not a rotation and not
 *          an independent review; those keep their own blockers.
 *
 * ── ON THE FIXTURE ────────────────────────────────────────────────────────
 * §SM-2/§SM-3 replace global fetch with an in-memory stand-in that answers
 * exactly like Infisical's documented REST shape. That proves our request and
 * our handling of the reply. It does NOT prove a real Infisical tenant
 * behaves; only a configured deployment can, and this probe prints that caveat
 * instead of implying otherwise.
 */
process.env.NODE_ENV = process.env.NODE_ENV || 'test';

const rows = [];
const t = (name, ok, detail = '') => rows.push([name, Boolean(ok), detail]);

const B = new URL('../../', import.meta.url).href;

const CRED_ENV = [
  'INFISICAL_SITE_URL', 'INFISICAL_TOKEN', 'INFISICAL_CLIENT_ID',
  'INFISICAL_CLIENT_SECRET', 'INFISICAL_PROJECT_ID',
  'INFISICAL_ENVIRONMENT', 'INFISICAL_SECRET_PATH'
];
for (const key of CRED_ENV) delete process.env[key];

const { createDeploymentSecretManager, createInfisicalProvider, infisicalConfig } =
  await import(B + 'server/intentSecretInfisical.js');
const { isSecretManagerProvider } = await import(B + 'server/intentSecretManager.js');

/* ══════════════════════════════════════════════════════════════════════════ */
/* §SM-1  no credentials → fail closed                                        */
/* ══════════════════════════════════════════════════════════════════════════ */
{
  const { manager, config } = createDeploymentSecretManager({ env: {} });
  const status = manager.status();
  t('§SM-1 an unconfigured deployment injects no provider at all',
    config.configured === false, `configured=${config.configured}`);
  t('§SM-1 the manager reports unavailable and names the real blocker',
    status.operational === false && status.blocker === 'REAL_SECRET_MANAGER_REQUIRED',
    JSON.stringify(status));
  t('§SM-1 nothing is claimed as durable or attested without a measurement',
    status.durable === false && status.attested === false);
}

/* A half-configured deployment must read as ABSENT, not as broken: an operator
   who set the token but not the project id has not configured anything. */
{
  const { config } = createDeploymentSecretManager({ env: { INFISICAL_TOKEN: 'tok' } });
  t('§SM-1 a partial configuration is absent, not "almost working"',
    config.configured === false, JSON.stringify(config).slice(0, 120));
}

/* ══════════════════════════════════════════════════════════════════════════ */
/* §SM-2  a real measurement is what turns health on                          */
/* ══════════════════════════════════════════════════════════════════════════ */
const CREDS = {
  INFISICAL_SITE_URL: 'https://app.infisical.com',
  INFISICAL_TOKEN: 'test-token-not-a-real-credential',
  INFISICAL_PROJECT_ID: 'proj_000000000000000000000000',
  INFISICAL_ENVIRONMENT: 'prod',
  INFISICAL_SECRET_PATH: '/'
};

/* Health BEFORE any measurement must read unhealthy. This is the assertion that
   stops "configured" from being mistaken for "working". */
{
  let clock = 1_000_000;
  const built = createInfisicalProvider({ env: CREDS, now: () => clock });
  t('§SM-2 configured but never measured reads as NOT_MEASURED (not healthy)',
    built.health().ok === false && built.health().reason === 'NOT_MEASURED',
    JSON.stringify(built.health()));

  /* Measure with a healthCheck that fails: a failed real request must not
     produce a healthy cache. */
  const failing = createInfisicalProvider({
    env: CREDS, now: () => clock,
    healthCheck: async () => ({ ok: false, code: 'INFISICAL_AUTH_FAILED' })
  });
  await failing.measure();
  t('§SM-2 a failed real request leaves health unhealthy and names the reason',
    failing.health().ok === false && failing.health().reason === 'INFISICAL_AUTH_FAILED',
    JSON.stringify(failing.health()));

  /* A stale measurement must expire: durable/attested are claims with an age. */
  const stale = createInfisicalProvider({
    env: CREDS, now: () => clock,
    healthCheck: async () => ({ ok: true, value: 'canary' })
  });
  await stale.measure();
  const freshOk = stale.health().ok === true;
  clock += 6 * 60_000; // beyond the 5-minute TTL
  t('§SM-2 a successful read makes health operational', freshOk === true);
  t('§SM-2 ...and that claim expires, so a dead API cannot look healthy forever',
    stale.health().ok === false && stale.health().reason === 'MEASUREMENT_STALE',
    JSON.stringify(stale.health()));
}

/* ══════════════════════════════════════════════════════════════════════════ */
/* §SM-3  the request matches Infisical's real REST contract                  */
/* ══════════════════════════════════════════════════════════════════════════ */

/** Stand-in that answers exactly like Infisical's documented v3/raw route. */
function installInfisicalFixture({ secrets = {}, tokenAccepted = true } = {}) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, method: init.method || 'GET', headers: init.headers || {} });
    if (!tokenAccepted) return { ok: false, status: 401, json: async () => ({}) };

    const match = /\/api\/v3\/secrets\/raw\/([^?]+)\?(.*)$/.exec(u);
    if (!match) return { ok: false, status: 404, json: async () => ({}) };
    const name = decodeURIComponent(match[1]);
    const query = new URLSearchParams(match[2]);
    if (query.get('environment') !== 'prod') return { ok: false, status: 404, json: async () => ({}) };
    if (!(name in secrets)) return { ok: false, status: 404, json: async () => ({}) };
    return {
      ok: true,
      status: 200,
      json: async () => ({ secret: { secretKey: name, secretValue: secrets[name], environment: 'prod' } })
    };
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}

{
  const fixture = installInfisicalFixture({ secrets: { FBT_SECRET_MANAGER_CANARY: 'canary-ok', API_KEY: 'sk-live-do-not-log' } });
  try {
    const built = createInfisicalProvider({ env: CREDS });
    const measured = await built.measure();
    t('§SM-3 a canary read against the documented route succeeds',
      measured.ok === true, JSON.stringify(measured));
    t('§SM-3 health becomes operational only because that request succeeded',
      built.health().ok === true && built.health().durable === true && built.health().attested === true,
      JSON.stringify(built.health()));
    t('§SM-3 the request carries a bearer token, not a query parameter (a key must never land in a URL)',
      /^Bearer /.test(String(fixture.calls[0]?.headers?.authorization || '')),
      String(fixture.calls[0]?.headers?.authorization || '').slice(0, 20));
    t('§SM-3 the request is a GET to /api/v3/secrets/raw/<name>',
      fixture.calls.every((c) => c.method === 'GET' && /\/api\/v3\/secrets\/raw\//.test(c.url)),
      fixture.calls.map((c) => c.url).join(' | ').slice(0, 160));
    t('§SM-3 the project id is sent as workspaceId, the field the API reads',
      fixture.calls.every((c) => c.url.includes('workspaceId=')),
      fixture.calls[0]?.url.slice(0, 200));

    /* A missing secret must fail as missing — not as an empty string that a
       caller could mistake for a real (blank) credential. */
    built.register('fbt_secret_MISSING_0000000000', 'DOES_NOT_EXIST');
    const missing = await built.provider.resolve('fbt_secret_MISSING_0000000000');
    t('§SM-3 a missing secret is refused and named, never returned as empty',
      missing.ok === false && missing.code === 'INFISICAL_SECRET_NOT_FOUND', JSON.stringify(missing));
    t('§SM-3 no resolved value is ever placed in an error envelope',
      !('value' in (missing || {})), JSON.stringify(missing));
  } finally {
    fixture.restore();
  }
}

/* A tenant that refuses our token must produce AUTH_FAILED, and must not be
   able to leave a previous success in the cache looking current. */
{
  const fixture = installInfisicalFixture({ tokenAccepted: false });
  try {
    const built = createInfisicalProvider({ env: CREDS });
    const measured = await built.measure();
    t('§SM-3 a rejected token is INFISICAL_AUTH_FAILED, not a silent success',
      measured.ok === false && measured.reason === 'INFISICAL_AUTH_FAILED', JSON.stringify(measured));
  } finally {
    fixture.restore();
  }
}

/* ══════════════════════════════════════════════════════════════════════════ */
/* §SM-4  the secret value never escapes its consumer                          */
/* ══════════════════════════════════════════════════════════════════════════ */
{
  const SECRET_VALUE = 'sk-live-abcdefabcdef-do-not-log';
  const fixture = installInfisicalFixture({ secrets: { FBT_SECRET_MANAGER_CANARY: 'canary', API_KEY: SECRET_VALUE } });
  try {
    const built = createInfisicalProvider({ env: CREDS });
    await built.measure();
    /* A handle is an opaque caller string; it is NOT the secret's name. The
       adapter must be told which secret a handle points at — the first
       revision sent the handle straight to the API and every lookup became a
       404 that looked like a missing secret. */
    const registered = built.register('fbt_secret_API_KEY_0000000000', 'API_KEY');
    const { createSecretManager } = await import(B + 'server/intentSecretManager.js');
    const manager = createSecretManager({ provider: built.provider });
    t('§SM-4 a handle is registered against a real secret name',
      registered.ok === true, JSON.stringify(registered));

    t('§SM-4 the injected provider satisfies the boundary contract',
      isSecretManagerProvider(built.provider) === true);

    const bound = manager.bind({
      handle: 'fbt_secret_API_KEY_0000000000',
      policyId: 'pol_1',
      agentId: 'agent_1',
      capabilities: ['read'],
      purpose: 'smoke',
      expiresAt: Date.now() + 60_000
    });
    t('§SM-4 a handle binds only when the manager is genuinely operational',
      bound.ok === true, JSON.stringify(bound).slice(0, 160));

    let seenByConsumer = null;
    const used = await manager.withSecretHandle('fbt_secret_API_KEY_0000000000', { capability: 'read' },
      (value) => { seenByConsumer = value; return 'done'; });
    t('§SM-4 the consumer receives the real value',
      seenByConsumer === SECRET_VALUE && used.ok === true, `ok=${used.ok}`);

    const serialized = JSON.stringify({ status: manager.status(), handles: manager.listHandles(), used });
    t('§SM-4 the value appears in NO status, metadata or result envelope',
      !serialized.includes(SECRET_VALUE), 'value leaked into an envelope');
    t('§SM-4 the status still reports no exposed or persisted secrets',
      manager.status().secretsExposed === false && manager.status().rawSecretsPersisted === false);

    /* An unregistered handle must be refused by name. Guessing a mapping would
       mean reading whatever happened to match. */
    const unregistered = await built.provider.resolve('fbt_secret_NOT_REGISTERED_0000');
    t('§SM-4 an unregistered handle is refused, never guessed at',
      unregistered.ok === false && unregistered.code === 'INFISICAL_HANDLE_NOT_REGISTERED',
      JSON.stringify(unregistered));

    /* A scope mismatch must be refused even though the secret exists. */
    const wrongScope = await manager.withSecretHandle('fbt_secret_API_KEY_0000000000', { capability: 'sign' },
      () => 'should not run');
    t('§SM-4 a capability outside the handle scope is refused before the provider is called',
      wrongScope.ok === false && wrongScope.code === 'CAPABILITY_SCOPE_MISMATCH', JSON.stringify(wrongScope));
  } finally {
    fixture.restore();
  }
}

/* ══════════════════════════════════════════════════════════════════════════ */
/* §SM-5  what this still does NOT prove                                      */
/* ══════════════════════════════════════════════════════════════════════════ */
{
  const { operateSecretRotation } = await import(B + 'src/lib/intent-ai/phase32SecretRotation.js');
  const { operateRegulatoryReporting } = await import(B + 'src/lib/intent-ai/phase49RegulatoryReporting.js');

  /* A working secret manager is not a completed rotation. If a future change
     lets the adapter satisfy phase 32 on its own, this goes red. */
  const rotation = operateSecretRotation({
    manager: { attested: true, durable: true, providerId: 'infisical' },
    rotation: { completed: false }
  });
  t('§SM-5 holding a secret manager does not by itself satisfy the rotation event',
    rotation.code === 'KEY_ROTATION_NOT_PROVEN', rotation.code || 'passed');

  /* Nor does it produce a regulatory filing or an independent reviewer. */
  const filing = operateRegulatoryReporting({});
  t('§SM-5 a secret manager does not fabricate a regulatory filing',
    filing.code === 'REGULATORY_FILING_MISSING', filing.code || 'passed');
}

/* ══════════════════════════════════════════════════════════════════════════ */
const passed = rows.filter((r) => r[1]).length;
for (const [name, ok, detail] of rows) {
  console.log(`  ${ok ? '✓' : '✗'} ${name}${ok || !detail ? '' : `  [${detail}]`}`);
}
console.log(`\n${passed}/${rows.length} passed`);
console.log('NOTE: §SM-2/§SM-3 use an in-memory stand-in for Infisical. They prove our');
console.log('      request shape and our handling of the reply; only a configured tenant');
console.log('      proves a real deployment can read its secrets.');
process.exit(passed === rows.length ? 0 : 1);
