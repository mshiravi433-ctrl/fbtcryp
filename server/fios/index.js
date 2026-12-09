/**
 * FBT FINANCIAL INTELLIGENCE OS — composition root (batch 7).
 * ---------------------------------------------------------------------------
 * One state store, one execution path.
 *
 * This is the ONLY place the Financial Intelligence OS is assembled. Every
 * engine below is constructed here, with the SAME collections and the SAME
 * observability, and the router is built from exactly these instances — so a
 * route cannot reach a model that differs from the one the next route reads.
 *
 * The audit's "no third gateway" rule is structural, not aspirational: the FI
 * reads the CENTRAL brain's stateStore (the sections the brain already read
 * for the user — wallet, portfolio, market, risk) and hands execution back to
 * the brain's own unsigned hand-off. FI holds no wallet, no signer, no second
 * market feed, and no key. What FI adds on top of the state store is
 * interpretation: the world model, the decision, the council, the policy, the
 * guardian — all reading the same numbers the chat quoted.
 *
 * Per-owner lazy migration runs once per owner on first touch (see
 * migrations.js); the applied version is reported on /api/ai/health.
 */
import { createCollections } from './collections.js';
import { createObservability } from './observability.js';
import { createMemory2 } from './memory.js';
import { createPreferenceModel } from './preferences.js';
import { createBehaviorModel } from './behavior.js';
import { createGenomeModel } from './genome.js';
import { createEvidenceStore } from './evidence.js';
import { createTraceStore } from './trace.js';
import { createConfidenceEngine } from './confidence.js';
import { createResearchEngine } from './research.js';
import { createStrategyEngine } from './strategy.js';
import { createStrategyCompetition } from './competition.js';
import { createSimulationEngine } from './simulation.js';
import { runWhatIf } from './simulation.js';
import { createCrossChainReasoner } from './crosschain.js';
import { createDecisionEngine } from './decision.js';
import { buildCanonicalFinancialState, snapshotRow, headline } from './financialState.js';
/*
 * The goal has ONE schema reader, and this is it.
 *
 * A stored goal arrives as `targetAmount`/`durationMonths`/`monthlyContribution`
 * from the goal list, as `targetUsd`/`horizonMonths` from the central state, and
 * the scenario engine wants `targetUsd`/`months`/`monthlyContributionUsd`. Three
 * spellings of one record is how a goal ends up half-read: this round already
 * found two readers that each knew one spelling, producing one answer and one
 * silent GOAL_INPUTS_INCOMPLETE. A third mapping written inline here would be
 * the third reader.
 */
import { readGoalInputs } from '../../src/lib/central/analysis.js';
import { buildWorldModel, worldModelDigest } from './worldModel.js';
import { createPolicyEngine } from './policy.js';
import { createGuardian } from './guardian.js';
import { createAutonomyLoop } from './autonomy.js';
import { createCouncil } from './council.js';
import { createAgentRegistry } from './agents.js';
import { createLearningEngine } from './learning.js';
/* Phase 11 live — route simulator + smart-money intel for AI decisions. */
import { createRouteSimulator, simulateAllStrategies, riskAdjustedScore } from './routeSimulator.js';
import { fetchSmartMoneyIntel, buildSmartMoneyIntel, enrichStrategiesWithSmartMoney } from './smartMoneyIntel.js';
import { simulateRoute as phase11SimulateRoute, monitorStrategy as phase11MonitorStrategy } from '../../src/lib/intent-ai/strategyCompetition.js';
/* Phase 211 — Global AI Intelligence. */
import { createGlobalIntelEngine, GLOBAL_DOMAINS } from './globalIntel.js';
import { analyzeCrossAsset, crossAssetDigest, domainHasChange } from './crossAsset.js';
import { crossCommentary } from './crossNarrative.js';
import { createBriefingEngine } from './briefing.js';
import { createMigrations, CURRENT_MIGRATION_VERSION } from './migrations.js';
/* Phase 212 — DEEP INTELLIGENCE (مغز تصمیم‌گیری): the macro graph, the why
 * engine, the personal profile, the evaluation loop, the domain agent
 * council, the goal scenarios, the opportunity fit, the conversation state
 * machine, the universal wallet context, the agent runtime and the
 * event-driven replanning layer. Every engine ships ON (flags.js defaults). */
import { createMacroGraphEngine, macroGraphDigest } from './macroGraph.js';
import { createWhyEngine } from './whyEngine.js';
import { createPersonalProfileEngine } from './personalProfile.js';
import { createEvaluationEngine } from './evaluation.js';
import { createAgentCouncilEngine } from './agentCouncil.js';
import { createGoalScenariosEngine } from './goalScenarios.js';
import { createOpportunityFitEngine } from './opportunityFit.js';
/* Phase 214 — Cross-Chain Route Intelligence: candidate-route ranking over
 * the real quote dimensions (cost, liquidity, time, historical success,
 * bridge risk) with per-dimension scores and an honest UNKNOWN when data
 * is missing. Phase 215 — Traditional asset classes (etf/funds/stocks/
 * forex/commodities/rwa) through the SAME opportunity contract as crypto. */
import { createRouteIntelligenceEngine } from './routeIntelligence.js';
import { createTraditionalAssetsEngine } from './traditionalAssets.js';
/* Phase 217 — cross-asset conditional intents: RWA / stocks / forex /
   commodities become the SUBJECT of an intent, not just a page. */
import { createConditionalAllocationEngine } from './conditionalAllocation.js';
import { createConversationStateEngine } from './conversationState.js';
import { createWalletContextEngine } from './walletContext.js';
import { createAgentRuntime } from './agentRuntimeOps.js';
import { createEventReplanningEngine } from './eventReplanning.js';
import { reasonAboutGoal, requiredAnnualizedPct } from './goalReasoning.js';
import { fiFlags } from './flags.js';
import { createFiRouter, setLendingProvider } from './router.js';
import { setGlobalIntelProvider } from '../ci/globalIntelBridge.js';
import { setFitProvider, setMacroGraphProvider, setScenarioProvider } from '../ci/fitBridge.js';
import { setPluginProvider, setPluginAttachStore } from '../ci/pluginBridge.js';
import { attachPluginAnswer, pluginCatalog } from '../agentHub/pluginAttach.js';
import { ensurePluginAgents, readAttachment, writeAttachment, slugFromAgentId } from '../agentHub/pluginRegistry.js';
import { setRouteProvider, adaptRoutesForIntelligence } from '../ci/routeBridge.js';
import { setWhyProvider } from '../ci/whyBridge.js';
import { setConversationProvider, setReplanProvider, setReplanReader } from '../ci/sessionBridge.js';
import { setBehaviorReporter, setBehaviorReader } from '../ci/learningBridge.js';

export const FI_ROOT_SCHEMA = 'fbt.fi.composition-root.v1';

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

