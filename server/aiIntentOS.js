import { resolveReplyLanguage, gatewayLanguageInstruction } from './aiReplyLanguage.js';
import { localSocialAcknowledgement } from '../src/lib/intent-ai/os/conversation/turnUnderstanding.js';
import { aiExternalConnectionStatus } from './aiExternalConnections.js';
import { evidenceNumber, observedMarketPrices, observationProvenance } from './aiEvidenceProvenance.js';
import { normalizeConversationContext } from './aiConversationContext.js';
import { createGroundedReportHandler } from "./guidedReportChat.js";
import { gatewayRequestLifetime } from './aiRequestLifetime.js';
/**
 * FBT INTENT AI OS — the unified AI gateway (V1).
 * ---------------------------------------------------------------------------
 * This module is the "one intelligent interface for all of FBT". It replaces
 * a policy-first chat with a context-first, tool-first, execution-first
 * assistant:
 *
 *   POST /api/v1/ai/context       current AI context (wallet, chains, balance,
 *                                 portfolio, orders, positions, intents,
 *                                 automations, activity, memory summary)
 *   POST /api/v1/ai/suggestions   dynamic suggestions (max 4) from intent
 *   POST /api/v1/ai/chat          one chat turn: intent -> context -> tools ->
 *                                 plan -> firewall -> structured reply
 *   POST /api/v1/ai/execute       validate an AIAction and return a real
 *                                 execution path (hand-off to the actual venue
 *                                 or wallet flow; this server never signs)
 *   GET  /api/v1/ai/automations   real durable automation registry
 *   POST /api/v1/ai/automations   create a real automation record + schedule
 *   DELETE /api/v1/ai/automations/:id
 *   GET  /api/v1/ai/memory        safe conversation memory
 *   POST /api/v1/ai/memory        append safe memory (secrets never leave)
 *   POST /api/v1/ai/goal          create a financial goal from natural language
 *   POST /api/v1/ai/goal/:id/plan build the plan for an existing goal
 *
 * Honesty rules
 *   - No AI-created hard currency ceilings. The user owns their wallet.
 *   - Mandatory checks are still run: wallet, chain, balance, slippage, gas,
 *     validation, simulation and user approval for wallet/security flows.
 *   - Nothing here signs, holds a key, seeds a phrase, or fabricates a tx.
 *   - Every number returned is real data or reported unavailable — never a
 *     guess and never a hard-coded balance/price/hash.
 */
import { Router } from 'express';
import { createHash } from 'node:crypto';
import {
  AI_INTENTS,
  AI_SURFACES,
  classifyIntent,
  orchestrate,
  validateExecution,
  executionStageLedger,
  sanitizeAiControl,
  createAutomation,
  normalizeAutomation,
  upsertAutomation,
  removeAutomation,
  AI_CONTROL_DEFAULTS,
  AI_CONTROL_CHAINS
} from '../src/lib/intent-ai/commandCenter.js';
import { listAiTools, AI_TOOL_SCHEMA } from '../src/lib/intent-ai/aiToolRegistry.js';
import { formatHumanResponse, formatExecutionResult, stripInternalLeaks, withPartialReading } from '../src/lib/intent-ai/humanResponse.js';
import { isConceptualQuestion } from './aiQuestionShape.js';
import { classifyUserIntent } from '../src/lib/intent-ai/intentKinds.js';
/* Phase 217 — cross-asset conditional intents. «اگر طلا ۵٪ اصلاح کرد و BTC
   بالای X بود، ۱۰٪ سرمایه را به طلا اختصاص بده» is answered HERE instead of
   being routed to a surface: the V1 renderer can only express a generic line
   for an instruction that has a trigger, and the assets it names (gold, the
   dollar index, a stock, an RWA) were not in the AI's vocabulary at all. */
import { parseConditionalIntent, describeConditionalIntent, questionFor } from '../src/lib/intent-ai/conditionalIntent.js';
import { instrumentFor } from '../src/lib/intent-ai/crossAssetInstruments.js';
import { readCrossAssetPrices } from './crossAssetPrice.js';
import {
  evaluateOneCondition, combineEvaluations, buildAllocationPlan,
  monitorDraftFor, CONDITIONAL_ALLOCATION_SCHEMA
} from './fios/conditionalAllocation.js';
import { requireFlag } from './fios/flags.js';
import { planRebalance } from '../src/lib/intent-ai/rebalanceEngine.js';
import { createPendingIntent, transitionPendingIntent } from '../src/lib/intent-ai/pendingIntent.js';
import { buildActionPlan, isExecutionReady } from '../src/lib/intent-ai/contextResolver.js';
import { narrateMissingInformation, narrateReadyPlan } from '../src/lib/intent-ai/planNarrator.js';
import { humanizeError } from '../src/lib/intent-ai/errorHumanizer.js';
import { createExecutionPlan, toExecutionResult } from '../src/lib/intent-ai/executionStateMachine.js';
import { checkScheduleAuthorization } from './intentScheduler.js';
import {
  createMonitor,
  listMonitors,
  getMonitor,
  setMonitorStatus,
  deleteMonitor,
  evaluateMonitor,
  evaluateAllMonitors,
  monitorEngineStatus
} from './intentMonitoring.js';
import { storeGet, storeSet, storeDurable, storeDurableFor, EPHEMERAL_TTL_MS } from './store.js';
import { intentAiPersistenceActive, intentAiPersistenceBackend, isIntentAiDurableKey } from './intentAiPersistenceRuntime.js';
import { getSmartMemory } from './centralBrainRuntime.js';
/* Long-term semantic memory (Walrus Memory / MemWal). OFF unless the operator
   sets MEMWAL_ACCOUNT_ID + MEMWAL_PRIVATE_KEY, and every call is fail-open: a
   missing relayer degrades this turn to exactly the behaviour it had before. */
import {
  bridgeRecall,
  bridgeRemember,
  bridgeStatus,
  durableMemoryLine,
  WALRUS_MEMORY_SCHEMA
} from './walrusMemoryBridge.js';
/* Central Intelligence OS: share one world view between the V1 chat and the
   central brain (wallet/portfolio truth + page awareness, §5/§7). */
import { ingestClientData as centralIngestClientData, setPage as centralSetPage } from './central/stateStore.js';
import { normalizePageContext } from './central/contextEngine.js';
import { aiConfigured, classifyIntentWithModel } from './ai.js';
import { fetchSimplePriceSnapshot } from './providers.js';
import { narrateIntelligence, smartMoneyMonitorHandoff } from './smartMoney/narration.js';
import { getVerifiedIntelligence } from './smartMoney/intelligence.js';
import {
  assessAnswerEvidence,
  answerRequiresEvidence,
  buildEvidenceLimitationReply,
  isFreshConditionalRead
} from './aiEvidenceFallback.js';
import { fetchYields } from './yields.js';
import { fetchSolanaAssets } from './solanaAssets.js';
import { ownerFromRequest, listGoals, createGoal, parseGoalFromText } from './financialGoals.js';
import { normalizeResearchAgenda } from './aiResearchAgenda.js';
import { withCache } from './cache.js';
import {
  INTENT_OS_PROMPT_VERSION,
  INTENT_OS_CONTRACT,
  INTENT_OS_RULES,
  EXECUTION_CHAIN,
  buildSystemPrompt
} from '../src/lib/intent-ai/os/systemPrompt.js';
import { understandIntent, updateIntentSession } from '../src/lib/intent-ai/os/index.js';
import { resolveGoalTurn } from '../src/lib/strategyBrain/goalTurn.js';
import { resolveChatRoute } from '../src/lib/intent-ai/autonomy/chatRoutes.js';
import { getSuggestionsForIntent } from '../src/lib/intent-ai/os/suggestionEngine.js';
import {
  getAvailableProviders,
  getActiveProviderIds,
  getFleetSummary,
  getProviderHealth,
  describeProviderFleet,
  routedChat,
  gatewaySelfTest
} from './aiGateway.js';
import { runMultiAiDebate, runAdversarialDebate } from './aiConsensus.js';
/* AI strengthening (patterns from Gordon / TradingAgents / Zetryn / LlamaIndex,
   original code): immutable constitution, content-bound approvals, the
   Bull/Bear/Judge debate, decision log + reflection, BM25 retrieval and
   point-in-time views. None of these can sign, send or approve anything. */
import { checkConstitution, explainConstitution, CONSTITUTION } from '../src/lib/intent-ai/constitution.js';
import { issueApproval, verifyApproval, APPROVAL_TTL_MS, approvalDurable } from './aiApproval.js';
import { retrieve as retrieveBm25, retrievalStats } from '../src/lib/intent-ai/retrieval.js';
import { pointInTimeView } from '../src/lib/intent-ai/pointInTime.js';
import { evaluateConfidenceMetrics } from './aiConfidence.js';
import {
  recordIntentOutcome,
  getLearningInsights,
  recordDecision,
  resolveDecisions,
  buildReflection,
  decisionStats
} from './aiLearning.js';
/* AI Upgrade 5 — Collaborative Multi-AI Intelligence + Web Research +
   Customer Question Intelligence. The deterministic question analyzer decides
   how much intelligence a turn needs; the collaboration engine coordinates
   models/tools/web inside that budget; question-intel learns what users
   actually ask. Execution authority is untouched (§67). */
import { planCollaboration } from '../src/lib/intent-ai/os/collaborationRouter.js';
import { readPartialInput } from '../src/lib/intent-ai/os/conversation/partialInput.js';
import { detectProductQuestion, answerProduct } from './aiProductBrain.js';
import { resolveAsset } from './intentMonitoring.js';
import { fetchCoinDetail } from './providers.js';
import { runCollaborativeAnalysis, formatEmotionalAcknowledgement } from './aiCollaboration.js';
import {
  resolveIntelligenceMode,
  proposeIntelligenceMode,
  getIntelligenceProfile,
  intelligenceDeadlineMs,
  turnCeilingMs,
  turnSafeCeilingMs,
  describeIntelligence
} from './aiIntelligence.js';
import { researchWeb, analyzeWithSources, analyzeNewsImpact } from './aiWebResearch.js';
import {
  recordQuestion,
  recordAnswerFeedback,
  getQuestionAnalytics,
  getKnowledgeGaps,
  getFaqCandidates,
  getQualityDashboard
} from './aiQuestionIntel.js';
import { searchKnowledge, listKnowledge, knowledgeStats } from '../src/lib/intent-ai/os/knowledgeCenter.js';
import { hybridKnowledgeSearch, semanticKnowledgeReport } from '../src/lib/intent-ai/os/semanticKnowledge.js';
/* Upgrade 13 — conversational depth. The social layer answers a pleasantry in
   the language it was written in, turns «چخبر» into an economic brief, and the
   escalation ladder spends the REST of the fleet when the deterministic reply
   has nothing. Execution authority is untouched (§67). */
import { composeSocialTurn } from './aiSocial.js';
import { isConversationalOnly, isBareWhatsUp, BARE_WHATS_UP_REPLY } from '../src/lib/intent-ai/chat/conversationRoute.js';
import { answerGap, escalateToProviders, ESCALATION_SCHEMA } from './aiEscalation.js';
import { fetchNews } from './news.js';
/* Upgrade 14 — the reasoning graph: plan (what data is needed) → tools (the
   FBT reads this turn actually needs) → N independent models → judge (evidence
   first, disagreement resolved, dissent kept) → decide → learn. Read-only by
   construction and strictly additive: when it cannot beat the deterministic
   reply inside its deadline, the Upgrade-13 escalation ladder below still runs
   exactly as before. */
import { orchestratorEnabled, ORCHESTRATOR_SCHEMA } from './aiOrchestrator.js';
/* Intent OS consumes the independent FBT Brain application service; the
   shared graph belongs to the brain layer, not this HTTP router. */
import { getFbtBrain } from './fbtBrain.js';
import { ownerIdentity as workOwnerIdentity } from './missionControl/core.js';
import { asWorkChatReply } from './brainWorkConversation.js';
import { workTurnKind } from '../src/lib/intent-ai/chat/workConversation.js';
import { brainPersistenceStatus } from './brainSnapshotRuntime.js';
import { getNeuromorphicSwarm } from './aiNeuromorphic.js';
import { cortexBridgeStatus } from './aiCortexBridge.js';
import { opikStatus, resetOpikStats } from './opikTrace.js';

const router = Router();

const DEVICE_HEADER = 'x-fbt-device';
const DEVICE_RE = /^[A-Za-z0-9_-]{8,64}$/;
const SALT = process.env.FINANCIAL_GOALS_SALT || process.env.CRON_SECRET || 'fbt-ai-intent-os';
const RAW_SECRET_RE = /(?:private[\s-]?key|seed[\s-]?phrase|mnemonic|master[\s-]?password|api[\s-]?secret|raw[\s-]?secret|passphrase)/i;
const ACTION_TYPES = new Set(['SWAP', 'BRIDGE', 'SEND', 'BUY', 'SELL', 'FUTURES', 'FARM', 'LEND', 'BORROW', 'STOCK', 'DCA', 'GOAL', 'REBALANCE', 'DEPOSIT', 'YIELD_SWEEP', 'AUTOMATION_CREATE', 'STABLE_SHIELD', 'REVOKE_APPROVAL', 'STOP_LOSS', 'ANALYZE']);
/* Plan actions use the older command-center names; the AI OS normalises them
   to the public AIAction schema before validation and routing. */
const ACTION_ALIASES = Object.freeze({
  DEPOSIT: 'FARM',
  YIELD_SWEEP: 'FARM',
  STABLE_SHIELD: 'LEND',
  REVOKE_APPROVAL: 'SEND',
  STOP_LOSS: 'SWAP',
  AUTOMATION_CREATE: 'DCA'
});
const AUTOMATION_STATUSES = ['ACTIVE', 'PAUSED', 'FAILED', 'COMPLETED', 'CANCELLED'];
const CADENCE_MS = { DAILY: 24 * 3600_000, WEEKLY: 7 * 24 * 3600_000, MONTHLY: 30 * 24 * 3600_000 };
const MAX_MESSAGE = 1200;
const MAX_SUGGESTIONS = 4;
const MAX_MEMORY = 128;

const nowMs = () => Date.now();
const safe = (v, max = 80) => String(v ?? '').replace(/[\u0000-\u001f\u200b-\u200f]/g, ' ').trim().slice(0, max);
const token = (v) => String(v ?? '').trim().toUpperCase().slice(0, 16);
const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const hashOwner = (v) => createHash('sha256').update(`${v}|${SALT}`).digest('hex').slice(0, 32);

/** One page (and one wallet) -> one storage scope. */
function ownerFor(req) {
  if (req?.tgUser?.id) return `tg:${req.tgUser.id}`;
  const device = String(req?.get?.(DEVICE_HEADER) || '').trim();
  if (DEVICE_RE.test(device)) return `dev:${hashOwner(device)}`;
  return `ip:${String(req?.ip || 'anon').slice(0, 64)}`;
}

/* ---------------------------- secret stripping ----------------------------- */

function isSensitive(text) {
  return RAW_SECRET_RE.test(String(text || ''));
}

function safeMemoryText(v, max = 240) {
  const text = safe(v, max);
  return isSensitive(text) ? null : text;
}

/* ------------------------------- market data ------------------------------ */

export async function marketContext() {
  try {
    /* swr: a warm cache answers instantly and refreshes in the background —
       a chat turn never waits on CoinGecko when a recent read exists. */
    const { value, stale = false } = await withCache('ai-os:market:v2', 60_000, () => fetchSimplePriceSnapshot(['bitcoin', 'ethereum', 'solana'], 'usd', { timeoutMs: 7000 }), { swr: true });
    const g = value?.prices || {};
    const price = (row) => { const value = evidenceNumber(row?.usd); return value !== null && value > 0 ? value : null; };
    return {
      dataStatus: stale ? 'stale' : 'live',
      source: value?.source || null,
      partial: Boolean(value?.missingIds?.length),
      missingIds: value?.missingIds || [],
      providers: value?.providers || null,
      at: value?.observedAt || null,
      change24hPct: evidenceNumber(g.bitcoin?.usd_24h_change),
      priceMap: { BTC: price(g.bitcoin), ETH: price(g.ethereum), SOL: price(g.solana) }
    };
  } catch {
    return { dataStatus: 'unavailable', change24hPct: null, priceMap: null };
  }
}

export async function yieldContext() {
  try {
    const { value, stale = false } = await withCache('ai-os:yields:v2', 5 * 60_000, async () => ({
      data: await fetchYields(), observedAt: Date.now()
    }), { swr: true });
    const data = value?.data;
    const pools = Array.isArray(data?.pools) ? data.pools : (Array.isArray(data) ? data : []);
    return pools.slice(0, 40).map((p) => ({
      protocol: p?.protocol || p?.project || null,
      symbol: p?.symbol || p?.token || null,
      apy: evidenceNumber(p?.apy),
      riskBand: p?.riskBand || p?.risk || null,
      tvlUsd: evidenceNumber(p?.tvlUsd),
      dataStatus: stale ? 'stale' : 'live',
      source: p?.source || p?.protocol || p?.project || 'yield-feed',
      at: value?.observedAt || null
    })).filter((r) => r.apy != null);
  } catch {
    return null;
  }
}

async function solanaAssetsContext() {
  try {
    const { value } = await withCache('ai-os:solana-assets', 5 * 60_000, fetchSolanaAssets, { swr: true });
    const rows = Array.isArray(value?.lst) ? value.lst : [];
    return rows.map((r) => ({
      symbol: r.symbol,
      name: r.name,
      mint: r.mint,
      usdPrice: Number(r.usdPrice) || null,
      liquidity: Number(r.liquidity) || null,
      change24h: Number(r.change24h) || null
    }));
  } catch {
    return null;
  }
}

/* ------------------------- live token card (chat) -------------------------- */

/*
 * ONE ASSET PER TURN, CHART INCLUDED.
 * A token question used to be answered in prose only, so the user had to leave
 * the chat to see the chart or the 24h high/low. When the turn names an asset
 * we now read the SAME market detail the coin page renders (cached 60s,
 * stale-while-revalidate, hard-capped so a slow upstream can never stall the
 * turn) and ship a structured card: price, 1h/24h/7d changes, sparkline,
 * 24h high/low, market cap, volume, rank and the backtested signal.
 * Missing data stays null — the card renders «—», never a guess.
 */
const TOKEN_CARD_TTL = 60_000;

async function buildTokenCard(symbolRaw) {
  const sym = String(symbolRaw || '').trim().toUpperCase();
  if (!sym) return null;
  const asset = resolveAsset({ symbol: sym }) || { coinId: sym.toLowerCase(), symbol: sym };
  try {
    const withDeadline = (p, ms) => Promise.race([
      p,
      new Promise((resolve) => { const t = setTimeout(() => resolve(null), ms); t.unref?.(); })
    ]);
    const { value: coin, stale = false } = await withCache(
      `ai-os:tokencard:${asset.coinId}`,
      TOKEN_CARD_TTL,
      async () => {
        const row = await fetchCoinDetail(asset.coinId, 'usd');
        if (!row || !(Number(row.price) > 0)) throw new Error('NO_COIN_DATA');
        return row;
      },
      { swr: true }
    );
    if (!coin) return null;
    return {
      kind: 'TOKEN',
      dataStatus: stale ? 'stale' : 'live',
      source: 'coingecko',
      at: Date.now(),
      symbol: String(coin.symbol || asset.symbol || sym).toUpperCase(),
      coinId: coin.id || asset.coinId,
      name: coin.name || null,
      priceUsd: Number.isFinite(Number(coin.price)) ? Number(coin.price) : null,
      change1hPct: Number.isFinite(Number(coin.change1h)) ? Number(coin.change1h) : null,
      change24hPct: Number.isFinite(Number(coin.change24h)) ? Number(coin.change24h) : null,
      change7dPct: Number.isFinite(Number(coin.change7d)) ? Number(coin.change7d) : null,
      high24h: Number.isFinite(Number(coin.high24h)) && Number(coin.high24h) > 0 ? Number(coin.high24h) : null,
      low24h: Number.isFinite(Number(coin.low24h)) && Number(coin.low24h) > 0 ? Number(coin.low24h) : null,
      marketCapUsd: Number.isFinite(Number(coin.mcap)) && Number(coin.mcap) > 0 ? Number(coin.mcap) : null,
      volume24hUsd: Number.isFinite(Number(coin.volume)) && Number(coin.volume) > 0 ? Number(coin.volume) : null,
      rank: Number.isFinite(Number(coin.rank)) && Number(coin.rank) > 0 ? Number(coin.rank) : null,
      ath: Number.isFinite(Number(coin.ath)) && Number(coin.ath) > 0 ? Number(coin.ath) : null,
      sparkline: Array.isArray(coin.sparkline) ? coin.sparkline.slice(-168) : [],
      signal: null,
      rsi: null,
      confidence: null
    };
  } catch {
    return null;
  }
}

/* ------------------------------ user context ------------------------------ */

async function readGoals(owner) {
  try {
    return await listGoals(owner);
  } catch {
    return { ok: true, dataStatus: 'unavailable', goals: [] };
  }
}

function sanitizeClientArray(value, mapper, max = 80) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, max).map(mapper).filter(Boolean);
}

function sanitizeBalances(value) {
  return sanitizeClientArray(value, (b) => {
    const amount = Number(b?.amount);
    const symbol = token(b?.symbol);
    if (!symbol || !Number.isFinite(amount) || amount < 0) return null;
    const valueUsd = b?.valueUsd != null && b.valueUsd !== '' && Number.isFinite(Number(b.valueUsd))
      ? Math.max(0, Number(b.valueUsd)) : null;
    const priceUsd = b?.priceUsd != null && b.priceUsd !== '' && Number.isFinite(Number(b.priceUsd))
      ? Math.max(0, Number(b.priceUsd)) : null;
    const decimals = b?.decimals != null && Number.isInteger(Number(b.decimals)) && Number(b.decimals) >= 0
      ? Number(b.decimals) : null;
    return {
      symbol,
      chain: safe(b?.chain || b?.chainId || null, 32),
      chainId: b?.chainId != null && Number.isFinite(Number(b.chainId)) ? Number(b.chainId) : null,
      amount,
      valueUsd,
      priceUsd,
      priceProvenance: safe(b?.priceProvenance || b?.dataProvenance || 'unavailable', 24).toLowerCase(),
      balanceFreshness: safe(b?.balanceFreshness || 'unknown', 16).toLowerCase(),
      decimals,
      address: safe(b?.address || b?.mint || null, 80),
      dataStatus: b?.dataStatus || 'client'
    };
  });
}

function sanitizePortfolio(value) {
  if (!value || typeof value !== 'object') return { dataStatus: 'unavailable', totalValueUsd: null, holdings: [], failedChains: [] };
  const holdings = sanitizeClientArray(value.holdings || value.rows, (h) => {
    const symbol = token(h?.symbol);
    if (!symbol) return null;
    return {
      symbol,
      chainId: Number.isFinite(Number(h?.chainId)) ? Number(h.chainId) : null,
      valueUsd: Number.isFinite(Number(h?.valueUsd ?? h?.value)) ? Number(h.valueUsd ?? h.value) : null,
      amount: Number.isFinite(Number(h?.amount)) ? Number(h.amount) : null
    };
  });
  const rawTotalValue = value?.totalValueUsd ?? value?.totalValue;
  const totalValueUsd = rawTotalValue != null && rawTotalValue !== '' && Number.isFinite(Number(rawTotalValue))
    ? Number(rawTotalValue)
    : null;
  /*
   * Aggregate profit/loss, when the client has it. These are the numbers the
   * situation layer (§۵٫۲۳) reads to tell a loss from a gain — and the reason
   * it must never guess: a portfolio without a cost basis has no P&L, only a
   * daily move. Bounded, finite, aggregate only: no addresses, no per-trade
   * history, nothing that identifies a wallet.
   */
  const money = (v) => (Number.isFinite(Number(v)) && Math.abs(Number(v)) < 1e12 ? Number(v) : null);
  const costBasisUsd = money(value?.costBasisUsd ?? value?.costBasis);
  const pnlUsd = money(value?.pnlUsd ?? value?.unrealizedPnlUsd);
  const pnlPct = money(value?.pnlPct ?? value?.unrealizedPnlPct);
  return {
    dataStatus: value.dataStatus || (totalValueUsd != null ? 'client' : 'unavailable'),
    totalValueUsd,
    costBasisUsd,
    pnlUsd,
    pnlPct,
    realizedPnlUsd: money(value?.realizedPnlUsd),
    change24hPct: money(value?.change24hPct),
    cashUsd: money(value?.cashUsd),
    holdings,
    /* Chain-read diagnostics: lets the reply distinguish «portfolio is
       empty» (a definitive on-chain answer) from «the chain read failed»
       (a transport answer — assets are NOT missing). */
    failedChains: sanitizeClientArray(value.failedChains, (c) => safe(c, 16), 24),
    rowsCount: holdings.length,
    hydrating: value.hydrating === true,
    partial: value.partial === true
  };
}

function sanitizeWallet(value) {
  if (!value || typeof value !== 'object') return { connected: false, canSign: false, evmAddresses: [], solanaAddresses: [] };
  const evmInput = value.evmAddresses || value.addresses || value.address || [];
  const solInput = value.solanaAddresses || value.solanaAddress || [];
  const evm = sanitizeClientArray(Array.isArray(evmInput) ? evmInput : [evmInput], (a) => (typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a) ? a.toLowerCase() : null), 16);
  const sol = sanitizeClientArray(Array.isArray(solInput) ? solInput : [solInput], (a) => (typeof a === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a) ? a : null), 16);
  const connected = value.connected === true || evm.length > 0 || sol.length > 0;
  const canSign = value.canSign === false ? false : (value.canSign === true || connected);
  return { connected, canSign, evmAddresses: evm, solanaAddresses: sol, dataStatus: connected ? 'client' : 'unavailable' };
}

// Optional reads must not hold an otherwise complete chat open indefinitely.
// This caps waiting, not the underlying I/O; callers must not use it for financial writes.
function optionalRead(promise, ms, fallback = null) {
  let timer;
  return Promise.race([
    Promise.resolve(promise).catch(() => fallback),
    new Promise((resolve) => { timer = setTimeout(() => resolve(fallback), ms); timer.unref?.(); })
  ]).finally(() => clearTimeout(timer));
}

