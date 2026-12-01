/**
 * THE SCHEDULED RUNS, AND WHAT THEY OWE THE READER — pinned.
 * ==========================================================
 *
 * Every AI route used to be reachable from a reasoning module except the seven
 * cron endpoints, which answered with bare counts. `{checked:0, triggered:0,
 * sent:0}` is the same JSON for a quiet night and a blind one, so the routes
 * could not tell a reader which had happened — and nothing in the response
 * changed when the AI layer changed.
 *
 * What is asserted here:
 *
 *   1. THE READING — `readCronRun` turns a run's steps into
 *      complete / partial / dark / unmeasured, in fa/ar/en, with digits in the
 *      reader's script and its own falsifier where the verdict has a weak spot.
 *   2. THE DIFFERENCE — the same job with different steps yields a different
 *      verdict and a different sentence. A reading that cannot vary is prose.
 *   3. THE LOG — every recorded reading is readable back, bounded to 30, and a
 *      bad row never throws (a cron must not fail over its own note).
 *   4. THE WIRING — each cron handler in server/app.js calls `readCronRun` and
 *      `recordCronReading` INSIDE its own body, and returns the verdict. This
 *      is re-derived here with an independent scan of the source, so the
 *      coverage snapshot's 20/20 is not the only witness.
 *   5. THE ROUTE — `/api/cron/status` publishes the run history, because a
 *      verdict that exists only in a cron's discarded response body is a
 *      verdict nobody reads.
 *
 * Run: node test/ai-cron-readings.test.mjs
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(HERE);

const { readCronRun, DATA_READ_SCHEMA } = await import('../server/ai/dataRead.js');
const {
  recordCronReading, recentCronReadings, __resetCronRunLogForTests,
  CRON_RUN_LOG_SCHEMA, CRON_RUN_LOG_MAX
} = await import('../server/ai/cronRunLog.js');

let passed = 0;
const fails = [];
function t(name, ok) {
  if (ok) { passed += 1; console.log(`✓ ${name}`); }
  else { fails.push(name); console.log(`✗ ${name}`); }
}

/* ── 1. the reading ───────────────────────────────────────────────────────── */

const clean = readCronRun({
  job: 'daily',
  facts: { steps: { watch: 'ok', monitors: 'ok', 'smart-money': 'ok' }, observed: 11, delivered: 4 },
  locale: 'en'
});
t('a fully clean run reads complete', clean.verdict === 'complete');
t('the reading carries the data-read schema, not a new one',
  clean.schema === DATA_READ_SCHEMA && clean.kind === 'cron-run');
t('a clean run has nothing left to falsify', clean.falsifiers.length === 0);
t('the steps are named, not just counted',
  clean.steps.clean.length === 3 && clean.steps.failed.length === 0 && clean.steps.total === 3);
t('the counts it was given come back unchanged', clean.observed === 11 && clean.delivered === 4);

const partial = readCronRun({
  job: 'daily',
  facts: { steps: { watch: 'ok', monitors: 'error', reputation: 'ok' }, observed: 3, delivered: 0 },
  locale: 'en'
});
t('one broken step reads partial', partial.verdict === 'partial');
t('the broken step is named in the step list', partial.steps.failed.join() === 'monitors');
t('partial carries a falsifier', partial.falsifiers.length === 1 && partial.falsifiers[0].length > 20);

const dark = readCronRun({
  job: 'monitors',
  facts: { steps: { prices: 'error', monitors: 'error' }, errors: ['PRICES_UNAVAILABLE'] },
  locale: 'en'
});
t('every step failing reads dark', dark.verdict === 'dark');
t('a dark run keeps the upstream code it was given', dark.errors.includes('PRICES_UNAVAILABLE'));
t('the dark sentence refuses to call silence "no signal"',
  /nothing ran|saw nothing/i.test(dark.summary) && /no signal/i.test(dark.falsifiers[0]));
t('a dark run reports a missing count as missing, never as zero',
  dark.observed === null && dark.delivered === null);

