#!/usr/bin/env node
/**
 * THE READINGS ON SCREEN — three surfaces, one fact each, no decoration.
 *
 * The platform measures three things about itself and, until this pass, showed
 * none of them to a person:
 *
 *   · coverage — how many phases/routes actually reach a reasoning module;
 *   · fleet    — how many external seats are configured, how many answered;
 *   · bridge   — whether the 2050 / deep-layer surface is backed by a trained
 *                cortex bridge or by nothing at all.
 *
 * `AiReadingsPanel` prints all three (full card on the Cortex 2050 tab, compact
 * strip above the analysis tabs) and the Scenario lab prints the series reading
 * next to its chart. Three things can go wrong with a panel like this, and each
 * one has a check:
 *
 *   1. it polls. It must make ONE cached status read (aiStatus, 60s at the CDN,
 *      5 min in sessionStorage) and nothing else — no interval, no second
 *      endpoint.
 *   2. it fills gaps. Every missing branch must render «—», never 0 or a
 *      plausible stand-in.
 *   3. it flatters. A fleet with zero healthy seats must read as "answering
 *      from the internal engine", and an untrained bridge must not read "live".
 *
 * Run: node test/ai-readings-surface.test.mjs
 */
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const panel = read('../src/components/ai/AiReadingsPanel.jsx');
const center = read('../src/components/ai/AiControlCenter.jsx');
const analysis = read('../src/pages/AiAnalysis.jsx');
const scenario = read('../src/components/ai/analysis/ScenarioTab.jsx');

let failures = 0;
const fail = (m) => { failures += 1; console.error(`✗ ${m}`); };
const ok = (m) => console.log(`✓ ${m}`);
const t = (name, cond) => (cond ? ok(name) : fail(name));

/* ── 1. one cached read, no polling ──────────────────────────────────────── */
t('the panel reads the app\'s cached status helper', panel.includes("from '../../lib/aiClient'") && /aiStatus\(/.test(panel));
t('the language reaches the status read, so the sentence comes back in it', /aiStatus\(false, lang\)/.test(panel) && panel.includes('}, [lang]);'));
t('it makes no direct HTTP request of its own', !/\bfetch\s*\(/.test(panel));
t('it never sets an interval', !/setInterval/.test(panel));
t('exactly one effect, cancelled on unmount', (panel.match(/useEffect\s*\(/g) || []).length === 1 && /cancelled = true/.test(panel));
t('nothing is rendered before the read settles', /if \(!settled\) return null;/.test(panel));

/* ── 2. gaps are dashes ──────────────────────────────────────────────────── */
t('missing coverage renders a dash', /: L\.none\b/.test(panel));
t('the unknown case is named, not guessed', panel.includes('L.unknown'));
t('the measurement date is shown with the numbers', panel.includes('L.measured') && panel.includes('measuredAt'));

/* ── 3. it does not flatter ──────────────────────────────────────────────── */
t('a zero-healthy fleet says the internal engine is answering', /Number\(fleet\.healthy\) === 0 \? ` — \$\{L\.internal\}`/.test(panel));
t('an untrained bridge never reads as live', /bridge\.trained \? L\.cortexOn : L\.cortexOff/.test(panel));
/* The fleet card must print the SERVER'S state, not a count a reader will
   misread: "0 healthy" on a fresh instance means "nothing asked yet". */
t('the fleet card prints the state the server reported', panel.includes('fleetState') && panel.includes('L.fleetStates'));
t('every fleet state has copy in the panel', ['serving', 'degraded', 'keys-accepted', 'keys-refused', 'unprobed', 'unconfigured']
  .every((state) => new RegExp(`(?:'${state}'|\\b${state}):`).test(panel)));
t('the server\'s own sentence is rendered beside the counts', panel.includes('fleetReading') && panel.includes('air-why'));
t('actuators are separated from real debt in the coverage card',
  panel.includes('actuatorAiRoutes') && panel.includes('unwiredAiRoutes'));
/* Four ways to be "wired" — a single fraction turned them into one scary number. */
t('the coverage card names all four paths, not one fraction',
  panel.includes('ai-readings-coverage-buckets') && panel.includes('counts.onClientPath') && panel.includes('counts.barrelReachable'));
t('every bucket has copy in three languages', ['backend', 'client', 'barrel', 'dead']
  .every((k) => (panel.match(new RegExp(`\\n    ${k}:`, 'g')) || []).length === 3));

/* ── 4. three languages ──────────────────────────────────────────────────── */
for (const lang of ['fa', 'ar', 'en']) {
  t(`copy exists for ${lang}`, new RegExp(`\\n  ${lang}: \\{`).test(panel));
}
t('an unknown language falls back to English', panel.includes('COPY[lang] || COPY.en'));
t('numbers use the reader\'s digits', /toLocaleString\(lang === 'fa'/.test(panel));

/* ── 5. mounted where it is read ─────────────────────────────────────────── */
t('the Cortex 2050 tab carries the full reading', /activeTab === 'cortex2050'[\s\S]{0,500}<AiReadingsPanel \/>/.test(center));
t('the reading sits ABOVE the cortex console, not buried under it',
  center.indexOf('<AiReadingsPanel />') < center.indexOf('<NeuromorphicCortexPanel locale={locale} />'));
t('the analysis centre carries the compact strip', analysis.includes('<AiReadingsPanel compact />'));
t('the strip is above the tabs it describes', analysis.indexOf('<AiReadingsPanel compact />') < analysis.indexOf('<AnalysisTabs'));

/* ── 6. the scenario lab reads the selected series ───────────────────────── */
t('the scenario lab asks for the opt-in reading', /\?reading=1&lang=/.test(scenario));
t('it reads only the selected asset, not every holding', scenario.includes('mode !== "token" || !selected'));
t('it does not re-read on every two-minute price tick', /}, \[mode, selected, locale\]\);/.test(scenario));
t('the series reading is rendered', scenario.includes('scn-series-reading') && scenario.includes('seriesReading.summary'));

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAI readings surface probe: all checks passed');
/**
 * NOTE ON WHAT THIS PROBE DOES NOT COVER.
 * It reads source, so it proves the wiring and the copy — not that a browser
 * renders them. The visual result is checked by opening the two screens.
 */
