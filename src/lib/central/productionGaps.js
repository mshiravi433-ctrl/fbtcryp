/**
 * PRODUCTION GAPS — the single source of truth for what is NOT real
 * ===========================================================================
 * `docs/PRODUCTION_FEATURE_MATRIX.md` is a table a human maintains. This file
 * is the same facts in a form the APP can read, so a screen can state its own
 * limitation instead of relying on a doc nobody opens at runtime.
 *
 * ─── WHY THIS IS NOT A TEST FIXTURE ─────────────────────────────────────────
 * It ships: the Business screen imports it to decide whether to show a
 * capability notice, and the central brain reads it so it cannot promise a
 * feature the app has not built. A test that imports the same table is not
 * duplicating it — it is checking that the table has not drifted away from the
 * evidence (the routes, the pages, the adapters).
 *
 * ─── THE RULE ───────────────────────────────────────────────────────────────
 * A feature is only `LIVE` when there is a code path that moves money or reads
 * real data. Everything else carries the reason it does not, in the user's
 * words. A vague promise of future work is not a reason; `PROVIDER_REQUIRED`
 * and `UI_ONLY` are.
 */

export const GAP_STATUS = Object.freeze({
  LIVE: 'LIVE',
  PARTIAL: 'PARTIAL',
  UI_ONLY: 'UI_ONLY',
  PROVIDER_REQUIRED: 'PROVIDER_REQUIRED',
  UNAVAILABLE: 'UNAVAILABLE'
});

/**
 * `status`      what it is today
 * `blocker`     why, in one machine-readable token
 * `userNotice`  what a screen must say when the user reaches it — null when
 *               there is a working path and no caveat is owed
 */
export const PRODUCTION_GAPS = Object.freeze({
  'business-finance': {
    status: GAP_STATUS.UI_ONLY,
    blocker: 'PROVIDER_REQUIRED',
    /* The enquiry desk is real: the form composes a real email to a real
       mailbox. What does not exist is a SETTLEMENT path — there is no invoice
       financing, no business credit line, no on-chain business account. Saying
       "the form works" would be true and misleading at once. */
    route: '/business',
    userNotice: {
      fa: 'میز درخواست تجاری فعال است و درخواست شما با ایمیل ارسال می‌شود. اما تسویهٔ مالی کسب‌وکار (فاکتور، اعتبار، حساب تجاری) هنوز فعال نیست.',
      en: 'The business enquiry desk is live — your request is sent by email. Business settlement (invoicing, credit, a business account) is not live yet.'
    }
  },
  payments: {
    status: GAP_STATUS.UNAVAILABLE,
    blocker: 'PROVIDER_REQUIRED',
    route: '/pay',
    userNotice: {
      fa: 'درگاه پرداخت هنوز ارائه‌دهنده ندارد؛ هیچ پرداختی از این صفحه انجام نمی‌شود.',
      en: 'The payments gateway has no provider yet; no payment is taken from this screen.'
    }
  },
  options: {
    status: GAP_STATUS.UNAVAILABLE,
    blocker: 'PROVIDER_REQUIRED',
    route: null,
    userNotice: null
  },
  'structured-products': {
    status: GAP_STATUS.UNAVAILABLE,
    blocker: 'PROVIDER_REQUIRED',
    route: null,
    userNotice: null
  },
  'invoice-finance': {
    status: GAP_STATUS.UNAVAILABLE,
    blocker: 'PROVIDER_REQUIRED',
    route: null,
    userNotice: null
  },
  credit: {
    status: GAP_STATUS.UNAVAILABLE,
    blocker: 'PROVIDER_REQUIRED',
    route: null,
    userNotice: null
  },
  'rwa-marketplace': {
    status: GAP_STATUS.PARTIAL,
    blocker: 'PROVIDER_REQUIRED',
    route: null,
    userNotice: null
  }
});

/**
 * What a screen should say, or null when there is nothing to disclose.
 * Deliberately returns null for LIVE/PARTIAL-with-no-route so the caller does
 * not have to branch on status itself — the decision lives here.
 */
export function gapNotice(featureId, { locale = 'fa' } = {}) {
  const gap = PRODUCTION_GAPS[featureId];
  if (!gap?.userNotice) return null;
  const lang = String(locale || 'fa').toLowerCase().startsWith('en') ? 'en' : 'fa';
  return {
    feature: featureId,
    status: gap.status,
    blocker: gap.blocker,
    text: gap.userNotice[lang]
  };
}

/** Features that must NOT be promised by the brain, with the reason. */
export function blockedFeatures() {
  return Object.entries(PRODUCTION_GAPS)
    .filter(([, g]) => g.status !== GAP_STATUS.LIVE)
    .map(([id, g]) => ({ id, status: g.status, blocker: g.blocker }));
}
