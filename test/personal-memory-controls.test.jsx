// @vitest-environment jsdom
import React from 'react';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import PersonalMemoryControls from '../src/components/PersonalMemoryControls.jsx';
import { personalMemoryApi } from '../src/lib/personalMemoryClient.js';
vi.mock('../src/lib/personalMemoryClient.js', () => ({ personalMemoryApi: { status: vi.fn(), profile: vi.fn(), update: vi.fn() } }));
beforeEach(() => {
  vi.clearAllMocks(); personalMemoryApi.status.mockResolvedValue({ enabled: false, revision: 0, retentionMs: 2592000000 });
  personalMemoryApi.profile.mockResolvedValue({ preferencesMap: {} }); personalMemoryApi.update.mockResolvedValue({ ok: true });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
it('does not fetch private data or opt in merely by rendering', async () => {
  render(<PersonalMemoryControls />); expect(personalMemoryApi.status).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Load memory settings'));
  await screen.findByText(/Storage and recall disabled/); expect(personalMemoryApi.update).not.toHaveBeenCalled();
});
it('sends explicit opt-in and the current revision, without financial authority fields', async () => {
  render(<PersonalMemoryControls />); fireEvent.click(screen.getByText('Load memory settings'));
  fireEvent.click(await screen.findByText('Consent and save settings'));
  await waitFor(() => expect(personalMemoryApi.update).toHaveBeenCalledWith('consent', { enabled: true, retentionDays: 30, revision: 0, confirm: 'UPDATE_MEMORY_CONSENT' }));
});
it('cancelling the deletion dialog never invokes delete; confirmation sends scope-specific intent', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  render(<PersonalMemoryControls />); fireEvent.click(screen.getByText('Load memory settings'));
  const button = await screen.findByText('Delete memory and revoke consent'); fireEvent.click(button);
  expect(personalMemoryApi.update).not.toHaveBeenCalled(); confirm.mockReturnValue(true); fireEvent.click(button);
  await waitFor(() => expect(personalMemoryApi.update).toHaveBeenCalledWith('forget', { revision: 0, confirm: 'DELETE_SMART_MEMORY' }));
});
it('shows a failed durable save instead of presenting successful consent', async () => {
  personalMemoryApi.update.mockRejectedValue(new Error('DURABLE_MEMORY_GOVERNANCE_REQUIRED'));
  render(<PersonalMemoryControls />); fireEvent.click(screen.getByText('Load memory settings'));
  fireEvent.click(await screen.findByText('Consent and save settings'));
  expect((await screen.findByRole('alert')).textContent).toContain('DURABLE_MEMORY_GOVERNANCE_REQUIRED');
});
