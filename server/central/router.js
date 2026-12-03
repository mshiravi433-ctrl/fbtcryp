/**
 * FBT CENTRAL INTELLIGENCE OS — Central API (§36, §37).
 * ---------------------------------------------------------------------------
 * The frontend talks to ONE gateway:
 *
 *   POST /api/intent                    new user intent (chat or command)
 *   GET  /api/intent/:id                full intent record (state machine,
 *                                       plan, tool results, trace)
 *   POST /api/intent/:id/confirm        explicit confirmation (§33 EXECUTE)
 *   POST /api/intent/:id/cancel         cancel a pending intent
 *
 *   GET  /api/system/state              unified system state (§4)
 *   GET  /api/system/health             module health map
 *   GET  /api/system/capabilities       capability map (§8)
 *   GET  /api/system/events             recent event ring buffer (§15)
 *
 *   POST /api/tools/read | quote | prepare | simulate | execute | verify
 *                                       direct tool router access (§9)
 *
 *   GET  /api/transactions/:id          transaction lookup + verification
 *
 * Session scoping uses the same device header as the rest of the AI surface
 * (`x-fbt-device`), so one device = one brain session.
 */
import { Router } from 'express';
import { createHash } from 'node:crypto';
import { handleIntent, getIntent, getIntentAsync, confirmIntent, cancelIntent, listIntents, intentMemoryNotice } from './pipeline.js';
import { assembleState, ingestClientData, getSession } from './stateStore.js';
import { capabilityReport, capabilityOf, healthCacheBackend } from './capabilities.js';
import { runTool } from './toolRouter.js';
import { getModule, listModules, moduleCoverage, featureCompleteness, registryStatus, clearRegistry } from './registry.js';
import { installAdapters } from './adapters.js';
import { recentEvents, eventStats } from './eventBus.js';
import { getAction, listActions, actionSummary } from './actionEngine.js';
import { getMemory } from './contextEngine.js';
import { CENTRAL_OS_VERSION } from './constants.js';
import { blockedFeatures } from '../../src/lib/central/productionGaps.js';

export const centralRouter = Router();

const DEVICE_HEADER = 'x-fbt-device';
const DEVICE_RE = /^[A-Za-z0-9_-]{8,64}$/;
/* SAME salt as the V1 AI OS owner derivation: one device must map to one
   owner across both surfaces, otherwise the two brains see two users. */
const SALT = process.env.FINANCIAL_GOALS_SALT || process.env.CRON_SECRET || 'fbt-ai-intent-os';

/**
 * §35 — SESSION SCOPING. Three tiers, strongest first:
 *
 *   1. `tg:<id>`   Telegram initData (verified by telegramAuth) — a real user id.
 *   2. `dev:<hash>` the `x-fbt-device` header — a random per-browser id the
 *                   client stores. This is the normal path for the web app.
 *   3. `ip:<addr>`  LAST RESORT for clients with no header at all.
 *
 * Tier 3 is the dangerous one on a serverless host: `req.ip` is the
 * x-forwarded-for value, which behind a proxy / CDN / carrier NAT can be
 * SHARED by many unrelated users. Using it as the brain session key would
 * mix their memory and their pending confirmations. So a request that would
 * fall to tier 3 is anonymous (`anon`): it still gets a working read-only
 * brain, but it never inherits — or writes to — another caller's session.
 */
function ownerFor(req) {
  if (req?.tgUser?.id) return `tg:${req.tgUser.id}`;
  const device = String(req?.get?.(DEVICE_HEADER) || '').trim();
  if (DEVICE_RE.test(device)) {
    return `dev:${createHash('sha256').update(`${device}|${SALT}`).digest('hex').slice(0, 32)}`;
  }
  return 'anon';
}


const ok = (res, body) => res.json(body);
const bad = (res, status, error, extra = {}) => res.status(status).json({ ok: false, error, ...extra });

/* -------------------------------- /api/intent ------------------------------ */

centralRouter.post('/intent', async (req, res) => {
  const owner = ownerFor(req);
  const { message, requestId = null, page = null, context = null } = req.body || {};
  if (typeof message !== 'string' || !message.trim()) return bad(res, 400, 'MESSAGE_REQUIRED');
  if (message.length > 1200) return bad(res, 400, 'MESSAGE_TOO_LONG');
  if (context && typeof context === 'object') ingestClientData(owner, context);
  const out = await handleIntent({ message: message.trim(), owner, requestId, page, context });
  return ok(res, { ok: true, version: CENTRAL_OS_VERSION, owner, ...out });
});

