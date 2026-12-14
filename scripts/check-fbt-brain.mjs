#!/usr/bin/env node
/** Local deployment doctor. No network, inference, wallet calls or real DB writes.
 * --probe-storage explicitly permits disposable files in each DB directory.
 * A successful probe is NOT evidence that hosting storage survives redeploys.
 */
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { parse } from 'dotenv';

const probeCode = `import { DatabaseSync } from 'node:sqlite';
const [path, mode] = process.argv.slice(1); const db = new DatabaseSync(path, {readOnly: mode === 'read'});
if(mode === 'write') { db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE probe(value TEXT); INSERT INTO probe VALUES('restart-check')"); }
else if(db.prepare('SELECT value FROM probe').get()?.value !== 'restart-check') process.exitCode = 1;
db.close();`;
export async function checkBrainDeployment({ env = process.env, cwd = process.cwd(), probeStorage = false } = {}) {
  const envPath = resolve(cwd, '.env');
  const config = { ...(existsSync(envPath) ? parse(readFileSync(envPath)) : {}), ...env };
  const checks = [];
  const add = (id, ok, code) => checks.push({ id, ok: Boolean(ok), code: ok ? 'OK' : code });
  const [major, minor] = process.versions.node.split('.').map(Number);
  add('nodeSqlite', major > 22 || major === 22 && minor >= 13, 'NODE_SQLITE_UPGRADE_REQUIRED');
  add('workerEnabled', config.MISSION_CONTROL_ENABLED === '1', 'MISSION_CONTROL_DISABLED');
  add('ownerSecret', String(config.MISSION_CONTROL_SECRET || '').length >= 32, 'MISSION_SECRET_NOT_CONFIGURED');
  let DatabaseSync;
  try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* reported as a failed check */ }
  const dbs = [
    ['memoryDatabase', config.FBT_BRAIN_DB, ['brain_snapshots', 'brain_memory_policy']],
    ['missionDatabase', config.MISSION_CONTROL_DB, ['missions', 'tasks', 'evidence', 'predictions', 'prediction_contracts', 'prediction_outcomes']],
  ];
  const directories = new Set();
  for (const [id, configured, tables] of dbs) {
    if (!configured || configured === ':memory:') { add(id, false, 'DURABLE_DB_PATH_REQUIRED'); continue; }
    const path = resolve(cwd, configured); directories.add(dirname(path));
    if (!existsSync(path)) { add(id, false, 'DATABASE_NOT_INITIALIZED'); continue; }
    let db;
    try {
      if (!DatabaseSync) throw new Error('SQLITE_UNAVAILABLE');
      db = new DatabaseSync(path, { readOnly: true });
      const integrity = db.prepare('PRAGMA quick_check').all();
      const present = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name));
      const ok = integrity.length === 1 && Object.values(integrity[0])[0] === 'ok' && tables.every(t => present.has(t));
      add(id, ok, 'DATABASE_SCHEMA_OR_INTEGRITY_FAILED');
    } catch { add(id, false, 'DATABASE_READ_FAILED'); }
    finally { db?.close(); }
  }
  if (probeStorage) {
    let ok = directories.size > 0;
    for (const directory of directories) {
      let dir;
      try {
        dir = mkdtempSync(join(directory, '.fbt-storage-probe-'));
        for (const mode of ['write', 'read']) {
          const result = spawnSync(process.execPath, ['--input-type=module', '-e', probeCode, join(dir, 'probe.db'), mode], { timeout: 10000, encoding: 'utf8', env: { PATH: process.env.PATH } });
          if (result.status !== 0) ok = false;
        }
      } catch { ok = false; }
      finally { if (dir) rmSync(dir, { recursive: true, force: true }); }
    }
    add('storageProcessReopen', ok, 'STORAGE_PROCESS_REOPEN_FAILED');
  }
  return { schema: 'fbt.brain.deployment-check.v1', scope: 'local-offline',
    ok: checks.every(c => c.ok), checks, storageProbeRequested: probeStorage,
    workerLivenessVerified: false, liveProvidersVerified: false, productionVerified: false,
    externalVerificationRequired: ['running-worker-status', 'volume-survives-redeploy', 'backup-restore', 'live-provider-quality'],
    financialSigningEnabled: false };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.some(a => a !== '--probe-storage')) {
    console.error('Usage: node scripts/check-fbt-brain.mjs [--probe-storage]'); process.exitCode = 2;
  } else {
    try {
      const report = await checkBrainDeployment({ probeStorage: args.includes('--probe-storage') });
      console.log(JSON.stringify(report, null, 2)); if (!report.ok) process.exitCode = 1;
    } catch { console.error('FBT_BRAIN_CHECK_FAILED'); process.exitCode = 1; }
  }
}
