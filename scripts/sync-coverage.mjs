#!/usr/bin/env node
/**
 * Repair `src/i18n/coverage.json` from the locale files.
 *
 * This is the step that used to be "run `gen-locales.mjs` by hand" — which also
 * regenerates eleven locale files, far more than a percentage fix needs. Adding
 * one UI string should not require rewriting every translation file, so this
 * script touches exactly one file.
 *
 *   node scripts/sync-coverage.mjs          → rewrite coverage.json
 *   node scripts/sync-coverage.mjs --check   → exit 1 if it is stale (CI)
 */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { computeCoverage, coverageDrift } from '../src/i18n/coverageSync.js';

const dir = new URL('../src/i18n/', import.meta.url);
const localesPath = new URL('locales/', dir);
const coveragePath = new URL('coverage.json', dir);
const check = process.argv.includes('--check');

const locales = {};
for (const file of readdirSync(localesPath)) {
  const m = /^([a-z]{2}(?:-[A-Z]{2})?)\.json$/.exec(file);
  if (!m) continue;
  locales[m[1]] = JSON.parse(readFileSync(new URL(file, localesPath), 'utf8'));
}

const current = JSON.parse(readFileSync(coveragePath, 'utf8'));
const { problems } = coverageDrift(current, locales);

if (!problems.length) {
  console.log(`coverage.json is in sync (total ${computeCoverage(locales).total}).`);
  process.exit(0);
}

console.log('coverage.json is stale:');
for (const p of problems) console.log(`  · ${p.field}: file ${p.file} → expected ${p.expected}`);

if (check) {
  console.error('\nRun `node scripts/sync-coverage.mjs` to repair.');
  process.exit(1);
}

/* Recompute from the parsed values rather than string-patching the old file, so
   a field that no longer exists cannot survive as a stale number. */
const fresh = { ...current, ...computeCoverage(locales) };
writeFileSync(coveragePath, `${JSON.stringify(fresh, null, 2)}\n`);
console.log(`\nWrote coverage.json — total ${fresh.total}.`);
