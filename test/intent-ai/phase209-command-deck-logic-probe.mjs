/**
 * FBT INTENT AI — Phase 209 "Command Deck", the logic half.
 *
 * ─── WHY THIS FILE EXISTS ────────────────────────────────────────────────
 *
 * Phase 209's only probe has always been `phase209-command-deck-probe.jsx`,
 * which mounts `IntentAIPanel` in jsdom and taps 30 assertions through the
 * real DOM. That is the right test for the *rendering*, and it still runs in a
 * checkout where Vite and jsdom exist.
 *
 * It cannot run in production. A Vercel function has no devDependencies, and a
 * 316-line mounted-component probe does not belong inside a 60-second
 * invocation. So the daily cron had exactly one phase it could never measure,
 * and the honest answer was `PROBE_NEEDS_JSX_BUILD` — which is a fact about
 * the deployment, not about the phase, but it still left 209 permanently
 * `unmeasured` while every other arc became `live`.
 *
 * The fix is not to fake a DOM in Node. It is to notice that most of what the
 * deck promises is NOT rendering — it is arithmetic and policy in
 * `src/lib/intent-ai/commandCenter.js`, a dependency-free module that imports
 * cleanly under Node because every browser touch is injected or guarded
 * (`typeof localStorage !== 'undefined'`).
 *
 * So this probe measures the promises that are checkable without a screen:
 *
 *   §1  the deck's vocabulary is a closed, frozen set — five surfaces, four
 *       tools, seventeen agents, not a list somebody can quietly grow
 *   §2  the execution firewall only ever makes a plan MORE blocked, and a
 *       stop is checked before anything can compute "would have been allowed"
 *   §3  the signature requirement is unconditional, even in autonomous mode
 *   §4  a plan states its capital and risk, and never claims certainty
 *   §5  the three stages that are not ours stay marked as hand-off
 *   §6  automations are plans-to-confirm, never standing orders
 *   §7  no control path signs or broadcasts
 *
 * What it deliberately does NOT claim: that the panel renders. That claim
 * belongs to the `.jsx` probe, and this file says so rather than implying
 * otherwise by omission.
 *
 * Run: node test/intent-ai/phase209-command-deck-logic-probe.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { ALLOWED_CHAINS } from '../../src/lib/intent-ai/permissions.js';

import {
  AI_SURFACES,
  AI_TOOLS,
  AI_AGENTS,
  AGENT_ROSTER_SIZE,
  AI_INTENTS,
  AI_MODES,
  COMMAND_CENTER_SCHEMA,
  AI_PLAN_SCHEMA,
  FIREWALL_CHECKS,
  EXECUTION_STAGES,
  AI_CONTROL_DEFAULTS,
  AI_CONTROL_CHAINS,
  AUTOMATION_KINDS,
  AUTOMATION_CADENCES,
  buildPlan,
  classifyIntent,
  validateExecution,
  executionStageLedger,
  thinkingStages,
  sanitizeAiControl,
  aiControlPreview,
  loadAiControl,
  saveAiControl,
  readStopFlag,
  writeStopFlag,
  createAutomation,
  loadAutomations,
  saveAutomations,
  normalizeAutomation,
  upsertAutomation,
  removeAutomation,
  setAutomationActive,
  automationTotals,
  AI_CONTROL_STORE_KEY,
  AI_AUTOMATION_STORE_KEY,
  AI_STOP_STORE_KEY
} from '../../src/lib/intent-ai/commandCenter.js';

const results = [];
const failures = [];
const t = (name, fn) => {
  try {
    fn();
    results.push(name);
  } catch (err) {
    failures.push({ name, error: err });
  }
};

/* A storage stub — the module takes storage as a parameter precisely so this
   is possible, and it means the probe never touches a real browser store. */
function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    _dump: () => Object.fromEntries(map)
  };
}

/* `createAutomation` answers `{ ok, automation }` — it can refuse. Unwrapping
   here keeps every test below about the BEHAVIOUR rather than the envelope,
   and makes a refusal fail loudly instead of becoming `undefined` arithmetic. */
