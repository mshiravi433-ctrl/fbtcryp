import { apiBase } from './apiBase.js';
import { missionDeviceId } from './missionControlClient.js';
async function call(action, body) {
  const response = await fetch(`${apiBase()}/fbt-brain/memory/${action}`, {
    method: body ? 'POST' : 'GET', credentials: 'same-origin', signal: AbortSignal.timeout(10000),
    headers: { accept: 'application/json', 'x-fbt-mission-device': missionDeviceId(), ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const value = await response.json();
  if (!response.ok || value.ok === false) throw new Error(value.code || value.error || 'MEMORY_REQUEST_FAILED');
  return value;
}
export const personalMemoryApi = { status: () => call('status'), profile: () => call('profile'), update: (action, body) => call(action, body) };
