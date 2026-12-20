/** Independent HTTP consumer of FBT Brain. No dependency on Intent OS. */
import { Router } from 'express';
import { getFbtBrain } from './fbtBrain.js';
import { ownerIdentity } from './missionControl/core.js';

export function createFbtBrainRouter({ brain = getFbtBrain(), env = process.env } = {}) {
  const router = Router(), hits = new Map();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    try {
      req.brainOwner = ownerIdentity({ device: req.get('x-fbt-mission-device'), telegramId: req.tgUser?.id, secret: env.MISSION_CONTROL_SECRET });
      if (req.method !== 'GET') {
        const at = Date.now();
        for (const [key, value] of hits) if (value.until <= at) hits.delete(key);
        let row = hits.get(req.brainOwner);
        if (!row) { if (hits.size >= 5000) return res.status(429).json({ ok: false, code: 'RATE_LIMITED' }); row = { n: 0, until: at + 60000 }; hits.set(req.brainOwner, row); }
        if (++row.n > 20) return res.status(429).json({ ok: false, code: 'RATE_LIMITED' });
      }
      next();
    } catch (e) { next(e); }
  });
  const wrap = fn => async (req, res, next) => { try { res.json(await fn(req)); } catch (e) { next(e); } };
  const message = req => { const m = String(req.body?.message || '').trim().slice(0, 1200); if (m.length < 2) throw Object.assign(new Error('MESSAGE_REQUIRED'), { code: 'MESSAGE_REQUIRED', status: 400 }); return m; };
  router.post('/work/turn', wrap(req => brain.workTurn({ owner: req.brainOwner, message: message(req), locale: req.body?.locale, context: req.body?.context })));
  router.get('/work', wrap(req => brain.workList(req.brainOwner)));
  router.post('/work/preview', wrap(req => brain.previewWork({ owner: req.brainOwner, goal: req.body?.goal, locale: req.body?.locale })));
  router.post('/work', wrap(req => brain.startWork({ owner: req.brainOwner, goal: req.body?.goal, locale: req.body?.locale,
    planDigest: req.body?.planDigest, idempotencyKey: req.body?.idempotencyKey })));
  router.get('/status', wrap(req => brain.status(req.brainOwner)));
  router.post('/understand', wrap(req => brain.understand({ owner: req.brainOwner, message: message(req) })));
  router.post('/chat', wrap(req => brain.answer({ owner: req.brainOwner, message: message(req), sessionId: String(req.body?.sessionId || '').slice(0, 64), workId: typeof req.body?.workId === 'string' ? req.body.workId.slice(0, 100) : null, locale: req.body?.locale === 'en' ? 'en' : 'fa' })));
  router.post('/tasks', wrap(req => brain.assign({ owner: req.brainOwner, message: message(req), idempotencyKey: req.body?.idempotencyKey,
    input: req.body?.input || {}, permissions: req.body?.permissions || {}, schedule: req.body?.schedule || null })));
  router.post('/experiments', wrap(req => brain.experiment({ owner: req.brainOwner, protocolId: req.body?.protocolId, idempotencyKey: req.body?.idempotencyKey })));
  router.get('/tasks/:id', wrap(req => brain.task({ owner: req.brainOwner, id: req.params.id })));
  router.post('/tasks/:id/:action', wrap(req => brain.command({ owner: req.brainOwner, id: req.params.id, action: req.params.action,
    version: req.body?.version, planDigest: req.body?.planDigest, confirm: req.body?.confirm === true })));
  router.get('/memory/status', wrap(req => brain.memoryControl({ owner: req.brainOwner, action: 'status' })));
  router.get('/memory/profile', wrap(req => brain.memoryControl({ owner: req.brainOwner, action: 'profile' })));
  router.post('/memory/:action', wrap(req => brain.memoryControl({ owner: req.brainOwner, action: req.params.action, body: req.body || {} })));
  router.get('/learning', wrap(req => brain.learning(req.brainOwner)));
  router.use((e, _req, res, _next) => res.status(e.status || 500).json({ ok: false, code: e.code || 'FBT_BRAIN_UNAVAILABLE' }));
  return router;
}
