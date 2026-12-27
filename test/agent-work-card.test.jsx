// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import AgentWorkCard from '../src/components/AgentWorkCard.jsx';
import AgentWorkspace from '../src/components/AgentWorkspace.jsx';
import { saveThreadSnapshot, loadThreadSnapshot } from '../src/lib/intent-ai/os/historyStore.js';
import { workContextFromMessages } from '../src/lib/intent-ai/chat/workConversation.js';
afterEach(() => { cleanup(); vi.useRealTimers(); });
const plan = { goal: 'Research BTC technicals and risk', locale: 'en', symbol: 'BTC', planDigest: 'a'.repeat(64), steps: [{ id: 'market_analyst', label: 'Market Analyst', toolId: 'world.market' }] };
const value = { kind: 'plan', goal: plan.goal, symbol: 'BTC', plan };
const mission = { id: 'job-1', goal: plan.goal, status: 'Running', input: { symbol: 'BTC' }, version: 9, plan: ['market_analyst', 'final_judge'].map(id => ({ id })) };
const response = () => ({ mission, tasks: [{ id: 't1', agent_id: 'market_analyst', status: 'completed' }, { id: 't2', agent_id: 'final_judge', status: 'running' }], evidence: [] });
function api(overrides = {}) { return { detail: vi.fn().mockResolvedValue(response()), start: vi.fn().mockResolvedValue({ mission }), command: vi.fn().mockResolvedValue({ mission }), list: vi.fn().mockResolvedValue({ available: true, missions: [mission] }), preview: vi.fn().mockResolvedValue({ plan }), ...overrides }; }
it('in-chat plan never starts without a click, then persists only its task reference and shows actual progress', async () => {
  const a = api(), change = vi.fn(); render(<AgentWorkCard value={value} locale="en" api={a} onChange={change} />);
  expect(a.start).not.toHaveBeenCalled(); expect(a.detail).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm and start research' }));
  await screen.findByRole('progressbar');
  expect(change).toHaveBeenCalledWith({ kind: 'task', missionId: 'job-1', goal: plan.goal, symbol: 'BTC' }, expect.any(String));
  expect(screen.getByRole('progressbar').value).toBe(1); expect(screen.getByRole('progressbar').max).toBe(2); expect(a.start).toHaveBeenCalledWith(plan, expect.any(AbortSignal));
});
it('uses the latest server version for commands, not a version in persisted chat metadata', async () => {
  const a = api(); render(<AgentWorkCard value={{ kind: 'task', missionId: 'job-1', version: 1 }} locale="en" api={a} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Pause' }));
  await waitFor(() => expect(a.command).toHaveBeenCalledWith('job-1', 'pause', 9, expect.any(AbortSignal)));
});
it('keeps a failed start retryable and requires a new preview when the approved plan changes', async () => {
  const a = api({ start: vi.fn().mockRejectedValueOnce(new Error('NETWORK_ERROR')).mockRejectedValueOnce(new Error('WORK_PLAN_CHANGED')) });
  render(<AgentWorkCard value={value} locale="en" api={a} />);
  fireEvent.click(screen.getByRole('button', { name: 'Confirm and start research' })); await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'Confirm and start research' })); await screen.findByRole('button', { name: 'Retry preview' });
  expect(screen.queryByRole('button', { name: 'Confirm and start research' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry preview' })); await screen.findByRole('button', { name: 'Confirm and start research' }); expect(a.start).toHaveBeenCalledTimes(2);
});
it('aborts on unmount and ignores late start receipts rather than writing into another conversation', async () => {
  let finish, signal;
  const a = api({ start: vi.fn((_plan, s) => { signal = s; return new Promise(r => { finish = r; }); }) }), change = vi.fn();
  const view = render(<AgentWorkCard value={value} locale="en" api={a} onChange={change} />);
  fireEvent.click(screen.getByRole('button', { name: 'Confirm and start research' })); view.unmount(); expect(signal.aborted).toBe(true);
  finish({ mission }); await Promise.resolve(); expect(change).not.toHaveBeenCalled();
});
it('historical report is text-only, unsafe links are hidden, and follow-up/full report stay attached to its task', async () => {
  const prompt = vi.fn(), open = vi.fn(), a = api({ detail: vi.fn().mockResolvedValue({ ...response(), mission: { ...mission, status: 'Completed', result: { summary: '<script>alert(1)</script>' } }, evidence: [{ id: 'e1', source: 'fixture', status: 'verified', source_url: 'javascript:alert(1)' }] }) });
  const { container } = render(<AgentWorkCard value={{ kind: 'task', missionId: 'job-1' }} locale="en" api={a} onPrompt={prompt} onOpenWorkspace={open} />);
  await screen.findByText('<script>alert(1)</script>'); expect(container.querySelector('script')).toBeNull(); expect(container.querySelector('a')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Explain the risk' })); expect(prompt).toHaveBeenCalledWith('What was the risk in this research?');
  fireEvent.click(screen.getByRole('button', { name: 'Full report' })); expect(open).toHaveBeenCalledWith('job-1'); expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
});
it('workspace opens the selected chat task and can return that same report to chat', async () => {
  const a = api(), discuss = vi.fn(); render(<AgentWorkspace locale="en" api={a} initialMissionId="job-1" onDiscuss={discuss} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Discuss this report in chat' })); expect(a.detail).toHaveBeenCalledWith('job-1', expect.any(AbortSignal)); expect(discuss).toHaveBeenCalledWith(mission);
});
it('conversation snapshot preserves the task reference across remount without storing an invented report', () => {
  const rows = [{ id: 'm1', role: 'ai', content: 'Research registered.', kind: 'agent-work', agentWork: { kind: 'task', missionId: 'job-1', symbol: 'BTC' } }];
  expect(saveThreadSnapshot('work-test', rows, { store: localStorage })).toBe(true);
  const restored = loadThreadSnapshot('work-test', { store: localStorage }); expect(workContextFromMessages(restored)).toEqual({ missionId: 'job-1', symbol: 'BTC' });
});

const control = { kind: 'control', missionId: 'job-1', symbol: 'BTC', goal: plan.goal, action: 'pause', version: 9, request: 'Pause this research' };
it('a natural-language command does nothing until its explicit version-bound confirmation is clicked', async () => {
  const a = api({ command: vi.fn().mockResolvedValue({ mission: { ...mission, status: 'Paused', version: 10 } }) }), change = vi.fn();
  render(<AgentWorkCard value={control} locale="en" api={a} onChange={change} />);
  const button = await screen.findByRole('button', { name: 'Confirm pause research' });
  await waitFor(() => expect(button.disabled).toBe(false));
  expect(a.command).not.toHaveBeenCalled(); expect(a.start).not.toHaveBeenCalled();
  fireEvent.click(button);
  await waitFor(() => expect(change).toHaveBeenCalledWith(expect.objectContaining({ kind: 'reference', missionId: 'job-1' }), expect.stringContaining('Paused')));
  expect(a.command).toHaveBeenCalledExactlyOnceWith('job-1', 'pause', 9, expect.any(AbortSignal));
  expect(screen.queryByRole('button', { name: 'Confirm pause research' })).toBeNull();
});
it('stale command proposals require a fresh server review, not silent rebinding to the latest version', async () => {
  const a = api({ detail: vi.fn().mockResolvedValue({ ...response(), mission: { ...mission, version: 10 } }), turn: vi.fn().mockResolvedValue({ handled: true, agentWork: { ...control, version: 10 }, content: 'Review new version' }) });
  render(<AgentWorkCard value={control} locale="en" api={a} />);
  await screen.findByText(/task version changed/);
  expect(screen.getByRole('button', { name: 'Confirm pause research' }).disabled).toBe(true);
  expect(a.command).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Review command again' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Confirm pause research' }).disabled).toBe(false));
  expect(a.turn).toHaveBeenCalledWith(control.request, 'en', { missionId: 'job-1' }, expect.any(AbortSignal));
  expect(a.command).not.toHaveBeenCalled();
});
it('a version race at confirmation stays blocked until reviewed; dismiss never sends a command', async () => {
  const a = api({ command: vi.fn().mockRejectedValue(new Error('STALE_VERSION')) }), change = vi.fn();
  render(<AgentWorkCard value={control} locale="en" api={a} onChange={change} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Confirm pause research' }).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm pause research' }));
  await screen.findByRole('alert');
  expect(screen.getByRole('button', { name: 'Confirm pause research' }).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss command' }));
  expect(a.command).toHaveBeenCalledTimes(1); expect(a.start).not.toHaveBeenCalled();
  expect(change).toHaveBeenCalledWith(expect.objectContaining({ kind: 'reference' }), expect.stringContaining('dismissed'));
});
it('ignores late command receipts after a conversation unmounts', async () => {
  let finish, signal;
  const a = api({ command: vi.fn((_id, _action, _version, s) => { signal = s; return new Promise(r => { finish = r; }); }) }), change = vi.fn();
  const view = render(<AgentWorkCard value={control} locale="en" api={a} onChange={change} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Confirm pause research' }).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm pause research' })); view.unmount();
  expect(signal.aborted).toBe(true); finish({ mission: { ...mission, status: 'Paused' } });
  await Promise.resolve(); expect(change).not.toHaveBeenCalled();
});

