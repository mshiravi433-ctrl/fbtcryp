#!/usr/bin/env node
/**
 * PHASE 1 — UNIFIED CORE, COMPLETION PROBE (2026-12-02)
 * ---------------------------------------------------------------------------
 * Phase 1's promise is "all modules from one shared infrastructure". The
 * existing test/central-os-probe.mjs already proves the pipeline, the 30-module
 * registry, the confirmation gate, SAFE_STOP and the event bus (60/60).
 *
 * This probe covers what that one could NOT see — the gaps found while
 * exercising the running server:
 *
 *   P1-A  §40 completeness is honest AND achievable: every registered module
 *         is COMPLETE, and a module that lies about fund movement is BLOCKED.
 *   P1-B  §18 slot filling: "سواپ کن" asks for exactly the missing parameters
 *         instead of opening a confirmation gate on an empty order; the next
 *         messages fill the slots and the order resumes.
 *   P1-C  §7 defaults are ASSUMED, never invented silently — and they are
 *         reported to the user.
 *   P1-D  §35 owner isolation: another session cannot read, confirm or cancel
 *         an intent it does not own (404, not 403 — no id oracle), and the
 *         anonymous bucket never lists.
 *   P1-E  §33 the lending HAND-OFF adapter reaches the real BFF builder and
 *         the refusal, when one happens, is the upstream's code — never a
 *         fabricated success.
 *
 * Runs the REAL server/app.js. No mocks of our own code. Network-dependent
 * assertions accept both worlds (provider reachable or not) and only ever
 * assert the HONEST behaviour.
 */
process.env.RATE_LIMIT = process.env.RATE_LIMIT || '100000';
process.env.NODE_ENV = process.env.NODE_ENV || 'test';
delete process.env.BLOB_READ_WRITE_TOKEN;

import http from 'node:http';

const rows = [];
const t = (name, ok, detail = '') => rows.push([name, Boolean(ok), detail]);

/* ════════════════════════════════════════════════════════════════════════ */
/* 1. pure units (no server)                                               */
/* ════════════════════════════════════════════════════════════════════════ */

const constants = await import('../server/central/constants.js');
const registry = await import('../server/central/registry.js');
const central = await import('../server/central/index.js');
const pipeline = await import('../server/central/pipeline.js');
central.installCentralOS();

/* ── P1-A: completeness ─────────────────────────────────────────────────── */
const status = registry.registryStatus();
t('P1-A every registered module is COMPLETE (§40 achievable, not permanent red)', status.byStatus.COMPLETE === status.modules && status.modules >= 30, JSON.stringify(status.byStatus));
t('P1-A no module is BLOCKED (no imaginary fund movement)', status.blocked.length === 0, status.blocked.join(','));
t('P1-A CORE_REQUIREMENTS excludes per-module-only capabilities', (() => {
  const core = constants.CORE_REQUIREMENTS;
  return core.includes('read') && core.includes('health') && core.includes('state')
    && !core.includes('execute') && !core.includes('quote');
})());

/* A module that claims SERVER_SIGN is a lie the registry must refuse. */
registry.registerModule({ id: 'probe-server-sign', permissionLevel: 'EXECUTE', executionModel: 'SERVER_SIGN', operations: { read: async () => ({ ok: true }) } });
const blocked = registry.featureCompleteness('probe-server-sign');
t('P1-A SERVER_SIGN is BLOCKED (the server never holds a key)', blocked.status === 'BLOCKED' && blocked.execution.reason === 'SERVER_SIGN_IS_NEVER_ALLOWED');

/* A module that provides operations but declares nothing still needs the core. */
registry.registerModule({ id: 'probe-no-core', permissionLevel: 'READ', declares: [], operations: { read: async () => ({ ok: true }) } });
const noCore = registry.featureCompleteness('probe-no-core');
t('P1-A a module with no declarations is INCOMPLETE with the missing core listed',
  noCore.status === 'INCOMPLETE' && noCore.missingCore.includes('health') && noCore.missingCore.includes('read'));

/* A HAND_OFF execute module is honest even though execute() refuses. */
registry.registerModule({ id: 'probe-handoff', permissionLevel: 'EXECUTE', executionModel: 'HAND_OFF', operations: { read: async () => ({ ok: true }), prepare: async () => ({ ok: true }), verify: async () => ({ ok: true }), execute: async () => ({ ok: false, status: 'POLICY', error: 'UNSIGNED_EXECUTION_ATTEMPT' }) } });
const handoff = registry.featureCompleteness('probe-handoff');
t('P1-A EXECUTE + HAND_OFF + verify is COMPLETE (wallet is the signer)',
  handoff.status === 'COMPLETE' && handoff.execution.reason === 'WALLET_SIGNS' && handoff.execution.verified === true);

