/** Existing shared per-instance API read budget. Cross-instance enforcement
 * still requires an edge rule; do not claim this is an account-wide limiter. */
const hits = new Map();
const WINDOW_MS = 60000;
const MAX_PER_WINDOW = Number(process.env.RATE_LIMIT || 120);
export function apiRateLimit(req, res, next) {
  const key = req.tgUser?.id ?? req.ip;
  const now = Date.now();
  const rec = hits.get(key);
  if (!rec || now > rec.reset) {
    hits.set(key, { count: 1, reset: now + WINDOW_MS });
    return next();
  }
  rec.count += 1;
  if (rec.count > MAX_PER_WINDOW) {
    res.set('retry-after', String(Math.ceil((rec.reset - now) / 1000)));
    return res.status(429).json({ error: 'RATE_LIMITED' });
  }
  return next();
}
setInterval(() => {
  const now = Date.now();
  for (const [key, value] of hits) if (now > value.reset) hits.delete(key);
}, WINDOW_MS).unref?.();
