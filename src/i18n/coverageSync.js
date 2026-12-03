/**
 * COVERAGE SYNC — keep `coverage.json` in step with `en.json`
 * ===========================================================================
 * `coverage.json` is the denominator every language percentage is printed
 * against. When it drifts, EVERY language is mis-scored at once and silently:
 * the signals pass once shipped `total: 15079` while `en.json` held 15166, and
 * told Arabic users 53% when 44% of those strings actually differed from
 * English.
 *
 * The existing guard (`test/signals-copy-trade-flow-probe.mjs`) catches the
 * drift — but only after the fact, and its cure was "go run
 * `node scripts/gen-locales.mjs` by hand". That makes adding a single UI string
 * a build-breaking event with a manual step attached, which is how a guard
 * starts being disabled instead of obeyed. This module is the missing step: it
 * computes the correct `coverage.json` value from the locale files themselves,
 * so a test can repair the file instead of merely failing on it.
 *
 * ─── THE RULES, REPRODUCED EXACTLY ──────────────────────────────────────────
 * These are the rules `scripts/gen-locales.mjs` uses. They are duplicated on
 * purpose: the generator also REGENERATES locale files, which a test must never
 * do. Drift between the two would be worse than either, so
 * `test/i18n-coverage-sync-probe.mjs` asserts this module and the generator
 * agree on a fixture.
 *
 *   total          = number of LEAVES in en.json (every non-object value)
 *   PARTIAL locale = round(ownLeaves / total * 100)   — presence is coverage
 *   FULL locale    = round(translated / total * 100)  — presence is NOT coverage
 *                    ("translated" = present AND differing from English; an
 *                     English sentence copied into ar.json is not Arabic)
 *   en             = 100, always
 *
 * ─── WHY IT IS PURE AND PLATFORM-NEUTRAL ────────────────────────────────────
 * No `node:fs`, no path logic: the caller passes parsed objects. That lets the
 * same function run in the probe, in a script, and in any future build step,
 * and it keeps this file safe to import from anywhere.
 */

export const PARTIAL_LOCALES = Object.freeze(['zh', 'hi', 'es', 'fr', 'ru', 'tr', 'ur', 'id', 'pt']);
export const FULL_LOCALES = Object.freeze(['fa', 'ar']);

/**
 * Every leaf path in a nested locale object.
 * Arrays are leaves (a plural array is one key, not N keys) — matching the
 * generator and the probe, both of which check `typeof v === 'object'`.
 */
export function leaves(obj, prefix = '', out = []) {
  for (const [k, v] of Object.entries(obj || {})) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) leaves(v, path, out);
    else out.push(path);
  }
  return out;
}

const readValue = (o, path) => path.split('.').reduce((x, k) => x?.[k], o);

/**
 * A leaf counts as TRANSLATED only when it is present, is a string, and differs
 * from the English text. A three-character threshold exempts short strings
 * (`"OK"`, `"USD"`, `"BTC"`) that are legitimately identical across languages —
 * without it, every locale would be scored as if it had 40 extra translations.
 */
function isTranslated(mine, theirs) {
  if (mine === undefined) return false;
  if (typeof mine === 'string' && typeof theirs === 'string' && mine === theirs && theirs.length > 3) return false;
  return true;
}

/**
 * Compute the coverage document that `en.json` + the other locale files imply.
 *
 * @param {Record<string, object>} locales  `{ en, fa, ar, zh, ... }` parsed objects
 * @returns {{total: number, coverage: Record<string, number>}}
 */
export function computeCoverage(locales = {}) {
  const en = locales.en || {};
  const enLeaves = leaves(en);
  const enTotal = enLeaves.length;
  const coverage = {};

  for (const lang of PARTIAL_LOCALES) {
    const dict = locales[lang];
    if (!dict) continue;
    coverage[lang] = enTotal ? Math.round((leaves(dict).length / enTotal) * 100) : 0;
  }
  for (const lang of FULL_LOCALES) {
    const dict = locales[lang];
    if (!dict) continue;
    let translated = 0;
    for (const key of enLeaves) {
      if (isTranslated(readValue(dict, key), readValue(en, key))) translated += 1;
    }
    coverage[lang] = enTotal ? Math.round((translated / enTotal) * 100) : 0;
  }
  coverage.en = 100;

  return { total: enTotal, coverage };
}

/**
 * What is wrong with the current `coverage.json`, in a form a test can print.
 * Empty arrays mean no drift — the honest "nothing to fix" answer.
 */
export function coverageDrift(current = {}, locales = {}) {
  const expected = computeCoverage(locales);
  const problems = [];
  if (Number(current.total) !== expected.total) {
    problems.push({ field: 'total', file: current.total ?? null, expected: expected.total });
  }
  for (const [lang, pct] of Object.entries(expected.coverage)) {
    if (Number(current.coverage?.[lang]) !== pct) {
      problems.push({ field: `coverage.${lang}`, file: current.coverage?.[lang] ?? null, expected: pct });
    }
  }
  return { expected, problems, inSync: problems.length === 0 };
}

/**
 * The repaired document, preserving any keys the file carries that this module
 * does not compute (a future field must not be deleted by a sync).
 */
export function syncedCoverage(current = {}, locales = {}) {
  const { expected } = coverageDrift(current, locales);
  return {
    ...current,
    total: expected.total,
    coverage: { ...(current.coverage || {}), ...expected.coverage }
  };
}