/* ── P1-B/C: slot filling + defaults (pure) ─────────────────────────────── */
const bare = pipeline.fillExecutionSlots({ intentType: 'SWAP', entities: {} });
t('P1-B a bare swap reports every missing slot', bare.missing.join(',') === 'asset,targetAsset,amountUsd', bare.missing.join(','));
const partial = pipeline.fillExecutionSlots({ intentType: 'SWAP', entities: { asset: 'USDC', targetAsset: 'ETH', amountUsd: 50 } });
t('P1-B a fully specified swap has no missing slots', partial.missing.length === 0);
const fromPage = pipeline.fillExecutionSlots({ intentType: 'SWAP', entities: { amountUsd: 5, targetAsset: 'ETH' }, page: { selectedAsset: 'BTC' } });
t('P1-B §7 page awareness fills the source asset', fromPage.params.asset === 'BTC');
const q = pipeline.slotQuestion('SWAP', ['asset', 'amountUsd']);
t('P1-B the question names the exact slots and says nothing was built',
  q.mode === 'QUESTION' && q.missing.length === 2 && q.message.includes('دارایی مبدأ') && q.message.includes('هیچ تراکنشی ساخته نشد'));

const d1 = pipeline.resolveExecutionDefaults({ intentType: 'SWAP', params: { asset: 'USDC', targetAsset: 'ETH', amountUsd: 5 } });
/* A same-chain swap: the destination equals the (defaulted) source, so the
   only thing actually assumed about the user is the SOURCE network. The
   derived toChain is a consequence, not a second assumption — asserting it
   were would make the disclosure text claim more than it did. */
t('P1-C a same-chain swap defaults fromChain=toChain and reports the network assumption',
  d1.params.fromChain === 56 && d1.params.toChain === 56 && d1.assumed.join(',') === 'network', JSON.stringify(d1.assumed));
const d2 = pipeline.resolveExecutionDefaults({ intentType: 'SWAP', params: { network: 42161, toChain: 42161, asset: 'USDC', targetAsset: 'ETH', amountUsd: 5 } });
t('P1-C an explicit network is not overridden and nothing is assumed', d2.params.network === 42161 && d2.assumed.length === 0);
const d3 = pipeline.resolveExecutionDefaults({ intentType: 'BRIDGE', params: { asset: 'USDC', amountUsd: 5, toChain: 10 } });
t('P1-C a bridge keeps the destination it was given', d3.params.toChain === 10 && d3.assumed.join(',') === 'network');

/* The two deliberately-broken modules above exist only to prove the audit
   can FAIL. Remove them before booting the server so the HTTP assertions
   observe the real registry. */
registry.clearRegistry();
central.installCentralOS();
const adapters = await import('../server/central/adapters.js');
adapters.installAdapters();
t('P1-A a clean re-registration restores exactly the shipped modules',
  registry.registryStatus().byStatus.COMPLETE === registry.registryStatus().modules
  && registry.registryStatus().modules === 32, JSON.stringify(registry.registryStatus().byStatus));

/* ════════════════════════════════════════════════════════════════════════ */
/* 2. live HTTP                                                            */
/* ════════════════════════════════════════════════════════════════════════ */

const app = (await import('../server/app.js')).default;
const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const call = async (path, { method = 'GET', body = null, device = 'phase1-probe-device-a' } = {}) => {
  const headers = { 'content-type': 'application/json' };
  if (device) headers['x-fbt-device'] = device;
  const res = await fetch(base + path, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await res.text();
  let json = {};
  try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text.slice(0, 200) }; }
  return { status: res.status, body: json };
};

/* ── P1-A over HTTP ─────────────────────────────────────────────────────── */
const health = await call('/api/system/health');
t('P1-A /api/system/health exposes the completeness verdict', health.status === 200 && health.body.completeness?.modules >= 30);
t('P1-A health reports zero blocked modules', health.body.completeness?.blocked?.length === 0, JSON.stringify(health.body.completeness?.blocked));
const modules = await call('/api/system/modules');
t('P1-A every module listing carries a completeness status',
  modules.status === 200 && modules.body.modules.every((m) => constants.COMPLETENESS_STATUSES.includes(m.completeness.status)));
t('P1-A no module listing is INCOMPLETE in a clean boot',
  modules.body.modules.filter((m) => m.completeness.status !== 'COMPLETE').length === 0);