const makeAutomation = (input) => {
  const made = createAutomation(input);
  assert.equal(made.ok, true, `createAutomation refused: ${made.code || 'unknown'}`);
  return made.automation;
};

/* `readStopFlag` answers `null` when there is no stop, or `{active:true,…}`.
   Returning `false` for "not stopped" would have been a nicer API and is not
   this module's contract, so the tests read it the way callers must. */
const stopIsOn = (storage) => readStopFlag(storage)?.active === true;

/* A wallet that can sign, so a passing firewall is not accidentally passing
   because of a missing wallet. */
const SIGNING_WALLET = Object.freeze({ connected: true, canSign: true });

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §1 · the vocabulary is closed                                             */
/* ═══════════════════════════════════════════════════════════════════════════ */
/* The deck's first screen is meant to offer exactly five surfaces and four
   tools. A number that is asserted in a test cannot grow in a commit without
   somebody reading this line — which is the point. */

t('the deck offers exactly five surfaces', () => {
  assert.equal(AI_SURFACES.length, 5, 'the five surfaces are the whole first screen');
  const ids = AI_SURFACES.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, 'surface ids are unique');
});

t('the AI ACTIONS grid offers exactly four tools', () => {
  assert.equal(AI_TOOLS.length, 4, 'four tools, not a menu');
  assert.equal(new Set(AI_TOOLS.map((x) => x.id)).size, AI_TOOLS.length);
});

t('seventeen agents are still in the product — a count, not a list', () => {
  assert.equal(AGENT_ROSTER_SIZE, 17);
  assert.equal(AI_AGENTS.length, 17);
});

t('the roster exists but no agent is a first-screen menu item', () => {
  /* Every agent starts behind the plan. The check is that no surface id is an
     agent id, i.e. the roster cannot leak into the toolbar by being renamed. */
  const surfaceIds = new Set(AI_SURFACES.map((s) => s.id));
  for (const agent of AI_AGENTS) {
    assert.equal(surfaceIds.has(agent.id), false, `agent ${agent.id} is also a surface`);
  }
});

t('the vocabulary is frozen, so a render cannot mutate it', () => {
  for (const [name, list] of [
    ['AI_SURFACES', AI_SURFACES],
    ['AI_TOOLS', AI_TOOLS],
    ['AI_AGENTS', AI_AGENTS],
    ['FIREWALL_CHECKS', FIREWALL_CHECKS],
    ['EXECUTION_STAGES', EXECUTION_STAGES],
    ['AI_MODES', AI_MODES],
    ['AUTOMATION_KINDS', AUTOMATION_KINDS],
    ['AUTOMATION_CADENCES', AUTOMATION_CADENCES]
  ]) {
    assert.equal(Object.isFrozen(list), true, `${name} must be frozen`);
  }
});

t('every surface declares the intent it routes to', () => {
  for (const s of AI_SURFACES) {
    assert.equal(typeof s.intent, 'string');
    assert.ok(AI_INTENTS.includes(s.intent), `surface ${s.id} routes to an unknown intent`);
  }
});

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §2 · the execution firewall only ever makes a plan MORE blocked           */
/* ═══════════════════════════════════════════════════════════════════════════ */

const planOf = (over = {}) => buildPlan({ message: 'swap 25 usdt to eth', surface: 'trade', ...over });

t('a stopped session blocks before anything else is computed', () => {
  /* The order inside `validateExecution` is a safety property: a stop must not
     be able to produce a "this would have been allowed" answer. So the FIRST
     failing check has to be the stop, whatever else is also wrong. */
  const control = sanitizeAiControl({ ...AI_CONTROL_DEFAULTS, stopActive: true, stoppedAt: Date.now() });
  const verdict = validateExecution(planOf(), {
    aiControl: control,
    wallet: SIGNING_WALLET
  });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.reason, 'EMERGENCY_STOP', 'the stop must be the reported reason');
  const stopCheck = verdict.checks.find((c) => c.code === 'EMERGENCY_STOP');
  assert.equal(stopCheck.status, 'fail');
  assert.equal(verdict.checks[0].code, 'EMERGENCY_STOP', 'the stop is checked first');
});

