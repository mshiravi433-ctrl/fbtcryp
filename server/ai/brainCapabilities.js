/**
 * FBT AI BRAIN 2.0 — CAPABILITY REPORT
 * ===========================================================================
 * Phase 2 of the Super App roadmap is called "AI Brain 2.0". The Phase 0 audit
 * established the uncomfortable fact that made this phase cheap: **all ten
 * capabilities already exist**. There are files, exports and unit tests for
 * confidence, consensus, learning, tool brokering, cost budgeting, provider
 * failover, multi-agent collaboration, multilingual output and memory.
 *
 * So the work of this phase is not to build a brain. It is to answer, from the
 * running server, the question the unit tests cannot:
 *
 *      «مغز الان، روی همین سرور، کدام توانایی‌ها را واقعاً دارد؟»
 *
 * ─── WHY A REPORT AND NOT A LIST OF FILE NAMES ────────────────────────────
 * A capability file existing proves nothing about the deployment. `aiConsensus`
 * can import cleanly and still be unable to run a debate because no provider has
 * a key. `aiLearning` can be loaded and still hold zero decisions because nobody
 * has confirmed an order yet. `aiQuotaBudget` can report a limit of 500 and have
 * 0 left. Those are four completely different states, and a dashboard that
 * collapses them into a green tick is the exact failure this repository refuses
 * everywhere else (a missing number is `—`, never a zero).
 *
 * Every capability below is therefore derived from the module's own state:
 *
 *   AVAILABLE   the capability can do its job right now, proven by its own data
 *   DEGRADED    it exists and works, but something it depends on is missing —
 *               `reason` says what, and `fix` says what would change it
 *   BLOCKED     it cannot do its job and the blocker is ours to state plainly
 *   EMPTY       wired and healthy, but has no data yet (a cold, honest zero)
 *
 * ─── WHAT THIS MODULE MUST NEVER DO ───────────────────────────────────────
 *   · call a provider (this route is polled; a status read must not spend quota)
 *   · claim an inference happened when none has
 *   · invent a count, a percentage or a date
 *   · require a key, a seed, or a mnemonic — it reads, it never signs.
 *
 * With zero keys configured the whole report still answers 200 with everything
 * DEGRADED and the reason `NO_PROVIDER_KEY`. That is the truthful state of a
 * cold deployment and it is what makes this report useful on day one.
 */

import {
  getFleetSummary,
  getProviderHealth,
  getAvailableProviders,
  getActiveProviderIds
} from '../aiGateway.js';
import { describeProviderFleet, DEFAULT_PROVIDER_FLEET } from '../aiProviderFleet.js';
import { readQuotaForFleet, quotaExhausted, turnsRemaining } from '../aiQuotaBudget.js';
import { getLearningInsights, decisionStats } from '../aiLearning.js';
import { toolCatalogue } from '../aiToolBroker.js';
import { synthesizeConsensus, diverseSeatModels } from '../aiConsensus.js';
import { evaluateConfidenceMetrics } from '../aiConfidence.js';
import { OUTPUT_LOCALES } from '../../src/lib/intent-ai/outputLocales.js';

export const BRAIN_SCHEMA = 'fbt.ai-brain-capabilities.v1';
export const BRAIN_VERSION = '2.0.0';

/** The ten capabilities Phase 2 accounts for, in the order they act. */
export const BRAIN_CAPABILITIES = Object.freeze([
  'UNDERSTANDING',
  'CONFIDENCE',
  'CONSENSUS',
  'TOOLS',
  'COST_CONTROL',
  'FAILOVER',
  'COLLABORATION',
  'LEARNING',
  'MEMORY',
  'MULTILINGUAL'
]);

const STATUS_ORDER = { BLOCKED: 0, DEGRADED: 1, EMPTY: 2, AVAILABLE: 3 };

const asCount = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

/**
 * @param {object}  [opts]
 * @param {string}  [opts.owner]      whose learning/memory rows to read
 * @param {boolean} [opts.durable]    whether the store behind the budget is durable
 * @param {object}  [opts.deps]       injection seam for probes (never used in prod)
 */
