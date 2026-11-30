// @vitest-environment jsdom
/**
 * ONE SOLANA READ, HOWEVER MANY SURFACES ASK.
 * ===========================================
 *   «بدون گرفتن جایی برای active cpu 4h»
 *
 * `src/lib/solTrack.js` caches for 45 s (a wallet) and 120 s (the whale feed),
 * and the TTL only helps a read that STARTS after the previous one FINISHED.
 * Two components that mount in the same tick — the Smart Money overview's Solana
 * card and the whale tab's feed, or the two Whale tabs the wallets segment
 * builds — both miss, both call the server, and the deployment pays twice for
 * one screen: two invocations, two durable reads, two ledger folds.
 *
 * The in-flight promise is shared per key now, so the second caller waits on the
 * first request. These assertions are the arithmetic of that: N callers, one
 * request, and a FAILED read still retried rather than served back as an answer.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';

const calls = [];
let response = { ok: true, status: 200 };

beforeEach(() => {
  calls.length = 0;
  response = { ok: true, status: 200 };
  globalThis.fetch = vi.fn(async (url) => {
    calls.push(String(url));
    return {
      ok: response.ok,
      status: response.status,
      json: async () => ({ schema: 'fbt.solana-whale-watch.v1', available: true, transfers: [], coverage: {} })
    };
  });
  vi.resetModules();
});

const load = async () => import('../src/lib/solTrack.js');

describe('the Solana track cache issues one request per key', () => {
  it('two concurrent reads share one request', async () => {
    const { getSolanaWhales } = await load();
    const [a, b] = await Promise.all([getSolanaWhales('usd'), getSolanaWhales('usd')]);
    expect(calls).toHaveLength(1);
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    /* and both callers got the same answer, not one answer and one undefined */
    expect(a.data).toEqual(b.data);
  });

  it('twenty concurrent readers still make one request', async () => {
    const { getSolanaWhales } = await load();
    const out = await Promise.all(Array.from({ length: 20 }, () => getSolanaWhales('usd')));
    expect(calls).toHaveLength(1);
    expect(out.every((r) => r?.ok)).toBe(true);
  });

  it('a later read inside the TTL is answered without a request', async () => {
    const { getSolanaWhales } = await load();
    await getSolanaWhales('usd');
    await getSolanaWhales('usd');
    expect(calls).toHaveLength(1);
    /* the wallet read is a different key and must still be able to talk */
    const { isSolanaAddress } = await load();
    expect(isSolanaAddress('So11111111111111111111111111111111111111112')).toBe(true);
  });

  it('different currencies are different reads, not one shared answer', async () => {
    const { getSolanaWhales } = await load();
    await Promise.all([getSolanaWhales('usd'), getSolanaWhales('eur')]);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain('vs=usd');
    expect(calls[1]).toContain('vs=eur');
  });

  it('a failed read is not cached and is retried by the next caller', async () => {
    const { getSolanaWhales } = await load();
    response = { ok: false, status: 503 };
    const first = await getSolanaWhales('usd');
    expect(first.ok).toBe(false);
    response = { ok: true, status: 200 };
    const second = await getSolanaWhales('usd');
    expect(second.ok).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it('a throwing fetch releases the slot instead of wedging the key', async () => {
    const { getSolanaWhales } = await load();
    globalThis.fetch = vi.fn(async () => { calls.push('boom'); throw new TypeError('offline'); });
    const first = await getSolanaWhales('usd');
    expect(first).toMatchObject({ ok: false, code: 'NETWORK' });
    globalThis.fetch = vi.fn(async (url) => {
      calls.push(String(url));
      return { ok: true, status: 200, json: async () => ({ available: true }) };
    });
    const second = await getSolanaWhales('usd');
    expect(second.ok).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it('invalidating the cache lets the next read ask again', async () => {
    const { getSolanaWhales, invalidateSolTrack } = await load();
    await getSolanaWhales('usd');
    invalidateSolTrack();
    await getSolanaWhales('usd');
    expect(calls).toHaveLength(2);
  });
});
