import { beforeEach, describe, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ production: true, configured: true, command: vi.fn() }));
vi.mock('../../server/insurance/env.js', () => ({ get isProduction() { return m.production; } }));
vi.mock('../../server/blobCache.js', () => ({ upstashConfigured: () => m.configured, upstashCommand: m.command }));
import { bindVerifiedReceipt, assertReceiptBindingStore } from '../../server/insurance/receipt-binding.js';
const record = { kind: 'coverage-activation', providerId: 'nexus-mutual', owner: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', chainId: 1, coverageId: 'atomic-cover', txHash: `0x${'1'.repeat(64)}` };
beforeEach(() => { m.production = true; m.configured = true; m.command.mockReset(); });
describe('permanent cross-instance receipt binding', () => {
  it('uses a permanent atomic compare-and-set, never an expiring lease', async () => {
    m.command.mockResolvedValue({ ok: true, result: 1 });
    await bindVerifiedReceipt(record);
    const command = m.command.mock.calls[0][0];
    expect(command[0]).toBe('EVAL');
    expect(command[1]).toContain("redis.call('GET',KEYS[1])");
    expect(command[1]).toContain("redis.call('SET',KEYS[1],ARGV[1])");
    expect(command[1]).not.toContain('EX');
    expect(command[3]).toContain(`:1:${record.txHash}`);
  });
  it('refuses a receipt owned by another operation', async () => {
    m.command.mockResolvedValue({ ok: true, result: 0 });
    await expect(bindVerifiedReceipt(record)).rejects.toMatchObject({ code: 'RECEIPT_ALREADY_PROCESSED' });
  });
  it('fails closed on a backend error, without falling back to local memory', async () => {
    m.command.mockResolvedValue({ ok: false, result: null });
    await expect(bindVerifiedReceipt(record)).rejects.toMatchObject({ code: 'RECEIPT_STORE_UNAVAILABLE' });
  });
  it('requires an atomic backend in production, not merely Blob or process memory', async () => {
    m.configured = false;
    await expect(bindVerifiedReceipt(record)).rejects.toMatchObject({ code: 'RECEIPT_STORE_UNAVAILABLE' });
    await expect(assertReceiptBindingStore()).rejects.toMatchObject({ code: 'RECEIPT_STORE_UNAVAILABLE' });
    expect(m.command).not.toHaveBeenCalled();
  });
  it('checks backend reachability before preparing a paid purchase', async () => {
    m.command.mockResolvedValueOnce({ ok: true, result: 'PONG' });
    await expect(assertReceiptBindingStore()).resolves.toBeUndefined();
    m.command.mockResolvedValueOnce({ ok: false, result: null });
    await expect(assertReceiptBindingStore()).rejects.toMatchObject({ code: 'RECEIPT_STORE_UNAVAILABLE' });
  });
});
