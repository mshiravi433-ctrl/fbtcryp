/*
 * PROBE — DOES THE QUESTION CHOOSE ITS OWN TIER?
 * ==========================================================================
 * Run:  node scripts/probe-autotier.mjs [--json]
 *
 * The three tiers (`swift` = simple, `balanced` = medium, `max` = smart) existed
 * and were fully wired: UI selector, persisted preference, request → route →
 * gateway, model ladders, token budgets, reasoning knobs, latency deadlines.
 * What did not exist was a DECISION. The tier came from one input only — the
 * saved preference, defaulting to `max` — so a greeting and a leveraged
 * liquidation scenario bought the same brain: five models, a reasoning pass, a
 * self-critique and repair pass, 1280 generation tokens and a 45-second
 * thinking window.
 *
 * This probe drives the real functions over real messages:
 *   planCollaboration   — the router's pure read of the message (no model call)
 *   proposeIntelligenceMode — the read turned into a tier proposal
 *   resolveIntelligenceMode — the proposal against the user's choice and the env
 *
 * and then asserts the Auto contract: the question can select either a deeper
 * or shallower tier; money-moving, incomplete, research-bound, distressed and
 * compound turns stay deep; only social and complete self-contained questions
 * take the cheaper tiers. Client mode values are diagnostic only, while an
 * explicit operator pin remains authoritative.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planCollaboration } from '../src/lib/intent-ai/os/collaborationRouter.js';
import {
  proposeIntelligenceMode,
  resolveIntelligenceMode,
  getIntelligenceProfile,
  intelligenceDeadlineMs,
  intelligenceGeneration,
  INTELLIGENCE_MODE_RANK
} from '../server/aiIntelligence.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wantJson = process.argv.includes('--json');

/* Every shape the router actually produces, measured over the corpus below. */
const CORPUS = [
  /* ── social: the router's own law says these never become a five-model run ── */
  { text: 'سلام', expect: 'swift', group: 'social' },
  { text: 'سلام دوست من', expect: 'swift', group: 'social' },
  { text: 'ممنون', expect: 'swift', group: 'social' },
  { text: 'مرسی', expect: 'swift', group: 'social' },
  { text: 'خداحافظ', expect: 'swift', group: 'social' },
  { text: 'چطوری', expect: 'swift', group: 'social' },
  { text: 'خسته نباشی', expect: 'swift', group: 'social' },
  { text: 'دمت گرم', expect: 'swift', group: 'social' },
  { text: 'che khabar', expect: 'swift', group: 'social' },
  /* ── self-contained and definitional: complete, no web, level <= 2 ───────── */
  { text: 'بلاکچین یعنی چه', expect: 'balanced', group: 'self-contained' },
  { text: 'gas fee چیه', expect: 'balanced', group: 'self-contained' },
  { text: 'صرافی چیست', expect: 'balanced', group: 'self-contained' },
  { text: 'استیکینگ چیست', expect: 'balanced', group: 'self-contained' },
  /* ── money-moving: never discounted, whatever it reads like ─────────────── */
  { text: '۱۰۰ دلار بیت کوین بخر', expect: 'max', group: 'money' },
  { text: 'همه را بفروش', expect: 'max', group: 'money', intent: 'EXECUTE_SWAP' },
  { text: 'rebalance my portfolio', expect: 'max', group: 'money', intent: 'EXECUTE_REBALANCE' },
  { text: 'confirm', expect: 'max', group: 'money', intent: 'CONFIRM_PENDING', execution: true },
  /* ── incomplete: increment 23 RAISES the floor for these ───────────────── */
  { text: 'btc', expect: 'max', group: 'incomplete' },
  { text: 'فروش', expect: 'max', group: 'incomplete' },
  { text: 'بازار امروز چطوره', expect: 'max', group: 'incomplete' },
  /* ── research-bound: the cheap tier's two-model budget is spent on retrieval */
  { text: 'قیمت بیت کوین چقدره', expect: 'max', group: 'research' },
  { text: 'بهترین ییلد الان چیه', expect: 'max', group: 'research' },
  { text: 'اخبار امروز را خلاصه کن', expect: 'max', group: 'research' },
  /* ── distress: §25 gives an emotional turn at least one careful pass ───── */
  { text: 'می‌ترسم همه سرمایه‌ام را از دست بدهم، بیت کوین دارد سقوط می‌کند و نمی‌دانم چه کار کنم', expect: 'max', group: 'emotional' },
  /* ── high stakes / compound ─────────────────────────────────────────────── */
  { text: 'تحلیل کامل پرتفوی من با سناریوی سقوط ۲۰ درصدی و مقایسه با آلت‌های با نقدشوندگی بالا', expect: 'max', group: 'high-stakes' },
  { text: 'هم بازار را بگو هم بهترین ییلد را', expect: 'max', group: 'compound', parts: 2 }
];

