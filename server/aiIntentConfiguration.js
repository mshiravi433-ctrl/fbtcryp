/** Auditable local-safe profile. Pure inspection: no network, key echo or evidence injection.
 * This is configuration, NOT a claim about live model quality or production readiness.
 */
import { FREE_LLM_PROFILE, FREE_LLM_PROVIDERS, freeLlmSettings } from './aiFreeModelPolicy.js';
export const AI_INTENT_PROFILE = 'local-safe-v1';
export const AI_INTENT_SETTINGS = Object.freeze({
  FBT_AI_RUNTIME_PROFILE: 'local-safe-v1',
  FBT_AI_PROVIDERS: 'internal',
  AI_PRIMARY_PROVIDER: 'internal',
  FBT_AI_INTELLIGENCE: 'max',
  KILO_FREE_ANONYMOUS: '0',
  AI_ORCHESTRATOR: '1',
  AI_LOCAL_FIRST_GATE: '1',
  AI_ORCH_VECTOR: 'local',
  AI_ORCH_VECTOR_DIM: '256',
  FBT_VECTOR_DIM: '256',
  FBT_EMBEDDING_MODE: 'local',
  AI_ORCH_DEADLINE_MS: '14000',
  AI_ORCH_CHAT_DEADLINE_MS: '8000',
  AI_ORCH_GATHER_SHARE: '0.42',
  AI_ORCH_SEAT_TOKENS: '620',
  AI_ORCH_SEAT_TIMEOUT_MS: '9000',
  AI_CENTRAL_CONCURRENCY: '4',
  AI_CENTRAL_PROVIDER_CONCURRENCY: '2',
  AI_CENTRAL_QUEUE_LIMIT: '16',
  AI_CENTRAL_QUEUE_WAIT_MS: '750',
  AI_CENTRAL_DEADLINE_MS: '45000',
  AI_RATE_LIMIT: '10',
  AI_PLUGIN_ATTACH: 'false',
  AGENT_HUB_PAID_TASKS_ENABLED: 'false',
  INTENT_BOOT_PROBES: '0',
  INTENT_AI_SANDBOX_EVIDENCE: '0',
  VITE_INTENT_BROADCAST_ENABLED: 'false',
  VITE_ENABLE_AI_TRADE: 'false',
  AI_APPROVAL_TTL_MS: '600000',
  STORE_EPHEMERAL_TTL_MS: '2592000000',
  AI_MEMORY_WRITE_WAIT_MS: '700',
  LEARNING_ENABLED: '0',
  OPIK_ENABLED: 'false',
  OPIK_CAPTURE_PROMPTS: 'false',
  MEMWAL_ENABLED: '0',
  MEMWAL_PROVIDER: 'off',
  MISSION_CONTROL_ENABLED: '1'
});

export const AI_INTENT_SECRET_KEYS = Object.freeze(['MISSION_CONTROL_SECRET', 'AI_APPROVAL_SECRET', 'CRON_SECRET']);
const strong = value => typeof value === 'string' && value.length >= 32;
const durablePath = value => Boolean(value && value !== ':memory:');

