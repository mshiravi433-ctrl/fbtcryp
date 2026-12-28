/** Lightweight host for canonical public market reads; no financial authority. */
import express from 'express';
import cors from 'cors';
import { cpuMeter } from './cpuMeter.js';
import { sloMeterMiddleware } from './intentSloMeter.js';
import { corsOptions } from './security/edgePolicy.js';
import { normalizeBotToken, telegramAuth } from './telegramAuth.js';
import { apiRateLimit } from './apiRateLimit.js';
import { registerMarketReadRoutes } from './marketReadRoutes.js';

export function createMarketReadApp({ providers } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.use(sloMeterMiddleware());
  app.use(cpuMeter);
  app.use(cors(corsOptions()));
  app.use((req, res, next) => {
    res.set('x-fbt-api-surface', 'market-read');
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    res.set('allow', 'GET, HEAD, OPTIONS');
    res.set('cache-control', 'no-store');
    return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
  });
  app.use(telegramAuth(normalizeBotToken(process.env.TELEGRAM_BOT_TOKEN)));
  app.use('/api', apiRateLimit);
  registerMarketReadRoutes(app, { providers });
  app.use((_req, res) => res.status(404).set('cache-control', 'no-store').json({ error: 'NOT_FOUND' }));
  return app;
}