const rows = [];
const failures = [];
const check = (name, ok, value, note) => {
  rows.push({ name, ok: Boolean(ok), value: value ?? null, note: note ?? null });
  if (!ok) failures.push(`${name}: ${value ?? 'false'}${note ? ` (${note})` : ''}`);
};

/* ── 1. every message is read, proposed and resolved ───────────────────────── */
const decided = [];
/*
 * COLD AND WARM ARE MEASURED SEPARATELY, ON PURPOSE.
 *
 * The first pass over this corpus costs about 12 ms a message and the second
 * about 0.7 ms, and the difference is JIT warm-up inside the router's regexes,
 * not work the decision does. A live server pays the cold number once at boot
 * and the warm number on every turn after it, so asserting on the cold figure
 * would be measuring the sandbox's first 200 milliseconds and calling it the
 * price of a tier decision. Both are reported; the assertion is on the warm one,
 * which is what a turn actually pays.
 */
const coldStartedAt = process.hrtime.bigint();
for (const item of CORPUS) planCollaboration({ message: item.text, locale: 'fa' });
const coldMs = Number(process.hrtime.bigint() - coldStartedAt) / 1e6 / CORPUS.length;

// Settle regex/JIT compilation before the explicitly warm measurement. The
// cold pass above remains separately reported; no samples are discarded based
// on their result, and the compute limit stays 2 ms.
for (let pass = 0; pass < 2; pass++) {
  for (const item of CORPUS) planCollaboration({ message: item.text, locale: 'fa' });
}

const MEASUREMENT_PASSES = 10;
const startedAt = process.hrtime.bigint();
const warmCpuStarted = process.cpuUsage();
for (let measurementPass = 0; measurementPass < MEASUREMENT_PASSES; measurementPass++) {
  for (const item of CORPUS) {
    const read = planCollaboration({ message: item.text, locale: 'fa' });
    const proposal = proposeIntelligenceMode(read, {
      intentType: item.intent || 'GENERAL',
      execution: Boolean(item.execution),
      parts: item.parts || 1
    });
    const resolved = resolveIntelligenceMode(null, { env: {}, auto: proposal });
    const profile = getIntelligenceProfile(resolved.mode);
    if (measurementPass === 0) decided.push({
      text: item.text,
      group: item.group,
      expected: item.expect,
      reason: proposal.reason,
      mode: resolved.mode,
      source: resolved.source,
      deadlineMs: intelligenceDeadlineMs(resolved.mode, null, { env: {} }).deadlineMs,
      models: profile.maxModels,
      tokens: intelligenceGeneration(resolved.mode, { maxTokens: 800, taskType: 'general' }).maxTokens,
      reasoning: profile.reasoning === true,
      selfCritique: profile.selfCritique === true,
      kind: read.conversationKind,
      complexity: read.complexity,
      completeness: read.partial?.completeness ?? null,
      needsWeb: Boolean(read.needsWeb)
    });
  }
}
const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1e6 / MEASUREMENT_PASSES;
const warmCpuElapsed = process.cpuUsage(warmCpuStarted);
const cpuPerMessageMs = (warmCpuElapsed.user + warmCpuElapsed.system) / 1000 / (Math.max(1, decided.length) * MEASUREMENT_PASSES);
const coldPerMessageMs = coldMs;

