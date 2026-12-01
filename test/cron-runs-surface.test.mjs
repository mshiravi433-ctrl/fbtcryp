#!/usr/bin/env node
/**
 * THE NIGHTLY RUNS ON SCREEN — a verdict that had an endpoint and no page.
 * ========================================================================
 *
 * `/api/cron/status` published `runs` and `history` and **no screen rendered
 * either**. This file pins the two halves that can silently rot apart:
 *
 *   1. THE READING (`readCronHistory`, server/ai/dataRead.js). The morning
 *      question is comparative — did the jobs get quieter, or did they stop
 *      SEEING? — and every wrong answer has a shape:
 *        · an empty ring read as "healthy"      → verdict `never`, never `current`
 *        · a run that never fired read as quiet → `stale` past one daily cycle
 *        · a night with no successful step read as no signal → `degraded`
 *        · a broken step read as healthy        → `partial`, not `current`
 *        · a run that said nothing read as fine → `unstated`
 *        · a row with no verdict read as complete → `unknown`
 *      plus: the age is in the reader's digits, the sentence exists in fa/ar/en,
 *      and every falsifiable state ships a falsifier.
 *
 *   2. THE PANEL (`CronRunsPanel.jsx`). One cached read, no polling, dashes for
 *      gaps, the server's own sentence rendered verbatim, and mounted on a page
 *      a person can reach (`/ai-control` → the runs tab).
 *
 * Run: node test/cron-runs-surface.test.mjs
 */
import { readFileSync } from 'node:fs';
import { readCronHistory } from '../server/ai/dataRead.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const panel = read('../src/components/ai/CronRunsPanel.jsx');
const center = read('../src/components/ai/AiControlCenter.jsx');
const app = read('../server/app.js');

let failures = 0;
const fail = (m) => { failures += 1; console.error(`✗ ${m}`); };
const ok = (m) => console.log(`✓ ${m}`);
const t = (name, cond) => (cond ? ok(name) : fail(name));

const NOW = Date.parse('2026-12-02T09:00:00Z');
const at = (iso) => new Date(iso).toISOString();
const history = (runs, locale = 'fa') => readCronHistory({ runs, locale, now: NOW });

/* ── 1. the reading: six states, none of them a dressed-up zero ───────────── */

t('an empty ring is `never`, not `current`', history({ total: 0, recent: [] }).verdict === 'never');
t('an empty ring says "unread", not "healthy"',
  /unread/i.test(history({ total: 0, recent: [] }, 'en').summary));

t('a run older than one daily cycle is `stale`',
  history({ total: 1, recent: [{ job: 'daily', verdict: 'complete', at: at('2026-11-29T07:30:00Z') }] }).verdict === 'stale');
t('a run inside the cycle is not stale',
  history({ total: 1, recent: [{ job: 'daily', verdict: 'complete', at: at('2026-12-02T07:30:00Z') }] }).verdict === 'current');

t('a dark run makes the history degraded',
  history({ total: 2, recent: [{ job: 'daily', verdict: 'dark', at: at('2026-12-02T06:00:00Z') }] }).verdict === 'degraded');
t('a broken step is `partial`, never "healthy"',
  history({ total: 2, recent: [{ job: 'daily', verdict: 'partial', steps: { total: 4, failed: ['fcm'], skipped: [] }, at: at('2026-12-02T06:00:00Z') }] }).verdict === 'partial');
t('a run that reported nothing is `unstated`',
  history({ total: 1, recent: [{ job: 'daily', verdict: 'unmeasured', at: at('2026-12-02T06:00:00Z') }] }).verdict === 'unstated');
t('a row with no verdict at all is `unknown`',
  history({ total: 1, recent: [{ job: 'daily', at: at('2026-12-02T06:00:00Z') }] }).verdict === 'unknown');

t('dark outranks partial — the worse night names the state',
  history({ total: 3, recent: [
    { job: 'a', verdict: 'partial', at: at('2026-12-02T05:00:00Z') },
    { job: 'b', verdict: 'dark', at: at('2026-12-02T06:00:00Z') }
  ] }).verdict === 'degraded');

t('the broken step is named, not just counted',
  /fcm/.test(history({ total: 2, recent: [{ job: 'd', verdict: 'partial', steps: { total: 4, failed: ['fcm'] }, at: at('2026-12-02T06:00:00Z') }] }, 'en').summary));

t('the age is rendered, not left as milliseconds',
  /hours?/.test(history({ total: 1, recent: [{ job: 'd', verdict: 'complete', at: at('2026-12-02T06:00:00Z') }] }, 'en').summary));

t('Persian counts use Persian digits',
  /[۰-۹]/.test(history({ total: 3, recent: [{ job: 'd', verdict: 'complete', at: at('2026-12-02T06:00:00Z') }] }).summary));
t('Arabic counts use Arabic-Indic digits',
  /[٠-٩]/.test(history({ total: 3, recent: [{ job: 'd', verdict: 'complete', at: at('2026-12-02T06:00:00Z') }] }, 'ar').summary));

