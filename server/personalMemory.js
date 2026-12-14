/** Privacy boundary around the EXISTING SmartMemory engine, not a second memory.
 * All governed calls are serialized; internal nested SmartMemory calls use the
 * original object, avoiding re-entrant queue deadlocks. One Node writer only.
 */
const day = 86400000;
const fail = code => { throw Object.assign(new Error(code), { code, status: code.includes('CONFLICT') ? 409 : 400 }); };
const ownerOK = owner => { if (typeof owner !== 'string' || !owner.trim() || owner.startsWith('ip:') || owner.length > 180) fail('MEMORY_OWNER_REQUIRED'); };
const preferences = {
  language: v => ['fa', 'en'].includes(v),
  responseStyle: v => ['concise', 'balanced', 'detailed'].includes(v),
  riskTolerance: v => ['CONSERVATIVE', 'MODERATE', 'AGGRESSIVE'].includes(v),
  leveragePolicy: v => v === 'NO_LEVERAGE_SPOT_ONLY',
};
const initial = () => ({ schema: 'fbt.memory-policy.v1', enabled: false, revision: 0, retentionMs: 30 * day, deletedBefore: 0, deletedPreferences: {} });
const empty = { ok: true, disabled: true, rows: [], goals: [], preferences: [], preferencesMap: {}, promptSummary: '', relevantConversations: [], hasRelevantContext: false };
export function governPersonalMemory(memory, { governance, now = Date.now }) {
  let tail = Promise.resolve();
  const serial = fn => { const next = tail.then(fn, fn); tail = next.catch(() => {}); return next; };
  const load = async owner => {
    ownerOK(owner); const p = await governance.load(owner) || initial();
    if (p.schema !== 'fbt.memory-policy.v1' || typeof p.enabled !== 'boolean' || !Number.isSafeInteger(p.revision)
      || !Number.isSafeInteger(p.retentionMs) || p.retentionMs < day || p.retentionMs > 365 * day
      || !Number.isSafeInteger(p.deletedBefore) || !p.deletedPreferences || typeof p.deletedPreferences !== 'object') fail('MEMORY_POLICY_INVALID');
    return p;
  };
  const save = async (owner, old, patch) => {
    const next = { ...old, ...patch, revision: old.revision + 1 };
    await governance.save(owner, next, old.revision); return next;
  };
  const metadata = p => ({ ...structuredClone(p), financialAuthority: false, scope: 'smart-memory-only', learningDeleted: false });
  const api = {};
  const writes = new Set(['rememberConversation', 'setGoal', 'setPreference', 'rememberDecision', 'rememberAgentPrivate', 'publishSharedMemory', 'recordExperience']);
  const reads = new Set(['recallConversations', 'getUserProfile', 'recallDecisions', 'semanticSearch', 'recallAgentPrivate', 'readSharedMemory', 'recallExperiences', 'contextualRecall', 'stats']);
  for (const [key, fn] of Object.entries(memory)) {
    if (typeof fn !== 'function' || !writes.has(key) && !reads.has(key)) { api[key] = fn; continue; }
    api[key] = (...args) => serial(async () => {
      const owner = typeof args[0] === 'string' ? args[0] : args[0]?.owner;
      const p = await load(owner);
      if (!p.enabled) return writes.has(key) ? { ok: false, error: 'MEMORY_CONSENT_REQUIRED' } : { ...structuredClone(empty), owner };
      await memory.enforceOwnerPolicy(owner, p);
      // A write at the deletion timestamp must not reintroduce deleted content.
      if (writes.has(key) && now() <= p.deletedBefore) return { ok: false, error: 'MEMORY_DELETION_CUTOFF' };
      const result = await fn.apply(memory, args);
      const after = await load(owner);
      await memory.enforceOwnerPolicy(owner, after);
      if (reads.has(key) && (!after.enabled || after.revision !== p.revision)) return { ...structuredClone(empty), owner };
      return result;
    });
  }
  api.importSnapshot = snapshot => serial(async () => {
    const out = await memory.importSnapshot(snapshot);
    const owners = new Set(Object.keys(snapshot?.profiles || {}));
    for (const collection of Object.values(snapshot?.vectorState?.collections || {})) for (const point of collection.points || []) {
      if (point.payload?.owner) owners.add(point.payload.owner);
    }
    for (const owner of owners) await memory.enforceOwnerPolicy(owner, await load(owner));
    return out;
  });
  api.getPrivacy = owner => serial(async () => metadata(await load(owner)));
  api.setPrivacy = (owner, body) => serial(async () => {
    if (!body || Object.keys(body).some(k => !['enabled', 'retentionDays', 'revision', 'confirm'].includes(k))
      || typeof body.enabled !== 'boolean' || !Number.isSafeInteger(body.retentionDays) || body.retentionDays < 1 || body.retentionDays > 365
      || body.confirm !== 'UPDATE_MEMORY_CONSENT') fail('MEMORY_EXPLICIT_CONSENT_REQUIRED');
    const p = await load(owner); if (body.revision !== p.revision) fail('MEMORY_POLICY_CONFLICT');
    // Opt-out also erases and advances a durable tombstone BEFORE vector I/O.
    const next = await save(owner, p, { enabled: body.enabled, retentionMs: body.retentionDays * day,
      deletedBefore: body.enabled && p.enabled ? p.deletedBefore : Math.max(p.deletedBefore, now()) });
    await memory.enforceOwnerPolicy(owner, next); return { ok: true, policy: metadata(next) };
  });
  api.forgetOwner = (owner, body) => serial(async () => {
    if (body?.confirm !== 'DELETE_SMART_MEMORY' || Object.keys(body).some(k => !['confirm', 'revision'].includes(k))) fail('MEMORY_DELETE_CONFIRM_REQUIRED');
    const p = await load(owner); if (body.revision !== p.revision) fail('MEMORY_POLICY_CONFLICT');
    const next = await save(owner, p, { enabled: false, deletedBefore: Math.max(now(), p.deletedBefore) });
    await memory.enforceOwnerPolicy(owner, next);
    return { ok: true, policy: metadata(next), deletedScope: 'smart-memory-vectors-and-profile', otherStoresDeleted: false };
  });
  api.editPreference = (owner, body) => serial(async () => {
    if (!body || Object.keys(body).some(k => !['key', 'value', 'revision'].includes(k)) || !Object.hasOwn(preferences, body.key) || !preferences[body.key](body.value)) fail('MEMORY_PREFERENCE_NOT_ALLOWED');
    const p = await load(owner); if (!p.enabled) fail('MEMORY_CONSENT_REQUIRED');
    if (body.revision !== p.revision) fail('MEMORY_POLICY_CONFLICT');
    if (now() <= Math.max(p.deletedBefore, p.deletedPreferences[body.key] || 0)) fail('MEMORY_DELETION_CUTOFF');
    await memory.enforceOwnerPolicy(owner, p);
    await save(owner, p, {}); // CAS prevents stale concurrent edits across callers.
    return memory.setPreference({ owner, key: body.key, value: body.value, provenance: 'USER_SAID', note: 'Explicit profile editor; context only, never execution authority' });
  });
  api.deletePreference = (owner, body) => serial(async () => {
    if (!body || Object.keys(body).some(k => !['key', 'revision', 'confirm'].includes(k)) || !Object.hasOwn(preferences, body.key) || body.confirm !== 'DELETE_PREFERENCE') fail('MEMORY_DELETE_CONFIRM_REQUIRED');
    const p = await load(owner); if (body.revision !== p.revision) fail('MEMORY_POLICY_CONFLICT');
    const next = await save(owner, p, { deletedPreferences: { ...p.deletedPreferences, [body.key]: now() } });
    await memory.enforceOwnerPolicy(owner, next); return { ok: true, policy: metadata(next) };
  });
  return api;
}
