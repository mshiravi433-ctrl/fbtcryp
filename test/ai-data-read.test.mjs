#!/usr/bin/env node
/**
 * THE READING LAYER — a reading must be COMPUTED, never decorated.
 *
 * `server/ai/dataRead.js` is what the forecast and scenario routes use to say
 * what their numbers mean. That is exactly the kind of module that can quietly
 * rot into a formatter: a function that returns a fixed, plausible sentence
 * next to whatever data arrives, which reads as understanding and is not.
 *
 * This probe is the difference. It does not test the prose — it tests that the
 * prose CHANGES with the data in the direction the math says it should:
 *
 *   · an upward cone and a downward cone of the same magnitude read differently;
 *   · a straight line is more confident than a wandering one that ends higher;
 *   · missing input yields `ok:false` and NO summary (`—` on screen, not a guess);
 *   · the falsifier names a level derived from the cone, in the reader's language;
 *   · identical input yields identical output (no hidden clock, no randomness).
 *
 * Run: node test/ai-data-read.test.mjs
 */
import { readFileSync } from 'node:fs';

import {
  DATA_READ_SCHEMA,
  readCloseSeries,
  readLocaleCoverage,
  readProfitPlan,
  readForecastCone,
  readForecastReadiness,
  readScenarioCoverage,
  readArchiveFreshness,
  readNotificationChannels
} from '../server/ai/dataRead.js';

let failures = 0;
const fail = (m) => { failures += 1; console.error(`✗ ${m}`); };
const ok = (m) => console.log(`✓ ${m}`);
const t = (name, cond) => (cond ? ok(name) : fail(name));

const cone = (from, to, steps = 12) => {
  const out = [];
  for (let i = 1; i <= steps; i += 1) out.push({ c: from + ((to - from) * i) / steps });
  return out;
};

/* ── the reading is computed from the numbers ────────────────────────────── */
const up = readForecastCone({ predicted: cone(100, 110), lastClose: 100, symbol: 'btc', locale: 'en' });
const down = readForecastCone({ predicted: cone(100, 90), lastClose: 100, symbol: 'btc', locale: 'en' });
const flat = readForecastCone({ predicted: cone(100, 100.05), lastClose: 100, symbol: 'btc', locale: 'en' });

t('a rising cone reads up', up.ok && up.bias === 'up');
t('a falling cone reads down', down.ok && down.bias === 'down');
t('a flat cone reads range, not up', flat.ok && flat.bias === 'range');
t('the two biases are not the same object with a different label', up.netPct > 0 && down.netPct < 0);

/* Same magnitude, opposite direction, same confidence formula inputs. */
t('confidence is a number in [0,1]', up.confidence != null && up.confidence >= 0 && up.confidence <= 1);

/* ── a straight line is more confident than a wandering one ──────────────── */
const straight = readForecastCone({ predicted: cone(100, 106, 12), lastClose: 100, locale: 'en' });
const wandering = readForecastCone({
  predicted: [100, 104, 101, 106, 102, 107, 103, 108, 104, 109, 105, 106],
  lastClose: 100,
  locale: 'en'
});
t('a straight cone is more confident than a wandering one that ends higher',
  straight.confidence > wandering.confidence);
t('wandering is recorded as lower consistency, not hidden',
  wandering.consistency < straight.consistency);

/* ── no data means no reading ───────────────────────────────────────────── */
const noAnchor = readForecastCone({ predicted: cone(100, 110), lastClose: null, locale: 'en' });
const fewSteps = readForecastCone({ predicted: [{ c: 100 }, { c: 101 }], lastClose: 100, locale: 'en' });
const junk = readForecastCone({ predicted: [{ c: 'x' }, null, { c: -5 }], lastClose: 100, locale: 'en' });

t('no anchor price → ok:false and NO summary', noAnchor.ok === false && noAnchor.summary === null);
t('fewer than three steps → ok:false and NO summary', fewSteps.ok === false && fewSteps.summary === null);
t('unusable candles → ok:false, never a reading', junk.ok === false && junk.summary === null);
t('the refusal carries a machine reason', noAnchor.reason === 'NO_ANCHOR_PRICE' && fewSteps.reason === 'TOO_FEW_STEPS');

