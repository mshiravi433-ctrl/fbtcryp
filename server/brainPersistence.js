/** Single durable Node volume, separate namespaces for memory and evaluated learning.
 * Not a distributed store. Configured SQLite failures must not silently become RAM.
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { dirname } from 'node:path';

export function createBrainPersistence({ path } = {}) {
  if (!path || path === ':memory:') throw new Error('BRAIN_DURABLE_PATH_REQUIRED');
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  chmodSync(path, 0o600);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS brain_snapshots(namespace TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS brain_memory_policy(owner TEXT PRIMARY KEY,payload TEXT NOT NULL,revision INTEGER NOT NULL);`);
  let closed = false;
  const namespaces = new Set(['memory', 'learning']);
  const check = n => { if (!namespaces.has(n)) throw new Error('BRAIN_NAMESPACE_INVALID'); };
  return {
    get durable() { return !closed; },
    has(namespace) { check(namespace); return Boolean(db.prepare('SELECT 1 FROM brain_snapshots WHERE namespace=?').get(namespace)); },
    load(namespace) { check(namespace); const r = db.prepare('SELECT payload FROM brain_snapshots WHERE namespace=?').get(namespace); return r ? JSON.parse(r.payload) : null; },
    save(namespace, value) {
      check(namespace); const payload = JSON.stringify(value);
      if (Buffer.byteLength(payload) > 32 * 1024 * 1024) throw new Error('BRAIN_SNAPSHOT_TOO_LARGE');
      db.prepare('INSERT INTO brain_snapshots VALUES(?,?,?) ON CONFLICT(namespace) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at').run(namespace, payload, Date.now());
    },
    loadMemoryPolicy(owner) {
      const row = db.prepare('SELECT payload FROM brain_memory_policy WHERE owner=?').get(owner);
      return row ? JSON.parse(row.payload) : null;
    },
    saveMemoryPolicy(owner, policy, expectedRevision) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const row = db.prepare('SELECT revision FROM brain_memory_policy WHERE owner=?').get(owner);
        if ((row?.revision || 0) !== expectedRevision || policy.revision !== expectedRevision + 1) throw Object.assign(new Error('MEMORY_POLICY_CONFLICT'), { code: 'MEMORY_POLICY_CONFLICT', status: 409 });
        db.prepare('INSERT INTO brain_memory_policy VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload,revision=excluded.revision')
          .run(owner, JSON.stringify(policy), policy.revision);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    close() { if (!closed) { db.close(); closed = true; } }
  };
}