async function buildAIContext(req, body = {}, opts = {}) {
  const userId = ownerFor(req);
  const b = body && typeof body === 'object' ? body : {};
  /*
   * The unified client ships its live wallet/portfolio snapshot under
   * `body.context`, while the older direct context route posts those same
   * fields at the top level. Support BOTH: when /chat and /execute ignored the
   * nested payload, the server always saw `connected: false`, so Action buttons
   * on the AI screen answered WALLET_REQUIRED even with the wallet already
   * open and connected.
   */
  const client = b.context && typeof b.context === 'object' ? b.context : b;
  /*
   * CONTEXT ASSEMBLY HAS A DEADLINE. Each read has its own upstream timeout
   * (12s), so a cold cache could legally make the FIRST turn of a session
   * wait out four slow providers before a single word of intent parsing —
   * the «هوش مصنوعی خیلی دیر جواب میده» experience. The assembly races an
   * 8s ceiling: whatever arrived in time is used, the rest degrades to
   * `unavailable` exactly like a failed read. The swr caches make every
   * subsequent turn instant either way.
   */
  const ctxDeadline = (p, ms = 8000) => optionalRead(p, ms);
  /*
   * `news` joins the same racy deadline. It exists for ONE turn shape: the
   * economic brief that answers «چخبر / what's up». A live RSS fan-out inside a
   * chat turn is exactly the kind of thing that used to make the assistant
   * feel slow, so it is cached with the same stale-while-revalidate discipline
   * as prices and a cold caller simply gets no news rows — which the brief
   * reports as a named gap rather than writing headlines itself.
   */
  const newsContext = async () => {
    try {
      const { value, stale = false } = await withCache('ai-os:news', 5 * 60_000, fetchNews, { swr: true });
      const items = Array.isArray(value?.items) ? value.items : [];
      return { dataStatus: stale ? 'stale' : 'live', at: value?.at || null, items: items.slice(0, 6) };
    } catch {
      return { dataStatus: 'unavailable', at: null, items: [] };
    }
  };
  /*
   * LONG-TERM MEMORY (opt-in). Asked for only when the caller says this is a
   * chat turn (`opts.longTermQuery`), never on a `/context` poll: a recall
   * spends a rate-limit point whether or not a human is waiting for it. It
   * rides the SAME racy deadline as every other read, so on a slow relayer it
   * costs no extra wall-clock — the turn simply has no long-term memory.
   */
  const longTermMemoryContext = async () => {
    const query = typeof opts.longTermQuery === 'string' ? opts.longTermQuery.trim().slice(0, 300) : '';
    if (!query) return null;
    const value = await ctxDeadline(bridgeRecall({ owner: userId, query }), 2500)
      .then((v) => v || { ok: false, reason: 'DEADLINE', items: [] })
      .catch(() => ({ ok: false, reason: 'BRIDGE_ERROR', items: [] }));
    return {
      schema: WALRUS_MEMORY_SCHEMA,
      ok: value.ok === true,
      reason: value.ok === true ? null : (value.reason || 'UNAVAILABLE'),
      /* Which tier answered: `walrus` (semantic, on Walrus) or `local` (lexical,
         this app's own store). The two differ in quality and cost, and a caller
         that cannot tell them apart cannot report the truth either. */
      provider: value.provider || bridgeStatus().provider,
      items: (Array.isArray(value.items) ? value.items : []).slice(0, 5),
      at: nowMs()
    };
  };
  const [market, yields, solanaAssets, goals, news, longTermMemory, smartMemorySnapshot, recentSmartConvs] = await Promise.all([
    ctxDeadline(marketContext()).then((v) => v || { dataStatus: 'unavailable', change24hPct: null, priceMap: null }),
    ctxDeadline(yieldContext()).then((v) => v || null),
    ctxDeadline(solanaAssetsContext()).then((v) => v || null),
    ctxDeadline(readGoals(userId)).then((v) => v || { ok: true, dataStatus: 'unavailable', goals: [] }),
    ctxDeadline(newsContext(), 4000).then((v) => v || { dataStatus: 'unavailable', at: null, items: [] }),
    opts.longTermQuery && !userId.startsWith('ip:') ? longTermMemoryContext() : Promise.resolve(null),
    ctxDeadline(
      userId.startsWith('ip:') ? Promise.resolve(null) : getSmartMemory().contextualRecall({
        owner: userId,
        query: typeof opts.longTermQuery === 'string' ? opts.longTermQuery.trim().slice(0, 300) : '',
        limitPerKind: 3
      }),
      400
    ).catch(() => null),
    ctxDeadline(
      userId.startsWith('ip:') ? Promise.resolve({ rows: [] }) : getSmartMemory().recallConversations({ owner: userId, query: '', limit: 4 }),
      400
    ).catch(() => ({ rows: [] }))
  ]);

  const wallet = sanitizeWallet(client.wallet || b.wallet);
  const balances = sanitizeBalances(client.balances || b.balances);
  const portfolio = sanitizePortfolio(client.portfolio || b.portfolio);
  const orders = sanitizeClientArray(client.openOrders || client.orders || b.openOrders || b.orders || [], (o) => ({
    id: safe(o?.id, 40), side: safe(o?.side, 8), symbol: token(o?.symbol), amount: Number(o?.amount), status: safe(o?.status, 16)
  }));
  const positions = sanitizeClientArray(client.positions || b.positions, (p) => ({
    symbol: token(p?.symbol), side: safe(p?.side, 8), amount: Number(p?.amount), entry: Number(p?.entry), chainId: Number(p?.chainId)
  }));
  const intents = sanitizeClientArray(client.activeIntents || client.intents || b.activeIntents || b.intents || [], (i) => ({
    id: safe(i?.id, 40), kind: safe(i?.kind || i?.type, 16), asset: token(i?.asset), amount: Number(i?.amount), status: safe(i?.status, 16)
  }));
  const automations = sanitizeClientArray(client.activeAutomations || client.automations || b.activeAutomations || b.automations || [], (a) => ({
    id: safe(a?.id, 40), type: token(a?.type), asset: token(a?.asset), amount: Number(a?.amount), frequency: safe(a?.frequency, 12), status: safe(a?.status, 12)
  }));
  const recentActivity = sanitizeClientArray(client.recentActivity || client.activity || b.recentActivity || b.activity || [], (a) => ({
    type: safe(a?.type || a?.kind, 16), symbol: token(a?.symbol), amount: Number(a?.amount), status: safe(a?.status, 16), at: Number(a?.at) || null
  }));
  /* Read through the same normalizer the writer uses, so a row written before
     the `summary`/`conversationSummary` fix (only `summary`) still contributes
     its text here instead of reading as empty forever. */
  const memoryRows = normalizeMemoryRow(await optionalRead(readMemory(userId), 1000));
  const summary = safe(memoryRows.conversationSummary, 600) || '';
  const rememberedAssets = [];
  for (const row of [...(recentSmartConvs?.rows || []), ...(smartMemorySnapshot?.relevantConversations || [])]) {
    if (Array.isArray(row?.assets)) {
      for (const a of row.assets) {
        const sym = String(a || '').toUpperCase().trim();
        if (sym && !rememberedAssets.includes(sym)) rememberedAssets.push(sym);
      }
    }
  }
  const clientLastAssets = Array.isArray(client.lastAssets) ? client.lastAssets : (Array.isArray(b.lastAssets) ? b.lastAssets : []);
  const lastAssets = [...new Set([
    ...clientLastAssets.map((a) => String(a || '').toUpperCase().trim()).filter(Boolean),
    ...(Array.isArray(memoryRows.lastAssets) ? memoryRows.lastAssets : []).map((a) => String(a || '').toUpperCase().trim()).filter(Boolean),
    ...rememberedAssets
  ])].slice(0, 6);
  const smartMemorySummary = safe(smartMemorySnapshot?.promptSummary || '', 900) || '';

  /* (A `wallet.evmAddresses.map(() => null).filter(Boolean)` spread used to sit
     first here. It mapped every address to `null` and then filtered nulls out,
     so it contributed nothing but the impression of per-address logic. Removed
     as a no-op; the chain list below is unchanged.) */
  const chainList = [...new Set([
    ...(wallet.evmAddresses.length ? [1, 10, 56, 137, 146, 8453, 42161, 43114, 59144] : []),
    ...(wallet.solanaAddresses.length ? [501] : [])
  ])];
  const chains = chainList.length ? chainList : AI_CONTROL_CHAINS.map((c) => c.chainId);

  /*
   * CENTRAL INTELLIGENCE SYNC — the V1 chat and the central brain share one
   * world view: the same wallet/portfolio truth and the same page context
   * (§5/§7). Ingestion is structural, not optional; a page-blind AI is the
   * exact failure mode this architecture removes.
   */
  const activePage = normalizePageContext({
    route: client.currentRoute || client.currentPage || b.currentRoute || b.currentPage || null,
    module: client.currentModule || b.currentModule || null,
    tab: client.currentTab || b.currentTab || null,
    selectedAsset: client.selectedAsset || b.selectedAsset || null,
    selectedNetwork: client.selectedNetwork || b.selectedNetwork || null,
    walletConnected: wallet.connected
  });
  try {
    centralIngestClientData(userId, {
      wallet: { connected: wallet.connected, canSign: wallet.canSign, evmAddresses: wallet.evmAddresses, solanaAddresses: wallet.solanaAddresses },
      portfolio: {
        totalValueUsd: portfolio.totalValueUsd,
        change24hPct: portfolio.change24hPct,
        holdings: portfolio.holdings,
        partial: portfolio.partial
      },
      balances,
      positions,
      openOrders: orders,
      recentActivity
    });
    if (activePage) centralSetPage(userId, activePage);
  } catch { /* central sync must never break the V1 context read */ }

  return {
    schema: 'fbt.ai-context.v1',
    userId,
    activePage,
    wallet,
    chains,
    balances,
    portfolio,
    openOrders: orders,
    positions,
    activeIntents: intents,
    activeAutomations: automations,
    recentActivity,
    conversationSummary: summary,
    smartMemorySummary,
    lastAssets: [...new Set([
      ...(activePage?.selectedAsset ? [String(activePage.selectedAsset).toUpperCase().trim()] : []),
      ...lastAssets
    ])].slice(0, 6),
    financialGoals: goals?.goals || [],
    market,
    yields,
    solanaAssets,
    news,
    /* Long-term semantic memory for THIS turn. `null` means the feature was not
       asked for; an object with `ok:false` means it was asked for and did not
       answer — the two are different facts and the UI must not conflate them. */
    longTermMemory,
    now: nowMs(),
    dataStatus: {
      wallet: wallet.connected ? 'live' : 'unavailable',
      portfolio: portfolio.dataStatus,
      market: market.dataStatus,
      yield: Array.isArray(yields) ? 'live' : 'unavailable',
      news: news?.dataStatus || 'unavailable',
      longTerm: longTermMemory ? (longTermMemory.ok ? 'live' : longTermMemory.reason) : (bridgeStatus().enabled ? 'idle' : 'disabled'),
      durable: storeDurableFor(MEMORY_KEY(userId)) ? 'live' : 'memory'
    }
  };
}

/* ------------------------------ memory helpers ---------------------------- */

const MEMORY_KEY = (owner) => `ai:memory:v1:${owner}`;

/**
 * One memory row, two field names — on purpose.
 *
 * The writer has always stored `summary`; the readers (this file's context
 * builder and the app's startup memory read) have always asked for
 * `conversationSummary`. The result was that the summary was written on every
 * turn and read back empty on every turn: «تداوم بین نشستها» never happened.
 * Rather than pick a winner and break whichever side is deployed, the row is
 * normalized on read so BOTH names are always populated, and future writes
 * persist both. Nothing changes shape for a caller.
 */
function normalizeMemoryRow(raw) {
  const base = {
    conversationId: null,
    summary: '',
    conversationSummary: '',
    goals: [],
    preferences: [],
    activeTasks: [],
    recentIntents: [],
    lastAssets: []
  };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const text = typeof raw.summary === 'string' && raw.summary.trim()
    ? raw.summary
    : (typeof raw.conversationSummary === 'string' ? raw.conversationSummary : '');
  return { ...base, ...raw, summary: text, conversationSummary: text };
}

async function readMemory(owner) {
  if (intentAiPersistenceActive() && !isIntentAiDurableKey(MEMORY_KEY(owner))) return normalizeMemoryRow(null);
  const saved = await storeGet(MEMORY_KEY(owner), null);
  return normalizeMemoryRow(saved);
}

/* Honest diagnostics for the durable half of the memory write. */
const memoryPersist = { lastOkAt: null, lastError: null, lastErrorAt: null, lastCappedWait: false };

/**
 * Compute the next memory row and persist it WITHOUT holding the reply hostage.
 *
 * `storeSet` installs the value in the process cache synchronously and only
 * then awaits the durable backend, so a capped wait is safe: this instance
 * reads its own write immediately, and the durable half continues in the
 * background. Two wins over the previous `await storeSet(...)`:
 *   · the chat turn no longer pays a full Blob round-trip on every message
 *   · a failing durable backend degrades to a logged `lastError` instead of
 *     throwing out of `/chat` and turning a good reply into a 500
 *
 * A cap of `AI_MEMORY_WRITE_WAIT_MS` (default 700ms, 0 = never wait) keeps the
 * best-effort durable attempt inside the turn's budget.
 */
const MEMORY_WRITE_WAIT_MS = Number.isFinite(Number(process.env.AI_MEMORY_WRITE_WAIT_MS))
  ? Math.max(0, Number(process.env.AI_MEMORY_WRITE_WAIT_MS))
  : 700;

async function appendMemory(owner, payload = {}, { strict = false } = {}) {
  const privacy = intentAiPersistenceActive() && isIntentAiDurableKey(MEMORY_KEY(owner)) ? intentAiPersistenceBackend().getPolicy(owner) : null;
  if (intentAiPersistenceActive() && (!privacy || !privacy.enabled)) {
    if (strict) throw Object.assign(new Error('INTENT_MEMORY_CONSENT_REQUIRED'), { code: 'INTENT_MEMORY_CONSENT_REQUIRED', status: 403 });
    return normalizeMemoryRow(null);
  }
  const mem = await readMemory(owner);
  const next = { ...mem };
  const summary = safeMemoryText(payload.summary, 600);
  if (summary) next.summary = summary;
  for (const field of ['goals', 'preferences', 'activeTasks', 'recentIntents']) {
    const rows = Array.isArray(payload[field]) ? payload[field].map((v) => safeMemoryText(v, 120)).filter(Boolean).slice(-16) : [];
    if (rows.length) next[field] = [...new Set([...(Array.isArray(mem[field]) ? mem[field] : []), ...rows])].slice(-16);
  }
  if (Array.isArray(payload.lastAssets) && payload.lastAssets.length) {
    const cleanAssets = payload.lastAssets.map((a) => String(a || '').toUpperCase().trim()).filter(Boolean);
    if (cleanAssets.length) {
      next.lastAssets = [...new Set([...cleanAssets, ...(Array.isArray(mem.lastAssets) ? mem.lastAssets : [])])].slice(0, 6);
    }
  }
  if (payload.conversationId) next.conversationId = safe(payload.conversationId, 64);
  /* Enforce a size bound so an unbounded chat cannot grow a per-user KV row. */
  for (const field of ['goals', 'preferences', 'activeTasks', 'recentIntents']) {
    if (Array.isArray(next[field])) next[field] = next[field].slice(-MAX_MEMORY);
  }
  next.conversationSummary = next.summary;
  /* An assistant memory is a convenience, not a record: it is per-account and
     grows with every conversation, so it carries the short TTL rather than
     occupying metered storage forever. */
  const write = storeSet(MEMORY_KEY(owner), next, EPHEMERAL_TTL_MS, { expectedRevision: privacy?.revision })
    .then(() => { memoryPersist.lastOkAt = nowMs(); memoryPersist.lastError = null; return true; })
    .catch((err) => {
      memoryPersist.lastError = /^[A-Z_]{3,80}$/.test(String(err?.code || '')) ? err.code : 'MEMORY_PERSIST_FAILED';
      memoryPersist.lastErrorAt = nowMs();
      logInternal('memory-persist-failed', { error: memoryPersist.lastError });
      return false;
    });
  if (strict) {
    if (!await write) throw Object.assign(new Error('INTENT_MEMORY_PERSIST_FAILED'), { status: 503, code: 'INTENT_MEMORY_PERSIST_FAILED' });
    return next;
  }
  if (MEMORY_WRITE_WAIT_MS > 0) {
    const settled = await Promise.race([
      write,
      new Promise((resolve) => { const t = setTimeout(() => resolve('capped'), MEMORY_WRITE_WAIT_MS); t.unref?.(); })
    ]);
    memoryPersist.lastCappedWait = settled === 'capped';
  }
  return next;
}

/* Named export for probes only — the router is still the default export. The
   `summary`/`conversationSummary` mix-up survived a long time precisely because
   nothing could assert on it; now something can. */
export const __memoryInternals = { normalizeMemoryRow, readMemory, appendMemory, memoryPersist };

/* ---------------------------- dynamic suggestions -------------------------- */

const SUGGESTION_TEXT = Object.freeze({
  bestPrice: 'بهترین قیمت',
  dca: 'خرید با DCA',
  analyze: 'تحلیل',
  goal: 'تنظیم هدف',
  routeCompare: 'بهترین Route',
  slippageCompare: 'مقایسه Slippage',
  bridge: 'Bridge',
  gasCheck: 'بررسی Gas',
  yieldCheck: 'بررسی Yield',
  farmCompare: 'مقایسه Farmها',
  lendCheck: 'بررسی Lending',
  plan: 'ساخت Financial Plan',
  riskCheck: 'بررسی ریسک',
  rebalance: 'Rebalance',
  allocate: 'تخصیص مجدد',
  approvalCheck: 'بررسی مجوزها',
  hedge: 'هج کردن',
  exit: 'خروج امن',
  news: 'خبرها',
  regime: 'وضعیت بازار',
  trend: 'روند قیمت'
});

const SUGGESTION_PROMPTS = Object.freeze({
  bestPrice: 'بهترین قیمت برای خرید این دارایی کجاست؟',
  dca: 'چطور این را با DCA بخرم؟',
  analyze: 'این دارایی را تحلیل کن.',
  goal: 'چطور برای این دارایی هدف تعیین کنم؟',
  routeCompare: 'بهترین Route برای این عملیات چیست؟',
  slippageCompare: 'مقایسه Slippage در مسیرهای مختلف.',
  bridge: 'چطور این دارایی را Bridge کنم؟',
  gasCheck: 'Gas این عملیات را بررسی کن.',
  yieldCheck: 'بهترین Yield کجاست؟',
  farmCompare: 'بزرگترین Farmها را مقایسه کن.',
  lendCheck: 'گزینه‌های Lending را بررسی کن.',
  plan: 'یک Financial Plan برای من بساز.',
  riskCheck: 'ریسک پرتفوی من چقدر است؟',
  rebalance: 'پرتفوی من را Rebalance کن.',
  allocate: 'بهترین تخصیص برای این سرمایه چیست؟',
  approvalCheck: 'مجوزهای فعلی کیف پولم را بررسی کن.',
  hedge: 'چطور ریسک را هج کنم؟',
  exit: 'چطور امن از این موقعیت خارج شوم؟',
  news: 'آخرین اخبار این دارایی چیست؟',
  regime: 'وضعیت بازار فعلی چگونه است؟',
  trend: 'روند قیمت این دارایی را بررسی کن.'
});

function suggestion(id) {
  return {
    id,
    label: SUGGESTION_TEXT[id] || SUGGESTION_TEXT.analyze,
    prompt: SUGGESTION_PROMPTS[id] || SUGGESTION_PROMPTS.analyze,
    intent: null
  };
}

function suggestionsFor({ message = '', intent = 'GENERAL', context = {} } = {}) {
  const text = String(message || '').toLowerCase();
  const out = [];
  const push = (id) => { if (out.length < MAX_SUGGESTIONS) out.push(suggestion(id)); };
  const wantsSwap = /swap|convert|convertir|مبدل|تبدیل|بخور|بخر|sell|فروش|ارسال|send|bridge|بریج/i.test(text);
  const wantsBridge = /bridge|بریج|cross-chain/i.test(text);
  const wantsBuy = /buy|بخور|بخر|خرید|purchase/i.test(text);
  const wantsYield = /yield|farm|lend|lending|وام|فارم|سود|بازده|استخر/i.test(text);
  const wantsGoal = /goal|هدف|double|دو برابر|برنامه|سرمایه/i.test(text);

  if (wantsBridge) {
    push('routeCompare');
    push('slippageCompare');
    push('bridge');
    push('gasCheck');
  } else if (wantsBuy) {
    push('bestPrice');
    push('dca');
    push('analyze');
    push('goal');
  } else if (wantsSwap) {
    push('bestPrice');
    push('slippageCompare');
    push('routeCompare');
    push('gasCheck');
  } else if (wantsYield) {
    push('yieldCheck');
    push('farmCompare');
    push('lendCheck');
    push('plan');
  } else if (intent === 'PORTFOLIO' || wantsGoal) {
    push('riskCheck');
    push('rebalance');
    push('allocate');
    push('plan');
  } else if (intent === 'PROTECT') {
    push('riskCheck');
    push('approvalCheck');
    push('hedge');
    push('exit');
  } else if (intent === 'AUTOMATION') {
    push('dca');
    push('plan');
    push('rebalance');
    push('goal');
  } else if (intent === 'RESEARCH') {
    push('analyze');
    push('news');
    push('regime');
    push('trend');
  } else {
    push('riskCheck');
    push('yieldCheck');
    push('allocate');
    push('plan');
  }
  return out.slice(0, MAX_SUGGESTIONS);
}

/* ------------------------------ execution path ---------------------------- */

/**
 * The unit the user wrote their amount in. "100 USDC" is 100 USDC (a token
 * unit), not "$100": the parser's generic `amountUnit` says USD for it, but
 * `amountSymbol` carries the token the user actually typed. Only a fiat word
 * ("$100", "100 دلار", "۵ میلیون تومان") means a fiat amount.
 */
const FIAT_UNIT_WORDS = new Set(['USD', '$', 'DOLLAR', 'DOLLARS', 'TOMAN', 'IRT', 'IRR', 'دلار', 'تومان']);
function statedAmountUnit(entities = {}) {
  const symbol = String(entities.amountSymbol || '').trim().toUpperCase();
  if (symbol && !FIAT_UNIT_WORDS.has(symbol)) return symbol;
  const unit = String(entities.amountUnit || symbol || '').trim().toUpperCase();
  return unit || null;
}

function routeForAction(type, chainId) {
  switch (String(type || '').toUpperCase()) {
    case 'SWAP':
    case 'BUY':
    case 'SELL':
      return chainId === 501 || chainId === 'solana' ? '/solana' : '/swap';
    case 'BRIDGE':
      return '/bridge';
    case 'SEND':
      return chainId === 501 || chainId === 'solana' ? '/solana' : '/wallet';
    case 'FUTURES':
      return '/perp';
    case 'FARM':
      return '/farm';
    case 'LEND':
    case 'BORROW':
      return '/loan';
    case 'STOCK':
      return '/stocks';
    case 'DCA':
      return '/intent-ai?tab=automations';
    case 'GOAL':
      return '/intent-ai?tab=goals';
    case 'REBALANCE':
      return '/portfolio';
    case 'ANALYZE':
      return '/intent';
    default:
      return '/intent';
  }
}

function validateAction(shaped, context = {}) {
  const rawType = String(shaped?.type || shaped?.kind || '').toUpperCase();
  const type = ACTION_ALIASES[rawType] || rawType;
  if (!ACTION_TYPES.has(type)) return { ok: false, reason: 'UNSUPPORTED_ACTION' };
  const chainId = shaped?.chain ? String(shaped.chain).toLowerCase() === 'solana' ? 501 : Number(shaped.chain) : (shaped?.chainId || null);
  const supportedChains = AI_CONTROL_CHAINS.map((c) => c.chainId);
  if (chainId != null && Number.isFinite(Number(chainId)) && !supportedChains.includes(Number(chainId))) {
    return { ok: false, reason: 'CHAIN_UNSUPPORTED', detail: `chain ${chainId}` };
  }
  const amount = num(shaped?.amount);
  /*
   * PHASE 1 — SLOT GATE ON THE BROWSER PATH TOO (2026-12-02).
   * This validator was the last place where an order could reach the
   * confirmation card with no size: it checked the amount only when one was
   * PRESENT, so "سواپ کن" or "بفروشم؟" produced requiresConfirmation:true with
   * amount:null. A confirmation card for an unstated amount is not a
   * confirmation of anything. Every value-moving type below now needs a
   * positive amount AND an asset before a card exists; the caller turns this
   * into a question ("what size?") instead (see the missingInformation path).
   * CHAIN is deliberately NOT required: 56 (BSC) is the app's own default
   * network, and demanding a chain the UI itself assumes would block every
   * normal order. The card shows the chain it will use.
   */
  const NEEDS_SIZE = ['SWAP', 'BUY', 'SELL', 'SEND', 'BRIDGE', 'FARM', 'LEND'];
  if (NEEDS_SIZE.includes(type)) {
    if (amount == null && amountUsd == null) return { ok: false, reason: 'AMOUNT_REQUIRED' };
    if (!shaped?.asset) return { ok: false, reason: 'ASSET_REQUIRED' };
  }
  /* `num(null)` is 0, so an ABSENT USD value must be recognised before it is
     coerced: an amount whose USD value could not be proven (no live price)
     carries `amountUsd: null` and is not "a zero-dollar amount". */
  const amountUsd = shaped?.amountUsd === null || shaped?.amountUsd === undefined || shaped?.amountUsd === ''
    ? null
    : num(shaped.amountUsd);
  if (amount != null && amount <= 0) return { ok: false, reason: 'AMOUNT_INVALID' };
  if (amountUsd != null && amountUsd <= 0) return { ok: false, reason: 'AMOUNT_INVALID' };
  const wallet = context.wallet || { connected: false };
  const needsWallet = !['GOAL', 'DCA'].includes(type);
  if (needsWallet && !wallet.connected) return { ok: false, reason: 'WALLET_REQUIRED' };
  if (needsWallet && !wallet.canSign) return { ok: false, reason: 'WALLET_SIGNATURE_REQUIRED' };
  const balances = Array.isArray(context.balances) ? context.balances : [];
  const asset = token(shaped?.asset);
  if (asset && ['SWAP', 'BUY', 'SELL', 'SEND', 'BRIDGE', 'FARM', 'LEND'].includes(type)) {
    const row = balances.find((b) => b.symbol === asset);
    if (row?.amount != null && Number(row.amount) === 0 && amount != null) {
      return { ok: false, reason: 'BALANCE_INSUFFICIENT', detail: `zero ${asset} in wallet` };
    }
  }
  return {
    ok: true,
    type,
    chainId,
    asset,
    amount,
    amountUsd,
    amountUnit: shaped?.amountUnit || null,
    parameters: shaped?.parameters && typeof shaped.parameters === 'object' ? shaped.parameters : {},
    requiresConfirmation: true,
    handoffRoute: routeForAction(type, chainId)
  };
}

async function readPending(owner) {
  const row = await storeGet(`ai:pending:v1:${owner}`, null);
  return row && row.schema === 'fbt.ai-pending-intent.v1' ? row : null;
}

async function writePending(owner, intent) {
  await storeSet(`ai:pending:v1:${owner}`, intent || null, EPHEMERAL_TTL_MS);
  return intent;
}

function logInternal(label, payload) {
  try {
    const safePayload = {
      intent: payload?.intent || payload?.plan?.intent || null,
      actionType: payload?.action?.type || payload?.actions?.[0]?.type || null,
      reason: payload?.reason || payload?.verdict?.reason || null,
      chain: payload?.chainId || payload?.action?.chainId || null,
      txHash: payload?.txHash || null,
      status: payload?.status || null
    };
    console.info(`[intent-os] ${label}`, safePayload);
  } catch { /* logging must never break the reply */ }
}

async function readAutomations(owner) {
  const rows = await storeGet(`ai:automations:v1:${owner}`, []);
  return Array.isArray(rows) ? rows.map(normalizeAutomation).filter(Boolean) : [];
}

async function writeAutomations(owner, rows) {
  await storeSet(`ai:automations:v1:${owner}`, rows, EPHEMERAL_TTL_MS);
  return rows;
}

function nextFire(automation, now = nowMs()) {
  const cadence = String(automation?.frequency || automation?.cadence || 'WEEKLY').toUpperCase();
  return now + (CADENCE_MS[cadence] || CADENCE_MS.WEEKLY);
}

export function createDurableAutomation(input = {}, now = nowMs()) {
  const type = String(input.type || input.kind || 'DCA').toUpperCase();
  const frequency = String(input.frequency || input.cadence || 'WEEKLY').toUpperCase();
  const kind = type === 'REBALANCE' ? 'rebalance' : 'dca';
  const cadence = String(frequency).toLowerCase();
  const shaped = {
    kind,
    cadence,
    asset: token(input.asset) || 'BTC',
    amountUsd: num(input.amount ?? input.amountUsd),
    chainId: Number.isFinite(Number(input.chainId)) ? Number(input.chainId) : null,
    note: safe(input.note, 120)
  };
  const base = createAutomation(shaped, { now });
  if (!base.ok) return base;
  const autom = {
    ...base.automation,
    type,
    frequency,
    status: 'ACTIVE',
    nextExecution: nextFire({ frequency }, now),
    lastExecution: null,
    result: null,
    transactionHash: null,
    error: null,
    createdAt: now,
    updatedAt: now
  };
  return { ok: true, automation: autom };
}

/* --------------------------------- routes --------------------------------- */

/* The execution-first system prompt is part of the public backend contract
   (spec §49): the frontend renders what the backend states, so the governing
   spec must be queryable rather than hard-coded into a UI guess. */
router.get('/system-prompt', (_req, res) => res.json({
  ok: true,
  schema: 'fbt.intent-os.system-prompt.v1',
  version: INTENT_OS_PROMPT_VERSION,
  executionChain: EXECUTION_CHAIN,
  rules: INTENT_OS_RULES,
  contract: INTENT_OS_CONTRACT,
  systemPrompt: buildSystemPrompt({ locale: 'fa' }),
  systemPromptEn: buildSystemPrompt({ locale: 'en' }),
  at: nowMs()
}));