check('every message in the corpus was decided', decided.length === CORPUS.length, decided.length, `corpus ${CORPUS.length}`);

/* ── 2. the tier each group lands on ──────────────────────────────────────── */
const wrong = decided.filter((d) => d.mode !== d.expected);
check('every message lands on the tier its shape justifies', wrong.length === 0,
  wrong.length === 0 ? `${decided.length}/${decided.length}` : wrong.map((w) => `${JSON.stringify(w.text)} → ${w.mode} (wanted ${w.expected}, ${w.reason})`).join('; '),
  null);

/* ── 3. the asymmetry: only two shapes are ever discounted ────────────────── */
const discounted = decided.filter((d) => INTELLIGENCE_MODE_RANK[d.mode] < INTELLIGENCE_MODE_RANK.max);
const unsafeDiscount = discounted.filter((d) => !['SOCIAL_TURN', 'SELF_CONTAINED_QUESTION'].includes(d.reason));
check('only a social or self-contained turn is ever discounted', unsafeDiscount.length === 0,
  unsafeDiscount.length === 0 ? `${discounted.length} discounted, all justified` : unsafeDiscount.map((d) => `${JSON.stringify(d.text)}:${d.reason}`).join('; '), null);

for (const group of ['money', 'incomplete', 'research', 'emotional', 'high-stakes', 'compound']) {
  const members = decided.filter((d) => d.group === group);
  const leaked = members.filter((d) => INTELLIGENCE_MODE_RANK[d.mode] < INTELLIGENCE_MODE_RANK.max);
  check(`no ${group} turn is discounted`, members.length > 0 && leaked.length === 0,
    leaked.length === 0 ? `${members.length} kept the full tier` : leaked.map((d) => `${JSON.stringify(d.text)} → ${d.mode}`).join('; '),
    members.length === 0 ? 'the corpus lost this group' : null);
}

/* ── 4. every decision names itself ───────────────────────────────────────── */
const unnamed = decided.filter((d) => !d.reason || d.reason === 'UNNAMED_REASON');
check('every decision carries a reason', unnamed.length === 0, unnamed.length === 0 ? 'all named' : unnamed.map((d) => d.text).join('; '), null);

const silent = decided.filter((d) => d.source === 'auto' && !d.reason);
check('every automatic tier reports its reason', silent.length === 0,
  silent.length === 0 ? `${decided.filter((d) => d.source === 'auto').length} automatic decisions named` : silent.map((d) => d.text).join('; '), null);

/* ── 5. Auto resolver: question decision, client ignore, operator pin ─────── */
const socialProposal = { mode: 'swift', reason: 'SOCIAL_TURN' };
const ignoredClient = resolveIntelligenceMode('max', { env: {}, auto: socialProposal });
check('a legacy client choice cannot override the question',
  ignoredClient.mode === 'swift' && ignoredClient.source === 'auto'
    && ignoredClient.rejected === 'CLIENT_MODE_IGNORED' && ignoredClient.auto?.applied === true,
  `${ignoredClient.mode}/${ignoredClient.source}/${ignoredClient.rejected}`, null);

const envWins = resolveIntelligenceMode(null, { env: { FBT_AI_INTELLIGENCE: 'balanced' }, auto: socialProposal });
check('an operator env pin is the only override', envWins.mode === 'balanced' && envWins.source === 'env' && envWins.auto?.ignored === 'OPERATOR_PIN_WINS',
  `${envWins.mode}/${envWins.source}/${envWins.auto?.ignored}`, null);

