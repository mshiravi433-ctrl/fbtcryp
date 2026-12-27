// @vitest-environment jsdom
import React from 'react';
import { it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import Status from '../src/components/ai/QuantumConnectionStatus.jsx';
import { loadQuantumConnectionSummary } from '../src/lib/quantum/resultClient.js';
const summary = () => ({
  schema: 'fbt.openquantum-summary.v1', sourceMode: 'cached-operator-check',
  connection: { status: 'metadata-verified', checkedAt: Date.now(), providerState: null },
  job: { status: 'not-checked', checkedAt: null, providerState: null },
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });
it.each(['en', 'fa'])('renders honest provider metadata independently of archive (%s)', async locale => {
  const loadSummary = vi.fn(async () => summary());
  const { container } = render(<Status locale={locale} loadSummary={loadSummary} />);
  await screen.findByText(locale === 'fa' ? /فقط فراداده تأیید شده/ : /Metadata verified only/);
  expect(loadSummary).toHaveBeenCalledTimes(1);
  expect(container.querySelector('input, textarea, form')).toBeNull();
});
it('a failed refresh drops previous verification and does not display private errors', async () => {
  const loadSummary = vi.fn().mockResolvedValueOnce(summary()).mockRejectedValueOnce(Error('private-token'));
  render(<Status loadSummary={loadSummary} />);
  await screen.findByText(/Metadata verified only/);
  fireEvent.click(screen.getByRole('button', { name: 'Refresh connection status' }));
  await screen.findByText(/Status could not be read/);
  expect(screen.queryByText(/Metadata verified only/)).toBeNull();
  expect(document.body.textContent).not.toContain('private-token');
});
it('late reads cannot overwrite a newer loader result', async () => {
  let finish;
  const old = () => new Promise(resolve => { finish = resolve; });
  const next = async () => ({ ...summary(), connection: { status: 'unavailable', checkedAt: Date.now(), providerState: null } });
  const view = render(<Status loadSummary={old} />);
  view.rerender(<Status loadSummary={next} />);
  await screen.findByText(/did not verify connectivity/);
  finish(summary());
  await Promise.resolve();
  expect(screen.queryByText(/Metadata verified only/)).toBeNull();
});
it('uses only bounded app GET and strips all authority and unexpected fields', async () => {
  const raw = { ...summary(), qpuExecutionVerified: true, canExecute: true, token: 'private-token' };
  const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: true, summary: raw })));
  const out = await loadQuantumConnectionSummary({ fetchImpl });
  const [url, options] = fetchImpl.mock.calls[0];
  expect(url).toBe('/api/research/openquantum/connection-summary');
  expect(options.headers.authorization).toBeUndefined();
  expect(options.redirect).toBe('error');
  expect(out.qpuExecutionVerified).toBe(false);
  expect(out.canExecute).toBe(false);
  expect(out.token).toBeUndefined();
});
it('expired cached metadata is not presented as fresh even if the server says verified', async () => {
  const raw = summary(); raw.connection.checkedAt -= 300000;
  const out = await loadQuantumConnectionSummary({ fetchImpl: async () => new Response(JSON.stringify({ ok: true, summary: raw })) });
  expect(out.connection.status).toBe('stale');
});
it.each([
  { ok: false },
  { ok: true, summary: { ...summary(), sourceMode: 'live-QPU' } },
  { ok: true, summary: { ...summary(), connection: { status: 'hardware-proven', checkedAt: null } } },
  { ok: true, summary: { ...summary(), connection: { status: 'stale', checkedAt: 1e300 } } },
])('rejects malformed and misleading status envelopes', async payload => {
  await expect(loadQuantumConnectionSummary({ fetchImpl: async () => new Response(JSON.stringify(payload)) })).rejects.toThrow('QUANTUM_SUMMARY_UNAVAILABLE');
});
it('bounds stalled summary bodies instead of leaving the panel loading forever', async () => {
  await expect(loadQuantumConnectionSummary({ timeoutMs: 100, fetchImpl: async () => new Response(new ReadableStream({ start() {} })) })).rejects.toThrow('QUANTUM_SUMMARY_UNAVAILABLE');
});

it('visible metadata verification expires without another network read', async () => {
  vi.useFakeTimers();
  const loadSummary = vi.fn(async () => summary());
  render(<Status loadSummary={loadSummary} />);
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByText(/Metadata verified only/)).toBeTruthy();
  await act(async () => { vi.advanceTimersByTime(300000); });
  expect(screen.getByText(/Check expired/)).toBeTruthy();
  expect(loadSummary).toHaveBeenCalledTimes(1);
});