/* ── P1-B over HTTP: the three-turn conversation ────────────────────────── */
const DEV = 'phase1-slot-device-001';
const s1 = await call('/api/intent', { method: 'POST', body: { message: 'سواپ کن' }, device: DEV });
t('P1-B "سواپ کن" asks for the missing parameters (no empty confirmation gate)',
  s1.status === 200 && s1.body.status === 'AWAITING_INPUT' && s1.body.response?.mode === 'QUESTION');
t('P1-B the question lists exactly asset/target/amount',
  (s1.body.response?.missing || []).join(',') === 'asset,targetAsset,amountUsd');
const s2 = await call('/api/intent', { method: 'POST', body: { message: 'USDC به ETH' }, device: DEV });
t('P1-B the next message fills two slots and only the amount is still missing',
  s2.body.status === 'AWAITING_INPUT' && (s2.body.response?.missing || []).join(',') === 'amountUsd',
  JSON.stringify(s2.body.response?.missing));
const s3 = await call('/api/intent', { method: 'POST', body: { message: '۵۰ دلار' }, device: DEV });
t('P1-B the third message completes the order into the confirmation gate',
  s3.body.status === 'AWAITING_CONFIRMATION' && s3.body.response?.action?.params?.amountUsd === 50,
  `status=${s3.body.status} params=${JSON.stringify(s3.body.response?.action?.params)}`);
t('P1-B the resumed order kept the asset and target from earlier turns',
  s3.body.response?.action?.params?.asset === 'USDC' && s3.body.response?.action?.params?.targetAsset === 'ETH');
t('P1-C the confirmation text discloses the assumed network',
  String(s3.body.response?.message || '').includes('در نظر گرفته شد'), String(s3.body.response?.message || '').slice(0, 120));
t('P1-C the assumed defaults are machine-readable on the action',
  (s3.body.response?.action?.params?.assumed || []).includes('network'));

/* A brand-new unrelated message must NOT inherit the finished order. */
const s4 = await call('/api/intent', { method: 'POST', body: { message: 'قیمت بازار چطوره؟' }, device: DEV });
const s4type = (await call(`/api/intent/${s4.body.intentId}`, { device: DEV })).body.intent?.intentType;
t('P1-B a completed order clears its pending slots (no stale inheritance)', s4type === 'MARKET_OVERVIEW', s4type);

/* cancel must also clear the slots */
const c1 = await call('/api/intent', { method: 'POST', body: { message: 'سواپ کن' }, device: 'phase1-slot-device-002' });
const c2 = await call(`/api/intent/${c1.body.intentId}/cancel`, { method: 'POST', body: {}, device: 'phase1-slot-device-002' });
const c3 = await call('/api/intent', { method: 'POST', body: { message: 'قیمت بازار چطوره؟' }, device: 'phase1-slot-device-002' });
const c3type = (await call(`/api/intent/${c3.body.intentId}`, { device: 'phase1-slot-device-002' })).body.intent?.intentType;
t('P1-B cancel clears pending slots too', c2.body.status === 'CANCELLED' && c3type === 'MARKET_OVERVIEW', c3type);

/* ── P1-D: owner isolation ──────────────────────────────────────────────── */
const ownerA = 'phase1-owner-A-device';
const ownerB = 'phase1-owner-B-device';
const aIntent = await call('/api/intent', { method: 'POST', body: { message: 'پرتفوی من را بررسی کن' }, device: ownerA });
const crossRead = await call(`/api/intent/${aIntent.body.intentId}`, { device: ownerB });
t('P1-D another session cannot read an intent it does not own (404, no oracle)', crossRead.status === 404, `got ${crossRead.status}`);
const crossConfirm = await call(`/api/intent/${aIntent.body.intentId}/confirm`, { method: 'POST', body: {}, device: ownerB });
t('P1-D another session cannot confirm it', crossConfirm.status === 403 || crossConfirm.status === 404, `got ${crossConfirm.status}`);
const ownRead = await call(`/api/intent/${aIntent.body.intentId}`, { device: ownerA });
t('P1-D the owner can still read their own intent', ownRead.status === 200 && ownRead.body.intent?.intentId === aIntent.body.intentId);
const anonList = await call('/api/intents', { device: '' });
t('P1-D the anonymous bucket never lists other callers', anonList.status === 200 && Array.isArray(anonList.body.intents) && anonList.body.intents.length === 0);
const anonState = await call('/api/system/state', { device: '' });
t('P1-D an anonymous caller still gets a working (read-only) brain', anonState.status === 200 && anonState.body.ok === true);

