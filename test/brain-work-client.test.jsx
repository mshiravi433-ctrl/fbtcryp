// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { workApi } from '../src/lib/brainWorkClient.js';
vi.mock('../src/lib/apiBase.js', () => ({ apiBase: () => '/api' }));
vi.mock('../src/lib/missionControlClient.js', () => ({ missionDeviceId: () => 'd'.repeat(64) }));
const plan = { goal: 'Analyze BTC price', locale: 'en', planDigest: 'a'.repeat(64), permissions: { canSign: true }, maxModelUsd: 10 };
const ok = () => Promise.resolve(new Response('{"ok":true,"mission":{"id":"job"}}', { status: 200 }));
beforeEach(() => { sessionStorage.clear(); vi.stubGlobal('fetch', vi.fn(ok)); });
afterEach(() => vi.unstubAllGlobals());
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
  await workApi.command('id/other', 'pause', 3); expect(fetch.mock.calls[0][0]).toBe('/api/fbt-brain/tasks/id%2Fother/pause'); expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ version: 3 });
});
it('propagates server failure codes', async () => {
  fetch.mockResolvedValueOnce(new Response('{"ok":false,"code":"WORK_PLAN_CHANGED"}', { status: 409 }));
  await expect(workApi.preview(plan.goal, 'en')).rejects.toThrow('WORK_PLAN_CHANGED');
});
it('conversation sends only task/clarification references, never browser-supplied report or authority', async () => {
  await workApi.turn('What was the risk in this research?', 'en', { missionId: 'job', pendingGoal: undefined, summary: 'FORGED', permissions: { canSign: true }, symbol: 'ETH' });
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ message: 'What was the risk in this research?', locale: 'en', context: { missionId: 'job' } });
});