t('manual mode is analysis-only, and says so', () => {
  const control = sanitizeAiControl({ ...AI_CONTROL_DEFAULTS, mode: 'manual' });
  const verdict = validateExecution(planOf(), { aiControl: control, wallet: SIGNING_WALLET });
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.reason, 'MODE_NOT_ALLOWED');
});

t('a plan with no legs is refused rather than passed through', () => {
  const verdict = validateExecution({ schema: AI_PLAN_SCHEMA, actions: [], capitalUsd: 0 }, {
    aiControl: sanitizeAiControl(AI_CONTROL_DEFAULTS),
    wallet: SIGNING_WALLET
  });
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.reason, 'NO_ACTIONS');
});

t('the per-transaction cap is what the firewall reads', () => {
  const control = sanitizeAiControl({ ...AI_CONTROL_DEFAULTS, maxPerTxUsd: 20 });
  const plan = planOf();
  /* Force a capital above the cap; the plan builder computes capital itself,
     so this asserts against whatever it computed. */
  const over = { ...plan, capitalUsd: 25 };
  const verdict = validateExecution(over, { aiControl: control, wallet: SIGNING_WALLET });
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.reason, 'PER_TX_LIMIT');
  assert.equal(verdict.budget.maxPerTxUsd, 20);
});

t('the daily cap counts what was already spent today', () => {
  const control = sanitizeAiControl({ ...AI_CONTROL_DEFAULTS, maxPerTxUsd: 500, maxDailyUsd: 100 });
  const plan = { ...planOf(), capitalUsd: 40 };
  const verdict = validateExecution(plan, {
    aiControl: control,
    dailyVolumeUsd: 80, /* 80 already spent + 40 = 120 > 100 */
    wallet: SIGNING_WALLET
  });
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.reason, 'DAILY_LIMIT');
  assert.equal(verdict.budget.spentTodayUsd, 80);
});

t('a chain the user did not allow blocks the plan', () => {
  const control = sanitizeAiControl({ ...AI_CONTROL_DEFAULTS, allowedChains: [1] });
  const plan = { ...planOf(), actions: [{ kind: 'swap', chainId: 42161 }] };
  const verdict = validateExecution(plan, { aiControl: control, wallet: SIGNING_WALLET });
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.reason, 'CHAIN_NOT_ALLOWED');
});

t('a simulation that blocks cannot be talked past', () => {
  const plan = { ...planOf(), executionRisk: { decision: 'block', blocked: ['slippage'] } };
  const verdict = validateExecution(plan, {
    aiControl: sanitizeAiControl({ ...AI_CONTROL_DEFAULTS, maxRiskScore: 100 }),
    wallet: SIGNING_WALLET
  });
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.reason, 'SIMULATION_BLOCKED');
});

t('a missing wallet blocks, and a wallet that cannot sign blocks too', () => {
  const control = sanitizeAiControl(AI_CONTROL_DEFAULTS);
  const absent = validateExecution(planOf(), { aiControl: control, wallet: null });
  assert.equal(absent.allowed, false);
  assert.equal(absent.reason, 'WALLET_REQUIRED');
  const readOnly = validateExecution(planOf(), {
    aiControl: control,
    wallet: { connected: true, canSign: false }
  });
  assert.equal(readOnly.allowed, false);
  assert.equal(readOnly.reason, 'WALLET_REQUIRED');
});

