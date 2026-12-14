/**
 * FBT AI ORCHESTRATOR — API surface (Upgrade 14)
 * ---------------------------------------------------------------------------
 * Mounted at /api/v1/ai (same family and the same rate budget as the rest of
 * the AI surface). Nothing here removes or renames an existing route; these are
 * new, additive endpoints:
 *
 *   GET  /orchestrator/graph        the reasoning graph + catalogue + laws
 *   GET  /orchestrator/health       providers, tools, RAG and ledger state
 *   POST /orchestrator/plan         what THIS question needs (no model calls)
 *   POST /orchestrator/run          run the graph: tools → N models → judge
 *   POST /orchestrator/judge        judge a panel you already have (pure)
 *   GET  /orchestrator/decisions    recent decisions for this owner
 *   GET  /orchestrator/learning     priors: which tools/providers actually work
 *   POST /memory/recall             hybrid retrieval with citations
 *   POST /memory/remember           store one turn in owner-scoped memory
 *   POST /memory/index              index the verified corpus (idempotent)
 *   GET  /memory/stats              collections + counters
 *
 * Owner derivation is IDENTICAL to the V1 AI OS and the central brain
 * (`x-fbt-device` → salted sha256 → `dev:…`), so one device is one user across
 * every brain. `test/intent-ai/orchestrator-wiring-probe.mjs` asserts the three
 * derivations still agree at the source level.
 */

import { Router } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import {
  createOrchestrator,
  getReasoningGraph,
  setReasoningGraphForTests,
  getOrchestratorRag,
  getOrchestratorLedger,
  orchestratorEnabled,
  ORCHESTRATOR_SCHEMA,
  ORCHESTRATOR_VERSION,
  listTools
} from './aiOrchestrator.js';
import { clipDeep, containsSensitiveKeyOrPhrase } from '../src/lib/intent-ai/orchestrator/redact.js';
import {
  getCentralBrain,
  getSmartMemory,
  getPerformanceLearning,
  getAdaptiveCouncil,
  testLiveQdrantConnection
} from './centralBrainRuntime.js';

export const ORCHESTRATOR_ROUTES_SCHEMA = 'fbt.ai-orchestrator.routes.v1';

const DEVICE_HEADER = 'x-fbt-device';
const DEVICE_RE = /^[A-Za-z0-9_-]{8,64}$/;
/* Same salt chain as server/aiIntentOS.js and server/central/router.js. */
const SALT = process.env.FINANCIAL_GOALS_SALT || process.env.CRON_SECRET || 'fbt-ai-intent-os';
const MAX_MESSAGE = 1200;

const ownerFor = (req) => {
  if (req?.tgUser?.id) return `tg:${req.tgUser.id}`;
  const device = String(req?.get?.(DEVICE_HEADER) || '').trim();
  if (DEVICE_RE.test(device)) return `dev:${createHash('sha256').update(`${device}|${SALT}`).digest('hex').slice(0, 32)}`;
  return `ip:${String(req?.ip || 'anon').slice(0, 64)}`;
};

/** Only wallet/portfolio-shaped client data is accepted, and only bounded. */
export function sanitizeClientData(input = {}) {
  if (!input || typeof input !== 'object') return null;
  const out = {};
  if (input.wallet && typeof input.wallet === 'object') {
    out.wallet = clipDeep({
      attached: input.wallet.attached === true,
      chains: Array.isArray(input.wallet.chains) ? input.wallet.chains.slice(0, 12) : [],
      evmAddresses: Array.isArray(input.wallet.evmAddresses) ? input.wallet.evmAddresses.slice(0, 4) : [],
      solanaAddresses: Array.isArray(input.wallet.solanaAddresses) ? input.wallet.solanaAddresses.slice(0, 4) : []
    }, 120);
  }
  if (input.portfolio && typeof input.portfolio === 'object') {
    out.portfolio = clipDeep({
      totalValueUsd: Number(input.portfolio.totalValueUsd) || 0,
      partial: input.portfolio.partial === true,
      holdings: Array.isArray(input.portfolio.holdings) ? input.portfolio.holdings.slice(0, 40) : []
    }, 160);
  }
  return Object.keys(out).length ? out : null;
}

