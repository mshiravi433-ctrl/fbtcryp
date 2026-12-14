/** No Node SQLite dependency in the shared/serverless graph. Bound at Node boot. */
let configured = null, lastError = false;
export function configureIntentAiPersistence(backend) { configured = backend; lastError = false; }
export const intentAiPersistenceActive = () => Boolean(configured || process.env.INTENT_AI_DB);
export function intentAiPersistenceStatus() {
  return { mode: intentAiPersistenceActive() ? 'sqlite-scoped' : 'legacy-kv', durable: Boolean(configured?.durable) && !lastError,
    error: lastError ? 'INTENT_AI_STORAGE_UNAVAILABLE' : null, scope: 'legacy-intent-summary-and-workflows', financialStoreDurable: false };
}
export function intentAiPersistenceBackend() {
  if (!configured?.durable) throw Object.assign(new Error('INTENT_AI_STORAGE_UNAVAILABLE'), { code: 'INTENT_AI_STORAGE_UNAVAILABLE', status: 503 });
  return new Proxy(configured, { get(target, name) {
    const value = target[name];
    if (typeof value !== 'function') return value;
    return (...args) => {
      try { const result = value.apply(target,args); lastError = false; return result; }
      catch(e) { if (!e.status || e.status >= 500) lastError = true; throw e; }
    };
  } });
}
// Deliberately exact: financial keys, caches, learning and IP-shared rows are excluded.
export function isIntentAiDurableKey(key) {
  return /^ai:(?:memory|pending|automations|research-agenda):v1:(?:dev:[a-f0-9]{32}|tg:[0-9]{1,24})$/.test(String(key));
}