const three = ['never', 'stale', 'degraded', 'partial', 'unstated', 'unknown', 'current'].map((want) => {
  const runs = want === 'never' ? { total: 0, recent: [] }
    : want === 'stale' ? { total: 1, recent: [{ job: 'd', verdict: 'complete', at: at('2026-11-29T07:30:00Z') }] }
      : want === 'degraded' ? { total: 1, recent: [{ job: 'd', verdict: 'dark', at: at('2026-12-02T06:00:00Z') }] }
        : want === 'partial' ? { total: 1, recent: [{ job: 'd', verdict: 'partial', steps: { failed: ['fcm'] }, at: at('2026-12-02T06:00:00Z') }] }
          : want === 'unstated' ? { total: 1, recent: [{ job: 'd', verdict: 'unmeasured', at: at('2026-12-02T06:00:00Z') }] }
            : want === 'unknown' ? { total: 1, recent: [{ job: 'd', at: at('2026-12-02T06:00:00Z') }] }
              : { total: 1, recent: [{ job: 'd', verdict: 'complete', at: at('2026-12-02T06:00:00Z') }] };
  const fa = readCronHistory({ runs, locale: 'fa', now: NOW });
  const ar = readCronHistory({ runs, locale: 'ar', now: NOW });
  const en = readCronHistory({ runs, locale: 'en', now: NOW });
  return { want, fa, ar, en };
});
t('every state resolves to the state it was built from', three.every((r) => r.fa.verdict === r.want));
t('every state speaks three languages and never repeats a sentence',
  three.every((r) => new Set([r.fa.summary, r.ar.summary, r.en.summary]).size === 3
    && /[\u0600-\u06FF]/.test(r.fa.summary) && /[\u0600-\u06FF]/.test(r.ar.summary) && /[a-z]/i.test(r.en.summary)));
t('every state ships a falsifier — a reading nobody can disprove is decoration',
  three.every((r) => r.fa.falsifiers.length === 1 && r.fa.falsifiers[0].length > 10));
t('durability is reported as its own fact, never folded into the verdict',
  history({ total: 1, durable: true, recent: [{ job: 'd', verdict: 'complete', at: at('2026-12-02T06:00:00Z') }] }).durable === true
  && /durable|پایدار/i.test(history({ total: 1, durable: true, recent: [{ job: 'd', verdict: 'complete', at: at('2026-12-02T06:00:00Z') }] }).storage)
  && /cold start|حافظهٔ همین نمونه/.test(history({ total: 0, recent: [] }).storage));

/* ── 2. the route publishes it ───────────────────────────────────────────── */

t('/api/cron/status publishes the history beside the rows',
  /body\.history = readCronHistory\(\{ runs: body\.runs, locale: readLocale\(req\) \}\)/.test(app));

/* ── 3. the panel ─────────────────────────────────────────────────────────── */

t('the panel renders the server\'s sentence verbatim', panel.includes('history.summary') && panel.includes('cron-runs-summary'));
t('the panel renders the verdict as a badge, not as a tick', panel.includes('data-testid="cron-runs-verdict"') && panel.includes('VERDICT_TONE'));
t('an unread payload says nothing arrived, not that the runs failed',
  panel.includes('cron-runs-unreadable') && /nothing arrived/.test(panel));
t('a gap renders a dash', /const nf = .*L\.none/s.test(panel) && /if \(!Number\.isFinite\(ts\)\) return L\.none;/.test(panel));
t('the empty ring shows the honest sentence, not a blank success',
  panel.includes('cron-runs-empty') && panel.includes('history?.summary || L.never'));

t('exactly one effect, cancelled on unmount', (panel.match(/useEffect\s*\(/g) || []).length === 1 && /return \(\) => \{ cancelled = true; \};/.test(panel));
t('it never sets an interval — the jobs change once a day', !/setInterval/.test(panel));
t('the read is cached per language before it hits the network',
  panel.includes("CACHE_KEY") && panel.includes('sessionStorage') && panel.includes('CACHE_TTL_MS'));
t('it re-reads only when the language changes', /\}, \[lang\]\);/.test(panel));

for (const lang of ['fa', 'ar', 'en']) {
  t(`copy exists for ${lang}`, new RegExp(`\\n  ${lang}: \\{`).test(panel));
}
t('an unknown language falls back to English', panel.includes('COPY[lang] || COPY.en'));
t('numbers use the reader\'s digits', /toLocaleString\(lang === 'fa'/.test(panel));

/* ── 4. reachable, not just compilable ───────────────────────────────────── */

t('the control centre has a runs tab', /id: 'runs'/.test(center) && /runs: 'اجراهای شبانه'/.test(center));
t('the tab renders the panel', /activeTab === 'runs' && <CronRunsPanel/.test(center));
t('the panel is imported by the page that mounts it', /import CronRunsPanel from '\.\/CronRunsPanel\.jsx'/.test(center));

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log(`\nCron runs surface probe: all checks passed`);
