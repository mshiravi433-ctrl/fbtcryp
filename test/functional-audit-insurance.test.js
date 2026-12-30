/** Stage 1 insurance regressions. No wallet, RPC or durable store. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ rows: new Map(), verify: vi.fn() }));
vi.mock('../server/insurance/store.js', () => ({
  get: vi.fn(async (kind, id) => structuredClone(m.rows.get(`${kind}:${id}`) ?? null)),
  getFresh: vi.fn(async (kind, id) => structuredClone(m.rows.get(`${kind}:${id}`) ?? null)),
  set: vi.fn(async (kind, id, value) => { m.rows.set(`${kind}:${id}`, structuredClone(value)); }),
  claimIdempotent: vi.fn(async ({ commit }) => ({ ok: true, result: await commit() }))
}));
vi.mock('../server/insurance/indexer.js', () => ({ verifyReceipt: m.verify, coverageVerificationReady: () => true }));
vi.mock('../server/insurance/events.js', () => ({ emit: vi.fn(async () => {}) }));
vi.mock('../server/insurance/monitoring.js', () => ({ trackCoverageForIncidents: vi.fn(async () => {}) }));
import { activateCoverage, renewCoverage } from '../server/insurance/coverage.js';
const owner = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const txHash = `0x${'1'.repeat(64)}`;
const coverage = (status = 'PENDING') => ({ coverageId: 'audit-cover', owner, providerId: 'nexus-mutual', chainId: 1, status, durationDays: 28, premiumMicro: '1000000', coverageAmountMicro: '5000000000', protectionType: 'lending', productId: 'nexus-97', events: [] });
const activate = (extra = {}) => activateCoverage({ coverageId: 'audit-cover', owner, txHash, chainId: 1, ...extra });
beforeEach(() => { m.rows.clear(); vi.clearAllMocks(); m.verify.mockResolvedValue({ verified: false }); });
describe('insurance activation — fail closed and retain provider times', () => {
  it('cannot override the intended chain', async () => {
    m.rows.set('coverage:audit-cover', coverage());
    await expect(activate({ chainId: 8453 })).rejects.toMatchObject({ code: 'CHAIN_MISMATCH' });
    expect(m.verify).not.toHaveBeenCalled();
    expect(m.rows.get('coverage:audit-cover').status).toBe('PENDING');
  });
  it.each([undefined, '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'])('requires the recorded owner (%s)', async (requestOwner) => {
    m.rows.set('coverage:audit-cover', coverage());
    await expect(activate({ owner: requestOwner })).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });
  it('always verifies even when a legacy receipt record exists', async () => {
    m.rows.set('coverage:audit-cover', coverage());
    m.rows.set(`receipts:${txHash}`, { kind: 'coverage-activation', verified: true });
    await expect(activate()).rejects.toMatchObject({ code: 'COVERAGE_NOT_VERIFIED' });
    expect(m.verify).toHaveBeenCalledOnce();
    expect(m.rows.get('coverage:audit-cover').status).toBe('PENDING');
  });
  it('does not activate a live buy with no verified period', async () => {
    m.rows.set('coverage:audit-cover', coverage());
    m.verify.mockResolvedValue({ verified: true, method: 'on-chain-confirmation' });
    await expect(activate()).rejects.toMatchObject({ code: 'COVERAGE_NOT_VERIFIED', reason: 'COVERAGE_PERIOD_UNVERIFIED' });
    expect(m.rows.get('coverage:audit-cover').status).toBe('PENDING');
  });
  it('uses provider times rather than granting a fresh period at activation', async () => {
    m.rows.set('coverage:audit-cover', coverage());
    const startedAt = Date.now() - 10 * 86400000;
    const expiresAt = startedAt + 28 * 86400000;
    m.verify.mockResolvedValue({ verified: true, method: 'on-chain-confirmation', coverId: '42', startedAt, expiresAt });
    const result = await activate();
    expect(result.coverage).toMatchObject({ status: 'ACTIVE', startedAt, expiresAt, coverId: '42' });
  });
  it('does not advertise ACTIVE protection before the authoritative start time', async () => {
    m.rows.set('coverage:audit-cover', coverage());
    const startedAt = Date.now() + 86400000;
    m.verify.mockResolvedValue({ verified: true, method: 'on-chain-confirmation', startedAt, expiresAt: startedAt + 28 * 86400000 });
    await expect(activate()).rejects.toMatchObject({ code: 'COVERAGE_NOT_VERIFIED', reason: 'COVERAGE_NOT_STARTED' });
    expect(m.rows.get('coverage:audit-cover').status).toBe('PENDING');
  });
  it('does not revive an already expired on-chain cover', async () => {
    m.rows.set('coverage:audit-cover', coverage());
    m.verify.mockResolvedValue({ verified: true, method: 'on-chain-confirmation', startedAt: 1000, expiresAt: 2000 });
    expect((await activate()).coverage.status).toBe('EXPIRED');
  });
});
describe('renewal — a new review, not a synthetic extension', () => {
  it.each(['ACTIVE', 'EXPIRED'])('%s cover produces a reviewed purchase handoff without modifying coverage', async (status) => {
    const old = { ...coverage(status), expiresAt: status === 'ACTIVE' ? Date.now() + 86400000 : 1 };
    m.rows.set('coverage:audit-cover', structuredClone(old));
    const result = await renewCoverage({ coverageId: 'audit-cover', owner, durationDays: 365 });
    expect(result).toMatchObject({ requiresPurchase: true, renewed: false });
    const url = new URL(result.reviewPath, 'https://example.test');
    expect(url.searchParams.get('product')).toBe('nexus-97');
    expect(url.searchParams.get('amount')).toBe('5000');
    expect(url.searchParams.get('duration')).toBe('365');
    expect(m.rows.get('coverage:audit-cover').expiresAt).toBe(old.expiresAt);
    expect(m.rows.get('coverage:audit-cover').status).toBe(status);
    expect(m.verify).not.toHaveBeenCalled();
  });
  it.each(['PENDING', 'CANCELLED'])('cannot renew %s as if it had paid for a fresh policy', async (status) => {
    m.rows.set('coverage:audit-cover', coverage(status));
    await expect(renewCoverage({ coverageId: 'audit-cover', owner, durationDays: 365 })).rejects.toMatchObject({ code: 'COVERAGE_NOT_RENEWABLE' });
    expect(m.rows.get('coverage:audit-cover').status).toBe(status);
  });
  it.each([0, -1, 366, 1.5, 'invalid'])('rejects invalid duration %s', async (durationDays) => {
    m.rows.set('coverage:audit-cover', coverage('EXPIRED'));
    await expect(renewCoverage({ coverageId: 'audit-cover', owner, durationDays })).rejects.toMatchObject({ code: 'DURATION_OUT_OF_RANGE' });
  });
  it('does not allow an ownerless renewal request', async () => {
    await expect(renewCoverage({ coverageId: 'audit-cover', durationDays: 28 })).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });
});
