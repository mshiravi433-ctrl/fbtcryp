/** Small standalone Brain + task API; no bot, market pollers or signer. */
import express from 'express';
import { createAiIntentReadinessHandler } from '../aiIntentReadiness.js';
import { createFbtBrain } from '../fbtBrain.js';
import { createFbtBrainRouter } from '../fbtBrainRouter.js';
import { brainPersistenceStatus } from '../brainSnapshotRuntime.js';
export function createWorkerHttpApp({ control, env = process.env, memoryStatus = brainPersistenceStatus }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));
  const health = (_req, res) => {
    const worker = control.runtime.status();
    const memory = memoryStatus();
    const ok = control.enabled === true && control.store.durable === true && memory.durable === true
      && !memory.error && worker.running === true && worker.schedulerActive === true && !worker.lastError;
    // Public health must never expose owner, mission/task IDs or queue contents.
    res.status(ok ? 200 : 503).set('Cache-Control', 'no-store').json({
      ok, service: 'FBT Brain and autonomous task API', scope: 'local-runtime',
      worker: { running: worker.running === true, schedulerActive: worker.schedulerActive === true,
        error: worker.lastError ? 'WORKER_NOT_HEALTHY' : null },
      durableTaskStore: control.store.durable === true, durableMemory: memory.durable === true && !memory.error,
      financialSigningEnabled: false, liveProvidersVerified: false, productionVerified: false
    });
  };
  app.get('/', health);
  app.get('/healthz', health);
  app.get('/api/ai/readiness', createAiIntentReadinessHandler({ env, getControl: async () => control, memoryStatus }));
  app.use('/api/v1/missions', control.router);
  app.use('/api/fbt-brain', createFbtBrainRouter({ brain: createFbtBrain({ tasks: async () => control }), env }));
  return app;
}
