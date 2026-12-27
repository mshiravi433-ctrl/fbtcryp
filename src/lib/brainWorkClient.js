import { apiBase } from './apiBase.js';
import { missionDeviceId } from './missionControlClient.js';

async function call(path, { body, signal } = {}) {
  signal?.throwIfAborted();
  const ctrl = new AbortController(), abort = () => ctrl.abort();
  const timeout = setTimeout(abort, 15000);
  signal?.addEventListener('abort', abort, { once: true });
  try {
    const res = await fetch(`${apiBase()}/fbt-brain${path}`, { method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store', signal: ctrl.signal,
      headers: { accept: 'application/json', 'x-fbt-mission-device': missionDeviceId(), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    const json = await res.json();
    if (!res.ok || json.ok === false) throw Object.assign(new Error(json.code || `HTTP_${res.status}`), { code: json.code });
    return json;
  } finally { clearTimeout(timeout); signal?.removeEventListener('abort', abort); }
}
function retryKey(digest) {
  try {
    const storageKey = `fbt.work.retry.${missionDeviceId()}.${digest}`;
    let id = sessionStorage.getItem(storageKey);
    if (!id) { id = crypto.randomUUID(); sessionStorage.setItem(storageKey, id); }
    return { id, storageKey };
  } catch { throw new Error('SECURE_TASK_STORAGE_REQUIRED'); }
}
export const workApi = {
  turn: (message, locale, context, signal) => call('/work/turn', { body: { message, locale, context: context ? { missionId: context.missionId, pendingGoal: context.pendingGoal } : null }, signal }),
  list: signal => call('/work', { signal }),
  preview: (goal, locale, signal) => call('/work/preview', { body: { goal, locale }, signal }),
  async start(plan, signal) {
    const key = retryKey(plan.planDigest);
    const result = await call('/work', { body: { goal: plan.goal, locale: plan.locale, planDigest: plan.planDigest, idempotencyKey: key.id }, signal });
    try { sessionStorage.removeItem(key.storageKey); } catch { /* The known receipt remains authoritative. */ }
    return result;
  },
  detail: (id, signal) => call(`/tasks/${encodeURIComponent(id)}`, { signal }),
  command(id, action, version, signal) {
    if (!['pause', 'resume', 'cancel'].includes(action)) throw new Error('UNKNOWN_COMMAND');
    return call(`/tasks/${encodeURIComponent(id)}/${action}`, { body: { version }, signal });
  }
};
