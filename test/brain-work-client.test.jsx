// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { workApi } from '../src/lib/brainWorkClient.js';
vi.mock('../src/lib/apiBase.js', () => ({ apiBase: () => '/api' }));
vi.mock('../src/lib/missionControlClient.js', () => ({ missionDeviceId: () => 'd'.repeat(64) }));
const plan = { goal: 'Analyze BTC price', locale: 'en', planDigest: 'a'.repeat(64), permissions: { canSign: true }, maxModelUsd: 10 };
const json = value => new Response(JSON.stringify(value), { status: 200 });
const receipt = { id: 'job', goal: plan.goal, status: 'Pending', version: 1 };
const ok = () => Promise.resolve(json({ ok: true, mission: receipt }));
beforeEach(() => { sessionStorage.clear(); vi.stubGlobal('fetch', vi.fn(ok)); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
it('keeps retry identity after network failure, strips unapproved input, clears identity after known receipt', async () => {
  fetch.mockRejectedValueOnce(new Error('NETWORK_ERROR')); await expect(workApi.start(plan)).rejects.toThrow('NETWORK_ERROR');
  const first = JSON.parse(fetch.mock.calls[0][1].body);
  await workApi.start(plan); const second = JSON.parse(fetch.mock.calls[1][1].body);
  expect(second).toEqual(first); expect(Object.keys(first).sort()).toEqual(['goal', 'idempotencyKey', 'locale', 'planDigest']);
  await workApi.start(plan); expect(JSON.parse(fetch.mock.calls[2][1].body).idempotencyKey).not.toBe(first.idempotencyKey);
  expect(fetch.mock.calls[0][1].headers['x-fbt-mission-device']).toBe('d'.repeat(64));
});
it('pre-aborted request never touches fetch', async () => {
  const c = new AbortController(); c.abort(); await expect(workApi.list(c.signal)).rejects.toThrow(); expect(fetch).not.toHaveBeenCalled();
});
it('pins command allowlist and only sends the version', async () => {
  expect(() => workApi.command('id', 'approve', 1)).toThrow('UNKNOWN_COMMAND'); expect(fetch).not.toHaveBeenCalled();
  fetch.mockResolvedValueOnce(json({ mission: { ...receipt, id: 'id/other', status: 'Paused' } }));
  await workApi.command('id/other', 'pause', 3); expect(fetch.mock.calls[0][0]).toBe('/api/fbt-brain/tasks/id%2Fother/pause'); expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ version: 3 });
});
it('propagates server failure codes', async () => {
  fetch.mockResolvedValueOnce(new Response('{"ok":false,"code":"WORK_PLAN_CHANGED"}', { status: 409 }));
  await expect(workApi.preview(plan.goal, 'en')).rejects.toThrow('WORK_PLAN_CHANGED');
});
it('conversation sends only task/clarification references, never browser-supplied report or authority', async () => {
  fetch.mockResolvedValueOnce(json({ ok: true, handled: false }));
  await workApi.turn('What was the risk in this research?', 'en', { missionId: 'job', pendingGoal: undefined, summary: 'FORGED', permissions: { canSign: true }, symbol: 'ETH' });
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ message: 'What was the risk in this research?', locale: 'en', context: { missionId: 'job' } });
});

