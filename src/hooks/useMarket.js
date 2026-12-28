import { useCallback, useEffect, useRef, useState } from 'react';
import { getChart,
  getOhlc, getVolumeSeries, getCoin, getGlobal, getMarkets, getTrending, searchCoins } from '../lib/api';
import { onSoftRefresh } from '../lib/refresh';
import { useSettingsStore } from '../store/useSettingsStore';
import { vsOf } from '../lib/currency';

/**
 * Generic polling hook — pauses while the tab is hidden to save battery/quota.
 *
 * The interval is a CONTRACT with the endpoint it calls, not a taste: polling
 * faster than the server route's own cache TTL returns the identical cached
 * body while still paying for a function invocation (and, on a cold instance,
 * for the whole import graph). Screens that need a specific cadence pass a
 * named constant documenting the TTL it is matched to.
 */
export function usePoll(fn, deps = [], intervalMs = 30000) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [updatedAt, setUpdatedAt] = useState(0);
  const alive = useRef(true);
  const requestId = useRef(0);
  const pending = useRef(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  // Intervals, focus and refresh join one read; cleanup starts a new generation.
  const run = useCallback(() => {
    if (pending.current) return pending.current;
    const fn = fnRef.current;
    const id = ++requestId.current;
    const task = Promise.resolve().then(async () => {
      if (!alive.current || id !== requestId.current) return;
      try {
        const d = await fn();
        if (!alive.current || id !== requestId.current) return;
        setData(d);
        setUpdatedAt(Date.now());
        setError(null);
      } catch (e) {
        if (alive.current && id === requestId.current) setError(e);
      } finally {
        if (alive.current && id === requestId.current) setLoading(false);
      }
    });
    pending.current = task;
    void task.finally(() => { if (pending.current === task) pending.current = null; });
    return task;
  }, []);

  useEffect(() => {
    alive.current = true;
    setLoading(true);
    run();

    let timer = setInterval(() => {
      if (document.visibilityState === 'visible') run();
    }, intervalMs);

    const onVisible = () => {
      if (document.visibilityState === 'visible') run();
    };
    document.addEventListener('visibilitychange', onVisible);

    /*
     * Soft refresh: every mounted poll participates, through the SAME run()
     * its interval uses. No reload, no remount, no second fetch beyond the
     * one the user asked for — and a subscriber unmounting mid-cycle (route
     * change) is safe because run() checks alive.
     */
    const offBus = onSoftRefresh(run);

    return () => {
      alive.current = false;
      // Invalidate in-flight work before the next dependency-driven effect
      // marks this hook alive again.
      requestId.current += 1;
      pending.current = null;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      offBus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, intervalMs, run]);

  return { data, loading, error, updatedAt, refresh: run };
}

/**
 * Market-wide totals. `enabled: false` mounts the poll in its "not yet" state —
 * the same `null` convention `useMarkets(null)` uses — so a screen that has a
 * use for these numbers only after the reader opens one tab can hold the
 * request until then instead of paying for it on mount.
 */
export const useGlobalStats = (enabled = true) => {
  const on = enabled !== false;
  return usePoll(() => (on ? getGlobal() : Promise.resolve(null)), [on], 45000);
};
/*
 * Market data is fetched in the user's DISPLAY CURRENCY.
 *
 * Changing the symbol alone would be a lie: EUR beside a dollar number. The
 * conversion is done upstream by the price feed (`vs_currency`), so the number
 * is genuinely in that currency rather than multiplied client-side against a
 * rate that would drift out of date.
 *
 * `vs` is part of the poll key, so switching currency refetches immediately
 * instead of showing converted symbols over stale figures until the next tick.
 */
export const useMarkets = (perPage = 50, intervalMs = 30000) => {
  const vs = vsOf(useSettingsStore((s) => s.currency));
  /*
    ─── `null` / `0` MEANS "NOT YET", NOT "ZERO ROWS" ──────────────────────
    The coin screen used to request a 60-row markets list on every open purely
    to have a spare copy of the row it was already fetching — a quarter of
    that page's data spent duplicating its own header. It now requests the
    list only as a FALLBACK, when the direct coin fetch came back empty.

    A hook cannot be called conditionally, so "not yet" is expressed in the
    argument: `useMarkets(null)` mounts a poll that resolves to `null` and
    never touches the network, and passing a real number later re-runs the
    same effect with a real request. The rows are otherwise identical.
  */
  const enabled = Number(perPage) > 0;
  return usePoll(
    () => (enabled ? getMarkets({ perPage, vs }) : Promise.resolve(null)),
    [perPage, vs],
    intervalMs
  );
};
export const useTrending = () => usePoll(() => getTrending(), [], 120000);
/**
 * Candles. `id` is null unless the candle tab is actually open, so switching
 * to it is what triggers the request — the line view costs nothing extra.
 */
export const useOhlc = (id, days) =>
  usePoll(() => (id ? getOhlc(id, days) : Promise.resolve([])), [id, days], 60000);
/**
 * Closing prices.
 *
 * `intervalMs` is overridable because the right clock depends on the WINDOW:
 * a 1-day series is worth refreshing every minute, while a 30-day chart — which
 * is what the Signals screen draws — is cached server-side for 60s (CDN SWR
 * 240s) and its closes genuinely move on the scale of minutes. The Signals page
 * passes 120s (`CHART_POLL_MS`) and pays half the calls for the same picture.
 */
export const useChart = (id, days, intervalMs = 60000) => {
  const poll = usePoll(async () => ({ id, days, rows: id ? await getChart(id, days) : [] }), [id, days], intervalMs);
  const current = poll.data?.id === id && poll.data?.days === days;
  // Do not pair the previous asset's chart with the new asset's entry price
  // during the render BEFORE usePoll's dependency effect starts its request.
  return { ...poll, data: current ? poll.data.rows : null, updatedAt: current ? poll.updatedAt : 0 };
};
/**
 * 24h volume for the expanded chart. `id` is null until the reader actually
 * opens the terminal with the volume pane on, so the coin page pays nothing
 * for a pane most visits never show.
 */
export const useVolumeSeries = (id, days) =>
  usePoll(() => (id ? getVolumeSeries(id, days) : Promise.resolve([])), [id, days], 120000);

/**
 * One coin by id, fetched directly instead of being looked up inside the
 * paged markets list. This is what fixes "coin not found" on anything outside
 * the top of the market-cap table.
 */
export const useCoin = (id) => usePoll(() => (id ? getCoin(id) : Promise.resolve(null)), [id], 30000);

/** Debounced universe-wide coin search (name / ticker / contract), not just this page. */
export function useCoinSearch(query, minLength = 2, vs = 'usd') {
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const q = String(query || '').trim();
    if (q.length < minLength) {
      setResults([]);
      setSearching(false);
      setError(null);
      return undefined;
    }
    setSearching(true);
    setError(null);
    let alive = true;
    const timer = setTimeout(() => {
      searchCoins(q, vs)
        .then((r) => { if (alive) setResults(r ?? []); })
        .catch((e) => { if (alive) { setResults([]); setError(e); } })
        .finally(() => { if (alive) setSearching(false); });
    }, 350);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query, minLength, vs]);

  return { results, searching, error };
}

/** Map of `coinId -> price` for portfolio valuation. */
export function usePriceMap(perPage = 50) {
  const { data, loading, updatedAt } = useMarkets(perPage);
  const map = {};
  (data ?? []).forEach((c) => {
    map[c.id] = c.price;
  });
  return { priceMap: map, coins: data ?? [], loading, updatedAt };
}