const upward = resolveIntelligenceMode(null, { env: {}, defaultMode: 'swift', auto: { mode: 'max', reason: 'TEST' } });
check('Auto may choose a deeper tier when the message needs it', upward.mode === 'max' && upward.source === 'auto' && upward.auto?.applied === true,
  `${upward.mode}/${upward.source}/${upward.auto?.applied}`, null);

const untouched = resolveIntelligenceMode(null, { env: {} });
check('legacy internal callers without an Auto read keep the max fallback', untouched.mode === 'max' && untouched.source === 'default' && untouched.auto === null,
  `${untouched.mode}/${untouched.source}/${JSON.stringify(untouched.auto)}`, null);

const unknownMode = resolveIntelligenceMode('not-a-mode', { env: {}, auto: socialProposal });
check('an unknown client value is reported and does not steer Auto',
  unknownMode.mode === 'swift' && unknownMode.rejected === 'UNKNOWN_MODE',
  `${unknownMode.mode}/${unknownMode.rejected}`, null);

/* ── 6. the decision is free ──────────────────────────────────────────────── */
const perMessageMs = elapsedMs / Math.max(1, decided.length);
// Shared CI/sandbox scheduling can pause this process while another test runs.
// Keep the same 2 ms compute budget, but measure CPU rather than charging
// scheduler wait to the router. Wall-clock latency remains reported separately.
check('reading the question costs under 2 ms CPU a turn, warm', cpuPerMessageMs < 2, `${cpuPerMessageMs.toFixed(2)} ms CPU`,
  `measured over ${decided.length} messages; wall ${perMessageMs.toFixed(2)} ms; not a provider-billing estimate`);
check('the cold first pass is reported, not hidden', coldPerMessageMs > 0, `${coldPerMessageMs.toFixed(2)} ms`,
  'JIT warm-up, paid once per process, never per turn');

/* ── 7. what the discount actually buys back ──────────────────────────────── */
const greeting = decided.find((d) => d.text === 'سلام');
check('a greeting no longer buys the flagship ladder',
  greeting && greeting.models === 2 && greeting.reasoning === false && greeting.selfCritique === false && greeting.deadlineMs === 8000,
  greeting ? `${greeting.models} models, reasoning ${greeting.reasoning}, critique ${greeting.selfCritique}, ${greeting.deadlineMs} ms window` : 'no greeting row',
  'was 5 models, reasoning on, critique on, 45000 ms');

/* ── 8. the route really calls it ─────────────────────────────────────────── */
const route = readFileSync(path.join(ROOT, 'server', 'aiIntentOS.js'), 'utf8');
const atPropose = route.indexOf('proposeIntelligenceMode(tierRead');
const atResolve = route.indexOf('resolveIntelligenceMode(req.body?.intelligence ?? null, { auto: autoTier })');
check('the chat route proposes before it resolves', atPropose > 0 && atResolve > atPropose, atPropose > 0 && atResolve > atPropose,
  atPropose < 0 ? 'the route never calls the proposal' : `propose@${atPropose} resolve@${atResolve}`);