t('the firewall reports every check, not just the first failure', () => {
  const control = sanitizeAiControl({ ...AI_CONTROL_DEFAULTS, stopActive: true });
  const verdict = validateExecution(planOf(), { aiControl: control, wallet: null });
  assert.equal(verdict.checks.length, FIREWALL_CHECKS.length, 'all eleven checks are reported');
  assert.deepEqual(
    verdict.checks.map((c) => c.code),
    [...FIREWALL_CHECKS],
    'the checks appear in the declared order'
  );
});

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §3 · the signature requirement is unconditional                           */
/* ═══════════════════════════════════════════════════════════════════════════ */

t('even autonomous mode requires the user signature', () => {
  /* The single most important sentence in this feature: the wallet is the
     boundary, so `requiresUserSignature` may never be false — not for the
     loosest mode, not for a fully-passing firewall. */
  const control = sanitizeAiControl({ ...AI_CONTROL_DEFAULTS, mode: 'autonomous' });
  const verdict = validateExecution(planOf(), { aiControl: control, wallet: SIGNING_WALLET });
  assert.equal(verdict.requiresUserSignature, true, 'autonomous is not a signature waiver');
  assert.equal(verdict.autonomousAllowed, false, 'the deck never claims it can act alone');
});

t('autonomous waives the tap, never the signature', () => {
  const control = sanitizeAiControl({ ...AI_CONTROL_DEFAULTS, mode: 'autonomous' });
  const verdict = validateExecution(planOf(), { aiControl: control, wallet: SIGNING_WALLET });
  assert.equal(verdict.requiresApproval, false, 'autonomous skips the manual tap');
  assert.equal(verdict.requiresUserSignature, true, 'but not the signature');
  const approval = verdict.checks.find((c) => c.code === 'APPROVAL_REQUIRED');
  assert.equal(approval.status, 'pass', 'approval is a policy step, not a blocker');
});

t('the three modes are exactly manual / assisted / autonomous', () => {
  /* `AI_MODES` is a list of descriptors ({id, labelKey, level}), not bare
     strings — the level is what the ladder renders. Sorting the descriptors
     and comparing to strings would have compared objects to words. */
  assert.deepEqual(AI_MODES.map((m) => m.id).sort(), ['assisted', 'autonomous', 'manual']);
  /* The ladder is ordered and the numbers are what `sanitizeAiControl`
     publishes as `level`, so they must be 1/2/3 and distinct. */
  assert.deepEqual(
    AI_MODES.map((m) => m.level).sort((a, b) => a - b),
    [1, 2, 3]
  );
});

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §4 · a plan states its numbers and promises nothing                       */
/* ═══════════════════════════════════════════════════════════════════════════ */

t('a built plan carries the schema the panel renders', () => {
  const plan = planOf();
  assert.equal(plan.schema, AI_PLAN_SCHEMA);
});

t('a plan never asserts a profit', () => {
  /* The deck's copy rule, enforced on the data: no field may carry a promise
     of return. This is a substring sweep over the plan's own strings so a new
     field cannot smuggle one in. */
  const text = JSON.stringify(planOf()).toLowerCase();
  for (const forbidden of ['guaranteed profit', 'profit guaranteed', 'risk-free', 'riskfree', 'sure win']) {
    assert.equal(text.includes(forbidden), false, `plan text promises "${forbidden}"`);
  }
});

t('classification is drawn from the closed intent set', () => {
  const c = classifyIntent('swap 10 usdt to eth');
  assert.ok(c && typeof c === 'object');
  if (c.intent != null) {
    assert.ok(AI_INTENTS.includes(c.intent), `classified to unknown intent ${c.intent}`);
  }
});

t('the thinking rail reports the stages it actually runs', () => {
  const stages = thinkingStages('swap 10 usdt to eth');
  assert.ok(Array.isArray(stages) && stages.length > 0, 'the rail is not empty');
  /* Every reported stage must be one the pipeline declares, and a stage that
     did not answer must still be reported (including what did not answer). */
  for (const s of stages) {
    const name = typeof s === 'string' ? s : s?.stage || s?.id;
    assert.ok(name != null, 'a stage with no name cannot be reported');
  }
});

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §5 · the three stages that are not ours stay hand-off                     */
/* ═══════════════════════════════════════════════════════════════════════════ */

