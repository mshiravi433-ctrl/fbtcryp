import { useEffect, useState } from 'react';

/** Observes a registered task only; never starts or commands work. */
export function useWorkTask(api, id, revision = 0) {
  const [snapshot, setSnapshot] = useState(null);
  useEffect(() => {
    if (!id) return undefined;
    let live = true, timer, controller;
    setSnapshot(previous => previous?.id === id && previous.api === api ? { ...previous, fresh: false } : null);
    const load = async () => {
      clearTimeout(timer);
      if (!live || document.visibilityState === 'hidden') return;
      controller = new AbortController(); const signal = controller.signal;
      let delay = 60000;
      try {
        const detail = await api.detail(id, signal);
        if (!live || signal.aborted) return;
        if (detail?.mission?.id !== id) throw new Error('WORK_RESPONSE_INVALID');
        setSnapshot({ api, id, detail, fresh: true, error: '' });
        if (['Pending', 'Planning', 'Running', 'Waiting Approval'].includes(detail.mission.status)) delay = 5000;
      } catch (error) {
        if (!live || signal.aborted) return;
        setSnapshot(previous => ({ api, id, detail: previous?.id === id && previous.api === api ? previous.detail : null, fresh: false, error: error.message }));
        delay = 15000;
      } finally {
        if (live && !signal.aborted) timer = setTimeout(load, delay);
      }
    };
    const visibility = () => {
      clearTimeout(timer); controller?.abort();
      setSnapshot(previous => previous ? { ...previous, fresh: false } : previous);
      if (document.visibilityState !== 'hidden') void load();
    };
    void load(); document.addEventListener('visibilitychange', visibility);
    return () => { live = false; clearTimeout(timer); controller?.abort(); document.removeEventListener('visibilitychange', visibility); };
  }, [api, id, revision]);
  return snapshot?.api === api && snapshot.id === id ? snapshot : { detail: null, fresh: false, error: '' };
}

export function workCommandsFor(status) {
  if (status === 'Paused') return ['resume', 'cancel'];
  if (['Pending', 'Planning', 'Running', 'Waiting Approval'].includes(status)) return ['pause', 'cancel'];
  return [];
}