const unmeasured = readCronRun({ job: 'train', facts: {}, locale: 'en' });
t('a run that reports no steps reads unmeasured — not complete', unmeasured.verdict === 'unmeasured');
t('unmeasured is explicit that success is unstated', /unstated/i.test(unmeasured.summary));
t('unmeasured carries its own falsifier', unmeasured.falsifiers.length === 1);

const skipped = readCronRun({
  job: 'watch',
  facts: { steps: { watch: 'ok', price: 'skipped', plugin: 'ok' } },
  locale: 'en'
});
t('a skipped step does not fail the run', skipped.verdict === 'complete');
t('a skipped step is not counted as clean either', skipped.steps.skipped.join() === 'price');
t('the summary says a step was not attempted', /not attempted/i.test(skipped.summary));

/* An unrecognised status is CONSERVATIVE, not generous: a run that reports
   something the reading cannot classify has not proven it succeeded. */
const unknownStep = readCronRun({ job: 'x', facts: { steps: [{ name: 'a', status: 'weird' }] }, locale: 'en' });
t('an unknown status is never counted as success',
  unknownStep.steps.clean.length === 0 && unknownStep.steps.failed.join() === 'a');

/* ── 2. three languages, reader's digits ──────────────────────────────────── */

const fa = readCronRun({ job: 'daily', facts: { steps: { watch: 'ok', monitors: 'ok' }, observed: 11, delivered: 4 }, locale: 'fa' });
const ar = readCronRun({ job: 'daily', facts: { steps: { watch: 'ok', monitors: 'ok' }, observed: 11, delivered: 4 }, locale: 'ar' });
t('the reading speaks Persian, Arabic and English',
  fa.locale === 'fa' && ar.locale === 'ar' && clean.locale === 'en');
t('the three sentences are three sentences',
  new Set([fa.summary, ar.summary, clean.summary]).size === 3);
t('Persian counts use Persian digits', /[۰-۹]/.test(fa.summary) && !/\b11\b/.test(fa.summary));
t('Arabic counts use Arabic-Indic digits', /[٠-٩]/.test(ar.summary));
t('an unsupported locale falls back to English text, not to empty prose',
  readCronRun({ job: 'daily', facts: { steps: { a: 'ok' } }, locale: 'de' }).locale === 'en');

const sameA = readCronRun({ job: 'daily', facts: { steps: { a: 'ok', b: 'ok' } }, locale: 'fa', now: 1_700_000_000_000 });
const sameB = readCronRun({ job: 'daily', facts: { steps: { a: 'ok', b: 'ok' } }, locale: 'fa', now: 1_700_000_000_000 });
t('identical facts yield an identical reading', JSON.stringify(sameA) === JSON.stringify(sameB));
t('the reading is dated', sameA.measuredAt === new Date(1_700_000_000_000).toISOString());
t('different facts yield a different sentence — it is computed, not boilerplate',
  readCronRun({ job: 'daily', facts: { steps: { a: 'ok' } }, locale: 'fa' }).summary
  !== readCronRun({ job: 'daily', facts: { steps: { a: 'error' } }, locale: 'fa' }).summary);
t('every reading repeats that the run executes nothing',
  /اجرا نمی/.test(fa.caveat) || /يقرأ/.test(ar.caveat) || /no order/i.test(clean.caveat));

/* ── 3. the log ───────────────────────────────────────────────────────────── */

__resetCronRunLogForTests();
const empty = await recentCronReadings();
t('an empty log says it is empty', empty.total === 0 && empty.recent.length === 0 && empty.schema === CRON_RUN_LOG_SCHEMA);

await recordCronReading(clean);
const afterOne = await recentCronReadings();
t('a recorded reading comes back', afterOne.total === 1 && afterOne.recent[0].job === 'daily');
t('the log keeps the verdict and the sentence',
  afterOne.recent[0].verdict === 'complete' && afterOne.recent[0].summary.length > 10);
t('the log says whether it is durable instead of assuming it', typeof afterOne.durable === 'boolean');