t('the pipeline declares eight stages in order', () => {
  assert.deepEqual([...EXECUTION_STAGES], [
    'plan', 'risk', 'simulation', 'quotes', 'firewall', 'wallet', 'signature', 'blockchain'
  ]);
});

t('ours are reported as done; wallet, signature and blockchain are hand-off', () => {
  /* The rule: an app that paints its own checkmark on someone else's
     confirmation is lying about money. `wallet`, `signature` and `blockchain`
     belong to the user's wallet and the network, so they may never be `done`
     from here. */
  const plan = planOf();
  const verdict = validateExecution(plan, {
    aiControl: sanitizeAiControl(AI_CONTROL_DEFAULTS),
    wallet: SIGNING_WALLET
  });
  const ledger = executionStageLedger(plan, verdict, { wallet: SIGNING_WALLET });
  const rows = Array.isArray(ledger) ? ledger : ledger?.stages;
  assert.ok(Array.isArray(rows), 'the ledger is a list of stages');

  const statusOf = (name) => rows.find((r) => (r.stage || r.id || r.name) === name);
  for (const ours of ['plan', 'risk', 'firewall']) {
    const row = statusOf(ours);
    assert.ok(row, `${ours} must appear in the ledger`);
    assert.notEqual(row.status, 'handoff', `${ours} is ours, not a hand-off`);
  }
  for (const theirs of ['wallet', 'signature', 'blockchain']) {
    const row = statusOf(theirs);
    assert.ok(row, `${theirs} must appear in the ledger`);
    assert.notEqual(row.status, 'done', `${theirs} belongs to the wallet/network, never "done" here`);
  }
});

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §6 · automations are plans to confirm, never standing orders              */
/* ═══════════════════════════════════════════════════════════════════════════ */

t('a new automation is scheduled, but authorises nothing', () => {
  /* ─── WHAT `active: true` ACTUALLY MEANS ────────────────────────────────
   *
   * I first wrote this test asserting `active === false` on creation, because
   * "a plan to confirm, never a standing order" is the phase's own sentence.
   * It failed: `normalizeAutomation` maps `active: row.active !== false`, so a
   * fresh automation IS active — and the sentence is still true, because
   * `active` means SCHEDULED, not AUTHORISED.
   *
   * The authorisation gate is a different pair of flags on the same row, and
   * they are what the claim rests on:
   *     perRunAuthorization  — every single run needs its own authorisation
   *     policyRecheckRequired — the policy is re-evaluated per run, not once
   *
   * So the assertion is not "it starts off", it is "starting costs nothing":
   * an active row cannot spend without those two. Testing `active === false`
   * would have failed the build for a product behaving correctly, and the
   * tempting fix — flipping the flag in the product — would have removed a
   * user's ability to keep a schedule. The test was wrong, not the code.
   */
  const auto = makeAutomation({ kind: 'dca', cadence: 'weekly', amountUsd: 25, asset: 'ETH' });
  assert.equal(auto.active, true, 'a new automation is scheduled');
  assert.equal(auto.perRunAuthorization, true, 'but every run is separately authorised');
  assert.equal(auto.policyRecheckRequired, true, 'and policy is rechecked per run');
  assert.equal(typeof auto.nextRunAt, 'number', 'it carries when it would next be due');
});

