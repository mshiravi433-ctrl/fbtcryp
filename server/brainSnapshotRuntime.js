/** Lazy persistence binding: no SQLite import in the serverless AI graph. */
let configured = null, sqlitePromise = null, lastError = null, loaded = null;
/** Call at Node boot BEFORE accepting requests; serverless does not enable local SQLite by default. */
export function configureBrainPersistence(persistence) { configured = persistence; sqlitePromise = null; loaded = null; lastError = null; }
async function backend() {
  if (configured) return configured;
  if (process.env.FBT_BRAIN_DB) {
    if (!sqlitePromise) sqlitePromise = Promise.resolve().then(() => import('./brainPersistence.js').then(m => { loaded = m.createBrainPersistence({ path: process.env.FBT_BRAIN_DB }); return loaded; }));
    return sqlitePromise;
  }
  return null;
}
export function brainPersistenceStatus() {
  return { mode: configured || process.env.FBT_BRAIN_DB ? 'sqlite-single-writer' : 'legacy-kv', durable: Boolean(configured?.durable || loaded?.durable) && !lastError, error: lastError };
}
export function brainSnapshotPersistence(namespace, legacy) {
  return {
    get strict() { return Boolean(configured || process.env.FBT_BRAIN_DB); },
    async load() {
      try {
        const p = await backend();
        if (!p) return legacy.load();
        const existing = p.load(namespace);
        if (existing !== null || p.has?.(namespace)) return existing;
        // One-time import: do not strand already persisted Blob/KV conversations
        // when a Node deployment first enables its local durable volume.
        const previous = await legacy.load();
        p.save(namespace, previous ?? null);
        return previous;
      }
      catch (e) { lastError = String(e.code || e.message).slice(0, 100); throw e; }
    },
    async save(value) {
      try { const p = await backend(); return p ? p.save(namespace, value) : legacy.save(value); }
      catch (e) { lastError = String(e.code || e.message).slice(0, 100); throw e; }
    }
  };
}

/** Policy/tombstones are separate from snapshots: restoring an old memory
 * snapshot cannot overwrite current consent or deletion cutoffs. */
export function brainMemoryGovernance() {
  return {
    async load(owner) { const p = await backend(); return p?.loadMemoryPolicy ? p.loadMemoryPolicy(owner) : null; },
    async save(owner, policy, revision) {
      const p = await backend();
      if (!p?.durable || !p.saveMemoryPolicy) throw Object.assign(new Error('DURABLE_MEMORY_GOVERNANCE_REQUIRED'), { code: 'DURABLE_MEMORY_GOVERNANCE_REQUIRED', status: 503 });
      p.saveMemoryPolicy(owner, policy, revision);
    }
  };
}
