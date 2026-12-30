// @vitest-environment jsdom
import { afterEach, it, expect, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
const m = vi.hoisted(() => ({ history: vi.fn() }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key) => key }) }));
vi.mock('../src/services/cross-chain', async (importOriginal) => ({ ...(await importOriginal()), crossChainService: { getHistory: m.history }, recordTransaction: vi.fn(), fromBaseUnits: (x) => x }));
import CrossChainHistory from '../src/components/crosschain/CrossChainHistory.jsx';
afterEach(() => { cleanup(); localStorage.clear(); vi.clearAllMocks(); });
it('ignores an old wallet history response after the connected wallet changes', async () => {
  let resolveOld, resolveNew;
  m.history.mockImplementationOnce(() => new Promise((r) => { resolveOld = r; })).mockImplementationOnce(() => new Promise((r) => { resolveNew = r; }));
  const { rerender } = render(<CrossChainHistory wallet="Alice" />);
  await act(async () => {});
  rerender(<CrossChainHistory wallet="Bob" />);
  await act(async () => {});
  const row = { id: 'new', status: 'BRIDGING', executionStatus: 'SUBMITTED', fromAmount: '2', toolName: 'BOB_TRANSFER', createdAt: 1 };
  await act(async () => { resolveNew([row]); });
  expect(screen.getByText(/BOB_TRANSFER/)).toBeTruthy();
  await act(async () => { resolveOld([{ ...row, id: 'old', toolName: 'ALICE_TRANSFER' }]); });
  expect(screen.queryByText(/ALICE_TRANSFER/)).toBeNull();
  expect(screen.getByText(/BOB_TRANSFER/)).toBeTruthy();
});
