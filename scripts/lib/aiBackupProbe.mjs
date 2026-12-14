/** Explicit local backup/restore rehearsal. WAL-consistent snapshots, private temp files.
 * Never overwrites the source databases; does NOT prove off-host disaster recovery.
 */
import { mkdtempSync, copyFileSync, chmodSync, rmSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
const readProbe = `import {DatabaseSync} from 'node:sqlite';
const db=new DatabaseSync(process.argv[1],{readOnly:true});
if(db.prepare('PRAGMA quick_check').get().quick_check!=='ok')process.exitCode=1;
if(!db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table'").get().n)process.exitCode=1;
db.close();`;
export async function probeAiBackups({ env = process.env, cwd = process.cwd() } = {}) {
  const { DatabaseSync } = await import('node:sqlite');
  const checks = [];
  for (const key of ['FBT_BRAIN_DB','MISSION_CONTROL_DB','INTENT_AI_DB']) {
    let dir, db, ok = false;
    try {
      if (!env[key] || env[key] === ':memory:') throw new Error('NO_DURABLE_PATH');
      const source = resolve(cwd, env[key]);
      dir = mkdtempSync(join(dirname(source), '.fbt-backup-probe-')); chmodSync(dir,0o700);
      const backup = join(dir,'snapshot.sqlite'), restored = join(dir,'restored.sqlite');
      db = new DatabaseSync(source,{readOnly:true});
      db.exec('PRAGMA busy_timeout=5000');
      db.prepare('VACUUM INTO ?').run(backup); db.close(); db = null;
      chmodSync(backup,0o600); copyFileSync(backup,restored); chmodSync(restored,0o600);
      const result = spawnSync(process.execPath,['--input-type=module','-e',readProbe,restored],{timeout:10000,encoding:'utf8',env:{PATH:process.env.PATH}});
      const digest = file => createHash('sha256').update(readFileSync(file)).digest('hex');
      ok = result.status === 0 && digest(backup) === digest(restored);
    } catch { /* no filesystem paths or private rows in output */ }
    finally { db?.close(); if(dir)rmSync(dir,{recursive:true,force:true}); }
    checks.push({id:key,ok,code:ok?'OK':'BACKUP_RESTORE_REHEARSAL_FAILED'});
  }
  return {ok:checks.every(c=>c.ok),checks,scope:'disposable-local-restored-copy',offHostRecoveryVerified:false,volumeSurvivesRedeployVerified:false};
}
