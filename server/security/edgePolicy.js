/**
 * FBT EDGE POLICY — the two guards the Phase 0 audit moved forward from Phase 7
 * ===========================================================================
 * The audit found two things about the public edge that were true of the code
 * and not yet true of the roadmap: rate limiting sat in Phase 7 (week 15) while
 * the exposure was live today, and `CORS_ORIGIN` defaulted to *reflective* —
 * `origin: true` echoes whatever Origin the caller sent.
 *
 * That combination is not a style problem. There are 376 public `/api/*` routes
 * behind providers that cost money (AI inference, LI.FI, Jupiter, RPC). A
 * reflective CORS default plus one global 120/min window per IP means:
 *
 *   · any page on the internet can drive our origin from a visitor's browser,
 *     and the browser will *hand us* the response — the visitor's IP pays for
 *     it, and our provider keys pay for it;
 *   · the single window is shared by every route, so one caller hammering the
 *     cheap `/api/health` spends the budget the expensive `/api/ai/*` needs,
 *     and a real user is throttled by a script they never ran.
 *
 * ─── WHAT THIS MODULE DOES, IN ONE SENTENCE EACH ──────────────────────────
 *
 *   corsOptions()      an allowlist. Reflective only when the operator has
 *                      explicitly asked for it (`CORS_ORIGIN=*`) or in a
 *                      non-production run. Preview deployments are allowed by
 *                      pattern because refusing them would break every PR
 *                      preview — which is the reason a strict CORS change
 *                      usually gets reverted.
 *
 *   routeBudget()      a per-group sliding window, so the cheap routes and the
 *                      money-burning routes stop sharing one bucket. Over the
 *                      limit answers 429 with `retry-after` and, crucially, a
 *                      JSON body — the chat renders it instead of a blank.
 *
 * ─── THE RULE THAT KEEPS THIS FROM BREAKING THINGS ────────────────────────
 * A request with **no Origin** is not a cross-origin request: it is curl, a
 * server-to-server call, a native app, or our own probes. Those are allowed
 * unconditionally. CORS is a *browser* protection; applying it to non-browser
 * callers would take the whole API down to fix a problem they do not have.
 */

/** The production web origins. Deliberately a literal list, not a regex: an
 *  allowlist that is computed is an allowlist that can compute the attacker. */
export const DEFAULT_ALLOWED_ORIGINS = Object.freeze([
  'https://fbtcryp.vercel.app',
  'https://fbtcryp-kkxi.vercel.app',
  'https://fbtcryp.com',
  'https://www.fbtcryp.com',
  'https://app.fbtcryp.com'
]);

/** Preview deployments (`<project>-<hash>-<team>.vercel.app`) must keep working,
 *  or every PR preview fails CORS and the change gets reverted. This is the one
 *  pattern we accept, and it is anchored to the project prefix. */
const PREVIEW_ORIGIN = /^https:\/\/fbtcryp[a-z0-9-]*\.vercel\.app$/i;

/** Local development. Only added when the process is NOT in production. */
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i;

export const CORS_POLICY_SCHEMA = 'fbt.cors-policy.v1';

/**
 * Read the operator's intent from the environment, without guessing.
 *
 *   unset            → allowlist (production) / permissive (non-production)
 *   `*`              → reflective. Explicit, so it is a decision, not a default.
 *   comma list       → exactly that list, plus the built-in production origins
 *                      (an operator listing their own domain should not have to
 *                      re-type the ones we shipped with).
 */
export function corsPolicy(env = process.env) {
  const raw = String(env.CORS_ORIGIN ?? '').trim();
  const isProd = String(env.NODE_ENV || '').toLowerCase() === 'production';
  if (raw === '*') {
    return { schema: CORS_POLICY_SCHEMA, mode: 'reflective', origins: [], reason: 'CORS_ORIGIN=* was set explicitly', isProd };
  }
  const listed = raw ? raw.split(',').map((s) => s.trim()).filter(Boolean) : [];
  const origins = [...new Set([...DEFAULT_ALLOWED_ORIGINS, ...listed])];
  return {
    schema: CORS_POLICY_SCHEMA,
    mode: 'allowlist',
    origins,
    /* Production is strict even with nothing configured; development stays
       permissive on purpose so a new contributor does not have to edit an env
       file to run the app. That asymmetry is the whole point. */
    allowLocal: !isProd,
    allowPreview: true,
    reason: listed.length ? 'CORS_ORIGIN listed' : 'built-in allowlist',
    isProd
  };
}

export function isOriginAllowed(origin, policy = corsPolicy()) {
  if (!origin) return true; // not a browser cross-origin request
  if (policy.mode === 'reflective') return true;
  const o = String(origin).trim().toLowerCase().replace(/\/+$/, '');
  if (policy.origins.some((x) => x.toLowerCase().replace(/\/+$/, '') === o)) return true;
  if (policy.allowPreview && PREVIEW_ORIGIN.test(o)) return true;
  if (policy.allowLocal && LOCAL_ORIGIN.test(o)) return true;
  return false;
}

/**
 * The object `cors()` consumes.
 *
 * The callback form is used rather than a `string[]`, because an array tells
 * `cors` to *reflect* any listed origin but say nothing about the others,
 * whereas we want an explicit decision — and a denial that is observable.
 */