centralRouter.get('/intent/:id', async (req, res) => {
  /* Durable read — the proposal and the poll may be different instances. */
  const owner = ownerFor(req);
  const record = await getIntentAsync(req.params.id);
  /* Same rule as before: another owner's intent is a 404, never a 403, so the
     id cannot be used as an oracle for what exists. */
  if (!record || record.owner !== owner) return bad(res, 404, 'INTENT_NOT_FOUND');
  return ok(res, {
    ok: true,
    intent: {
      intentId: record.intentId,
      requestId: record.requestId,
      userMessage: record.userMessage,
      intentType: record.intentType,
      entities: record.entities,
      context: record.context,
      requiredModules: record.requiredModules,
      requiredTools: record.requiredTools,
      plan: record.plan,
      risk: record.risk,
      confirmationRequired: record.confirmationRequired,
      executionRequired: record.executionRequired,
      verificationRequired: record.verificationRequired,
      status: record.status,
      state: record.state,
      response: record.response,
      trace: record.trace,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt
    }
  });
});

centralRouter.post('/intent/:id/confirm', async (req, res) => {
  const owner = ownerFor(req);
  const out = await confirmIntent(owner, req.params.id);
  if (out.status === 404 || out.status === 403 || out.status === 409) return bad(res, out.status, out.error);
  return ok(res, { ok: true, ...out });
});

centralRouter.post('/intent/:id/cancel', async (req, res) => {
  const owner = ownerFor(req);
  const out = await cancelIntent(owner, req.params.id);
  if (!out.ok) return bad(res, out.status, out.error);
  return ok(res, out);
});

centralRouter.get('/intents', (req, res) => {
  const owner = ownerFor(req);
  /* The anonymous bucket is shared by design (it has no session of its own),
     so it must never be listed — that would hand one anonymous caller every
     other anonymous caller's messages. */
  if (owner === 'anon') return ok(res, { ok: true, intents: [], anonymous: true, note: 'send x-fbt-device to get a private session' });
  return ok(res, { ok: true, intents: listIntents({ owner }) });
});

/* ------------------------------- /api/system ------------------------------- */

/* GET reads; POST ingests client-owned truth (wallet/portfolio/positions)
   and returns the refreshed unified state — one call keeps the brain honest. */
centralRouter.get('/system/state', async (req, res) => {
  const owner = ownerFor(req);
  const state = await assembleState(owner);
  const memory = await getMemory(owner);
  return ok(res, {
    ok: true,
    version: CENTRAL_OS_VERSION,
    state,
    memory: {
      lastIntent: memory.lastIntent,
      lastEntities: memory.lastEntities,
      lastAction: memory.lastAction,
      lastError: memory.lastError,
      pendingConfirmation: memory.pendingConfirmation
    }
  });
});

centralRouter.post('/system/state', async (req, res) => {
  const owner = ownerFor(req);
  if (req.body && typeof req.body === 'object') {
    ingestClientData(owner, req.body);
    if (req.body.page && typeof req.body.page === 'object') {
      const { setPage } = await import('./stateStore.js');
      const { normalizePageContext } = await import('./contextEngine.js');
      const page = normalizePageContext(req.body.page);
      if (page) setPage(owner, page);
    }
  }
  const state = await assembleState(owner, { force: true });
  return ok(res, { ok: true, version: CENTRAL_OS_VERSION, state });
});

centralRouter.get('/system/health', async (req, res) => {
  const owner = ownerFor(req);
  const report = await capabilityReport({ owner, clientData: getSession(owner).clientData });
  const coverage = moduleCoverage();
  return ok(res, {
    ok: true,
    version: CENTRAL_OS_VERSION,
    uptimeSec: Math.round(process.uptime()),
    moduleCoverage: coverage,
    /* Phase 1: the §40 verdict in one field — modules / byStatus / blocked /
       incomplete / missingCoreOf. A BLOCKED module is a lie about fund
       movement and must be visible, not buried in a per-module dump. */
    completeness: registryStatus(),
    /*
     * ─── SERVERLESS LIMITS, STATED RATHER THAN DISCOVERED ───────────────────
     * Vercel runs this app in lambdas: no process outlives its request, the
     * filesystem is read-only except /tmp, and memory is per-instance. Anything
     * this OS keeps in a Map is therefore per-instance unless a blob token is
     * configured. Reporting that here means an operator can see it in one GET
     * instead of finding out when a user's confirmation 404s.
     */
    runtime: {
      serverless: Boolean(process.env.VERCEL) || Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME),
      region: process.env.VERCEL_REGION || null,
      deployment: process.env.VERCEL_ENV || null,
      intents: intentMemoryNotice(),
      /*
       * What is ACTUALLY expected to be lost on a cold start, in plain terms.
       * Two of these stopped being unconditionally true when the atomic lease
       * and the shared health cache landed, so they are now listed by their
       * real backend instead of always claiming the worst case — an operator
       * reading this should not have to guess which half is stale today.
       */
      volatile: [
        ...(healthCacheBackend().shared ? [] : ['module health cache (no Upstash: per-instance)']),
        'capability error ledger (per-instance by design)',
        ...(healthCacheBackend().shared ? [] : ['cart/action dedupe window (no Upstash: per-instance)']),
        'event ring buffer'
      ],
      /* The positive statement, so absence from `volatile` is not the only
         evidence that a shared backend is in use. */
      durableAcrossInstances: healthCacheBackend().shared
        ? ['action request leases (Upstash SET NX)', 'module health cache (Upstash)']
        : []
    },
    modules: report,
    events: eventStats()
  });
});