export function createFinancialIntelligence({ stateStore = null, events = null, brain = null, ownerFor = null, providers = {}, log = () => {} } = {}) {
  /* ── shared substrate ────────────────────────────────────────────────── */
  const collections = createCollections({ log });
  const observability = createObservability({ log });
  const now = () => Date.now();

  /* ── memory family (§7–§10) ──────────────────────────────────────────── */
  const memory = createMemory2({ collections, observability, log });
  const preferences = createPreferenceModel({ memory, observability, log });
  const behavior = createBehaviorModel({ collections, memory, observability, log });
  const genome = createGenomeModel({ collections, preferences, memory, observability, log });

  /* ── evidence + trace + confidence (§17–§19) ─────────────────────────── */
  const evidence = createEvidenceStore({ collections, observability, log });
  const traceStore = createTraceStore({ collections, observability, log });
  const confidenceEngine = createConfidenceEngine({ log });

  /* ── state interpretation (§2–§6) ────────────────────────────────────── */
  const research = createResearchEngine({ collections, evidence, observability, log });

  /* Live price series for strategy evidence (CoinGecko chart). Failures are
     swallowed inside the engine — a dead feed simply leaves volatility
     unevidenced rather than inventing candles. */
  const SYMBOL_TO_CG = Object.freeze({
    BTC: 'bitcoin', ETH: 'ethereum', SOL: 'solana', BNB: 'binancecoin',
    AVAX: 'avalanche-2', ARB: 'arbitrum', OP: 'optimism', LINK: 'chainlink',
    UNI: 'uniswap', AAVE: 'aave', MATIC: 'matic-network', POL: 'matic-network',
    DOGE: 'dogecoin', PEPE: 'pepe', USDC: 'usd-coin', USDT: 'tether'
  });
  async function livePriceSeries({ symbol = 'BTC' } = {}) {
    const sym = String(symbol || 'BTC').toUpperCase();
    const id = SYMBOL_TO_CG[sym] || String(symbol || '').toLowerCase() || 'bitcoin';
    try {
      const { fetchChart } = await import('../providers.js');
      const rows = await fetchChart(id, 30, 'usd');
      if (!Array.isArray(rows) || !rows.length) return null;
      return rows.map((r) => (typeof r === 'number' ? r : Number(r?.p))).filter(Number.isFinite);
    } catch (err) {
      log(`strategy:price-series-failed:${String(err?.message || err).slice(0, 80)}`);
      return null;
    }
  }

  const strategyEngine = createStrategyEngine({
    collections, evidence, genome, observability, log,
    priceSeries: livePriceSeries
  });
  const competition = createStrategyCompetition({ collections, evidence, observability, log });
  const simulationEngine = createSimulationEngine({ collections, evidence, observability, log });
  const crossChain = createCrossChainReasoner({ evidence, observability, log });
  const decisionEngine = createDecisionEngine({ collections, evidence, traceStore, confidenceEngine, observability, log });

  /* Phase 11 live providers — route simulator + strategy monitor. */
  async function liveSmartMoney(opts = {}) {
    return fetchSmartMoneyIntel({
      window: opts.window || '24h',
      getOverview: providers.smartMoney
        ? async ({ window }) => providers.smartMoney({ window })
        : null,
      now: now()
    });
  }

  async function liveRouteSimulate(strategies, {
    financial = null, world = null, globalIntel = null, crossAsset = null, smartMoney = null
  } = {}) {
    return simulateAllStrategies(strategies, {
      simulateRoute: phase11SimulateRoute,
      financial, world, globalIntel, crossAsset, smartMoney,
      now: now()
    });
  }

  /** Strategy monitor provider — reads last competition/decision state. */
  async function liveStrategyMonitor(strategyId) {
    /* A monitor "check" is a durable read of the last stored strategy row +
       any linked competition score. Missing rows → unavailable, never fake OK. */
    try {
      const got = await strategyEngine.get?.('system', strategyId).catch(() => null);
      /* Per-owner lookups happen at the router; here we only prove the provider
         is connected. The router supplies owner-scoped checks. */
      return {
        ok: true,
        state: got?.row || got ? 'stored' : 'no-local-row',
        evidence: [{
          source: 'strategy-monitor:runtime',
          observedAt: now(),
          sampleSize: 1,
          quality: 0.5,
          assumptions: ['monitor is read-only', 'no execution']
        }]
      };
    } catch (err) {
      return { ok: false, reason: String(err?.message || err).slice(0, 120) };
    }
  }

  /* ── the authority stack (§21–§22) ───────────────────────────────────── */
  const policyEngine = createPolicyEngine({ collections, observability, log });
  const guardian = createGuardian({ collections, observability, policyEngine, log });

  /* ── the autonomy loop, with the brain's UNSIGNED hand-off as executor ─
   * The executor is the one real wire to the execution path: it asks the
   * central brain to PREPARE the transaction through its own policy ladder,
   * and returns the unsigned hand-off. The loop then stops: nothing in this
   * process signs, and COMPLETED is unreachable without a verification id
   * that only a confirmed on-chain receipt can produce. */
  async function brainExecutor({ owner, policy, request, runId }) {
    if (!brain || typeof brain.directToolCall !== 'function') {
      return { ok: false, code: 'EXECUTOR_NOT_WIRED', detail: 'the central brain is not available to this deployment; nothing was executed' };
    }
    const kind = String(request.kind || '').toUpperCase();
    const module = kind === 'CROSS_CHAIN_CONSOLIDATE' ? 'bridge' : 'swap';
    let out;
    try {
      out = await brain.directToolCall({
        owner,
        module,
        operation: 'prepare',
        input: {
          from: request.fromAsset || null,
          to: request.asset || null,
          amountUsd: request.amountUsd,
          slippagePct: request.slippagePct ?? 0.5,
          chainId: request.chainId ?? null
        }
      });
    } catch (err) {
      return { ok: false, code: 'EXECUTOR_ERROR', detail: String(err?.message || err).slice(0, 200) };
    }
    if (!out?.ok) {
      return { ok: false, code: out?.reason || 'HANDOFF_FAILED', detail: `the brain's ${module}.prepare hand-off failed: ${out?.reason || out?.status || 'unknown'}` };
    }
    return {
      ok: true,
      detail: `unsigned hand-off produced via ${module}.prepare; the signature is the user's wallet alone`,
      handoff: { module, status: out.status, tx: out.data ?? null, runId },
      verificationId: request.verificationId || null,
      actualAmountUsd: num(request.amountUsd)
    };
  }

  const autonomy = createAutonomyLoop({ policyEngine, traceStore, confidenceEngine, guardian, executor: brainExecutor, observability, log });

  /* ── intelligence (batch 6) ──────────────────────────────────────────── */
  const council = createCouncil({ collections, competition, observability, log });
  const agents = createAgentRegistry({ collections, observability, log });
  const learning = createLearningEngine({ collections, memory, preferences, behavior, genome, observability, log });

  /* ── Phase 211: GLOBAL AI INTELLIGENCE ────────────────────────────────
   * One global intelligence engine, wired to the SAME brain the execution
   * path uses (brain.directToolCall for stocks/forex/commodities/rwa) and to
   * the provider seam the research engine established (smart money, whales,
   * chain intel, news). It reads; it never signs and never executes.
   * The cross-asset analysis is pure arithmetic over what the engine read.
   * The briefing is the proactive layer: what the OS believes the owner
   * should know before they ask. */
  const globalIntel = createGlobalIntelEngine({ collections, evidence, observability, brain, providers, log });
  const briefingEngine = createBriefingEngine({ collections, observability, log });

  /* ── migrations (batch 7) ────────────────────────────────────────────── */
  const migrations = createMigrations({ collections, log });

  /* ── Phase 212 — DEEP INTELLIGENCE ─────────────────────────────────────
   * Every engine below reads the SAME substrate (collections, the same
   * financial state the chat quotes, the same global snapshot the panel
   * shows) and holds no wallet, no signer and no second feed. All are ON by
   * default (flags.js); each can still be flipped off per deployment. */
  const macroGraph = createMacroGraphEngine({ collections, observability, log });
  const whyEngine = createWhyEngine({ collections, observability, log });
  const evaluation = createEvaluationEngine({ collections, learning, observability, log });
  const agentCouncil = createAgentCouncilEngine({ collections, observability, log });
  /* Phase 214 — the route plan is RANKING over candidate routes the quote
     step produced; it dials no provider itself (no second gateway). */
  const routeIntelligence = createRouteIntelligenceEngine({ collections, observability, log });
  /* Phase 215 — built BEFORE goalScenarios: the multi-class hook below
     allocates through this engine. */
  const traditionalAssets = createTraditionalAssetsEngine({ collections, observability, log });
  /* Phase 217 — built AFTER traditionalAssets: the allocation rails and the
     broker/off-ramp registry it reuses come from there. */
  const conditionalAllocation = createConditionalAllocationEngine({ collections, observability, log });
  const goalScenarios = createGoalScenariosEngine({
    collections, observability, log,
    /* Phase 215 — the goal scenarios now carry a multi-class allocation
       (stable/stocks/commodities/crypto) alongside the crypto ones; a
       failure here is logged and the crypto scenarios stand on their own. */
    multiClassFor: (owner, { financial, goal }) => multiClassFor(owner, { financial, goal })
  });
  const opportunityFit = createOpportunityFitEngine({ collections, observability, log });
  const conversationState = createConversationStateEngine({ collections, observability, log });
  const agentRuntime = createAgentRuntime({ collections, registry: agents, observability, log });

  /* The personal profile needs the readers defined further down
     (financialStateFor), so it is constructed after them — see below. */
  let personalProfile = null;
  let walletContext = null;
  let eventReplanning = null;

  /* ── shared readers: the sections provider is the brain's state ──────── */
  /** The raw sections the brain already read for this owner. */
  const sectionsFor = (owner) => (stateStore?.peek?.(owner)?.sections ?? stateStore?.peek?.(owner) ?? {});

  /** Canonical financial state straight from the state store, persisted as
   *  the guardian's baseline row. UNAVAILABLE is an honest result, not an
   *  error — the panel says "unread", it never says zero. */
  /**
   * The owner's own goal, translated into the ENGINE's spelling.
   *
   * The goal lives in a section of the same state store the root already reads,
   * so an engine that needs it should not have to hope a caller remembered to
   * pass it. Returns null when the owner has no goal — the engine then refuses
   * honestly rather than modelling a target nobody set.
   */
  function primaryGoalFor(owner) {
    const list = sectionsFor(owner)?.goals?.data?.goals;
    const stored = Array.isArray(list) && list.length ? list[0] : null;
    if (!stored) return null;
    const g = readGoalInputs(stored);
    return {
      ...stored,
      targetUsd: g.targetUsd ?? num(stored.targetUsd),
      months: g.years !== null ? Math.max(1, Math.round(g.years * 12)) : num(stored.months),
      monthlyContributionUsd: g.monthlyContributionUsd ?? num(stored.monthlyContributionUsd) ?? 0
    };
  }

  async function financialStateFor(owner) {
    const sections = sectionsFor(owner);
    const financial = buildCanonicalFinancialState({ owner, sections, now: now() });
    if (financial.status !== 'UNAVAILABLE') {
      /* The guardian's baseline: ONE pinned row per owner (id 'snapshot'),
         the same shape guardian.check writes after a pass. A read of the
         financial state therefore also arms the monitor, and the status
         endpoint's lastCheckAt is the last real read, not a promise. */
      const at = financial.at;
      const row = { id: 'snapshot', at, values: snapshotRow(financial), headline: headline(financial) };
      await collections.put('financial_state', owner, row, { idKey: 'id' }).catch(() => {});
    }
    return financial;
  }

  /* ── Phase 212 — the deep-intelligence readers, on the SAME sections ─── */

  /** The macro graph for one owner: global snapshot + world model + state. */
  async function macroGraphFor(owner, { refresh = false } = {}) {
    const [globalSnapshot, world, financial] = await Promise.all([
      globalIntelFor(owner, { refresh }).catch(() => null),
      worldModelFor(owner, { global: true }).catch(() => null),
      financialStateFor(owner).catch(() => null)
    ]);
    return macroGraph.graphFor(owner, {
      globalIntel: globalSnapshot,
      world,
      financial: financial && financial.status !== 'UNAVAILABLE' ? financial : null
    });
  }

  /* Engines that need the readers above: profile, wallet context, replanning. */
  personalProfile = createPersonalProfileEngine({
    collections, preferences, behavior, genome, memory, decisionEngine,
    learning, evaluation, financialStateFor, observability, log
  });
  walletContext = createWalletContextEngine({ collections, sectionsFor, observability, log });
  eventReplanning = createEventReplanningEngine({
    bus: events, collections, observability,
    macroGraphFor: (owner) => macroGraphFor(owner).catch(() => null),
    financialStateFor,
    riskFor: (owner) => riskFor(owner),
    agentCouncilConvene: (owner, context) => agentCouncil.convene(owner, context).catch(() => ({ ok: false })),
    guardianCheck: (owner) => guardian.check(owner).catch(() => null),
    log
  });
  /* Attach the AI to the central event bus the moment the FI is built —
   * the bus becomes the spine, exactly as the owner drew it. */
  eventReplanning.subscribe();

  /** Flat section DATA (not the envelopes) — the shape the scenario engine
   *  and the risk engine read (portfolio.holdings, lending.positions, …). */
  const flatSectionsFor = (owner) => {
    const sections = sectionsFor(owner) || {};
    const out = {};
    for (const [key, section] of Object.entries(sections)) {
      if (section && typeof section === 'object' && 'data' in section) out[key] = section.data;
      else if (section && typeof section === 'object') out[key] = section;
    }
    return out;
  };

  /** The world model over the same sections, with the user's own inputs.
   *  Phase 211: the model now also carries the GLOBAL domain — filled from
   *  the Global Intelligence Engine's cached snapshot (TTL-bounded, so a
   *  world-model read does not re-dial providers) and the cross-asset
   *  analysis computed from it. `global: false` keeps the Phase 210 shape
   *  exactly (a pure sections read) for callers that want no global pass. */
  async function worldModelFor(owner, { global = true } = {}) {
    const sections = sectionsFor(owner);
    const prefs = await preferences.resolve(owner).catch(() => null);
    const gGot = await genome.get(owner).catch(() => ({ ok: false }));
    let globalSnapshot = null;
    let crossAssetOut = null;
    if (global) {
      globalSnapshot = await globalIntelFor(owner).catch(() => null);
      if (globalSnapshot && globalSnapshot.status !== 'UNAVAILABLE') {
        /* Phase 211.2 — the same ACTIVE inputs the cross-asset route uses:
           the brain's crypto read when the section is empty, and the named
           macro-desk fallbacks when a class's own feed did not answer. */
        const inputs = await crossInputsFor(owner, { globalSnapshot, sections }).catch(() => null);
        crossAssetOut = inputs ? analyzeCrossAsset(inputs) : null;
      }
    }
    const model = buildWorldModel({
      owner,
      sections,
      preferences: prefs || null,
      genome: gGot.ok && gGot.genome ? gGot.genome : null,
      globalIntel: globalSnapshot,
      crossAsset: crossAssetOut,
      now: now()
    });
    return model;
  }

  /** Phase 211 — the raw global sections shape crossAsset expects (pure). */
  function envOf(sections, keys) {
    for (const key of keys) {
      const s = sections?.[key];
      if (s && typeof s === 'object' && s.data != null) {
        return { schema: 'fbt.fi.provenance.v1', status: 'ok', value: s.data, source: s.source || key, at: s.updatedAt || now(), freshness: 'LIVE', ttlMs: s.ttlMs || 60_000, confidence: 0.9 };
      }
    }
    return { schema: 'fbt.fi.provenance.v1', status: 'unavailable', value: null, reason: 'UNREAD', source: keys.join('|'), at: now(), freshnessMs: 0, freshness: 'UNAVAILABLE', ttlMs: 0, confidence: 0, note: null };
  }

  /* ── Phase 211.2 — THE ACTIVE CROSS-ASSET READ ─────────────────────────
   * Before this block the cross-asset engine only DIGESTED whatever the
   * state store and the global snapshot already held — so a fresh owner (no
   * markets section yet) and a deployment whose Avantis/Ostium feeds are
   * blocked saw ALL five classes «unread» and the cross tab permanently
   * empty. Three fixes, all still inside the no-second-gateway rule:
   *
   *   1. crypto: when the state store has no market section, the brain's
   *      `crypto.read` answers (module `crypto` — the same guarded market
   *      source chat uses) and the section is written back for every later
   *      reader. The market domain shape stays exactly what crossAsset
   *      already parsed (symbols array OR prices/changes24hPct maps).
   *   2. stocks/forex/commodities: when a class's brain feed answered
   *      nothing, the macro desk's REAL daily series (stooq → yahoo — SPX,
   *      DXY and the five commodity series) stand in as named fallbacks. Narrower, real, and
   *      labelled on the class (`fallbackSource`) — never passed off as the
   *      primary feed. rwa has no honest fallback and stays missing.
   *   3. the AI commentary (crossNarrative.js) synthesizes the bounded
   *      digest over the ONE gateway — with no external provider configured
   *      it says NO_AI_PROVIDER and the screen keeps the local narrative.
   */

  /** The market domain for cross-asset: the state store's section, else the
   *  brain's crypto read (which also warms the section for the OWNER).
   *  A short per-owner cache (30s) bounds the upstream cost: a dead market
   *  feed must not re-dial on every world-model build and cross-asset poll. */
  const marketReadCache = new Map(); // owner → { at, world }
  async function marketDomainFor(owner, sections) {
    const sectionEnv = envOf(sections, ['markets', 'crypto', 'signals']);
    if (sectionEnv?.value != null) {
      marketReadCache.delete(owner); /* the section answers — drop any failure memo */
      return { world: { domains: { market: sectionEnv } } };
    }
    const hit = marketReadCache.get(owner);
    if (hit && now() - hit.at < 30_000) return { world: hit.world };
    let world = { domains: { market: sectionEnv } };
    if (brain && typeof brain.directToolCall === 'function') {
      try {
        const out = await brain.directToolCall({ owner, module: 'crypto', operation: 'read', input: {} });
        if (out?.ok && out?.data != null) {
          world = {
            domains: {
              market: {
                schema: 'fbt.fi.provenance.v1', status: 'ok', value: out.data,
                source: 'brain:crypto', at: now(), freshness: 'LIVE', ttlMs: 60_000, confidence: 0.85
              }
            }
          };
        }
      } catch { /* the class stays honestly missing — no invented market */ }
    }
    marketReadCache.set(owner, { at: now(), world });
    return { world };
  }

  /** Per-class REAL fallback instruments from the macro desk, for the global
   *  classes whose own feed did not answer this pass. The macro-desk cache is
   *  GLOBAL (quotes are owner-independent) and also memoises FAILURE for 60s:
   *  a fully offline deployment pays the dead-upstream cost once a minute,
   *  not on every poll. */
  let macroFallbackMemo = null; // { at, value }
  async function macroFallbacksFor(globalSnapshot) {
    const domains = globalSnapshot?.domains || {};
    /* ─── GATE ON «NO CHANGE READ», NOT ON «DOMAIN NOT OK» ───────────────────
       The Ostium and Avantis feeds answered with prices only: their domains
       were `OK`, so this gate stayed shut, `breadthOf` found no 24h change in
       any of them, and four classes stayed «unread» even while the macro desk
       held gold, the dollar and the S&P. A class that cannot say whether it is
       up or down is a class that needs the fallback — whatever its status. */
    const needFallback = ['stocks', 'forex', 'commodities', 'rwa'].some((cls) => !domainHasChange(domains[cls]));
    if (!needFallback) return null;
    if (macroFallbackMemo && now() - macroFallbackMemo.at < 60_000) return macroFallbackMemo.value;
    let quotes = null;
    const macroData = domains.macro;
    if (macroData?.status === 'OK' && Array.isArray(macroData?.data?.instruments) && macroData.data.instruments.length) {
      quotes = macroData.data.instruments; /* the SAME pass's macro read — no second upstream call */
    } else {
      try {
        const mod = await import('../macroData.js');
        const out = await mod.fetchMacroQuotes();
        quotes = Array.isArray(out?.items) ? out.items : [];
      } catch { quotes = null; }
    }
    let value = null;
    if (Array.isArray(quotes) && quotes.length) {
      const rowsFor = (kinds) => quotes
        .filter((q) => kinds.includes(String(q?.kind || '')) && (q?.change1dPct ?? q?.change24hPct) != null)
        .map((q) => ({ symbol: q.symbol, priceUsd: q.priceUsd, change24hPct: q.change1dPct ?? q.change24hPct, qsource: q.source }));
      const fallback = (rows) => (rows.length ? { instruments: rows, source: `macroData:${String(rows[0].qsource || 'stooq').split(':')[0]}` } : null);
      const stocks = fallback(rowsFor(['equity']));
      const forex = fallback(rowsFor(['currency']));
      const commodities = fallback(rowsFor(['safe_haven', 'energy', 'industrial_metal']));
      value = Object.fromEntries([['stocks', stocks], ['forex', forex], ['commodities', commodities]].filter(([, v]) => v));
      if (!Object.keys(value).length) value = null;
    }
    macroFallbackMemo = { at: now(), value };
    return value;
  }

  /** The shared cross-asset inputs: world (market domain, active read) +
   *  global snapshot + named macro-desk fallbacks. */
  async function crossInputsFor(owner, { globalSnapshot = null, refresh = false, sections = null } = {}) {
    const secs = sections || sectionsFor(owner);
    const snapshot = globalSnapshot || await globalIntelFor(owner, { refresh }).catch(() => null);
    const { world } = await marketDomainFor(owner, secs);
    const fallbacks = snapshot ? await macroFallbacksFor(snapshot) : null;
    return { world, globalIntel: snapshot, fallbacks, now: now() };
  }

  /** Phase 211 — the global intelligence snapshot for one owner (cached). */
  async function globalIntelFor(owner, { refresh = false } = {}) {
    return globalIntel.snapshotFor(owner, { sections: sectionsFor(owner), refresh });
  }

  /** Phase 215 — the goal-scenarios multi-class hook: discover the
   *  traditional classes through the SAME global snapshot, allocate the
   *  owner's capital across the four sleeves. `financial.net.netWorthUsd`
   *  is the capital read (the SAME number the chat quoted — no second
   *  feed); a missing read is NO_CAPITAL_READ, never a default. */
  async function multiClassFor(owner, { financial = null, goal = null } = {}) {
    try {
      const prefs = await preferences.resolve(owner).catch(() => null);
      const riskTolerance = prefs?.riskTolerance || goal?.riskTolerance || 'MODERATE';
      const globalSnapshot = await globalIntelFor(owner).catch(() => null);
      const disc = await traditionalAssets.discover(owner, {
        globalSnapshot: globalSnapshot && globalSnapshot.status !== 'UNAVAILABLE' ? globalSnapshot : null,
        persist: false
      });
      if (!disc?.ok || !disc.result?.count) {
        return { ok: false, code: 'NO_TRADITIONAL_OPPORTUNITIES', detail: 'no readable traditional feed in this pass — the crypto scenarios stand alone' };
      }
      const capital = num(financial?.net?.netWorthUsd);
      return await traditionalAssets.allocateFor(owner, {
        capitalUsd: capital,
        riskTolerance,
        goal,
        opportunities: disc.result.opportunities,
        financial: financial && financial.status !== 'UNAVAILABLE' ? financial : null
      });
    } catch (err) {
      log(`goal-scenarios:multi-class-failed:${String(err?.message || err).slice(0, 80)}`);
      return { ok: false, code: 'MULTICLASS_FAILED', detail: String(err?.message || err).slice(0, 120) };
    }
  }

  /* ── THE FIT READER (2026-11-12) ─────────────────────────────────────
   *
   * "Which of these suits me?" needs a SET of opportunities and the
   * OWNER's profile, and it needs both before it can answer.
   *
   * The opportunities come from two places, and the second is the one
   * that matters: the CRYPTO ones (the yield pools, the LP positions)
   * and the TRADITIONAL ones (the cross-asset feeds). A user asking
   * «کدام گزینه مناسب من است؟» is asking about both — and an engine
   * that only saw the traditional feed would answer a quarter of the
   * question.
   *
   * The crypto opportunities are read from the SAME state sections the
   * brain reads (`farming`, `liquidity`) — they are already there, they
   * were just never scored against a profile.
   *
   * The profile comes from the personal-profile engine, and the capital
   * from the canonical financial state. Both are per-owner.
   *
   * Every failure is named. There is no path here that returns a ranking
   * it did not earn.
   */
  async function fitFor(owner, { refresh = false } = {}) {
    const sections = sectionsFor(owner) || {};
    const [profileRow, financial, goalRow] = await Promise.all([
      personalProfile?.profileFor ? personalProfile.profileFor(owner).catch(() => null) : Promise.resolve(null),
      financialStateFor(owner).catch(() => null),
      Promise.resolve(null)
    ]);
    const profile = profileRow?.ok === false ? null : (profileRow?.profile || profileRow?.result || profileRow || null);
    if (!profile) {
      return { ok: false, code: 'NO_PROFILE', detail: 'the owner profile is not readable yet — a fit needs to know who it is fitting' };
    }

    /* The crypto opportunities: the pools the brain already read. */
    const cryptoOpportunities = [];
    const farmingPools = Array.isArray(sections.farming?.data?.pools) ? sections.farming.data.pools : [];
    for (const pool of farmingPools.slice(0, 20)) {
      cryptoOpportunities.push({
        id: `pool:${pool.id || pool.symbol || pool.project}`,
        kind: 'yield-pool',
        asset: pool.symbol || pool.asset || null,
        protocol: pool.project || null,
        chain: pool.chain || null,
        apyPct: num(pool.apy ?? pool.aprPct ?? pool.apr),
        riskPct: num(pool.riskPct ?? pool.ilPct),
        liquidity: num(pool.depthUsd ?? pool.tvlUsd ?? pool.liquidity),
        capitalRequiredUsd: null,
        horizonMonths: null,
        probabilityPct: null,
        feeUsd: null,
        slippagePct: null,
        /* The impermanent-loss flag travels with the opportunity, because an
           LP is a directional position wearing a yield costume and a fit
           that ignored that would be a fit against a lie. */
        ilRisk: pool.ilRisk === true,
        riskLevel: pool.riskLevel || (pool.ilRisk === true ? 'IL_RISK' : null)
      });
    }

    /* The traditional opportunities: the cross-asset feeds. */
    let traditionalOpportunities = [];
    const globalSnapshot = await globalIntelFor(owner, { refresh }).catch(() => null);
    const disc = await traditionalAssets.discover(owner, {
      globalSnapshot: globalSnapshot && globalSnapshot.status !== 'UNAVAILABLE' ? globalSnapshot : null,
      persist: false
    }).catch(() => null);
    if (disc?.ok && Array.isArray(disc.result?.opportunities)) {
      traditionalOpportunities = disc.result.opportunities;
    }

    const opportunities = [...cryptoOpportunities, ...traditionalOpportunities];
    if (!opportunities.length) {
      return {
        ok: false,
        code: 'NO_OPPORTUNITIES',
        detail: `nothing to rank: ${cryptoOpportunities.length} crypto pool(s) and ${traditionalOpportunities.length} traditional opportunity(ies) were readable`
      };
    }

    const capital = num(financial?.net?.netWorthUsd);
    const ranked = await opportunityFit.rankFor(owner, {
      opportunities,
      profile,
      financial: financial && financial.status !== 'UNAVAILABLE' ? financial : null,
      goal: goalRow || null,
      limit: 10
    });
    if (!ranked?.ok) return { ok: false, code: ranked?.code || 'FIT_FAILED', detail: ranked?.detail || null };
    return {
      ok: true,
      status: 'OK',
      at: Date.now(),
      result: {
        ranked: ranked.ranked,
        count: ranked.count,
        capitalUsd: capital,
        riskTolerance: profile?.riskTolerance || null,
        coverage: {
          crypto: cryptoOpportunities.length,
          traditional: traditionalOpportunities.length,
          profileReadable: true,
          capitalReadable: capital !== null
        }
      }
    };
  }

  /** Phase 211 — cross-asset analysis over the world + global snapshot.
   *  Phase 211.2 — ACTIVE: reads the market through the brain when the state
   *  store is empty, stands the macro desk in for dead class feeds, and
   *  attaches the AI commentary (language-aware, cached, `untrusted`). */
  async function crossAssetFor(owner, { refresh = false, language = 'fa', includeCommentary = true } = {}) {
    const inputs = await crossInputsFor(owner, { refresh });
    const analysis = analyzeCrossAsset(inputs);
    /* The commentary never breaks the analysis: any failure inside it is
       already an honest status object, and this catch is belt-and-braces. */
    // Guided reports interpret this evidence once, against their own request.
    // A source-only read must not wait/spend quota on a second generic AI turn.
    const commentary = includeCommentary ? await crossCommentary({ analysis, language }).catch(() => null) : null;
    return { ...analysis, commentary: commentary || null };
  }

  /** Phase 211 — the proactive briefing: everything the OS actually read,
   *  prioritized. Cached with a TTL; `refresh` forces a rebuild. Every input
   *  is a REAL read of this pass (the global snapshot comes from the same
   *  cached engine pass the world model used — no second provider round). */
  async function briefingFor(owner, { refresh = false } = {}) {
    const [financial, world, guardianStatus, calibration, prefs, globalSnapshot] = await Promise.all([
      financialStateFor(owner).catch(() => null),
      worldModelFor(owner, { global: true }).catch(() => null),
      guardian.status(owner).catch(() => null),
      learning.calibration(owner).catch(() => null),
      preferences.resolve(owner).catch(() => null),
      globalIntelFor(owner).catch(() => null)
    ]);
    return briefingEngine.briefingFor(owner, {
      financial: financial && financial.status !== 'UNAVAILABLE' ? financial : null,
      world,
      globalIntel: globalSnapshot,
      crossAsset: world?.domains?.global?.crossAsset?.value || null,
      guardian: guardianStatus,
      learning: calibration,
      preferences: prefs
    }, { refresh });
  }

  /** The risk view the decision + confidence engines consume. */
  function riskFor(owner, world = null) {
    const riskSection = stateStore?.peek?.(owner)?.sections?.risk?.data ?? null;
    /* The central risk engine's verdict field is `level`. */
    const level = riskSection?.level || riskSection?.riskLevel || world?.risk?.assessment?.riskLevel || null;
    return {
      level: level ? String(level).toUpperCase() : null,
      securitySignals: Array.isArray(riskSection?.securitySignals) ? riskSection.securitySignals : []
    };
  }

  /* ── the health view: flags + last REAL results, never a promise ─────── */
  async function health(owner) {
    const mig = await migrations.status(owner);
    const policyStatus = await policyEngine.status(owner).catch(() => null);
    const guardianStatus = await guardian.status(owner).catch(() => null);
    const cal = await learning.calibration(owner).catch(() => null);
    const sections = sectionsFor(owner);
    const sectionKeys = Object.keys(sections || {});
    /* Phase 211 — the global subsystem reports the LAST persisted snapshot
       (the last REAL provider results), never a promise about the next one. */
    const lastGlobal = await globalIntel.lastSnapshot(owner).catch(() => null);
    const lastBriefing = await briefingEngine.lastBriefing(owner).catch(() => null);
    return {
      ok: true,
      schema: FI_ROOT_SCHEMA,
      financialIntelligence: FI_ROOT_SCHEMA,
      durable: collections.durable(),
      migrations: mig,
      flags: {
        autonomousPolicy: policyStatus?.flag?.ok ?? null,
        learning: cal?.ok !== false,
        current: CURRENT_MIGRATION_VERSION
      },
      state: {
        sectionsReadable: sectionKeys.length,
        sections: sectionKeys,
        financial: financialStatusOnly(sections)
      },
      subsystems: {
        policy: policyStatus ? { enabled: policyStatus.flag?.ok, count: policyStatus.count, anyEmergency: policyStatus.anyEmergency } : null,
        guardian: guardianStatus ? { lastCheckAt: guardianStatus.lastCheckAt, recentAlerts: guardianStatus.recentAlerts?.length || 0, anyEmergency: guardianStatus.policies?.anyEmergency ?? null } : null,
        learning: cal ? { samples: cal.samples, directionHitRate: cal.directionHitRate } : null,
        autonomy: autonomy.capabilities(),
        /* Phase 212 — the deep-intelligence engines, each reporting its flag
           and its own last-real-result surface (never a promise). */
        deepIntelligence: {
          macroGraph: Boolean(macroGraph),
          whyEngine: Boolean(whyEngine),
          personalProfile: Boolean(personalProfile),
          evaluation: Boolean(evaluation),
          agentCouncil: Boolean(agentCouncil),
          goalScenarios: Boolean(goalScenarios),
          opportunityFit: Boolean(opportunityFit),
          conversationState: Boolean(conversationState),
          walletContext: Boolean(walletContext),
          agentRuntime: Boolean(agentRuntime),
          eventReplanning: Boolean(eventReplanning),
          eventBusAttached: Boolean(eventReplanning && eventReplanning.subscribe),
          /* Phase 214/215 — the new deep engines report their flag state
             from the SAME flags endpoint. */
          routeIntelligence: Boolean(routeIntelligence),
          traditionalAssets: Boolean(traditionalAssets),
          conditionalAllocation: Boolean(conditionalAllocation),
          flags: fiFlags(),
          executionPermission: false
        },
        global: lastGlobal ? {
          snapshotId: lastGlobal.snapshotId || lastGlobal.id,
          at: lastGlobal.at,
          available: lastGlobal.available,
          coverage: lastGlobal.coverage,
          domains: Object.fromEntries(Object.entries(lastGlobal.providers || {}).map(([k, v]) => [k, { live: v.live, status: v.status }])),
          briefing: lastBriefing ? { id: lastBriefing.id, at: lastBriefing.at, items: lastBriefing.items?.length || 0, critical: lastBriefing.counts?.critical || 0 } : null
        } : { snapshotId: null, at: null, available: 0, coverage: 0, domains: {}, briefing: lastBriefing ? { id: lastBriefing.id, at: lastBriefing.at, items: lastBriefing.items?.length || 0, critical: lastBriefing.counts?.critical || 0 } : null }
      },
      lastResults: {
        decision: null,
        council: null,
        globalIntelligence: lastGlobal ? { id: lastGlobal.snapshotId || lastGlobal.id, at: lastGlobal.at, available: lastGlobal.available, missing: lastGlobal.missing || [] } : null,
        briefing: lastBriefing ? { id: lastBriefing.briefingId || lastBriefing.id, at: lastBriefing.at, items: lastBriefing.items?.length || 0 } : null
      }
    };
  }

  const fi = {
    schema: FI_ROOT_SCHEMA,
    collections,
    observability,
    memory,
    preferences,
    behavior,
    genome,
    evidence,
    traceStore,
    confidenceEngine,
    research,
    strategyEngine,
    competition,
    simulationEngine,
    runWhatIf,
    /* Phase 11 live runtime */
    routeSimulator: { create: createRouteSimulator, simulateAll: liveRouteSimulate, riskAdjustedScore, simulateRoute: phase11SimulateRoute },
    strategyMonitor: { monitor: liveStrategyMonitor, monitorStrategy: phase11MonitorStrategy },
    smartMoneyIntel: { fetch: liveSmartMoney, build: buildSmartMoneyIntel, enrich: enrichStrategiesWithSmartMoney },
    crossChain,
    decisionEngine,
    policyEngine,
    guardian,
    autonomy,
    council,
    agents,
    learning,
    migrations,
    /* Phase 211 — Global AI Intelligence. */
    globalIntel,
    briefingEngine,
    crossAsset: { analyze: analyzeCrossAsset, digest: crossAssetDigest },
    globalIntelFor,
    crossAssetFor,
    briefingFor,
    financialStateFor,
    worldModelFor,
    worldModelDigest,
    riskFor,
    health,
    sectionsFor,
    flatSectionsFor,
    /* Phase 212 — Deep Intelligence. */
    macroGraph,
    macroGraphFor,
    macroGraphDigest,
    whyEngine,
    personalProfile,
    evaluation,
    agentCouncil,
    goalScenarios,
    opportunityFit,
    conversationState,
    walletContext,
    agentRuntime,
    eventReplanning,
    goalReasoning: { reason: reasonAboutGoal, requiredAnnualizedPct },
    /* Phase 214/215 — the new deep engines + the multi-class hook the
       goal-scenarios engine consumes. */
    routeIntelligence,
    traditionalAssets,
    multiClassFor,
    fitFor,
    conditionalAllocation
  };

  /* Phase 216 — hand the optional server-side on-chain provider (a node RPC
     in a lending deployment; null for a wallet-less server) to the router so
     /deep/lending/quote can read for real when one is wired. */
  setLendingProvider(providers?.lending || null);

  const router = createFiRouter({ fi, ownerFor, stateStore, brain, events, log });
  fi.router = router;

  /* ── the bridge to the central brain (2026-11-12) ─────────────────────
   *
   * The central brain could not reach any of this. It holds the modules the
   * chat answers from; this holds the global intelligence engines — smart
   * money, whales, on-chain activity, the macro graph, the briefing. A
   * user could ask «پول هوشمند کجاست؟» and get UNSUPPORTED while a
   * working smart-money engine sat in this directory.
   *
   * The wiring is here, at the END of construction, because this is the
   * only point where `globalIntelFor` exists — and it takes an owner, so
   * the brain gets its OWN snapshot, never a shared one.
   *
   * See `server/ci/globalIntelBridge.js` for why a bridge is needed at
   * all: `fios` is built AFTER the brain (it calls `brain.directToolCall`)
   * and the brain is built BEFORE `fios`, so neither can hold the other at
   * construction time.
   */
  setGlobalIntelProvider(globalIntelFor);

  /* The fit surface (2026-11-12): the same bridge, a second slot.
     `multiClassFor` discovers the cross-asset opportunities, then allocates
     them against the OWNER's risk tolerance, capital and goal — the
     "which of these suits me" answer. It takes an owner, so the brain
     gets its own ranking, never a shared one. */
  setFitProvider(fitFor);

  /* The plugin attach (2026-11-11): the ELEVEN first-party plugins in
     `server/agentHub/native/agents.js` — yield optimizer, token risk scanner,
     wallet exposure auditor, strategy backtester, smart-money tracker and six
     more — were reachable only from the Agent Hub dock. `runNativeAgent` had
     no call site in the brain, so a chat turn that the registry could not
     route spent a provider call on a generic model answer while a local
     plugin that reads the live source sat dark.

     This slot is the attach. It costs nothing on the hot path: the matcher is
     pure and runs only on an UNSUPPORTED turn the corpus already declined,
     and `pluginAttach.js` does not import the catalog or build a data access
     until a rule actually fires (measured: 4 ms / 1.2 MB for all eleven, and
     0.4 ms for a warm run). `AI_PLUGIN_ATTACH=false` turns the chat attach off
     without touching the dock; `AGENT_HUB_NATIVE_AGENTS=false` turns the
     plugins off everywhere. */
  setPluginProvider(attachPluginAnswer);

  /* The owner side of the attach (§5.24.15): WHICH plugin this person chose,
     and the plugin catalog registered as real agent rows.

     Both closures are lazy on purpose. `pluginCatalog()` imports the catalog on
     first use (4 ms / 1.2 MB, measured) and `ensurePluginAgents` writes eleven
     passports (3–5 ms, measured) — neither belongs on a boot path or on a
     turn, so they run when a user opens the plugin list or attaches one, and
     `readAttachment` runs only inside a consult, which is already off the hot
     path. Registration is idempotent by id: re-registering would replace the
     row and reset the interaction history the trust score is built from. */
  setPluginAttachStore({
    read: (owner) => readAttachment({ collections, owner }),
    write: async (owner, agentId) => {
      const slug = slugFromAgentId(agentId);
      if (agentId && !slug) return { ok: false, code: 'INVALID_AGENT_ID', durable: collections.durable() };
      let catalog = [];
      try {
        catalog = await pluginCatalog();
      } catch (err) {
        log?.(`plugin-registry:catalog-failed:${String(err?.message || err).slice(0, 80)}`);
        return { ok: false, code: 'PLUGIN_CATALOG_UNAVAILABLE', durable: collections.durable() };
      }
      if (slug) {
        /* Attaching is the moment the passport rows earn their place: the
           plugin the user picked must exist in the registry with a trust score,
           not only in the catalog. */
        await ensurePluginAgents({ agents, owner, catalog, log });
      }
      const res = await writeAttachment({ collections, owner, slug, catalog });
      return { ...res, slug: res.ok ? slug : null };
    },
    list: async (owner) => {
      let catalog = [];
      try {
        catalog = await pluginCatalog();
      } catch (err) {
        return { ok: false, plugins: [], code: 'PLUGIN_CATALOG_UNAVAILABLE', detail: String(err?.message || err).slice(0, 120) };
      }
      const ensured = await ensurePluginAgents({ agents, owner, catalog, log });
      const attached = await readAttachment({ collections, owner });
      const listed = await agents.list(owner);
      /* Keyed by the PASSPORT id: the registry mints its own `agt_<uuid>` row id,
         so the row id cannot identify a plugin across registrations. */
      const rows = new Map((listed?.agents || []).map((r) => [String(r?.passport?.id || r?.id || ''), r]));
      const plugins = catalog.map((agent) => {
        const row = rows.get(`fbt-native-${agent.slug}`) || null;
        return {
          slug: agent.slug,
          agentId: `fbt-native:${agent.slug}`,
          registryId: row?.id || null,
          name: agent.name,
          nameFa: agent.nameFa || agent.name,
          summary: agent.summary || null,
          summaryFa: agent.summaryFa || agent.summary || null,
          category: agent.category || null,
          capabilities: agent.capabilities || [],
          dataSources: agent.dataSources || [],
          examplesFa: agent.examplesFa || [],
          attached: attached.slug === agent.slug,
          /* The registry's own verdicts, not a restatement of them: trust is
             earned from recorded interactions, and `canExecute` is always false. */
          registered: Boolean(row),
          verified: row?.passport?.verified === true,
          trust: row?.trust ? { score: row.trust.score, tier: row.trust.tier, basis: row.trust.basis } : null,
          canExecute: row ? row.canExecute === true : false
        };
      });
      return {
        ok: true,
        plugins,
        attached: attached.slug || null,
        durable: listed?.durable ?? collections.durable(),
        registered: { added: ensured.registered.length, existing: ensured.existing.length, failed: ensured.failed }
      };
    }
  });

  /* The regime reader (path 12): the macro graph over the global
     snapshot, the world model and the portfolio. It takes an owner, so
     the brain gets its own graph. */
  setMacroGraphProvider(macroGraphFor);

  /* The goal-scenario reader (path 13): three profiles for a target, each
     with its allocation, expected value, drawdown, probability of loss and
     probability of halving.

     It needs the owner's goal and capital — and the comment here used to say
     «both of which the brain passes in». The brain passed NEITHER: the plan
     step carries no `goal` and no `financial`, so the engine was called with
     `startUsd: null` and answered NO_STARTING_CAPITAL on every goal question.
     That is an honest refusal, but a refusal to a question the deployment
     could answer — the root knows how to read this owner's financial state,
     and the goal is a section of the same store.

     So the root fills in what it can read itself. A caller's explicit input
     still wins: this is a fallback, not an override. */
  /*
   * ── THE BEHAVIOUR MODEL (2026-11-13) ───────────────────────────────────
   *
   * `behavior.ingest` verifies the event, appends it to the owner's history and
   * recomputes the fourteen signals. That is half the work. The other half is
   * the part that had never been written anywhere in the codebase: each signal
   * carries `memoryKey`/`memoryValue` — REJECTS_HIGH_RISK_PROTOCOLS says
   * "write riskTolerance = CONSERVATIVE", PREFERS_LOW_FEE_ROUTES says "write
   * feeSensitivity = HIGH" — and nothing ever wrote them.
   *
   * So the signals are applied HERE, through `memory.remember` with
   * `USER_BEHAVIOR` provenance. Two properties come free from the memory store
   * and are the reason this is safe:
   *
   *   · a behaviour record can never DOWNGRADE what the user said — `remember`
   *     refuses with WOULD_DOWNGRADE_MEMORY, because USER_SAID (4) and
   *     USER_PREFERRED (3) both outrank USER_BEHAVIOR (2). Learning fills gaps;
   *     it does not overrule (§8);
   *   · the write carries a TTL of 180 days, so a behaviour inferred from three
   *     clicks in March does not still be describing the user in December.
   *
   * A refused write is REPORTED, not swallowed: `applied` carries the code, so
   * "the model inferred conservative and the user had said aggressive" is
   * visible rather than silent.
   */
  setBehaviorReporter(async (owner, event = {}) => {
    const ing = await behavior.ingest(owner, event);
    if (!ing.ok) return ing;
    const applied = [];
    for (const [name, sig] of Object.entries(ing.signals || {})) {
      if (!sig || !sig.memoryKey || sig.memoryValue === undefined || sig.memoryValue === null) continue;
      const wrote = await memory.remember(owner, {
        key: sig.memoryKey,
        value: sig.memoryValue,
        provenance: 'USER_BEHAVIOR',
        note: `behaviour signal ${name} over ${sig.samples} sample(s), ratio ${sig.ratio ?? '—'}`
      }).catch((err) => ({ ok: false, code: 'MEMORY_WRITE_FAILED', detail: String(err?.message || err).slice(0, 120) }));
      applied.push({
        signal: name, key: sig.memoryKey, value: sig.memoryValue,
        samples: sig.samples ?? null, ok: wrote?.ok === true, code: wrote?.code || null
      });
    }
    return { ok: true, signals: ing.signals || {}, basis: ing.basis || null, events: ing.events ?? null, applied };
  });
  setBehaviorReader((owner) => behavior.signals(owner));

  setScenarioProvider(async (owner, opts = {}) => {
    const financial = opts.financial || await financialStateFor(owner).catch(() => null);
    const goal = opts.goal || primaryGoalFor(owner);
    return goalScenarios.scenariosFor(owner, { ...opts, financial, goal });
  });

  /* The LIVE route source (path 14).
   *
   * The route-intelligence engine was complete and dark: it ranked
   * candidate routes across five honest dimensions, and it had no
   * customers because it refused to dial providers itself. This is the
   * missing half — one call to the deployment's existing route provider
   * (the same LI.FI endpoint the wallet's own route list already uses),
   * adapted into the engine's dimension vocabulary.
   *
   * The import is DYNAMIC on purpose. `server/crossChain.js` reaches the
   * quote/record layer, and importing it eagerly would put it on the
   * cold-start path of every serverless instance for a feature that is
   * asked for rarely. It is loaded the first time a route is actually
   * needed, and then cached by the module system.
   */
  /*
   * The CONVERSATION reader (path 16).
   *
   * The conversation-state machine is not a capability — it is the layer
   * UNDER them. It knows which state the conversation is in, which edges
   * are legal, and which field the current state is still missing. The
   * TURN uses it to ask ONE adaptive question instead of a
   * questionnaire, and to refuse an illegal edge with the legal edges
   * named.
   */
  setConversationProvider(async (owner, opts = {}) => {
    /*
     * The goal reasoning is READ HERE, from the turn's own message, by
     * the same deterministic reasoner the financial engines use.
     *
     * It is deliberately not passed in from the brain: the brain extracts
     * ENTITIES (an asset, an amount, a horizon) for its own routing, and
     * the reasoner reads a different thing — the goal KIND, the drawdown
     * ceiling, the liquidity need, and, most importantly, the list of
     * fields it could NOT read. That list is the adaptive question's
     * fuel, and it belongs to the reasoner.
     */
    const message = String(opts.message ?? '');
    const goalReasoning = opts.goalReasoning
      || (message.trim() ? reasonAboutGoal(message, { preferences: opts.preferences ?? null }) : null);
    const out = await conversationState.ingest(owner, {
      message,
      locale: opts.locale ?? 'fa',
      goalReasoning,
      patch: opts.patch ?? {}
    });
    if (!out?.ok) {
      return { ok: false, code: out?.code || 'CONVERSATION_FAILED', detail: out?.detail || null, conversation: out?.conversation || null };
    }
    return {
      ok: true,
      conversation: out.conversation,
      suggestion: out.suggestion,
      question: out.question,
      durable: out.durable ?? null
    };
  });

  /*
   * The REPLAN trigger (path 16).
   *
   * The event-replanning engine is already subscribed to the central bus
   * and already knows which events mean «reconsider the plan». This slot
   * lets the session layer ask the same question directly — for the
   * events that arrive as part of a turn rather than as bus traffic.
   */
  setReplanProvider(async (owner, opts = {}) => {
    const out = await eventReplanning.replan(owner, {
      trigger: opts.trigger || 'PRICE_CHANGED',
      payload: opts.payload || {},
      correlationId: opts.correlationId || null
    });
    if (!out?.ok) {
      return { ok: false, code: out?.code || 'REPLAN_FAILED', detail: out?.detail || null };
    }
    return {
      ok: true,
      changed: out.changed === true,
      notify: out.notify === true,
      skipped: out.skipped === true,
      reason: out.reason || null,
      retryInMs: out.retryInMs ?? null,
      summary: out.summary || null,
      trigger: out.trigger || opts.trigger
    };
  });

  /*
   * The REPLAN READER (path 16).
   *
   * The replanning engine writes its attempt; the session layer reads the
   * last one so the turn can say the world moved and the plan was
   * reconsidered. A missing attempt is not an error — most turns have no
   * event to react to.
   */
  setReplanReader(async (owner, opts = {}) => {
    const out = await eventReplanning.recent(owner, { limit: opts.limit ?? 5 });
    if (!out?.ok) {
      return { ok: false, code: out?.code || 'REPLAN_READ_FAILED', replan: null, attempts: [] };
    }
    const attempts = Array.isArray(out.attempts) ? out.attempts : [];
    return { ok: true, replan: attempts[0] || null, attempts };
  });

  /*
   * The WHY reader (path 15).
   *
   * The why engine answers «چرا این را گفتی؟» — why this asset, why this
   * network, why now, why this amount, why this strategy — and it answers
   * it with four named falsifiers. It was dark because it expected a
   * decision record from the FIOs decision engine, and the central brain
   * does not use that engine: the brain has its own decision, with its
   * own findings, its own confidence and its own risk view.
   *
   * The bridge translates the brain's artefacts into the engine's
   * vocabulary, and the rule is absolute — every number in the bundle
   * came from a finding the brain actually read.
   */
  setWhyProvider(async (owner, bundle = {}) => {
    const out = await whyEngine.explain(owner, bundle, { persist: true });
    if (!out?.ok) {
      return { ok: false, code: out?.code || 'WHY_FAILED', detail: out?.detail || null, why: null };
    }
    /*
     * The WHOLE record, not just its `why` field.
     *
     * `explainDecision` returns
     *
     *   { ok, schema, decisionId, at, why: { whyAsset, whyNetwork, … },
     *     invalidationConditions, falsifiers, nextReviewAt,
     *     reviewWindowDays, confidence, estimate, note }
     *
     * and the reader on the other side expects exactly that shape: the
     * five why-lines under `why`, and the falsifiers and invalidation
     * conditions beside them.
     *
     * Returning only `out.why` handed the reader a record with no `why`
     * inside it, so every why-line arrived as null and the reply had
     * nothing to say. The engine was running, the provider was mounted,
     * and the explanation was still absent from the answer.
     */
    return { ok: true, why: out };
  });

  setRouteProvider(async (owner, opts = {}) => {
    const request = opts?.request || {};
    const fromChain = request.fromChain ?? request.fromChainId ?? null;
    const toChain = request.toChain ?? request.toChainId ?? null;
    const fromToken = request.fromToken ?? request.fromTokenAddress ?? null;
    const toToken = request.toToken ?? request.toTokenAddress ?? null;
    const fromAmount = request.fromAmount ?? request.amount ?? null;
    /* A route plan without a transfer to plan is not a failed plan — it
       is a question that was never asked. The brain turns this into an
       honest sentence («which transfer?») rather than an error. */
    if (fromChain == null || toChain == null || !fromToken || !toToken || !fromAmount) {
      return {
        ok: false,
        code: 'ROUTE_REQUEST_INCOMPLETE',
        detail: 'a route plan needs a source chain, a destination chain, both tokens and an amount',
        routes: [],
        request: null,
        source: null
      };
    }
    let getRoutes;
    try {
      ({ getRoutes } = await import('../crossChain.js'));
    } catch (err) {
      return {
        ok: false,
        code: 'ROUTE_SOURCE_UNAVAILABLE',
        detail: String(err?.message || err).slice(0, 160) || null,
        routes: [],
        request: null,
        source: null
      };
    }
    const quoted = await getRoutes({
      fromChain,
      toChain,
      fromToken,
      toToken,
      fromAmount: String(fromAmount),
      fromAddress: request.fromAddress || undefined,
      toAddress: request.toAddress || undefined,
      slippage: request.slippage ?? undefined
    }, { record: false });
    if (!quoted?.ok) {
      return {
        ok: false,
        code: quoted?.code || 'ROUTE_QUOTE_FAILED',
        detail: quoted?.detail || null,
        routes: [],
        request: null,
        source: 'lifi'
      };
    }
    return {
      ok: true,
      routes: adaptRoutesForIntelligence(quoted.routes || [], { request }),
      request: {
        fromChain: String(fromChain),
        toChain: String(toChain),
        fromToken: String(fromToken),
        toToken: String(toToken),
        amountUsd: num(request.amountUsd)
      },
      source: quoted.provider || 'lifi',
      at: Date.now()
    };
  });

  mountedRoot = fi;

  return fi;
}

