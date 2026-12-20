// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import AgentWorkCard from '../src/components/AgentWorkCard.jsx';
import AgentWorkspace from '../src/components/AgentWorkspace.jsx';
import { saveThreadSnapshot, loadThreadSnapshot } from '../src/lib/intent-ai/os/historyStore.js';
import { workContextFromMessages } from '../src/lib/intent-ai/chat/workConversation.js';
afterEach(cleanup);
const plan = { goal: 'Research BTC technicals and risk', locale: 'en', symbol: 'BTC', planDigest: 'a'.repeat(64), steps: [{ id: 'market_analyst', label: 'Market Analyst', toolId: 'world.market' }] };
const value = { kind: 'plan', goal: plan.goal, symbol: 'BTC', plan };
const mission = { id: 'job-1', goal: plan.goal, status: 'Running', input: { symbol: 'BTC' }, version: 9 };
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
