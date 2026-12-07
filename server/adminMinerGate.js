/**
 * ADMIN MINER GATE — دروازهٔ مدیر، بدون express
 * ===========================================================================
 * عمداً از `express` جدا شد تا:
 *   · تست آن به نصب کل وابستگی‌ها نیاز نداشته باشد (کل تست‌های کوانتومی پروژه
 *     std-lib هستند و همین‌طور می‌مانند)
 *   · منطق امنیتی یک جا باشد و روتر فقط آن را صدا بزند
 *
 * قواعد:
 *   · FAIL CLOSED: بدون `CRON_SECRET` هیچ‌چیز مجاز نیست (503 ADMIN_DISABLED)
 *   · مقایسهٔ ثابت‌زمان و طول‌محور (timing-safe)
 *   · پذیرش کلید از هر سه مسیر موجود پروژه: Bearer، x-cron-secret، ?key=
 *   · هیچ IP و هیچ شناسهٔ کاربری ذخیره نمی‌شود
 */

import { timingSafeEqual } from 'node:crypto';

export const ADMIN_GATE_SCHEMA = 'fbt.admin.gate.v1';

export function providedAdminSecret(req) {
  const fromAuth = typeof req?.get === 'function'
    ? req.get('authorization')
    : req?.headers?.authorization;
  return String(
    String(fromAuth || '').replace(/^Bearer\s+/i, '') ||
    (typeof req?.get === 'function' ? req.get('x-cron-secret') : req?.headers?.['x-cron-secret']) ||
    req?.query?.key ||
    ''
  );
}

export function timingSafeEqualStr(a, b) {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

/**
 * نتیجهٔ دروازه. `status` عمداً اینجاست تا روتر دقیقاً همان کد HTTP را بدهد
 * و هیچ مسیری با «شاید» رد نشود.
 */
export function adminGate(req, env = process.env) {
  const secret = String(env.CRON_SECRET || '');
  if (!secret) {
    return {
      allowed: false,
      code: 'ADMIN_DISABLED',
      status: 503,
      body: {
        ok: false,
        schema: ADMIN_GATE_SCHEMA,
        error: 'ADMIN_DISABLED',
        hint: 'CRON_SECRET تنظیم نشده است؛ مسیرهای مدیر به‌صورت بسته (fail-closed) کار می‌کنند.'
      }
    };
  }
  if (!timingSafeEqualStr(providedAdminSecret(req), secret)) {
    return {
      allowed: false,
      code: 'ADMIN_KEY_REQUIRED',
      status: 403,
      body: {
        ok: false,
        schema: ADMIN_GATE_SCHEMA,
        error: 'ADMIN_KEY_REQUIRED',
        hint: 'کلید مدیر لازم است: Authorization: Bearer <CRON_SECRET> یا x-cron-secret.'
      }
    };
  }
  return { allowed: true, code: 'OK', status: 200, body: null };
}

/** سازگاری با نام قبلی در تست‌ها. */
export const adminMinerAllowed = adminGate;