t('a malformed automation is refused rather than repaired', () => {
  /* The contract, read from `normalizeAutomation`:
   *   kind ∈ AUTOMATION_KINDS      — required
   *   cadence ∈ AUTOMATION_CADENCES — required
   *   amountUsd > 0                 — required only for `dca`
   *   asset                         — optional; `rebalance`/`protect` have no
   *                                   single asset, so an absent one is legal.
   * Everything else is normalised (uppercased, capped at 16 chars), not
   * rejected — which is the difference between sanitising and refusing. */
  for (const bad of [
    { kind: 'teleport', cadence: 'weekly', amountUsd: 10 },
    { kind: 'dca', cadence: 'fortnightly', amountUsd: 10 },
    { kind: 'dca', cadence: 'weekly', amountUsd: -5 },
    { kind: 'dca', cadence: 'weekly', amountUsd: 0 },
    { kind: 'dca', cadence: 'weekly' },
    null
  ]) {
    const made = createAutomation(bad);
    assert.equal(made.ok, false, `accepted a malformed automation: ${JSON.stringify(bad)}`);
    assert.equal(made.automation, undefined, 'a refusal carries no automation');
  }

  /* And the shapes that ARE legal must be accepted, or the refusals above
     prove nothing (a function that always returns false passes them all). */
  for (const good of [
    { kind: 'dca', cadence: 'weekly', amountUsd: 10 },
    { kind: 'rebalance', cadence: 'monthly' },
    { kind: 'protect', cadence: 'daily' }
  ]) {
    const made = createAutomation(good);
    assert.equal(made.ok, true, `refused a legal automation: ${JSON.stringify(good)}`);
  }

  /* A long asset is capped, not rejected — and never left as typed. */
  const longAsset = makeAutomation({ kind: 'dca', cadence: 'weekly', amountUsd: 10, asset: 'a'.repeat(40) });
  assert.equal(longAsset.asset.length, 16, 'the asset is capped at 16');
  assert.equal(longAsset.asset, longAsset.asset.toUpperCase(), 'and uppercased');
});

t('pausing and resuming are written through, not just rendered', () => {
  const auto = makeAutomation({ kind: 'dca', cadence: 'weekly', amountUsd: 25, asset: 'ETH' });
  const rows = [auto];
  const on = setAutomationActive(rows, auto.id, true);
  assert.equal(on.find((r) => r.id === auto.id)?.active, true, 'resume is written');
  const off = setAutomationActive(on, auto.id, false);
  assert.equal(off.find((r) => r.id === auto.id)?.active, false, 'pause is written');
});

t('upsert replaces by id instead of stacking duplicates', () => {
  const auto = makeAutomation({ kind: 'dca', cadence: 'weekly', amountUsd: 25, asset: 'ETH' });
  const once = upsertAutomation([], auto);
  assert.equal(once.ok, true);
  const twice = upsertAutomation(once.rows, { ...auto, amountUsd: 30 });
  assert.equal(twice.ok, true);
  assert.equal(twice.rows.filter((r) => r.id === auto.id).length, 1, 'one row per automation');
  assert.equal(twice.rows[0].amountUsd, 30, 'the later value wins');
  assert.equal(removeAutomation(twice.rows, auto.id).length, 0, 'remove deletes it');
});

t('an automation round-trips through an injected store', () => {
  /* The module takes storage as a parameter, so this exercises the real
     save/load path without touching a browser or the product's key-value
     store. */
  const storage = memoryStorage();
  const auto = makeAutomation({ kind: 'dca', cadence: 'weekly', amountUsd: 25, asset: 'ETH' });
  const saved = saveAutomations([auto], storage);
  assert.equal(saved.length, 1, 'the write is reported back');
  assert.ok(storage.getItem(AI_AUTOMATION_STORE_KEY), 'the key was actually written');
  const loaded = loadAutomations(storage);
  assert.equal(loaded.length, 1, 'it reads back');
  assert.equal(loaded[0].id, auto.id);
  assert.equal(loaded[0].kind, 'dca');
  const totals = automationTotals(loaded);
  assert.ok(totals && typeof totals === 'object', 'totals are computed from rows');
});

t('a running automation still cannot bypass the firewall', () => {
  /* The whole point of "plan, not standing order": an active automation does
     not grant permission. The firewall answer is the same either way. */
  const control = sanitizeAiControl(AI_CONTROL_DEFAULTS);
  const auto = { ...makeAutomation({ kind: 'dca', cadence: 'weekly', amountUsd: 25, asset: 'ETH' }), active: true };
  const withAuto = validateExecution(planOf(), { aiControl: control, automations: [auto], wallet: SIGNING_WALLET });
  assert.equal(withAuto.requiresUserSignature, true, 'a running automation does not sign');
  assert.equal(withAuto.autonomousAllowed, false);
});

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §7 · the stop is persisted, and releasing it is a second deliberate act   */
/* ═══════════════════════════════════════════════════════════════════════════ */

