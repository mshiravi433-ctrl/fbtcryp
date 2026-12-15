// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { rememberConfirmedSend } from '../src/lib/confirmedSend.js';
import { readSendHistory } from '../src/lib/sendHistory.js';
const hash = '0x' + 'a'.repeat(64);
const owner = '0x' + '1'.repeat(40), address = '0x' + '2'.repeat(40);
beforeEach(() => localStorage.clear());
describe('submitted is not confirmed', () => {
  it('records only after a successful mined receipt', async () => {
    let settle;
    const pending = rememberConfirmedSend({ hash, wait: () => new Promise(resolve => { settle = resolve; }) }, { owner, address, chainId: 56 });
    await Promise.resolve();
    expect(readSendHistory(owner)).toHaveLength(0);
    settle({ hash, status: 1 }); await pending;
    expect(readSendHistory(owner)).toHaveLength(1);
  });
  it.each([0, null, undefined])('does not trust an unconfirmed/reverted recipient (%s)', async status => {
    expect(await rememberConfirmedSend({ hash, wait: async () => ({ hash, status }) }, { owner, address })).toBe(false);
    expect(readSendHistory(owner)).toHaveLength(0);
  });
  it('timeout/rejection does not record or retry the transaction', async () => {
    expect(await rememberConfirmedSend({ hash, wait: () => new Promise(() => {}) }, { owner, address }, { timeoutMs: 5 })).toBe(false);
    expect(await rememberConfirmedSend({ hash, wait: async () => { throw new Error('replaced/reverted'); } }, { owner, address })).toBe(false);
    expect(readSendHistory(owner)).toHaveLength(0);
  });
});

describe('recipient history belongs to a specific wallet', () => {
  it('does not grant trust from ownerless, malformed or other-account rows', () => {
    localStorage.setItem('fbt.send.history.v1', JSON.stringify([
      { address, owner: null, direction: 'out' },
      { address, owner: '0x' + '3'.repeat(40), direction: 'out' },
      { address, owner, direction: 'corrupt' }
    ]));
    expect(readSendHistory(owner)).toHaveLength(1);
    expect(readSendHistory(owner)[0].direction).toBe('in');
    expect(readSendHistory('invalid')).toHaveLength(0);
  });
});

describe('waiter receipt identity is authoritative', () => {
  it('does not trust a successful receipt for another transaction', async () => {
    const tx = { hash, wait: async () => ({ hash: '0x' + 'b'.repeat(64), status: 1 }) };
    expect(await rememberConfirmedSend(tx, { owner, address, chainId: 1 })).toBe(false);
    expect(readSendHistory(owner)).toHaveLength(0);
  });
  it.each([null, '', true, false, {}, 'success'])('rejects malformed receipt status %s', async status => {
    expect(await rememberConfirmedSend({ hash, wait: async () => ({ hash, status }) }, { owner, address, chainId: 1 })).toBe(false);
    expect(readSendHistory(owner)).toHaveLength(0);
  });
  it('requires a valid transaction hash and refuses hashless receipts', async () => {
    expect(await rememberConfirmedSend({ hash: 'bad', wait: async () => ({ hash, status: 1 }) }, { owner, address })).toBe(false);
    expect(await rememberConfirmedSend({ hash, wait: async () => ({ status: 1 }) }, { owner, address })).toBe(false);
    expect(readSendHistory(owner)).toHaveLength(0);
  });
});
