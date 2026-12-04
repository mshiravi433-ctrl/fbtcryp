/**
 * Client for the server-side AI endpoints.
 *
 * The keys never reach the browser — see server/ai.js. This module only knows
 * how to call our own /api/ai/* routes and how to fail gracefully when AI is
 * not configured, so the Signals screen still works on indicators alone.
 */

/**
 * In the browser/Mini App a relative '/api' works because the API is served
 * from the same origin. Inside the Android APK the page is served from
 * https://localhost, so a relative path resolves to nothing — the build must
 * supply an absolute origin via VITE_API_BASE.
 */
import { apiBase } from './apiBase';

const API_BASE = () => apiBase();

/** True when we have no absolute API to talk to (packaged app, unset base). */
export const apiUnreachable = () =>
  apiBase().startsWith('/') && typeof window !== 'undefined' && window.location.protocol === 'capacitor:';

async function post(path, body, timeout = 60000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(`${API_BASE()}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const err = new Error(data?.error || `HTTP ${res.status}`);
      err.code = data?.error;
      throw err;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

import { directGeminiAvailable, directBrief, directOutlook } from './geminiDirect';
import { localBrief, localOutlook } from './localOutlook';

/*
 * NOTE: the support chat box that used to live in Help has been removed — see
 * the comment at the top of src/pages/Help.jsx for why. What remains here
 * serves the Signals screen, where the model NARRATES indicators that are
 * computed locally, and where a local narrator (lib/localOutlook.js) takes
 * over whenever no model is configured. That distinction matters: the model
 * is optional colour on top of real analysis, never the source of a fact
 * about someone's money.
 */

/**
 * Resolution order for every AI call:
 *   1. Our backend  — key stays server-side, responses cached, news grounding.
 *   2. Direct Gemini — key ships in the app; only used when no backend exists,
 *      because a dead feature is worse for users than an app-restricted key.
 *
 * `aiStatus()` reports which one is live so the UI can explain itself instead
 * of silently doing nothing.
 */

let cachedStatus = null;
let cachedStatusAt = 0;

/* Session cache of the status probe, so a reload inside the same tab does not
   re-ask. The server now marks the payload cacheable for a minute, so even the
   uncached path is a CDN hit. */
const STATUS_KEY = 'fbt-ai-status-v2';

const statusKey = (lang) => `${STATUS_KEY}:${lang || 'fa'}`;

function readStatusCache(lang) {
  try {
    const raw = sessionStorage.getItem(statusKey(lang));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (!Number.isFinite(Number(parsed.at)) || Date.now() - Number(parsed.at) > 5 * 60_000) return null;
    return parsed.data ?? null;
  } catch {
    return null;
  }
}

function writeStatusCache(data, lang) {
  try {
    sessionStorage.setItem(statusKey(lang), JSON.stringify({ at: Date.now(), data }));
  } catch { /* private mode */ }
}

export function aiOffering(kind, lang = 'fa') {
  const data = cachedStatus ?? readStatusCache(lang);
  if (!data?.offerings || typeof data.offerings !== 'object') return true;
  const value = data.offerings[kind];
  return value === undefined ? true : Boolean(value);
}

export async function aiStatus(force = false, lang = 'fa') {
  const transientExpired = cachedStatus && (cachedStatus.mode === 'local' || cachedStatus.mode === 'off') && (Date.now() - cachedStatusAt > 15_000);
  if (cachedStatus && !force && !transientExpired) return cachedStatus;
  if (!force) {
    const stored = readStatusCache(lang);
    if (stored && stored.mode === 'server') {
      cachedStatus = stored;
      cachedStatusAt = Date.now();
      return cachedStatus;
    }
  }

  // Probe the backend with an ample timeout for cold serverless starts.
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 12000);
    const res = await fetch(`${API_BASE()}/ai/status?lang=${encodeURIComponent(lang || 'fa')}`, { signal: ctrl.signal });
    clearTimeout(t);
    if (res.ok) {
      const data = await res.json();
      if (data?.enabled) {
        cachedStatus = { ...data, mode: 'server' };
        cachedStatusAt = Date.now();
        writeStatusCache(cachedStatus, lang);
        return cachedStatus;
      }
      cachedStatus = { enabled: false, mode: 'off', offerings: data?.offerings ?? { brief: false, outlook: false }, fleet: data?.fleet ?? null };
      cachedStatusAt = Date.now();
      writeStatusCache(cachedStatus, lang);
      return cachedStatus;
    }
  } catch {
    /* no backend reachable — fall through to the direct path */
  }

  cachedStatus = directGeminiAvailable()
    ? { enabled: true, news: false, mode: 'direct' }
    : { enabled: true, news: false, mode: 'local' };
  cachedStatusAt = Date.now();
  return cachedStatus;
}

async function viaServerOr(directFn, path, payload, { force = false } = {}) {
  const status = await aiStatus(force, payload?.lang || 'fa');
  if (status.mode === 'server' || force) {
    try {
      return await post(path, payload);
    } catch (e) {
      if (!directGeminiAvailable()) throw e;
    }
  }
  if (!directGeminiAvailable()) throw new Error('AI_NOT_CONFIGURED');
  return directFn(payload);
}

const labelEngine = (res) => {
  const degraded = Boolean(res?.degraded) || res?.engine === 'internal-rules';
  return {
    ...res,
    source: degraded ? 'rules' : (res.source ?? 'model'),
    degraded,
    provider: degraded ? null : (res.provider ?? null),
    providerName: degraded ? null : (res.providerName ?? res.provider ?? null),
    model: degraded ? null : (res.model ?? null)
  };
};

export async function getOutlook(payload, { force = false } = {}) {
  try {
    if (!force && !aiOffering('outlook', payload?.lang) && !directGeminiAvailable()) {
      return localOutlook({
        analysis: payload?.analysis,
        coin: { symbol: payload?.symbol, name: payload?.name, ...payload?.coin },
        lang: payload?.lang,
        days: payload?.days ?? 7
      });
    }
    const res = await viaServerOr(directOutlook, '/ai/outlook', payload, { force });
    if (res?.summary) return labelEngine(res);
  } catch {
    /* fall through to the local narrator */
  }
  return localOutlook({
    analysis: payload?.analysis,
    coin: { symbol: payload?.symbol, name: payload?.name, ...payload?.coin },
    lang: payload?.lang,
    days: payload?.days ?? 7
  });
}

export async function getMarketBrief(payload, { force = false } = {}) {
  try {
    if (!force && !aiOffering('brief', payload?.lang) && !directGeminiAvailable()) {
      return localBrief({ global: payload?.global, top: payload?.top, lang: payload?.lang });
    }
    const res = await viaServerOr(directBrief, '/ai/brief', payload, { force });
    if (res?.summary) return labelEngine(res);
  } catch {
    /* fall through */
  }
  return localBrief({ global: payload?.global, top: payload?.top, lang: payload?.lang });
}