router.get('/tools', (_req, res) => res.json({ ok: true, schema: AI_TOOL_SCHEMA, tools: listAiTools(), at: nowMs() }));

/* FBT AI Gateway Endpoints (Spec Phase 3) */
/*
 * The response-depth contract, readable without spending a token.
 *
 *   GET /api/v1/ai/intelligence              → Auto, selected per question
 *   GET /api/v1/ai/intelligence?mode=swift   → a preview of that tier
 *
 * Auto cannot know the exact tier until a message arrives. The default report
 * therefore says `mode: auto` and has no fabricated per-request deadline; a
 * query parameter explicitly asks for a preview only.
 */
router.get('/intelligence', (req, res) => {
  const rawMode = typeof req.query?.mode === 'string' && req.query.mode.trim() ? req.query.mode.trim() : null;
  const autoSelection = !rawMode || rawMode.toLowerCase() === 'auto';
  const requested = autoSelection ? null : rawMode;
  const report = describeIntelligence({ requested });
  /* One read of the fleet for the whole payload: the per-provider rows and the
     keyed-but-out-of-fleet note are the same nine objects, and walking the
     registry twice for a free diagnostic endpoint is a cost with no answer. */
  const fleetRows = getAvailableProviders();
  return res.json({
    ok: true,
    ...report,
    ...(autoSelection ? {
      mode: 'auto',
      label: { fa: 'خودکار', en: 'Automatic' },
      description: {
        fa: 'عمق هر پاسخ از هدف، پیچیدگی، تازگی، کامل‌بودن و ریسک همان پیام انتخاب می‌شود.',
        en: 'Each answer depth is selected from that message’s purpose, complexity, freshness, completeness and risk.'
      },
      source: 'auto',
      requested: null,
      rejected: null,
      defaultMode: 'auto',
      selection: 'per-question',
      features: { selection: 'per-question', availableModes: ['swift', 'balanced', 'max'], turnCeilingMs: turnSafeCeilingMs() },
      modes: report.modes.map((mode) => ({ ...mode, default: false, autoEligible: true }))
    } : { selection: 'preview' }),
    /* Which providers this deployment may call at all, and on whose say-so. */
    fleet: describeProviderFleet(),
    /* What the gateway would actually try, provider by provider. */
    providers: fleetRows.map((p) => ({
      id: p.id,
      configured: p.configured,
      inFleet: p.inFleet !== false,
      excludedBy: p.excludedBy || null,
      defaultModel: p.defaultModel,
      intelligenceModel: p.intelligenceModel,
      intelligenceCandidates: p.intelligenceCandidates,
      /* Why the seat is what it is: a `*_MODEL` pin that only repeats the old
         cheap default used to veto the whole flagship ladder in silence. */
      modelPin: p.modelPin || null
    })),
    /* The latency budget the mode will actually run under, and the ceiling the
       turn is clamped to. A mode that cannot finish is indistinguishable from a
       mode that never ran, so the numbers are published, not assumed. */
    budget: autoSelection
      ? { mode: 'auto', selection: 'per-question', ceilingMs: turnSafeCeilingMs(), deadlineMs: null }
      : intelligenceDeadlineMs(report.mode),
    /* Keyed providers the declared fleet will not call — the answer to
       «کلید را گذاشتیم ولی استفاده نمی‌شود». */
    keyedButOutOfFleet: fleetRows
      .filter((p) => p.id !== 'internal' && p.keyPresent && p.inFleet === false)
      .map((p) => ({ id: p.id, envVar: p.envVar, fix: `Add ${p.id} to FBT_AI_PROVIDERS (or set FBT_AI_PROVIDERS=all) and redeploy.` })),
    at: nowMs()
  });
});

/**
 * The research agenda: what this assistant still does not know about this
 * owner's questions, and what it has closed. Owner-scoped, no message text —
 * facets, counters and timestamps only. It exists so «همیشه در حال ارتقا»
 * is inspectable instead of a claim.
 */
router.get('/research/agenda', async (req, res) => {
  const owner = ownerFor(req);
  let raw = [];
  try {
    raw = await storeGet(`ai:research-agenda:v1:${owner || 'anon'}`, []) || [];
  } catch {
    raw = [];
  }
  const items = normalizeResearchAgenda(raw);
  const open = items.filter((i) => i.status === 'open');
  const resolved = items.filter((i) => i.status === 'resolved');
  return res.json({
    ok: true,
    schema: 'fbt.ai-research-agenda.v1',
    open,
    resolved: resolved.slice(-8),
    counts: {
      open: open.length,
      resolved: resolved.length,
      repeated: open.filter((i) => i.seenCount > 1).length
    },
    at: nowMs()
  });
});

router.get('/gateway/providers', (_req, res) => res.json({
  ok: true,
  schema: 'fbt.ai-providers.v1',
  providers: getAvailableProviders(),
  activeProviderIds: getActiveProviderIds(),
  fleet: describeProviderFleet(),
  /*
   * The fleet in one object: how many keys are present, how many of those
   * actually answered the last time they were called, and what is wrong with
   * the rest. The panel used to have nine green «configured» pills and no way
   * to know that only one of them could serve a request.
   */
  summary: getFleetSummary(),
  at: nowMs()
}));

/**
 * Free, live-call-free health read. `/gateway/selftest` really calls every
 * provider, which costs tokens and seconds; this returns what the gateway
 * already knows from the traffic it has served, so a panel can poll it.
 */
router.get('/gateway/health', async (_req, res) => {
  res.set('cache-control', 'private, no-store');
  /*
   * THE DAY'S ALLOWANCE IS PART OF THE HEALTH.
   *
   * Before this, the only way to learn that the free tier was spent
   * was to spend it: the next request came back 429 and the operator
   * saw a failure instead of a number. The quota counter makes the
   * day's spending visible BEFORE it runs out — «32 of 50 left, about
   * six deep turns still affordable» — which is the difference between
   * a budget and a surprise.
   */
  let quota = null;
  try {
    const { readQuotaForFleet, turnsRemaining, quotaExhausted } = await import('./aiQuotaBudget.js');
    const ids = getAvailableProviders().map((p) => p.id);
    quota = await readQuotaForFleet(ids);
    quota.turnsRemaining = turnsRemaining(quota, 5);
    quota.turnCostAssumption = 5;
    /*
     * Whether the day is SPENT is a different question from how much of
     * it is left, and the operator needs both. «3 of 50 left» is a
     * warning; «the day's provider allowance is spent» is a fact, and
     * it is the fact that explains why the turns have gone thin.
     *
     * The check reads the same counter the turns read, so the health
     * route and the turns cannot disagree about the day.
     */
    const exhausted = await quotaExhausted(ids);
    quota.exhausted = exhausted.exhausted === true;
    quota.exhaustedReason = exhausted.exhausted ? exhausted.reason : null;
  } catch {
    quota = null;
  }
  return res.json({
    ok: true,
    schema: 'fbt.ai-gateway-health.v1',
    externalData: aiExternalConnectionStatus(),
    summary: getFleetSummary(),
    fleet: describeProviderFleet(),
    health: getProviderHealth(),
    quota,
    providers: getAvailableProviders().map((p) => ({
      id: p.id,
      name: p.name,
      configured: p.configured,
      verdict: p.verdict,
      model: p.defaultModel,
      reasonCode: p.health?.lastError?.reasonCode || null,
      lastError: p.health?.lastError?.message || null,
      fix: p.health?.lastError?.fix || null,
      lastSuccessAt: p.health?.lastSuccess?.at || null
    })),
    at: nowMs()
  });
});

router.get('/gateway/selftest', async (_req, res) => {
  const report = await gatewaySelfTest();
  return res.json(report);
});

/**
 * Whether the traces are actually LEAVING — not merely configured.
 *
 * The failure mode this route exists for: an operator pastes a key, assumes the
 * dashboard is filling up, and finds an empty project a week later because the
 * workspace header was missing or the key belonged to another workspace. The
 * counters here are the ones the exporter increments, so «enabled but never
 * exported» is visible instead of assumed.
 *
 * GET, no key, no payload: the same contract as `/gateway/health`.
 */
router.get('/telemetry/opik', (req, res) => {
  /* `?reset=1` clears the counters after a manual check, so the next turn's
     numbers are its own. Read-only otherwise. */
  if (String(req.query?.reset || '') === '1') resetOpikStats();
  return res.json({ ok: true, ...opikStatus() });
});

const GATEWAY_TASK_INTENTS = Object.freeze({
  market: 'MARKET_ANALYSIS',
  market_intelligence: 'MARKET_ANALYSIS',
  crypto_trend: 'MARKET_ANALYSIS',
  research: 'NEWS_SEARCH',
  news: 'NEWS_SEARCH',
  web_research: 'NEWS_SEARCH',
  portfolio: 'PORTFOLIO_ANALYSIS',
  portfolio_optimization: 'PORTFOLIO_ANALYSIS',
  risk: 'RISK_ANALYSIS',
  guardian: 'RISK_ANALYSIS',
  complex_plan: 'STRATEGY',
  strategy: 'STRATEGY',
  verification: 'RISK_ANALYSIS'
});

function gatewayAutoDecision(body = {}, { message = '', taskType = 'general' } = {}) {
  const context = body.context && typeof body.context === 'object' ? body.context : {};
  const locale = safe(body.locale, 8) || 'fa';
  let understanding = null;
  try { understanding = understandIntent(message, { locale }); } catch { understanding = null; }
  const mappedIntent = GATEWAY_TASK_INTENTS[String(taskType || '').toLowerCase()] || null;
  const intentType = String(body.intentType || mappedIntent
    || (understanding?.type && understanding.type !== 'GENERAL' ? understanding.type : 'GENERAL')).toUpperCase();
  const entities = {
    ...(understanding?.entities && typeof understanding.entities === 'object' ? understanding.entities : {}),
    ...(body.entities && typeof body.entities === 'object' ? body.entities : {})
  };
  const read = planCollaboration({
    message,
    intentType,
    entities,
    context: {
      ...context,
      currentPage: context.currentPage || context.currentRoute || body.surface || '/'
    },
    locale,
    deepThink: String(process.env.FBT_AI_DEEP_THINK ?? '1') !== '0'
  });
  const proposal = proposeIntelligenceMode(read, {
    intentType,
    retry: body.retry === true,
    execution: Boolean(body.actionPlan || body.pendingIntent)
  });
  const resolved = resolveIntelligenceMode(body.intelligence ?? null, { auto: proposal });
  return { read, proposal, resolved, understanding, entities, intentType, context };
}

function autoModeMetadata(resolved = {}) {
  return {
    mode: resolved.mode,
    source: resolved.source,
    requested: resolved.requested ?? null,
    rejected: resolved.rejected ?? null,
    autoTier: resolved.auto ? {
      proposed: resolved.auto.proposed,
      reason: resolved.auto.reason,
      applied: resolved.auto.applied === true,
      ignored: resolved.auto.ignored || null
    } : null
  };
}

function publicIntelligenceMode(resolved = {}) {
  return {
    schema: 'fbt.ai-intelligence.v1',
    id: resolved.mode || null,
    source: resolved.source || null,
    requested: resolved.requested ?? null,
    rejected: resolved.rejected ?? null,
    autoTier: resolved.auto ? {
      proposed: resolved.auto.proposed,
      reason: resolved.auto.reason,
      applied: resolved.auto.applied === true,
      ignored: resolved.auto.ignored || null
    } : null
  };
}

function chatIntelligenceEnvelope(read, resolved) {
  const profile = getIntelligenceProfile(resolved?.mode);
  return {
    schema: 'fbt.intelligence-meta.v1',
    level: read?.level ?? null,
    conversationKind: read?.conversationKind ?? null,
    complexity: read?.complexity ?? null,
    freshness: read?.freshness ?? null,
    reasoning: Boolean(profile.reasoning),
    plan: read?.intelligence || null,
    partial: read?.partial || null,
    deepThink: read?.deepThink || null,
    mode: publicIntelligenceMode(resolved),
    authority: { canExecute: false, canSign: false, canMoveFunds: false }
  };
}

function applyAnswerEvidencePolicy({
  text = '', context = {}, collaboration = null, orchestration = null,
  productRead = null, tokenCard = null, smartMoneyEvidence = null, conditionalEvidence = null, entities = {},
  intentType = 'GENERAL', freshness = null, answerPath = null, conversationKind = null,
  socialHandled = false, pendingIntent = false, actionPlan = false, uiType = null,
  nonFactualResponse = false, minimalQuestion = null, clarificationOnly = false, locale = 'fa', providerAnswered = null,
  message = '', conceptual = null
} = {}) {
  /*
   * An EXPLANATION question is not an observation. «ایمپرمننت لاس چیه؟»
   * must be answerable from stable knowledge; «قیمت بیت‌کوین چنده؟» must
   * still have a verified source. server/aiQuestionShape.js draws that line
   * and refuses the conceptual flag the moment a price, today's news or the
   * user's own balance is named.
   */
  const conceptualQuestion = conceptual === null
    ? isConceptualQuestion(message || context?.message || '', { intentType })
    : conceptual === true;
  const assessment = assessAnswerEvidence({
    context, collaboration, orchestration, productRead, tokenCard, smartMoneyEvidence, conditionalEvidence,
    entities, intentType, freshness
  });
  const required = answerRequiresEvidence({
    answerPath, freshness, intentType, conversationKind, socialHandled,
    pendingIntent, actionPlan, uiType,
    productVerified: productRead?.confidence === 'verified',
    nonFactualResponse,
    conceptual: conceptualQuestion
  });
  /*
   * A PLAN CARD IS NOT A MARKET CLAIM.
   *
   * The evidence gate guards sentences about the world — a price, a headline, a
   * balance — and must keep firing there. It also fired on the rich-objective
   * card, whose text is the goal read back («هدف را گرفتم: ۱٬۰۰۰ دلار، ۳۰٪ در
   * ۳۰ روز»), and replaced it with «منبع زنده ندارم»: the user got the card and
   * lost the number they had just typed. The capital and the horizon came from
   * the user, so the reply is a restatement, not an unsourced claim.
   */
  const planCardAnswered = ['STRATEGY_PLAN_CARD', 'GOAL_PLAN_CARD'].includes(String(uiType || ''))
    && !clarificationOnly;
  const fallbackApplied = Boolean(required && !assessment.available && !planCardAnswered);
  const liveProviderAnswered = providerAnswered === true;
  return {
    text: fallbackApplied
      ? buildEvidenceLimitationReply({
          locale, intentType, freshness, minimalQuestion, clarificationOnly,
          providerAnswered
        })
      : String(text || ''),
    evidence: {
      schema: assessment.schema,
      required,
      available: assessment.available,
      sources: assessment.sources,
      reason: assessment.reason,
      fallbackApplied,
      liveProviderAnswered
    }
  };
}

const GATEWAY_CONTEXT_READ_INTENTS = new Set([
  'MARKET_ANALYSIS', 'MARKET_CONTEXT', 'ANALYZE_TOKEN', 'SIGNALS', 'STOCKS',
  'RISK_ANALYSIS', 'PORTFOLIO_ANALYSIS', 'INVESTMENT_PLAN', 'GOAL_PLAN',
  'STRATEGY', 'STRATEGY_PLAN', 'REBALANCE', 'WALLET_BALANCE', 'ORDERS',
  'YIELD_DISCOVERY', 'FARM', 'LEND', 'BORROW', 'STAKING'
]);
const isGatewayContextEnvelope = (value) => Boolean(value && typeof value === 'object'
  && ['fbt.ai-context.v1', 'fbt.gateway-context.v1'].includes(String(value.schema || '')));

function verifiedGatewayKnowledge(message, locale, freshness) {
  if (String(freshness || '').toUpperCase() !== 'STATIC') return [];
  try {
    return hybridKnowledgeSearch(message, { locale, limit: 3, lexicalSearch: searchKnowledge })
      .filter((item) => item?.status === 'verified' && Number(item.score) >= 100
        && String(item.body || '').trim().length > 20)
      .slice(0, 3);
  } catch {
    return [];
  }
}

function gatewayEvidenceExcerpt({ context = {}, knowledge = [], research = null } = {}) {
  const lines = [];
  const market = context.market || {};
  if (observationProvenance(market).usable) {
    const snapshot = {
      dataStatus: market.dataStatus,
      source: market.source || null,
      at: market.at || market.asOf || null,
      symbol: market.symbol || null,
      priceMap: observedMarketPrices(context),
      metrics: market.metrics || null
    };
    lines.push(`OBSERVED MARKET SNAPSHOT (as-of ${snapshot.at || 'unknown'}): ${JSON.stringify(snapshot)}`);
  }
  const portfolio = context.portfolio;
  if (portfolio && ['live', 'observed', 'client'].includes(String(portfolio.dataStatus || '').toLowerCase())) {
    lines.push(`OBSERVED PORTFOLIO (status ${portfolio.dataStatus}): ${JSON.stringify({
      totalValueUsd: portfolio.totalValueUsd ?? null,
      holdings: (Array.isArray(portfolio.holdings) ? portfolio.holdings : []).slice(0, 12)
        .map((row) => ({ symbol: row.symbol, amount: row.amount, valueUsd: row.valueUsd })),
      partial: portfolio.partial === true
    })}`);
  }
  if (Array.isArray(context.yields) && context.yields.length) {
    lines.push(`OBSERVED YIELD READS: ${JSON.stringify(context.yields.slice(0, 12)
      .map((row) => ({ protocol: row.protocol, symbol: row.symbol, apy: row.apy, tvlUsd: row.tvlUsd, dataStatus: row.dataStatus })))}`);
  }
  const sources = Array.isArray(research?.sources) ? research.sources.filter((row) => row?.url).slice(0, 5) : [];
  if (sources.length) {
    lines.push('SOURCED WEB MATERIAL (social-tier items are leads, not verified facts):');
    for (const [index, source] of sources.entries()) {
      lines.push(`[${index + 1}] [tier ${source.tier ?? 'unknown'}] ${source.title || 'Untitled'} — ${source.snippet || ''} (${source.url})`);
    }
    if (String(research?.freshness || '').toUpperCase() === 'BREAKING' && research?.corroborated !== true) {
      lines.push('BREAKING-EVENT CHECK: sources are not corroborated; do not state the event as confirmed.');
    }
  }
  if (knowledge.length) {
    lines.push('VERIFIED STATIC KNOWLEDGE (cite the item id if used; it cannot prove a live fact):');
    for (const item of knowledge) lines.push(`[${item.id}] ${item.title}: ${item.body}`);
  }
  return lines.join('\n').slice(0, 5200);
}

async function gatewayEvidencePack(req, body, { message, read, entities, intentType, locale } = {}) {
  const rawContext = body.context && typeof body.context === 'object' ? body.context : {};
  const productRead = detectProductQuestion(message) ? answerProduct({ message, locale }) : null;
  const knowledge = verifiedGatewayKnowledge(message, locale, read?.freshness);
  let research = null;
  if (read?.needsWeb) {
    research = await Promise.race([
      researchWeb({ query: message, locale, freshness: read.freshness, limit: 5 }).catch(() => null),
      new Promise((resolve) => { const timer = setTimeout(() => resolve(null), 9000); timer.unref?.(); })
    ]).catch(() => null);
  }
  const collaboration = {
    evidence: {
      knowledgeUsed: knowledge.length > 0,
      webUsed: Boolean(research?.sources?.length),
      corroborated: research?.corroborated === true
    },
    sources: Array.isArray(research?.sources) ? research.sources : []
  };
  const initialAssessment = assessAnswerEvidence({
    context: rawContext, collaboration, productRead, entities, intentType, freshness: read?.freshness
  });
  const required = answerRequiresEvidence({
    answerPath: read?.answerPath,
    freshness: read?.freshness,
    intentType,
    conversationKind: read?.conversationKind,
    productVerified: productRead?.confidence === 'verified',
    conceptual: isConceptualQuestion(message, { intentType })
  });
  let context = rawContext;
  if (required && !initialAssessment.available && GATEWAY_CONTEXT_READ_INTENTS.has(intentType)) {
    try {
      const serverContext = await buildAIContext(req, { context: rawContext });
      const rawMarketIsEvidence = initialAssessment.sources.includes('market-tool');
      context = {
        ...serverContext,
        ...(rawMarketIsEvidence ? { market: rawContext.market } : {}),
        ...(rawContext.preferences != null ? { preferences: rawContext.preferences } : {})
      };
    } catch {
      context = isGatewayContextEnvelope(rawContext) ? rawContext : {};
    }
  }
  const orchestration = knowledge.length ? {
    ok: true,
    answer: 'Verified static knowledge passages were retrieved for this request.',
    passages: knowledge.map((item) => ({
      cite: item.id, id: item.id, status: item.status, title: item.title, text: item.body
    }))
  } : null;
  const evidence = applyAnswerEvidencePolicy({
    message,
    text: '', context, collaboration, orchestration, productRead, entities,
    intentType, freshness: read?.freshness, answerPath: read?.answerPath,
    conversationKind: read?.conversationKind, locale, providerAnswered: null
  });
  return { context, productRead, knowledge, research, collaboration, orchestration, evidence };
}

function gatewaySocialReply(message, locale) {
  const isFa = String(locale || 'fa').toLowerCase().startsWith('fa') || /[آ-ی]/.test(message);
  return isFa ? 'سلام! خوشحالم که اینجایی. چطور می‌تونم کمک کنم؟' : 'Hello! Glad you’re here. How can I help?';
}

function gatewayEvidenceBlockedResponse(evidencePack, { locale, intentType, resolved }) {
  const evidence = evidencePack.evidence;
  return {
    ok: true,
    text: evidence.text,
    provider: 'evidence-policy',
    providerName: 'FBT evidence policy',
    model: 'abstention',
    degraded: true,
    degradedReason: 'NO_TRUSTED_EVIDENCE',
    notice: { fa: evidence.text, en: evidence.text },
    evidence: evidence.evidence,
    intelligence: autoModeMetadata(resolved)
  };
}

// Exact-report interpretation uses attributed browser observations, not product-knowledge shortcuts.
router.post('/gateway/report', createGroundedReportHandler({ chat: routedChat, lifetime: gatewayRequestLifetime }));

router.post('/gateway/chat', async (req, res) => {
  const lifetime = gatewayRequestLifetime(req, res);
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const taskType = String(body.taskType || 'general');
    const message = String(body.message || body.query || body.user || '').slice(0, MAX_MESSAGE);
    const userPrompt = String(body.user || body.message || body.query || '').slice(0, 7000);
    const locale = safe(body.locale, 8) || 'fa';
    const decision = gatewayAutoDecision(body, { message, taskType });
    const { resolved, read, entities, intentType } = decision;
    const evidencePack = await gatewayEvidencePack(req, body, { message, read, entities, intentType, locale });

    if (evidencePack.productRead?.confidence === 'verified') {
      const gated = applyAnswerEvidencePolicy({
        message,
        text: evidencePack.productRead.answer,
        context: evidencePack.context,
        productRead: evidencePack.productRead,
        entities,
        intentType,
        freshness: read.freshness,
        answerPath: read.answerPath,
        conversationKind: read.conversationKind,
        locale
      });
      return res.json({
        ok: true,
        text: gated.text,
        provider: 'verified-knowledge',
        providerName: 'FBT verified product brain',
        model: 'product-brain',
        degraded: false,
        evidence: gated.evidence,
        intelligence: autoModeMetadata(resolved)
      });
    }

    if (evidencePack.evidence.evidence.required && !evidencePack.evidence.evidence.available) {
      return res.json(gatewayEvidenceBlockedResponse(evidencePack, { locale, intentType, resolved }));
    }

    const evidenceExcerpt = gatewayEvidenceExcerpt(evidencePack);
    const system = [
      gatewayLanguageInstruction(locale),
      String(body.system || ''),
      evidenceExcerpt
        ? 'Evidence rule: the appended verified evidence block is the factual source for this turn. Do not add unsupported facts, dates, numbers, prices or conclusions; state gaps plainly.'
        : ''
    ].filter(Boolean).join('\n\n').slice(0, 6000);
    const user = evidenceExcerpt
      ? `${userPrompt}\n\nVERIFIED EVIDENCE FOR THIS TURN:\n${evidenceExcerpt}`.slice(0, 12000)
      : userPrompt;
    const cacheOwner = ownerFor(req);
    const result = await routedChat({
      ...body, system, user, intelligence: resolved.mode, signal: lifetime.signal,
      cacheScope: cacheOwner.startsWith('ip:') ? null : `gateway:${cacheOwner}`,
      cacheTtlMs: 15000, budget: null
    });
    const providerAnswered = Boolean(
      String(result?.provider || '').toLowerCase() !== 'internal'
      && String(result?.text || '').trim()
    );
    const gated = applyAnswerEvidencePolicy({
      message,
      text: String(result?.text || ''),
      context: evidencePack.context,
      collaboration: evidencePack.collaboration,
      orchestration: evidencePack.orchestration,
      productRead: evidencePack.productRead,
      entities,
      intentType,
      freshness: read.freshness,
      answerPath: read.answerPath,
      conversationKind: read.conversationKind,
      locale,
      providerAnswered
    });
    return res.json({
      ok: true,
      ...result,
      text: gated.text,
      evidence: gated.evidence,
      intelligence: { ...(result.intelligence || {}), ...autoModeMetadata(resolved) }
    });
  } catch (err) {
    if (lifetime.signal.aborted) return;
    return res.status(500).json({ ok: false, error: err.message });
  } finally { lifetime.cleanup(); }
});