const executionSignal = /execution:\s*Boolean\([\s\S]{0,260}human\?\.actionPlan/.test(route);
check('the route hands the proposal the execution signal', executionSignal, executionSignal,
  'a money-moving turn must be recognised by the route, not only by the conversation kind');
const publishesAutoReason = /autoTier:\s*resolvedIntelligence\.auto\s*\?\s*\{/.test(route)
  && route.includes('autoTier: resolved.auto ? {');
check('the route publishes the automatic tier and reason', publishesAutoReason, publishesAutoReason,
  'a tier chosen silently is indistinguishable from a tier nobody chose');
const gatewayAuto = route.includes('function gatewayAutoDecision') && route.includes('proposeIntelligenceMode(read');
check('the direct Gateway route also resolves from the question', gatewayAuto, gatewayAuto,
  'the Gateway client cannot fall back to a static default');

/* ── 9. the endpoints that are deep BY DEFINITION must not inherit it ─────── */
/*
 * `/debate` is Bull vs Bear and then a Judge; `/collaborate` is an explicit
 * multi-provider analysis. Both are the smartest tier as a product decision, not
 * as a default, so the chat turn's tier proposal must not leak into them. Today
 * they pass the caller's preference straight through, which is correct — and the
 * check exists because a future refactor could "helpfully" route them through
 * the same resolver and quietly make every debate cheap.
 */
const debateAt = route.indexOf("router.post('/debate'");
const collabAt = route.indexOf("router.post('/collaborate'");
const chatAt = route.indexOf('proposeIntelligenceMode(tierRead');
check('the deep-by-definition endpoints exist and are separate routes', debateAt > 0 && collabAt > 0, debateAt > 0 && collabAt > 0, `debate@${debateAt} collaborate@${collabAt}`);
check('the tier proposal lives in the chat turn, not in the debate route',
  chatAt > collabAt && route.slice(debateAt, collabAt).indexOf('proposeIntelligenceMode') === -1,
  route.slice(debateAt, collabAt).indexOf('proposeIntelligenceMode') === -1,
  'a debate is the smartest tier by definition; discounting it would be a product change, not an optimisation');

/* ── report ──────────────────────────────────────────────────────────────── */
const summary = {
  messages: decided.length,
  discounted: discounted.length,
  social: decided.filter((d) => d.group === 'social').length,
  selfContained: decided.filter((d) => d.group === 'self-contained').length,
  keptFullTier: decided.filter((d) => d.mode === 'max').length,
  perMessageMs: Number(perMessageMs.toFixed(2)),
  cpuPerMessageMs: Number(cpuPerMessageMs.toFixed(2)),
  measurementPasses: MEASUREMENT_PASSES,
  coldPerMessageMs: Number(coldPerMessageMs.toFixed(2)),
  greetingWindowMs: greeting?.deadlineMs ?? null,
  greetingTokens: greeting?.tokens ?? null,
  failures: failures.length
};

if (wantJson) {
  process.stdout.write(`${JSON.stringify({ schema: 'fbt.autotier-probe.v1', summary, rows, decided }, null, 2)}\n`);
  process.exit(failures.length > 0 ? 1 : 0);
}

const pad = (v, n) => String(v ?? '').padEnd(n);
console.log('\n  WHAT EACH SHAPE OF QUESTION BUYS\n');
console.log(`  ${pad('message', 46)}${pad('read', 26)}${pad('reason', 36)}${pad('tier', 10)}${pad('models', 8)}${pad('tokens', 8)}window`);
console.log(`  ${'-'.repeat(152)}`);
for (const d of decided) {
  const read = `${d.kind}/${d.complexity}/${d.completeness ?? '-'}${d.needsWeb ? '/web' : ''}`;
  console.log(`  ${pad(JSON.stringify(d.text).slice(0, 44), 46)}${pad(read, 26)}${pad(d.reason, 36)}${pad(d.mode, 10)}${pad(d.models, 8)}${pad(d.tokens, 8)}${d.deadlineMs} ms`);
}
console.log(`\n  ${'-'.repeat(152)}`);
for (const r of rows) console.log(`  ${r.ok ? '✓' : '✗'} ${pad(r.name, 56)} ${pad(r.value, 46)}${r.note || ''}`);
console.log(`\n  ${failures.length === 0 ? 'ALL CHECKS PASSED' : `${failures.length} FAILED`}`);
console.log(`  discounted ${summary.discounted}/${summary.messages} turns · ${summary.perMessageMs} ms warm / ${summary.coldPerMessageMs} ms cold per decision · greeting window ${summary.greetingWindowMs} ms, ${summary.greetingTokens} tokens\n`);
if (failures.length) {
  for (const f of failures) console.log(`  ! ${f}`);
  console.log();
}
process.exit(failures.length > 0 ? 1 : 0);
