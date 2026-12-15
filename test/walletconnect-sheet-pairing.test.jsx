// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../src/i18n/locales/en.json';
const state = vi.hoisted(() => ({ wallet: null, handoff: vi.fn() }));
vi.mock('../src/context/WalletContext', () => ({ useWallet: () => state.wallet }));
vi.mock('../src/context/TelegramContext', () => ({ useTelegram: () => ({ haptic: vi.fn() }) }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key.split('.').reduce((value, part) => value?.[part], en) ?? key }) }));
vi.mock('../src/components/Sheet', () => ({ default: ({ open, children }) => open ? <div role="dialog">{children}</div> : null }));
vi.mock('../src/components/WalletHealthPanel', () => ({ default: () => null }));
vi.mock('../src/lib/localWallet', () => ({ preloadWalletCrypto: async () => {}, hasVault: () => false, passwordStrength: () => ({}), createVaultWithSigner: vi.fn(), generateMnemonic: vi.fn(), validateMnemonic: () => false }));
vi.mock('../src/lib/wc', async original => ({ ...await original(), openWalletHandoff: (...args) => state.handoff(...args) }));
import WalletConnectSheet from '../src/components/WalletConnectSheet.jsx';
const URI = 'wc:' + 'a'.repeat(64) + '@2?relay-protocol=irn&symKey=' + 'b'.repeat(64);
beforeEach(() => {
  localStorage.clear(); state.handoff.mockReset(); state.handoff.mockResolvedValue({ ok: true, route: 'java-bridge' });
  state.wallet = { connecting: false, wcPairUri: null, wcModalActive: false, connectWalletConnect: vi.fn(() => new Promise(() => {})), cancelWcPairing: vi.fn(async () => true) };
});
afterEach(() => { cleanup(); localStorage.clear(); });
describe('real connection sheet pairing fallback and handoff', () => {
  it('shows wallet choices as soon as a live URI arrives without a visible AppKit, then hands off the same URI', async () => {
    const view = render(<WalletConnectSheet open onClose={vi.fn()} />);
    fireEvent.click(screen.getByText(en.wallet.wc));
    expect(state.wallet.connectWalletConnect).toHaveBeenCalledTimes(1);
    state.wallet = { ...state.wallet, connecting: true, wcPairUri: URI };
    view.rerender(<WalletConnectSheet open onClose={vi.fn()} />);
    const trust = await screen.findByRole('link', { name: /Trust Wallet/ });
    expect(trust.getAttribute('href')).toContain(encodeURIComponent(URI));
    fireEvent.click(trust);
    expect(state.handoff).toHaveBeenCalledTimes(1);
    expect(state.handoff.mock.calls[0][1]).toMatchObject({ pairingUri: URI, walletPackage: 'com.wallet.crypto.trustapp' });
    await waitFor(() => expect(document.querySelector('[data-route="java-bridge"]')).toBeTruthy());
    expect(state.wallet.connectWalletConnect).toHaveBeenCalledTimes(1);
  });
  it('never stacks our sheet over a visible AppKit and restores the same wallet choices if it cannot stay open', async () => {
    state.wallet = { ...state.wallet, connecting: true, wcPairUri: URI, wcModalActive: true };
    const view = render(<WalletConnectSheet open onClose={vi.fn()} />);
    expect(screen.queryByRole('dialog')).toBe(null);
    state.wallet = { ...state.wallet, wcModalActive: false };
    view.rerender(<WalletConnectSheet open onClose={vi.fn()} />);
    expect(await screen.findByRole('link', { name: /MetaMask/ })).toBeTruthy();
    expect(state.wallet.connectWalletConnect).not.toHaveBeenCalled();
  });
  it('keeps cancellation actionable on the fallback and does not create a second pairing', async () => {
    state.wallet = { ...state.wallet, connecting: true, wcPairUri: URI };
    render(<WalletConnectSheet open onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: en.common.cancel }));
    expect(state.wallet.cancelWcPairing).toHaveBeenCalledTimes(1);
    expect(state.wallet.connectWalletConnect).not.toHaveBeenCalled();
    expect(state.handoff).not.toHaveBeenCalled();
  });
});