router.post('/gateway/consensus', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const message = String(body.message || body.query || '').slice(0, MAX_MESSAGE);
    const locale = safe(body.locale, 8) || 'fa';
    const preferredProviders = Array.isArray(body.preferredProviders) ? body.preferredProviders : [];
    const decision = gatewayAutoDecision(body, { message, taskType: 'market' });
    const { resolved, read, entities, intentType } = decision;
    const evidencePack = await gatewayEvidencePack(req, body, { message, read, entities, intentType, locale });
    const base = {
      ok: true,
      consensusReached: false,
      agreementRatio: null,
      dominantBias: 'neutral',
      confidenceScore: null,
      riskScore: 'UNKNOWN',
      divergenceDetected: false,
      lowConfidence: true,
      reasons: [],
      risks: [],
      conflictingOpinions: [],
      modelsConsulted: [],
      timestamp: Date.now(),
      evidence: evidencePack.evidence.evidence,
      intelligence: autoModeMetadata(resolved)
    };

    if (['GREETING', 'THANKS', 'CASUAL'].includes(String(read.conversationKind || '').toUpperCase())) {
      const socialText = gatewaySocialReply(message, locale);
      const gated = applyAnswerEvidencePolicy({
        message,
        text: socialText, context: evidencePack.context, entities, intentType,
        freshness: read.freshness, answerPath: read.answerPath,
        conversationKind: read.conversationKind, socialHandled: true, locale
      });
      return res.json({ ...base, reason: 'SOCIAL_TURN_NOT_ANALYZED', lowConfidence: false,
        consensusSummary: gated.text, evidence: gated.evidence, intelligence: autoModeMetadata(resolved) });
    }

    if (evidencePack.productRead?.confidence === 'verified') {
      const gated = applyAnswerEvidencePolicy({
        message,
        text: evidencePack.productRead.answer,
        context: evidencePack.context,
        productRead: evidencePack.productRead,
        entities,
        intentType,
        freshness: read.freshness,
        answerPath: read.answerPath,
        conversationKind: read.conversationKind,
        locale
      });
      return res.json({ ...base, reason: 'VERIFIED_PRODUCT_KNOWLEDGE', lowConfidence: false,
        consensusSummary: gated.text, evidence: gated.evidence, intelligence: autoModeMetadata(resolved) });
    }

    if (evidencePack.evidence.evidence.required && !evidencePack.evidence.evidence.available) {
      return res.json({ ...base, reason: 'NO_TRUSTED_EVIDENCE',
        consensusSummary: evidencePack.evidence.text,
        evidence: evidencePack.evidence.evidence,
        intelligence: autoModeMetadata(resolved) });
    }

    const evidenceExcerpt = gatewayEvidenceExcerpt(evidencePack);
    const priorPreferences = evidencePack.context?.preferences;
    const context = {
      ...(evidencePack.context || {}),
      ...(evidenceExcerpt ? {
        preferences: [priorPreferences == null ? '' : String(typeof priorPreferences === 'string' ? priorPreferences : JSON.stringify(priorPreferences)),
          `Verified evidence supplied for this turn:\n${evidenceExcerpt}`].filter(Boolean).join('\n\n')
      } : {})
    };
    const consensus = await runMultiAiDebate({
      message,
      context,
      locale,
      preferredProviders,
      intelligence: resolved.mode
    });
    const providerAnswered = Boolean((consensus.modelsConsulted || []).some((model) =>
      model?.provider && String(model.provider).toLowerCase() !== 'internal'));
    const gated = applyAnswerEvidencePolicy({
      message,
      text: consensus.consensusSummary || '',
      context: evidencePack.context,
      collaboration: evidencePack.collaboration,
      orchestration: evidencePack.orchestration,
      productRead: evidencePack.productRead,
      entities,
      intentType,
      freshness: read.freshness,
      answerPath: read.answerPath,
      conversationKind: read.conversationKind,
      locale,
      providerAnswered
    });
    return res.json({ ok: true, ...consensus, consensusSummary: gated.text,
      evidence: gated.evidence, intelligence: autoModeMetadata(resolved) });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/gateway/confidence', (req, res) => {
  try {
    const metrics = evaluateConfidenceMetrics(req.body || {});
    return res.json({ ok: true, ...metrics });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/learning/record', async (req, res) => {
  try {
    const record = await recordIntentOutcome(req.body || {});
    return res.json({ ok: true, record });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/learning/stats', async (_req, res) => {
  try {
    const insights = await getLearningInsights();
    return res.json({ ok: true, ...insights });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

/* ─── AI STRENGTHENING ENDPOINTS ─────────────────────────────────────────
   Advisory / verification only. None of these sign, send or approve. */

/** The immutable ceilings, so any client can show the user the rules. */
router.get('/constitution', (_req, res) => res.json({
  ok: true,
  schema: 'fbt.constitution.v1',
  constitution: CONSTITUTION,
  approval: { ttlMs: APPROVAL_TTL_MS, durable: approvalDurable() },
  at: nowMs()
}));

/** Dry-run a plan against the constitution (no side effects). */
router.post('/constitution/check', (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const actions = Array.isArray(body.actions) ? body.actions.slice(0, 32) : (body.action ? [body.action] : []);
  if (!actions.length) return res.status(400).json({ ok: false, error: 'NO_ACTIONS' });
  const result = checkConstitution({
    actions,
    balances: Array.isArray(body.balances) ? body.balances.slice(0, 200) : null,
    defaultChainId: Number(body.chainId) || null
  });
  return res.json({ ...result, message: explainConstitution(result, safe(body.locale, 5) || 'fa') });
});

/** Server-side second opinion on a content-bound approval. */
router.post('/approval/verify', (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const actions = Array.isArray(body.actions) ? body.actions.slice(0, 32) : [];
  if (!actions.length) return res.status(400).json({ ok: false, code: 'NO_ACTIONS' });
  const verdict = verifyApproval({ owner: ownerFor(req), approval: body.approval, actions });
  return res.status(verdict.ok ? 200 : 409).json({ ...verdict, authorizesExecution: false });
});

/** Symbol → live USD price, via the same cached CoinGecko path as the app. */
async function livePriceOf(symbol) {
  const asset = resolveAsset({ symbol });
  if (!asset?.coinId) return null;
  try {
    const detail = await fetchCoinDetail(asset.coinId);
    const p = Number(detail?.price ?? detail?.current_price ?? detail?.market_data?.current_price?.usd);
    return Number.isFinite(p) && p > 0 ? p : null;
  } catch {
    return null;
  }
}

/**
 * Bull vs Bear, then a Judge. Reflection (this owner's past resolved calls on
 * the asset) is shown to both sides; the verdict is logged so it can be
 * scored later against a real price. `asOf` turns it into a point-in-time
 * replay: every input stamped after that moment is removed first.
 */
router.post('/debate', async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const message = String(body.message || '').slice(0, 800);
  if (!message.trim()) return res.status(400).json({ ok: false, error: 'EMPTY_MESSAGE' });

  const locale = safe(body.locale, 5) || 'fa';
  const owner = ownerFor(req);
  const asset = safe(body.asset, 16) ? String(body.asset).toUpperCase() : null;
  try {
    const pit = pointInTimeView(body.context && typeof body.context === 'object' ? body.context : {}, body.asOf || null);
    const context = { ...pit.context, pointInTime: pit.historical ? { historical: true, asOf: pit.asOf } : null };
    /* Score yesterday's calls before making today's (live mode only). */
    if (!pit.historical && asset) await resolveDecisions({ owner, priceOf: livePriceOf }).catch(() => {});
    const reflection = asset ? await buildReflection({ owner, asset, now: pit.historical ? Date.parse(pit.asOf) : Date.now() }) : null;
    const debate = await runAdversarialDebate({
      message,
      context,
      locale,
      rounds: body.rounds,
      reflection,
      intelligence: body.intelligence ?? null,
      preferredProviders: Array.isArray(body.preferredProviders) ? body.preferredProviders.slice(0, 4) : []
    });
    let decision = null;
    if (!pit.historical && asset && !debate.degraded) {
      const price = await livePriceOf(asset);
      const logged = await recordDecision({
        owner,
        asset,
        verdict: debate.verdict,
        confidence: debate.confidence,
        thesis: debate.decisiveArgument || debate.summary,
        priceAtDecision: price,
        horizonMs: Number(body.horizonHours) > 0 ? Number(body.horizonHours) * 3600_000 : undefined,
        source: 'debate'
      });
      decision = logged.ok ? { id: logged.decision.id, priceAtDecision: logged.decision.priceAtDecision, scorable: logged.decision.priceAtDecision != null } : null;
    }
    return res.json({
      ...debate,
      pointInTime: { historical: pit.historical, asOf: pit.asOf, stats: pit.stats },
      reflection: reflection ? { sample: reflection.sample, lossCount: reflection.lossCount, winCount: reflection.winCount, hitRate: reflection.hitRate } : null,
      decision
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: String(err?.message || err).slice(0, 160) });
  }
});

/** This owner's decision log: hit rate + recent calls (resolves due ones first). */
router.get('/decisions', async (req, res) => {
  const owner = ownerFor(req);
  await resolveDecisions({ owner, priceOf: livePriceOf }).catch(() => {});
  return res.json({ ok: true, ...(await decisionStats({ owner })) });
});

/** BM25 retrieval over verified knowledge + Help answers. */
router.post('/retrieve', (req, res) => {
  const query = String(req.body?.query || '').slice(0, 400);
  if (!query.trim()) return res.status(400).json({ ok: false, error: 'EMPTY_QUERY' });
  const locale = safe(req.body?.locale, 5) || 'fa';
  const limit = Math.min(5, Math.max(1, Number(req.body?.limit) || 3));
  return res.json({ ok: true, results: retrieveBm25(query, { locale, limit }), stats: retrievalStats() });
});

/** Strip everything an `asOf` analysis could not have known. */
router.post('/point-in-time', (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (!body.asOf) return res.status(400).json({ ok: false, error: 'AS_OF_REQUIRED' });
  const view = pointInTimeView(body.context && typeof body.context === 'object' ? body.context : {}, body.asOf);
  if (!view.historical) return res.status(400).json({ ok: false, error: 'AS_OF_INVALID' });
  return res.json({ ok: true, ...view });
});

/* ─── AI UPGRADE 5 ENDPOINTS ─────────────────────────────────────────────
   Collaborative analysis, web research, news impact, feedback and the
   question-intelligence analytics. Analytics endpoints are admin-gated with
   the shared CRON_SECRET — they are never exposed to normal users (§62). */

function adminSecretOk(req) {
  const secret = process.env.CRON_SECRET || '';
  if (!secret) return false; // fail closed: no secret configured → no analytics
  const provided =
    String(req.get('authorization') || '').replace(/^Bearer\s+/i, '') ||
    String(req.get('x-cron-secret') || '') ||
    String(req.query?.key || '');
  return Boolean(provided) && provided === secret;
}

/* Explicit collaborative analysis (same engine the chat turn uses). */
router.post('/collaborate', async (req, res) => {
  try {
    const message = String(req.body?.message || '').slice(0, MAX_MESSAGE);
    if (!message.trim()) return res.status(400).json({ ok: false, error: 'EMPTY_MESSAGE' });
    if (isSensitive(message)) return res.status(400).json({ ok: false, error: 'SENSITIVE_CONTENT_REJECTED' });
    const locale = safe(req.body?.locale, 5) || 'fa';
    const context = req.body?.context && typeof req.body.context === 'object' ? req.body.context : {};
    const result = await runCollaborativeAnalysis({
      message,
      owner: ownerFor(req),
      context,
      locale,
      intentType: req.body?.intentType || null,
      transparency: req.body?.transparency === true,
      deadlineMs: Number(req.body?.deadlineMs) || undefined
    });
    return res.json({ ok: true, ...result });
  } catch (err) {
    return res.status(500).json({ ok: false, error: String(err?.message || err).slice(0, 160) });
  }
});

/* Web research with tiered sources (§12, §21-22). */
router.post('/research', async (req, res) => {
  try {
    const query = String(req.body?.query || req.body?.message || '').slice(0, 400);
    if (!query.trim()) return res.status(400).json({ ok: false, error: 'EMPTY_QUERY' });
    if (isSensitive(query)) return res.status(400).json({ ok: false, error: 'SENSITIVE_CONTENT_REJECTED' });
    const locale = safe(req.body?.locale, 5) || 'fa';
    const research = await researchWeb({ query, locale, limit: Number(req.body?.limit) || 5 });
    if (req.body?.analyze === false) return res.json({ ok: true, ...research });
    const analysis = await analyzeWithSources({
      question: query,
      sources: research.sources || [],
      context: req.body?.context || {},
      locale
    });
    return res.json({ ok: true, research, analysis });
  } catch (err) {
    return res.status(500).json({ ok: false, error: String(err?.message || err).slice(0, 160) });
  }
});

/* News → Crypto impact engine (§18-20). */
router.post('/news-impact', async (req, res) => {
  try {
    const news = String(req.body?.news || req.body?.message || '').slice(0, 1200);
    if (!news.trim()) return res.status(400).json({ ok: false, error: 'EMPTY_NEWS' });
    if (isSensitive(news)) return res.status(400).json({ ok: false, error: 'SENSITIVE_CONTENT_REJECTED' });
    const locale = safe(req.body?.locale, 5) || 'fa';
    const assets = Array.isArray(req.body?.assets) ? req.body.assets.slice(0, 8).map((a) => token(a)) : [];
    const webEvidence = req.body?.verify !== false
      ? await researchWeb({ query: news.slice(0, 300), locale, limit: 5 }).catch(() => null)
      : null;
    const market = await marketContext();
    const impact = await analyzeNewsImpact({ news, assets, marketContext: market, locale, webEvidence });
    return res.json({ ok: true, ...impact, webEvidence: webEvidence ? { corroborated: webEvidence.corroborated, sourceCount: webEvidence.sourceCount, sources: (webEvidence.sources || []).map((s) => ({ title: s.title, url: s.url, tier: s.tier })) } : null });
  } catch (err) {
    return res.status(500).json({ ok: false, error: String(err?.message || err).slice(0, 160) });
  }
});

/* Answer feedback 👍/👎 with optional reason (§64). */
router.post('/feedback', async (req, res) => {
  try {
    const rating = Number(req.body?.rating) > 0 ? 1 : -1;
    const intentId = safe(req.body?.intentId, 64) || null;
    const reason = safe(req.body?.reason, 200) || '';
    const comment = safe(req.body?.comment, 500) || '';
    if (isSensitive(comment) || isSensitive(reason)) return res.status(400).json({ ok: false, error: 'SENSITIVE_CONTENT_REJECTED' });
    const locale = safe(req.body?.locale, 5) || 'fa';
    const record = await recordAnswerFeedback({ intentId, rating, reason, comment, locale });
    return res.json({ ok: true, record });
  } catch (err) {
    return res.status(500).json({ ok: false, error: String(err?.message || err).slice(0, 160) });
  }
});

/* Question analytics — ADMIN ONLY (§62). */
router.get('/questions/analytics', async (req, res) => {
  if (!adminSecretOk(req)) return res.status(403).json({ ok: false, error: 'ADMIN_KEY_REQUIRED' });
  const analytics = await getQuestionAnalytics({ limit: Number(req.query?.limit) || 20 });
  return res.json(analytics);
});

/* Knowledge gaps — ADMIN ONLY (§31). */
router.get('/questions/gaps', async (req, res) => {
  if (!adminSecretOk(req)) return res.status(403).json({ ok: false, error: 'ADMIN_KEY_REQUIRED' });
  const gaps = await getKnowledgeGaps();
  return res.json(gaps);
});

/* FAQ candidates — ADMIN ONLY; drafts, never auto-published (§32). */
router.get('/questions/faq-candidates', async (req, res) => {
  if (!adminSecretOk(req)) return res.status(403).json({ ok: false, error: 'ADMIN_KEY_REQUIRED' });
  const faqs = await getFaqCandidates();
  return res.json(faqs);
});

/* AI quality dashboard — ADMIN ONLY (§63). */
router.get('/quality', async (req, res) => {
  if (!adminSecretOk(req)) return res.status(403).json({ ok: false, error: 'ADMIN_KEY_REQUIRED' });
  const dashboard = await getQualityDashboard();
  return res.json(dashboard);
});

/* Knowledge center — the internal knowledge layer the AI retrieves from (§55-57). */
router.get('/knowledge', (_req, res) => {
  /* The semantic index is reported alongside the corpus so the layer is
     observable: an operator can see that it is built, how many items it
     holds and that it costs no network calls. */
  let semantic = null;
  try { semantic = semanticKnowledgeReport(); } catch { semantic = null; }
  return res.json({ ok: true, stats: knowledgeStats(), items: listKnowledge(), semantic });
});

router.post('/knowledge/search', (req, res) => {
  const query = String(req.body?.query || '').slice(0, 400);
  if (!query.trim()) return res.status(400).json({ ok: false, error: 'EMPTY_QUERY' });
  const locale = safe(req.body?.locale, 5) || 'fa';
  const limit = Math.min(5, Math.max(1, Number(req.body?.limit) || 3));
  /*
   * The search endpoint now answers by MEANING as well as by wording. The
   * hybrid retriever is used here, so the public search finds the item even
   * when the caller used their own words for it.
   */
  let results = [];
  try {
    results = hybridKnowledgeSearch(query, { locale, limit, lexicalSearch: searchKnowledge });
  } catch { results = []; }
  if (!results.length) results = searchKnowledge(query, { locale, limit });
  return res.json({ ok: true, results });
});

router.post('/context', async (req, res) => {
  const context = await buildAIContext(req, req.body || {});
  return res.json({ ok: true, schema: 'fbt.ai-context.v1', context, at: nowMs() });
});

router.post('/suggestions', async (req, res) => {
  const message = String(req.body?.message || '').slice(0, MAX_MESSAGE);
  const locale = safe(req.body?.locale, 5) || null;
  const raw = Array.isArray(req.body?.context) ? req.body.context : (req.body?.context || null);
  const context = raw && typeof raw === 'object' ? raw : await buildAIContext(req, req.body || {});
  const classification = classifyIntent(message, { locale, prior: req.body?.prior || null });
  const intent = classification.intent;
  return res.json({
    ok: true,
    schema: 'fbt.ai-suggestions.v1',
    intent,
    confidence: classification.confidence,
    suggestions: suggestionsFor({ message, intent, context }),
    at: nowMs()
  });
});

/* ─── RICH OBJECTIVE REPLIES (server-side) ─────────────────────────────────
 * The V1 deterministic renderer below only speaks GENERAL / GOAL /
 * INVESTMENT_PLAN, so a profit objective («1000 دلار در ۳۰ روز به سود ۳۰
 * درصد با ریسک متوسط») classified correctly by the OS layer (STRATEGY_PLAN)
 * was re-classified GENERAL by the V1 lexicon and answered with the generic
 * two-line fallback — the reported «پیشنهاد مزخرف». These turns are answered
 * HERE with the same rich card contracts the browser OS emits, so the server
 * fallback renders the full engine (analysis, comparison, allocation, staged
 * handoffs with prefilled links) instead of a suggestion sentence.
 *
 * Nothing here executes: the card compiles from live reads on the client and
 * every money-moving step still needs the user's wallet signature (§67).
 */
const STRATEGY_MISSING_LABEL = Object.freeze({
  capitalUsd: { fa: 'سرمایه', en: 'capital' },
  targetPct: { fa: 'هدف سود', en: 'target return' },
  horizonDays: { fa: 'بازه زمانی', en: 'horizon' }
});

function richObjectiveReply({ message, u4, context, locale, surface, messages = [] }) {
  const fa = String(locale || 'fa').toLowerCase().startsWith('fa');
  const type = String(u4?.type || '').toUpperCase();
  const entities = (u4 && typeof u4.entities === 'object' && u4.entities) || {};

  /* ── 1. whole-ecosystem objective → STRATEGY_PLAN_CARD ─────────────── */
  const turn = resolveGoalTurn({
    text: message, messages,
    entities, portfolio: context?.portfolio || null,
    balances: context?.balances || null, wallet: context?.wallet || null
  });
  const spec = turn.spec;
  if (type === 'STRATEGY_PLAN' || turn.objective) {
    if (!spec.ok) {
      const missing = (spec.missing || []).map((m) => STRATEGY_MISSING_LABEL[m]?.[fa ? 'fa' : 'en'] || m);
      const qFa = `برای ساختن استراتژی کامل این‌ها کم است: ${missing.join('، ')}. مثلاً بنویس «۱۰۰۰ دلار، ۳۰٪ سود در ۳۰ روز، ریسک متوسط» تا تحلیل کامل، مقایسه گزینه‌ها و مراحل اجرا را با لینک آماده بدهم.`;
      const qEn = `To build the full strategy I still need: ${missing.join(', ')}. For example: \"$1,000, 30% in 30 days, medium risk\" — then I give you the full analysis, the compared options and the execution stages with links.`;
      return {
        ok: true,
        text: fa ? qFa : qEn,
        ui: { type: 'TEXT' },
        intent: {
          type: 'STRATEGY_PLAN',
          entities,
          confidence: u4.confidence ?? null,
          missingInformation: spec.missing || [],
          minimalQuestion: { fa: qFa, en: qEn }
        },
        strategyRequest: null,
        strategyDraft: { text: turn.text },
        goalDetected: true
      };
    }
    const riskFa = { conservative: 'محافظه‌کار', balanced: 'متعادل', aggressive: 'تهاجمی' }[spec.riskProfile] || spec.riskProfile;
    const text = fa
      ? `هدف را گرفتم: ${Number(spec.capitalUsd).toLocaleString('en-US')} دلار، ${spec.targetPct}٪ سود در ${spec.horizonDays} روز، ریسک ${riskFa}. اکنون ماژول‌های در دسترس را با دادهٔ واقعی می‌خوانم و گزینه‌های قابل‌اجرا را مقایسه می‌کنم. پوشش، شکاف داده، ریسک و مراحل در همین کارت مشخص می‌شود؛ هیچ سودی تضمین نیست و بدون امضای تو پولی جابه‌جا نمی‌شود.`
      : `Goal taken: $${Number(spec.capitalUsd).toLocaleString('en-US')}, ${spec.targetPct}% in ${spec.horizonDays} days, ${spec.riskProfile} risk. I am reading available modules and comparing executable options. This card will show actual coverage, missing data, risk and stages; no return is guaranteed and nothing moves without your signature.`;
    return {
      ok: true,
      text,
      ui: { type: 'STRATEGY_PLAN_CARD' },
      intent: { ...u4, type: 'STRATEGY_PLAN', entities, confidence: u4.confidence ?? null },
      strategyRequest: { text: turn.text, entities, knownCapital: true },
      suggestions: [],
      goalDetected: true
    };
  }

  /* ── 2. named multiple («سودم دو برابر شود») → GOAL_PLAN_CARD ───────── */
  if (type === 'GOAL_PLAN') {
    const multiple = Number(entities.goalMultiple) > 1 ? Number(entities.goalMultiple) : 2;
    const horizonDays = Number(entities.horizonDays) > 0 ? Number(entities.horizonDays) : 365;
    const text = fa
      ? `هدف را گرفتم: ${multiple} برابر در ${horizonDays} روز. حالا نرخ‌های واقعیِ همین لحظه را می‌خوانم و می‌گویم شدنی است یا نه — با عدد، نه با وعده.`
      : `Goal noted: ${multiple}× in ${horizonDays} days. Reading the live rates now and telling you whether it is reachable — with numbers, not a promise.`;
    return {
      ok: true,
      text,
      ui: { type: 'GOAL_PLAN_CARD' },
      intent: { type: 'GOAL_PLAN', ...u4, entities },
      goalRequest: { multiple, horizonDays },
      goalDetected: true
    };
  }

  /* ── 3. the chat IS the Intent OS — answer in place, never \"open\" ─── */
  if (type === 'INTENT_OS') {
    const onIntent = String(surface || '').startsWith('/intent');
    if (onIntent) {
      return {
        ok: true,
        text: fa
          ? 'تو الان داخل Intent OS هستی — همین چت، مغز اصلی اپ. پرتفوی، بازار، سواپ، فارم، وام، اسمارت‌مانی و استراتژی را از داده زنده همین‌جا می‌خوانم و اجرا می‌کنم؛ امضا همیشه با کیف پول توست.'
          : 'You are already inside the Intent OS — this chat is the app\'s main brain. I read and run portfolio, markets, swap, farm, lending, smart money and strategies from live data right here; signing is always your wallet\'s.',
        ui: { type: 'TEXT' },
        intent: { type: 'INTENT_OS', ...u4, entities },
        inPlace: true,
        openTab: 'chat',
        actions: [
          { id: 'open-ops', route: '/intent?tab=ops', label: fa ? 'مرکز عملیات' : 'Ops Center' },
          { id: 'open-agents', route: '/intent?tab=agents', label: fa ? 'ایجنت‌ها' : 'Agents' }
        ],
        goalDetected: false
      };
    }
    return {
      ok: true,
      text: fa
        ? 'چت Intent OS را باز کن — همان مغز اصلی اپ: پرتفوی، بازار، سواپ، فارم، وام و استراتژی را از داده زنده همان‌جا بخوان و اجرا کن.'
        : 'Open the Intent OS chat — the app\'s main brain: read and run portfolio, markets, swap, farm, lending and strategies from live data there.',
      ui: { type: 'TEXT' },
      intent: { type: 'INTENT_OS', ...u4, entities },
      actions: [{ id: 'open-intent-os', route: '/intent', label: 'Intent OS ↗' }],
      goalDetected: false
    };
  }
  if (['OPS_CENTER', 'AGENTS', 'STRATEGY', 'SYSTEM_STATUS'].includes(type) && String(surface || '').startsWith('/intent')) {
    const tab = { OPS_CENTER: 'ops', AGENTS: 'agents', STRATEGY: 'strategies', SYSTEM_STATUS: 'status' }[type];
    const target = resolveChatRoute(`/intent?tab=${tab}`, { currentPathname: '/intent' });
    const show = target.kind === 'panel'
      ? { openPanel: target.panel }
      : target.kind === 'ecosystem'
        ? { openEcosystem: target.ecoKind }
        : { openTab: target.tab || 'chat' };
    const name = fa
      ? ({ OPS_CENTER: 'مرکز عملیات', AGENTS: 'ایجنت‌ها', STRATEGY: 'استراتژی‌ها', SYSTEM_STATUS: 'وضعیت سیستم' })[type]
      : type;
    return {
      ok: true,
      text: fa
        ? `${name} همین‌جاست — در همین صفحه‌ی Intent OS نشانش می‌دهم؛ لازم نیست جایی بروی.`
        : `${name} lives here — showing it on this same Intent OS page; nowhere to go.`,
      ui: { type: 'TEXT' },
      intent: { type, ...u4, entities },
      inPlace: true,
      ...show,
      actions: [{ id: `open-${tab}`, route: `/intent?tab=${tab}`, label: fa ? 'نمایش' : 'Show' }],
      goalDetected: false
    };
  }
  return null;
}

/**
 * PHASE 217 — the cross-asset conditional answer.
 * ---------------------------------------------------------------------------
 * Returns `null` when the turn is not a conditional instruction, so every
 * other turn is untouched. When it IS one, it answers with what it
 * understood, what it could READ, and what the instruction would allocate —
 * in that order, because a misread condition that is silently armed is worse
 * than one that is echoed back.
 *
 * Honesty rules that shape the copy:
 *   · a missing threshold becomes a QUESTION, never a defaulted 5%;
 *   · an unreadable price is stated as unreadable, and the instruction is NOT
 *     evaluated — «assume gold corrected» is not a decision;
 *   · the allocation is computed from the portfolio the client actually sent;
 *     without it the answer says what is missing instead of inventing a size;
 *   · execution for a traditional class ends at the broker gate: no provider,
 *     no fill, and the copy says so in the user's language.
 */
export async function conditionalAllocationReply({ message, context, locale = 'fa', readPrices = null } = {}) {
  const gate = requireFlag('CONDITIONAL_ALLOCATION_ENABLED');
  if (!gate.ok) return null;
  const frame = parseConditionalIntent(message, { lang: locale });
  /* THREE gates, and the middle one is the one that matters:
       1. a conditional marker («اگر / if / وقتی / when»);
       2. an ACTION. «اگر بیت‌کوین ۲۰٪ بریزد چه می‌شود» and «وقتی رسید به
          ۱۰۰هزار خبرم کن» both have a condition and a marker and neither is
          an instruction — stealing them from the what-if and the alert
          surfaces would be the worst kind of helpful;
       3. a condition to watch or a target to allocate into.
     The confidence floor stays low (0.45) on purpose: a frame that is
     structurally complete but is missing its threshold must still be
     ANSWERED, because the answer is the question. */
  if (!frame.ok || !frame.action) return null;
  if (!frame.conditions.length && !frame.action.target) return null;
  if (frame.confidence < 0.45) return null;

  const fa = (locale || 'fa') === 'fa';
  const summary = describeConditionalIntent(frame, { lang: fa ? 'fa' : 'en' });
  const classes = [...new Set([
    ...frame.conditions.map((c) => c.assetClass),
    ...(frame.action?.target ? [frame.action.target.assetClass] : [])
  ])];

  /* ── 1. what is missing is ASKED, not assumed ─────────────────────────── */
  if (frame.missing.length) {
    const ask = frame.missing.map((m) => questionFor(m, { lang: fa ? 'fa' : 'en' }));
    return {
      ok: true,
      schema: CONDITIONAL_ALLOCATION_SCHEMA,
      text: fa
        ? `${summary}\n\nبرای اینکه درستش ببندم: ${ask.join(' ')}`
        : `${summary}\n\nTo finish it: ${ask.join(' ')}`,
      intent: { type: 'CONDITIONAL_ALLOCATION', entities: { classes, conditions: frame.conditions.length } },
      ui: { type: 'CONDITIONAL_ALLOCATION', state: 'NEEDS_INPUT', conditions: frame.conditions, missing: frame.missing },
      /* A clarification makes no factual claim; the evidence record says so
         explicitly so the route gate can keep the question as-is. */
      evidence: { schema: 'fbt.conditional-allocation-evidence.v1', dataStatus: 'needs-input',
        reads: [], capital: { dataStatus: context?.portfolio?.dataStatus || null } },
      actions: []
    };
  }

  /* ── 2. read every instrument the instruction names ───────────────────── */
  const symbols = [...new Set([
    ...frame.conditions.map((c) => c.asset),
    ...(frame.action?.target?.symbol ? [frame.action.target.symbol] : [])
  ])];
  /* The chat turn has a budget; a slow macro/global upstream must not hold
     the reply hostage. A failed read is reported, never filled in. */
  const withDeadline = (p, ms) => Promise.race([
    p, new Promise((resolve) => { const t = setTimeout(() => resolve(null), ms); t.unref?.(); })
  ]);
  /* `readPrices` is injectable so a probe can drive the whole reply with
     fixtures: the WRONG number in a chat answer is the most expensive failure
     this surface can have, so it is the one thing that must be testable
     without a live upstream. */
  const readFn = typeof readPrices === 'function'
    ? (syms) => readPrices(syms)
    : (syms) => withDeadline(readCrossAssetPrices(syms, { now: Date.now() }), 4000);
  const rawReads = await Promise.resolve()
    .then(() => readFn(symbols))
    .catch(() => null) || Object.fromEntries(symbols.map((s) => [s, { ok: false, code: 'READ_TIMEOUT' }]));
  /* Freshness gate: a read whose own timestamp is ancient is not a current
     observation — it is a dead feed or a stale carry-over. Mark it failed so
     the instruction becomes UNREADABLE (honest abstention) instead of being
     evaluated on a week-old quote presented as now. */
  const readNow = Date.now();
  const reads = Object.fromEntries(Object.entries(rawReads).map(([symbol, read]) => [
    symbol,
    read?.ok === true && !isFreshConditionalRead(read, { now: readNow })
      ? { ...read, ok: false, code: 'STALE_READ' }
      : read
  ]));

  const baselines = {};
  const evaluations = frame.conditions.map((c) => evaluateOneCondition(c, reads[c.asset] || null, { baseline: baselines[c.asset] ?? null }));
  const combined = combineEvaluations(evaluations, frame.logic);

  /* Capital is only real when the portfolio read itself is trustworthy. An
     unavailable/stale read must size nothing — buildAllocationPlan then
     answers NO_CAPITAL_READ instead of a percentage of a guess. */
  const portfolioStatus = String(context?.portfolio?.dataStatus || '').toLowerCase();
  const capitalUsd = ['live', 'observed', 'client'].includes(portfolioStatus)
    ? (Number(context?.portfolio?.totalValueUsd) || null)
    : null;
  const plan = combined.state === 'TRIGGERED'
    ? buildAllocationPlan(frame, { capitalUsd, reads, now: Date.now() })
    : null;

  /* ── 3. say it, in the user's language ────────────────────────────────── */
  const nameOf = (symbol) => instrumentFor(symbol)?.name?.[fa ? 'fa' : 'en'] || symbol;
  const lines = [summary];
  const state = combined.state;

  if (state === 'ARMING') {
    const armed = evaluations.filter((e) => e.armed).map((e) => `${nameOf(e.asset)} ${e.value}`);
    lines.push(fa
      ? `خط پایه ثبت شد (${armed.join('، ')}). از این لحظه افت واقعی اندازه‌گیری می‌شود و همین الان کاری انجام نمی‌دهم.`
      : `Baseline recorded (${armed.join(', ')}). The drawdown is measured from here — nothing fires on the arming read.`);
  } else if (state === 'UNREADABLE') {
    const dead = evaluations.filter((e) => !e.ok).map((e) => nameOf(e.asset));
    lines.push(fa
      ? `قیمت ${dead.join(' و ')} در این لحظه قابل خواندن نیست، برای همین شرط را ارزیابی نمی‌کنم — حدس نمی‌زنم.`
      : `I cannot read ${dead.join(' and ')} right now, so I am not evaluating the condition — I do not guess.`);
  } else if (state === 'TRIGGERED') {
    if (plan?.ok) {
      lines.push(fa
        ? `شرط‌ها برقرار شد. پیشنهاد: ${plan.allocationUsd} دلار (${plan.sizePct}٪ از ${plan.capitalUsd} دلار) به ${nameOf(plan.target.symbol)}${plan.units != null ? ` ≈ ${plan.units} واحد` : ''}.`
        : `The conditions are met. Proposed: $${plan.allocationUsd} (${plan.sizePct}% of $${plan.capitalUsd}) into ${nameOf(plan.target.symbol)}${plan.units != null ? ` ≈ ${plan.units} units` : ''}.`);
      if (!plan.execution?.available) {
        lines.push(fa
          ? `اجرای این کلاس فقط از طریق بروکرِ پیکربندی‌شده ممکن است و الان تنظیم نیست — این فقط تحلیل است، سفارشی ثبت نشده.`
          : `This class executes only through a configured broker, and none is configured — this is analysis; no order was placed.`);
      }
      if (plan.rail?.blockedByRail) {
        lines.push(fa ? `این مقدار بالای سقف ${plan.rail.maxSingleAllocationPct}٪ است؛ بدون تأیید صریح شما اجرا نمی‌شود.` : `This is above the ${plan.rail.maxSingleAllocationPct}% rail — it will not run without your explicit confirmation.`);
      }
      for (const w of plan.warnings.filter((w) => w.code === 'CAPITAL_SOURCE_ASSUMED')) lines.push(w.detail);
    } else {
      lines.push(fa
        ? `شرط‌ها برقرار شد، اما اندازه را نمی‌توانم حساب کنم: ${plan?.detail || 'نیاز به خواندن پرتفوی'}`
        : `The conditions are met, but I cannot size it: ${plan?.detail || 'the portfolio read is missing'}`);
    }
  } else {
    const status = evaluations.map((e) => {
      const shown = e.sample == null ? '—' : `${Number(e.sample).toFixed(2)}%`;
      const op = e.operator === 'BELOW' ? '<=' : '>=';
      return `${nameOf(e.asset)} ${shown} ${op} ${e.threshold}`;
    });
    lines.push(fa
      ? `هنوز برقرار نیست. وضعیت فعلی: ${status.join(' | ')}`
      : `Not met yet. Current readings: ${status.join(' | ')}`);
  }

  const watch = monitorDraftFor(frame, { lang: fa ? 'fa' : 'en' });
  /* Provenance record: every number in the text above traces to one of these
     reads (source + timestamp) or to the capital read below. The route gate
     re-checks this record before the factual text is allowed to ship. */
  const evidence = {
    schema: 'fbt.conditional-allocation-evidence.v1',
    dataStatus: state === 'UNREADABLE' ? 'unreadable' : 'observed',
    reads: symbols.map((symbol) => {
      const read = reads[symbol] || {};
      return { symbol, ok: read.ok === true, source: read.source || null,
        at: read.at ?? null, code: read.code || null };
    }),
    capital: { dataStatus: portfolioStatus || null, totalValueUsd: capitalUsd }
  };
  return {
    ok: true,
    schema: CONDITIONAL_ALLOCATION_SCHEMA,
    text: stripInternalLeaks(lines.join('\n')),
    intent: { type: 'CONDITIONAL_ALLOCATION', entities: { classes, conditions: frame.conditions.length, logic: frame.logic } },
    evidence,
    ui: {
      type: 'CONDITIONAL_ALLOCATION',
      state,
      conditions: evaluations,
      logic: frame.logic,
      plan,
      watch: watch.ok ? watch.monitor : null,
      classes
    },
    actions: [{ id: 'open-conditional-watch', route: '/intent?tab=automate', label: fa ? 'پاییدن این شرط ↗' : 'Watch this condition ↗' }],
    executed: false,
    requiresUserSignature: false
  };
}

/*
 * A turn's durable fact is written to long-term memory exactly once, from
 * whichever branch answers it. `durableMemoryLine` is deliberately strict (see
 * the bridge): an explicit «یادت باشه…», a goal turn, or a stated preference.
 * Chit-chat never spends a write — the account's remote quota is shared.
 */
function rememberDurableTurn(req, { message, goalDetected = false, intentType = null } = {}) {
  try {
    const durable = durableMemoryLine({ message, goalDetected, intentType });
    if (!durable) return { written: false, reason: 'NOT_DURABLE' };
    return bridgeRemember({ owner: ownerFor(req), text: durable.text, kind: durable.kind });
  } catch (err) {
    logInternal('long-term-memory-skip', { error: String(err?.message || err).slice(0, 120) });
    return { written: false, reason: 'BRIDGE_ERROR' };
  }
}

router.post('/chat', async (req, res) => {
  const message = String(req.body?.message || '').slice(0, MAX_MESSAGE);
  if (!message.trim()) return res.status(400).json({ ok: false, error: 'EMPTY_MESSAGE' });
  const responseLanguage = resolveReplyLanguage({ message, locale: safe(req.body?.locale, 16) || 'fa' }).lang;
  // Same research conversation service as the independent Brain/workspace API.
  // Do not reuse the legacy AI-device hash for durable mission ownership.
  if (req.body?.agentWork || ((req.get('x-fbt-mission-device') || req.tgUser?.id) && workTurnKind(message))) {
    try {
      const owner = workOwnerIdentity({ device: req.get('x-fbt-mission-device'), telegramId: req.tgUser?.id, secret: process.env.MISSION_CONTROL_SECRET });
      const turn = await getFbtBrain().workTurn({ owner, message, locale: responseLanguage, context: req.body?.agentWork });
      if (turn.handled) return res.json(asWorkChatReply(turn));
    } catch (error) { return res.status(error.status || 503).json({ ok: false, error: error.code || 'WORKER_UNAVAILABLE' }); }
  }
  if (isBareWhatsUp(message)) return res.json({ ok: true, schema: 'fbt.ai-chat.v1', reply: {
    text: BARE_WHATS_UP_REPLY, message: BARE_WHATS_UP_REPLY, ui: { type: 'TEXT' }, actions: [],
    suggestions: [], executed: false, broadcasts: false, requiresUserSignature: false
  }, at: nowMs() });
  // Exact standalone acknowledgements stay free; never swallow mixed tasks.
  const socialAck = localSocialAcknowledgement({ message, locale: responseLanguage });
  if (socialAck) return res.json({ ok: true, schema: 'fbt.ai-chat.v1', reply: {
    language: responseLanguage, text: socialAck, message: socialAck, ui: { type: 'TEXT' }, actions: [],
    suggestions: [], executed: false, broadcasts: false, requiresUserSignature: false
  }, at: nowMs() });
  // These are conversational, not market or execution requests. Re-check on
  // the server instead of trusting a browser hint, and never grant authority.
  if (isConversationalOnly(message)) {
    const answer = await escalateToProviders({
      message, locale: responseLanguage, taskType: 'general', deadlineMs: 18000,
      context: { recentMessages: Array.isArray(req.body?.messages) ? req.body.messages.slice(-24) : [] },
      systemPrompt: 'You are FBT, a helpful conversational assistant. Respond directly and empathetically, following the reply-language contract. For relationship questions give concrete, respectful advice. For insults remain calm and do not retaliate. Answer any substantive request; distinguish quoted abuse, self-criticism and criticism of your prior answer. Do not replace a concrete correction with a generic offer to help. Do not invent current events, account data or product facts. Never request secrets or claim to execute transactions.'
    }).catch(() => null);
    if (!answer?.ok) return res.status(503).json({ ok: false, error: 'AI_UNAVAILABLE' });
    return res.json({ ok: true, schema: 'fbt.ai-chat.v1', reply: {
      text: stripInternalLeaks(answer.answer), message: stripInternalLeaks(answer.answer), ui: { type: 'TEXT' }, actions: [],
      suggestions: [], language: responseLanguage, provider: answer.answeredBy, executed: false, broadcasts: false,
      requiresUserSignature: false
    }, at: nowMs() });
  }
  /* Only this route asks for a semantic recall — it is the only one where a
     human is waiting for an answer that could use it. */
  const turnStartedAt = Date.now();
  const context = await buildAIContext(req, req.body || {}, { longTermQuery: message });
  const locale = responseLanguage;
  const conversationId = safe(req.body?.conversationId, 64) || null;
  context.conversationId = conversationId;
  context.recentMessages = normalizeConversationContext(req.body?.messages).turns;
  const prior = req.body?.prior && AI_INTENTS.includes(String(req.body.prior.intent || '').toUpperCase())
    ? { intent: String(req.body.prior.intent).toUpperCase(), surface: req.body.prior.surface || null }
    : null;

  // Upgrade 4 Intent Understanding & Context Resolution
  const u4 = understandIntent(message, {
    locale,
    prior,
    conversationId,
    currentPage: req.body?.surface || req.body?.currentPage || '/',
    wallet: context.wallet,
    portfolio: context.portfolio
  });
  const surface = req.body?.surface || req.body?.currentPage || '/';
  const deepThinkOn = String(process.env.FBT_AI_DEEP_THINK ?? '1') !== '0';
  const partialRead = readPartialInput({
    message,
    locale: locale || 'fa',
    context: {
      currentPage: surface,
      lastAssets: Array.isArray(context?.lastAssets) ? context.lastAssets : []
    },
    priorIntent: u4?.type || null
  });
  /* The router read exists before any branch can return. Rich objective,
     conditional, Smart Money and ordinary chat replies all receive the same
     per-message decision rather than quietly bypassing auto-tier. */
  const tierContext = {
    currentPage: surface,
    lastAssets: Array.isArray(context?.lastAssets) ? context.lastAssets : []
  };
  const tierRead = planCollaboration({
    message,
    intentType: u4.type || 'GENERAL',
    entities: u4.entities || {},
    context: tierContext,
    priorIntent: prior?.intent || null,
    locale: locale || 'fa',
    deepThink: deepThinkOn
  });
  const earlyAutoTier = proposeIntelligenceMode(tierRead, {
    intentType: u4.type || 'GENERAL',
    execution: Boolean(req.body?.actionPlan || req.body?.pendingIntent || u4?.executionRequested || u4?.requiresConfirmation),
    retry: Boolean(req.body?.retry || req.body?.escalate || req.body?.retryOf)
  });
  const earlyResolvedIntelligence = resolveIntelligenceMode(req.body?.intelligence ?? null, { auto: earlyAutoTier });
  const hasOpenClarification = Boolean(
    u4?.missingInformation?.length
    || partialRead?.question
    || ['empty', 'fragment', 'truncated', 'ambiguous', 'garbled'].includes(partialRead?.completeness)
  );
  const contextualSuggestions = (intentType = u4?.type, entities = u4?.entities || {}, extra = {}) =>
    getSuggestionsForIntent(
      intentType || 'GENERAL',
      { ...context, currentPage: surface, locale },
      entities || {},
      locale,
      {
        missingInformation: u4?.missingInformation,
        minimalQuestion: u4?.minimalQuestion,
        partial: partialRead,
        ...extra
      }
    );

  if (conversationId) {
    updateIntentSession(conversationId, {
      currentIntent: u4.primaryIntent || u4.type,
      entities: u4.entities,
      missingFields: u4.missingInformation,
      assumptions: u4.assumptions,
      confidence: u4.confidence,
      isCorrection: u4.isCorrection
    });
  }

  /* Rich objective / in-place turns are answered here (see above): the V1
     renderer below cannot express them and would fall back to a generic line. */
  const rich = richObjectiveReply({ message, u4, context, locale: locale || 'fa', surface,
    messages: Array.isArray(req.body?.messages) ? req.body.messages.slice(-8)
      .filter((row) => row && (row.role === 'ai' || row.role === 'assistant' || row.role === 'user'))
      .map((row) => ({ role: row.role,
        content: String(row.content || '').slice(0, 1200),
        ...(typeof row.strategyRequest?.text === 'string'
          ? { strategyRequest: { text: row.strategyRequest.text.slice(0, 1200) } } : {}),
        ...(typeof row.strategyDraft?.text === 'string'
          ? { strategyDraft: { text: row.strategyDraft.text.slice(0, 1200) } } : {})
      })) : [] });
  if (rich?.ok) {
    const intentId = `int_${nowMs().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const richMissing = rich.intent?.missingInformation || u4?.missingInformation || [];
    const richQuestion = rich.intent?.minimalQuestion || u4?.minimalQuestion || null;
    const richHasClarification = Boolean(hasOpenClarification || richMissing.length || richQuestion);
    const richSuggestions = richHasClarification
      ? contextualSuggestions(rich.intent?.type || u4.type, rich.intent?.entities || u4.entities, {
          missingInformation: richMissing,
          minimalQuestion: richQuestion
        })
      : (Array.isArray(rich.suggestions) && rich.suggestions.length
        ? rich.suggestions
        : contextualSuggestions(rich.intent?.type || u4.type, rich.intent?.entities || u4.entities));
    const richProductRead = detectProductQuestion(message)
      ? answerProduct({ message, locale: locale || 'fa' })
      : null;
    const richEvidenceGate = applyAnswerEvidencePolicy({
      message,
      text: rich.text,
      context,
      productRead: richProductRead,
      entities: rich.intent?.entities || u4.entities || {},
      intentType: rich.intent?.type || u4.type || 'GENERAL',
      freshness: tierRead.freshness,
      answerPath: tierRead.answerPath,
      conversationKind: tierRead.conversationKind,
      uiType: rich.ui?.type,
      minimalQuestion: richQuestion || u4?.minimalQuestion || partialRead?.question || null,
      clarificationOnly: false,
      locale: locale || 'fa'
    });
    const richFinalText = stripInternalLeaks(richEvidenceGate.text);
    const reply = {
      text: richFinalText,
      message: richFinalText,
      evidence: richEvidenceGate.evidence,
      contract: { version: INTENT_OS_PROMPT_VERSION, executionChain: EXECUTION_CHAIN },
      intent: rich.intent || { type: u4.type, entities: u4.entities || {} },
      confidence: u4.confidence ?? 0.8,
      intelligence: chatIntelligenceEnvelope(tierRead, earlyResolvedIntelligence),
      ui: rich.ui || { type: 'TEXT' },
      card: null,
      actions: Array.isArray(rich.actions) ? rich.actions : [],
      suggestions: richSuggestions,
      pendingIntent: null,
      intentId,
      actionPlan: null,
      actionPlanId: null,
      choices: [],
      choiceKind: null,
      goalDetected: rich.goalDetected === true,
      strategyRequest: rich.strategyRequest || null,
      strategyDraft: rich.strategyDraft || null,
      goalRequest: rich.goalRequest || null,
      inPlace: rich.inPlace === true,
      openTab: rich.openTab || null,
      openPanel: rich.openPanel || null,
      openEcosystem: rich.openEcosystem || null,
      executed: false,
      broadcasts: false,
      requiresUserSignature: false
    };
    recordIntentOutcome({
      intentId,
      intentType: rich.intent?.type || 'GENERAL',
      providerUsed: 'internal',
      modelsConsulted: ['internal'],
      confidenceScore: Math.round((Number(u4.confidence) || 0.5) * 100),
      executionSuccess: null,
      durationMs: 0,
      locale: locale || 'fa'
    }).catch(() => {});
    const nextMemory = await optionalRead(appendMemory(ownerFor(req), {
      conversationId: req.body?.conversationId || null,
      summary: safeMemoryText(`${(context.conversationSummary || '').slice(-600)}\n${safe(message, 240)}`.slice(-900), 600) || safe(message, 240),
      recentIntents: [rich.intent?.type || 'GENERAL', safe(message, 240)],
      preferences: [],
      activeTasks: [],
      goals: rich.goalDetected ? ['financial-goal'] : [],
      lastAssets: u4?.entities?.tokens || (u4?.entities?.token ? [u4.entities.token] : [])
     }), 1200, {});
    rememberDurableTurn(req, {
      message,
      goalDetected: rich.goalDetected === true,
      intentType: rich.intent?.type || u4.type || null
    });
    return res.json({
      ok: true,
      schema: 'fbt.ai-chat.v1',
      reply,
      context: { ...context, conversationSummary: nextMemory.summary || context.conversationSummary, lastAssets: nextMemory.lastAssets || context.lastAssets },
      at: nowMs()
    });
  }

  /* Phase 217 — a cross-asset conditional instruction («اگر طلا ۵٪ اصلاح کرد
     و BTC بالای X بود، ۱۰٪ سرمایه را به طلا اختصاص بده»). Answered before the
     surface router: the sentence names asset classes the V1 renderer has no
     lane for, and routing it onward turned an instruction into a page. */
  let conditional = null;
  try {
    conditional = await conditionalAllocationReply({ message, context, locale: locale || 'fa' });
  } catch (err) {
    log?.(`ai-os:conditional-failed:${String(err?.message || err).slice(0, 80)}`);
  }
  if (conditional?.ok) {
    const intentId = `int_${nowMs().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const conditionalMissing = conditional.ui?.missing || u4?.missingInformation || [];
    const conditionalSuggestions = (conditional.ui?.state === 'NEEDS_INPUT' || hasOpenClarification)
      ? contextualSuggestions(conditional.intent?.type || 'CONDITIONAL_ALLOCATION', conditional.intent?.entities || {}, {
          missingInformation: conditionalMissing,
          minimalQuestion: u4?.minimalQuestion
        })
      : contextualSuggestions(conditional.intent?.type || 'CONDITIONAL_ALLOCATION', conditional.intent?.entities || {});
    recordIntentOutcome({
      intentId,
      intentType: 'CONDITIONAL_ALLOCATION',
      providerUsed: 'internal',
      modelsConsulted: ['internal'],
      confidenceScore: Math.round((Number(u4.confidence) || 0.5) * 100),
      executionSuccess: null,
      durationMs: 0,
      locale: locale || 'fa'
    }).catch(() => {});
    /* Final evidence gate: the factual states (ARMING / WAITING / TRIGGERED)
       may ship only on fresh, successful price reads. UNREADABLE and
       NEEDS_INPUT are honest abstentions/clarifications — they make no
       factual claim, so their exact wording is kept. */
    const conditionalGate = applyAnswerEvidencePolicy({
      message,
      text: conditional.text,
      conditionalEvidence: conditional.evidence,
      intentType: 'CONDITIONAL_ALLOCATION',
      answerPath: 'TOOL',
      nonFactualResponse: ['UNREADABLE', 'NEEDS_INPUT'].includes(conditional.ui?.state),
      minimalQuestion: u4?.minimalQuestion || null,
      locale: locale || 'fa'
    });
    const conditionalText = stripInternalLeaks(conditionalGate.text);
    return res.json({
      ok: true,
      schema: 'fbt.ai-chat.v1',
      reply: {
        text: conditionalText,
        message: conditionalText,
        evidence: conditionalGate.evidence,
        contract: { version: INTENT_OS_PROMPT_VERSION, executionChain: EXECUTION_CHAIN },
        intent: conditional.intent,
        confidence: u4.confidence ?? 0.8,
        intelligence: chatIntelligenceEnvelope(tierRead, earlyResolvedIntelligence),
        ui: conditional.ui,
        card: null,
        actions: conditional.actions || [],
        suggestions: conditionalSuggestions,
        pendingIntent: null,
        intentId,
        actionPlan: null,
        actionPlanId: null,
        choices: [],
        choiceKind: null,
        goalDetected: false,
        strategyRequest: null,
        strategyDraft: null,
        goalRequest: null,
        inPlace: false,
        openTab: 'automate',
        openPanel: null,
        openEcosystem: null,
        executed: false,
        broadcasts: false,
        requiresUserSignature: false
      },
      context,
      at: nowMs()
    });
  }

  /* Smart Money queries read the independent VERIFIED engine, not the whale
   * transfer overview or an LLM's guess. This branch is read-only and leaves
   * the existing conditional/strategy execution paths above untouched. */
  if (/\bsmart[ -]?money\b|اسمارت[ ‌-]?مانی|پول[ ‌-]?هوشمند/i.test(message)) {
    const handoff = smartMoneyMonitorHandoff(message);
    if (handoff) {
      const fa = String(locale || 'fa').startsWith('fa');
      const handoffSuggestions = handoff.ready
        ? []
        : contextualSuggestions('SMART_MONEY_MONITOR_DRAFT', u4?.entities || {}, { missingInformation: ['network'] });
      const text = handoff.ready
        ? fa ? 'پیش‌نویس هشدار برای همین شبکه و آدرس قرارداد آماده است. شرط و پنجرهٔ نمونه‌برداری را در فرم بررسی و تأیید کنید؛ هیچ معامله‌ای اجرا نمی‌شود.'
          : 'A draft alert is ready for this exact chain and contract. Review and confirm its sampled-window condition; no trade is executed.'
        : fa ? 'برای ساخت هشدار پول هوشمندِ قابل‌اعتماد، شبکه و آدرس قرارداد 0x را مشخص کنید؛ نماد به‌تنهایی کافی نیست. همچنین می‌توانید از کارت اجماع تأییدشده پایش را باز کنید.'
          : 'Specify the chain and 0x token contract for a verified Smart Money alert; a ticker alone is ambiguous. You can also open a monitor from a verified consensus card.';
      return res.json({ ok: true, schema: 'fbt.ai-chat.v1', reply: {
        text, message: text, intent: { type: 'SMART_MONEY_MONITOR_DRAFT', entities: { chain: handoff.chain, token: handoff.address } },
        confidence: null, contract: { version: INTENT_OS_PROMPT_VERSION, executionChain: EXECUTION_CHAIN },
        intelligence: chatIntelligenceEnvelope(tierRead, earlyResolvedIntelligence),
        ui: { type: 'TEXT' }, card: null, pendingIntent: null,
        actions: [{ id: 'smart-money-monitor-draft', route: handoff.route || '/smart-money?tab=intelligence',
          label: fa ? 'بررسی شرط پایش' : 'Review monitor condition' }],
        suggestions: handoffSuggestions, executed: false, broadcasts: false, requiresUserSignature: false
      }, context, at: nowMs() });
    }
    const wantsEarly = /early|entry|before|زود|قبل|ورود/i.test(message);
    const intel = await getVerifiedIntelligence({ window: '24h', includePrices: wantsEarly, refresh: 'background' })
      .catch(() => ({ dataStatus: 'unavailable', consensus: [], coverage: null }));
    const narrated = narrateIntelligence(intel, { message, lang: locale || 'fa' });
    const fa = String(locale || 'fa').startsWith('fa');
    /* Final evidence gate: an `observed` narration may ship only on a fresh
       index (indexedAt inside the claimed window). The insufficient-evidence
       narration is already an honest abstention — its exact wording (which
       names the index age when stale) is kept, and the gate record is
       attached for audit. */
    const smartMoneyGate = applyAnswerEvidencePolicy({
      message,
      text: narrated.text,
      smartMoneyEvidence: narrated.evidence,
      intentType: 'SMART_MONEY',
      answerPath: 'TOOL',
      nonFactualResponse: narrated.dataStatus !== 'observed',
      locale: locale || 'fa'
    });
    const text = stripInternalLeaks(smartMoneyGate.text);
    return res.json({
      ok: true, schema: 'fbt.ai-chat.v1',
      reply: {
        text, message: text,
        evidence: smartMoneyGate.evidence,
        intent: { type: 'SMART_MONEY', entities: u4.entities || {} },
        confidence: narrated.dataStatus === 'observed' ? 0.8 : null,
        contract: { version: INTENT_OS_PROMPT_VERSION, executionChain: EXECUTION_CHAIN },
        intelligence: chatIntelligenceEnvelope(tierRead, earlyResolvedIntelligence),
        ui: { type: 'TEXT' },
        card: null, pendingIntent: null,
        actions: [{ id: 'smart-money-evidence', route: '/smart-money?tab=intelligence',
          label: fa ? 'مشاهدهٔ گراف و رسیدهای زنجیره‌ای' : 'View graph and on-chain receipts' }],
        suggestions: [],
        smartMoneyEvidence: narrated.evidence,
        executed: false, broadcasts: false, requiresUserSignature: false
      },
      context, at: nowMs()
    });
  }

  const local = classifyIntent(message, { locale, prior });
  let llm = null;
  if (aiConfigured() && local.confidence < 0.6 && !req.body?.surface) {
    llm = await classifyIntentWithModel({ message, intents: AI_INTENTS, locale });
  }
  const intent = llm?.ok === true ? llm.intent : (u4.type !== 'GENERAL' ? u4.type : local.intent);
  const classification = llm?.ok === true && llm.intent !== local.intent
    ? { ...local, intent, source: 'model-override', confidence: Math.max(local.confidence, Number(llm.confidence) || 0) }
    : { ...local, intent: intent || local.intent };

  const ctx = {
    ...context,
    locale,
    prior,
    aiControl: sanitizeAiControl(req.body?.aiControl || AI_CONTROL_DEFAULTS),
    market: context.market,
    yields: context.yields,
    priceMap: context.market?.priceMap || undefined,
    solanaAssets: context.solanaAssets,
    now: nowMs()
  };

  const out = orchestrate({ message, surface: req.body?.surface || null, context: ctx });
  const intentId = `int_${nowMs().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const goalDetected = /goal|هدف|دو برابر|double|triple|دوبل/i.test(message) && (context.portfolio?.totalValueUsd != null || /goal|هدف|دو برابر|double/i.test(message));
  const resumed = req.body?.resume === true;
  /*
   * The deterministic renderer (`humanResponse.js`) speaks two languages and
   * treats anything that is not English as Persian — so a Portuguese, Turkish
   * or Russian turn that reached it came back in Farsi. The conversation layer
   * added in Upgrade 13 speaks twelve; this legacy path gets at least the right
   * one of its two: Persian when the human actually wrote Persian, or said
   * nothing that carries a language while the interface is Persian. Never
   * Persian by default for somebody who cannot read it.
   */
  /* A complete intent and an incomplete one use the same suggestion contract;
     the latter receives only choices for its open slot, never generic actions. */
  const suggestionIntent = u4?.type && u4.type !== 'GENERAL' ? u4.type : (out.plan.intent || intent || 'GENERAL');
  const suggestions = contextualSuggestions(suggestionIntent, u4?.entities || {});
  /* A question about FBT itself gets the verified answer from the repository —
     deterministically, in every mode, without a wallet and without a model. */
  const productRead = detectProductQuestion(message)
    ? answerProduct({ message, locale: locale || 'fa' })
    : null;
  const replyLang = responseLanguage;
  const deterministicLocale = replyLang === 'fa' ? 'fa' : 'en';
  const human = formatHumanResponse({
    message,
    classification,
    orchestrateOut: out,
    context,
    locale: deterministicLocale,
    resumed,
    suggestions,
    intentId,
    partial: partialRead,
    product: productRead,
    resolvedHints: {
      /* What the SENTENCE states — the amount, the unit it was written in and
         the network the user named. The parser's from/to token guesses are
         deliberately NOT forwarded: they are frequently inverted ("100 USDC
         → ETH" read as "ETH → USDC"), and the resolver derives the asset
         the amount is denominated in from the unit instead. */
      ...(u4?.entities && typeof u4.entities === 'object' ? {
        amount: u4.entities.amount ?? null,
        amountUsd: u4.entities.amountUsd ?? null,
        amountUnit: statedAmountUnit(u4.entities),
        sourceChainId: u4.entities.fromChain ?? u4.entities.network ?? u4.entities.chainIds?.[0] ?? null,
        fromChain: u4.entities.fromChain ?? null,
        toChain: u4.entities.toChain ?? null,
        chainIds: Array.isArray(u4.entities.chainIds) ? u4.entities.chainIds.slice(0, 2) : []
      } : {}),
      ...(req.body?.hints && typeof req.body.hints === 'object' ? req.body.hints : {})
    }
  });
  logInternal('chat', {
    intent: human.intent,
    plan: out.plan,
    verdict: out.verdict,
    actions: human.actions
  });

  /* One pending intent per turn, carrying the resolved plan. Confirm then
     continues THIS intent by id — it never re-parses the word "OK". */
  let pendingIntent = human.pendingIntent || null;
  if (!pendingIntent && (human.actionPlan || human.ui?.type === 'ACTION_CARD' || human.ui?.type === 'CHOICE')) {
    const made = createPendingIntent({
      originalMessage: message,
      intentType: human.intent?.type || 'GENERAL',
      status: human.ui?.type === 'ACTION_CARD' ? 'READY' : 'NEEDS_USER_INPUT',
      conversationId: safe(req.body?.conversationId, 64) || null,
      actionPlan: human.actionPlan || null,
      locale
    });
    if (made.ok) pendingIntent = { ...made.intent, id: intentId };
  } else if (pendingIntent && human.actionPlan) {
    pendingIntent = { ...pendingIntent, id: intentId, actionPlan: human.actionPlan, actionPlanId: human.actionPlan.intentId || null };
  }
  if (pendingIntent) await writePending(ownerFor(req), pendingIntent);

  const confidenceMetrics = evaluateConfidenceMetrics({
    intent: u4.type !== 'GENERAL' ? u4 : human.intent,
    context,
    dataStatus: context.portfolio?.dataStatus || 'live'
  });

  /* ─── AI UPGRADE 5 — COLLABORATIVE INTELLIGENCE LAYER ───────────────────
     The deterministic question analyzer (planCollaboration) decides how much
     intelligence THIS turn needs — «سلام» costs zero extra model calls. For
     knowledge/market/news/research turns the collaboration engine coordinates
     the configured providers, tools, web research and verification within a
     hard deadline. If it degrades or times out, the existing deterministic
     reply stands: the upgrade can only improve an answer, never break one.
     Execution authority is untouched — this layer never signs, sends or
     approves anything (§67). */
  /*
   * ─── WHICH TURNS THE EXTERNAL FLEET IS ALLOWED TO HELP ON ────────────────
   * This list used to stop at market/news/risk. Every portfolio, yield,
   * lending and rebalance turn — the ones a user actually asks the assistant
   * about — fell through to the deterministic reply alone, so on a deployment
   * that HAS keys the fleet still sat idle for most of the conversation. That
   * is the other half of «مدل‌ها فعال نیستن»: registered, keyed, and never
   * called.
   *
   * The safety properties are unchanged and are what make widening safe:
   *   · the numbers still come from the wallet/portfolio tool data injected
   *     into the turn — a model never supplies a balance or a price
   *   · `collaborationUsable` below still demands grounding, so a degraded
   *     no-evidence answer can never overwrite the deterministic reply
   *   · `u5.level >= 2` still gates on complexity, so «سلام» costs no calls
   *   · execution authority is untouched (§67)
   */
  const COLLABORATION_INTENTS = [
    'GENERAL', 'MARKET_ANALYSIS', 'MARKET_CONTEXT', 'NEWS_SEARCH', 'ANALYZE_TOKEN',
    'RISK_ANALYSIS', 'LEARN', 'SIGNALS', 'SMART_MONEY', 'STRATEGY', 'OPEN_CALM',
    'PORTFOLIO_ANALYSIS', 'INVESTMENT_PLAN', 'YIELD_DISCOVERY', 'STAKING', 'LEND',
    'FARM', 'REBALANCE', 'STOCKS', 'WHALE',
    'RESEARCH', 'WHY_ECONOMICS', 'DISCOVERY_RECOMMENDATION', 'RECOMMENDATION', 'WHY_MARKET_MOVE'
  ];
  /*
   * ─── AUTOMATIC RESPONSE DEPTH ────────────────────────────────────────────
   * `planCollaboration` reads the request without a model call. Its purpose,
   * complexity, freshness, emotion and completeness select `swift`, `balanced`
   * or `max`; incomplete, compound, current-data and high-stakes requests use
   * the deepest tier. Any legacy mode in the request body is ignored. Only an
   * explicit deployment pin remains available to the operator. The decision
   * cannot grant execution authority.
   */
  const autoTier = proposeIntelligenceMode(tierRead, {
    intentType: intent || u4.type || 'GENERAL',
    /* An action card or pending confirmation discovered by the renderer is the
       strongest execution signal; it can only keep/raise the tier, never lower it. */
    execution: Boolean(
      req.body?.actionPlan || req.body?.pendingIntent
      || u4?.executionRequested || u4?.requiresConfirmation
      || human?.actionPlan || pendingIntent || human?.ui?.type === 'ACTION_CARD'
    ),
    retry: Boolean(req.body?.retry || req.body?.escalate || req.body?.retryOf)
  });
  const resolvedIntelligence = resolveIntelligenceMode(req.body?.intelligence ?? null, { auto: autoTier });
  const intelligenceProfile = getIntelligenceProfile(resolvedIntelligence.mode);
  /*
   * ─── ONE CLOCK FOR THE WHOLE TURN ─────────────────────────────────────────
   * A chat turn spends its time in three places: the context reads, the
   * collaboration (models + verification + repair) and the escalation ladder
   * that fills a gap. Each had its own constant, and none of them knew about
   * `max` — so the deeper the mode, the more certain the turn was to be killed
   * mid-await by the platform instead of answered late. `turnCeiling` is the
   * single budget all three are clamped against, and `turnBudgetFor` hands a
   * stage only what the turn can still pay for, keeping the escalation floor
   * reserved for the stage that runs after it.
   */
  /*
   * ─── `turnSafeCeilingMs`, NOT `turnCeilingMs` ────────────────────────────
   * The mode's ceiling answers «how long may this think?»; the platform answers
   * «how long until I kill the request?» (60 s). A turn planned against the
   * larger number is a turn the host can abort mid-await, and an aborted turn
   * has no answer to show: the deep mode spent its budget, the browser waited,
   * and what came back was a failure that retried itself. The safety clamp is a
   * few seconds smaller than the mode ceiling and can never be larger, so this
   * is the only line that had to change for the budget to be honest.
   */
  const turnCeiling = turnSafeCeilingMs();
  const escalationFloorMs = Number(process.env.AI_ESCALATION_DEADLINE_MS || 9000);
  const turnBudgetFor = (mode) => {
    const wanted = intelligenceDeadlineMs(mode, null);
    const left = turnCeiling - (Date.now() - turnStartedAt) - escalationFloorMs;
    return Math.max(2500, Math.min(wanted.deadlineMs, left));
  };
  const u5 = planCollaboration({
    message,
    intentType: intent || 'GENERAL',
    entities: u4.entities || {},
    context: tierContext,
    priorIntent: prior?.intent || null,
    locale: locale || 'fa',
    intelligence: resolvedIntelligence.mode,
    intelligenceFloor: intelligenceProfile.collaborationFloor,
    intelligenceCeiling: intelligenceProfile.collaborationCeiling,
    /* Increment 23 — deep thinking is the default; a deployment can turn it
       off with FBT_AI_DEEP_THINK=0 and get the pre-increment behaviour.
       Read ONCE above (`deepThinkOn`), because the tier proposal and this plan
       must be talking about the same setting: two copies of one env read is how
       a turn ends up priced for a depth it did not run. */
    deepThink: deepThinkOn
  });
  /*
   * ─── UPGRADE 13 — THE SOCIAL TURN IS ANSWERED BEFORE ANYTHING ELSE ──────
   * Two sentences that used to leave this route through the same door as a
   * research request:
   *
   *   «حالت چطوره»   → was classified RESEARCH(0.98) and answered with a market
   *                    pointer; now a pleasantry, answered as one, in the
   *                    language it was written in, for zero provider calls.
   *   «چخبر»          → was a greeting; now recognised as a request to be told
   *                    what is going on and answered with a real economic brief
   *                    built from the market, yield and portfolio reads this
   *                    turn already has — and it names what it could not read.
   *
   * `handled` is false for every turn carrying an action card, a pending intent
   * or a wallet request, so this block cannot intercept anything that moves
   * money (§67).
   */
  const socialTurn = composeSocialTurn({
    replyLanguage: responseLanguage,
    u5,
    human,
    context,
    locale: locale || 'fa',
    now: nowMs(),
    transparency: req.body?.transparency === true
  });
  const isCollaborativeIntent = COLLABORATION_INTENTS.includes(String(human.intent?.type || intent || 'GENERAL'));
  /* Questions about FBT itself are answered from the verified product brain —
     deterministically, in every mode, and never handed to a model. A model has
     nothing to add to «کارمزد ۰٫۷٪ است» except the chance of inventing a fee, a
     founder or a route (increment 22). The brain's answer is already in
     `human.message`, so the only thing this guard does is stop the model from
     talking over it. */
  const productAnswered = Boolean(productRead && productRead.confidence === 'verified');
  const hasNonProductSubQuestions = Boolean(
    productAnswered
    && /(?:بیت[\s\u200c]*کوین|بیتکوین|اتریوم|سولانا|btc|eth|sol|چنده|قیمت|price|تورم|mvrv)/i.test(message)
  );
  const collaborationWanted = isCollaborativeIntent
    && (!productAnswered || hasNonProductSubQuestions)
    && !human.pendingIntent
    && !['ACTION_CARD', 'CONNECT_WALLET', 'CHOICE'].includes(human.ui?.type)
    /* A deliberate fail-closed answer («no verified executor», «no live
       reads on this path») is the answer — a model may not talk over it. */
    && human.intent?.status !== 'UNAVAILABLE'
    && u5.level >= 2
    && !socialTurn.handled;

  let collaboration = null;
  if (collaborationWanted) {
    try {
      collaboration = await runCollaborativeAnalysis({
        message,
        owner: ownerFor(req),
        context: {
          market: context.market,
          portfolio: context.portfolio,
          lastAssets: context.lastAssets,
          locale: locale || 'fa',
          /* Two things the model was previously told nothing about: what the
             user already said in this session (the summary was written every
             turn but never read back) and what they said in earlier sessions
             (long-term memory). Both are bounded and rendered as BACKGROUND in
             `buildSafeContextBlock` — never as market data, never as balances. */
          conversationSummary: context.conversationSummary || '',
          conversationId,
          recentMessages: context.recentMessages,
          longTermMemory: context.longTermMemory,
          /* Phase 213 — when the browser says this turn is an answer to an open
             question (or arrives while one is still open), the model is told so
             as a directive. Without it the turn was re-derived from scratch and
             the question was silently dropped. */
          directives: [
            context.smartMemorySummary || null,
            req.body?.hints?.answerBinding?.prompt,
            req.body?.hints?.answerBinding?.verdict?.stillOpen === true
              ? 'The previously asked question is still unanswered; if you serve a new request, remind about it once at the end in fresh wording.'
              : null
          ].filter(Boolean)
        },
        intentType: human.intent?.type || intent,
        entities: u4.entities || {},
        analysis: u5,
        intelligence: resolvedIntelligence.mode,
        locale: locale || 'fa',
        /*
         * The mode owns the budget (8 s / 20 s / 45 s), the TURN owns the clock.
         * Handing `max` its full 45 s here would leave nothing for the
         * escalation ladder below and, worse, would let the whole handler run
         * past the serverless function's own 60 s — a killed function returns
         * no JSON at all, so the client keeps its deterministic reply and the
         * operator reads that as «هیچ‌چیز عوض نشده». The budget is therefore
         * clamped to what the turn can still pay for, with the escalation
         * floor reserved.
         */
        deadlineMs: turnBudgetFor(resolvedIntelligence.mode),
        transparency: req.body?.transparency === true
      });
    } catch (err) {
      logInternal('collab-error', { error: String(err?.message || err).slice(0, 160) });
      collaboration = null;
    }
  }

  /* ─── LIVE TOKEN CARD — one asset per turn, chart + 24h high/low ──────
     Fires only when the turn is actually about an asset, uses the same
     cached market read the coin page renders, and can only ADD a card —
     it never rewrites the deterministic text or the execution state. */
  const chatIntentType = String(human.intent?.type || intent || '').toUpperCase();
  const canInheritFollowUpAsset = Boolean(
    partialRead?.inferred?.assets?.length === 1
    && !['RESEARCH', 'WHY_ECONOMICS', 'DISCOVERY_RECOMMENDATION', 'RECOMMENDATION', 'WHY_MARKET_MOVE', 'PORTFOLIO_ANALYSIS', 'YIELD_DISCOVERY', 'LEARN'].includes(chatIntentType)
    && (
      partialRead?.inferred?.assetSource === 'message'
      || partialRead?.completeness !== 'complete'
      || /(?:همین|اون|آن|اش|ش|\bit\b|\bits\b|\bthat\b)/i.test(message)
    )
  );
  const chatToken = u4?.entities?.token || (canInheritFollowUpAsset ? partialRead.inferred.assets[0] : null);
  let tokenCard = null;
  if (
    chatToken
    && !human.card
    && !human.pendingIntent
    && !['ACTION_CARD', 'CONNECT_WALLET', 'CHOICE'].includes(human.ui?.type)
    && ['ANALYZE_TOKEN', 'MARKET_ANALYSIS', 'MARKET_CONTEXT', 'GENERAL', 'RISK_ANALYSIS', 'WHALE'].includes(chatIntentType)
  ) {
    tokenCard = await buildTokenCard(chatToken);
  }

  /* Only replace the reply when the collaboration produced a real, grounded
     answer — a degraded no-evidence answer never overwrites the existing
     deterministic reply. */
  const collaborationGrounded = Boolean(
    collaboration?.evidence?.knowledgeUsed
    || collaboration?.evidence?.toolDataUsed
    || collaboration?.evidence?.webUsed
  );
  const collaborationUsable = Boolean(
    collaboration?.ok
    && String(collaboration.answer || '').trim().length > 20
    /* A fluent model completion or an `internalSynthesis` flag is not a source.
       Only retrieved knowledge, real tool data or cited web evidence lets a
       factual collaboration answer replace the deterministic one. */
    && collaborationGrounded
  );
  let finalText = socialTurn.handled ? socialTurn.text : human.message;
  if (socialTurn.handled) {
    /* The social reply IS the answer: a card or a model pass cannot overwrite
       a pleasantry, and it must not be "improved" into a pitch. */
  } else if (collaborationUsable) {
    finalText = collaboration.answer;
  } else if (tokenCard) {
    /* No model pass (or a degraded one) — the card still carries REAL data,
       so the deterministic text answers with numbers instead of a pointer
       to the market page. Same numbers, same source, chart attached. */
    const faAns = String(locale || 'fa').toLowerCase().startsWith('fa');
    const fmtUsd = (v) => {
      const n = Number(v);
      if (!Number.isFinite(n) || n <= 0) return null;
      if (n >= 1e12) return `$${(Math.round((n / 1e12) * 100) / 100).toLocaleString('en-US')}T`;
      if (n >= 1e9) return `$${(Math.round((n / 1e9) * 100) / 100).toLocaleString('en-US')}B`;
      if (n >= 1e6) return `$${(Math.round((n / 1e6) * 100) / 100).toLocaleString('en-US')}M`;
      if (n >= 1000) return `$${Math.round(n).toLocaleString('en-US')}`;
      return `$${(Math.round(n * 100) / 100).toLocaleString('en-US')}`;
    };
    const sgnPct = (v) => (Number.isFinite(Number(v)) ? `${Number(v) >= 0 ? '+' : ''}${Math.round(Number(v) * 100) / 100}%` : 'N/A');
    const lines = [];
    lines.push(faAns ? `📊 ${tokenCard.name || ''} (${tokenCard.symbol})` : `📊 ${tokenCard.name || ''} (${tokenCard.symbol})`);
    lines.push(faAns
      ? `قیمت لحظه‌ای: ${fmtUsd(tokenCard.priceUsd) || 'N/A'} (${sgnPct(tokenCard.change24hPct)} در ۲۴ ساعت)`
      : `Live price: ${fmtUsd(tokenCard.priceUsd) || 'N/A'} (${sgnPct(tokenCard.change24hPct)} in 24h)`);
    if (tokenCard.high24h != null || tokenCard.low24h != null) {
      lines.push(faAns
        ? `بالاترین ۲۴ ساعت: ${fmtUsd(tokenCard.high24h) || 'N/A'} · کمترین: ${fmtUsd(tokenCard.low24h) || 'N/A'}`
        : `24h high: ${fmtUsd(tokenCard.high24h) || 'N/A'} · low: ${fmtUsd(tokenCard.low24h) || 'N/A'}`);
    }
    const bits = [];
    if (tokenCard.change1hPct != null) bits.push(`${faAns ? '۱ساعت' : '1h'} ${sgnPct(tokenCard.change1hPct)}`);
    if (tokenCard.change7dPct != null) bits.push(`${faAns ? '۷روز' : '7d'} ${sgnPct(tokenCard.change7dPct)}`);
    if (tokenCard.marketCapUsd != null) bits.push(`${faAns ? 'حجم بازار' : 'Mkt cap'} ${fmtUsd(tokenCard.marketCapUsd)}`);
    if (tokenCard.volume24hUsd != null) bits.push(`${faAns ? 'معاملات' : 'Vol'} ${fmtUsd(tokenCard.volume24hUsd)}`);
    if (tokenCard.rank != null) bits.push(`#${tokenCard.rank}`);
    if (bits.length) lines.push(bits.join(' · '));
    lines.push(faAns
      ? 'نمودار ۷ روزه و بازه بالاترین/کمترین قیمت در کارت زیر است.'
      : 'The 7-day chart and the 24h high/low range are in the card below.');
    finalText = lines.join('\n');
  } else {
    /* Even without a model pass, an emotional turn gets acknowledged (§25). */
    const ack = formatEmotionalAcknowledgement({ emotion: u5.emotion, fomo: u5.fomo, locale: locale || 'fa' });
    if (ack && (u5.conversationKind === 'EMOTIONAL' || u5.emotion.state === 'panic' || u5.emotion.state === 'fearful' || u5.fomo.detected)) {
      finalText = `${ack}\n\n${finalText}`;
    }
  }

  /*
   * ─── INCREMENT 24 — THE READING IS PART OF THE ANSWER ────────────────────
   * The deterministic reply already says what it understood, but the two
   * branches above can REPLACE that reply: a usable model answer wins
   * (`collaborationUsable`) and a live price card wins after that. On a
   * deployment with keys — production — the model branch is the normal one, so
   * «اگر درست خوانده باشم، منظورت «BTC — وضعیت و تحلیل» است» existed in the
   * code and never appeared in a single answer the user read.
   *
   * A reading that is only shown when the fleet fails is not honesty, it is
   * luck. It now travels in front of whichever answer ships. The product brain
   * is exempt (its answer IS the reading of the question) and so is small talk
   * (there is nothing to read back), while the duplicate check inside
   * `withPartialReading` keeps the deterministic branch byte-identical.
   */
  const isDistressContainment = Boolean(
    u4?.entities?.analysisMode === 'DISTRESS_CONTAINMENT'
    || /در این حالت هیچ توصیهٔ معاملاتی|I will not offer trading advice/i.test(String(finalText || ''))
  );
  finalText = withPartialReading(finalText, partialRead, {
    lang: deterministicLocale,
    skip: (productAnswered && !hasNonProductSubQuestions) || socialTurn.handled || isDistressContainment
  });

  /*
   * ─── UPGRADE 13 — "ASK THE OTHER ONES" IS NOW LITERAL ──────────────────
   * If the reply this route is about to send is a non-answer — a shrug, a
   * "data unavailable", a sub-0.45-confidence guess — the remaining providers
   * are consulted inside one deadline, and the first real answer wins.
   *
   * What this cannot do, in order of how much it matters:
   *   · it never runs for a wallet/portfolio/balance question: those numbers
   *     are TOOL_TRUTH, and a model inventing a balance is the worst possible
   *     output of this app
   *   · it never runs on an execution turn, a card, or a pending intent
   *   · it never grants authority: `answeredBy` is provenance for the honesty
   *     ledger, not a signature path
   *   · if every provider refuses, the deterministic reply STANDS — an
   *     escalation can only improve an answer, never replace one with silence
   */
  let escalation = null;
  let orchestration = null;
  const gap = answerGap({
    message,
    text: finalText,
    intentType: human.intent?.type || intent || 'GENERAL',
    confidence: out.plan.confidence,
    dataStatus: context.portfolio?.dataStatus || null,
    hasCard: Boolean(tokenCard) || ['ACTION_CARD', 'CONNECT_WALLET', 'CHOICE'].includes(human.ui?.type),
    hasPendingIntent: Boolean(pendingIntent),
    socialHandled: Boolean(socialTurn.handled)
  });
  if (gap.escalate) {
    /*
     * ─── UPGRADE 14 — THE GAP IS FILLED BY EVIDENCE FIRST, MODELS SECOND ────
     * The ladder below asks the fleet whether anyone can answer. This step
     * does the thing the ladder was missing: it decides WHICH FACTS the turn
     * needs, reads them with FBT's own tools, then asks the models to reason
     * over those facts and hands their disagreement to a judge.
     *
     * Order of preference, and why:
     *   1. the orchestrator — because it can produce a grounded answer with a
     *      stated confidence, or honestly abstain;
     *   2. the escalation ladder — unchanged, for the turns where the graph
     *      produced nothing usable (no provider, budget spent, abstaining);
     *   3. the deterministic reply — which always stands underneath both.
     * A turn is never worse than it was before this block existed.
     */
    if (orchestratorEnabled()) {
      try {
        /* The graph gets a slice of the TURN, not a budget of its own: the
           escalation ladder below must still have room if the graph abstains
           or runs out of it. So the graph is capped by both the configured
           chat budget and whatever is left of the turn after the ladder's
           floor is reserved. */
        const ladderFloorMs = escalationFloorMs;
        const chatBudgetMs = Number(process.env.AI_ORCH_CHAT_DEADLINE_MS || 8000);
        const elapsedMs = Date.now() - turnStartedAt;
        /* The turn ceiling, not a second constant invented here: with `max`
           spending up to 45 s on the collaboration, a hard-coded 26 s ladder
           budget is arithmetic nobody checked — the function dies at 60 s
           before the answer is written. */
        const roomForLadder = Math.max(2500, turnCeiling - ladderFloorMs - elapsedMs);
        orchestration = await getFbtBrain().answer({
          recallMemory: false, recordMemory: false, // Intent OS already gathers/remembers the full final turn.
          message,
          context,
          entities: u4?.entities || {},
          intentType: human.intent?.type || intent || 'GENERAL',
          owner: ownerFor(req),
          clientData: { wallet: context.wallet || null, portfolio: context.portfolio || null },
          locale: socialTurn.social?.lang || u5.social?.lang || locale || 'fa',
          deadlineMs: Math.max(2500, Math.min(chatBudgetMs, roomForLadder))
        });
      } catch (err) {
        logInternal('orchestrator-error', { error: String(err?.message || err).slice(0, 160) });
        orchestration = null;
      }
      if (orchestration?.answer && String(orchestration.answer).trim().length > 20) {
        finalText = orchestration.answer;
      } else {
        orchestration = orchestration ? { ...orchestration, used: false } : null;
      }
    }
    if (!orchestration?.answer) {
      escalation = await escalateToProviders({
        deadlineMs: Math.max(2000, turnCeiling - (Date.now() - turnStartedAt) - 1500),
        message,
        locale: socialTurn.social?.lang || u5.social?.lang || locale || 'fa',
        context,
        exclude: [...new Set([...(collaboration?.providersUsed || []), ...(llm?.provider ? [llm.provider] : [])])],
        taskType: u5.taskTypes?.includes('market') ? 'market' : 'general'
      }).catch(() => null);
      if (escalation?.ok && String(escalation.answer || '').trim().length > 20) {
        finalText = escalation.answer;
      }
    }
  }

  /*
   * FINAL EVIDENCE GATE. Model agreement, a fluent completion and the internal
   * reasoner's own `internalSynthesis` marker are not independent evidence.
   * Factual, current-data and tool-truth answers may ship only when this turn
   * actually has a verified passage, relevant tool output, citable web source,
   * verified product fact or observed orchestrator result. Otherwise answer
   * with a localized limitation and the one already-budgeted clarification.
   * Staged actions and confirmation cards stay on their existing safety path.
   */
  const finalIntentType = String(human.intent?.type || intent || 'GENERAL').toUpperCase();
  const answerEvidence = assessAnswerEvidence({
    context,
    collaboration,
    orchestration,
    productRead: productAnswered && !hasNonProductSubQuestions ? productRead : null,
    tokenCard,
    entities: u4?.entities || {},
    intentType: finalIntentType,
    freshness: u5.freshness
  });
  const evidenceRequired = answerRequiresEvidence({
    answerPath: u5.answerPath,
    freshness: u5.freshness,
    intentType: finalIntentType,
    conversationKind: u5.conversationKind,
    /* «چخبر؟» is a live brief, not a pleasantry; its data sources are assessed
       above like any other current-data response. */
    socialHandled: Boolean(socialTurn.handled && u5.conversationKind !== 'WHATS_UP'),
    pendingIntent: Boolean(pendingIntent),
    actionPlan: Boolean(human.actionPlan),
    uiType: human.ui?.type,
    productVerified: Boolean(productAnswered && !hasNonProductSubQuestions),
    conceptual: isConceptualQuestion(message, { intentType: finalIntentType })
  });
  const liveProviderAnswered = Boolean(
    (collaboration?.providersUsed?.length && String(collaboration?.answer || '').trim())
    || (escalation?.ok && String(escalation?.answer || '').trim())
    || orchestration?.seats?.some((seat) => seat?.ok === true)
  );
  /*
   * A PLAN IS NOT A MARKET CLAIM.
   *
   * The evidence gate exists for sentences that assert something about the
   * world — a price, a headline, a balance — and it must fire there. It was
   * also firing on a strategy card whose text is the goal read back
   * («هدف را گرفتم: ۱٬۰۰۰ دلار، ۳۰٪ در ۳۰ روز»), so the user got the card and a
   * generic «منبع زنده ندارم» paragraph ON TOP of it: the number they typed
   * disappeared from the reply that acknowledged it. A goal the user stated is
   * evidence about the user, not a claim about the market.
   */
  const planCardAnswered = ['STRATEGY_PLAN_CARD', 'GOAL_PLAN_CARD'].includes(String(human.ui?.type || ''))
    && Boolean(human.strategyRequest || human.goalRequest || human.goalDetected === true);
  const evidenceFallbackApplied = Boolean(evidenceRequired && !answerEvidence.available && !planCardAnswered);
  if (evidenceFallbackApplied) {
    finalText = buildEvidenceLimitationReply({
      locale: deterministicLocale,
      intentType: finalIntentType,
      freshness: u5.freshness,
      minimalQuestion: partialRead?.question ? null : (u4?.minimalQuestion || null),
      clarificationOnly: Boolean(partialRead?.question),
      providerAnswered: liveProviderAnswered
    });
    /* The no-evidence path must retain the same honest read-back and single
       clarifier as every other branch; it may not replace it with a guess. */
    finalText = withPartialReading(finalText, partialRead, {
      lang: deterministicLocale,
      skip: (productAnswered && !hasNonProductSubQuestions) || socialTurn.handled || isDistressContainment
    });
  }

  const reply = {
    text: stripInternalLeaks(finalText),
    message: stripInternalLeaks(finalText),
    /* Upgrade 13 — how the turn was understood. The UI may show the language
       badge and the brief; nothing here changes what the buttons do. */
    social: socialTurn.social || u5.social || null,
    brief: socialTurn.brief || null,
    /* The governing behavior contract (execution-first spec v2.0) travels with
       the reply so the frontend renders state instead of guessing it (§49). */
    contract: {
      version: INTENT_OS_PROMPT_VERSION,
      executionChain: EXECUTION_CHAIN
    },
    intent: {
      ...human.intent,
      ...u4,
      /* The OS classifier (u4) outranks the V1 lexicon when it is specific:
         V1 called «1000 دلار … سود ۳۰ درصد» GENERAL and its label overwrote
         the correct STRATEGY_PLAN here — the client then rendered the generic
         fallback instead of the engine card. */
      type: (u4?.type && u4.type !== 'GENERAL') ? u4.type : (human.intent?.type || u4?.type || 'GENERAL')
    },
    confidence: out.plan.confidence,
    confidenceMetrics,
    multiAi: {
      activeProviders: getActiveProviderIds(),
      confidenceScore: confidenceMetrics.confidenceScore,
      riskScore: confidenceMetrics.riskScore,
      dataFreshness: confidenceMetrics.dataFreshness
    },
    evidence: {
      schema: answerEvidence.schema,
      required: evidenceRequired,
      available: answerEvidence.available,
      sources: answerEvidence.sources,
      reason: answerEvidence.reason,
      fallbackApplied: evidenceFallbackApplied,
      liveProviderAnswered
    },
    /* AI Upgrade 5 intelligence metadata — the UI renders only what is useful
       to the user (sources, uncertainty, feedback); the rest stays internal. */
    intelligence: {
      schema: 'fbt.intelligence-meta.v1',
      level: u5.level,
      conversationKind: u5.conversationKind,
      complexity: u5.complexity,
      freshness: u5.freshness,
      /*
       * WHAT THE TURN UNDERSTOOD, AND WHAT IT ASKED BACK (Increment 23).
       *
       * Published at the envelope ROOT because that is the contract every
       * early-return path already honours (`chatIntelligenceEnvelope`, used by
       * the rich-objective, conditional and Smart Money replies) and the one
       * the docs promise. This path used to publish the same read only one
       * level down, inside `mode.partial` — so `intelligence.partial` existed
       * on a clarification answered early and silently vanished on an ordinary
       * turn, which made "the assistant asked one question and said what it
       * assumed" unverifiable exactly where it was most likely to happen.
       * Both copies are kept on purpose: `mode` is the deep contract, while
       * `partial`/`deepThink` are the flat answer to "did you understand me,
       * or did you guess, and how many questions did you spend asking?".
       */
      partial: u5.partial || null,
      deepThink: u5.deepThink || null,
      emotion: u5.emotion.state,
      fomo: u5.fomo.detected,
      providersUsed: collaboration?.providersUsed || [],
      modelsConsulted: collaboration?.modelsConsulted || [],
      sources: collaboration?.sources || [],
      uncertainty: collaboration?.uncertainty || null,
      disagreement: collaboration?.disagreement || false,
      consensus: collaboration?.consensus || null,
      quality: collaboration?.quality?.answerQualityScore ?? null,
      degraded: collaboration?.degraded ?? false,
      webUsed: collaboration?.evidence?.webUsed || false,
      latencyMs: collaboration?.latencyMs || 0,
      /* The depth that actually happened: how many models were consulted and
         whether the adversarial review ran and repaired the draft. The UI can
         print this without re-deriving anything. */
      depth: collaboration ? {
        level: collaboration.level ?? null,
        models: (collaboration.modelsConsulted || []).length,
        reviewed: collaboration.critique?.used === true,
        reviewReason: collaboration.critique?.reason || null,
        reviewIssues: Array.isArray(collaboration.critique?.issues) ? collaboration.critique.issues.slice(0, 4) : [],
        /* Multi-part questions (smartest mode): how many parts the message
           explicitly asked for and how many the final answer left untouched.
           `null` = one question; nothing was split. */
        parts: Array.isArray(collaboration.subQuestions?.parts) ? collaboration.subQuestions.parts.length : null,
        unanswered: Array.isArray(collaboration.subQuestions?.uncovered) ? collaboration.subQuestions.uncovered.length : null,
        complete: collaboration.subQuestions ? collaboration.subQuestions.complete === true : null,
        /* Numbers in the final answer that the evidence cannot source. The
           review fixes or withdraws them before the user reads the answer, so
           a non-zero value here is post-review telemetry, not a warning. */
        unsourcedNumbers: Array.isArray(collaboration.numericAudit?.unsourced) ? collaboration.numericAudit.unsourced.length : null,
        /* Pre-synthesis claim ledger (smartest mode): how many of the analysts'
           factual claims tool/web evidence actually supports, how many only
           models agree on, and how many subjects two analysts contradict. */
        verifiedClaims: collaboration.synthesisLedger?.verifiedCount ?? null,
        consensusOnlyClaims: collaboration.synthesisLedger?.consensusOnlyCount ?? null,
        conflictingFigures: collaboration.synthesisLedger?.conflictCount ?? null,
        /* The dissenting seat: which role was told to argue against the obvious
           reading, and whether it produced an analysis. null outside `max`. */
        redTeamRole: collaboration.counterCase?.role ?? null,
        redTeamAnswered: collaboration.counterCase ? collaboration.counterCase.answered === true : null
      } : null,
      /* Which brain was asked for, what it actually did, and whether the mode
         raised this turn's depth. The UI prints the mode; the plan fields let
         it explain WHY a turn was deep without re-deriving anything. */
      mode: {
        schema: 'fbt.ai-intelligence.v1',
        id: resolvedIntelligence.mode,
        /*
         * WHO CHOSE THIS TIER, AND WHY.
         *
         * `source` was already 'request' | 'env' | 'default'; 'auto' is new and
         * means the question itself was read as not needing the smartest tier.
         * A tier chosen silently is indistinguishable from a tier nobody chose,
         * so the proposal is published either way — including when it was
         * refused, with the reason it was refused. That is what makes "the
         * answer was shorter this time" answerable instead of mysterious.
         */
        source: resolvedIntelligence.source,
        requested: resolvedIntelligence.requested ?? null,
        rejected: resolvedIntelligence.rejected ?? null,
        autoTier: resolvedIntelligence.auto ? {
          proposed: resolvedIntelligence.auto.proposed,
          reason: resolvedIntelligence.auto.reason,
          applied: resolvedIntelligence.auto.applied === true,
          ignored: resolvedIntelligence.auto.ignored || null
        } : null,
        /* The reasoning persona of this turn: in the smartest mode the
           specialists are held to an economist's lenses (mechanism, base rate,
           transmission, incentives, opportunity cost, time horizon,
           falsifiability). null when no lens was selected. */
        persona: collaboration?.persona?.id || null,
        lenses: Array.isArray(collaboration?.persona?.lenses) ? collaboration.persona.lenses : [],
        /* The social read of the user's message: register, tone, the need
           behind the literal question, and how much was left unsaid. */
        /* The decision verdict of the turn (smartest mode): whether the user
           asked for a decision, how much evidence the turn held, what that
           permits, and whether the final answer obeyed. */
        decision: collaboration?.decision?.applicable ? {
          verdict: collaboration.decision.verdict,
          evidenceLevel: collaboration.decision.evidence?.level ?? null,
          evidenceScore: collaboration.decision.evidence?.score ?? null,
          evidenceReasons: Array.isArray(collaboration.decision.evidence?.reasons) ? collaboration.decision.evidence.reasons : [],
          missing: Array.isArray(collaboration.decision.evidence?.missing) ? collaboration.decision.evidence.missing : [],
          recommendationDetected: collaboration.decision.recommendationDetected === true,
          compliant: collaboration.decision.compliant === true
        } : null,
        /* Strategy turns: the computed frame the plan stood on and the rubric
           result for the answer. null when the turn was not a strategy turn. */
        strategy: collaboration?.strategy ? {
          capitalUsd: collaboration.strategy.frame?.capitalUsd ?? null,
          concentration: collaboration.strategy.frame?.concentration ?? null,
          feeRoundTripPct: collaboration.strategy.frame?.feeRoundTripPct ?? null,
          gaps: Array.isArray(collaboration.strategy.frame?.gaps) ? collaboration.strategy.frame.gaps : [],
          /* The goal turned into an obligation: required monthly/annual return
             and the fee-adjusted gross target. null when the user stated none. */
          goal: collaboration.strategy.frame?.goal ? {
            targetPct: collaboration.strategy.frame.goal.targetPct,
            months: collaboration.strategy.frame.goal.months,
            requiredMonthlyPct: collaboration.strategy.frame.goal.requiredMonthlyPct,
            requiredAnnualPct: collaboration.strategy.frame.goal.requiredAnnualPct,
            grossTargetPct: collaboration.strategy.frame.goal.grossTargetPct
          } : null,
          rubricScore: collaboration.strategy.rubric?.score ?? null,
          rubricMissing: Array.isArray(collaboration.strategy.rubric?.missing) ? collaboration.strategy.rubric.missing : [],
          /* Arithmetic of the FINAL text: allocations, stop side, leverage,
             position size and risk budget agree with each other. */
          arithmeticClean: collaboration.strategy.arithmetic ? collaboration.strategy.arithmetic.clean === true : null,
          arithmeticViolations: Array.isArray(collaboration.strategy.arithmetic?.violations)
            ? collaboration.strategy.arithmetic.violations.map((v) => v.id).slice(0, 6)
            : []
        } : null,
        social: collaboration?.socialRead ? {
          register: collaboration.socialRead.register,
          tone: collaboration.socialRead.tone,
          need: collaboration.socialRead.need,
          ambiguity: collaboration.socialRead.ambiguity,
          challenged: collaboration.socialRead.challenged === true,
          /* Safety state: the turn describes serious loss or distress, so no
             trading advice was given and no promise was made. */
          distress: collaboration.socialRead.distress === true,
          pragmatics: collaboration.socialRead.pragmatics || null,
          relationship: collaboration.socialRead.relationship || null,
          signals: Array.isArray(collaboration.socialRead.signals) ? collaboration.socialRead.signals.slice(0, 8) : []
        } : null,
        /* How the user is talking and how far the answer followed: register,
           energy, profanity level and its policy (match at level / do not
           mirror / never a slur), and whether the final text kept to it. */
        discourse: collaboration?.discourse ? {
          style: collaboration.discourse.style,
          energy: collaboration.discourse.energy,
          warmth: collaboration.discourse.warmth,
          profanity: collaboration.discourse.profanity || null,
          emoji: collaboration.discourse.emoji === true,
          signals: Array.isArray(collaboration.discourse.signals) ? collaboration.discourse.signals : [],
          violations: Array.isArray(collaboration.discourse.violations) ? collaboration.discourse.violations : [],
          compliant: collaboration.discourse.compliant === true
        } : null,
        /* What FBT itself is: the intent of the product question, how far the
           verified knowledge could answer it (verified / partial / absent — and
           «absent» is a real answer for the founders), which pages the answer
           stands on, and whether the final text invented anything. */
        product: collaboration?.product ? {
          intent: collaboration.product.intent,
          confidence: collaboration.product.confidence,
          gaps: Array.isArray(collaboration.product.gaps) ? collaboration.product.gaps : [],
          pageCount: Number.isFinite(collaboration.product.pageCount) ? collaboration.product.pageCount : null,
          pages: Array.isArray(collaboration.product.pages) ? collaboration.product.pages.slice(0, 8) : [],
          sources: Array.isArray(collaboration.product.sources) ? collaboration.product.sources.slice(0, 8) : [],
          violations: Array.isArray(collaboration.product.violations) ? collaboration.product.violations : [],
          compliant: collaboration.product.compliant === true
        } : null,
        /* The user's money and mood read together: direction and magnitude of
           their own portfolio, the basis of that figure (unrealized / today's
           move / none), concentration, and whether the answer respected it. */
        situation: collaboration?.situation ? {
          state: collaboration.situation.state,
          direction: collaboration.situation.direction,
          basis: collaboration.situation.basis,
          pct: collaboration.situation.pct,
          magnitudePct: collaboration.situation.magnitudePct,
          hasRead: collaboration.situation.hasRead === true,
          concentration: collaboration.situation.concentration || null,
          cashPct: collaboration.situation.cashPct ?? null,
          numbers: Array.isArray(collaboration.situation.numbers) ? collaboration.situation.numbers.slice(0, 6) : [],
          violations: Array.isArray(collaboration.situation.violations) ? collaboration.situation.violations : [],
          compliant: collaboration.situation.compliant === true
        } : null,
        /* The emotional state the answer was written for: the primary emotion,
           how strongly, whether it is self- or other-directed, what the answer
           owed it, and whether the final text respected that. */
        emotion: collaboration?.emotion ? {
          primary: collaboration.emotion.primary,
          mixed: Array.isArray(collaboration.emotion.mixed) ? collaboration.emotion.mixed : [],
          intensity: collaboration.emotion.intensity,
          acute: collaboration.emotion.acute === true,
          selfDirected: collaboration.emotion.selfDirected === true,
          cause: collaboration.emotion.cause || null,
          valence: collaboration.emotion.valence,
          arousal: collaboration.emotion.arousal,
          needs: Array.isArray(collaboration.emotion.needs) ? collaboration.emotion.needs : [],
          trajectory: collaboration.emotion.trajectory || 'unknown',
          violations: Array.isArray(collaboration.emotion.violations) ? collaboration.emotion.violations : [],
          compliant: collaboration.emotion.compliant === true
        } : null,
        /* What the turn understood the request to be: the deliverable, the
           constraints the user actually gave, the slots they left empty, and
           whether the answer kept those promises. null outside max/level 3+. */
        request: collaboration?.request ? {
          deliverable: collaboration.request.deliverable,
          constraints: collaboration.request.constraints || null,
          missing: Array.isArray(collaboration.request.missing) ? collaboration.request.missing : [],
          expertise: collaboration.request.expertise || null,
          lengthTarget: collaboration.request.lengthTarget ?? null,
          violations: Array.isArray(collaboration.request.violations) ? collaboration.request.violations : [],
          compliant: collaboration.request.compliant === true
        } : null,
        /* The market frame: what this turn's data measured (breadth, regime,
           relative strength, supported horizon), what it could not, and whether
           the answer respected that line. null outside market analysis turns. */
        market: collaboration?.market ? {
          dataStatus: collaboration.market.dataStatus,
          stale: collaboration.market.stale === true,
          instruments: collaboration.market.instruments ?? null,
          breadth: collaboration.market.breadth || null,
          dispersionPct: collaboration.market.dispersionPct ?? null,
          regime: collaboration.market.regime || null,
          relative: Array.isArray(collaboration.market.relative) ? collaboration.market.relative.slice(0, 6) : [],
          leadership: Array.isArray(collaboration.market.leadership) ? collaboration.market.leadership.slice(0, 3) : [],
          horizon: collaboration.market.horizon || null,
          notSupported: Array.isArray(collaboration.market.notSupported) ? collaboration.market.notSupported.slice(0, 8) : [],
          gaps: Array.isArray(collaboration.market.gaps) ? collaboration.market.gaps : [],
          violations: Array.isArray(collaboration.market.violations) ? collaboration.market.violations : [],
          compliant: collaboration.market.compliant === true
        } : null,
        /* The research posture: which pedagogy lenses the specialists were held
           to, and whether the final text carries a falsifier. */
        professor: collaboration?.professor ? {
          lenses: Array.isArray(collaboration.professor.lenses) ? collaboration.professor.lenses : [],
          falsifierApplicable: collaboration.professor.falsifier?.applicable === true,
          falsifierPresent: collaboration.professor.falsifier?.present === true,
          falsifierCompliant: collaboration.professor.falsifier?.compliant !== false
        } : null,
        /* Continuous improvement: which open questions this turn was given,
           which it opened, which it closed, and how many remain. */
        research: collaboration?.research ? {
          briefed: Array.isArray(collaboration.research.briefed) ? collaboration.research.briefed : [],
          opened: Array.isArray(collaboration.research.opened) ? collaboration.research.opened : [],
          closed: Array.isArray(collaboration.research.closed) ? collaboration.research.closed : [],
          repeated: Array.isArray(collaboration.research.repeated) ? collaboration.research.repeated : [],
          openTotal: collaboration.research.openTotal ?? null
        } : null,
        /* What the turn was DOING and whether the answer matched the ask:
           correction vs follow-up vs question, and the shape (why / how much /
           which) the answer had to satisfy. null when the turn was not gated. */
        dialogue: collaboration?.dialogue ? {
          act: collaboration.dialogue.act,
          askShape: collaboration.dialogue.askShape,
          referent: collaboration.dialogue.referent,
          issues: Array.isArray(collaboration.dialogue.issues) ? collaboration.dialogue.issues : [],
          compliant: collaboration.dialogue.compliant === true
        } : null,
        source: resolvedIntelligence.source,
        requested: resolvedIntelligence.requested,
        rejected: resolvedIntelligence.rejected,
        reasoning: Boolean(intelligenceProfile.reasoning),
        plan: u5.intelligence || null,
        /* Increment 23 — deep thinking is on by default, and an incomplete
           message is never answered on the one-line path. `partial` is what the
           turn understood the message to mean when the words did not say it. */
        deepThink: u5.deepThink || null,
        partial: u5.partial || null,
        authority: { canExecute: false, canSign: false, canMoveFunds: false }
      },
      /* Upgrade 13: the escalation trail. `gapReasons` says WHY the fleet was
         consulted and `providersTried` says who was asked and what each of them
         did — including the refusals, because "the model declined" is a fact
         the operator is entitled to see and the user is not. */
      escalation: escalation ? {
        schema: ESCALATION_SCHEMA,
        used: escalation.providerCalls || 0,
        answeredBy: escalation.answeredBy || null,
        reason: escalation.reason || null,
        providersTried: (escalation.tried || []).map((t) => ({ provider: t.provider, status: t.status })),
        gapReasons: gap.reasons || [],
        executionAuthorized: false
      } : (gap.reasons?.length ? { used: 0, gapReasons: gap.reasons, executionAuthorized: false } : null),
      /* Upgrade 14 — what the reasoning graph did on this turn: which facts it
         read, how many models were consulted, what the judge decided and how
         confident it was. Present only when the graph actually ran, so nothing
         changes for existing turns. */
      orchestrator: orchestration ? {
        schema: ORCHESTRATOR_SCHEMA,
        used: Boolean(orchestration.answer),
        decision: orchestration.decision || null,
        confidence: orchestration.confidence ?? null,
        band: orchestration.band || null,
        answerSource: orchestration.answerSource || null,
        evidence: (orchestration.evidence || []).map((e) => ({ facet: e.facetId, tool: e.tool, status: e.status })),
        seats: (orchestration.seats || []).filter((s) => s.ok).map((s) => s.provider),
        seatErrors: orchestration.seatErrors || [],
        dissent: (orchestration.dissent || []).length,
        limits: (orchestration.limits || []).map((l) => l.code),
        latencyMs: orchestration.latencyMs || 0,
        executionAuthorized: false
      } : null,
      /*
       * The neuromorphic layer (§8 — LEVER #5).
       *
       * This block used to publish SWARM METADATA ONLY: the generation
       * counter, the node count and the fact that it costs no server GPU.
       * It never fed the answer, so the cortex was a spectator.
       *
       * It now carries the CORTEX BRIDGE STATUS: whether the cortex is
       * available, whether its readout was TRAINED, and the measured
       * discrimination between a rising and a falling market state. The
       * untrained readout measured 0.07 — the cortex could not tell an
       * uptrend from a downtrend, and wiring THAT to an answer would have
       * made the assistant confidently wrong. The trained readout measures
       * 0.96.
       */
      neuromorphic: await (async () => {
        try {
          const st = await optionalRead(getNeuromorphicSwarm().getStatus({ owner: ownerFor(req) }), 500);
          if (!st) return null;
          return {
            globalGeneration: st.globalGeneration,
            activeNodes24h: st.activeNodes24h,
            zeroServerGpu: true,
            executionAuthorized: false,
            cortex: cortexBridgeStatus()
          };
        } catch {
          return null;
        }
      })()
    },
    ui: human.ui,
    card: human.card || tokenCard,
    actions: human.actions,
    suggestions: human.suggestions,
    rebalance: human.rebalance || null,
    pendingIntent: pendingIntent || null,
    intentId,
    actionPlan: human.actionPlan || null,
    actionPlanId: human.actionPlan?.intentId || null,
    choices: human.choices || [],
    choiceKind: human.choiceKind || null,
    goalDetected,
    executed: false,
    broadcasts: false,
    requiresUserSignature: human.ui?.type === 'ACTION_CARD'
  };

  recordIntentOutcome({
    intentId,
    intentType: human.intent?.type || 'GENERAL',
    providerUsed: llm?.model ? 'gateway-llm' : 'internal',
    modelsConsulted: llm?.model ? [llm.model] : ['internal'],
    confidenceScore: confidenceMetrics.confidenceScore,
    executionSuccess: null,
    durationMs: nowMs() - ctx.now,
    locale: locale || 'fa'
  }).catch(() => {});

  /* Acknowledged conversation memory: do not return success before the durable
     write completes. Anonymous IP-scoped callers never share private history. */
  const brainMemoryWrite = !ownerFor(req).startsWith('ip:') ? await getSmartMemory().rememberConversation({
    owner: ownerFor(req),
    userMessage: message,
    assistantReply: reply.text,
    intentType: reply.intent?.type || 'GENERAL',
    assets: u4?.entities?.tokens || (u4?.entities?.token ? [u4.entities.token] : []),
    lang: locale || 'fa'
  }).catch(() => ({ ok: false, error: 'MEMORY_WRITE_FAILED' })) : { ok: false, error: 'PRIVATE_IDENTITY_REQUIRED' };
  reply.memoryWrite = { ok: brainMemoryWrite.ok === true, error: brainMemoryWrite.error || null, persistence: brainPersistenceStatus() };

  /* AI Upgrade 5 — Customer Question Intelligence (§28): anonymized,
     fire-and-forget. The secret guard inside recordQuestion rejects anything
     sensitive; only cluster counters and a short redacted sample persist. */
  recordQuestion({
    message,
    intentType: human.intent?.type || 'GENERAL',
    conversationKind: u5.conversationKind,
    freshness: u5.freshness,
    level: u5.level,
    resolved: !(u4.missingInformation?.length > 0) && !u4.isCorrection,
    clarificationAsked: Boolean(u4.missingInformation?.length > 0),
    confidenceScore: confidenceMetrics.confidenceScore,
    correctionDetected: Boolean(u4.isCorrection),
    webUsed: Boolean(collaboration?.evidence?.webUsed),
    multiAiUsed: (collaboration?.modelsConsulted?.length || 0) > 1,
    toolUsed: Boolean(collaboration?.evidence?.toolDataUsed || out.plan?.actions?.length),
    locale: locale || 'fa'
  }).catch(() => {});

  const safeSummary = safe(message, 240);
  const recent = (context.conversationSummary || '').slice(-600);
  const concatenated = `${recent}\n${safeSummary}`.slice(-900);
  const nextMemory = await optionalRead(appendMemory(ownerFor(req), {
    conversationId: req.body?.conversationId || null,
    summary: safeMemoryText(concatenated, 600) || safeSummary,
    recentIntents: [out.plan.intent, safeSummary],
    preferences: [],
    activeTasks: (out.plan.actions || []).map((a) => `${a.type}:${a.asset || ''}`),
    goals: goalDetected ? ['financial-goal'] : [],
    lastAssets: u4?.entities?.tokens || (u4?.entities?.token ? [u4.entities.token] : [])
   }), 1200, {});
  rememberDurableTurn(req, { message, goalDetected, intentType: human.intent?.type || intent });

  return res.json({
    ok: true,
    schema: 'fbt.ai-chat.v1',
    reply,
    context: {
      ...context,
      lastAssets: nextMemory.lastAssets || context.lastAssets,
      conversationSummary: nextMemory.summary || context.conversationSummary,
      /* What long-term memory did for THIS turn — honest either way, so the
         client can show «حافظهٔ بلندمدت» instead of guessing. */
      longTermMemory: {
        used: Array.isArray(context.longTermMemory?.items) ? context.longTermMemory.items.length : 0,
        ok: context.longTermMemory?.ok === true,
        reason: context.longTermMemory?.reason || null,
        provider: context.longTermMemory?.provider || bridgeStatus().provider
      }
    },
    at: nowMs()
  });
});

router.post('/execute', async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const context = await buildAIContext(req, body);
  const locale = safe(body.locale, 5) || 'fa';
  const rawActions = Array.isArray(body.actions) && body.actions.length
    ? body.actions
    : (body.action ? [body.action] : (body.plan?.actions || []));
  const message = String(body.message || '');
  const userIntent = classifyUserIntent(message, null);
  const kind = String(body.intentType || userIntent.type || rawActions[0]?.type || 'SWAP').toUpperCase();

  if (!context.wallet?.connected) {
    const pending = createPendingIntent({
      originalMessage: message || kind,
      intentType: kind,
      status: 'WAITING_FOR_WALLET',
      locale
    });
    if (pending.ok) await writePending(ownerFor(req), pending.intent);
    const human = humanizeError('WALLET_REQUIRED', { locale });
    logInternal('execute', { status: 'WALLET_REQUIRED', intent: kind });
    return res.status(412).json({
      ok: false,
      schema: 'fbt.ai-execute.v1',
      status: 'WALLET_REQUIRED',
      success: false,
      message: human.message,
      ui: { type: 'CONNECT_WALLET' },
      pendingIntent: pending.ok ? pending.intent : null,
      execution: { success: false, status: 'WALLET_REQUIRED' }
    });
  }

  let actions = rawActions;
  let resolvedPlan = null;
  let rebalance = body.rebalance || null;
  if (kind === 'REBALANCE' || kind === 'REBALANCE_PORTFOLIO') {
    rebalance = planRebalance({
      holdings: context.portfolio?.holdings || [],
      balances: context.balances || [],
      target: body.target || null
    });
    if (!rebalance.ok) {
      const human = humanizeError(rebalance.code || 'EMPTY_PORTFOLIO', { locale });
      return res.status(409).json({
        ok: false,
        schema: 'fbt.ai-execute.v1',
        status: 'FAILED',
        success: false,
        message: human.message,
        ui: { type: 'TEXT' },
        execution: { success: false, status: 'FAILED', error: { code: rebalance.code || 'EMPTY_PORTFOLIO' } }
      });
    }
    actions = rebalance.trades;
  }

  /* ------------------------------------------------------------------
     No legs on the request is NOT "your request is incomplete". The wallet,
     the balances and the conversation usually already answer it. Resolve
     first (spec §1/§8); only a genuinely unanswerable question is asked, and
     it is asked with options, never as a dead end.
     ------------------------------------------------------------------ */
  if (!actions.length) {
    const carried = body.actionPlan && typeof body.actionPlan === 'object' ? body.actionPlan : null;
    const stored = await readPending(ownerFor(req));
    /* A stored plan may only be reused for the SAME intent. Matching by
       nothing at all made a fresh "نصف USDC" request silently execute the
       previous "100 USDC" plan. */
    const sameIntent = Boolean(stored)
      && stored.actionPlan?.ready === true
      && (
        (body.intentId && stored.id && String(body.intentId) === String(stored.id))
        || (!message && stored.originalMessage)
        || (message && stored.originalMessage === message)
      );
    const reuse = carried?.ready === true ? carried : (sameIntent ? stored.actionPlan : null);
    if (reuse && Array.isArray(reuse.actions) && reuse.actions.length) {
      actions = reuse.actions;
      resolvedPlan = reuse;
    } else {
      const resolved = buildActionPlan({
        intentId: body.intentId || stored?.id || null,
        type: kind,
        message: message || stored?.originalMessage || '',
        context,
        hints: body.hints && typeof body.hints === 'object' ? body.hints : {}
      });
      if (isExecutionReady(resolved)) {
        actions = resolved.actions;
        resolvedPlan = resolved;
      } else {
        const ask = narrateMissingInformation(resolved, { locale });
        logInternal('execute', { status: resolved.status, intent: kind });
        return res.status(200).json({
          ok: true,
          schema: 'fbt.ai-execute.v1',
          status: resolved.status,
          success: false,
          message: ask.message,
          ui: ask.ui,
          choices: ask.choices,
          choiceKind: ask.choiceKind || null,
          actionPlan: resolved,
          requiresConfirmation: false,
          execution: { success: false, status: resolved.status }
        });
      }
    }
  }

  /* Constitution (immutable ceilings) runs BEFORE every other gate: no
     aiControl payload, chat wording or model output can lift it. */
  const constitution = checkConstitution({ actions, balances: context.balances || null, enforceChain: false });
  if (!constitution.ok) {
    logInternal('execute', { status: 'CONSTITUTION_BLOCKED', article: constitution.violations[0]?.article, intent: kind });
    return res.status(409).json({
      ok: false,
      schema: 'fbt.ai-execute.v1',
      status: 'FAILED',
      success: false,
      message: explainConstitution(constitution, locale),
      ui: { type: 'TEXT' },
      constitution,
      execution: { success: false, status: 'FAILED', error: { code: 'CONSTITUTION_VIOLATION', article: constitution.violations[0]?.article || null } }
    });
  }

  const validator = validateAction(actions[0], context);
  if (!validator.ok && validator.reason !== 'WALLET_REQUIRED') {
    const human = humanizeError(validator.reason, { locale });
    logInternal('execute', { status: validator.reason, intent: kind });
    return res.status(400).json({
      ok: false,
      schema: 'fbt.ai-execute.v1',
      status: 'FAILED',
      success: false,
      message: human.message,
      ui: { type: human.ui === 'CONNECT_WALLET' ? 'CONNECT_WALLET' : 'TEXT' },
      execution: { success: false, status: 'FAILED', error: { code: validator.reason, message: validator.detail } }
    });
  }

  const synthesizedPlan = {
    id: `os_${nowMs().toString(36)}`,
    intent: kind,
    surface: 'ask',
    actions: actions.map((a) => ({
      type: a.type || validator.type,
      asset: a.asset || a.to || validator.asset,
      from: a.from || null,
      to: a.to || null,
      amount: a.amount != null ? String(a.amount) : (validator.amount != null ? String(validator.amount) : null),
      amountUnit: a.amountUnit || validator.amountUnit || null,
      /* Never the TOKEN amount standing in for dollars: an unpriced amount is
         reported as having no USD value, not as a USD value of its own size. */
      amountUsd: a.amountUsd ?? validator.amountUsd ?? null,
      chainId: a.chainId ?? validator.chainId,
      venue: a.venue || null,
      protocol: a.protocol || null,
      market: a.market || null,
      parameters: a.parameters || validator.parameters
    })),
    capitalUsd: validator.amountUsd ?? null
  };
  const verdict = validateExecution(synthesizedPlan, {
    aiControl: sanitizeAiControl(body.aiControl || AI_CONTROL_DEFAULTS),
    dailyVolumeUsd: Number(body.dailyVolumeUsd) || 0,
    wallet: context.wallet,
    automations: context.activeAutomations
  });
  const stages = executionStageLedger(synthesizedPlan, verdict, {
    wallet: context.wallet,
    simulation: null,
    quote: null
  });

  if (!verdict.ok && verdict.reason && verdict.reason !== 'WALLET_REQUIRED' && verdict.reason !== 'APPROVAL_REQUIRED') {
    const human = humanizeError(verdict.reason, { locale });
    logInternal('execute', { status: 'BLOCKED', reason: verdict.reason, intent: kind });
    return res.status(409).json({
      ok: false,
      schema: 'fbt.ai-execute.v1',
      status: 'FAILED',
      success: false,
      message: human.message,
      ui: { type: 'TEXT' },
      execution: { success: false, status: 'FAILED', error: { code: verdict.reason, message: verdict.reasonDetail } }
    });
  }

  /* The server NEVER signs and NEVER reports CONFIRMED. It returns an
     execution plan the wallet-side runtime must walk. No receipt → no success. */
  const execPlan = createExecutionPlan({
    intentId: synthesizedPlan.id,
    actions: synthesizedPlan.actions
  });
  const unsigned = toExecutionResult(execPlan);
  logInternal('execute', { status: 'PLAN_READY', intent: kind, action: synthesizedPlan.actions[0] });

  const existing = await readPending(ownerFor(req));
  if (existing && existing.status !== 'COMPLETED') {
    const moved = transitionPendingIntent(existing, existing.status === 'WAITING_FOR_WALLET' ? 'READY' : 'EXECUTING');
    if (moved.ok) await writePending(ownerFor(req), moved.intent);
  }

  return res.json({
    ok: true,
    schema: 'fbt.ai-execute.v1',
    status: 'PLAN_READY',
    success: false,
    message: locale && String(locale).toLowerCase().startsWith('en')
      ? 'The plan is ready. Sign each transaction in your wallet — I will only call it done after the chain confirms.'
      : 'برنامه آماده است. هر معامله را در کیف پول امضا کنید — فقط بعد از تأیید زنجیره آن را انجام‌شده اعلام می‌کنم.',
    ui: { type: 'ACTION_CARD' },
    action: validator,
    actions: synthesizedPlan.actions,
    actionPlan: resolvedPlan,
    rebalance,
    plan: execPlan,
    execution: { ...unsigned, success: false, status: 'PENDING' },
    requiresConfirmation: true,
    requiresUserSignature: true,
    /* Content-bound approval over the exact legs above. The client verifies
       it right before the wallet is asked to sign; a changed leg dies there. */
    /* Bound to the SAME legs the client will walk: it executes
       actionPlan.actions when present, otherwise `actions`. */
    approval: issueApproval({
      owner: ownerFor(req),
      actions: resolvedPlan?.actions?.length ? resolvedPlan.actions : synthesizedPlan.actions,
      intentId: synthesizedPlan.id
    }),
    constitution: { ok: true, version: constitution.version, checked: constitution.checked },
    stages: stages.stages,
    at: nowMs()
  });
});

/**
 * Continue an intent the user already approved.
 *
 * The "OK" bug (spec §26): tapping Confirm used to send the literal text "OK"
 * back through the parser, which of course found no asset and answered
 * "جزئیات این درخواست برای اجرا کامل نیست". Confirm now addresses the stored
 * intent by id and re-validates its plan against fresh context — it never
 * re-parses the confirmation word.
 */
router.post('/confirm', async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const owner = ownerFor(req);
  const locale = safe(body.locale, 5) || 'fa';
  const stored = await readPending(owner);
  const intentId = safe(body.intentId, 64) || null;
  if (!stored || (intentId && stored.id && String(stored.id) !== intentId)) {
    return res.status(404).json({
      ok: false,
      schema: 'fbt.ai-confirm.v1',
      status: 'INTENT_NOT_FOUND',
      success: false,
      message: locale.startsWith('en')
        ? 'That request has expired. Tell me the goal again and I will rebuild it.'
        : 'این درخواست منقضی شده است. دوباره بگویید تا برنامه را بسازم.'
    });
  }
  if (stored.status === 'COMPLETED') {
    return res.status(409).json({ ok: false, schema: 'fbt.ai-confirm.v1', status: 'ALREADY_COMPLETED', success: false });
  }

  const context = await buildAIContext(req, body);
  const kind = String(stored.intentType || body.intentType || 'SWAP').toUpperCase();
  /* Re-resolve against fresh context: balances move between the card and the
     tap. The stored plan supplies the choices the user already made. */
  const hints = {
    ...(stored.actionPlan?.ready ? {
      sourceAsset: stored.actionPlan.source?.token || null,
      targetAsset: stored.actionPlan.destination?.token || null,
      sourceChainId: stored.actionPlan.source?.chainId ?? null,
      amount: stored.actionPlan.source?.amount ?? null,
      amountUnit: stored.actionPlan.source?.amountUnit || stored.actionPlan.source?.token || null
    } : {}),
    ...(body.hints && typeof body.hints === 'object' ? body.hints : {})
  };
  const plan = buildActionPlan({
    intentId: stored.id || intentId,
    type: kind,
    message: stored.originalMessage || '',
    context,
    hints
  });

  if (!isExecutionReady(plan)) {
    const ask = narrateMissingInformation(plan, { locale });
    const moved = transitionPendingIntent(stored, plan.status === 'NEEDS_WALLET' ? 'WAITING_FOR_WALLET' : 'NEEDS_USER_INPUT');
    await writePending(owner, moved.ok ? { ...moved.intent, actionPlan: plan } : { ...stored, actionPlan: plan });
    return res.json({
      ok: true,
      schema: 'fbt.ai-confirm.v1',
      status: plan.status,
      success: false,
      message: ask.message,
      ui: ask.ui,
      choices: ask.choices,
      choiceKind: ask.choiceKind || null,
      intentId: stored.id || intentId,
      actionPlan: plan
    });
  }

  const constitution = checkConstitution({ actions: plan.actions, balances: context.balances || null, enforceChain: false });
  if (!constitution.ok) {
    logInternal('confirm', { status: 'CONSTITUTION_BLOCKED', article: constitution.violations[0]?.article, intent: kind });
    return res.status(409).json({
      ok: false,
      schema: 'fbt.ai-confirm.v1',
      status: 'CONSTITUTION_BLOCKED',
      success: false,
      message: explainConstitution(constitution, locale),
      ui: { type: 'TEXT' },
      constitution,
      intentId: stored.id || intentId
    });
  }

  const moved = transitionPendingIntent(stored, stored.status === 'READY' ? 'EXECUTING' : 'READY');
  await writePending(owner, moved.ok ? { ...moved.intent, actionPlan: plan } : { ...stored, actionPlan: plan });
  const narrated = narrateReadyPlan(plan, { locale });
  const execPlan = createExecutionPlan({ intentId: plan.intentId || stored.id, actions: plan.actions });
  logInternal('confirm', { status: 'PLAN_READY', intent: kind, action: plan.actions[0] });
  return res.json({
    ok: true,
    schema: 'fbt.ai-confirm.v1',
    status: 'PLAN_READY',
    success: false,
    message: narrated.message,
    ui: { type: 'ACTION_CARD' },
    card: narrated.card,
    intentId: stored.id || intentId,
    actionPlan: plan,
    actions: plan.actions,
    plan: execPlan,
    execution: { ...toExecutionResult(execPlan), success: false, status: 'PENDING' },
    requiresUserSignature: true,
    approval: issueApproval({ owner, actions: plan.actions, intentId: stored.id || intentId }),
    constitution: { ok: true, version: constitution.version, checked: constitution.checked }
  });
});

router.post('/resume', async (req, res) => {
  const owner = ownerFor(req);
  const pending = await readPending(owner);
  if (!pending) return res.json({ ok: true, schema: 'fbt.ai-pending.v1', pending: null });
  const context = await buildAIContext(req, req.body || {});
  if (context.wallet?.connected && pending.status === 'WAITING_FOR_WALLET') {
    const moved = transitionPendingIntent(pending, 'READY');
    if (moved.ok) await writePending(owner, moved.intent);
    return res.json({
      ok: true,
      schema: 'fbt.ai-pending.v1',
      pending: moved.ok ? moved.intent : pending,
      originalMessage: pending.originalMessage,
      resume: true
    });
  }
  return res.json({ ok: true, schema: 'fbt.ai-pending.v1', pending, originalMessage: pending.originalMessage, resume: false });
});

router.post('/execution-result', async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const locale = safe(body.locale, 5) || 'fa';
  const result = body.execution || body.result || body;
  if (result?.success === true && result?.status === 'CONFIRMED') {
    const hasReceipt = Boolean(result.txHash || (Array.isArray(result.txHashes) && result.txHashes.length) || result.receipt);
    if (!hasReceipt) {
      const human = humanizeError('CONFIRMATION_FAILED', { locale });
      logInternal('execution-result', { status: 'NO_RECEIPT' });
      return res.status(409).json({
        ok: false,
        success: false,
        status: 'FAILED',
        message: human.message,
        execution: { success: false, status: 'FAILED', error: { code: 'NO_RECEIPT' } }
      });
    }
  }
  const formatted = formatExecutionResult({ result, rebalance: body.rebalance || null, locale });
  const owner = ownerFor(req);
  const pending = await readPending(owner);
  if (pending) {
    const next = result?.success === true ? 'COMPLETED' : (result?.status === 'USER_REJECTED' ? 'FAILED' : 'FAILED');
    const moved = transitionPendingIntent(pending, next === 'COMPLETED' ? 'COMPLETED' : 'FAILED');
    if (moved.ok) await writePending(owner, moved.intent);
  }
  logInternal('execution-result', { status: formatted.execution?.status, txHash: result?.txHash });
  return res.json({
    ok: formatted.execution?.success === true,
    schema: 'fbt.ai-execution-result.v1',
    message: formatted.message,
    ui: formatted.ui,
    card: formatted.card,
    execution: formatted.execution,
    retry: formatted.retry === true
  });
});

