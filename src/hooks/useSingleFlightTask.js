import { useCallback, useEffect, useRef } from 'react';
/** Coalesce overlapping UI reads; an obsolete/unmounted generation cannot
 * publish results. No caching, retries, background work or paid calls. */
export function useSingleFlightTask(task) {
  const latest=useRef(task);latest.current=task;
  const state=useRef({active:false,generation:0,pending:null});
  useEffect(()=>{
    const s=state.current;s.active=true;s.generation++;
    return()=>{s.active=false;s.generation++;s.pending?.controller.abort();s.pending=null;};
  },[]);
  return useCallback(()=>{
    const s=state.current;
    if(!s.active)return Promise.resolve(undefined);
    if(s.pending)return s.pending.promise;
    const generation=s.generation,controller=new AbortController();
    const isCurrent=()=>s.active && s.generation===generation && !controller.signal.aborted;
    const entry={controller,promise:null};
    // Publish the entry before invoking the task, including synchronous tasks.
    entry.promise=Promise.resolve().then(()=>isCurrent()?latest.current({isCurrent,signal:controller.signal}):undefined)
      .finally(()=>{if(s.pending===entry)s.pending=null;});
    s.pending=entry;return entry.promise;
  },[]);
}