it('offers multi-part and evidence-quality follow-ups without executing or refreshing a task', async () => {
  const a = api(), prompt = vi.fn(); render(<AgentWorkCard value={{ kind: 'task', missionId: 'job-1', symbol: 'BTC' }} locale="en" api={a} onPrompt={prompt} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Summary and evidence' }));
  expect(prompt).toHaveBeenLastCalledWith('Summarize this report, its risk and sources');
  fireEvent.click(screen.getByRole('button', { name: 'Gaps and reliability' }));
  expect(prompt).toHaveBeenLastCalledWith('What is missing and how reliable is this report?');
  expect(a.start).not.toHaveBeenCalled(); expect(a.command).not.toHaveBeenCalled(); expect(a.preview).not.toHaveBeenCalled();
});

it('ignores a late start when the same mounted card receives a different approved plan', async () => {
  let finish, signal;
  const a = api({ start: vi.fn((_plan, s) => { signal = s; return new Promise(resolve => { finish = resolve; }); }) }), change = vi.fn();
  const view = render(<AgentWorkCard value={value} locale="en" api={a} onChange={change} />);
  fireEvent.click(screen.getByRole('button', { name: 'Confirm and start research' }));
  const next = { kind: 'plan', goal: 'Research ETH', symbol: 'ETH', plan: { ...plan, goal: 'Research ETH', symbol: 'ETH', planDigest: 'b'.repeat(64) } };
  view.rerender(<AgentWorkCard value={next} locale="en" api={a} onChange={change} />);
  expect(signal.aborted).toBe(true);
  await act(async () => finish({ mission }));
  expect(change).not.toHaveBeenCalled();
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(screen.getByRole('button', { name: 'Confirm and start research' }).disabled).toBe(false);
});
it('ignores a late command review after changing the mounted task', async () => {
  let finish;
  const a = api({ turn: vi.fn(() => new Promise(resolve => { finish = resolve; })) }), change = vi.fn();
  const view = render(<AgentWorkCard value={control} locale="en" api={a} onChange={change} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Confirm pause research' }).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Review command again' }));
  const other = { kind: 'plan', goal: 'Research ETH', plan: { ...plan, goal: 'Research ETH' } };
  view.rerender(<AgentWorkCard value={other} locale="en" api={a} onChange={change} />);
  await act(async () => finish({ handled: true, agentWork: control, content: 'OLD TASK' }));
  expect(change).not.toHaveBeenCalled();
  expect(screen.queryByTestId('chat-work-control')).toBeNull();
});
it('does not treat malformed start receipts as a successful registration', async () => {
  const a = api({ start: vi.fn().mockResolvedValue({ mission: { id: 'other', goal: 'Wrong goal' } }) }), change = vi.fn();
  render(<AgentWorkCard value={value} locale="en" api={a} onChange={change} />);
  fireEvent.click(screen.getByRole('button', { name: 'Confirm and start research' }));
  await screen.findByRole('alert');
  expect(change).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Confirm and start research' }).disabled).toBe(false);
});
it('retains progress after a read failure but blocks commands until fresh status returns', async () => {
  vi.useFakeTimers(); const a = api();
  render(<AgentWorkCard value={{ kind: 'task', missionId: 'job-1' }} locale="en" api={a} />);
  await act(async () => { await Promise.resolve(); });
  a.detail.mockRejectedValueOnce(Error('private-credential'));
  await act(async () => { await vi.advanceTimersByTimeAsync(5001); });
  expect(screen.getByRole('progressbar').value).toBe(1);
  expect(screen.getByRole('button', { name: 'Pause' }).disabled).toBe(true);
  expect(document.body.textContent).not.toContain('private-credential');
  await act(async () => { await vi.advanceTimersByTimeAsync(15001); });
  expect(screen.getByRole('button', { name: 'Pause' }).disabled).toBe(false);
  expect(screen.queryByRole('alert')).toBeNull();
});
it('blocks a confirmation when its last task read failed, even if the cached version matches', async () => {
  vi.useFakeTimers(); const a = api();
  render(<AgentWorkCard value={control} locale="en" api={a} />);
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByRole('button', { name: 'Confirm pause research' }).disabled).toBe(false);
  a.detail.mockRejectedValueOnce(Error('OFFLINE'));
  await act(async () => { await vi.advanceTimersByTimeAsync(5001); });
  expect(screen.getByRole('button', { name: 'Confirm pause research' }).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Confirm pause research' }));
  expect(a.command).not.toHaveBeenCalled();
});
it('retries a failed initial status read without starting or recreating the task', async () => {
  const a = api({ detail: vi.fn().mockRejectedValueOnce(Error('OFFLINE')).mockResolvedValue(response()) });
  render(<AgentWorkCard value={{ kind: 'task', missionId: 'job-1' }} locale="en" api={a} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Retry status' }));
  await screen.findByRole('progressbar');
  expect(a.detail).toHaveBeenCalledTimes(2); expect(a.start).not.toHaveBeenCalled();
});
it('does not poll invisible reference-only cards and slows terminal reports to one minute', async () => {
  vi.useFakeTimers(); const a = api({ detail: vi.fn().mockResolvedValue({ ...response(), mission: { ...mission, status: 'Completed' } }) });
  const view = render(<AgentWorkCard value={{ kind: 'reference', missionId: 'job-1' }} locale="en" api={a} />);
  await act(async () => { await vi.advanceTimersByTimeAsync(60001); });
  expect(a.detail).not.toHaveBeenCalled();
  view.rerender(<AgentWorkCard value={{ kind: 'task', missionId: 'job-1' }} locale="en" api={a} />);
  await act(async () => { await Promise.resolve(); });
  expect(a.detail).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(59000); });
  expect(a.detail).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(1001); });
  expect(a.detail).toHaveBeenCalledTimes(2);
});
it('never overlaps slow status requests or accepts a different task response', async () => {
  vi.useFakeTimers(); let finish;
  const a = api({ detail: vi.fn(() => new Promise(resolve => { finish = resolve; })) });
  render(<AgentWorkCard value={{ kind: 'task', missionId: 'job-1' }} locale="en" api={a} />);
  await act(async () => { await vi.advanceTimersByTimeAsync(30000); });
  expect(a.detail).toHaveBeenCalledTimes(1);
  await act(async () => finish({ ...response(), mission: { ...mission, id: 'WRONG' } }));
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(screen.getByRole('alert')).toBeTruthy();
});
it('aborts hidden reads and refreshes on return without accepting a late hidden response', async () => {
  vi.useFakeTimers(); let finish;
  const a = api({ detail: vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValue(response()) });
  render(<AgentWorkCard value={{ kind: 'task', missionId: 'job-1' }} locale="en" api={a} />);
  const signal = a.detail.mock.calls[0][1];
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  fireEvent(document, new Event('visibilitychange'));
  expect(signal.aborted).toBe(true);
  await act(async () => finish(response()));
  await act(async () => { await vi.advanceTimersByTimeAsync(60001); });
  expect(screen.queryByRole('progressbar')).toBeNull(); expect(a.detail).toHaveBeenCalledTimes(1);
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  fireEvent(document, new Event('visibilitychange'));
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByRole('progressbar')).toBeTruthy(); expect(a.detail).toHaveBeenCalledTimes(2);
});
it('does not offer confirmations for terminal or unknown task states', async () => {
  for (const status of ['Completed', 'Unknown']) {
    const a = api({ detail: vi.fn().mockResolvedValue({ ...response(), mission: { ...mission, status } }) });
    const view = render(<AgentWorkCard value={control} locale="en" api={a} />);
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByRole('button', { name: 'Confirm pause research' }).disabled).toBe(true);
    view.unmount();
  }
});