/* ------------------------------- automations ------------------------------ */

router.get('/automations', async (req, res) => {
  const owner = ownerFor(req);
  const rows = await readAutomations(owner);
  return res.json({
    ok: true,
    schema: 'fbt.ai-automations.v1',
    automations: rows,
    durable: storeDurableFor(`ai:automations:v1:${owner}`),
    executionModel: 'real-schedule-recorded; each run goes through wallet signature, never a fake complete',
    scheduler: { ...checkScheduleAuthorization({ userAuthorization: true, guardianApproved: true, policyRechecked: true }), signs: false, submits: false }
  });
});

router.post('/automations', async (req, res) => {
  const owner = ownerFor(req);
  const made = createDurableAutomation(req.body || {}, nowMs());
  if (!made.ok) return res.status(400).json({ ok: false, error: made.code || 'AUTOMATION_INVALID' });
  const rows = await readAutomations(owner);
  const next = upsertAutomation(rows, made.automation, { now: nowMs() });
  await writeAutomations(owner, next.rows);
  return res.json({ ok: true, automation: made.automation, automations: next.rows, durable: storeDurableFor(`ai:automations:v1:${ownerFor(req)}`) });
});

router.delete('/automations/:id', async (req, res) => {
  const owner = ownerFor(req);
  const rows = await readAutomations(owner);
  const next = removeAutomation(rows, req.params.id);
  await writeAutomations(owner, next);
  return res.json({ ok: true, removed: req.params.id, automations: next });
});

