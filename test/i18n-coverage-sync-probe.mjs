/**
 * I18N COVERAGE SYNC — the denominator repairs itself
 * ===========================================================================
 * `coverage.json` is the denominator every language percentage is printed
 * against, and it drifts the moment anyone adds a UI string. The existing guard
 * in `signals-copy-trade-flow-probe.mjs` catches the drift, but its only cure
 * was "run `scripts/gen-locales.mjs` by hand" — which also rewrites eleven
 * locale files. A guard whose repair is heavier than the change that broke it
 * is a guard that gets commented out.
 *
 * `src/i18n/coverageSync.js` + `scripts/sync-coverage.mjs` are the repair.
 * This probe asserts three things:
 *
 *   1. THE MATH agrees with the guard. If this module and the probe disagreed,
 *      one of them would be wrong and nobody would know which.
 *   2. THE REPAIR IS MINIMAL. It touches `coverage.json` and nothing else — it
 *      must never rewrite a translation file.
 *   3. DRIFT IS DETECTED, not merely tolerated. A stale total must produce a
 *      specific, printable difference; an in-sync file must produce none.
 */

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import {
  computeCoverage,
  coverageDrift,
  syncedCoverage,
  leaves,
  PARTIAL_LOCALES,
  FULL_LOCALES
} from '../src/i18n/coverageSync.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const I18N = join(HERE, '../src/i18n');

let pass = 0;
let fail = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    pass += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    fail += 1;
    failures.push({ name, message: err.message });
    console.log(`  ✗ ${name}`);
    console.log(`      ${String(err.message).split('\n')[0].slice(0, 220)}`);
  }
}

const loadAll = () => {
  const out = {};
  for (const f of readdirSync(join(I18N, 'locales'))) {
    const m = /^([a-z]{2}(?:-[A-Z]{2})?)\.json$/.exec(f);
    if (m) out[m[1]] = JSON.parse(readFileSync(join(I18N, 'locales', f), 'utf8'));
  }
  return out;
};

