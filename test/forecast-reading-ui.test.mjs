#!/usr/bin/env node
/**
 * THE FORECAST READING ON SCREEN — the card must not cost anything until asked.
 *
 * `POST /api/forecast` has been reachable since forever and no screen called it:
 * a model that runs on a worker, costs seconds of CPU per inference, and has a
 * documented honesty rule about baseline-vs-model output was reachable only by
 * curl. `ForecastReadingCard` is the first consumer, and the first consumer of a
 * paid endpoint on this deployment has three jobs it can fail at:
 *
 *   1. spending the inference on page load. No effect starts inference: one tap, one request, ten minutes of sessionStorage.
 *   2. presenting the drift-volatility baseline as the model. The provider chip
 *      renders a different, dashed badge for it, and the copy says "not Kronos".
 *   3. inventing a number when the server refused to build a reading. Missing
 *      fields render the product's «—», and the sentence says the data was not
 *      enough rather than filling the gap with a plausible figure.
 *
 * Plain Node, no DOM: this probe reads the source the way the coverage metric
 * reads the import graph.
 *
 * Run: node test/forecast-reading-ui.test.mjs
 */
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const card = read('../src/components/ForecastReadingCard.jsx');
const page = read('../src/pages/CoinDetail.jsx');
const css = read('../src/styles/forecast-reading.css');

let failures = 0;
const fail = (m) => { failures += 1; console.error(`✗ ${m}`); };
const ok = (m) => console.log(`✓ ${m}`);
const t = (name, cond) => (cond ? ok(name) : fail(name));

/* ── 1. the inference is user-initiated ──────────────────────────────────── */
t('the only effect cancels pending work on unmount, never starts inference', /return \(\) => \{ request.current\?\.abort\(\)/.test(card));
const fetchSites = card.match(/\bfetch\s*\(/g) || [];
t('exactly one request is made per tap', fetchSites.length === 1);
const runStart = card.indexOf('const run = useCallback');
const runEnd = card.indexOf('}, [coinId, lang, phase]);');
t('the request lives inside the tap handler',
  runStart > 0 && runEnd > runStart && card.slice(runStart, runEnd).includes('fetch('));
t('the response is cached per coin and language for ten minutes',
  card.includes('CACHE_TTL_MS = 10 * 60_000') && card.includes('fbt-forecast-read:'));
t('a cached reading short-circuits the request', /if \(cached\) \{[\s\S]{0,80}return;/.test(card));
t('the button is disabled while a request is in flight', /disabled=\{phase === 'loading'\}/.test(card));
t('the request has a timeout rather than hanging forever', /setTimeout\(\(\) => ctrl\.abort\(\), 40_000\)/.test(card));

/* ── 2. baseline is never dressed as the model ───────────────────────────── */
t('the baseline gets its own label in every language',
  (card.match(/baseline — not Kronos/g) || []).length === 1
  && (card.match(/مدلِ پایه — نه Kronos/g) || []).length === 1
  && (card.match(/النموذج الأساسي — ليس Kronos/g) || []).length === 1);
t('the baseline badge is visually distinct', card.includes("view.isBaseline ? 'is-baseline' : 'is-model'") && css.includes('.fbt-fr-provider.is-baseline'));
t('the provider is rendered, not assumed', card.includes('data-testid="forecast-read-provider"'));

/* ── 3. no invented numbers ──────────────────────────────────────────────── */
t('a missing confidence renders a dash, not 0%', card.includes('Number.isFinite(conf) ? `${Math.round(conf * 100)}%` : L.dash'));
t('a missing band and move render dashes', (card.match(/: L\.dash/g) || []).length >= 3);
t('a missing reading is explained, not filled', card.includes('L.noReading'));
t('the falsifier has its own line, as legible as the verdict', css.includes('.fbt-fr-falsifier'));
t('"not a price target" travels with the reading', /not a price target/.test(card) && /نه هدف قیمتی/.test(card));

/* ── 4. localization, including the third language ───────────────────────── */
for (const lang of ['fa', 'ar', 'en']) {
  t(`copy exists for ${lang}`, new RegExp(`\\n  ${lang}: \\{`).test(card));
}
t('an unknown language falls back to English', card.includes('COPY[lang] || COPY.en'));
t('the language is passed to the server so the sentence matches the page', /\?days=30&lang=\$\{lang\}/.test(card));
t('the window is the one measured to answer on production', !/\?days=90/.test(card));

/* ── 5. it is mounted where a projection belongs ─────────────────────────── */
t('the coin page mounts the card', page.includes('<ForecastReadingCard'));
t('the card is reset when the coin changes', /key=\{`forecast-\$\{id\}`\}/.test(page));
t('the card receives the coin id it must ask about', /coinId=\{id\}/.test(page));

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nForecast reading UI probe: all checks passed');