export function corsOptions({ env = process.env, onDenied = null } = {}) {
  const policy = corsPolicy(env);
  return {
    origin(origin, callback) {
      if (isOriginAllowed(origin, policy)) return callback(null, true);
      if (typeof onDenied === 'function') {
        try { onDenied(origin); } catch { /* never let logging break the edge */ }
      }
      /* `false` — not an Error. An Error here makes `cors` turn a *denied
         header* into a 500, which is the wrong status and the wrong story: the
         request is not broken, it is simply not allowed to read the answer. */
      return callback(null, false);
    },
    credentials: true,
    /* The headers the app actually sends. Kept explicit so a browser that asks
       for an arbitrary one is refused rather than silently echoed. */
    allowedHeaders: [
      'content-type', 'authorization', 'x-fbt-device', 'x-telegram-init-data',
      'x-request-id', 'x-client-version', 'x-fbt-locale'
    ],
    exposedHeaders: ['retry-after', 'x-request-id'],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    maxAge: 600
  };
}

/* ─── Per-route budgets ───────────────────────────────────────────────────── */

/**
 * The route groups that cost money or write state, and what one caller may do
 * per minute in each. Chosen from measured reality, not taste:
 *
 *   ai      60/min — chat turns; a human typing and confirming does not reach this
 *   brain   30/min — mutating brain calls (GETs are free and excluded)
 *   tools  120/min — direct tool calls are reads, but each one costs RPC
 *   intent  30/min — the older central OS intent path, same work as brain
 *
 * Every value is overridable with `<GROUP>_ROUTE_BUDGET` and the whole feature
 * can be disabled with `ROUTE_BUDGETS=off` for a load test that needs to run
 * unthrottled.
 */
export const ROUTE_BUDGETS = Object.freeze({
  ai: 60,
  brain: 30,
  tools: 120,
  intent: 30,
  central: 30
});

export const ROUTE_BUDGET_SCHEMA = 'fbt.route-budget.v1';

const buckets = new Map(); // `${group}:${who}` → { count, reset }

/** Same identity rule as the app: a telegram user, else a device, else the IP.
 *  Three users behind one office NAT must not starve each other. */
export function budgetKey(req, group) {
  const tg = req?.tgUser?.id;
  const dev = String(req?.get?.('x-fbt-device') || '').trim();
  const who = tg ? `tg:${tg}` : dev ? `dev:${dev.slice(0, 40)}` : `ip:${req?.ip || 'anon'}`;
  return `${group}:${who}`;
}

export function routeBudgetState(req, group, { env = process.env, now = Date.now(), windowMs = 60000 } = {}) {
  if (String(env.ROUTE_BUDGETS || '').toLowerCase() === 'off') return { limited: false, disabled: true };
  const max = Number(env[`${group.toUpperCase()}_ROUTE_BUDGET`] || ROUTE_BUDGETS[group] || 0);
  if (!max) return { limited: false, max: 0 };
  const key = budgetKey(req, group);
  const rec = buckets.get(key);
  if (!rec || now > rec.reset) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return { limited: false, max, remaining: max - 1, resetAt: now + windowMs };
  }
  rec.count += 1;
  return {
    limited: rec.count > max,
    max,
    count: rec.count,
    remaining: Math.max(0, max - rec.count),
    retryAfterMs: Math.max(0, rec.reset - now),
    resetAt: rec.reset
  };
}

/** Test seam — the probe must be able to start from an empty map. */
export function _resetBudgets() { buckets.clear(); }

/**
 * The middleware. Deliberately answers JSON with a code a client can branch on:
 * a 429 that returns HTML turns into "the app is broken" in the chat bubble,
 * while `ROUTE_BUDGET_EXCEEDED` turns into "one moment".
 */
export function routeBudget(group, { env = process.env } = {}) {
  return function budgetMiddleware(req, res, next) {
    /* GETs are reads of cached state. The brain's own budget already excludes
       them for the same reason: throttling a status poll is how a healthy
       deployment starts rendering as an outage. */
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    const state = routeBudgetState(req, group, { env });
    if (state.disabled) return next();
    res.set('x-route-budget', String(state.max || 'unlimited'));
    if (state.remaining !== undefined) res.set('x-route-budget-remaining', String(state.remaining));
    if (!state.limited) return next();
    res.set('retry-after', String(Math.ceil(state.retryAfterMs / 1000)));
    return res.status(429).json({
      ok: false,
      code: 'ROUTE_BUDGET_EXCEEDED',
      group,
      schema: ROUTE_BUDGET_SCHEMA,
      retryAfterMs: state.retryAfterMs,
      detail: `too many ${group} writes for this caller; reads are unaffected`,
      limit: state.max
    });
  };
}

/** For `/api/edge/status`: prove the guards are on, without exposing the list. */
export function edgeStatus(env = process.env) {
  const policy = corsPolicy(env);
  return {
    schema: 'fbt.edge-policy.v1',
    cors: {
      mode: policy.mode,
      strict: policy.isProd && policy.mode !== 'reflective',
      listedOrigins: policy.origins.length,
      allowPreview: policy.allowPreview,
      allowLocal: policy.allowLocal
    },
    budgets: String(env.ROUTE_BUDGETS || '').toLowerCase() === 'off'
      ? { enabled: false, groups: {} }
      : {
        enabled: true,
        /* The EFFECTIVE limit: the env override where one is set, the shipped
           default otherwise. Publishing only the defaults would make the status
           route disagree with the middleware it is describing. */
        groups: Object.fromEntries(Object.keys(ROUTE_BUDGETS).map((g) => [
          g, Number(env[`${g.toUpperCase()}_ROUTE_BUDGET`] || ROUTE_BUDGETS[g])
        ]))
      },
    authority: { canExecute: false, canSign: false, canMoveFunds: false }
  };
}
