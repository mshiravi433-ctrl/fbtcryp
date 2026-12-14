#!/usr/bin/env node
/** Explicit, idempotent Node deployment setup. Never prints credentials. */
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, chmodSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'dotenv';

const file = resolve(process.cwd(), '.env');
const raw = existsSync(file) ? readFileSync(file, 'utf8') : '';
const config = parse(raw);
const apply = process.argv.includes('--apply');
if (process.argv.some(arg => arg.startsWith('--') && !['--apply', '--check'].includes(arg))) throw new Error('Use --check (default) or --apply');
const effective = key => process.env[key] ?? config[key];
if (apply) {
  const updates = { MISSION_CONTROL_ENABLED: '1' };
  if (!effective('MISSION_CONTROL_SECRET')) updates.MISSION_CONTROL_SECRET = randomBytes(32).toString('hex');
  else if (String(effective('MISSION_CONTROL_SECRET')).length < 32) throw new Error('Existing MISSION_CONTROL_SECRET is too short; refusing to rotate it automatically');
  if (!effective('MISSION_CONTROL_DB')) updates.MISSION_CONTROL_DB = resolve('data/mission-control/missions.db');
  if (!effective('FBT_BRAIN_DB')) updates.FBT_BRAIN_DB = resolve('data/fbt-brain/state.sqlite');
  let next = raw;
  for (const [key, value] of Object.entries(updates)) {
    const re = new RegExp(`^\\s*(?:export\\s+)?${key}=.*$`, 'gm');
    next = next.replace(re, '').replace(/\n{3,}/g, '\n\n');
    next += `\n${key}=${JSON.stringify(value)}\n`;
  }
  writeFileSync(file, next, { mode: 0o600 }); chmodSync(file, 0o600);
  console.log('FBT Brain Node configuration saved. Existing credentials preserved; no secrets printed.');
}
const final = { ...parse(existsSync(file) ? readFileSync(file, 'utf8') : ''), ...process.env };
const ready = final.MISSION_CONTROL_ENABLED === '1' && String(final.MISSION_CONTROL_SECRET || '').length >= 32 && Boolean(final.MISSION_CONTROL_DB) && Boolean(final.FBT_BRAIN_DB);
console.log(JSON.stringify({ configured: ready, restartRequired: apply, persistentVolumeMustBeVerified: true, oneBrainSnapshotWriterRequired: true, financialSigningEnabled: false }));
if (!ready) process.exitCode = 1;
