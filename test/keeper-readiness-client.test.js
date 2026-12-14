import { afterEach, expect, it, vi } from 'vitest';
import { orderCapabilities } from '../server/orderCapabilities.js';
import { canUseKeeperReadiness, interpretKeeperReadiness, readKeeperReadiness } from '../src/lib/keeperReadiness.js';

afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });
const snapshot = () => { vi.stubEnv('JUPITER_API_KEY', 'test-server-only'); return orderCapabilities(); };

it('reports configuration without claiming execution or upstream verification', () => {
  const data = interpretKeeperReadiness(snapshot(), 56);
  expect(data).toMatchObject({ phase: 'configured', platformFeeBps: 70, executionVerified: false, upstreamVerified: false });
  expect(canUseKeeperReadiness(data, 56)).toBe(true);
  expect(canUseKeeperReadiness(data, 1)).toBe(false);
  expect(canUseKeeperReadiness(data, 56, data.expiresAt)).toBe(false);
});
it('blocks Solana when server API access is absent', () => {
  vi.stubEnv('JUPITER_API_KEY', '');
  expect(interpretKeeperReadiness(orderCapabilities(), 'solana')).toMatchObject({ phase: 'blocked', reason: 'JUPITER_NOT_CONFIGURED', canRequestSignature: false });
});
it('does not equate a missing referral account to a free transaction', () => {
  vi.stubEnv('JUP_TRIGGER_FEE_ACCOUNT', '');
  expect(interpretKeeperReadiness(snapshot(), 'solana')).toMatchObject({ provider: 'jupiter', phase: 'configured', platformFeeBps: null });
});
it.each([null, {}, { schema: 'wrong' }])('fails closed on an old or malformed API: %j', body => {
  expect(interpretKeeperReadiness(body, 1).canRequestSignature).toBe(false);
});
it.each(['at', 'executionVerified', 'serverHoldsSigningKey', 'unattendedTradingAuthorized', 'mode'])('rejects a missing safety field %s', key => {
  const body = snapshot(); delete body[key];
  expect(interpretKeeperReadiness(body, 1).phase).toBe('unavailable');
});
it.each([-60001, 30001])('rejects stale/future timestamps, delta %s', delta => {
  const body = snapshot(); const now = Date.now(); body.at = now + delta;
  expect(interpretKeeperReadiness(body, 1, now).reason).toBe('STALE_CAPABILITIES');
});
it('never extends server snapshot age on receipt', () => {
  const body = snapshot(); const now = Date.now(); body.at = now - 59000;
  const data = interpretKeeperReadiness(body, 1, now);
  expect(canUseKeeperReadiness(data, 1, now + 1000)).toBe(false);
});
it.each([10, 'invalid', null])('refuses unsupported networks: %s', chainId => {
  expect(interpretKeeperReadiness(snapshot(), chainId).reason).toBe('UNSUPPORTED_CHAIN');
});
it('requires the selected chain in the server allowlist', () => {
  const body = snapshot(); body.cow.supportedChainIds = [1];
  expect(interpretKeeperReadiness(body, 56).reason).toBe('UNSUPPORTED_CHAIN');
});
it.each([-1, 10001, '70', null, NaN])('rejects invalid reported fees: %s', fee => {
  const body = snapshot(); body.cow.platformFeeBps = fee;
  expect(interpretKeeperReadiness(body, 1).phase).toBe('unavailable');
});
it('refuses a provider that no longer requires a wallet signature', () => {
  const body = snapshot(); body.cow.walletSignatureRequired = false;
  expect(interpretKeeperReadiness(body, 1).phase).toBe('unavailable');
});
it('accepts no other Jupiter version without review', () => {
  const body = snapshot(); body.jupiter.apiVersion = 'trigger-v2';
  expect(interpretKeeperReadiness(body, 'solana').phase).toBe('unavailable');
});
it('uses a GET-only same-origin API request, without wallet identifiers or secrets', async () => {
  const fetcher = vi.fn(async () => new Response(JSON.stringify(snapshot())));
  const state = await readKeeperReadiness(56, { fetcher });
  expect(state.phase).toBe('configured');
  expect(fetcher).toHaveBeenCalledWith('/api/orders/capabilities', expect.objectContaining({ method: 'GET', cache: 'no-store', headers: { accept: 'application/json' } }));
});
it('does not turn HTTP errors, SPA HTML or thrown reads into signing readiness', async () => {
  for (const fetcher of [async () => new Response('{}', { status: 503 }), async () => new Response('<html>'), async () => { throw Error(); }]) {
    expect((await readKeeperReadiness(56, { fetcher })).canRequestSignature).toBe(false);
  }
});
it('aborts a hanging capability read after five seconds', async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn((_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(Error('aborted')))));
  const pending = readKeeperReadiness(56, { fetcher });
  await vi.advanceTimersByTimeAsync(5000);
  expect(await pending).toMatchObject({ phase: 'unavailable', reason: 'READ_FAILED' });
});
it('does not accept a late successful result after its caller cancelled', async () => {
  const controller = new AbortController();
  const body = snapshot();
  const pending = readKeeperReadiness(56, { signal: controller.signal, fetcher: async () => { controller.abort(); return new Response(JSON.stringify(body)); } });
  expect((await pending).canRequestSignature).toBe(false);
});
