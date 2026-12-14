#!/usr/bin/env node
/** Explicit local-safe AI + Intent OS setup. Never calls providers or prints secrets. */
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, chmodSync, existsSync, statSync, lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'dotenv';
import { FREE_LLM_PROFILE, FREE_LLM_PROVIDERS } from '../server/aiFreeModelPolicy.js';
import { AI_INTENT_SETTINGS, aiIntentSettingsFor, AI_INTENT_SECRET_KEYS, inspectAiIntentConfiguration } from '../server/aiIntentConfiguration.js';

export function configureAiIntent({ cwd = process.cwd(), env = process.env, apply = false, profile = null, provider = null } = {}) {
  const file = resolve(cwd, '.env');
  if (existsSync(file) && (lstatSync(file).isSymbolicLink() || !statSync(file).isFile())) throw new Error('ENV_MUST_BE_REGULAR_FILE');
  const raw = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const config = parse(raw);
  const effective = key => env[key] ?? config[key];
  const selected = { ...config, ...env };
  if (profile) selected.FBT_AI_RUNTIME_PROFILE = profile;
  if (provider) selected.FBT_AI_FREE_PROVIDER = provider;
  if (![AI_INTENT_SETTINGS.FBT_AI_RUNTIME_PROFILE, FREE_LLM_PROFILE].includes(selected.FBT_AI_RUNTIME_PROFILE || AI_INTENT_SETTINGS.FBT_AI_RUNTIME_PROFILE)) throw new Error('PROFILE_NOT_SUPPORTED');
  if (apply && selected.FBT_AI_RUNTIME_PROFILE === FREE_LLM_PROFILE) {
    const p = FREE_LLM_PROVIDERS[selected.FBT_AI_FREE_PROVIDER];
    if (!p || !selected[p.key]) throw new Error('FREE_PROVIDER_SERVER_KEY_REQUIRED');
  }
  if (apply) {
    const updates = { ...aiIntentSettingsFor(selected) };
    for (const key of AI_INTENT_SECRET_KEYS) {
      const current = effective(key);
      if (!current) updates[key] = randomBytes(32).toString('hex');
      else if (String(current).length < 32) throw new Error(`EXISTING_SECRET_TOO_SHORT:${key}`);
      // A host-provided secret is NOT copied to disk; its environment remains authoritative.
    }
    if (!effective('MISSION_CONTROL_DB')) updates.MISSION_CONTROL_DB = resolve(cwd, 'data/mission-control/missions.db');
    if (!effective('FBT_BRAIN_DB')) updates.FBT_BRAIN_DB = resolve(cwd, 'data/fbt-brain/state.sqlite');
    if (!effective('INTENT_AI_DB')) updates.INTENT_AI_DB = resolve(cwd, 'data/intent-ai/state.sqlite');
    let next = raw;
    for (const [key, value] of Object.entries(updates)) {
      const re = new RegExp(`^\\s*(?:export\\s+)?${key}\\s*=.*$`, 'gm');
      next = next.replace(re, '').replace(/\n{3,}/g, '\n\n');
      next += `\n${key}=${JSON.stringify(value)}\n`;
    }
    const temp = `${file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
    writeFileSync(temp, next, { mode: 0o600, flag: 'wx' });
    chmodSync(temp, 0o600); renameSync(temp, file); chmodSync(file, 0o600);
  }
  const final = { ...(existsSync(file) ? parse(readFileSync(file, 'utf8')) : {}), ...env };
  const report = inspectAiIntentConfiguration(final);
  return { ...report, applied: apply, restartRequired: apply, frontendRebuildRequired: apply,
    hostEnvironmentOverridesFile: true, portPreserved: true };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.some(a => !['--apply', '--check'].includes(a) && !/^--(?:profile|provider)=[a-z0-9-]+$/.test(a)) || args.includes('--apply') && args.includes('--check')) {
    console.error('Usage: node scripts/configure-ai-intent.mjs [--apply | --check] [--profile=local-safe-v1|free-llm-v1] [--provider=openrouterfree|openmodel]'); process.exitCode = 2;
  } else {
    try {
      const report = configureAiIntent({ apply: args.includes('--apply'), profile: args.find(a => a.startsWith('--profile='))?.slice(10), provider: args.find(a => a.startsWith('--provider='))?.slice(11) });
      console.log(JSON.stringify(report, null, 2));
      if (!report.ok) process.exitCode = 1;
    } catch (err) {
      // No arbitrary filesystem/parse error text: it may contain environment data.
      console.error(/^EXISTING_SECRET_TOO_SHORT:[A-Z_]+$/.test(err.message) || ['FREE_PROVIDER_SERVER_KEY_REQUIRED','PROFILE_NOT_SUPPORTED'].includes(err.message) ? err.message : 'AI_INTENT_CONFIGURATION_FAILED');
      process.exitCode = 1;
    }
  }
}
