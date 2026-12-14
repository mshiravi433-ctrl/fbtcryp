#!/usr/bin/env node
/** Offline whole-profile doctor. Reads actual SQLite schemas; no evidence fabrication. */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'dotenv';
import { inspectAiIntentConfiguration } from '../server/aiIntentConfiguration.js';
import { checkBrainDeployment } from './check-fbt-brain.mjs';

export async function checkAiIntent({ cwd = process.cwd(), env = process.env, probeStorage = false } = {}) {
  const path = resolve(cwd, '.env');
  const config = { ...(existsSync(path) ? parse(readFileSync(path)) : {}), ...env };
  const profile = inspectAiIntentConfiguration(config);
  const brain = await checkBrainDeployment({ cwd, env: config, probeStorage });
  const privateEnv = existsSync(path) && (statSync(path).mode & 0o077) === 0;
  let legacyOk = false;
  if (config.INTENT_AI_DB && config.INTENT_AI_DB !== ':memory:' && existsSync(resolve(cwd,config.INTENT_AI_DB))) {
    let db;
    try {
      const { DatabaseSync } = await import('node:sqlite');
      db = new DatabaseSync(resolve(cwd,config.INTENT_AI_DB), { readOnly: true });
      legacyOk = db.prepare('PRAGMA quick_check').get().quick_check === 'ok'
        && ['intent_ai_kv','intent_ai_memory_policy'].every(name => db.prepare('SELECT 1 FROM sqlite_master WHERE type=\'table\' AND name=?').get(name));
    } catch { legacyOk = false; } finally { db?.close(); }
  }
  const checks = [...profile.checks, ...brain.checks.map(c => ({ ...c, id: `brain.${c.id}` })),
    { id: 'legacyIntentDatabase', ok: Boolean(legacyOk), code: legacyOk ? 'OK' : 'INTENT_AI_DATABASE_NOT_READY' },
    { id: 'privateEnvFile', ok: privateEnv, code: privateEnv ? 'OK' : 'ENV_PERMISSION_0600_REQUIRED' }];
  return { ...profile, schema: 'fbt.ai-intent.deployment-check.v1', ok: checks.every(c => c.ok), checks,
    brainStorageVerified: brain.ok, legacyIntentStorageVerified: Boolean(legacyOk), storageProbeRequested: probeStorage,
    workerLivenessVerified: false, frontendBuildVerified: false };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.some(a => a !== '--probe-storage')) { console.error('Usage: node scripts/check-ai-intent.mjs [--probe-storage]'); process.exitCode = 2; }
  else {
    try {
      const report = await checkAiIntent({ probeStorage: args.includes('--probe-storage') });
      console.log(JSON.stringify(report, null, 2)); if (!report.ok) process.exitCode = 1;
    } catch { console.error('AI_INTENT_CHECK_FAILED'); process.exitCode = 1; }
  }
}
