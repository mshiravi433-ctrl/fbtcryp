/** Local operational assessment only. No HTTP checks, model calls, or trading.
 * An open SQLite file is not proof that the hosting volume survives deploys.
 */
export function assessBrainReadiness({ persistence = {}, autonomy = {} } = {}) {
  const worker = autonomy.worker || {};
  const checks = {
    durableMemory: persistence.durable === true && !persistence.error,
    durableTaskStore: autonomy.enabled === true && autonomy.durable === true,
    workerHealthy: worker.running === true && !worker.lastError,
    schedulerActive: worker.schedulerActive === true,
    ownerNotStopped: autonomy.emergencyStop !== true,
    systemNotStopped: autonomy.globalStop !== true,
  };
  const codes = {
    durableMemory: 'DURABLE_MEMORY_UNAVAILABLE', durableTaskStore: 'DURABLE_TASK_STORE_UNAVAILABLE',
    workerHealthy: 'WORKER_NOT_HEALTHY', schedulerActive: 'AUTONOMOUS_SCHEDULER_NOT_RUNNING',
    ownerNotStopped: 'OWNER_EMERGENCY_STOP', systemNotStopped: 'SYSTEM_EMERGENCY_STOP',
  };
  return {
    schema: 'fbt.brain.readiness.v1', scope: 'local-runtime',
    localReady: Object.values(checks).every(Boolean), checks,
    blockers: Object.entries(checks).filter(([, ok]) => !ok).map(([key]) => codes[key]),
    // These cannot be inferred from env flags, a heartbeat, or an offline test.
    productionVerified: false, liveProvidersVerified: false,
    externalVerificationRequired: ['persistent-volume-across-deploy', 'backup-and-restore', 'live-provider-quality'],
    financialAuthority: { canSign: false, canMoveFunds: false },
  };
}