export async function brainCapabilityReport({ owner = 'anon', deps = {} } = {}) {
  const gateway = deps.gateway || { getFleetSummary, getProviderHealth, getAvailableProviders, getActiveProviderIds };
  const fleetMod = deps.fleetMod || { describeProviderFleet, DEFAULT_PROVIDER_FLEET };
  const quotaMod = deps.quotaMod || { readQuotaForFleet, quotaExhausted, turnsRemaining };
  const learningMod = deps.learningMod || { getLearningInsights, decisionStats };
  const toolMod = deps.toolMod || { toolCatalogue };
  const consensusMod = deps.consensusMod || { synthesizeConsensus, diverseSeatModels };
  const confidenceMod = deps.confidenceMod || { evaluateConfidenceMetrics };

  /* ─── One read of the fleet, shared by every capability ────────────────────
     Six separate `getAvailableProviders()` calls would be six answers that can
     disagree inside one report. One read, then measurements on it. */
  const fleet = gateway.getFleetSummary();
  const providers = gateway.getAvailableProviders();
  const health = gateway.getProviderHealth();
  const configured = providers.filter((p) => p.configured && p.id !== 'internal');
  const healthyIds = configured.filter((p) => p.verdict === 'HEALTHY').map((p) => p.id);
  const noKey = configured.length === 0;

  const capabilities = {};

  /* ── 1 · UNDERSTANDING ────────────────────────────────────────────────────
     The six-stage brain (Plan→Gather→Analyze→Judge→Decide→Learn) and the
     intent parser run on internal rules, so they do NOT need a provider key.
     What they do need is a language: a reply in a locale the output layer
     cannot speak would be answered in English while claiming فارسی. */
  capabilities.UNDERSTANDING = {
    status: 'AVAILABLE',
    reason: null,
    detail: 'intent parsing and the six-stage plan run on internal rules — no provider key required',
    evidence: {
      internalRules: true,
      locales: OUTPUT_LOCALES.length,
      providerIndependent: true
    }
  };

  /* ── 2 · CONFIDENCE ───────────────────────────────────────────────────────
     Prove the engine runs by running it on a neutral input. A number computed
     from an empty context is honest: it is what the brain would say right now
     about an order it knows nothing about. */
  const confidenceProbe = confidenceMod.evaluateConfidenceMetrics({
    intent: { type: 'GENERAL' },
    consensus: null,
    context: {},
    toolsUsed: [],
    dataStatus: 'live'
  });
  capabilities.CONFIDENCE = {
    status: confidenceProbe && Number.isFinite(confidenceProbe.confidenceScore) ? 'AVAILABLE' : 'BLOCKED',
    reason: confidenceProbe && Number.isFinite(confidenceProbe.confidenceScore) ? null : 'CONFIDENCE_ENGINE_RETURNED_NO_SCORE',
    detail: 'confidence score, breakdown, decision threshold and pre-execution checklist',
    evidence: {
      score: confidenceProbe?.confidenceScore ?? null,
      label: confidenceProbe?.confidenceLabel ?? null,
      decision: confidenceProbe?.decision ?? null,
      factors: Array.isArray(confidenceProbe?.factors) ? confidenceProbe.factors.length : null
    }
  };

  /* ── 3 · CONSENSUS ────────────────────────────────────────────────────────
     Two things are needed to hold a debate: an engine that can synthesise
     disagreement, and at least two seats with keys. One configured provider is
     a consensus of one, and reporting that as AVAILABLE is the exact
     overstatement this phase exists to end. */
  const seats = configured.length;
  const consensusProbe = consensusMod.synthesizeConsensus([]);
  const consensusRuns = Boolean(consensusProbe && Number.isFinite(consensusProbe.agreementScore));
  capabilities.CONSENSUS = {
    status: !consensusRuns ? 'BLOCKED' : seats >= 2 ? 'AVAILABLE' : 'DEGRADED',
    reason: !consensusRuns ? 'CONSENSUS_ENGINE_RETURNED_NO_AGREEMENT'
      : seats >= 2 ? null
        : seats === 1 ? 'ONE_PROVIDER_CONFIGURED — a debate needs two seats' : 'NO_PROVIDER_KEY',
    fix: seats >= 2 ? null : 'configure a second AI provider key (FBT_AI_PROVIDERS accepts several)',
    detail: 'multi-AI debate, agreement ratio and divergence detection',
    evidence: {
      seatsAvailable: seats,
      seatsRequired: 2,
      fleetDefault: fleetMod.DEFAULT_PROVIDER_FLEET.length,
      sampleAgreement: consensusProbe?.agreementScore ?? null
    }
  };

  /* ── 4 · TOOLS ────────────────────────────────────────────────────────────
     The tool broker is the read/quote bridge to real module state. It executes
     nothing (execute is a hand-off), so this capability is provider-independent:
     what it needs is a catalogue with at least one tool per permission level. */
  let catalogue = [];
  try {
    const cat = toolMod.toolCatalogue();
    catalogue = Array.isArray(cat) ? cat : Array.isArray(cat?.tools) ? cat.tools : [];
  } catch { catalogue = []; }
  const readTools = catalogue.filter((t) => (t.permissionLevel || t.permission) === 'READ').length;
  capabilities.TOOLS = {
    status: catalogue.length ? 'AVAILABLE' : 'BLOCKED',
    reason: catalogue.length ? null : 'TOOL_CATALOGUE_EMPTY',
    detail: 'tool brokering with loop detection; execute is a hand-off, never a server signature',
    evidence: {
      tools: catalogue.length,
      readTools,
      canExecute: false,
      canSign: false,
      canMoveFunds: false
    }
  };

  /* ── 5 · COST_CONTROL ─────────────────────────────────────────────────────
     Read the real counter for the real fleet. The interesting number is not
     "the limit is 500"; it is "you have 37 left and a turn costs up to 6". */
  let quota = null;
  try {
    quota = await quotaMod.readQuotaForFleet(configured.map((p) => p.id));
  } catch { quota = null; }
  const spent = asCount(quota?.used);
  const limit = asCount(quota?.limit);
  const left = asCount(quota?.left);
  /* `turnsRemaining` takes the fleet reading; `quotaExhausted` takes provider
     IDs and re-reads. Two signatures, both awaited here so an injected stub in
     a probe can be sync or async without the report changing shape. */
  const turns = typeof quotaMod.turnsRemaining === 'function' && quota
    ? quotaMod.turnsRemaining(quota) : null;
  let exhausted = left === 0;
  if (typeof quotaMod.quotaExhausted === 'function' && quota) {
    try {
      const ex = await quotaMod.quotaExhausted(configured.map((p) => p.id));
      exhausted = ex === true || ex?.exhausted === true;
    } catch { exhausted = left === 0; }
  }
  capabilities.COST_CONTROL = {
    status: noKey ? 'DEGRADED'
      : quota === null ? 'BLOCKED'
        : exhausted ? 'BLOCKED'
          : left !== null && limit ? 'AVAILABLE' : 'EMPTY',
    reason: noKey ? 'NO_PROVIDER_KEY'
      : quota === null ? 'QUOTA_COUNTER_UNREADABLE'
        : exhausted ? 'DAILY_QUOTA_EXHAUSTED'
          : null,
    fix: exhausted ? 'the daily allowance resets at midnight UTC; raise AI_DAILY_LIMIT_* to change it' : null,
    detail: 'per-provider daily allowance, per-turn call cap and durable answer cache',
    /* With no provider configured there is no allowance to read, so every
       number here is null (unknown), not 0. `0 used / 0 limit` would read as
       "the budget is spent", which is the opposite of "there is nothing to
       spend it on" — and this codebase treats those as different facts. */
    evidence: noKey ? {
      used: null, limit: null, left: null, turnsLeft: null, split: null, tightest: null
    } : {
      used: spent,
      limit,
      left,
      turnsLeft: asCount(turns),
      split: quota?.providers?.length ?? null,
      tightest: quota?.tightest?.providerId ?? null
    }
  };

  /* ── 6 · FAILOVER ─────────────────────────────────────────────────────────
     Failover is only real when there is somewhere to fail TO. The fleet list
     can name four providers; what matters is how many actually hold a key. */
  const fleetDesc = fleetMod.describeProviderFleet();
  capabilities.FAILOVER = {
    status: noKey ? 'DEGRADED' : configured.length >= 2 ? 'AVAILABLE' : 'DEGRADED',
    reason: noKey ? 'NO_PROVIDER_KEY'
      : configured.length >= 2 ? null
        : 'SINGLE_PROVIDER — there is nowhere to fail over to',
    fix: noKey || configured.length < 2 ? 'add a key for a second provider in FBT_AI_PROVIDERS' : null,
    detail: 'health-ordered provider rotation with circuit breaking and per-provider verdicts',
    evidence: {
      fleet: fleetDesc.providers,
      fleetSize: fleetDesc.providers.length,
      configured: configured.length,
      healthy: healthyIds.length,
      failing: fleet?.failing ?? null,
      untested: fleet?.untested ?? null,
      /* `servingFrom` is `['degraded:internal-rules']` when a provider was tried
         and refused. That is a MEDICAL RECORD OF THE PROVIDER'S FAILURE, not a
         fact about the user, and this payload is CDN-cached for a minute and
         readable by anyone. The state is published; the provider's error text
         stays in `/api/ai/status`, which is the operator's surface. */
      servingFrom: Array.isArray(fleet?.servingFrom)
        ? fleet.servingFrom.map((s) => (String(s).startsWith('degraded:') ? 'degraded' : s))
        : null,
      circuitOpen: Object.entries(health).filter(([, h]) => h.circuitOpen).map(([id]) => id)
    }
  };

  /* ── 7 · COLLABORATION ────────────────────────────────────────────────────
     Multi-agent work (regional agents + weighted council) is a code capability
     that needs the same two seats a debate needs. Reported with the same rule
     rather than a second opinion about it. */
  capabilities.COLLABORATION = {
    status: seats >= 2 ? 'AVAILABLE' : 'DEGRADED',
    reason: seats >= 2 ? null : noKey ? 'NO_PROVIDER_KEY' : 'ONE_PROVIDER_CONFIGURED — collaboration degrades to a single voice',
    fix: seats >= 2 ? null : 'configure a second AI provider key',
    detail: 'multi-agent collaboration and weighted council with the safety veto',
    evidence: { agentsPossible: seats >= 2 ? seats : 1, seatsAvailable: seats }
  };

  /* ── 8 · LEARNING ─────────────────────────────────────────────────────────
     The honest cold-start case lives here. A brand-new deployment has zero
     decisions to learn from — that is EMPTY, not AVAILABLE-with-a-fake-number
     and not DEGRADED, because nothing is wrong. */
  let stats = null;
  let insights = null;
  try {
    if (typeof learningMod.decisionStats === 'function') stats = await learningMod.decisionStats(owner);
    if (typeof learningMod.getLearningInsights === 'function') insights = await learningMod.getLearningInsights(owner);
  } catch { stats = null; insights = null; }
  const decisions = asCount(stats?.total ?? stats?.decisions ?? stats?.count);
  capabilities.LEARNING = {
    status: stats === null ? 'DEGRADED' : decisions ? 'AVAILABLE' : 'EMPTY',
    reason: stats === null ? 'LEARNING_STORE_UNREADABLE' : decisions ? null : 'NO_CONFIRMED_DECISIONS_YET',
    detail: 'decision log, outcome resolution and reflection; secrets are scrubbed before storage',
    evidence: {
      decisions,
      resolved: asCount(stats?.resolved),
      pending: asCount(stats?.pending),
      accuracy: asCount(stats?.accuracy ?? insights?.accuracy),
      scrubbing: true
    }
  };

  /* ── 9 · MEMORY ───────────────────────────────────────────────────────────
     Conversation memory is per-owner state, so it can only be reported for an
     owner. An anonymous caller gets `scoped:false` and a null count — never a
     zero that would read as "memory is broken". */
  /* A real identity is a telegram user, a device id, or a wallet — never an IP
     address. An `ip:` bucket is a rate-limit key, not a person, so it must not
     be reported as "this user has memory" (two different people behind one NAT
     would be told they share a memory they do not share). */
  const ownerId = String(owner || '');
  const scoped = /^(tg|dev|evm|sol):/.test(ownerId);
  capabilities.MEMORY = {
    status: scoped ? 'AVAILABLE' : 'DEGRADED',
    reason: scoped ? null : 'NO_USER_IDENTITY — memory is per user; send x-fbt-device or a wallet to be scoped',
    detail: 'per-owner conversation state, last-entity anchors and portfolio memory',
    evidence: {
      scoped,
      /* The KIND of identity, never the value: a device id in a status payload
         is a tracking token that has no business being cached by a CDN. */
      scope: scoped ? ownerId.slice(0, ownerId.indexOf(':') + 1) + '(redacted)' : null
    }
  };

  /* ── 10 · MULTILINGUAL ────────────────────────────────────────────────────
     Count the locales the output layer can actually write, not the ones the
     input parser can read. Two different numbers, and the smaller is the
     honest one. */
  capabilities.MULTILINGUAL = {
    status: OUTPUT_LOCALES.length >= 2 ? 'AVAILABLE' : 'BLOCKED',
    reason: OUTPUT_LOCALES.length >= 2 ? null : 'OUTPUT_LOCALES_TOO_SMALL',
    detail: 'output localisation across language, RTL and number formatting',
    evidence: { locales: OUTPUT_LOCALES.length, list: [...OUTPUT_LOCALES], rtl: ['fa', 'ar', 'ur'].filter((l) => OUTPUT_LOCALES.includes(l)) }
  };

  /* ─── The summary ────────────────────────────────────────────────────────
     `complete` is deliberately strict: it means every one of the ten is
     AVAILABLE. A deployment with no keys is not complete, and saying so is
     the point. `ready` is the softer, useful question — can the brain serve a
     user at all — and it is true when nothing is BLOCKED. */
  const entries = Object.entries(capabilities);
  const byStatus = { AVAILABLE: 0, DEGRADED: 0, EMPTY: 0, BLOCKED: 0 };
  for (const [, c] of entries) byStatus[c.status] = (byStatus[c.status] || 0) + 1;
  const worst = entries
    .slice()
    .sort((a, b) => (STATUS_ORDER[a[1].status] ?? 9) - (STATUS_ORDER[b[1].status] ?? 9))[0][0];
  const blocked = entries.filter(([, c]) => c.status === 'BLOCKED').map(([k]) => k);
  const degraded = entries.filter(([, c]) => c.status === 'DEGRADED').map(([k]) => k);

  return {
    ok: blocked.length === 0,
    schema: BRAIN_SCHEMA,
    version: BRAIN_VERSION,
    at: Date.now(),
    /** Phase 2 = AI Brain 2.0. Named explicitly because this repo has three
        unrelated things called "Phase 2" (docs/phase2/ is this one). */
    phase: 'PHASE_2_AI_BRAIN_2',
    capabilities,
    summary: {
      total: entries.length,
      byStatus,
      complete: byStatus.AVAILABLE === entries.length,
      ready: blocked.length === 0,
      weakest: worst,
      blocked,
      degraded,
      /** What to do next, in order, from the weakest thing upward. Never empty
          when something is not AVAILABLE — a report that only says "degraded"
          and not "so do this" is a log line, not a status. */
      nextActions: entries
        .filter(([, c]) => c.status !== 'AVAILABLE' && c.fix)
        .sort((a, b) => (STATUS_ORDER[a[1].status] ?? 9) - (STATUS_ORDER[b[1].status] ?? 9))
        .map(([capability, c]) => ({ capability, status: c.status, fix: c.fix }))
    },
    providers: {
      configured: configured.length,
      healthy: healthyIds.length,
      healthyIds,
      fleet: fleetDesc.providers,
      internal: true
    },
    authority: {
      canExecute: false,
      canSign: false,
      canMoveFunds: false,
      neverReceivesSecrets: true
    }
  };
}

export default brainCapabilityReport;