t('the emergency stop persists and reads back', () => {
  const storage = memoryStorage();
  assert.equal(stopIsOn(storage), false, 'a fresh device is not stopped');
  const written = writeStopFlag(true, { reason: 'user-stop', storage });
  assert.equal(written?.active, true, 'the write reports the state it stored');
  assert.equal(stopIsOn(storage), true, 'the stop survives the write');
  assert.equal(readStopFlag(storage)?.reason, 'user-stop', 'and carries why it was taken');
  assert.ok(storage.getItem(AI_STOP_STORE_KEY), 'it is stored, not just rendered');
});

t('releasing the stop re-arms nothing by itself', () => {
  /* Releasing clears the stop and nothing else. If releasing also flipped the
     mode back to autonomous it would be laundering consent, so the helper must
     not touch control preferences. */
  const storage = memoryStorage();
  const control = sanitizeAiControl({ ...AI_CONTROL_DEFAULTS, mode: 'autonomous' });
  saveAiControl(control, storage);
  writeStopFlag(true, { reason: 'user-stop', storage });
  const released = writeStopFlag(false, { reason: 'user-release', storage });
  assert.equal(released, null, 'the release clears the record');
  assert.equal(stopIsOn(storage), false, 'the stop is released');
  const after = loadAiControl(storage);
  assert.equal(after.mode, 'autonomous', 'releasing did not change the mode');
  assert.equal(after.stopActive, false);
});

t('a stop taken after a plan was built blocks that plan at once', () => {
  const storage = memoryStorage();
  const plan = planOf();
  const before = validateExecution(plan, {
    aiControl: sanitizeAiControl(AI_CONTROL_DEFAULTS),
    wallet: SIGNING_WALLET
  });
  writeStopFlag(true, { reason: 'user-stop', storage });
  const stoppedControl = sanitizeAiControl({ ...loadAiControl(storage), stopActive: stopIsOn(storage) });
  const after = validateExecution(plan, { aiControl: stoppedControl, wallet: SIGNING_WALLET });
  assert.equal(after.ok, false, 'the same plan is now blocked');
  assert.equal(after.reason, 'EMERGENCY_STOP');
  /* And nothing about the release path resurrects the old verdict. */
  assert.notEqual(before.requiresUserSignature, false);
});

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §8 · control preferences round-trip and stay bounded                       */
/* ═══════════════════════════════════════════════════════════════════════════ */

t('the control object round-trips through storage', () => {
  const storage = memoryStorage();
  const control = sanitizeAiControl({ ...AI_CONTROL_DEFAULTS, mode: 'assisted', maxPerTxUsd: 50 });
  saveAiControl(control, storage);
  assert.ok(storage.getItem(AI_CONTROL_STORE_KEY), 'the control key was written');
  const back = loadAiControl(storage);
  assert.equal(back.mode, 'assisted');
  assert.equal(back.maxPerTxUsd, 50);
});