it('uses the full plan instead of showing 100% after the first materialized task', async () => {
  const planned = ['market_analyst', 'technical_analyst', 'risk_manager', 'final_judge'].map(id => ({ id }));
  const a = api({ detail: vi.fn().mockResolvedValue({ mission: { ...mission, plan: planned }, tasks: [{ id: 't1', agent_id: 'market_analyst', status: 'completed' }], evidence: [] }) });
  render(<AgentWorkCard value={{ kind: 'task', missionId: 'job-1' }} locale="en" api={a} />);
  const meter = await screen.findByRole('progressbar');
  expect(meter.max).toBe(4); expect(meter.value).toBe(1);
});
it('does not claim an overall percentage for legacy reports without a full plan', async () => {
  const a = api({ detail: vi.fn().mockResolvedValue({ mission: { ...mission, plan: null }, tasks: [{ id: 't1', agent_id: 'market_analyst', status: 'completed' }], evidence: [] }) });
  render(<AgentWorkCard value={{ kind: 'task', missionId: 'job-1' }} locale="en" api={a} />);
  expect((await screen.findByRole('progressbar')).hasAttribute('value')).toBe(false);
  expect(screen.getByText(/no overall completion percentage/)).toBeTruthy();
});
it('shows the same evidence-integrity caveats in chat as in Workspace', async () => {
  const a = api({ detail: vi.fn().mockResolvedValue({ ...response(), insights: { state: 'insufficient_evidence', counts: { receipts: 2, recordedVerified: 1, expired: 0, unknownTime: 1, duplicateReceipts: 2, scopeMismatches: 1 }, coverage: { unsupported: ['market_analyst'] } } }) });
  render(<AgentWorkCard value={{ kind: 'task', missionId: 'job-1' }} locale="en" api={a} />);
  await screen.findByTestId('work-evidence-health');
  expect(screen.getByText(/not counted as new sources/)).toBeTruthy();
  expect(screen.getByText(/receipt-to-task bindings are invalid/)).toBeTruthy();
  expect(screen.getByText(/Completed steps are not evidence quality/)).toBeTruthy();
});
