import { apiBase } from './apiBase.js';
import { missionDeviceId } from './missionControlClient.js';

const invalid = () => new Error('WORK_RESPONSE_INVALID');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const statuses = new Set(['Pending', 'Planning', 'Running', 'Waiting Approval', 'Paused', 'Completed', 'Failed', 'Cancelled']);
const identifier = value => typeof value === 'string' && value.length > 0 && value.length <= 100;
const planShape = plan => object(plan) && typeof plan.goal === 'string' && /^[a-f0-9]{64}$/.test(plan.planDigest) && Array.isArray(plan.steps) && plan.steps.length > 0 && plan.steps.length <= 16 && plan.steps.every(step => object(step) && identifier(step.id) && typeof step.label === 'string' && typeof step.toolId === 'string');
const turnShape = out => {
  if (typeof out.handled !== 'boolean') return false;
  if (!out.handled) return true;
  const work = out.agentWork;
  if (typeof out.content !== 'string' || !object(work)) return false;
  if (work.kind === 'plan') return planShape(work.plan);
  if (work.kind === 'clarify') return typeof work.pendingGoal === 'string';
  if (work.kind === 'unavailable') return typeof work.goal === 'string';
  if (work.kind === 'control') return identifier(work.missionId) && ['pause', 'resume', 'cancel'].includes(work.action) && Number.isInteger(work.version);
  if (work.kind === 'reference') return identifier(work.missionId);
  return work.kind === 'refused';
};
const missionReceipt = (value, id) => object(value?.mission) && identifier(value.mission.id) && typeof value.mission.goal === 'string' && (!id || value.mission.id === id) && statuses.has(value.mission.status);
async function call(path, { body, signal, valid = () => true } = {}) {
  signal?.throwIfAborted();
  const ctrl = new AbortController();
  let timer, cancel;
  const interrupted = new Promise((_, reject) => {
    cancel = () => { ctrl.abort(); reject(new Error('ABORTED')); };
    timer = setTimeout(() => { ctrl.abort(); reject(new Error('WORK_REQUEST_TIMEOUT')); }, 15000);
    signal?.addEventListener('abort', cancel, { once: true });
  });
  const request = async () => {
    const res = await fetch(`${apiBase()}/fbt-brain${path}`, { method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store', signal: ctrl.signal,
      headers: { accept: 'application/json', 'x-fbt-mission-device': missionDeviceId(), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    if (ctrl.signal.aborted) throw new Error('ABORTED');
    let json;
    try { json = await res.json(); }
    catch { throw res.ok ? invalid() : new Error(`HTTP_${res.status}`); }
    if (ctrl.signal.aborted) throw new Error('ABORTED');
    if (!res.ok || json?.ok === false) {
      const code = typeof json?.code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(json.code) ? json.code : `HTTP_${res.status}`;
      throw Object.assign(new Error(code), { code });
    }
    if (!object(json) || !valid(json)) throw invalid();
    return json;
  };
  try { return await Promise.race([request(), interrupted]); }
  finally { clearTimeout(timer); signal?.removeEventListener('abort', cancel); ctrl.abort(); }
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
  turn: (message, locale, context, signal) => call('/work/turn', { body: { message, locale, context: context ? { missionId: context.missionId, pendingGoal: context.pendingGoal } : null }, signal, valid: turnShape }),
  list: signal => call('/work', { signal, valid: out => typeof out.available === 'boolean' && Array.isArray(out.missions) && out.missions.every(mission => missionReceipt({ mission })) }),
  preview: (goal, locale, signal) => call('/work/preview', { body: { goal, locale }, signal, valid: out => planShape(out.plan) && out.plan.goal === goal.trim() }),
  async start(plan, signal) {
    const key = retryKey(plan.planDigest);
    const result = await call('/work', { body: { goal: plan.goal, locale: plan.locale, planDigest: plan.planDigest, idempotencyKey: key.id }, signal, valid: out => missionReceipt(out) && out.mission.goal === plan.goal });
    try { sessionStorage.removeItem(key.storageKey); } catch { /* The known receipt remains authoritative. */ }
    return result;
  },
  detail: (id, signal) => call(`/tasks/${encodeURIComponent(id)}`, { signal, valid: out => missionReceipt(out, id) && Array.isArray(out.tasks) && out.tasks.every(task => object(task) && identifier(task.id) && typeof task.status === 'string') && Array.isArray(out.evidence) && out.evidence.every(row => object(row) && identifier(row.id)) }),
  command(id, action, version, signal) {
    if (!['pause', 'resume', 'cancel'].includes(action)) throw new Error('UNKNOWN_COMMAND');
    return call(`/tasks/${encodeURIComponent(id)}/${action}`, { body: { version }, signal, valid: out => missionReceipt(out, id) });
  }
};