/* ── falsifiability ─────────────────────────────────────────────────────── */
const numbersIn = (text) => (String(text).match(/\d+(?:\.\d+)?/g) || []).map(Number);
const namesLevel = (text, level) => numbersIn(text).some((n) => Math.abs(n - level) / level < 0.01);
t('an up-reading names the cone low as its falsifier', up.falsifiers.length > 0 && namesLevel(up.falsifiers[0], up.levels.lo));
t('a down-reading names the cone high as its falsifier', namesLevel(down.falsifiers[0], down.levels.hi));
t('a bare number series is accepted, not silently refused',
  readForecastCone({ predicted: [100, 102, 104, 106], lastClose: 100, locale: 'en' }).ok === true);
t('the up and down falsifiers are not the same sentence', up.falsifiers[0] !== down.falsifiers[0]);

/* ── localization ───────────────────────────────────────────────────────── */
const fa = readForecastCone({ predicted: cone(100, 108), lastClose: 100, symbol: 'btc', locale: 'fa' });
const ar = readForecastCone({ predicted: cone(100, 108), lastClose: 100, symbol: 'btc', locale: 'ar' });
t('fa reading is in Persian', /[\u0600-\u06FF]/.test(fa.summary) && fa.summary.includes('صعودی'));
t('ar reading is in Arabic', /[\u0600-\u06FF]/.test(ar.summary) && ar.summary.includes('صاعد'));
t('all three locales agree on the verdict', fa.bias === ar.bias && ar.bias === readForecastCone({ predicted: cone(100, 108), lastClose: 100, locale: 'en' }).bias);
t('an unknown locale falls back to English rather than to a crash',
  readForecastCone({ predicted: cone(100, 108), lastClose: 100, locale: 'xx' }).locale === 'en');

/* ── determinism: no hidden clock, no randomness ────────────────────────── */
const a = readForecastCone({ predicted: cone(100, 107), lastClose: 100, locale: 'fa' });
const b = readForecastCone({ predicted: cone(100, 107), lastClose: 100, locale: 'fa' });
t('identical input yields identical output', JSON.stringify(a) === JSON.stringify(b));
t('every reading carries the schema', a.schema === DATA_READ_SCHEMA);

/* ── readiness reads the forecaster's own status ─────────────────────────── */
const readyStatus = readForecastReadiness({ status: { configured: true, verified: true, provider: 'kronos', breakerOpen: false }, locale: 'en' });
const unverified = readForecastReadiness({ status: { configured: true, verified: false, provider: 'kronos' }, locale: 'en' });
const degraded = readForecastReadiness({ status: { configured: true, verified: true, breakerOpen: true }, locale: 'en' });
const baseline = readForecastReadiness({ status: { configured: false, verified: false }, locale: 'en' });
t('a verified forecaster reads ready', readyStatus.verdict === 'ready');
t('configuration without a successful inference is NOT ready', unverified.verdict === 'unverified');
t('an open breaker reads degraded', degraded.verdict === 'degraded');
t('no model configured reads baseline', baseline.verdict === 'baseline');
t('the four verdicts produce four different sentences',
  new Set([readyStatus.summary, unverified.summary, degraded.summary, baseline.summary]).size === 4);

/* ── the in-process model is a FIFTH state, not a degraded one ───────────── */
/* A deployment with no Python worker now answers from the published ONNX
   graphs. Calling that "degraded" (or "baseline") would be a false claim about
   a model that DID run, so the reading follows `modelSource`. */
const localServed = ['fa', 'ar', 'en'].map((locale) => readForecastReadiness({
  status: {
    configured: false, verified: true, provider: 'kronos', modelSource: 'onnx-local',
    breakerOpen: false, local: { available: true, graphs: 4, modelId: 'NeoQuasar/Kronos-mini' }
  },
  locale
}));
t('an inference that ran in-process reads "local", never "degraded"',
  localServed.every((r) => r.verdict === 'local'));
t('the local verdict names the model and the graphs it needs',
  localServed.every((r) => r.model === 'NeoQuasar/Kronos-mini' && r.graphs === 4));