router.post('/automations/:id/pause', async (req, res) => {
  const owner = ownerFor(req);
  const rows = await readAutomations(owner);
  const next = rows.map((r) => (String(r?.id) === String(req.params.id) ? { ...r, status: 'PAUSED', updatedAt: nowMs(), pausedAt: nowMs(), active: false } : r));
  await writeAutomations(owner, next);
  return res.json({ ok: true, automations: next });
});

/* Resume one automation in place. Without this the client "resumed" by
   creating a brand-new automation — pausing then resuming duplicated the
   agent on every cycle. */
router.post('/automations/:id/resume', async (req, res) => {
  const owner = ownerFor(req);
  const now = nowMs();
  const rows = await readAutomations(owner);
  const row = rows.find((r) => String(r?.id) === String(req.params.id));
  if (!row) return res.status(404).json({ ok: false, error: 'AUTOMATION_NOT_FOUND' });
  const next = rows.map((r) => (String(r?.id) === String(req.params.id)
    ? {
        ...r,
        status: 'ACTIVE',
        active: true,
        pausedAt: null,
        nextExecution: nextFire(r, now),
        nextRunAt: nextFire(r, now),
        updatedAt: now
      }
    : r));
  await writeAutomations(owner, next);
  return res.json({ ok: true, automations: next });
});