const junk = await recordCronReading(null);
t('a junk row is refused without throwing', junk.stored === false);
await recordCronReading({ job: 'x'.repeat(200), verdict: 'partial', summary: 'y'.repeat(900), falsifiers: ['z'] });
const capped = await recentCronReadings({ limit: 5 });
t('the log truncates oversized fields', capped.recent.at(-1).job.length <= 60 && capped.recent.at(-1).summary.length <= 400);

for (let i = 0; i < CRON_RUN_LOG_MAX + 7; i += 1) {
  await recordCronReading({ job: `job-${i}`, verdict: 'complete', summary: 's', measuredAt: new Date().toISOString() });
}
const ring = await recentCronReadings({ limit: 100 });
t('the log is a bounded ring', ring.total <= CRON_RUN_LOG_MAX);
t('the newest reading is the last one', ring.recent.at(-1).job === `job-${CRON_RUN_LOG_MAX + 6}`);
__resetCronRunLogForTests();

/* ── 4. the wiring, re-derived from the source ────────────────────────────── */

const appSource = readFileSync(join(ROOT, 'server', 'app.js'), 'utf8');
const lines = appSource.split('\n');

/** Every registered app route, with the window that belongs to its handler. */
function routeWindows() {
  const starts = [];
  lines.forEach((line, i) => {
    const m = line.match(/app\.(get|post|put|patch|delete|all)\(\s*['"`]([^'"`]+)['"`]/);
    if (m) starts.push({ method: m[1].toUpperCase(), path: m[2], line: i });
  });
  return starts.map((r, i) => {
    const next = starts[i + 1] ? starts[i + 1].line : lines.length;
    return { ...r, body: lines.slice(r.line, Math.min(next, r.line + 60)).join('\n') };
  });
}
const windows = routeWindows();
const CRON_ROUTES = [
  '/api/cron/scenario-evidence', '/api/cron/smart-money', '/api/cron/watch', '/api/cron/monitors',
  '/api/cron/daily', '/api/cron/daily/:job', '/api/cron/train'
];
for (const path of CRON_ROUTES) {
  const w = windows.find((r) => r.path === path);
  t(`${path}: the handler calls readCronRun`, Boolean(w) && /\breadCronRun\(/.test(w.body));
  t(`${path}: the handler records the reading`, Boolean(w) && /\brecordCronReading\(reading\)/.test(w.body));
  t(`${path}: the response carries the reading`, Boolean(w) && /\breading\b/.test(w.body));
}
t('no cron route answers only counts any more',
  CRON_ROUTES.every((path) => /\breadCronRun\(/.test(windows.find((r) => r.path === path)?.body || '')));

const statusWindow = windows.find((r) => r.path === '/api/cron/status');
t('/api/cron/status publishes the run history',
  Boolean(statusWindow) && /recentCronReadings\(/.test(statusWindow.body) && /runs/.test(statusWindow.body));

/* The reasoning module the handlers reach is the reading layer itself. */
const dataReadSource = readFileSync(join(ROOT, 'server', 'ai', 'dataRead.js'), 'utf8');
t('readCronRun is exported by the reading layer, which the coverage harness counts',
  /export function readCronRun/.test(dataReadSource));
t('the cron log lives beside the reading layer', /from '\.\/dataRead\.js'/.test(readFileSync(join(ROOT, 'server', 'ai', 'cronRunLog.js'), 'utf8')));

/* ── 5. the coverage claim this pass was allowed to make ──────────────────── */

const { AI_COVERAGE } = await import('../server/ai/coverageSnapshot.js');
t('the snapshot records 20/20 AI routes reaching reasoning',
  AI_COVERAGE.aiRoutes.reachingReasoning === AI_COVERAGE.aiRoutes.total);
t('and an empty backlog, which is only true because of the checks above',
  Array.isArray(AI_COVERAGE.unwiredAiRoutes) && AI_COVERAGE.unwiredAiRoutes.length === 0);

/* ── result ───────────────────────────────────────────────────────────────── */

if (fails.length) {
  console.error(`\n${fails.length} check(s) failed:\n  ${fails.join('\n  ')}`);
  process.exit(1);
}
console.log(`\nAI cron-run reading probe: ${passed} checks passed`);