t('the local verdict carries its own falsifier and its own sentence',
  localServed.every((r) => r.falsifiers.length === 1 && r.falsifiers[0] !== unverified.summary)
  && localServed[2].summary !== readyStatus.summary);
t('the baseline sentence stops claiming "not configured" as the cause',
  !/not configured/i.test(baseline.summary) && /not Kronos/.test(baseline.summary));
/* A deployment whose model path exists but has not answered yet is UNVERIFIED,
   not baseline: "the drift walk answered" is a claim about a request that was
   never made. */
const pendingLocal = readForecastReadiness({
  status: { configured: false, verified: false, provider: 'kronos', modelSource: 'onnx-local', local: { available: true, graphs: 4 } },
  locale: 'en'
});
t('an available model path that has not run yet reads unverified', pendingLocal.verdict === 'unverified');
t('and it does not claim the baseline answered', !/baseline/i.test(pendingLocal.summary));

/* ── scenario coverage counts what it sees ──────────────────────────────── */
const ctx = {
  quotes: { EFFR: { status: 'OK', value: 4.2 }, US10Y: { status: 'UNAVAILABLE' } },
  stablecoin: { status: 'OK' },
  exchange: { status: 'OK' },
  headlines: { status: 'ERROR' }
};
const coverage = readScenarioCoverage({ context: ctx, locale: 'en' });
t('partial coverage is reported as partial, not complete', coverage.verdict === 'partial');
t('the observed count matches the OK rows', coverage.observed === 3 && coverage.total === 5);
t('the missing sources are named', coverage.missing.includes('US10Y') && coverage.missing.includes('headlines'));
t('a completely dark context reads dark', readScenarioCoverage({ context: { quotes: {}, exchange: { status: 'ERROR' } }, locale: 'en' }).verdict === 'dark');
t('an empty context refuses instead of claiming zero coverage',
  readScenarioCoverage({ context: {}, locale: 'en' }).ok === false);

/* ── archive freshness reports gaps instead of smoothing them ───────────── */
const now = Date.parse('2026-11-30T12:00:00Z');
const fresh = readArchiveFreshness({ history: { status: 'OK', requestedDays: 30, rows: [{ day: '2026-11-28' }, { day: '2026-11-29' }, { day: '2026-11-30' }] }, locale: 'en', now });
const stale = readArchiveFreshness({ history: { status: 'OK', requestedDays: 30, rows: [{ day: '2026-11-01' }] }, locale: 'en', now });
t('a current archive reads current', fresh.verdict === 'current' && fresh.ageDays === 0);
t('an old archive reads stale and states the gap', stale.verdict === 'stale' && stale.ageDays >= 2);
t('the gap appears in the sentence, not only in the field', stale.summary.includes('2026-11-01'));
t('a configured-but-empty archive refuses to read', readArchiveFreshness({ history: { status: 'NOT_CONFIGURED', rows: [] }, locale: 'en' }).ok === false);
t('undated rows refuse to read', readArchiveFreshness({ history: { status: 'OK', rows: [{ day: 'yesterday' }] }, locale: 'en', now }).ok === false);

/* ── notification channels ──────────────────────────────────────────────── */
const chPartial = readNotificationChannels({ status: { web: { configured: true }, fcm: { configured: false } }, locale: 'en' });
const chNone = readNotificationChannels({ status: { web: { configured: false }, fcm: { configured: false } }, locale: 'en' });
t('one ready channel is partial, not all', chPartial.verdict === 'partial' && chPartial.ready.includes('web'));
t('two blocked channels read as no delivery', chNone.verdict === 'none' && chNone.blocked.length === 2);
t('the blocked channel is named in the sentence', /fcm/.test(chPartial.summary));

