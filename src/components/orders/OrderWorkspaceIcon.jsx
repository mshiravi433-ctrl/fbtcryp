const PATHS = {
  all: <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 13 9 5 9-5M3 17l9 5 9-5" /></>,
  active: <><circle cx="12" cy="12" r="8.5" /><path d="m10 8 6 4-6 4Z" /></>,
  paused: <><circle cx="12" cy="12" r="8.5" /><path d="M9 8v8M15 8v8" /></>,
  history: <><path d="M3 11a9 9 0 1 1 2 7M3 4v7h7M12 7v5l3 2" /></>,
  search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></>,
  filter: <><path d="M4 6h16M4 12h16M4 18h16" /><circle cx="8" cy="6" r="2" /><circle cx="16" cy="12" r="2" /><circle cx="10" cy="18" r="2" /></>,
  refresh: <><path d="M20 10a8 8 0 0 0-14-4L3 9m0-6v6h6M4 14a8 8 0 0 0 14 4l3-3m0 6v-6h-6" /></>,
  reset: <><path d="m7 7 10 10M17 7 7 17" /><circle cx="12" cy="12" r="9" /></>,
  watch: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
  keeper: <><path d="m12 3 8 4v5c0 5-8 9-8 9s-8-4-8-9V7l8-4Z" /><path d="m8 12 3 3 5-6" /></>,
  network: <><circle cx="12" cy="5" r="3" /><circle cx="5" cy="18" r="3" /><circle cx="19" cy="18" r="3" /><path d="m10 8-3.5 7M14 8l3.5 7M8 18h8" /></>,
  limit: <><path d="M4 19V5M4 19h16M7 15l5-7 4 4 4-6" /><path d="M7 8h13" strokeDasharray="2 3" /></>,
  trailing: <><path d="m3 17 5-5 4 2 7-10M3 21h18" /><path d="m4 20 6-5 4 2 7-8" strokeDasharray="2 3" /></>,
  bracket: <><path d="M7 4H4v16h3M17 4h3v16h-3M8 8h8M8 16h8M12 8v8" /></>,
  ladder: <><path d="M6 3v18M18 3v18M6 6h12M6 12h12M6 18h12" /></>,
  dca: <><path d="M20 8a8 8 0 0 0-13-3L4 8m0-5v5h5M4 16a8 8 0 0 0 13 3l3-3m0 5v-5h-5M12 8v8M9 12h6" /></>,
  twap: <><circle cx="12" cy="13" r="8" /><path d="M12 9v4l3 2M9 2h6M12 2v3" /></>,
  rebalance: <><path d="M12 3v18M4 7h16M6 7l-4 8h8L6 7Zm12 0-4 8h8l-4-8ZM8 21h8" /></>,
  chart: <><path d="M4 20V4M4 20h17M8 16v-4M13 16V7M18 16v-7" /></>,
  filled: <><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></>,
  handoff: <><path d="M14 4h6v6M20 4 10 14M10 4H4v16h16v-6" /></>,
  expired: <><path d="M6 3h12M6 21h12M8 3v4l8 10v4M16 3v4L8 17v4" /></>,
};
export default function OrderWorkspaceIcon({ kind = 'all', size = 18 }) {
  return <svg className="ord-control-icon" data-order-icon={kind} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{PATHS[kind] || PATHS.all}</svg>;
}
