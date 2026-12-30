// @vitest-environment jsdom
import { afterEach, it, expect, vi } from 'vitest';
import { act, cleanup, render, screen, fireEvent } from '@testing-library/react';
const m = vi.hoisted(() => ({ history: vi.fn(), status: vi.fn() }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key) => key }) }));
vi.mock('../src/services/cross-chain', async (importOriginal) => ({ ...(await importOriginal()), crossChainService: { getHistory: m.history, getStatus: m.status }, recordTransaction: vi.fn(), fromBaseUnits: (x) => x }));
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

it('verifies only the selected DLN row on an explicit click, never a signing retry or background status sweep', async () => {
  const row = { id:'canonical',provider:'dln',walletAddress:'Alice',sourceTxHash:'0xpublic',executionStatus:'SUBMITTED',status:'BRIDGING',createdAt:1 };
  m.history.mockResolvedValue([row]);
  m.status.mockResolvedValue({transaction:{...row,executionStatus:'COMPLETED',status:'COMPLETED',destinationTxHash:'0xdestination'}});
  render(<CrossChainHistory wallet="Alice"/>);await act(async()=>{});
  expect(m.status).not.toHaveBeenCalled();
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'crossChain.checkStatus'}));});
  expect(m.status).toHaveBeenCalledOnce();expect(m.status).toHaveBeenCalledWith('canonical');
  expect(screen.getByText(/crossChain.rowStatus.COMPLETED/)).toBeTruthy();
});
it('ignores verification results from a disconnected wallet',async()=>{
  let resolve;
  const row={id:'canonical',provider:'dln',walletAddress:'Alice',sourceTxHash:'0xpublic',executionStatus:'SUBMITTED',status:'BRIDGING',createdAt:1};
  m.history.mockResolvedValueOnce([row]).mockResolvedValueOnce([]);
  m.status.mockImplementation(()=>new Promise((r)=>{resolve=r;}));
  const {rerender}=render(<CrossChainHistory wallet="Alice"/>);await act(async()=>{});
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'crossChain.checkStatus'}));});
  rerender(<CrossChainHistory wallet="Bob"/>);await act(async()=>{});
  await act(async()=>{resolve({transaction:{...row,executionStatus:'COMPLETED',status:'COMPLETED'}});});
  expect(screen.queryByText(/crossChain.rowStatus.COMPLETED/)).toBeNull();
});
it('does not apply a status result for a case-distinct base58 wallet',async()=>{
  const row={id:'canonical',provider:'dln',walletAddress:'AcmeBase58Wallet',sourceTxHash:'public',executionStatus:'SUBMITTED',status:'BRIDGING',createdAt:1};
  m.history.mockResolvedValue([row]);
  m.status.mockResolvedValue({transaction:{...row,walletAddress:'acmeBase58Wallet',executionStatus:'COMPLETED',status:'COMPLETED'}});
  render(<CrossChainHistory wallet="AcmeBase58Wallet"/>);await act(async()=>{});
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'crossChain.checkStatus'}));});
  expect(screen.queryByText(/crossChain.rowStatus.COMPLETED/)).toBeNull();
  expect(screen.getByText(/crossChain.rowStatus.SUBMITTED/)).toBeTruthy();
});
it('explains unsupported proof routes instead of silently leaving a status click without feedback',async()=>{
  const row={id:'canonical',provider:'dln',walletAddress:'Alice',sourceTxHash:'public',executionStatus:'SUBMITTED',status:'BRIDGING',createdAt:1};
  m.history.mockResolvedValue([row]);m.status.mockResolvedValue({transaction:row,providerError:'EXTERNAL_TRACKER_REQUIRED'});
  render(<CrossChainHistory wallet="Alice"/>);await act(async()=>{});
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'crossChain.checkStatus'}));});
  expect(screen.getByRole('status').textContent).toBe('crossChain.verificationExternal');
  expect(screen.getByText(/crossChain.rowStatus.SUBMITTED/)).toBeTruthy();
});
it('keeps verification feedback on a recovered local row when the server returns its canonical ID',async()=>{
  localStorage.setItem('fbt.dln.submissions.v1',JSON.stringify([{id:'local',remoteRecordId:'canonical',provider:'dln',walletAddress:'Alice',sourceTxHash:'public',executionStatus:'SUBMITTED',status:'BRIDGING',createdAt:1}]));
  m.history.mockResolvedValue([]);
  m.status.mockResolvedValue({transaction:{id:'canonical',walletAddress:'Alice',sourceTxHash:'public',executionStatus:'DESTINATION_PENDING',status:'BRIDGING',provider:'dln',createdAt:1}});
  render(<CrossChainHistory wallet="Alice"/>);await act(async()=>{});
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'crossChain.checkStatus'}));});
  expect(m.status).toHaveBeenCalledWith('canonical');
  expect(screen.getByRole('status').textContent).toBe('crossChain.verificationPending');
});