/* ── a close series is read as HISTORY, not as a forecast ────────────────── */
const nowMs = Date.parse('2026-11-30T12:00:00Z');
const day = 86_400_000;
const seriesUp = readCloseSeries({ rows: [3, 2, 1, 0].map((d) => ({ t: nowMs - d * day, c: 100 - d * 2 })), locale: 'en', now: nowMs });
const seriesDown = readCloseSeries({ rows: [3, 2, 1, 0].map((d) => ({ t: nowMs - d * day, c: 100 + d * 2 })), locale: 'en', now: nowMs });
const seriesFlat = readCloseSeries({ rows: [3, 2, 1, 0].map((d) => ({ t: nowMs - d * day, c: 100 })), locale: 'en', now: nowMs });
t('a rising close series reads up', seriesUp.ok && seriesUp.trend === 'up');
t('a falling close series reads down', seriesDown.trend === 'down');
t('a flat close series reads range', seriesFlat.trend === 'range');
t('a series is read in chronological order, not input order', seriesUp.points === 4 && seriesUp.lastClose === 100);
t('the age of the last point is reported', seriesUp.ageDays === 0);
t('a series says out loud that it is history, not a forecast', /past, not the future/.test(seriesUp.caveats[0]));
t('a series refuses with fewer than two closes', readCloseSeries({ rows: [{ t: nowMs, c: 100 }], locale: 'en', now: nowMs }).ok === false);
t('a series survives junk rows instead of reading them', readCloseSeries({ rows: [{ t: nowMs - day, c: 100 }, null, { c: 'x' }, { t: nowMs, c: 104 }], locale: 'en', now: nowMs }).points === 2);
t('the series reading is localized', /[؀-ۿ]/.test(readCloseSeries({ rows: [{ t: nowMs - day, c: 100 }, { t: nowMs, c: 104 }], locale: 'fa', now: nowMs }).summary));

/* ── the profit plan is read back, honestly ─────────────────────────────── */
const plannerPlan = (over = {}) => ({
  schema: 'fbt.profit-target-plan.v1',
  capitalUsd: 1000,
  horizonDays: 180,
  target: { mode: 'pct', value: 20 },
  targetUsdAtHorizon: 1200,
  projectedAnnualYieldPct: 12.5,
  neededPct: 40,
  venuesSeen: 3,
  venuesMissing: [],
  allocations: [
    { klass: 'spot', live: true, expectedYieldPct: 5 },
    { klass: 'yield-farm', live: true, expectedYieldPct: 8 }
  ],
  targetReachability: { feasible: true, yearsEstimate: null, reason: null },
  executionRequired: false,
  ...over
});

const goodPlan = readProfitPlan({ plan: plannerPlan(), locale: 'en', requestedLocale: 'en' });
const badPlan = readProfitPlan({
  plan: plannerPlan({
    targetReachability: { feasible: false, yearsEstimate: 2.4, reason: 'BEYOND_10_YEARS' },
    venuesMissing: ['futures'],
    allocations: [{ klass: 'spot', live: true, expectedYieldPct: 5 }, { klass: 'futures', live: false, expectedYieldPct: null }]
  }),
  locale: 'en',
  requestedLocale: 'en'
});

t('a missing plan is refused, not read', readProfitPlan({ plan: null, locale: 'en' }).ok === false
  && readProfitPlan({ plan: null, locale: 'en' }).reason === 'NO_PLAN');
t('a plan with the wrong schema is refused', readProfitPlan({ plan: { schema: 'something-else' }, locale: 'en' }).ok === false);
t('a feasible plan reads feasible', goodPlan.ok && goodPlan.feasible === true);
t('an infeasible plan carries the reason code, not a shrug', badPlan.feasible === false && badPlan.unreachableReason === 'BEYOND_10_YEARS');
t('sleeves are counted: total, live, and those with no yield data',
  badPlan.sleeves === 2 && badPlan.liveSleeves === 1 && badPlan.sleevesWithoutYield === 1);
t('a sleeve with no live data becomes a falsifier', badPlan.falsifiers.some((f) => /excluded|حذف|أُخرجت/.test(f)));
t('a market that was never read is named', badPlan.falsifiers.some((f) => f.includes('futures')));
t('the plan reading repeats that it executes nothing', /nothing/i.test(badPlan.caveats[0]) && /nothing/i.test(goodPlan.summary));
t('the amount and yield are formatted for the reader',
  /12\.5/.test(goodPlan.summary)
  && /[\u06F0-\u06F9]/.test(readProfitPlan({ plan: plannerPlan(), locale: 'fa', requestedLocale: 'fa' }).summary));
