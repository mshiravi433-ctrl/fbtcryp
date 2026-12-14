// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
const state = vi.hoisted(() => ({ provider: null, result: null, wallet: null }));
vi.mock('../src/lib/wc', async (original) => ({
  ...await original(), createWcSession: () => ({
    on: () => () => {}, restore: async () => ({ ok: false, code: 'WC_NO_SESSION' }),
    connect: async () => state.result, cancel: async () => true, disconnect: async () => true
  })
}));
// Only the external read RPC is mocked. Wallet adaptation uses real ethers.
vi.mock('ethers', async original => ({
  ...await original(),
  JsonRpcProvider: class { getBalance = async () => 1000000000000000000n; },
  FallbackProvider: class { getBalance = async () => 1000000000000000000n; }
}));
import { WalletProvider, useWallet } from '../src/context/WalletContext';
const A = '0x' + '1'.repeat(40), B = '0x' + '2'.repeat(40);
function Probe() { state.wallet = useWallet(); return null; }
function makeProvider(chainId = 56) {
  const listeners = new Map();
  const provider = {
    chainId, accounts: [A], session: { namespaces: { eip155: { chains: [`eip155:${chainId}`], methods: ['eth_sendTransaction'], accounts: [`eip155:${chainId}:${A}`] } } },
    on: (event, fn) => { if (!listeners.has(event)) listeners.set(event, new Set()); listeners.get(event).add(fn); },
    removeListener: (event, fn) => listeners.get(event)?.delete(fn),
    request: vi.fn(async ({ method }) => {
      if (method === 'eth_accounts') return provider.accounts;
      if (method === 'eth_chainId') return `0x${provider.chainId.toString(16)}`;
      throw new Error(`unexpected ${method}`);
    }),
    emit: (event, value) => { for (const fn of listeners.get(event) ?? []) fn(value); }
  };
  return provider;
}
beforeEach(() => { localStorage.clear(); state.provider = makeProvider(); state.result = { ok: true, provider: state.provider, address: A, chainId: 56 }; });
afterEach(() => { cleanup(); localStorage.clear(); state.wallet = null; });
async function connect() {
  render(<WalletProvider><Probe /></WalletProvider>);
  let ok;
  await act(async () => { ok = await state.wallet.connectWalletConnect(); });
  expect(ok).toBe(true);
  await waitFor(() => expect(state.wallet.address).toBe(A));
}
describe('WalletConnect account/network adaptation', () => {
  it('resolves a missing result address through eth_accounts without prompting', async () => {
    state.result.address = null;
    await connect();
    expect(state.provider.request.mock.calls.some(([args]) => args.method === 'eth_accounts')).toBe(true);
    expect(state.provider.request.mock.calls.some(([args]) => args.method === 'eth_requestAccounts')).toBe(false);
  });
  it('preserves unsupported wallet network and does not show BNB balance', async () => {
    state.provider = makeProvider(999999); state.result = { ok: true, provider: state.provider, address: A, chainId: 999999 };
    await connect();
    expect(state.wallet.chainId).toBe(999999);
    expect(state.wallet.chain.unsupported).toBe(true);
    expect(state.wallet.nativeBalance).toBe(null);
  });
  it('honours account changes and replaces the account-bound signer', async () => {
    await connect();
    await act(async () => { state.provider.accounts = [B]; state.provider.emit('accountsChanged', [B]); });
    await waitFor(() => expect(state.wallet.address).toBe(B));
    await waitFor(() => expect(state.wallet.getSigner()).not.toBe(null));
    expect((await state.wallet.getSigner().getAddress()).toLowerCase()).toBe(B);
  });
  it('accepts CAIP chainChanged and preserves unsupported chain after connect', async () => {
    await connect();
    await act(async () => { state.provider.chainId = 999999; state.provider.emit('chainChanged', 'eip155:999999'); });
    await waitFor(() => expect(state.wallet.chainId).toBe(999999));
    expect(state.wallet.chain.native.symbol).not.toBe('BNB');
    expect(state.wallet.nativeBalance).toBe(null);
  });
  it('ignores malformed chain events and transient empty WC account events', async () => {
    await connect();
    await act(async () => { state.provider.emit('chainChanged', 'garbage'); state.provider.emit('accountsChanged', []); });
    expect(state.wallet.chainId).toBe(56); expect(state.wallet.address).toBe(A);
  });
});
