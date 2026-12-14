// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

it('runs the existing mounted Signals-page regression probe', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  window.matchMedia ||= () => ({ matches: true, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  const { run } = await import('./signals-page-probe.jsx');
  const container = document.createElement('div');
  document.body.append(container);
  try {
    const rows = await run(container);
    console.log(`Signals DOM probe: ${rows.filter((r) => r[1]).length}/${rows.length}`);
    expect(rows.filter((r) => !r[1]).map((r) => r[0])).toEqual([]);
  } finally { container.remove(); }
}, 120_000);