/** A single shared orchestrator; tests inject deps via `createOrchestrator`. */
export function getOrchestrator() { return getReasoningGraph(); }
export function _setOrchestrator(o) { setReasoningGraphForTests(o); }

export function createOrchestratorRouter({ orchestrator = null, rag = null, ledger = null, log = () => {} } = {}) {
  const router = Router();
  const O = () => orchestrator || getOrchestrator();
  const R = () => rag || getOrchestratorRag();
  const L = () => ledger || getOrchestratorLedger();

  const wrap = (handler) => async (req, res) => {
    try {
      const out = await handler(req, res);
      if (!res.headersSent && out !== undefined) res.json(out);
    } catch (error) {
      log('orchestrator-route-error', String(error?.message || error).slice(0, 160));
      if (!res.headersSent) {
        res.status(500).json({ ok: false, code: 'ORCHESTRATOR_ERROR', schema: ORCHESTRATOR_SCHEMA, detail: String(error?.message || error).slice(0, 160) });
      }
    }
  };

  router.use((req, res, next) => {
    const privatePath = ['/smart-memory', '/learning', '/central-brain', '/council'].some(p => req.path.startsWith(p));
    const device = String(req.get('x-fbt-device') || '');
    if (privatePath && !req.tgUser?.id && (!DEVICE_RE.test(device) || device.length < 32)) {
      return res.status(401).json({ ok: false, code: 'PRIVATE_BRAIN_IDENTITY_REQUIRED' });
    }
    const mutation = req.path.startsWith('/learning') && req.method !== 'GET';
    const diagnostic = req.path === '/smart-memory/qdrant/test';
    if (mutation || diagnostic) {
      const expected = Buffer.from(process.env.AI_LEARNING_OPS_TOKEN || '');
      const actual = Buffer.from(req.get('x-fbt-learning-ops') || '');
      if (expected.length < 32 || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
        return res.status(403).json({ ok: false, code: 'VERIFIED_LEARNING_OPERATOR_REQUIRED' });
      }
    }
    res.set('Cache-Control', 'no-store'); next();
  });

  /* ── topology & health ────────────────────────────────────────────────── */

  router.get('/orchestrator/graph', wrap(() => ({
    ok: true,
    schema: ORCHESTRATOR_ROUTES_SCHEMA,
    orchestrator: ORCHESTRATOR_SCHEMA,
    version: ORCHESTRATOR_VERSION,
    enabled: orchestratorEnabled(),
    graph: O().describe(),
    tools: listTools(),
    laws: {
      readOnly: true,
      canExecute: false,
      numbersFromToolsOnly: true,
      aiConsensusIsNotProof: true,
      judgeEvidenceFirst: true,
      secretsNeverStoredOrSent: true
    },
    pipeline: ['plan (data needs)', 'gather (tools)', 'analyze (N models)', 'judge (disagreement)', 'decide', 'learn'],
    at: Date.now()
  })));

  router.get('/orchestrator/health', wrap(async () => {
    const health = await O().health();
    return {
      ok: health?.ok !== false,
      schema: ORCHESTRATOR_ROUTES_SCHEMA,
      ...health,
      /* Stated here as well as in the graph endpoint: an operator reading the
         health line must not have to trust that the injected engine kept its
         own laws. */
      laws: { ...(health?.laws || {}), readOnly: true, canExecute: false, canSign: false, numbersFromToolsOnly: true },
      enabled: orchestratorEnabled(),
      at: Date.now()
    };
  }));

  /* ── planning (free: no model calls, no network) ──────────────────────── */

  router.post('/orchestrator/plan', wrap(async (req) => {
    const message = String(req.body?.message || '').slice(0, MAX_MESSAGE);
    if (!message.trim()) return { ok: false, code: 'MESSAGE_REQUIRED' };
    const plan = await O().planOnly({
      message,
      intentType: req.body?.intentType || null,
      entities: req.body?.entities || {},
      context: req.body?.context || {},
      locale: req.body?.locale || 'fa'
    });
    return {
      ok: true,
      schema: ORCHESTRATOR_ROUTES_SCHEMA,
      plan,
      owner: ownerFor(req),
      at: Date.now()
    };
  }));

  /* ── the full turn ────────────────────────────────────────────────────── */

  router.post('/orchestrator/run', wrap(async (req) => {
    const message = String(req.body?.message || '').slice(0, MAX_MESSAGE);
    if (!message.trim()) return { ok: false, code: 'MESSAGE_REQUIRED' };
    if (containsSensitiveKeyOrPhrase(message)) {
      return { ok: false, code: 'SENSITIVE_CONTENT_REFUSED', detail: 'The message looks like it carries a credential; it is neither stored nor sent to a model.' };
    }
    if (!orchestratorEnabled()) return { ok: false, code: 'ORCHESTRATOR_DISABLED', at: Date.now() };

    const owner = ownerFor(req);
    const result = await O().run({
      message,
      context: req.body?.context || {},
      entities: req.body?.entities || {},
      intentType: req.body?.intentType || null,
      owner,
      clientData: sanitizeClientData(req.body?.clientData || {}),
      locale: req.body?.locale || 'fa',
      deadlineMs: Number(req.body?.deadlineMs) || undefined
    });
    return { schema: ORCHESTRATOR_ROUTES_SCHEMA, owner, ...result };
  }));

  router.post('/orchestrator/judge', wrap((req) => {
    const question = String(req.body?.question || '').slice(0, MAX_MESSAGE);
    if (!question.trim()) return { ok: false, code: 'QUESTION_REQUIRED' };
    const analyses = Array.isArray(req.body?.analyses) ? req.body.analyses.slice(0, 6).map((a) => ({
      provider: String(a?.provider || 'unknown').slice(0, 40),
      model: a?.model ? String(a.model).slice(0, 60) : null,
      ok: a?.ok !== false,
      answer: String(a?.answer || '').slice(0, 2000),
      stance: a?.stance ? String(a.stance).slice(0, 16) : null,
      confidence: Number.isFinite(Number(a?.confidence)) ? Number(a.confidence) : null
    })) : [];
    const judgment = O().judgeOnly({
      question,
      analyses,
      evidence: Array.isArray(req.body?.evidence) ? req.body.evidence.slice(0, 12).map((e) => ({
        facetId: String(e?.facetId || '').slice(0, 40),
        tool: String(e?.tool || 'caller').slice(0, 60),
        status: ['observed', 'degraded', 'unavailable'].includes(e?.status) ? e.status : 'degraded',
        summary: e?.summary ?? null,
        at: Number(e?.at) || Date.now()
      })) : [],
      intentType: req.body?.intentType || null,
      locale: req.body?.locale || 'fa'
    });
    return { ok: true, schema: ORCHESTRATOR_ROUTES_SCHEMA, judgment, at: Date.now() };
  }));

  /* ── learning surface ─────────────────────────────────────────────────── */

  router.get('/orchestrator/decisions', wrap(async (req) => {
    const rows = await L().recent({ owner: ownerFor(req), limit: Number(req.query.limit) || 10 });
    return { ok: true, schema: ORCHESTRATOR_ROUTES_SCHEMA, decisions: rows, at: Date.now() };
  }));

  router.get('/orchestrator/learning', wrap(async (req) => {
    const owner = req.query.scope === 'aggregate' ? null : ownerFor(req);
    const intentType = req.query.intentType ? String(req.query.intentType).slice(0, 40) : null;
    const [priors, stats] = await Promise.all([
      L().priors({ owner, intentType }),
      L().stats()
    ]);
    return { ok: true, schema: ORCHESTRATOR_ROUTES_SCHEMA, priors, stats, at: Date.now() };
  }));

  /* ── memory / RAG surface ─────────────────────────────────────────────── */

  router.post('/memory/recall', wrap(async (req) => {
    const query = String(req.body?.query || req.body?.message || '').slice(0, MAX_MESSAGE);
    if (!query.trim()) return { ok: false, code: 'QUERY_REQUIRED' };
    const recall = await R().recall({
      query,
      owner: req.body?.scope === 'knowledge' ? null : ownerFor(req),
      locale: req.body?.locale || 'fa',
      limit: Math.min(10, Number(req.body?.limit) || 5),
      kinds: Array.isArray(req.body?.kinds) ? req.body.kinds.slice(0, 4).map((k) => String(k).slice(0, 20)) : null
    });
    return { ok: recall.ok !== false, schema: ORCHESTRATOR_ROUTES_SCHEMA, ...recall, at: Date.now() };
  }));

  router.post('/memory/remember', wrap(async (req) => {
    const question = String(req.body?.question || '').slice(0, MAX_MESSAGE);
    const answer = String(req.body?.answer || '').slice(0, 2000);
    if (!question.trim() && !answer.trim()) return { ok: false, code: 'NOTHING_TO_REMEMBER' };
    const out = await R().remember({
      owner: ownerFor(req),
      question,
      answer,
      intentType: req.body?.intentType || null,
      lang: String(req.body?.locale || 'fa').slice(0, 2)
    });
    return { ok: out.ok !== false, schema: ORCHESTRATOR_ROUTES_SCHEMA, ...out, at: Date.now() };
  }));

  router.post('/memory/index', wrap(async (req) => ({
    ok: true,
    schema: ORCHESTRATOR_ROUTES_SCHEMA,
    ...(await R().indexKnowledge({ force: req.body?.force === true })),
    at: Date.now()
  })));

  router.get('/memory/stats', wrap(async () => ({
    ok: true, schema: ORCHESTRATOR_ROUTES_SCHEMA, stats: await R().stats(), at: Date.now()
  })));

  /* ── Central Brain v2 (10-capability intelligent orchestrator) ────────── */

  router.get('/central-brain/status', wrap(async (req) => ({
    ...(await getCentralBrain().status(ownerFor(req))),
    at: Date.now()
  })));

  router.post('/central-brain/understand', wrap(async (req) => {
    const message = String(req.body?.message || '').slice(0, MAX_MESSAGE);
    if (!message.trim()) return { ok: false, code: 'MESSAGE_REQUIRED' };
    return getCentralBrain().understand({ owner: ownerFor(req), message });
  }));

  router.post('/central-brain/run', wrap(async (req) => {
    const message = String(req.body?.message || '').slice(0, MAX_MESSAGE);
    if (!message.trim()) return { ok: false, code: 'MESSAGE_REQUIRED' };
    return getCentralBrain().run({
      owner: ownerFor(req),
      sessionId: req.body?.sessionId || null,
      message,
      // HTTP caller assertions are not server-observed tool facts; gather independently.
      forceCouncilMembers: Array.isArray(req.body?.forceCouncilMembers) ? req.body.forceCouncilMembers : null,
      recordTurnMemory: req.body?.recordTurnMemory !== false
    });
  }));

  router.get('/central-brain/traces', wrap((req) => ({
    ok: true,
    owner: ownerFor(req),
    traces: getCentralBrain().getTraces({ owner: ownerFor(req), limit: Math.min(50, Number(req.query.limit) || 15) }),
    at: Date.now()
  })));

  /* ── Smart Long-Term Semantic Memory & Operational Qdrant ─────────────── */

  router.post('/smart-memory/search', wrap(async (req) => {
    const query = String(req.body?.query || req.body?.message || '').slice(0, MAX_MESSAGE);
    if (!query.trim()) return { ok: false, code: 'QUERY_REQUIRED' };
    return getSmartMemory().semanticSearch({
      owner: ownerFor(req),
      query,
      memoryTypes: Array.isArray(req.body?.memoryTypes) ? req.body.memoryTypes : null,
      outcome: req.body?.outcome || null,
      limit: Math.min(20, Number(req.body?.limit) || 8)
    });
  }));

  router.post('/smart-memory/conversation', wrap(async (req) => {
    return getSmartMemory().rememberConversation({
      owner: ownerFor(req),
      userMessage: String(req.body?.userMessage || req.body?.question || '').slice(0, MAX_MESSAGE),
      assistantReply: String(req.body?.assistantReply || req.body?.answer || '').slice(0, 2000),
      intentType: req.body?.intentType || 'GENERAL',
      assets: Array.isArray(req.body?.assets) ? req.body.assets : [],
      sessionId: req.body?.sessionId || null,
      lang: req.body?.lang || 'fa'
    });
  }));

  router.get('/smart-memory/conversations', wrap(async (req) => {
    return getSmartMemory().recallConversations({
      owner: ownerFor(req),
      query: String(req.query.q || '').slice(0, 300),
      limit: Math.min(20, Number(req.query.limit) || 8)
    });
  }));

  router.get('/smart-memory/privacy', wrap(req => getSmartMemory().getPrivacy(ownerFor(req))));
  router.post('/smart-memory/privacy', wrap(req => getSmartMemory().setPrivacy(ownerFor(req), req.body || {})));
  router.post('/smart-memory/forget', wrap(req => getSmartMemory().forgetOwner(ownerFor(req), req.body || {})));
  router.post('/smart-memory/profile', wrap(async (req) => {
    const owner = ownerFor(req);
    const mem = getSmartMemory();
    if (!(await mem.getPrivacy(owner)).enabled) throw Object.assign(new Error('MEMORY_CONSENT_REQUIRED'), { code: 'MEMORY_CONSENT_REQUIRED', status: 403 });
    const results = { goals: [], preferences: [] };
    if (req.body?.goal && typeof req.body.goal === 'object') {
      results.goals.push(await mem.setGoal({ ...req.body.goal, owner }));
    }
    if (req.body?.preference && typeof req.body.preference === 'object') {
      results.preferences.push(await mem.setPreference({ ...req.body.preference, owner }));
    }
    const profile = await mem.getUserProfile(owner);
    return { ok: true, updated: results, profile };
  }));

  router.get('/smart-memory/profile', wrap(async (req) => {
    return getSmartMemory().getUserProfile(ownerFor(req));
  }));

  router.post('/smart-memory/experience', wrap(async (req) => {
    return getSmartMemory().recordExperience({
      owner: ownerFor(req),
      outcome: req.body?.outcome,
      taskType: req.body?.taskType,
      asset: req.body?.asset,
      strategy: req.body?.strategy,
      summary: req.body?.summary,
      whatWorked: req.body?.whatWorked,
      whatFailed: req.body?.whatFailed,
      rootCause: req.body?.rootCause,
      errorPct: req.body?.errorPct,
      lesson: req.body?.lesson,
      agentsInvolved: req.body?.agentsInvolved,
      modelsUsed: req.body?.modelsUsed
    });
  }));

  router.get('/smart-memory/experiences', wrap(async (req) => {
    return getSmartMemory().recallExperiences({
      owner: ownerFor(req),
      query: String(req.query.q || '').slice(0, 300),
      outcome: req.query.outcome || null,
      asset: req.query.asset || null,
      limit: Math.min(20, Number(req.query.limit) || 8)
    });
  }));

  router.post('/smart-memory/agent/:agentId', wrap(async (req) => {
    return getSmartMemory().rememberAgentPrivate({
      owner: ownerFor(req),
      agentId: req.params.agentId,
      note: String(req.body?.note || '').slice(0, 800),
      topic: req.body?.topic || 'observation',
      assets: Array.isArray(req.body?.assets) ? req.body.assets : [],
      confidence: req.body?.confidence ?? 0.75,
      data: req.body?.data || null
    });
  }));

  router.get('/smart-memory/agent/:agentId', wrap(async (req) => {
    return getSmartMemory().recallAgentPrivate({
      owner: ownerFor(req),
      agentId: req.params.agentId,
      requesterAgentId: req.query.requesterAgentId || req.params.agentId,
      query: String(req.query.q || '').slice(0, 300),
      limit: Math.min(20, Number(req.query.limit) || 6)
    });
  }));

  router.post('/smart-memory/shared', wrap(async (req) => {
    return getSmartMemory().publishSharedMemory({
      owner: ownerFor(req),
      publisherAgentId: req.body?.publisherAgentId,
      claim: String(req.body?.claim || '').slice(0, 800),
      topic: req.body?.topic || 'finding',
      assets: Array.isArray(req.body?.assets) ? req.body.assets : [],
      confidence: req.body?.confidence ?? 0.7,
      evidenceRefs: Array.isArray(req.body?.evidenceRefs) ? req.body.evidenceRefs : [],
      allowedReaders: Array.isArray(req.body?.allowedReaders) ? req.body.allowedReaders : ['*'],
      sessionId: req.body?.sessionId || null,
      ttlMs: req.body?.ttlMs
    });
  }));

  router.get('/smart-memory/shared', wrap(async (req) => {
    return getSmartMemory().readSharedMemory({
      owner: ownerFor(req),
      readerAgentId: String(req.query.readerAgentId || 'final_arbiter'),
      query: String(req.query.q || '').slice(0, 300),
      sessionId: req.query.sessionId || null,
      verifiedOnly: req.query.verifiedOnly === 'true',
      limit: Math.min(20, Number(req.query.limit) || 8)
    });
  }));

  router.post('/smart-memory/contextual', wrap(async (req) => {
    return getSmartMemory().contextualRecall({
      owner: ownerFor(req),
      query: String(req.body?.query || req.body?.message || '').slice(0, MAX_MESSAGE),
      intentType: req.body?.intentType || 'GENERAL',
      entities: req.body?.entities || {},
      activeAgents: Array.isArray(req.body?.activeAgents) ? req.body.activeAgents : [],
      sessionId: req.body?.sessionId || null
    });
  }));

  router.get('/smart-memory/stats', wrap(async (req) => {
    return getSmartMemory().stats(ownerFor(req));
  }));

  router.post('/smart-memory/qdrant/test', wrap(async (req) => {
    return testLiveQdrantConnection({
      dim: Number(req.body?.dim) || 384
    });
  }));

  /* ── Performance Learning (Reversible Policy + Error & Agent Eval) ────── */

  router.post('/learning/predictions', wrap(async (req) => {
    return getPerformanceLearning().recordPrediction({
      ...req.body,
      owner: ownerFor(req)
    });
  }));

  router.post('/learning/evaluate', wrap(async (req) => {
    return getPerformanceLearning().evaluateOutcome({
      predictionId: req.body?.predictionId,
      actualPrice: req.body?.actualPrice,
      actualMovePct: req.body?.actualMovePct,
      actualDirection: req.body?.actualDirection,
      notes: req.body?.notes || ''
    });
  }));

  router.post('/learning/resolve', wrap(async (req) => {
    return getPerformanceLearning().resolvePendingPredictions({
      livePrices: req.body?.livePrices || {},
      forceAll: req.body?.forceAll === true
    });
  }));

  router.get('/learning/metrics', wrap((req) => {
    return getPerformanceLearning().summary({ owner: ownerFor(req) });
  }));

  router.get('/learning/policies', wrap((req) => ({
    ok: true,
    activeWeights: getPerformanceLearning().getTrustWeights(),
    history: getPerformanceLearning().getPolicyHistory({ limit: Math.min(50, Number(req.query.limit) || 20) }),
    at: Date.now()
  })));

  router.post('/learning/rollback', wrap(async (req) => {
    return getPerformanceLearning().rollbackPolicy(req.body?.versionId || 'baseline');
  }));

  router.post('/learning/freeze', wrap(async (req) => {
    return getPerformanceLearning().setFrozen(req.body?.frozen !== false);
  }));

  /* ── Adaptive AI Council (8 Dynamic Specialists) ──────────────────────── */

  router.get('/council/specialists', wrap(() => {
    const council = getAdaptiveCouncil();
    return {
      ok: true,
      schema: council.schema,
      specialists: Object.values(council.roster),
      at: Date.now()
    };
  }));

  router.post('/council/select', wrap(async (req) => {
    const message = String(req.body?.message || '').slice(0, MAX_MESSAGE);
    if (!message.trim()) return { ok: false, code: 'MESSAGE_REQUIRED' };
    const plan = await getCentralBrain().understand({ owner: ownerFor(req), message });
    return {
      ok: true,
      classification: plan.classification,
      councilSelection: plan.decomposition?.councilPlan || null,
      at: Date.now()
    };
  }));

  router.post('/council/convene', wrap(async (req) => {
    const message = String(req.body?.message || req.body?.question || '').slice(0, MAX_MESSAGE);
    if (!message.trim()) return { ok: false, code: 'MESSAGE_REQUIRED' };
    const brainOut = await getCentralBrain().run({
      owner: ownerFor(req),
      sessionId: req.body?.sessionId || null,
      message,
      // HTTP caller assertions are not server-observed tool facts; gather independently.
      forceCouncilMembers: Array.isArray(req.body?.forceMembers) ? req.body.forceMembers : undefined
    });
    if (brainOut.council?.councilConvened) {
      return {
        ok: true,
        ...brainOut.council,
        runId: brainOut.runId,
        decisionTrace: brainOut.decisionTrace,
        executionAuthorized: false
      };
    }
    // If user explicitly called /council/convene on a simple question, run minimal dynamic council
    const forced = await getAdaptiveCouncil().convene({
      owner: ownerFor(req),
      question: message,
      classification: brainOut.classification,
      evidence: [],
      forceMembers: ['technical_analyst', 'risk_specialist', 'final_arbiter']
    });
    return {
      ...forced,
      runId: brainOut.runId,
      executionAuthorized: false
    };
  }));

  return router;
}

