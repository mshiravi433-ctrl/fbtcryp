// @vitest-environment jsdom
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({ account: null, resolve: null }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key) => key }) }));
vi.mock('../src/context/TelegramContext', () => ({ useTelegram: () => ({}) }));
vi.mock('../src/context/WalletContext', () => ({ shortAddress: (a) => a }));
vi.mock('../src/components/Sheet', () => ({ default: ({ children, open }) => open ? <div>{children}</div> : null }));
vi.mock('../src/lib/solanaWallet', async (importOriginal) => ({
  ...await importOriginal(),
  canUseMwa: () => true,
  solanaWalletAvailable: () => false,
  mwaWalletAccountAddress: () => mocks.account,
  connectSolana: () => new Promise((resolve) => { mocks.resolve = resolve; })
}));
import SolanaConnectSheet from '../src/components/SolanaConnectSheet';

beforeEach(() => { mocks.account = null; mocks.resolve = null; localStorage.clear(); });
afterEach(cleanup);

it('exits connecting when MWA publishes the approved account even if connect remains pending', async () => {
  const onConnected = vi.fn();
  render(<SolanaConnectSheet open onClose={() => {}} onConnected={onConnected} />);
  fireEvent.click(screen.getByTestId('sol-connect-mwa'));
  expect(screen.getByText('wallet.connecting')).toBeTruthy();
  mocks.account = 'ApprovedSolanaAddress';
  act(() => window.dispatchEvent(new Event('focus')));
  await waitFor(() => expect(onConnected).toHaveBeenCalledWith('ApprovedSolanaAddress'));
  expect(screen.getByText('solana.connect.doneTitle')).toBeTruthy();
  await act(async () => mocks.resolve('ApprovedSolanaAddress'));
  expect(onConnected).toHaveBeenCalledTimes(1);
});
