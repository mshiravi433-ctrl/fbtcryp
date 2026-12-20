/** Bounded, read-only work plans. No model call, signer or arbitrary tools. */
import { normalizeMission } from './missionControl/core.js';
import { hash, MissionError } from './missionControl/store.js';
import { classifyRequest } from '../src/lib/intent-ai/orchestrator/centralBrain.js';

export function workspaceAvailable(engine, owner) {
  if (!engine?.enabled || !engine.store?.durable) return false;
  const state = engine.status(owner);
  return state.worker?.running === true && state.worker?.schedulerActive === true && !state.worker?.lastError && !state.emergencyStop && !state.globalStop;
}
export function planWork({ owner, goal, locale = 'fa', engine }) {
  if (typeof goal !== 'string' || goal.trim().length < 5 || goal.length > 1200) throw new MissionError('WORK_GOAL_REQUIRED');
  goal = goal.trim();
  // This endpoint is deliberately not an execution/financial handoff route.
  if (/بخر|بفروش|خرید|فروش|انتقال|امضا|سواپ|وام|استیک|\b(buy|sell|swap|transfer|send|sign|stake|borrow|lend|withdraw|execute)\b/i.test(goal)) throw new MissionError('WORK_FINANCIAL_ACTION_REQUIRES_WALLET_FLOW');
  const classification = classifyRequest(goal);
  const allowed = ['TECHNICAL_ANALYSIS', 'PRICE_LOOKUP', 'SMART_MONEY_FLOW', 'ONCHAIN_ANALYSIS', 'MULTI_DOMAIN_COMPLEX', 'MACRO_NEWS_IMPACT', 'RISK_ASSESSMENT', 'TRADING_STRATEGY'];
  if (!allowed.includes(classification.category)) throw new MissionError('WORK_SCOPE_UNSUPPORTED');
  const tools = new Set(['fbt_get_market_snapshot', 'fbt_get_signals', 'fbt_get_news', 'fbt_get_smart_money']);
  if (classification.requiredTools.some(tool => !tools.has(tool))) throw new MissionError('WORK_SCOPE_UNSUPPORTED');
  const assets = classification.entities.assets;
  if (assets.length !== 1) throw new MissionError(assets.length ? 'WORK_SINGLE_ASSET_REQUIRED' : 'WORK_ASSET_REQUIRED');
  const body = { goal, kind: ['SMART_MONEY_FLOW', 'ONCHAIN_ANALYSIS'].includes(classification.category) || /نهنگ|اسمارت.?مانی|پول هوشمند|smart.?money|whale/i.test(goal) ? 'smart_money_scan' : 'market_analysis',
    input: { symbol: assets[0], locale: locale === 'en' ? 'en' : 'fa', optionalResearch: false }, permissions: { maxModelUsd: 0 } };
  const policy = engine.store.policy(owner).policy;
  const normalized = normalizeMission({ ...body, idempotencyKey: 'preview-only' }, owner, policy);
  const approval = { schema: 'fbt.work.v1', owner, goal, kind: normalized.kind, input: normalized.input, steps: normalized.plan, permissions: normalized.permissions };
  return { body, plan: { goal, symbol: normalized.input.symbol, locale: normalized.input.locale, steps: normalized.plan,
    planDigest: hash(approval), maxModelUsd: 0, canSign: false, canMoveFunds: false, planner: 'bounded-rules.v1' } };
}
