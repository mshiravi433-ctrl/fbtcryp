import { buildWorkInsights } from './brainWorkInsights.js';
import { workConversationTurn, savedWorkContext } from './brainWorkConversation.js';
import { planWork, workspaceAvailable, workspaceHealth } from './brainWorkPlan.js';
/** FBT Brain application service. No Intent OS, Express, wallet signer or UI dependency.
 * Intent OS and independent HTTP/worker consumers call this same service.
 */
import { hasNegatedExecution } from '../src/lib/intent-ai/executionLanguage.js';
import { classifyRequest } from '../src/lib/intent-ai/orchestrator/centralBrain.js';
import { getCentralBrain, getSmartMemory } from './centralBrainRuntime.js';
import { getReasoningGraph } from './aiOrchestrator.js';
import { assessBrainReadiness } from './fbtBrainReadiness.js';
import { brainPersistenceStatus } from './brainSnapshotRuntime.js';

const fail = (code, status = 400) => Object.assign(new Error(code), { code, status });
const ownerRequired = owner => { if (typeof owner !== 'string' || !owner.trim() || owner.startsWith('ip:')) throw fail('BRAIN_OWNER_REQUIRED', 401); };
export function createFbtBrain({ reasoner = getCentralBrain, memory = getSmartMemory, graph = getReasoningGraph,
  tasks = async () => (await import('./missionControl/index.js')).getMissionControl() } = {}) {
  return {
    architecture: Object.freeze({ brain: 'FBT Brain', intentOS: 'consumer', memory: 'context-storage', learning: 'evaluated-outcomes-only', autonomy: 'mission-control-durable-task-engine', canSign: false, canMoveFunds: false }),
    async understand({ owner, message }) { ownerRequired(owner); return reasoner().understand({ owner, message }); },
    async consult(input) { ownerRequired(input.owner); return reasoner().run(input); },
    async answer(input) {
      if (!(input.owner?.startsWith('ip:') && input.recallMemory === false && input.recordMemory === false)) ownerRequired(input.owner);
      const { owner, message, sessionId = null } = input;
      const policy = !(input.recallMemory === false && input.recordMemory === false) && memory().getPrivacy ? await memory().getPrivacy(owner) : null;
      const memoryAllowed = policy ? policy.enabled === true : true;
      const recalled = input.recallMemory === false || !memoryAllowed ? null : await memory().contextualRecall({ owner, query: message, sessionId });
      let savedWork = null;
      if (input.workId) {
        ownerRequired(owner); const engine = await tasks();
        if (!engine?.enabled) throw fail('WORKER_UNAVAILABLE', 503);
        savedWork = savedWorkContext(engine.get(owner, String(input.workId).slice(0, 100)));
      }
      const out = await graph().run({ ...input, savedWorkBlock: savedWork ? JSON.stringify(savedWork) : '', brainMemory: recalled?.promptSummary || '',
        recallMemory: memoryAllowed && input.recallMemory !== false, recordMemory: memoryAllowed && input.recordMemory !== false,
        recordTurnMemory: memoryAllowed && input.recordMemory !== false && input.recordTurnMemory !== false });
      if (out.ok && out.answer && memoryAllowed && input.recordMemory !== false) await memory().rememberConversation({
        owner, userMessage: message, assistantReply: out.answer, sessionId, intentType: input.intentType || 'GENERAL', lang: input.locale || 'fa'
      });
      return { ...out, brain: 'fbt.brain.v1', memory: { recalled: recalled?.relevantConversations?.length || 0, persistence: brainPersistenceStatus() } };
    },
    async assign({ owner, message, idempotencyKey, input = {}, permissions = {}, schedule = null }) {
      ownerRequired(owner);
      if (hasNegatedExecution(message)) throw fail('NEGATED_FINANCIAL_REQUEST_REQUIRES_CLARIFICATION');
      const classification = classifyRequest(message);
      const supported = new Set(['TECHNICAL_ANALYSIS', 'PRICE_LOOKUP', 'SMART_MONEY_FLOW', 'ONCHAIN_ANALYSIS', 'MULTI_DOMAIN_COMPLEX', 'MACRO_NEWS_IMPACT', 'RISK_ASSESSMENT', 'TRADING_STRATEGY', 'EXECUTION_PLANNING']);
      if (!supported.has(classification.category)) throw fail('AUTONOMOUS_SCOPE_UNSUPPORTED');
      const executableTools = new Set(['fbt_get_market_snapshot', 'fbt_get_signals', 'fbt_get_news']);
      if (classification.requiredTools.some(tool => !executableTools.has(tool))) throw fail('AUTONOMOUS_TOOL_SCOPE_UNSUPPORTED');
      // This engine currently has a single-instrument market plan. Do not silently
      // substitute BTC or declare a multi-asset/portfolio/yield mission completed.
      const assets = classification.entities.assets;
      if (assets.length !== 1) throw fail(assets.length ? 'MULTI_ASSET_MISSION_REQUIRES_SPLIT' : 'MISSION_ASSET_REQUIRED');
      const kind = classification.category === 'EXECUTION_PLANNING' || /(?:بخر|بفروش|\bbuy\b|\bsell\b)/i.test(message)
        ? 'trade_request' : classification.category === 'SMART_MONEY_FLOW' || /اسمارت.?مانی|نهنگ|smart.?money/i.test(message) ? 'smart_money_scan' : 'market_analysis';
      const engine = await tasks();
      if (!engine?.enabled || !engine.store?.durable) throw fail('DURABLE_TASK_ENGINE_REQUIRED', 503);
      const submitted = engine.submit(owner, { goal: message, kind, idempotencyKey,
        input: { horizonHours: input.horizonHours, locale: input.locale, symbol: assets[0] }, permissions, schedule });
      return { ok: true, ...submitted, classification, engine: 'autonomous-task-engine.v1', executionAuthorized: false };
    },
    async workTurn({ owner, message, locale, context }) {
      ownerRequired(owner);
      return workConversationTurn({ owner, message, locale, context, engine: await tasks() });
    },
    async workList(owner) {
      ownerRequired(owner); const e = await tasks();
      const health = workspaceHealth(e, owner);
      return { ok: true, available: health.available, health, missions: e?.enabled ? e.store.listMissions(owner, { limit: 50 }) : [] };
    },
    async previewWork({ owner, goal, locale }) {
      ownerRequired(owner); const e = await tasks();
      if (!workspaceAvailable(e, owner)) throw fail('WORKER_UNAVAILABLE', 503);
      return { ok: true, available: true, plan: planWork({ owner, goal, locale, engine: e }).plan };
    },
    async startWork({ owner, goal, locale, planDigest, idempotencyKey }) {
      ownerRequired(owner); const e = await tasks();
      if (!workspaceAvailable(e, owner)) throw fail('WORKER_UNAVAILABLE', 503);
      const approved = planWork({ owner, goal, locale, engine: e });
      if (planDigest !== approved.plan.planDigest) throw fail('WORK_PLAN_CHANGED', 409);
      return { ok: true, ...e.submit(owner, { ...approved.body, idempotencyKey }), executionAuthorized: false };
    },
    async experiment({ owner, protocolId, idempotencyKey }) {
      ownerRequired(owner); const engine = await tasks();
      if (!engine?.enabled || !engine.store?.durable) throw fail('DURABLE_TASK_ENGINE_REQUIRED', 503);
      return { ok: true, ...engine.submit(owner, { goal: 'Run a registered offline research protocol', kind: 'research_experiment',
        input: { protocolId }, idempotencyKey, permissions: { maxModelUsd: 0 } }), financialAuthority: false };
    },
    async task({ owner, id }) { ownerRequired(owner); const e = await tasks(); if (!e.enabled) throw fail('DURABLE_TASK_ENGINE_REQUIRED', 503); const detail = e.get(owner, id); return { ...detail, insights: buildWorkInsights(detail) }; },
    async command({ owner, id, action, ...confirmation }) { ownerRequired(owner); const e = await tasks(); if (!e.enabled) throw fail('DURABLE_TASK_ENGINE_REQUIRED', 503); return e.command(owner, id, action, confirmation); },
    async status(owner) {
      ownerRequired(owner); const e = await tasks();
      const persistence = brainPersistenceStatus();
      const autonomy = e.enabled ? e.status(owner) : { enabled: false, durable: false };
      const operational = assessBrainReadiness({ persistence, autonomy });
      return { schema: 'fbt.brain.v1', architecture: this.architecture, persistence,
        readiness: { durableMemory: operational.checks.durableMemory,
          autonomousWorker: operational.checks.durableTaskStore && operational.checks.workerHealthy && operational.checks.schedulerActive,
          liveProvidersVerified: false }, operational, autonomy, executionAuthorized: false };
    },
    async memoryControl({ owner, action, body = {} }) {
      ownerRequired(owner);
      const m = memory();
      const actions = { status: () => m.getPrivacy(owner), profile: () => m.getUserProfile(owner),
        consent: () => m.setPrivacy(owner, body), forget: () => m.forgetOwner(owner, body),
        preference: () => m.editPreference(owner, body), deletePreference: () => m.deletePreference(owner, body) };
      if (!Object.hasOwn(actions, action)) throw fail('MEMORY_ACTION_NOT_ALLOWED');
      return actions[action]();
    },
    async learning(owner) { ownerRequired(owner); const e = await tasks(); if (!e.enabled) throw fail('DURABLE_TASK_ENGINE_REQUIRED', 503); return e.learning.summary(owner); }
  };
}
let singleton;
export function getFbtBrain() { return singleton ||= createFbtBrain(); }
