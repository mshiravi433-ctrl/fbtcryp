/** Public, sanitized, passive readiness: never starts work or calls a provider. */
import { inspectAiIntentConfiguration } from './aiIntentConfiguration.js';
import { brainPersistenceStatus } from './brainSnapshotRuntime.js';
import { intentAiPersistenceStatus } from './intentAiPersistenceRuntime.js';

export function createAiIntentReadinessHandler({ env = process.env, getControl, memoryStatus = brainPersistenceStatus, legacyStatus = intentAiPersistenceStatus, surface = 'api-only' } = {}) {
  return async (_req, res) => {
    const report = inspectAiIntentConfiguration(env);
    let running = false, schedulerActive = false, taskStoreDurable = false, workerHealthy = false, memoryDurable = false;
    try {
      const control = await getControl();
      const worker = control.runtime.status();
      const memory = memoryStatus();
      running = control.enabled === true && worker.running === true;
      schedulerActive = worker.schedulerActive === true;
      taskStoreDurable = control.store.durable === true;
      workerHealthy = !worker.lastError;
      memoryDurable = memory.durable === true && !memory.error;
    } catch { /* expose booleans, not filesystem paths, IDs or raw exceptions */ }
    const legacy = legacyStatus();
    const legacyMemoryDurable = legacy.durable === true && !legacy.error;
    report.dimensions.legacyIntentMemory = { ...report.dimensions.legacyIntentMemory, state: legacyMemoryDurable ? 'sqlite-runtime-available' : 'storage-unavailable', defaultOptIn: false, workflowStorageIsNotFinancialAuthority: true };
    const localReady = (!env.INTENT_AI_DB || legacyMemoryDurable) && report.ok && running && schedulerActive && taskStoreDurable && workerHealthy && memoryDurable;
    res.status(localReady ? 200 : 503).set('Cache-Control', 'no-store').json({
      ...report, schema: 'fbt.ai-intent.runtime-readiness.v1', ok: localReady,
      configurationOk: report.ok, localReady, surface,
      runtime: { running, schedulerActive, taskStoreDurable, workerHealthy, memoryDurable, legacyMemoryDurable },
      // Do not change the configuration-only dimensions into production/live evidence.
      runtimeVerifiedDimensions: localReady ? ['centralBrain.persistence', 'taskEngine.scheduler', 'taskEngine.persistence'] : [],
      frontendBuildVerified: false, independentLiveEvaluationVerified: false
    });
  };
}