it.each([null, [], {}, { ok: true }, { mission: { ...receipt, goal: 'Wrong asset' } }])('keeps the same retry identity after an invalid start receipt: %j', async value => {
  fetch.mockResolvedValueOnce(json(value));
  await expect(workApi.start(plan)).rejects.toThrow('WORK_RESPONSE_INVALID');
  const first = JSON.parse(fetch.mock.calls[0][1].body);
  await workApi.start(plan);
  expect(JSON.parse(fetch.mock.calls[1][1].body).idempotencyKey).toBe(first.idempotencyKey);
});
it('rejects a report or command receipt belonging to another task', async () => {
  fetch.mockResolvedValueOnce(json({ mission: { ...receipt, id: 'other' }, tasks: [], evidence: [] }));
  await expect(workApi.detail('job')).rejects.toThrow('WORK_RESPONSE_INVALID');
  fetch.mockResolvedValueOnce(json({ mission: { ...receipt, id: 'other' } }));
  await expect(workApi.command('job', 'pause', 1)).rejects.toThrow('WORK_RESPONSE_INVALID');
});
it('requires valid work-list and preview envelopes rather than interpreting an empty HTTP 200 as success', async () => {
  fetch.mockResolvedValueOnce(json({ ok: true }));
  await expect(workApi.list()).rejects.toThrow('WORK_RESPONSE_INVALID');
  fetch.mockResolvedValueOnce(json({ plan: { ...plan, goal: 'Research ETH', steps: [] } }));
  await expect(workApi.preview(plan.goal, 'en')).rejects.toThrow('WORK_RESPONSE_INVALID');
});
it('accepts the task endpoint contract without an ok flag', async () => {
  fetch.mockResolvedValueOnce(json({ mission: receipt, tasks: [], evidence: [] }));
  expect((await workApi.detail('job')).mission.id).toBe('job');
});
it('returns a safe HTTP error for HTML proxy failures', async () => {
  fetch.mockResolvedValueOnce(new Response('<html>private provider details</html>', { status: 503 }));
  await expect(workApi.list()).rejects.toThrow('HTTP_503');
});
it('does not copy an arbitrary backend error message into the error code', async () => {
  fetch.mockResolvedValueOnce(new Response(JSON.stringify({ code: 'secret=https://user:credential@example.test' }), { status: 500 }));
  await expect(workApi.list()).rejects.toThrow('HTTP_500');
});
it('bounds a fetch that ignores abort and does not clear retry identity on timeout', async () => {
  vi.useFakeTimers(); fetch.mockImplementationOnce(() => new Promise(() => {}));
  const request = workApi.start(plan);
  const assertion = expect(request).rejects.toThrow('WORK_REQUEST_TIMEOUT');
  await vi.advanceTimersByTimeAsync(15001); await assertion;
  const first = JSON.parse(fetch.mock.calls[0][1].body);
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  await workApi.start(plan);
  expect(JSON.parse(fetch.mock.calls[1][1].body).idempotencyKey).toBe(first.idempotencyKey);
});
it('bounds a response body that never completes', async () => {
  vi.useFakeTimers();
  fetch.mockResolvedValueOnce({ ok: true, json: () => new Promise(() => {}) });
  const assertion = expect(workApi.list()).rejects.toThrow('WORK_REQUEST_TIMEOUT');
  await vi.advanceTimersByTimeAsync(15001); await assertion;
});
it('cancels immediately even when fetch ignores the abort signal', async () => {
  const controller = new AbortController(); fetch.mockImplementationOnce(() => new Promise(() => {}));
  const assertion = expect(workApi.list(controller.signal)).rejects.toThrow('ABORTED');
  controller.abort(); await assertion;
});

it('validates nested rows before malformed plans or lists reach React', async () => {
  fetch.mockResolvedValueOnce(json({ available: true, missions: [null] }));
  await expect(workApi.list()).rejects.toThrow('WORK_RESPONSE_INVALID');
  fetch.mockResolvedValueOnce(json({ mission: receipt, tasks: [null], evidence: [] }));
  await expect(workApi.detail('job')).rejects.toThrow('WORK_RESPONSE_INVALID');
  fetch.mockResolvedValueOnce(json({ ok: true, handled: true, content: 'Not a usable plan', agentWork: { kind: 'plan', plan: { ...plan, steps: [null] } } }));
  await expect(workApi.turn('Research BTC', 'en')).rejects.toThrow('WORK_RESPONSE_INVALID');
});
it('never reads a late fetch result after the deadline', async () => {
  vi.useFakeTimers(); let finish;
  fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const assertion = expect(workApi.list()).rejects.toThrow('WORK_REQUEST_TIMEOUT');
  await vi.advanceTimersByTimeAsync(15001); await assertion;
  const read = vi.fn(async () => ({ available: true, missions: [] }));
  finish({ ok: true, json: read }); await Promise.resolve();
  expect(read).not.toHaveBeenCalled();
});