router.post('/automations/:id/result', async (req, res) => {
  const owner = ownerFor(req);
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const status = String(body.status || 'FAILED').toUpperCase();
  if (!AUTOMATION_STATUSES.includes(status)) return res.status(400).json({ ok: false, error: 'BAD_AUTOMATION_STATUS' });
  const rows = await readAutomations(owner);
  const next = rows.map((r) => {
    if (String(r?.id) !== String(req.params.id)) return r;
    const txHash = safe(body.transactionHash, 128);
    return {
      ...r,
      status,
      lastExecution: nowMs(),
      result: safeMemoryText(body.result, 240),
      transactionHash: txHash || null,
      error: safeMemoryText(body.error, 240),
      updatedAt: nowMs(),
      active: status !== 'CANCELLED' && status !== 'COMPLETED' && status !== 'FAILED' ? r.active : false
    };
  });
  await writeAutomations(owner, next);
  return res.json({ ok: true, automations: next });
});

router.post('/automations/:id/run', async (req, res) => {
  const owner = ownerFor(req);
  const rows = await readAutomations(owner);
  const row = rows.find((r) => String(r?.id) === String(req.params.id));
  if (!row) return res.status(404).json({ ok: false, error: 'AUTOMATION_NOT_FOUND' });
  const kind = String(row.kind || '').toLowerCase() === 'rebalance' ? 'REBALANCE' : 'DCA';
  const action = {
    type: kind,
    asset: row.asset || 'BTC',
    amount: row.amountUsd != null ? String(row.amountUsd) : null,
    chainId: row.chainId || null
  };
  return res.json({
    ok: true,
    schema: 'fbt.ai-automation-run.v1',
    status: 'WALLET_SIGNATURE_REQUIRED',
    automation: row,
    action,
    handoff: { route: routeForAction(kind, action.chainId), type: kind },
    /* A real run is never fabricated: the user signs at the venue, then the
       client records the actual transaction hash/result below. */
    executionsRequireWalletSignature: true
  });
});

