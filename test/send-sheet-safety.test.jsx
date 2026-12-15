// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../src/i18n/locales/en.json';
const state = vi.hoisted(() => ({ wallet: null, balance: 1000000000000000001n, provider: null, send: vi.fn(), read: vi.fn() }));
vi.mock('../src/context/WalletContext', () => ({ useWallet: () => state.wallet }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key, values = {}) => String(key.split('.').reduce((o, k) => o?.[k], en) ?? key).replace(/\{\{(\w+)\}\}/g, (_, k) => values[k] ?? '') }) }));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));
vi.mock('../src/components/Sheet', () => ({ default: ({ open, children }) => open ? <div>{children}</div> : null }));
vi.mock('../src/components/QrScanner', () => ({ default: () => null, scannerSupported: () => false }));
vi.mock('../src/lib/tokenIcon', () => ({ default: () => null }));
vi.mock('../src/lib/intent-ai', async () => await import('../src/lib/intent-ai/addressShield.js'));
vi.mock('../src/lib/swap', async () => {
  const { formatSendAmount } = await import('../src/lib/sendAmount.js');
  return {
    formatUnitsExact: formatSendAmount, NATIVE_GAS_FLOOR: { 1: 0.0035, 56: 0.0015 },
    getTokenBalance: (...args) => state.read(...args), sendToken: (...args) => state.send(...args)
  };
});
import SendSheet from '../src/components/SendSheet.jsx';
const A = '0x' + '1'.repeat(40), B = '0x' + '2'.repeat(40), C = '0x' + '3'.repeat(40);
const signer = { getAddress: async () => A };
const tick = ms => new Promise(resolve => setTimeout(resolve, ms));
function mount(props = {}) { return render(<SendSheet open onClose={() => {}} {...props} />); }
async function fill(amount = '0.1') {
  await waitFor(() => expect(screen.getByText(/Balance:/).textContent).toContain('1.000000000000000001'));
  fireEvent.change(screen.getByPlaceholderText('0x…'), { target: { value: B } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Amount' }), { target: { value: amount } });
  const checkbox = screen.queryByRole('checkbox');
  if (checkbox) fireEvent.click(checkbox);
  await waitFor(() => expect(screen.getByRole('button', { name: /Review transfer/ }).disabled).toBe(false));
}
beforeEach(() => {
  localStorage.clear(); state.balance = 1000000000000000001n; state.send.mockReset(); state.read.mockReset();
  state.provider = { getBalance: vi.fn(async () => 1000000000000000000n), getFeeData: vi.fn(async () => ({ gasPrice: 1000000000n })), getCode: vi.fn(async () => '0x'), getTransactionCount: vi.fn(async () => 2), resolveName: vi.fn(async () => B) };
  state.read.mockImplementation(async provider => { expect(provider).toBe(state.provider); return { raw: state.balance, formatted: Number(state.balance) / 1e18 }; });
  state.send.mockResolvedValue({ hash: '0x' + 'f'.repeat(64), wait: async () => null });
  state.wallet = { address: A, chainId: 1, chainOk: true, mode: 'wc', getReadProvider: vi.fn(async () => state.provider), getSigner: () => signer, ensureSigner: vi.fn(async () => signer), refreshBalance: vi.fn() };
});
afterEach(() => { cleanup(); localStorage.clear(); });
describe('send sheet safety (no real transactions)', () => {
  it('awaits async provider and uses the selected non-default chain for balance, risk and gas', async () => {
    mount(); await fill();
    fireEvent.click(screen.getByRole('button', { name: /Review transfer/ }));
    await act(async () => { await tick(500); });
    expect(state.provider.getFeeData).toHaveBeenCalled();
    expect(state.provider.getCode).toHaveBeenCalledWith(B);
    expect(state.wallet.getReadProvider.mock.calls.every(([id]) => id === 1)).toBe(true);
  });
  it('keeps exact native Max, including the last wei', async () => {
    mount(); await fill(); fireEvent.click(screen.getByRole('button', { name: 'Max' }));
    expect(screen.getByRole('textbox', { name: 'Amount' }).value).toBe('0.996500000000000001');
  });
  it('refuses too many decimal places before review', async () => {
    mount(); await fill();
    fireEvent.change(screen.getByRole('textbox', { name: 'Amount' }), { target: { value: '0.0000000000000000001' } });
    expect(screen.getByRole('button', { name: /Review transfer/ }).disabled).toBe(true);
    expect(state.send).not.toHaveBeenCalled();
  });
  it('invalidates a reviewed send on an account change', async () => {
    const view = mount(); await fill(); fireEvent.click(screen.getByRole('button', { name: /Review transfer/ }));
    state.wallet = { ...state.wallet, address: C };
    view.rerender(<SendSheet open onClose={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Confirm and send' })).toBe(null);
    expect(state.send).not.toHaveBeenCalled();
  });
  it('blocks duplicate confirms while awaiting the signer and keeps the confirmation screen visible', async () => {
    let resolve; state.wallet.ensureSigner.mockImplementation(() => new Promise(r => { resolve = r; }));
    mount(); await fill(); fireEvent.click(screen.getByRole('button', { name: /Review transfer/ }));
    const confirm = screen.getByRole('button', { name: 'Confirm and send' });
    fireEvent.click(confirm); fireEvent.click(confirm);
    expect(screen.getByRole('button', { name: 'Sending…' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Back' }).disabled).toBe(true);
    await act(async () => { resolve(signer); });
    await waitFor(() => expect(state.send).toHaveBeenCalledTimes(1));
    expect(state.wallet.ensureSigner).toHaveBeenCalledTimes(1);
  });
  it('does not send if account changes during asynchronous signer restoration', async () => {
    let resolve; state.wallet.ensureSigner.mockImplementation(() => new Promise(r => { resolve = r; }));
    const view = mount(); await fill(); fireEvent.click(screen.getByRole('button', { name: /Review transfer/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and send' }));
    state.wallet = { ...state.wallet, address: C };
    view.rerender(<SendSheet open onClose={() => {}} />);
    await act(async () => { resolve(signer); });
    expect(state.send).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('changed');
  });
  it('refuses a signer belonging to a different account', async () => {
    state.wallet.ensureSigner.mockResolvedValue({ getAddress: async () => C });
    mount(); await fill(); fireEvent.click(screen.getByRole('button', { name: /Review transfer/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and send' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('changed'));
    expect(state.send).not.toHaveBeenCalled();
  });
  it('rejects a signer bound to a different network', async () => {
    state.wallet.ensureSigner.mockResolvedValue({ getAddress: async () => A, provider: { getNetwork: async () => ({ chainId: 56n }) } });
    mount(); await fill(); fireEvent.click(screen.getByRole('button', { name: /Review transfer/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and send' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('changed'));
    expect(state.send).not.toHaveBeenCalled();
  });
  it('locks confirmation when native amount plus gas exceeds the balance', async () => {
    mount(); await fill('1'); fireEvent.click(screen.getByRole('button', { name: /Review transfer/ }));
    await waitFor(() => expect(state.provider.getFeeData).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Confirm and send' }).disabled).toBe(true));
    expect(state.send).not.toHaveBeenCalled();
  });
  it('invalidates a reviewed transfer after a network change', async () => {
    const view = mount(); await fill(); fireEvent.click(screen.getByRole('button', { name: /Review transfer/ }));
    state.wallet = { ...state.wallet, chainId: 56 };
    view.rerender(<SendSheet open onClose={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Confirm and send' })).toBe(null);
    expect(state.send).not.toHaveBeenCalled();
  });
  it('does not describe failed recipient RPC checks as clean', async () => {
    state.provider.getCode.mockRejectedValue(new Error('offline'));
    state.provider.getTransactionCount.mockRejectedValue(new Error('offline'));
    mount(); await fill();
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('unavailable'));
    expect(screen.queryByText(/Address checks out/)).toBe(null);
  });
  it('keeps a submitted transaction visible even if refreshing balance fails', async () => {
    state.wallet.refreshBalance.mockImplementation(() => { throw new Error('refresh failed'); });
    mount(); await fill(); fireEvent.click(screen.getByRole('button', { name: /Review transfer/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and send' }));
    await waitFor(() => expect(screen.getByText('Transfer submitted')).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Confirm and send' })).toBe(null);
    expect(state.send).toHaveBeenCalledTimes(1);
  });
  it('offers retry without a guessed zero when the balance RPC fails', async () => {
    state.read.mockRejectedValueOnce(new Error('offline'));
    mount();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry balance' })).toBeTruthy());
    expect(screen.getByRole('button', { name: /Review transfer/ }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Retry balance' }));
    await waitFor(() => expect(screen.getByText(/Balance:/).textContent).toContain('1.000000000000000001'));
  });
  it('records a real hash and updates the submitted screen when the matching receipt mines', async () => {
    const hash = '0x' + 'a'.repeat(64);
    let settle;
    state.send.mockResolvedValue({ hash, wait: () => new Promise(resolve => { settle = resolve; }) });
    mount(); await fill(); fireEvent.click(screen.getByRole('button', { name: /Review transfer/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and send' }));
    await waitFor(() => expect(screen.getByText('Transfer submitted')).toBeTruthy());
    expect(screen.getByText(hash)).toBeTruthy();
    await act(async () => { settle({ hash, status: 1, blockNumber: 9 }); });
    await waitFor(() => expect(screen.getByText('Mined successfully')).toBeTruthy());
    expect(state.send).toHaveBeenCalledTimes(1);
  });
  it('shows a reverted receipt without returning to an enabled Send button', async () => {
    const hash = '0x' + 'a'.repeat(64);
    state.send.mockResolvedValue({ hash, wait: async () => ({ hash, status: 0, blockNumber: 9 }) });
    mount(); await fill(); fireEvent.click(screen.getByRole('button', { name: /Review transfer/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and send' }));
    await waitFor(() => expect(screen.getByText('Reverted')).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Confirm and send' })).toBe(null);
  });
  it.each(['socket timeout', 'request denied by proxy'])('locks ambiguous submission (%s) instead of enabling a duplicate send', async message => {
    state.send.mockRejectedValue(new Error(message));
    mount(); await fill(); fireEvent.click(screen.getByRole('button', { name: /Review transfer/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and send' }));
    await waitFor(() => expect(screen.getByText('Submission status is uncertain')).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Confirm and send' })).toBe(null);
    expect(screen.queryByRole('button', { name: /Review transfer/ })).toBe(null);
    expect(state.send).toHaveBeenCalledTimes(1);
  });
  it('does not claim submission succeeded if the wallet returned no valid hash', async () => {
    state.send.mockResolvedValue({ hash: 'not-a-hash' });
    mount(); await fill(); fireEvent.click(screen.getByRole('button', { name: /Review transfer/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and send' }));
    await waitFor(() => expect(screen.getByText('Submission status is uncertain')).toBeTruthy());
    expect(screen.queryByText('Transfer submitted')).toBe(null);
  });
  it('retains a hash supplied with an ambiguous wallet error', async () => {
    const hash = '0x' + 'a'.repeat(64);
    state.send.mockRejectedValue(Object.assign(new Error('RPC disconnected'), { transactionHash: hash }));
    mount(); await fill(); fireEvent.click(screen.getByRole('button', { name: /Review transfer/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and send' }));
    await waitFor(() => expect(screen.getByText(hash)).toBeTruthy());
    expect(screen.getByText('Submission status is uncertain')).toBeTruthy();
    const rows = JSON.parse(localStorage.getItem('fbt.wallet.transfers.v1'));
    expect(rows[0].hash).toBe(hash); expect(rows[0].status).toBe('pending');
    expect(state.send).toHaveBeenCalledTimes(1);
  });
  it('keeps explicit wallet rejection actionable without automatically retrying', async () => {
    state.send.mockRejectedValue(Object.assign(new Error('user rejected'), { code: 4001 }));
    mount(); await fill(); fireEvent.click(screen.getByRole('button', { name: /Review transfer/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and send' }));
    await waitFor(() => expect(screen.getByText('You rejected the request in your wallet.')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Confirm and send' })).toBeTruthy();
    expect(state.send).toHaveBeenCalledTimes(1);
  });
  it('keeps the submitted hash visible if the wallet switches to an unsupported network during send', async () => {
    const hash = '0x' + 'a'.repeat(64);
    let finish;
    state.send.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const view = mount(); await fill(); fireEvent.click(screen.getByRole('button', { name: /Review transfer/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and send' }));
    await waitFor(() => expect(state.send).toHaveBeenCalledTimes(1));
    state.wallet = { ...state.wallet, chainId: 999999, chainOk: false };
    view.rerender(<SendSheet open onClose={() => {}} />);
    await act(async () => { finish({ hash, wait: async () => null }); });
    await waitFor(() => expect(screen.getByText(hash)).toBeTruthy());
    expect(screen.getByText('Transfer submitted')).toBeTruthy();
  });
  it('resolves ENS with the actual async provider', async () => {
    mount(); fireEvent.change(screen.getByPlaceholderText('0x…'), { target: { value: 'alice.eth' } });
    await waitFor(() => expect(screen.getByPlaceholderText('0x…').value).toBe(B));
    expect(state.provider.resolveName).toHaveBeenCalledWith('alice.eth');
  });
  it('does not reuse an initial token from the previous network', async () => {
    const token = { symbol: 'CUSTOM', address: C, decimals: 6 };
    const view = mount({ token });
    await waitFor(() => expect(state.read).toHaveBeenCalled());
    expect(state.read.mock.calls.at(-1)[1].symbol).toBe('CUSTOM');
    state.wallet = { ...state.wallet, chainId: 56 };
    view.rerender(<SendSheet open token={token} onClose={() => {}} />);
    await waitFor(() => expect(state.read.mock.calls.at(-1)[1].symbol).toBe('BNB'));
  });
});