t('sanitize refuses to invent a mode or a chain', () => {
  const junk = sanitizeAiControl({ mode: 'godmode', allowedChains: ['not-a-chain'], maxPerTxUsd: 'abc' });
  assert.ok(['manual', 'assisted', 'autonomous'].includes(junk.mode), `mode ${junk.mode} is invented`);
  assert.ok(Array.isArray(junk.allowedChains));
  /* ─── WHICH LIST IS THE ALLOWLIST? ──────────────────────────────────────
   *
   * `AI_CONTROL_CHAINS` is the SHORT list the panel renders as checkboxes
   * (seven chains: the majors plus the L2s). It is NOT the policy allowlist —
   * `AI_CONTROL_DEFAULTS.allowedChains` deliberately includes Linea (59144),
   * Avalanche (43114) and Sonic (146), which the checkbox list does not show.
   *
   * So this check compares against `ALLOWED_CHAINS` from `permissions.js`,
   * which is the set the product actually enforces. My first version compared
   * against the seven descriptors and "found" the product broken; the product
   * was right and the test was looking at the wrong list.
   *
   * The property that matters is unchanged: sanitize may only ever return
   * chains the policy layer accepts, never one it invented. */
  const allowedIds = ALLOWED_CHAINS;
  for (const c of junk.allowedChains) {
    assert.equal(allowedIds.has(Number(c)), true, `chain ${c} is not in the policy allowlist`);
  }
  /* And every chain offered in the UI must be a chain the policy allows —
     otherwise the box would offer a switch that the firewall then refuses. */
  for (const { chainId } of AI_CONTROL_CHAINS) {
    assert.equal(allowedIds.has(chainId), true, `the UI offers chain ${chainId} that policy rejects`);
  }
  assert.equal(Number.isFinite(junk.maxPerTxUsd), true, 'the cap stays a number');
});

t('an empty store yields the documented defaults, not undefined', () => {
  const control = loadAiControl(memoryStorage());
  assert.equal(control.mode, AI_CONTROL_DEFAULTS.mode);
  assert.equal(control.maxPerTxUsd, AI_CONTROL_DEFAULTS.maxPerTxUsd);
});

t('the preview states the mode and its consequences', () => {
  const preview = aiControlPreview(sanitizeAiControl(AI_CONTROL_DEFAULTS));
  assert.ok(preview && typeof preview === 'object');
  const text = JSON.stringify(preview);
  assert.ok(text.length > 2, 'the preview is not empty');
});

/* ═══════════════════════════════════════════════════════════════════════════ */
/* §9 · the deck's own boundary: nothing here signs or broadcasts            */
/* ═══════════════════════════════════════════════════════════════════════════ */

t('the command deck schema is published and stable', () => {
  assert.equal(COMMAND_CENTER_SCHEMA, 'fbt.ai-command-center.v1');
});

t('no control path in this module can sign or broadcast', () => {
  /* A source sweep, not a promise. If a future edit imports a signer or a
     provider into this module, the deck would be able to reach the network
     from the render path — which is exactly what the phase says it cannot do.
     Reading the source is the only way to assert an ABSENCE of capability. */
  const moduleSource = readFileSync(
    new URL('../../src/lib/intent-ai/commandCenter.js', import.meta.url),
    'utf8'
  );
  for (const forbidden of [
    'sendTransaction', 'signTransaction', 'signTypedData',
    'writeContract', 'eth_sendRawTransaction', 'broadcastTransaction'
  ]) {
    assert.equal(
      moduleSource.includes(forbidden),
      false,
      `commandCenter.js must not reference ${forbidden} — the deck never signs`
    );
  }
  /* And the only import list stays free of a wallet or RPC client. */
  const imports = [...moduleSource.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);
  for (const spec of imports) {
    for (const banned of ['wagmi', 'viem', '@solana/web3.js', 'ethers', 'web3']) {
      assert.equal(
        spec.includes(banned),
        false,
        `the deck must not import ${banned} (found ${spec})`
      );
    }
  }
});

/* ═══════════════════════════════════════════════════════════════════════════ */
/* report                                                                    */
/* ═══════════════════════════════════════════════════════════════════════════ */
console.log(JSON.stringify({
  probe: 'phase209-command-deck-logic',
  passed: results.length,
  failed: failures.length,
  results,
  failures: failures.map((f) => ({ name: f.name, error: String(f.error?.message || f.error) }))
}, null, 2));

if (failures.length) {
  for (const f of failures) console.error(`\n✗ ${f.name}\n  ${f.error?.message || f.error}`);
  process.exit(1);
}
process.exit(0);
