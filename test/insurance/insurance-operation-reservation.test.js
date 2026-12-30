import { beforeEach, describe, it, expect, vi } from 'vitest';
const m = vi.hoisted(() => ({ production: false, remote: false, rows: new Map(), fail: false }));
vi.mock('../../server/insurance/env.js', () => ({ get isProduction() { return m.production; } }));
vi.mock('../../server/blobCache.js', () => ({ upstashConfigured: () => m.remote, upstashCommand: async ([verb, script, n, key, first, second]) => {
  if (m.fail) return { ok: false };
  expect(verb).toBe('EVAL'); expect(n).toBe('1');
  if (script.includes("'DEL'")) { const equal = m.rows.get(key) === first; if (equal) m.rows.delete(key); return { ok: true, result: equal ? 1 : 0 }; }
  if (second) { if (m.rows.get(key) !== first) return { ok: true, result: 0 }; m.rows.set(key, second); return { ok: true, result: 1 }; }
  if (!m.rows.has(key)) m.rows.set(key, first);
  return { ok: true, result: m.rows.get(key) };
} }));
import { reserveOperation, withOperationLock } from '../../server/insurance/operation-idempotency.js';
let serial = 0;
const opts = (extra = {}) => ({ operation: 'payout', owner: '0xAlice', resourceId: `claim-${++serial}`, fingerprint: 'hash/amount/recipient/chain', commit: async () => ({ paid: true }), ...extra });
beforeEach(() => { m.production = false; m.remote = false; m.fail = false; m.rows.clear(); });
describe('resource-scoped financial bookkeeping reservation', () => {
  it.each([false, true])('serializes concurrent work and replays a detached result (remote %s)', async (remote) => {
    m.remote = remote;
    let release; const wait = new Promise((r) => { release = r; });
    const commit = vi.fn(async () => { await wait; return { claim: { id: 'one' } }; });
    const input = opts({ commit }); const pending = reserveOperation(input);
    await new Promise((r) => setTimeout(r, 0));
    expect(await reserveOperation(input)).toMatchObject({ ok: false, code: 'OPERATION_IN_PROGRESS' });
    release(); await pending;
    const replay = await reserveOperation(input); replay.result.claim.id = 'tampered';
    expect(await reserveOperation(input)).toMatchObject({ ok: true, replay: true, result: { claim: { id: 'one' } } });
    expect(commit).toHaveBeenCalledOnce();
  });
  it('never turns an interrupted partial write into a second bookkeeping operation', async () => {
    const commit = vi.fn(async () => { throw new Error('lost acknowledgement after mutation'); });
    const input = opts({ commit }); await expect(reserveOperation(input)).rejects.toThrow('lost acknowledgement');
    expect(await reserveOperation(input)).toMatchObject({ ok: false, code: 'OPERATION_IN_PROGRESS' });
    expect(commit).toHaveBeenCalledOnce();
  });
  it.each([false, true])('releases only declared pre-mutation verification failures (remote %s)', async (remote) => {
    m.remote = remote;
    const commit = vi.fn().mockRejectedValueOnce(Object.assign(new Error('not mined'), { code: 'COVERAGE_NOT_VERIFIED' })).mockResolvedValue({ active: true });
    const input = opts({ operation: 'activate', commit, safeFailures: ['COVERAGE_NOT_VERIFIED'] });
    await expect(reserveOperation(input)).rejects.toMatchObject({ code: 'COVERAGE_NOT_VERIFIED' });
    expect(await reserveOperation(input)).toMatchObject({ ok: true, result: { active: true } });
  });
  it('rejects a changed fingerprint for a completed resource, regardless of client idempotency key', async () => {
    const input = opts(); await reserveOperation(input);
    expect(await reserveOperation({ ...input, fingerprint: 'another amount' })).toMatchObject({ ok: false, code: 'IDEMPOTENCY_CONFLICT' });
  });
  it('refuses a failed or absent atomic backend in production', async () => {
    m.production = true; const commit = vi.fn();
    await expect(reserveOperation(opts({ commit }))).rejects.toMatchObject({ code: 'RECEIPT_STORE_UNAVAILABLE' });
    m.remote = true; m.fail = true;
    await expect(reserveOperation(opts({ commit }))).rejects.toMatchObject({ code: 'RECEIPT_STORE_UNAVAILABLE' });
    expect(commit).not.toHaveBeenCalled();
  });
});

it.each([false, true])('serializes different claim writers of a coverage and releases after success (remote %s)', async (remote) => {
  m.remote = remote;
  let release; const wait = new Promise((r) => { release = r; });
  const input = opts({ operation: 'payout-total', commit: async () => { await wait; return 'done'; } });
  const pending = withOperationLock(input);
  await new Promise((r) => setTimeout(r, 0));
  await expect(withOperationLock(input)).rejects.toMatchObject({ code: 'OPERATION_IN_PROGRESS' });
  release(); expect(await pending).toBe('done');
  expect(await withOperationLock({ ...input, commit: async () => 'next claim' })).toBe('next claim');
});
it('retains an aggregate lock after an unknown partial write', async () => {
  const input = opts({ commit: async () => { throw new Error('partial write'); } });
  await expect(withOperationLock(input)).rejects.toThrow('partial write');
  await expect(withOperationLock(input)).rejects.toMatchObject({ code: 'OPERATION_IN_PROGRESS' });
});