centralRouter.get('/system/capabilities', async (req, res) => {
  const owner = ownerFor(req);
  const report = await capabilityReport({ owner, clientData: getSession(owner).clientData });
  /*
   * The capability report says what the REGISTRY can do. It does not say what
   * the PRODUCT has not built — those are different questions, and a brain
   * that answers only the first will happily describe invoice financing to a
   * user whose app cannot invoice anything. `productionGaps` is the second
   * answer, from the same table the screens render.
   */
  return ok(res, { ok: true, capabilities: report, productionGaps: blockedFeatures() });
});

centralRouter.get('/system/events', (req, res) => {
  const type = typeof req.query.type === 'string' ? req.query.type : null;
  const limit = Math.min(200, Number(req.query.limit) || 50);
  return ok(res, { ok: true, events: recentEvents({ type, limit }) });
});

centralRouter.get('/system/modules', (_req, res) => ok(res, {
  ok: true,
  modules: listModules(),
  coverage: moduleCoverage(),
  /* Saying "AVAILABLE" is a claim about the world. This states what the health
     cache behind that claim can actually see: all instances, or only this one. */
  healthCache: healthCacheBackend()
}));

/**
 * Phase 1: re-register the module adapters from scratch. This is the
 * recovery door for a long-lived instance — if a module is stuck DEGRADED by
 * an error ledger that outlived the provider outage, or a registration was
 * replaced by a bad deploy, one POST restores the shipped adapters without a
 * redeploy. It is also what the probe suite uses to assert "this boot's
 * registry is exactly what the code defines".
 */
centralRouter.post('/system/registry/resync', (_req, res) => {
  const before = registryStatus();
  clearRegistry();
  installAdapters();
  const after = registryStatus();
  return ok(res, { ok: true, before, after });
});

centralRouter.get('/system/module/:id', (req, res) => {
  const adapter = getModule(req.params.id);
  if (!adapter) return bad(res, 404, 'MODULE_NOT_REGISTERED');
  return ok(res, {
    ok: true,
    module: {
      id: adapter.id, label: adapter.label, permissionLevel: adapter.permissionLevel,
      dependsOn: adapter.dependsOn, completeness: featureCompleteness(adapter.id),
      capabilities: adapter.capabilities()
    }
  });
});

centralRouter.get('/system/actions', (req, res) => {
  const owner = ownerFor(req);
  return ok(res, { ok: true, actions: listActions({ owner }).map(actionSummary) });
});

centralRouter.get('/system/memory', async (req, res) => {
  const owner = ownerFor(req);
  const memory = await getMemory(owner);
  const { conversationContext, ...safe } = memory;
  return ok(res, { ok: true, memory: safe, turns: conversationContext?.turns?.length || 0 });
});

/* -------------------------------- /api/tools ------------------------------- */

const TOOL_OPS = ['read', 'quote', 'prepare', 'simulate', 'execute', 'verify'];
for (const op of TOOL_OPS) {
  centralRouter.post(`/tools/${op}`, async (req, res) => {
    const owner = ownerFor(req);
    const { module, input = {} } = req.body || {};
    if (!module || !getModule(module)) return bad(res, 404, 'MODULE_NOT_REGISTERED');
    const result = await runTool({
      module,
      operation: op,
      input: { ...(input || {}), owner },
      ctx: { owner, clientData: getSession(owner).clientData },
      permissionGranted: 'EXECUTE'
    });
    return res.status(result.ok ? 200 : result.status === 'SAFE_STOP' ? 451 : 422).json({ ok: result.ok, ...result });
  });
}

/* ----------------------------- /api/transactions ---------------------------- */

centralRouter.get('/transactions/:id', async (req, res) => {
  const owner = ownerFor(req);
  const id = String(req.params.id || '');
  if (id.startsWith('act_')) {
    const action = getAction(id);
    if (!action) return bad(res, 404, 'ACTION_NOT_FOUND');
    return ok(res, { ok: true, kind: 'action', transaction: actionSummary(action) });
  }
  const viaTool = await runTool({ module: 'transactions', operation: 'read', input: { id }, ctx: { owner }, permissionGranted: 'READ' });
  if (!viaTool.ok) return bad(res, 404, 'TX_NOT_FOUND');
  return ok(res, { ok: true, kind: 'cross-chain', transaction: viaTool.result.transaction });
});

export default centralRouter;