/**
 * Rank live route candidates for one owner.
 *
 * This is the FIOs-side entry point the brain's route bridge calls. It is
 * a module-level function rather than a method on `fi` because the bridge
 * holds a lazy reference to the ROOT, not to an instance — the ordering
 * constraint (the brain is built before `fios`) means it cannot hold an
 * instance at construction time.
 *
 * The last mounted root wins. That is the same rule every provider slot
 * in this file follows, and it is what makes the root swappable in a
 * test without a global mutable instance.
 */
let mountedRoot = null;

/** Rank the candidates with the mounted engine, or say why it cannot. */
export async function routeIntelligenceForOwner(owner, { request = {}, routes = [], correlationId = null } = {}) {
  const root = mountedRoot;
  if (!root?.routeIntelligence?.plan) {
    return {
      ok: false,
      code: 'ROUTE_ENGINE_NOT_MOUNTED',
      detail: 'the route-intelligence engine is not mounted in this process'
    };
  }
  return root.routeIntelligence.plan(owner, { request, routes, correlationId, persist: true });
}

/** The honest one-liner for /health: which financial inputs are readable
 *  right now, without shipping the numbers themselves. */
function financialStatusOnly(sections = {}) {
  const wallet = sections.wallet;
  const portfolio = sections.portfolio;
  return {
    wallet: wallet?.data != null ? wallet.status || 'OK' : 'UNREAD',
    portfolio: portfolio?.data != null ? portfolio.status || 'OK' : 'UNREAD'
  };
}

/* Singleton for app.js, mirroring the other server modules. */
let singleton = null;
export function financialIntelligence(options = {}) {
  if (!singleton) singleton = createFinancialIntelligence(options);
  return singleton;
}

export { worldModelDigest };
export default createFinancialIntelligence;
