/**
 * EXTERNAL AGENT HUB — browser client.
 * ---------------------------------------------------------------------------
 * Same conventions as `src/lib/aiIntentClient.js`: relative URLs through
 * `apiBase()` (so the APK and the web preview both work), the device identity
 * header the rest of the AI surface already uses, a timeout on every call, and
 * FAIL-CLOSED results — no fallback catalogue, no cached "demo" agent, no
 * invented task. If the server says unavailable, the UI says unavailable.
 *
 * The base path is `/ai/agent-hub` — NOT `/ai/agents`, which belongs to the
 * command-center roster. See server/agentHub/router.js for the full map.
 */
import { apiBase } from '../../apiBase.js';

const TIMEOUT_MS = 15_000;
const DEVICE_KEY = 'fbt.ai.device.v1';

function deviceScope() {
  try {
    if (typeof window === 'undefined') return '';
    let id = window.localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
      window.localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return '';
  }
}

const base = () => {
  try {
    return (typeof apiBase === 'function' ? apiBase() : '') || '/api';
  } catch {
    return '/api';
  }
};

async function call(path, { method = 'GET', body = null, timeout = TIMEOUT_MS, headers = {} } = {}) {
  const ctrl = new AbortController();
  let timer;
  const deadline = new Promise(resolve => {
    timer = setTimeout(() => { ctrl.abort(); resolve({ ok: false, status: 0, code: 'TIMEOUT' }); }, timeout);
  });
  const device = deviceScope();
  try {
    return await Promise.race([deadline, (async () => {
      const res = await fetch(`${base()}/ai/agent-hub${path}`, {
        method, signal: ctrl.signal,
        headers: {
          accept: 'application/json',
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(device ? { 'x-fbt-device': device } : {}), ...headers
        },
        body: body ? JSON.stringify(body) : undefined
      });
      const text = await res.text();
      let json;
      try { json = JSON.parse(text); } catch { return { ok: false, status: res.status, code: 'INVALID_RESPONSE' }; }
      if (!json || typeof json !== 'object' || Array.isArray(json) || (res.ok && json.ok !== true)) return { ok: false, status: res.status, code: 'INVALID_RESPONSE' };
      return { ...json, ok: res.ok && json.ok === true, status: res.status };
    })()]);
  } catch (err) {
    // A native fetch implementation can echo its arguments in an exception.
    // Never return such messages from credential-bearing requests.
    return { ok: false, status: 0, code: err?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_UNAVAILABLE' };
  } finally { clearTimeout(timer); }

}

/** A key that is unique per user intent — regenerated when the form is edited. */
export function newIdempotencyKey(prefix = 'hub') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export const getCatalog = () => call('/catalog');

/* One cached read for the CHROME (the agents-tab switch asks "is anything
   available?" without opening the panel). In-flight requests are shared, so
   opening the tab does not fire two catalogues. 60 s is short enough that a
   kill switch still lands quickly, long enough that tab-hopping is free. */
let catalogCache = { at: 0, value: null, promise: null };
export async function getCatalogCached(ttlMs = 60_000) {
  const now = Date.now();
  if (catalogCache.value && now - catalogCache.at < ttlMs) return catalogCache.value;
  if (catalogCache.promise) return catalogCache.promise;
  catalogCache.promise = getCatalog()
    .then((out) => {
      catalogCache = { at: Date.now(), value: out, promise: null };
      return out;
    })
    .catch((error) => {
      catalogCache.promise = null;
      throw error;
    });
  return catalogCache.promise;
}
/** Called by the panel after a real read so the badge and the list agree. */
export function primeCatalogCache(out) {
  if (out && typeof out === 'object') catalogCache = { at: Date.now(), value: out, promise: null };
}
/** Test hook. */
export function _resetCatalogCache() {
  catalogCache = { at: 0, value: null, promise: null };
}
export const getAgent = (agentId) => call(`/agents/${encodeURIComponent(agentId)}`);
export const listTasks = (limit = 30) => call(`/tasks?limit=${Number(limit) || 30}`);
export const getTask = (taskId) => call(`/tasks/${encodeURIComponent(taskId)}`);

export const createTask = ({ agentId, taskText, categories, context, nativeDataApproved = false, nativeDataSources = null, termsVersion = null, privacyVersion = null, idempotencyKey }) => {
  const consent = { approved: true, categories, nativeDataApproved: nativeDataApproved === true, termsVersion, privacyVersion };
  if (Array.isArray(nativeDataSources)) {
    consent.nativeDataSources = [...new Set(nativeDataSources.map((source) => String(source).trim().slice(0, 80)).filter(Boolean))].slice(0, 8);
  }
  return call(`/agents/${encodeURIComponent(agentId)}/tasks`, {
    method: 'POST',
    timeout: 45_000,
    headers: { 'idempotency-key': String(idempotencyKey || newIdempotencyKey()) },
    body: { taskText, context: context || {}, consent }
  });
};

export const cancelTask = (taskId) => call(`/tasks/${encodeURIComponent(taskId)}/cancel`, { method: 'POST', body: {} });

/* The user's own A2A sources. The URL is validated on the server — this is a
   transport call, not a place to decide whether an address is safe. */
export const listSources = () => call('/sources');
export const addSource = ({ cardUrl, label = '' }) =>
  call('/sources', { method: 'POST', timeout: 30_000, body: { cardUrl, label } });
export const removeSource = (sourceId) => call(`/sources/${encodeURIComponent(sourceId)}`, { method: 'DELETE' });

export const listConnections = () => call('/connections');
/* The user's own key for the user's own A2A agent. Sent once, sealed
   server-side, never returned. The value is not kept in any client store. */
export const saveSourceCredential = (sourceId, { secret, headerName = 'authorization', scheme = 'bearer' }) =>
  call(`/sources/${encodeURIComponent(sourceId)}/credential`, {
    method: 'POST',
    body: { secret, headerName, scheme },
    timeout: 20_000
  });
export const removeSourceCredential = (sourceId) =>
  call(`/sources/${encodeURIComponent(sourceId)}/credential`, { method: 'DELETE' });
export const startConnection = (providerId) => call(`/providers/${encodeURIComponent(providerId)}/connections/start`, { method: 'POST', body: {} });
export const revokeConnection = (connectionId) => call(`/connections/${encodeURIComponent(connectionId)}`, { method: 'DELETE' });

/* ── third-party seats (BYO key bridges) ────────────────────────────────────
   The directory's external providers have their own API. A key the user pastes
   is verified against the vendor's own host on the server, sealed there, and
   never sent back to this file. `askProviderKey` is the two-way half: one
   domain question, one answer, with the provider named. */
export const listProviderKeys = () => call('/provider-keys');
export const connectProviderKey = (providerId, secret) =>
  call(`/provider-keys/${encodeURIComponent(providerId)}/connect`, {
    method: 'POST',
    body: { secret },
    timeout: 25_000
  });
export const removeProviderKey = (providerId) =>
  call(`/provider-keys/${encodeURIComponent(providerId)}`, { method: 'DELETE' });
export const askProviderKey = (providerId, { question, context = '' } = {}) =>
  call(`/provider-keys/${encodeURIComponent(providerId)}/ask`, {
    method: 'POST',
    body: { question, context },
    timeout: 35_000
  });

/** Proposal-only completion with the sealed key; never receives a wallet key. */
export const analyzeProviderTrade = (providerId, analysis) =>
  call(`/provider-keys/${encodeURIComponent(providerId)}/trade-analysis`, {
    method: 'POST', body: { analysis }, timeout: 35_000
  });