export function aiIntentSettingsFor(env = {}) {
  const profile = env.FBT_AI_RUNTIME_PROFILE || AI_INTENT_PROFILE;
  return profile === FREE_LLM_PROFILE && FREE_LLM_PROVIDERS[env.FBT_AI_FREE_PROVIDER]
    ? { ...AI_INTENT_SETTINGS, ...freeLlmSettings(env.FBT_AI_FREE_PROVIDER) } : AI_INTENT_SETTINGS;
}
export function inspectAiIntentConfiguration(env = {}) {
  const free = env.FBT_AI_RUNTIME_PROFILE === FREE_LLM_PROFILE;
  const provider = FREE_LLM_PROVIDERS[env.FBT_AI_FREE_PROVIDER];
  // Never serialize env values: even an invalid flag could contain a pasted secret.
  const checks = Object.entries(aiIntentSettingsFor(env)).map(([id, expected]) => ({
    id, ok: env[id] === expected, code: env[id] === expected ? 'OK' : 'PROFILE_SETTING_MISMATCH'
  }));
  for (const id of AI_INTENT_SECRET_KEYS) checks.push({ id, ok: strong(env[id]), code: strong(env[id]) ? 'OK' : 'STRONG_SERVER_SECRET_REQUIRED' });
  for (const id of ['FBT_BRAIN_DB', 'MISSION_CONTROL_DB', 'INTENT_AI_DB']) checks.push({ id, ok: durablePath(env[id]), code: durablePath(env[id]) ? 'OK' : 'DURABLE_PATH_REQUIRED' });
  if (free) checks.push({ id: 'freeProviderKey', ok: Boolean(provider && env[provider.key]), code: provider && env[provider.key] ? 'OK' : 'FREE_PROVIDER_SERVER_KEY_REQUIRED' });
  const noProxy = !env.MISSION_CONTROL_UPSTREAM_URL;
  checks.push({ id: 'singleLocalTaskOwner', ok: noProxy, code: noProxy ? 'OK' : 'LOCAL_PROFILE_CONFLICTS_WITH_REMOTE_WORKER' });
  const noProbeScope = !env.PRODUCT_ARC_PROBE_SCOPE;
  checks.push({ id: 'realStoreNamespace', ok: noProbeScope, code: noProbeScope ? 'OK' : 'PROBE_SCOPE_MUST_NOT_BE_RUNTIME_CONFIG' });
  const noClientSecrets = !Object.entries(env).some(([key, value]) => /^VITE_.*(?:SECRET|PRIVATE_KEY|API_KEY|ACCESS_TOKEN)$/.test(key) && Boolean(value));
  checks.push({ id: 'serverSecretsOnly', ok: noClientSecrets, code: noClientSecrets ? 'OK' : 'REVIEW_BROWSER_EXPOSED_CREDENTIALS' });
  const ok = checks.every(c => c.ok);
  return {
    schema: 'fbt.ai-intent.configuration.v1', profile: free ? FREE_LLM_PROFILE : AI_INTENT_PROFILE, scope: 'local-offline', ok, checks,
    dimensions: {
      centralBrain: { state: 'configured-not-runtime-verified', independentOfIntentOs: true },
      taskEngine: { state: 'configured-not-runtime-verified', storage: 'sqlite', singleSnapshotWriterRequired: true },
      intentOs: { state: 'configured', mode: 'analysis-and-plan', grantsExecutionAuthority: false },
      languageModels: { state: free ? 'configured-live-check-required' : env.FBT_AI_PROVIDERS === 'internal' ? 'limited' : 'review-required', engine: free ? 'external-free-llm-with-internal-fallback' : env.FBT_AI_PROVIDERS === 'internal' ? 'internal-deterministic' : 'not-verified', neuralModelAvailable: env.FBT_AI_PROVIDERS === 'internal' ? false : null, reason: free ? 'LIVE_INFERENCE_NOT_VERIFIED' : env.FBT_AI_PROVIDERS === 'internal' ? 'EXTERNAL_MODELS_DISABLED_BY_PROFILE' : 'LOCAL_PROFILE_NOT_ENFORCED' },
      orchestration: { state: env.AI_ORCHESTRATOR === '1' ? 'configured' : 'disabled', multiProviderInferenceVerified: false },
      embeddingsAndRetrieval: { state: 'local-only', remoteVectorVerified: false, neuralEmbeddingVerified: false },
      personalMemory: { state: 'consent-required', defaultOptIn: false, store: 'brain-sqlite', deletionScope: 'governed-smart-memory-only' },
      legacyIntentMemory: { state: env.INTENT_AI_DB ? 'sqlite-configured-runtime-check-required' : env.BLOB_READ_WRITE_TOKEN || (env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN) ? 'remote-config-present-unverified' : 'volatile', sharedWithGovernedMemory: false },
      learning: { state: 'offline-evaluation-and-shadow-only', legacyRemoteTrainingEnabled: env.LEARNING_ENABLED !== '0', livePredictiveSkillVerified: false },
      research: { state: 'registered-protocols-only', syntheticDevelopmentCases: true, independentHoldoutVerified: false },
      marketData: { state: 'live-unverified', trustClientBalances: false },
      financialExecution: { state: 'disabled-by-profile', walletAuthorizationGranted: false, signingVerified: false, broadcastVerified: false },
      intentNetworkEvidence: { state: 'operator-evidence-required', sandboxSelfAttestationEnabled: env.INTENT_AI_SANDBOX_EVIDENCE !== '0' },
      telemetry: { state: env.OPIK_ENABLED === 'false' ? 'external-tracing-disabled' : 'review-required', promptCaptureEnabled: env.OPIK_CAPTURE_PROMPTS !== 'false' },
      deployment: { state: 'host-verification-required', portChanged: false, volumeSurvivalVerified: false, backupRestoreVerified: false }
    },
    liveProvidersVerified: false, productionVerified: false,
    limits: ['internal-engine-is-not-a-neural-llm', 'configuration-is-not-runtime-evidence', 'legacy-summary-consent-is-separate-from-smart-memory', 'frontend-flags-require-rebuild', 'not-a-global-financial-kill-switch'],
    externalVerificationRequired: ['authorized-provider-and-live-quality-check', 'independent-market-data-and-prediction-evaluation', 'intent-operator-evidence', 'host-persistent-volume-and-backup-restore', 'separately-authorized-bounded-wallet-rehearsal']
  };
}
