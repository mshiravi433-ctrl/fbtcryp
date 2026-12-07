/**
 * ADMIN MINER ROUTES — فقط مدیر، و فقط کار محاسباتی
 * ===========================================================================
 * Mounted at `/api/admin/miner` (lazy, same pattern as the other admin routes).
 *
 *   GET  /status              وضعیت + واقعیت اتریوم + آدرس گیرندهٔ تنظیم‌شده
 *   POST /start               شروع یک session کراندار (ms/hashes)
 *   GET  /session/:id         مشاهدهٔ پیشرفت یک session
 *   POST /session/:id/stop    توقف
 *   GET  /session/:id/receipt رسید قابل‌ممیزی (ETH = 0 و دلیلش)
 *   GET  /frontier            جدول ۵ ارز + برندهٔ CPU (فقط خواندن، بدون اجرا)
 *
 * ─── AUTH ──────────────────────────────────────────────────────────────────
 * همان قرارداد بقیهٔ مسیرهای مدیر: `CRON_SECRET` از
 * `Authorization: Bearer …` یا `x-cron-secret` یا `?key=`.
 *
 * FAIL CLOSED: اگر `CRON_SECRET` تنظیم نشده باشد هیچ‌چیز اجرا نمی‌شود
 * (`503 ADMIN_DISABLED`)، نه این‌که پیش‌فرض باز باشد. همین‌جا هم
 * `FBT_ADMIN_PAYOUT_ADDRESS` باید checksum معتبر داشته باشد وگرنه
 * `/start` با `PAYOUT_NOT_CONFIGURED` رد می‌شود — ما آدرس را هاردکد نمی‌کنیم
 * تا هیچ commitی نتواند گیرندهٔ پاداش را عوض کند.
 */

import { Router } from 'express';
import { adminGate } from './adminMinerGate.js';
import { miningFrontier } from './miningFrontier.js';
import {
  MINER_LIMITS,
  __resetAdminMiner,
  configuredPayoutAddress,
  getMinerSession,
  minerReceipt,
  minerStatus,
  startAdminMining,
  stopMinerSession
} from './adminMiner.js';

export const ADMIN_MINER_ROUTES_SCHEMA = 'fbt.admin.miner.routes.v1';
export { adminGate, providedAdminSecret } from './adminMinerGate.js';

const wrap = (handler) => async (req, res) => {
  try {
    const out = await handler(req, res);
    if (!res.headersSent && out !== undefined) res.json(out);
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({
        ok: false,
        schema: ADMIN_MINER_ROUTES_SCHEMA,
        error: 'MINER_ROUTE_FAILED',
        detail: String(err?.message || err).slice(0, 160)
      });
    }
  }
};

/** Middleware: هیچ مسیری بدون کلید مدیر حتی به کد ماینر نمی‌رسد. */
export const requireAdmin = (req, res, next) => {
  const gate = adminGate(req);
  if (!gate.allowed) {
    /* هیچ IP و هیچ شناسه‌ای ذخیره نمی‌شود؛ فقط کد خطا. */
    return res.status(gate.status).json(gate.body);
  }
  return next();
};

export function createAdminMinerRouter({ reset = false } = {}) {
  if (reset) __resetAdminMiner();
  const router = Router();
  router.use(requireAdmin);

  router.get('/status', wrap(() => minerStatus()));

  router.post('/start', wrap((req) => {
    const payout = configuredPayoutAddress();
    if (!payout.configured) {
      return {
        ok: false,
        schema: ADMIN_MINER_ROUTES_SCHEMA,
        error: 'PAYOUT_NOT_CONFIGURED',
        reason: payout.reason,
        hint: 'FBT_ADMIN_PAYOUT_ADDRESS را با آدرس EVM معتبر (checksum درست) تنظیم کن.'
      };
    }
    const out = startAdminMining({
      sessionId: String(req.body?.sessionId || '').slice(0, 40) || undefined,
      targetMs: Number(req.body?.targetMs) || undefined,
      maxHashes: Number(req.body?.maxHashes) || undefined,
      difficulty: Number(req.body?.difficulty) || 1
    });
    return {
      ok: true,
      schema: ADMIN_MINER_ROUTES_SCHEMA,
      payout,
      session: out.snapshot,
      receipt: out.receipt,
      honestNote: 'این اجرا کار واقعی هش می‌کند؛ «درآمد» آن صفر است چون اتریوم PoS است.'
    };
  }));

  router.get('/session/:id', wrap((req) => {
    const s = getMinerSession(req.params.id);
    return s
      ? { ok: true, schema: ADMIN_MINER_ROUTES_SCHEMA, session: s }
      : { ok: false, schema: ADMIN_MINER_ROUTES_SCHEMA, error: 'SESSION_NOT_FOUND' };
  }));

  router.post('/session/:id/stop', wrap((req) => {
    const s = stopMinerSession(req.params.id);
    return s
      ? { ok: true, schema: ADMIN_MINER_ROUTES_SCHEMA, session: s }
      : { ok: false, schema: ADMIN_MINER_ROUTES_SCHEMA, error: 'SESSION_NOT_FOUND' };
  }));

  router.get('/session/:id/receipt', wrap((req) => {
    const s = getMinerSession(req.params.id);
    if (!s) return { ok: false, schema: ADMIN_MINER_ROUTES_SCHEMA, error: 'SESSION_NOT_FOUND' };
    return { ok: true, schema: ADMIN_MINER_ROUTES_SCHEMA, receipt: minerReceipt(s) };
  }));

  router.get('/limits', wrap(() => ({ ok: true, schema: ADMIN_MINER_ROUTES_SCHEMA, limits: MINER_LIMITS })));

  /*
   * خواندنِ خالص: همین جدولی که `npm run frontier` چاپ می‌کند، بدون هش،
   * بدون شبکه، بدون تغییر هیچ حالتی. `?kwh=` همان ورودی برق است.
   */
  router.get('/frontier', wrap((req) => {
    const kwh = Number(req.query?.kwh);
    const overrides = Number.isFinite(kwh) && kwh >= 0 ? { electricityUsdPerKwh: kwh } : {};
    return { ok: true, schema: ADMIN_MINER_ROUTES_SCHEMA, frontier: miningFrontier(overrides) };
  }));

  return router;
}

export default createAdminMinerRouter;
