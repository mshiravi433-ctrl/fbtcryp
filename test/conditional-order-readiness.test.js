import { afterEach, expect, it, vi } from 'vitest';
import { orderCapabilities, sendOrderCapabilities } from '../server/orderCapabilities.js';
import { probeConditionalOrders } from '../scripts/check-conditional-orders.mjs';
import { COW_CHAIN_IDS } from '../src/lib/cowOrders.js';

afterEach(() => vi.unstubAllEnvs());
const response = body => new Response(JSON.stringify(body));

it('distinguishes missing Jupiter config from execution permission without exposing env', () => {
  vi.stubEnv('JUPITER_API_KEY', '');
  const data = orderCapabilities();
  expect(data.jupiter).toMatchObject({ configured: false, blocker: 'JUPITER_API_KEY_NOT_CONFIGURED', executionVerified: false });
  expect(data.cow).toMatchObject({ supportedChainIds: COW_CHAIN_IDS, upstreamReachability: 'not-checked' });
  expect(data).toMatchObject({ unattendedTradingAuthorized: false, serverHoldsSigningKey: false });
});

it('a configured credential is neither echoed nor treated as verified connectivity', () => {
  vi.stubEnv('JUPITER_API_KEY', 'secret-never-return-this');
  const data = orderCapabilities();
  expect(data.jupiter).toMatchObject({ configured: true, blocker: null, upstreamReachability: 'not-checked', executionVerified: false });
  expect(JSON.stringify(data)).not.toContain('secret-never-return-this');
});

it('configuration GET handler is no-store and never performs upstream calls', () => {
  const fetcher = vi.spyOn(globalThis, 'fetch');
  try {
    const res = { set: vi.fn().mockReturnThis(), json: vi.fn() };
    sendOrderCapabilities({}, res);
    expect(res.set).toHaveBeenCalledWith('Cache-Control', 'no-store');
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ schema: 'fbt.order-capabilities.v1' }));
    expect(fetcher).not.toHaveBeenCalled();
  } finally { fetcher.mockRestore(); }
});

it('diagnostics use only public GETs, never wallets, quotes or order writes', async () => {
  vi.stubEnv('JUPITER_API_KEY', 'secret');
  const fetcher = vi.fn(async (url, init) => {
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
    expect(init.redirect).toBe('error');
    expect(init.headers).not.toHaveProperty('x-api-key');
    return String(url).includes('/api/orders/capabilities') ? response(orderCapabilities()) : new Response('v2.390.4@160b68e6');
  });
  const result = await probeConditionalOrders('https://example.test/?app=1', { fetcher });
  expect(fetcher).toHaveBeenCalledTimes(1 + COW_CHAIN_IDS.length);
  expect(String(fetcher.mock.calls[0][0])).toBe('https://example.test/api/orders/capabilities');
  expect(result.application).toMatchObject({ status: 'observed', jupiterConfigured: true, executionVerified: false });
  expect(result.cow.every(r => r.status === 'version-observed' && r.executionVerified === false)).toBe(true);
  expect(JSON.stringify(result)).not.toContain('secret');
});

it('does not accept an HTML fallback as a working provider or application', async () => {
  const result = await probeConditionalOrders('https://example.test', { fetcher: async () => new Response('<html>SPA fallback</html>') });
  expect(result.application.status).toBe('unavailable');
  expect(result.cow.every(r => r.status === 'unavailable')).toBe(true);
});

it('does not echo upstream bodies, secrets or wallet data in diagnostics', async () => {
  const result = await probeConditionalOrders('https://example.test', { fetcher: async () => new Response('private-upstream-debug', { status: 503 }) });
  expect(result.application.status).toBe('unavailable');
  expect(JSON.stringify(result)).not.toContain('private-upstream-debug');
});

it('keeps network failures unknown rather than inventing order success', async () => {
  const result = await probeConditionalOrders('https://example.test', { fetcher: async () => { throw Error('network'); } });
  expect(result.executionVerified).toBe(false);
  expect(result.cow.every(r => r.status === 'unavailable')).toBe(true);
});

it('refuses a credential-bearing URL before any network request', async () => {
  const fetcher = vi.fn();
  await expect(probeConditionalOrders('https://user:secret@example.test', { fetcher })).rejects.toThrow('without credentials');
  expect(fetcher).not.toHaveBeenCalled();
});

it('explains off-chain CoW placement and possible Jupiter escrow instead of promising spendable funds', async () => {
  const { keeperCopyFor } = await import('../src/lib/keeperCopy.js');
  const en = keeperCopyFor('en');
  const fa = keeperCopyFor('fa');
  expect(en.mode1Body).toContain('off-chain signed order');
  expect(en.solanaNote).toContain('lock the input funds');
  expect(en.solanaNote).not.toContain('funds stay in your wallet');
  expect(fa.solanaNote).toContain('قفل');
  expect(fa.solanaNote).not.toContain('تا لحظهٔ اجرا در کیف پول شما می‌مانند');
  expect(en.errGeneric).toContain('could not be verified');
  expect(fa.errGeneric).toContain('پیش از تلاش دوباره');
});
