/* GET-only connection diagnostics. No wallet/order ids, quotes, signing,
 * approvals, create/cancel requests or transaction broadcasting. */
import { pathToFileURL } from 'node:url';
import { COW_CHAIN_IDS, cowOrderApiBase } from '../src/lib/cowOrders.js';

export async function probeConditionalOrders(base, { fetcher = fetch, timeoutMs = 5000 } = {}) {
  const origin = new URL(base);
  if (!['https:', 'http:'].includes(origin.protocol) || origin.username || origin.password) {
    throw Error('An HTTP(S) application URL without credentials is required');
  }
  const timeout = Math.max(250, Math.min(10000, Number(timeoutMs) || 5000));
  async function get(url, json = false) {
    try {
      const res = await fetcher(url, {
        method: 'GET', redirect: 'error',
        headers: { accept: json ? 'application/json' : 'text/plain' },
        signal: AbortSignal.timeout(timeout)
      });
      if (!res.ok) return { http: res.status, status: 'unavailable' };
      const body = json ? await res.json() : (await res.text()).trim();
      return { http: res.status, status: 'observed', body };
    } catch {
      return { status: 'unavailable', code: 'READ_FAILED_OR_TIMEOUT' };
    }
  }
  const [cap, ...cow] = await Promise.all([
    get(new URL('/api/orders/capabilities', origin), true),
    ...COW_CHAIN_IDS.map(id => get(`${cowOrderApiBase(id)}/version`))
  ]);
  const data = cap.body;
  const valid = cap.status === 'observed'
    && data?.schema === 'fbt.order-capabilities.v1'
    && typeof data?.cow?.configured === 'boolean'
    && typeof data?.jupiter?.configured === 'boolean'
    && data?.executionVerified === false;
  return {
    scope: 'GET-only configuration and direct CoW version reads; not end-to-end order verification',
    at: new Date().toISOString(),
    executionVerified: false,
    // Direct probes run from THIS process, not necessarily the FBT host.
    cowProbeLocation: 'diagnostic-process-not-application-relay',
    application: valid ? {
      status: 'observed',
      cowConfigured: data.cow.configured,
      jupiterConfigured: data.jupiter.configured,
      jupiterBlocker: data.jupiter.configured ? null : 'JUPITER_API_KEY_NOT_CONFIGURED',
      upstreamReachability: 'not-checked-from-application',
      executionVerified: false
    } : { status: 'unavailable', http: cap.http ?? null, code: 'CAPABILITIES_NOT_VERIFIED', executionVerified: false },
    cow: cow.map((r, i) => ({
      chainId: COW_CHAIN_IDS[i],
      http: r.http ?? null,
      status: r.status === 'observed' && typeof r.body === 'string' && /^v?\d+\.\d+\.\d+(?:[-+@][a-zA-Z0-9.-]+)?$/.test(r.body)
        ? 'version-observed' : 'unavailable',
      executionVerified: false
    })),
    requiredForEndToEndProof: ['owner-wallet-signature', 'venue-accepted-order-reference', 'owner-matched-status', 'settlement-evidence-for-fill']
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) throw Error('Usage: node scripts/check-conditional-orders.mjs https://your-app-host');
  const result = await probeConditionalOrders(process.argv[2]);
  console.log(JSON.stringify(result, null, 2));
  if (result.application.status !== 'observed' || !result.application.cowConfigured || !result.application.jupiterConfigured || result.cow.some(r => r.status !== 'version-observed')) process.exitCode = 1;
}