/* ── P1-E: lending hand-off reaches the real builder ────────────────────── */
const WALLET = '0x1111111111111111111111111111111111111111';
const lendCtx = { wallet: { evmAddresses: [WALLET] }, portfolio: { totalValueUsd: 100, holdings: [] } };
const toolRes = await call('/api/tools/prepare', {
  method: 'POST',
  device: 'phase1-lending-device',
  body: { module: 'lending', input: { action: 'supply', asset: 'USDC', amountUsd: 5, wallet: WALLET, network: 42161 } }
});
const lendBody = toolRes.body;
const isRealHandOff = lendBody.ok === true && Array.isArray(lendBody.result?.unsignedTx) && lendBody.result.unsignedTx.length > 0;
const isHonestRefusal = lendBody.ok === false && ['PROVIDER_ERROR', 'READ_ONLY_MODE', 'MODULE_UNAVAILABLE', 'CAPABILITY_UNAVAILABLE', 'PERMISSION_DENIED'].includes(lendBody.status)
  && lendBody.error !== 'OPERATION_NOT_SUPPORTED';
t('P1-E lending.prepare is wired to the real BFF (real tx, or the provider\'s own refusal — never "unsupported")',
  isRealHandOff || isHonestRefusal, `status=${lendBody.status} error=${lendBody.error}`);
t('P1-E a built lending tx is unsigned by construction (server never signs)',
  !isRealHandOff || lendBody.result.unsignedTx.every((tx) => tx.signed === false && tx.broadcast === false));
t('P1-E the signer is the user wallet', !isRealHandOff || lendBody.result.signer === 'user-wallet');
const noWallet = await call('/api/tools/prepare', {
  method: 'POST',
  device: 'phase1-lending-device-2',
  body: { module: 'lending', input: { action: 'supply', asset: 'USDC', amountUsd: 5 } }
});
t('P1-E lending.prepare refuses without a wallet (no wallet, no transaction)',
  noWallet.body.ok === false && noWallet.body.error === 'WALLET_REQUIRED', noWallet.body.error || noWallet.body.status);
const badAction = await call('/api/tools/prepare', {
  method: 'POST',
  device: 'phase1-lending-device-3',
  body: { module: 'lending', input: { action: 'drain', asset: 'USDC', amountUsd: 5, wallet: WALLET } }
});
t('P1-E an unknown lending action is refused by policy', badAction.body.ok === false && badAction.body.error === 'BAD_ACTION');

/* ── P1-E: every EXECUTE module still refuses to sign on the server ─────── */
for (const mod of ['swap', 'bridge', 'futures', 'protection', 'lending', 'borrowing', 'dydx', 'goals']) {
  const r = await call('/api/tools/execute', { method: 'POST', device: 'phase1-sign-device', body: { module: mod, input: {} } });
  const refusal = r.body.ok === false && ['UNSIGNED_EXECUTION_ATTEMPT', 'OPERATION_NOT_SUPPORTED', 'WALLET_SIGNS_DYDX', 'PERMISSION_DENIED', 'SAFE_STOP'].includes(r.body.error);
  t(`P1-E ${mod}.execute never moves funds server-side`, refusal, `error=${r.body.error}`);
}

/* ── P1-A: the event bus recorded the tool calls (§15) ──────────────────── */
const events = await call('/api/system/events?limit=50');
t('P1-A §15 tool calls are observable on the event bus',
  events.status === 200 && (events.body.events || []).some((e) => e.type === 'TOOL_EXECUTED' || e.type === 'TOOL_FAILED'));

server.close();

/* ── report ─────────────────────────────────────────────────────────────── */
let failed = 0;
console.log('\n── FBT PHASE 1 — unified core completion probe ──');
for (const [name, ok, detail] of rows) {
  if (!ok) failed += 1;
  console.log(`  ${ok ? '✓' : '✗'} ${name}${!ok && detail ? `\n      → ${detail}` : ''}`);
}
console.log(`\n${rows.length - failed}/${rows.length} passed`);
/* NOT `process.exit()`. `test/run.mjs` imports this file, and exiting here
   ends the WHOLE suite at import time: every probe imported below it — the
   phase 2/3 probes, the serverless contract, the operator-env wiring probe and
   the Infisical secret-manager probe — never ran, while `node test/run.mjs`
   still exited 0. Found on 2026-12-02 when a probe added at line 135 printed
   nothing and the assertion count never moved. `exitCode` reports the same
   verdict to the process that ultimately exits. */
if (failed) process.exitCode = 1;
