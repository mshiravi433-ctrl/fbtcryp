import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchCowKeeperState } from '../lib/cowOrders.js';
import { fetchOpenSolanaKeeperOrders } from '../lib/solanaOrders.js';
import { keeperIdentity, keeperUnresolved, readKeeperSnapshot } from '../lib/orderWorkspace.js';

/** Read-only polling. Hidden tabs do not poll; manual refresh never signs. */
export function useKeeperOrderMonitor(orders, onSnapshot) {
  const current = useRef({ orders, onSnapshot });
  current.current = { orders, onSnapshot };
  const running = useRef(null);
  const [checks, setChecks] = useState({});
  const [busy, setBusy] = useState(false);
  const fingerprint = JSON.stringify(orders.filter(keeperUnresolved).map(o => [o.id, keeperIdentity(o)]));
  const refresh = useCallback(async () => {
    if (running.current || document.visibilityState === 'hidden') return;
    const batch = current.current.orders.filter(keeperUnresolved);
    if (!batch.length) return;
    const controller = new AbortController();
    running.current = controller;
    setBusy(true);
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const snapshot = await readKeeperSnapshot(batch, { cow: fetchCowKeeperState, jupiter: fetchOpenSolanaKeeperOrders, signal: controller.signal });
      if (running.current !== controller) return;
      // A timeout is a failed check, never evidence of execution.
      if (controller.signal.aborted) for (const item of Object.values(snapshot)) Object.assign(item, { error: true, checkedAt: null, state: null });
      setChecks(previous => ({ ...previous, ...Object.fromEntries(Object.entries(snapshot).map(([id, check]) =>
        [id, { ...check, checkedAt: check.checkedAt || (previous[id]?.identity === check.identity ? previous[id]?.checkedAt : null) || null }])) }));
      current.current.onSnapshot(snapshot);
    } finally {
      clearTimeout(timeout);
      if (running.current === controller) { running.current = null; setBusy(false); }
    }
  }, []);
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 60000);
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [fingerprint, refresh]);
  useEffect(() => () => { running.current?.abort(); running.current = null; }, []);
  return { checks, busy, refresh };
}
