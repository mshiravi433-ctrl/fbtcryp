// Node environment: ethers crypto must not mix Node Buffer and jsdom realms.
/** Execute exported legacy probes; merely running their .mjs files with Node
 * does not invoke these default-exported functions. All upstreams are mocks.
 */
import { expect, it } from 'vitest';
import fivechain from './fivechain-swap-probe.mjs';
import zkscroll from './zkscroll-lifi-probe.mjs';
import keeper from './keeper-orders-units.mjs';
import perp from './perp-auto-orders-units.mjs';
for (const [name, run] of [['fivechain swap', fivechain], ['zkSync/Scroll LI.FI', zkscroll], ['keeper orders', keeper], ['perpetual automatic orders', perp]]) {
  it(`offline audit existing probe: ${name}`, async () => {
    const rows = await run();
    expect(rows.length).toBeGreaterThan(0);
    console.log(`${name}: ${rows.filter((r) => r[1]).length}/${rows.length} checks`);
    for (const [label, ok] of rows) expect(ok, label).toBe(true);
  }, 30000);
}
