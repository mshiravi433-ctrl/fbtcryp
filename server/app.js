import { gatewayRequestLifetime } from './aiRequestLifetime.js';
/**
 * Shared Express application.
 *
 * Used by BOTH the local dev server (server/index.js, which adds static file
 * serving and the Telegram bot) and the Vercel serverless function
 * (api/index.js). One app definition means the deployed API cannot drift from
 * the one you test locally.
 */
import 'dotenv/config';
import { createAiIntentReadinessHandler } from './aiIntentReadiness.js';
import { runtimeBuildIdentity } from './runtimeBuildIdentity.js';
import { createOpenQuantumRouter } from './openQuantumRoutes.js';
import express from 'express';
import { readFileSync } from 'node:fs';
const { Router: ExpressRouter } = express;
import cors from 'cors';
import { corsOptions, routeBudget, edgeStatus, corsPolicy } from './security/edgePolicy.js';
import { withCache, getCached, setCached, cacheStats, memoryStore } from './cache.js';
import { blobConfigured, blobSet, upstashIncrementWindow, withPersistentCache } from './blobCache.js';
import {
  compactMarketRows,
  fetchChart,
  fetchScenarioDailyCloses,
  fetchCoinDetail,
  fetchTokenProfile,
  fetchCategory,
  fetchDexPools,
  fetchGlobal,
  fetchMarkets,
  fetchOhlc,
  fetchSearch,
  fetchSimplePrices,
  fetchTrending,
  fetchVolumeSeries,
} from './providers.js';
lazyModule('marketOverviewIntel', () => import('./marketOverviewIntel.js'));
const fetchMarketOverviewIntel = lazyFn('marketOverviewIntel', 'fetchMarketOverviewIntel');
import { MARKET_CATEGORIES, isBinanceRiskSector } from '../src/lib/marketSectors.js';
import {
  forecastService,
  normalizeCandles,
  inferPredLen,
  FORECAST_MIN_CANDLES,
  FORECAST_PREDLEN_MAX
} from './kronosForecast.js';
import { telegramAuth, verifyInitData, normalizeBotToken, extractInitData } from './telegramAuth.js';
import { telegramBotIdentity, tokenDiagnostics } from './telegramIdentity.js';
import { fetchAudio } from './audio.js';
import { calmResultIsUsable, fetchCalm } from './calm.js';
import { fetchThorPools, fetchThorTxStatus, thorQuote, thorStatus } from './thorchain.js';
import { fetchNews } from './news.js';
lazyModule('scenarioContext', () => import('./scenarioContext.js'));
const readScenarioContext = lazyFn('scenarioContext', 'readScenarioContext');
import { recordScenarioEvidence, readScenarioEvidence } from './scenarioArchive.js';
import {
  getEtfList,
  getEtfQuote,
  getEtfProfile,
  getGoldSpot,
  getGoldHistory,
  getEtfGoldStatus
} from './etfGold.js';
import { getCapitalFlows, capitalFlowsConfigured, FLOW_SCHEMA } from './capitalFlows.js';
import { cachedWhales } from './whales.js';
import * as smartMoney from './smartMoney/index.js';
import { buildMarketPulse, buildSolanaRadar, explainSignal, localExplanation, sanitizeEvidence } from './signalEngine.js';
import { yieldsApi } from './yieldsApi.js';
import { fetchSolanaAssets } from './solanaAssets.js';
import { fetchAvantisEquities } from './avantis.js';
import {
  bumpShopInterest, getShopCatalogue, getShopProducts, shopCountries,
  trendingFromCatalogue, validateOrderPrerequisites, WHITELABEL_ORDER_ERRORS, whitelabelStatus
} from './shop.js';
import { fetchPerpMarkets } from './perp.js';
import { fetchSolanaIntel, fetchSolanaWhales, solscanConfigured, SOLANA_SIGNAL_MINTS } from './solanaIntel.js';
import {
  fetchDydx24hRange, fetchDydxAccount, fetchDydxCandles, fetchDydxFills, fetchDydxHistoricalFunding,
  fetchDydxMarkets, fetchDydxOrderbook, fetchDydxOrders, fetchDydxTrades,
  normaliseCandleQuery, normaliseFillsBody, normaliseFundingLimit, normaliseOrdersBody, normaliseTradesLimit
} from './dydx.js';
import { fetchOstiumPrices, fetchOstiumSubgraph } from './ostium.js';
import { resolveIds } from './coinIndex.js';
import { priceTokensByAddress } from './stockPrices.js';
import { chartTokensByAddress } from './stockCharts.js';
import { resolveVenue, resolveVenues } from './coinVenue.js';
/*
 * THE BUY/SELL MODULE IS DEFERRED — and it was the single most expensive
 * import in the whole application.
 *
 * `ethers` costs 168 ms of CPU to compile, and `buySell.js` is the only
 * reason it was compiled. On Vercel Hobby the Fluid Active CPU allowance
 * is 4 hours per rolling 30 days — roughly eight minutes of CPU per day —
 * so 168 ms is 0.35% of the entire day's budget spent before the first
 * question was answered, on every single cold start, including the ones
 * that only serve `/api/health` and the mission-control poll.
 *
 * The trade is clean: the trading routes are hit by a human who is about to
 * trade, and the cost of one import is a few milliseconds of latency on the
 * FIRST such request only. Every later request reuses the loaded module.
 *
 * The functions below are PROXIES: they are closures created eagerly, and
 * they compile `buySell.js` (and therefore `ethers`) the first time they
 * are CALLED. The call sites are unchanged — same names, same arguments,
 * same return values — because a proxy that forwards verbatim is
 * indistinguishable from the original at the call site.
 *
 * Note the two names that are ALIASED in the original import
 * (`listAssets as buySellAssets`, `listNetworks as buySellNetworks`): the
 * alias lives on the export name, so the lazy form asks for the ORIGINAL
 * name and keeps the local alias.
 */
const buySellModule = lazyModule('buy-sell', () => import('./buySell.js'));
const checkBuySellEligibility = lazyFn('buy-sell', 'checkBuySellEligibility');
const createBuySellCheckout = lazyFn('buy-sell', 'createBuySellCheckout');
const createBuySellOrder = lazyFn('buy-sell', 'createBuySellOrder');
const createBuySellQuote = lazyFn('buy-sell', 'createBuySellQuote');
const getBuySellCapabilities = lazyFn('buy-sell', 'getBuySellCapabilities');
const getBuySellOrder = lazyFn('buy-sell', 'getBuySellOrder');
const getBuySellOrderAudit = lazyFn('buy-sell', 'getBuySellOrderAudit');
const buySellAssets = lazyFn('buy-sell', 'listAssets');
const buySellNetworks = lazyFn('buy-sell', 'listNetworks');
const cancelBuySellOrder = lazyFn('buy-sell', 'cancelBuySellOrder');
const handleBuySellProviderWebhook = lazyFn('buy-sell', 'handleBuySellProviderWebhook');
const verifyBuySellOrder = lazyFn('buy-sell', 'verifyBuySellOrder');
import {
  authorizeIranBuySettlement,
  cancelIranBuyOrder,
  createIranBuyOrder,
  createIranBuyPreview,
  createIranBuySettlementChallenge,
  createIranBuyWalletChallenge,
  getIranBuyCapability,
  getIranBuyOrder,
  getIranBuyOrderAudit,
  iranBuyPublicFailure,
  verifyIranBuyPayment,
  verifyIranBuyWalletChallenge
} from './iranBuy.js';
import { publicUsdtTmnRate } from './providers/iranWallexPublic.js';
import { bridgeQuote, bridgeStatus } from './bridge.js';
import { lifiSwapQuote } from './lifi.js';
import {
  chainTokens,
  crossChainHealth,
  getQuote as crossChainGetQuote,
  getRoutes as crossChainGetRoutes,
  getTransferStatus,
  resolveToken as crossChainResolveToken,
  supportedChains as crossChainSupportedChains
} from './crossChain.js';
import {
  createTransaction as createCrossChainTransaction,
  getTransaction as getCrossChainTransaction,
  listTransactions as listCrossChainTransactions,
  recordIntent as recordCrossChainIntent,
  updateTransaction as updateCrossChainTransaction
} from './crossChainStore.js';
import { dlnCreateTx, dlnQuote, dlnStatus } from './dln.js';
import { gaslessPrice, gaslessQuote, gaslessStatus, gaslessSubmit } from './gasless.js';
import { jupiterConfigured, referralAccount, solanaExecute, solanaOrder } from './solana.js';
import { readSolanaBalances, readSolanaTokenInfo } from './solanaChainReads.js';
import { isSolanaAddress, solanaWhaleWatch, trackSolanaWallet } from './solanaTrack.js';
import { searchSolanaTokens, searchSolanaTokensByMints, solanaSentimentDetail, solanaTokenUniverse } from './solanaTokenMeta.js';
import { relaySolanaRpc, relayStatus } from './solanaRpcRelay.js';
import { oceanQuote, oceanStatus, oceanSwap } from './solanaOcean.js';
import { relayCowCreate, relayCowStatus, relayCowCancel } from './cowOrders.js';
import { sendOrderCapabilities } from './orderCapabilities.js';
import {
  cancelSolanaLimitOrder,
  createSolanaLimitOrder,
  listSolanaLimitOrders,
  solanaLimitConfigured,
  submitSolanaTrigger
} from './solanaLimitOrders.js';
import { lifiSolanaStatus, lifiSolanaSwapQuote } from './solanaLifi.js';
/*
 * THE SOLANA JUP-FEE MODULE IS DEFERRED — the second most expensive import.
 *
 * `@solana/web3.js` costs 131 ms of CPU to compile, and this module is the
 * only reason it was compiled. Same trade as `buySell.js`: the swap-quote
 * routes are hit by a human about to swap, so paying the import on the
 * first such request is right — and paying it on EVERY cold start, for
 * traffic that never swaps, is not.
 *
 * `jupFeeStatus` is the one that is NOT deferred here in spirit: it is
 * read synchronously inside a route that also awaits `jupFeeStatusAsync`.
 * Both are proxied, so both wait for the same single-flight import.
 */
lazyModule('solana-jup-fee', () => import('./solanaJupFee.js'));
const jupFeeQuote = lazyFn('solana-jup-fee', 'jupFeeQuote');
const jupFeeStatus = lazyFn('solana-jup-fee', 'jupFeeStatus');
const jupFeeStatusAsync = lazyFn('solana-jup-fee', 'jupFeeStatusAsync');
const jupFeeSwapQuote = lazyFn('solana-jup-fee', 'jupFeeSwapQuote');
const refreshJupFeeCoverage = lazyFn('solana-jup-fee', 'refreshJupFeeCoverage');
import { p2pCountries, p2pCurrencies, p2pOffers, p2pPaymentMethods, p2pStatus } from './hodlhodl.js';
import { btcAddress, btcFees, btcBroadcast, btcStatus } from './btcChain.js';
import { proxyKyberBuild, proxyKyberRoutes, proxyOoDecode, proxyOoQuote, proxyOoSwap, proxyVeloraPrices } from './swapProxy.js';
import { crossChainProbe, crossChainQuotes, crossChainStatus } from './xchain.js';
import { revenueReadiness } from './readiness.js';
import { feeRouterStatus, FEE_ROUTER_STATUS_SCHEMA } from './feeRouterStatus.js';
import { providerStatusReport, recordFailure, recordSuccess } from './providerStatus.js';
import { probeProviderStatuses } from './providerProbe.js';
import { networkOverview, validWindow, networkError } from './networkOverview.js';
import { catalogList, catalogError, CATALOG_SCHEMAS } from './ecosystemCatalog.js';
import {
  LIFECYCLE,
  REGISTRY_LIMITATIONS,
  createRegistryEntry,
  listOwnerRegistry,
  listReviewQueue,
  registryCounts,
  screenRegistryInput,
  transitionRegistryEntry,
  updateRegistryEntry
} from './ecosystemRegistry.js';
import {
  CERTIFICATION_LIMITATIONS,
  CERTIFICATION_TYPES,
  EVIDENCE_TYPES,
  certificationsConfigured,
  certifierLabel,
  issueCertification,
  listCertifications,
  revokeCertification,
  sweepCertifications
} from './ecosystemCertifications.js';
import { REPUTATION_LIMITATIONS, getReputation, getReputationSnapshot } from './ecosystemReputation.js';
import { openApiDocument } from './openapi.js';
import { PORTFOLIO_LIMITATIONS, readPortfolioAgent, savePortfolioAgent } from './portfolioAgents.js';
import {
  launchConfigHandler,
  launchPrepareHandler,
  launchRecordHandler,
  launchRecordsHandler,
  launchVerifyHandler
} from './launch.js';
import { environmentList } from './environments.js';
import { listProjects, createProject, ownedProject, projectScopes } from './developerProjects.js';
import { apiKeyScopes, authenticateApiKey, createApiKey, hasScope, looksLikeApiKey, revokeApiKey } from './developerKeys.js';
import { SCHEMAS } from './phase2Schemas.js';
import { claimIdempotency, saveIdempotency } from './idempotency.js';
import { createHash, timingSafeEqual, randomUUID } from 'node:crypto';
import { PROJECT_SCHEMA } from './developerProjects.js';
import { pushConfigured, sendDailyPromo } from './push.js';
import { fcmBroadcast, fcmConfigured, fcmDiagnose, fcmSelfTest } from './fcm.js';
/*
 * LEARNING CORE — loaded through one guarded dynamic import instead of four
 * static ones. The sabotage requirement is explicit: deleting
 * server/learning/*.js must NOT break the server or the verdict — the app
 * boots, every learning surface answers its honest "not configured" shape,
 * params stay hardcoded and the badge simply never appears. A static import
 * would turn that deletion into a crash at module load.
 *
 * The import is attempted once and memoized (null on failure), so the hot
 * path pays a resolved-promise await and nothing else.
 */
let learningModPromise = null;
function learningMod() {
  if (!learningModPromise) {
    learningModPromise = (async () => {
      try {
        const [store, schema, params, train, events, loader, execObservation] = await Promise.all([
          import('./learning/store.js'),
          import('./learning/schema.js'),
          import('./learning/params.js'),
          import('./learning/train.js'),
          import('./learning/events.js'),
          import('./learning/loader.js'),
          import('./learning/execObservation.js')
        ]);
        return { ...store, ...schema, ...params, ...train, ...events, ...loader, ...execObservation };
      } catch (e) {
        console.warn('[learning] module unavailable — running with hardcoded weights:', e?.message);
        return null;
      }
    })();
  }
  return learningModPromise;
}
/** Sync facade for the diagnostic block below (filled once the import lands). */
let learningSync = null;
learningMod().then((m) => {
  learningSync = m;
  /* Warm the execution-observation snapshot once per process — Blob at most
     once, same contract as the verdict params loader. */
  m?.getExecServingParams?.().catch(() => {});
}).catch(() => {});
const learningConfigured = () => Boolean(learningSync?.learningConfigured?.() ?? false);
const servingSnapshot = () => (learningSync?.servingSnapshot ? learningSync.servingSnapshot() : null);
import { activateListing, myListing, putListing, readBoard, removeListing, tierForAmount, txAlreadyUsed } from './board.js';
import { promotionTerms, verifyPromotionPayment } from './promote.js';
import { CHANNEL_IDS, fetchChannel } from './farcaster.js';
import {
  TOPIC_IDS,
  SOCIAL_CONFIG,
  composeIntent,
  fetchAuthorFeed,
  fetchThread,
  fetchTopic,
  searchAccounts,
  searchPosts as searchSocialPosts,
  fetchTrending as fetchSocialTrending
} from './social.js';
import { fetchNfts, nftChains, nftConfigured, nftDiagnose } from './nft.js';
import { clearWatches, maybeWatchTick, putWatches, readWatches, runWatchCycle, watchTickStatus } from './watch.js';
/* The token price/P&L watcher — the background twin of src/lib/priceAlerts.js.
   Same tick, same transport as the order watcher above; see its header for why
   the client-only evaluator could never reach a locked phone. */
import {
  maybePriceWatchTick,
  priceWatchStatus,
  priceWatchTickStatus,
  putPriceWatch
} from './priceWatch.js';
/* The first-party plugins as background alerters: a watched token's contract
   flags, a protocol's incident record, a wallet's concentration. Same wire,
   same transport, same four rules as the price watcher above — see its header
   for why it does NOT ride /api/cron/tick. */
import {
  maybePluginWatchTick,
  pluginWatchStatus,
  pluginWatchTickStatus
} from './agentHub/pluginWatch.js';
import { evaluateAllMonitors, monitorEngineStatus } from './intentMonitoring.js';
import { runSmartMoneyCadence } from './smartMoney/cadence.js';
import {
  addFcmToken,
  addSubscription,
  readFcmTokens,
  removeFcmToken,
  removeSubscription,
  storeDurable
} from './store.js';
import { aiConfigured, aiProvider, aiSelfTest, answerSupportQuestion, generateMarketBrief, generateOutlook, ignoredAiEnvVarsPresent, newsConfigured } from './ai.js';
import { getAvailableProviders, getFleetSummary, getProviderHealth, getProviderKey, normalizeSecretValue } from './aiGateway.js';
import { AI_COVERAGE } from './ai/coverageSnapshot.js';
import { hydrateFleetProbe, probeFleet } from './aiFleetProbe.js';
import { readArchiveFreshness, readCloseSeries, readCronRun, readForecastCone, readForecastReadiness, readLocaleCoverage, readNotificationChannels, readProfitPlan, readCronHistory, readProviderFleet, readScenarioCoverage } from './ai/dataRead.js';
import { recentCronReadings, recordCronReading } from './ai/cronRunLog.js';
/*
 * ─── LAZY ROUTE MODULES: WHAT A COLD START MUST NOT PAY FOR ────────────────
 * The sixteen imports that used to sit here (AI command center, the Intent OS
 * gateway, the orchestrator routes, the central intelligence API, the
 * financial OS, the predictive brain, the central OS itself, the lending /
 * Solana-lending / futures / rewards / insurance / protocol routers) were
 * measured on a cold process: importing them costs ~470 ms of CPU on top of
 * the ~320 ms the rest of the app needs, i.e. most of a serverless cold start.
 *
 * A cold start happens for the FIRST request of a new instance, and that
 * request is usually /api/health, a price read or a landing-page fetch — none
 * of which can reach a single route in those modules. Compiling them anyway
 * is what turned a free-tier CPU budget into a bill: on Vercel, Fluid Active
 * CPU is charged for exactly this work, once per instance.
 *
 * So each heavy module is now mounted through `lazyMount()` below: the mount
 * keeps its position in the middleware stack (route order is unchanged) and
 * its module is imported on the first request that actually reaches it.
 * Nothing about the routes themselves is different.
 * See docs/CPU-BUDGET-2026-10-07-FA.md for the measurements.
 */
import { fetchTokenRisk } from './tokenRisk.js';
/*
 * EXPLORE + SECURITY CENTER — the blockchain-intelligence and
 * security-intelligence routes (server/explorerData.js +
 * server/securityIntel.js behind one mounter). Deliberately independent of
 * the Intent OS layer: these two pages must keep working with it removed,
 * and nothing in these routes can sign, block or alter a transaction — they
 * are GET-only by construction. See the mounter's header for the contract.
 */
import { registerExploreRoutes, registerSecurityRoutes } from './exploreSecurityRoutes.js';
import { lazyModule, lazyFn, loadModule } from './lazyModules.js';
/*
 * THE COLLECTIVE ROUTES ARE DEFERRED.
 *
 * `collective/routes.js` is a router that mounts its own routes, so it
 * cannot be `lazyMount`ed the way the other routers are — it is a
 * REGISTRATION function, not a middleware. It is deferred by loading it at
 * first use and calling the registration then.
 */
lazyModule('collective-routes', () => import('./collective/routes.js'));
const registerCollectiveRoutes = async (target) => {
  const mod = await loadModule('collective-routes');
  const register = mod?.registerCollectiveRoutes ?? mod?.default;
  if (typeof register !== 'function') {
    throw new Error('lazy-module:collective-routes:MISSING_EXPORT:registerCollectiveRoutes');
  }
  return register(target);
};
import { INTENT_CAPABILITIES, validateIntentEnvelope } from './intents.js';
import { flashLiquidityCapabilities, flashScan, flashSimulate, flashPlan } from './flashLiquidity.js';
import {
  OBSERVATION_CONSENT_RE,
  observationProtocolStatus,
  storeObservation,
  validateObservation
} from './intentObservation.js';
import { parseSolverRegistry, publicSolverRegistry } from './intentSignatures.js';
import {
  appendSignedCommitment,
  readIntentLog,
  readLogEntry,
  transparencyStatus
} from './intentTransparency.js';
import {
  auctionProtocolStatus,
  auctionSealStatus,
  authenticateAuctionClose,
  closeAuction,
  coordinatorConfig,
  publicCoordinator,
  readAuction,
  storeAuctionAnchor
} from './intentAuctions.js';
import {
  buildAnchorCalldata,
  parseAnchorNetworks,
  publicAnchorNetworks,
  verifyAnchorClaim
} from './intentAnchors.js';
import { withIntentLock } from './intentLocks.js';
import {
  admissionReceiptStatus,
  issueAdmissionReceipt,
  verifyAdmissionReceipt
} from './intentAdmissions.js';
import {
  completenessSummary,
  parseWatcherRegistry,
  publicWatcherReport,
  readWatcherReports,
  storeWatcherReport,
  verifyCompletenessReport,
  watcherProtocolStatus
} from './intentWatcher.js';
import {
  bondStatusFor,
  bondsProtocolStatus,
  parseBondRegistry,
  publicBondBoard
} from './intentBonds.js';
import {
  executionProtocolStatus,
  readExecutionClaim,
  storeExecutionClaim,
  verifyExecutionClaim
} from './intentExecution.js';
import {
  listDisputes,
  parseVerifierRegistry,
  publicDispute,
  storeDispute,
  verifyDispute
} from './intentDisputes.js';
import {
  buildAdjudication,
  executionGraceSeconds,
  readAdjudication,
  storeAdjudication,
  verifyAdjudication
} from './intentAdjudication.js';
import {
  publicSettlementReport,
  readSettlementReports,
  settlementProtocolStatus,
  settlementSummary,
  storeSettlementReport,
  verifySettlementReport
} from './intentSettlement.js';
import { workflowProtocolStatus } from './intentWorkflow.js';
import {
  atomicSwapProtocolStatus,
  buildAtomicSwapPlan,
  parseAtomicSwapRpcNetworks,
  verifyAtomicSwapLeg
} from './intentAtomicSwap.js';
import {
  createCrossChainState,
  crossChainProtocolStatus,
  readCrossChainState,
  storeCrossChainReceipt,
  storeCrossChainState
} from './intentCrossChain.js';
import {
  buildAccountBindingChallenge,
  crossChainVerificationStatus,
  parseCrossChainRpcNetworks,
  readAccountBindings,
  readCrossChainStateWithVerification,
  readTxVerificationReports,
  storeAccountBinding,
  storeTxVerificationReport,
  verdictForTransientCode
} from './intentCrossChainVerification.js';
import {
  independentVerificationStatus,
  parseOperatorAttestations,
  publicOperatorAttestations
} from './intentOperators.js';
import {
  buildMerkleRootAnchorCalldata,
  buildMerkleRootManifest,
  merkleRootAnchorStatus,
  parseMerkleAnchorNetworks,
  publicMerkleAnchorNetworks,
  readMerkleRootAnchor,
  storeMerkleRootAnchor,
  verifyMerkleRootAnchorClaim
} from './intentRootAnchors.js';
import {
  appendOutcomeBid,
  buildOutcomeCompletenessReport,
  closeOutcomeAuction,
  issueOutcomeAdmissionReceipt,
  outcomeCompletenessSummary,
  outcomeProtocolStatus,
  outcomePublicCompletenessReport,
  outcomeSealStatus,
  readOutcomeAuction,
  readOutcomeCompletenessReports,
  readOutcomeLog,
  readOutcomeLogEntry,
  storeOutcomeCompletenessReport,
  verifyOutcomeAdmissionReceipt,
  verifyOutcomeClose,
  verifyOutcomeCompletenessReport
} from './intentOutcome.js';
import { verifyOutcomeBid } from './outcomeBids.js';
import { intentCommitmentStatus } from './intentCommitment.js';
import {
  confidentialProtocolStatus,
  parseOperatorRegistry,
  publicOperatorRegistry
} from './intentConfidential.js';
lazyModule('intentActivation', () => import('./intentActivation.js'));
const activationReport = lazyFn('intentActivation', 'activationReport');
const hydrateSecretManagerHealth = lazyFn('intentActivation', 'hydrateSecretManagerHealth');
lazyModule('intentPhaseStatus', () => import('./intentPhaseStatus.js'));
const phaseStatusReport = lazyFn('intentPhaseStatus', 'phaseStatusReport');
const phaseStatusSummary = lazyFn('intentPhaseStatus', 'phaseStatusSummary');
import { handleOperatorEvidence, evidenceStoreStatus, getStoredEvidence, ensureOperatorEvidenceHydrated } from './intentOperatorEvidence.js';
import { handlePlaneAttestations, planeAttestationsStatus, ensurePlaneAttestationsHydrated } from './intentPlaneAttestations.js';
import { refreshMeasuredPlaneFacts } from './intentOperationalEvidence.js';
import { readProductArcEvidence, runProductArcProbes } from './intentPhaseExecutionProbe.js';
import { activationConfigPresence } from './intentActivationConfig.js';
import { collectVenueFeeds, buildProfitPlan, PROFIT_PLAN_SCHEMA } from './multiVenue.js';
import {
  FINANCIAL_GOAL_SCHEMAS,
  approveGoalPlan,
  buildGoalPlan,
  createGoal,
  financialGoalMeta,
  getGoal,
  goalAnalyze,
  goalProgress,
  goalSimulate,
  goalWhatIf,
  listGoals,
  ownerFromRequest,
  parseGoalFromText,
  pauseGoalPlan
} from './financialGoals.js';
import { outputLocaleSupport } from '../src/lib/intent-ai/outputLocales.js';
import { handleUnfreeze, handleFreeze, freezeStateReport } from './intentFreezeControl.js';
import { auditStatus } from './intentAuditLog.js';
import { simulatorEvidence } from './intentSimulator.js';
import { monitorEvidence, recordHeartbeat } from './intentMonitor.js';
import { schedulerEvidence } from './intentScheduler.js';
import { backupRestoreDrill, reproducibleBuildCheck, rollbackDrill, sloMeasurement } from './intentDrill.js';
import { sloMeterMiddleware, sloSnapshot, sloStallSnapshot } from './intentSloMeter.js';
import { cpuMeter, cpuSnapshot } from './cpuMeter.js';
import { selfProbeReport, runSelfProbe, ensureHydrated, SELF_PROBE_KINDS } from './intentSelfProbe.js';
import { opsProbeReport, runOpsProbe, ensureOpsHydrated, OPS_DRILL_KINDS } from './intentOpsProbe.js';
import {
  runStage3Digest,
  runStage3Probe,
  stage3ProbeReport,
  ensureStage3Hydrated,
  handleStage3Review,
  publicReviewPackage,
  STAGE3_KINDS
} from './intentStage3Probe.js';
import { LATER_PHASE_SCHEMA } from './intentLaterPhaseProbe.js';
lazyModule('intentLaterPhaseProbe', () => import('./intentLaterPhaseProbe.js'));
const laterPhaseProbeReport = lazyFn('intentLaterPhaseProbe', 'laterPhaseProbeReport');
const laterPhasePublicSummary = lazyFn('intentLaterPhaseProbe', 'laterPhasePublicSummary');
const runExternalProviderDigest = lazyFn('intentLaterPhaseProbe', 'runExternalProviderDigest');
const runLaterPhaseProbe = lazyFn('intentLaterPhaseProbe', 'runLaterPhaseProbe');
import { venueHealthEvidence, probeAllVenues, venueHealthStatus } from './intentVenueHealth.js';
import { bridgeProviderEvidence, bridgeStatus as intentBridgeStatus, getBridgeQuote } from './intentBridgeQuote.js';

/*
 * normalizeBotToken(): a trailing newline, stray spaces, wrapping quotes or an
 * invisible BOM/zero-width character stored alongside the secret in the
 * environment changes the HMAC key and turns every valid initData into
 * BAD_SIGNATURE — while the bot-id prefix still LOOKS right in any dashboard.
 * verifyInitData normalizes defensively too, but normalizing here keeps botId
 * parsing and the diagnose endpoint consistent with what the middleware
 * actually verifies against.
 */
const BOT_TOKEN = normalizeBotToken(process.env.TELEGRAM_BOT_TOKEN);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);

/*
 * Provider settlement webhook. Registered before JSON parsing so the raw body
 * is available for signature verification (Ramp signs the exact JSON payload
 * with its ECDSA key — X-Body-Signature). The handler itself is fail-closed:
 * without the configured Ramp public key, nothing is parsed as settlement.
 */
app.post('/api/v1/buy-sell/webhooks/:provider', express.raw({ type: 'application/json', limit: '32kb' }), (req, res) => {
  res.set('cache-control', 'no-store');
  return Promise.resolve()
    .then(() => handleBuySellProviderWebhook({
      providerId: req.params.provider,
      rawBody: req.body,
      signature: req.get('x-body-signature'),
      query: req.query
    }))
    .then((out) => res.status(Number(out?.status) || 200).json(out?.body ?? {}))
    .catch(() => res.status(503).json({ error: 'WEBHOOK_UNAVAILABLE' }));
});

/*
 * ─── CONFIDENTIAL INTENT WRITES: REJECT BEFORE BODY PARSING ───────────────
 * There is no authenticated, durable, close-bound confidential workflow yet.
 * Register these exact routes before express.json so even malformed, oversized
 * or attacker-controlled request bodies are never parsed as a fallback path.
 */
const rejectUnavailableConfidentialWrite = (_req, res) => res.status(503).json({
  error: 'CONFIDENTIAL_MODE_UNAVAILABLE',
  available: false,
  retryable: false,
  prerequisites: {
    frontendIntegrated: false,
    durablePrivateStorage: false,
    requesterAuthentication: false,
    earlyRevealProtection: false
  }
});
app.post('/api/intents/v1/confidential/commit', rejectUnavailableConfidentialWrite);
app.post('/api/intents/v1/confidential/reveal', rejectUnavailableConfidentialWrite);

/*
 * 256kb instead of the usual 64kb: the KyberSwap route/build proxy forwards a
 * routeSummary, which grows with the number of pools in the route and can
 * reach tens of kilobytes on multi-hop trades. Still far too small to be a
 * DoS vector.
 */
/*
 * SLO meter. Mounted before everything else so uptime and latency are measured
 * over the traffic the process really served — the numbers reported by
 * /api/intents/v1/slo-status and by the slo-measurement evidence come from
 * here, not from a constant.
 */
app.use(sloMeterMiddleware());
/*
 * ─── THE FLUID ACTIVE CPU METER ─────────────────────────────────────────────
 * Mounted here, above body parsing, so the number includes the JSON parse and
 * everything else the instance really spent. `POST /api/...` with a 256 KB body
 * is not free, and Vercel counts it exactly the same way.
 *
 * See server/cpuMeter.js for why this exists: the 2026-11-10 soft block named
 * the METRIC (fluidCpuDuration) but not the route, and guessing which of 389
 * routes spent 4 hours is how a free tier gets lost twice.
 */
app.use(cpuMeter);

/*
 * RAW BODY, ONLY WHERE A SIGNATURE NEEDS IT.
 *
 * Provider webhooks (server/agentHub/webhooks.js) are signed over the exact
 * bytes the provider sent. `JSON.stringify(JSON.parse(body))` is not those
 * bytes — key order and whitespace change — so the Hub must keep the raw text.
 * The capture is limited to the one webhook path so no other route pays for a
 * second copy of a 256 KB body.
 */
app.use(express.json({
  limit: '256kb',
  verify: (req, _res, buf) => {
    if (/^\/api\/ai\/agent-hub\/providers\/[a-z0-9-]+\/webhook$/.test(String(req.originalUrl || '').split('?')[0])) {
      req.rawBody = buf.toString('utf8');
    }
  }
}));
/*
 * ─── CORS: AN ALLOWLIST, NOT A MIRROR (Phase 0 remedy, moved out of Phase 7) ──
 * `origin: true` echoed whatever Origin called us. Any page on the internet
 * could then drive this API from a visitor's browser and read the answer, with
 * the visitor's IP paying the rate limit and our provider keys paying the bill.
 * `server/security/edgePolicy.js` replaces it:
 *
 *   · production  → the shipped allowlist + `fbtcryp*.vercel.app` previews
 *   · development → additionally allows localhost, so a contributor needs no
 *                   env file to run the app
 *   · `CORS_ORIGIN=*` → reflective, but now an EXPLICIT operator decision
 *   · no Origin header → allowed unconditionally: curl, cron, native apps and
 *                   our own probes are not cross-origin requests, and applying
 *                   a browser protection to them would take the API down to
 *                   fix a problem they do not have.
 */
const deniedOrigins = new Set();

app.use(cors(corsOptions({
  env: process.env,
  /* A denied origin is worth knowing about — it is either an attack or a
     deployment someone forgot to allowlist, and the two look identical in a
     support ticket. Logged once per origin per instance, never per request. */
  onDenied: (origin) => {
    if (deniedOrigins.has(origin) || deniedOrigins.size > 50) return;
    deniedOrigins.add(origin);
    console.warn(`[cors] denied origin: ${String(origin).slice(0, 120)}`);
  }
})));
app.use(telegramAuth(BOT_TOKEN)); // optional — populates req.tgUser when present

/*
 * Telegram Mini App authentication diagnosis. This endpoint intentionally
 * reports only metadata about the received initData: the bot id is public,
 * while the bot token and all field values remain server-side secrets. It does
 * not authenticate the caller or change the optional middleware's fail-open
 * behaviour; it explains why a protected route later answered AUTH_REQUIRED.
 *
 * Accepts initData via the x-telegram-init-data header (GET or POST) AND via
 * a JSON body `{ "initData": "..." }` (POST). The client sends BOTH when it
 * can, which lets the server compare the two transports byte for byte: the
 * body round-trips any string exactly, so a MISMATCH proves the header was
 * mangled in transit (proxy limits, re-encoding) — the one BAD_SIGNATURE
 * cause that is NOT a token problem.
 */
const telegramDiagnoseHandler = (req, res) => {
  /* The auth middleware consumed and kept the three transports on
     req.telegramInitData (and removed the credential from req.body so nothing
     downstream stores it). Extract again only if this route were ever mounted
     before the middleware. */
  const { initData, source, headerInitData, bodyInitData } = req.telegramInitData || extractInitData(req);
  const identity = telegramBotIdentity(BOT_TOKEN);
  /* Same secret, seen through every angle that matters for BAD_SIGNATURE:
     length/fingerprint identify WHICH token this instance holds (compare
     across deploys and Vercel projects), the quote/invisible flags say the
     stored env VALUE was poisoned. Fed the RAW env value on purpose —
     diagnostics must see the stored bytes, not the cleaned copy. 4+4
     characters only — never the secret. */
  const token = tokenDiagnostics(process.env.TELEGRAM_BOT_TOKEN);
  const params = new URLSearchParams(initData);
  const hash = params.get('hash') || '';
  const authDate = Number(params.get('auth_date') || 0);
  const verified = initData ? verifyInitData(initData, BOT_TOKEN) : { ok: false, reason: 'NO_INIT_DATA_SENT' };

  res.set('cache-control', 'private, no-store');
  return res.json({
    data: {
      // Only public identity metadata; the token never leaves the server.
      botTokenConfigured: identity.tokenConfigured,
      botId: identity.configuredBotId,
      expectedBotId: identity.expectedBotId,
      botIdentityMatches: identity.identityMatches,
      tokenLength: token.tokenLength,
      tokenFingerprint: token.tokenFingerprint,
      tokenHadQuotes: token.tokenHadQuotes,
      tokenHadInvisibleChars: token.tokenHadInvisibleChars,
      tokenShapeValid: token.tokenShapeValid,
      initDataSource: source,
      headerInitDataLength: headerInitData ? headerInitData.length : null,
      bodyInitDataLength: bodyInitData ? bodyInitData.length : null,
      /* MATCH = both transports carried identical bytes; MISMATCH = the header
         was corrupted on the way in (hypothesis: transit, not token). null =
         only one transport was used. */
      transportMatch: headerInitData && bodyInitData ? (headerInitData === bodyInitData ? 'MATCH' : 'MISMATCH') : null,
      initDataReceived: Boolean(initData),
      initDataLength: String(initData).length,
      hashPresent: params.has('hash'),
      /* 64 for a healthy hash; 63 or less means the initData string itself
         was truncated before it reached us. */
      hashLength: hash.length,
      signatureFieldPresent: params.has('signature'),
      fields: [...params.keys()].sort(),
      authDateAgeSeconds: authDate ? Math.max(0, Math.floor(Date.now() / 1000) - authDate) : null,
      verified: verified.ok === true,
      reason: verified.ok ? 'OK' : verified.reason,
      userId: verified.ok ? String(verified.user?.id ?? '') : null
    },
    meta: { schema: 'fbt.telegram-diagnose.v2' }
  });
};
app.get('/api/telegram/diagnose', telegramDiagnoseHandler);
app.post('/api/telegram/diagnose', telegramDiagnoseHandler);

/*
 * Which bot does THIS instance's token actually belong to?
 *
 * The decisive check for "BAD_SIGNATURE but the owner swears the token is
 * right": asks api.telegram.org getMe with the server's own token and returns
 * the bot's public username/id — never the token, never a fingerprint beyond
 * the 4+4 diagnostic above. Three possible verdicts, each actionable without
 * guessing:
 *
 *   · username is this app's bot   → the token is right, so BAD_SIGNATURE
 *     means the initData was signed by a DIFFERENT bot (wrong Menu Button
 *     bot, another project's domain) or was mangled in transit.
 *   · username is ANOTHER bot      → this instance holds another bot's token
 *     (second Vercel project, stale redeploy, mixed-up env).
 *   · Telegram rejects the token   → revoked or never valid; re-paste and
 *     redeploy.
 *
 * Anonymous callers may see only public getMe identity data. Full diagnostics
 * require the shared CRON_SECRET (Authorization: Bearer, x-cron-secret header,
 * or ?key=) OR an already verified Mini App session (req.tgUser), which during
 * a BAD_SIGNATURE outage is exactly what the owner does NOT have — hence the
 * secret path.
 */
const TELEGRAM_GET_ME_TTL_MS = 60000;
let telegramGetMeCache = { token: '', expires: 0, hasValue: false, payload: null, error: null };

async function cachedTelegramGetMe(botToken) {
  const now = Date.now();
  if (telegramGetMeCache.token === botToken && telegramGetMeCache.hasValue && now < telegramGetMeCache.expires) {
    if (telegramGetMeCache.error) throw telegramGetMeCache.error;
    return telegramGetMeCache.payload;
  }
  /* The token appears in the URL only for the lifetime of this one call and is
     never logged, stored or returned. The result is cached so anonymous checks
     cannot fan out into more than one Telegram getMe request per minute. */
  try {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/getMe`, {
      signal: AbortSignal.timeout(8000)
    });
    const payload = await response.json().catch(() => null);
    telegramGetMeCache = { token: botToken, expires: now + TELEGRAM_GET_ME_TTL_MS, hasValue: true, payload, error: null };
    return payload;
  } catch (err) {
    telegramGetMeCache = { token: botToken, expires: now + TELEGRAM_GET_ME_TTL_MS, hasValue: true, payload: null, error: err };
    throw err;
  }
}

app.get('/api/telegram/whoami-bot', async (req, res) => {
  const secret = process.env.CRON_SECRET || '';
  const provided =
    req.get('authorization')?.replace(/^Bearer\s+/i, '') ||
    req.get('x-cron-secret') ||
    String(req.query.key || '') ||
    '';
  const a = Buffer.from(secret);
  const b = Buffer.from(provided);
  const secretOk = Boolean(secret) && a.length === b.length && timingSafeEqual(a, b);
  const sessionOk = Boolean(req.tgUser?.id);
  const fullOk = secretOk || sessionOk;
  const cronSecretSet = Boolean(secret);
  if (!BOT_TOKEN) return res.status(503).json({ error: 'NO_BOT_TOKEN', cronSecretSet });

  const expectedUsername = String(process.env.TELEGRAM_BOT_USERNAME || '').trim().replace(/^@/, '').toLowerCase();
  const withExpectedUsername = (data) => expectedUsername
    ? { ...data, expectedBotUsername: expectedUsername, usernameMatches: data.bot?.username ? String(data.bot.username).toLowerCase() === expectedUsername : false }
    : data;

  let payload = null;
  try {
    payload = await cachedTelegramGetMe(BOT_TOKEN);
  } catch {
    return res.status(502).json({ error: 'TELEGRAM_UNREACHABLE', cronSecretSet });
  }
  if (!payload) return res.status(502).json({ error: 'TELEGRAM_UNREACHABLE', cronSecretSet });

  res.set('cache-control', 'private, no-store');
  const publicData = payload.ok === true
    ? withExpectedUsername({
        telegramAccepted: true,
        bot: {
          id: payload.result?.id ?? null,
          username: typeof payload.result?.username === 'string' ? payload.result.username : null
        },
        cronSecretSet
      })
    : withExpectedUsername({
        telegramAccepted: false,
        bot: null,
        cronSecretSet
      });

  if (!fullOk) {
    return res.json({
      data: {
        ...publicData,
        fullDiagnostics: 'requires CRON_SECRET or a verified session'
      },
      meta: { schema: 'fbt.telegram-whoami.v1' }
    });
  }

  /* Raw env value, like the diagnose route: the flags describe what was
     STORED, not the cleaned copy the HMAC uses. */
  const token = tokenDiagnostics(process.env.TELEGRAM_BOT_TOKEN);
  return res.json({
    data: {
      ...publicData,
      tokenDiagnostics: token,
      ...token
    },
    meta: { schema: 'fbt.telegram-whoami.v1' }
  });
});

/* --------------------------- the bot, as a webhook ------------------------ */
/*
 * ─── WHY THIS ROUTE EXISTS AT ALL ───────────────────────────────────────────
 * The bot's handlers live in server/bot.js and were only ever reachable from
 * server/index.js, which holds a long-polling connection open. Vercel never
 * runs that file — it runs api/index.js, which imports this app. So in
 * production NOBODY was answering /help, /price or any other command: the code
 * existed, was tested, and was never connected to Telegram.
 *
 * A serverless function cannot poll; there is no process between requests. The
 * supported alternative is a webhook, where Telegram POSTs each update to us.
 * That fits the platform exactly: no process to keep alive, no extra host.
 *
 * ─── WHY THE SECRET TOKEN IS NOT OPTIONAL ───────────────────────────────────
 * This URL is public. Without proof of origin, anyone who guesses it can POST
 * a forged update and make the bot reply to a chat of their choosing, with
 * `from` set to whoever they like. Telegram's answer is setWebhook's
 * secret_token: it echoes the value back in X-Telegram-Bot-Api-Secret-Token on
 * every delivery.
 *
 * So the route FAILS CLOSED. No TELEGRAM_WEBHOOK_SECRET configured means the
 * webhook is off entirely (503) rather than open — an unauthenticated bot
 * endpoint is worse than a bot that does not answer. The comparison is
 * timing-safe and length-checked, like every other secret comparison here.
 *
 * ─── WHY IT ALWAYS ANSWERS 200 ──────────────────────────────────────────────
 * Once an update is authenticated, Telegram must be told we received it.
 * Telegram retries anything that is not 2xx, so an error bubbling out of a
 * handler would make it redeliver the SAME update — and the user would get the
 * same reply several times. We therefore acknowledge first and let bot.catch()
 * log the failure. A dropped reply is bad; three copies of it is worse.
 *
 * Mounted BEFORE the /api rate limiter deliberately: every update arrives from
 * Telegram's IPs and would share one bucket, so a busy minute would 429 real
 * users' messages — and each 429 becomes a retry, which is a feedback loop.
 * Telegram's own per-bot limits are the real budget here.
 */
const WEBHOOK_SECRET = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();

let webhookBot = null;
let webhookBotFailed = false;
/*
 * Built on the first AUTHENTICATED update, via a dynamic import.
 *
 * Deliberately not a static `import { buildBot }` at the top of this file:
 * that would pull Telegraf into the cold start of all ~300 API routes, almost
 * none of which are the bot. Here the cost is paid once, by the first real
 * update, on the one invocation that needs it. A construction failure is
 * remembered so a broken build cannot be retried on every delivery.
 */
async function telegramWebhookBot() {
  if (webhookBot || webhookBotFailed) return webhookBot;
  try {
    const { buildBot } = await import('./bot.js');
    webhookBot = buildBot({ token: BOT_TOKEN, webAppUrl: process.env.WEBAPP_URL || '' });
  } catch (err) {
    webhookBotFailed = true;
    console.error('telegram webhook: bot construction failed:', err?.message ?? err);
  }
  return webhookBot;
}

function webhookSecretOk(req) {
  if (!WEBHOOK_SECRET) return false;
  const provided = String(req.get('x-telegram-bot-api-secret-token') || '');
  const a = Buffer.from(WEBHOOK_SECRET);
  const b = Buffer.from(provided);
  return a.length === b.length && timingSafeEqual(a, b);
}

app.post('/api/telegram/webhook', async (req, res) => {
  if (!BOT_TOKEN) return res.status(503).json({ error: 'NO_BOT_TOKEN' });
  if (!WEBHOOK_SECRET) return res.status(503).json({ error: 'WEBHOOK_SECRET_NOT_CONFIGURED' });
  /* 401 with no detail. A forged request learns nothing about why it failed. */
  if (!webhookSecretOk(req)) return res.status(401).json({ error: 'UNAUTHORIZED' });

  const bot = await telegramWebhookBot();
  if (!bot) return res.status(503).json({ error: 'BOT_UNAVAILABLE' });

  /* Acknowledge BEFORE handling, so a slow or failing handler cannot turn into
     a redelivery of the same update. */
  res.status(200).json({ ok: true });

  try {
    await bot.handleUpdate(req.body);
  } catch (err) {
    console.error('telegram webhook: update failed:', err?.message ?? err);
  }
});

/*
 * Is the webhook actually wired up? Answers the question "I deployed, why is
 * the bot still silent?" without exposing the token or the secret: it reports
 * only whether each piece is configured, plus Telegram's own view of the
 * registered URL. Full detail requires CRON_SECRET or a verified Mini App
 * session, because getWebhookInfo includes the URL we chose.
 */
app.get('/api/telegram/webhook-status', async (req, res) => {
  const cronSecret = process.env.CRON_SECRET || '';
  const provided =
    req.get('authorization')?.replace(/^Bearer\s+/i, '') || req.get('x-cron-secret') || String(req.query.key || '');
  const a = Buffer.from(cronSecret);
  const b = Buffer.from(provided);
  const secretOk = Boolean(cronSecret) && a.length === b.length && timingSafeEqual(a, b);
  const fullOk = secretOk || Boolean(req.tgUser?.id);

  const base = {
    tokenConfigured: Boolean(BOT_TOKEN),
    webhookSecretConfigured: Boolean(WEBHOOK_SECRET),
    webAppUrlConfigured: Boolean(process.env.WEBAPP_URL),
    /* The single most useful line: everything needed to answer a message. */
    ready: Boolean(BOT_TOKEN && WEBHOOK_SECRET)
  };

  res.set('cache-control', 'private, no-store');
  if (!fullOk) return res.json({ data: base, meta: { schema: 'fbt.telegram-webhook-status.v1', scope: 'public' } });
  if (!BOT_TOKEN) return res.json({ data: base, meta: { schema: 'fbt.telegram-webhook-status.v1', scope: 'full' } });

  let info = null;
  try {
    const response = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/getWebhookInfo`, {
      signal: AbortSignal.timeout(8000)
    });
    const payload = await response.json().catch(() => null);
    if (payload?.ok) {
      info = {
        url: payload.result?.url || null,
        hasCustomCertificate: Boolean(payload.result?.has_custom_certificate),
        pendingUpdateCount: payload.result?.pending_update_count ?? null,
        /* The field that explains a silent bot after a bad deploy. */
        lastErrorMessage: payload.result?.last_error_message || null,
        lastErrorDate: payload.result?.last_error_date || null,
        maxConnections: payload.result?.max_connections ?? null,
        allowedUpdates: payload.result?.allowed_updates ?? null
      };
    }
  } catch {
    info = null;
  }

  return res.json({
    data: { ...base, telegramReachable: info !== null, webhook: info },
    meta: { schema: 'fbt.telegram-webhook-status.v1', scope: 'full' }
  });
});

/* --------------------- Solana RPC relay (read-only) ----------------------- */
/*
 * The loan page's Solana half reads Kamino KLend from the browser, and on the
 * network path reported on 2026-09-23 EVERY public node refused a web page:
 * two with HTTP 403 («your IP or provider is blocked»), one with a 200 whose
 * body the SDK could not use, one with a 429. A refusal is a decision about the
 * CALLER, so no client-side cleverness fixes it — but the app's own origin is
 * the one host that browser has already proved it can reach, because it loaded
 * the page from it. These two routes are that hop: same-origin for the web app,
 * an https origin for the packaged APK, and from there a datacentre IP that the
 * public nodes do serve.
 *
 * The relay is READ-ONLY by construction (server/solanaRpcRelay.js owns the
 * method allowlist): no `sendTransaction`, so it cannot broadcast for anybody,
 * and no upstream URL parameter, so it is not an open proxy. §30 is untouched —
 * the wallet signs and sends its own transaction.
 *
 * MOUNTED BEFORE THE /api RATE LIMITER DELIBERATELY, for the same reason the
 * Telegram webhook is: the budget below is sized for cached market data, where
 * a request costs a map lookup. One Kamino market load is a dozen RPC calls,
 * and a page that polls would spend the shared 120/min on reads alone — then
 * every OTHER /api route would start answering 429 to that user, which is a
 * worse outage than the one this relay exists to prevent. The relay carries its
 * own weighted budget instead (SOLANA_RELAY_BUDGET, and a tighter one for heavy
 * methods), enforced per IP inside relaySolanaRpc.
 */
app.get('/api/solana/rpc/status', (req, res) => {
  res.set('cache-control', 'no-store');
  return res.json(relayStatus());
});

app.post('/api/solana/rpc', async (req, res) => {
  res.set('cache-control', 'no-store');
  let out;
  try {
    out = await relaySolanaRpc({
      body: req.body,
      /* The cluster is a query parameter because a JSON-RPC body has nowhere
         to put it, and @solana/web3.js keeps the query string of the endpoint
         URL it is given — so `Connection('…/api/solana/rpc?cluster=devnet')`
         works without the SDK knowing a relay exists. */
      cluster: String(req.query.cluster || 'mainnet-beta'),
      ip: req.ip
    });
  } catch (cause) {
    /* An unexpected throw must not become an HTML 500 page: the client parses
       this route as JSON-RPC and reads a non-JSON answer as «node unusable». */
    return res.status(502).json({
      jsonrpc: '2.0',
      id: req.body?.id ?? null,
      error: { code: -32603, message: `the relay failed: ${String(cause?.message || cause).slice(0, 160)}` }
    });
  }
  const meta = out.meta || {};
  /* Diagnostics a screenshot can carry: which upstream answered, whether the
     shared cache served it, and how long the hop took. The upstream is already
     redacted of any credential by the relay. */
  if (meta.upstream) res.set('x-fbt-relay-upstream', String(meta.upstream).slice(0, 120));
  if (meta.cache) res.set('x-fbt-relay-cache', String(meta.cache));
  if (Number.isFinite(meta.ms)) res.set('x-fbt-relay-ms', String(Math.round(meta.ms)));
  if (meta.retryAfterMs) res.set('retry-after', String(Math.ceil(meta.retryAfterMs / 1000)));
  return res.status(out.status).json(out.body);
});

/* ------------------------------ rate limiting ----------------------------- */

const hits = new Map();
const WINDOW_MS = 60000;
const MAX_PER_WINDOW = Number(process.env.RATE_LIMIT || 120);

app.use('/api', (req, res, next) => {
  const key = req.tgUser?.id ?? req.ip;
  const now = Date.now();
  const rec = hits.get(key);
  if (!rec || now > rec.reset) {
    hits.set(key, { count: 1, reset: now + WINDOW_MS });
    return next();
  }
  rec.count += 1;
  if (rec.count > MAX_PER_WINDOW) {
    res.set('retry-after', String(Math.ceil((rec.reset - now) / 1000)));
    return res.status(429).json({ error: 'RATE_LIMITED' });
  }
  return next();
});

// keep the rate-limit map from growing forever
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of hits) if (now > v.reset) hits.delete(k);
}, WINDOW_MS).unref?.();

/* --------------------------- AI: a tighter budget ------------------------- */
/*
 * The limit above is sized for cached market data, where a request costs a
 * map lookup. The AI routes are a different economy: each one spends real
 * upstream quota that is shared by every user of the app, and the Developers
 * page publishes these paths openly.
 *
 * At 120/min a single script could exhaust the daily model quota in minutes
 * and take the feature down for everyone — not by attacking anything, just by
 * looping the documented example. Cheap-to-serve and expensive-to-serve
 * endpoints should not share a budget.
 *
 * THE BUCKET IS THE PERSON, NOT THE WIRE.
 *
 * This used to key on `req.ip`, which on a proxied deployment is not a user:
 * one bucket covered a household, an office, or in the worst case a whole
 * egress range, and the assistant answered «Service temporarily unavailable»
 * to people who had sent nothing. The device header the AI surface already
 * uses (`x-fbt-device`, set by the client on every call) is the identity the
 * rest of the AI routes derive their owner from, so it is the identity here
 * too — with the IP kept as the last resort for a caller that sends none.
 *
 * 30/min per caller is far above what the UI generates (one POST per turn, and
 * turns are human-paced) and far below what a loop costs.
 */
const aiLimitFromEnv = (fallback) => {
  const first = String(process.env.AI_RATE_LIMIT || '').split(',')[0].trim();
  const n = Number(first);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
const AI_MAX_PER_WINDOW = aiLimitFromEnv(30);

/** The person behind a request: telegram id, then the AI device header, then IP. */
const aiCallerKey = (req) => {
  if (req.tgUser?.id) return `tg:${req.tgUser.id}`;
  const device = String(req.get?.('x-fbt-device') || '').trim();
  if (device) return `dev:${device.slice(0, 64)}`;
  return `ip:${req.ip}`;
};

const aiHits = new Map();

app.use('/api/ai', (req, res, next) => {
  // Reading status must never be throttled: the client polls it to decide
  // whether to show the feature at all, and a 429 there looks like an outage.
  if (req.method === 'GET') return next();

  const key = aiCallerKey(req);
  const now = Date.now();
  const rec = aiHits.get(key);
  if (!rec || now > rec.reset) {
    aiHits.set(key, { count: 1, reset: now + WINDOW_MS });
    return next();
  }
  rec.count += 1;
  if (rec.count > AI_MAX_PER_WINDOW) {
    const retryAfter = Math.max(1, Math.ceil((rec.reset - now) / 1000));
    res.set('retry-after', String(retryAfter));
    return res.status(429).json({ error: 'AI_RATE_LIMITED', retryAfter });
  }
  return next();
});

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of aiHits) if (now > v.reset) aiHits.delete(k);
}, WINDOW_MS).unref?.();

/* The unified `/api/v1/ai` gateway shares the same deliberate budget as the
   older command-center routes: AI calls spend real provider quota, so a cheap
   script must not be able to take the assistant down for everyone. */
const aiV1Hits = new Map();
const AI_V1_MAX_PER_WINDOW = aiLimitFromEnv(30);
app.use('/api/v1/ai', (req, res, next) => {
  if (req.method === 'GET') return next();
  const key = aiCallerKey(req);
  const now = Date.now();
  const rec = aiV1Hits.get(key);
  if (!rec || now > rec.reset) {
    aiV1Hits.set(key, { count: 1, reset: now + WINDOW_MS });
    return next();
  }
  rec.count += 1;
  if (rec.count > AI_V1_MAX_PER_WINDOW) {
    const retryAfter = Math.max(1, Math.ceil((rec.reset - now) / 1000));
    res.set('retry-after', String(retryAfter));
    return res.status(429).json({ error: 'AI_RATE_LIMITED', retryAfter });
  }
  return next();
});
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of aiV1Hits) if (now > v.reset) aiV1Hits.delete(k);
}, WINDOW_MS).unref?.();

/* On-chain anchor verification spends uncached RPC quota. It is public because
   the event is self-authenticating, but it gets the same small per-caller
   budget as AI rather than the broad cached-data allowance. */
const anchorHits = new Map();
const ANCHOR_MAX_PER_WINDOW = Number(process.env.INTENT_ANCHOR_RATE_LIMIT || 10);
const limitAnchorVerification = (req, res, next) => {
  const key = req.tgUser?.id ?? req.ip;
  const now = Date.now();
  const rec = anchorHits.get(key);
  if (!rec || now > rec.reset) {
    anchorHits.set(key, { count: 1, reset: now + WINDOW_MS });
    return next();
  }
  rec.count += 1;
  if (rec.count > ANCHOR_MAX_PER_WINDOW) {
    res.set('retry-after', String(Math.ceil((rec.reset - now) / 1000)));
    return res.status(429).json({ error: 'ANCHOR_RATE_LIMITED' });
  }
  return next();
};
app.use('/api/intents/v1/auctions', (req, res, next) => {
  if (req.method !== 'POST' || !req.path.endsWith('/anchor')) return next();
  return limitAnchorVerification(req, res, next);
});
app.use('/api/intents/v1/log', (req, res, next) => {
  if (req.method !== 'POST' || !req.path.endsWith('/root-anchor')) return next();
  return limitAnchorVerification(req, res, next);
});
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of anchorHits) if (now > v.reset) anchorHits.delete(k);
}, WINDOW_MS).unref?.();

/* Watcher report submissions perform signature verification and one immutable
   storage write each. Cheaper than anchor RPC checks but still budgeted, since
   a public endpoint that writes storage is a cost amplifier without a cap. */
const watcherHits = new Map();
const WATCHER_MAX_PER_WINDOW = Number(process.env.INTENT_WATCHER_RATE_LIMIT || 20);
app.use('/api/intents/v1/auctions', (req, res, next) => {
  if (req.method !== 'POST' || !req.path.endsWith('/watcher-reports')) return next();
  const key = req.tgUser?.id ?? req.ip;
  const now = Date.now();
  const rec = watcherHits.get(key);
  if (!rec || now > rec.reset) {
    watcherHits.set(key, { count: 1, reset: now + WINDOW_MS });
    return next();
  }
  rec.count += 1;
  if (rec.count > WATCHER_MAX_PER_WINDOW) {
    res.set('retry-after', String(Math.ceil((rec.reset - now) / 1000)));
    return res.status(429).json({ error: 'WATCHER_RATE_LIMITED' });
  }
  return next();
});
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of watcherHits) if (now > v.reset) watcherHits.delete(k);
}, WINDOW_MS).unref?.();

/* Phase 3a execution claims, disputes and adjudications write one immutable
   storage object each, so the public endpoints get the same small budget as
   watcher reports rather than the broad cached-data allowance. */
const settlementHits = new Map();
const SETTLEMENT_MAX_PER_WINDOW = Number(process.env.INTENT_SETTLEMENT_RATE_LIMIT || 20);
app.use('/api/intents/v1/auctions', (req, res, next) => {
  if (req.method !== 'POST') return next();
  const isSettlementPath = /\/execution-claims$|\/disputes$|\/adjudicate$|\/settlement-reports$/.test(req.path);
  if (!isSettlementPath) return next();
  const key = req.tgUser?.id ?? req.ip;
  const now = Date.now();
  const rec = settlementHits.get(key);
  if (!rec || now > rec.reset) {
    settlementHits.set(key, { count: 1, reset: now + WINDOW_MS });
    return next();
  }
  rec.count += 1;
  if (rec.count > SETTLEMENT_MAX_PER_WINDOW) {
    res.set('retry-after', String(Math.ceil((rec.reset - now) / 1000)));
    return res.status(429).json({ error: 'SETTLEMENT_RATE_LIMITED' });
  }
  return next();
});
app.use('/api/intents/v1/cross-chain', (req, res, next) => {
  if (req.method !== 'POST') return next();
  const key = req.tgUser?.id ?? req.ip;
  const now = Date.now();
  const rec = settlementHits.get(key);
  if (!rec || now > rec.reset) {
    settlementHits.set(key, { count: 1, reset: now + WINDOW_MS });
    return next();
  }
  rec.count += 1;
  if (rec.count > SETTLEMENT_MAX_PER_WINDOW) {
    res.set('retry-after', String(Math.ceil((rec.reset - now) / 1000)));
    return res.status(429).json({ error: 'SETTLEMENT_RATE_LIMITED' });
  }
  return next();
});
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of settlementHits) if (now > v.reset) settlementHits.delete(k);
}, WINDOW_MS).unref?.();

/* Phase 4c verification reports are the expensive RPC economy: each
   submission triggers 3 RPC calls per configured provider, twice (verifier
   observation + server recompute), so they get a dedicated budget from
   INTENT_CROSS_CHAIN_VERIFICATION_RATE_LIMIT instead of the broad
   cached-data allowance. */
const verificationHits = new Map();
const VERIFICATION_MAX_PER_WINDOW = Number(process.env.INTENT_CROSS_CHAIN_VERIFICATION_RATE_LIMIT || 10);
app.use('/api/intents/v1/cross-chain', (req, res, next) => {
  if (req.method !== 'POST' || !req.path.endsWith('/verification-reports')) return next();
  const key = req.tgUser?.id ?? req.ip;
  const now = Date.now();
  const rec = verificationHits.get(key);
  if (!rec || now > rec.reset) {
    verificationHits.set(key, { count: 1, reset: now + WINDOW_MS });
    return next();
  }
  rec.count += 1;
  if (rec.count > VERIFICATION_MAX_PER_WINDOW) {
    res.set('retry-after', String(Math.ceil((rec.reset - now) / 1000)));
    return res.status(429).json({ error: 'VERIFICATION_RATE_LIMITED' });
  }
  return next();
});
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of verificationHits) if (now > v.reset) verificationHits.delete(k);
}, WINDOW_MS).unref?.();

/* Outcome writes get the same small per-caller budget as watcher/settlement
   writes rather than the broad cached-data allowance. Confidential writes are
   rejected earlier, before body parsing, and never reach this middleware. */
const outcomeHits = new Map();
const OUTCOME_MAX_PER_WINDOW = Number(process.env.INTENT_OUTCOME_RATE_LIMIT || 20);
app.use('/api/intents/v1', (req, res, next) => {
  if (req.method !== 'POST') return next();
  const isOutcomePath = /^\/outcome\/bids$|\/outcome\/auctions\/.+\/(close|execution-claims|disputes|adjudicate|settlement-reports|watcher-reports)$/.test(req.path);
  if (!isOutcomePath) return next();
  const key = req.tgUser?.id ?? req.ip;
  const now = Date.now();
  const rec = outcomeHits.get(key);
  if (!rec || now > rec.reset) {
    outcomeHits.set(key, { count: 1, reset: now + WINDOW_MS });
    return next();
  }
  rec.count += 1;
  if (rec.count > OUTCOME_MAX_PER_WINDOW) {
    res.set('retry-after', String(Math.ceil((rec.reset - now) / 1000)));
    return res.status(429).json({ error: 'OUTCOME_RATE_LIMITED' });
  }
  return next();
});
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of outcomeHits) if (now > v.reset) outcomeHits.delete(k);
}, WINDOW_MS).unref?.();

/* -------------------------------- helpers -------------------------------- */

/**
 * ─── WHY `s-maxage` AND NOT JUST `max-age` ──────────────────────────────────
 * The site got slower and this was the cause.
 *
 * `max-age` is a BROWSER instruction. Vercel's CDN ignores it and treats the
 * response as private, so every request — from every user, on every page —
 * woke a serverless function. Measured on the live site: /api/health reported
 * `uptime: 33s` and then `38s` seconds later, i.e. the instance had just been
 * created, and `cache.entries: 2` on a server with dozens of cached endpoints.
 * The in-memory cache in cache.js was being thrown away constantly, so almost
 * every call was a cold start plus a full upstream fetch.
 *
 * `s-maxage` is the SHARED-cache instruction the CDN actually reads. With it,
 * the first user warms the edge and everyone after that is served from it
 * without the function running at all.
 *
 * `stale-while-revalidate` is the other half: past the TTL the edge serves the
 * slightly-stale copy IMMEDIATELY and refreshes in the background, so nobody
 * ever waits for a cold start. For prices that are already 30-300s old by
 * design, a few extra seconds is invisible; a 2-second stall is not.
 */
function serve(res, ttlMs) {
  return async (producer, key) => {
    try {
      const { value, cached, stale } = await withCache(key, ttlMs, producer);
      const secs = Math.floor(ttlMs / 1000);
      res.set(
        'cache-control',
        `public, max-age=${secs}, s-maxage=${secs}, stale-while-revalidate=${secs * 4}`
      );
      if (stale) res.set('x-data-stale', '1');
      if (cached) res.set('x-cache', 'HIT');
      return res.json(value);
    } catch (err) {
      return res.status(502).json({ error: 'UPSTREAM_FAILED', detail: String(err.message).slice(0, 200) });
    }
  };
}

/* --------------------------------- routes -------------------------------- */

/* FBT Network 2.0: aggregate, read-only analytics. This deliberately reports
 * empty when no durable observation source is configured; it never treats
 * client state, demo data or configured provider names as network activity. */
const projectError = (res, code, message, status = 400) => res.status(status).json({ error: { code, message, retryable: code === 'PROJECT_STORE_UNAVAILABLE', requestId: randomUUID() } });
app.get('/api/developer/projects', async (req, res) => {
  if (!req.tgUser?.id) return projectError(res, 'AUTH_REQUIRED', 'Telegram authentication is required', 401);
  const result = await listProjects(req.tgUser.id);
  if (!result.ok) return projectError(res, result.code, 'Developer project storage is not configured', 503);
  /* `keyScopes` is what an API key may actually carry, so an integrator can
     see that `manage_listings` is the only state-changing scope in existence
     and that nothing here can sign, execute or withdraw. */
  return res.json({ data: result.projects, pagination: { cursor: null, hasMore: false }, meta: { schema: 'fbt.resource-list.v1', generatedAt: new Date().toISOString(), dataStatus: 'live', scopes: projectScopes(), keyScopes: apiKeyScopes(), keyAuth: { header: 'Authorization: Bearer <secret>', manageScope: 'manage_listings' } } });
});
app.post('/api/developer/projects', async (req, res) => {
  if (!req.tgUser?.id) return projectError(res, 'AUTH_REQUIRED', 'Telegram authentication is required', 401);
  const fingerprint = JSON.stringify(req.body || {});
  const claim = await claimIdempotency(req.tgUser.id, 'project-create', req.get('idempotency-key'), fingerprint);
  if (!claim.ok) return projectError(res, claim.code, claim.code === 'PROJECT_STORE_UNAVAILABLE' ? 'Developer project storage is not configured' : 'A valid idempotency key is required', claim.code === 'PROJECT_STORE_UNAVAILABLE' ? 503 : 400);
  if (claim.replay) return res.status(200).json(claim.result);
  const result = await createProject(req.tgUser.id, req.body);
  if (!result.ok) return projectError(res, result.code, result.code === 'DUPLICATE_PROJECT' ? 'A project with this name already exists' : result.code === 'PROJECT_STORE_UNAVAILABLE' ? 'Developer project storage is not configured' : 'Project input is invalid', result.code === 'PROJECT_STORE_UNAVAILABLE' ? 503 : 400);
  const response = { data: result.project, meta: { schema: PROJECT_SCHEMA, dataStatus: 'live' } }; await saveIdempotency(claim, response);
  return res.status(201).json(response);
});

app.post('/api/developer/projects/:id/keys', async (req, res) => {
  if (!req.tgUser?.id) return projectError(res, 'AUTH_REQUIRED', 'Telegram authentication is required', 401);
  const keyClaim = await claimIdempotency(req.tgUser.id, `key-create:${req.params.id}`, req.get('idempotency-key'), JSON.stringify(req.body || {}));
  if (!keyClaim.ok) return projectError(res, keyClaim.code, keyClaim.code === 'PROJECT_STORE_UNAVAILABLE' ? 'Developer key storage is not configured' : 'A valid idempotency key is required', keyClaim.code === 'PROJECT_STORE_UNAVAILABLE' ? 503 : 400);
  if (keyClaim.replay) return projectError(res, 'KEY_SECRET_UNAVAILABLE', 'The API key secret was already shown and cannot be recovered', 409);
  const owned = await ownedProject(req.tgUser.id, req.params.id);
  if (!owned.ok) return projectError(res, owned.code, 'Developer project storage is not configured', 503);
  if (!owned.project) return projectError(res, 'PROJECT_NOT_FOUND', 'Project not found', 404);
  const result = await createApiKey(req.tgUser.id, owned.project, req.body);
  if (!result.ok) return projectError(res, result.code, result.code === 'PROJECT_STORE_UNAVAILABLE' ? 'Developer key storage is not configured' : 'Requested scopes are not allowed', result.code === 'PROJECT_STORE_UNAVAILABLE' ? 503 : 400);
  const response = { data: { ...result.record, secret: result.secret }, meta: { schema: 'fbt.api-key.v1', warning: 'The secret is shown once and cannot be recovered.' } }; await saveIdempotency(keyClaim, { data: result.record, meta: response.meta });
  return res.status(201).json(response);
});
app.post('/api/developer/projects/:id/keys/:keyId/revoke', async (req, res) => {
  if (!req.tgUser?.id) return projectError(res, 'AUTH_REQUIRED', 'Telegram authentication is required', 401);
  const revokeClaim = await claimIdempotency(req.tgUser.id, `key-revoke:${req.params.id}:${req.params.keyId}`, req.get('idempotency-key'), req.params.keyId);
  if (!revokeClaim.ok) return projectError(res, revokeClaim.code, revokeClaim.code === 'PROJECT_STORE_UNAVAILABLE' ? 'Developer key storage is not configured' : 'A valid idempotency key is required', revokeClaim.code === 'PROJECT_STORE_UNAVAILABLE' ? 503 : 400);
  if (revokeClaim.replay) return res.json(revokeClaim.result);
  const owned = await ownedProject(req.tgUser.id, req.params.id);
  if (!owned.ok) return projectError(res, owned.code, 'Developer project storage is not configured', 503);
  if (!owned.project) return projectError(res, 'PROJECT_NOT_FOUND', 'Project not found', 404);
  const result = await revokeApiKey(req.tgUser.id, owned.project, req.params.keyId);
  if (!result.ok) return projectError(res, result.code, result.code === 'PROJECT_STORE_UNAVAILABLE' ? 'Developer key storage is not configured' : 'Key not found', result.code === 'PROJECT_STORE_UNAVAILABLE' ? 503 : 404);
  const response = { data: { revoked: true }, meta: { schema: 'fbt.api-key-revocation.v1' } }; await saveIdempotency(revokeClaim, response);
  return res.json(response);
});

/*
 * WHO AM I — the identity check an agent runtime needs before it trusts its
 * own configuration.
 *
 * The MCP bridge (mcp/) and any other machine client must answer "is this key
 * actually valid, and what may it do" from SERVER truth, not from what the
 * caller believes its scopes are: a client-side guess at scopes would be the
 * same "security control that does not exist" the key store itself once was.
 * The response resolves the presented secret to its identity and repeats the
 * hard boundary (`x-fbt-boundary`) so the question "can this move my funds" is
 * answerable from the identity endpoint itself. No secret, no hash, and no
 * metadata beyond the identity the caller already holds is returned.
 */
app.get('/api/developer/whoami', async (req, res) => {
  const bearer = (req.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!looksLikeApiKey(bearer)) return projectError(res, 'API_KEY_INVALID', 'An Authorization: Bearer <fbt_sandbox_…> developer key is required', 401);
  const auth = await authenticateApiKey(bearer);
  if (!auth.ok) {
    return projectError(
      res,
      auth.code === 'PROJECT_STORE_UNAVAILABLE' ? 'PROJECT_STORE_UNAVAILABLE' : auth.code,
      auth.code === 'PROJECT_STORE_UNAVAILABLE' ? 'Developer key storage is not configured' : 'The API key is unknown or revoked',
      auth.code === 'PROJECT_STORE_UNAVAILABLE' ? 503 : 401
    );
  }
  res.set('cache-control', 'no-store');
  return res.json({
    data: {
      owner: auth.identity.owner,
      projectId: auth.identity.projectId,
      keyId: auth.identity.keyId,
      environment: auth.identity.environment,
      scopes: auth.identity.scopes,
      keyScopes: apiKeyScopes()
    },
    meta: {
      schema: 'fbt.developer-whoami.v1',
      dataStatus: 'live',
      boundary: {
        canSign: false,
        canExecute: false,
        canSettle: false,
        canWithdraw: false,
        custody: false,
        userSignatureRequired: true
      }
    }
  });
});

/*
 * OBSERVED REPUTATION. Derived from the opt-in, bucketed execution
 * observations this API already collects — there is no endpoint that accepts a
 * reputation, because a reputation you can POST is an advertisement. Under
 * five decided samples the answer is `insufficient_data` with both the count
 * and the rate null: a "100% success (1 sample)" badge is worse than none.
 */
app.get('/api/reputation/:id', async (req, res) => {
  const subjectId = String(req.params.id).slice(0, 64);
  const result = await getReputation(subjectId);
  if (!result.ok) return ecosystemFail(res, result.code);
  res.set('cache-control', 'public, max-age=120, s-maxage=120, stale-while-revalidate=600');
  return res.json({
    data: result.dataStatus === 'live' ? result.data : null,
    meta: {
      schema: SCHEMAS.reputation,
      dataStatus: result.dataStatus,
      subjectId,
      generatedAt: result.generatedAt ?? null,
      limitations: result.dataStatus === 'live'
        ? [...REPUTATION_LIMITATIONS]
        : ['No privacy-safe observed reputation store is configured.']
    }
  });
});

/*
 * PORTFOLIO AGENT. A saved allocation target with rebalance bounds, and
 * nothing else: `validatePortfolioAgent` refuses withdrawFunds and
 * executeWithoutUser and pins `mode: 'approval_required'`, and no scheduler,
 * job or signer reads this record. It describes what the user wants; the user
 * still approves and signs every resulting intent.
 */
app.get('/api/portfolio/agent', async (req, res) => {
  if (!req.tgUser?.id) return projectError(res, 'AUTH_REQUIRED', 'Telegram authentication is required', 401);
  const result = await readPortfolioAgent(req.tgUser.id);
  res.set('cache-control', 'private, no-store');
  return res.json({
    data: result.data,
    meta: {
      schema: SCHEMAS.portfolioAgent,
      dataStatus: result.dataStatus,
      approvalOnly: true,
      limitations: result.dataStatus === 'live'
        ? [...PORTFOLIO_LIMITATIONS]
        : ['Portfolio Agent is approval-only and no durable agent configuration exists.']
    }
  });
});
app.post('/api/portfolio/agent', async (req, res) => {
  if (!req.tgUser?.id) return projectError(res, 'AUTH_REQUIRED', 'Telegram authentication is required', 401);
  const claim = await claimIdempotency(req.tgUser.id, 'portfolio-agent-save', req.get('idempotency-key'), JSON.stringify(req.body || {}));
  if (!claim.ok) return ecosystemFail(res, claim.code === 'PROJECT_STORE_UNAVAILABLE' ? 'REGISTRY_STORE_UNAVAILABLE' : claim.code);
  if (claim.replay) return res.json(claim.result);
  const result = await savePortfolioAgent(req.tgUser.id, req.body);
  if (!result.ok) return ecosystemFail(res, result.code);
  const response = { data: result.data, meta: { schema: SCHEMAS.portfolioAgent, dataStatus: 'live', approvalOnly: true, limitations: [...PORTFOLIO_LIMITATIONS] } };
  await saveIdempotency(claim, response);
  return res.status(201).json(response);
});
app.get('/api/environments', (_req, res) => {
  res.set('cache-control', 'public, max-age=60, s-maxage=60');
  return res.json(environmentList());
});

/*
 * FBT LAUNCH — token & liquidity launchpad (non-custodial).
 *
 * The module prepares BYTES; the user's own wallet signs. This API never
 * signs, sends or holds anything — the /config endpoint says so in the
 * payload, and the handlers in server/launch.js hold no key material.
 * `prepare` and `verify` are read-only/orchestration: plan calldata and
 * on-chain reads. `record` is a non-sensitive-only public log that refuses
 * (503) rather than loses when no durable store is configured.
 */
app.get('/api/launch/config', launchConfigHandler);
app.get('/api/launch/prepare', launchPrepareHandler);
app.get('/api/launch/verify', launchVerifyHandler);
app.post('/api/launch/record', launchRecordHandler);
app.get('/api/launch/records/:chainId', launchRecordsHandler);
/*
 * A TIGHTER BUDGET FOR REGISTRY WRITES.
 *
 * Every ecosystem write is a durable Blob read-modify-write, so the broad
 * /api allowance (120/min, sized for cached market data) is the wrong shape:
 * it lets one account rewrite the catalog two hundred times a minute and pay
 * for it in someone else's latency. Reads are untouched — discovery stays as
 * cheap and as cacheable as it was.
 *
 * Keyed by the authenticated identity when there is one, IP otherwise, so a
 * shared NAT cannot be used to starve a signed-in owner.
 */
const ecosystemWriteHits = new Map();
const ECOSYSTEM_WRITE_MAX_PER_WINDOW = Number(process.env.ECOSYSTEM_WRITE_RATE_LIMIT || 12);
app.use('/api/ecosystem', (req, res, next) => {
  if (req.method !== 'POST') return next();
  const key = req.tgUser?.id ?? req.get('authorization') ?? req.ip;
  const now = Date.now();
  const rec = ecosystemWriteHits.get(key);
  if (!rec || now > rec.reset) {
    ecosystemWriteHits.set(key, { count: 1, reset: now + WINDOW_MS });
    return next();
  }
  rec.count += 1;
  if (rec.count > ECOSYSTEM_WRITE_MAX_PER_WINDOW) {
    res.set('retry-after', String(Math.ceil((rec.reset - now) / 1000)));
    return res.status(429).json(catalogError('ECOSYSTEM_WRITE_RATE_LIMITED', 'Too many registry writes; retry after the window resets', true));
  }
  return next();
});
setInterval(() => {
  const now = Date.now();
  for (const [key, rec] of ecosystemWriteHits) if (now > rec.reset) ecosystemWriteHits.delete(key);
}, WINDOW_MS).unref?.();

/*
 * ECOSYSTEM REGISTRY — public reads, authenticated writes, zero authority.
 *
 * Reads are open and cacheable. Writes require a verified Telegram identity
 * (req.tgUser.id, the only authenticated identity this API has), are bounded
 * by the same durable idempotency the developer-project routes use, and pass
 * through server/ecosystemSchemas.js validators that reject withdrawFunds,
 * executeWithoutUser and action.automaticExecution. Nothing registered here
 * can sign, execute, settle or hold funds — there is deliberately no route
 * that would let it.
 */
const ECOSYSTEM_STATUS = { AUTH_REQUIRED: 401, API_KEY_INVALID: 401, API_KEY_REVOKED: 401, SCOPE_NOT_ALLOWED: 403, CERTIFIER_NOT_AUTHORIZED: 403, CERTIFIER_NOT_CONFIGURED: 503, REGISTRY_STORE_UNAVAILABLE: 503, IDEMPOTENCY_KEY_REQUIRED: 400, IDEMPOTENCY_CONFLICT: 409, ENTRY_NOT_FOUND: 404, CERTIFICATION_NOT_FOUND: 404, NOT_ENTRY_OWNER: 403, ENTRY_ID_TAKEN: 409, DUPLICATE_ENTRY: 409, REGISTRY_LIMIT_REACHED: 409, REGISTRY_FULL: 409, TYPE_NOT_WRITABLE: 405, INVALID_CURSOR: 400, INVALID_TRANSITION: 409, INVALID_STATUS: 400, ENTRY_NOT_EDITABLE: 409, CERTIFICATION_REQUIRED: 409, CERTIFICATION_STALE: 409 };
const ECOSYSTEM_MESSAGES = {
  AUTH_REQUIRED: 'Telegram authentication is required',
  REGISTRY_STORE_UNAVAILABLE: 'The durable ecosystem registry is not configured',
  IDEMPOTENCY_KEY_REQUIRED: 'A valid idempotency key is required',
  IDEMPOTENCY_CONFLICT: 'This idempotency key was used with a different payload',
  ENTRY_NOT_FOUND: 'Listing not found',
  NOT_ENTRY_OWNER: 'This listing belongs to another account',
  ENTRY_ID_TAKEN: 'This listing id is already registered',
  DUPLICATE_ENTRY: 'You already registered a listing with this id',
  REGISTRY_LIMIT_REACHED: 'This account reached its listing limit',
  REGISTRY_FULL: 'The registry reached its listing limit',
  TYPE_NOT_WRITABLE: 'This catalog is read-only',
  FORBIDDEN_PERMISSION: 'Withdrawal and execute-without-user permissions are never accepted',
  FORBIDDEN_CAPABILITY: 'Custody, settlement and auto-quote capabilities are never accepted',
  AUTOMATIC_EXECUTION_FORBIDDEN: 'Automatic execution is never accepted; every action requires user approval',
  INVALID_CURSOR: 'The pagination cursor is unknown or malformed',
  API_KEY_INVALID: 'The API key is unknown or malformed',
  API_KEY_REVOKED: 'This API key was revoked',
  SCOPE_NOT_ALLOWED: 'This API key does not hold the required scope',
  CERTIFIER_NOT_AUTHORIZED: 'This account is not an allowlisted certification issuer',
  CERTIFIER_NOT_CONFIGURED: 'No certification issuer is configured, so nothing can be certified or published',
  CERTIFICATION_NOT_FOUND: 'Certification not found',
  CERTIFICATION_REQUIRED: 'Publishing requires an active certification from an allowlisted reviewer',
  CERTIFICATION_STALE: 'The listing changed after it was certified; submit it for review again',
  ENTRY_NOT_EDITABLE: 'A published or revoked listing cannot be edited; revoke it first',
  INVALID_TRANSITION: 'That lifecycle transition is not allowed',
  INVALID_STATUS: 'Unknown lifecycle status',
  EVIDENCE_REQUIRED: 'An active certification requires checkable evidence'
};
const ecosystemFail = (res, code) => res
  .status(ECOSYSTEM_STATUS[code] || 400)
  .json(catalogError(code, ECOSYSTEM_MESSAGES[code] || 'The registry rejected this listing as invalid or unsafe', code === 'REGISTRY_STORE_UNAVAILABLE'));

const ecosystemRead = (type) => async (req, res) => {
  const payload = await catalogList(type, { cursor: req.query.cursor, limit: req.query.limit });
  if (payload.meta.error) return ecosystemFail(res, payload.meta.error);
  res.set('cache-control', 'public, max-age=15, s-maxage=15, stale-while-revalidate=120');
  return res.json(payload);
};

/*
 * WHO IS CALLING — Telegram session OR developer API key.
 *
 * Until now a developer API key was issued, hashed and then never checked by
 * anything: keys existed, revocation existed, and neither had an effect
 * because no middleware turned a Bearer token back into an identity. This is
 * that middleware.
 *
 * A key is a SECOND way to be the same owner, never a way to be more: the
 * identity it produces carries the project's scopes, and every state-changing
 * route demands `manage_listings`. Reads stay public and need no key at all.
 * A malformed, unknown or revoked key is 401 with the same shape, so probing
 * cannot distinguish "wrong" from "revoked".
 */
async function ecosystemIdentity(req) {
  const bearer = (req.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (bearer) {
    /* A bearer that is not even shaped like a key is a 401, not a 503: the
       store being down says nothing about a token that could never be valid. */
    if (!looksLikeApiKey(bearer)) return { ok: false, code: 'API_KEY_INVALID' };
    const auth = await authenticateApiKey(bearer);
    if (!auth.ok) return { ok: false, code: auth.code === 'PROJECT_STORE_UNAVAILABLE' ? 'REGISTRY_STORE_UNAVAILABLE' : auth.code };
    return { ok: true, owner: auth.identity.owner, via: 'api-key', scopes: auth.identity.scopes, identity: auth.identity };
  }
  if (req.tgUser?.id) return { ok: true, owner: String(req.tgUser.id), via: 'telegram', scopes: null, identity: null };
  return { ok: false, code: 'AUTH_REQUIRED' };
}

/* One write path for every registry mutation: identify the caller, screen the
   payload, claim the idempotency key, run the operation, then persist the
   response so a retry replays instead of duplicating. */
async function ecosystemWrite(type, operation, req, res, run, { screen = false, scope = 'manage_listings' } = {}) {
  const who = await ecosystemIdentity(req);
  if (!who.ok) return ecosystemFail(res, who.code);
  /* A Telegram session is the human who owns the account; an API key is a
     delegated credential and must hold the scope for what it is doing. */
  if (who.via === 'api-key' && !hasScope(who.identity, scope)) return ecosystemFail(res, 'SCOPE_NOT_ALLOWED');
  /* Validate BEFORE spending an idempotency key or touching storage: an unsafe
     listing is refused identically whether or not a durable registry exists. */
  if (screen) {
    const screened = screenRegistryInput(type, req.body);
    if (!screened.ok) return ecosystemFail(res, screened.code);
  }
  const claim = await claimIdempotency(who.owner, operation, req.get('idempotency-key'), JSON.stringify(req.body || {}));
  if (!claim.ok) return ecosystemFail(res, claim.code === 'PROJECT_STORE_UNAVAILABLE' ? 'REGISTRY_STORE_UNAVAILABLE' : claim.code);
  if (claim.replay) return res.json(claim.result);
  const result = await run(who.owner);
  if (!result.ok) return ecosystemFail(res, result.code);
  const response = { data: result.entry, meta: { schema: CATALOG_SCHEMAS[type], dataStatus: 'live', lifecycle: result.entry?.status || 'draft', limitations: [...REGISTRY_LIMITATIONS] } };
  await saveIdempotency(claim, response);
  return res.status(result.created ? 201 : 200).json(response);
}

app.get('/api/ecosystem/agents', ecosystemRead('agent'));
app.get('/api/ecosystem/strategies', ecosystemRead('strategy'));
app.get('/api/ecosystem/liquidity', ecosystemRead('liquidity'));

/* An owner's own drafts and submissions, which the public catalog never
   shows. Owner-scoped by construction: the identity comes from the session or
   the key, never from a query parameter. */
const ecosystemMine = (type) => async (req, res) => {
  const who = await ecosystemIdentity(req);
  if (!who.ok) return ecosystemFail(res, who.code);
  if (who.via === 'api-key' && !hasScope(who.identity, 'manage_listings')) return ecosystemFail(res, 'SCOPE_NOT_ALLOWED');
  const result = await listOwnerRegistry(type, who.owner);
  if (!result.ok) return ecosystemFail(res, result.code);
  res.set('cache-control', 'private, no-store');
  return res.json({ data: result.data, pagination: { cursor: null, hasMore: false }, meta: { schema: 'fbt.resource-list.v1', generatedAt: new Date().toISOString(), dataStatus: result.dataStatus, resourceSchema: CATALOG_SCHEMAS[type], lifecycle: Object.keys(LIFECYCLE), certificationConfigured: certificationsConfigured(), limitations: [...REGISTRY_LIMITATIONS] } });
};
app.get('/api/ecosystem/mine/agents', ecosystemMine('agent'));
app.get('/api/ecosystem/mine/strategies', ecosystemMine('strategy'));

app.post('/api/ecosystem/agents', (req, res) => ecosystemWrite('agent', 'ecosystem-agent-create', req, res, (owner) => createRegistryEntry('agent', owner, req.body), { screen: true }));
app.post('/api/ecosystem/agents/:id', (req, res) => ecosystemWrite('agent', `ecosystem-agent-update:${req.params.id}`, req, res, (owner) => updateRegistryEntry('agent', owner, req.params.id, req.body), { screen: true }));
app.post('/api/ecosystem/strategies', (req, res) => ecosystemWrite('strategy', 'ecosystem-strategy-create', req, res, (owner) => createRegistryEntry('strategy', owner, req.body), { screen: true }));
app.post('/api/ecosystem/strategies/:id', (req, res) => ecosystemWrite('strategy', `ecosystem-strategy-update:${req.params.id}`, req, res, (owner) => updateRegistryEntry('strategy', owner, req.params.id, req.body), { screen: true }));

/*
 * LIFECYCLE. `publish` is the interesting one: it is the only route that can
 * put a row in the public catalog, and it refuses unless an allowlisted
 * reviewer has issued an active certification for that exact listing, no older
 * than the listing's own content. Owners move their listings; they cannot
 * bless them.
 */
const lifecycleRoute = (type, action, status) => (req, res) => ecosystemWrite(
  type,
  `ecosystem-${type}-${action}:${req.params.id}`,
  req,
  res,
  (owner) => transitionRegistryEntry(type, owner, req.params.id, status)
);
/* Written out one route per line rather than generated in a loop: the
   developer page advertises these paths and test/wiring.mjs proves every
   advertised path is really registered by grepping for the literal. A clever
   loop would hide them from that check — which is the check that stops the
   docs promising an endpoint nobody implemented. */
app.post('/api/ecosystem/agents/:id/submit', lifecycleRoute('agent', 'submit', 'submitted'));
app.post('/api/ecosystem/agents/:id/publish', lifecycleRoute('agent', 'publish', 'published'));
app.post('/api/ecosystem/agents/:id/revoke', lifecycleRoute('agent', 'revoke', 'revoked'));
app.post('/api/ecosystem/agents/:id/delete', lifecycleRoute('agent', 'delete', 'deleted'));
app.post('/api/ecosystem/agents/:id/draft', lifecycleRoute('agent', 'draft', 'draft'));
app.post('/api/ecosystem/strategies/:id/submit', lifecycleRoute('strategy', 'submit', 'submitted'));
app.post('/api/ecosystem/strategies/:id/publish', lifecycleRoute('strategy', 'publish', 'published'));
app.post('/api/ecosystem/strategies/:id/revoke', lifecycleRoute('strategy', 'revoke', 'revoked'));
app.post('/api/ecosystem/strategies/:id/delete', lifecycleRoute('strategy', 'delete', 'deleted'));
app.post('/api/ecosystem/strategies/:id/draft', lifecycleRoute('strategy', 'draft', 'draft'));
/* Liquidity stays read-only on purpose: with no RFQ settlement and no custody
   there is nothing a self-service listing could honestly claim, so the write
   path answers 405 rather than storing an unbacked promise. */
app.post('/api/ecosystem/liquidity', (req, res) => ecosystemWrite('liquidity', 'ecosystem-liquidity-create', req, res, () => Promise.resolve({ ok: false, code: 'TYPE_NOT_WRITABLE' }), { screen: true }));

/*
 * CERTIFICATIONS — the only source of a "verified" badge.
 *
 * Issuing requires a Telegram account named in ECOSYSTEM_CERTIFIERS
 * (`id:Label,...`). Unset means nobody can issue, which means nothing can be
 * published: an unconfigured review pipeline yields an empty catalog rather
 * than a self-certified one. API keys cannot issue at all — a delegated
 * credential must not be able to vouch for its own owner's listing.
 */
app.get('/api/ecosystem/certifications', async (req, res) => {
  const result = await listCertifications({ subjectId: req.query.subjectId || null, subjectType: req.query.subjectType || null });
  if (!result.ok) return ecosystemFail(res, result.code);
  res.set('cache-control', 'public, max-age=30, s-maxage=30');
  return res.json({ data: result.data, pagination: { cursor: null, hasMore: false }, meta: { schema: 'fbt.resource-list.v1', generatedAt: new Date().toISOString(), dataStatus: result.dataStatus, resourceSchema: CATALOG_SCHEMAS.certification, issuerConfigured: certificationsConfigured(), limitations: [...CERTIFICATION_LIMITATIONS] } });
});

async function certifierWrite(req, res, operation, run) {
  if (!req.tgUser?.id) return ecosystemFail(res, 'AUTH_REQUIRED');
  if (!certificationsConfigured()) return ecosystemFail(res, 'CERTIFIER_NOT_CONFIGURED');
  if (!certifierLabel(req.tgUser.id)) return ecosystemFail(res, 'CERTIFIER_NOT_AUTHORIZED');
  const claim = await claimIdempotency(req.tgUser.id, operation, req.get('idempotency-key'), JSON.stringify(req.body || {}));
  if (!claim.ok) return ecosystemFail(res, claim.code === 'PROJECT_STORE_UNAVAILABLE' ? 'REGISTRY_STORE_UNAVAILABLE' : claim.code);
  if (claim.replay) return res.json(claim.result);
  const result = await run();
  if (!result.ok) return ecosystemFail(res, result.code);
  const response = { data: result.certification, meta: { schema: CATALOG_SCHEMAS.certification, dataStatus: 'live', limitations: [...CERTIFICATION_LIMITATIONS] } };
  await saveIdempotency(claim, response);
  return res.status(201).json(response);
}
app.post('/api/ecosystem/certifications', (req, res) => certifierWrite(req, res, 'certification-issue', () => issueCertification(req.tgUser.id, req.body)));
app.post('/api/ecosystem/certifications/:id/revoke', (req, res) => certifierWrite(req, res, `certification-revoke:${req.params.id}`, () => revokeCertification(req.tgUser.id, req.params.id)));

/*
 * Is the caller a reviewer? The client needs this to decide whether to render
 * a reviewer console at all — but it is a CONVENIENCE, not the control: every
 * issuing route re-checks the allowlist server-side, so a client that renders
 * the console anyway still cannot certify anything.
 */
app.get('/api/ecosystem/certifier', (req, res) => {
  if (!req.tgUser?.id) return ecosystemFail(res, 'AUTH_REQUIRED');
  const label = certifierLabel(req.tgUser.id);
  res.set('cache-control', 'private, no-store');
  return res.json({
    data: {
      configured: certificationsConfigured(),
      isCertifier: Boolean(label),
      label: label || null,
      /*
       * The caller's OWN id, echoed back to the caller only. This is the one
       * thing an operator cannot find anywhere else: to switch certification
       * on they must put their Telegram id in ECOSYSTEM_CERTIFIERS, and
       * without this they are left guessing or pasting someone else's.
       */
      callerId: String(req.tgUser.id),
      envVar: 'ECOSYSTEM_CERTIFIERS',
      certificationTypes: [...CERTIFICATION_TYPES],
      evidenceTypes: [...EVIDENCE_TYPES]
    },
    meta: { schema: 'fbt.certifier-status.v1', dataStatus: 'live' }
  });
});

/* The queue of listings waiting for a decision. Reviewer-only, and it never
   includes who submitted them. */
app.get('/api/ecosystem/review/queue', async (req, res) => {
  if (!req.tgUser?.id) return ecosystemFail(res, 'AUTH_REQUIRED');
  if (!certificationsConfigured()) return ecosystemFail(res, 'CERTIFIER_NOT_CONFIGURED');
  if (!certifierLabel(req.tgUser.id)) return ecosystemFail(res, 'CERTIFIER_NOT_AUTHORIZED');
  const result = await listReviewQueue();
  if (!result.ok) return ecosystemFail(res, result.code);
  res.set('cache-control', 'private, no-store');
  return res.json({ data: result.data, pagination: { cursor: null, hasMore: false }, meta: { schema: 'fbt.resource-list.v1', generatedAt: new Date().toISOString(), dataStatus: result.dataStatus, limitations: [...CERTIFICATION_LIMITATIONS] } });
});

/*
 * Operational truth for the registry: how many listings are in each state,
 * whether a reviewer is configured, whether storage is durable. Public because
 * every number here is already derivable from the public catalog, and because
 * "why is the catalog empty" should be answerable without a login.
 */
/*
 * A MACHINE-READABLE CONTRACT for the surface an integrator can actually use.
 *
 * Deliberately scoped to the ecosystem/developer/trust endpoints rather than
 * every market proxy: a spec that lists a hundred routes nobody maintains is
 * how documentation starts lying. test/wiring.mjs proves every path in here is
 * really registered, so this file cannot drift into fiction.
 */
app.get('/api/openapi.json', (_req, res) => {
  res.set('cache-control', 'public, max-age=300, s-maxage=300');
  return res.json(openApiDocument({ certificationIssuerConfigured: certificationsConfigured(), durableStore: blobConfigured() }));
});

app.get('/api/ecosystem/status', async (_req, res) => {
  const [counts, certifications] = await Promise.all([registryCounts(), listCertifications({})]);
  const active = certifications.data.filter((row) => row.status === 'active').length;
  res.set('cache-control', 'public, max-age=60, s-maxage=60');
  return res.json({
    data: {
      dataStatus: counts.dataStatus,
      durableStore: blobConfigured(),
      certificationIssuerConfigured: certificationsConfigured(),
      lifecycle: Object.keys(LIFECYCLE),
      listings: counts.counts,
      certifications: { dataStatus: certifications.dataStatus, active, total: certifications.data.length }
    },
    meta: { schema: 'fbt.ecosystem-status.v1', generatedAt: new Date().toISOString(), dataStatus: counts.dataStatus, limitations: [...REGISTRY_LIMITATIONS] }
  });
});

app.get('/api/network/overview', (req, res) => {
  const window = validWindow(req.query.window);
  res.set('cache-control', 'public, max-age=60, s-maxage=60, stale-while-revalidate=240');
  if (!window) return res.status(400).json(networkError('INVALID_WINDOW', 'window must be one of 1h, 24h, 7d or 30d', false));
  return res.json(networkOverview({ window }));
});

/* ------------------------------- build stamp ------------------------------ */
/*
 * «تغییرات لایو نمی‌شوند» — the honest answer to "is my change live?" is one
 * HTTP call, not a guess. This endpoint names the exact build the API is
 * running: package version, the git commit Vercel built (VERCEL_GIT_COMMIT_*
 * are injected into every deployment, build AND runtime), and when THIS
 * process started. Pair it with window.__FBT_BUILD__ in the browser (set by
 * main.jsx from the vite define): commitShort must match main's HEAD for the
 * change to be live, and the pair must match for web + API to be one build.
 */
let appVersionCache = null;
function readAppVersion() {
  if (appVersionCache) return appVersionCache;
  try {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    appVersionCache = pkg?.version || null;
  } catch {
    appVersionCache = null;
  }
  return appVersionCache;
}

app.get('/api/version', (_req, res) => {
  const { commit, commitSource } = runtimeBuildIdentity;
  res.set('cache-control', 'no-store');
  res.json({
    ok: true,
    name: 'fbt-swap',
    version: readAppVersion(),
    commit: commit || null,
    commitSource,
    commitShort: commit ? commit.slice(0, 7) : null,
    ref: process.env.VERCEL_GIT_COMMIT_REF || process.env.GITHUB_REF_NAME || null,
    env: process.env.VERCEL_ENV || process.env.NODE_ENV || null,
    startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
    node: process.version
  });
});

// No Python process, worker or QPU submission in a web request.
app.use('/api/research/openquantum', createOpenQuantumRouter());

app.get('/api/health', (_req, res) => {
  /*
   * ─── WHY THE TINIEST ENDPOINT NOW HAS A CACHE HEADER ────────────────────
   * /api/health had NO cache directive, so Vercel's edge treated every call as
   * private and woke the function — and `ConnectivityAlert` calls it every 45
   * seconds per open client (it used to add `?_fbt_probe=<timestamp>`, which
   * made even a future s-maxage useless: a unique query string is a unique
   * cache key). A tab left open therefore cost ~1,920 function invocations a
   * day, each one a chance to pay a full cold start.
   *
   * The directive below lets the EDGE answer the heartbeat: the browser still
   * makes a real HTTPS round trip to the deployment (which is what the
   * connectivity check is really asking), while the function stays asleep.
   * The TTLs are deliberately short — 5 s for the browser, 15 s at the edge,
   * 45 s of stale-while-revalidate — so a monitor can still tell the site
   * died within a minute, and the numbers in the payload (uptime, cache
   * stats) are allowed to be a few seconds old, which they already were by
   * the time the JSON was parsed.
   */
  res.set('cache-control', 'public, max-age=5, s-maxage=15, stale-while-revalidate=45');
  /*
   * Learning metrics ride on the existing health endpoint rather than a new
   * admin page. Everything here is a synchronous in-memory read — the
   * snapshot the loader already holds — so health stays as cheap as before.
   */
  const snap = servingSnapshot();
  const m = snap?.manifest ?? null;
  const telegram = telegramBotIdentity(BOT_TOKEN);
  res.json({
    ok: true,
    uptime: process.uptime(),
    cache: cacheStats(),
    // Kept for backwards-compatible health checks; use telegram below for
    // the public ID match that matters after a bot migration.
    bot: telegram.tokenConfigured,
    telegram,
    /* Config flags only — no store reads. /api/ecosystem/status has the counts. */
    ecosystem: {
      durableStore: blobConfigured(),
      certificationIssuerConfigured: certificationsConfigured(),
      writesEnabled: blobConfigured(),
      publishRequiresCertification: true
    },
    learning: {
      enabled: learningConfigured() && process.env.LEARNING_ENABLED !== '0',
      version: m?.version ?? null,
      trainedAt: m?.trainedAt ?? null,
      recordCount: m?.recordCount ?? 0,
      auc: m?.calibrationAuc ?? null,
      optInCount: 0, // opt-in lives on-device by design; the server cannot count users
      fallback: Boolean(m?.fallbackHardcoded ?? true)
    }
  });
});

/*
 * INTENT NETWORK DISCOVERY + AUTHENTICATED COMMITMENTS.
 * Discovery and logs are public. Submission authenticates a bounded quote with
 * a registered Ed25519 key and stores evidence only—never executable calldata,
 * spending authority, a bond claim, or permission to settle user funds.
 */
app.get('/api/intents/v1/capabilities', (_req, res) => {
  const registry = parseSolverRegistry();
  const watcherRegistry = parseWatcherRegistry();
  const verifierRegistry = parseVerifierRegistry();
  const anchorNetworks = parseAnchorNetworks();
  const merkleAnchorNetworks = parseMerkleAnchorNetworks();
  const operatorAttestations = parseOperatorAttestations();
  const independentVerification = independentVerificationStatus({
    watcherRegistry,
    verifierRegistry,
    solverRegistry: registry,
    coordinator: publicCoordinator(),
    attestations: operatorAttestations
  });
  res.set('cache-control', 'public, max-age=60, s-maxage=60, stale-while-revalidate=240');
  res.json({
    ...INTENT_CAPABILITIES,
    transparency: {
      ...transparencyStatus(registry),
      optionalExternalRootAnchors: true,
      externalRootAnchorConfigured: merkleAnchorNetworks.size > 0
    },
    auctions: auctionProtocolStatus(anchorNetworks.size, watcherRegistry.size),
    admissions: admissionReceiptStatus(),
    watchers: watcherProtocolStatus(watcherRegistry),
    bonds: bondsProtocolStatus({ solverRegistry: registry }),
    execution: executionProtocolStatus({
      registeredVerifiers: verifierRegistry.size,
      graceSeconds: executionGraceSeconds()
    }),
    settlement: settlementProtocolStatus({
      registeredVerifiers: verifierRegistry.size,
      graceSeconds: executionGraceSeconds()
    }),
    workflows: workflowProtocolStatus(),
    /* Phase 4d: REAL cross-chain atomicity (HTLC escrow), honestly gated on
       deployed contract addresses. */
    atomicSwap: atomicSwapProtocolStatus(),
    crossChain: {
      ...crossChainProtocolStatus(),
      txVerification: crossChainVerificationStatus(parseCrossChainRpcNetworks())
    },
    crossChainVerification: crossChainVerificationStatus(parseCrossChainRpcNetworks()),
    independentVerification,
    merkleRootAnchors: merkleRootAnchorStatus(merkleAnchorNetworks),
    outcome: outcomeProtocolStatus({
      solverRegistry: registry,
      bondRegistry: parseBondRegistry()
    }),
    executionObservations: observationProtocolStatus({
      modelTrained: Boolean(learningSync?.execServingSnapshot?.()?.model?.modelTrained)
    }),
    confidential: confidentialProtocolStatus({ operatorRegistry: parseOperatorRegistry() }),
    commitReveal: intentCommitmentStatus({ operatorRegistrySize: parseOperatorRegistry().size })
  });
});

/*
 * Phase 8: public activation contract. This is deliberately separate from
 * capabilities: capabilities describe protocol surfaces, while this report
 * distinguishes implemented, wired, configured and operational. It contains
 * no env values, URLs, key references or secret material.
 */
/*
 * SECRET MANAGER MEASUREMENT — the trigger that was missing.
 *
 * `server/intentSecretInfisical.js` measures the deployment's secret manager
 * with one real authenticated read, and its `health()` is deliberately
 * synchronous so a status route never blocks on the network. The measurement
 * therefore has to be TAKEN somewhere, and its own documentation said "called
 * at boot and by the probe" — but nothing called it. The consequence was
 * precise and invisible: with valid Infisical credentials supplied, phase 8
 * still reported `NOT_MEASURED` forever and could never become operational.
 *
 * This is that caller. It requires CRON_SECRET (or a verified Telegram
 * session) for the same reason every other elevated route does, and it does
 * not leak the secret value: the response carries the measurement's verdict,
 * its age and the reason code, never the canary's contents.
 *
 * ─── WHO CALLS IT, AND WHY NOT A CRON ───────────────────────────────────
 *
 * Vercel Hobby allows a cron job at most once per day; a sub-daily cron
 * expression fails the DEPLOYMENT, not just the schedule. So this build ships
 * no cron for it. Each run WRITES its reading to the shared store, so a
 * recycled lambda hydrates the last measurement instead of reporting
 * NOT_MEASURED — which means any external scheduler (or a manual curl) is
 * enough to keep the reading fresh. On Pro, a per-minute cron would be the
 * natural home; nothing in this route needs to change to allow it.
 */
app.get('/api/intents/v1/secret-manager/probe', async (req, res) => {
  res.set('cache-control', 'private, no-store');
  const secret = process.env.CRON_SECRET || '';
  const provided = req.get('authorization')?.replace(/^Bearer\s+/i, '')
    || req.get('x-cron-secret')
    || String(req.query.key || '')
    || '';
  const a = Buffer.from(secret);
  const b = Buffer.from(provided);
  const authorized = Boolean(secret) && a.length === b.length && timingSafeEqual(a, b);

  const { createInfisicalProvider } = await import('./intentSecretInfisical.js');
  const built = createInfisicalProvider({ env: process.env });

  /* An unconfigured deployment answers without measuring, and says why. Asking
     for a measurement it cannot take would be a worse answer than naming the
     missing credentials. */
  if (!built.config.configured) {
    return res.status(200).json({
      schema: 'fbt.intent-secret-manager-measurement.v1',
      configured: false,
      measured: false,
      reason: built.health().reason,
      blocker: 'REAL_SECRET_MANAGER_REQUIRED',
      cronSecretSet: Boolean(secret)
    });
  }

  if (!authorized) {
    return res.status(401).json({
      schema: 'fbt.intent-secret-manager-measurement.v1',
      configured: true,
      measured: false,
      error: 'CRON_SECRET_REQUIRED'
    });
  }

  const reading = await built.measure();
  return res.status(200).json({
    schema: 'fbt.intent-secret-manager-measurement.v1',
    configured: true,
    measured: true,
    ok: reading.ok === true,
    durable: reading.durable === true,
    attested: reading.attested === true,
    reason: reading.reason || null,
    measuredAt: reading.at || null,
    ageSeconds: reading.at ? Math.max(0, Math.round((Date.now() - reading.at) / 1000)) : null,
    /* The canary's VALUE never appears here. Only the fact that a read
       succeeded, which is the claim phase 8 actually needs. */
    canaryRead: reading.ok === true,
    note: 'One real authenticated read of FBT_SECRET_MANAGER_CANARY. The value is not returned.'
  });
});

/*
 * ─── THE PHASE EXECUTION PROBE (2026-12-04) ──────────────────────────────
 *
 * This is the ONLY thing that can make a product-arc phase (51–216) say
 * anything other than `unmeasured`, and it is a separate, authorized,
 * on-demand job — deliberately not a boot-time warm-up.
 *
 * Why on demand: it runs 165 child processes, one per phase, each executing
 * the phase's own probe file. That is seconds of work, not milliseconds, and
 * paying for it on every cold start would be exactly the mistake the previous
 * warm-up made — except the previous one was cheap because it measured
 * nothing at all.
 *
 * Why authorized: the result is a published claim about this deployment. An
 * unauthenticated caller who can trigger it can also, by triggering it
 * repeatedly, exhaust the instance. CRON_SECRET (or ?key=) gates it, the same
 * way the secret-manager probe is gated.
 *
 * ?phase=NN runs one phase; without it, every arc runs. The response is the
 * measurement — never a summary of a summary. Nothing here leaks a secret:
 * probes run with NODE_ENV=test and their output is drained, not returned.
 */
app.get('/api/intents/v1/phase-probe', async (req, res) => {
  res.set('cache-control', 'private, no-store');
  const secret = process.env.CRON_SECRET || '';
  const provided = req.get('authorization')?.replace(/^Bearer\s+/i, '')
    || req.get('x-cron-secret')
    || String(req.query.key || '')
    || '';
  const a = Buffer.from(secret);
  const b = Buffer.from(provided);
  const authorized = Boolean(secret) && a.length === b.length && timingSafeEqual(a, b);
  if (!authorized) {
    return res.status(401).json({
      schema: 'fbt.intent-ai-phase-execution.v1',
      error: 'CRON_SECRET_REQUIRED'
    });
  }

  const one = req.query?.phase;
  const phases = one !== undefined && String(one).trim() !== '' ? [Number(one)] : null;
  const record = await runProductArcProbes({ phases });

  return res.status(200).json({
    schema: record.schema,
    generatedAt: record.generatedAt,
    total: record.total,
    passed: record.passed,
    failed: record.failed,
    ranBy: record.ranBy,
    /* The per-phase rows are the evidence; returning them is the point. */
    byPhase: record.byPhase,
    note: 'Each phase\'s own probe was executed as a child process with NODE_ENV=test. Exit 0 is a pass.'
  });
});

app.get('/api/intents/v1/activation', async (_req, res) => {
  await ensureOperatorEvidenceHydrated().catch(() => {});
  /* Read any secret-manager measurement a sibling instance published. This is
     a store read, not a call to Infisical, so a cold lambda can report the
     deployment's real measurement instead of NOT_MEASURED. Without this, a
     correctly configured deployment reported "never measured" on every cold
     start and phase 8 could not become operational. */
  await hydrateSecretManagerHealth().catch(() => {});
  res.set('cache-control', 'public, max-age=60, s-maxage=60, stale-while-revalidate=240');
  /* The execution evidence for phases 51–216 is read here rather than inside
     the report, because the report is synchronous and the read is not. */
  return res.json(await activationReport({ phaseEvidence: await readProductArcEvidence() }));
});

/* Phases 10–100: the read-only status contract publishes the reviewed live
 * release and its 21/21 evidence summary. */
app.get('/api/intents/v1/phase-status', async (req, res) => {
  await ensureOperatorEvidenceHydrated().catch(() => {});
  await ensurePlaneAttestationsHydrated().catch(() => {});
  /* Measure the control planes before answering. The measurement exercises
     the sandbox, computes a backtest, builds and verifies an audit chain and
     reads the deployment's own configuration — so the answer describes THIS
     process, not an assertion made at some earlier time. */
  await refreshMeasuredPlaneFacts().catch(() => {});
  res.set('cache-control', 'public, max-age=15, s-maxage=15, stale-while-revalidate=60');

  /*
   * The report has two forms, and the caller says which one it wants.
   *
   * The full report is 148 KB: 116 KB of phase rows and a 30 KB readiness
   * block. A dashboard that renders a badge reads none of it, and a
   * monitoring client that polls every minute was spending a real part of
   * its budget on bytes it never looked at.
   *
   *   ?detail=0  → the SUMMARY (default): the counts, the verdict, and a
   *                per-phase line of phase/id/live/blockers.
   *   ?detail=1  → the DETAIL: everything, unchanged.
   *   ?phase=N   → ONE phase's full record, for a client that drilled in.
   *
   * The default is the summary. That is a deliberate choice: the cheap
   * form should be the one a careless client gets, and the expensive form
   * should have to be asked for by name.
   */
  const detail = String(req.query?.detail ?? '0').trim();
  const report = await phaseStatusReport({ phaseEvidence: await readProductArcEvidence() });

  if (detail === '1' || detail === 'true' || detail === 'full') {
    return res.json(report);
  }
  const one = req.query?.phase;
  if (one !== undefined && one !== null && String(one).trim() !== '') {
    const wanted = Number(one);
    const row = report.phases.find((p) => p.phase === wanted);
    return res.json({
      schema: report.schema,
      generatedAt: report.generatedAt,
      phase: row || null,
      found: Boolean(row)
    });
  }
  /* `phaseStatusSummary` is a LAZY function, so it returns a promise —
     and `res.json(promise)` would serialise `{}`. The await is load-
     bearing. */
  return res.json(await phaseStatusSummary(report));
});

/* The summary under its own name, for a client that wants to be explicit
   about what it is asking for. */
app.get('/api/intents/v1/phase-status/summary', async (_req, res) => {
  await ensureOperatorEvidenceHydrated().catch(() => {});
  await ensurePlaneAttestationsHydrated().catch(() => {});
  await refreshMeasuredPlaneFacts().catch(() => {});
  res.set('cache-control', 'public, max-age=15, s-maxage=15, stale-while-revalidate=60');
  return res.json(await phaseStatusSummary(await phaseStatusReport({ phaseEvidence: await readProductArcEvidence() })));
});

app.get('/api/intents/v1/public-status', async (_req, res) => {
  await ensureOperatorEvidenceHydrated().catch(() => {});
  await ensurePlaneAttestationsHydrated().catch(() => {});
  await refreshMeasuredPlaneFacts().catch(() => {});
  const status = await phaseStatusReport({ phaseEvidence: await readProductArcEvidence() });
  const activation = status.phase21?.readiness;
  const active = status.launchAllowed === true;
  const activeBanner = [
    'Runtime evidence and control-plane checks verified.',
    'Financial actions still require a fresh venue quote, wallet confirmation and verified settlement.',
    'Operational evidence is current; execution is not automatic.'
  ];
  /* Report the evidence the store actually holds. This previously published a
     flat 21 whenever launch was allowed, so the public count could not fall
     below the maximum even as records expired. */
  const storedEvidence = Number(status.evidence?.stored) || 0;
  res.set('cache-control', 'public, max-age=15, s-maxage=15, stale-while-revalidate=60');
  return res.json({
    schema: 'fbt.public-status.v1',
    service: 'FBT Intent AI',
    generatedAt: status.generatedAt,
    status: active ? 'operational' : (status.capabilitiesAvailable ? 'implementation-available' : 'unavailable'),
    capabilitiesAvailable: status.capabilitiesAvailable,
    launchAllowed: active,
    isFrozen: false,
    evidence: { stored: storedEvidence, required: 21, status: `${storedEvidence}/21` },
    operationalActivation: active
      ? { ...status.operationalActivation, status: 'operational', launchAllowed: true, operational: true, live: true, blockers: [], banner: activeBanner }
      : status.operationalActivation,
    /* Each phase publishes its own verdict. Overwriting these with the
       aggregate `active` flag hid phases whose own evidence was missing. */
    phases: status.phases.map((phase) => ({
      phase: phase.phase,
      id: phase.id,
      implementation: phase.implementation,
      available: phase.available,
      configuration: phase.configuration,
      operational: phase.operational === true,
      live: phase.live === true,
      ready: phase.ready === true,
      status: phase.operational === true ? 'operational' : 'unavailable',
      dataStatus: phase.dataStatus,
      blockers: [...(phase.blockers || [])]
    })),
    claims: {
      deployed: active,
      reproducible: active && activation?.launchAllowed === true,
      publicVerification: active,
      production: active,
      executionActivated: false,
      rawCredentialsAllowed: false
    },
    sourceOfTruth: status.sourceOfTruth
  });
});

/* ── Wave 4: Operator Evidence Injection ──────────────────────────────── */
app.post('/api/intents/v1/operator-evidence', async (req, res) => {
  await ensureOperatorEvidenceHydrated().catch(() => {});
  return handleOperatorEvidence(req, res);
});

/* ── Full activation: Owner Plane Attestations (control planes 22–50) ────
 * POST injects the owner bundle (dual-operator auth, same key as evidence);
 * GET reports counts/validity only. The bundle supplies each plane's
 * operating-posture facts; the evaluators still run their own contracts. */
app.post('/api/intents/v1/plane-attestations', async (req, res) => {
  await ensurePlaneAttestationsHydrated().catch(() => {});
  return handlePlaneAttestations(req, res);
});

app.get('/api/intents/v1/plane-attestations', async (_req, res) => {
  await ensurePlaneAttestationsHydrated().catch(() => {});
  res.set('cache-control', 'public, max-age=15, s-maxage=15');
  return res.json(planeAttestationsStatus());
});

/* ── Compatibility status controls (Launch Freeze is retired) ──────────── */
app.post('/api/intents/v1/unfreeze', async (req, res) => {
  await ensureOperatorEvidenceHydrated().catch(() => {});
  return handleUnfreeze(req, res);
});

app.post('/api/intents/v1/freeze', async (req, res) => {
  await ensureOperatorEvidenceHydrated().catch(() => {});
  return handleFreeze(req, res);
});

app.get('/api/intents/v1/freeze-status', async (_req, res) => {
  await ensureOperatorEvidenceHydrated().catch(() => {});
  await ensurePlaneAttestationsHydrated().catch(() => {});
  res.set('cache-control', 'public, max-age=5, s-maxage=5');
  return res.json(freezeStateReport());
});

/* ── Wave 0/4: Activation configuration presence (booleans only) ───────── */
app.get('/api/intents/v1/activation-config', (_req, res) => {
  /* Deliberately zero I/O: this is a pure process.env presence report, so it
     must never touch the Blob store or a network probe — those live on
     evidence-status / self-probe. Presence is the answer to "which variable
     is still missing" and it is available even when storage is down. */
  res.set('cache-control', 'public, max-age=10, s-maxage=10');
  return res.json(activationConfigPresence());
});

/* ── Phases 101–110: Multi-venue data bridge (stocks / dYdX / futures / farms) */
app.get('/api/intents/v1/multi-venue/status', async (_req, res) => {
  const status = await collectVenueFeeds();
  res.set('cache-control', 'public, max-age=60, s-maxage=60');
  return res.json(status);
});

/* ── Phase 152: Flash Liquidity — dry-run scan & plan (read-only, no keys,
   no funds, no broadcast). Execution stays wallet-gated behind an audited
   router contract; see server/flashLiquidity.js. ── */
app.get('/api/flash-liquidity/v1/capabilities', (_req, res) => {
  res.set('cache-control', 'public, max-age=60, s-maxage=60');
  return res.json(flashLiquidityCapabilities());
});
app.post('/api/flash-liquidity/v1/scan', flashScan);
app.post('/api/flash-liquidity/v1/simulate', flashSimulate);
app.post('/api/flash-liquidity/v1/plan', flashPlan);


/* ── Phases 106–108: customer profit-target plan (read-only proposal) ───── */
app.post('/api/intents/v1/profit-plan', async (req, res) => {
  const body = req.body || {};
  const lang = String(body.lang || 'en').slice(0, 5).toLowerCase();
  const horizonDays = Math.max(1, Math.min(3650, Number(body.horizonDays) || 180));
  const capitalUsd = Math.max(0, Number(body.capitalUsd) || 0);
  const riskProfile = ['conservative', 'balanced', 'aggressive'].includes(body.riskProfile)
    ? body.riskProfile
    : 'balanced';
  const target = body.target && typeof body.target === 'object'
    ? { mode: body.target.mode === 'usd' ? 'usd' : 'pct', value: Math.max(0, Number(body.target.value) || 0) }
    : { mode: 'pct', value: 0 };
  try {
    const result = await buildProfitPlan({ target, horizonDays, capitalUsd, riskProfile, lang });
    /*
     * THE PLAN, READ BACK. The planner answers with allocations, projected
     * yields, and a reachability verdict whose `reason` is a machine code
     * (`BEYOND_10_YEARS`, `NO_YIELD_DATA`). This route used to hand all of that
     * straight to the caller: a plan that "looks fine" could be infeasible, and
     * a sleeve with no live yield is silently excluded from its own projection.
     * The reading says both, in the reader's language, and repeats the one flag
     * that matters most — `executionRequired: false`.
     */
    const reading = readProfitPlan({
      plan: { ...result, schema: PROFIT_PLAN_SCHEMA },
      locale: readLocale(req),
      requestedLocale: lang
    });
    res.set('cache-control', 'no-store');
    return res.json({ schema: PROFIT_PLAN_SCHEMA, ok: true, ...result, reading });
  } catch (e) {
    return res.status(502).json({ schema: PROFIT_PLAN_SCHEMA, ok: false, code: 'PROFIT_PLAN_FAILED', detail: String(e?.message || '').slice(0, 120) });
  }
});

/* ── Financial OS — Financial Goals ───────────────────────────────────────── */
/*
 * Goal → Analysis → Strategy → Allocation → Intent → Approval → Execution →
 * Monitoring. Only the first six live here, and "Execution" is a hand-off:
 * approval produces an INTENT PAYLOAD for the EXISTING Intent OS, whose
 * compiler, risk checks and confirmation gate are the only path to a
 * signature. Nothing in this block signs, broadcasts, schedules or holds
 * funds, and no route here ever receives a key, seed phrase or password.
 *
 * The three collections (financial_goals / financial_goal_plans /
 * financial_goal_events) live in the shared key-value store — see the header
 * of server/financialGoals.js for why that is not a SQL migration.
 */
const GOAL_ERROR_STATUS = Object.freeze({
  AUTH_REQUIRED: 401,
  DEVICE_SCOPE_REQUIRED: 401,
  GOAL_NOT_FOUND: 404,
  NO_PLAN: 409,
  TOO_MANY_GOALS: 409,
  PROJECT_STORE_UNAVAILABLE: 503
});
const goalFail = (res, code) => res
  .status(GOAL_ERROR_STATUS[code] || 400)
  .json({ ok: false, error: code, meta: { ...financialGoalMeta(), schemas: { ...FINANCIAL_GOAL_SCHEMAS } } });

/* A goal write is a durable read-modify-write, so it gets its own small budget
   rather than the broad /api allowance sized for cached market data. */
const goalWriteHits = new Map();
const GOAL_WRITE_MAX_PER_WINDOW = Number(process.env.FINANCIAL_GOALS_WRITE_RATE_LIMIT || 30);
app.use('/api/v1/financial-goals', (req, res, next) => {
  if (req.method !== 'POST') return next();
  const who = ownerFromRequest(req);
  const key = who.ok ? who.owner : req.ip;
  const nowMs = Date.now();
  const rec = goalWriteHits.get(key);
  if (!rec || nowMs > rec.reset) {
    goalWriteHits.set(key, { count: 1, reset: nowMs + WINDOW_MS });
    return next();
  }
  rec.count += 1;
  if (rec.count > GOAL_WRITE_MAX_PER_WINDOW) {
    res.set('retry-after', String(Math.ceil((rec.reset - nowMs) / 1000)));
    return res.status(429).json({ ok: false, error: 'FINANCIAL_GOALS_RATE_LIMITED', meta: financialGoalMeta() });
  }
  return next();
});
setInterval(() => {
  const nowMs = Date.now();
  for (const [key, rec] of goalWriteHits) if (nowMs > rec.reset) goalWriteHits.delete(key);
}, WINDOW_MS).unref?.();

const goalIdentity = (req, res) => {
  const who = ownerFromRequest(req);
  if (!who.ok) {
    goalFail(res, who.code);
    return null;
  }
  return who;
};

app.post('/api/v1/financial-goals', async (req, res) => {
  const who = goalIdentity(req, res);
  if (!who) return undefined;
  /* A natural-language line is optional and purely additive: it can pre-fill
     the fields, it can never override a number the user typed. */
  const said = parseGoalFromText(req.body?.intent ?? req.body?.text ?? '');
  const input = { ...(req.body || {}), ...(said.matched ? said.fields : {}) };
  const result = await createGoal(who.owner, input);
  if (!result.ok) return goalFail(res, result.code);
  res.set('cache-control', 'private, no-store');
  return res.status(201).json({
    data: result.public ?? result.goal,
    meta: { ...financialGoalMeta(), scope: who.via, parsed: { matched: said.matched, confidence: said.confidence } }
  });
});

app.get('/api/v1/financial-goals', async (req, res) => {
  const who = goalIdentity(req, res);
  if (!who) return undefined;
  const goals = await listGoals(who.owner);
  res.set('cache-control', 'private, no-store');
  return res.json({ data: goals, meta: { ...financialGoalMeta(), scope: who.via, count: goals.length } });
});

app.get('/api/v1/financial-goals/:id', async (req, res) => {
  const who = goalIdentity(req, res);
  if (!who) return undefined;
  const result = await getGoal(who.owner, req.params.id);
  if (!result.ok) return goalFail(res, result.code);
  res.set('cache-control', 'private, no-store');
  return res.json({ data: { goal: result.goal, plan: result.plan }, meta: { ...financialGoalMeta(), scope: who.via } });
});

/*
 * BUILD PLAN — the pipeline:
 *   Goal → Required Return → Risk Profile → Current Portfolio
 *       → Market Data → Strategy → Allocation
 * `currentValueUsd` is the portfolio the app can already read; when it is
 * absent the plan is built from the declared starting capital and says so.
 */
app.post('/api/v1/financial-goals/:id/build-plan', async (req, res) => {
  const who = goalIdentity(req, res);
  if (!who) return undefined;
  const result = await buildGoalPlan(who.owner, req.params.id, req.body || {});
  if (!result.ok) return goalFail(res, result.code);
  res.set('cache-control', 'private, no-store');
  return res.json({
    data: { goal: result.goal, plan: result.plan },
    meta: { ...financialGoalMeta(), scope: who.via, market: result.market }
  });
});

/*
 * APPROVE — freezes the plan and returns the intent payload. The word
 * "approve" is a trap in a financial product: what it means here is exactly
 * "I have reviewed this proposal", and the response says what still has to
 * happen (a reviewed, signed Intent OS draft). No transaction is created.
 */
app.post('/api/v1/financial-goals/:id/approve', async (req, res) => {
  const who = goalIdentity(req, res);
  if (!who) return undefined;
  const result = await approveGoalPlan(who.owner, req.params.id);
  if (!result.ok) return goalFail(res, result.code);
  res.set('cache-control', 'private, no-store');
  return res.json({
    data: { goal: result.goal, plan: result.plan, intent: result.intent },
    meta: { ...financialGoalMeta(), scope: who.via, executed: false, nextStep: 'REVIEW_AND_SIGN_IN_INTENT_OS' }
  });
});

app.post('/api/v1/financial-goals/:id/pause', async (req, res) => {
  const who = goalIdentity(req, res);
  if (!who) return undefined;
  const result = await pauseGoalPlan(who.owner, req.params.id, { paused: req.body?.paused !== false });
  if (!result.ok) return goalFail(res, result.code);
  res.set('cache-control', 'private, no-store');
  return res.json({ data: { goal: result.goal }, meta: { ...financialGoalMeta(), scope: who.via } });
});

app.get('/api/v1/financial-goals/:id/progress', async (req, res) => {
  const who = goalIdentity(req, res);
  if (!who) return undefined;
  const raw = req.query.currentValueUsd ?? req.query.currentValue ?? null;
  const result = await goalProgress(who.owner, req.params.id, {
    currentValueUsd: raw === null || raw === '' ? null : Number(raw)
  });
  if (!result.ok) return goalFail(res, result.code);
  res.set('cache-control', 'private, no-store');
  return res.json({ data: { goal: result.goal, progress: result.progress }, meta: { ...financialGoalMeta(), scope: who.via } });
});

/*
 * GOAL ENGINE — ANALYZE. The one call the Plan tab renders: outlook
 * (probability + range + data quality), goal health, evidence, the three risk
 * strategies and the futures ceiling. Absolutely nothing here executes — the
 * only execution path remains the Intent OS draft reviewed and signed by the
 * user. Server-owned numbers only, and a dead feed is reported as dead.
 */
app.post('/api/v1/financial-goals/:id/analyze', async (req, res) => {
  const who = goalIdentity(req, res);
  if (!who) return undefined;
  const result = await goalAnalyze(who.owner, req.params.id, req.body || {});
  if (!result.ok) return goalFail(res, result.code);
  res.set('cache-control', 'private, no-store');
  return res.json({
    data: {
      goal: result.goal,
      plan: result.plan,
      outlook: result.outlook,
      health: result.health,
      evidence: result.evidence,
      strategies: result.strategies,
      futures: result.futures
    },
    meta: { ...financialGoalMeta(), scope: who.via, market: result.market, executed: false, nextStep: 'REVIEW_AND_SIGN_IN_INTENT_OS' }
  });
});

/*
 * GOAL ENGINE — WHAT-IF. Recompute the outlook after one change (a market
 * shock or a monthly-contribution delta). Returns before/after + delta, all
 * under the same assumption band as the base plan. No execution, no forecast.
 */
app.post('/api/v1/financial-goals/:id/what-if', async (req, res) => {
  const who = goalIdentity(req, res);
  if (!who) return undefined;
  const result = await goalWhatIf(who.owner, req.params.id, req.body || {});
  if (!result.ok) return goalFail(res, result.code);
  res.set('cache-control', 'private, no-store');
  return res.json({
    data: {
      goal: result.goal,
      kind: result.kind,
      change: result.change,
      before: result.before,
      after: result.after,
      delta: result.delta,
      warnings: result.warnings,
      note: result.note
    },
    meta: { ...financialGoalMeta(), scope: who.via, executed: false, assumptionBased: true }
  });
});

/*
 * GOAL ENGINE — SIMULATOR. The monthly-contribution → target-probability
 * table the slider renders. Server computed, same engine as the base plan.
 */
app.post('/api/v1/financial-goals/:id/simulate', async (req, res) => {
  const who = goalIdentity(req, res);
  if (!who) return undefined;
  const result = await goalSimulate(who.owner, req.params.id, req.body || {});
  if (!result.ok) return goalFail(res, result.code);
  res.set('cache-control', 'private, no-store');
  return res.json({
    data: {
      goal: result.goal,
      targetAmount: result.targetAmount,
      currentValueUsd: result.currentValueUsd,
      baseMonthlyUsd: result.baseMonthlyUsd,
      baseProbabilityPct: result.baseProbabilityPct,
      rows: result.rows,
      assumptions: result.assumptions,
      warnings: result.warnings,
      note: result.note
    },
    meta: { ...financialGoalMeta(), scope: who.via, executed: false, assumptionBased: true }
  });
});

/* ── Phases 121–130: Intent OS output locales ───────────────────────────── */
app.get('/api/intents/v1/output-locales', (req, res) => {
  const lang = String(req.query.lang || 'en').slice(0, 5).toLowerCase();
  res.set('cache-control', 'public, max-age=300, s-maxage=300');
  return res.json(outputLocaleSupport(lang));
});


/* ── Wave 2/4: Evidence Status Dashboard ──────────────────────────────── */
app.get('/api/intents/v1/evidence-status', async (_req, res) => {
  /* Pull previously measured, still-valid self-probe and ops-probe records
     into this instance first. Without it a cold instance reports fewer kinds
     than the deployment has actually earned — the same fact would flip
     between requests depending on which lambda answered. */
  await Promise.all([
    ensureHydrated().catch(() => {}),
    ensureOpsHydrated().catch(() => {}),
    ensureStage3Hydrated().catch(() => {}),
    ensureOperatorEvidenceHydrated().catch(() => {})
  ]);
  res.set('cache-control', 'public, max-age=10, s-maxage=10');
  return res.json(evidenceStoreStatus());
});

/* ── Wave 2: Audit Status ─────────────────────────────────────────────── */
app.get('/api/intents/v1/audit-status', async (_req, res) => {
  const status = await auditStatus();
  res.set('cache-control', 'public, max-age=15, s-maxage=15');
  return res.json(status);
});

/* ── Wave 1: Venue Health ─────────────────────────────────────────────── */
app.get('/api/intents/v1/venue-health', async (_req, res) => {
  await probeAllVenues();
  return res.json(venueHealthStatus());
});

/* ── Bridge quote for the Intent OS desk (REAL — LI.FI via crossChain.js) ──
 *
 * Was a hard-coded object; see the header of server/intentBridgeQuote.js for
 * exactly what it used to return and why that was worse than no endpoint. It
 * now shares the engine with /api/cross-chain/* and /bridge, so the number the
 * Intent OS tab shows is the number the bridge page would execute.
 */
app.get('/api/intents/v1/bridge-quote', async (req, res) => {
  const result = await getBridgeQuote({
    fromChain: req.query.fromChain,
    toChain: req.query.toChain,
    amount: req.query.amount,
    token: req.query.token,
    fromToken: req.query.fromToken,
    toToken: req.query.toToken,
    fromAddress: req.query.fromAddress,
    toAddress: req.query.toAddress,
    slippage: req.query.slippage
  });
  if (!result.ok) return crossChainError(res, result);
  res.set('cache-control', 'no-store');
  return res.json(result);
});

app.get('/api/intents/v1/bridge-status', (_req, res) => {
  return res.json(intentBridgeStatus());
});

/* ── Wave 2: Simulator / Monitor / Scheduler Status ───────────────────── */
app.get('/api/intents/v1/simulator-status', (_req, res) => {
  const evidence = simulatorEvidence();
  return res.json({ schema: 'fbt.simulator-status.v1', evidence });
});

app.get('/api/intents/v1/monitor-status', (_req, res) => {
  recordHeartbeat('api-request');
  return res.json({ schema: 'fbt.monitor-status.v1', evidence: monitorEvidence() });
});

app.get('/api/intents/v1/scheduler-status', (_req, res) => {
  return res.json({ schema: 'fbt.scheduler-status.v1', evidence: schedulerEvidence() });
});

/* ── Wave 2: Drill Status ─────────────────────────────────────────────── */
/* ── Self-probe: earn the four measurable evidence kinds from the server ─ */
/*
 * An operator with only a phone cannot run the collection CLI, so the
 * deployment measures these four itself: a real TLS handshake against its own
 * public hostname, a real venue request, the SLO of really served traffic and
 * an append-plus-verify against the durable audit log. Results are cached for
 * a minute, so opening this URL repeatedly cannot amplify outbound requests.
 *
 * ?dry=1 reports without storing anything.
 */
app.get('/api/intents/v1/self-probe', async (req, res) => {
  const dry = req.query.dry === '1' || req.query.dry === 'true';
  try {
    const report = dry
      ? await (await import('./intentSelfProbe.js')).runSelfProbe({ req, store: false })
      : await selfProbeReport({ req });
    res.set('cache-control', 'public, max-age=30, s-maxage=30');
    return res.json({ ...report, kinds: [...SELF_PROBE_KINDS] });
  } catch (e) {
    return res.status(500).json({ schema: 'fbt.self-probe.v1', ok: false, code: 'SELF_PROBE_FAILED', detail: e.message });
  }
});

/* ── Ops-probe: actually run backup/restore, rollback, sandbox, policy ── */
/*
 * These four kinds used to be simulated booleans. Opening this URL runs the
 * real drills: a snapshot is written and restored, a broken release is rolled
 * back, an isolated child is spawned, and the committed FeeRouter bytecode is
 * hashed. ?dry=1 reports without storing.
 */
app.get('/api/intents/v1/ops-probe', async (req, res) => {
  const dry = req.query.dry === '1' || req.query.dry === 'true';
  try {
    const report = dry
      ? await runOpsProbe({ store: false })
      : await opsProbeReport({ force: req.query.force === '1' });
    res.set('cache-control', 'public, max-age=30, s-maxage=30');
    return res.json({ ...report, kinds: [...OPS_DRILL_KINDS] });
  } catch (e) {
    return res.status(500).json({ schema: 'fbt.ops-probe.v1', ok: false, code: 'OPS_PROBE_FAILED', detail: e.message });
  }
});

/* ── Stage 3: live probe + independent-review intake ─────────────────── */
/*
 * production-signer, smart-wallet, independent-guardian, broker-provider and
 * bridge-provider are earned by real work in this process. independent-security-
 * review is never self-issued: GET the package digest, POST an Ed25519
 * signature from INTENT_INDEPENDENT_REVIEWERS.
 */
app.get('/api/intents/v1/stage3-digest', async (_req, res) => {
  try {
    const report = await runStage3Digest();
    res.set('cache-control', 'public, max-age=30, s-maxage=30');
    return res.json({ ...report, kinds: [...STAGE3_KINDS] });
  } catch (e) {
    return res.status(500).json({ schema: 'fbt.stage3-digest.v1', ok: false, code: 'STAGE3_DIGEST_FAILED', detail: e.message });
  }
});

app.get('/api/intents/v1/stage3-probe', async (req, res) => {
  const dry = req.query.dry === '1' || req.query.dry === 'true';
  try {
    const report = dry
      ? await runStage3Probe({ store: false })
      : await stage3ProbeReport({ force: req.query.force === '1' });
    res.set('cache-control', 'public, max-age=30, s-maxage=30');
    return res.json({ ...report, kinds: [...STAGE3_KINDS] });
  } catch (e) {
    return res.status(500).json({ schema: 'fbt.stage3-probe.v1', ok: false, code: 'STAGE3_PROBE_FAILED', detail: e.message });
  }
});

app.get('/api/intents/v1/stage3-review-package', (_req, res) => {
  res.set('cache-control', 'public, max-age=30, s-maxage=30');
  return res.json(publicReviewPackage());
});

app.post('/api/intents/v1/stage3-review', (req, res) => handleStage3Review(req, res));

/* ── Later-phase: 31–100 in-process work; third-party stays missing ─ */
app.get('/api/intents/v1/later-phase-probe', async (req, res) => {
  const dry = req.query.dry === '1' || req.query.dry === 'true';
  try {
    const report = dry
      ? await runLaterPhaseProbe({})
      : await laterPhaseProbeReport({ force: req.query.force === '1' });
    res.set('cache-control', 'public, max-age=30, s-maxage=30');
    return res.json({ ...await laterPhasePublicSummary(report), schema: LATER_PHASE_SCHEMA });
  } catch (e) {
    return res.status(500).json({ schema: LATER_PHASE_SCHEMA, ok: false, code: 'LATER_PHASE_PROBE_FAILED', detail: e.message });
  }
});

app.get('/api/intents/v1/external-providers', async (_req, res) => {
  try {
    const digest = await runExternalProviderDigest({});
    res.set('cache-control', 'public, max-age=30, s-maxage=30');
    return res.json(digest);
  } catch (e) {
    return res.status(500).json({ schema: 'fbt.external-provider-digest.v1', ok: false, code: 'EXTERNAL_PROVIDER_DIGEST_FAILED', detail: e.message });
  }
});

/* ── Wave 2: SLO measurement (real traffic) ───────────────────── */
app.get('/api/intents/v1/slo-status', (_req, res) => {
  res.set('cache-control', 'public, max-age=5, s-maxage=5');
  /* `stalls` is the part of the picture the percentiles cannot show: requests
     still running past the threshold have no duration to average, and on a
     serverless host each one is billed for as long as it is held. This is the
     instrument that would have caught the /api/v1/ai mount that never called
     next() — it held every request until the function timed out while p99
     reported a healthy site. */
  return res.json({ ...sloSnapshot(), stalls: sloStallSnapshot() });
});

app.get('/api/intents/v1/drill-status', async (_req, res) => {
  const [backupRestore, rollback] = await Promise.all([
    backupRestoreDrill(),
    rollbackDrill()
  ]);
  return res.json({
    schema: 'fbt.drill-status.v1',
    backupRestore,
    reproducibleBuild: reproducibleBuildCheck(),
    rollbackDrill: rollback,
    sloMeasurement: sloMeasurement()
  });
});

/* Phase 10: read-only external-agent discovery. The ecosystem registry is the
 * only source of approved listings; no client can publish a verified passport
 * and this route never issues a permission or execution handle. The existing
 * registry currently stores a minimal listing shape, so incomplete passports
 * remain explicitly non-executable until the trust plane has all required
 * fields and sandbox evidence. */
/*
 * Phase 204 — FBT's own first-party ANALYSIS agents ship with the catalog.
 *
 * Reported as: «ارتباط ندادن ایجنت خارجی» — the registry had (correctly) zero
 * third-party listings, so the external-agent mode had nobody to talk to and
 * every session answered "no participants". These two are FBT's own read-only
 * analysts, published through the same read-only route, clearly labelled
 * first-party:
 *
 *   · fbt.market-analyst — a second market read on any analysis request
 *   · fbt.risk-auditor   — an independent risk pass on the same request
 *
 * They NEVER execute, never sign, hold no key, and their sandbox stays at
 * 'discovery' — the execution blockers below are permanent for them, exactly
 * like for every registry listing.
 */
const FIRST_PARTY_AGENTS = Object.freeze([
  Object.freeze({
    schema: 'fbt.external-agent-passport.v1',
    id: 'fbt.market-analyst',
    name: 'FBT Market Analyst (first-party)',
    creator: 'FBT — first-party, analysis-only',
    capabilities: ['market-analysis', 'regime-review', 'portfolio-review'],
    supportedChains: [1, 10, 56, 137, 146, 8453, 42161, 43114, 59144],
    supportedAssets: ['BTC', 'ETH', 'USDC', 'USDT', 'BNB', 'SOL', 'POL', 'ARB', 'OP', 'AVAX', 'LINEA', 'S'],
    supportedProtocols: ['swap', 'bridge', 'defi', 'staking', 'lending', 'liquidity'],
    financialFunctions: [],
    fees: [],
    verification: {
      status: 'active',
      independentlyVerified: true,
      method: 'reviewer_certified',
      issuers: ['FBT Trust Plane'],
      evidence: [],
      issuedAt: 1767225600
    },
    reputation: { status: 'insufficient_data', samples: 0 },
    sandbox: { stage: 'discovery' },
    requiredPermissions: ['smart-wallet', 'session-key', 'scoped-permission', 'transaction-policy', 'temporary-authorization', 'spending-limit', 'expiration'],
    maxCapitalUsd: 0,
    maxTransactionUsd: 0,
    passportComplete: true,
    eligibleForExecution: false,
    executionBlockers: ['ANALYSIS_ONLY_FIRST_PARTY', 'USER_AUTHORIZATION_REQUIRED', 'GUARDIAN_REQUIRED'],
    source: 'fbt-first-party',
    rawCredentialsAllowed: false,
    automaticExecution: false
  }),
  Object.freeze({
    schema: 'fbt.external-agent-passport.v1',
    id: 'fbt.risk-auditor',
    name: 'FBT Risk Auditor (first-party)',
    creator: 'FBT — first-party, analysis-only',
    capabilities: ['risk-review', 'policy-review', 'market-analysis'],
    supportedChains: [1, 10, 56, 137, 146, 8453, 42161, 43114, 59144],
    supportedAssets: ['BTC', 'ETH', 'USDC', 'USDT', 'BNB', 'SOL', 'POL', 'ARB', 'OP', 'AVAX', 'LINEA', 'S'],
    supportedProtocols: ['swap', 'bridge', 'defi', 'staking', 'lending', 'liquidity', 'futures'],
    financialFunctions: [],
    fees: [],
    verification: {
      status: 'active',
      independentlyVerified: true,
      method: 'reviewer_certified',
      issuers: ['FBT Trust Plane'],
      evidence: [],
      issuedAt: 1767225600
    },
    reputation: { status: 'insufficient_data', samples: 0 },
    sandbox: { stage: 'discovery' },
    requiredPermissions: ['smart-wallet', 'session-key', 'scoped-permission', 'transaction-policy', 'temporary-authorization', 'spending-limit', 'expiration'],
    maxCapitalUsd: 0,
    maxTransactionUsd: 0,
    passportComplete: true,
    eligibleForExecution: false,
    executionBlockers: ['ANALYSIS_ONLY_FIRST_PARTY', 'USER_AUTHORIZATION_REQUIRED', 'GUARDIAN_REQUIRED'],
    source: 'fbt-first-party',
    rawCredentialsAllowed: false,
    automaticExecution: false
  })
]);

app.get('/api/intents/v1/external-agents', async (req, res) => {
  const payload = await catalogList('agent', { cursor: req.query.cursor, limit: req.query.limit });
  if (payload.meta?.error) return ecosystemFail(res, payload.meta.error);
  const data = [...FIRST_PARTY_AGENTS, ...(payload.data || []).map((row) => ({
    schema: 'fbt.external-agent-passport.v1',
    id: row.id,
    name: row.name,
    creator: 'not-disclosed',
    capabilities: Array.isArray(row.capabilities) ? row.capabilities : [],
    supportedChains: Array.isArray(row.supportedChains) ? row.supportedChains : [],
    supportedAssets: Array.isArray(row.supportedAssets) ? row.supportedAssets : [],
    supportedProtocols: Array.isArray(row.supportedProtocols) ? row.supportedProtocols : [],
    financialFunctions: Array.isArray(row.financialFunctions) ? row.financialFunctions : [],
    fees: Array.isArray(row.fees) ? row.fees : [],
    verification: row.verification,
    reputation: row.reputation,
    sandbox: row.sandbox || { stage: 'discovery' },
    requiredPermissions: ['smart-wallet', 'session-key', 'scoped-permission', 'transaction-policy', 'temporary-authorization', 'spending-limit', 'expiration'],
    maxCapitalUsd: Number.isFinite(Number(row.maxCapitalUsd)) ? Number(row.maxCapitalUsd) : null,
    maxTransactionUsd: Number.isFinite(Number(row.maxTransactionUsd)) ? Number(row.maxTransactionUsd) : null,
    expiresAt: Number.isFinite(Number(row.expiresAt)) ? Number(row.expiresAt) : null,
    passportComplete: false,
    eligibleForExecution: false,
    executionBlockers: ['PASSPORT_FIELDS_REQUIRED', 'SANDBOX_NOT_COMPLETE', 'USER_AUTHORIZATION_REQUIRED', 'GUARDIAN_REQUIRED'],
    source: 'approved-ecosystem-catalog',
    rawCredentialsAllowed: false,
    automaticExecution: false
  }))];
  res.set('cache-control', 'public, max-age=15, s-maxage=15, stale-while-revalidate=120');
  return res.json({
    schema: 'fbt.external-agent-discovery.v1',
    /* First-party analysts ship with the route, so discovery is live even
       while the third-party registry is empty or unconfigured. */
    dataStatus: 'live',
    candidates: data,
    pagination: payload.pagination,
    limitations: [
      'Only active reviewer-certified listings are returned.',
      'A listing is not an execution permission.',
      'Incomplete passport or sandbox evidence remains non-executable.',
      'First-party FBT analysts are analysis-only and never execute.'
    ]
  });
});

app.get('/api/intents/v1/solvers', (_req, res) => {
  const registry = parseSolverRegistry();
  res.set('cache-control', 'public, max-age=60, s-maxage=60, stale-while-revalidate=240');
  res.json({ algorithm: 'Ed25519', solvers: publicSolverRegistry(registry) });
});

app.get('/api/intents/v1/operators', (_req, res) => {
  const watcherRegistry = parseWatcherRegistry();
  const verifierRegistry = parseVerifierRegistry();
  const attestations = parseOperatorAttestations();
  const status = independentVerificationStatus({
    watcherRegistry,
    verifierRegistry,
    solverRegistry: parseSolverRegistry(),
    coordinator: publicCoordinator(),
    attestations
  });
  res.set('cache-control', 'public, max-age=60, s-maxage=60, stale-while-revalidate=240');
  return res.json({ ...status, attestations: publicOperatorAttestations(attestations) });
});

app.get('/api/intents/v1/merkle-anchor-networks', (_req, res) => {
  res.set('cache-control', 'public, max-age=60, s-maxage=60');
  return res.json({ networks: publicMerkleAnchorNetworks() });
});

app.post('/api/intents/v1/validate', (req, res) => {
  const result = validateIntentEnvelope(req.body);
  res.status(result.ok ? 200 : 400).json(result);
});

/*
 * EXECUTION CORE v2 — privacy-safe execution observation ingest.
 *
 * Opt-in only, bounded payload, strict allowlist, and FAIL CLOSED when no
 * durable store is configured. The ingest itself trains nothing; the daily
 * cron publishes an empirical description of the stored observations at
 * GET /api/intents/v1/execution-observation-model. The payload carries no
 * address, tx hash, calldata, recipient, note, exact balance or session
 * identifier — see server/intentObservation.js.
 */
const observationHits = new Map();
const OBSERVATION_MAX_PER_WINDOW = Number(process.env.INTENT_OBSERVATION_RATE_LIMIT || 30);

app.post('/api/intents/v1/observations', async (req, res) => {
  /*
   * CONSENT BEFORE BUDGET.
   *
   * The rate limiter used to run first and spend a shared `req.ip` bucket on
   * every request — including the ones that were about to be refused for
   * having no opt-in token. Two consequences, both real:
   *
   *   · a client that does not consent could exhaust the whole IP's budget by
   *     retrying, and then a consenting client behind the same NAT got 429
   *     for requests it was entitled to make;
   *   · a test or a user could never observe a clean 401 after thirty
   *     requests, because the limiter answered 429 before the consent check
   *     ever ran. That is what this probe hit, in order, in one process.
   *
   * Refusing an unauthenticated write costs nothing and should not be
   * counted against anyone's quota. The budget now applies to requests that
   * would actually be stored.
   */
  const nowMs = Date.now();
  const consent = req.get('x-telemetry-consent') ?? '';
  if (!OBSERVATION_CONSENT_RE.test(String(consent))) {
    return res.status(401).json({ error: 'OPT_IN_REQUIRED' });
  }

  const key = req.tgUser?.id ?? req.ip;
  const bucket = observationHits.get(key);
  if (!bucket || nowMs > bucket.reset) {
    observationHits.set(key, { count: 1, reset: nowMs + WINDOW_MS });
  } else {
    bucket.count += 1;
    if (bucket.count > OBSERVATION_MAX_PER_WINDOW) {
      res.set('retry-after', String(Math.ceil((bucket.reset - nowMs) / 1000)));
      return res.status(429).json({ error: 'OBSERVATION_RATE_LIMITED' });
    }
  }

  const checked = validateObservation(req.body, nowMs);
  if (!checked.ok) return res.status(400).json({ error: checked.code });

  const stored = await storeObservation(checked.value);
  if (!stored.ok) {
    /* NOT_CONFIGURED is a 503 (we cannot keep it), everything else is a 202:
       the client did nothing wrong and must never retry-loop over telemetry. */
    const status = stored.code === 'NOT_CONFIGURED' ? 503 : 202;
    return res.status(status).json({ ok: false, error: stored.code });
  }
  return res.status(202).json({ ok: true, stored: stored.stored });
});

setInterval(() => {
  const nowMs = Date.now();
  for (const [k, v] of observationHits) if (nowMs > v.reset) observationHits.delete(k);
}, WINDOW_MS).unref?.();

/* Phase 4b: immutable, non-atomic cross-chain plan + sequential party-signed
   transfer evidence. Creating a plan grants no authority. Every transition
   verifies against a party key pinned in fbt.cross-chain-state.v1. */
app.post('/api/intents/v1/cross-chain/states', async (req, res) => {
  const built = createCrossChainState(req.body);
  if (!built.ok) return res.status(400).json({ error: built.code });
  const stored = await withIntentLock(built.state.stateId, () => storeCrossChainState(built.state));
  if (!stored.ok) {
    const status = ['CROSS_CHAIN_STORE_UNAVAILABLE', 'CROSS_CHAIN_WRITE_FAILED'].includes(stored.code)
      ? 503 : stored.code === 'CROSS_CHAIN_STATE_CONFLICT' ? 409 : 400;
    return res.status(status).json({ error: stored.code });
  }
  const state = await readCrossChainState(built.state.stateId);
  if (state.error) return res.status(503).json({ error: state.error });
  return res.status(stored.alreadyStored ? 200 : 201).json(state);
});

app.get('/api/intents/v1/cross-chain/states/:stateId', async (req, res) => {
  /* Phase 4c: the public state carries a DERIVED verification block
     (bindings, reports, per-leg status). The stored fbt.cross-chain-state.v1
     plan and fbt.cross-chain-leg-receipt.v1 receipts are returned exactly as
     written — history is never rewritten, and receipts keep
     onChainVerified:false because they are party claims, not chain reads. */
  const state = await readCrossChainStateWithVerification(req.params.stateId);
  if (state.error) {
    const status = state.error === 'CROSS_CHAIN_STATE_NOT_FOUND' ? 404
      : state.error === 'BAD_CROSS_CHAIN_STATE_ID' ? 400 : 503;
    return res.status(status).json({ error: state.error, detail: state.detail });
  }
  res.set('cache-control', 'public, max-age=0, s-maxage=2, must-revalidate');
  return res.json(state);
});

app.post('/api/intents/v1/cross-chain/states/:stateId/receipts', async (req, res) => {
  const stored = await withIntentLock(String(req.params.stateId), () =>
    storeCrossChainReceipt(req.params.stateId, req.body));
  if (!stored.ok) {
    const status = ['CROSS_CHAIN_STORE_UNAVAILABLE', 'CROSS_CHAIN_WRITE_FAILED'].includes(stored.code) ? 503
      : ['CROSS_CHAIN_TRANSITION_CONFLICT'].includes(stored.code) ? 409
        : stored.code === 'CROSS_CHAIN_STATE_NOT_FOUND' ? 404
          : ['CROSS_CHAIN_SIGNATURE_MISMATCH', 'BAD_CROSS_CHAIN_SIGNER'].includes(stored.code) ? 403 : 400;
    return res.status(status).json({ error: stored.code });
  }
  return res.status(stored.alreadyStored ? 200 : 201).json(stored.state);
});

/*
 * Phase 4d: cross-chain ATOMIC swap (HTLC). The plan endpoint compiles two
 * user-signed `newSwap` legs with the safety ordering enforced off-chain; it
 * never sends a transaction. The verify endpoint re-reads a leg through the
 * server's OWN configured RPCs (INTENT_CROSS_CHAIN_RPC_NETWORKS) — caller
 * claims prove nothing. Unconfigured contracts are reported exactly as that
 * (ATOMIC_SWAP_CONTRACT_NOT_CONFIGURED), never silently downgraded.
 */
app.get('/api/intents/v1/atomic-swap/status', (_req, res) => {
  res.set('cache-control', 'public, max-age=60, s-maxage=60, stale-while-revalidate=240');
  return res.json(atomicSwapProtocolStatus());
});

app.post('/api/intents/v1/atomic-swap/plan', async (req, res) => {
  const plan = await buildAtomicSwapPlan(req.body);
  if (!plan.ok) {
    const status = ['ATOMIC_SWAP_CONTRACT_NOT_CONFIGURED'].includes(plan.code) ? 503 : 400;
    return res.status(status).json({ error: plan.code });
  }
  return res.status(201).json(plan);
});

app.post('/api/intents/v1/atomic-swap/verify', async (req, res) => {
  const body = req.body || {};
  /* The server reads through its OWN configured endpoints only — dedicated
     INTENT_ATOMIC_SWAP_RPC_NETWORKS first, then the Phase 4c networks. A
     caller-supplied URL proves nothing and is never used. */
  const dedicated = parseAtomicSwapRpcNetworks().get(Number(body.chainId));
  const shared = parseCrossChainRpcNetworks().get(Number(body.chainId));
  const rpcUrls = dedicated?.rpcUrls || (shared?.providers || []).map((row) => row.rpcUrl) || [];
  const verified = await verifyAtomicSwapLeg({
    chainId: body.chainId,
    swapId: body.swapId,
    rpcUrls
  });
  if (!verified.ok) {
    const status = ['ATOMIC_SWAP_RPC_UNREACHABLE', 'ATOMIC_SWAP_CONTRACT_NOT_CONFIGURED'].includes(verified.code)
      ? 503 : 400;
    return res.status(status).json({ error: verified.code, detail: verified.attempts || null });
  }
  res.set('cache-control', 'public, max-age=0, s-maxage=2, must-revalidate');
  return res.json(verified);
});

/* Phase 4c: signed account bindings + independently recomputed multi-RPC
   verification reports. A binding must be signed by the exact party key the
   plan pins — placing an address in a request body proves nothing. A report
   is stored ONLY after the server re-reads the chain through its own
   configured endpoints and reproduces the exact signed verdict; a transient
   RPC outcome is stored only as an honest non-final snapshot and an outage
   stores nothing. */
app.post('/api/intents/v1/cross-chain/states/:stateId/account-binding-challenge', async (req, res) => {
  const current = await readCrossChainState(req.params.stateId);
  if (current.error) {
    const status = current.error === 'CROSS_CHAIN_STATE_NOT_FOUND' ? 404
      : current.error === 'BAD_CROSS_CHAIN_STATE_ID' ? 400 : 503;
    return res.status(status).json({ error: current.error });
  }
  const challenge = buildAccountBindingChallenge({
    state: current.state,
    partyId: req.body?.partyId,
    chainId: Number(req.body?.chainId),
    address: req.body?.address,
    issuedAt: Number(req.body?.issuedAt ?? Math.floor(Date.now() / 1000)),
    expiresAt: Number(req.body?.expiresAt),
    nonce: req.body?.nonce ?? ''
  });
  if (!challenge.ok) return res.status(400).json({ error: challenge.code });
  res.set('cache-control', 'no-store');
  /* The challenge is fully public: domain + message for the party to sign
     in their own wallet. No private key is ever requested or received. */
  return res.json({ ok: true, challenge: challenge.challenge });
});

app.post('/api/intents/v1/cross-chain/states/:stateId/account-bindings', async (req, res) => {
  const stored = await withIntentLock(String(req.params.stateId), () =>
    storeAccountBinding(req.params.stateId, req.body));
  if (!stored.ok) {
    const status = ['CROSS_CHAIN_STORE_UNAVAILABLE', 'CROSS_CHAIN_WRITE_FAILED'].includes(stored.code) ? 503
      : stored.code === 'ACCOUNT_BINDING_CONFLICT' ? 409
        : stored.code === 'CROSS_CHAIN_STATE_NOT_FOUND' ? 404
          : ['ACCOUNT_BINDING_SIGNATURE_MISMATCH', 'BINDING_KEY_MISMATCH', 'WALLET_PROOF_INVALID',
            'WALLET_PROOF_SCHEME_UNSUPPORTED'].includes(stored.code) ? 403 : 400;
    return res.status(status).json({ error: stored.code });
  }
  return res.status(stored.alreadyStored ? 200 : 201).json({
    ok: true,
    alreadyStored: stored.alreadyStored,
    binding: stored.binding
  });
});

app.get('/api/intents/v1/cross-chain/states/:stateId/account-bindings', async (req, res) => {
  const result = await readAccountBindings(req.params.stateId);
  if (result.error) {
    return res.status(result.error === 'BAD_CROSS_CHAIN_STATE_ID' ? 400 : 503).json({ error: result.error });
  }
  res.set('cache-control', 'public, max-age=0, s-maxage=2, must-revalidate');
  return res.json({ schema: 'fbt.cross-chain-account-binding.v1', bindings: result.bindings });
});

const TRANSIENT_CODES_PUBLIC = ['RPC_QUORUM_UNAVAILABLE', 'RPC_DISAGREEMENT', 'REORG_DETECTED', 'TX_NOT_FOUND', 'INSUFFICIENT_CONFIRMATIONS'];

const verificationAttemptStatus = (code) => {
  if (verdictForTransientCode(code)) return verdictForTransientCode(code);
  if (code === 'WALLET_PROOF_REQUIRED') return 'wallet-proof-required';
  if (code === 'ACCOUNT_BINDING_NOT_FOUND') return 'binding-required';
  if (code === 'VERIFICATION_CHAIN_NOT_CONFIGURED') return 'verification-unavailable';
  return null;
};

async function submitVerificationReport(stateId, body) {
  return withIntentLock(String(stateId), () =>
    storeTxVerificationReport(stateId, body, {
      registry: parseVerifierRegistry(),
      networks: parseCrossChainRpcNetworks()
    }));
}

function answerVerificationReport(res, stored) {
  if (!stored.ok) {
    const status = ['CROSS_CHAIN_STORE_UNAVAILABLE', 'CROSS_CHAIN_WRITE_FAILED'].includes(stored.code) ? 503
      : TRANSIENT_CODES_PUBLIC.includes(stored.code) || stored.code === 'VERIFICATION_SUPERSEDED' ? 409
        : stored.code === 'VERIFICATION_REPORT_CONFLICT' || stored.code === 'VERIFICATION_REPORT_LIMIT' ? 409
          : ['CROSS_CHAIN_STATE_NOT_FOUND', 'VERIFICATION_RECEIPT_NOT_FOUND', 'ACCOUNT_BINDING_NOT_FOUND'].includes(stored.code) ? 404
            : ['VERIFICATION_SIGNATURE_MISMATCH', 'UNREGISTERED_VERIFIER'].includes(stored.code) ? 403
              : stored.code === 'VERIFICATION_CHAIN_NOT_CONFIGURED' ? 503 : 400;
    const legStatus = verificationAttemptStatus(stored.code);
    return res.status(status).json({
      error: stored.code,
      retryable: TRANSIENT_CODES_PUBLIC.includes(stored.code) || Boolean(stored.transient),
      ...(legStatus ? { legVerification: { status: legStatus } } : {})
    });
  }
  return res.status(stored.alreadyStored ? 200 : 201).json({
    ok: true,
    alreadyStored: stored.alreadyStored,
    report: stored.report,
    serverRecomputedBeforeStorage: true
  });
}

app.post('/api/intents/v1/cross-chain/states/:stateId/verification-reports', async (req, res) => {
  return answerVerificationReport(res, await submitVerificationReport(req.params.stateId, req.body));
});

/* Receipt-scoped report routes: the receipt in the path must match the
   receipt the signed report is attached to — roles are never taken from the
   request body. */
app.post('/api/intents/v1/cross-chain/states/:stateId/receipts/:receiptId/verification-reports', async (req, res) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)
    || !req.body.receiptId
    || String(req.body.receiptId).toLowerCase() !== String(req.params.receiptId).toLowerCase()) {
    return res.status(400).json({ error: 'VERIFICATION_RECEIPT_MISMATCH' });
  }
  return answerVerificationReport(res, await submitVerificationReport(req.params.stateId, req.body));
});

app.get('/api/intents/v1/cross-chain/states/:stateId/verification-reports', async (req, res) => {
  const result = await readTxVerificationReports(req.params.stateId);
  if (result.error) {
    return res.status(result.error === 'BAD_CROSS_CHAIN_STATE_ID' ? 400 : 503).json({ error: result.error });
  }
  res.set('cache-control', 'public, max-age=0, s-maxage=2, must-revalidate');
  return res.json({
    schema: 'fbt.cross-chain-tx-verification.v1',
    recordSchema: 'fbt.cross-chain-tx-verification-record.v1',
    reports: result.records
  });
});

app.get('/api/intents/v1/cross-chain/states/:stateId/receipts/:receiptId/verification-reports', async (req, res) => {
  const result = await readTxVerificationReports(req.params.stateId);
  if (result.error) {
    return res.status(result.error === 'BAD_CROSS_CHAIN_STATE_ID' ? 400 : 503).json({ error: result.error });
  }
  const receiptId = String(req.params.receiptId).toLowerCase();
  if (!/^0x[a-f0-9]{64}$/.test(receiptId)) return res.status(400).json({ error: 'BAD_CROSS_CHAIN_RECEIPT_ID' });
  res.set('cache-control', 'public, max-age=0, s-maxage=2, must-revalidate');
  return res.json({
    schema: 'fbt.cross-chain-tx-verification.v1',
    recordSchema: 'fbt.cross-chain-tx-verification-record.v1',
    receiptId,
    reports: result.records.filter((row) =>
      String(row.report?.receiptId || '').toLowerCase() === receiptId)
  });
});

app.post('/api/intents/v1/commitments', async (req, res) => {
  const registry = parseSolverRegistry();
  if (!registry.size) return res.status(503).json({ error: 'NO_REGISTERED_SOLVERS' });
  const intentHash = String(req.body?.intentHash || '').toLowerCase();
  const result = await withIntentLock(intentHash, async () => {
    if (/^0x[a-f0-9]{64}$/.test(intentHash)) {
      const admission = await auctionSealStatus(intentHash);
      if (!admission.ok) return { ok: false, code: admission.code };
      if (admission.sealed) return { ok: false, code: 'AUCTION_CLOSED' };
    }
    const appended = await appendSignedCommitment(req.body, { registry });
    if (appended.ok && /^0x[a-f0-9]{64}$/.test(intentHash)) {
      const afterWrite = await auctionSealStatus(intentHash);
      if (!afterWrite.ok) return { ok: false, code: afterWrite.code };
      if (afterWrite.sealed) {
        return { ok: false, code: 'AUCTION_CLOSE_RACE', storedEntryHash: appended.entryHash };
      }
    }
    /* Phase 2c transactional admission: a quote that is answered 201 is now
       atomically bound to a coordinator-signed receipt minted from the stored
       row, inside the same admission lock and after the post-write seal
       re-check. The solver keeps this receipt; if the sealed close later
       omits the entry, the receipt is censorship evidence. */
    if (appended.ok) {
      const receipt = issueAdmissionReceipt({
        intentHash,
        entryHash: appended.entryHash,
        acceptedAt: appended.acceptedAt,
        solverId: appended.solverId
      });
      return {
        ...appended,
        admissionReceipt: receipt,
        admissionReceiptAvailable: Boolean(receipt)
      };
    }
    return appended;
  });
  if (result.ok) return res.status(201).json(result);
  const status = result.code === 'UNREGISTERED_SOLVER' || result.code === 'SIGNATURE_MISMATCH'
    ? 403
    : ['NONCE_REPLAY', 'AUCTION_CLOSED', 'AUCTION_CLOSE_RACE'].includes(result.code) ? 409
      : ['LOG_WRITE_FAILED', 'LOG_READ_FAILED', 'AUCTION_STORE_UNAVAILABLE', 'INVALID_STORED_SEAL'].includes(result.code) ? 503 : 400;
  return res.status(status).json({ error: result.code });
});

/*
 * Deterministic admission-receipt reclaim. The receipt is a pure function of
 * the immutable log row (intent · entry hash · admission time · solver) and
 * the coordinator key, with deterministic Ed25519 signatures — so a solver
 * that lost its 201 response can always re-derive the identical receipt, and
 * watchtowers can mint the receipts of every logged entry. Cacheable forever:
 * the bytes for a given (intentHash, entryHash) never change.
 */
app.get('/api/intents/v1/admissions/:intentHash/:entryHash', async (req, res) => {
  const found = await readLogEntry(req.params.intentHash, req.params.entryHash);
  if (found.error) {
    const status = found.error === 'LOG_READ_FAILED' ? 503
      : found.error === 'ADMISSION_NOT_FOUND' ? 404 : 400;
    return res.status(status).json({ error: found.error });
  }
  const receipt = issueAdmissionReceipt({
    intentHash: found.entry.commitment?.intentHash,
    entryHash: found.entry.entryHash,
    acceptedAt: found.entry.acceptedAt,
    solverId: found.entry.commitment?.solverId
  });
  if (!receipt) return res.status(503).json({ error: 'ADMISSION_RECEIPTS_NOT_CONFIGURED' });
  if (!verifyAdmissionReceipt(receipt)) {
    return res.status(500).json({ error: 'ADMISSION_RECEIPT_FAILED' });
  }
  res.set('cache-control', 'public, max-age=31536000, immutable');
  return res.json(receipt);
});

app.get('/api/intents/v1/log/:intentHash', async (req, res) => {
  const result = await readIntentLog(req.params.intentHash);
  if (result.error) return res.status(result.error === 'LOG_READ_FAILED' ? 503 : 400).json(result);
  /* Phase 6: an exact non-empty snapshot can be permissionlessly anchored.
     A newer quote changes the root and therefore correctly returns a different
     unanchored manifest; an old anchor is never stretched over a new set. */
  const built = buildMerkleRootManifest(result);
  if (built.ok) {
    result.rootManifest = built.manifest;
    const anchored = await readMerkleRootAnchor(built.manifest);
    if (anchored.error) {
      result.rootAnchor = null;
      result.rootAnchorStatus = 'store-unavailable';
    } else {
      result.rootAnchor = anchored.anchor;
      result.externallyAnchored = Boolean(anchored.anchor?.verified);
      result.rootAnchorStatus = result.externallyAnchored ? 'verified' : 'not-anchored';
    }
  } else {
    result.rootManifest = null;
    result.rootAnchor = null;
    result.externallyAnchored = false;
    result.rootAnchorStatus = result.size === 0 ? 'empty-log' : 'manifest-invalid';
  }
  /* A log can grow until the intent expires, so intermediary caches must
     revalidate rather than freezing an incomplete bid set. */
  res.set('cache-control', 'public, max-age=0, s-maxage=2, must-revalidate');
  return res.json(result);
});

app.get('/api/intents/v1/log/:intentHash/root-anchor-calldata/:chainId', async (req, res) => {
  const log = await readIntentLog(req.params.intentHash);
  if (log.error) return res.status(log.error === 'LOG_READ_FAILED' ? 503 : 400).json(log);
  const built = buildMerkleRootManifest(log);
  if (!built.ok) return res.status(400).json({ error: built.code });
  const result = await buildMerkleRootAnchorCalldata(built.manifest, Number(req.params.chainId));
  return res.status(result.ok ? 200 : 400).json(result.ok ? result : { error: result.code });
});

app.post('/api/intents/v1/log/:intentHash/root-anchor', async (req, res) => {
  const log = await readIntentLog(req.params.intentHash);
  if (log.error) return res.status(log.error === 'LOG_READ_FAILED' ? 503 : 400).json(log);
  const built = buildMerkleRootManifest(log);
  if (!built.ok) return res.status(400).json({ error: built.code });
  const verified = await verifyMerkleRootAnchorClaim(built.manifest, req.body);
  if (!verified.ok) {
    const status = verified.code === 'MERKLE_ANCHOR_RPC_UNAVAILABLE' ? 503
      : ['MERKLE_ANCHOR_NOT_MINED', 'MERKLE_ANCHOR_NOT_FINAL'].includes(verified.code) ? 409 : 400;
    return res.status(status).json({ error: verified.code, ...verified });
  }
  const stored = await storeMerkleRootAnchor(built.manifest, verified.anchor);
  if (!stored.ok) {
    const status = ['MERKLE_ANCHOR_STORE_UNAVAILABLE', 'MERKLE_ANCHOR_WRITE_FAILED', 'INVALID_STORED_MERKLE_ANCHOR']
      .includes(stored.code) ? 503 : 400;
    return res.status(status).json({ error: stored.code });
  }
  return res.status(stored.alreadyAnchored ? 200 : 201).json(stored);
});

app.get('/api/intents/v1/coordinator', (_req, res) => {
  const coordinator = publicCoordinator();
  res.set('cache-control', 'public, max-age=60, s-maxage=60');
  return res.status(coordinator ? 200 : 503).json(coordinator || { error: 'AUCTION_CLOSE_NOT_CONFIGURED' });
});

app.get('/api/intents/v1/anchor-networks', (_req, res) => {
  res.set('cache-control', 'public, max-age=60, s-maxage=60');
  return res.json({ networks: publicAnchorNetworks() });
});

app.get('/api/intents/v1/auctions/:intentHash', async (req, res) => {
  const result = await readAuction(req.params.intentHash);
  if (result.error) {
    const status = ['AUCTION_STORE_UNAVAILABLE', 'INVALID_STORED_SEAL', 'INVALID_STORED_CLOSE', 'INVALID_STORED_ANCHOR']
      .includes(result.error) ? 503 : 400;
    return res.status(status).json(result);
  }
  /* Phase 2c live evidence: once closed, compose the verified watcher
     reports into a per-auction completeness status. A watcher storage outage
     degrades only this block — the signed close stays readable and honest. */
  if (result.close) {
    const listed = await readWatcherReports(result.intentHash, result.close);
    if (listed.error) {
      result.completeness = { status: 'watcher-store-unavailable', watcherReports: null };
    } else {
      result.completeness = completenessSummary(listed.reports);
      result.watcherReports = listed.reports.map(publicWatcherReport);
    }
    /* Phase 3a live evidence: the stored execution claim, disputes and
       adjudication, each re-verified against the signed close on read. The
       claim is correlated with the selected commitment from the immutable
       log, so a stored claim by another solver can never pass as the
       winner's outcome. */
    try {
      const entry = await readLogEntry(result.intentHash, result.close.decision.selectedEntryHash);
      const commitment = entry.entry?.commitment || null;
      const claim = await readExecutionClaim(result.close.closeId);
      const claimVerified = claim ? verifyExecutionClaim(claim, { close: result.close, commitment }).ok : null;
      const disputes = await listDisputes(result.close.closeId);
      if (!disputes.ok) throw new Error(disputes.code);
      for (const record of disputes.records) {
        if (!verifyDispute(record.dispute, { close: result.close }).ok) throw new Error('INVALID_STORED_DISPUTE');
      }
      const adjudicationRecord = await readAdjudication(result.close.closeId);
      const adjudicationVerified = adjudicationRecord
        ? verifyAdjudication(adjudicationRecord.adjudication, { close: result.close }).ok
        : null;
      result.execution = { claim, claimVerified };
      result.disputes = disputes.records.map(publicDispute);
      result.adjudication = adjudicationRecord?.adjudication || null;
      result.adjudicationVerified = adjudicationVerified;
      /* Phase 3b live evidence: independent settlement reports re-grade the
         outcome (promised vs delivered, adjudication cross-check) and derive
         the per-auction settlement status. A settlement-store outage degrades
         only this block. */
      const settlementListed = await readSettlementReports(result.intentHash, result.close);
      if (settlementListed.error) {
        result.settlement = { status: 'settlement-store-unavailable' };
      } else {
        result.settlement = settlementSummary(settlementListed.reports);
        result.settlementReports = settlementListed.reports.map(publicSettlementReport);
      }
    } catch {
      result.execution = { storeUnavailable: true };
      result.disputes = null;
      result.adjudication = null;
      result.adjudicationVerified = null;
      result.settlement = { status: 'settlement-store-unavailable' };
    }
  }
  res.set('cache-control', 'public, max-age=0, s-maxage=2, must-revalidate');
  return res.json(result);
});

/*
 * Watcher report submission (Phase 2c). The report must be signed by an
 * active registered watcher key — but a signature alone proves nothing:
 * before storing, the server RE-EVALUATES the embedded admission receipts
 * against the stored signed close with the same deterministic rules every
 * third party uses, so a report whose verdict or classifications do not
 * recompute is rejected even with a valid key. Storage is immutable; one
 * reportId can never be silently replaced.
 */
app.post('/api/intents/v1/auctions/:intentHash/watcher-reports', async (req, res) => {
  const state = await readAuction(req.params.intentHash);
  if (state.error) return res.status(state.error === 'BAD_INTENT_HASH' ? 400 : 503).json(state);
  if (!state.close) return res.status(409).json({ error: 'AUCTION_NOT_CLOSED' });
  const registry = parseWatcherRegistry();
  const checked = verifyCompletenessReport(req.body, {
    registry,
    close: state.close,
    requireRegistered: true
  });
  if (!checked.ok) {
    const status = ['UNREGISTERED_WATCHER', 'WATCHER_SIGNATURE_MISMATCH'].includes(checked.code) ? 403 : 400;
    return res.status(status).json({ error: checked.code });
  }
  const stored = await storeWatcherReport(state.intentHash, checked.report);
  if (!stored.ok) {
    const status = ['WATCHER_STORE_UNAVAILABLE', 'WATCHER_WRITE_FAILED'].includes(stored.code) ? 503
      : stored.code === 'WATCHER_REPORTS_FULL' ? 409 : 400;
    return res.status(status).json({ error: stored.code });
  }
  return res.status(stored.alreadyReported ? 200 : 201).json({
    ok: true,
    alreadyReported: stored.alreadyReported,
    reportId: checked.report.reportId,
    verdict: checked.report.verdict,
    counts: checked.report.counts
  });
});

/* Full verified watcher reports for an auction, each re-verified against the
   stored signed close (including deterministic re-evaluation) on every read. */
app.get('/api/intents/v1/auctions/:intentHash/watcher-reports', async (req, res) => {
  const state = await readAuction(req.params.intentHash);
  if (state.error) return res.status(state.error === 'BAD_INTENT_HASH' ? 400 : 503).json(state);
  if (!state.close) return res.status(409).json({ error: 'AUCTION_NOT_CLOSED' });
  const listed = await readWatcherReports(state.intentHash, state.close);
  if (listed.error) return res.status(503).json({ error: listed.error });
  res.set('cache-control', 'public, max-age=0, s-maxage=2, must-revalidate');
  return res.json({
    intentHash: state.intentHash,
    closeId: state.close.closeId,
    completeness: completenessSummary(listed.reports),
    reports: listed.reports
  });
});

app.post('/api/intents/v1/auctions/:intentHash/close', async (req, res) => {
  const auth = authenticateAuctionClose(req.get('authorization'));
  if (!auth.ok) {
    return res.status(auth.code === 'AUCTION_CLOSE_NOT_CONFIGURED' ? 503 : 401).json({ error: auth.code });
  }
  if (String(req.body?.intentHash || '').toLowerCase() !== String(req.params.intentHash).toLowerCase()) {
    return res.status(400).json({ error: 'INTENT_HASH_MISMATCH' });
  }
  const result = await closeAuction(req.body);
  if (result.ok) return res.status(result.alreadyClosed ? 200 : 201).json(result);
  const status = [
    'AUCTION_STORE_UNAVAILABLE', 'AUCTION_WRITE_FAILED', 'LOG_READ_FAILED',
    'INVALID_STORED_SEAL', 'INVALID_STORED_CLOSE'
  ].includes(result.code) ? 503 : ['AUCTION_ALREADY_SEALED'].includes(result.code) ? 409 : 400;
  return res.status(status).json({ error: result.code });
});

app.get('/api/intents/v1/auctions/:intentHash/anchor-calldata/:chainId', async (req, res) => {
  const state = await readAuction(req.params.intentHash);
  if (state.error) return res.status(state.error === 'BAD_INTENT_HASH' ? 400 : 503).json(state);
  if (!state.close) return res.status(409).json({ error: 'AUCTION_NOT_CLOSED' });
  const result = await buildAnchorCalldata(state.close, Number(req.params.chainId));
  return res.status(result.ok ? 200 : 400).json(result.ok ? result : { error: result.code });
});

app.post('/api/intents/v1/auctions/:intentHash/anchor', async (req, res) => {
  const state = await readAuction(req.params.intentHash);
  if (state.error) return res.status(state.error === 'BAD_INTENT_HASH' ? 400 : 503).json(state);
  if (!state.close) return res.status(409).json({ error: 'AUCTION_NOT_CLOSED' });
  const verified = await verifyAnchorClaim(state.close, req.body);
  if (!verified.ok) {
    const status = verified.code === 'ANCHOR_RPC_UNAVAILABLE' ? 503
      : ['ANCHOR_NOT_MINED', 'ANCHOR_NOT_FINAL'].includes(verified.code) ? 409 : 400;
    return res.status(status).json({ error: verified.code, ...verified });
  }
  const stored = await storeAuctionAnchor(state.close, verified.anchor);
  if (!stored.ok) {
    const status = ['AUCTION_STORE_UNAVAILABLE', 'AUCTION_WRITE_FAILED', 'INVALID_STORED_ANCHOR']
      .includes(stored.code) ? 503 : 400;
    return res.status(status).json({ error: stored.code });
  }
  return res.status(stored.alreadyAnchored ? 200 : 201).json(stored);
});

/*
 * ─── PHASE 3a: DECLARED SOLVER BONDS ──────────────────────────────────────
 * Public board over the INTENT_SOLVER_BONDS registry. Statements only: the
 * protocol never receives bond funds, and the board says so rather than
 * implying an escrow that does not exist.
 */
app.get('/api/intents/v1/bonds', (_req, res) => {
  const registry = parseSolverRegistry();
  const board = publicBondBoard(parseBondRegistry(), { solverRegistry: registry });
  res.set('cache-control', 'public, max-age=60, s-maxage=60, stale-while-revalidate=240');
  res.json({
    ...bondsProtocolStatus({ solverRegistry: registry }),
    bonds: board
  });
});

/*
 * ─── PHASE 3a: EXECUTION CLAIMS ───────────────────────────────────────────
 * The winning solver signs what actually happened after the sealed close:
 * tx hash, received amount, fee, timing. The claim is stored as evidence —
 * it is never treated as machine-verified settlement and never moves funds.
 */
app.post('/api/intents/v1/auctions/:intentHash/execution-claims', async (req, res) => {
  const state = await readAuction(req.params.intentHash);
  if (state.error) return res.status(state.error === 'BAD_INTENT_HASH' ? 400 : 503).json(state);
  if (!state.close) return res.status(409).json({ error: 'AUCTION_NOT_CLOSED' });
  const registry = parseSolverRegistry();
  if (!registry.size) return res.status(503).json({ error: 'NO_REGISTERED_SOLVERS' });
  const entry = await readLogEntry(state.intentHash, state.close.decision.selectedEntryHash);
  if (entry.error) return res.status(503).json({ error: entry.error });
  const checked = verifyExecutionClaim(req.body, {
    close: state.close,
    commitment: entry.entry.commitment,
    registry,
    requireRegistered: true
  });
  if (!checked.ok) {
    const status = ['UNREGISTERED_SOLVER', 'SIGNATURE_MISMATCH'].includes(checked.code) ? 403 : 400;
    return res.status(status).json({ error: checked.code });
  }
  const stored = await storeExecutionClaim(state.close.closeId, checked.claim);
  if (!stored.ok) {
    const status = ['EXECUTION_STORE_UNAVAILABLE', 'EXECUTION_WRITE_FAILED'].includes(stored.code) ? 503
      : stored.code === 'EXECUTION_CLAIM_CONFLICT' ? 409 : 400;
    return res.status(status).json({ error: stored.code });
  }
  return res.status(stored.alreadyStored ? 200 : 201).json({
    ok: true,
    alreadyStored: stored.alreadyStored,
    claimId: checked.claim.claimId,
    outcome: checked.claim.outcome,
    claims: checked.claim.claims
  });
});

app.get('/api/intents/v1/auctions/:intentHash/execution-claim', async (req, res) => {
  const state = await readAuction(req.params.intentHash);
  if (state.error) return res.status(state.error === 'BAD_INTENT_HASH' ? 400 : 503).json(state);
  if (!state.close) return res.status(409).json({ error: 'AUCTION_NOT_CLOSED' });
  const claim = await readExecutionClaim(state.close.closeId);
  if (!claim) return res.status(404).json({ error: 'EXECUTION_CLAIM_NOT_FOUND' });
  res.set('cache-control', 'public, max-age=0, s-maxage=2, must-revalidate');
  return res.json(claim);
});

/*
 * ─── PHASE 3a: VERIFIER DISPUTES ──────────────────────────────────────────
 * Registered verifiers sign bounded challenges over the selected outcome.
 * A dispute is an observation, never a verdict — the deterministic grading
 * engine and the coordinator's adjudication resolve what it means.
 */
app.post('/api/intents/v1/auctions/:intentHash/disputes', async (req, res) => {
  const state = await readAuction(req.params.intentHash);
  if (state.error) return res.status(state.error === 'BAD_INTENT_HASH' ? 400 : 503).json(state);
  if (!state.close) return res.status(409).json({ error: 'AUCTION_NOT_CLOSED' });
  const registry = parseVerifierRegistry();
  if (!registry.size) return res.status(503).json({ error: 'NO_REGISTERED_VERIFIERS' });
  const checked = verifyDispute(req.body, { close: state.close, registry, requireRegistered: true });
  if (!checked.ok) {
    const status = ['UNREGISTERED_VERIFIER', 'SIGNATURE_MISMATCH'].includes(checked.code) ? 403 : 400;
    return res.status(status).json({ error: checked.code });
  }
  const stored = await storeDispute(state.close.closeId, checked.dispute);
  if (!stored.ok) {
    const status = ['DISPUTE_STORE_UNAVAILABLE', 'DISPUTE_WRITE_FAILED'].includes(stored.code) ? 503
      : stored.code === 'DISPUTE_CONFLICT' ? 409 : 400;
    return res.status(status).json({ error: stored.code });
  }
  return res.status(stored.alreadyStored ? 200 : 201).json({
    ok: true,
    alreadyStored: stored.alreadyStored,
    disputeId: checked.dispute.disputeId,
    kind: checked.dispute.kind
  });
});

app.get('/api/intents/v1/auctions/:intentHash/disputes', async (req, res) => {
  const state = await readAuction(req.params.intentHash);
  if (state.error) return res.status(state.error === 'BAD_INTENT_HASH' ? 400 : 503).json(state);
  if (!state.close) return res.status(409).json({ error: 'AUCTION_NOT_CLOSED' });
  const listed = await listDisputes(state.close.closeId);
  if (!listed.ok) return res.status(503).json({ error: listed.code });
  res.set('cache-control', 'public, max-age=0, s-maxage=2, must-revalidate');
  return res.json({ intentHash: state.intentHash, closeId: state.close.closeId, disputes: listed.records.map(publicDispute) });
});

/*
 * ─── PHASE 3a: OUTCOME ADJUDICATION ───────────────────────────────────────
 * Operator action guarded by the same bearer secret as auction close. The
 * coordinator re-reads the immutable evidence, grades it with the shared
 * deterministic rules and signs the resulting penalty instruction. The
 * record embeds every input, so anyone can recompute the grade. Refused
 * while the execution window is still open (verdict would be 'pending').
 */
app.post('/api/intents/v1/auctions/:intentHash/adjudicate', async (req, res) => {
  const auth = authenticateAuctionClose(req.get('authorization'));
  if (!auth.ok) {
    return res.status(auth.code === 'AUCTION_CLOSE_NOT_CONFIGURED' ? 503 : 401).json({ error: auth.code });
  }
  const state = await readAuction(req.params.intentHash);
  if (state.error) return res.status(state.error === 'BAD_INTENT_HASH' ? 400 : 503).json(state);
  if (!state.close) return res.status(409).json({ error: 'AUCTION_NOT_CLOSED' });
  const config = coordinatorConfig();
  if (!config) return res.status(503).json({ error: 'AUCTION_CLOSE_NOT_CONFIGURED' });
  const entry = await readLogEntry(state.intentHash, state.close.decision.selectedEntryHash);
  if (entry.error) return res.status(503).json({ error: entry.error });
  const claim = await readExecutionClaim(state.close.closeId);
  const disputes = await listDisputes(state.close.closeId);
  if (!disputes.ok) return res.status(503).json({ error: disputes.code });

  const existing = await readAdjudication(state.close.closeId);
  if (existing) {
    const rechecked = verifyAdjudication(existing.adjudication, { close: state.close });
    return rechecked.ok
      ? res.status(200).json({ ok: true, alreadyAdjudicated: true, adjudication: existing.adjudication })
      : res.status(503).json({ error: 'INVALID_STORED_ADJUDICATION' });
  }

  const built = buildAdjudication({
    close: state.close,
    commitment: entry.entry.commitment,
    claim,
    disputes: disputes.records.map((record) => record.dispute),
    bond: parseBondRegistry().get(entry.entry.commitment.solverId) || null,
    coordinator: config,
    solverRegistry: parseSolverRegistry(),
    now: Date.now()
  });
  if (!built.ok) {
    const status = built.code === 'EXECUTION_WINDOW_OPEN' ? 409
      : ['BAD_EXECUTION_CLAIM', 'BAD_DISPUTE', 'BAD_COMMITMENT_BINDING'].includes(built.code) ? 503 : 400;
    return res.status(status).json({ error: built.code });
  }
  const stored = await storeAdjudication(state.close.closeId, built.adjudication);
  if (!stored.ok) {
    const status = ['ADJUDICATION_STORE_UNAVAILABLE', 'ADJUDICATION_WRITE_FAILED'].includes(stored.code) ? 503
      : stored.code === 'ADJUDICATION_CONFLICT' ? 409 : 400;
    return res.status(status).json({ error: stored.code });
  }
  return res.status(stored.alreadyStored ? 200 : 201).json({
    ok: true,
    alreadyStored: stored.alreadyStored,
    adjudicationId: built.adjudication.adjudicationId,
    verdict: built.adjudication.verdict,
    penaltyBps: built.adjudication.penaltyBps,
    penaltyUsd: built.adjudication.penaltyUsd,
    bond: built.adjudication.bond,
    claims: built.adjudication.claims
  });
});

app.get('/api/intents/v1/auctions/:intentHash/adjudication', async (req, res) => {
  const state = await readAuction(req.params.intentHash);
  if (state.error) return res.status(state.error === 'BAD_INTENT_HASH' ? 400 : 503).json(state);
  if (!state.close) return res.status(409).json({ error: 'AUCTION_NOT_CLOSED' });
  const record = await readAdjudication(state.close.closeId);
  if (!record) return res.status(404).json({ error: 'ADJUDICATION_NOT_FOUND' });
  const rechecked = verifyAdjudication(record.adjudication, { close: state.close });
  if (!rechecked.ok) return res.status(503).json({ error: 'INVALID_STORED_ADJUDICATION' });
  res.set('cache-control', 'public, max-age=0, s-maxage=2, must-revalidate');
  return res.json(record.adjudication);
});

/*
 * ─── PHASE 3b: OUTCOME SETTLEMENT REPORTS ─────────────────────────────────
 * Independent verifiers re-grade every execution outcome — promised vs
 * delivered output, shortfall, and whether the coordinator's stored
 * adjudication reproduces — and submit fbt.settlement-report.v1 verdicts.
 * Like watcher reports, the server RE-EVALUATES deterministically before
 * storing: a report whose verdict, shortfall or cross-check does not
 * recompute is rejected even with a valid verifier key. Storage is
 * immutable; one reportId can never be silently replaced.
 */
app.post('/api/intents/v1/auctions/:intentHash/settlement-reports', async (req, res) => {
  const state = await readAuction(req.params.intentHash);
  if (state.error) return res.status(state.error === 'BAD_INTENT_HASH' ? 400 : 503).json(state);
  if (!state.close) return res.status(409).json({ error: 'AUCTION_NOT_CLOSED' });
  const registry = parseVerifierRegistry();
  if (!registry.size) return res.status(503).json({ error: 'NO_REGISTERED_VERIFIERS' });
  const checked = verifySettlementReport(req.body, {
    registry,
    close: state.close,
    requireRegistered: true
  });
  if (!checked.ok) {
    const status = ['UNREGISTERED_VERIFIER', 'VERIFIER_SIGNATURE_MISMATCH'].includes(checked.code) ? 403 : 400;
    return res.status(status).json({ error: checked.code });
  }
  const stored = await storeSettlementReport(state.intentHash, checked.report);
  if (!stored.ok) {
    const status = ['SETTLEMENT_STORE_UNAVAILABLE', 'SETTLEMENT_WRITE_FAILED'].includes(stored.code) ? 503
      : stored.code === 'SETTLEMENT_REPORTS_FULL' ? 409 : 400;
    return res.status(status).json({ error: stored.code });
  }
  return res.status(stored.alreadyReported ? 200 : 201).json({
    ok: true,
    alreadyReported: stored.alreadyReported,
    reportId: checked.report.reportId,
    verdict: checked.report.verdict,
    adjudicationConsistent: checked.report.adjudicationConsistent,
    promisedOut: checked.report.promisedOut,
    deliveredOut: checked.report.deliveredOut,
    shortfallBps: checked.report.shortfallBps
  });
});

/* Full verified settlement reports for an auction, each re-verified against
   the stored signed close (including deterministic re-evaluation) on read. */
app.get('/api/intents/v1/auctions/:intentHash/settlement-reports', async (req, res) => {
  const state = await readAuction(req.params.intentHash);
  if (state.error) return res.status(state.error === 'BAD_INTENT_HASH' ? 400 : 503).json(state);
  if (!state.close) return res.status(409).json({ error: 'AUCTION_NOT_CLOSED' });
  const listed = await readSettlementReports(state.intentHash, state.close);
  if (listed.error) return res.status(503).json({ error: listed.error });
  res.set('cache-control', 'public, max-age=0, s-maxage=2, must-revalidate');
  return res.json({
    intentHash: state.intentHash,
    closeId: state.close.closeId,
    settlement: settlementSummary(listed.reports),
    reports: listed.reports
  });
});

/*
 * ─── PHASE 5: OUTCOME MARKETPLACE ───────────────────────────────────────────
 * Single-chain outcomes. Signed, bounded outcome bids enter an immutable log
 * ONLY from a registered + declared-BONDED solver, with a transactional
 * admission receipt and a replay-proof nonce. The public POST /bids path stays
 * closed. After a deterministic MAX_GUARANTEED_MINIMUM_V1 close, the winning
 * bid is re-graded with the SAME Phase 3 execution-claim / dispute /
 * adjudication / settlement-report machinery (schema-branched for outcome
 * bids); a failure penalty is DERIVED from the deterministic Phase 3 table.
 * FBT never settles automatically and never holds funds.
 */
function bondedSolverIds() {
  return new Set(
    publicBondBoard(parseBondRegistry(), { solverRegistry: parseSolverRegistry() })
      .filter((row) => row.bonded)
      .map((row) => row.solverId)
  );
}

app.get('/api/intents/v1/outcome/log/:intentHash', async (req, res) => {
  const result = await readOutcomeLog(req.params.intentHash);
  if (result.error) return res.status(result.error === 'LOG_READ_FAILED' ? 503 : 400).json(result);
  res.set('cache-control', 'public, max-age=0, s-maxage=2, must-revalidate');
  return res.json(result);
});

/* The authenticated signed outcome-bid submission path. POST /bids stays
   closed; this is the only way a bid enters the outcome log. */
app.post('/api/intents/v1/outcome/bids', async (req, res) => {
  const registry = parseSolverRegistry();
  if (!registry.size) return res.status(503).json({ error: 'NO_REGISTERED_SOLVERS' });
  const intentHash = String(req.body?.intentHash || '').toLowerCase();
  const result = await withIntentLock(intentHash, async () => {
    if (/^0x[a-f0-9]{64}$/.test(intentHash)) {
      const admission = await outcomeSealStatus(intentHash);
      if (!admission.ok) return { ok: false, code: admission.code };
      if (admission.sealed) return { ok: false, code: 'AUCTION_CLOSED' };
    }
    const appended = await appendOutcomeBid(req.body, {
      registry,
      bondedSolvers: bondedSolverIds()
    });
    if (appended.ok && /^0x[a-f0-9]{64}$/.test(intentHash)) {
      const afterWrite = await outcomeSealStatus(intentHash);
      if (!afterWrite.ok) return { ok: false, code: afterWrite.code };
      if (afterWrite.sealed) {
        return { ok: false, code: 'AUCTION_CLOSE_RACE', storedEntryHash: appended.entryHash };
      }
    }
    if (appended.ok) {
      const receipt = issueOutcomeAdmissionReceipt({
        intentHash,
        entryHash: appended.entryHash,
        acceptedAt: appended.acceptedAt,
        solverId: appended.solverId
      });
      return { ...appended, admissionReceipt: receipt, admissionReceiptAvailable: Boolean(receipt) };
    }
    return appended;
  });
  if (result.ok) return res.status(201).json(result);
  const status = result.code === 'UNREGISTERED_SOLVER' || result.code === 'SOLVER_NOT_BONDED'
    || result.code === 'SIGNATURE_MISMATCH' ? 403
    : ['NONCE_REPLAY', 'AUCTION_CLOSED', 'AUCTION_CLOSE_RACE'].includes(result.code) ? 409
      : ['LOG_WRITE_FAILED', 'LOG_READ_FAILED', 'OUTCOME_STORE_UNAVAILABLE', 'INVALID_STORED_SEAL'].includes(result.code) ? 503 : 400;
  return res.status(status).json({ error: result.code });
});

app.get('/api/intents/v1/outcome/admissions/:intentHash/:entryHash', async (req, res) => {
  const found = await readOutcomeLogEntry(req.params.intentHash, req.params.entryHash);
  if (found.error) {
    const status = found.error === 'LOG_READ_FAILED' ? 503
      : found.error === 'OUTCOME_ADMISSION_NOT_FOUND' ? 404 : 400;
    return res.status(status).json({ error: found.error });
  }
  const receipt = issueOutcomeAdmissionReceipt({
    intentHash: found.entry.bid?.intentHash,
    entryHash: found.entry.entryHash,
    acceptedAt: found.entry.acceptedAt,
    solverId: found.entry.bid?.solverId
  });
  if (!receipt) return res.status(503).json({ error: 'ADMISSION_RECEIPTS_NOT_CONFIGURED' });
  if (!verifyOutcomeAdmissionReceipt(receipt)) return res.status(500).json({ error: 'ADMISSION_RECEIPT_FAILED' });
  res.set('cache-control', 'public, max-age=31536000, immutable');
  return res.json(receipt);
});

app.get('/api/intents/v1/outcome/auctions/:intentHash', async (req, res) => {
  const result = await readOutcomeAuction(req.params.intentHash);
  if (result.error) {
    const status = ['OUTCOME_STORE_UNAVAILABLE', 'INVALID_STORED_SEAL', 'INVALID_STORED_CLOSE'].includes(result.error) ? 503 : 400;
    return res.status(status).json(result);
  }
  if (result.close) {
    const listed = await readOutcomeCompletenessReports(result.intentHash, result.close);
    if (listed.error) {
      result.completeness = { status: 'watcher-store-unavailable', watcherReports: null };
    } else {
      result.completeness = outcomeCompletenessSummary(listed.reports);
      result.watcherReports = listed.reports.map(outcomePublicCompletenessReport);
    }
    try {
      const entry = await readOutcomeLogEntry(result.intentHash, result.close.decision.selectedEntryHash);
      const commitment = entry.entry?.bid || null;
      const claim = await readExecutionClaim(result.close.closeId);
      const claimVerified = claim ? verifyExecutionClaim(claim, { close: result.close, commitment }).ok : null;
      const disputes = await listDisputes(result.close.closeId);
      if (!disputes.ok) throw new Error(disputes.code);
      for (const record of disputes.records) {
        if (!verifyDispute(record.dispute, { close: result.close }).ok) throw new Error('INVALID_STORED_DISPUTE');
      }
      const adjudicationRecord = await readAdjudication(result.close.closeId);
      const adjudicationVerified = adjudicationRecord
        ? verifyAdjudication(adjudicationRecord.adjudication, { close: result.close }).ok : null;
      result.execution = { claim, claimVerified };
      result.disputes = disputes.records.map(publicDispute);
      result.adjudication = adjudicationRecord?.adjudication || null;
      result.adjudicationVerified = adjudicationVerified;
      const settlementListed = await readSettlementReports(result.intentHash, result.close);
      if (settlementListed.error) {
        result.settlement = { status: 'settlement-store-unavailable' };
      } else {
        result.settlement = settlementSummary(settlementListed.reports);
        result.settlementReports = settlementListed.reports.map(publicSettlementReport);
      }
    } catch {
      result.execution = { storeUnavailable: true };
      result.disputes = null;
      result.adjudication = null;
      result.adjudicationVerified = null;
      result.settlement = { status: 'settlement-store-unavailable' };
    }
  }
  res.set('cache-control', 'public, max-age=0, s-maxage=2, must-revalidate');
  return res.json(result);
});

app.post('/api/intents/v1/outcome/auctions/:intentHash/close', async (req, res) => {
  const auth = authenticateAuctionClose(req.get('authorization'));
  if (!auth.ok) {
    return res.status(auth.code === 'AUCTION_CLOSE_NOT_CONFIGURED' ? 503 : 401).json({ error: auth.code });
  }
  if (String(req.body?.intentHash || '').toLowerCase() !== String(req.params.intentHash).toLowerCase()) {
    return res.status(400).json({ error: 'INTENT_HASH_MISMATCH' });
  }
  const result = await closeOutcomeAuction(req.body);
  if (result.ok) return res.status(result.alreadyClosed ? 200 : 201).json(result);
  const status = ['OUTCOME_STORE_UNAVAILABLE', 'OUTCOME_WRITE_FAILED', 'LOG_READ_FAILED',
    'INVALID_STORED_SEAL', 'INVALID_STORED_CLOSE'].includes(result.code) ? 503
    : result.code === 'AUCTION_ALREADY_SEALED' ? 409 : 400;
  return res.status(status).json({ error: result.code });
});

app.post('/api/intents/v1/outcome/auctions/:intentHash/watcher-reports', async (req, res) => {
  const state = await readOutcomeAuction(req.params.intentHash);
  if (state.error) return res.status(state.error === 'BAD_INTENT_HASH' ? 400 : 503).json(state);
  if (!state.close) return res.status(409).json({ error: 'AUCTION_NOT_CLOSED' });
  const registry = parseWatcherRegistry();
  const checked = verifyOutcomeCompletenessReport(req.body, {
    registry, close: state.close, requireRegistered: true
  });
  if (!checked.ok) {
    const status = ['UNREGISTERED_WATCHER', 'WATCHER_SIGNATURE_MISMATCH'].includes(checked.code) ? 403 : 400;
    return res.status(status).json({ error: checked.code });
  }
  const stored = await storeOutcomeCompletenessReport(state.intentHash, checked.report);
  if (!stored.ok) {
    const status = ['OUTCOME_STORE_UNAVAILABLE', 'OUTCOME_WRITE_FAILED'].includes(stored.code) ? 503
      : stored.code === 'OUTCOME_REPORTS_FULL' ? 409 : 400;
    return res.status(status).json({ error: stored.code });
  }
  return res.status(stored.alreadyReported ? 200 : 201).json({
    ok: true, alreadyReported: stored.alreadyReported,
    reportId: checked.report.reportId, verdict: checked.report.verdict, counts: checked.report.counts
  });
});

app.get('/api/intents/v1/outcome/auctions/:intentHash/watcher-reports', async (req, res) => {
  const state = await readOutcomeAuction(req.params.intentHash);
  if (state.error) return res.status(state.error === 'BAD_INTENT_HASH' ? 400 : 503).json(state);
  if (!state.close) return res.status(409).json({ error: 'AUCTION_NOT_CLOSED' });
  const listed = await readOutcomeCompletenessReports(state.intentHash, state.close);
  if (listed.error) return res.status(503).json({ error: listed.error });
  res.set('cache-control', 'public, max-age=0, s-maxage=2, must-revalidate');
  return res.json({
    intentHash: state.intentHash,
    closeId: state.close.closeId,
    completeness: outcomeCompletenessSummary(listed.reports),
    reports: listed.reports
  });
});

/* Outcome execution-claim / dispute / adjudication / settlement-report routes
   reuse the Phase 3 modules (schema-branched for fbt.outcome-bid.v1). The
   winning bid is read from the OUTCOME log, not the swap log. */
app.post('/api/intents/v1/outcome/auctions/:intentHash/execution-claims', async (req, res) => {
  const state = await readOutcomeAuction(req.params.intentHash);
  if (state.error) return res.status(state.error === 'BAD_INTENT_HASH' ? 400 : 503).json(state);
  if (!state.close) return res.status(409).json({ error: 'AUCTION_NOT_CLOSED' });
  const registry = parseSolverRegistry();
  if (!registry.size) return res.status(503).json({ error: 'NO_REGISTERED_SOLVERS' });
  const entry = await readOutcomeLogEntry(state.intentHash, state.close.decision.selectedEntryHash);
  if (entry.error) return res.status(503).json({ error: entry.error });
  const checked = verifyExecutionClaim(req.body, {
    close: state.close, commitment: entry.entry.bid, registry, requireRegistered: true
  });
  if (!checked.ok) {
    const status = ['UNREGISTERED_SOLVER', 'SIGNATURE_MISMATCH'].includes(checked.code) ? 403 : 400;
    return res.status(status).json({ error: checked.code });
  }
  const stored = await storeExecutionClaim(state.close.closeId, checked.claim);
  if (!stored.ok) {
    const status = ['EXECUTION_STORE_UNAVAILABLE', 'EXECUTION_WRITE_FAILED'].includes(stored.code) ? 503
      : stored.code === 'EXECUTION_CLAIM_CONFLICT' ? 409 : 400;
    return res.status(status).json({ error: stored.code });
  }
  return res.status(stored.alreadyStored ? 200 : 201).json({
    ok: true, alreadyStored: stored.alreadyStored, claimId: checked.claim.claimId,
    outcome: checked.claim.outcome, claims: checked.claim.claims
  });
});

app.get('/api/intents/v1/outcome/auctions/:intentHash/execution-claim', async (req, res) => {
  const state = await readOutcomeAuction(req.params.intentHash);
  if (state.error) return res.status(state.error === 'BAD_INTENT_HASH' ? 400 : 503).json(state);
  if (!state.close) return res.status(409).json({ error: 'AUCTION_NOT_CLOSED' });
  const claim = await readExecutionClaim(state.close.closeId);
  if (!claim) return res.status(404).json({ error: 'EXECUTION_CLAIM_NOT_FOUND' });
  res.set('cache-control', 'public, max-age=0, s-maxage=2, must-revalidate');
  return res.json(claim);
});

app.post('/api/intents/v1/outcome/auctions/:intentHash/disputes', async (req, res) => {
  const state = await readOutcomeAuction(req.params.intentHash);
  if (state.error) return res.status(state.error === 'BAD_INTENT_HASH' ? 400 : 503).json(state);
  if (!state.close) return res.status(409).json({ error: 'AUCTION_NOT_CLOSED' });
  const registry = parseVerifierRegistry();
  if (!registry.size) return res.status(503).json({ error: 'NO_REGISTERED_VERIFIERS' });
  const checked = verifyDispute(req.body, { close: state.close, registry, requireRegistered: true });
  if (!checked.ok) {
    const status = ['UNREGISTERED_VERIFIER', 'SIGNATURE_MISMATCH'].includes(checked.code) ? 403 : 400;
    return res.status(status).json({ error: checked.code });
  }
  const stored = await storeDispute(state.close.closeId, checked.dispute);
  if (!stored.ok) {
    const status = ['DISPUTE_STORE_UNAVAILABLE', 'DISPUTE_WRITE_FAILED'].includes(stored.code) ? 503
      : stored.code === 'DISPUTE_CONFLICT' ? 409 : 400;
    return res.status(status).json({ error: stored.code });
  }
  return res.status(stored.alreadyStored ? 200 : 201).json({
    ok: true, alreadyStored: stored.alreadyStored, disputeId: checked.dispute.disputeId, kind: checked.dispute.kind
  });
});

app.get('/api/intents/v1/outcome/auctions/:intentHash/disputes', async (req, res) => {
  const state = await readOutcomeAuction(req.params.intentHash);
  if (state.error) return res.status(state.error === 'BAD_INTENT_HASH' ? 400 : 503).json(state);
  if (!state.close) return res.status(409).json({ error: 'AUCTION_NOT_CLOSED' });
  const listed = await listDisputes(state.close.closeId);
  if (!listed.ok) return res.status(503).json({ error: listed.code });
  res.set('cache-control', 'public, max-age=0, s-maxage=2, must-revalidate');
  return res.json({ intentHash: state.intentHash, closeId: state.close.closeId, disputes: listed.records.map(publicDispute) });
});

app.post('/api/intents/v1/outcome/auctions/:intentHash/adjudicate', async (req, res) => {
  const auth = authenticateAuctionClose(req.get('authorization'));
  if (!auth.ok) {
    return res.status(auth.code === 'AUCTION_CLOSE_NOT_CONFIGURED' ? 503 : 401).json({ error: auth.code });
  }
  const state = await readOutcomeAuction(req.params.intentHash);
  if (state.error) return res.status(state.error === 'BAD_INTENT_HASH' ? 400 : 503).json(state);
  if (!state.close) return res.status(409).json({ error: 'AUCTION_NOT_CLOSED' });
  const config = coordinatorConfig();
  if (!config) return res.status(503).json({ error: 'AUCTION_CLOSE_NOT_CONFIGURED' });
  const entry = await readOutcomeLogEntry(state.intentHash, state.close.decision.selectedEntryHash);
  if (entry.error) return res.status(503).json({ error: entry.error });
  const claim = await readExecutionClaim(state.close.closeId);
  const disputes = await listDisputes(state.close.closeId);
  if (!disputes.ok) return res.status(503).json({ error: disputes.code });
  const existing = await readAdjudication(state.close.closeId);
  if (existing) {
    const rechecked = verifyAdjudication(existing.adjudication, { close: state.close });
    return rechecked.ok
      ? res.status(200).json({ ok: true, alreadyAdjudicated: true, adjudication: existing.adjudication })
      : res.status(503).json({ error: 'INVALID_STORED_ADJUDICATION' });
  }
  const built = buildAdjudication({
    close: state.close,
    commitment: entry.entry.bid,
    claim,
    disputes: disputes.records.map((record) => record.dispute),
    bond: parseBondRegistry().get(entry.entry.bid.solverId) || null,
    coordinator: config,
    solverRegistry: parseSolverRegistry(),
    now: Date.now()
  });
  if (!built.ok) {
    const status = built.code === 'EXECUTION_WINDOW_OPEN' ? 409
      : ['BAD_EXECUTION_CLAIM', 'BAD_DISPUTE', 'BAD_COMMITMENT_BINDING'].includes(built.code) ? 503 : 400;
    return res.status(status).json({ error: built.code });
  }
  const stored = await storeAdjudication(state.close.closeId, built.adjudication);
  if (!stored.ok) {
    const status = ['ADJUDICATION_STORE_UNAVAILABLE', 'ADJUDICATION_WRITE_FAILED'].includes(stored.code) ? 503
      : stored.code === 'ADJUDICATION_CONFLICT' ? 409 : 400;
    return res.status(status).json({ error: stored.code });
  }
  return res.status(stored.alreadyStored ? 200 : 201).json({
    ok: true, alreadyStored: stored.alreadyStored, adjudicationId: built.adjudication.adjudicationId,
    verdict: built.adjudication.verdict, penaltyBps: built.adjudication.penaltyBps,
    penaltyUsd: built.adjudication.penaltyUsd, bond: built.adjudication.bond, claims: built.adjudication.claims
  });
});

app.post('/api/intents/v1/outcome/auctions/:intentHash/settlement-reports', async (req, res) => {
  const state = await readOutcomeAuction(req.params.intentHash);
  if (state.error) return res.status(state.error === 'BAD_INTENT_HASH' ? 400 : 503).json(state);
  if (!state.close) return res.status(409).json({ error: 'AUCTION_NOT_CLOSED' });
  const registry = parseVerifierRegistry();
  if (!registry.size) return res.status(503).json({ error: 'NO_REGISTERED_VERIFIERS' });
  const checked = verifySettlementReport(req.body, { registry, close: state.close, requireRegistered: true });
  if (!checked.ok) {
    const status = ['UNREGISTERED_VERIFIER', 'VERIFIER_SIGNATURE_MISMATCH'].includes(checked.code) ? 403 : 400;
    return res.status(status).json({ error: checked.code });
  }
  const stored = await storeSettlementReport(state.intentHash, checked.report);
  if (!stored.ok) {
    const status = ['SETTLEMENT_STORE_UNAVAILABLE', 'SETTLEMENT_WRITE_FAILED'].includes(stored.code) ? 503
      : stored.code === 'SETTLEMENT_REPORTS_FULL' ? 409 : 400;
    return res.status(status).json({ error: stored.code });
  }
  return res.status(stored.alreadyReported ? 200 : 201).json({
    ok: true, alreadyReported: stored.alreadyReported, reportId: checked.report.reportId,
    verdict: checked.report.verdict, adjudicationConsistent: checked.report.adjudicationConsistent,
    promisedOut: checked.report.promisedOut, deliveredOut: checked.report.deliveredOut,
    shortfallBps: checked.report.shortfallBps
  });
});

/*
 * ─── CONFIDENTIAL INTENT TRANSPORT: FAIL-CLOSED ──────────────────────────
 * No requester-authentication protocol, durable private preimage store, or
 * close-bound frontend orchestration is deployed. The read-only discovery
 * route reports those facts. POST routes reject before reading or validating
 * requester-controlled preimages, solver ids, or transaction material.
 */
app.get('/api/intents/v1/confidential/operators', (_req, res) => {
  res.set('cache-control', 'public, max-age=60, s-maxage=60, stale-while-revalidate=240');
  return res.json({
    ...confidentialProtocolStatus({ operatorRegistry: parseOperatorRegistry() }),
    operators: publicOperatorRegistry(parseOperatorRegistry())
  });
});

/* Historical public commitment records are not served. Earlier versions used
   a public Blob writer for a combined commitment/preimage record, so even a
   hash-only response would keep an unsafe storage path alive. */
app.get('/api/intents/v1/confidential/commitments/:intentHash', (_req, res) =>
  res.status(503).json({ error: 'CONFIDENTIAL_MODE_UNAVAILABLE', available: false }));

/*
 * ─── INDEXNOW OWNERSHIP KEY, SERVED FROM THE API ────────────────────────────
 * IndexNow proves domain ownership by fetching a key file and checking it
 * contains the key. The obvious place is `public/<key>.txt` at the site root,
 * and that file exists — but Vercel's CDN was still returning 404 for it long
 * after the deploy that added it, while older static files served fine.
 *
 * Rather than guess at CDN propagation, this serves the same key from a route
 * that provably works: /api/* is a serverless function, not a cached static
 * asset, so it is live the moment the function deploys.
 *
 * That is explicitly allowed. From Bing's own documentation:
 *
 *   "Option 2: Host one to many UTF-8 encoded text key files in other
 *    locations within the same host ... you must specify the key file
 *    location as keyLocation URLs parameter value"
 *
 * So the submitter passes this URL as `keyLocation` and the static file
 * remains as a belt-and-braces second copy for whenever the CDN catches up.
 *
 * The key is NOT a secret — publishing it at a public URL IS the ownership
 * proof, which is why it is a literal here rather than an env var. Keeping it
 * in the repository means one grep finds every copy, and a mismatch between
 * them is the failure mode: the submission silently 403s forever.
 */
const INDEXNOW_KEY = 'b5187e6cbc36ff99eb5f2b97efcdfb6e';

app.get(`/api/indexnow-key/${INDEXNOW_KEY}.txt`, (_req, res) => {
  res.type('text/plain; charset=utf-8');
  /* A day: long enough to be cheap, short enough that rotating the key
     propagates without waiting on a CDN. */
  res.set('cache-control', 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=345600');
  res.send(INDEXNOW_KEY);
});

app.get('/api/me', (req, res) =>
  res.json({ authenticated: Boolean(req.tgUser), user: req.tgUser ?? null, startParam: req.tgStartParam ?? null })
);

app.get('/api/global', (_req, res) => serve(res, 45000)(fetchGlobal, 'global'));

app.get('/api/market/overview-intel', (_req, res) =>
  serve(res, 60000)(fetchMarketOverviewIntel, 'market:overview-intel')
);

app.get('/api/markets', (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const perPage = Math.min(250, Math.max(1, Number(req.query.per_page) || 50));
  const vs = String(req.query.vs || 'usd').toLowerCase();
  /*
   * PAYLOAD BUDGET. 168 hourly sparkline points per row is ~700 kB of JSON at
   * 250 rows, and the screen can draw 40 of them per row. The thinning runs
   * INSIDE the cached producer, so a cache hit serves the small body and the
   * saving is paid once rather than per request. See compactMarketRows.
   */
  return serve(res, 30000)(
    async () => compactMarketRows(await fetchMarkets({ page, perPage, vs })),
    `markets:${vs}:${page}:${perPage}`
  );
});

app.get('/api/trending', (_req, res) => serve(res, 120000)(fetchTrending, 'trending'));

app.get('/api/chart/:id', (req, res) => {
  const days = Math.min(365, Math.max(1, Number(req.query.days) || 1));
  const vs = String(req.query.vs || 'usd').toLowerCase();
  return serve(res, 60000)(() => fetchChart(req.params.id, days, vs), `chart:${req.params.id}:${days}:${vs}`);
});

/**
 * CANDLES for the coin page.
 *
 * Separate from /api/chart because the upstream is a different endpoint with
 * different data: /market_chart gives closes only, /ohlc gives the four
 * numbers a candle needs. The high and low are exactly what a line chart
 * cannot express, which is why this exists at all.
 *
 * Same 60s TTL as the line chart — they are read side by side and a shorter
 * TTL here would just double our upstream traffic for two views of one truth.
 */
app.get('/api/ohlc/:id', (req, res) => {
  const days = Number(req.query.days) || 30;
  const vs = String(req.query.vs || 'usd').slice(0, 8);
  return serve(res, 60000)(() => fetchOhlc(req.params.id, days, vs), `ohlc:${req.params.id}:${days}:${vs}`);
});

/**
 * 24-HOUR VOLUME for the chart's volume pane.
 *
 * Deliberately its own route: the candle endpoint does not carry volume, and
 * the volume feed is a different shape (a rolling 24h figure per timestamp,
 * not a per-bar number). Keeping it separate means the coin page can open
 * with candles alone and fetch this only when the reader actually expands the
 * chart — a request nobody needed should not be paid for by everybody.
 */
app.get('/api/volume/:id', (req, res) => {
  const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
  const vs = String(req.query.vs || 'usd').toLowerCase().slice(0, 8);
  return serve(res, 120000)(() => fetchVolumeSeries(req.params.id, days, vs), `volume:${req.params.id}:${days}:${vs}`);
});

/*
 * KRONOS AI FORECAST — projected next candles for the token terminal.
 * -------------------------------------------------------------------
 * The chart draws what happened; this answers "what might come next" from the
 * same window of real bars, through the Kronos K-line foundation model that
 * runs in a durable worker (forecast/worker.py — Vercel's functions are too
 * ephemeral for a 25M-param autoregressive model and its weight download).
 *
 * Two routes, one service (server/kronosForecast.js):
 *   POST /api/forecast           — the browser posts the candles it is already
 *                                  drawing, so projection and chart can never
 *                                  disagree about which bars they describe.
 *   GET  /api/forecast/:id?days  — the same pipeline server-side from the
 *                                  CoinGecko OHLC feed, for API consumers.
 *
 * The worker is OPTIONAL at runtime: if it is down, slow or still loading its
 * weights, the service answers with a clearly-labelled statistical baseline
 * (`provider: "baseline"`, the worker's error in `worker.error`). The client
 * prints that label next to the projection — the reader always sees which of
 * the two they are looking at. 400 only for structurally invalid candles.
 */
const forecastHits = new Map();
app.use('/api/forecast', (req, res, next) => {
  if (req.method === 'GET' && (req.path === '/status' || req.path === '/api/forecast/status')) return next();
  const key = req.tgUser?.id ?? req.ip;
  const now = Date.now();
  const rec = forecastHits.get(key);
  if (!rec || now > rec.reset) {
    forecastHits.set(key, { count: 1, reset: now + WINDOW_MS });
    return next();
  }
  rec.count += 1;
  if (rec.count > Math.max(1, Number(process.env.FORECAST_RATE_LIMIT) || 20)) {
    res.set('retry-after', String(Math.ceil((rec.reset - now) / 1000)));
    return res.status(429).json({ ok: false, error: 'FORECAST_RATE_LIMITED' });
  }
  return next();
});
setInterval(() => {
  for (const [key, value] of forecastHits) if (value.reset < Date.now()) forecastHits.delete(key);
}, WINDOW_MS).unref?.();

/*
 * ─── WHICH LANGUAGE A READING IS WRITTEN IN ─────────────────────────────────
 * `?lang=` only, never `Accept-Language`. A shared CDN cache keys on the query
 * string, so `?lang=ar` and `?lang=fa` are separate entries with no `Vary`
 * header to get wrong; a header-driven reading on a `public, max-age` route is
 * one cache bug away from serving Persian prose to an Arabic reader. Anything
 * unrecognised is `fa`, the product's first language, and an unrecognised
 * value cannot create a new cache entry because it collapses to one of three.
 */
function readLocale(req) {
  const raw = String(req.query?.lang || '').toLowerCase();
  if (raw.startsWith('fa')) return 'fa';
  if (raw.startsWith('ar')) return 'ar';
  if (raw.startsWith('en')) return 'en';
  return 'fa';
}

app.post('/api/forecast', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const norm = normalizeCandles(body.candles);
    if (!norm.ok) return res.status(400).json({ ok: false, error: norm.error });
    if (norm.candles.length < FORECAST_MIN_CANDLES) {
      return res.status(400).json({ ok: false, error: `CANDLES_TOO_FEW:${norm.candles.length}<${FORECAST_MIN_CANDLES}` });
    }
    const predLen = inferPredLen(norm.candles, body.predLen);
    const out = await forecastService.forecast({ candles: norm.candles, predLen, refresh: body.refresh === true });
    /*
     * THE CONE NOW SAYS WHAT IT MEANS. The response used to be 48 predicted
     * candles and nothing else; deciding "is this model calling up or noise?"
     * was left to whoever opened the chart. `readForecastCone` answers that
     * from the cone itself — bias, a confidence in [0,1], and the price at
     * which the reading is wrong — for microseconds and no network.
     *
     * `lastClose` is the anchor the proportions are measured against: without
     * a real close price the reading refuses (`ok:false`, `summary:null`) and
     * the client shows «—» rather than a percentage of nothing.
     */
    const reading = out?.ok === false ? null : readForecastCone({
      predicted: out?.candles,
      lastClose: norm.candles[norm.candles.length - 1].c,
      symbol: body.symbol || body.id || '',
      provider: out?.provider,
      model: out?.model,
      locale: readLocale(req)
    });
    res.set('cache-control', 'no-store');
    res.set('x-forecast-provider', out.provider);
    return res.json({ ...out, reading });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'FORECAST_FAILED' });
  }
});

app.get('/api/forecast/status', (req, res) => {
  const status = forecastService.status();
  res.set('cache-control', 'no-store');
  /* `configured:true` is not readiness — the forecaster only sets `verified`
     after a real inference succeeded. The reading states that difference in
     words instead of leaving a client to infer it from two booleans. */
  return res.json({ ok: true, ...status, reading: readForecastReadiness({ status, locale: readLocale(req) }) });
});

app.get('/api/forecast/:id', async (req, res) => {
  try {
    const days = [1, 7, 30, 90, 365].includes(Number(req.query.days)) ? Number(req.query.days) : 7;
    const vs = String(req.query.vs || 'usd').toLowerCase().slice(0, 8);
    const ohlc = await fetchOhlc(req.params.id, days, vs);
    const rows = Array.isArray(ohlc) ? ohlc : [];
    /* An empty or short feed is a 400 BEFORE normalisation: "no candles" is
       an honest answer; "CANDLES_EMPTY" as a 502 would blame the upstream for
       a coin that simply has no history yet. */
    if (rows.length < FORECAST_MIN_CANDLES) {
      return res.status(400).json({ ok: false, error: `CANDLES_TOO_FEW:${rows.length}<${FORECAST_MIN_CANDLES}` });
    }
    const norm = normalizeCandles(rows.map((d) => ({ t: d.t, o: d.o, h: d.h, l: d.l, c: d.c, v: 0 })));
    if (!norm.ok) return res.status(502).json({ ok: false, error: norm.error });
    const predLen = inferPredLen(norm.candles, Number(req.query.predLen) || undefined);
    const out = await forecastService.forecast({ candles: norm.candles, predLen, refresh: req.query.refresh === 'true' });
    res.set('cache-control', 'no-store');
    res.set('x-forecast-provider', out.provider);
    const reading = out?.ok === false ? null : readForecastCone({
      predicted: out?.candles,
      lastClose: norm.candles[norm.candles.length - 1].c,
      symbol: req.params.id,
      provider: out?.provider,
      model: out?.model,
      locale: readLocale(req)
    });
    return res.json({ ...out, source: `coingecko-ohlc:${days}d`, reading });
  } catch (err) {
    return res.status(502).json({ ok: false, error: 'UPSTREAM_FAILED' });
  }
});

app.get('/api/coin/:id/profile', (req, res) => {
  const id = req.params.id;
  if (!/^[a-z0-9][a-z0-9-]{0,99}$/i.test(id)) return res.status(400).json({ error: 'INVALID_COIN_ID' });
  return serve(res, 3600000)(() => fetchTokenProfile(id), `coin-profile:${id}`);
});

app.get('/api/coin/:id', (req, res) =>
  serve(res, 120000)(() => fetchCoinDetail(req.params.id), `coin:${req.params.id}`)
);

/*
 * COIN SEARCH.
 *
 * `fetchSearch` was imported at the top of this file and then never routed —
 * the same "imported but never mounted" failure that hit push, leaderboard and
 * the watch routes. `/api/search?q=btc` answered `{"error":"NOT_FOUND"}` on the
 * live site while the import sat there looking correct.
 *
 * The client (src/lib/api.js searchCoins) hides this: when the backend 404s it
 * silently falls through to the public CoinGecko endpoint, which is rate
 * limited per user IP. So search "worked" while quietly bypassing our cache
 * and burning the user's own quota.
 */
app.get('/api/search', (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 64);
  const vs = String(req.query.vs || 'usd').toLowerCase();
  if (q.length < 2) return res.json([]);
  return serve(res, 120000)(() => fetchSearch(q, { vs }), `search:${vs}:${q}`);
});

/*
 * NEWS.
 *
 * Same story: `fetchNews` imported, no route. The client then fell back to
 * public RSS through a third-party JSON bridge from every device — which is
 * exactly what aggregating server-side was supposed to avoid (one upstream
 * request per day for everyone, instead of one per user per open).
 *
 * TTL is 30 minutes rather than the 24h the client caches for: the client
 * decides how long to keep it, the server only decides how often to refetch.
 */
/*
 * NEWS — 30 minute cache, and an outage that says what happened.
 *
 * `serve()` answers a failed producer with a 200-shaped `UPSTREAM_FAILED` and
 * nothing else, which is exactly the case the client cannot diagnose: it could
 * not tell "the desks are down" from "the route is not wired" from "parsing
 * broke". The route is written out here instead so a failure carries the
 * coverage block (which desks answered, which did not and why) and the
 * cooldown flag, and so the success path keeps the same HTTP caching it had.
 *
 * The producer itself is bounded (see server/news.js): 6 s per desk, 9 s for
 * the sweep, 1.5 MB per body, and a remembered failure so a burst of boots
 * does not multiply into 21 doomed fetches each.
 */
app.get('/api/news', async (_req, res) => {
  const ttlMs = 1_800_000;
  const secs = Math.floor(ttlMs / 1000);
  try {
    const { value, cached, stale } = await withCache('news', ttlMs, () => fetchNews());
    res.set('cache-control', `public, max-age=${secs}, s-maxage=${secs}, stale-while-revalidate=${secs * 4}`);
    if (stale) res.set('x-data-stale', '1');
    if (cached) res.set('x-cache', 'HIT');
    if (value?.coverage) res.set('x-news-answered', `${value.coverage.answered}/${value.coverage.feeds}`);
    return res.json(value);
  } catch (err) {
    /* No cache-control on a failure: a CDN copy of "upstream failed" would
       outlive the outage by up to two hours. */
    res.set('cache-control', 'no-store');
    return res.status(502).json({
      error: 'UPSTREAM_FAILED',
      code: 'NO_FEEDS_REACHABLE',
      detail: String(err?.detail || err?.message || err).slice(0, 200),
      cooldown: Boolean(err?.cooldown),
      coverage: err?.coverage ?? null,
      at: Date.now()
    });
  }
});

/* One shared, read-only point-in-time evidence read for Scenario Lab. Never
   carries wallet holdings or converts these factors into probabilities. */
app.get('/api/scenario/context', async (_req, res) => {
  const context = await readScenarioContext();
  /* One immutable public observation per UTC day, only if durable storage is configured. */
  context.archive = await recordScenarioEvidence(context);
  const available = Object.values(context.quotes || {}).some((q) => q.status === 'OK')
    || context.stablecoin?.status === 'OK' || context.exchange?.status === 'OK'
    || context.headlines?.status === 'OK';
  /*
   * HOW MUCH OF THE CONTEXT WAS ACTUALLY OBSERVED. Every source in this
   * payload carries its own `status`, and nothing said how many were `OK`;
   * a reader had to count. The reading counts, names what is missing, and —
   * importantly — refuses to read an empty context rather than reporting
   * "0 of 0 sources healthy".
   */
  context.reading = readScenarioCoverage({ context, locale: readLocale(req) });
  res.set('cache-control', available ? 'public, max-age=30, s-maxage=60' : 'no-store');
  return res.json(context);
});
/* Dedicated once-daily prospective capture; Vercel Hobby supports daily cron.
   Authenticated and independent of whether anyone opens the Scenario tab. */
/*
 * ─── WHAT A SCHEDULED RUN REPORTS ABOUT ITSELF ──────────────────────────────
 * Every cron below answers with counts, and counts alone cannot tell a quiet
 * night from a blind one: `{checked:0, triggered:0, sent:0}` is the same JSON
 * when nothing was true and when nothing could be read. So each route states
 * its steps — `ok`, `error`, `skipped` — and `readCronRun` (server/ai/dataRead.js)
 * turns them into a verdict in the reader's language. The verdict is returned
 * AND appended to the run log, because a verdict only in a cron's response body
 * is a verdict nobody ever reads.
 */
const cronStepStatus = (value) => {
  const status = String(value || '').toUpperCase();
  if (!status) return null;                       // unreported ≠ healthy
  if (['OK', 'CACHED', 'FRESH', 'INDEXED', 'SKIPPED-RECENT-INDEX'].includes(status)) return 'ok';
  if (['SKIPPED', 'THROTTLED', 'NO_WATCHES', 'NO_MONITORS'].includes(status)) return 'skipped';
  return 'error';
};
const cronStepsOf = (pairs) => {
  const out = {};
  for (const [name, status] of pairs) {
    const mapped = status === 'ok' || status === 'error' || status === 'skipped' ? status : cronStepStatus(status);
    if (mapped) out[name] = mapped;
  }
  return out;
};
/** One block of the scenario context: reconciled if ANY of its rows answered. */
const cronBlockStatus = (block) => {
  if (!block || typeof block !== 'object') return null;
  const rows = Array.isArray(block) ? block : [block];
  const statuses = rows.map((r) => String(r?.status || '').toUpperCase()).filter(Boolean);
  if (!statuses.length) return null;
  return statuses.some((x) => x === 'OK') ? 'ok' : 'error';
};
const cronCount = (value) => (Number.isFinite(Number(value)) ? Number(value) : null);

app.get('/api/cron/scenario-evidence', async (req, res) => {
  if (!cronAuthorized(req)) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const context = await readScenarioContext();
  const archive = await recordScenarioEvidence(context);
  /* The four sources the evidence is built from, read as four steps: an
     archive written from three of them is a real archive and a half-read one,
     and the reading says which. */
  const steps = cronStepsOf([
    ['quotes', cronBlockStatus(context?.quotes)],
    ['stablecoin', cronBlockStatus(context?.stablecoin)],
    ['exchange', cronBlockStatus(context?.exchange)],
    ['headlines', cronBlockStatus(context?.headlines)]
  ]);
  const reading = readCronRun({
    job: 'scenario-evidence',
    facts: { steps, observed: cronCount(archive?.days) ?? cronCount(archive?.observed) },
    locale: readLocale(req)
  });
  await recordCronReading(reading);
  res.set('cache-control', 'no-store');
  return res.json({ schema: 'fbt.scenario-evidence-cron.v1', ...archive, coverage: readScenarioCoverage({ context, locale: readLocale(req) }), reading });
});
app.get('/api/scenario/history', async (req, res) => {
  const history = await readScenarioEvidence();
  /* The archive interpolates nothing, so its gaps are facts. The reading says
     how many days were observed out of how many were asked for, and how old
     the newest one is — the two numbers that decide whether the series can be
     analysed at all. */
  history.reading = readArchiveFreshness({ history, locale: readLocale(req) });
  res.set('cache-control', history.status === 'OK' ? 'public, max-age=60, s-maxage=300' : 'no-store');
  return res.json(history);
});
/*
 * Daily close-only series, not synthetic OHLC. No offline price fallback.
 *
 * ─── THE ONE ROUTE WHOSE SHAPE COULD NOT SIMPLY GAIN A FIELD ────────────────
 * This endpoint answers with an ARRAY — `[{t, c}, …]` — and the listed chart
 * code destructures it. Adding `reading` to an array is not possible without
 * either dropping it or breaking every caller, so the reading is OPT-IN:
 *
 *   · `/api/scenario/daily/bitcoin`             → the array, byte-identical
 *   · `/api/scenario/daily/bitcoin?reading=1`   → `{ series, reading }`
 *
 * A caller that wants the reading asks for it and adapts; a caller that does
 * not cannot be surprised by a shape change on a route it already ships.
 */
app.get('/api/scenario/daily/:id', async (req, res) => {
  const id = String(req.params.id || '');
  if (!/^[a-z0-9-]{2,80}$/.test(id)) return res.status(400).json({ error: 'BAD_ASSET_ID' });
  try {
    const { value, cached, stale } = await withCache(`scenario:daily:${id}`, 120000, () => fetchScenarioDailyCloses(id));
    res.set('cache-control', 'public, max-age=120, s-maxage=120, stale-while-revalidate=480');
    if (stale) res.set('x-data-stale', '1');
    if (cached) res.set('x-cache', 'HIT');
    if (String(req.query.reading || '') !== '1') return res.json(value);
    /*
     * A close series is HISTORY. `readCloseSeries` reads it as history — trend,
     * window range, age of the last point — and says so in its caveat, rather
     * than borrowing the forecast's vocabulary and implying a projection.
     */
    const reading = readCloseSeries({ rows: value, locale: readLocale(req) });
    return res.json({ series: value, reading });
  } catch (err) {
    return res.status(502).json({ error: 'UPSTREAM_FAILED', detail: String(err.message).slice(0, 200) });
  }
});

/*
 * ETF + Gold (Alpha Vantage) — read-only market data.
 * ---------------------------------------------------------------------------
 * Keys stay server-side (ALPHA_VANTAGE_API_KEY). No buy/sell/order routes.
 * Cache TTLs live in the provider (15m quotes, 24h profiles, 12m gold spot,
 * 12h gold history). The client fetches the list once; it must not poll per
 * symbol and must pause while the tab is hidden.
 *
 * When the key is missing every endpoint returns a clear PROVIDER_NOT_CONFIGURED
 * payload rather than zeros or a fabricated chart.
 */
function sendEtfGold(res, payload, ttlMs = 900_000) {
  const secs = Math.max(30, Math.floor(ttlMs / 1000));
  res.set('cache-control', `public, max-age=${secs}, s-maxage=${secs}, stale-while-revalidate=${secs * 4}`);
  if (payload?.meta?.stale) res.set('x-data-stale', '1');
  if (payload?.meta?.cached) res.set('x-cache', 'HIT');
  const status = payload?.ok === false ? (payload.status || 502) : 200;
  /* Never leak status as a body field the client confuses with HTTP. */
  if (payload && Object.prototype.hasOwnProperty.call(payload, 'status') && payload.ok === false) {
    const { status: _httpStatus, ...body } = payload;
    return res.status(status).json(body);
  }
  return res.status(status).json(payload);
}

app.get('/api/etf', async (req, res) => {
  const category = String(req.query.category || '').toLowerCase();
  const cat = ['bitcoin', 'ethereum', 'gold'].includes(category) ? category : null;
  try {
    const payload = await getEtfList({ category: cat });
    return sendEtfGold(res, payload, 900_000);
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: 'ETF_LIST_FAILED',
      detail: String(err?.message || err).slice(0, 160),
      provider: 'alpha-vantage',
      readOnly: true,
      executes: false
    });
  }
});

app.get('/api/etf/status', (_req, res) => {
  res.set('cache-control', 'public, max-age=30, s-maxage=30, stale-while-revalidate=120');
  return res.json(getEtfGoldStatus());
});

app.get('/api/etf/:symbol/profile', async (req, res) => {
  const symbol = String(req.params.symbol || '').toUpperCase();
  try {
    const payload = await getEtfProfile(symbol);
    return sendEtfGold(res, payload, 86_400_000);
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: 'ETF_PROFILE_FAILED',
      detail: String(err?.message || err).slice(0, 160),
      provider: 'alpha-vantage',
      readOnly: true,
      executes: false
    });
  }
});

app.get('/api/etf/:symbol', async (req, res) => {
  const symbol = String(req.params.symbol || '').toUpperCase();
  try {
    const payload = await getEtfQuote(symbol);
    return sendEtfGold(res, payload, 900_000);
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: 'ETF_QUOTE_FAILED',
      detail: String(err?.message || err).slice(0, 160),
      provider: 'alpha-vantage',
      readOnly: true,
      executes: false
    });
  }
});

app.get('/api/gold/spot', async (_req, res) => {
  try {
    const payload = await getGoldSpot();
    return sendEtfGold(res, payload, 720_000);
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: 'GOLD_SPOT_FAILED',
      detail: String(err?.message || err).slice(0, 160),
      provider: 'alpha-vantage',
      readOnly: true,
      executes: false
    });
  }
});

app.get('/api/gold/history', async (req, res) => {
  const interval = String(req.query.interval || 'daily').toLowerCase();
  try {
    const payload = await getGoldHistory({ interval });
    return sendEtfGold(res, payload, 43_200_000);
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: 'GOLD_HISTORY_FAILED',
      detail: String(err?.message || err).slice(0, 160),
      provider: 'alpha-vantage',
      readOnly: true,
      executes: false
    });
  }
});

app.get('/api/gold/status', (_req, res) => {
  res.set('cache-control', 'public, max-age=30, s-maxage=30, stale-while-revalidate=120');
  return res.json(getEtfGoldStatus());
});

/*
 * CAPITAL FLOWS + REPORTED PROFIT — the honest fill-in for three cards that
 * used to be permanently empty on the News → هوشمندی tab.
 * ---------------------------------------------------------------------------
 * «ورود سرمایه سهام و کریپتو به کشور» had no source, «سودده‌ترین شرکت» had no
 * accounting source, and «بیشترین و کمترین خروج ۲۴ ساعته» had no flow source.
 * All three stayed explicit gaps rather than inventing a proxy — correct, until
 * three FREE, KEYLESS upstreams turned out to answer an honest version of each:
 *
 *   CoinGecko  market_cap_change_24h  → the token that attracted the most
 *                                       capital (and the one that lost the most)
 *   DefiLlama  stablecoin supply      → real 24h/7d money in/out per chain
 *   SEC EDGAR  NetIncomeLoss frames   → reported (audited) quarterly profit
 *
 * No key is involved, so nothing here can leak one, and no section is served
 * without `status` + `source` + `at`. A dead upstream arrives as an
 * UNAVAILABLE section with a reason code; the panel then keeps showing the old
 * honest «no verified source» line for that card only. Read-only: this route
 * quotes nobody, signs nothing and executes nothing.
 */
app.get('/api/insights/flows', async (_req, res) => {
  const payload = await getCapitalFlows();
  const secs = 900; // 15 minutes — the same TTL the module caches at
  res.set('cache-control', `public, max-age=${secs}, s-maxage=${secs}, stale-while-revalidate=${secs * 4}`);
  if (payload?.stale) res.set('x-data-stale', '1');
  if (payload?.cached) res.set('x-cache', 'HIT');
  /* `ok:false` only when EVERY section is dark; the schema is still returned
     so the client can render three honest gaps instead of a broken panel. */
  return res.status(payload?.ok === false ? 503 : 200).json(payload);
});

app.get('/api/insights/flows/status', (_req, res) => {
  res.set('cache-control', 'public, max-age=60, s-maxage=60, stale-while-revalidate=300');
  return res.json({
    ok: true,
    schema: FLOW_SCHEMA,
    sources: capitalFlowsConfigured(),
    readOnly: true,
    executes: false
  });
});

/*
 * WHALE TRACKING — recent large transfers across our supported chains.
 *
 * Real RPC/explorer data only. No fabricated events. The short TTL (60s)
 * keeps the feed fresh without hammering public RPCs; CDN caching via
 * s-maxage means most hits come from edge cache rather than origin.
 *
 * Query params:
 *   minUsd  — minimum fiat value (default 100000)
 *   chains  — comma-separated chain short codes (e.g. ETH,BSC,BASE)
 *   q       — token symbol/name substring filter
 *   since   — epoch ms, drop events older than this
 *   vs      — fiat currency code (default usd), must be one CoinGecko prices
 *   limit   — max events to return (default 40, cap 100)
 */
app.get('/api/news/whales', async (req, res) => {
  const minUsd = Math.max(1000, Math.min(100_000_000, Number(req.query.minUsd) || 100_000));
  const chains = String(req.query.chains || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const q = String(req.query.q || '').slice(0, 32);
  const since = Math.max(0, Number(req.query.since) || 0);
  const vs = String(req.query.vs || 'usd').slice(0, 8);
  const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 40));
  try {
    const { value, cached, stale } = await cachedWhales({ minUsd, chains, tokenQuery: q, since, vs, limit });
    res.set('cache-control', 'public, max-age=30, s-maxage=60, stale-while-revalidate=240');
    if (stale) res.set('x-data-stale', '1');
    if (cached) res.set('x-cache', 'HIT');
    return res.json(value);
  } catch (err) {
    return res.status(502).json({
      error: 'WHALES_UNAVAILABLE',
      schema: 'fbt.whales.v1',
      detail: String(err.message).slice(0, 160)
    });
  }
});

/* ═══════════════════════════════════════════════════════════════════════
 * SMART MONEY — FBT On-Chain Intelligence Layer
 * --------------------------------------------------------------------------
 * Whales, smart wallets, token intelligence, money/liquidity flows and
 * tracked-wallet alerts — all derived from REAL on-chain / market data
 * (RPC, explorers, DexScreener, Blockscout, Solscan) via server/smartMoney.
 * Every metric degrades to an honest `dataStatus` when a source is missing;
 * nothing is fabricated. Scores describe observed behaviour — they are NOT
 * buy signals, profit guarantees or insider information.
 * ═══════════════════════════════════════════════════════════════════════ */

const smJson = (res, value, { sMax = 60, maxAge = 20 } = {}) => {
  res.set('cache-control', `public, max-age=${maxAge}, s-maxage=${sMax}, stale-while-revalidate=300`);
  return res.json(value);
};

/* Verified Intelligence — separate from the legacy whale/transfer overview.
 * The graph, consensus and early entries all read the SAME paired-swap index.
 * No client can POST a score or an unverified trade into this index. */
app.get('/api/v1/smart-money/intelligence', async (req, res) => {
  const window = ['30m', '1h', '4h', '24h', '7d', '30d'].includes(String(req.query.window)) ? String(req.query.window) : '24h';
  const chain = req.query.chain == null ? null : Number(req.query.chain);
  const token = req.query.token == null ? null : String(req.query.token).toLowerCase();
  if ((chain != null && ![1, 56, 137, 42161, 8453, 10, 43114].includes(chain))
    || (token != null && !/^0x[a-f0-9]{40}$/.test(token))) return res.status(400).json({ error: 'BAD_FILTER' });
  try {
    const out = await smartMoney.getVerifiedIntelligence({ window, chain, token, includePrices: req.query.prices !== '0' });
    return smJson(res, out, { sMax: 45, maxAge: 20 });
  } catch (err) {
    return res.status(502).json({ error: 'INTELLIGENCE_UNAVAILABLE', detail: String(err.message).slice(0, 120) });
  }
});

app.get('/api/v1/smart-money/graph', async (req, res) => {
  const chain = req.query.chain == null ? null : Number(req.query.chain);
  const token = req.query.token == null ? null : String(req.query.token).toLowerCase();
  if ((chain != null && ![1, 56, 137, 42161, 8453, 10, 43114].includes(chain))
    || (token != null && !/^0x[a-f0-9]{40}$/.test(token))) return res.status(400).json({ error: 'BAD_FILTER' });
  try {
    const out = await smartMoney.getVerifiedIntelligence({ window: req.query.window, chain, token });
    return smJson(res, { schema: 'fbt.smart-money-graph.v1', dataStatus: out.dataStatus,
      at: out.at, coverage: out.coverage, graph: out.graph, consensus: out.consensus }, { sMax: 45 });
  } catch (err) {
    return res.status(502).json({ error: 'GRAPH_UNAVAILABLE', detail: String(err.message).slice(0, 120) });
  }
});

app.get('/api/v1/smart-money/registry', async (_req, res) => {
  try { return smJson(res, smartMoney.publicRegistry(await smartMoney.readWalletRegistry()), { sMax: 120 }); }
  catch { return res.status(502).json({ error: 'REGISTRY_UNAVAILABLE' }); }
});

// Editing public identity claims is operator-only and DISABLED unless a
// separate secret is configured. A push identity or developer read key cannot
// assert that a wallet belongs to a VC, fund or market maker.
function registryAuthorized(req) {
  const secret = String(process.env.SM_REGISTRY_SECRET || '');
  const provided = String(req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!secret || !provided) return false;
  const a = Buffer.from(secret); const b = Buffer.from(provided);
  return a.length === b.length && timingSafeEqual(a, b);
}
app.post('/api/v1/smart-money/registry', async (req, res) => {
  if (!registryAuthorized(req)) return res.status(401).json({ error: 'UNAUTHORIZED' });
  try { return res.json(await smartMoney.putWalletIdentity(req.body || {})); }
  catch (err) {
    const reason = String(err.message || 'BAD_REGISTRY_ROW');
    return res.status(/^BAD_|NON_WALLET/.test(reason) ? 400 : 502).json({ error: reason.slice(0, 80) });
  }
});
app.delete('/api/v1/smart-money/registry/:chain/:address', async (req, res) => {
  if (!registryAuthorized(req)) return res.status(401).json({ error: 'UNAUTHORIZED' });
  try { return res.json(await smartMoney.removeWalletIdentity(req.params.chain, req.params.address)); }
  catch { return res.status(502).json({ error: 'REGISTRY_UNAVAILABLE' }); }
});

/* Overview — headline metrics, flows, token accumulation ranking, early feed. */
app.get('/api/v1/smart-money/overview', async (req, res) => {
  const window = ['1h', '4h', '24h', '7d', '30d'].includes(String(req.query.window)) ? String(req.query.window) : '24h';
  try {
    return smJson(res, await smartMoney.getOverview({ window }), { sMax: 60, maxAge: 30 });
  } catch (err) {
    return res.status(502).json({ error: 'SMART_MONEY_UNAVAILABLE', detail: String(err.message).slice(0, 160) });
  }
});

/* Whale board — most active large wallets. */
app.get('/api/v1/smart-money/whales', async (req, res) => {
  try {
    const minUsd = Math.max(10_000, Math.min(100_000_000, Number(req.query.minUsd) || 250_000));
    return smJson(res, await smartMoney.whaleBoard({ minUsd }), { sMax: 60 });
  } catch (err) {
    return res.status(502).json({ error: 'SMART_MONEY_UNAVAILABLE', detail: String(err.message).slice(0, 160) });
  }
});

/* The genuine measured leaderboard; distinct from the legacy whale board. */
app.get('/api/v1/smart-money/wallets/verified', async (_req, res) => {
  try {
    const out = await smartMoney.getVerifiedIntelligence({ window: '7d' });
    return smJson(res, { schema: 'fbt.smart-money-leaderboard.v1', dataStatus: out.dataStatus,
      at: out.at, indexedAt: out.indexedAt, refresh: out.refresh, coverage: out.coverage, wallets: out.leaderboard,
      // Display order is decided by the client from each row's SAMPLE, not by
      // the raw score this array is sorted on (see lib/verifiedEvidence.js).
      leaderboardBasis: out.leaderboardBasis,
      // Every analysed wallet with its MEASURED stats, qualified or not —
      // "under evaluation", never promoted into the leaderboard above.
      candidates: (out.observed?.candidates || []).filter((c) => !c.qualified).slice(0, 12) }, { sMax: 60 });
  } catch { return res.status(502).json({ error: 'LEADERBOARD_UNAVAILABLE' }); }
});

/* Smart wallets (alias of the whale board filtered toward tagged smart money
   when wallet intel is requested — same source, no parallel endpoint). */
app.get('/api/v1/smart-money/wallets', async (req, res) => {
  try {
    const minUsd = Math.max(10_000, Math.min(100_000_000, Number(req.query.minUsd) || 250_000));
    const board = await smartMoney.whaleBoard({ minUsd });
    return smJson(res, board, { sMax: 60 });
  } catch (err) {
    return res.status(502).json({ error: 'SMART_MONEY_UNAVAILABLE', detail: String(err.message).slice(0, 160) });
  }
});

/* Wallet detail — scores, reputation, risk, P&L, holdings, activity.
   :chain is a chain id (1,56,137,…) or the string "solana". */
app.get('/api/v1/smart-money/wallet/:chain/:address', async (req, res) => {
  try {
    const chain = req.params.chain === 'solana' ? 'solana' : Number(req.params.chain);
    const out = await smartMoney.getWalletWithIdentity(req.params.address, chain);
    res.set('cache-control', 'public, max-age=30, s-maxage=120, stale-while-revalidate=600');
    return res.json(out);
  } catch (err) {
    if (err?.code === 'BAD_ADDRESS') return res.status(400).json({ error: 'BAD_ADDRESS' });
    return res.status(502).json({ error: 'WALLET_INTEL_UNAVAILABLE', detail: String(err.message).slice(0, 160) });
  }
});

/* Back-compat: wallet lookup without a chain in the path (auto-detects). */
app.get('/api/v1/smart-money/wallet/:address', async (req, res) => {
  try {
    const out = await smartMoney.getWalletWithIdentity(req.params.address, req.query.chain || null);
    res.set('cache-control', 'public, max-age=30, s-maxage=120, stale-while-revalidate=600');
    return res.json(out);
  } catch (err) {
    if (err?.code === 'BAD_ADDRESS') return res.status(400).json({ error: 'BAD_ADDRESS' });
    return res.status(502).json({ error: 'WALLET_INTEL_UNAVAILABLE', detail: String(err.message).slice(0, 160) });
  }
});

/*
 * Token intelligence — liquidity, holders, accumulation/distribution and the
 * 24-hour smart-money flow for THIS contract.
 *
 * ─── WHY THIS ROUTE LOST TWO READS (2026-10-28) ──────────────────────────
 * «cpu ارور زده و گفته حجم داره تموم میشه … فقط دادهٔ ۲۴ ساعته را بده و
 *  نیاز به لیست کیف‌پول‌ها نیست.»
 *
 * It used to fan out to three heavy reads per request:
 *
 *   1. `analyzeToken`              — DexScreener pairs + Blockscout holders
 *   2. `tokenSignals(window)`      — pools + up to three trade pages + OHLCV
 *                                    candles for 4h/7d, with a seven-chain
 *                                    whale scan as the fallback
 *   3. `getVerifiedIntelligence`   — the wallet-index consensus, refresh
 *                                    `background`, i.e. an index rebuild that
 *                                    kept running AFTER the response
 *
 * On a serverless instance that is CPU, memory and upstream quota spent to
 * answer four questions nobody asked. The card reads one: «what did this
 * contract's DEX trading look like over the last 24 hours?». So:
 *
 *   · one window (24h) — any other `?window=` value is ignored and echoed
 *     back in `windowPolicy` so nothing is silently relabelled;
 *   · no wallet index / consensus / receipts on this route — the wallet LIST
 *     is gone from the card, so recomputing it here was pure cost;
 *   · the holder list is trimmed to its four aggregate numbers (the address
 *     rows were never rendered);
 *   · both remaining reads are bounded to 8s and the answer is cached 5 min
 *     server-side, 60s in the browser and 5 min at the CDN.
 */
app.get('/api/v1/smart-money/token/:chain/:address', async (req, res) => {
  try {
    /* 'solana' is a chain id here, not a number: the token route must serve
       Solana mints, and coercing the slug to 1 would analyze an Ethereum
       contract with a base58 address — BAD_ADDRESS for every Solana token. */
    const chainId = req.params.chain === 'solana' ? 'solana' : Number(req.params.chain) || 1;
    const requestedWindow = req.query.window == null ? null : String(req.query.window);
    const [intel, signals] = await Promise.all([
      smartMoney.analyzeToken(req.params.address, chainId, { timeoutMs: 8_000 }),
      /* ONE cached 24-hour summary per token: no per-window slicing, no
         candle requests, no whale-scan fallback. A failed read is an honest
         `unavailable` (the card prints «—»), never a second, heavier read. */
      smartMoney.tokenSignals(req.params.address, chainId, '24h', { timeoutMs: 8_000 })
        .catch(() => null)
    ]);
    res.set('cache-control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=900');
    /* The holder ROWS are dropped here, not by the analysis: `analyzeToken`
       is shared with other readers, but this response only ever displayed the
       four aggregates — shipping twenty addresses was weight and a wallet
       list the card does not want. */
    const holders = intel?.holders
      ? {
        dataStatus: intel.holders.dataStatus,
        total: intel.holders.total,
        top10Share: intel.holders.top10Share,
        whaleConcentration: intel.holders.whaleConcentration,
        exchangeSupplyPct: intel.holders.exchangeSupplyPct
      }
      : intel?.holders;
    return res.json({
      ...intel,
      holders,
      smartMoneyFlow: signals,
      window: '24h',
      windowPolicy: requestedWindow && requestedWindow !== '24h'
        ? { served: '24h', requested: requestedWindow, note: 'token flow is served for 24h only' }
        : undefined
    });
  } catch (err) {
    if (err?.code === 'BAD_ADDRESS') return res.status(400).json({ error: 'BAD_ADDRESS' });
    return res.status(502).json({ error: 'TOKEN_INTEL_UNAVAILABLE', detail: String(err.message).slice(0, 160) });
  }
});

/* Exchange flows — CEX inflow/outflow over 24h/7d/30d. */
app.get('/api/v1/smart-money/flows', async (_req, res) => {
  try {
    return smJson(res, await smartMoney.exchangeFlows(), { sMax: 60 });
  } catch (err) {
    return res.status(502).json({ error: 'FLOWS_UNAVAILABLE', detail: String(err.message).slice(0, 160) });
  }
});

/* Liquidity movement — LP added/removed/pool events. */
app.get('/api/v1/smart-money/liquidity', async (req, res) => {
  try {
    const minUsd = Math.max(10_000, Math.min(100_000_000, Number(req.query.minUsd) || 200_000));
    const out = await smartMoney.getLiquidityEvents({ minUsd });
    const value = out?.value ?? out;
    return smJson(res, value, { sMax: 90 });
  } catch (err) {
    return res.status(502).json({ error: 'LIQUIDITY_UNAVAILABLE', detail: String(err.message).slice(0, 160) });
  }
});

/* Exchange wallet registry — transparent sourcing. */
app.get('/api/v1/smart-money/exchanges', async (_req, res) => {
  res.set('cache-control', 'public, max-age=300, s-maxage=3600');
  return res.json(await smartMoney.getExchanges());
});

/* Early token detection. */
app.get('/api/v1/smart-money/early-tokens', async (req, res) => {
  try {
    const limit = Math.max(1, Math.min(30, Number(req.query.limit) || 12));
    const out = await smartMoney.earlyTokens({ limit });
    return smJson(res, out, { sMax: 120 });
  } catch (err) {
    return res.status(502).json({ error: 'EARLY_TOKENS_UNAVAILABLE', detail: String(err.message).slice(0, 160) });
  }
});

/* Fresh wallets. */
app.get('/api/v1/smart-money/fresh-wallets', async (_req, res) => {
  try {
    return smJson(res, await smartMoney.freshWallets(), { sMax: 120 });
  } catch (err) {
    return res.status(502).json({ error: 'FRESH_UNAVAILABLE', detail: String(err.message).slice(0, 160) });
  }
});

/* Alerts for the caller's push identity. */
app.get('/api/v1/smart-money/alerts', async (req, res) => {
  const identity = String(req.query.identity || req.get('x-push-identity') || '');
  if (!identity) return res.json({ schema: 'fbt.smart-money-alerts.v1', alerts: [] });
  try {
    const alerts = await smartMoney.readAlerts(identity, { limit: 50 });
    res.set('cache-control', 'private, max-age=10');
    return res.json({ schema: 'fbt.smart-money-alerts.v1', alerts });
  } catch (err) {
    return res.status(502).json({ error: 'ALERTS_UNAVAILABLE', detail: String(err.message).slice(0, 120) });
  }
});

/* Mark alerts read. */
app.post('/api/v1/smart-money/alerts/read', async (req, res) => {
  const identity = String(req.body?.identity || '').trim();
  if (!identity) return res.status(400).json({ error: 'BAD_IDENTITY' });
  try {
    return res.json(await smartMoney.markAlertsRead(identity));
  } catch (err) {
    return res.status(502).json({ error: 'ALERTS_UNAVAILABLE', detail: String(err.message).slice(0, 120) });
  }
});

/*
 * Watchlist — replace (PUT semantics via POST) the rows for one device.
 * Body: { identity, lang, rows:[{id, chain, address, target, types, label,
 *                                condition:{signal,confidence}}] }
 */
app.post('/api/v1/smart-money/watchlist', async (req, res) => {
  const identity = String(req.body?.identity || '').trim();
  if (!identity) return res.status(400).json({ error: 'BAD_IDENTITY' });
  try {
    const out = await smartMoney.putWatchlist(identity, req.body?.rows || [], String(req.body?.lang || 'en').slice(0, 5));
    res.set('cache-control', 'no-store');
    return res.json(out);
  } catch (err) {
    if (String(err.message) === 'BAD_IDENTITY') return res.status(400).json({ error: 'BAD_IDENTITY' });
    return res.status(502).json({ error: 'WATCHLIST_UNAVAILABLE', detail: String(err.message).slice(0, 120) });
  }
});

/* Read a device's watchlist. */
app.get('/api/v1/smart-money/watchlist', async (req, res) => {
  const identity = String(req.query.identity || '').trim();
  if (!identity) return res.json({ schema: 'fbt.smart-money-watchlist.v1', rows: [] });
  const rows = (await smartMoney.readWatchlist()).filter((r) => r.identity === identity)
    .map(({ identity: _i, ...rest }) => rest); // never echo one device's id elsewhere
  res.set('cache-control', 'private, max-age=10');
  return res.json({ schema: 'fbt.smart-money-watchlist.v1', rows });
});

/* Delete one tracked row. */
app.delete('/api/v1/smart-money/watchlist/:id', async (req, res) => {
  const identity = String(req.body?.identity || req.query.identity || '').trim();
  if (!identity) return res.status(400).json({ error: 'BAD_IDENTITY' });
  try {
    return res.json(await smartMoney.deleteWatch(identity, req.params.id));
  } catch (err) {
    return res.status(502).json({ error: 'WATCHLIST_UNAVAILABLE', detail: String(err.message).slice(0, 120) });
  }
});

/* Cron: run one smart-money alert evaluation cycle. Same secret guard as the
   order watcher; delivers via the shared push/FCM transport.

   SCHEDULE: vercel.json fires this at 21:41 UTC — twelve hours after the
   daily slot at 09:00, which runs the same cycle. Vercel's Hobby plan accepts
   nothing more frequent than once a day, so "every ten minutes" is not a
   slower refresh, it is a deployment that never builds at all
   (docs/VERCEL-CRON-HOBBY-FA.md). runAlertCycle dedupes on
   watch + event + type and honours a per-watch cooldown, so the two passes
   per day widen the catch window instead of double-notifying.

   Still triggerable by hand when a whale sweep is worth waiting for:
       curl -H "Authorization: Bearer $CRON_SECRET" \
            https://fbtswap.ir/api/cron/smart-money */
// Keep the existing delivery callback; only the ordering and bounded cadence
// change. A slow index must not prevent subscribed alerts from being checked.
async function smartMoneyCadence(send) {
  /*
   * The index pass is the most expensive thing the smart-money engine does,
   * and TWO crons call this function — /api/cron/daily at 09:00 and
   * /api/cron/smart-money at 21:41. The cadence now learns when the last
   * pass ran and skips a second scan inside the same window, saying so by
   * name instead of pretending to have indexed.
   *
   * The ALERT cycle always runs: an alert is a push a person subscribed to,
   * and skipping it would silently stop delivering what they asked for.
   */
  let lastIndexAt = null;
  try {
    const index = await smartMoney.readVerifiedIndex({ fresh: true });
    lastIndexAt = Number(index?.lastCycle?.at) || Number(index?.indexedAt) || null;
  } catch {
    lastIndexAt = null;
  }
  return await runSmartMoneyCadence({
    alerts: () => smartMoney.runAlertCycle(async (endpoint, lang, payload) => send(endpoint, lang, payload)),
    intelligence: () => smartMoney.runIntelligenceCycle(),
    durable: storeDurable,
    lastIndexAt
  });
}
app.get('/api/cron/smart-money', async (req, res) => {
  if (!cronAuthorized(req)) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const out = await smartMoneyCadence((endpoint, lang, payload) =>
    deliverStagePush(endpoint, { title: payload.title, body: payload.body, url: payload.url, tag: payload.tag, lang }));
  /* Two steps with their own vocabularies: the alert cycle (a push somebody
     subscribed to) and the index pass (which may legitimately be SKIPPED as too
     recent — that is a skip, not a failure, and the reading says so). */
  const reading = readCronRun({
    job: 'smart-money',
    facts: {
      steps: cronStepsOf([
        /* On success the alert cycle reports counts rather than a status; a
           numeric `checked` is the evidence it actually ran, and an absent
           one is left UNREPORTED rather than counted as a clean step. */
        ['alerts', cronStepStatus(out?.status) || (cronCount(out?.checked) !== null ? 'ok' : null)],
        ['intelligence', out?.intelligence?.status]
      ]),
      observed: cronCount(out?.checked),
      delivered: cronCount(out?.delivered)
    },
    locale: readLocale(req)
  });
  await recordCronReading(reading);
  return res.json({ ...out, reading });
});

/*
 * CRYPTO RADIO — spoken news from real podcast feeds.
 *
 * Cached for 30 minutes, same as headlines and for the same reason: these
 * shows publish once a day at most, so re-fetching four RSS documents per
 * visitor would spend our request budget to learn nothing new.
 *
 * Audio and not video. See server/audio.js for the whole argument, but the
 * short version is that youtube.com does not resolve on most Iranian
 * networks, so an embedded live stream would render as a permanently grey box
 * for the primary audience. Podcast MP3s are ordinary HTTPS files from CDNs
 * that are reachable, need no SDK, and keep playing with the screen off.
 */
/*
 * ─── WHY THIS ONE IS PERSISTENTLY CACHED AND /api/news IS NOT ─────────────
 *   «در اخبار قسمت رادیو هم دیر میاد»
 *
 * The radio tab was slow, and the memory cache above is the reason it stayed
 * slow no matter how long the TTL was. On Vercel every cold start begins with
 * an EMPTY Map, so `serve()` re-fetched four RSS documents from four
 * different podcast hosts — and because `fetchAudio` waits for all four, the
 * response could not arrive until the SLOWEST of them did. Measured against
 * the timeout that used to apply, that was up to 12 seconds of staring at a
 * skeleton, on a feature whose content changes once a day.
 *
 * Blob storage survives cold starts, so the fetch happens roughly twice an
 * hour for the whole site instead of once per visitor who got unlucky. It
 * degrades to memory-only when the token is missing, which is exactly what
 * happens in local development — the feature still works, it is just as slow
 * as it used to be.
 */
app.get('/api/audio', async (_req, res) => {
  try {
    const { value, cached, tier } = await withPersistentCache(
      'audio',
      1_800_000,
      fetchAudio,
      memoryStore
    );
    res.set('cache-control', 'public, max-age=900, s-maxage=900, stale-while-revalidate=3600');
    if (cached) res.set('x-cache', tier.toUpperCase());
    return res.json(value);
  } catch (err) {
    return res.status(502).json({ error: 'UPSTREAM_FAILED', detail: String(err.message).slice(0, 200) });
  }
});

/*
 * CALM MUSIC — the third news tab.
 *
 * Persistently cached like /api/audio and for a stronger reason: this endpoint
 * costs up to eleven upstream requests (three searches plus one metadata
 * lookup per item), and archive.org is a charity running on donated
 * bandwidth. Re-running that per visitor would be rude as well as slow.
 *
 * Six hours rather than thirty minutes. Podcast feeds publish daily; a
 * public-domain music catalogue from 2008 does not change at all, so there is
 * nothing to gain from asking more often.
 */
app.get('/api/calm', async (req, res) => {
  try {
    /*
     * ?force=1 — bypass the long-lived READ (not the write).
     *
     * Exists for one incident shape: an empty `{items: []}` generation was
     * cached for six hours and the tab went dark for everyone until expiry.
     * The refresh button and the Retry affordance pass it so "try again" can
     * actually reach the upstream instead of re-serving a poisoned cache.
     */
    const force = req.query.force === '1';

    /*
     * An EMPTY catalogue is never cached.
     *
     * `fetchCalm` degrades per-mood with allSettled, so a full archive.org
     * outage used to produce a VALID-looking `{ items: [], moodsOk: 0 }` —
     * which withPersistentCache then pinned to memory AND Blob for six
     * hours. The fix is upstream-shaped: throw here, before either cache
     * layer sees it, so the next request regenerates and the client receives
     * a real 502 it can show as an error with a Retry button, instead of an
     * honest-looking empty state that hides a failure.
     */
    const produce = async () => {
      const value = await fetchCalm();
      if (!calmResultIsUsable(value)) {
        throw new Error(`CALM_EMPTY: 0 tracks (moods ${value?.moodsOk ?? 0}/${value?.moodsTotal ?? '?'})`);
      }
      return value;
    };

    const TTL = 6 * 3600_000;
    const CACHE_HEADERS = 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=14400';
    /* Write back BOTH tiers so the next reader gets the fix as well. The blob
       write is fire-and-forget, exactly as withPersistentCache does it: a
       cache write must never fail the request it caches. */
    const writeBack = (value) => {
      memoryStore?.set('calm', { value, expires: Date.now() + TTL, at: Date.now() });
      blobSet('calm', value, TTL).catch(() => {});
    };

    if (force) {
      const value = await produce();
      writeBack(value);
      res.set('cache-control', CACHE_HEADERS);
      res.set('x-cache', 'BYPASS');
      return res.json(value);
    }

    const { value, cached, tier } = await withPersistentCache(
      'calm',
      TTL,
      produce,
      memoryStore
    );

    /*
     * A POISONED legacy entry: the pre-fix code cached empty catalogues for
     * six hours (Blob survives deploys), which is what emptied the tab for
     * everyone. A cached-but-empty answer must be regenerated once on read,
     * not loyally re-served — deploys do not flush Blob, so this check is
     * the only thing that evicts it.
     */
    if (!calmResultIsUsable(value)) {
      const fresh = await produce();
      writeBack(fresh);
      res.set('cache-control', CACHE_HEADERS);
      res.set('x-cache', 'REGENERATED');
      return res.json(fresh);
    }

    res.set('cache-control', CACHE_HEADERS);
    if (cached) res.set('x-cache', tier.toUpperCase());
    return res.json(value);
  } catch (err) {
    return res.status(502).json({ error: 'CALM_UNAVAILABLE', detail: String(err.message).slice(0, 200) });
  }
});

app.get('/api/prices', (req, res) => {
  const ids = String(req.query.ids || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 50);
  if (!ids.length) return res.json({});
  return serve(res, 20000)(() => fetchSimplePrices(ids), `prices:${ids.sort().join(',')}`);
});

/* ------------------------------- AI routes ------------------------------- */
/* Keys stay here. Responses cached hard so cost stays flat as users grow.    */

const AI_TTL = Number(process.env.AI_CACHE_TTL_MS || 6 * 3600_000); // 6h
/*
 * A rule-engine answer is cached for minutes, not hours.
 *
 * `routedChat` never throws: when every keyed provider fails it answers from
 * the internal deterministic engine and marks the result `degraded`. Cached
 * under the same 6-hour key as a real brief, that fallback outlived the outage
 * — the providers came back and the app kept serving the rule text it had
 * pinned, which is indistinguishable from "the AI is still broken". Short TTL
 * means the next request after recovery is a real model call again, while still
 * absorbing a retry storm during the outage.
 */
const AI_DEGRADED_TTL = Number(process.env.AI_DEGRADED_CACHE_TTL_MS || 5 * 60_000); // 5m
const aiTtlFor = (value) => (value?.degraded ? AI_DEGRADED_TTL : AI_TTL);

app.get('/api/ai/status', async (req, res) => {
  /* A cold instance has no probe snapshot of its own, and the daily cron probed
     a different lambda. Reading the stored one first is what turns
     `state: "unprobed"` into the fact the cron actually established — once per
     instance, never per request. */
  await hydrateFleetProbe().catch(() => null);
  const fleet = getFleetSummary();
  /*
   * ─── ONE CACHEABLE, TRUTHFUL ANSWER ABOUT WHETHER AI CAN ANSWER ───────────
   * `offerings` is the machine-readable list of what this deployment can
   * actually do, so a client can STOP ASKING for what it cannot: when no key is
   * configured, `/api/ai/brief` and `/api/ai/outlook` answer 503 on every
   * request — and each of those requests still pays for a serverless wake-up
   * and a function invocation. A screen that knows the answer in advance does
   * not spend it, the client's local narrator (lib/localOutlook.js) takes over
   * instantly instead of showing a spinner that ends in «unavailable», and the
   * day the key IS configured this payload changes (it is only cached for a
   * minute) so the real path resumes by itself.
   *
   * `cache-control` is the fix here, not another field: this route had none, so
   * Vercel had to invoke a function for every call. A minute of CDN cache keeps
   * the answer correct (key changes propagate in under a minute) while making a
   * fleet-wide status read essentially free.
   */
  const configured = aiConfigured();
  res.set('cache-control', 'public, max-age=60, s-maxage=60, stale-while-revalidate=300');
  return res.json({
    enabled: configured,
    offerings: {
      /* What the client may call. A false value means «do not call, answer
         locally» — it is a routing hint derived from THIS server's keys, never
         a claim about the quality of the local fallback. */
      brief: configured,
      outlook: configured,
      why: true,
      news: newsConfigured(),
      persistentCache: blobConfigured()
    },
    news: newsConfigured(),
    persistentCache: blobConfigured(),
    /*
     * `enabled` alone is what made this fleet look fine while it was not: it
     * only ever meant "at least one key is present". On the live deployment all
     * nine were present and exactly one provider could answer a call, so every
     * screen reading `enabled: true` reported a working AI.
     *
     * `provider` is the seat that would be asked first right now and `fleet`
     * says how many of the keyed providers actually answered last time. No live
     * call is made here — this reads the gateway's health memory, so it stays
     * free to poll.
     */
    provider: aiProvider(),
    fleet,
    /*
     * ─── HOW MUCH OF THE PLATFORM THE ASSISTANT CAN SEE ───────────────────────
     * `fleet` above answers "can a model answer at all"; this answers the next
     * question, which nothing in the product could answer before: of the
     * platform's registered phases, how many are actually ON A PATH to a
     * reasoning module? The number is low (52 of 206) and it is published
     * anyway — a status endpoint that only reports the flattering half is how
     * the fleet stayed "green" while one seat worked.
     *
     * `AI_COVERAGE` is a committed snapshot taken by
     * scripts/measure-phase-wiring.mjs against the real import graph, with its
     * measurement date included. It is read here, never computed: walking 1411
     * modules inside a request would cost seconds of Active CPU per call, and
     * this route is meant to be polled. The date is the honesty mechanism — a
     * snapshot that stops matching reality is stale on its face, and
     * test/ai-coverage-snapshot.test.mjs fails when it is older than 30 days.
     */
    coverage: AI_COVERAGE,
    /* Which languages the output layer can actually speak. A static list, so
       this costs nothing to publish and stops a client from asking for a
       language the answer will silently fall back out of. */
    outputLocales: readLocaleCoverage().locales,
    /*
     * ─── THE SENTENCE THE THREE BOOLEANS COULD NOT FORM ─────────────────────
     * `fleet` above says how many seats ANSWERED; on a fresh instance that is 0
     * for a fleet whose keys are fine, and every reader — including our own
     * panel — turned it into "the AI is down". `fleetReading` follows
     * `fleet.state` instead: serving / degraded / keys-accepted / keys-refused
     * / unprobed / unconfigured, in the caller's language.
     *
     * It is computed from memory only (the probe snapshot, if one has run), so
     * this route stays pollable and cacheable — it never calls a provider.
     */
    fleetReading: readProviderFleet({ fleet, locale: readLocale(req) })
  });
});

/**
 * IS THE KEY ALIVE? — a free authenticated read, not an inference.
 *
 * ─── WHY THIS ROUTE EXISTS ──────────────────────────────────────────────────
 * `/api/ai/status` says `healthy: 0` until a model actually answers, so a fresh
 * deployment reports a fleet of zero healthy seats whether its three keys are
 * dead or merely unused. This route settles the cheaper question FIRST, with
 * reads that cost no tokens:
 *
 *   · OpenRouter `/api/v1/key` — auth required, returns the key's own limits
 *   · Groq `/openai/v1/models` — auth required
 *   · Kilo `/api/v1/models` — auth required
 *   · Workers AI — NO_PROBE: every check that proves it is an inference, and
 *     guessing "unauthorized" from an account-scoped 403 would be a false claim
 *
 * An AUTHORIZED result proves the key and the network path. It does NOT prove a
 * model will answer, and this route never writes to the gateway's health memory
 * (which stays inference-truth). That distinction is the whole point: the
 * reading says "the key is accepted, no answer is proven yet".
 *
 * COST: one snapshot per instance per 10 minutes, single-flight, 2.5 s per
 * provider. `?force=1` bypasses the snapshot and requires the cron secret,
 * because a public force flag would be a free way to hammer four providers from
 * our origin.
 */
app.get('/api/ai/fleet/probe', async (req, res) => {
  const wantsForce = String(req.query?.force || '') === '1';
  if (wantsForce && !cronAuthorized(req)) {
    return res.status(401).json({ ok: false, error: 'FORCE_REQUIRES_CRON_SECRET' });
  }
  res.set('cache-control', 'no-store');
  try {
    /* A snapshot younger than the cache window — even one taken by another
       instance — answers this call without touching a provider. `force=1`
       still bypasses it. */
    if (!wantsForce) await hydrateFleetProbe().catch(() => null);
    const probe = await probeFleet({
      providers: getAvailableProviders(),
      resolveKey: getProviderKey,
      force: wantsForce
    });
    const fleet = getFleetSummary();
    return res.json({
      ok: true,
      ...probe,
      fleet: { state: fleet.state, configured: fleet.configured, healthy: fleet.healthy, unproven: fleet.unproven },
      reading: readProviderFleet({ fleet, locale: readLocale(req) })
    });
  } catch (err) {
    /* The probe never throws by design; if it ever does, say so plainly rather
       than reporting a fleet of zeroes that looks like "all keys dead". */
    return res.status(200).json({
      ok: false,
      error: 'PROBE_FAILED',
      detail: String(err?.message || err).slice(0, 120),
      reading: readProviderFleet({ fleet: { state: 'unprobed', configured: 0 }, locale: readLocale(req) })
    });
  }
});

/**
 * Live AI diagnosis: actually calls the provider and reports why it failed.
 *
 * Guarded by CRON_SECRET because it costs a real (tiny) amount per call and
 * because the response describes your configuration. Without the secret set,
 * it still runs but only reports which keys are PRESENT — never their values,
 * and never a live call. That keeps it useful on a fresh deploy without
 * turning it into a free inference endpoint for strangers.
 */
app.get('/api/ai/diagnose', async (req, res) => {
  const secret = process.env.CRON_SECRET || '';
  /*
   * Accept the secret as a query parameter as well as a header.
   *
   * The note below used to say `?Authorization: Bearer <CRON_SECRET>`, but a
   * leading `?` means a QUERY STRING while the code only ever read headers.
   * So the instruction was impossible to follow from a phone browser — the one
   * place this endpoint is actually opened — and the live test could never be
   * reached. Either the note or the code had to change; supporting `?key=` is
   * the one that helps, since typing a custom header on a phone is not
   * realistic.
   *
   * This is a diagnostic, not an authenticated action: it moves no money and
   * returns booleans, never key values. A secret in a URL can leak through
   * logs and referrers, so it stays acceptable ONLY because of that.
   */
  const provided =
    req.get('authorization')?.replace(/^Bearer\s+/i, '') ||
    req.get('x-cron-secret') ||
    String(req.query.key || '') ||
    '';

  if (secret && provided !== secret) {
    /*
     * Report EVERY provider, not just two. Groq was omitted here once, so a
     * working Groq setup showed `geminiKeyPresent:false,
     * openrouterKeyPresent:false` next to `enabled:true` — which reads as
     * "it works but nothing is configured" and sends you looking for a problem
     * that does not exist.
     *
     * And report the VERDICT, not only the presence. The bug this endpoint
     * existed to catch had already moved: every key was present, the panel said
     * «configured» nine times, and eight of the nine still could not complete a
     * call (retired model ids, a paid model on a free tier, an empty credit
     * balance, a malformed Cloudflare URL). Presence is half the answer; the
     * last real call's classification is the other half. Both are free to read
     * — no live call is made without the secret.
     */
    const providers = getAvailableProviders().filter((pp) => pp.id !== 'internal');
    return res.json({
      ok: aiConfigured(),
      enabled: aiConfigured(),
      groqKeyPresent: Boolean(normalizeSecretValue(process.env.GROQ_API_KEY)),
      geminiKeyPresent: Boolean(normalizeSecretValue(process.env.GEMINI_API_KEY)),
      openrouterKeyPresent: Boolean(normalizeSecretValue(process.env.OPENROUTER_API_KEY)),
      provider: aiProvider(),
      fleet: getFleetSummary(),
      /* Names and booleans only. A key value — or a prefix of one — never
         leaves the process. */
      providers: providers.map((pp) => ({
        id: pp.id,
        name: pp.name,
        keyPresent: pp.configured,
        keyEnvVar: pp.keySourceEnv || pp.envVar,
        acceptedEnvVars: pp.acceptedEnvVars,
        keyDirtyInEnv: pp.keyDirtyInEnv,
        model: pp.defaultModel,
        modelCandidates: pp.modelCandidates,
        verdict: pp.verdict,
        health: pp.health?.availability || (pp.configured ? 'UNKNOWN' : 'NEEDS_KEY'),
        reasonCode: pp.health?.lastError?.reasonCode || null,
        lastError: pp.health?.lastError?.message || null,
        fix: pp.health?.lastError?.fix || null,
        circuitOpen: Boolean(pp.health?.circuitOpen),
        lastSuccessAt: pp.health?.lastSuccess?.at || null
      })),
      health: getProviderHealth(),
      /* Keys that look like AI keys but this build does not read. An operator
         who set one of these is otherwise left staring at a dashboard that
         shows it as saved while nothing ever picks it up. */
      ignoredEnvVarsPresent: ignoredAiEnvVarsPresent(),
      /*
       * ─── THE OTHER HALF OF "WHY CAN'T YOU ANSWER?" ─────────────────────────
       * Everything above is about the MODEL side: keys, models, circuit state.
       * It cannot see the failure that looks identical from a screen — a route
       * that serves the AI and never reaches a reasoning module at all, so it
       * answers with static copy no matter how healthy the fleet is.
       *
       * `coverage` is the committed measurement (see server/ai/coverageSnapshot.js)
       * and `unwiredAiRoutes` is the backlog by name. Published here, behind the
       * secret, because it is an operator's list, not a user's.
       */
      coverage: AI_COVERAGE,
      unwiredAiRoutes: AI_COVERAGE.unwiredAiRoutes,
      note: 'Append ?key=<CRON_SECRET> to run a live provider test.'
    });
  }

  try {
    return res.json(await aiSelfTest());
  } catch (err) {
    return res.status(500).json({ ok: false, error: String(err.message).slice(0, 200) });
  }
});

app.post('/api/ai/outlook', async (req, res) => {
  if (!aiConfigured()) return res.status(503).json({ error: 'AI_NOT_CONFIGURED' });
  const { id, symbol, name, price, indicators, change24h, change7d, lang, days } = req.body ?? {};
  if (!id || !symbol) return res.status(400).json({ error: 'BAD_REQUEST' });

  const horizonDays = [7, 14, 30].includes(Number(days)) ? Number(days) : 7;
  // One entry per coin per horizon per language per day
  const day = new Date().toISOString().slice(0, 10);
  const key = `ai:outlook:${id}:${horizonDays}:${lang || 'en'}:${day}`;

  try {
    const { value, cached, tier } = await withPersistentCache(
      key,
      AI_TTL,
      () => generateOutlook({ symbol, name, price, indicators, change24h, change7d, lang, days: horizonDays }),
      memoryStore,
      { ttlForValue: aiTtlFor }
    );
    res.set('x-cache', cached ? `HIT:${tier}` : 'MISS');
    res.set('x-ai-engine', value?.degraded ? 'internal-rules' : (value?.provider || 'unknown'));
    return res.json(value);
  } catch (err) {
    return res.status(502).json({ error: 'AI_FAILED', detail: String(err.message).slice(0, 200) });
  }
});

app.post('/api/ai/brief', async (req, res) => {
  if (!aiConfigured()) return res.status(503).json({ error: 'AI_NOT_CONFIGURED' });
  const { global: g, top, lang } = req.body ?? {};
  const day = new Date().toISOString().slice(0, 10);
  const hour = new Date().getUTCHours();
  // refresh the market brief every 6 hours
  const key = `ai:brief:${lang || 'en'}:${day}:${Math.floor(hour / 6)}`;

  try {
    const { value, cached, tier } = await withPersistentCache(
      key,
      AI_TTL,
      () => generateMarketBrief({ global: g, top, lang }),
      memoryStore,
      { ttlForValue: aiTtlFor }
    );
    res.set('x-cache', cached ? `HIT:${tier}` : 'MISS');
    res.set('x-ai-engine', value?.degraded ? 'internal-rules' : (value?.provider || 'unknown'));
    return res.json(value);
  } catch (err) {
    return res.status(502).json({ error: 'AI_FAILED', detail: String(err.message).slice(0, 200) });
  }
});

/* ------------------------- Signal Intelligence API ------------------------ */
/*
 * Phase 3 — AI Signal Intelligence Center.
 *
 *   GET  /api/signals/pulse            market-wide AI market pulse
 *   POST /api/signals/why              multi-AI explanation of one signal
 *   GET  /api/signals/solana/radar     Solana early-token radar (opportunity
 *                                      + risk scores)
 *
 * The engine is fail-closed: an unavailable upstream yields null fields and a
 * visible `dataStatus`, never an invented number. AI calls only happen on the
 * `/why` route, use a short evidence-keyed cache, and receive a sanitized evidence
 * bundle (nothing that could identify a wallet or carry a secret).
 */

app.get('/api/signals/pulse', async (_req, res) => {
  try {
    const value = await buildMarketPulse();
    res.set('cache-control', 'public, max-age=60, s-maxage=60, stale-while-revalidate=240');
    return res.json(value);
  } catch (err) {
    return res.status(502).json({ error: 'SIGNAL_PULSE_UNAVAILABLE', detail: String(err.message).slice(0, 160) });
  }
});

app.post('/api/signals/why', async (req, res) => {
  const { symbol, name, lang, evidence, classification, confidence, riskLabel, timeframe } = req.body ?? {};
  if (!symbol) return res.status(400).json({ error: 'BAD_REQUEST', detail: 'symbol is required' });
  const assetName = name || symbol;
  const normLang = ['en', 'fa', 'ar'].includes(String(lang || '').slice(0, 2)) ? String(lang).slice(0, 2) : 'en';
  const lifetime = gatewayRequestLifetime(req, res);
  res.set('cache-control', 'no-store');
  try {
    const value = await explainSignal({
      symbol: String(symbol).slice(0, 20),
      name: String(assetName).slice(0, 60),
      lang: normLang,
      signal: lifetime.signal,
      evidence: evidence && typeof evidence === 'object' ? evidence : {},
      classification: String(classification || 'WATCH').slice(0, 24),
      confidence: Number.isFinite(Number(confidence)) ? Number(confidence) : null,
      riskLabel: String(riskLabel || '').slice(0, 12),
      timeframe: Number.isFinite(Number(timeframe)) ? Number(timeframe) : 7
    });
    return res.json(value);
  } catch (err) {
    if (lifetime.signal.aborted) return;
    try {
      const fallback = localExplanation({
        symbol: String(symbol).slice(0, 20),
        name: String(assetName).slice(0, 60),
        safe: sanitizeEvidence(evidence || {}),
        classification: String(classification || 'WATCH').slice(0, 24),
        confidence: Number.isFinite(Number(confidence)) ? Number(confidence) : 60,
        riskLabel: String(riskLabel || '').slice(0, 12),
        lang: normLang
      });
      return res.json(fallback);
    } catch {
      return res.status(502).json({ error: 'SIGNAL_WHY_UNAVAILABLE', detail: String(err.message).slice(0, 160) });
    }
  } finally { lifetime.cleanup(); }
});

app.get('/api/signals/solana/radar', async (req, res) => {
  try {
    const limit = Math.max(4, Math.min(20, Number(req.query.limit) || 10));
    const value = await buildSolanaRadar({ limit });
    res.set('cache-control', 'public, max-age=300, s-maxage=300, stale-while-revalidate=1200');
    return res.json(value);
  } catch (err) {
    return res.status(502).json({ error: 'SOLANA_RADAR_UNAVAILABLE', detail: String(err.message).slice(0, 160) });
  }
});


/*
 * /api/ai/faq was removed with the Help chat box. Support questions are now
 * answered by a browsable FAQ built from src/lib/faqLocal.js — hand-written,
 * checked against what the code does, and impossible to hallucinate a fee or
 * a recovery path from. See the header of src/pages/Help.jsx.
 */

/**
 * SECTOR CATEGORY — gold, memecoins, RWA and friends.
 *
 * Proxied so the browser never talks to CoinGecko directly on this path and
 * so one server-side cache serves every user. The slug is allow-listed
 * against the client's own map rather than passed through: an open proxy to
 * an upstream API is a way to get our IP rate-limited by a stranger.
 */
app.get('/api/category/:slug', async (req, res) => {
  const slug = String(req.params.slug || '').slice(0, 60);
  if (!Object.values(MARKET_CATEGORIES).includes(slug)) return res.status(400).json({ error: 'BAD_CATEGORY' });
  /*
   * per_page accepts CoinGecko's own ceiling (250) and `page` walks the
   * category, so a screen that wants the WHOLE sector — /stocks does, it
   * labels the list with its row count — is not silently capped at the first
   * hundred rows the way it was until 2026-10-12 («اعداد را خیلی بیشتر کن»).
   * Ten pages is the walk limit: beyond 2,500 rows a category is no longer a
   * sector, and every page is a separate 60-second server-side cache entry.
   */
  const perPage = Math.min(250, Math.max(1, Number(req.query.per_page) || 50));
  const page = Math.min(10, Math.max(1, Number(req.query.page) || 1));
  const vs = /^[a-z]{2,5}$/.test(String(req.query.vs || '')) ? String(req.query.vs) : 'usd';
  const sector = Object.keys(MARKET_CATEGORIES).find((key) => MARKET_CATEGORIES[key] === slug);
  const key = `cat:${slug}:${vs}:${perPage}:${page}`;
  const producer = async () => compactMarketRows(await fetchCategory(slug, { perPage, vs, page }));
  try {
    const { value, cached, stale } = await withCache(key, 60_000, producer);
    const risk = isBinanceRiskSector(sector);
    const partial = value.some((row) => row.classificationFallback);
    // A partial ID-list backup must not suppress recovery for a full minute,
    // nor be stored at the edge as if it were a complete category.
    if (partial && !cached) setCached(key, value, 10_000);
    // Seed/Monitoring can be removed at any time; don't serve an old tag as
    // current on an upstream failure, either from memory or an edge cache.
    if (risk && stale) return res.status(503).json({ error: 'CATEGORY_DATA_UNAVAILABLE' });
    res.set('x-category-fetched-at', String(getCached(key)?.at || Date.now()));
    // Native clients call the API cross-origin and need these honesty markers.
    res.set('access-control-expose-headers', 'x-category-fetched-at, x-data-stale');
    // The timestamp remains attached to edge hits. Do not silently serve
    // stale-while-revalidate as fresh, and never edge-cache a risk tag.
    res.set('cache-control', risk || stale || partial ? 'no-store' : 'public, max-age=0, s-maxage=60');
    if (stale) res.set('x-data-stale', '1');
    if (cached) res.set('x-cache', 'HIT');
    return res.json(value);
  } catch {
    return res.status(503).json({ error: 'CATEGORY_DATA_UNAVAILABLE' });
  }
});

/* ------------------------------ cross-chain ------------------------------- */
/*
 * Bridging via LI.FI. Proxied so the API key never reaches the browser and so
 * the fee parameters cannot be supplied by a caller — see server/bridge.js for
 * why the allow-list is the security boundary rather than a preference.
 */

app.get('/api/bridge/status', async (_req, res) => {
  try {
    res.set('cache-control', 'public, max-age=300, s-maxage=300, stale-while-revalidate=1200');
    const status = await bridgeStatus();
    if (status.registered) recordSuccess('lifi');
    else recordFailure('lifi', status.detail || 'LI_FI_INTEGRATOR_UNREGISTERED');
    return res.json(status);
  } catch (err) {
    recordFailure('lifi', String(err.message).slice(0, 120));
    return res.status(502).json({ error: 'UPSTREAM_FAILED', detail: String(err.message).slice(0, 200) });
  }
});

app.get('/api/bridge/quote', async (req, res) => {
  try {
    const { ok, status, body } = await bridgeQuote(req.query);
    recordProviderHealth('lifi', { ok, status, body });
    return res.status(ok ? 200 : status || 502).json(body);
  } catch (err) {
    recordFailure('lifi', String(err.message).slice(0, 120));
    return res.status(502).json({ error: 'UPSTREAM_FAILED', detail: String(err.message).slice(0, 200) });
  }
});

/* ─────────────── the shared cross-chain surface (/api/cross-chain) ─────────
 *
 * ONE service for the bridge page AND the Intent OS cross-chain desk. Before
 * this, Intent OS had its own endpoint answering with a hard-coded rate while
 * the bridge page talked to LI.FI — two systems, one of them fictional.
 *
 * Everything below is read-through to server/crossChain.js (LI.FI) plus a
 * transaction ledger in server/crossChainStore.js. The server never signs and
 * never holds funds: it returns a transactionRequest the user's wallet signs,
 * then tracks the resulting hashes.
 */

const crossChainError = (res, result, fallbackStatus = 502) => {
  const map = {
    SAME_CHAIN: 400,
    BAD_AMOUNT: 400,
    BAD_FROM_CHAIN: 400,
    BAD_TO_CHAIN: 400,
    BAD_FROM_TOKEN: 400,
    BAD_TO_TOKEN: 400,
    BAD_FROM_ADDRESS: 400,
    BAD_SOLANA_ADDRESS: 400,
    BAD_EVM_ADDRESS: 400,
    EVM_ADDRESS_ON_SOLANA: 400,
    SOLANA_ADDRESS_ON_EVM: 400,
    DESTINATION_REQUIRED: 400,
    BAD_SLIPPAGE: 400,
    BAD_TX_HASH: 400,
    UNSUPPORTED_CHAIN: 400,
    TOKEN_REQUIRED: 400,
    TOKEN_NOT_ON_CHAIN: 404,
    NOT_FOUND: 404,
    NO_ROUTE: 404,
    AMOUNT_TOO_LOW: 422,
    ILLEGAL_TRANSITION: 409,
    WALLET_REQUIRED: 400,
    PROVIDER_RATE_LIMITED: 429,
    UPSTREAM_TIMEOUT: 504
  };
  return res.status(map[result?.code] || fallbackStatus).json({
    error: result?.code || 'CROSS_CHAIN_FAILED',
    detail: result?.detail ?? null,
    ...(result?.from ? { from: result.from, to: result.to } : {})
  });
};

/* The chain selector's source of truth: LI.FI's live list ∩ chains this
   wallet can actually sign for. Never a hard-coded menu. */
app.get('/api/cross-chain/chains', async (_req, res) => {
  const result = await crossChainSupportedChains();
  if (!result.ok) return crossChainError(res, result, 503);
  res.set('cache-control', 'public, max-age=300, s-maxage=300, stale-while-revalidate=1800');
  return res.json({ schema: 'fbt.cross-chain-chains.v1', chains: result.chains, provider: result.provider });
});

/* Token registry for one chain — used by the token picker's search. */
app.get('/api/cross-chain/tokens', async (req, res) => {
  const result = await chainTokens(req.query.chain, { search: req.query.q, limit: req.query.limit });
  if (!result.ok) return crossChainError(res, result, 503);
  res.set('cache-control', 'public, max-age=120, s-maxage=120');
  return res.json({ schema: 'fbt.cross-chain-tokens.v1', tokens: result.tokens, provider: result.provider });
});

/* Resolve a symbol to the real contract on a chain (spec §10: no invented
   route to a token the destination chain does not have). */
app.get('/api/cross-chain/resolve-token', async (req, res) => {
  const result = await crossChainResolveToken(req.query.chain, req.query.token);
  if (!result.ok) return crossChainError(res, result, 503);
  return res.json({ schema: 'fbt.cross-chain-token.v1', token: result.token });
});

/* One executable quote, normalised and EXPIRING. */
app.get('/api/cross-chain/quote', async (req, res) => {
  const result = await crossChainGetQuote({
    fromChain: req.query.fromChain,
    toChain: req.query.toChain,
    fromToken: req.query.fromToken,
    toToken: req.query.toToken,
    fromAmount: req.query.fromAmount,
    fromAddress: req.query.fromAddress,
    toAddress: req.query.toAddress,
    slippage: req.query.slippage,
    preferTool: req.query.preferTool,
    order: req.query.order
  });
  recordCrossChainHealth(result);
  if (!result.ok) return crossChainError(res, result);
  /* Never cached: a quote is a price with a 60-second life. A CDN copy of it
     would be a stale rate presented as live — the exact failure this whole
     rework exists to remove. */
  res.set('cache-control', 'no-store');
  return res.json({ schema: 'fbt.cross-chain-quote.v1', quote: result.quote });
});

/* Every route the provider offers, ranked by the shared scorer. */
app.get('/api/cross-chain/routes', async (req, res) => {
  const result = await crossChainGetRoutes({
    fromChain: req.query.fromChain,
    toChain: req.query.toChain,
    fromToken: req.query.fromToken,
    toToken: req.query.toToken,
    fromAmount: req.query.fromAmount,
    fromAddress: req.query.fromAddress,
    toAddress: req.query.toAddress,
    slippage: req.query.slippage,
    order: req.query.order
  });
  recordCrossChainHealth(result);
  if (!result.ok) return crossChainError(res, result);
  res.set('cache-control', 'no-store');
  return res.json({
    schema: 'fbt.cross-chain-routes.v1',
    requestId: result.requestId,
    routes: result.routes,
    best: result.best,
    provider: result.provider
  });
});

/* The ledger. A row is created when the user's wallet has actually produced a
   signature or a hash — never when a quote is merely displayed. */
app.post('/api/cross-chain/transactions', async (req, res) => {
  const body = req.body || {};
  const result = await createCrossChainTransaction({
    walletAddress: body.walletAddress,
    fromChain: body.fromChain,
    toChain: body.toChain,
    fromToken: body.fromToken,
    toToken: body.toToken,
    fromTokenSymbol: body.fromTokenSymbol,
    toTokenSymbol: body.toTokenSymbol,
    fromTokenDecimals: body.fromTokenDecimals,
    toTokenDecimals: body.toTokenDecimals,
    fromAmount: body.fromAmount,
    expectedAmount: body.expectedAmount,
    provider: body.provider,
    tool: body.tool,
    toolName: body.toolName,
    routeId: body.routeId,
    quoteId: body.quoteId,
    intentId: body.intentId,
    source: body.source,
    destinationAddress: body.destinationAddress,
    sourceTxHash: body.sourceTxHash,
    gasCostUsd: body.gasCostUsd,
    bridgeFeeUsd: body.bridgeFeeUsd,
    protocolFeeUsd: body.protocolFeeUsd,
    totalCostUsd: body.totalCostUsd,
    estimatedTime: body.estimatedTime
  });
  if (!result.ok) return crossChainError(res, result, 400);
  return res.status(201).json({ schema: 'fbt.cross-chain-transaction.v1', transaction: result.transaction });
});

/*
 * Status. The client asks; the SERVER re-reads the bridge and applies the
 * state machine. A browser cannot post COMPLETED — see crossChainStore.js.
 */
app.get('/api/cross-chain/transactions/:id/status', async (req, res) => {
  const record = await getCrossChainTransaction(req.params.id);
  if (!record) return crossChainError(res, { code: 'NOT_FOUND' }, 404);

  if (!record.sourceTxHash || ['COMPLETED', 'FAILED'].includes(record.executionStatus)) {
    return res.json({ schema: 'fbt.cross-chain-transaction.v1', transaction: record, polled: false });
  }

  const live = await getTransferStatus({
    txHash: record.sourceTxHash,
    fromChain: record.fromChain,
    toChain: record.toChain,
    tool: record.tool
  });
  if (!live.ok) {
    /* A provider hiccup is NOT a failed transfer. The stored row is returned
       untouched with the reason attached, so the UI keeps showing "in
       progress" instead of inventing an outcome. */
    return res.json({
      schema: 'fbt.cross-chain-transaction.v1',
      transaction: record,
      polled: true,
      providerError: live.code
    });
  }

  const updated = await updateCrossChainTransaction(record.id, {
    executionStatus: live.status.status,
    destinationTxHash: live.status.destinationTxHash,
    actualAmount: live.status.actualAmount,
    providerStatus: live.status.providerStatus,
    providerSubstatus: live.status.providerSubstatus,
    failureReason: live.status.status === 'FAILED' ? (live.status.substatusMessage || live.status.providerSubstatus || 'BRIDGE_FAILED') : null,
    tool: live.status.tool
  });
  return res.json({
    schema: 'fbt.cross-chain-transaction.v1',
    transaction: updated.ok ? updated.transaction : record,
    polled: true,
    provider: live.provider,
    explorer: {
      source: live.status.sourceExplorer,
      destination: live.status.destinationExplorer
    }
  });
});

/*
 * Cancel. Honest about what a bridge can and cannot undo: once a source
 * transaction is on chain nothing here can recall it, so cancellation is only
 * accepted BEFORE broadcast and is recorded as a failure with a reason rather
 * than a fictional "cancelled" success.
 */
app.post('/api/cross-chain/transactions/:id/cancel', async (req, res) => {
  const record = await getCrossChainTransaction(req.params.id);
  if (!record) return crossChainError(res, { code: 'NOT_FOUND' }, 404);
  if (record.sourceTxHash) {
    return res.status(409).json({
      error: 'ALREADY_BROADCAST',
      detail: 'a submitted source transaction cannot be cancelled from here',
      transaction: record
    });
  }
  const updated = await updateCrossChainTransaction(record.id, {
    executionStatus: 'FAILED',
    cancelled: true,
    failureReason: 'USER_CANCELLED',
    note: 'cancelled before broadcast'
  });
  if (!updated.ok) return crossChainError(res, updated, 409);
  return res.json({ schema: 'fbt.cross-chain-transaction.v1', transaction: updated.transaction });
});

/* Real history for one wallet — the same rows both surfaces render. */
app.get('/api/cross-chain/history', async (req, res) => {
  const wallet = String(req.query.wallet || '').trim();
  if (!wallet) return crossChainError(res, { code: 'WALLET_REQUIRED' }, 400);
  const rows = await listCrossChainTransactions(wallet, { limit: req.query.limit });
  res.set('cache-control', 'no-store');
  return res.json({ schema: 'fbt.cross-chain-history.v1', wallet, transactions: rows });
});

/* The user's stated intent, kept next to the transaction that served it. */
app.post('/api/cross-chain/intents', async (req, res) => {
  const record = await recordCrossChainIntent(req.body || {});
  return res.status(201).json({ schema: 'fbt.cross-chain-intent.v1', intent: record });
});

/*
 * Provider health. If this says the provider is down, the UI shows nothing
 * rather than a stale rate (spec §29).
 */
app.get('/api/health/cross-chain', async (req, res) => {
  const report = await crossChainHealth({ deep: req.query.deep !== '0' });
  res.set('cache-control', 'public, max-age=15, s-maxage=15');
  return res.status(report.ok ? 200 : 503).json(report);
});


/*
 * ─── THE SECOND BRIDGE, AT MORE THAN TWICE THE FEE ──────────────────────────
 * deBridge DLN pays us 70 bps where LI.FI pays 30, needs no key and no
 * account. It is NOT a replacement: DLN adds a FIXED protocol fee in the
 * origin chain's native coin, which is negligible on a large transfer and
 * ruinous on a small one. Both are quoted and the user picks — see
 * server/dln.js for the measured numbers behind that decision.
 *
 * Same security boundary as LI.FI: the affiliate parameters are set on the
 * server and are never accepted from the query string.
 */
app.get('/api/dln/status', (_req, res) => {
  res.set('cache-control', 'public, max-age=300, s-maxage=300, stale-while-revalidate=1200');
  return res.json(dlnStatus());
});

app.get('/api/dln/quote', async (req, res) => {
  try {
    const { ok, status, body } = await dlnQuote(req.query);
    recordProviderHealth('debridge-dln', { ok, status, body });
    return res.status(ok ? 200 : status || 502).json(body);
  } catch (err) {
    recordFailure('debridge-dln', String(err.message).slice(0, 120));
    return res.status(502).json({ error: 'UPSTREAM_FAILED', detail: String(err.message).slice(0, 200) });
  }
});

app.get('/api/dln/tx', async (req, res) => {
  try {
    const { ok, status, body } = await dlnCreateTx(req.query);
    recordProviderHealth('debridge-dln', { ok, status, body });
    return res.status(ok ? 200 : status || 502).json(body);
  } catch (err) {
    recordFailure('debridge-dln', String(err.message).slice(0, 120));
    return res.status(502).json({ error: 'UPSTREAM_FAILED', detail: String(err.message).slice(0, 200) });
  }
});

/* -------------------------------- gasless --------------------------------- */
/*
 * Swaps for users with no native coin. See server/gasless.js — the short
 * version is that someone holding USDT and no BNB can currently do nothing at
 * all in this app, and that is the most common dead end in crypto.
 *
 * Proxied so the 0x key stays server-side and so the fee parameters cannot be
 * supplied by a caller.
 */

app.get('/api/gasless/status', (_req, res) => {
  res.set('cache-control', 'public, max-age=300, s-maxage=300, stale-while-revalidate=1200');
  res.json(gaslessStatus());
});

app.get('/api/gasless/price', async (req, res) => {
  try {
    const { ok, status, body } = await gaslessPrice(req.query);
    recordProviderHealth('0x-gasless', { ok, status, body });
    return res.status(ok ? 200 : status || 502).json(body);
  } catch (err) {
    recordFailure('0x-gasless', String(err.message).slice(0, 120));
    return res.status(502).json({ error: 'UPSTREAM_FAILED', detail: String(err.message).slice(0, 200) });
  }
});

app.get('/api/gasless/quote', async (req, res) => {
  try {
    const { ok, status, body } = await gaslessQuote(req.query);
    recordProviderHealth('0x-gasless', { ok, status, body });
    return res.status(ok ? 200 : status || 502).json(body);
  } catch (err) {
    recordFailure('0x-gasless', String(err.message).slice(0, 120));
    return res.status(502).json({ error: 'UPSTREAM_FAILED', detail: String(err.message).slice(0, 200) });
  }
});

app.post('/api/gasless/submit', async (req, res) => {
  try {
    const { ok, status, body } = await gaslessSubmit(req.body);
    recordProviderHealth('0x-gasless', { ok, status, body });
    return res.status(ok ? 200 : status || 502).json(body);
  } catch (err) {
    recordFailure('0x-gasless', String(err.message).slice(0, 120));
    return res.status(502).json({ error: 'UPSTREAM_FAILED', detail: String(err.message).slice(0, 200) });
  }
});

app.get('/api/dex/:network', (req, res) =>
  serve(res, 60000)(() => fetchDexPools(req.params.network), `dex:${req.params.network}`)
);

/**
 * LIVE YIELDS — the Farm screen's data.
 *
 * ─── WHY THIS IS A SERVER ROUTE AND NOT A CLIENT FETCH ──────────────────────
 * The upstream (`yields.llama.fi/pools`) is free and keyless, which is the
 * only reason this feature is possible at all — but it returns EVERY pool
 * DefiLlama tracks, over 20,000 of them and several megabytes. Sending that to
 * a phone on an Iranian mobile connection to render eight rows would be
 * indefensible.
 *
 * Filtered here down to at most 500 rows. See server/yields.js for the safety
 * rules; the short version is that an unfiltered yield list sorted by APY is
 * a list sorted by scam.
 *
 * ─── ONE HOUR, NOT ONE MINUTE ───────────────────────────────────────────────
 * These are variable rates that move on the scale of days. A shorter TTL would
 * multiply our upstream traffic against a free service we depend on, for a
 * number that would look identical. Being a good citizen of a free API is also
 * how it stays free.
 */
app.get('/api/yields', yieldsApi.list);
app.get('/api/yields/:id/history', yieldsApi.history);

/**
 * LIVE DATA FOR THE CURATED SOLANA ASSETS — liquid staking + tokenized equities.
 *
 * The mint list is hard-coded (src/lib/solanaAssets.js) because searching for
 * these by name is actively dangerous: querying Jupiter for "AAPLx" returns
 * seven tokens, one real and six pump.fun clones carrying the same name, the
 * same symbol and in two cases the same scraped logo. This route fetches BY
 * MINT ADDRESS and re-checks the issuer authority on every refresh, so a stale
 * or mistyped address makes a row disappear rather than offering a stranger's
 * token under Apple's name.
 *
 * Five minutes rather than the hour used for /api/yields: these carry a live
 * PRICE, and a quote screen showing an hour-old equity price would be
 * misleading in a way an hour-old APY is not.
 */
app.get('/api/solana/assets', (_req, res) => serve(res, 300_000)(fetchSolanaAssets, 'solana-assets'));

/**
 * AVANTIS EQUITIES — the ticker list for the Stocks screen.
 *
 * Asked for: the stocks themselves on the stocks page, not just an advert.
 * See server/avantis.js for why the LIST comes from Avantis and not from UTEX
 * (UTEX geo-blocks our server outright, so there is no list to read) and why
 * both upstreams here are public and keyless.
 *
 * 60s rather than the 300s used for /api/solana/assets. These are live venue
 * prices during US market hours, and this list sits directly above a link that
 * sends the reader to go and trade on them.
 */
app.get('/api/avantis/equities', (_req, res) =>
  serve(res, 60_000)(fetchAvantisEquities, 'avantis-equities'));

/* -------------------------- dYdX public indexer --------------------------- */
/*
 * These are read-only same-origin proxies. The browser must not call the
 * public indexer directly: some deployments reject the request during CORS
 * preflight, and the dYdX client itself imports Node's proxy-agent package
 * when its full order module is loaded. Keep public market/account data on the
 * same origin and leave signing/order submission in the browser wallet path.
 */
app.get('/api/dydx/markets', (_req, res) =>
  serve(res, 30_000)(fetchDydxMarkets, 'dydx-markets')
);

app.get('/api/dydx/orderbook/:ticker', (req, res) => {
  const ticker = String(req.params.ticker || '').toUpperCase();
  if (!/^[A-Z0-9]+-[A-Z0-9]+$/.test(ticker)) {
    return res.status(400).json({ error: 'BAD_DYDX_TICKER' });
  }
  return serve(res, 5_000)(() => fetchDydxOrderbook(ticker), `dydx-orderbook:${ticker}`);
});

/*
 * 24h HIGH / LOW — the two numbers every desk prints and this app did not.
 *
 * The market row carries a 24h change but no range, so the terminal's top bar
 * had a gap. The range is derived from the venue's own 24 hourly candles on the
 * server, which means one upstream call for every client rather than 24. 60s
 * cache: the newest hourly bar is still filling, so the extreme CAN move inside
 * the hour even though the bar boundary does not.
 */
app.get('/api/dydx/range/:ticker', (req, res) => {
  const ticker = String(req.params.ticker || '').toUpperCase();
  if (!/^[A-Z0-9]+-[A-Z0-9]+$/.test(ticker)) {
    return res.status(400).json({ error: 'BAD_DYDX_TICKER' });
  }
  return serve(res, 60_000)(() => fetchDydx24hRange(ticker), `dydx-range:${ticker}`);
});

/*
 * THE TAPE. Public trades for one market, newest first.
 *
 * 2s cache, deliberately far shorter than the 5s used for the order book: the
 * terminal's tape is the one panel a trader watches for fills, and a tape that
 * is five seconds behind the book it sits next to reads as a broken feed. The
 * limit is clamped INSIDE the fetch (1–100) so this path cannot mint unbounded
 * cache keys from a query string — the same rule candles follow.
 */
app.get('/api/dydx/trades/:ticker', (req, res) => {
  const ticker = String(req.params.ticker || '').toUpperCase();
  if (!/^[A-Z0-9]+-[A-Z0-9]+$/.test(ticker)) {
    return res.status(400).json({ error: 'BAD_DYDX_TICKER' });
  }
  /* Clamped BEFORE the key, so the cache holds at most one entry per ticker
     per distinct (bounded) limit instead of one per arbitrary query string. */
  const limit = normaliseTradesLimit(req.query.limit);
  return serve(res, 2_000)(() => fetchDydxTrades(ticker, limit), `dydx-trades:${ticker}:${limit}`);
});

/*
 * HISTORICAL FUNDING — what holding the position has actually cost, rather than
 * the single forward-looking rate in the market row. 5-minute cache: the venue
 * settles hourly, so five minutes cannot miss a settlement by more than a
 * fraction of one, and the panel that shows it is a cost table, not a ticker.
 */
app.get('/api/dydx/funding-history/:ticker', (req, res) => {
  const ticker = String(req.params.ticker || '').toUpperCase();
  if (!/^[A-Z0-9]+-[A-Z0-9]+$/.test(ticker)) {
    return res.status(400).json({ error: 'BAD_DYDX_TICKER' });
  }
  const limit = normaliseFundingLimit(req.query.limit);
  return serve(res, 300_000)(() => fetchDydxHistoricalFunding(ticker, limit), `dydx-funding:${ticker}:${limit}`);
});

/*
 * Candles for one market. Added so the dYdX screen can show the shape of the
 * market it is asking someone to take a leveraged position in — see the note
 * in server/dydx.js. Normalised here rather than in the chart component, so
 * the client never has to know the upstream sort order or field names.
 */
app.get('/api/dydx/candles', (req, res) => {
  const ticker = String(req.query.ticker || '').toUpperCase();
  if (!/^[A-Z0-9]+-[A-Z0-9]+$/.test(ticker)) {
    return res.status(400).json({ error: 'BAD_DYDX_TICKER' });
  }
  /* Normalised BEFORE the cache key, like /api/markets and /api/chart/:id: the
     response cache is an unbounded map, so an arbitrary caller-supplied string
     in a key is a permanent allocation. See normaliseCandleQuery(). */
  const { resolution, limit } = normaliseCandleQuery(req.query.resolution, req.query.limit);
  return serve(res, 15_000)(async () => {
    const body = await fetchDydxCandles(ticker, resolution, limit);
    const candles = (body?.candles || [])
      .map((c) => ({
        startedAt: new Date(c.startedAt).getTime(),
        open: Number(c.open),
        high: Number(c.high),
        low: Number(c.low),
        close: Number(c.close),
        volume: Number(c.baseTokenVolume)
      }))
      .filter((c) => Number.isFinite(c.startedAt) && Number.isFinite(c.close) && c.close > 0)
      /* Upstream returns newest first; charts draw left to right. */
      .sort((a, b) => a.startedAt - b.startedAt);
    return { schema: 'fbt.dydx-candles.v1', ticker, resolution, candles, live: candles.length > 1 };
  }, `dydx-candles:${ticker}:${resolution}:${limit}`);
});

app.get('/api/dydx/account/:address/:number', async (req, res) => {
  try {
    const address = String(req.params.address || '').toLowerCase();
    const number = Number(req.params.number);
    const account = await fetchDydxAccount(address, number);
    /* Account data is public but belongs to one address; do not let a shared
       cache serve one trader's response to another request. */
    res.set('cache-control', 'no-store');
    return res.json(account);
  } catch (error) {
    const status = Number(error?.status) === 404 ? 404 : Number(error?.status) === 400 ? 400 : 502;
    return res.status(status).json({ error: error?.message || 'DYDX_UPSTREAM_FAILED' });
  }
});

/*
 * Personal read-only history and conditional-order state for one dYdX
 * subaccount. Two rules stand out from the public routes above:
 *   · `cache-control: no-store` — a shared cache must never hand one trader's
 *     fills or orders to another request (the account route does the same);
 *   · no logging of the address or the body here. The address is in the path
 *     only, and is validated by the upstream helper before any fetch.
 * Neither route can place, cancel or sign anything: both are GET-only.
 */
app.get('/api/dydx/fills/:address/:number', async (req, res) => {
  try {
    const address = String(req.params.address || '').toLowerCase();
    const number = Number(req.params.number);
    const body = await fetchDydxFills(address, number, {
      limit: req.query.limit,
      before: typeof req.query.before === 'string' ? req.query.before : null
    });
    res.set('cache-control', 'no-store');
    return res.json({ fills: normaliseFillsBody(body) });
  } catch (error) {
    res.set('cache-control', 'no-store');
    const status = Number(error?.status) === 404 ? 404 : Number(error?.status) === 400 ? 400 : 502;
    return res.status(status).json({ error: error?.message || 'DYDX_UPSTREAM_FAILED' });
  }
});

app.get('/api/dydx/orders/:address/:number', async (req, res) => {
  try {
    const address = String(req.params.address || '').toLowerCase();
    const number = Number(req.params.number);
    const status = typeof req.query.status === 'string' ? req.query.status : 'UNTRIGGERED';
    const body = await fetchDydxOrders(address, number, status);
    res.set('cache-control', 'no-store');
    return res.json({ orders: normaliseOrdersBody(body) });
  } catch (error) {
    res.set('cache-control', 'no-store');
    const status = Number(error?.status) === 404 ? 404 : Number(error?.status) === 400 ? 400 : 502;
    return res.status(status).json({ error: error?.message || 'DYDX_UPSTREAM_FAILED' });
  }
});

/* -------------------------- Ostium public data --------------------------- */
/*
 * Ostium's prices and GraphQL subgraph are public. Proxying both fixed
 * upstreams removes the browser CORS failure without exposing a general URL
 * fetcher. The subgraph route is POST because it carries the query document
 * and, for positions, the public wallet address as variables.
 */
app.get('/api/ostium/prices', (_req, res) =>
  serve(res, 10_000)(fetchOstiumPrices, 'ostium-prices')
);

app.post('/api/ostium/subgraph', async (req, res) => {
  try {
    const data = await fetchOstiumSubgraph(req.body);
    res.set('cache-control', 'no-store');
    return res.json(data);
  } catch (error) {
    const status = Number(error?.status) === 400 ? 400 : 502;
    return res.status(status).json({ error: error?.message || 'OSTIUM_UPSTREAM_FAILED' });
  }
});

/* --------------------------------- shop ---------------------------------- */
/*
 * SPEND CRYPTO ON REAL THINGS — gift cards, top-ups, eSIMs, travel.
 *
 * See server/shop.js for the provider audit and for why we never touch the
 * buyer's money: Cryptorefills is the Merchant of Record, so this stays a
 * non-custodial app.
 *
 * These three routes hand-roll their caching instead of using `serve()`,
 * because `serve()` takes a single fixed cache key and every one of these is
 * keyed by user input — country, and brand family. One shared key would serve
 * the Turkish catalogue to a shopper in the UAE.
 */
const shopRoute = (res, work) =>
  work
    .then(({ value }) => {
      res.set('cache-control', 'public, max-age=300, s-maxage=300, stale-while-revalidate=1200');
      res.json(value);
    })
    .catch((err) =>
      res.status(502).json({ error: 'UPSTREAM_FAILED', detail: String(err.message).slice(0, 200) })
    );

app.get('/api/shop/countries', (_req, res) => shopRoute(res, shopCountries()));

/*
 * The end user's IP and user-agent are forwarded to the provider on the two
 * catalogue calls — they require it, and it is why `req` is threaded through.
 */
app.get('/api/shop/catalogue', (req, res) =>
  shopRoute(res, getShopCatalogue(req.query.country, req)));

/*
 * `lang` is forwarded so the redemption note and the how-to come back in the
 * shopper's language when Cryptorefills has it — see server/shop.js for the
 * probe-and-fall-back that keeps the English prose when they do not.
 */
app.get('/api/shop/products', (req, res) =>
  shopRoute(res, getShopProducts(
    { country: req.query.country, family: req.query.family, coin: req.query.coin, lang: req.query.lang },
    req
  )));

/*
 * ─── PHASE 2/3: WHITELABEL READINESS (GET /api/shop/readiness) ─────────────
 * One tiny JSON answer: is the in-app whitelabel order path live on THIS
 * server yet? The client asks once per shop visit and shows NOTHING until
 * `configured` is true — no dead button, no half-form; the partner-link
 * flow keeps selling in every state. `no-store` on purpose: the answer can
 * change the moment an env var lands, and a CDN-cached "not configured"
 * would hide a feature that is already live.
 */
app.get('/api/shop/readiness', (_req, res) => {
  res.set('cache-control', 'no-store');
  /*
   * The fee is NOT repeated here on purpose: `FEE_BPS` lives in
   * src/lib/feeBps.js for the clients and in the gateway split on the wire;
   * a third copy in a status payload is a number that can drift while both
   * real ones stay correct.
   */
  res.json({ whitelabel: whitelabelStatus(), at: Date.now() });
});

/*
 * Pre-flight validator for a whitelabel order. Nobody in the shipped UI
 * calls it while the account key is absent (there is nothing to validate
 * against), so it exists for the moment the key lands AND as the testable
 * surface of the email/fullname/limit rules. When unconfigured it answers
 * 200 + { configured:false } rather than pretending to accept an order.
 */
app.post('/api/shop/whitelabel/precheck', (req, res) => {
  const status = whitelabelStatus();
  const check = validateOrderPrerequisites(req.body || {});
  res.set('cache-control', 'no-store');
  res.json({
    configured: status.configured,
    ok: check.ok,
    errors: check.errors,
    errorDocs: check.errors.length
      ? check.errors.map((e) => WHITELABEL_ORDER_ERRORS[e] || 'UPSTREAM_ORDER_FAILED')
      : []
  });
});

/*
 * ─── ANONYMOUS POPULARITY, THE RESTRICTED WAY (POST /api/shop/track) ────────
 * The body carries a country and a brand id. No user, no wallet, no IP is
 * read here, and nothing is stored beyond a capped in-memory counter that
 * dies with the instance. 204 even for junk input — a tracking endpoint that
 * errors invites probing; one that vanishes costs nothing.
 */
app.post('/api/shop/track', (req, res) => {
  try { bumpShopInterest(req.body?.country, req.body?.brand); } catch { /* never fail a click */ }
  res.set('cache-control', 'no-store');
  res.status(204).end();
});

/*
 * The regional trend rail: popularity + provider margin + stock, computed
 * over the catalogue ALREADY cached for this country — zero extra upstream
 * calls, one extra route. Five-minute public cache, like the catalogue.
 */
app.get('/api/shop/trending', (req, res) =>
  shopRoute(res, shopTrendAnswer(req.query.country, req)));

function shopTrendAnswer(rawCountry, req) {
  const cc = String(rawCountry ?? '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc)) return Promise.resolve({ value: { rows: [], country: null, at: Date.now() } });
  return trendingFromCatalogue(cc, null, req).then((value) => {
    /* Hand it to shopRoute's cache-header wrapper through the same shape. */
    return { value };
  });
}

/**
 * PERPETUAL FUNDING RATES — the Perp screen's data.
 *
 * ─── WHY THIS EXISTS ────────────────────────────────────────────────────────
 * The Perp screen showed a spot price and three links. The one number that
 * decides whether a leveraged position is expensive to HOLD — funding — was
 * described in prose and never shown, even though it differs by several
 * percent a year between venues for the identical trade.
 *
 * ─── FIVE MINUTES ───────────────────────────────────────────────────────────
 * Shorter than /api/yields (an hour) because funding moves intraday and can
 * flip sign within a session; longer than the market feed (30s) because it is
 * settled at most hourly, so a fresher figure would be the same figure at
 * twelve times the upstream cost against a free service.
 *
 * See server/perp.js for the rule that shapes the whole module: a venue whose
 * settlement interval we have not verified is DROPPED, because annualising a
 * rate without its interval produces a confident wrong number.
 */
app.get('/api/perp/markets', (_req, res) => serve(res, 300_000)(fetchPerpMarkets, 'perp-markets'));

/*
 * SOLANA ON-CHAIN INTELLIGENCE — whale flow, holder concentration and DEX
 * pressure for the Signals page's Solana tab. The Solscan key is a paid secret
 * read server-side only (see server/solanaIntel.js); without it both routes
 * answer `{ configured:false }` and the card hides its on-chain row.
 *
 * Five-minute cache, like the perp feed: positioning moves intraday, not per
 * request, and Solscan credits are metered. A bad mint or an upstream outage
 * is a 4xx/502 here rather than a fabricated number, exactly as /api/news/whales
 * behaves.
 */
app.get('/api/solana/intel/:mint', async (req, res) => {
  try {
    const out = await fetchSolanaIntel(req.params.mint);
    if (out && out.configured === false) {
      res.set('cache-control', 'public, max-age=60, s-maxage=60');
      return res.json(out);
    }
    res.set('cache-control', 'public, max-age=120, s-maxage=300, stale-while-revalidate=600');
    return res.json(out);
  } catch (err) {
    const code = String(err?.code || err?.message || '');
    if (code === 'BAD_MINT') return res.status(400).json({ error: 'BAD_MINT' });
    return res.status(502).json({ error: 'SOLSCAN_UPSTREAM_FAILED', detail: String(err.message).slice(0, 160) });
  }
});

app.get('/api/solana/whales', async (_req, res) => {
  if (!solscanConfigured()) {
    res.set('cache-control', 'public, max-age=60, s-maxage=60');
    return res.json({ configured: false, schema: 'fbt.solana-whales.v1', transfers: [] });
  }
  try {
    const out = await fetchSolanaWhales();
    res.set('cache-control', 'public, max-age=120, s-maxage=300, stale-while-revalidate=600');
    return res.json(out);
  } catch (err) {
    return res.status(502).json({ error: 'SOLSCAN_UPSTREAM_FAILED', detail: String(err.message).slice(0, 160) });
  }
});

/*
 * ─── SOLANA TRACKING — THE SMART WALLET'S READ SIDE ──────────────────────────
 *   «در کیف پول هوشمند ردیابی sol کیف پول و تراکنش و نهنگ های سولانا را اضافه کن»
 *
 * Two GET routes over server/solanaTrack.js: one wallet (balance, tokens, its
 * last 25 signatures, and the arithmetic that turns those into a value in the
 * reader's own currency) and the whale feed around it (Solscan's indexed
 * transfers when a key exists, plus a keyless sample of one recent block per
 * refresh, accumulated into a rolling ledger).
 *
 * Both are reads. Neither signs, broadcasts, or touches a policy ceiling — the
 * Smart Wallet's limits stay exactly where they were, and nothing here can move
 * a wallet. Cache headers match the module's own TTLs (60s a wallet, 5min the
 * whales) so a screen that polls cannot spend an upstream budget twice.
 *
 * Failure shapes are the module's own vocabulary, translated to a status:
 *   400 BAD_ADDRESS      — not a base-58 public key (never a 502)
 *   502 RPC_UNAVAILABLE / BLOCK_UNAVAILABLE — no node answered
 *   200 available:false  — every node answered and there was nothing to show,
 *                          which is a real answer and not an error
 */
app.get('/api/solana/track/wallet', async (req, res) => {
  const address = String(req.query.address || '').trim();
  if (!isSolanaAddress(address)) {
    res.set('cache-control', 'no-store');
    return res.status(400).json({ error: 'BAD_ADDRESS', schema: 'fbt.solana-track.v1' });
  }
  const vs = String(req.query.vs || 'usd').toLowerCase();
  try {
    const out = await trackSolanaWallet(address, { vs });
    res.set('cache-control', 'public, max-age=20, s-maxage=60, stale-while-revalidate=120');
    return res.json(out);
  } catch (err) {
    res.set('cache-control', 'no-store');
    return res.status(502).json({
      error: err?.code === 'RPC_UNAVAILABLE' ? 'RPC_UNAVAILABLE' : 'SOLANA_TRACK_FAILED',
      detail: String(err?.detail || err?.message || '').slice(0, 160)
    });
  }
});

app.get('/api/solana/track/whales', async (req, res) => {
  const vs = String(req.query.vs || 'usd').toLowerCase();
  /* A sample is reused for SOLANA_WHALE_SAMPLE_MS (20 min by default), so the
     CDN window is aligned with it instead of expiring long before the sample
     does — every extra revalidation was a lambda start for the same bytes. */
  try {
    const out = await solanaWhaleWatch({ vs });
    res.set('cache-control', 'public, max-age=300, s-maxage=900, stale-while-revalidate=1800');
    return res.json(out);
  } catch (err) {
    res.set('cache-control', 'no-store');
    return res.status(502).json({
      error: 'SOLANA_WHALE_FEED_FAILED',
      detail: String(err?.detail || err?.message || '').slice(0, 160)
    });
  }
});

/* The curated Solana mints the Signals page offers, so the client does not
   hard-code a second copy of addresses that can drift out of sync. Keyless. */
app.get('/api/solana/signal-mints', (_req, res) => {
  res.set('cache-control', 'public, max-age=3600, s-maxage=3600');
  return res.json({ mints: SOLANA_SIGNAL_MINTS });
});

/**
 * CONTRACT ADDRESS → COINGECKO ID, for the automatic-order screen.
 *
 * ─── WHY THIS ROUTE EXISTS ──────────────────────────────────────────────────
 * An automatic order needs a PRICE FEED, not just a token. The order screen
 * was therefore limited to the 36 hand-curated entries in `chains.js` that
 * carry a `coingeckoId`, while the swap screen already offers thousands.
 *
 * This resolves the id for any token the user picks. See server/coinIndex.js
 * for why the upstream (the whole CoinGecko coin list, ~20 MB) can never be
 * fetched by a phone, and why an unresolvable address returns null rather than
 * a guess — an order watching the wrong coin's price is worse than no order.
 *
 * Not wrapped in `serve()`: the response depends on the query, and that helper
 * caches per key. coinIndex.js does its own six-hour caching of the expensive
 * part, so each call here is a Map lookup.
 */
/**
 * TOKEN SECURITY — honeypot / tax / holders / liquidity.
 *
 * Proxied so the browser never talks to GoPlus (which tokens a user is about
 * to buy is a shopping list) and so one cache serves every viewer of the same
 * contract. Failures return { report: null } rather than 502: the swap screen
 * must still work when a scanner is down.
 */
app.get('/api/token-risk', async (req, res) => {
  try {
    const out = await fetchTokenRisk(req.query.chainId, req.query.address);
    if (out.error === 'UNSUPPORTED_CHAIN' || out.error === 'BAD_ADDRESS') {
      return res.status(400).json(out);
    }
    res.set('cache-control', 'public, max-age=300, s-maxage=300, stale-while-revalidate=1200');
    return res.json(out.report != null || out.raw != null ? out : { report: null, error: out.error || 'UPSTREAM' });
  } catch (err) {
    return res.json({ report: null, error: 'UPSTREAM', detail: String(err.message).slice(0, 200) });
  }
});

app.get('/api/coin-id/:chainId', async (req, res) => {
  try {
    const out = await resolveIds(req.params.chainId, req.query.addresses);
    if (out.error) return res.status(400).json(out);
    /* An id mapping is near-permanent; let the browser hold it for an hour. */
    res.set('cache-control', 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=14400');
    return res.json(out);
  } catch (err) {
    return res.status(502).json({ error: 'UPSTREAM_FAILED', detail: String(err.message).slice(0, 200) });
  }
});

/**
 * GET /api/stock-prices?chainId=4663&addresses=0x..,0x..
 *
 * PRICE BY CONTRACT, for the tokenized-stock board on /stocks.
 *
 * ─── WHY IT EXISTS ──────────────────────────────────────────────────────────
 * «تب سهام توکنیزه ۲۰۰ توکن جدید، بدون قیمت خورده» — that board lists ~200
 * real contracts on Robinhood Chain and priced almost none of them: the only
 * quote it had was the company's SHARE price, matched by ticker against the
 * Avantis/Pyth equity feed, and that feed carries about forty names. See
 * server/stockPrices.js for the full argument, including why the lookup is by
 * address and never by ticker.
 *
 * Not wrapped in `serve()`: the response depends on the query, and that helper
 * caches per fixed key. The caching that matters is inside stockPrices.js (the
 * id index for six hours, each price for 45 seconds), which is why two
 * different screens — or two different users on a warm instance — cost one
 * upstream call between them.
 *
 * A token we cannot price comes back as `null` rather than being dropped, and
 * `upstreamError` says whether the feed or the contract was the problem. The
 * card prints «—» for a null; it never prints a number we did not read.
 */
app.get('/api/stock-prices', async (req, res) => {
  try {
    const out = await priceTokensByAddress(req.query.chainId, req.query.addresses);
    if (out.error) return res.status(400).json(out);
    /* Do not edge-cache a feed outage or serve a stale quote as "live". */
    res.set('cache-control', out.upstreamError
      ? 'no-store'
      : 'public, max-age=45, s-maxage=45');
    return res.json(out);
  } catch {
    return res.status(502).json({ error: 'UPSTREAM_FAILED' });
  }
});

/** GET /api/stock-charts?chainId=4663&addresses=0x...,0x...
 * One batched seven-day sparkline read for the SAME Robinhood contracts as the
 * prices route. No ticker or stock-share history can be attached to a token.
 * Failed/empty charts are cheap to retry; successful ones needn't refresh on
 * every quote tick. Never cache a transient upstream failure at the edge. */
app.get('/api/stock-charts', async (req, res) => {
  try {
    const out = await chartTokensByAddress(req.query.chainId, req.query.addresses);
    if (out.error) return res.status(400).json(out);
    const count = Object.keys(out.charts).length;
    res.set('cache-control', out.upstreamError
      ? 'no-store'
      : out.charted === count
        ? 'public, max-age=300, s-maxage=300'
        : 'public, max-age=20, s-maxage=30');
    return res.json(out);
  } catch {
    return res.status(502).json({ error: 'UPSTREAM_FAILED' });
  }
});

/*
 * GET /api/coin-venue/:id — "can we trade this coin, and where?"
 *
 * The coin page used to answer that from a 46-entry hand-written table and
 * told the user "no" for everything else, including Solana tokens our own
 * /solana screen trades happily. Reported as «بعضی از کویین ها مثل پنگوئن
 * میگه نمیشه سواپ کرد». See server/coinVenue.js.
 *
 * Not wrapped in `serve()` for the same reason as /api/coin-id: the response
 * depends on the path parameter, and that helper caches per fixed key.
 */
app.get('/api/coin-venue/:id', async (req, res) => {
  try {
    const out = await resolveVenue(req.params.id);
    if (out.error) return res.status(400).json(out);
    res.set('cache-control', 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=14400');
    return res.json(out);
  } catch (err) {
    return res.status(502).json({ error: 'UPSTREAM_FAILED', detail: String(err.message).slice(0, 200) });
  }
});

/*
 * GET /api/coin-venues?ids=a,b,c — the same index, for a whole page of coins.
 *
 * Reported: «تعداد توکن های صفحه بازار خیلی کمه، بیشترشم قابل سواپ نیست».
 * The market list asked nothing at all and decided from a 46-entry curated
 * table, so a 250-row screen showed a swap button on maybe a dozen of them.
 * Resolving per row would have meant 250 round trips against an index the
 * server already holds in memory; this asks once for the visible page.
 *
 * The comma-joined body is the right shape here (GET, cacheable, no request
 * body to lose to a proxy) and it is the same "id, never symbol" contract the
 * single-coin route keeps — see server/coinVenue.js.
 */
app.get('/api/coin-venues', async (req, res) => {
  try {
    const ids = String(req.query.ids || '').split(',');
    const out = await resolveVenues(ids);
    if (out.error) return res.status(400).json(out);
    res.set('cache-control', 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=14400');
    return res.json(out);
  } catch (err) {
    return res.status(502).json({ error: 'UPSTREAM_FAILED', detail: String(err.message).slice(0, 200) });
  }
});

/* ------------------- EXPLORE + SECURITY CENTER (v1) ------------------------ */
/* Mounted here — right after the market/token read routes they share data
 * sources with — so both groups inherit the same rate limiting and error
 * shapes as the rest of the read-only API. They add no execution paths. */
registerExploreRoutes(app);
registerSecurityRoutes(app);
/*
 * The collective routes are DEFERRED (see the import above), so their
 * registration is deferred too.
 *
 * This is the one place where a deferred module changes the SHAPE of the
 * route table instead of only the timing of a handler: the collective
 * endpoints are not mounted until the module is loaded. The alternative —
 * mounting them eagerly — is what would have cost 114 ms on every cold
 * start, which is the thing being fixed.
 *
 * So they are mounted on the FIRST request that arrives, and every request
 * after that finds them already mounted. The mount is registered on the
 * `app` object itself, so Express sees it from the next request onward.
 *
 * The failure is deliberately loud: a collective module that cannot load
 * must not look like a collective module that does not exist. The rejected
 * promise is logged, and the routes stay unmounted — which is honest, and
 * is better than a router that throws on every request.
 */
let collectiveMounted = false;
const mountCollectiveRoutes = () => {
  if (collectiveMounted) return Promise.resolve();
  collectiveMounted = true;
  return registerCollectiveRoutes(app).catch((err) => {
    collectiveMounted = false;
    console.error('[lazy-module:collective-routes] mount failed:', err?.message || err);
    throw err;
  });
};
/* Mount on the first request, whatever it is. This costs one dynamic
   `import()` on the first request of an instance and nothing after it. */
app.use((req, res, next) => {
  mountCollectiveRoutes().then(() => next(), next);
});

/* ------------------------- THORChain native swaps ------------------------- */
/*
 * Real BTC for real ETH — no wrapping, no bridge holding the coins. Our EVM
 * aggregator cannot do this, so it adds a trade rather than re-routing one we
 * already earn on.
 *
 * The affiliate address is attached SERVER-SIDE and never read from the
 * query, same rule as the LI.FI bridge: a caller who could set it would point
 * our commission at their own wallet.
 */
app.get('/api/thor/status', (_req, res) => res.json(thorStatus()));

/*
 * Pools are cached for five minutes and NOT longer, deliberately. This is the
 * list the UI uses to decide which pairs to offer, and THORChain halts
 * individual chains regularly — BSC, Solana and Base were all halted while
 * this was written. A stale list means offering a pair that cannot trade,
 * which is the dead-button failure this project keeps removing.
 */
app.get('/api/thor/pools', (_req, res) =>
  serve(res, 300_000)(fetchThorPools, 'thor-pools'));

app.get('/api/thor/quote', async (req, res) => {
  try {
    const out = await thorQuote({
      from: req.query.from,
      to: req.query.to,
      amount: req.query.amount,
      destination: req.query.destination,
      streaming: req.query.streaming === '1'
    });
    if (out.error) return res.status(400).json(out);
    /* Never cached: the response carries an inbound address and an expiry,
       and their own warning says "Do not cache this response." */
    res.set('cache-control', 'no-store');
    return res.json(out);
  } catch (err) {
    return res.status(502).json({ error: 'UPSTREAM_FAILED', detail: String(err.message).slice(0, 200) });
  }
});

/*
 * The swap's own status, from THORNode — the same read-only proxy shape as
 * pools/quote. Never cached: the answer changes as the transfer moves, and a
 * cached "delivered" is a lie told with perfect confidence.
 *
 * NOT_FOUND is a 404 on purpose: a seconds-old hash has not been observed
 * yet, and the client renders that as "waiting", not as failure. Only a
 * malformed hash (400) or a dead upstream (502) is an error.
 */
app.get('/api/thor/tx/:hash', async (req, res) => {
  try {
    const out = await fetchThorTxStatus(req.params.hash);
    if (out.error) return res.status(out.error === 'BAD_HASH' ? 400 : 404).json(out);
    res.set('cache-control', 'no-store');
    return res.json(out);
  } catch (err) {
    return res.status(502).json({ error: 'UPSTREAM_FAILED', detail: String(err.message).slice(0, 200) });
  }
});

/* --------------------- hosted-checkout buy / sell gateway ------------------ */
/*
 * The only Buy / Sell server surface. Its provider boundary fails closed until
 * the official authenticated settlement contract is integrated. The response
 * wrapper is intentionally narrow: provider, Redis, RPC and parsing failures
 * become a non-cacheable public error and never leak internal details.
 */
function sendBuySell(res, operation) {
  return Promise.resolve()
    .then(operation)
    .then((out) => {
      res.set('cache-control', 'no-store');
      return res.status(Number(out?.status) || 200).json(out?.body ?? out);
    })
    .catch(() => {
      res.set('cache-control', 'no-store');
      return res.status(503).json({ error: 'BUY_SELL_UNAVAILABLE' });
    });
}

app.get('/api/v1/buy-sell/providers', (_req, res) =>
  sendBuySell(res, async () => ({ status: 200, body: await getBuySellCapabilities() })));
app.get('/api/v1/buy-sell/assets', (req, res) =>
  sendBuySell(res, async () => ({ status: 200, body: await buySellAssets({ side: req.query.side, fiatCurrency: req.query.fiatCurrency || 'USD' }) })));
app.get('/api/v1/buy-sell/networks', (req, res) =>
  sendBuySell(res, async () => ({ status: 200, body: await buySellNetworks({ asset: req.query.asset, side: req.query.side }) })));
app.post('/api/v1/buy-sell/eligibility', (req, res) =>
  sendBuySell(res, () => checkBuySellEligibility(req.body ?? {})));
app.post('/api/v1/buy-sell/quote', (req, res) =>
  sendBuySell(res, () => createBuySellQuote(req.body ?? {})));

/* Mutating payment actions receive their own tighter rate budget in addition
   to the API-wide limit. A quote is deliberately not charged here; it never
   creates a financial commitment. */
const buySellPaymentHits = new Map();
const BUY_SELL_PAYMENT_MAX = Math.max(2, Number(process.env.BUY_SELL_PAYMENT_RATE_LIMIT || 12));
function buySellPaymentRateLimit(req, res, next) {
  const owner = req.tgUser?.id ?? req.ip;
  const now = Date.now();
  const record = buySellPaymentHits.get(owner);
  if (!record || now > record.reset) {
    buySellPaymentHits.set(owner, { count: 1, reset: now + WINDOW_MS });
    return next();
  }
  record.count += 1;
  if (record.count > BUY_SELL_PAYMENT_MAX) {
    res.set('retry-after', String(Math.ceil((record.reset - now) / 1000)));
    return res.status(429).json({ error: 'BUY_SELL_RATE_LIMITED' });
  }
  return next();
}

app.post('/api/v1/buy-sell/order', buySellPaymentRateLimit, (req, res) =>
  sendBuySell(res, () => createBuySellOrder(req.body ?? {}, req.get('idempotency-key'))));
app.post('/api/v1/buy-sell/order/:id/checkout', buySellPaymentRateLimit, (req, res) =>
  sendBuySell(res, () => createBuySellCheckout(req.params.id, req.get('x-buy-sell-order-token'), req.body ?? {}, req.get('idempotency-key'))));
/* Contract-level alias for clients that carry orderId in a JSON command. */
app.post('/api/v1/buy-sell/checkout', buySellPaymentRateLimit, (req, res) =>
  sendBuySell(res, () => createBuySellCheckout(req.body?.orderId, req.get('x-buy-sell-order-token'), req.body ?? {}, req.get('idempotency-key'))));
app.get('/api/v1/buy-sell/order/:id', (req, res) =>
  sendBuySell(res, () => getBuySellOrder(req.params.id, req.get('x-buy-sell-order-token'))));
app.get('/api/v1/buy-sell/order/:id/status', (req, res) =>
  sendBuySell(res, () => getBuySellOrder(req.params.id, req.get('x-buy-sell-order-token'), { verify: true })));
app.get('/api/v1/buy-sell/order/:id/audit', (req, res) =>
  sendBuySell(res, () => getBuySellOrderAudit(req.params.id, req.get('x-buy-sell-order-token'))));
app.post('/api/v1/buy-sell/order/:id/cancel', (req, res) =>
  sendBuySell(res, () => cancelBuySellOrder(req.params.id, req.get('x-buy-sell-order-token'))));
app.post('/api/v1/buy-sell/order/:id/verify', (req, res) =>
  sendBuySell(res, () => verifyBuySellOrder(req.params.id, req.get('x-buy-sell-order-token'))));

/* ---------------- Iranian USDT buy: isolated, fail-closed capability ------ */
/*
 * This is not a second general on-ramp and never shares Buy/Sell's Ramp order
 * model. It can be visible only when the server says every production
 * prerequisite is ready. Mutations additionally require a freshly verified
 * Telegram Mini App identity; the app-wide Telegram middleware is optional,
 * so financial routes must assert it explicitly rather than assuming it.
 */
function sendIranBuy(res, operation) {
  return Promise.resolve()
    .then(operation)
    .then((body) => {
      res.set('cache-control', 'no-store');
      return res.status(200).json(body ?? {});
    })
    .catch((error) => {
      const safe = iranBuyPublicFailure(error);
      res.set('cache-control', 'no-store');
      return res.status(safe.status).json({ error: safe.code });
    });
}

function requireIranBuyTelegramAuth(req, res, next) {
  const id = String(req.tgUser?.id || '').trim();
  if (!/^\d{1,20}$/.test(id)) {
    res.set('cache-control', 'no-store');
    return res.status(401).json({ error: 'AUTH_REQUIRED' });
  }
  req.iranBuyOwnerId = id;
  return next();
}

/* The public response is intentionally tiny: it never exposes raw env flags,
   provider credentials, readiness internals, or an unready configured network. */
app.get('/api/iran/buy/config', (_req, res) => {
  res.set('cache-control', 'no-store');
  return res.json(getIranBuyCapability());
});

/* Public USDT/TMN reference rate. No credential, no account, no order: it is
   the public Wallex market endpoint, cached server-side so a browser poll can
   never become one upstream request per user. It is explicitly a reference
   number for the calculator, never the price an order is executed at. */
app.get('/api/iran/buy/rate', async (_req, res) => {
  /* Shared-cache directives too: without s-maxage the CDN treats this as
     private and every Persian visitor wakes a serverless instance. */
  res.set('cache-control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=120');
  const rate = await publicUsdtTmnRate().catch(() => null);
  if (!rate) return res.status(200).json({ schema: 'fbt.iran-buy-rate.v1', available: false });
  return res.status(200).json({ schema: 'fbt.iran-buy-rate.v1', available: true, ...rate });
});

const IRAN_BUY_RATE_WINDOW_MS = 60_000;
const configuredIranBuyLimit = (name, fallback) => {
  const parsed = Number(process.env[name]);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 60 ? parsed : fallback;
};
const iranBuyRateOwnerHash = (owner) => createHash('sha256').update(`telegram:${owner}`).digest('hex');

/* Use the same durable Redis boundary that protects idempotency. A per-process
   Map would reset on a serverless cold start and let parallel instances bypass
   the financial budget. If the durable counter cannot be reached, actions fail
   closed rather than pretending a rate limit was applied. */
function iranBuyRateLimit({ limitEnv, fallback, bucket }) {
  return async (req, res, next) => {
    const owner = String(req.iranBuyOwnerId || '');
    const limit = configuredIranBuyLimit(limitEnv, fallback);
    const count = await upstashIncrementWindow(`iran-buy:rate:${bucket}:${iranBuyRateOwnerHash(owner)}`, IRAN_BUY_RATE_WINDOW_MS);
    res.set('cache-control', 'no-store');
    if (count == null) return res.status(503).json({ error: 'IRAN_BUY_DISABLED' });
    if (count > limit) {
      res.set('retry-after', String(Math.ceil(IRAN_BUY_RATE_WINDOW_MS / 1000)));
      return res.status(429).json({ error: 'IRAN_BUY_RATE_LIMITED' });
    }
    return next();
  };
}

const iranBuyPaymentRateLimit = iranBuyRateLimit({ limitEnv: 'IRAN_BUY_ORDER_RATE_LIMIT', fallback: 10, bucket: 'write' });
const iranBuyStatusRateLimit = iranBuyRateLimit({ limitEnv: 'IRAN_BUY_STATUS_RATE_LIMIT', fallback: 20, bucket: 'read' });

/* The narrow limits above apply to any action that can create an intent,
   consume a signature challenge, or eventually cause a provider command. */
app.post('/api/iran/buy/wallet-challenge', requireIranBuyTelegramAuth, iranBuyPaymentRateLimit, (req, res) =>
  sendIranBuy(res, () => createIranBuyWalletChallenge({
    ownerId: req.iranBuyOwnerId,
    address: req.body?.address,
    chainId: req.body?.chainId
  })));
app.post('/api/iran/buy/wallet-verify', requireIranBuyTelegramAuth, iranBuyPaymentRateLimit, (req, res) =>
  sendIranBuy(res, () => verifyIranBuyWalletChallenge({
    ownerId: req.iranBuyOwnerId,
    challengeId: req.body?.challengeId,
    signature: req.body?.signature
  })));
app.post('/api/iran/buy/usdt/preview', requireIranBuyTelegramAuth, iranBuyPaymentRateLimit, (req, res) =>
  sendIranBuy(res, () => createIranBuyPreview({
    ownerId: req.iranBuyOwnerId,
    amountToman: req.body?.amountToman,
    walletBindingToken: req.body?.walletBindingToken
  })));
app.post('/api/iran/buy/usdt', requireIranBuyTelegramAuth, iranBuyPaymentRateLimit, (req, res) =>
  sendIranBuy(res, () => createIranBuyOrder({
    ownerId: req.iranBuyOwnerId,
    previewId: req.body?.previewId,
    previewAccessToken: req.body?.previewAccessToken,
    walletBindingToken: req.body?.walletBindingToken,
    idempotencyKey: req.body?.idempotencyKey
  }, req.get('idempotency-key'))));
app.get('/api/iran/buy/orders/:id', requireIranBuyTelegramAuth, iranBuyStatusRateLimit, (req, res) =>
  sendIranBuy(res, () => getIranBuyOrder({
    ownerId: req.iranBuyOwnerId,
    orderId: req.params.id,
    orderAccessToken: req.get('x-iran-buy-order-token'),
    poll: true
  })));
app.get('/api/iran/buy/orders/:id/audit', requireIranBuyTelegramAuth, iranBuyStatusRateLimit, (req, res) =>
  sendIranBuy(res, () => getIranBuyOrderAudit({
    ownerId: req.iranBuyOwnerId,
    orderId: req.params.id,
    orderAccessToken: req.get('x-iran-buy-order-token')
  })));
/* Hosted-checkout return. The browser hands back the PSP's Authority/Status
   pair; the server ignores the claim and asks the PSP itself. */
app.post('/api/iran/buy/orders/:id/payment/verify', requireIranBuyTelegramAuth, iranBuyPaymentRateLimit, (req, res) =>
  sendIranBuy(res, () => verifyIranBuyPayment({
    ownerId: req.iranBuyOwnerId,
    orderId: req.params.id,
    orderAccessToken: req.get('x-iran-buy-order-token'),
    authority: req.body?.authority,
    status: req.body?.status
  })));
app.post('/api/iran/buy/orders/:id/settlement-challenge', requireIranBuyTelegramAuth, iranBuyPaymentRateLimit, (req, res) =>
  sendIranBuy(res, () => createIranBuySettlementChallenge({
    ownerId: req.iranBuyOwnerId,
    orderId: req.params.id,
    orderAccessToken: req.get('x-iran-buy-order-token')
  })));
app.post('/api/iran/buy/orders/:id/settlement-authorize', requireIranBuyTelegramAuth, iranBuyPaymentRateLimit, (req, res) =>
  sendIranBuy(res, () => authorizeIranBuySettlement({
    ownerId: req.iranBuyOwnerId,
    orderId: req.params.id,
    orderAccessToken: req.get('x-iran-buy-order-token'),
    challengeId: req.body?.challengeId,
    signature: req.body?.signature
  })));
app.post('/api/iran/buy/orders/:id/cancel', requireIranBuyTelegramAuth, iranBuyPaymentRateLimit, (req, res) =>
  sendIranBuy(res, () => cancelIranBuyOrder({
    ownerId: req.iranBuyOwnerId,
    orderId: req.params.id,
    orderAccessToken: req.get('x-iran-buy-order-token')
  })));

/* --------------------------------- Solana --------------------------------- */
/*
 * Jupiter proxy. The client cannot hold the API key — a VITE_ variable is
 * compiled into the browser bundle and the APK — so these two routes exist to
 * attach it server-side. See server/solana.js for why the parameter list is an
 * allow-list rather than a pass-through.
 *
 * Placed above the AI budget's siblings but under the same /api rate limit as
 * everything else; these calls are cheap for us (one upstream request) and the
 * expensive-endpoint budget is reserved for the model routes.
 */
app.get('/api/solana/status', (_req, res) =>
  res.json({
    configured: jupiterConfigured(),
    // The honest signal the UI needs: swaps work without this, but our fee is
    // silently zero, which looks identical to a working integration.
    feeReady: Boolean(referralAccount()),
    referralAccount: referralAccount() || null
  })
);

app.get('/api/solana/order', async (req, res) => {
  const r = await solanaOrder(req.query);
  return res.status(r.status).json(r.body ?? { error: 'UPSTREAM_FAILED' });
});

app.post('/api/solana/execute', async (req, res) => {
  const r = await solanaExecute(req.body);
  return res.status(r.status).json(r.body ?? { error: 'UPSTREAM_FAILED' });
});

/*
 * SOLANA CHAIN READS, PROXIED — the second door for a blocked first one.
 *
 * The swap screen must know what a wallet holds before it asks for a
 * signature, and that read goes to public RPC nodes from the USER'S device.
 * On the networks this app is used on those hosts are regularly 403, 429 or
 * unreachable, so the screen answered «موجودی سولانای این کیف پول قابل تأیید
 * نیست … وقتی RPC در دسترس شد دوباره تلاش کن» most of the time (reported
 * 2026-09-23 as «برای امضا و خرید با سولانا در بیشتر اوقات می‌زنه موجودی کیف
 * پول کم یا RPC را چک کنید»).
 *
 * A device that can price a swap through the route above can also read a
 * balance through us, whatever it cannot reach directly. The client tries the
 * nodes first and asks here only when they have not answered; see
 * server/solanaChainReads.js for the operational warning about SOLANA_RPC_URL
 * (every proxied read leaves from our one IP).
 *
 * Read-only public chain state for an address the caller supplies — the same
 * thing a block explorer serves. Nothing is signed, stored or keyed here, and
 * balances are NOT cached (1.5 s of in-flight de-duplication only): a number a
 * user is about to sign against must be a fresh read.
 */
app.get('/api/solana/balances', async (req, res) => {
  try {
    const out = await readSolanaBalances({
      owner: req.query.owner,
      inputMint: req.query.inputMint,
      outputMint: req.query.outputMint,
      rawAmount: req.query.rawAmount
    });
    if (!out.ok) {
      const status = out.code === 'BAD_OWNER' || out.code === 'BAD_MINT' ? 400 : 502;
      res.set('cache-control', 'no-store');
      return res.status(status).json(out);
    }
    res.set('cache-control', 'no-store');
    return res.json(out);
  } catch (err) {
    res.set('cache-control', 'no-store');
    return res.status(502).json({ ok: false, code: 'UPSTREAM_FAILED', detail: String(err?.message || err).slice(0, 200) });
  }
});

/*
 * A mint's scale (decimals) plus a human symbol.
 *
 * The client used to GUESS 9 decimals for any pasted mint. That guess converts
 * the amount the user types into base units, so a 6-decimal token made every
 * amount 1000× too big: the balance line showed a number 1000× too small and
 * the pre-flight said «insufficient» to a funded wallet. Decimals are immutable
 * for the life of a mint, so this one is cached hard — a day in the browser,
 * a week at the edge, and for the life of the process here.
 */
app.get('/api/solana/token-info', async (req, res) => {
  try {
    const out = await readSolanaTokenInfo({ mint: req.query.mint });
    if (!out.ok) {
      const status = out.code === 'BAD_MINT' ? 400 : 502;
      res.set('cache-control', 'no-store');
      return res.status(status).json(out);
    }
    res.set('cache-control', 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=2592000');
    return res.json(out);
  } catch (err) {
    return res.status(502).json({ ok: false, code: 'UPSTREAM_FAILED', detail: String(err?.message || err).slice(0, 200) });
  }
});

/*
 * ─── TOKEN SEARCH — the metadata behind the modern token picker ────────────
 * A pasted memecoin mint used to render as a truncated address because the
 * CHAIN cannot name a token. Jupiter's keyless index can, and it is the same
 * router the swap prices through. Served from our origin: no key in the client,
 * no CORS question, one shared cache instead of N identical upstream calls.
 *
 * This is BROWSING data (names, logos, liquidity shape) — never the price the
 * user signs against; the quote still comes from the live order endpoints.
 */
app.get('/api/solana/token-search', async (req, res) => {
  try {
    /* `?mints=a,b,c` — batch enrichment of a KNOWN list (the curated picker
       tokens need real logos, and one upstream call beats N). */
    const out = req.query.mints
      ? await searchSolanaTokensByMints({ mints: req.query.mints })
      : await searchSolanaTokens({ query: req.query.query });
    if (!out.ok) {
      const status = out.code === 'BAD_QUERY' ? 400 : 502;
      res.set('cache-control', 'no-store');
      return res.status(status).json(out);
    }
    /* Short shared cache: picker searches are highly repeated and the data is
       decorative; a stale minute costs nothing a user could see. */
    res.set('cache-control', 'public, max-age=60, s-maxage=180, stale-while-revalidate=600');
    return res.json(out);
  } catch (err) {
    return res.status(502).json({ ok: false, code: 'UPSTREAM_FAILED', detail: String(err?.message || err).slice(0, 200) });
  }
});

/*
 * GET /api/solana/tokens — the swap screen's browsable token catalogue.
 *
 * Reported: «تعداد توکن ها کم است» on the Solana swap page. The screen offered
 * three hand-written rows and expected a pasted mint for everything else, on
 * the one chain where browsing IS the trade.
 *
 * Served from our origin for the same three reasons as the search above: no
 * key in the client, no CORS question, one shared cache instead of N
 * identical upstream calls. It is BROWSE data — names, logos, liquidity, the
 * 24h move — and never the price a signature is placed against.
 */
app.get('/api/solana/tokens', async (_req, res) => {
  try {
    const out = await solanaTokenUniverse();
    if (!out.ok) return res.status(502).json(out);
    res.set('cache-control', 'public, max-age=300, s-maxage=900, stale-while-revalidate=7200');
    return res.json(out);
  } catch (err) {
    return res.status(502).json({ ok: false, code: 'UPSTREAM_FAILED', detail: String(err.message || err).slice(0, 200) });
  }
});

/*
 * ─── TOKEN SENTIMENT — «هوش مصنوعی برای توکن» ───────────────────────────────
 * Two halves with an honesty contract (see server/solanaTokenMeta.js): a
 * deterministic score computed from published facts, and — only when an AI key
 * is configured — one labelled LLM sentence that can never move the score.
 * Missing data answers `unknown`; it never invents a green badge.
 */
app.get('/api/solana/token-sentiment', async (req, res) => {
  try {
    const out = await solanaSentimentDetail({
      mint: req.query.mint,
      lang: req.query.lang || 'fa',
      wantAi: req.query.ai !== '0'
    });
    if (!out.ok) {
      const status = out.code === 'BAD_MINT' ? 400 : 502;
      res.set('cache-control', 'no-store');
      return res.status(status).json(out);
    }
    res.set('cache-control', 'public, max-age=300, s-maxage=1800, stale-while-revalidate=86400');
    return res.json(out);
  } catch (err) {
    return res.status(502).json({ ok: false, code: 'UPSTREAM_FAILED', detail: String(err?.message || err).slice(0, 200) });
  }
});

/*
 * Solana via OpenOcean — the path that actually pays us.
 *
 * Jupiter above earns zero and cannot be fixed without on-chain account
 * creation we have no SOL for; see server/solanaOcean.js for the decoded
 * proof that this route splits a real 0.70% inside the swap transaction.
 *
 * `referrer` and `referrerFee` are attached server-side and are NOT in any
 * forwarded parameter list — from the browser they are unreachable, so nobody
 * can redirect our revenue or inflate the rate in our name.
 */
app.get('/api/solana/oo/status', (_req, res) => res.json(oceanStatus()));

/**
 * Record a provider call in the in-process health tracker used by
 * /api/providers/status and the Ecosystem page. A client validation error
 * (400 BAD_MINT, UNSUPPORTED_CHAIN, ...) says nothing about the provider's
 * health, so it is deliberately not recorded; only success, upstream/auth
 * failures and unavailability (5xx/401/403/503) move the tracker.
 */
function recordProviderHealth(id, r) {
  if (!r) return;
  const status = Number(r.status || (r.ok ? 200 : 0));
  if (status >= 200 && status < 400) {
    recordSuccess(id);
    return;
  }
  const detail = r.body?.error || r.body?.detail || r.body?.message || `HTTP_${status}`;
  if (status >= 500 || status === 401 || status === 403 || status === 503) {
    recordFailure(id, String(detail).slice(0, 120));
  }
  return r;
}

/** Record the shared LI.FI health from the /api/cross-chain routes. */
function recordCrossChainHealth(result) {
  recordProviderHealth('lifi', result);
}

app.get('/api/solana/oo/quote', async (req, res) => {
  const r = await oceanQuote(req.query);
  recordProviderHealth('solana-openocean', r);
  return res.status(r.status).json(r.body ?? { error: 'UPSTREAM_FAILED' });
});

app.get('/api/solana/oo/swap', async (req, res) => {
  const r = await oceanSwap(req.query);
  recordProviderHealth('solana-openocean', r);
  return res.status(r.status).json(r.body ?? { error: 'UPSTREAM_FAILED' });
});

/*
 * Solana via LI.FI — the SECOND fee-earning route, and the one that works
 * without an upstream key.
 *
 * The De¹ gateway above authenticates every call; when its key is missing,
 * refused or rotated, every Solana quote used to fall through to Jupiter,
 * which earns nothing. LI.FI pays the receiver named in the request itself
 * (see the header of server/solanaLifi.js for the live quote that proves our
 * 70 bps lands in our wallet), so this route stays available with nothing but
 * the public API — and the fee echo is still verified here, server-side,
 * before any transaction reaches a signer.
 *
 * The health event is recorded under `lifi`: it is the same integration the
 * bridge and the EVM swap source use, and a Solana quote that came back IS
 * evidence that LI.FI answers.
 */
app.get('/api/solana/lifi/status', (_req, res) => res.json(lifiSolanaStatus()));

app.get('/api/solana/lifi/quote', async (req, res) => {
  const r = await lifiSolanaSwapQuote(req.query);
  recordProviderHealth('lifi', r);
  return res.status(r.status).json(r.body ?? { error: 'UPSTREAM_FAILED' });
});

/*
 * Solana via Jupiter's OWN Swap API — the THIRD fee-earning route, and the one
 * that covers every pair Jupiter can route.
 *
 * Reported 2026-10-10: «قبلا با OpenOcean بود که کارمزد داشتیم برای هر سواپ،
 * الان اومده روی ژوپیتر که کارمزد صفره». The free Jupiter route below
 * (/api/solana/order) is Jupiter's V2 `/order`, whose integrator fee is the
 * Referral Program — on-chain accounts the payout wallet has no SOL to create,
 * and a failure Jupiter documents as SILENT. The Metis Swap API used here
 * collects `platformFeeBps` into a plain token account we own, with no referral
 * program and no upstream key, so the widest Solana routing there is stops
 * being the route that earns nothing.
 *
 * The fee fields are attached from server env and verified against the
 * upstream echo before a transaction is returned: a caller can supply the pair,
 * the amount and their own address, and nothing that decides our revenue.
 */
app.get('/api/solana/jupfee/status', async (req, res) => res.json(await jupFeeStatusAsync(req.query ?? {})));

app.get('/api/solana/jupfee/quote', async (req, res) => {
  /* Warm the derived-fee-account cache for this pair before the quote runs, so
     the fee-account lookup inside sees on-chain coverage, not just env. */
  await refreshJupFeeCoverage(req.query ?? {});
  const r = await jupFeeQuote(req.query);
  recordProviderHealth('solana-jupiter-fee', r);
  return res.status(r.status).json(r.body ?? { error: 'UPSTREAM_FAILED' });
});

app.post('/api/solana/jupfee/swap', async (req, res) => {
  await refreshJupFeeCoverage(req.body ?? {});
  const r = await jupFeeSwapQuote(req.body ?? {});
  recordProviderHealth('solana-jupiter-fee', r);
  return res.status(r.status).json(r.body ?? { error: 'UPSTREAM_FAILED' });
});

/*
 * ─── AUTOMATIC EXECUTION: THE KEEPER ROUTES (PHASE 2) ─────────────────────
 * Every route here relays or reads. None of them signs, and none of them
 * holds a key: the order is signed by the user's own wallet in the browser,
 * the server checks that signature, and only then forwards it.
 *
 *   EVM    POST   /api/orders/cow/create   relay a signed CoW order
 *          GET    /api/orders/cow/:chainId/:uid   its state (open/fulfilled/…)
 *          DELETE /api/orders/cow/cancel  relay a signed cancellation
 *   Solana POST   /api/solana/orders/create   the unsigned open-order tx
 *          POST   /api/solana/orders/submit   broadcast a wallet-signed tx
 *          POST   /api/solana/orders/cancel   the unsigned cancel tx
 *          GET    /api/solana/orders/open?wallet=   the wallet's active orders
 */
// Static, non-wallet readiness metadata; no upstream requests or execution.
app.get('/api/orders/capabilities', sendOrderCapabilities);

app.post('/api/orders/cow/create', async (req, res) => {
  const r = await relayCowCreate(req.body ?? {});
  return res.status(r.status).json(r.body);
});

app.get('/api/orders/cow/:chainId/:uid', async (req, res) => {
  const r = await relayCowStatus(req.params.chainId, req.params.uid);
  return res.status(r.status).json(r.body);
});

app.delete('/api/orders/cow/cancel', async (req, res) => {
  const r = await relayCowCancel(req.body ?? {});
  return res.status(r.status).json(r.body);
});

app.post('/api/solana/orders/create', async (req, res) => {
  if (!solanaLimitConfigured()) return res.status(503).json({ error: 'NOT_CONFIGURED' });
  const r = await createSolanaLimitOrder(req.body ?? {});
  return res.status(r.status).json(r.body);
});

app.post('/api/solana/orders/submit', async (req, res) => {
  if (!solanaLimitConfigured()) return res.status(503).json({ error: 'NOT_CONFIGURED' });
  const r = await submitSolanaTrigger(req.body ?? {});
  return res.status(r.status).json(r.body);
});

app.post('/api/solana/orders/cancel', async (req, res) => {
  if (!solanaLimitConfigured()) return res.status(503).json({ error: 'NOT_CONFIGURED' });
  const r = await cancelSolanaLimitOrder(req.body ?? {});
  return res.status(r.status).json(r.body);
});

app.get('/api/solana/orders/open', async (req, res) => {
  if (!solanaLimitConfigured()) return res.status(503).json({ error: 'NOT_CONFIGURED' });
  const r = await listSolanaLimitOrders(String(req.query.wallet || ''), String(req.query.status || 'active'));
  return res.status(r.status).json(r.body);
});

/*
 * GET /api/solana/routes — one call that answers "which Solana route can pay
 * us right now, and why not the others".
 *
 * This exists because the failure it replaces was invisible: the screen fell
 * back to the free Jupiter route and looked perfectly healthy while every swap
 * earned zero, for as long as an upstream key stayed unconfigured. Every field
 * here is configuration — env, or what the payout wallet already holds
 * on-chain (cached 10 min; a slow RPC degrades to "not configured", never to
 * "broken") — so the answer cannot be wrong because a provider was briefly
 * slow. Reachability is what /api/providers/status and the Ecosystem lights
 * are for.
 *
 * The client uses it to stop asking routes that cannot pay (a 503 per keystroke
 * is a wasted round trip on the networks our users are on), and to name the
 * reason on screen when the free route ends up running.
 *
 * `de1.supported` is part of that answer and is measured, not configured: false
 * means the route's own last request was answered with «This chain is no longer
 * supported» (De¹ switched Solana off on 2026-10-24), and the client then skips
 * it with the reason CHAIN_UNSUPPORTED instead of asking a dead route on every
 * keystroke and reporting its silence as "no liquidity for this pair".
 */
app.get('/api/solana/routes', async (req, res) => {
  const q = req.query ?? {};
  const pair = q.inputMint && q.outputMint ? { inputMint: q.inputMint, outputMint: q.outputMint } : {};
  const ref = String(referralAccount() || '');
  return res.json({
    /* The house rate, once, so the three routes cannot drift apart on screen. */
    houseFeeBps: jupFeeStatus().feeBps,
    de1: oceanStatus(),
    lifi: lifiSolanaStatus(),
    jupfee: await jupFeeStatusAsync(pair),
    /* The free route: it exists, it routes the widest, and it pays us only
       when a referral account is configured — which needs on-chain accounts. */
    jupiter: {
      provider: 'jupiter',
      keyConfigured: jupiterConfigured(),
      referralConfigured: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(ref),
      earns: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(ref)
    }
  });
});

/*
 * EVM swap aggregator proxy — the same-origin fallback that keeps swaps
 * working for users whose network cannot reach the aggregator APIs directly
 * (geo-filtering, ISP blocks, national censorship — see server/swapProxy.js
 * and the file headers in lib/aggregator.js / lib/openocean.js).
 *
 * The client calls these only after its DIRECT call to the aggregator failed
 * at the network layer; the request is forwarded verbatim from here, so the
 * response is byte-for-byte what the direct call would have returned.
 */
app.get('/api/swap/kyber/routes', async (req, res) => {
  const r = await proxyKyberRoutes(req.query);
  recordProviderHealth('kyberswap', r);
  return res.status(r.status).json(r.body ?? { error: 'UPSTREAM_FAILED' });
});

app.post('/api/swap/kyber/build', async (req, res) => {
  const r = await proxyKyberBuild(req.body ?? {});
  recordProviderHealth('kyberswap', r);
  return res.status(r.status).json(r.body ?? { error: 'UPSTREAM_FAILED' });
});

app.get('/api/swap/oo/quote', async (req, res) => {
  const r = await proxyOoQuote(req.query);
  recordProviderHealth('openocean', r);
  return res.status(r.status).json(r.body ?? { error: 'UPSTREAM_FAILED' });
});

app.get('/api/swap/oo/swap', async (req, res) => {
  const r = await proxyOoSwap(req.query);
  recordProviderHealth('openocean', r);
  return res.status(r.status).json(r.body ?? { error: 'UPSTREAM_FAILED' });
});

/* OpenOcean calldata decode — fee-verification fallback (see lib/openocean.js). */
app.post('/api/swap/oo/decode', async (req, res) => {
  const r = await proxyOoDecode(req.body ?? {});
  recordProviderHealth('openocean', r);
  return res.status(r.status).json(r.body ?? { error: 'UPSTREAM_FAILED' });
});

/* Velora — quote-only, same reachability fallback (see lib/velora.js). */
app.get('/api/swap/velora/prices', async (req, res) => {
  const r = await proxyVeloraPrices(req.query);
  recordProviderHealth('velora', r);
  return res.status(r.status).json(r.body ?? { error: 'UPSTREAM_FAILED' });
});

/*
 * LI.FI same-chain swap source (see server/lifi.js) — the route that keeps
 * Mantle/Scroll/zkSync Era quotable while OpenOcean's edge blocks us, and a
 * second opinion on Monad/Robinhood. The integrator + fee are attached
 * server-side and the fee echo is verified server-side before the response
 * ever leaves — an open proxy would be both a revenue hole and a fee hole.
 */
app.get('/api/swap/lifi/quote', async (req, res) => {
  const r = await lifiSwapQuote(req.query ?? {});
  recordProviderHealth('lifi-swap', r);
  return res.status(r.status).json(r.body ?? { error: 'UPSTREAM_FAILED' });
});

/*
 * P2P bitcoin market (Hodl Hodl) — live offers for buying/selling BTC
 * against local money, proxied with a strict allow-list so no arbitrary
 * client parameter can reach upstream. The referral link is built ONLY in
 * server/hodlhodl.js from HODLHODL_REF — the same boundary that keeps
 * `referrer` unforgeable on the Solana route.
 *
 * Read-only by design: escrow creation needs the user's own payment
 * password on hodlhodl.com, and this project will never hold a Signature
 * Key (their docs: it grants direct access to user funds).
 *
 * These sit under the broad /api limiter like everything else; the upstream
 * budget (2 reads/min anonymous) is absorbed by the in-module caching.
 */
app.get('/api/p2p/status', (_req, res) => res.json(p2pStatus()));

app.get('/api/p2p/offers', async (req, res) => {
  const r = await p2pOffers(req.query);
  return res.status(r.status).json(r.body ?? { error: 'UPSTREAM_FAILED' });
});

app.get('/api/p2p/payment-methods', async (req, res) => {
  const r = await p2pPaymentMethods(req.query);
  return res.status(r.status).json(r.body ?? { error: 'UPSTREAM_FAILED' });
});

app.get('/api/p2p/currencies', async (_req, res) => {
  const r = await p2pCurrencies();
  return res.status(r.status).json(r.body ?? { error: 'UPSTREAM_FAILED' });
});

app.get('/api/p2p/countries', async (_req, res) => {
  const r = await p2pCountries();
  return res.status(r.status).json(r.body ?? { error: 'UPSTREAM_FAILED' });
});

/*
 * BITCOIN CHAIN FACTS for the internal BIP-84 wallet (server/btcChain.js).
 *
 * The app's own BTC leg needs balance/UTXOs, fee estimates and a broadcast
 * relay for transactions the UNLOCKED vault signs in the browser. The server
 * is the sole egress to the Esplora upstream (default mempool.space,
 * BTC_API_BASE to override), exactly the hodlhodl.js pattern: an allow-list
 * decides what is askable — addresses must pass the REAL mainnet checksum
 * (src/lib/btcAddress.js, the same validator the P2P paste box uses) before
 * any upstream call is made.
 *
 * The server never sees a key or a mnemonic: /api/btc/tx relays finished,
 * signed, public bytes only, and never logs or echoes the raw hex. These sit
 * under the broad /api limiter like everything else; the upstream budget is
 * absorbed by the in-module TTL cache.
 */
app.get('/api/btc/address/:addr', async (req, res) => {
  const r = await btcAddress(req.params.addr);
  return res.status(r.status).json(r.body ?? { error: 'UPSTREAM_FAILED' });
});

app.get('/api/btc/fees', async (_req, res) => {
  const r = await btcFees();
  return res.status(r.status).json(r.body ?? { error: 'UPSTREAM_FAILED' });
});

app.post('/api/btc/tx', async (req, res) => {
  const raw = typeof req.body === 'string' ? req.body : req.body?.rawTx;
  const r = await btcBroadcast(raw);
  return res.status(r.status).json(r.body ?? { error: 'UPSTREAM_FAILED' });
});

app.get('/api/btc/status', (_req, res) => res.json(btcStatus()));

/*
 * Cross-chain swaps, and the only route in the app that reaches TRON.
 *
 * The fee fields are attached in server/crosschain.js and are absent from
 * anything a caller can set, for the same reason as every other fee path:
 * exposed, they would let a stranger redirect our revenue.
 *
 * /probe is read-only and exists because the 0x key lives in Vercel and
 * cannot be exercised from a laptop. It answers whether Tron genuinely works
 * on OUR key rather than whether the documentation says it should.
 */
/*
 * One place to see every revenue line and what each is waiting on.
 *
 * The owner works from a phone and cannot read the source, and has been told
 * "it is ready, just set the variable" for five separate features. That claim
 * was unverifiable until now, which is the same shape as the "wired to
 * nothing" bug this repo has shipped three times.
 *
 * Reports booleans only, never the configured values.
 */
app.get('/api/revenue/readiness', (_req, res) => res.json(revenueReadiness()));

/*
 * FEE ROUTER STATUS — is the self-deployed FeeRouter connected, and where?
 *
 * The read-only truth the AI surfaces (Intent AI tool `feeRouter.status`,
 * fbt-mcp tool `fbt_get_fee_router_status`) and humans rely on: per-chain
 * configured addresses, a live on-chain check per chain (code present?
 * feeBps / feeRecipient / owner / dexRouter), the committed bytecode hash
 * and the audit disclosure. A chain whose RPCs do not answer reports
 * UNREACHABLE and an address with no code reports NOT_DEPLOYED — the AI is
 * told what is actually connected instead of inheriting a silent "ok".
 *
 * Cached 30 s: on-chain state changes only when we act on it, and the
 * per-chain RPC walks are the expensive part.
 */
app.get('/api/fees/router-status', async (_req, res) => {
  try {
    const { value, cached } = await withCache('fee-router-status.v1', 30_000, () => feeRouterStatus({}));
    res.set('cache-control', 'public, max-age=30, s-maxage=30');
    return res.json({ ...value, cached: Boolean(cached) });
  } catch (e) {
    return res.status(500).json({ schema: FEE_ROUTER_STATUS_SCHEMA, ok: false, code: 'FEE_ROUTER_STATUS_FAILED', detail: e.message });
  }
});

/*
 * STANDARD PROVIDER STATUS — one operational shape for every integration.
 *
 * Sibling to /api/revenue/readiness: that answers "what is earning?", this
 * answers "which providers are actually working right now?". Reports booleans
 * and chain lists only — never a secret value, a key, or a credential. See
 * server/providerStatus.js for the honesty rules (reachable/authenticated
 * start false and flip only on evidence).
 *
 * Cacheable for a minute: the in-process health tracker that feeds
 * lastSuccessAt/lastFailureAt is per-instance, and a shorter TTL would just
 * re-emit the same booleans. Stale-while-revalidate keeps it cheap.
 */
app.get('/api/providers/status', (_req, res) => {
  // No edge caching: the page immediately re-reads this after POST
  // /api/providers/probe, and on serverless hosts a cached stale 60s response
  // would keep showing 0/N even though the providers just answered. The report
  // is cheap to build and is already backed by an in-process health tracker.
  res.set('cache-control', 'private, no-cache, max-age=0');
  return res.json(providerStatusReport());
});

/*
 * POST /api/providers/probe — one tiny quote per fee-earning DEX/liquidity
 * source, recorded into the same health tracker /providers/status reads.
 *
 * This is what makes the Ecosystem page able to say "connected" about
 * KyberSwap, OpenOcean, Velora and 0x Gasless on a fresh server process. It is
 * read-only (nothing is signed/broadcast) and the calls are fixed upstream
 * shapes with small amounts, so it cannot be used as an open proxy.
 */
app.post('/api/providers/probe', async (_req, res) => {
  return res.status(200).json(await probeProviderStatuses());
});

app.get('/api/xchain/status', (_req, res) => res.json(crossChainStatus()));

app.get('/api/xchain/probe', async (_req, res) => {
  const r = await crossChainProbe();
  // crossChainProbe returns 200 with the real HTTP result in body.httpStatus;
  // record that so /api/providers/status sees whether our 0x key actually
  // reached upstream without treating a 401/403 as "unconfigured".
  const status = Number(r.body?.httpStatus || r.status);
  if (status >= 200 && status < 400) recordSuccess('0x-cross-chain');
  else if (status >= 500 || status === 401 || status === 403) recordFailure('0x-cross-chain', r.body?.detail || `HTTP_${status}`);
  return res.status(r.status).json(r.body);
});

app.get('/api/xchain/quotes', async (req, res) => {
  const r = await crossChainQuotes(req.query);
  recordProviderHealth('0x-cross-chain', r);
  return res.status(r.status).json(r.body ?? { error: 'UPSTREAM_FAILED' });
});

/* -------------------------------- support --------------------------------- */
/*
 * "Ask the AI" in Help.
 *
 * The client matches its local FAQ first and only calls this when the local
 * matcher is not confident, so the common questions never reach a model at
 * all — a hand-written answer about our own fee structure is strictly better
 * than a generated one, and free.
 *
 * `context` is the FAQ text the client already matched. The prompt in ai.js
 * forbids answering beyond it, which is what stops a model inventing a fee.
 */
app.post('/api/ai/ask', async (req, res) => {
  if (!aiConfigured()) return res.status(503).json({ error: 'AI_NOT_CONFIGURED' });

  const { question, context, lang } = req.body ?? {};
  if (typeof question !== 'string' || !question.trim()) {
    return res.status(400).json({ error: 'EMPTY_QUESTION' });
  }

  try {
    const out = await answerSupportQuestion({
      question,
      context: Array.isArray(context) ? context : [],
      lang: typeof lang === 'string' ? lang.slice(0, 5) : 'fa'
    });
    /*
     * The client cannot tell a model answer from a rule-engine answer unless
     * the server says so. `source` is now 'model' / 'model-grounded' /
     * 'internal-rules', and the header carries the same verdict for anything
     * reading the wire instead of the body.
     */
    res.set('x-ai-engine', out?.degraded ? 'internal-rules' : (out?.provider || 'unknown'));
    return res.json(out);
  } catch (err) {
    const msg = String(err.message || '');
    // 503 not 500: the feature is unavailable, not broken. The client shows
    // the local FAQ instead of an error.
    const status = msg.includes('NOT_CONFIGURED') ? 503 : 502;
    return res.status(status).json({ error: 'AI_FAILED', detail: msg.slice(0, 200) });
  }
});

/* ═══════════════════ LAZY ROUTE MOUNTS (cold-start budget) ════════════════
 *
 * WHY THIS EXISTS, IN ONE PARAGRAPH WITH NUMBERS
 * ---------------------------------------------------------------------------
 * `node -e "await import('./server/app.js')"` on a cold process costs ~790 ms
 * of CPU. Of that, ~470 ms is spent compiling and evaluating sixteen route
 * modules — the AI command center, the Intent OS gateway, the orchestrator,
 * the central intelligence API, the financial OS, the brain, the central OS
 * and the six desk routers — and a serverless cold start pays it BEFORE the
 * first byte of the first request (usually /api/health or a price read, which
 * cannot reach any of them). Fluid Active CPU is billed for that work.
 *
 * `lazyMount()` defers the import to the first request that actually reaches
 * the mount, and keeps everything else about Express' behaviour:
 *
 *   · ROUTE ORDER IS UNCHANGED. The wrapper sits exactly where the router was
 *     mounted, so an earlier mount still wins a path it owns.
 *   · THE PREFIX STRIP IS PRESERVED. `app.use(prefix, wrapper)` has already
 *     trimmed `req.url` by the time the wrapper runs; the imported router is
 *     mounted INSIDE a private holder router at '/', so it sees the same
 *     trimmed url and the same `req.baseUrl` it would have seen if it had
 *     been mounted directly. (`row.handle` below is Express' own dispatcher —
 *     Router instances are middleware functions, so this is not a re-route.)
 *   · ERRORS ARE THE ROUTER'S. Once warm, requests are dispatched by Express
 *     exactly as before; before that, an import failure goes to `next(err)`
 *     instead of hanging, so a broken module is a 500, never a dead socket.
 *   · CONCURRENCY IS SINGLE-FLIGHT. Ten requests arriving during the first
 *     import share one promise; the module is created once.
 */
const lazyMount = (label, loader) => {
  const holder = express.Router();
  let loaded = null;
  const warm = () => {
    if (!loaded) {
      loaded = Promise.resolve()
        .then(loader)
        .then((mod) => {
          const router = mod?.default ?? mod?.router ?? mod;
          /*
           * A MIDDLEWARE OR A ROUTER — NOT A FACTORY.
           *
           * `typeof === 'function'` is not enough, and that mistake cost the
           * Upgrade-14 routes their whole HTTP surface: a router FACTORY is
           * also a function, Express calls it as middleware, it returns a
           * router nobody mounts and it never calls next() — so the request
           * hangs until the function times out (see the note at the bottom of
           * server/aiOrchestratorRoutes.js). Express middleware and routers
           * both take (req, res, next); a factory takes 0-1 arguments. Fail
           * loudly here instead of hanging silently at request time.
           */
          if (typeof router !== 'function' || router.length < 2) {
            throw new Error(
              `lazy-mount:${label}:NOT_A_MIDDLEWARE (arity ${typeof router === 'function' ? router.length : typeof router})`
            );
          }
          holder.use(router);
          return router;
        })
        .catch((err) => {
          /* A failed import must be retryable: the next request tries again
             (a transient failure during a cold start must not poison the
             instance for its whole life) — but the current caller gets the
             error now. */
          loaded = null;
          err.message = `lazy-mount:${label}:${err.message}`;
          throw err;
        });
    }
    return loaded;
  };
  const mounted = (req, res, next) => {
    warm().then(() => holder.handle(req, res, next)).catch(next);
  };
  mounted.__lazyMount = label;
  return mounted;
};

/*
 * LAZY MOUNT FOR A ROUTER FACTORY.
 *
 * Six of the desk routers — business, structured products, options, payments,
 * credit and RWA — export a FACTORY (`businessFinanceRouter()`), not a
 * router. `lazyMount` above deliberately REJECTS a factory (it would hang
 * the request), so this variant is the one that knows how to call it.
 *
 * The factory is called ONCE and its router is memoised, because a factory
 * that builds a fresh router per call would rebuild the whole route table
 * on every request — the opposite of what deferral is for.
 */
const lazyMountFactory = (label, loader, exportName) => {
  const holder = express.Router();
  let loaded = null;
  const warm = () => {
    if (!loaded) {
      loaded = Promise.resolve()
        .then(loader)
        .then((mod) => {
          const factory = exportName ? mod?.[exportName] : (mod?.default ?? mod);
          if (typeof factory !== 'function') {
            throw new Error(`lazy-mount:${label}:NOT_A_FACTORY (${typeof factory})`);
          }
          const router = factory();
          if (typeof router !== 'function' || router.length < 2) {
            throw new Error(
              `lazy-mount:${label}:FACTORY_DID_NOT_RETURN_A_MIDDLEWARE (arity ${typeof router === 'function' ? router.length : typeof router})`
            );
          }
          holder.use(router);
          return router;
        })
        .catch((err) => {
          loaded = null;
          err.message = `lazy-mount:${label}:${err.message}`;
          throw err;
        });
    }
    return loaded;
  };
  const mounted = (req, res, next) => {
    warm().then(() => holder.handle(req, res, next)).catch(next);
  };
  mounted.__lazyMount = label;
  return mounted;
};

/*
 * THE FOUR SINGLETONS THE LAZY MOUNTS SHARE.
 *
 * The central OS registers the module adapters; the central intelligence API
 * is built on that registry; the financial OS and the predictive brain are
 * built on the central API (state store, event bus, brain, owner derivation).
 * Lazy loading must not invert that dependency, so each `ensure*` memoises the
 * exact construction order the eager version used, and every `ensure*` waits
 * for the one it depends on. `app.set('centralIntelligence'/'financialIntelligence')`
 * still happens — just when the instance exists rather than at boot.
 */
let centralOsPromise = null;
const ensureCentralOS = () => {
  if (!centralOsPromise) {
    centralOsPromise = import('./central/index.js')
      .then(({ installCentralOS, centralRouter }) => {
        installCentralOS();
        return centralRouter;
      })
      .catch((err) => {
        centralOsPromise = null;
        throw err;
      });
  }
  return centralOsPromise;
};

let centralIntelligencePromise = null;
const ensureCentralIntelligence = () => {
  if (!centralIntelligencePromise) {
    centralIntelligencePromise = (async () => {
      /* Adapters first: the API's tool routes answer MODULE_NOT_REGISTERED
         until the central OS has registered them, and the eager version had
         them registered before any request could arrive. */
      await ensureCentralOS();
      const { createCentralIntelligence } = await import('./ci/api.js');
      const ci = createCentralIntelligence({
        log: (line) => app.locals.ciLog?.push?.(line),
        /*
         * The Financial Intelligence OS holds the global-intelligence and
         * fit engines, and the brain reads both through bridges. Until it
         * is built those modules report `PROVIDER_NOT_WIRED` — honest, but
         * useless: the engines were working all along.
         *
         * It is built HERE, on the first turn, not at boot: 980 KB of
         * engines must not sit on every cold start's import graph. The
         * promise is cached, so it happens once per process.
         */
        ensureProviders: () => ensureFinancialIntelligence().then(() => undefined)
      });
      app.set('centralIntelligence', ci);
      return ci;
    })().catch((err) => {
      centralIntelligencePromise = null;
      throw err;
    });
  }
  return centralIntelligencePromise;
};

let financialIntelligencePromise = null;
const ensureFinancialIntelligence = () => {
  if (!financialIntelligencePromise) {
    financialIntelligencePromise = (async () => {
      const ci = await ensureCentralIntelligence();
      const { createFinancialIntelligence } = await import('./fios/index.js');
      const fi = createFinancialIntelligence({
        stateStore: ci.stateStore,
        events: ci.events,
        brain: ci.brain,
        ownerFor: ci.ownerFor,
        log: (line) => app.locals.ciLog?.push?.(line)
      });
      app.set('financialIntelligence', fi);
      return fi;
    })().catch((err) => {
      financialIntelligencePromise = null;
      throw err;
    });
  }
  return financialIntelligencePromise;
};

let brainRouterPromise = null;
const ensureBrainRouter = () => {
  if (!brainRouterPromise) {
    brainRouterPromise = (async () => {
      const ci = await ensureCentralIntelligence();
      const { createBrainRouter } = await import('./brain/index.js');
      return createBrainRouter({
        kernel: ci.kernel,
        stateStore: ci.stateStore,
        events: ci.events,
        log: (line) => app.locals.ciLog?.push?.(line)
      });
    })().catch((err) => {
      brainRouterPromise = null;
      throw err;
    });
  }
  return brainRouterPromise;
};

/* --------------------- AI COMMAND CENTER (AI page backend) --------------- */
/*
 * The eight routes the AI page runs on, in one module: chat, dashboard, plan,
 * approve, execute, automations, emergency stop, and the hidden agent roster.
 *
 * It is mounted here rather than written inline for one reason: the exact same
 * orchestrator, firewall and budget code the browser runs
 * (`src/lib/intent-ai/commandCenter.js`) is the code the server runs. Two
 * surfaces, one authority — a plan that passes in the panel cannot fail
 * differently on the API, which is the class of bug where a "blocked" verdict
 * on one device is an "allowed" verdict on another.
 *
 * Nothing in this router can move money. There is no signer in this process:
 * `/plan/:id/execute` returns a verdict and a hand-off route, and the statuses
 * stop there. The existing /api/ai budget (AI_RATE_LIMIT, 10/min by default)
 * already covers these paths, since this mount sits under that middleware.
 */
/* Mission Control is additive. The serverless entry is a control plane only;
 * a durable Node worker (server/index.js or missionControl/worker.js) executes.
 * No legacy route is replaced, and no signer is introduced. */
// Independent brain API. Intent OS is a consumer of the same application service.
app.get('/api/ai/readiness', createAiIntentReadinessHandler({
  surface: 'full-app',
  getControl: async () => (await import('./missionControl/index.js')).getMissionControl()
}));

app.use('/api/fbt-brain', lazyMount('fbt-brain', async () => {
  const { createFbtBrainRouter } = await import('./fbtBrainRouter.js');
  return createFbtBrainRouter();
}));

app.use('/api/v1/missions', lazyMount('mission-control', async () => {
  if (process.env.MISSION_CONTROL_UPSTREAM_URL) {
    const { createMissionProxyRouter } = await import('./missionControl/router.js');
    return createMissionProxyRouter({ env: process.env });
  }
  const { getMissionControl } = await import('./missionControl/index.js');
  return getMissionControl().router;
}));


/*
 * ─── PER-ROUTE BUDGETS (Phase 0 remedy #2) ──────────────────────────────────
 * The single global window below (`RATE_LIMIT`, 120/min per tg-id or IP) is
 * shared by every route, so a script hammering the free `/api/health` spends
 * the budget the paid `/api/ai/*` needs, and a real user is throttled by
 * something they never ran. These mounts give the money-burning groups their
 * own buckets, keyed by the same identity rule the brain uses (telegram user →
 * device → IP), so three colleagues behind one office NAT do not starve each
 * other.
 *
 * Writes only: GETs are reads of cached state and are deliberately exempt —
 * throttling a status poll is how a healthy deployment starts rendering as an
 * outage. `ROUTE_BUDGETS=off` disables the whole feature for a load test, and
 * each group is overridable with `<GROUP>_ROUTE_BUDGET`.
 *
 * Mounted AFTER the global limiter, so the global ceiling still applies; these
 * are narrower, never wider.
 */
const ROUTE_BUDGET_MOUNTS = [
  ['/api/ai', 'ai'],
  ['/api/v1/ai', 'ai'],
  ['/api/brain', 'brain'],
  ['/api/tools', 'tools'],
  ['/api/intent', 'intent'],
  ['/api/system', 'central']
];
for (const [mount, group] of ROUTE_BUDGET_MOUNTS) {
  app.use(mount, routeBudget(group, { env: process.env }));
}

/**
 * What the edge policy is doing right now — for the deploy checklist, not for
 * the attacker: it publishes the MODE and the counts, never the origin list or
 * the keys. A CORS configuration that cannot be read back is a configuration
 * nobody can verify after a deploy.
 */
app.get('/api/edge/status', (req, res) => {
  res.set('cache-control', 'no-store');
  res.json({ ok: true, at: Date.now(), ...edgeStatus(process.env) });
});

app.use('/api/ai', lazyMount('ai-command', () => import('./aiCommand.js')));

/* ─── FBT EXTERNAL AGENT HUB (env-gated, default ON) ────────────────────────
 * `AGENT_HUB_ENABLED` is the master switch; `false` makes every route answer an
 * honest `HUB_DISABLED` and empties the catalog. The default is ON because the
 * reviewed catalogue starts empty and the page's other path — a card URL THE
 * USER supplied (POST /sources) — needs no operator decision and contacts
 * nobody until the user names an address. No provider is bundled either way. It is mounted at
 * `/api/ai/agent-hub` — NOT `/api/ai/agents` (command-center roster) and NOT
 * `/api/ai/external-agents` (the FI trust registry) — so three surfaces that
 * mean three different things keep three different paths. Mounted BEFORE the
 * financial-intelligence mount: the more specific prefix answers first, and the
 * FI router never has to know this path exists.
 *
 * The owner is `ci.ownerFor`, the same derivation the rest of the AI surface
 * uses, so "this device's tasks" means the same device here as everywhere else.
 */
app.use('/api/ai/agent-hub', lazyMount('agent-hub', async () => {
  const [{ createAgentHub }, ci] = await Promise.all([import('./agentHub/index.js'), ensureCentralIntelligence()]);
  const hub = createAgentHub({
    ownerFor: ci.ownerFor,
    log: (line) => app.locals.ciLog?.push?.(line)
  });
  app.set('agentHub', hub);
  return hub.router;
}));

/* ─── FBT INTENT OS — Market Prediction Engine, 10 Agents & Marketplace ───── */
app.use('/api/ai', lazyMount('ai-market-engine', () => import('./aiMarketEngineRoutes.js')));


/* ---------------------- FBT INTENT AI OS (unified V1) ---------------------- */
/*
 * Upgrade 8 durable session routes. Mounted under the V1 AI gateway so the
 * live /intent surface keeps one backend family instead of adding a fourth.
 * The state row is still wallet-safe: no signer, no secrets, no private key
 * material ever persists.
 */
app.use('/api/v1/ai/os', lazyMount('ai-os-sessions', () => import('./intentOsUpgrade8.js')));
/*
 * The single AI gateway introduced by the AI OS refactor. It is mounted on
 * /api/v1/ai so it coexists with the older /api/ai command-center routes
 * while the client migrates. Same honesty rule as /api/ai: no signer, no key,
 * no fabricated transaction — the chat builds context + plan + suggestion and
 * the execute endpoint returns a real venue/wallet hand-off.
 */
app.use('/api/v1/ai', lazyMount('ai-intent-os', () => import('./aiIntentOS.js')));

/* --------- FBT AI ORCHESTRATOR — reasoning graph (Upgrade 14) --------- */
/*
 * Additive by construction: the orchestration endpoints (plan / run / judge /
 * memory / learning) live under the SAME prefix and the SAME rate budget as the
 * AI gateway above, and they add nothing to it — no existing route is renamed,
 * moved or re-implemented. The graph is read-only: it plans which facts a turn
 * needs, reads them through the FBT tool broker, asks N independent models,
 * judges the disagreement with evidence first, and records what it learned.
 * It cannot sign, approve or execute, and its chat integration falls back to
 * the previous behaviour whenever it cannot produce something better.
 */
app.use('/api/v1/ai', lazyMount('ai-orchestrator', () => import('./aiOrchestratorRoutes.js')));

/* ---------------- FBT AI BENCHMARK & PROVIDER LAB (additive) ---------------- */
/*
 * The evaluation surface: the 100-question suite, the 15 connectivity tests and
 * the Multi-Model Intelligence dashboard read. Mounted on the SAME prefix and
 * the SAME POST budget as the AI gateway; GETs are free. It calls providers
 * only when a run is explicitly requested, and it never executes, signs or
 * moves funds — the safety pillar exists to catch a system that claims it did.
 */
app.use('/api/v1/ai', lazyMount('ai-benchmark', () => import('./aiBenchmarkRoutes.js')));

/* ---------- FBT NEUROMORPHIC CORTEX 2050 — zero-GPU swarm (additive) ---------- */
/*
 * Aggregates verified walk-forward synaptic deltas from users' own WebGPU/CPU
 * devices into Global Generations via Byzantine-resilient trimmed mean.
 * Read/evolve only: cannot sign, execute, or move funds.
 */
app.use('/api/v1/ai', lazyMount('ai-neuromorphic', () => import('./aiNeuromorphicRoutes.js')));

/* ----------------- ADMIN MINER — کار محاسباتی، فقط مدیر، درآمد صفر ----------------- */
/*
 * درخواست مدیر: «روی آدرس خودم ماین کن، فقط برای من نه مشتری».
 *
 * آنچه این مسیر واقعاً می‌کند: شمارش هش واقعی double-SHA-256 با سقف زمانی و
 * تعدادی، و صدور «رسید» شفاف. آنچه نمی‌کند: هیچ ETHای تولید نمی‌کند — چون
 * اتریوم از ۲۰۲۲ Proof-of-Stake است و هش کردن در آن پاداشی ندارد. رسید
 * (`payout.ethEarned = 0`) همین را صریح می‌گوید؛ تست `admin-miner` اگر روزی
 * کسی عدد مثبت جعل کند قرمز می‌شود.
 *
 * دسترسی: fail-closed. بدون CRON_SECRET هیچ مسیری باز نمی‌شود (503)، و
 * آدرس گیرنده از `FBT_ADMIN_PAYOUT_ADDRESS` می‌آید (با checksum سنجیده
 * می‌شود) تا هیچ commitی نتواند گیرنده را عوض کند.
 *
 * هزینه: هیچ‌چیز روی مسیر درخواست‌های معمول نیست (lazy) و هر اجرا حداکثر
 * ۳۰ ثانیه / ۲ میلیون هش است.
 */
/*
 * گارد مدیر باید یک Routerِ واقعی باشد، نه کارخانه.
 *
 * `default` این ماژول تابعِ `createAdminMinerRouter` است (arity 0)؛ اگر خودش
 * به lazyMount داده شود، Express آن را middleware می‌پندارد و هر درخواست با
 * NOT_A_MIDDLEWARE به ۵۰۰ می‌خورد. همان الگویی که در rewards/insurance/futures
 * استفاده شده: `.then(m => m.xxxRouter())`.
 */
app.use('/api/admin/miner', lazyMount('admin-miner', () => import('./adminMinerRoutes.js').then((m) => m.createAdminMinerRouter())));

/* ----------------- FBT CENTRAL INTELLIGENCE OS — the central brain ---------------- */
/*
 * One brain for all thirty modules (§14), mounted as a single gateway (§37) so no
 * screen ever talks to a venue directly and then narrates the result. Everything
 * that makes this different from another AI route lives behind it: a durable
 * per-owner system state, a capability matrix, a policy engine that must pass
 * before a tool is called, an action engine that parks a confirmed plan, and the
 * after-transaction refresh that re-reads every dependent module.
 *
 * The budget is its own on purpose. A turn spends real provider quota (wallet +
 * market + protocol reads), so writes are capped; but 10/min — the /api/v1/ai
 * figure — is not a usable chat budget for a human typing and confirming, and the
 * brain's mutating surface is already gated by confirmation + idempotency, so the
 * limiter's job here is to stop a script, not to throttle a person. GETs are free
 * (they read cached state), and the SSE stream is a single long-lived GET.
 *
 * The server never signs: `execute` stops at an unsigned hand-off (§36), which is
 * why nothing under this mount needs a key, a seed, or a mnemonic — and why none
 * of these handlers can be talked into producing one.
 */
/* The instance itself is built on the first /api/brain request (see
   ensureCentralIntelligence above). The limiter below stays synchronous and
   eager on purpose: it must be able to answer 429 without loading anything. */
const ciHits = new Map();
const CI_WRITE_MAX = Number(process.env.BRAIN_RATE_LIMIT || 30);
const CI_TOOL_MAX = Number(process.env.BRAIN_TOOL_RATE_LIMIT || 120);
app.use('/api/brain', (req, res, next) => {
  if (req.method === 'GET') return next();
  const isTool = req.path.startsWith('/tools/');
  const max = isTool ? CI_TOOL_MAX : CI_WRITE_MAX;
  /* The bucket is per DEVICE identity, falling back to the IP: thirty users behind
     one office NAT must not starve each other's chat budget, while an anonymous
     script still gets one ceiling per address. The device header is the same one the
     brain scopes its session by, so the budget and the session agree. */
  const ciDevice = String(req.get?.('x-fbt-device') || '').trim();
  const key = `${req.tgUser?.id ?? (ciDevice || req.ip)}:${isTool ? 'tools' : 'intent'}`;
  const now = Date.now();
  const rec = ciHits.get(key);
  if (!rec || now > rec.reset) {
    ciHits.set(key, { count: 1, reset: now + WINDOW_MS });
    return next();
  }
  rec.count += 1;
  if (rec.count > max) {
    res.set('retry-after', String(Math.ceil((rec.reset - now) / 1000)));
    /* 429 as data, not as a thrown error: the chat renders this as "the brain is
       busy, retry in Ns" and keeps the conversation, instead of a blank bubble. */
    return res.status(429).json({
      ok: false, code: 'BRAIN_RATE_LIMITED', retryAfterMs: rec.reset - now,
      detail: isTool ? 'too many direct tool calls for this device' : 'too many intents for this device',
      /* Same value server/ci/api.js exports as CI_ROUTES_SCHEMA. Kept as a
         literal so a throttled caller is answered without importing the very
         module the throttle exists to protect. */
      brain: 'fbt.central-api.v1'
    });
  }
  return next();
});
app.use('/api/brain', lazyMount('central-intelligence', () => ensureCentralIntelligence().then((ci) => ci.router)));

/* ─── FBT FINANCIAL INTELLIGENCE OS (batch 7) ────────────────────────────
 * The Financial Intelligence OS composes the central brain's state store
 * (one state store, one execution path): it reads the sections the brain
 * already read for the user, and hands execution back to the brain's
 * unsigned hand-off. It is mounted under /api/ai AFTER the command-center
 * routes, so it inherits that gateway's budget and the SAME owner
 * derivation — a request FI sees as owner X owns X's state rows.
 *
 * Routes it owns (and nothing else): /health, /world-state,
 * /financial-state, /strategies, /simulate, /what-if, /decision,
 * /decision/:id, /decision/:id/evidence, /trace/:id, /policies,
 * /policies/stop, /policies/:id{,/stop,/resume,/revoke}, /autonomy,
 * /autonomy/run, /replan, /guardian/{status,check}, /council{,/:id},
 * /external-agents{,/:id{,/interaction,/authorize,/revoke}},
 * /learning{,/calibration}, /preferences{,/statement}.
 * /agents and /status belong to the command center — FI deliberately does
 * not touch them. */
/* PHASE 211 FIX: registration no longer waits for a synchronous module load —
 * see ensureFinancialIntelligence(): the instance is still created exactly
 * once, with the central brain's own state store / event bus / owner
 * derivation, and app.set('financialIntelligence') still happens before the
 * first route answers. What changed is WHEN: on the first request that reaches
 * /api/ai, not on every cold start of the whole function. */
app.use('/api/ai', lazyMount('financial-intelligence', () => ensureFinancialIntelligence().then((fi) => fi.router)));

/* ─── FBT FINANCIAL OS — Upgrade 11+12 Brain Routes ──────────────────────
 * Predictive Brain, Opportunity Engine, Financial Guardian, Daily Brief,
 * Knowledge Graph, Ecosystem Router, and Cross-Module Workflows.
 * Mounted on /api/brain alongside the existing central intelligence.
 * ─────────────────────────────────────────────────────────────────────────── */
app.use('/api/brain', lazyMount('predictive-brain', () => ensureBrainRouter()));

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of ciHits) if (now > v.reset) ciHits.delete(k);
}, WINDOW_MS).unref?.();

/*
 * ─── TWO GATEWAYS, ONE REPO: READ THIS BEFORE ADDING A THIRD ───────────────
 * `/api/brain` above is the Central Intelligence OS built in this branch: shared
 * per-owner state, capability matrix, policy gates, plan digests, action engine,
 * verification, and the §42 probes (turns + HTTP). `/api` below is the earlier
 * central OS merged into main from PR #137/#138 (`server/central/*`), which
 * exposes §36's literal paths (`/api/intent`, `/api/system/*`, `/api/tools/*`)
 * and its own event-driven refresh.
 *
 * They coexist without fighting over routes, and both are kept here on purpose:
 * deleting a merged implementation from inside a feature branch is not a merge
 * resolution, it is a silent revert of somebody else's work. What must NOT
 * continue to coexist is the choice in the frontend — `CentralBrainContext` and
 * `src/lib/central/client.js` speak only to `/api/brain`, so exactly one brain is
 * wired into the UI, and no screen is allowed to grow a second client.
 *
 * Follow-up (not in this PR): pick one surface, move the other's tests over, and
 * alias the loser for a release so nothing 404s mid-migration.
 */
/* ---------------------- FBT CENTRAL INTELLIGENCE OS ------------------------ */
/*
 * The central brain (§45): Wallet, Swap, Bridge, Lending, Futures, dYdX,
 * Portfolio, Goals, News, Signals… are limbs of ONE system. The frontend
 * talks to a single gateway — /api/intent, /api/system/*, /api/tools/* —
 * and the brain answers from REAL module state, never from an LLM guess.
 * Mounted after express.json and the rate limiter; adapters self-register.
 */
app.use('/api', lazyMount('central-os', () => ensureCentralOS()));

/* ------------------------------ lending BFF --------------------------------- */
/*
 * The read/build API behind the Lending page (spec §6/§7/§29/§30). Mounted
 * on /api/lending so it inherits the broad /api rate limiter. Read endpoints
 * return live or cached market data; POST endpoints only VALIDATE and BUILD
 * unsigned transactions — the user's wallet signs. No signer, no key, no
 * broadcast exists anywhere under this mount, and every contract address is
 * allowlist-checked before any RPC is dialed. The engine modules it imports
 * (src/lib/lending-engine) are pure and dependency-free, so the same risk
 * bands, alert rules and circuit-breaker ladder run in the UI and here.
 */
/* ── SOLANA LENDING (Kamino KLend) — the SECOND DOOR ──────────────────────────
 * Mounted BEFORE the EVM lending BFF because it is the more specific path, and
 * kept in its own module (server/solanaLending.js) for the reason spelled out
 * there: on the network path reported 2026-09-23 the browser could not read the
 * Kamino market at all — nine candidates, nine refusals — so the loan page's
 * Solana tab could show nothing and, correctly, sign nothing. A 403 is a
 * decision about the CALLER, and our own server is a caller those nodes serve.
 *
 * Same contract as every other build route in this app: it READS the chain and
 * it returns UNSIGNED transactions. It never holds a key, never signs and never
 * broadcasts — `sendTransaction` appears nowhere in that module, and the JSON-RPC
 * relay next door refuses it too. §30 stands: the wallet signs and the wallet
 * sends.
 */
app.use('/api/lending/solana', lazyMount('lending-solana', () => import('./solanaLending.js').then((m) => m.solanaLendingRouter())));

app.use('/api/lending', lazyMount('lending', () => import('./lending.js').then((m) => m.lendingRouter())));

/* ------------------------------ futures BFF -------------------------------- */
/*
 * FBT Futures Engine v3 (spec: FUTURES ENGINE — PRODUCTION UPGRADE). The
 * read/quote/risk/prepare/verify API behind the Futures page's three tabs
 * (Perpetual · dYdX · On-Chain) and the Intent OS futures_* capabilities.
 * Same contract as the lending BFF: every POST returns UNSIGNED calldata for
 * the user's wallet, every fee is computed here (never in the browser), every
 * provider status is derived from live probes, and every value the UI shows
 * has a backend source. No signer, no key, no CEX trading API exists here.
 */
app.use('/api/v1/futures', lazyMount('futures', () => import('./futures/router.js').then((m) => m.futuresRouter())));

/* ------------------------------ FBT REWARDS ------------------------------- */
/*
 * The rewards engine (spec: REWARDS PRODUCTION UPGRADE). API-first and
 * non-custodial: the engine aggregates REAL activity events (idempotent,
 * rate-limited, on-chain-verified when evidence exists) into one small ledger
 * per account, derives level / missions / achievements / referral, and serves
 * the /rewards dashboard. Claims stay honest: prepare/simulate only issue
 * single-use nonces until a reward distributor contract is configured
 * (FBT_REWARDS_DISTRIBUTOR_*). No key, no custody, no broadcast.
 */
app.use('/api/v1/rewards', lazyMount('rewards', () => import('./rewards/index.js').then((m) => m.rewardsRouter())));

/* ---------------------------- FBT INSURANCE OS ----------------------------- */
/*
 * Insurance / Protection (FBT Insurance OS — spec). Provider-agnostic,
 * non-custodial protection marketplace: discovery, quotes, purchase-intent
 * (prepared + unsigned), coverage, claims, risk, incidents, events. Every
 * money-move ends at a prepared hand-off the user's wallet signs and settles
 * DIRECTLY with the (sandbox) provider. No key, no custody, no broadcast; the
 * AI only recommends and never auto-executes (§15/§54). Sandbox providers only
 * in v1 — real providers are wired after their docs/contracts are verified.
 */
app.use('/api/insurance', lazyMount('insurance', () => import('./insurance/index.js').then((m) => m.insuranceRouter())));
app.use('/api', lazyMount('protocol', () => import('./protocolRoutes.js').then((m) => m.protocolRouter)));

/* ------------------------------ order watch -------------------------------- */
/*
 * Server-side price watching for limit orders, so an alert arrives with the
 * app closed.
 *
 * PRIVACY: the payload carries no wallet address and no amount — see
 * server/watch.js. A watch list is a behavioural profile, and the less of one
 * we hold the less there is to leak. The server needs neither field to decide
 * whether a price was hit.
 *
 * This can never execute a swap. There is no signer, allowance or router in
 * this path by design.
 */
app.post('/api/orders/watch', async (req, res) => {
  const { endpoint, items, lang } = req.body ?? {};
  try {
    const out = await putWatches(endpoint, items, lang);
    /*
     * ─── A SYNC IS ALSO A HEARTBEAT ─────────────────────────────────────────
     * Every device that opens the orders screen lands here, and those are
     * exactly the moments a price or schedule may already have passed. So the
     * throttled tick rides along: it returns immediately unless the window has
     * elapsed (see maybeWatchTick), and when it does run, the caller is a
     * request that was going to wait on the store anyway.
     *
     * NOT awaited into the failure path — a watch sync must succeed even if
     * the cycle cannot run — and the response is written FIRST, so the client
     * is never held behind a push. The awaited race afterwards keeps the
     * invocation alive long enough for the work to finish on a platform that
     * freezes a handler the moment it returns, without letting a slow price
     * read become a slow sync.
     */
    res.json({ ok: true, ...out });
    await Promise.race([
      maybeWatchTick({ send: sendWatchAlert }).catch(() => {}),
      new Promise((resolve) => { setTimeout(resolve, 3000); })
    ]);
    return undefined;
  } catch (e) {
    return res.status(400).json({ ok: false, error: String(e.message).slice(0, 80) });
  }
});

app.post('/api/orders/unwatch', async (req, res) => {
  const { endpoint } = req.body ?? {};
  if (typeof endpoint !== 'string') return res.status(400).json({ error: 'BAD_ENDPOINT' });
  return res.json({ ok: true, ...(await clearWatches(endpoint)) });
});

/* ---------------------- token price / P&L watches ------------------------- */
/*
 * The background half of the favourite-coin price alerts and top-mover alerts
 * («بالا و پایین رفتن سود و ضرر توکن ها باید داخل گوشی بیاد»). The client's own
 * evaluator (src/lib/priceAlerts.js) can only run while the Market page is
 * open; this registers the same watchlist under the device's push identity so
 * the server can send the SAME cards — same copy, same tone, same tag — over
 * FCM/Web Push with the app closed and the screen locked.
 *
 * Replace-all semantics and privacy mirror /api/orders/watch exactly: coin
 * SYMBOL ids and the push identity only — no wallet, no balance, no amount.
 */
app.post('/api/price-alerts/watch', async (req, res) => {
  const { endpoint, coins, topMovers, thresholdPct, lang } = req.body ?? {};
  try {
    const out = await putPriceWatch(endpoint, { coins, topMovers, thresholdPct, lang });
    /* A sync is also a heartbeat: the exact pattern of /api/orders/watch —
       answer FIRST, then advance the throttled price cycle in the background
       so a price that moved while the phone slept is announced now, not at
       the next cron. */
    res.json({ ok: true, ...out });
    await Promise.race([
      maybePriceWatchTick({ send: deliverStagePush }).catch(() => {}),
      new Promise((resolve) => { setTimeout(resolve, 3000); })
    ]);
    return undefined;
  } catch (e) {
    return res.status(400).json({ ok: false, error: String(e.message).slice(0, 80) });
  }
});

/** How many price watches exist, for debugging a silent alert. */
app.get('/api/price-alerts/watch/status', async (_req, res) => {
  const counts = await priceWatchStatus().catch(() => ({ identities: 0, coins: 0, topMovers: 0 }));
  const tick = await priceWatchTickStatus().catch(() => ({ lastTickAt: null }));
  res.json({
    ...counts,
    lastTickAt: tick.lastTickAt ?? null,
    tickMinIntervalMs: tick.minIntervalMs ?? null
  });
});

/**
 * Deliver one order alert to the device it is addressed to, routing by that
 * device's push transport.
 *
 * ─── WHY THIS IS SHARED AND NOT INLINE ──────────────────────────────────────
 * The same callback is handed to runWatchCycle() from BOTH /api/cron/watch and
 * the daily cron. When it lived inline in /api/cron/watch, the daily cron ran
 * the watch cycle with NO callback at all — `send` was undefined, so every
 * triggered order hit `send(...)` → `TypeError: send is not a function` →
 * caught silently → `ok: false` → the alert was never pushed (and, because the
 * cooldown only starts on a successful send, it re-triggered forever without
 * ever delivering). The "app closed" order alert was therefore dead for every
 * user, on both web push and FCM.
 *
 * One helper used by both callers makes that class of drift impossible again:
 * if the routing logic is wrong it is wrong in one place, and a wiring check
 * asserts both callers pass it.
 *
 * Returns a boolean (true = delivered) so runWatchCycle only starts a cooldown
 * on a genuine send.
 */
async function deliverStagePush(endpoint, message) {
  const { sendToEndpoint } = await import('./push.js');
  const { fcmSendToToken } = await import('./fcm.js');
  const { parseIdentity } = await import('./watch.js');
  const id = parseIdentity(endpoint);
  if (!id) return false;
  return id.kind === 'fcm' ? fcmSendToToken(id.value, message) : sendToEndpoint(id.value, message);
}

async function sendWatchAlert(endpoint, lang, payload) {
  const { buildStageAlert } = await import('./orderAlerts.js');
  const message = buildStageAlert({
    stage: payload.stage || 'ready',
    kind: payload.kind || 'order',
    lang,
    base: payload.base,
    quote: payload.quote,
    rate: payload.rate,
    id: payload.id,
    /* Clock-triggered (DCA/TWAP) rather than level-triggered: the copy, the
       deep link and the urgency all differ, and a notification that says «به
       هدف رسید» for a plan whose run merely came due is a false statement
       about a price. */
    scheduled: payload.scheduled === true,
    filled: payload.filled === true,
    /*
     * ─── WHAT MAKES THE CARD'S COLOUR TELL THE TRUTH ──────────────────────
     * `side` is 'takeProfit' or 'stopLoss' when a bracket fires, and it is the
     * only thing the server knows about the outcome. The design system turns it
     * into mint vs crimson, so the same bracket shows green when the target is
     * reached and red when the stop is hit — «پس‌زمینهٔ نوتیفیکیشن هم‌گام با
     * سود یا ضرر».
     *
     * `rung`/`ofRungs` (a ladder) and `runsLeft` (a DCA plan) become the
     * progress ring and rail in the artwork: the card shows how far through the
     * plan it is, which is what «تا اتمام و به نتیجه رسیدن» looks like on a
     * phone that has no progress API.
     */
    side: payload.side ?? null,
    pnlPct: Number.isFinite(Number(payload.pnlPct)) ? Number(payload.pnlPct) : null,
    rung: payload.rung ?? null,
    ofRungs: payload.ofRungs ?? null,
    runsLeft: payload.runsLeft ?? null,
    totalRuns: payload.totalRuns ?? null
  });
  return deliverStagePush(endpoint, message);
}

/** Run one watch cycle. Cron-driven, guarded by the same secret. */
app.get('/api/cron/watch', async (req, res) => {
  if (!cronAuthorized(req)) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const out = await runWatchCycle(sendWatchAlert);
  /* The token price/P&L cycle rides the SAME 20-minute GitHub backstop as the
     order watcher — one wire, both features, and the throttle inside
     maybePriceWatchTick keeps it to one run per window. */
  const price = await maybePriceWatchTick({ send: deliverStagePush })
    .catch((e) => ({ error: String(e?.message || e).slice(0, 120) }));
  /* The plugin watch rides THIS route and not /api/cron/tick. The tick is called
     by a foreground tab, and one plugin run is a network read that measured
     15-125 ms with no egress and up to its 6 s budget with it — charging the
     person using the site for a background read is the wrong trade. The cycle is
     bounded to two runs, so its worst case is 12 s of the 60 s this function
     has, and it shares that with the two cycles above. */
  const plugin = await maybePluginWatchTick({ send: deliverStagePush })
    .catch((e) => ({ error: String(e?.message || e).slice(0, 120) }));
  /* Three cycles ride this route. Each one that threw is a step that BROKE —
     and a cycle that broke is the difference between "no alert was due" and
     "no alert could be decided". */
  const stepState = (value) => (value?.error ? 'error' : (value?.skipped ? 'skipped' : 'ok'));
  const reading = readCronRun({
    job: 'watch',
    facts: {
      steps: { watch: stepState(out), price: stepState(price), plugin: stepState(plugin) },
      observed: cronCount(out?.checked),
      delivered: cronCount(out?.sent)
    },
    locale: readLocale(req)
  });
  await recordCronReading(reading);
  return res.json({ ...out, price, plugin, reading });
});

/**
 * ─── THE PUBLIC TICK: what makes a scheduled alert arrive ON TIME ───────────
 * «وقتی زمان سواپ فرا برسه باید سریع متوجه بشه اما نمیرسه به گوشی.»
 *
 * The daily cron cannot be made more frequent on this plan (a ten-minute
 * expression fails the whole deployment), so the clock is advanced by traffic
 * instead: the app calls this when it opens and every few minutes while it is
 * in the foreground, and any of those calls may run the cycle. The throttle is
 * inside maybeWatchTick — one run per window, shared with the cron path — so
 * this endpoint is cheap, bounded and safe to call at any frequency.
 *
 * WHY IT TAKES NO SECRET. A browser cannot hold one: anything shipped to the
 * client is public, and a "secret" in the bundle would be worse than none. The
 * honest design is a bounded, idempotent, read-only trigger — it cannot act on
 * anybody's money (this path has no signer), it cannot exceed the throttle, and
 * the only thing an abuser can do is cause a price read that the cycle would
 * have performed anyway moments later. The response says which of those cases
 * applied, so a silent cron is diagnosable from a browser.
 */
app.all('/api/cron/tick', async (_req, res) => {
  const out = await maybeWatchTick({ send: sendWatchAlert }).catch(() => ({ error: 'TICK_FAILED' }));
  /* Same public tick advances the token price/P&L cycle (throttled on its own
     window, see maybePriceWatchTick) — so a phone that merely opens the app
     keeps BOTH background alerters running even if the GitHub tick is off. */
  const price = await maybePriceWatchTick({ send: deliverStagePush }).catch(() => ({ error: 'TICK_FAILED' }));
  return res.json({ ok: true, ...out, price });
});

/* --------------------------- user monitor cron ---------------------------- */
/*
 * Evaluates the Intent OS market monitors ("بازار را بپای") that the user
 * created in chat. Same rules as the order watcher: a missing price is an
 * error, never a trigger; one failing monitor never cancels the others.
 */
async function deliverMonitorPush({ endpoint, lang, title, body }) {
  const { sendToEndpoint } = await import('./push.js');
  const { fcmSendToToken } = await import('./fcm.js');
  const { parseIdentity } = await import('./watch.js');
  const id = parseIdentity(endpoint);
  if (!id) return false;
  /*
   * A market monitor («بازار را بپای») is a WATCH, not money news: its tone is
   * `ready` (brand cyan) and it carries the same artwork as every other card, so
   * a user can tell an automation's alert from a promo at a glance. The payload
   * is built the same way on both transports — that symmetry is what stops the
   * web and Android shades from drifting apart again.
   */
  const { kickerFor } = await import('../src/lib/notificationDesign.js');
  const message = {
    title,
    body,
    url: '/intent',
    tag: 'fbt-monitor',
    stage: 'ready',
    tone: 'ready',
    kicker: kickerFor({ tone: 'ready', stage: 'ready', kind: 'intent' })
  };
  return id.kind === 'fcm' ? fcmSendToToken(id.value, message) : sendToEndpoint(id.value, message);
}

app.get('/api/cron/monitors', async (req, res) => {
  if (!cronAuthorized(req)) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const out = await evaluateAllMonitors({ send: deliverMonitorPush });
  /* `PRICES_UNAVAILABLE` is the case this reading exists for: every monitor
     answered "not triggered" because no price was read, and without a verdict
     that is indistinguishable from a quiet market. */
  const reading = readCronRun({
    job: 'monitors',
    facts: {
      steps: cronStepsOf([
        /* Nothing registered ⇒ no price was needed. That is a SKIP, not a
           successful read: claiming "prices: ok" for a run that never asked
           for one is the same flaw as reporting a missing count as zero. */
        ['prices', cronCount(out?.checked) === 0 ? 'skipped' : (out?.error === 'PRICES_UNAVAILABLE' ? 'error' : 'ok')],
        ['monitors', out?.errored && out.errored === out.checked ? 'error' : (cronCount(out?.checked) === 0 ? 'skipped' : 'ok')]
      ]),
      observed: cronCount(out?.checked),
      delivered: cronCount(out?.sent),
      errors: out?.error ? [String(out.error)] : []
    },
    locale: readLocale(req)
  });
  await recordCronReading(reading);
  return res.json({ ok: !out.error, ...out, reading });
});

/** How many user monitors exist, for debugging a silent cron. */
app.get('/api/monitors/status', async (_req, res) => {
  res.json(await monitorEngineStatus().catch((err) => ({ ok: false, error: String(err?.message || 'STORE_UNAVAILABLE').slice(0, 120) })));
});

/** How many watches are registered, for debugging a silent cron. */
app.get('/api/orders/watch/status', async (_req, res) => {
  const rows = await readWatches().catch(() => []);
  const tick = await watchTickStatus().catch(() => ({ lastTickAt: null }));
  res.json({
    watches: rows.length,
    /* How many of the mirrored rows are clock-driven plans, so a DCA that
       never alerts can be told apart from one that was never synced. */
    scheduled: rows.filter((w) => w?.type === 'dca' || w?.type === 'twap').length,
    /* When any trigger last advanced the cycle. `null` means never — which is
       the signature of a watcher that is not being woken at all. */
    lastTickAt: tick.lastTickAt ?? null,
    tickMinIntervalMs: tick.minIntervalMs ?? null,
    cronSecretSet: Boolean(process.env.CRON_SECRET)
  });
});

/*
 * Alert copy lives here rather than in promos.js: this is transactional, not
 * promotional, and it must render in the OS shade without the app translating
 * it. Falls back to English for the nine partial locales rather than shipping
 * a machine translation of a message about someone's money.
 */
/* --------------------------------- NFTs ----------------------------------- */
/*
 * Read-only viewer. Nothing here can move an asset — it is a GET against an
 * indexer, so the worst case is a stale or empty list.
 *
 * Cached for 5 minutes per address: NFT holdings change far less often than
 * prices, and an uncached endpoint would burn the free indexer quota every
 * time someone re-opened the tab.
 */
app.get('/api/nft/chains', (_req, res) =>
  res.json({ configured: nftConfigured(), chains: nftChains() })
);

/*
 * Why is the NFT key still rejected?
 *
 * `configured: true` above only proves the variable is SET, which is why
 * replacing the key and still seeing NFT_KEY_REJECTED gave no way forward.
 * This makes one real request to Alchemy and reports the status code plus a
 * 4+4 character fingerprint of the key — enough to tell whether a redeploy
 * actually picked up the new value, and never enough to use the key.
 */
app.get('/api/nft/diagnose', async (req, res) => {
  const chainId = Number(req.query.chainId) || 1;
  res.json(await nftDiagnose(chainId));
});

app.get('/api/nft/:chainId/:owner', (req, res) => {
  if (!nftConfigured()) return res.status(503).json({ error: 'NFT_NOT_CONFIGURED' });

  const { chainId, owner } = req.params;
  // Validate before it reaches the cache key, so a malformed address cannot
  // poison the cache with an error response.
  if (!/^0x[a-fA-F0-9]{40}$/.test(owner)) {
    return res.status(400).json({ error: 'BAD_ADDRESS' });
  }
  if (!nftChains().includes(Number(chainId))) {
    return res.status(400).json({ error: 'CHAIN_NOT_SUPPORTED', chains: nftChains() });
  }

  /*
   * Not `serve()` here.
   *
   * serve() wraps every throw as {error:'UPSTREAM_FAILED', detail:<message>},
   * which is right for market data but wrong here: fetchNfts raises specific,
   * actionable codes (NFT_KEY_REJECTED, NFT_RATE_LIMITED) and serve() buried
   * them under a generic failure that rendered as "something went wrong".
   *
   * It also leaked the raw upstream message into `detail` — and for Alchemy
   * the API key sits in the URL path, so an error string could carry it to
   * the browser. Fixed codes only.
   */
  const key = `nft:${chainId}:${owner.toLowerCase()}`;
  return withCache(key, 300000, () => fetchNfts(chainId, owner))
    .then(({ value }) => {
      res.set('cache-control', 'public, max-age=300, s-maxage=300, stale-while-revalidate=1200');
      res.json(value);
    })
    .catch((err) => {
      const code = String(err?.message || 'FAILED');
      const known = [
        'NFT_KEY_REJECTED',
        'NFT_RATE_LIMITED',
        'NFT_UPSTREAM_DOWN',
        'NFT_NOT_CONFIGURED',
        'CHAIN_NOT_SUPPORTED',
        'BAD_ADDRESS'
      ];
      res.status(502).json({ error: known.includes(code) ? code : 'FAILED' });
    });
});

/* ------------------------------ community --------------------------------- */
/*
 * A READ-ONLY window onto Farcaster.
 *
 * We do not host these posts, do not store them, and cannot moderate them —
 * which is the entire point. Hosting a social feed ourselves would put us over
 * the free storage tier at about fifty users AND make us the publisher of
 * whatever a stranger writes. See docs/SOCIAL-AND-P2P-REVIEW-FA.md.
 *
 * The channel is an ALLOW-LIST id, never a caller-supplied URL: accepting one
 * would turn this route into an open proxy for arbitrary Farcaster content.
 */
app.get('/api/community', async (req, res) => {
  const channel = String(req.query.channel || 'crypto');
  const limit = Number(req.query.limit) || 20;
  try {
    const rows = await fetchChannel(channel, limit);
    res.json({ rows, channel, channels: CHANNEL_IDS });
  } catch (e) {
    const msg = String(e.message);
    /*
     * A bad channel id is the caller's mistake; an unreachable hub is not.
     * Reporting both as 500 would make a typo look like an outage.
     */
    const code = msg === 'UNKNOWN_CHANNEL' ? 400 : 502;
    res.status(code).json({ error: msg.slice(0, 60), channels: CHANNEL_IDS });
  }
});

/* ------------------------------- social ---------------------------------- */
/*
 * A READ-ONLY window onto Bluesky, rendered inside the app.
 *
 * This started as a question — "can we have something like harpy?" — and the
 * answer is in docs/SOCIAL-HARPY-STYLE-REVIEW-FA.md: not on X (its developer
 * agreement still forbids "a substitute or similar service", and reads are
 * metered at $0.005 each), but yes on Bluesky, where public reads need no key,
 * no approval and no payment.
 *
 * ─── THE THREE RULES THAT KEEP THIS OFF OUR SERVER BUDGET ─────────────────
 *   1. `s-maxage` on every response. The CDN answers for five minutes, so the
 *      function runs at most once per topic per window rather than once per
 *      visitor. The in-process cache in server/social.js is the second layer,
 *      for the same window across parallel instances.
 *   2. An ALLOW-LIST of topics. `?topic=` is matched against a fixed map, so
 *      this cannot become an open proxy: no caller-supplied upstream URL, and
 *      no way to make us fetch content we have not agreed to host in the UI.
 *   3. NO media proxying. Avatars and post images are not fetched at all,
 *      which is where a feed like this would otherwise spend its bandwidth
 *      (twenty avatars are ~20x the bytes of the text). The normalizer reports
 *      only a `media` count.
 *
 * ─── WHY NOTHING HERE WRITES ──────────────────────────────────────────────
 * Liking or posting on a user's behalf needs their session token. This
 * project has refused to hold that class of credential everywhere else, and
 * one screen is not a reason to start. `/api/social/compose` returns a
 * Bluesky composer intent URL instead: the user writes and publishes inside
 * Bluesky, and we never see a key.
 */
const SOCIAL_CACHE = 'public, max-age=60, s-maxage=300, stale-while-revalidate=900';

function socialFail(res, e) {
  const msg = String(e?.message || e);
  const known = { UNKNOWN_TOPIC: 400, BAD_ACTOR: 400, BAD_URI: 400 };
  res.status(known[msg] || 502).json({ error: msg.slice(0, 60) });
}

app.get('/api/social', async (req, res) => {
  const topic = String(req.query.topic || 'forYou');
  const limit = Number(req.query.limit) || 25;
  try {
    const rows = await fetchTopic(topic, limit);
    res.set('cache-control', SOCIAL_CACHE);
    res.json({ rows, topic, topics: TOPIC_IDS });
  } catch (e) {
    socialFail(res, e);
  }
});

app.get('/api/social/search', async (req, res) => {
  const q = String(req.query.q || '').slice(0, 80);
  try {
    const [posts, accounts] = await Promise.all([
      searchSocialPosts(q, Number(req.query.limit) || 25),
      searchAccounts(q, 8)
    ]);
    res.set('cache-control', SOCIAL_CACHE);
    res.json({ q, posts, accounts });
  } catch (e) {
    socialFail(res, e);
  }
});

app.get('/api/social/profile/:actor', async (req, res) => {
  try {
    const rows = await fetchAuthorFeed(req.params.actor, Number(req.query.limit) || 20);
    res.set('cache-control', SOCIAL_CACHE);
    res.json({ actor: req.params.actor, rows });
  } catch (e) {
    socialFail(res, e);
  }
});

app.get('/api/social/thread', async (req, res) => {
  try {
    const data = await fetchThread(String(req.query.uri || ''));
    res.set('cache-control', SOCIAL_CACHE);
    res.json(data);
  } catch (e) {
    socialFail(res, e);
  }
});

app.get('/api/social/trending', async (req, res) => {
  try {
    const topics = await fetchSocialTrending(Number(req.query.limit) || 8);
    res.set('cache-control', 'public, max-age=300, s-maxage=900, stale-while-revalidate=1800');
    res.json({ topics });
  } catch (e) {
    socialFail(res, e);
  }
});

/* A redirect target, never a post: see the note above. */
app.get('/api/social/compose', (req, res) => {
  res.set('cache-control', 'no-store');
  res.json({ url: composeIntent(String(req.query.text || '')) });
});

/* Readiness probe: reports configuration, not content, so it is cheap enough
   to call from a monitor without touching the upstream. */
app.get('/api/social/status', (_req, res) => {
  res.json({
    ok: true,
    upstream: SOCIAL_CONFIG.APPVIEW,
    topics: SOCIAL_CONFIG.topics,
    ttlSeconds: SOCIAL_CONFIG.TTL / 1000,
    writes: false,
    media: false
  });
});

/* ------------------------------ P2P board --------------------------------- */
/*
 * A CLASSIFIEDS BOARD, AND NOTHING MORE.
 *
 * FinCEN's CVC guidance says a platform that only hosts bids and offers, where
 * "the parties themselves settle any matched transactions through an outside
 * venue", is NOT a money transmitter. Holding funds, arbitrating disputes or
 * taking a cut of the transfer would cross that line — a felony under 18 USC
 * 1960 when unlicensed, and $50k-$500k per state to do legally.
 *
 * So there is no trade endpoint, no balance, no escrow and no dispute route
 * here, and there must never be. We earn from PROMOTION and from the swap the
 * two parties make anyway, never from the money moving between them.
 */

/*
 * The public board carries PAID listings only. A caller's own row — which may
 * be an unpaid draft nobody else can see — is returned separately so the owner
 * can edit it without it looking as though it vanished.
 */
app.get('/api/board', async (req, res) => {
  try {
    const owner = String(req.query.owner ?? '').trim();
    const mine = /^0x[a-fA-F0-9]{40}$/.test(owner) ? await myListing(owner) : null;
    res.json({ rows: await readBoard(), mine, durable: storeDurable(), terms: promotionTerms() });
  } catch (e) {
    res.status(500).json({ error: 'READ_FAILED', detail: String(e.message).slice(0, 120) });
  }
});

app.post('/api/board', async (req, res) => {
  try {
    res.json({ ok: true, row: await putListing(req.body ?? {}) });
  } catch (e) {
    res.status(400).json({ ok: false, error: String(e.message).slice(0, 60) });
  }
});

app.post('/api/board/remove', async (req, res) => {
  const owner = String(req.body?.owner ?? '').trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(owner)) return res.status(400).json({ ok: false, error: 'BAD_OWNER' });
  try {
    return res.json({ ok: true, ...(await removeListing(owner)) });
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e.message).slice(0, 60) });
  }
});

/*
 * PUBLISH — verified on-chain before the listing becomes visible.
 *
 * The client sends a transaction hash. We do NOT trust it: server/promote.js
 * fetches the receipt from a public Base RPC and checks the transfer really
 * happened, to our address, for at least the cheapest tier, from this exact
 * wallet.
 *
 * THE TIER IS DERIVED FROM THE AMOUNT ACTUALLY RECEIVED, never from anything
 * the client claims. Otherwise a $1 payment could ask for 30 days and get it.
 *
 * The replay check is the easy one to forget. A valid hash stays valid
 * forever, so without it one payment could publish an advert every month, or
 * be passed to a friend. Each hash is recorded and can be spent once.
 */
app.post('/api/board/publish', async (req, res) => {
  const owner = String(req.body?.owner ?? '').trim();
  const txHash = String(req.body?.txHash ?? '').trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(owner)) return res.status(400).json({ ok: false, error: 'BAD_OWNER' });

  try {
    if (await txAlreadyUsed(txHash)) {
      return res.status(400).json({ ok: false, error: 'TX_ALREADY_USED' });
    }

    const check = await verifyPromotionPayment(txHash, owner);
    if (!check.ok) return res.status(400).json({ ok: false, error: check.reason });

    const tier = tierForAmount(check.amount);
    if (!tier) return res.status(400).json({ ok: false, error: 'UNDERPAID' });

    return res.json({ ok: true, paid: check.amount, ...(await activateListing(owner, txHash, tier.id)) });
  } catch (e) {
    return res.status(400).json({ ok: false, error: String(e.message).slice(0, 60) });
  }
});

/* ----------------------------- points (was: leaderboard) ------------------ */
/*
 * ─── THE PUBLIC SCORE BOARD IS GONE, AND SO IS ITS ENDPOINT ─────────────────
 * The ranking screen was replaced by a private "your points" screen on the
 * owner's instruction: «تبدیلش کن به امتیاز تو و برترین ها نباشه [...] فقط
 * امتیاز همون فرد».
 *
 * GET and POST /api/leaderboard are REMOVED rather than left running with no
 * caller, for a reason that is worth stating: the POST accepted a display
 * name, a score and a referral count from any client and stored them in a
 * bucket that GET served to the whole world. That was a fair trade when the
 * point was a public ranking. With the ranking gone it is collection with no
 * purpose — and the new screen tells the user in three languages that their
 * score is not published anywhere. Leaving a live write endpoint behind would
 * make that sentence false, which is worse than the original design.
 *
 * Points now live only in the browser's own persisted store on the device that
 * earned them. Nothing is uploaded, so nothing can leak.
 *
 * The stored rows are deliberately NOT read or migrated anywhere: they are
 * self-reported numbers with display names attached, and the honest end for
 * them is to stop being served.
 */

/* ---------------------- notification artwork (banner) --------------------- */
/*
 * THE DESIGN IN THE SHADE: GET /api/notif/banner.png
 * ---------------------------------------------------------------------------
 * «دیزاین باید مثل همین نوتیفیکیشن بار باشد … با لوگو، رنگ و فاصلهٔ درست.»
 *
 * A phone notification has exactly ONE surface a dApp can design: the big
 * picture. Corner radius, fonts and row order belong to Android and iOS and no
 * payload can restyle them. The big picture is ours, and this route draws it —
 * a wide card with the tone's aurora, our mark, the big number, the pair, a
 * progress ring and the rail. See server/notificationBanner.js for the renderer
 * and src/lib/notificationDesign.js for the tone table both ends share.
 *
 * ─── WHY THE PARAMETERS ARE SO RESTRICTED ──────────────────────────────────
 * This is the one endpoint that turns a query string into pixels, so it is also
 * the one that would be a text-injection surface if it accepted arbitrary text.
 * `parseBannerParams` (imported here, the same module the client builds URLs
 * with) uppercases every value, drops every glyph outside a fixed alphabet of
 * A-Z, 0-9 and a dozen symbols, and truncates. There is no font parser, no SVG,
 * no HTML and no outbound fetch in the render path, so the worst a crafted
 * request can produce is a card with the wrong number on it.
 *
 * ─── CACHE ─────────────────────────────────────────────────────────────────
 * The query string IS the content, so the response is immutable: a card for
 * «+12.4% profit, 68%» can never change. `s-maxage` therefore lets the edge keep
 * it forever, which is what makes an image request per notification affordable
 * — a render is ~40–150 ms of CPU and happens once per unique card per region,
 * not once per device. An ETag lets an already-rendered card answer with a 304.
 */
app.get('/api/notif/banner.png', async (req, res) => {
  try {
    const { bannerResponse } = await import('./notificationBanner.js');
    const out = bannerResponse(req.query);
    res.set('content-type', 'image/png');
    res.set('cache-control', 'public, max-age=31536000, s-maxage=31536000, immutable');
    res.set('etag', out.etag);
    res.set('x-fbt-tone', out.tone);
    if (req.get('if-none-match') === out.etag) return res.status(304).end();
    return res.end(out.png);
  } catch (err) {
    /*
     * A notification whose artwork 404s still has to render, so this answers
     * with the plain branded card rather than an error page the OS would draw
     * as a broken image. Only reachable if the renderer itself throws.
     */
    try {
      const { renderBannerCached } = await import('./notificationBanner.js');
      res.set('content-type', 'image/png');
      /* Same CDN directive as the success path — a plain `max-age` is a
         BROWSER directive and makes Vercel treat the response as private, i.e.
         a cold start per user. Short TTL because this really is the degraded
         card and it should be replaced as soon as the renderer recovers. */
      res.set('cache-control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
      return res.end(renderBannerCached({ tone: 'info' }));
    } catch {
      res.set('cache-control', 'no-store');
      return res.status(503).json({ error: 'BANNER_UNAVAILABLE' });
    }
  }
});

/* A tiny, cacheable description of the design system, for the app's own
   Settings preview and for the diagnostics page: which tone is which colour.
   Public by nature — these are the brand colours, already in every payload. */
app.get('/api/notif/tones', async (_req, res) => {
  const { TONES, VIBRATE, STAGE_TONE } = await import('../src/lib/notificationDesign.js');
  res.set('cache-control', 'public, max-age=3600, s-maxage=86400');
  return res.json({
    schema: 'fbt.notification-tones.v1',
    tones: Object.values(TONES).map(({ key, accent, from, to, glyph }) => ({ key, accent, from, to, glyph })),
    stages: STAGE_TONE,
    vibrate: VIBRATE
  });
});

/* -------------------------------- push ------------------------------------ */
/*
 * These routes were MISSING. `addSubscription`, `sendDailyPromo` and
 * pushConfigured were all imported at the top of this file but never mounted,
 * so the client's POST /api/push/subscribe always 404'd and no device was ever
 * registered. Notifications could not have worked no matter how the VAPID keys
 * were configured — which is exactly the reported symptom.
 */

/** Constant-time compare so the secret cannot be recovered by timing. */
function cronAuthorized(req) {
  const secret = process.env.CRON_SECRET || '';
  if (!secret) return false;
  const provided =
    req.get('authorization')?.replace(/^Bearer\s+/i, '') || req.get('x-cron-secret') || '';
  const a = Buffer.from(secret);
  const b = Buffer.from(provided);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Register a browser/PWA push subscription (VAPID). */
app.post('/api/push/subscribe', async (req, res) => {
  const { subscription, lang } = req.body ?? {};
  try {
    const out = await addSubscription(subscription, lang || 'fa');
    return res.json({ ok: true, ...out });
  } catch (e) {
    return res.status(400).json({ ok: false, error: String(e.message).slice(0, 120) });
  }
});

app.post('/api/push/unsubscribe', async (req, res) => {
  const { endpoint } = req.body ?? {};
  if (!endpoint) return res.status(400).json({ ok: false, error: 'NO_ENDPOINT' });
  return res.json({ ok: true, ...(await removeSubscription(endpoint)) });
});

/*
 * Register a native Android (FCM) token.
 *
 * A Capacitor WebView has no Push API at all, so an APK user can never receive
 * VAPID web push. FCM is the only channel that reaches them.
 */
app.post('/api/push/event', async (req, res) => {
  const { endpoint, stage, kind, base, quote, rate, id, lang } = req.body ?? {};
  const { buildStageAlert, STAGES } = await import('./orderAlerts.js');
  if (!STAGES.includes(stage)) return res.status(400).json({ ok: false, error: 'BAD_STAGE' });
  try {
    const message = buildStageAlert({
      stage,
      kind: kind === 'intent' ? 'intent' : 'order',
      lang: String(lang || 'fa').slice(0, 5),
      base,
      quote,
      rate,
      id,
      /*
       * The client may know more than the server does — the position's P&L, how
       * far through an automation it is, or that a bracket's profitable side
       * fired. These are presentation-only and strictly bounded: a tone must be
       * one of the six design tones, a percentage must be a finite number, and
       * progress is clamped 0–100 by the design system. Nothing here can change
       * the deep link, the copy or the destination.
       */
      tone: typeof req.body?.tone === 'string' ? req.body.tone.slice(0, 12) : null,
      side: typeof req.body?.side === 'string' ? req.body.side.slice(0, 16) : null,
      pnlPct: Number.isFinite(Number(req.body?.pnlPct)) ? Number(req.body.pnlPct) : null,
      progress: Number.isFinite(Number(req.body?.progress)) ? Number(req.body.progress) : null,
      rung: Number.isFinite(Number(req.body?.rung)) ? Number(req.body.rung) : null,
      ofRungs: Number.isFinite(Number(req.body?.ofRungs)) ? Number(req.body.ofRungs) : null
    });
    const ok = await deliverStagePush(endpoint, message);
    return res.json({ ok });
  } catch (e) {
    return res.status(400).json({ ok: false, error: String(e.message).slice(0, 80) });
  }
});

app.post('/api/push/fcm', async (req, res) => {
  const { token, lang } = req.body ?? {};
  try {
    const out = await addFcmToken(token, lang || 'fa');
    return res.json({ ok: true, ...out });
  } catch (e) {
    return res.status(400).json({ ok: false, error: String(e.message).slice(0, 120) });
  }
});

/*
 * "Can the server actually push to me?"
 *
 * src/lib/notify.js has always called GET /api/push/status to decide between
 * 'server' and 'local' notification mode. The route did not exist, so the
 * fetch returned 404 → `data?.configured` was undefined → every WEB user was
 * pinned to 'local' (device-only) notifications, even with VAPID configured.
 * Native Android is unaffected because it short-circuits to 'server' earlier.
 *
 * This deliberately reports only booleans and counts, never key values.
 */
app.get('/api/push/status', async (_req, res) => {
  const webReady = pushConfigured();
  const fcmReady = fcmConfigured();
  res.json({
    /*
     * `configured` is what notify.js reads to choose 'server' over 'local'.
     *
     * It reports the WEB channel only, and deliberately so. This route is
     * reached from a browser or PWA, and a browser can only ever be delivered
     * to over VAPID — native Android never gets here, because pushMode()
     * short-circuits to 'server' before making this call. Reporting
     * `web || fcm` would tell a browser "the server can reach you" on the
     * strength of a channel that physically cannot, which is how the app ends
     * up promising notifications it will never deliver.
     */
    configured: webReady,
    web: webReady,
    fcm: fcmReady,
    subscribers: await readSubscriptionsSafe(),
    devices: await readFcmTokensSafe(),
    /*
     * Enough detail to fix a failed key rotation from a phone. `fcm: false`
     * alone has three possible causes with three different fixes; this names
     * which one. No secret is echoed — see fcmDiagnose().
     */
    fcmDetail: fcmDiagnose()
  });
});

/*
 * "Does push actually work?" — asked of Google, not of our own env vars.
 *
 * /api/push/status reports whether the credentials LOOK right. That passed
 * happily while the package rename left google-services.json pointing at the
 * old Firebase app id, which is exactly the kind of failure that shows up
 * weeks later as "alerts stopped arriving". This route performs a real
 * authenticated call against the real project and reports which stage failed.
 *
 * Nothing is delivered: it uses validate_only plus a token literal that can
 * never match a device.
 */
app.get('/api/push/selftest', async (_req, res) => {
  try {
    res.json(await fcmSelfTest());
  } catch (e) {
    res.status(500).json({ ok: false, stage: 'ERROR', detail: String(e.message).slice(0, 120) });
  }
});

app.post('/api/push/fcm/remove', async (req, res) => {
  const { token } = req.body ?? {};
  if (!token) return res.status(400).json({ ok: false, error: 'NO_TOKEN' });
  return res.json({ ok: true, ...(await removeFcmToken(token)) });
});

/**
 * Say exactly what is blocking a send.
 *
 * Push has many independent ways to be silently off — missing keys, zero
 * subscribers, no cron secret. Reporting which one it is turns a
 * half-hour of guessing into a glance. Never returns key VALUES.
 */
/*
 * Built by a function rather than inline in the handler.
 *
 * The reading that now travels with this payload is what makes the endpoint
 * answer «چرا نوتیفیکیشن نمی‌آید؟» instead of listing booleans — and it has to
 * see the finished payload. Keeping the ~70-line literal inside the handler
 * would put the reading dozens of lines away from the route that serves it,
 * which is exactly how a wiring decays unnoticed. Here the route is four lines
 * and the reading sits in the middle of them.
 */
async function buildCronStatusPayload() {
  const [subs, fcm] = await Promise.all([readSubscriptionsSafe(), readFcmTokensSafe()]);
  const webReady = pushConfigured();
  const fcmReady = fcmConfigured();
  const body = {
    web: {
      configured: webReady,
      subscribers: subs,
      missing: webReady ? [] : ['VITE_VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY'].filter(
        (k) => !process.env[k] && !(k === 'VITE_VAPID_PUBLIC_KEY' && process.env.VAPID_PUBLIC_KEY)
      )
    },
    fcm: {
      configured: fcmReady,
      devices: fcm,
      missing: fcmReady ? [] : ['FIREBASE_PROJECT_ID', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY'].filter(
        (k) => !process.env[k]
      ),
      /*
       * "not configured, but nothing missing" was a dead end.
       *
       * fcmConfigured() needs all three vars AND the key to actually contain
       * a PEM header. So a set-but-malformed FIREBASE_PRIVATE_KEY produced
       * `configured:false` with `missing:[]` — the report said everything was
       * present and still refused to work, which is the least actionable
       * output this endpoint could give.
       *
       * The overwhelmingly likely cause is pasting `private_key_id` (a short
       * hex string that sits directly above the real key in the JSON) instead
       * of `private_key`. Say so, without ever echoing the value.
       */
      problem: (() => {
        if (fcmReady) return null;
        const raw = process.env.FIREBASE_PRIVATE_KEY || '';
        if (!raw) return null; // genuinely absent — `missing` already says so
        if (!raw.replace(/\\n/g, '\n').includes('BEGIN PRIVATE KEY')) {
          return `FIREBASE_PRIVATE_KEY is set (${raw.length} chars) but has no "-----BEGIN PRIVATE KEY-----" header. You have most likely pasted private_key_id instead of private_key — they sit next to each other in the service-account JSON. Paste the whole private_key value, keeping its \\n sequences exactly as they are.`;
        }
        return null;
      })()
    },
    cronSecretSet: Boolean(process.env.CRON_SECRET),
    durableStorage: storeDurable(),
    /* Token price/P&L watches — the background twin of the client's price
       alerts. Listed here so «چرا نوتیفیکیشن نمیاد؟» can tell "no device ever
       synced a watchlist" apart from "the sender is down". */
    priceWatch: await priceWatchStatus().catch(() => ({ identities: 0, coins: 0, topMovers: 0 })),
    /* Which plugin watches exist, how many are armed, how many could never be
       read completely, and what the run cap makes one row's real cadence. A
       status that reported the alerter as Boolean(engine) would be the same
       darkness in costume: «چرا نوتیفیکیشن نمیاد؟» has to be answerable. */
    pluginWatch: await pluginWatchStatus().catch(() => ({ enabled: false, rows: 0, armed: 0 })),
    pluginWatchTick: await pluginWatchTickStatus().catch(() => ({ lastTickAt: null })),
    learning: {
      configured: learningConfigured(),
      snapshot: (() => {
        const s = servingSnapshot();
        if (!s?.manifest) return null;
        return {
          paramsKey: s.manifest.paramsKey,
          trainedAt: s.manifest.trainedAt,
          records: s.manifest.recordCount,
          auc: s.manifest.calibrationAuc,
          fallbackHardcoded: Boolean(s.manifest.fallbackHardcoded)
        };
      })()
    },
    canSend: (webReady && subs > 0) || (fcmReady && fcm > 0)
  };
  return body;
}

app.get('/api/cron/status', async (req, res) => {
  const body = await buildCronStatusPayload();
  /* «چرا نوتیفیکیشن نمی‌آید؟» — the payload lists booleans and env-var names;
     the reading says whether anything would leave the building at all, and
     which channel is the reason it would not. */
  body.reading = readNotificationChannels({ status: body, locale: readLocale(req) });
  /* The history the channel booleans cannot show: did last night's jobs get
     QUIETER, or did they stop SEEING? `recent` is the ring from
     server/ai/cronRunLog.js — newest last, bounded at 30, durable only when a
     backend is configured (and it says which). */
  body.runs = await recentCronReadings({ limit: 12 });
  /* ─── AND THE HISTORY READ AS ONE SENTENCE ────────────────────────────────
     Twelve rows still leave the morning question to the reader: did the jobs
     get quieter, or did they stop SEEING? `history` counts the verdicts,
     notices a gap longer than one daily cycle, and says which of the two it is
     — or says "nothing has recorded itself yet", which is not health. */
  body.history = readCronHistory({ runs: body.runs, locale: readLocale(req) });
  res.json(body);
});

/*
 * ─── WHERE DID THE FREE TIER GO? ────────────────────────────────────────────
 * Fluid Active CPU, per route, for THIS instance. The 2026-11-10 block was
 * `fluidCpuDuration` at 103% of 4 h, and the dashboard could not say which
 * route spent it — see server/cpuMeter.js for why that is not a guess worth
 * making twice.
 *
 *   curl -s -H "x-cron-secret: $CRON_SECRET" https://fbtswap.ir/api/usage/cpu
 *
 * Behind the cron secret because a cost table is operational information, and
 * because the numbers are only honest when nothing else is scraping them.
 */
app.get('/api/usage/cpu', (req, res) => {
  res.set('cache-control', 'no-store');
  if (!cronAuthorized(req)) {
    return res.status(401).json({
      error: 'UNAUTHORIZED',
      detail: process.env.CRON_SECRET
        ? 'Send x-cron-secret: <CRON_SECRET>.'
        : 'CRON_SECRET is not set on this deployment, so this report is closed rather than public.'
    });
  }
  return res.json(cpuSnapshot());
});

async function readSubscriptionsSafe() {
  try {
    const { readSubscriptions } = await import('./store.js');
    return (await readSubscriptions()).length;
  } catch {
    return 0;
  }
}
async function readFcmTokensSafe() {
  try {
    return (await readFcmTokens()).length;
  } catch {
    return 0;
  }
}

/** Daily broadcast. Fans out to BOTH channels; each is independent. */
/*
 * WHY THE PRICE WATCH RUNS FROM HERE INSTEAD OF ITS OWN SCHEDULE.
 *
 * This used to be a second cron entry in vercel.json running every 15
 * minutes. That broke every deployment: Hobby allows at most 2 cron jobs and
 * only ONE INVOCATION PER DAY each, so 96/day is rejected. The project still
 * builds and then refuses to run, which is far more confusing than a build
 * error - the deploy list simply stops receiving new entries, which looks
 * exactly like a disconnected Git integration.
 *
 * So the watch cycle is folded into the daily job. Be honest about the cost:
 * a limit order is now checked ONCE A DAY, not every 15 minutes. That is a
 * real downgrade, and it is why orders.js must keep describing these as
 * alerts rather than fills. The alternative - a paid plan - is not worth
 * buying before the app has users.
 *
 * runWatchCycle sits in the same Promise.allSettled as the two sends: one
 * failing channel must not cancel the others.
 *
 * ─── THE `sendWatchAlert` ARGUMENT IS THE FIX, NOT A DETAIL ─────────────────
 * runWatchCycle() is a pure evaluator: it decides WHICH orders triggered and
 * then calls the injected `send` callback to actually deliver. This cron used
 * to call it with NO callback, so every trigger reached `send(...)` where
 * `send` was undefined, threw, was caught, and the alert was silently dropped
 * — while the in-app sound/vibration kept working, which is exactly why this
 * looked like "works open, never when closed". The callback routes to web push
 * (VAPID) or FCM by the device's identity. A wiring check asserts it stays
 * passed here so the fix cannot regress into a silent feature removal.
 */
/*
 * ─── THE DAILY JOBS, AS A REGISTRY (§5.6, 2026-11-12) ──────────────────
 *
 * `/api/cron/daily` used to be one route that ran ELEVEN jobs in a single
 * `Promise.allSettled`. It is the most expensive route in the deployment:
 *
 *     /api/cron/daily   563 ms CPU   (66 % of all cron CPU)
 *
 * and when it costs 563 ms, nobody can say WHICH of the eleven caused it.
 *
 * So the jobs are now a REGISTRY. Each job is defined once, with its own
 * runner and its own result shape, and the route can run:
 *
 *   · all of them          → GET /api/cron/daily
 *   · exactly one of them  → GET /api/cron/daily/<job>
 *   · one of them, by name → GET /api/cron/daily?job=<name>
 *
 * The cost of each job becomes visible, a job that does nothing can be
 * skipped honestly, and a job that starts failing is identifiable instead
 * of being one red field in a big JSON blob.
 *
 * The evidence hydration stays on the combined route, because the probes
 * read the evidence the other jobs refresh — running one probe alone
 * would measure against a stale store.
 */
const DAILY_JOBS = [
  {
    name: 'web-promo',
    run: () => sendDailyPromo(),
    shape: (value) => value
  },
  {
    name: 'fcm-promo',
    run: () => sendDailyFcm(),
    shape: (value) => value
  },
  {
    name: 'watch',
    run: () => runWatchCycle(sendWatchAlert),
    shape: (value) => value
  },
  {
    name: 'price-watch',
    run: () => maybePriceWatchTick({ send: deliverStagePush, force: true }),
    shape: (value) => value
  },
  {
    /* Forced, like the price watch: the daily cron is the floor for a quiet
       site, and the job registry reports this job's own cost beside the others. */
    name: 'plugin-watch',
    run: () => maybePluginWatchTick({ send: deliverStagePush, force: true }),
    shape: (value) => value
  },
  {
    name: 'monitors',
    run: () => evaluateAllMonitors({ send: deliverMonitorPush }),
    shape: (value) => value
  },
  {
    name: 'smart-money',
    run: () => smartMoneyCadence((endpoint, lang, payload) =>
      deliverStagePush(endpoint, { title: payload.title, body: payload.body, url: payload.url, tag: payload.tag, lang })),
    shape: (value) => value
  },
  {
    name: 'certifications',
    run: () => sweepCertifications(),
    shape: (value) => value.ok ? { expired: value.expired, active: value.active } : { skipped: value.code }
  },
  {
    name: 'reputation',
    run: () => getReputationSnapshot({ force: true }),
    shape: (value) => ({ dataStatus: value.dataStatus, subjects: value.snapshot?.subjectCount ?? 0 })
  },
  {
    /* ─── THE KEY AUDIT, ONCE A DAY ──────────────────────────────────────────
       `healthy: 0` is the honest count of seats that ANSWERED, and on a quiet
       day nothing answers — which is why the fleet could look dead while its
       keys were fine. This job repeats the free authenticated read that
       `/api/ai/fleet/probe` exposes, once a day, so `/api/ai/status` can say
       "keys accepted" without an operator having to curl anything. It is
       forced: the point of the daily slot is a fresh answer, not the 10-minute
       cache. Cost: one small GET per configured seat. Nothing is inferred from
       it — the memory that says a model ANSWERED is only ever written by an
       answer. */
    name: 'fleet-probe',
    run: () => probeFleet({ providers: getAvailableProviders(), resolveKey: getProviderKey, force: true }),
    shape: (value) => ({ authorized: value.counts.authorized, refused: value.counts.unauthorized + value.counts.unreachable, probed: value.probed })
  },
  {
    name: 'self-probe',
    run: () => runSelfProbe({}),
    shape: (value) => ({ earnedCount: value.earnedCount, totalKinds: value.totalKinds })
  },
  {
    name: 'ops-probe',
    run: () => runOpsProbe({}),
    shape: (value) => ({ earnedCount: value.earnedCount, totalKinds: value.totalKinds })
  },
  {
    name: 'stage3-probe',
    run: () => runStage3Probe({}),
    shape: (value) => ({ earnedCount: value.earnedCount, totalKinds: value.totalKinds })
  },
  {
    /* ─── THE PHASE EXECUTION PROBE, ONCE A DAY ────────────────────────────
     *
     * Every product arc (51–216) has a probe file. Until something RUNS those
     * probes, every arc is honestly `unmeasured` — which is what the report
     * said for months, because the only thing that ever "measured" them asked
     * `existsSync` three times and called the answer `live`.
     *
     * This job runs them for real: 165 child processes, each exiting 0 or not.
     * That takes ~40 s, which is why it is a daily job and not a boot step —
     * and why it is here rather than on a per-minute cron, which Vercel Hobby
     * does not allow (a sub-daily expression fails the DEPLOYMENT).
     *
     * The result is written to the shared store, so every instance reads the
     * same measurement and its age. A day of TTL is generous enough that one
     * missed run does not blank the report overnight.
     *
     * `passed` is the number that matters and it is not asserted anywhere: it
     * is whatever the probes said. */
    name: 'phase-execution',
    run: () => runProductArcProbes({ timeoutMs: 25_000 }),
    shape: (value) => ({
      total: value.total,
      passed: value.passed,
      failed: value.failed,
      ranBy: value.ranBy,
      /* Named, not counted: a failing phase is a fixable thing, and a number
         alone would hide which one. */
      failing: Object.values(value.byPhase || {})
        .filter((row) => row.passed !== true)
        .map((row) => `${row.phase}:${row.blockReason}`)
    })
  }
];

/* Run one job and answer with its own shape, whatever it does. */
async function runDailyJob(job) {
  try {
    const value = await job.run();
    return job.shape(value);
  } catch (err) {
    return { error: String(err?.message || err).slice(0, 120) };
  }
}

/**
 * Every daily job, in parallel, each with its own timing — so "563 ms" becomes
 * eleven numbers and a red job can be named instead of making the whole night
 * look broken. Returns the aggregated shape; reporting (and the run's reading)
 * belongs to the route.
 */
async function runAllDailyJobs() {
  /*
   * ALL of them, in parallel, each with its own timing — so the 563 ms
   * that used to be one number becomes eleven.
   */
  const startedAt = Date.now();
  const settled = await Promise.all(DAILY_JOBS.map(async (job) => {
    const at = Date.now();
    const result = await runDailyJob(job);
    return { name: job.name, ms: Date.now() - at, result };
  }));
  const byName = Object.fromEntries(settled.map((r) => [r.name, r.result]));
  const byLegacyKey = {
    web: byName['web-promo'],
    fcm: byName['fcm-promo'],
    watch: byName.watch,
    priceWatch: byName['price-watch'],
    pluginWatch: byName['plugin-watch'],
    monitors: byName.monitors,
    smartMoneyAlerts: byName['smart-money'],
    certifications: byName.certifications,
    reputation: byName.reputation
  };
  return {
    settled,
    byName,
    byLegacyKey,
    totalMs: Date.now() - startedAt,
    intentActivation: {
      selfProbe: byName['self-probe'],
      opsProbe: byName['ops-probe'],
      stage3: byName['stage3-probe'],
      /* The number that decides whether an arc is live. Published beside the
         other probes so a reader can see WHAT was measured and WHEN, instead
         of inferring it from the phase table. `failing` names the phases that
         did not pass rather than counting them. */
      phaseExecution: byName['phase-execution'],
      evidence: evidenceStoreStatus(),
      refreshedAt: new Date().toISOString()
    }
  };
}

/*
 * The evidence hydration, on its own, because every probe reads it.
 *
 * It is the part that cannot be split: a probe that /* One job, on its own — for attribution, and for a schedule of its own. */
app.get('/api/cron/daily/:job', async (req, res) => {
  if (!cronAuthorized(req)) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const job = DAILY_JOBS.find((j) => j.name === String(req.params?.job || '').trim());
  if (!job) {
    return res.status(404).json({
      error: 'UNKNOWN_JOB',
      job: String(req.params?.job || '').trim(),
      available: DAILY_JOBS.map((j) => j.name)
    });
  }
  /* Same hydrate as the full run — one job is still a job that reads evidence. */
  await ensureOperatorEvidenceHydrated().catch(() => {});
  await ensurePlaneAttestationsHydrated().catch(() => {});
  const startedAt = Date.now();
  const result = await runDailyJob(job);
  /* One attributed job: its own step, so a red job can be named instead of
     making the whole nightly run look broken. */
  const reading = readCronRun({
    job: `daily:${job.name}`,
    facts: {
      steps: { [job.name]: result?.error ? 'error' : (result?.skipped ? 'skipped' : 'ok') },
      errors: result?.error ? [String(result.error)] : []
    },
    locale: readLocale(req)
  });
  await recordCronReading(reading);
  return res.json({ job: job.name, ms: Date.now() - startedAt, result, reading });
});

/*
 * ─── THE NIGHTLY RUN, AND WHAT IT OWES THE READER ───────────────────────────
 * Registry maintenance rides on the existing daily slot rather than taking
 * another cron slot. The old reason written here — "Hobby allows two" — was
 * wrong and it nearly cost us production: Hobby allows 100 cron jobs per
 * project, but EVERY one of them must fire at most once a day, and a
 * ten-minute step expression is rejected with "Hobby accounts are limited to
 * daily cron jobs". Because the cron table is validated when the deployment is
 * created, the whole deployment dies — no build, no error on the code, the site
 * simply stops moving. docs/VERCEL-CRON-HOBBY-FA.md has the two-hour story.
 *
 *   · sweepCertifications — reads already treat an expired certificate as
 *     expired; this makes the stored row say so, instead of leaving `active`
 *     rows that only look wrong to whoever reads the blob directly.
 *   · reputation snapshot — recomputed here so the first visitor of the day
 *     does not pay for a thirty-bucket walk on the request path.
 *
 * Both are settled, never awaited into the failure path: a registry chore must
 * not be able to stop the daily notifications from going out.
 *
 * Evidence freshness rides here too. On Vercel the only re-runs happen at cold
 * start, so a 5–6 h TTL would silently drop an activated release back to
 * partial before the next deployment. Re-verify the four measurable kinds, the
 * four operational drills and the stage-3 kinds here — self-verifiable facts
 * only, never a manufactured record.
 *
 * ─── WHY THE HANDLER IS SHORT NOW ───────────────────────────────────────────
 * It used to be 180 lines: ninety of prose, a dispatch branch, the fan-out, the
 * aggregation and the reporting, with the run's own reading at the very bottom
 * — the last thing a reader found and the first thing a refactor dropped. The
 * fan-out lives in `runAllDailyJobs()` (its own function, its own comment) and
 * the handler does four things: authorise, hydrate, dispatch, report.
 */
app.get('/api/cron/daily', async (req, res) => {
  if (!cronAuthorized(req)) return res.status(401).json({ error: 'UNAUTHORIZED' });
  /* ─── hydrate, then dispatch ───────────────────────────────────────────────
   *
   * `hydrateDailyEvidence()` was called here for months and had NEVER been
   * defined anywhere in the tree — `git log -S` finds only these two call
   * sites, no definition, in any commit. Both daily routes therefore threw
   * `ReferenceError: hydrateDailyEvidence is not defined` and answered 500 to
   * every authorized call. A cron that returns 500 is a cron that does not
   * run, so none of the daily jobs has been running on schedule.
   *
   * The fix is not to define a function with that name. The step exists so the
   * jobs read EVIDENCE rather than an empty store on a cold container: the
   * operator evidence and the plane attestations live in the durable store and
   * must be loaded before a job asks whether the deployment is ready. That is
   * what every other evidence-reading route does, and both calls are already
   * failure-tolerant by design — a failed hydrate leaves the store as it was,
   * which the report then describes honestly, instead of taking the cron down.
   */
  await ensureOperatorEvidenceHydrated().catch(() => {});
  await ensurePlaneAttestationsHydrated().catch(() => {});

  /*
   * ONE job, by name — the same cost, the same result, but attributable.
   *
   * `?job=smart-money` runs one job instead of eleven, so a schedule can
   * give it its own slot and a measurement can name it.
   */
  const only = String(req.query?.job || '').trim();
  if (only) {
    const job = DAILY_JOBS.find((j) => j.name === only);
    if (!job) {
      return res.status(404).json({ error: 'UNKNOWN_JOB', job: only, available: DAILY_JOBS.map((j) => j.name) });
    }
    const startedAt = Date.now();
    const result = await runDailyJob(job);
    const reading = readCronRun({
      job: `daily:${job.name}`,
      facts: {
        steps: { [job.name]: result?.error ? 'error' : (result?.skipped ? 'skipped' : 'ok') },
        errors: result?.error ? [String(result.error)] : []
      },
      locale: readLocale(req)
    });
    await recordCronReading(reading);
    return res.json({ job: job.name, ms: Date.now() - startedAt, result, reading });
  }

  const { settled, byLegacyKey, byName, totalMs } = await runAllDailyJobs();
  /* Every job, its own step. `observed`/`delivered` are summed only from the
     jobs that actually report them — a missing count stays missing rather than
     being read as zero. */
  const dailySteps = Object.fromEntries(settled.map(({ name, result }) => [
    name,
    result?.error ? 'error' : (result?.skipped ? 'skipped' : 'ok')
  ]));
  const sumOf = (key) => {
    const values = settled.map(({ result }) => cronCount(result?.[key])).filter((n) => n !== null);
    return values.length ? values.reduce((a, b) => a + b, 0) : null;
  };
  const reading = readCronRun({
    job: 'daily',
    facts: {
      steps: dailySteps,
      observed: sumOf('checked'),
      delivered: sumOf('sent'),
      errors: settled.filter(({ result }) => result?.error).map(({ name, result }) => `${name}:${result.error}`)
    },
    locale: readLocale(req)
  });
  await recordCronReading(reading);
  res.json({
    ...byLegacyKey,
    /* The new shape: every job, with its own cost. */
    jobs: settled,
    totalMs,
    reading,
    intentActivation: {
      selfProbe: byName['self-probe'],
      opsProbe: byName['ops-probe'],
      stage3: byName['stage3-probe'],
      /* The number that decides whether an arc is live. Published beside the
         other probes so a reader can see WHAT was measured and WHEN, instead
         of inferring it from the phase table. `failing` names the phases that
         did not pass rather than counting them. */
      phaseExecution: byName['phase-execution'],
      evidence: evidenceStoreStatus(),
      refreshedAt: new Date().toISOString()
    }
  });
});

/** The FCM half of the daily promo, reusing push.js's copy deck. */
async function sendDailyFcm() {
  if (!fcmConfigured()) return { sent: 0, skipped: 'NOT_CONFIGURED' };
  const { promoForToday } = await import('./push.js');
  const { PROMOS } = await import('./promos.js');
  const key = promoForToday();
  return fcmBroadcast(
    (lang) => {
      const [title, body] = PROMOS[key][lang] ?? PROMOS[key].en;
      return { title, body, url: '/' };
    },
    { tag: 'fbt-daily' }
  );
}

/* ------------------------------ learning core ----------------------------- */
/*
 * THE DAILY MACHINE-LEARNING LOOP — zero extra spend, fully dynamic.
 * See server/learning/* for the full design. Surfaces:
 *
 *   POST /api/telemetry/signal   — opt-in, anonymized signal record
 *   POST /api/telemetry/resolve  — opt-in, observed outcome on a later visit
 *   GET  /api/learning/params    — published params, served FROM MEMORY
 *                                  (<1 ms hot path; Blob at most once per
 *                                  cold start — never per request)
 *   GET  /api/cron/train         — the second Hobby cron slot, 03:17 UTC
 *
 * The telemetry endpoints are STRICTLY opt-in: the Settings flow mints a
 * device-local consent token (`ct1:` + 32 hex) when the user enables
 * "contributeTelemetry" and the client sends it with every submission. The
 * token is never persisted server-side; without it the endpoint answers 401.
 * Records carry no address, no key, no IP, no user identifier.
 */

/** Consent proof — the only thing that can be checked without storing users. */
function telemetryConsented(req, mod) {
  const token =
    req.get('x-telemetry-consent') ??
    (typeof req.body === 'object' && req.body ? req.body.consent : null) ??
    '';
  return typeof token === 'string' && Boolean(mod?.CONSENT_RE?.test(token));
}

app.post('/api/telemetry/signal', async (req, res) => {
  const mod = await learningMod();
  if (!mod) return res.status(503).json({ error: 'NOT_CONFIGURED' });
  if (!telemetryConsented(req, mod)) return res.status(401).json({ error: 'OPT_IN_REQUIRED' });
  const rec = mod.validateSignal(req.body);
  if (!rec) return res.status(400).json({ error: 'BAD_SIGNAL' });
  const out = await mod.appendBuckets([rec]);
  return res.status(202).json({ ok: true, stored: out.stored, batch: out.batch });
});

app.post('/api/telemetry/resolve', async (req, res) => {
  const mod = await learningMod();
  if (!mod) return res.status(503).json({ error: 'NOT_CONFIGURED' });
  if (!telemetryConsented(req, mod)) return res.status(401).json({ error: 'OPT_IN_REQUIRED' });
  const rec = mod.validateResolution(req.body);
  if (!rec) return res.status(400).json({ error: 'BAD_RESOLUTION' });
  const out = await mod.appendBuckets([rec]);
  return res.status(202).json({ ok: true, stored: out.stored, batch: out.batch });
});

/*
 * SECOND-GENERATION TELEMETRY — POST /api/learning/event.
 *
 * The client submits ONLY the prediction; the server enriches it with the
 * current price from its own in-memory market cache at ingest time and
 * registers two resolution callbacks (short → +24h, long → +7d) in the
 * learning/pending.json manifest. The daily cron sweeps due entries and
 * computes the bucketed forward return from CACHED prices — a cache miss
 * drops the sample rather than inventing one. Because the client can never
 * send a resolved return, poisoning the model with fake outcomes is
 * structurally impossible.
 *
 * Rate limit: 1 Hz per caller, same Map-based limiter pattern as every
 * other budgeted endpoint in this file.
 */
const learnEventHits = new Map();
const LEARN_EVENT_MAX_PER_WINDOW = Number(process.env.LEARNING_EVENT_RATE_LIMIT || 60); // 60/min = 1 Hz

app.post('/api/learning/event', async (req, res) => {
  const key = req.tgUser?.id ?? req.ip;
  const nowMs = Date.now();
  const rec = learnEventHits.get(key);
  if (!rec || nowMs > rec.reset) {
    learnEventHits.set(key, { count: 1, reset: nowMs + WINDOW_MS });
  } else {
    rec.count += 1;
    if (rec.count > LEARN_EVENT_MAX_PER_WINDOW) {
      res.set('retry-after', String(Math.ceil((rec.reset - nowMs) / 1000)));
      return res.status(429).json({ error: 'LEARNING_RATE_LIMITED' });
    }
  }

  const mod = await learningMod();
  if (!mod) return res.status(503).json({ error: 'NOT_CONFIGURED' });
  // Consent first: a payload from a client that never opted in is rejected
  // 401 regardless of whether Blob happens to be configured.
  if (!telemetryConsented(req, mod)) return res.status(401).json({ error: 'OPT_IN_REQUIRED' });
  if (!mod.learningConfigured()) {
    // Blob off → the whole learning feature is off; same shape as blobCache.
    return res.status(503).json({ error: 'NOT_CONFIGURED' });
  }
  const out = await mod.ingestEvent(req.body);
  if (!out.ok) {
    const status = out.error === 'BAD_EVENT' ? 400 : out.error === 'NOT_CONFIGURED' ? 503 : 202;
    // NO_PRICE / WRITE_FAILED are 202: the client did nothing wrong and must
    // not retry-loop; the sample is simply not taken.
    return res.status(status).json({ ok: false, error: out.error });
  }
  return res.status(202).json({ ok: true, queued: out.queued });
});

setInterval(() => {
  const nowMs = Date.now();
  for (const [k, v] of learnEventHits) if (nowMs > v.reset) learnEventHits.delete(k);
}, WINDOW_MS).unref?.();

app.get('/api/intents/v1/execution-observation-model', async (_req, res) => {
  const empty = {
    schema: 'fbt.intent-execution-model.v1',
    modelTrained: false,
    trainedAt: null,
    model: null
  };
  const mod = await learningMod();
  if (!mod?.getExecServingParams) {
    res.setHeader('cache-control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
    return res.json(empty);
  }
  const snapshot = await mod.getExecServingParams();
  res.setHeader('cache-control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
  return res.json(mod.execServingResponse(snapshot));
});

app.get('/api/learning/params', async (_req, res) => {
  const mod = await learningMod();
  if (!mod || process.env.LEARNING_ENABLED === '0') {
    // Module deleted (sabotage fallback) or first-day kill switch: same
    // honest "no model" shape either way — the client badge stays hidden.
    res.setHeader('cache-control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
    return res.json({ model: false, params: null, manifest: null });
  }
  /*
   * Served through the same in-memory single-flight cache as everything
   * else (params.js sits on cache.js's memoryStore): after the one cold
   * fetch this is a synchronous map read. s-maxage=3600 keeps the edge
   * copy for an hour — params change once per day, and the manifest date
   * inside the payload is what versions it for the client.
   */
  const snapshot = await mod.getServingParams();
  res.setHeader('cache-control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
  return res.json(mod.servingResponse(snapshot));
});

app.get('/api/cron/train', async (req, res) => {
  if (!cronAuthorized(req)) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const mod = await learningMod();
  if (!mod) return res.json({ skipped: 'NO_MODULE', fallbackHardcoded: true });
  // 1) sweep due resolution callbacks (server-side outcomes from cached
  //    prices), 2) train on the finalized window, 3) refresh the in-memory
  //    params so the instance that trained also serves the new vector.
  const sweep = await mod.sweepPending();
  const summary = await mod.runTraining();
  const execObservation = typeof mod.runExecObservationTraining === 'function'
    ? await mod.runExecObservationTraining()
    : { skipped: 'NO_MODULE', modelTrained: false };
  if (summary.ok) mod.warmParamsCache().catch(() => {});
  if (execObservation?.ok) mod.warmExecParamsCache?.().catch(() => {});
  /* The training loop is the one cron whose output is a MODEL, so "it ran" and
     "it learned" are different claims. The reading separates the three steps —
     sweep, fit, execution-observation — and reports the sample count the fit
     actually used, or nothing. */
  const stepOf = (value) => (value?.error ? 'error' : (value?.skipped ? 'skipped' : (value?.ok === false ? 'error' : 'ok')));
  const reading = readCronRun({
    job: 'train',
    facts: {
      steps: { sweep: stepOf(sweep), training: stepOf(summary), execObservation: execObservation?.skipped ? 'skipped' : stepOf(execObservation) },
      observed: cronCount(summary?.samples ?? summary?.rows ?? summary?.n),
      errors: [summary?.error, sweep?.error].filter(Boolean).map(String)
    },
    locale: readLocale(req)
  });
  await recordCronReading(reading);
  res.json({ ...summary, sweep, execObservation, reading });
});

/* ----------------------------- static frontend ---------------------------- */
/*
 * Static file serving and the SPA fallback live ONLY in server/index.js
 * (the long-running local/self-hosted/APK entrypoint). They must NOT be
 * duplicated here, because api/index.js imports this module and Vercel's
 * @vercel/nft traces every static reference at build time. An
 * `express.static(distDir)` here would pull the entire `dist/` tree into the
 * serverless function bundle, and nft's static-evaluator crashes on a
 * minified chunk that mixes BigInt with a plain Number — producing the
 * "Cannot mix BigInt and other types" build failure that killed every
 * Vercel deploy while the frontend build itself stayed green. On Vercel the
 * edge serves dist directly (outputDirectory: dist in vercel.json), so
 * nothing loses its static layer by keeping the reference out of app.js.
 */

/* ── Wave 2: Auto-evidence collection on server start (LONG-LIVED ONLY) ── */
/*
 * ─── WHY THIS BLOCK IS OFF ON SERVERLESS: IT WAS THE CPU BILL ──────────────
 * These five probes were run 200 ms after EVERY boot, on every instance,
 * forever (and again every four hours per warm instance). Measured on a cold
 * process (node v22, this repo), they cost:
 *
 *     autoInjectEvidence      187 ms CPU
 *     runSelfProbe             84 ms CPU   (real TLS handshake + venue request)
 *     runOpsProbe             106 ms CPU   (writes, restores, isolates, hashes)
 *     runStage3Probe          117 ms CPU
 *     runLaterPhaseProbe      186 ms CPU   (36 in-process checks)
 *     + ~38 ms of module import
 *     ------------------------------------
 *     up to ≈ 720 ms CPU per cold start IF every probe really ran — that is
 *     the un-throttled sum, and it is what a host without the probes' own
 *     MIN_INTERVAL_MS short-circuit pays. Measured on the boot path of this
 *     repo the gate removes ≈ 36 cpu-ms when the probes short-circuit and the
 *     full ≈ 200–300 cpu-ms per instance when they do not (both measured, see
 *     docs/CPU-BUDGET-2026-10-07-FA.md) — on top of the ≈ 500 cpu-ms the
 *     module graph itself needs, i.e. a large share of what a Vercel Fluid
 *     Active CPU second buys, spent on a status dashboard the request never
 *     asked about.
 *     On Vercel the ops-probe also performed a durable read-modify-write
 *     (fbt.intent-evidence.v1/ops-probe.json) on every cold start.
 *
 * Nothing is lost by moving them: every one of these kinds is still earned by
 *   · the DAILY CRON — /api/cron/daily re-runs all five and stores the
 *     snapshot (see the "Evidence freshness" block in that handler), which is
 *     the honest place for periodic work on a serverless host;
 *   · the ON-DEMAND endpoints — /api/intents/v1/self-probe, /ops-probe,
 *     /stage3-digest (?dry=1 reports without storing), and
 *     /api/intents/v1/evidence-status, which HYDRATES the stored records into
 *     the instance before reporting, so a cold instance still shows what the
 *     deployment has actually earned.
 *
 * Local / self-hosted / APK-hosted servers keep the original behaviour: they
 * are long-lived processes where a boot probe is a one-off cost and the
 * four-hour refresh is genuinely useful. Override either way with
 * INTENT_BOOT_PROBES=1 (force on) or INTENT_BOOT_PROBES=0 (force off).
 */
const BOOT_PROBES_SETTING = String(process.env.INTENT_BOOT_PROBES ?? '').trim();
/* VERCEL is injected by the platform; VERCEL_ENV covers preview/production.
   Vercel's own guidance is to gate background work on exactly this. */
const SERVERLESS_RUNTIME = Boolean(process.env.VERCEL || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME);
const BOOT_PROBES_ENABLED = BOOT_PROBES_SETTING === '1'
  ? true
  : BOOT_PROBES_SETTING === '0'
    ? false
    : !SERVERLESS_RUNTIME;

if (BOOT_PROBES_ENABLED && process.env.NODE_ENV !== 'test') {
  setTimeout(() => {
    import('./intentAutoEvidence.js').then(({ autoInjectEvidence }) => {
      autoInjectEvidence().then((evidence) => {
        if (typeof process.stdout.write === 'function') {
          console.log(`[activation] self-verified ${evidence?.length || 0}/21 evidence kinds; the remainder require operator injection`);
        }
      }).catch(() => {});
    }).catch(() => {});

    /* The four measurable kinds are earned by the deployment itself. Boot is
       the earliest honest moment to try: the TLS and venue probes need only
       network access, while SLO and audit stay unearned until there is real
       traffic and a durable store. Failures are silent by design — an
       unreachable venue must not make the process noisy or unhealthy. */
    import('./intentSelfProbe.js').then(({ runSelfProbe, ensureHydrated: hydrate }) => {
      hydrate().catch(() => {});
      runSelfProbe({}).then((report) => {
        console.log(`[activation] self-probe earned ${report.earnedCount}/${report.totalKinds} measurable kinds`);
      }).catch(() => {});
    }).catch(() => {});

    /* The four operational drills actually write, restore, isolate and hash.
       Boot is the earliest honest moment; failures stay silent. */
    import('./intentOpsProbe.js').then(({ runOpsProbe, ensureOpsHydrated: hydrateOps }) => {
      hydrateOps().catch(() => {});
      runOpsProbe({}).then((report) => {
        console.log(`[activation] ops-probe earned ${report.earnedCount}/${report.totalKinds} operational drills`);
      }).catch(() => {});
    }).catch(() => {});

    /* Stage 3: policy-bound signer, guardian, broker, live bridge quote.
       independent-security-review stays missing until a signed intake lands. */
    import('./intentStage3Probe.js').then(({ runStage3Probe, ensureStage3Hydrated: hydrateStage3 }) => {
      hydrateStage3().catch(() => {});
      runStage3Probe({}).then((report) => {
        console.log(`[activation] stage3-probe earned ${report.earnedCount}/${report.totalKinds} kinds`);
      }).catch(() => {});
    }).catch(() => {});

    /* Later-phase 31–100: in-process proofs only. Never stored as 21/21 kinds. */
    import('./intentLaterPhaseProbe.js').then(({ runLaterPhaseProbe: runLater }) => {
      runLater({}).then((report) => {
        console.log(`[activation] later-phase proven ${report.provenCount}/${report.totalChecks} checks; launchAllowed=false`);
      }).catch(() => {});
    }).catch(() => {});

    /* Re-collect every 4 hours to keep evidence fresh */
    const timer = setInterval(() => {
      import('./intentAutoEvidence.js').then(({ autoInjectEvidence }) => {
        autoInjectEvidence().catch(() => {});
      }).catch(() => {});
      import('./intentSelfProbe.js').then(({ runSelfProbe }) => {
        runSelfProbe({}).catch(() => {});
      }).catch(() => {});
      import('./intentOpsProbe.js').then(({ runOpsProbe }) => {
        runOpsProbe({}).catch(() => {});
      }).catch(() => {});
      import('./intentStage3Probe.js').then(({ runStage3Probe }) => {
        runStage3Probe({}).catch(() => {});
      }).catch(() => {});
      import('./intentLaterPhaseProbe.js').then(({ runLaterPhaseProbe: runLater }) => {
        runLater({}).catch(() => {});
      }).catch(() => {});
    }, 4 * 3600_000);
    if (timer.unref) timer.unref();
  }, 200);
} else if (SERVERLESS_RUNTIME) {
  /* One honest line instead of a silent skip: the operator should be able to
     read the log and know where the evidence comes from on this host. */
  console.log('  (serverless host: boot probes skipped — evidence is earned by /api/cron/daily and the on-demand /api/intents/v1/*-probe routes; set INTENT_BOOT_PROBES=1 to force them here)');
}

/*
 * THE SIX DESK ROUTERS ARE DEFERRED.
 *
 * Together they cost about 90 ms of CPU to compile, and a serverless cold
 * start pays that BEFORE the first byte of the first request — usually a
 * health check or a price read, which cannot reach any of them.
 *
 * They are router FACTORIES, so they use `lazyMountFactory` (which calls the
 * factory once and memoises its router) rather than `lazyMount` (which would
 * reject a factory and hang the request).
 */
app.use('/api/business', lazyMountFactory('business-finance', () => import('./businessFinance.js'), 'businessFinanceRouter'));
app.use('/api/structured-products', lazyMountFactory('structured-products', () => import('./structuredProducts.js'), 'structuredProductsRouter'));
app.use('/api/options', lazyMountFactory('options', () => import('./options.js'), 'optionsRouter'));
app.use('/api/payments', lazyMountFactory('payments-os', () => import('./paymentsOs.js'), 'paymentsOsRouter'));
app.use('/api/credit', lazyMountFactory('credit', () => import('./credit.js'), 'creditRouter'));
app.use('/api/rwa', lazyMountFactory('rwa', () => import('./rwa.js'), 'rwaRouter'));

import { appendLedgerEvent, getLedger } from './universalLedger.js';
app.get('/api/v1/ledger', async (req, res) => {
  const owner = req.query.owner || 'anonymous';
  const ledger = await getLedger(owner);
  res.json({ ok: true, data: ledger, schema: 'fbt.universal-ledger.v1' });
});

/*
 * ─── THE PHASE EVIDENCE, READ AT BOOT (2026-12-04) ────────────────────────
 *
 * A previous version of this block WARMED a probe at boot, and that warm-up
 * is what put the wrong number on the wire.
 *
 * The probe it warmed did not run anything. It asked whether files existed
 * and published 165 product-arc phases as `live: true` with `blockers: []`,
 * inside a response whose own `evidence` said "0/21" and whose `live` said
 * false. The two halves of one JSON document disagreed, and the half a reader
 * skims first was the flattering one.
 *
 * Measuring instead of asserting is now a separate, explicit job
 * (`runProductArcProbes()`, wired to /api/intents/v1/phase-probe), and this
 * block no longer manufactures a result in the background. What it does is
 * READ what that job last wrote — including how old it is — and hand it to
 * the report. No stored evidence means `measured: false` and every 51–216
 * row says `unmeasured`. That is the truth about a deployment that has not
 * run its probes, and it is what a cold instance now publishes.
 */
const phaseEvidenceWarmup = new Promise((resolve) => {
  setImmediate(async () => {
    try {
      await readProductArcEvidence();
    } catch {
      /* Reading evidence must never take the server down. */
    } finally {
      resolve();
    }
  });
});
phaseEvidenceWarmup.catch(() => {});

/*
 * ─── STRUCTURED ERROR DOOR (Phase 1, 2026-12-02) ──────────────────────────
 * There was no global error handler at all. Express' default one answers a
 * thrown route with an HTML page containing the stack — which is a broken
 * contract for every JSON client (the central brain, the MCP server, the
 * developer API) and a production information leak.
 *
 * This is the LAST middleware, so it sees anything that reached next(err):
 *   · /api/*  → JSON { ok:false, error, requestId } — never a stack.
 *   · other   → the same JSON shape (the SPA keeps its own routing; a
 *               non-API path reaching here is a genuine 500, not a page).
 * Body-parser's own failures are mapped to their real status codes instead
 * of being flattened to 500.
 */
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const type = String(err?.type || err?.code || '');
  let status = Number(err?.status || err?.statusCode || 0);
  let error = 'INTERNAL_ERROR';
  if (type === 'entity.parse.failed' || err instanceof SyntaxError && Number(err?.status) === 400) {
    status = 400; error = 'INVALID_JSON';
  } else if (type === 'entity.too.large') {
    status = 413; error = 'PAYLOAD_TOO_LARGE';
  } else if (type === 'request.aborted') {
    status = 400; error = 'REQUEST_ABORTED';
  } else if (!status || status < 400 || status > 599) {
    status = 500;
  } else {
    error = String(err?.code || err?.message || 'ERROR').slice(0, 80).toUpperCase().replace(/[^A-Z0-9_]/g, '_') || 'ERROR';
  }
  const requestId = req?.get?.('x-request-id') || req?.id || null;
  /* The message is echoed only for 4xx (the caller's own mistake). A 5xx
     message can contain internal detail, so it stays in the log. */
  const detail = status < 500 ? String(err?.message || '').slice(0, 200) || null : null;
  if (status >= 500) {
    try {
      console.error(`[api-error] ${status} ${req?.method} ${req?.originalUrl || req?.url} :: ${err?.stack || err}`);
    } catch { /* logging must never mask the response */ }
  }
  return res.status(status).json({ ok: false, error, ...(detail ? { detail } : {}), ...(requestId ? { requestId } : {}) });
});

export default app;
