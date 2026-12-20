// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import AgentWorkspace, { safeWorkUrl } from '../src/components/AgentWorkspace.jsx';
afterEach(cleanup);
const goal = 'Analyze BTC technicals and risk';
const plan = { goal, locale: 'en', planDigest: 'a'.repeat(64), steps: [{ id: 'market_analyst', label: 'Market Analyst', toolId: 'world.market' }] };
const mission = { id: 'job-1', goal, status: 'Running', version: 7 };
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
    fireEvent.click(screen.getByRole('button', { name: /Analyze ETH/ })); await screen.findByText('ETH result');
    finish({ mission: { ...mission, goal: 'STALE RESULT' } }); await Promise.resolve(); expect(screen.queryByText('STALE RESULT')).toBeNull();
  });
  it('allows only credential-free absolute HTTP(S) sources', () => {
    for (const url of ['javascript:alert(1)', 'data:text/html,test', '/relative', 'https://user:secret@example.com']) expect(safeWorkUrl(url)).toBeNull();
    expect(safeWorkUrl('https://example.com/source')).toBe('https://example.com/source');
  });
});
