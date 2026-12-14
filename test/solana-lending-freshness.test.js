import { describe, it, expect } from 'vitest';
import { solanaReserveFacts, solanaPositionFacts, solanaSnapshotStatus } from '../src/lib/solanaLendingInsights.js';

describe('Solana lending does not invent measurements', () => {
  it.each([null, undefined, '', '  ', false])('does not coerce missing data %s into a zero rate', (value) => {
    expect(solanaReserveFacts({ asset: {
      symbol: 'SOL', availableLiquidity: value, borrowed: value,
      supplyApyPct: value, borrowApyPct: 3, supplyCap: value,
    } })).toEqual([]);
    expect(solanaPositionFacts({ account: { totalDebtUsd: 100, healthFactor: value, availableBorrowsUsd: value } })).toEqual([]);
  });
  it('keeps a real zero supply APY meaningful', () => {
    expect(solanaReserveFacts({ asset: { symbol: 'USDC', supplyApyPct: 0, borrowApyPct: 3 } }))
      .toContainEqual(expect.objectContaining({ id: 'rateSpread', values: expect.objectContaining({ spread: 3, supply: 0 }) }));
  });
});
describe('source freshness', () => {
  const now = Date.parse('2026-12-04T12:00:00Z');
  const snapshot = { ok: true, dataStatus: 'live', readAt: new Date(now).toISOString() };
  it('only labels an actually recent chain read live', () => {
    expect(solanaSnapshotStatus(snapshot, now)).toBe('live');
    expect(solanaSnapshotStatus({ ...snapshot, readAt: undefined }, now)).toBe('unavailable');
    expect(solanaSnapshotStatus({ ...snapshot, readAt: new Date(now + 60_000).toISOString() }, now)).toBe('unavailable');
  });
  it('labels old or server-stale snapshots cached even if transport succeeded', () => {
    expect(solanaSnapshotStatus(snapshot, now + 90_001)).toBe('cached');
    expect(solanaSnapshotStatus({ ...snapshot, stale: true }, now)).toBe('cached');
  });
  it('does not hide a partial reserve read or a failed response', () => {
    expect(solanaSnapshotStatus({ ...snapshot, failures: ['USDC'] }, now)).toBe('partial');
    expect(solanaSnapshotStatus({ ...snapshot, ok: false }, now)).toBe('unavailable');
  });
});