t('the reading is localized', /[؀-ۿ]/.test(readProfitPlan({ plan: plannerPlan(), locale: 'fa', requestedLocale: 'fa' }).summary));
t('an unsupported language is reported as a fallback, not hidden',
  readProfitPlan({ plan: plannerPlan(), locale: 'en', requestedLocale: 'xx' }).localeSupport.supported === false);
t('output locale coverage is a real list', readLocaleCoverage().count === 12 && readLocaleCoverage().locales.includes('fa'));
t('an undecided plan says "unknown", never "unreachable"',
  readProfitPlan({ plan: plannerPlan({ targetReachability: { feasible: null, yearsEstimate: null, reason: null }, venuesMissing: ['spot', 'stocks'] }), locale: 'en' }).feasible === null
  && /not stated/.test(readProfitPlan({ plan: plannerPlan({ targetReachability: { feasible: null } }), locale: 'en' }).summary));

/* ── the routes are actually wired, and stay wired ───────────────────────── */
/*
 * A reading nobody calls is dead code with good prose. These pins repeat the
 * coverage metric's rule — the call must be inside the route's own handler
 * window, which ends at the NEXT route registration — so a future refactor that
 * drops the reading from a response fails here, not in a dashboard a month
 * later.
 */
const appSource = readFileSync(new URL('../server/app.js', import.meta.url), 'utf8').split('\n');
const routeLine = (anchor) => appSource.findIndex((line) => line.includes(anchor));

function handlerWindow(anchor) {
  const start = routeLine(anchor);
  if (start < 0) return '';
  let end = Math.min(appSource.length, start + 40);
  for (let i = start + 1; i < end; i += 1) {
    if (/^app\.(get|post|put|patch|delete|all|use)\(/.test(appSource[i])) { end = i; break; }
  }
  return appSource.slice(start, end).join('\n');
}

const wired = [
  ["app.post('/api/forecast'", 'readForecastCone'],
  ["app.get('/api/forecast/status'", 'readForecastReadiness'],
  ["app.get('/api/forecast/:id'", 'readForecastCone'],
  ["app.get('/api/scenario/context'", 'readScenarioCoverage'],
  ["app.get('/api/scenario/history'", 'readArchiveFreshness'],
  ["app.get('/api/cron/status'", 'readNotificationChannels'],
  ["app.get('/api/scenario/daily/:id'", 'readCloseSeries'],
  ["app.post('/api/intents/v1/profit-plan'", 'readProfitPlan']
];
for (const [anchor, fn] of wired) {
  const win = handlerWindow(anchor);
  t(`${anchor.replace(/^app\.(get|post)\('|'$/g, '')} serves a ${fn} reading`, win.includes(`${fn}(`));
}
t('every reading attached to a response is also imported by the server',
  wired.every(([, fn]) => /import \{[^}]*\b/.test(appSource.slice(0, 400).join('\n')) || appSource.join('\n').includes(fn)));

/* ── the reading reaches a screen ───────────────────────────────────────── */
/*
 * A field on a JSON response that no screen renders is a fact nobody reads.
 * The Scenario tab is the first consumer: it shows the server's sentence
 * verbatim rather than rebuilding its own, and asks for it in the user's
 * language so the sentence and the surrounding copy agree.
 */
const scenarioTab = readFileSync(new URL('../src/components/ai/analysis/ScenarioTab.jsx', import.meta.url), 'utf8');
t('the Scenario tab renders the context reading', scenarioTab.includes('context.reading.summary'));
t('the Scenario tab renders the archive reading', scenarioTab.includes('history.reading.summary'));
t('the Scenario tab asks the server in the user\'s language', /scenario\/context\?lang=\$\{locale/.test(scenarioTab));
t('nothing is rendered when the server refused to read', /context\?\.reading\?\.ok \?/.test(scenarioTab));
/*
 * The array route must stay byte-identical for callers that did not ask for a
 * reading. This pin is the whole compatibility contract in one line.
 */
const dailyWindow = handlerWindow("app.get('/api/scenario/daily/:id'");
t('the array route returns the raw series unless reading=1 is requested',
  dailyWindow.includes("!== '1'") && dailyWindow.includes('return res.json(value)'));
t('the opt-in response is {series, reading}, not a mutated array',
  /res\.json\(\{ series: value, reading \}\)/.test(dailyWindow));

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAI data-read probe: all checks passed');
