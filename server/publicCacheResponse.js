import { withCache } from './cache.js';

/** Existing public read response contract. Never use for private/transaction routes. */
export function serve(res, ttlMs) {
  return async (producer, key) => {
    try {
      const { value, cached, stale } = await withCache(key, ttlMs, producer);
      const secs = Math.floor(ttlMs / 1000);
      res.set(
        'cache-control',
        `public, max-age=${secs}, s-maxage=${secs}, stale-while-revalidate=${secs * 4}`
      );
      if (stale) res.set('x-data-stale', '1');
      if (cached) res.set('x-cache', 'HIT');
      return res.json(value);
    } catch (err) {
      return res.status(502).json({ error: 'UPSTREAM_FAILED', detail: String(err.message).slice(0, 200) });
    }
  };
}