/* ══════════════════════════════════════════════════════════════════════════ */
console.log('\n§CS-1 · The math matches the guard that already shipped');
{
  const locales = loadAll();
  const actual = computeCoverage(locales);
  const onDisk = JSON.parse(readFileSync(join(I18N, 'coverage.json'), 'utf8'));

  check('the shipped coverage.json is in sync with the locale files', () => {
    const { problems } = coverageDrift(onDisk, locales);
    assert.equal(problems.length, 0,
      `coverage.json drifted: ${problems.map((p) => `${p.field} ${p.file}→${p.expected}`).join(', ')}`);
  });

  check('total equals the real number of English leaves', () => {
    assert.equal(actual.total, leaves(locales.en).length);
    assert.equal(onDisk.total, actual.total);
  });

  check('every percentage matches the rule the guard applies', () => {
    /* This reproduces the guard's own loop independently. Agreement here means
       the module did not silently redefine "translated". */
    const en = locales.en;
    const enLeaves = leaves(en);
    const readValue = (o, d) => d.split('.').reduce((x, k) => x?.[k], o);
    for (const lang of PARTIAL_LOCALES) {
      const mine = leaves(locales[lang]).length;
      assert.equal(onDisk.coverage[lang], Math.round((mine / enLeaves.length) * 100), `${lang} (partial)`);
    }
    for (const lang of FULL_LOCALES) {
      let translated = 0;
      for (const key of enLeaves) {
        const a = readValue(locales[lang], key);
        const b = readValue(en, key);
        if (a === undefined) continue;
        if (typeof a === 'string' && typeof b === 'string' && a === b && b.length > 3) continue;
        translated += 1;
      }
      assert.equal(onDisk.coverage[lang], Math.round((translated / enLeaves.length) * 100), `${lang} (full)`);
    }
    assert.equal(onDisk.coverage.en, 100);
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
console.log('\n§CS-2 · Drift is detected with a specific difference');
{
  const locales = loadAll();

  check('a stale total is reported as an exact number, not a boolean', () => {
    const stale = { total: 1, coverage: {} };
    const { problems } = coverageDrift(stale, locales);
    const totalProblem = problems.find((p) => p.field === 'total');
    assert.ok(totalProblem, 'a wrong total must be named');
    assert.equal(totalProblem.file, 1);
    assert.equal(totalProblem.expected, leaves(locales.en).length);
  });

  check('an in-sync file reports NO problem', () => {
    const good = computeCoverage(locales);
    assert.equal(coverageDrift(good, locales).problems.length, 0);
  });

  check('a wrong percentage for one language is caught on its own', () => {
    const good = computeCoverage(locales);
    const broken = { ...good, coverage: { ...good.coverage, ar: (good.coverage.ar + 9) % 100 } };
    const { problems } = coverageDrift(broken, locales);
    assert.equal(problems.length, 1, `expected exactly one problem, got ${JSON.stringify(problems)}`);
    assert.equal(problems[0].field, 'coverage.ar');
  });

  check('a key copied from English is NOT counted as translated', () => {
    /* The bug this rule exists for: ar.json was seeded from en.json, so every
       key was present and the picker said 100% while users saw English. */
    const en = { a: { b: 'A long English sentence here' } };
    const ar = { a: { b: 'A long English sentence here' } };
    const { coverage } = computeCoverage({ en, ar, fa: en });
    assert.equal(coverage.ar, 0, 'verbatim English must score 0% for Arabic');
    assert.equal(coverage.fa, 0);
  });

  check('short strings that are legitimately identical still count', () => {
    /* "OK", "USD", "BTC" are not translations — a threshold of 3 characters is
       what keeps them from inflating every locale. */
    const en = { a: 'OK', b: 'USD' };
    const fa = { a: 'OK', b: 'USD' };
    const { coverage } = computeCoverage({ en, fa });
    assert.equal(coverage.fa, 100, 'short identical strings must not be penalised');
  });

  check('a genuinely different string counts, whatever its length', () => {
    const en = { a: 'Settings' };
    const fa = { a: 'تنظیمات' };
    assert.equal(computeCoverage({ en, fa }).coverage.fa, 100);
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
console.log('\n§CS-3 · The repair is minimal and non-destructive');
{
  const locales = loadAll();

  check('syncing preserves fields it does not compute', () => {
    const current = { total: 1, coverage: {}, futureField: 'keep me', note: 'x' };
    const fixed = syncedCoverage(current, locales);
    assert.equal(fixed.futureField, 'keep me', 'a sync must not delete a field it does not understand');
    assert.equal(fixed.note, 'x');
    assert.equal(fixed.total, leaves(locales.en).length);
  });

  check('syncing an already-correct file changes nothing', () => {
    const good = { ...computeCoverage(locales) };
    assert.deepEqual(syncedCoverage(good, locales), good);
  });

  check('the repair touches coverage.json ONLY — never a translation file', () => {
    /* A script that rewrites fa.json to fix a denominator would destroy
       hand-translated strings. This asserts the script's only write target. */
    const script = readFileSync(join(HERE, '../scripts/sync-coverage.mjs'), 'utf8');
    const writes = [...script.matchAll(/writeFileSync\(([^,]+),/g)].map((m) => m[1]);
    assert.equal(writes.length, 1, `expected exactly one write, found ${writes.length}`);
    assert.equal(writes[0].trim(), 'coveragePath', 'the single write must be coverage.json');
    assert.doesNotMatch(script, /localePath\(/);
  });

  check('the script offers a --check mode for CI', () => {
    const script = readFileSync(join(HERE, '../scripts/sync-coverage.mjs'), 'utf8');
    assert.match(script, /--check/);
    assert.match(script, /process\.exit\(1\)/);
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
console.log('\n§CS-4 · The drift guard is wired into CI, not just available');
{
  check('the workflow runs the coverage check', () => {
    const wf = readFileSync(join(HERE, '../.github/workflows/phase-gates.yml'), 'utf8');
    assert.match(wf, /sync-coverage\.mjs --check/,
      'a repair nobody runs is not a repair — CI must fail on stale coverage');
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
console.log(`\n${pass}/${pass + fail} passed`);
if (fail) {
  console.log('\nFAILURES:');
  for (const f of failures) console.log(`  · ${f.name}\n    ${f.message}`);
  process.exit(1);
}
