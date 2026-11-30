#!/usr/bin/env node
/**
 * INTENT OS — WHEN THE OPERATIONS PANEL IS ALLOWED TO CLOSE.
 *
 * The reported behaviour behind this pin: tap a card in «مرکز عملیات» that
 * cannot run — a wallet it does not have, a capability this build does not
 * wire — and the panel vanished without doing anything. The user had to
 * re-open it to find out that nothing had happened. The cause was ordering:
 * `setPanel(null)` was the FIRST statement in `handleOpsAction`, before the
 * action had been resolved or checked.
 *
 * A panel is a surface the user is reading. Only an action that will actually
 * start may take it away; a refusal has to stay where the user can see it.
 *
 * Runs with plain Node: no DOM, no network.
 * Run: node test/ai-ops-panel-close-probe.mjs
 */
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (src) => src
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '');

let failures = 0;
const fail = (m) => { failures += 1; console.error(`✗ ${m}`); };
const ok = (m) => console.log(`✓ ${m}`);
const t = (name, cond) => (cond ? ok(name) : fail(name));

const page = strip(read('../src/components/IntentAIUnified.jsx'));

/* The handler body, from its signature to the first `}, [` that closes the
   useCallback. Everything below is asserted INSIDE these bounds, so a second
   `setPanel(null)` elsewhere cannot make a broken handler look fixed. */
const start = page.indexOf('const handleOpsAction = useCallback');
const end = page.indexOf('}, [', start);
const handler = start >= 0 && end > start ? page.slice(start, end) : '';

t('the operations handler is present and bounded', handler.length > 400 && handler.includes('setPanel(null)'));

const closeAt = handler.indexOf('setPanel(null)');
const resolveAt = handler.indexOf('resolveOpsAction(');
const unavailableAt = handler.indexOf("action.kind === 'unavailable'");

t('the panel is NOT closed before the action is resolved', closeAt > resolveAt && resolveAt > 0);
t('an unavailable action is handled before the close', unavailableAt > resolveAt && closeAt > unavailableAt);
t('the refusal keeps the panel and explains itself',
  /kind: 'error'/.test(handler.slice(unavailableAt, closeAt))
  && /پنل باز ماند|panel stayed open/.test(handler));

/* The rewards read the AI performs must be a real server read, and it must say
   out loud that points are not money. Both are product promises, not styling. */
const rewards = read('../src/lib/intent-ai/os/opsRewards.js');
t('the rewards card reads the real summary service',
  /rewards_points: 'summary'/.test(rewards) && /services\[method\]/.test(rewards));
t('the rewards read refuses to guess when the server is silent',
  /no points or balance were guessed/.test(rewards) && /امتیاز حدس نمی‌زنم/.test(rewards));
t('loyalty points are never presented as cash',
  /not a cash balance or guaranteed profit/.test(rewards) && /موجودی نقدی یا سود تضمینی نیست/.test(rewards));

console.log(`\nAI operations-panel close probe: ${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
if (failures) process.exit(1);