/* ------------------------------ user monitors ------------------------------ */
/*
 * "بازار را بپای" — a real, durable, price-fed monitor registry. The engine
 * (server/intentMonitoring.js) never fabricates a trigger: a missing price is
 * recorded as an error and the monitor stays ACTIVE.
 */

router.get('/monitors', async (req, res) => {
  const owner = ownerFor(req);
  if (!owner) return res.status(412).json({ ok: false, error: 'DEVICE_SCOPE_REQUIRED' });
  const monitors = await listMonitors(owner);
  return res.json({ ok: true, schema: 'fbt.intent-monitors.v1', monitors, durable: storeDurable() });
});

router.post('/monitors', async (req, res) => {
  const owner = ownerFor(req);
  if (!owner) return res.status(412).json({ ok: false, error: 'DEVICE_SCOPE_REQUIRED' });
  const made = await createMonitor(owner, req.body || {});
  if (made.error) return res.status(400).json({ ok: false, error: made.error });
  return res.json({ ok: true, schema: 'fbt.intent-monitor.v2', monitor: made.monitor, durable: storeDurable() });
});

router.post('/monitors/:id/pause', async (req, res) => {
  const owner = ownerFor(req);
  const out = await setMonitorStatus(owner, req.params.id, 'PAUSED');
  if (out.error) return res.status(out.error === 'NOT_FOUND' ? 404 : 400).json({ ok: false, error: out.error });
  return res.json({ ok: true, monitor: out.monitor });
});

router.post('/monitors/:id/resume', async (req, res) => {
  const owner = ownerFor(req);
  const out = await setMonitorStatus(owner, req.params.id, 'ACTIVE');
  if (out.error) return res.status(out.error === 'NOT_FOUND' ? 404 : 400).json({ ok: false, error: out.error });
  return res.json({ ok: true, monitor: out.monitor });
});

router.post('/monitors/:id/cancel', async (req, res) => {
  const owner = ownerFor(req);
  const out = await setMonitorStatus(owner, req.params.id, 'CANCELLED');
  if (out.error) return res.status(out.error === 'NOT_FOUND' ? 404 : 400).json({ ok: false, error: out.error });
  return res.json({ ok: true, monitor: out.monitor });
});

router.delete('/monitors/:id', async (req, res) => {
  const owner = ownerFor(req);
  const out = await deleteMonitor(owner, req.params.id);
  return res.status(out.error === 'NOT_FOUND' ? 404 : 200).json({ ok: out.error !== 'NOT_FOUND', ...out });
});

router.post('/monitors/:id/evaluate', async (req, res) => {
  const owner = ownerFor(req);
  const row = await getMonitor(owner, req.params.id);
  if (!row) return res.status(404).json({ ok: false, error: 'NOT_FOUND' });
  const out = await evaluateMonitor(row);
  return res.json({
    ok: true,
    schema: 'fbt.intent-monitor-evaluate.v1',
    sourceFailures: Array.isArray(out.sourceFailures) ? out.sourceFailures : [],
    triggered: out.triggered === true,
    sent: out.sent === true,
    evaluation: out.evaluation,
    monitor: out.monitor,
    error: out.error || null
  });
});

router.get('/monitors/status', async (_req, res) => {
  return res.json({ ok: true, schema: 'fbt.intent-monitor-status.v1', ...(await monitorEngineStatus()) });
});

/* --------------------------------- memory --------------------------------- */

// Legacy summary consent is deliberately separate from governed SmartMemory.
function legacyMemoryOwner(req) {
  const device = String(req.get(DEVICE_HEADER) || '');
  if (!req.tgUser?.id && !/^[A-Za-z0-9_-]{32,64}$/.test(device)) throw Object.assign(new Error('INTENT_MEMORY_STRONG_IDENTITY_REQUIRED'), { status: 401, code: 'INTENT_MEMORY_STRONG_IDENTITY_REQUIRED' });
  return ownerFor(req);
}
const privacyRoute = operation => async (req, res) => {
  try {
    if (!intentAiPersistenceActive()) return res.status(503).json({ ok: false, error: 'INTENT_AI_STORAGE_NOT_CONFIGURED' });
    const owner = legacyMemoryOwner(req), backend = intentAiPersistenceBackend();
    const policy = operation === 'get' ? backend.getPolicy(owner) : operation === 'delete' ? backend.forget(owner, req.body) : backend.setPolicy(owner, req.body);
    return res.set('Cache-Control', 'no-store').json({ ok: true, policy, scope: 'legacy-intent-summary-only', financialAuthority: false, otherStoresDeleted: false });
  } catch(e) { return res.status(e.status || 503).json({ ok: false, error: e.code || 'INTENT_AI_STORAGE_UNAVAILABLE' }); }
};
router.get('/memory/privacy', privacyRoute('get'));
router.post('/memory/privacy', privacyRoute('set'));
router.delete('/memory', privacyRoute('delete'));

router.get('/memory', async (req, res) => {
  const mem = await readMemory(ownerFor(req));
  return res.json({
    ok: true,
    schema: 'fbt.ai-memory.v1',
    memory: mem,
    durable: storeDurableFor(MEMORY_KEY(ownerFor(req))),
    /* How the durable half of the last write actually went. Without this, a
       failing Blob backend looked identical to a working one from outside. */
    persistence: {
      lastOkAt: memoryPersist.lastOkAt,
      lastError: memoryPersist.lastError,
      lastErrorAt: memoryPersist.lastErrorAt,
      cappedWait: memoryPersist.lastCappedWait,
      waitMs: MEMORY_WRITE_WAIT_MS
    },
    longTerm: bridgeStatus(),
    secrets: false
  });
});

/**
 * Long-term memory (Walrus Memory / MemWal) — read-only diagnostics, plus an
 * explicit recall probe. The owner always comes from the signed request, so
 * these routes can only ever read the caller's own namespace; nothing here can
 * write, and nothing here can be pointed at somebody else's memory.
 */
router.get('/memory/long-term', (req, res) => res.json({
  ok: true,
  schema: WALRUS_MEMORY_SCHEMA,
  status: bridgeStatus(),
  at: nowMs()
}));

router.post('/memory/long-term/recall', async (req, res) => {
  const query = safe(req.body?.query || '', 300);
  if (!query) return res.status(400).json({ ok: false, error: 'EMPTY_QUERY' });
  const out = await bridgeRecall({ owner: ownerFor(req), query, limit: req.body?.limit });
  return res.json({ ok: out.ok === true, schema: `${WALRUS_MEMORY_SCHEMA}.recall`, ...out, at: nowMs() });
});

router.post('/memory', async (req, res) => {
  if (intentAiPersistenceActive()) {
    try {
      const owner = legacyMemoryOwner(req), p = intentAiPersistenceBackend().getPolicy(owner);
      if (!p.enabled) return res.status(403).json({ ok: false, error: 'INTENT_MEMORY_CONSENT_REQUIRED' });
      const mem = await appendMemory(owner, req.body || {}, { strict: true });
      return res.json({ ok: true, memory: mem, durable: storeDurableFor(MEMORY_KEY(owner)), secrets: false });
    } catch(e) { return res.status(e.status || 503).json({ ok: false, error: e.code || 'INTENT_AI_STORAGE_UNAVAILABLE' }); }
  }
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const mem = await appendMemory(ownerFor(req), body);
  return res.json({ ok: true, memory: mem, durable: storeDurableFor(MEMORY_KEY(ownerFor(req))), secrets: false });
});

/* --------------------------------- goals ---------------------------------- */

router.post('/goal', async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const owner = ownerFromRequest(req);
  if (!owner.ok) return res.status(400).json({ ok: false, error: owner.code || 'GOAL_SCOPE_REQUIRED' });
  const parsed = parseGoalFromText(safe(body.message || body.text, 600));
  const startingCapital = Number(parsed?.startingCapital) || Number(body.startingCapital);
  const targetAmount = Number(parsed?.targetAmount) || Number(body.targetAmount);
  const targetDate = Number(parsed?.targetDate) || Number(body.targetDate) || (nowMs() + 3 * 365 * 24 * 3600_000);
  const input = {
    name: safe(parsed?.name || body.name || `Goal ${safe(body.message, 40)}`, 64),
    startingCapital,
    targetAmount,
    targetDate,
    riskProfile: safe(parsed?.riskProfile || body.riskProfile, 16) || null
  };
  const made = await createGoal(owner.owner, input, { now: nowMs() });
  if (!made.ok) return res.status(400).json({ ok: false, error: made.code || 'GOAL_INVALID', detail: parsed || null });
  await appendMemory(owner.owner, { goals: [made.goal?.name || 'financial-goal'], activeTasks: ['goal'] });
  return res.json({ ok: true, schema: 'fbt.ai-goal.v1', goal: made.goal, parse: parsed });
});

router.post('/goal/:id/plan', async (req, res) => {
  const owner = ownerFromRequest(req);
  if (!owner.ok) return res.status(400).json({ ok: false, error: owner.code || 'GOAL_SCOPE_REQUIRED' });
  const goals = await listGoals(owner.owner);
  const goal = (goals.goals || []).find((g) => String(g?.id) === String(req.params.id));
  if (!goal) return res.status(404).json({ ok: false, error: 'GOAL_NOT_FOUND' });
  /* The durable goal plan endpoint in server/financialGoals.js is kept intact.
     This route is a thin AI wrapper that reports it as real rather than
     pretending the AI is the planner. */
  return res.json({
    ok: true,
    schema: 'fbt.ai-goal-plan.v1',
    goal,
    next: { route: `/financial-goals?goal=${goal.id}`, action: 'POST /api/v1/financial-goals/:id/plan' }
  });
});

router.use((err, req, res, next) => {
  if (!req.path.startsWith('/memory')) return next(err);
  return res.status(err.status || 503).json({ ok: false, error: /^[A-Z_]{3,80}$/.test(String(err.code || '')) ? err.code : 'INTENT_AI_STORAGE_UNAVAILABLE' });
});

export default router;
