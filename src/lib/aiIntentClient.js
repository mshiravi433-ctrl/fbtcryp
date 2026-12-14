/**
 * FBT INTENT AI OS — browser half of the unified `/api/v1/ai` gateway.
 * ---------------------------------------------------------------------------
 * Relative URLs (a single build works in the web preview and the APK through
 * VITE_API_BASE) and fail-closed: no fallback data is invented, every
 * `unavailable`/`error` is surfaced to the chat so the AI never guesses a
 * balance or a price.
 */
import { apiBase } from './apiBase.js';
import { intelligenceTurnBudgetMs } from './aiIntelligenceMode.js';

const TIMEOUT_MS = 12000;
const DEVICE_KEY = 'fbt.ai.device.v1';

function deviceScope() {
  try {
    if (typeof window === 'undefined') return '';
    let id = window.localStorage.getItem(DEVICE_KEY);
    if (!id) {
      const bytes = new Uint8Array(32);
      globalThis.crypto.getRandomValues(bytes);
      id = Array.from(bytes, v => v.toString(16).padStart(2, '0')).join('');
      window.localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return '';
  }
}

const base = () => {
  try { return (typeof apiBase === 'function' ? apiBase() : '') || '/api'; } catch { return '/api'; }
};

async function call(path, { method = 'GET', body = null, timeout = TIMEOUT_MS } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  const device = deviceScope();
  try {
    const headers = { accept: 'application/json' };
    if (body) headers['content-type'] = 'application/json';
    if (device) headers['x-fbt-device'] = device;
    const res = await fetch(`${base()}${path}`, {
      method,
      signal: ctrl.signal,
      headers,
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    const json = text ? (() => { try { return JSON.parse(text); } catch { return { raw: text.slice(0, 240) }; } })() : {};
    if (!res.ok) return { ok: false, status: res.status, ...json };
    return { ok: true, status: res.status, ...json };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_UNAVAILABLE',
      detail: String(err?.message || '').slice(0, 160)
    };
  } finally {
    clearTimeout(timer);
  }
}

const payload = (extra = {}) => ({
  locale: typeof document !== 'undefined' ? document.documentElement?.lang || null : null,
  ...extra
});

export const aiContext = (context = {}) => call('/v1/ai/context', { method: 'POST', body: payload(context) });
/** The intelligence-mode contract, server-resolved. `?mode=` previews another
    mode without changing the deployment default. */
export const aiIntelligence = (mode = null) =>
  call(`/v1/ai/intelligence${mode ? `?mode=${encodeURIComponent(String(mode).slice(0, 24))}` : ''}`);
export const aiSuggest = ({ message, conversationId, context, prior } = {}) =>
  call('/v1/ai/suggestions', { method: 'POST', body: payload({ message, conversationId, context, prior }) });
/* AI Upgrade 5: complex turns can coordinate several models + web research,
   so the chat turn gets a longer budget than the default 12s. The server
   enforces its own deadline and always answers with what it has. */
export const aiChat = ({ message, messages, surface, conversationId, aiControl, prior, context, resume, hints, transparency, retry } = {}) => {
  /* The server must read the question before choosing a depth. The browser
     cannot know whether a short-looking request needs live evidence or whether
     a fragment needs clarification, so it sends no user-selected mode and
     keeps the longest supported timeout. */
  return call('/v1/ai/chat', {
    method: 'POST',
    body: payload({
      message,
      messages,
      surface,
      conversationId,
      aiControl,
      prior,
      context,
      resume,
      hints,
      transparency,
      retry: retry === true
    }),
    timeout: intelligenceTurnBudgetMs('max')
  });
};
/** 👍/👎 feedback for one AI answer (Upgrade 5 §64). */
export const aiFeedback = ({ intentId, rating, reason = '', comment = '' } = {}) =>
  call('/v1/ai/feedback', { method: 'POST', body: payload({ intentId, rating, reason, comment }) });
/** Explicit web research with tiered sources (Upgrade 5 §12). */
export const aiResearch = ({ query, locale, limit, analyze } = {}) =>
  call('/v1/ai/research', { method: 'POST', body: payload({ query, limit, analyze }), timeout: 30000 });
/** News → crypto impact analysis (Upgrade 5 §18-19). */
export const aiNewsImpact = ({ news, assets, locale, verify } = {}) =>
  call('/v1/ai/news-impact', { method: 'POST', body: payload({ news, assets, verify }), timeout: 30000 });
/**
 * Confirm continues an intent BY ID. It never sends the confirmation word
 * back through the parser (spec §26).
 */
export const aiConfirm = ({ intentId, actionPlanId, intentType, context, hints, conversationId } = {}) =>
  call('/v1/ai/confirm', { method: 'POST', body: payload({ intentId, actionPlanId, intentType, context, hints, conversationId }) });
export const aiExecute = ({ action, actions, plan, actionPlan, intentId, hints, message, conversationId, aiControl, dailyVolumeUsd, wallet, context, intentType, rebalance, target } = {}) =>
  call('/v1/ai/execute', { method: 'POST', body: payload({ action, actions, plan, actionPlan, intentId, hints, message, conversationId, aiControl, dailyVolumeUsd, wallet, context, intentType, rebalance, target }) });
export const aiResume = (context = {}) => call('/v1/ai/resume', { method: 'POST', body: payload(context) });
export const aiExecutionResult = (body = {}) => call('/v1/ai/execution-result', { method: 'POST', body: payload(body) });

export const aiAutomations = () => call('/v1/ai/automations');
export const aiCreateAutomation = (automation) => call('/v1/ai/automations', { method: 'POST', body: automation });
export const aiDeleteAutomation = (id) => call(`/v1/ai/automations/${encodeURIComponent(String(id || ''))}`, { method: 'DELETE' });
export const aiPauseAutomation = (id) => call(`/v1/ai/automations/${encodeURIComponent(String(id || ''))}/pause`, { method: 'POST' });
export const aiResumeAutomation = (id) => call(`/v1/ai/automations/${encodeURIComponent(String(id || ''))}/resume`, { method: 'POST' });
export const aiRunAutomation = (id) => call(`/v1/ai/automations/${encodeURIComponent(String(id || ''))}/run`, { method: 'POST' });
export const aiAutomationResult = (id, result) => call(`/v1/ai/automations/${encodeURIComponent(String(id || ''))}/result`, { method: 'POST', body: result });

export const aiMemory = () => call('/v1/ai/memory');
export const aiAppendMemory = (memory) => call('/v1/ai/memory', { method: 'POST', body: memory });
// Explicit identity upgrade only. Old tokens are retained locally for manual recovery;
// remote rows are never silently copied into a newly consented namespace.
export function prepareDurableIntentMemoryIdentity() {
  const old = window.localStorage.getItem(DEVICE_KEY);
  if (old && /^[A-Za-z0-9_-]{32,64}$/.test(old)) return;
  const bytes = new Uint8Array(32); globalThis.crypto.getRandomValues(bytes);
  const next = Array.from(bytes, v => v.toString(16).padStart(2, '0')).join('');
  if (old) window.localStorage.setItem(`${DEVICE_KEY}.before-durable`, old);
  window.localStorage.setItem(DEVICE_KEY, next);
}
export const aiMemoryPrivacy = () => call('/v1/ai/memory/privacy');
export const aiUpdateMemoryPrivacy = body => call('/v1/ai/memory/privacy', { method: 'POST', body });
export const aiDeleteLegacyMemory = revision => call('/v1/ai/memory', { method: 'DELETE', body: { revision, confirm: 'DELETE_INTENT_MEMORY' } });

/* Long-term (semantic) memory tier — status is a free GET; the recall probe is
   a POST because it spends a rate-limit point on the memory relayer. */
export const aiLongTermMemory = () => call('/v1/ai/memory/long-term');
export const aiLongTermRecall = (query, limit) => call('/v1/ai/memory/long-term/recall', { method: 'POST', body: { query, ...(limit ? { limit } : {}) } });

export const aiCreateGoal = (goal) => call('/v1/ai/goal', { method: 'POST', body: goal });

export function buildClientContext({ wallet, portfolio, balances, orders, positions, intents, automations, activity, memorySummary, page } = {}) {
  return {
    wallet: wallet || null,
    portfolio: portfolio || null,
    balances: balances || [],
    openOrders: orders || [],
    positions: positions || [],
    activeIntents: intents || [],
    activeAutomations: automations || [],
    recentActivity: activity || [],
    conversationSummary: memorySummary || '',
    /* Page awareness (§7): route/module/tab/selected asset flow to the
       central brain with every turn. */
    ...(page ? {
      currentRoute: page.route || null,
      currentModule: page.module || null,
      currentTab: page.tab || null,
      selectedAsset: page.selectedAsset || null,
      selectedNetwork: page.selectedNetwork || null
    } : {})
  };
}

export const aiIntentUnavailable = (r) => !r?.ok;