/*
 * ─── WHY THE DEFAULT EXPORT IS AN INSTANCE, NOT THE FACTORY ────────────────
 * This file used to end with `export default createOrchestratorRouter;` and
 * server/app.js mounted that default with `app.use('/api/v1/ai', …)`.
 *
 * Express treats ANY function as middleware: it called the factory as
 * `createOrchestratorRouter(req, res, next)`, the factory destructured the
 * request object (finding no options), returned a brand-new router that
 * Express discarded, and — because a router factory never calls `next()` —
 * the request stopped there. Two consequences, both measured on a live boot:
 *
 *   · the whole Upgrade-14 surface (/orchestrator/graph, /orchestrator/plan,
 *     /orchestrator/run, /memory/*) was UNREACHABLE: every call hung until the
 *     serverless function hit maxDuration;
 *   · every request that did not match an earlier router — a crawler probing
 *     /api/v1/ai/<anything>, an old client — hung the same way, holding an
 *     instance for the full timeout. That is invisible in the logs and pure
 *     billed CPU time on Vercel.
 *
 * Every other AI router in this repo (aiCommand.js, aiIntentOS.js,
 * intentOsUpgrade8.js, central/router.js) exports a router INSTANCE as its
 * default, so mounting is uniform. This one now does too. `_setOrchestrator()`
 * still swaps the singleton the handlers read, so the probes keep injecting
 * fakes exactly as before.
 */
export default createOrchestratorRouter();
