/** Single-host SQLite for an explicit allowlist of legacy Intent AI keys.
 * Never used as a financial store, idempotency lock or approval authority.
 * Personal summaries need their own explicit consent; workflows are separate.
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { dirname } from 'node:path';

const DAY = 86400000;
const fail = (code, status = 503) => { throw Object.assign(new Error(code), { code, status }); };
export function intentAiKey(key) {
  const match = /^ai:(memory|pending|automations|research-agenda):v1:((?:dev:[a-f0-9]{32}|tg:[0-9]{1,24}))$/.exec(String(key));
  return match ? { kind: match[1], owner: match[2] } : null;
}
const validOwner = owner => /^(?:dev:[a-f0-9]{32}|tg:[0-9]{1,24})$/.test(String(owner));
const initial = () => ({ schema: 'fbt.intent-memory-policy.v1', enabled: false, revision: 0, retentionDays: 30 });
export function createIntentAiPersistence({ path, now = Date.now } = {}) {
  if (!path || path === ':memory:') fail('INTENT_AI_DURABLE_PATH_REQUIRED');
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path); chmodSync(path, 0o600);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS intent_ai_kv(key TEXT PRIMARY KEY, payload TEXT NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS intent_ai_memory_policy(owner TEXT PRIMARY KEY, payload TEXT NOT NULL, revision INTEGER NOT NULL);`);
  let closed = false;
  const policy = owner => {
    if (!validOwner(owner)) fail('INTENT_MEMORY_IDENTITY_REQUIRED', 401);
    const row = db.prepare('SELECT payload FROM intent_ai_memory_policy WHERE owner=?').get(owner);
    const p = row ? JSON.parse(row.payload) : initial();
    if (p.schema !== 'fbt.intent-memory-policy.v1' || typeof p.enabled !== 'boolean' || !Number.isSafeInteger(p.revision) || p.revision < 0
      || !Number.isInteger(p.retentionDays) || p.retentionDays < 1 || p.retentionDays > 365) fail('INTENT_MEMORY_POLICY_INVALID');
    return p;
  };
  const backend = {
    get durable() { return !closed; },
    getPolicy: policy,
    setPolicy(owner, body) {
      if (!body || Object.keys(body).some(k => !['enabled','retentionDays','revision','confirm'].includes(k)) || typeof body.enabled !== 'boolean'
        || !Number.isInteger(body.retentionDays) || body.retentionDays < 1 || body.retentionDays > 365
        || body.confirm !== 'UPDATE_INTENT_MEMORY_CONSENT') fail('INTENT_MEMORY_EXPLICIT_CONSENT_REQUIRED', 400);
      db.exec('BEGIN IMMEDIATE');
      try {
        const old = policy(owner);
        if (body.revision !== old.revision) fail('INTENT_MEMORY_POLICY_CONFLICT', 409);
        const next = { ...old, enabled: body.enabled, retentionDays: body.retentionDays, revision: old.revision + 1 };
        // Delete before changing consent, including re-opt-in: no old row resurrection.
        db.prepare('DELETE FROM intent_ai_kv WHERE key=?').run(`ai:memory:v1:${owner}`);
        db.prepare('INSERT INTO intent_ai_memory_policy VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload,revision=excluded.revision')
          .run(owner, JSON.stringify(next), next.revision);
        db.exec('COMMIT'); return next;
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    forget(owner, body) {
      if (body?.confirm !== 'DELETE_INTENT_MEMORY' || Object.keys(body).some(k => !['confirm','revision'].includes(k))) fail('INTENT_MEMORY_DELETE_CONFIRM_REQUIRED', 400);
      return backend.setPolicy(owner, { enabled: false, retentionDays: policy(owner).retentionDays, revision: body.revision, confirm: 'UPDATE_INTENT_MEMORY_CONSENT' });
    },
    get(key, fallback = null) {
      const scope = intentAiKey(key); if (!scope) fail('INTENT_AI_KEY_NOT_ALLOWED', 400);
      if (scope.kind === 'memory' && !policy(scope.owner).enabled) return fallback;
      const row = db.prepare('SELECT payload,expires_at FROM intent_ai_kv WHERE key=?').get(key);
      if (!row) return fallback;
      if (row.expires_at <= now()) { db.prepare('DELETE FROM intent_ai_kv WHERE key=?').run(key); return fallback; }
      return JSON.parse(row.payload);
    },
    set(key, value, ttlMs = 30 * DAY, { expectedRevision } = {}) {
      const scope = intentAiKey(key); if (!scope) fail('INTENT_AI_KEY_NOT_ALLOWED', 400);
      const p = scope.kind === 'memory' ? policy(scope.owner) : null;
      if (p && !p.enabled) fail('INTENT_MEMORY_CONSENT_REQUIRED', 403);
      if (p && expectedRevision !== p.revision) fail('INTENT_MEMORY_POLICY_CONFLICT', 409);
      const payload = JSON.stringify(value, (_k,v) => typeof v === 'bigint' ? v.toString() : v);
      if (typeof payload !== 'string' || Buffer.byteLength(payload) > 256 * 1024) fail('INTENT_AI_VALUE_TOO_LARGE', 400);
      if (!Number.isSafeInteger(ttlMs) || ttlMs <= 0) fail('INTENT_AI_TTL_REQUIRED', 400);
      db.prepare('DELETE FROM intent_ai_kv WHERE expires_at<=?').run(now());
      db.prepare('INSERT INTO intent_ai_kv VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,expires_at=excluded.expires_at')
        .run(key, payload, now() + Math.min(ttlMs, (p?.retentionDays || 30) * DAY));
      return value;
    },
    close() { if (!closed) { db.close(); closed = true; } }
  };
  return backend;
}
