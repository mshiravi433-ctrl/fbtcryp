import { useCallback, useEffect, useState } from 'react';
import { canUseKeeperReadiness, readKeeperReadiness } from '../lib/keeperReadiness.js';

export function useKeeperReadiness(chainId, enabled) {
  const [value, setValue] = useState(null);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(n => n + 1), []);
  useEffect(() => {
    if (!enabled) { setValue(null); return; }
    let active = true;
    let timer;
    let controller;
    const checking = () => ({ chainKey: String(chainId), phase: 'checking', canRequestSignature: false });
    async function read() {
      clearTimeout(timer);
      controller?.abort();
      const request = new AbortController();
      controller = request;
      setValue(checking());
      if (document.hidden) return;
      const next = await readKeeperReadiness(chainId, { signal: request.signal });
      if (!active || request.signal.aborted) return;
      setValue(next);
      timer = setTimeout(read, 30_000);
    }
    const visibility = () => { void read(); };
    void read();
    document.addEventListener('visibilitychange', visibility);
    return () => {
      active = false;
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [chainId, enabled, revision]);
  const state = enabled && value?.chainKey === String(chainId) ? value : null;
  return { state, refresh, canRequestSignature: enabled && canUseKeeperReadiness(state, chainId) };
}
