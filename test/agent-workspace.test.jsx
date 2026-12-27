// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import AgentWorkspace, { safeWorkUrl } from '../src/components/AgentWorkspace.jsx';
afterEach(() => { cleanup(); vi.useRealTimers(); });
const goal = 'Analyze BTC technicals and risk';
const plan = { goal, locale: 'en', planDigest: 'a'.repeat(64), steps: [{ id: 'market_analyst', label: 'Market Analyst', toolId: 'world.market' }] };
const mission = { id: 'job-1', goal, status: 'Running', version: 7, plan: ['market_analyst', 'final_judge'].map(id => ({ id })) };
function api(overrides = {}) { return { list: vi.fn().mockResolvedValue({ available: true, missions: [] }), preview: vi.fn().mockResolvedValue({ plan }), start: vi.fn().mockResolvedValue({ mission }), detail: vi.fn().mockResolvedValue({ mission, tasks: [{ id: 't1', status: 'completed', agent_id: 'market_analyst' }, { id: 't2', status: 'running', agent_id: 'final_judge' }], evidence: [] }), command: vi.fn().mockResolvedValue({ mission: { ...mission, status: 'Paused' } }), ...overrides }; }
async function preview(a) {
  render(<AgentWorkspace locale="en" api={a} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Preview plan' }).disabled).toBe(true));
  fireEvent.change(screen.getByLabelText('What would you like researched?'), { target: { value: goal } });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Preview plan' }).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Preview plan' }));
  await screen.findByRole('button', { name: 'Confirm and start research' });
}
describe('Agent workspace', () => {
  it('never starts on preview, then shows actual 1/2 progress after explicit confirmation', async () => {
    const a = api(); await preview(a); expect(a.start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and start research' }));
    await waitFor(() => expect(a.start).toHaveBeenCalledTimes(1));
    await screen.findByRole('progressbar'); expect(screen.getByRole('progressbar').value).toBe(1); expect(screen.getByRole('progressbar').max).toBe(2);
  });
  it('editing invalidates approval and syncs draft with chat', async () => {
    const a = api(), change = vi.fn(); render(<AgentWorkspace locale="en" api={a} onDraftChange={change} />);
    fireEvent.change(screen.getByLabelText('What would you like researched?'), { target: { value: goal } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Preview plan' }).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Preview plan' })); await screen.findByRole('button', { name: 'Confirm and start research' });
    fireEvent.change(screen.getByLabelText('What would you like researched?'), { target: { value: 'Analyze ETH price' } });
    expect(screen.queryByRole('button', { name: 'Confirm and start research' })).toBeNull(); expect(change).toHaveBeenLastCalledWith('Analyze ETH price');
  });
  it('passes actual mission version on pause', async () => {
    const a = api({ list: vi.fn().mockResolvedValue({ available: true, missions: [mission] }) }); render(<AgentWorkspace locale="en" api={a} />);
    fireEvent.click(await screen.findByRole('button', { name: /Analyze BTC/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pause' }));
    await waitFor(() => expect(a.command).toHaveBeenCalledWith('job-1', 'pause', 7, expect.any(AbortSignal)));
  });
  it('disables execution on worker outage and allows retry', async () => {
    const a = api({ list: vi.fn().mockRejectedValue(new Error('WORKER_UNAVAILABLE')) }); render(<AgentWorkspace locale="en" draft={goal} api={a} />);
    await screen.findByRole('alert'); expect(screen.getByRole('button', { name: 'Preview plan' }).disabled).toBe(true);
    a.list.mockResolvedValue({ available: true, missions: [] }); fireEvent.click(screen.getByRole('button', { name: 'Refresh status' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Preview plan' }).disabled).toBe(false));
  });
  it('retains the approved plan after failed start for a safe retry', async () => {
    const a = api({ start: vi.fn().mockRejectedValue(new Error('NETWORK_FAILURE')) }); await preview(a);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and start research' })); await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: 'Confirm and start research' }).disabled).toBe(false);
  });
  it('renders results as text, suppresses executable links and offers back to chat', async () => {
    const back = vi.fn(); const a = api({ list: vi.fn().mockResolvedValue({ available: true, missions: [mission] }), detail: vi.fn().mockResolvedValue({ mission: { ...mission, status: 'Completed', result: { summary: '<img src=x onerror=alert(1)>', modelStatus: 'not_requested' } }, tasks: [], evidence: [{ id: 'e1', source: 'unsafe', source_url: 'javascript:alert(1)' }] }) });
    const { container } = render(<AgentWorkspace locale="en" api={a} onBack={back} />);
    fireEvent.click(await screen.findByRole('button', { name: /Analyze BTC/ })); await screen.findByText('<img src=x onerror=alert(1)>');
    expect(container.querySelector('img')).toBeNull(); expect(container.querySelector('a')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull(); fireEvent.click(screen.getByRole('button', { name: 'Back to chat' })); expect(back).toHaveBeenCalledTimes(1);
  });
  it('ignores late detail responses after switching task', async () => {
    let finish;
    const a = api({ list: vi.fn().mockResolvedValue({ available: true, missions: [mission, { ...mission, id: 'job-2', goal: 'Analyze ETH price' }] }), detail: vi.fn().mockImplementation(id => id === 'job-1' ? new Promise(resolve => { finish = resolve; }) : Promise.resolve({ mission: { ...mission, id, goal: 'ETH result' }, tasks: [] })) });
    render(<AgentWorkspace locale="en" api={a} />); fireEvent.click(await screen.findByRole('button', { name: /Analyze BTC/ }));
    await waitFor(() => expect(finish).toBeTypeOf('function'));
    fireEvent.click(screen.getByRole('button', { name: /Analyze ETH/ })); await screen.findByText('ETH result');
    finish({ mission: { ...mission, goal: 'STALE RESULT' } }); await Promise.resolve(); expect(screen.queryByText('STALE RESULT')).toBeNull();
  });
  it('allows only credential-free absolute HTTP(S) sources', () => {
    for (const url of ['javascript:alert(1)', 'data:text/html,test', '/relative', 'https://user:secret@example.com']) expect(safeWorkUrl(url)).toBeNull();
    expect(safeWorkUrl('https://example.com/source')).toBe('https://example.com/source');
  });
});

it('polls active work in 5 seconds, retaining progress while the next detail is pending', async () => {
  vi.useFakeTimers();
  const a = api(); render(<AgentWorkspace locale="en" initialMissionId="job-1" api={a} />);
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByRole('progressbar')).toBeTruthy();
  let finish; a.detail.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(a.detail).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('progressbar').value).toBe(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(30000); });
  expect(a.detail).toHaveBeenCalledTimes(2); // no overlap
  await act(async () => finish({ mission: { ...mission, status: 'Completed' }, tasks: [{ id: 't1', agent_id: 'market_analyst', status: 'completed' }] }));
  expect(screen.getByRole('progressbar').value).toBe(1);
});
it('marks retained reports stale and blocks commands on failure, then recovers automatically', async () => {
  vi.useFakeTimers();
  const a = api(); render(<AgentWorkspace locale="en" initialMissionId="job-1" api={a} />);
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByRole('progressbar')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Pause' }).disabled).toBe(false);
  a.detail.mockRejectedValueOnce(Error('do-not-display-credentials'));
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(screen.getByRole('button', { name: 'Pause' }).disabled).toBe(true);
  expect(screen.getByText(/Stored report; fresh connection/)).toBeTruthy();
  expect(document.body.textContent).not.toContain('do-not-display-credentials');
  await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
  expect(screen.getByRole('button', { name: 'Pause' }).disabled).toBe(false);
  expect(screen.queryByRole('alert')).toBeNull();
});
it('aborts on hide, does not poll in background, and refreshes on return', async () => {
  vi.useFakeTimers();
  const a = api(); render(<AgentWorkspace locale="en" initialMissionId="job-1" api={a} />);
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByRole('progressbar')).toBeTruthy();
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  fireEvent(document, new Event('visibilitychange'));
  await act(async () => { await vi.advanceTimersByTimeAsync(70000); });
  expect(a.list).toHaveBeenCalledTimes(1);
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  fireEvent(document, new Event('visibilitychange'));
  await act(async () => { await Promise.resolve(); });
  expect(a.list).toHaveBeenCalledTimes(2);
});
it('shows actual queue diagnostics without asserting live sources, model intelligence or cortex linkage', async () => {
  const a = api({ list: vi.fn().mockResolvedValue({ available: false, missions: [], health: { checks: { durable: false, worker: false } } }) });
  render(<AgentWorkspace locale="en" cortex={{ ready: true, paused: true }} api={a} />);
  await screen.findByText('Unavailable', { exact: true });
  expect(screen.getByText('Not requested · $0 budget')).toBeTruthy();
  expect(screen.getByText('Paused', { exact: true })).toBeTruthy();
  expect(screen.getByText('Not verified by queue connectivity')).toBeTruthy();
});

it('refreshes when reselecting the current task instead of permanently disabling its controls', async () => {
  const a = api({ list: vi.fn().mockResolvedValue({ available: true, missions: [mission] }) });
  render(<AgentWorkspace locale="en" api={a} initialMissionId="job-1" />);
  await screen.findByRole('progressbar');
  fireEvent.click(screen.getByRole('button', { name: /Analyze BTC/ }));
  await waitFor(() => expect(a.detail).toHaveBeenCalledTimes(2));
  expect(screen.getByRole('button', { name: 'Pause' }).disabled).toBe(false);
});
it('surfaces recorded evidence limits and disagreement without printing raw internal errors', async () => {
  const a = api({ detail: vi.fn().mockResolvedValue({ mission: { ...mission, error: 'secret-internal-message' }, tasks: [], insights: { counts: { recordedVerified: 2, receipts: 4, expired: 1, unknownTime: 1 }, coverage: { completed: 2, expected: 5 }, opposingStances: true } }) });
  render(<AgentWorkspace locale="en" api={a} initialMissionId="job-1" />);
  await screen.findByTestId('work-evidence-health');
  expect(screen.getByText(/opposing bullish\/bearish/)).toBeTruthy();
  expect(screen.getByText(/not a fresh market check/)).toBeTruthy();
  expect(document.body.textContent).not.toContain('secret-internal-message');
});

it('counts unmaterialized planned stages in Workspace progress', async () => {
  const a = api({ detail: vi.fn().mockResolvedValue({ mission: { ...mission, plan: ['market_analyst', 'technical_analyst', 'risk_manager', 'final_judge'].map(id => ({ id })) }, tasks: [{ id: 't1', agent_id: 'market_analyst', status: 'completed' }], evidence: [] }) });
  render(<AgentWorkspace locale="en" initialMissionId="job-1" api={a} />);
  const meter = await screen.findByRole('progressbar'); expect(meter.value).toBe(1); expect(meter.max).toBe(4);
});
it('makes unknown full-plan progress indeterminate instead of inventing 100%', async () => {
  const a = api({ detail: vi.fn().mockResolvedValue({ mission: { ...mission, plan: undefined }, tasks: [{ id: 't1', agent_id: 'market_analyst', status: 'completed' }], evidence: [] }) });
  render(<AgentWorkspace locale="en" initialMissionId="job-1" api={a} />);
  expect((await screen.findByRole('progressbar')).hasAttribute('value')).toBe(false);
  expect(screen.getByText(/no overall completion percentage/)).toBeTruthy();
});
