import { useChart } from './useMarket.js';

/** Bitcoin selection and benchmark share ONE fetch/poll, without stale ID reuse. */
export default function useSignalCharts(activeId, chartPollMs, referencePollMs) {
  const active = useChart(activeId, 30, chartPollMs);
  const reference = useChart(activeId === 'bitcoin' ? null : 'bitcoin', 30, referencePollMs);
  return { chartLoading: active.loading, chartError: active.error, refreshChart: active.refresh, chart: active.data, btcChart: activeId === 'bitcoin' ? active.data : reference.data };
}
